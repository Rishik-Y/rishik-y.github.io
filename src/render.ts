import type { StationId } from './data/resume';
import { clamp } from './sim/math';
import type { ExpZone } from './ui/sections';

export type WorldZone = 'overview' | ExpZone | 'outro';
export type DriveMode = 'IDLE' | 'CRUISE' | 'REVERSE' | 'AUTOPILOT';

export interface WorldMilestone {
  id: StationId;
  label: string;
  progress: number;
}

export interface WorldTelemetry {
  distM: number;
  velocityMs: number;
  pitchDeg: number;
  mode: DriveMode;
  zone: WorldZone;
}

const TRACK_LENGTH_M = 240;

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

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class WorldRenderer {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private W = 1;
  private H = 1;

  private targetP = 0;
  private p = 0;
  private vel = 0;
  private time = 0;
  private wheelAngle = 0;
  private scanDir = 1;
  private autoScrolling = false;

  // Smoothly blended theme weights (0..1) driven by active chapter
  private zone: WorldZone = 'overview';
  private wAutonomy = 1;
  private wTeaching = 0;
  private wNetwork = 0;
  private wSystems = 0;
  private glitchEnergy = 0;

  // 2D spring-damper suspension
  private pitchOffset = 0;
  private pitchVel = 0;
  private heave = 0;
  private heaveVel = 0;

  private milestones: WorldMilestone[] = [];
  private activeId: StationId = 'overview';

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    window.addEventListener('resize', () => this.resize());
  }

  setMilestones(list: WorldMilestone[]): void {
    this.milestones = list;
  }

  setActiveStation(id: StationId): void {
    this.activeId = id;
  }

  setZone(zone: WorldZone): void {
    this.zone = zone;
  }

  setTargetProgress(progress: number, autoScrolling: boolean): void {
    this.targetP = clamp(progress, 0, 1);
    this.autoScrolling = autoScrolling;
  }

  triggerGlitch(intensity = 1): void {
    this.glitchEnergy = Math.max(this.glitchEnergy, clamp(intensity, 0.2, 1));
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

  /** Continuous terrain elevation in screen Y (flattens in Teaching/Networks/Systems, rolls in Autonomy). */
  private roadY(worldX: number): number {
    const base = this.H * 0.86;
    const hillWeight = 0.28 + 0.72 * this.wAutonomy;
    const amp = Math.min(34, this.H * 0.055) * hillWeight;
    const u = worldX * 0.0042;
    const wave =
      Math.sin(u * 1.4 + 0.4) * 0.55 +
      Math.sin(u * 3.1 - 0.8) * 0.28 +
      Math.cos(u * 0.85) * 0.17;
    return base - wave * amp;
  }

  private roadSlope(worldX: number): number {
    const eps = 6;
    return Math.atan2(this.roadY(worldX + eps) - this.roadY(worldX - eps), eps * 2);
  }

  update(rawDt: number): WorldTelemetry {
    const dt = clamp(rawDt, 0.001, 0.05);
    this.time += dt;

    // 1:1 responsive scroll-scrubbing with silky velocity tracking
    const prevP = this.p;
    const follow = 1 - Math.exp(-dt * 16);
    this.p += (this.targetP - this.p) * follow;
    if (Math.abs(this.targetP - this.p) < 0.0001) this.p = this.targetP;

    const prevVel = this.vel;
    const instantVel = ((this.p - prevP) * TRACK_LENGTH_M) / dt;
    this.vel += (instantVel - this.vel) * (1 - Math.exp(-dt * 14));
    if (Math.abs(this.vel) < 0.08 && Math.abs(this.targetP - this.p) < 0.00025) {
      this.vel = 0;
    }

    // Smooth theme weight blending
    const blend = 1 - Math.exp(-dt * 4.5);
    this.wAutonomy = lerp(this.wAutonomy, this.zone === 'overview' || this.zone === 'autonomy' ? 1 : 0, blend);
    this.wTeaching = lerp(this.wTeaching, this.zone === 'teaching' ? 1 : 0, blend);
    this.wNetwork = lerp(this.wNetwork, this.zone === 'network' ? 1 : 0, blend);
    this.wSystems = lerp(this.wSystems, this.zone === 'systems' ? 1 : 0, blend);
    this.glitchEnergy = Math.max(0, this.glitchEnergy - dt * 2.2);

    // 2D spring-damper suspension
    const accel = clamp((this.vel - prevVel) / dt, -70, 70);
    const targetPitch = clamp(-accel * 0.0018, -0.14, 0.14);
    const pitchAcc = (targetPitch - this.pitchOffset) * 110 - this.pitchVel * 13;
    this.pitchVel += pitchAcc * dt;
    this.pitchOffset = clamp(this.pitchOffset + this.pitchVel * dt, -0.16, 0.16);

    const bump = Math.abs(this.vel) > 0.4 ? Math.sin(this.p * 140) * clamp(Math.abs(this.vel) * 0.07, 0, 2.2) : 0;
    const heaveAcc = (bump - this.heave) * 130 - this.heaveVel * 15;
    this.heaveVel += heaveAcc * dt;
    this.heave = clamp(this.heave + this.heaveVel * dt, -4, 4);

    this.wheelAngle += (this.vel * dt) / 0.42;
    const desiredDir = this.vel < -0.5 ? -1 : 1;
    this.scanDir += (desiredDir - this.scanDir) * (1 - Math.exp(-dt * 9));

    let mode: DriveMode = 'IDLE';
    if (Math.abs(this.vel) >= 0.3) {
      if (this.autoScrolling) mode = 'AUTOPILOT';
      else if (this.vel < 0) mode = 'REVERSE';
      else mode = 'CRUISE';
    }

    const worldCarX = this.p * 2600;
    const slope = this.roadSlope(worldCarX);

    return {
      distM: this.p * TRACK_LENGTH_M,
      velocityMs: this.vel,
      pitchDeg: (-(slope + this.pitchOffset) * 180) / Math.PI,
      mode,
      zone: this.zone,
    };
  }

  draw(): void {
    if (window.devicePixelRatio !== this.dpr) this.resize();
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const worldScroll = this.p * 2600;
    const carScreenX = clamp(this.W * (0.18 + this.p * 0.56), 90, this.W - 110);
    const camOffset = worldScroll - carScreenX;

    // 1. Atmospheric sky gradient subtly tinted by active theme
    const sky = ctx.createLinearGradient(0, 0, 0, this.H);
    sky.addColorStop(0, '#050810');
    sky.addColorStop(0.65, '#09111e');
    sky.addColorStop(1, '#0d1728');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, this.W, this.H);

    // 2. Subtle horizon grid & parallax elevation ridges (Autonomy)
    this.drawSkyAndRidges(ctx, camOffset);

    // 3. Teaching lab coordinate ticks & stepping breakpoints
    if (this.wTeaching > 0.02) {
      this.drawTeachingLayer(ctx, camOffset, this.wTeaching);
    }

    // 4. Rising Network Towers + live signal arcs locking onto the truck (SONiC)
    if (this.wNetwork > 0.02) {
      this.drawNetworkTowers(ctx, camOffset, carScreenX, this.wNetwork);
    }

    // 5. Wayland compositor capture frame + stride-shear glitch bands (GSoC)
    if (this.wSystems > 0.02 || this.glitchEnergy > 0.01) {
      this.drawSystemsLayer(ctx, carScreenX, Math.max(this.wSystems, this.glitchEnergy));
    }

    // 6. Continuous road & terrain profile
    this.drawRoad(ctx, camOffset, carScreenX);

    // 7. Scroll-driven autonomous truck + LiDAR cone
    this.drawVehicleAndLidar(ctx, camOffset, carScreenX);

    // 8. Minimal bottom progress rail with milestone pips
    this.drawProgressRail(ctx);
  }

  private drawSkyAndRidges(ctx: CanvasRenderingContext2D, camOffset: number): void {
    // Faint vertical coordinate ticks scrolling past
    const gridGap = 90;
    const offset = -(camOffset * 0.35) % gridGap;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.035)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = offset; x < this.W; x += gridGap) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.H);
    }
    ctx.stroke();

    // Far elevation mountain contour (strongest in Autonomy)
    const ridgeAlpha = 0.14 + 0.24 * this.wAutonomy;
    ctx.fillStyle = `rgba(18, 30, 48, ${ridgeAlpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(0, this.H);
    for (let x = 0; x <= this.W + 20; x += 20) {
      const wx = x + camOffset * 0.22;
      const y =
        this.H * 0.68 -
        (Math.sin(wx * 0.0032) * 34 + Math.cos(wx * 0.0075) * 16) * (0.4 + 0.6 * this.wAutonomy);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(this.W, this.H);
    ctx.closePath();
    ctx.fill();

    // Subtle glowing LiDAR contour line on the ridge
    if (this.wAutonomy > 0.05) {
      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.18 * this.wAutonomy).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let x = 0; x <= this.W + 20; x += 20) {
        const wx = x + camOffset * 0.22;
        const y =
          this.H * 0.68 -
          (Math.sin(wx * 0.0032) * 34 + Math.cos(wx * 0.0075) * 16) * (0.4 + 0.6 * this.wAutonomy);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  private drawTeachingLayer(ctx: CanvasRenderingContext2D, camOffset: number, alpha: number): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    const spacing = 180;
    const first = Math.floor((camOffset - 100) / spacing) * spacing;

    for (let wx = first; wx < camOffset + this.W + spacing; wx += spacing) {
      const sx = wx - camOffset;
      const ry = this.roadY(wx);
      const h = 88;

      // Clean lab vertical marker post
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(sx, ry);
      ctx.lineTo(sx, ry - h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Stepping debugger breakpoint dot
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 3.5 + wx * 0.01);
      ctx.fillStyle = `rgba(251, 191, 36, ${0.35 + 0.55 * pulse})`;
      ctx.beginPath();
      ctx.arc(sx, ry - h, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawNetworkTowers(
    ctx: CanvasRenderingContext2D,
    camOffset: number,
    carScreenX: number,
    alpha: number,
  ): void {
    ctx.save();
    const spacing = 260;
    const first = Math.floor((camOffset - 140) / spacing) * spacing;
    const carWorldX = camOffset + carScreenX;
    const carY = this.roadY(carWorldX) - 24;

    const towers: Array<{ x: number; topY: number; dist: number }> = [];

    for (let wx = first; wx < camOffset + this.W + spacing; wx += spacing) {
      const sx = wx - camOffset;
      const ry = this.roadY(wx);
      // Towers physically rise up from the ground as alpha increases
      const towerH = (115 + ((Math.abs(wx) * 13) % 42)) * alpha;
      const topY = ry - towerH;

      // Lattice tower silhouette
      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.34 * alpha).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sx - 12, ry);
      ctx.lineTo(sx - 2.5, topY);
      ctx.lineTo(sx + 2.5, topY);
      ctx.lineTo(sx + 12, ry);
      // Cross braces
      for (let k = 1; k <= 3; k++) {
        const t = k / 4;
        const y = lerp(ry, topY, t);
        const hw = lerp(11, 3, t);
        ctx.moveTo(sx - hw, y);
        ctx.lineTo(sx + hw, y);
      }
      ctx.stroke();

      // Antenna beacon
      const beaconPulse = 0.5 + 0.5 * Math.sin(this.time * 5 + wx * 0.02);
      ctx.fillStyle = `rgba(52, 211, 153, ${(0.5 + 0.5 * beaconPulse) * alpha})`;
      ctx.beginPath();
      ctx.arc(sx, topY, 3.4, 0, Math.PI * 2);
      ctx.fill();

      // Expanding RF ring around antenna
      const ringR = 6 + ((this.time * 24 + Math.abs(wx) * 0.1) % 26);
      ctx.strokeStyle = `rgba(56, 189, 248, ${((1 - ringR / 32) * 0.45 * alpha).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, topY, ringR, 0, Math.PI * 2);
      ctx.stroke();

      towers.push({ x: sx, topY, dist: Math.abs(sx - carScreenX) });
    }

    // Tower-to-tower backhaul links with animated packets
    for (let i = 0; i < towers.length - 1; i++) {
      const a = towers[i];
      const b = towers[i + 1];
      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.18 * alpha).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.topY);
      ctx.lineTo(b.x, b.topY);
      ctx.stroke();
      ctx.setLineDash([]);

      const pt = (this.time * 0.65 + i * 0.27) % 1;
      const px = lerp(a.x, b.x, pt);
      const py = lerp(a.topY, b.topY, pt);
      ctx.fillStyle = `rgba(56, 189, 248, ${(0.85 * alpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Lock live signal beams from the 2 nearest towers straight onto the moving truck
    towers.sort((a, b) => a.dist - b.dist);
    for (const t of towers.slice(0, 2)) {
      if (t.dist > 380) continue;
      const strength = clamp(1 - t.dist / 380, 0, 1) * alpha;

      ctx.strokeStyle = `rgba(52, 211, 153, ${(0.48 * strength).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(t.x, t.topY);
      ctx.lineTo(carScreenX, carY);
      ctx.stroke();

      // Glowing packet traveling down the beam to the truck
      const u = (this.time * 1.45) % 1;
      const bx = lerp(t.x, carScreenX, u);
      const by = lerp(t.topY, carY, u);
      ctx.fillStyle = `rgba(110, 231, 183, ${(0.95 * strength).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(bx, by, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawSystemsLayer(ctx: CanvasRenderingContext2D, carScreenX: number, alpha: number): void {
    ctx.save();
    // Clean Wayland capture frame tracking the truck
    const frameW = 148;
    const frameH = 74;
    const fx = carScreenX - frameW / 2;
    const fy = this.H * 0.86 - frameH - 8;

    ctx.strokeStyle = `rgba(167, 139, 250, ${(0.5 * alpha).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([6, 4]);
    roundRectPath(ctx, fx, fy, frameW, frameH, 6);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = `rgba(196, 181, 253, ${(0.8 * alpha).toFixed(3)})`;
    ctx.textAlign = 'left';
    ctx.fillText('ext_image_copy_capture_v1', fx + 6, fy - 6);

    // Brief horizontal stride-shear scanline bands during glitch burst
    if (this.glitchEnergy > 0.02) {
      const bands = 10;
      for (let i = 0; i < bands; i++) {
        const y = ((i * 97 + this.time * 420) % this.H);
        const h = 4 + (i % 4) * 5;
        const shift = Math.sin(this.time * 48 + i * 2.1) * 44 * this.glitchEnergy;
        ctx.fillStyle =
          i % 2 === 0
            ? `rgba(56, 189, 248, ${(0.16 * this.glitchEnergy).toFixed(3)})`
            : `rgba(167, 139, 250, ${(0.16 * this.glitchEnergy).toFixed(3)})`;
        ctx.fillRect(shift, y, this.W, h);
      }
    }
    ctx.restore();
  }

  private drawRoad(ctx: CanvasRenderingContext2D, camOffset: number, carScreenX: number): void {
    const step = 10;

    // Ground fill beneath road
    const g = ctx.createLinearGradient(0, this.H * 0.78, 0, this.H);
    g.addColorStop(0, '#101b2d');
    g.addColorStop(1, '#060a12');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, this.H);
    for (let x = 0; x <= this.W + step; x += step) {
      ctx.lineTo(x, this.roadY(x + camOffset));
    }
    ctx.lineTo(this.W, this.H);
    ctx.closePath();
    ctx.fill();

    // Asphalt top surface
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    for (let x = 0; x <= this.W + step; x += step) {
      const y = this.roadY(x + camOffset);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Glowing trail behind the truck
    const trailGrad = ctx.createLinearGradient(0, 0, carScreenX, 0);
    trailGrad.addColorStop(0, 'rgba(56, 189, 248, 0.12)');
    trailGrad.addColorStop(1, '#34d399');
    ctx.strokeStyle = trailGrad;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let x = 0; x <= carScreenX; x += step) {
      const y = this.roadY(x + camOffset);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(carScreenX, this.roadY(carScreenX + camOffset));
    ctx.stroke();

    // Dashed amber lane marks
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.22)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([10, 14]);
    ctx.lineDashOffset = camOffset % 24;
    ctx.beginPath();
    for (let x = 0; x <= this.W + step; x += step) {
      const y = this.roadY(x + camOffset) + 5;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawVehicleAndLidar(ctx: CanvasRenderingContext2D, camOffset: number, carScreenX: number): void {
    const scale = this.W < 640 ? 0.85 : 1.08;
    const wheelBase = 36 * scale;
    const wheelR = 6.6 * scale;

    const xR = carScreenX - wheelBase * 0.5;
    const xF = carScreenX + wheelBase * 0.5;
    const yR = this.roadY(xR + camOffset) - wheelR;
    const yF = this.roadY(xF + camOffset) - wheelR;

    const midX = (xR + xF) * 0.5;
    const midY = (yR + yF) * 0.5;
    const slope = Math.atan2(yF - yR, Math.max(1, xF - xR));
    const bodyAngle = slope + this.pitchOffset;

    const bodyLift = (7.8 + this.heave) * scale;
    const chassisX = midX + Math.sin(bodyAngle) * bodyLift;
    const chassisY = midY - Math.cos(bodyAngle) * bodyLift;
    const cosA = Math.cos(bodyAngle);
    const sinA = Math.sin(bodyAngle);

    // Rooftop LiDAR cone
    const lidarX = chassisX + -1 * scale * cosA - -18 * scale * sinA;
    const lidarY = chassisY + -1 * scale * sinA + -18 * scale * cosA;
    this.drawLidarCone(ctx, camOffset, lidarX, lidarY, bodyAngle);

    const reversing = this.vel < -0.35;
    const accent = reversing
      ? '#fbbf24'
      : this.wNetwork > 0.5
        ? '#38bdf8'
        : this.wSystems > 0.5
          ? '#a78bfa'
          : '#34d399';

    // Contact shadow
    ctx.save();
    ctx.translate(midX, midY + wheelR - 1);
    ctx.rotate(slope);
    ctx.fillStyle = 'rgba(2, 6, 14, 0.58)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 29 * scale, 3.4 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Suspension struts
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.moveTo(chassisX - wheelBase * 0.5 * cosA, chassisY - wheelBase * 0.5 * sinA);
    ctx.lineTo(xR, yR);
    ctx.moveTo(chassisX + wheelBase * 0.5 * cosA, chassisY + wheelBase * 0.5 * sinA);
    ctx.lineTo(xF, yF);
    ctx.stroke();

    // Sculpted autonomous truck chassis
    ctx.save();
    ctx.translate(chassisX, chassisY);
    ctx.rotate(bodyAngle);

    // Headlight beam
    const headGrad = ctx.createLinearGradient(26 * scale, -4 * scale, 115 * scale, 2 * scale);
    headGrad.addColorStop(0, 'rgba(224, 242, 254, 0.28)');
    headGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.moveTo(26 * scale, -6 * scale);
    ctx.lineTo(115 * scale, -22 * scale);
    ctx.lineTo(115 * scale, 16 * scale);
    ctx.lineTo(26 * scale, -1 * scale);
    ctx.closePath();
    ctx.fill();

    // Reverse beam when scrolling up
    if (reversing) {
      const revGrad = ctx.createLinearGradient(-25 * scale, -4 * scale, -80 * scale, 0);
      revGrad.addColorStop(0, 'rgba(248, 250, 252, 0.34)');
      revGrad.addColorStop(1, 'rgba(248, 250, 252, 0)');
      ctx.fillStyle = revGrad;
      ctx.beginPath();
      ctx.moveTo(-25 * scale, -6 * scale);
      ctx.lineTo(-80 * scale, -16 * scale);
      ctx.lineTo(-80 * scale, 10 * scale);
      ctx.lineTo(-25 * scale, -1 * scale);
      ctx.closePath();
      ctx.fill();
    }

    roundRectPath(ctx, -27 * scale, -9.5 * scale, 55 * scale, 11 * scale, 4 * scale);
    ctx.fillStyle = '#1b2940';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Cabin
    ctx.beginPath();
    ctx.moveTo(-17 * scale, -9 * scale);
    ctx.lineTo(-10 * scale, -17 * scale);
    ctx.lineTo(8 * scale, -17 * scale);
    ctx.lineTo(17 * scale, -9 * scale);
    ctx.closePath();
    ctx.fillStyle = '#0c1524';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Windshield highlight
    ctx.beginPath();
    ctx.moveTo(4 * scale, -15.6 * scale);
    ctx.lineTo(7 * scale, -15.6 * scale);
    ctx.lineTo(14.5 * scale, -9.6 * scale);
    ctx.lineTo(9.5 * scale, -9.6 * scale);
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.fill();

    // Side accent + lights
    ctx.fillStyle = accent;
    ctx.fillRect(-15 * scale, -3.8 * scale, 30 * scale, 1.6 * scale);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(25.5 * scale, -6.8 * scale, 2.8 * scale, 3.8 * scale);
    ctx.fillStyle = reversing ? '#f8fafc' : '#fb7185';
    ctx.fillRect(-27.2 * scale, -6.8 * scale, 2.4 * scale, 3.8 * scale);

    // Rooftop LiDAR sensor puck
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1;
    roundRectPath(ctx, -5.5 * scale, -21.5 * scale, 9.5 * scale, 4.6 * scale, 1.8 * scale);
    ctx.fill();
    ctx.stroke();

    const pulse = 0.5 + 0.5 * Math.sin(this.time * 14);
    ctx.fillStyle = `rgba(110, 231, 183, ${0.45 + 0.55 * pulse})`;
    ctx.fillRect(-3.5 * scale, -20 * scale, 5.2 * scale, 1.5 * scale);
    ctx.restore();

    this.drawWheel(ctx, xR, yR, wheelR);
    this.drawWheel(ctx, xF, yF, wheelR);
  }

  private drawWheel(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.wheelAngle);
    ctx.fillStyle = '#090e17';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.5;
    ctx.stroke();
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

  private drawLidarCone(
    ctx: CanvasRenderingContext2D,
    camOffset: number,
    ox: number,
    oy: number,
    bodyAngle: number,
  ): void {
    const maxRange = clamp(this.W * 0.22, 120, 240);
    const dir = this.scanDir >= 0 ? 1 : -1;
    const baseAngle = dir > 0 ? bodyAngle : Math.PI + bodyAngle;
    const rays = 18;
    const pts: Array<{ x: number; y: number; hit: boolean }> = [];

    for (let i = 0; i < rays; i++) {
      const t = i / (rays - 1);
      const a = baseAngle + dir * (-0.28 + t * 0.78);
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      let hx = ox + dx * maxRange;
      let hy = oy + dy * maxRange;
      let hit = false;

      for (let d = 16; d <= maxRange; d += 5) {
        const rx = ox + dx * d;
        const ry = oy + dy * d;
        if (rx < 0 || rx > this.W) {
          hx = rx;
          hy = ry;
          break;
        }
        const ty = this.roadY(rx + camOffset);
        if (ry >= ty) {
          hx = rx;
          hy = ty;
          hit = true;
          break;
        }
      }
      pts.push({ x: hx, y: hy, hit });
    }

    const grad = ctx.createRadialGradient(ox, oy, 4, ox, oy, maxRange);
    grad.addColorStop(0, 'rgba(52, 211, 153, 0.2)');
    grad.addColorStop(0.65, 'rgba(56, 189, 248, 0.05)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    for (const pt of pts) ctx.lineTo(pt.x, pt.y);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(52, 211, 153, 0.12)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (const pt of pts) {
      ctx.moveTo(ox, oy);
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();

    ctx.fillStyle = '#6ee7b7';
    ctx.beginPath();
    for (const pt of pts) {
      if (!pt.hit) continue;
      ctx.moveTo(pt.x + 2, pt.y);
      ctx.arc(pt.x, pt.y, 2, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  private drawProgressRail(ctx: CanvasRenderingContext2D): void {
    const pad = clamp(this.W * 0.05, 24, 60);
    const y = this.H - 14;
    const w = Math.max(1, this.W - pad * 2);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(pad + w, y);
    ctx.stroke();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(pad + w * this.p, y);
    ctx.stroke();

    for (const m of this.milestones) {
      const mx = pad + w * m.progress;
      const active = m.id === this.activeId;
      ctx.fillStyle = active ? '#34d399' : m.progress <= this.p ? '#38bdf8' : '#475569';
      ctx.beginPath();
      ctx.arc(mx, y, active ? 3.5 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
