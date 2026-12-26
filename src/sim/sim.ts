import type { StationId } from '../data/resume';
import { OccupancyGrid } from './grid';
import { Lidar } from './lidar';
import type { LidarScan } from './lidar';
import { createMap, stationContaining } from './map';
import type { WorldMap } from './map';
import type { Vec2 } from './math';
import { PurePursuit } from './controller';
import { Path, Planner } from './planner';
import { Vehicle } from './vehicle';
import type { DriveCmd } from './vehicle';

export type Mode = 'IDLE' | 'PLANNING' | 'TRACKING' | 'DOCKED' | 'TELEOP';

export interface Keys {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  brake: boolean;
}

export interface TrackPoint {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  t: number;
}

const STEP = 1 / 120;
const MAX_FRAME_DT = 0.1;
const TELEOP_SPEED = 8.5;
const TELEOP_REVERSE = 4.0;
const MAX_TRACKS = 900;

export class Simulation {
  readonly map: WorldMap = createMap();
  readonly vehicle: Vehicle;
  readonly lidar = new Lidar(108, 32);
  readonly planner: Planner;
  readonly grid: OccupancyGrid;
  readonly keys: Keys = { forward: false, back: false, left: false, right: false, brake: false };

  mode: Mode = 'DOCKED';
  time = 0;
  scan: LidarScan;
  path: Path | null = null;
  lookahead: Vec2 | null = null;
  goal: Vec2 | null = null;
  goalStation: StationId | null = null;
  currentStation: StationId | null = 'overview';
  tracks: TrackPoint[] = [];

  onDock: (id: StationId) => void = () => {};
  onMessage: (text: string) => void = () => {};

  private controller: PurePursuit | null = null;
  private acc = 0;
  private planTimer = 0;
  private pending: Vec2 | null = null;
  private stuck = 0;
  private replans = 0;
  private escapeTimer = 0;
  private escapeSteer = 0;
  private trackDist = 0;

  constructor() {
    const s = this.map.start;
    this.vehicle = new Vehicle(s.x, s.y, s.theta);
    this.planner = new Planner(this.map, 2.8, 1);
    this.grid = new OccupancyGrid(this.map.width, this.map.height, 2);
    this.scan = this.doScan();
  }

  private doScan(): LidarScan {
    const c = this.vehicle.centre();
    const scan = this.lidar.scan(c.x, c.y, this.vehicle.theta, this.map.segments);
    this.grid.integrate(scan);
    return scan;
  }

  update(frameDt: number): void {
    this.acc += Math.min(Math.max(frameDt, 0), MAX_FRAME_DT);
    while (this.acc >= STEP) {
      this.step(STEP);
      this.acc -= STEP;
    }
    this.scan = this.doScan();
  }

  setGoal(x: number, y: number, station: StationId | null = null): void {
    this.pending = {
      x: Math.min(Math.max(x, 0), this.map.width),
      y: Math.min(Math.max(y, 0), this.map.height),
    };
    this.goal = { ...this.pending };
    this.goalStation = station;
    this.currentStation = null;
    this.path = null;
    this.lookahead = null;
    this.controller = null;
    this.replans = 0;
    this.stuck = 0;
    this.escapeTimer = 0;
    this.planTimer = 0.08;
    this.mode = 'PLANNING';
  }

  reset(): void {
    const s = this.map.start;
    this.vehicle.setPose(s.x, s.y, s.theta);
    this.cancelGoal();
    this.tracks = [];
    this.mode = 'DOCKED';
    this.currentStation = 'overview';
  }

  stationAtVehicle(): StationId | null {
    const c = this.vehicle.centre();
    const st = stationContaining(this.map, c.x, c.y);
    return st ? st.id : null;
  }

  private cancelGoal(): void {
    this.pending = null;
    this.goal = null;
    this.goalStation = null;
    this.path = null;
    this.lookahead = null;
    this.controller = null;
    this.currentStation = null;
    this.escapeTimer = 0;
  }

  private anyKey(): boolean {
    const k = this.keys;
    return k.forward || k.back || k.left || k.right || k.brake;
  }

  private step(dt: number): void {
    this.time += dt;
    const input = this.anyKey();
    if (input && this.mode !== 'TELEOP') {
      this.cancelGoal();
      this.mode = 'TELEOP';
    }

    let cmd: DriveCmd = { speed: 0, steer: 0, brake: false };
    switch (this.mode) {
      case 'PLANNING':
        cmd = { speed: 0, steer: 0, brake: true };
        this.planTimer -= dt;
        if (this.planTimer <= 0) this.executePlan();
        break;
      case 'TRACKING':
        cmd = this.track(dt);
        break;
      case 'TELEOP': {
        const k = this.keys;
        const speed = k.forward && !k.back ? TELEOP_SPEED : k.back && !k.forward ? -TELEOP_REVERSE : 0;
        const steer = k.left && !k.right ? -this.vehicle.p.maxSteer : k.right && !k.left ? this.vehicle.p.maxSteer : 0;
        cmd = { speed, steer, brake: k.brake };
        if (!input && Math.abs(this.vehicle.v) < 0.05) this.settle(null);
        break;
      }
      default:
        cmd = { speed: 0, steer: 0, brake: true };
    }

    this.vehicle.step(dt, cmd, this.map.segments);
    this.recordTrack();
  }

  private executePlan(): void {
    const g = this.pending;
    if (!g) {
      this.mode = 'IDLE';
      return;
    }
    const snapped = this.planner.nearestFree(g.x, g.y);
    if (!snapped) {
      this.fail('No free space found near the target');
      return;
    }
    if (Math.hypot(snapped.x - g.x, snapped.y - g.y) > 0.5) {
      this.onMessage('Target inside obstacle - snapped to nearest free cell');
      this.goal = snapped;
    }
    const startFree = this.planner.nearestFree(this.vehicle.x, this.vehicle.y) ?? {
      x: this.vehicle.x,
      y: this.vehicle.y,
    };
    const path = this.planner.plan(startFree, snapped);
    if (!path) {
      this.fail('No feasible path to target');
      return;
    }
    this.path = path;
    this.pending = snapped;
    this.controller = new PurePursuit(path, {
      wheelbase: this.vehicle.p.wheelbase,
      maxSpeed: 8.2,
      maxLateralAccel: 3.4,
      maxDecel: 3.2,
    });
    this.stuck = 0;
    this.escapeTimer = 0;
    this.mode = 'TRACKING';
  }

  private fail(text: string): void {
    this.onMessage(text);
    this.cancelGoal();
    this.mode = 'IDLE';
  }

  private track(dt: number): DriveCmd {
    const v = this.vehicle;
    if (!this.controller) {
      this.mode = 'IDLE';
      return { speed: 0, steer: 0, brake: true };
    }

    if (this.escapeTimer > 0) {
      this.escapeTimer -= dt;
      if (this.escapeTimer <= 0) {
        this.executePlan();
        return { speed: 0, steer: 0, brake: true };
      }
      return { speed: -3.2, steer: this.escapeSteer, brake: false };
    }

    const out = this.controller.update(v.x, v.y, v.theta, v.v);
    this.lookahead = out.target;

    if (out.done) {
      if (Math.abs(v.v) < 0.15) {
        v.v = 0;
        this.settle(this.goalStation);
      }
      return { speed: 0, steer: out.steer, brake: true };
    }

    this.stuck = Math.abs(v.v) < 0.15 ? this.stuck + dt : 0;
    if (this.stuck > 0.9) {
      this.stuck = 0;
      if (this.replans < 4) {
        this.replans++;
        this.escapeSteer = out.steer >= 0 ? -v.p.maxSteer : v.p.maxSteer;
        this.escapeTimer = 0.75;
      } else {
        this.fail('Vehicle stuck - goal cancelled');
      }
      return { speed: 0, steer: 0, brake: true };
    }
    return { speed: out.speed, steer: out.steer, brake: false };
  }

  /** Called when motion has finished. Enters DOCKED if inside a station bay, else IDLE. */
  private settle(station: StationId | null): void {
    const id = station ?? this.stationAtVehicle();
    this.path = null;
    this.lookahead = null;
    this.controller = null;
    this.pending = null;
    this.goal = null;
    this.goalStation = null;
    this.escapeTimer = 0;
    if (id) {
      this.mode = 'DOCKED';
      this.currentStation = id;
      this.onDock(id);
    } else {
      this.mode = 'IDLE';
      this.currentStation = null;
    }
  }

  private recordTrack(): void {
    const v = this.vehicle;
    this.trackDist += Math.abs(v.v) * STEP;
    if (this.trackDist < 0.35 || Math.abs(v.v) < 0.2) return;
    this.trackDist = 0;
    const nx = -Math.sin(v.theta);
    const ny = Math.cos(v.theta);
    const hw = v.p.width / 2;
    this.tracks.push({
      lx: v.x + nx * hw,
      ly: v.y + ny * hw,
      rx: v.x - nx * hw,
      ry: v.y - ny * hw,
      t: this.time,
    });
    if (this.tracks.length > MAX_TRACKS) this.tracks.shift();
  }
}
