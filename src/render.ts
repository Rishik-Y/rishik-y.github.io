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
  bg: '#0b0f14',
  cyan: '#38bdf8',
  emerald: '#34d399',
  amber: '#fbbf24',
  wall: '#334155',
  block: '#111827',
  text: '#94a3b8',
};

const MIN_ZOOM = 3;
const MAX_ZOOM = 26;

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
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

  private bindInput(): void {
    const c = this.canvas;
    const local = (e: PointerEvent | WheelEvent): { x: number; y: number } => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.cam.zoom = clamp(this.cam.zoom * Math.exp(-e.deltaY * 0.0015), MIN_ZOOM, MAX_ZOOM);
    }, { passive: false });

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
    const look = clamp(v.v * 0.7, -3, 5);
    const tx = c.x + Math.cos(v.theta) * look;
    const ty = c.y + Math.sin(v.theta) * look;
    if (!this.camInit) {
      this.cam.x = tx;
      this.cam.y = ty;
      this.cam.zoom = clamp(Math.min(this.W, this.H) / 60, 6, 12);
      this.camInit = true;
    }
    const k = 1 - Math.exp(-dt * 3.5);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
    this.shift += (this.viewShiftTarget - this.shift) * (1 - Math.exp(-dt * 6));
  }

  draw(): void {
    if (window.devicePixelRatio !== this.dpr) this.resize();
    const ctx = this.ctx;
    const sim = this.sim;
    const z = this.cam.zoom;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, this.W, this.H);

    ctx.save();
    ctx.translate(this.W / 2 + this.shift, this.H / 2);
    ctx.scale(z, z);
    ctx.translate(-this.cam.x, -this.cam.y);

    this.drawGrid(ctx);
    this.drawWalls(ctx);
    if (this.layers.fog) this.drawFog(ctx);
    if (this.layers.grid) this.drawOccupancy(ctx);
    this.drawStations(ctx);
    this.drawTracks(ctx);
    if (this.layers.path) this.drawPath(ctx);
    if (this.layers.lidar) this.drawLidar(ctx);
    this.drawVehicle(ctx, sim.vehicle);
    if (this.layers.path && sim.lookahead && sim.mode === 'TRACKING') this.drawLookahead(ctx, sim.lookahead);
    ctx.restore();
  }

  private visible(): { x0: number; y0: number; x1: number; y1: number } {
    const a = this.screenToWorld(0, 0);
    const b = this.screenToWorld(this.W, this.H);
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  }

  private drawGrid(ctx: CanvasRenderingContext2D): void {
    const m = this.sim.map;
    const z = this.cam.zoom;
    const vis = this.visible();
    const x0 = Math.max(0, Math.floor(vis.x0 / 5) * 5);
    const x1 = Math.min(m.width, Math.ceil(vis.x1 / 5) * 5);
    const y0 = Math.max(0, Math.floor(vis.y0 / 5) * 5);
    const y1 = Math.min(m.height, Math.ceil(vis.y1 / 5) * 5);

    ctx.fillStyle = '#0e141b';
    ctx.fillRect(0, 0, m.width, m.height);

    ctx.lineWidth = 1 / z;
    for (let x = x0; x <= x1; x += 5) {
      ctx.strokeStyle = x % 25 === 0 ? 'rgba(148,163,184,0.16)' : 'rgba(148,163,184,0.06)';
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y1);
      ctx.stroke();
    }
    for (let y = y0; y <= y1; y += 5) {
      ctx.strokeStyle = y % 25 === 0 ? 'rgba(148,163,184,0.16)' : 'rgba(148,163,184,0.06)';
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(148,163,184,0.45)';
    ctx.font = `${10 / z}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    for (let x = Math.ceil(x0 / 25) * 25; x <= x1; x += 25) ctx.fillText(`${x}m`, x + 0.4, y0 + 0.4);
    for (let y = Math.ceil(y0 / 25) * 25; y <= y1; y += 25) if (y > 0) ctx.fillText(`${y}m`, x0 + 0.4, y + 0.4);
  }

  private drawWalls(ctx: CanvasRenderingContext2D): void {
    const m = this.sim.map;
    ctx.fillStyle = C.block;
    ctx.strokeStyle = C.wall;
    ctx.lineWidth = 2 / this.cam.zoom + 0.15;
    ctx.lineJoin = 'round';
    for (const b of m.blocks) {
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeRect(b.x, b.y, b.w, b.h);
    }
    ctx.strokeStyle = '#475569';
    ctx.strokeRect(0, 0, m.width, m.height);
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
      f.data[p] = 11;
      f.data[p + 1] = 15;
      f.data[p + 2] = 20;
      f.data[p + 3] = s === 0 ? 165 : 0;
      if (s === FREE) {
        o.data[p] = 56;
        o.data[p + 1] = 189;
        o.data[p + 2] = 248;
        o.data[p + 3] = 16;
      } else if (s === OCCUPIED) {
        o.data[p] = 52;
        o.data[p + 1] = 211;
        o.data[p + 2] = 153;
        o.data[p + 3] = 120;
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

  private drawStations(ctx: CanvasRenderingContext2D): void {
    const sim = this.sim;
    const z = this.cam.zoom;
    const pulse = 0.5 + 0.5 * Math.sin(sim.time * 4);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const s of sim.map.stations) {
      const docked = sim.mode === 'DOCKED' && sim.currentStation === s.id;
      const targeted = (sim.mode === 'PLANNING' || sim.mode === 'TRACKING') && sim.goalStation === s.id;
      const x = s.x - s.bayW / 2;
      const y = s.y - s.bayH / 2;
      const colour = docked ? C.emerald : targeted ? C.cyan : '#64748b';

      ctx.fillStyle = docked ? 'rgba(52,211,153,0.16)' : targeted ? `rgba(56,189,248,${0.08 + 0.1 * pulse})` : 'rgba(100,116,139,0.07)';
      ctx.fillRect(x, y, s.bayW, s.bayH);
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1.5 / z;
      ctx.setLineDash([0.8, 0.5]);
      ctx.strokeRect(x, y, s.bayW, s.bayH);
      ctx.setLineDash([]);

      ctx.strokeStyle = colour;
      ctx.lineWidth = 1.2 / z;
      ctx.beginPath();
      ctx.moveTo(s.x - 1, s.y);
      ctx.lineTo(s.x + 1, s.y);
      ctx.moveTo(s.x, s.y - 1);
      ctx.lineTo(s.x, s.y + 1);
      ctx.stroke();

      const idx = stationOrder.indexOf(s.id);
      ctx.fillStyle = docked ? C.emerald : targeted ? C.cyan : '#94a3b8';
      ctx.font = `600 ${12 / z + 0.55}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillText(`${String(idx).padStart(2, '0')} ${stationMeta[s.id].label.toUpperCase()}`, s.x, y - 0.7);
    }

    if (sim.goal && (sim.mode === 'PLANNING' || sim.mode === 'TRACKING') && !sim.goalStation) {
      ctx.strokeStyle = C.cyan;
      ctx.lineWidth = 1.5 / z;
      ctx.beginPath();
      ctx.arc(sim.goal.x, sim.goal.y, 0.9 + 0.3 * pulse, 0, Math.PI * 2);
      ctx.moveTo(sim.goal.x - 1.6, sim.goal.y);
      ctx.lineTo(sim.goal.x + 1.6, sim.goal.y);
      ctx.moveTo(sim.goal.x, sim.goal.y - 1.6);
      ctx.lineTo(sim.goal.x, sim.goal.y + 1.6);
      ctx.stroke();
    }
  }

  private drawTracks(ctx: CanvasRenderingContext2D): void {
    const tr = this.sim.tracks;
    const now = this.sim.time;
    ctx.lineWidth = 0.14;
    ctx.lineCap = 'round';
    for (let i = 1; i < tr.length; i++) {
      const a = tr[i - 1];
      const b = tr[i];
      if (Math.hypot(b.lx - a.lx, b.ly - a.ly) > 1.5) continue;
      const alpha = clamp(1 - (now - b.t) / 25, 0, 1) * 0.45;
      if (alpha <= 0.01) continue;
      ctx.strokeStyle = `rgba(148,163,184,${alpha.toFixed(3)})`;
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
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(56,189,248,0.22)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(p.points[0].x, p.points[0].y);
    for (let i = 1; i < p.points.length; i++) ctx.lineTo(p.points[i].x, p.points[i].y);
    ctx.stroke();
    ctx.strokeStyle = C.cyan;
    ctx.lineWidth = 0.24;
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  private drawLookahead(ctx: CanvasRenderingContext2D, t: Vec2): void {
    ctx.fillStyle = C.cyan;
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(56,189,248,0.5)';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 1.1, 0, Math.PI * 2);
    ctx.stroke();
  }

  private drawLidar(ctx: CanvasRenderingContext2D): void {
    const s = this.sim.scan;
    ctx.strokeStyle = 'rgba(52,211,153,0.07)';
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    for (let i = 0; i < s.count; i++) {
      ctx.moveTo(s.ox, s.oy);
      ctx.lineTo(s.ex[i], s.ey[i]);
    }
    ctx.stroke();
    ctx.fillStyle = C.emerald;
    ctx.shadowColor = C.emerald;
    ctx.shadowBlur = 6;
    ctx.beginPath();
    for (let i = 0; i < s.count; i++) {
      if (!s.hit[i]) continue;
      ctx.moveTo(s.ex[i] + 0.2, s.ey[i]);
      ctx.arc(s.ex[i], s.ey[i], 0.2, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  private drawVehicle(ctx: CanvasRenderingContext2D, v: Vehicle): void {
    const p = v.p;
    const mode = this.sim.mode;
    const accent = mode === 'TELEOP' ? C.amber : mode === 'DOCKED' ? C.emerald : C.cyan;
    const frontX = p.wheelbase + p.frontOverhang;
    const hw = p.width / 2;

    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.rotate(v.theta);

    const g = ctx.createLinearGradient(frontX, 0, frontX + 10, 0);
    g.addColorStop(0, 'rgba(253,230,138,0.22)');
    g.addColorStop(1, 'rgba(253,230,138,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(frontX, -0.7);
    ctx.lineTo(frontX + 10, -4.5);
    ctx.lineTo(frontX + 10, 4.5);
    ctx.lineTo(frontX, 0.7);
    ctx.closePath();
    ctx.fill();

    const wheel = (x: number, y: number, a: number): void => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.fillStyle = '#0b1220';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 0.05;
      ctx.fillRect(-0.42, -0.17, 0.84, 0.34);
      ctx.strokeRect(-0.42, -0.17, 0.84, 0.34);
      ctx.restore();
    };
    wheel(0, -hw, 0);
    wheel(0, hw, 0);
    wheel(p.wheelbase, -hw, v.delta);
    wheel(p.wheelbase, hw, v.delta);

    roundRectPath(ctx, -p.rearOverhang, -hw + 0.12, p.rearOverhang + frontX, p.width - 0.24, 0.5);
    ctx.fillStyle = '#172033';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 0.12;
    ctx.stroke();

    ctx.fillStyle = 'rgba(148,163,184,0.18)';
    roundRectPath(ctx, 0.5, -hw + 0.4, 2.2, p.width - 0.8, 0.3);
    ctx.fill();

    ctx.fillStyle = '#fde68a';
    ctx.fillRect(frontX - 0.25, -hw + 0.2, 0.25, 0.4);
    ctx.fillRect(frontX - 0.25, hw - 0.6, 0.25, 0.4);
    ctx.fillStyle = '#f87171';
    ctx.fillRect(-p.rearOverhang, -hw + 0.2, 0.15, 0.4);
    ctx.fillRect(-p.rearOverhang, hw - 0.6, 0.15, 0.4);

    const cx = (p.wheelbase + p.frontOverhang - p.rearOverhang) / 2;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(frontX + 2.2, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(frontX + 2.2, 0);
    ctx.lineTo(frontX + 1.7, -0.35);
    ctx.lineTo(frontX + 1.7, 0.35);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();

    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(cx, 0, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = C.emerald;
    ctx.lineWidth = 0.08;
    ctx.stroke();

    ctx.restore();
  }
}
