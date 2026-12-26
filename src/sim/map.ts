import type { StationId } from '../data/resume';
import type { Segment } from './math';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Station {
  id: StationId;
  x: number;
  y: number;
  heading: number;
  bayW: number;
  bayH: number;
}

export interface WorldMap {
  width: number;
  height: number;
  blocks: Rect[];
  segments: Segment[];
  stations: Station[];
  start: { x: number; y: number; theta: number };
}

function rectSegments(r: Rect): Segment[] {
  const x2 = r.x + r.w;
  const y2 = r.y + r.h;
  return [
    { a: { x: r.x, y: r.y }, b: { x: x2, y: r.y } },
    { a: { x: x2, y: r.y }, b: { x: x2, y: y2 } },
    { a: { x: x2, y: y2 }, b: { x: r.x, y: y2 } },
    { a: { x: r.x, y: y2 }, b: { x: r.x, y: r.y } },
  ];
}

/**
 * 160 m x 100 m proving ground. World frame: +x right, +y down, theta clockwise-positive (screen convention).
 * Six 28x22 m "buildings" and a central block, with corridors >= 10 m wide, plus three 3x3 m pillars.
 */
export function createMap(): WorldMap {
  const width = 160;
  const height = 100;
  const blocks: Rect[] = [
    { x: 30, y: 12, w: 28, h: 22 },
    { x: 74, y: 12, w: 30, h: 22 },
    { x: 120, y: 12, w: 28, h: 22 },
    { x: 30, y: 66, w: 28, h: 22 },
    { x: 74, y: 66, w: 30, h: 22 },
    { x: 120, y: 66, w: 28, h: 22 },
    { x: 70, y: 44, w: 20, h: 12 },
    { x: 44, y: 47, w: 3, h: 3 },
    { x: 128, y: 43, w: 3, h: 3 },
    { x: 112, y: 52, w: 3, h: 3 },
  ];
  const segments: Segment[] = rectSegments({ x: 0, y: 0, w: width, h: height });
  for (const b of blocks) segments.push(...rectSegments(b));

  const bay = { bayW: 10, bayH: 8 };
  const stations: Station[] = [
    { id: 'overview', x: 14, y: 50, heading: 0, ...bay },
    { id: 'experience', x: 66, y: 23, heading: Math.PI / 2, ...bay },
    { id: 'projects', x: 112, y: 23, heading: Math.PI / 2, ...bay },
    { id: 'research', x: 140, y: 50, heading: 0, ...bay },
    { id: 'skills', x: 66, y: 77, heading: Math.PI / 2, ...bay },
    { id: 'education', x: 112, y: 77, heading: Math.PI / 2, ...bay },
    { id: 'contact', x: 140, y: 94, heading: 0, ...bay },
  ];
  return { width, height, blocks, segments, stations, start: { x: 14, y: 50, theta: 0 } };
}

export function stationContaining(map: WorldMap, x: number, y: number): Station | null {
  for (const s of map.stations) {
    if (Math.abs(x - s.x) <= s.bayW / 2 && Math.abs(y - s.y) <= s.bayH / 2) return s;
  }
  return null;
}
