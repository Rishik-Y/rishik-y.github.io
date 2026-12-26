import { clamp, closestPointOnSegment, wrapAngle } from './math';
import type { Segment } from './math';

export interface VehicleParams {
  wheelbase: number;
  frontOverhang: number;
  rearOverhang: number;
  width: number;
  maxSpeed: number;
  maxReverse: number;
  maxSteer: number;
  steerRate: number;
  accel: number;
  brakeDecel: number;
  coastDecel: number;
}

export const DEFAULT_PARAMS: VehicleParams = {
  wheelbase: 2.7,
  frontOverhang: 0.7,
  rearOverhang: 0.8,
  width: 1.9,
  maxSpeed: 6,
  maxReverse: 2.5,
  maxSteer: (35 * Math.PI) / 180,
  steerRate: 1.4,
  accel: 3,
  brakeDecel: 6,
  coastDecel: 3,
};

export interface DriveCmd {
  speed: number;
  steer: number;
  brake: boolean;
}

/** Offsets (from rear axle, along heading) of the collision circles. */
const CIRCLE_OFFSETS = [0.1, 1.3, 2.5];
const CIRCLE_RADIUS = 1.0;

/**
 * Kinematic bicycle (Ackermann) model referenced to the rear axle:
 *   x' = v cos(theta), y' = v sin(theta), theta' = v tan(delta) / L
 */
export class Vehicle {
  x = 0;
  y = 0;
  theta = 0;
  v = 0;
  delta = 0;
  contact = false;
  readonly p: VehicleParams;

  constructor(x: number, y: number, theta: number, params: VehicleParams = DEFAULT_PARAMS) {
    this.p = params;
    this.setPose(x, y, theta);
  }

  setPose(x: number, y: number, theta: number): void {
    this.x = x;
    this.y = y;
    this.theta = theta;
    this.v = 0;
    this.delta = 0;
    this.contact = false;
  }

  /** Body centre (LiDAR roof mount sits here). */
  centre(): { x: number; y: number } {
    const off = (this.p.wheelbase + this.p.frontOverhang - this.p.rearOverhang) / 2;
    return { x: this.x + Math.cos(this.theta) * off, y: this.y + Math.sin(this.theta) * off };
  }

  step(dt: number, cmd: DriveCmd, walls: Segment[]): void {
    const p = this.p;
    const target = cmd.brake ? 0 : clamp(cmd.speed, -p.maxReverse, p.maxSpeed);
    const accelerating =
      Math.abs(target) > Math.abs(this.v) && (this.v === 0 || Math.sign(target) === Math.sign(this.v));
    let rate: number;
    if (cmd.brake) rate = p.brakeDecel * 1.5;
    else if (target === 0) rate = p.coastDecel;
    else rate = accelerating ? p.accel : p.brakeDecel;
    const dv = clamp(target - this.v, -rate * dt, rate * dt);
    this.v += dv;

    const steerTarget = clamp(cmd.steer, -p.maxSteer, p.maxSteer);
    this.delta += clamp(steerTarget - this.delta, -p.steerRate * dt, p.steerRate * dt);

    this.x += this.v * Math.cos(this.theta) * dt;
    this.y += this.v * Math.sin(this.theta) * dt;
    this.theta = wrapAngle(this.theta + (this.v / p.wheelbase) * Math.tan(this.delta) * dt);

    this.resolveCollisions(walls);
  }

  /** Push the body out of walls (slide along them) and bleed speed on contact. */
  private resolveCollisions(walls: Segment[]): void {
    this.contact = false;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      const c = Math.cos(this.theta);
      const s = Math.sin(this.theta);
      for (const off of CIRCLE_OFFSETS) {
        const cx = this.x + c * off;
        const cy = this.y + s * off;
        for (const w of walls) {
          const q = closestPointOnSegment({ x: cx, y: cy }, w);
          const dx = cx - q.x;
          const dy = cy - q.y;
          const d = Math.hypot(dx, dy);
          if (d < CIRCLE_RADIUS) {
            let nx: number;
            let ny: number;
            if (d > 1e-6) {
              nx = dx / d;
              ny = dy / d;
            } else {
              nx = -(w.b.y - w.a.y);
              ny = w.b.x - w.a.x;
              const l = Math.hypot(nx, ny) || 1;
              nx /= l;
              ny /= l;
            }
            const push = CIRCLE_RADIUS - d;
            this.x += nx * push;
            this.y += ny * push;
            moved = true;
            this.contact = true;
          }
        }
      }
      if (!moved) break;
    }
    if (this.contact) this.v *= 0.97;
  }
}
