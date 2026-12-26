import type { BuiltHouse, IndoorRoom } from './buildHouse3D';
import { collectTriangles } from './roomLight';

/**
 * Where a person can stand, what they can see from there, and how to walk between two spots.
 * Everything is read off the finished model, so it follows any change to the plan.
 */

const CELL = 0.25;
/** How close to a wall or a piece of furniture the camera may come */
const BODY = 0.72;
export const EYE = 5.1;

export interface Spot {
  x: number;
  z: number;
  /** Radians; 0 looks towards the rear of the plot, positive turns right */
  yaw: number;
  pitch: number;
}

export interface Viewpoint extends Spot {
  room: IndoorRoom;
}

type Pt = [number, number];

class Storey {
  /** Anything a person would bump into, and anything that blocks the view at eye level */
  readonly solid: Uint8Array;
  readonly tall: Uint8Array;
  /** As `tall`, plus open door leaves: they can be walked past but would fill a picture */
  readonly blind: Uint8Array;
  readonly free: Uint8Array;
  /** Which connected area a free cell belongs to */
  readonly area: Int16Array;

  constructor(readonly w: number, readonly h: number) {
    const n = w * h;
    this.solid = new Uint8Array(n);
    this.tall = new Uint8Array(n);
    this.blind = new Uint8Array(n);
    this.free = new Uint8Array(n);
    this.area = new Int16Array(n).fill(-1);
  }

  mark(grid: Uint8Array, x0: number, z0: number, x1: number, z1: number) {
    const e = 0.01;
    const i1 = Math.min(this.w - 1, Math.floor((x1 + e) / CELL));
    const j1 = Math.min(this.h - 1, Math.floor((z1 + e) / CELL));
    for (let j = Math.max(0, Math.floor((z0 - e) / CELL)); j <= j1; j++)
      for (let i = Math.max(0, Math.floor((x0 - e) / CELL)); i <= i1; i++) grid[j * this.w + i] = 1;
  }

  /** Cells within `BODY` of something solid, or off the floor, cannot be stood on. */
  finish(onFloor: (x: number, z: number) => boolean) {
    const { w, h } = this;
    const r = Math.ceil(BODY / CELL);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        if (!onFloor((i + 0.5) * CELL, (j + 0.5) * CELL)) continue;
        let clear = 1;
        for (let b = -r; b <= r && clear; b++)
          for (let a = -r; a <= r; a++) {
            if (Math.hypot(a, b) * CELL > BODY) continue;
            const [x, y] = [i + a, j + b];
            if (x < 0 || y < 0 || x >= w || y >= h || this.solid[y * w + x]) {
              clear = 0;
              break;
            }
          }
        this.free[j * w + i] = clear;
      }
    let id = 0;
    const todo: number[] = [];
    for (let c = 0; c < w * h; c++) {
      if (!this.free[c] || this.area[c] >= 0) continue;
      todo.push(c);
      this.area[c] = id;
      while (todo.length) {
        const q = todo.pop()!;
        for (const d of [1, -1, w, -w]) {
          const n = q + d;
          if (n < 0 || n >= w * h || (Math.abs(d) === 1 && Math.floor(n / w) !== Math.floor(q / w))) continue;
          if (this.free[n] && this.area[n] < 0) {
            this.area[n] = id;
            todo.push(n);
          }
        }
      }
      id++;
    }
  }

  cell(x: number, z: number) {
    const i = Math.floor(x / CELL);
    const j = Math.floor(z / CELL);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i;
  }
  centre(c: number): Pt {
    return [((c % this.w) + 0.5) * CELL, (Math.floor(c / this.w) + 0.5) * CELL];
  }
  isFree(x: number, z: number) {
    const c = this.cell(x, z);
    return c >= 0 && !!this.free[c];
  }

  /** Distance along a heading before the grid is hit, up to `max`. */
  reach(grid: Uint8Array, stopAt: 0 | 1, x: number, z: number, dx: number, dz: number, max: number) {
    const step = CELL * 0.45;
    for (let d = 0; d < max; d += step) {
      const c = this.cell(x + dx * d, z + dz * d);
      if (c < 0) return d;
      if (!!grid[c] === !!stopAt && d > 0) return d;
    }
    return max;
  }

  /** Nearest free cell, optionally within one connected area. */
  nearest(x: number, z: number, area = -1, max = 40): Pt | null {
    let best: Pt | null = null;
    let bd = max;
    for (let c = 0; c < this.free.length; c++) {
      if (!this.free[c] || (area >= 0 && this.area[c] !== area)) continue;
      const p = this.centre(c);
      const d = Math.hypot(p[0] - x, p[1] - z);
      if (d < bd) [best, bd] = [p, d];
    }
    return best;
  }

  areaAt(x: number, z: number) {
    const c = this.cell(x, z);
    return c < 0 ? -1 : this.area[c];
  }

  /** Shortest walk between two free spots, corners cut where there is room to. */
  path(from: Pt, to: Pt): Pt[] | null {
    const { w, h, free } = this;
    const [s, e] = [this.cell(...from), this.cell(...to)];
    if (s < 0 || e < 0 || !free[s] || !free[e] || this.area[s] !== this.area[e]) return null;
    const cost = new Float32Array(w * h).fill(Infinity);
    const prev = new Int32Array(w * h).fill(-1);
    const done = new Uint8Array(w * h);
    const [ex, ey] = [e % w, Math.floor(e / w)];
    const guess = (c: number) => Math.hypot((c % w) - ex, Math.floor(c / w) - ey);
    // Buckets keep this a simple priority queue; costs are bounded by the size of the plan
    const buckets: number[][] = [];
    const push = (c: number, f: number) => (buckets[Math.floor(f * 2)] ??= []).push(c);
    cost[s] = 0;
    push(s, guess(s));
    for (let b = 0; b < buckets.length; b++) {
      while (buckets[b]?.length) {
        const c = buckets[b].pop()!;
        if (done[c]) continue;
        done[c] = 1;
        if (c === e) {
          b = buckets.length;
          break;
        }
        const [x, y] = [c % w, Math.floor(c / w)];
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const [nx, ny] = [x + dx, y + dy];
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const n = ny * w + nx;
            if (!free[n] || done[n] || (dx && dy && (!free[y * w + nx] || !free[ny * w + x]))) continue;
            const g = cost[c] + (dx && dy ? 1.4142 : 1);
            if (g >= cost[n]) continue;
            cost[n] = g;
            prev[n] = c;
            const f = Math.floor((g + guess(n)) * 2);
            if (f < b) (buckets[b] ??= []).push(n);
            else push(n, g + guess(n));
          }
      }
    }
    if (!done[e]) return null;
    const cells: Pt[] = [];
    for (let c = e; c >= 0; c = prev[c]) cells.push(this.centre(c));
    cells.reverse();
    cells[0] = from;
    cells[cells.length - 1] = to;
    const out: Pt[] = [cells[0]];
    let i = 0;
    while (i < cells.length - 1) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.straight(cells[i], cells[j])) j--;
      out.push(cells[j]);
      i = j;
    }
    return out;
  }

  private straight(a: Pt, b: Pt) {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.ceil(d / (CELL * 0.45));
    for (let i = 1; i < n; i++) if (!this.isFree(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)) return false;
    return true;
  }
}

export class Interior {
  private storeys: Storey[];
  private views = new Map<string, Viewpoint | null>();
  /** Spots covered by furniture: x, z, storey */
  private furniture: Array<[number, number, number]> = [];

  constructor(private house: BuiltHouse, plan: { w: number; d: number }, private aspect = 1.5) {
    const [w, h] = [Math.ceil(plan.w / CELL), Math.ceil(plan.d / CELL)];
    this.storeys = [0, 1, 2].map(() => new Storey(w, h));
    const floors = house.floorY;
    // Open doors, glazing and trim do not stop anyone
    const { pos } = collectTriangles(house, (p) => /^(door|timberDark|chrome|glass$|glassFrost|frame|lamp|plaque)/.test(p));
    const see = collectTriangles(house, (p) => /^(door|timberDark|chrome|glass|frame|lamp|plaque|bar)/.test(p)).pos;
    const raster = (tris: number[], pick: 'solid' | 'tall' | 'blind', lo: number, hi: number) => {
      for (let i = 0; i < tris.length; i += 9) {
        const y0 = Math.min(tris[i + 1], tris[i + 4], tris[i + 7]);
        const y1 = Math.max(tris[i + 1], tris[i + 4], tris[i + 7]);
        for (let s = 0; s < 3; s++) {
          if (y1 < floors[s] + lo || y0 > floors[s] + hi) continue;
          const st = this.storeys[s];
          st.mark(
            st[pick],
            Math.min(tris[i], tris[i + 3], tris[i + 6]),
            Math.min(tris[i + 2], tris[i + 5], tris[i + 8]),
            Math.max(tris[i], tris[i + 3], tris[i + 6]),
            Math.max(tris[i + 2], tris[i + 5], tris[i + 8])
          );
        }
      }
    };
    raster(pos, 'solid', 0.45, 5.4);
    raster(see, 'tall', 4.6, 5.4);
    raster(collectTriangles(house, (p) => p !== 'door').pos, 'blind', 4.6, 5.4);
    this.storeys.forEach((st) => st.tall.forEach((v, i) => v && (st.blind[i] = 1)));
    const cells = new Set<string>();
    const kit = collectTriangles(house, (p) => !/^(sofa|linen|throw|granite|ceramic|cabinet|black|timberLight)$/.test(p)).pos;
    for (let i = 0; i < kit.length; i += 9) {
      const [x, y, z] = [(kit[i] + kit[i + 3] + kit[i + 6]) / 3, (kit[i + 1] + kit[i + 4] + kit[i + 7]) / 3, (kit[i + 2] + kit[i + 5] + kit[i + 8]) / 3];
      const s = y > floors[2] ? 2 : y > floors[1] ? 1 : 0;
      if (y - floors[s] > 0.4 && y - floors[s] < 7.5) cells.add(`${Math.floor(x / 0.7)},${Math.floor(z / 0.7)},${s}`);
    }
    this.furniture = [...cells].map((c) => c.split(',').map(Number)).map(([i, j, s]) => [(i + 0.5) * 0.7, (j + 0.5) * 0.7, s]);
    this.storeys.forEach((st, s) => {
      const shafts = house.rooms.filter((r) => r.storey === s && r.type === 'open');
      st.finish((x, z) => !shafts.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) && z < plan.d - 0.2);
    });
  }

  roomAt(storey: number, x: number, z: number): IndoorRoom | null {
    let best: IndoorRoom | null = null;
    let bd = 1.2;
    for (const r of this.house.rooms) {
      if (r.storey !== storey) continue;
      const d = Math.max(r.x0 - x, x - r.x1, r.z0 - z, z - r.z1, 0);
      const size = (q: IndoorRoom) => (q.x1 - q.x0) * (q.z1 - q.z0);
      if (d < bd || (best && d === 0 && bd === 0 && size(r) < size(best))) [best, bd] = [r, d];
    }
    return best;
  }

  /** Can someone stand here? */
  clear(storey: number, x: number, z: number) {
    return this.storeys[storey].isFree(x, z);
  }

  /** Is there a clear line at eye level between two spots on the same storey? */
  sees(storey: number, x: number, z: number, tx: number, tz: number) {
    const d = Math.hypot(tx - x, tz - z);
    const st = this.storeys[storey];
    return d < 0.6 || st.reach(st.blind, 1, x, z, (tx - x) / d, (tz - z) / d, d) > d - 0.35;
  }

  /** The spot in a room that takes in the most of it, as a photographer would choose. */
  viewpoint(room: IndoorRoom): Viewpoint | null {
    if (this.views.has(room.key)) return this.views.get(room.key)!;
    const v = this.solve(room);
    this.views.set(room.key, v);
    return v;
  }

  private solve(room: IndoorRoom): Viewpoint | null {
    if (room.stand) return { room, ...room.stand };
    const st = this.storeys[room.storey];
    const { x0, z0, x1, z1 } = room;

    // Everything worth seeing: points along the walls and across the floor of the room
    const marks: Array<[number, number, number]> = [];
    const add = (x: number, z: number, w: number) => marks.push([x, z, w]);
    const step = 0.6;
    for (let x = x0 + 0.3; x < x1; x += step) [z0 + 0.35, z1 - 0.35].forEach((z) => add(x, z, 1));
    for (let z = z0 + 0.3; z < z1; z += step) [x0 + 0.35, x1 - 0.35].forEach((x) => add(x, z, 1));
    for (let x = x0 + 1; x < x1; x += 1.5) for (let z = z0 + 1; z < z1; z += 1.5) add(x, z, 0.8);
    for (const w of room.windows) add(w[0], w[1], 5);
    // Beds, sofas, worktops and basins matter more than bare wall
    const things = this.furniture.filter((f) => f[2] === room.storey && f[0] > x0 && f[0] < x1 && f[1] > z0 && f[1] < z1);
    const share = (marks.length * 0.9) / Math.max(1, things.length);
    for (const f of things) add(f[0], f[1], share);

    const half = Math.atan(Math.tan((31 * Math.PI) / 180) * Math.min(1.7, Math.max(0.8, this.aspect))) * 0.94;
    let best: Viewpoint | null = null;
    let top = -1;
    // The largest connected area is the one that can be walked to
    const count = new Map<number, number>();
    st.area.forEach((a) => a >= 0 && count.set(a, (count.get(a) ?? 0) + 1));
    const main = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;

    for (let z = z0 + 0.3; z < z1; z += 0.5)
      for (let x = x0 + 0.3; x < x1; x += 0.5) {
        const c = st.cell(x, z);
        if (c < 0 || !st.free[c]) continue;
        const reachable = st.area[c] === main ? 1 : 0.7;
        const seen: Array<[number, number, number]> = [];
        for (const [mx, mz, w] of marks) {
          const d = Math.hypot(mx - x, mz - z);
          if (d < 0.8) continue;
          if (st.reach(st.blind, 1, x, z, (mx - x) / d, (mz - z) / d, d - 0.45) < d - 0.5) continue;
          // Things a few feet away read best; right up against the lens they only fill the frame
          seen.push([Math.atan2(mx - x, -(mz - z)), w, Math.min(1, d / 5)]);
        }
        for (let k = 0; k < 32; k++) {
          const yaw = (k / 32) * Math.PI * 2;
          let s = 0;
          for (const [a, w, near] of seen) {
            const off = Math.abs(Math.atan2(Math.sin(a - yaw), Math.cos(a - yaw)));
            if (off < half) s += w * near * (1 - 0.35 * (off / half) ** 2);
          }
          s *= reachable;
          if (s > top) {
            top = s;
            best = { room, x, z, yaw, pitch: -0.12 };
          }
        }
      }
    if (best || (x1 - x0) * (z1 - z0) < 9) return best ?? this.middle(room);
    const p = st.nearest((x0 + x1) / 2, (z0 + z1) / 2, -1, Math.max(x1 - x0, z1 - z0) / 2 + 0.5);
    return p && p[0] > x0 && p[0] < x1 && p[1] > z0 && p[1] < z1 ? { room, x: p[0], z: p[1], yaw: 0, pitch: -0.08 } : this.middle(room);
  }

  /** Too tight to step into: look in from just inside the longer way. */
  private middle(room: IndoorRoom): Viewpoint {
    const { x0, z0, x1, z1 } = room;
    const wide = x1 - x0 > z1 - z0;
    return wide
      ? { room, x: x1 - 0.7, z: (z0 + z1) / 2, yaw: -Math.PI / 2, pitch: -0.28 }
      : { room, x: (x0 + x1) / 2, z: z1 - 0.7, yaw: 0, pitch: -0.28 };
  }

  /** Where a click lands: along the line of sight, no further than the first wall. */
  landing(storey: number, x: number, z: number, dx: number, dz: number, dist: number): Pt | null {
    const st = this.storeys[storey];
    const reach = st.reach(st.tall, 1, x, z, dx, dz, dist);
    const [tx, tz] = [x + dx * Math.max(0, reach - 0.2), z + dz * Math.max(0, reach - 0.2)];
    const from = st.nearest(x, z, -1, 3);
    return st.nearest(tx, tz, from ? st.areaAt(...from) : -1, 6);
  }

  walk(storey: number, from: Pt, to: Pt): Pt[] | null {
    const st = this.storeys[storey];
    const a = st.isFree(...from) ? from : st.nearest(...from, -1, 3);
    if (!a) return null;
    const p = st.path(a, st.isFree(...to) ? to : (st.nearest(...to, st.areaAt(...a), 1.5) ?? to));
    return p && a !== from ? [from, ...p] : p;
  }

  /** One step with sliding along walls; stays put when boxed in. */
  step(storey: number, x: number, z: number, dx: number, dz: number): Pt {
    const st = this.storeys[storey];
    if (!st.isFree(x, z)) return st.nearest(x, z, -1, 3) ?? [x, z];
    if (st.isFree(x + dx, z + dz)) return [x + dx, z + dz];
    if (st.isFree(x + dx, z)) return [x + dx, z];
    if (st.isFree(x, z + dz)) return [x, z + dz];
    return [x, z];
  }
}
