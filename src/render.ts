import { stationMeta, stationOrder } from './data/resume';
import { FREE, OCCUPIED } from './sim/grid';
import { clamp } from './sim/math';
import type { Vec2 } from './sim/math';
import type { Simulation } from './sim/sim';
import type { Vehicle } from './sim/vehicle';

export interface Layers {
  lidar: boolean;
  grid: boolean;
  path: boolean;
  fog: boolean;
}

const C = {
  voidBg: '#06090f',
  ground: '#0b1018',
  asphalt: '#111926',
  asphaltEdge: 'rgba(148, 163, 184, 0.22)',
  laneDash: 'rgba(251, 191, 36, 0.24)',
  cyan: '#38bdf8',
  emerald: '#34d399',
  amber: '#fbbf24',
  roofTop: '#162032',
  roofInner: '#111a29',
  wallSide: '#0e1624',
  wallTop: '#1c2a40',
  wallStroke: '#334155',
};

const BUILDING_LABELS = [
  'AUTONOMY LAB',
  'SYSTEMS WING',
  'ROBOTICS BAY',
  'COMPUTE CORE',
  'RESEARCH HUB',
  'HARDWARE LAB',
];

const MIN_ZOOM = 3.5;
const MAX_ZOOM = 24;

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export class Renderer {
  readonly layers: Layers = { lidar: true, grid: true, path: true, fog: true };
  cam = { x: 0, y: 0, zoom: 9 };
  /** Horizontal pixel shift of the view centre (used to keep the vehicle visible beside the drawer). */
  viewShiftTarget = 0;

  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private W = 1;
  private H = 1;
  private shift = 0;
  private occCanvas = document.createElement('canvas');
  private fogCanvas = document.createElement('canvas');
  private occVersion = -1;
  private camInit = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private downAt: { x: number; y: number; id: number } | null = null;
  private pinchDist = 0;
  private pinched = false;

  onTap: (sx: number, sy: number) => void = () => {};

  constructor(
    private canvas: HTMLCanvasElement,
    private sim: Simulation,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.occCanvas.width = this.fogCanvas.width = sim.grid.cols;
    this.occCanvas.height = this.fogCanvas.height = sim.grid.rows;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    window.addEventListener('resize', () => this.resize());
    this.bindInput();
  }

  /** Match backing store to CSS size x devicePixelRatio. Pointer maths uses CSS pixels only, so it never distorts. */
  resize(): void {
    this.dpr = window.devicePixelRatio || 1;
    const r = this.canvas.getBoundingClientRect();
    this.W = Math.max(1, r.width);
    this.H = Math.max(1, r.height);
    const bw = Math.max(1, Math.round(this.W * this.dpr));
    const bh = Math.max(1, Math.round(this.H * this.dpr));
    if (this.canvas.width !== bw) this.canvas.width = bw;
    if (this.canvas.height !== bh) this.canvas.height = bh;
  }

  screenToWorld(sx: number, sy: number): Vec2 {
    return {
      x: (sx - this.W / 2 - this.shift) / this.cam.zoom + this.cam.x,
      y: (sy - this.H / 2) / this.cam.zoom + this.cam.y,
    };
  }

  private minimapRect(): { x: number; y: number; w: number; h: number } | null {
    if (this.W < 640 || this.H < 360) return null;
    const w = 188;
    const h = Math.round((w * this.sim.map.height) / this.sim.map.width);
    const drawerOffset = Math.max(0, -this.shift * 2);
    const x = this.W - w - 14 - drawerOffset;
    if (x < 270) return null;
    return { x, y: this.H - h - 14, w, h };
  }

  minimapToWorld(sx: number, sy: number): Vec2 | null {
    const r = this.minimapRect();
    if (!r) return null;
    if (sx < r.x || sx > r.x + r.w || sy < r.y || sy > r.y + r.h) return null;
    return {
      x: ((sx - r.x) / r.w) * this.sim.map.width,
      y: ((sy - r.y) / r.h) * this.sim.map.height,
    };
  }

  private bindInput(): void {
    const c = this.canvas;
    const local = (e: PointerEvent | WheelEvent): { x: number; y: number } => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.cam.zoom = clamp(this.cam.zoom * Math.exp(-e.deltaY * 0.0015), MIN_ZOOM, MAX_ZOOM);
      },
      { passive: false },
    );

    c.addEventListener('pointerdown', (e) => {
      const p = local(e);
      this.pointers.set(e.pointerId, p);
      c.setPointerCapture(e.pointerId);
      if (this.pointers.size === 1) {
        this.downAt = { x: p.x, y: p.y, id: e.pointerId };
        this.pinched = false;
      } else if (this.pointers.size === 2) {
        const [a, b] = Array.from(this.pointers.values());
        this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        this.pinched = true;
        this.downAt = null;
      }
    });

    c.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, local(e));
      if (this.pointers.size === 2) {
        const [a, b] = Array.from(this.pointers.values());
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinchDist > 0) this.cam.zoom = clamp(this.cam.zoom * (d / this.pinchDist), MIN_ZOOM, MAX_ZOOM);
        this.pinchDist = d;
      }
    });

    const up = (e: PointerEvent): void => {
      const p = local(e);
      const d = this.downAt;
      this.pointers.delete(e.pointerId);
      if (d && d.id === e.pointerId && !this.pinched && Math.hypot(p.x - d.x, p.y - d.y) < 8) {
        this.onTap(p.x, p.y);
      }
      if (this.pointers.size === 0) this.downAt = null;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', (e) => {
      this.pointers.delete(e.pointerId);
      this.downAt = null;
    });
  }

  update(dt: number): void {
    const v = this.sim.vehicle;
    const c = v.centre();
    const look = clamp(v.v * 0.65, -3, 5.5);
    const tx = c.x + Math.cos(v.theta) * look;
    const ty = c.y + Math.sin(v.theta) * look;
    if (!this.camInit) {
      this.cam.x = tx;
      this.cam.y = ty;
      this.cam.zoom = clamp(Math.min(this.W, this.H) / 58, 7, 12.5);
      this.camInit = true;
    }
    const k = 1 - Math.exp(-dt * 4.0);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
    this.shift += (this.viewShiftTarget - this.shift) * (1 - Math.exp(-dt * 7));
  }

  draw(): void {
    if (window.devicePixelRatio !== this.dpr) this.resize();
    const ctx = this.ctx;
    const sim = this.sim;
    const z = this.cam.zoom;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.voidBg;
    ctx.fillRect(0, 0, this.W, this.H);

    ctx.save();
    ctx.translate(this.W / 2 + this.shift, this.H / 2);
    ctx.scale(z, z);
    ctx.translate(-this.cam.x, -this.cam.y);

    this.drawEnvironment(ctx);
    this.drawStationPads(ctx);
    this.drawTracks(ctx);
    if (this.layers.grid) this.drawOccupancy(ctx);
    this.drawBuildings(ctx);
    if (this.layers.fog) this.drawFog(ctx);
    this.drawStationLabels(ctx);
    if (this.layers.path) this.drawPath(ctx);
    if (this.layers.lidar) this.drawLidar(ctx);
    this.drawVehicle(ctx, sim.vehicle);
    if (this.layers.path && sim.lookahead && sim.mode === 'TRACKING') {
      this.drawLookahead(ctx, sim.lookahead);
    }

    ctx.restore();
    this.drawMinimap(ctx);
  }

  private visible(): { x0: number; y0: number; x1: number; y1: number } {
    const a = this.screenToWorld(0, 0);
    const b = this.screenToWorld(this.W, this.H);
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  }

  private drawEnvironment(ctx: CanvasRenderingContext2D): void {
    const m = this.sim.map;
    const z = this.cam.zoom;
    const vis = this.visible();

    // Base proving-ground tarmac slab
    ctx.fillStyle = C.ground;
    ctx.fillRect(0, 0, m.width, m.height);

    // Asphalt road network aligned with map corridors
    ctx.fillStyle = C.asphalt;
    // Perimeter ring corridors
    ctx.fillRect(2, 2, m.width - 4, 8.5);
    ctx.fillRect(2, m.height - 10.5, m.width - 4, 8.5);
    ctx.fillRect(6, 2, 18, m.height - 4);
    ctx.fillRect(149.5, 2, 8.5, m.height - 4);
    // Wide central autonomous boulevard
    ctx.fillRect(6, 36, m.width - 8, 28);
    // Vertical cross-avenues between building blocks
    ctx.fillRect(60, 2, 12, m.height - 4);
    ctx.fillRect(106, 2, 12, m.height - 4);

    // Subtle road shoulder lines
    ctx.strokeStyle = C.asphaltEdge;
    ctx.lineWidth = 0.16;
    ctx.beginPath();
    // Central boulevard edges
    ctx.moveTo(24, 36);
    ctx.lineTo(60, 36);
    ctx.moveTo(72, 36);
    ctx.lineTo(106, 36);
    ctx.moveTo(118, 36);
    ctx.lineTo(149.5, 36);
    ctx.moveTo(24, 64);
    ctx.lineTo(60, 64);
    ctx.moveTo(72, 64);
    ctx.lineTo(106, 64);
    ctx.moveTo(118, 64);
    ctx.lineTo(149.5, 64);
    ctx.stroke();

    // Dashed lane centerlines
    ctx.save();
    ctx.strokeStyle = C.laneDash;
    ctx.lineWidth = 0.22;
    ctx.setLineDash([2.2, 2.2]);
    ctx.beginPath();
    // Top & bottom ring centerlines
    ctx.moveTo(15, 6.25);
    ctx.lineTo(154, 6.25);
    ctx.moveTo(15, 93.75);
    ctx.lineTo(154, 93.75);
    // Left & right perimeter centerlines
    ctx.moveTo(15, 6.25);
    ctx.lineTo(15, 93.75);
    ctx.moveTo(153.75, 6.25);
    ctx.lineTo(153.75, 93.75);
    // Central boulevard dual-lane center guides
    ctx.moveTo(24, 41);
    ctx.lineTo(144, 41);
    ctx.moveTo(24, 59);
    ctx.lineTo(144, 59);
    // Cross-avenue centerlines
    ctx.moveTo(66, 11);
    ctx.lineTo(66, 89);
    ctx.moveTo(112, 11);
    ctx.lineTo(112, 89);
    ctx.stroke();
    ctx.restore();

    // Zebra crosswalks at key intersections
    const drawCrosswalk = (cx: number, cy: number, horizontal: boolean): void => {
      ctx.fillStyle = 'rgba(203, 213, 225, 0.14)';
      for (let i = -3; i <= 3; i++) {
        if (horizontal) {
          ctx.fillRect(cx + i * 1.4 - 0.35, cy - 1.1, 0.7, 2.2);
        } else {
          ctx.fillRect(cx - 1.1, cy + i * 1.4 - 0.35, 2.2, 0.7);
        }
      }
    };
    drawCrosswalk(66, 35.2, true);
    drawCrosswalk(66, 64.8, true);
    drawCrosswalk(112, 35.2, true);
    drawCrosswalk(112, 64.8, true);
    drawCrosswalk(25.2, 50, false);

    // Subtle tactical coordinate grid
    const x0 = Math.max(0, Math.floor(vis.x0 / 5) * 5);
    const x1 = Math.min(m.width, Math.ceil(vis.x1 / 5) * 5);
    const y0 = Math.max(0, Math.floor(vis.y0 / 5) * 5);
    const y1 = Math.min(m.height, Math.ceil(vis.y1 / 5) * 5);

    ctx.lineWidth = 1 / z;
    for (let x = x0; x <= x1; x += 5) {
      ctx.strokeStyle = x % 25 === 0 ? 'rgba(148,163,184,0.11)' : 'rgba(148,163,184,0.035)';
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y1);
      ctx.stroke();
    }
    for (let y = y0; y <= y1; y += 5) {
      ctx.strokeStyle = y % 25 === 0 ? 'rgba(148,163,184,0.11)' : 'rgba(148,163,184,0.035)';
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
    }

    // Perimeter boundary wall with subtle glowing outer border
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 0.45;
    ctx.strokeRect(0, 0, m.width, m.height);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 0.2;
    ctx.strokeRect(0.6, 0.6, m.width - 1.2, m.height - 1.2);

    // Coordinate ruler labels along outer edges
    ctx.fillStyle = 'rgba(148, 163, 184, 0.38)';
    ctx.font = `500 ${Math.max(0.85, 9.5 / z)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    for (let x = 0; x <= m.width; x += 25) {
      ctx.fillText(`${x}m`, x + 0.4, -0.6);
    }
    ctx.textBaseline = 'top';
    ctx.textAlign = 'right';
    for (let y = 0; y <= m.height; y += 25) {
      ctx.fillText(`${y}m`, -0.8, y + 0.2);
    }
  }

  private drawBuildings(ctx: CanvasRenderingContext2D): void {
    const blocks = this.sim.map.blocks;
    const pulse = 0.5 + 0.5 * Math.sin(this.sim.time * 3.2);
    let largeIdx = 0;

    for (const b of blocks) {
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      const isPylon = b.w <= 5 && b.h <= 5;
      const isIsland = b.w === 20 && b.h === 12;

      // Cast drop shadow
      const sh = isPylon ? 0.9 : isIsland ? 1.5 : 2.3;
      ctx.fillStyle = 'rgba(2, 6, 14, 0.58)';
      roundRectPath(ctx, b.x + sh, b.y + sh * 1.15, b.w, b.h, isPylon ? 0.5 : 1.0);
      ctx.fill();

      // Base footprint
      ctx.fillStyle = C.wallSide;
      ctx.strokeStyle = C.wallStroke;
      ctx.lineWidth = 0.22;
      roundRectPath(ctx, b.x, b.y, b.w, b.h, isPylon ? 0.45 : 0.9);
      ctx.fill();
      ctx.stroke();

      // Subtle 2.5D parallax roof offset
      const maxShift = isPylon ? 0.45 : isIsland ? 0.8 : 1.35;
      const dx = clamp((cx - this.cam.x) * 0.028, -maxShift, maxShift);
      const dy = clamp((cy - this.cam.y) * 0.028, -maxShift, maxShift);
      const rx = b.x + dx;
      const ry = b.y + dy;

      // Connect extruded corners for 2.5D side walls
      ctx.fillStyle = C.wallTop;
      ctx.beginPath();
      if (dx >= 0) {
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(rx, ry);
        ctx.lineTo(rx, ry + b.h);
        ctx.lineTo(b.x, b.y + b.h);
      } else {
        ctx.moveTo(b.x + b.w, b.y);
        ctx.lineTo(rx + b.w, ry);
        ctx.lineTo(rx + b.w, ry + b.h);
        ctx.lineTo(b.x + b.w, b.y + b.h);
      }
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#131d2e';
      ctx.beginPath();
      if (dy >= 0) {
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(rx, ry);
        ctx.lineTo(rx + b.w, ry);
        ctx.lineTo(b.x + b.w, b.y);
      } else {
        ctx.moveTo(b.x, b.y + b.h);
        ctx.lineTo(rx, ry + b.h);
        ctx.lineTo(rx + b.w, ry + b.h);
        ctx.lineTo(b.x + b.w, b.y + b.h);
      }
      ctx.closePath();
      ctx.fill();

      if (isPylon) {
        // Sensor test bollard / pylon
        roundRectPath(ctx, rx, ry, b.w, b.h, 0.45);
        ctx.fillStyle = '#1e293b';
        ctx.fill();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
        ctx.lineWidth = 0.2;
        ctx.stroke();

        // Pulsing amber beacon dot on top
        ctx.fillStyle = `rgba(251, 191, 36, ${0.45 + 0.5 * pulse})`;
        ctx.beginPath();
        ctx.arc(rx + b.w / 2, ry + b.h / 2, 0.5, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      if (isIsland) {
        // Central Telemetry Control Island
        roundRectPath(ctx, rx, ry, b.w, b.h, 1.0);
        ctx.fillStyle = '#142033';
        ctx.fill();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.48)';
        ctx.lineWidth = 0.22;
        ctx.stroke();

        // Recessed inner deck
        roundRectPath(ctx, rx + 1.2, ry + 1.2, b.w - 2.4, b.h - 2.4, 0.6);
        ctx.fillStyle = '#0d1625';
        ctx.fill();

        // Central telemetry radar ring
        const icx = rx + b.w / 2;
        const icy = ry + b.h / 2;
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.22 + 0.25 * pulse})`;
        ctx.lineWidth = 0.16;
        ctx.beginPath();
        ctx.arc(icx, icy, 2.6 + pulse * 0.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.font = '600 1.45px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('CONTROL CORE', icx, icy);
        continue;
      }

      // Large campus building roof
      roundRectPath(ctx, rx, ry, b.w, b.h, 0.9);
      ctx.fillStyle = C.roofTop;
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
      ctx.lineWidth = 0.22;
      ctx.stroke();

      // Recessed roof deck
      roundRectPath(ctx, rx + 1.4, ry + 1.4, b.w - 2.8, b.h - 2.8, 0.5);
      ctx.fillStyle = C.roofInner;
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
      ctx.lineWidth = 0.14;
      ctx.stroke();

      // Architectural rooftop details: solar panel strips + HVAC pods
      ctx.fillStyle = 'rgba(30, 58, 95, 0.38)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
      ctx.lineWidth = 0.1;
      for (let s = 0; s < 3; s++) {
        const px = rx + 3 + s * 5.2;
        const py = ry + 3;
        ctx.fillRect(px, py, 4.2, 5.2);
        ctx.strokeRect(px, py, 4.2, 5.2);
      }
      // HVAC unit boxes on lower-right roof
      ctx.fillStyle = '#1b283d';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.fillRect(rx + b.w - 7.5, ry + b.h - 6.2, 4.6, 3.2);
      ctx.strokeRect(rx + b.w - 7.5, ry + b.h - 6.2, 4.6, 3.2);

      // Subtle rooftop facility label
      const label = BUILDING_LABELS[largeIdx % BUILDING_LABELS.length];
      largeIdx++;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.32)';
      ctx.font = '600 1.6px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(label, rx + 2.6, ry + b.h - 2.6);
    }
  }

  private refreshGridCanvases(): void {
    const g = this.sim.grid;
    if (this.occVersion === g.version) return;
    this.occVersion = g.version;
    const occ = this.occCanvas.getContext('2d');
    const fog = this.fogCanvas.getContext('2d');
    if (!occ || !fog) return;
    const o = occ.createImageData(g.cols, g.rows);
    const f = fog.createImageData(g.cols, g.rows);
    for (let i = 0; i < g.data.length; i++) {
      const s = g.data[i];
      const p = i * 4;
      f.data[p] = 5;
      f.data[p + 1] = 8;
      f.data[p + 2] = 14;
      f.data[p + 3] = s === 0 ? 152 : 0;
      if (s === FREE) {
        o.data[p] = 56;
        o.data[p + 1] = 189;
        o.data[p + 2] = 248;
        o.data[p + 3] = 14;
      } else if (s === OCCUPIED) {
        o.data[p] = 52;
        o.data[p + 1] = 211;
        o.data[p + 2] = 153;
        o.data[p + 3] = 50;
      }
    }
    occ.putImageData(o, 0, 0);
    fog.putImageData(f, 0, 0);
  }

  private drawFog(ctx: CanvasRenderingContext2D): void {
    this.refreshGridCanvases();
    const m = this.sim.map;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fogCanvas, 0, 0, m.width, m.height);
  }

  private drawOccupancy(ctx: CanvasRenderingContext2D): void {
    this.refreshGridCanvases();
    const m = this.sim.map;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.occCanvas, 0, 0, m.width, m.height);
    ctx.imageSmoothingEnabled = true;
  }

  private drawStationPads(ctx: CanvasRenderingContext2D): void {
    const sim = this.sim;
    const pulse = 0.5 + 0.5 * Math.sin(sim.time * 4);

    for (const s of sim.map.stations) {
      const docked = sim.mode === 'DOCKED' && sim.currentStation === s.id;
      const targeted = (sim.mode === 'PLANNING' || sim.mode === 'TRACKING') && sim.goalStation === s.id;
      const x = s.x - s.bayW / 2;
      const y = s.y - s.bayH / 2;
      const colour = docked ? C.emerald : targeted ? C.cyan : 'rgba(148, 163, 184, 0.55)';

      // Glowing bay fill
      roundRectPath(ctx, x, y, s.bayW, s.bayH, 0.8);
      ctx.fillStyle = docked
        ? 'rgba(52, 211, 153, 0.16)'
        : targeted
          ? `rgba(56, 189, 248, ${0.1 + 0.1 * pulse})`
          : 'rgba(148, 163, 184, 0.06)';
      ctx.fill();

      // Subtle dashed inner perimeter
      ctx.strokeStyle = docked
        ? 'rgba(52, 211, 153, 0.45)'
        : targeted
          ? 'rgba(56, 189, 248, 0.5)'
          : 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 0.14;
      ctx.setLineDash([0.7, 0.5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Tactical corner L-brackets
      const cLen = 1.6;
      ctx.strokeStyle = colour;
      ctx.lineWidth = docked || targeted ? 0.28 : 0.2;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x, y + cLen);
      ctx.lineTo(x, y);
      ctx.lineTo(x + cLen, y);
      // Top-right
      ctx.moveTo(x + s.bayW - cLen, y);
      ctx.lineTo(x + s.bayW, y);
      ctx.lineTo(x + s.bayW, y + cLen);
      // Bottom-right
      ctx.moveTo(x + s.bayW, y + s.bayH - cLen);
      ctx.lineTo(x + s.bayW, y + s.bayH);
      ctx.lineTo(x + s.bayW - cLen, y + s.bayH);
      // Bottom-left
      ctx.moveTo(x + cLen, y + s.bayH);
      ctx.lineTo(x, y + s.bayH);
      ctx.lineTo(x, y + s.bayH - cLen);
      ctx.stroke();

      // Center docking reticle
      ctx.strokeStyle = docked
        ? 'rgba(52, 211, 153, 0.65)'
        : targeted
          ? 'rgba(56, 189, 248, 0.65)'
          : 'rgba(148, 163, 184, 0.32)';
      ctx.lineWidth = 0.14;
      ctx.beginPath();
      ctx.arc(s.x, s.y, docked ? 1.2 + 0.2 * pulse : 1.0, 0, Math.PI * 2);
      ctx.moveTo(s.x - 1.5, s.y);
      ctx.lineTo(s.x + 1.5, s.y);
      ctx.moveTo(s.x, s.y - 1.5);
      ctx.lineTo(s.x, s.y + 1.5);
      ctx.stroke();
    }
  }

  private drawStationLabels(ctx: CanvasRenderingContext2D): void {
    const sim = this.sim;
    const z = this.cam.zoom;
    const pulse = 0.5 + 0.5 * Math.sin(sim.time * 4.5);

    const fontPx = clamp(11 / z + 0.65, 1.15, 2.3);
    ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const s of sim.map.stations) {
      const docked = sim.mode === 'DOCKED' && sim.currentStation === s.id;
      const targeted = (sim.mode === 'PLANNING' || sim.mode === 'TRACKING') && sim.goalStation === s.id;
      const idx = stationOrder.indexOf(s.id);
      const label = `${String(idx).padStart(2, '0')} ${stationMeta[s.id].label.toUpperCase()}`;
      const metrics = ctx.measureText(label);
      const padX = fontPx * 0.65;
      const pillW = metrics.width + padX * 2;
      const pillH = fontPx * 1.65;
      const py = s.y - s.bayH / 2 - pillH / 2 - 0.85;

      roundRectPath(ctx, s.x - pillW / 2, py - pillH / 2, pillW, pillH, pillH * 0.35);
      ctx.fillStyle = docked
        ? 'rgba(6, 38, 28, 0.92)'
        : targeted
          ? 'rgba(8, 35, 56, 0.92)'
          : 'rgba(10, 15, 24, 0.86)';
      ctx.fill();
      ctx.strokeStyle = docked
        ? 'rgba(52, 211, 153, 0.85)'
        : targeted
          ? 'rgba(56, 189, 248, 0.85)'
          : 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = Math.max(0.1, 1 / z);
      ctx.stroke();

      ctx.fillStyle = docked ? '#6ee7b7' : targeted ? '#7dd3fc' : '#cbd5e1';
      ctx.fillText(label, s.x, py + fontPx * 0.04);
    }

    // Clicked free waypoint beacon
    if (sim.goal && (sim.mode === 'PLANNING' || sim.mode === 'TRACKING') && !sim.goalStation) {
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.4 + 0.45 * pulse})`;
      ctx.lineWidth = Math.max(0.14, 1.4 / z);
      ctx.beginPath();
      ctx.arc(sim.goal.x, sim.goal.y, 1.1 + 0.55 * pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = C.cyan;
      ctx.beginPath();
      ctx.arc(sim.goal.x, sim.goal.y, 0.55, 0, Math.PI * 2);
      ctx.moveTo(sim.goal.x - 1.7, sim.goal.y);
      ctx.lineTo(sim.goal.x + 1.7, sim.goal.y);
      ctx.moveTo(sim.goal.x, sim.goal.y - 1.7);
      ctx.lineTo(sim.goal.x, sim.goal.y + 1.7);
      ctx.stroke();
    }
  }

  private drawTracks(ctx: CanvasRenderingContext2D): void {
    const tr = this.sim.tracks;
    const now = this.sim.time;
    ctx.lineWidth = 0.22;
    ctx.lineCap = 'round';
    for (let i = 1; i < tr.length; i++) {
      const a = tr[i - 1];
      const b = tr[i];
      if (Math.hypot(b.lx - a.lx, b.ly - a.ly) > 1.8) continue;
      const alpha = clamp(1 - (now - b.t) / 28, 0, 1) * 0.34;
      if (alpha <= 0.01) continue;
      ctx.strokeStyle = `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(a.lx, a.ly);
      ctx.lineTo(b.lx, b.ly);
      ctx.moveTo(a.rx, a.ry);
      ctx.lineTo(b.rx, b.ry);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  private drawPath(ctx: CanvasRenderingContext2D): void {
    const p = this.sim.path;
    if (!p || p.points.length < 2) return;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Outer ambient cyan ribbon
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(p.points[0].x, p.points[0].y);
    for (let i = 1; i < p.points.length; i++) ctx.lineTo(p.points[i].x, p.points[i].y);
    ctx.stroke();

    // Crisp solid core
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = 0.24;
    ctx.stroke();

    // Animated flowing directional pulses
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 0.18;
    ctx.setLineDash([1.1, 2.4]);
    ctx.lineDashOffset = -this.sim.time * 7.5;
    ctx.stroke();
    ctx.restore();
  }

  private drawLookahead(ctx: CanvasRenderingContext2D, t: Vec2): void {
    const c = this.sim.vehicle.centre();
    ctx.save();
    // Tether from vehicle to Pure Pursuit target
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.38)';
    ctx.lineWidth = 0.11;
    ctx.setLineDash([0.5, 0.5]);
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = C.cyan;
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 0.09;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 1.05, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawLidar(ctx: CanvasRenderingContext2D): void {
    const s = this.sim.scan;
    const sweepAngle = (this.sim.time * 2.6) % (Math.PI * 2);

    ctx.save();
    // Subtle concentric LiDAR range rings
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.08)';
    ctx.lineWidth = 0.1;
    for (const r of [10, 20, 30]) {
      ctx.beginPath();
      ctx.arc(s.ox, s.oy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rotating volumetric radar sweep wedge
    const sweepGrad = ctx.createRadialGradient(s.ox, s.oy, 1, s.ox, s.oy, 28);
    sweepGrad.addColorStop(0, 'rgba(52, 211, 153, 0.16)');
    sweepGrad.addColorStop(0.65, 'rgba(56, 189, 248, 0.05)');
    sweepGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = sweepGrad;
    ctx.beginPath();
    ctx.moveTo(s.ox, s.oy);
    ctx.arc(s.ox, s.oy, 28, sweepAngle - 0.65, sweepAngle);
    ctx.closePath();
    ctx.fill();

    // Subtle ray lines
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.065)';
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    for (let i = 0; i < s.count; i++) {
      ctx.moveTo(s.ox, s.oy);
      ctx.lineTo(s.ex[i], s.ey[i]);
    }
    ctx.stroke();

    // Glowing point-cloud returns
    ctx.fillStyle = 'rgba(52, 211, 153, 0.25)';
    ctx.beginPath();
    for (let i = 0; i < s.count; i++) {
      if (!s.hit[i]) continue;
      ctx.moveTo(s.ex[i] + 0.42, s.ey[i]);
      ctx.arc(s.ex[i], s.ey[i], 0.42, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.fillStyle = '#6ee7b7';
    ctx.beginPath();
    for (let i = 0; i < s.count; i++) {
      if (!s.hit[i]) continue;
      ctx.moveTo(s.ex[i] + 0.2, s.ey[i]);
      ctx.arc(s.ex[i], s.ey[i], 0.2, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  private drawVehicle(ctx: CanvasRenderingContext2D, v: Vehicle): void {
    const p = v.p;
    const mode = this.sim.mode;
    const accent = mode === 'TELEOP' ? C.amber : mode === 'DOCKED' ? C.emerald : C.cyan;
    const frontX = p.wheelbase + p.frontOverhang;
    const rearX = -p.rearOverhang;
    const totalLen = p.rearOverhang + frontX;
    const hw = p.width / 2;
    const cx = (frontX + rearX) / 2;

    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.rotate(v.theta);

    // Dual volumetric headlight cones
    const drawHeadlight = (ly: number): void => {
      const grad = ctx.createLinearGradient(frontX, ly, frontX + 13, ly);
      grad.addColorStop(0, 'rgba(224, 242, 254, 0.28)');
      grad.addColorStop(0.5, 'rgba(186, 230, 253, 0.09)');
      grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(frontX - 0.1, ly - 0.25);
      ctx.lineTo(frontX + 13, ly - 3.4);
      ctx.lineTo(frontX + 13, ly + 3.4);
      ctx.lineTo(frontX - 0.1, ly + 0.25);
      ctx.closePath();
      ctx.fill();
    };
    drawHeadlight(-hw + 0.45);
    drawHeadlight(hw - 0.45);

    // Soft ground contact shadow
    ctx.fillStyle = 'rgba(2, 6, 14, 0.62)';
    roundRectPath(ctx, rearX - 0.15, -hw - 0.08, totalLen + 0.45, p.width + 0.35, 0.65);
    ctx.fill();

    // Wheels with Ackermann front steering angle
    const drawWheel = (x: number, y: number, a: number): void => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.fillStyle = '#090e17';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 0.06;
      roundRectPath(ctx, -0.45, -0.19, 0.9, 0.38, 0.1);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawWheel(0, -hw, 0);
    drawWheel(0, hw, 0);
    drawWheel(p.wheelbase, -hw, v.delta);
    drawWheel(p.wheelbase, hw, v.delta);

    // Main sculpted EV chassis body
    roundRectPath(ctx, rearX, -hw + 0.1, totalLen, p.width - 0.2, 0.58);
    ctx.fillStyle = '#182438';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 0.14;
    ctx.stroke();

    // Subtle hood contour & metallic center deck
    roundRectPath(ctx, rearX + 0.3, -hw + 0.28, totalLen - 0.65, p.width - 0.56, 0.38);
    ctx.fillStyle = '#1f2e47';
    ctx.fill();

    // Panoramic cabin glass (windshield + rear glass)
    roundRectPath(ctx, 0.25, -hw + 0.38, 2.35, p.width - 0.76, 0.32);
    ctx.fillStyle = '#09111e';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
    ctx.lineWidth = 0.07;
    ctx.stroke();

    // Windshield highlight glint
    ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
    roundRectPath(ctx, 1.85, -hw + 0.46, 0.58, p.width - 0.92, 0.18);
    ctx.fill();

    // Side mirrors
    ctx.fillStyle = '#1f2e47';
    ctx.fillRect(1.85, -hw - 0.16, 0.26, 0.26);
    ctx.fillRect(1.85, hw - 0.1, 0.26, 0.26);

    // Mode-colored LED accent strips along chassis flanks
    ctx.fillStyle = accent;
    ctx.fillRect(0.4, -hw + 0.14, 1.8, 0.08);
    ctx.fillRect(0.4, hw - 0.22, 1.8, 0.08);

    // Front LED headlights
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(frontX - 0.24, -hw + 0.24, 0.24, 0.42);
    ctx.fillRect(frontX - 0.24, hw - 0.66, 0.24, 0.42);

    // Rear brake / reverse lamps
    const reversing = v.v < -0.15;
    const braking = Math.abs(v.v) < 0.25 || this.sim.keys.brake;
    ctx.fillStyle = reversing ? '#f8fafc' : braking ? '#ff4d6d' : '#f87171';
    ctx.fillRect(rearX, -hw + 0.24, 0.18, 0.42);
    ctx.fillRect(rearX, hw - 0.66, 0.18, 0.42);
    if (braking && !reversing) {
      ctx.fillStyle = 'rgba(248, 113, 113, 0.28)';
      ctx.beginPath();
      ctx.arc(rearX - 0.1, -hw + 0.45, 0.55, 0, Math.PI * 2);
      ctx.arc(rearX - 0.1, hw - 0.45, 0.55, 0, Math.PI * 2);
      ctx.fill();
    }

    // Forward heading telemetry vector
    ctx.strokeStyle = accent;
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.moveTo(frontX + 0.2, 0);
    ctx.lineTo(frontX + 2.2, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(frontX + 2.35, 0);
    ctx.lineTo(frontX + 1.85, -0.32);
    ctx.lineTo(frontX + 1.85, 0.32);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();

    // Spinning rooftop LiDAR dome puck
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(cx, 0, 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = C.emerald;
    ctx.lineWidth = 0.1;
    ctx.stroke();

    const spin = this.sim.time * 6;
    ctx.strokeStyle = '#6ee7b7';
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    ctx.arc(cx, 0, 0.24, spin, spin + Math.PI * 0.7);
    ctx.stroke();

    ctx.restore();
  }

  private drawMinimap(ctx: CanvasRenderingContext2D): void {
    const r = this.minimapRect();
    if (!r) return;
    const m = this.sim.map;
    const sx = r.w / m.width;
    const sy = r.h / m.height;

    ctx.save();
    roundRectPath(ctx, r.x, r.y, r.w, r.h, 10);
    ctx.fillStyle = 'rgba(9, 14, 22, 0.86)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Clip inner map drawing
    ctx.save();
    roundRectPath(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 9);
    ctx.clip();

    // Occupancy silhouette
    this.refreshGridCanvases();
    ctx.globalAlpha = 0.65;
    ctx.drawImage(this.occCanvas, r.x, r.y, r.w, r.h);
    ctx.globalAlpha = 1;

    // Building blocks
    ctx.fillStyle = 'rgba(51, 65, 85, 0.78)';
    for (const b of m.blocks) {
      ctx.fillRect(r.x + b.x * sx, r.y + b.y * sy, Math.max(1.5, b.w * sx), Math.max(1.5, b.h * sy));
    }

    // Planned path on minimap
    const path = this.sim.path;
    if (path && path.points.length > 1) {
      ctx.strokeStyle = C.cyan;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(r.x + path.points[0].x * sx, r.y + path.points[0].y * sy);
      for (let i = 1; i < path.points.length; i++) {
        ctx.lineTo(r.x + path.points[i].x * sx, r.y + path.points[i].y * sy);
      }
      ctx.stroke();
    }

    // Station dots
    for (const st of m.stations) {
      const docked = this.sim.mode === 'DOCKED' && this.sim.currentStation === st.id;
      const targeted = (this.sim.mode === 'PLANNING' || this.sim.mode === 'TRACKING') && this.sim.goalStation === st.id;
      ctx.fillStyle = docked ? C.emerald : targeted ? C.cyan : 'rgba(148, 163, 184, 0.75)';
      ctx.beginPath();
      ctx.arc(r.x + st.x * sx, r.y + st.y * sy, docked || targeted ? 3.2 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Vehicle heading arrow
    const vc = this.sim.vehicle.centre();
    const vx = r.x + vc.x * sx;
    const vy = r.y + vc.y * sy;
    ctx.save();
    ctx.translate(vx, vy);
    ctx.rotate(this.sim.vehicle.theta);
    ctx.fillStyle = this.sim.mode === 'TELEOP' ? C.amber : '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(5.5, 0);
    ctx.lineTo(-3.5, -3.2);
    ctx.lineTo(-2.0, 0);
    ctx.lineTo(-3.5, 3.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();

    // Subtle minimap header tag
    ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
    ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('RADAR MAP', r.x + 8, r.y + 6);
    ctx.restore();
  }
}
