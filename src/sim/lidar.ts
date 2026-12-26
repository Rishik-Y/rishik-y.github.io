import { raySegment } from './math';
import type { Segment } from './math';

export interface LidarScan {
  ox: number;
  oy: number;
  count: number;
  /** Ray end points in world coordinates. */
  ex: Float32Array;
  ey: Float32Array;
  ranges: Float32Array;
  /** 1 if the ray hit an obstacle within range, 0 otherwise. */
  hit: Uint8Array;
}

export class Lidar {
  constructor(
    readonly rays = 108,
    readonly maxRange = 30,
  ) {}

  scan(ox: number, oy: number, heading: number, walls: Segment[]): LidarScan {
    const n = this.rays;
    const ex = new Float32Array(n);
    const ey = new Float32Array(n);
    const ranges = new Float32Array(n);
    const hit = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const a = heading + (i / n) * Math.PI * 2;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      let best = this.maxRange;
      let found = 0;
      for (const w of walls) {
        const t = raySegment(ox, oy, dx, dy, w);
        if (t !== null && t < best) {
          best = t;
          found = 1;
        }
      }
      ranges[i] = best;
      hit[i] = found;
      ex[i] = ox + dx * best;
      ey[i] = oy + dy * best;
    }
    return { ox, oy, count: n, ex, ey, ranges, hit };
  }
}
