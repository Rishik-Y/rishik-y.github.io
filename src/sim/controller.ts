import { clamp, wrapAngle } from './math';
import type { Vec2 } from './math';
import type { Path } from './planner';

export interface ControlOutput {
  steer: number;
  speed: number;
  target: Vec2;
  remaining: number;
  done: boolean;
}

export interface ControllerLimits {
  wheelbase: number;
  maxSpeed: number;
  maxLateralAccel: number;
  maxDecel: number;
}

/** Pure Pursuit on the rear axle with speed-adaptive lookahead and curvature/goal-aware speed profile. */
export class PurePursuit {
  private idx = 0;

  constructor(
    readonly path: Path,
    private readonly lim: ControllerLimits,
  ) {}

  update(x: number, y: number, theta: number, v: number): ControlOutput {
    const pts = this.path.points;
    const n = pts.length;
    const last = n - 1;

    let best = this.idx;
    let bestD = Infinity;
    for (let i = this.idx; i <= Math.min(last, this.idx + 40); i++) {
      const d = Math.hypot(pts[i].x - x, pts[i].y - y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    this.idx = best;

    const ld = clamp(2.5 + 0.8 * Math.abs(v), 3, 8);
    let j = best;
    while (j < last && this.path.s[j] - this.path.s[best] < ld) j++;
    const target = pts[j];

    const alpha = wrapAngle(Math.atan2(target.y - y, target.x - x) - theta);
    const dLook = Math.max(0.5, Math.hypot(target.x - x, target.y - y));
    const steer = Math.atan2(2 * this.lim.wheelbase * Math.sin(alpha), dLook);

    const remaining = this.path.length - this.path.s[best] + bestD;

    let k = best;
    while (k < last && this.path.s[k] - this.path.s[best] < 8) k++;
    const span = Math.max(1, this.path.s[k] - this.path.s[best]);
    const curvature = Math.abs(wrapAngle(this.path.heading[k] - this.path.heading[best])) / span;
    const vCurve = curvature > 1e-3 ? Math.sqrt(this.lim.maxLateralAccel / curvature) : this.lim.maxSpeed;
    const vAlign = this.lim.maxSpeed * (1 - 0.6 * Math.min(Math.abs(alpha) / (Math.PI / 2), 1));
    const vGoal = Math.max(0.7, Math.sqrt(2 * this.lim.maxDecel * remaining));
    const speed = clamp(Math.min(vCurve, vAlign, vGoal, this.lim.maxSpeed), 1.2, this.lim.maxSpeed);

    const done = remaining < 0.6;
    return { steer, speed: done ? 0 : Math.min(speed, vGoal), target, remaining, done };
  }
}
