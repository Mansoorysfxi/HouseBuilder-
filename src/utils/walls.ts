import { Opening, Room } from '../types/house';

/** What stands against which wall of a room. Shared by the 2D plan and the 3D model so that they agree. */

export type Side = 'n' | 's' | 'w' | 'e';

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export const OPPOSITE: Record<Side, Side> = { n: 's', s: 'n', w: 'e', e: 'w' };

export function sideOf(o: Opening, r: Rect): Side | null {
  const near = 1.1;
  if (o.orientation === 'horizontal') {
    if (o.x < r.x0 - 0.2 || o.x > r.x1 + 0.2) return null;
    if (Math.abs(o.y - r.z0) < near) return 'n';
    if (Math.abs(o.y - r.z1) < near) return 's';
  } else {
    if (o.y < r.z0 - 0.2 || o.y > r.z1 + 0.2) return null;
    if (Math.abs(o.x - r.x0) < near) return 'w';
    if (Math.abs(o.x - r.x1) < near) return 'e';
  }
  return null;
}

/** Walls ranked by how free they are: no door first, then no window, then length. */
export function rankWalls(r: Rect, openings: Opening[], openSides: Set<Side>): Side[] {
  const cost: Record<Side, number> = { n: 0, s: 0, w: 0, e: 0 };
  for (const o of openings) {
    const s = sideOf(o, r);
    if (s) cost[s] += o.kind === 'window' ? 3 : 10;
  }
  openSides.forEach((s) => (cost[s] += 100));
  const len = (s: Side) => (s === 'n' || s === 's' ? r.x1 - r.x0 : r.z1 - r.z0);
  return (['n', 'w', 'e', 's'] as Side[]).sort((a, b) => cost[a] - len(a) * 0.1 - (cost[b] - len(b) * 0.1));
}

/** Sides that run straight into a neighbouring room have no wall to stand against. */
export function openSidesOf(rect: Rect, room: Room, all: Room[]): Set<Side> {
  const [w, d] = [rect.x1 - rect.x0, rect.z1 - rect.z0];
  const openSides = new Set<Side>();
  for (const o of all) {
    if (o.id === room.id || o.type === 'stairs') continue;
    const ox = Math.min(rect.x1, o.x + o.w) - Math.max(rect.x0, o.x);
    const oz = Math.min(rect.z1, o.y + o.h) - Math.max(rect.z0, o.y);
    if (oz > d * 0.4 && Math.abs(o.x + o.w - rect.x0) < 0.06) openSides.add('w');
    if (oz > d * 0.4 && Math.abs(o.x - rect.x1) < 0.06) openSides.add('e');
    if (ox > w * 0.4 && Math.abs(o.y + o.h - rect.z0) < 0.06) openSides.add('n');
    if (ox > w * 0.4 && Math.abs(o.y - rect.z1) < 0.06) openSides.add('s');
  }
  return openSides;
}

export interface Run {
  side: Side;
  /** Extent along the wall, left to right as seen facing it */
  from: number;
  to: number;
}

/** Depth of a sofa from the wall to the front of its seat */
export const SOFA = 3.05;

export interface GuestSeats {
  /** Wall behind the main sofa. Everything else is in that wall's frame: along it, then out from it. */
  side: Side;
  sofa: [number, number];
  /** Smaller seats along the walls to either side, facing each other, as extents out from the main wall */
  left: [number, number] | null;
  right: [number, number] | null;
  table: { x: number; z: number; r: number };
}

/** Sofas around a table: the main one opposite the door, and every way in left clear. */
export function guestSeats(r: Rect, openings: Opening[], openSides: Set<Side>): GuestSeats {
  const doors = openings.filter((o) => o.kind !== 'window' && o.kind !== 'gate').map((o) => sideOf(o, r));
  const free = (s: Side) => !openSides.has(s) && !doors.includes(s);
  const facing = doors.map((s) => s && OPPOSITE[s]).find((s) => s && free(s));
  const side = facing || rankWalls(r, openings, openSides)[0];
  const [w, d] = side === 'n' || side === 's' ? [r.x1 - r.x0, r.z1 - r.z0] : [r.z1 - r.z0, r.x1 - r.x0];
  const toLeft = ({ n: 'w', s: 'e', w: 's', e: 'n' } as const)[side];

  const from = SOFA + 0.2;
  // A door opposite needs its full swing
  const to = d - (doors.includes(OPPOSITE[side]) ? 2.85 : 0.5);
  const seat = (s: Side, want: number): [number, number] | null => {
    const len = Math.min(want, to - from);
    return free(s) && len >= 2.6 ? [(from + to - len) / 2, (from + to + len) / 2] : null;
  };
  const left = w >= SOFA + 4.4 ? seat(toLeft, 4.8) : null;
  const right = w >= (left ? 2 * SOFA + 3 : SOFA + 4.4) ? seat(OPPOSITE[toLeft], left ? 2.9 : 4.8) : null;
  // Side seats may stand in front of the arms of the main sofa, but not of its cushions
  const [a, b] = [left ? SOFA - 0.55 : 0.4, w - (right ? SOFA - 0.55 : 0.4)];
  const len = Math.min(7, b - a);
  const x = (a + b) / 2;
  const clear = Math.min(x - (left ? SOFA : 0), w - (right ? SOFA : 0) - x);
  return { side, sofa: [x - len / 2, x + len / 2], left, right, table: { x, z: SOFA + 2.15, r: Math.max(0.7, Math.min(1.35, clear - 0.85)) } };
}

export const COUNTER = 2.1;

/** An L of kitchen counters that keeps clear of the doors. */
export function kitchenRuns(r: Rect, openings: Opening[], openSides: Set<Side>): { main: Run; second: Run | null; sinkOn: 'main' | 'second'; sill: number } {
  const walls = rankWalls(r, openings, openSides);
  const len = (s: Side) => (s === 'n' || s === 's' ? r.x1 - r.x0 : r.z1 - r.z0);
  const main = walls[0];
  // A counter would stand in front of a door that is close to its end
  const blocksDoor = (s: Side) =>
    openings.some((o) => {
      const at = o.kind === 'door' || o.kind === 'double-door' ? sideOf(o, r) : null;
      if (!at || at === s || at === OPPOSITE[s]) return false;
      const gap = s === 'n' ? o.y - r.z0 : s === 's' ? r.z1 - o.y : s === 'w' ? o.x - r.x0 : r.x1 - o.x;
      return gap - o.width / 2 < COUNTER;
    });
  const spare = walls.slice(1).filter((s) => s !== OPPOSITE[main] && !openSides.has(s));
  const side = spare.find((s) => !blocksDoor(s)) ?? spare[0];
  // The sink goes under the window when the shorter run has one
  const sill = Math.min(...openings.filter((o) => o.kind === 'window' && side && sideOf(o, r) === side).map((o) => o.sillHeight));
  // Continue the L from the shared corner without overlapping the main run
  const startsAtMain = side && ({ n: 'w', s: 'e', w: 's', e: 'n' } as const)[side] === main;
  return {
    main: { side: main, from: 0, to: len(main) },
    second: side ? { side, from: startsAtMain ? COUNTER : 0.2, to: len(side) - (startsAtMain ? 0.2 : COUNTER) } : null,
    sinkOn: sill < 9 ? 'second' : 'main',
    sill,
  };
}
