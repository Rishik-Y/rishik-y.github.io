import type { StationId } from './data/resume';
import { clamp } from './sim/math';

export interface TrackMilestone {
  id: StationId;
  label: string;
  progress: number;
}

export type TrackMode = 'IDLE' | 'CRUISE' | 'REVERSE' | 'AUTOPILOT';

export interface TrackTelemetry {
  distM: number;
  velocityMs: number;
  pitchDeg: number;
  mode: TrackMode;
}

const TRACK_LENGTH_M = 120;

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

export class TrackRenderer {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private W = 1;
  private H = 1;

  private milestones: TrackMilestone[] = [];
  private activeId: StationId = 'overview';
  private targetP = 0;
  private p = 0;
  private vel = 0;
  private time = 0;
  private wheelAngle = 0;
  private scanDir = 1;
  private autoScrolling = false;

  // 2D spring-damper chassis suspension state
  private pitchOffset = 0;
  private pitchVel = 0;
  private heave = 0;
  private heaveVel = 0;

  private dragging = false;
  private hoverX: number | null = null;

  onSeek: (progress: number, smooth: boolean) => void = () => {};

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    window.addEventListener('resize', () => this.resize());
    this.bindInput();
  }

  setMilestones(list: TrackMilestone[]): void {
    this.milestones = list;
  }

  setTargetProgress(progress: number, autoScrolling: boolean): void {
    this.targetP = clamp(progress, 0, 1);
    this.autoScrolling = autoScrolling;
  }

  setActiveStation(id: StationId): void {
    this.activeId = id;
  }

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

  private padX(): number {
    return clamp(this.W * 0.055, 28, 68);
  }

  private trackWidth(): number {
    return Math.max(1, this.W - this.padX() * 2);
  }

  private progressToX(p: number): number {
    return this.padX() + clamp(p, 0, 1) * this.trackWidth();
  }

  private xToProgress(sx: number): number {
    return clamp((sx - this.padX()) / this.trackWidth(), 0, 1);
  }

  /** Smooth rolling proving-ground elevation curve in canvas pixels. */
  private terrainY(nx: number): number {
    const base = this.H * 0.74;
    const amp = Math.min(10.5, this.H * 0.11);
    const wave =
      Math.sin(nx * Math.PI * 3.4 + 0.35) * 0.52 +
      Math.sin(nx * Math.PI * 7.8 - 0.9) * 0.26 +
      Math.cos(nx * Math.PI * 1.9) * 0.22;
    return base - wave * amp;
  }

  private terrainSlope(nx: number): number {
    const eps = 0.004;
    const x1 = this.progressToX(clamp(nx - eps, 0, 1));
    const x2 = this.progressToX(clamp(nx + eps, 0, 1));
    const y1 = this.terrainY(clamp(nx - eps, 0, 1));
    const y2 = this.terrainY(clamp(nx + eps, 0, 1));
    return Math.atan2(y2 - y1, Math.max(1, x2 - x1));
  }

  private bindInput(): void {
    const c = this.canvas;
    const localX = (e: PointerEvent): number => e.clientX - c.getBoundingClientRect().left;

    const pickTarget = (sx: number): number => {
      for (const m of this.milestones) {
        if (Math.abs(sx - this.progressToX(m.progress)) < 24) return m.progress;
      }
      return this.xToProgress(sx);
    };

    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.dragging = true;
      const sx = localX(e);
      this.hoverX = sx;
      this.onSeek(pickTarget(sx), true);
    });

    c.addEventListener('pointermove', (e) => {
      const sx = localX(e);
      this.hoverX = sx;
      if (this.dragging) {
        this.onSeek(this.xToProgress(sx), false);
      }
    });

    const endDrag = (): void => {
      this.dragging = false;
    };
    c.addEventListener('pointerup', endDrag);
    c.addEventListener('pointercancel', endDrag);
    c.addEventListener('pointerleave', () => {
      this.hoverX = null;
    });
  }

  update(rawDt: number): TrackTelemetry {
    const dt = clamp(rawDt, 0.001, 0.05);
    this.time += dt;

    const prevP = this.p;
    const follow = 1 - Math.exp(-dt * 18);
    this.p += (this.targetP - this.p) * follow;
    if (Math.abs(this.targetP - this.p) < 0.00012) {
      this.p = this.targetP;
    }

    const prevVel = this.vel;
    const instantVel = ((this.p - prevP) * TRACK_LENGTH_M) / dt;
    this.vel += (instantVel - this.vel) * (1 - Math.exp(-dt * 16));
    if (Math.abs(this.vel) < 0.06 && Math.abs(this.targetP - this.p) < 0.0003) {
      this.vel = 0;
    }

    const accel = clamp((this.vel - prevVel) / dt, -55, 55);

    // Spring-damper suspension: pitch squat/dive on accel + subtle terrain heave
    const targetPitch = clamp(-accel * 0.0022, -0.14, 0.14);
    const pitchAcc = (targetPitch - this.pitchOffset) * 115 - this.pitchVel * 14;
    this.pitchVel += pitchAcc * dt;
    this.pitchOffset = clamp(this.pitchOffset + this.pitchVel * dt, -0.16, 0.16);

    const bumpForce = Math.abs(this.vel) > 0.4 ? Math.sin(this.p * 95) * clamp(Math.abs(this.vel) * 0.09, 0, 1.8) : 0;
    const heaveAcc = (bumpForce - this.heave) * 140 - this.heaveVel * 16;
    this.heaveVel += heaveAcc * dt;
    this.heave = clamp(this.heave + this.heaveVel * dt, -3.5, 3.5);

    this.wheelAngle += (this.vel * dt) / 0.36;

    // Smoothly orient LiDAR forward when cruising/idle, rear-biased while reversing
    const desiredDir = this.vel < -0.5 ? -1 : 1;
    this.scanDir += (desiredDir - this.scanDir) * (1 - Math.exp(-dt * 10));

    let mode: TrackMode = 'IDLE';
    if (Math.abs(this.vel) >= 0.25) {
      if (this.autoScrolling) mode = 'AUTOPILOT';
      else if (this.vel < 0) mode = 'REVERSE';
      else mode = 'CRUISE';
    }

    const slope = this.terrainSlope(this.p);
    return {
      distM: this.p * TRACK_LENGTH_M,
      velocityMs: this.vel,
      pitchDeg: (-(slope + this.pitchOffset) * 180) / Math.PI,
      mode,
    };
  }

  draw(): void {
    if (window.devicePixelRatio !== this.dpr) this.resize();
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Deep atmospheric backdrop
    const sky = ctx.createLinearGradient(0, 0, 0, this.H);
    sky.addColorStop(0, '#070b12');
    sky.addColorStop(1, '#0c1422');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, this.W, this.H);

    this.drawParallaxBackdrop(ctx);
    this.drawTerrainAndRoad(ctx);
    this.drawMilestones(ctx);
    this.drawLidarAndVehicle(ctx);
  }

  private drawParallaxBackdrop(ctx: CanvasRenderingContext2D): void {
    // Subtle horizontal technical elevation grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 18; y < this.H; y += 22) {
      ctx.moveTo(0, y);
      ctx.lineTo(this.W, y);
    }
    ctx.stroke();

    // Far parallax ridge silhouette
    const shift1 = this.p * 42;
    ctx.fillStyle = 'rgba(30, 41, 59, 0.28)';
    ctx.beginPath();
    ctx.moveTo(0, this.H);
    for (let x = 0; x <= this.W + 16; x += 16) {
      const u = (x + shift1) * 0.008;
      const y = this.H * 0.56 - Math.sin(u) * 10 - Math.cos(u * 2.1) * 5;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(this.W, this.H);
    ctx.closePath();
    ctx.fill();

    // Subtle mid-ground research skyline silhouettes
    const shift2 = this.p * 78;
    ctx.fillStyle = 'rgba(15, 23, 38, 0.52)';
    const spacing = 86;
    for (let i = -1; i <= Math.ceil(this.W / spacing) + 2; i++) {
      const bx = i * spacing - (shift2 % spacing);
      const bh = 12 + ((i * 37) & 15);
      const bw = 20 + ((i * 19) & 15);
      ctx.fillRect(bx, this.H * 0.72 - bh, bw, bh + 12);
    }
  }

  private drawTerrainAndRoad(ctx: CanvasRenderingContext2D): void {
    const pad = this.padX();
    const tw = this.trackWidth();
    const carX = this.progressToX(this.p);
    const step = 4;

    // Filled terrain profile beneath road
    const fillGrad = ctx.createLinearGradient(0, this.H * 0.6, 0, this.H);
    fillGrad.addColorStop(0, '#121d2f');
    fillGrad.addColorStop(1, '#070c14');
    ctx.fillStyle = fillGrad;
    ctx.beginPath();
    ctx.moveTo(0, this.H);
    for (let x = 0; x <= this.W + step; x += step) {
      const nx = clamp((x - pad) / tw, -0.1, 1.1);
      ctx.lineTo(x, this.terrainY(nx));
    }
    ctx.lineTo(this.W, this.H);
    ctx.closePath();
    ctx.fill();

    // Base road asphalt ribbon
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    for (let x = 0; x <= this.W + step; x += step) {
      const nx = clamp((x - pad) / tw, -0.1, 1.1);
      const y = this.terrainY(nx);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Explored glowing cyan-to-emerald progress ribbon behind vehicle
    const progGrad = ctx.createLinearGradient(pad, 0, Math.max(pad + 1, carX), 0);
    progGrad.addColorStop(0, 'rgba(56, 189, 248, 0.72)');
    progGrad.addColorStop(1, '#34d399');
    ctx.strokeStyle = progGrad;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = pad; x <= carX; x += step) {
      const nx = (x - pad) / tw;
      const y = this.terrainY(nx);
      if (x === pad) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(carX, this.terrainY(this.p));
    ctx.stroke();

    // Subtle dashed lane marks just below road surface
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.24)';
    ctx.lineWidth = 1;
    ctx.setLineDash([7, 9]);
    ctx.beginPath();
    for (let x = pad; x <= this.W - pad; x += 6) {
      const nx = (x - pad) / tw;
      const y = this.terrainY(nx) + 4;
      if (x === pad) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawMilestones(ctx: CanvasRenderingContext2D): void {
    const showAllLabels = this.W >= 720;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 4.2);

    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    for (const m of this.milestones) {
      const mx = this.progressToX(m.progress);
      const my = this.terrainY(m.progress);
      const isActive = m.id === this.activeId;
      const isHovered = this.hoverX !== null && Math.abs(this.hoverX - mx) < 24;
      const passed = m.progress <= this.p + 0.01;
      const postH = isActive ? 22 : 16;

      // Vertical milestone pylon
      ctx.strokeStyle = isActive
        ? 'rgba(52, 211, 153, 0.85)'
        : isHovered
          ? 'rgba(56, 189, 248, 0.85)'
          : passed
            ? 'rgba(56, 189, 248, 0.35)'
            : 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = isActive ? 1.8 : 1.2;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx, my - postH);
      ctx.stroke();

      // Beacon dot at top of pylon
      ctx.fillStyle = isActive ? '#34d399' : isHovered ? '#38bdf8' : passed ? '#38bdf8' : '#64748b';
      ctx.beginPath();
      ctx.arc(mx, my - postH, isActive ? 3.2 : 2.3, 0, Math.PI * 2);
      ctx.fill();

      if (isActive) {
        ctx.strokeStyle = `rgba(52, 211, 153, ${0.25 + 0.4 * pulse})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(mx, my - postH, 5.5 + pulse * 2.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (showAllLabels || isActive || isHovered) {
        const label = m.label.toUpperCase();
        const ly = Math.max(13, my - postH - 7);
        const clampedX = clamp(mx, 36, this.W - 36);
        ctx.fillStyle = isActive ? '#6ee7b7' : isHovered ? '#bae6fd' : passed ? 'rgba(203, 213, 225, 0.72)' : 'rgba(148, 163, 184, 0.5)';
        ctx.fillText(label, clampedX, ly);
      }
    }
  }

  private drawLidarAndVehicle(ctx: CanvasRenderingContext2D): void {
    const pad = this.padX();
    const tw = this.trackWidth();
    const carX = this.progressToX(this.p);

    const compact = this.W < 640;
    const scale = compact ? 0.82 : 1;
    const wheelBase = 34 * scale;
    const wheelR = 6.4 * scale;

    const xR = carX - wheelBase * 0.5;
    const xF = carX + wheelBase * 0.5;
    const yR = this.terrainY(clamp((xR - pad) / tw, 0, 1)) - wheelR;
    const yF = this.terrainY(clamp((xF - pad) / tw, 0, 1)) - wheelR;

    const midX = (xR + xF) * 0.5;
    const midY = (yR + yF) * 0.5;
    const slope = Math.atan2(yF - yR, Math.max(1, xF - xR));
    const bodyAngle = slope + this.pitchOffset;

    const bodyLift = (7.5 + this.heave) * scale;
    const chassisX = midX + Math.sin(bodyAngle) * bodyLift;
    const chassisY = midY - Math.cos(bodyAngle) * bodyLift;

    // Rooftop LiDAR world position
    const roofLocalX = -1 * scale;
    const roofLocalY = -17.5 * scale;
    const cosA = Math.cos(bodyAngle);
    const sinA = Math.sin(bodyAngle);
    const lidarX = chassisX + roofLocalX * cosA - roofLocalY * sinA;
    const lidarY = chassisY + roofLocalX * sinA + roofLocalY * cosA;

    this.drawLidarCone(ctx, lidarX, lidarY, bodyAngle);

    const reversing = this.vel < -0.35;
    const accent = reversing ? '#fbbf24' : this.autoScrolling ? '#38bdf8' : '#34d399';

    // Ground contact shadow
    ctx.save();
    ctx.translate(midX, midY + wheelR - 1);
    ctx.rotate(slope);
    ctx.fillStyle = 'rgba(2, 6, 14, 0.55)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 28 * scale, 3.2 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Visible 2D suspension struts linking chassis to wheel hubs
    const mountRX = chassisX + (-wheelBase * 0.5) * cosA;
    const mountRY = chassisY + (-wheelBase * 0.5) * sinA;
    const mountFX = chassisX + (wheelBase * 0.5) * cosA;
    const mountFY = chassisY + (wheelBase * 0.5) * sinA;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.moveTo(mountRX, mountRY);
    ctx.lineTo(xR, yR);
    ctx.moveTo(mountFX, mountFY);
    ctx.lineTo(xF, yF);
    ctx.stroke();

    // Sculpted side-view autonomous test vehicle
    ctx.save();
    ctx.translate(chassisX, chassisY);
    ctx.rotate(bodyAngle);

    // Front volumetric headlight cone
    const headGrad = ctx.createLinearGradient(26 * scale, -4 * scale, 92 * scale, 2 * scale);
    headGrad.addColorStop(0, 'rgba(224, 242, 254, 0.28)');
    headGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.moveTo(26 * scale, -6 * scale);
    ctx.lineTo(92 * scale, -18 * scale);
    ctx.lineTo(92 * scale, 14 * scale);
    ctx.lineTo(26 * scale, -1 * scale);
    ctx.closePath();
    ctx.fill();

    // White reverse light beam when scrolling up
    if (reversing) {
      const revGrad = ctx.createLinearGradient(-25 * scale, -4 * scale, -70 * scale, 0);
      revGrad.addColorStop(0, 'rgba(248, 250, 252, 0.32)');
      revGrad.addColorStop(1, 'rgba(248, 250, 252, 0)');
      ctx.fillStyle = revGrad;
      ctx.beginPath();
      ctx.moveTo(-25 * scale, -6 * scale);
      ctx.lineTo(-70 * scale, -15 * scale);
      ctx.lineTo(-70 * scale, 10 * scale);
      ctx.lineTo(-25 * scale, -1 * scale);
      ctx.closePath();
      ctx.fill();
    }

    // Lower body chassis
    roundRectPath(ctx, -26 * scale, -9 * scale, 53 * scale, 10.5 * scale, 4 * scale);
    ctx.fillStyle = '#1b2940';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Aerodynamic cabin greenhouse
    ctx.beginPath();
    ctx.moveTo(-17 * scale, -8.5 * scale);
    ctx.lineTo(-10 * scale, -16 * scale);
    ctx.lineTo(7 * scale, -16 * scale);
    ctx.lineTo(16 * scale, -8.5 * scale);
    ctx.closePath();
    ctx.fillStyle = '#0c1524';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Windshield cyan highlight
    ctx.beginPath();
    ctx.moveTo(4 * scale, -14.8 * scale);
    ctx.lineTo(6.5 * scale, -14.8 * scale);
    ctx.lineTo(13.8 * scale, -9.2 * scale);
    ctx.lineTo(9.2 * scale, -9.2 * scale);
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.fill();

    // Glowing side telemetry accent stripe
    ctx.fillStyle = accent;
    ctx.fillRect(-14 * scale, -3.6 * scale, 28 * scale, 1.5 * scale);

    // Front LED headlight
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(24.5 * scale, -6.5 * scale, 2.8 * scale, 3.6 * scale);

    // Rear lamp: white when reversing, red otherwise
    ctx.fillStyle = reversing ? '#f8fafc' : '#fb7185';
    ctx.fillRect(-26.3 * scale, -6.5 * scale, 2.4 * scale, 3.6 * scale);

    // Rooftop LiDAR rack & spinning puck
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1;
    roundRectPath(ctx, -5.5 * scale, -20.5 * scale, 9 * scale, 4.5 * scale, 1.8 * scale);
    ctx.fill();
    ctx.stroke();

    const puckPulse = 0.5 + 0.5 * Math.sin(this.time * 14);
    ctx.fillStyle = `rgba(110, 231, 183, ${0.45 + 0.55 * puckPulse})`;
    ctx.fillRect(-3.5 * scale, -19 * scale, 5 * scale, 1.5 * scale);

    ctx.restore();

    // Spinning front & rear wheels
    this.drawWheel(ctx, xR, yR, wheelR);
    this.drawWheel(ctx, xF, yF, wheelR);
  }

  private drawWheel(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.wheelAngle);

    // Tire
    ctx.fillStyle = '#090e17';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Metallic rim & 5 rotating spokes
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * (r - 2), Math.sin(a) * (r - 2));
      ctx.stroke();
    }

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawLidarCone(ctx: CanvasRenderingContext2D, ox: number, oy: number, bodyAngle: number): void {
    const pad = this.padX();
    const tw = this.trackWidth();
    const maxRange = clamp(this.W * 0.2, 105, 195);
    const dir = this.scanDir >= 0 ? 1 : -1;
    const baseAngle = dir > 0 ? bodyAngle : Math.PI + bodyAngle;
    const rays = 20;
    const minOff = -0.26;
    const maxOff = 0.52;

    const pts: Array<{ x: number; y: number; hit: boolean }> = [];
    for (let i = 0; i < rays; i++) {
      const t = i / (rays - 1);
      const a = baseAngle + dir * (minOff + t * (maxOff - minOff));
      const dx = Math.cos(a);
      const dy = Math.sin(a);

      let hx = ox + dx * maxRange;
      let hy = oy + dy * maxRange;
      let hit = false;

      for (let d = 14; d <= maxRange; d += 4) {
        const rx = ox + dx * d;
        const ry = oy + dy * d;
        if (rx < 0 || rx > this.W) {
          hx = rx;
          hy = ry;
          break;
        }
        const nx = clamp((rx - pad) / tw, -0.1, 1.1);
        const ty = this.terrainY(nx);
        if (ry >= ty) {
          hx = rx;
          hy = ty;
          hit = true;
          break;
        }
        // Check milestone pylon hits
        let hitPost = false;
        for (const m of this.milestones) {
          const mx = this.progressToX(m.progress);
          if (Math.abs(rx - mx) < 3.2) {
            const my = this.terrainY(m.progress);
            if (ry >= my - 22 && ry <= my) {
              hx = mx;
              hy = ry;
              hit = true;
              hitPost = true;
              break;
            }
          }
        }
        if (hitPost) break;
      }
      pts.push({ x: hx, y: hy, hit });
    }

    // Soft translucent volumetric LiDAR wedge
    const grad = ctx.createRadialGradient(ox, oy, 4, ox, oy, maxRange);
    grad.addColorStop(0, 'rgba(52, 211, 153, 0.22)');
    grad.addColorStop(0.6, 'rgba(56, 189, 248, 0.06)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    for (const pt of pts) ctx.lineTo(pt.x, pt.y);
    ctx.closePath();
    ctx.fill();

    // Subtle scan rays
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.14)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (const pt of pts) {
      ctx.moveTo(ox, oy);
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();

    // Bright emerald LiDAR point-cloud hits on slopes & milestones
    ctx.fillStyle = '#6ee7b7';
    ctx.beginPath();
    for (const pt of pts) {
      if (!pt.hit) continue;
      ctx.moveTo(pt.x + 2, pt.y);
      ctx.arc(pt.x, pt.y, 2, 0, Math.PI * 2);
    }
    ctx.fill();
  }
}
