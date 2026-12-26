import type { LidarScan } from './lidar';

export const UNKNOWN = 0;
export const FREE = 1;
export const OCCUPIED = 2;

/** Coarse SLAM-style occupancy grid. Cells start UNKNOWN; LiDAR rays mark FREE cells and OCCUPIED hits. */
export class OccupancyGrid {
  readonly cols: number;
  readonly rows: number;
  readonly data: Uint8Array;
  version = 0;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly cell = 2,
  ) {
    this.cols = Math.ceil(width / cell);
    this.rows = Math.ceil(height / cell);
    this.data = new Uint8Array(this.cols * this.rows);
  }

  private idx(x: number, y: number): number {
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return -1;
    return cy * this.cols + cx;
  }

  integrate(scan: LidarScan): void {
    const step = this.cell * 0.5;
    let changed = false;
    for (let i = 0; i < scan.count; i++) {
      const range = scan.ranges[i];
      const dx = (scan.ex[i] - scan.ox) / (range || 1);
      const dy = (scan.ey[i] - scan.oy) / (range || 1);
      const reach = scan.hit[i] ? Math.max(0, range - 0.05) : range;
      for (let s = 0; s <= reach; s += step) {
        const k = this.idx(scan.ox + dx * s, scan.oy + dy * s);
        if (k >= 0 && this.data[k] === UNKNOWN) {
          this.data[k] = FREE;
          changed = true;
        }
      }
      if (scan.hit[i]) {
        const k = this.idx(scan.ex[i], scan.ey[i]);
        if (k >= 0 && this.data[k] !== OCCUPIED) {
          this.data[k] = OCCUPIED;
          changed = true;
        }
      }
    }
    if (changed) this.version++;
  }

  exploredFraction(): number {
    let n = 0;
    for (let i = 0; i < this.data.length; i++) if (this.data[i] !== UNKNOWN) n++;
    return n / this.data.length;
  }
}
