import { dist, distToSegment } from './math';
import type { Vec2 } from './math';
import type { WorldMap } from './map';

export class Path {
  readonly points: Vec2[];
  readonly s: number[];
  readonly heading: number[];

  constructor(points: Vec2[]) {
    this.points = points;
    this.s = [0];
    for (let i = 1; i < points.length; i++) this.s.push(this.s[i - 1] + dist(points[i - 1], points[i]));
    this.heading = points.map((p, i) => {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      return Math.atan2(b.y - a.y, b.x - a.x) || 0;
    });
  }

  get length(): number {
    return this.s[this.s.length - 1];
  }
}

class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];

  get size(): number {
    return this.keys.length;
  }

  push(key: number, val: number): void {
    let i = this.keys.length;
    this.keys.push(key);
    this.vals.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= this.keys[i]) break;
      this.swap(i, p);
      i = p;
    }
  }

  pop(): number {
    const top = this.vals[0];
    const lastKey = this.keys.pop() as number;
    const lastVal = this.vals.pop() as number;
    const n = this.keys.length;
    if (n > 0) {
      this.keys[0] = lastKey;
      this.vals[0] = lastVal;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < n && this.keys[l] < this.keys[m]) m = l;
        if (r < n && this.keys[r] < this.keys[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    const k = this.keys[a];
    this.keys[a] = this.keys[b];
    this.keys[b] = k;
    const v = this.vals[a];
    this.vals[a] = this.vals[b];
    this.vals[b] = v;
  }
}

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

function chaikin(pts: Vec2[], iterations: number): Vec2[] {
  let p = pts;
  for (let it = 0; it < iterations; it++) {
    if (p.length < 3) break;
    const out: Vec2[] = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i];
      const b = p[i + 1];
      out.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
      out.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}

function resample(pts: Vec2[], step: number): Vec2[] {
  if (pts.length < 2) return pts.slice();
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1];
  const out: Vec2[] = [pts[0]];
  let seg = 0;
  for (let d = step; d < total - step * 0.3; d += step) {
    while (seg < pts.length - 2 && cum[seg + 1] < d) seg++;
    const span = cum[seg + 1] - cum[seg] || 1;
    const t = (d - cum[seg]) / span;
    out.push({
      x: pts[seg].x + (pts[seg + 1].x - pts[seg].x) * t,
      y: pts[seg].y + (pts[seg + 1].y - pts[seg].y) * t,
    });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** A* over an obstacle-inflated grid, followed by line-of-sight pruning and Chaikin smoothing. */
export class Planner {
  readonly cols: number;
  readonly rows: number;
  readonly blocked: Uint8Array;

  constructor(
    private readonly map: WorldMap,
    readonly inflate = 3.0,
    readonly cell = 1,
  ) {
    this.cols = Math.ceil(map.width / cell);
    this.rows = Math.ceil(map.height / cell);
    this.blocked = new Uint8Array(this.cols * this.rows);
    for (let cy = 0; cy < this.rows; cy++) {
      for (let cx = 0; cx < this.cols; cx++) {
        const c = { x: (cx + 0.5) * cell, y: (cy + 0.5) * cell };
        let near = Infinity;
        for (const s of map.segments) near = Math.min(near, distToSegment(c, s));
        if (near < inflate) this.blocked[cy * this.cols + cx] = 1;
      }
    }
  }

  isBlockedAt(x: number, y: number): boolean {
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return true;
    return this.blocked[cy * this.cols + cx] === 1;
  }

  /** Returns the point itself if free, else the centre of the nearest free cell (null if none exists). */
  nearestFree(x: number, y: number): Vec2 | null {
    if (!this.isBlockedAt(x, y)) return { x, y };
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.blocked.length; i++) {
      if (this.blocked[i]) continue;
      const cx = (i % this.cols) + 0.5;
      const cy = Math.floor(i / this.cols) + 0.5;
      const d = (cx * this.cell - x) ** 2 + (cy * this.cell - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) return null;
    return {
      x: ((best % this.cols) + 0.5) * this.cell,
      y: (Math.floor(best / this.cols) + 0.5) * this.cell,
    };
  }

  private cellIndex(p: Vec2): number {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(p.x / this.cell)));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(p.y / this.cell)));
    return cy * this.cols + cx;
  }

  private astar(s: number, g: number): number[] | null {
    const n = this.cols * this.rows;
    const gScore = new Float32Array(n).fill(Infinity);
    const parent = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const gx = g % this.cols;
    const gy = Math.floor(g / this.cols);
    const h = (i: number): number => {
      const dx = Math.abs((i % this.cols) - gx);
      const dy = Math.abs(Math.floor(i / this.cols) - gy);
      return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
    };
    const heap = new MinHeap();
    gScore[s] = 0;
    heap.push(h(s), s);
    while (heap.size > 0) {
      const c = heap.pop();
      if (closed[c]) continue;
      closed[c] = 1;
      if (c === g) break;
      const cx = c % this.cols;
      const cy = Math.floor(c / this.cols);
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows) continue;
        const ni = ny * this.cols + nx;
        if (this.blocked[ni] || closed[ni]) continue;
        if (dx !== 0 && dy !== 0) {
          if (this.blocked[cy * this.cols + nx] || this.blocked[ny * this.cols + cx]) continue;
        }
        const cost = gScore[c] + (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1);
        if (cost < gScore[ni]) {
          gScore[ni] = cost;
          parent[ni] = c;
          heap.push(cost + h(ni), ni);
        }
      }
    }
    if (!closed[g]) return null;
    const out: number[] = [];
    for (let c = g; c !== -1; c = parent[c]) out.push(c);
    return out.reverse();
  }

  private lineOfSight(a: Vec2, b: Vec2, grace: number): boolean {
    const d = dist(a, b);
    const n = Math.max(1, Math.ceil(d / 0.25));
    for (let i = 0; i <= n; i++) {
      if ((i / n) * d < grace) continue;
      const t = i / n;
      if (this.isBlockedAt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
    }
    return true;
  }

  private prune(pts: Vec2[]): Vec2[] {
    const out: Vec2[] = [pts[0]];
    let i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !this.lineOfSight(pts[i], pts[j], i === 0 ? 1.5 : 0)) j--;
      out.push(pts[j]);
      i = j;
    }
    return out;
  }

  private clearance(pts: Vec2[], from: number): number {
    let m = Infinity;
    for (let i = from; i < pts.length; i++) {
      for (const s of this.map.segments) m = Math.min(m, distToSegment(pts[i], s));
    }
    return m;
  }

  /** `goal` must already be free (use nearestFree). Returns null when no route exists. */
  plan(start: Vec2, goal: Vec2): Path | null {
    const sFree = this.nearestFree(start.x, start.y);
    const gFree = this.nearestFree(goal.x, goal.y);
    if (!sFree || !gFree) return null;
    const cells = this.astar(this.cellIndex(sFree), this.cellIndex(gFree));
    if (!cells) return null;
    const centres = cells.map((i) => ({
      x: ((i % this.cols) + 0.5) * this.cell,
      y: (Math.floor(i / this.cols) + 0.5) * this.cell,
    }));
    const mid = centres.slice(1, Math.max(1, centres.length - 1));
    const raw: Vec2[] = [{ x: start.x, y: start.y }, ...mid, { x: gFree.x, y: gFree.y }];

    const pruned = this.prune(raw);
    const candidates: Vec2[][] = [chaikin(pruned, 2), chaikin(pruned, 1), chaikin(raw, 1), raw];
    for (const c of candidates) {
      const rs = resample(c, 0.5);
      if (this.clearance(rs, Math.min(6, rs.length)) >= 1.9) return new Path(rs);
    }
    return new Path(resample(raw, 0.5));
  }
}
