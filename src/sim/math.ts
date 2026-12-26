export interface Vec2 {
  x: number;
  y: number;
}

export interface Segment {
  a: Vec2;
  b: Vec2;
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const wrapAngle = (a: number): number => {
  const twoPi = Math.PI * 2;
  let r = a % twoPi;
  if (r > Math.PI) r -= twoPi;
  else if (r < -Math.PI) r += twoPi;
  return r;
};

export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

export function closestPointOnSegment(p: Vec2, s: Segment): Vec2 {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return { x: s.a.x, y: s.a.y };
  const t = clamp(((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / l2, 0, 1);
  return { x: s.a.x + t * dx, y: s.a.y + t * dy };
}

export function distToSegment(p: Vec2, s: Segment): number {
  return dist(p, closestPointOnSegment(p, s));
}

/** Ray (origin o, direction d) vs segment. Returns distance along the ray, or null. */
export function raySegment(ox: number, oy: number, dx: number, dy: number, s: Segment): number | null {
  const ex = s.b.x - s.a.x;
  const ey = s.b.y - s.a.y;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return null;
  const wx = s.a.x - ox;
  const wy = s.a.y - oy;
  const t = (wx * ey - wy * ex) / den;
  const u = (wx * dy - wy * dx) / den;
  if (t >= 0 && u >= 0 && u <= 1) return t;
  return null;
}
