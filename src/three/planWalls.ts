import * as THREE from 'three';
import { Opening } from '../types/house';
import { Layer } from './kit';
import { MatKey } from './materials';

/**
 * Turns a 2D floor plan into walls.
 *
 * Rooms on the plan are clear inside dimensions, so the walls are simply whatever is left
 * between them. The plan is cut into a grid along every room and opening edge; each cell is
 * room, wall or outside, and a wall face is emitted wherever solid meets empty. Moving a
 * room, door or window on the plan therefore moves it in 3D with nothing hard-coded.
 */

export interface PlanRoom {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  paint: MatKey;
  skirting?: boolean;
  /** Wall tiling up to a height, for bathrooms */
  dado?: { mat: MatKey; h: number };
}

export interface CutOpening {
  op: Opening;
  /** Extent of the opening along the wall */
  a0: number;
  a1: number;
  /** Extent of the wall thickness it cuts through */
  p0: number;
  p1: number;
  sill: number;
  head: number;
}

interface WallPlan {
  rooms: PlanRoom[];
  openings: Opening[];
  /** Wall height at a point that is not inside any room; 0 means open air */
  wallHeight: (x: number, z: number) => number;
  /** Finish of a face that looks out onto open air */
  outside: MatKey;
  reveal: (op: Opening) => MatKey;
  y: number;
  xs: number[];
  zs: number[];
}

type Span = [number, number];

const subtract = (from: Span[], cut: Span): Span[] => {
  const out: Span[] = [];
  for (const [a, b] of from) {
    if (cut[1] <= a + 1e-4 || cut[0] >= b - 1e-4) out.push([a, b]);
    else {
      if (cut[0] > a + 1e-4) out.push([a, cut[0]]);
      if (cut[1] < b - 1e-4) out.push([cut[1], b]);
    }
  }
  return out;
};

const uniq = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.filter((x, i) => i === 0 || x - s[i - 1] > 0.004);
};

export function buildPlanWalls(layer: Layer, plan: WallPlan): CutOpening[] {
  const { rooms, y } = plan;
  const ops = plan.openings
    .filter((o) => o.kind !== 'gate')
    .map((op) => {
      const along = op.orientation === 'horizontal' ? op.x : op.y;
      return {
        op,
        horiz: op.orientation === 'horizontal',
        a0: along - op.width / 2,
        a1: along + op.width / 2,
        p: op.orientation === 'horizontal' ? op.y : op.x,
        sill: op.sillHeight,
        head: op.sillHeight + op.height,
        p0: Infinity,
        p1: -Infinity,
      };
    });

  const xs = uniq([...plan.xs, ...rooms.flatMap((r) => [r.x0, r.x1]), ...ops.flatMap((o) => (o.horiz ? [o.a0, o.a1] : []))]);
  const zs = uniq([...plan.zs, ...rooms.flatMap((r) => [r.z0, r.z1]), ...ops.flatMap((o) => (o.horiz ? [] : [o.a0, o.a1]))]);

  interface Cell {
    room: PlanRoom | null;
    solid: Span[];
    full: number;
    reveal: MatKey | null;
  }
  const outsideCell: Cell = { room: null, solid: [], full: 0, reveal: null };
  const grid: Cell[][] = [];

  for (let i = 0; i < xs.length - 1; i++) {
    grid.push([]);
    for (let j = 0; j < zs.length - 1; j++) {
      const cx = (xs[i] + xs[i + 1]) / 2;
      const cz = (zs[j] + zs[j + 1]) / 2;
      const room = rooms.find((r) => cx > r.x0 && cx < r.x1 && cz > r.z0 && cz < r.z1) ?? null;
      const full = room ? 0 : plan.wallHeight(cx, cz);
      let solid: Span[] = full > 0 ? [[0, full]] : [];
      let reveal: MatKey | null = null;
      if (full > 0) {
        for (const o of ops) {
          const along = o.horiz ? cx : cz;
          const perp = o.horiz ? cz : cx;
          if (along > o.a0 && along < o.a1 && Math.abs(perp - o.p) < 1.15) {
            solid = subtract(solid, [o.sill, o.head]);
            reveal = plan.reveal(o.op);
            o.p0 = Math.min(o.p0, o.horiz ? zs[j] : xs[i]);
            o.p1 = Math.max(o.p1, o.horiz ? zs[j + 1] : xs[i + 1]);
          }
        }
      }
      grid[i].push({ room, solid, full, reveal });
    }
  }

  const at = (i: number, j: number) => grid[i]?.[j] ?? outsideCell;

  const side = (cell: Cell, next: Cell, x0: number, z0: number, x1: number, z1: number, nx: number, nz: number) => {
    let spans = cell.solid;
    for (const s of next.solid) spans = subtract(spans, s);
    for (const [a, b] of spans) {
      const room = next.room;
      if (room) {
        const d = room.dado;
        if (d && a < d.h) {
          layer.wallFace(d.mat, x0, z0, x1, z1, y + a, y + Math.min(b, d.h), nx, nz);
          if (b > d.h) layer.wallFace(room.paint, x0, z0, x1, z1, y + d.h, y + b, nx, nz);
        } else layer.wallFace(room.paint, x0, z0, x1, z1, y + a, y + b, nx, nz);
        if (room.skirting && a < 0.01 && b > 1) {
          const t = 0.045;
          layer.box(
            'white',
            nx < 0 ? x0 - t : x0,
            y,
            nz < 0 ? z0 - t : z0,
            nx !== 0 ? t : x1 - x0,
            0.34,
            nz !== 0 ? t : z1 - z0,
            { ease: 0 }
          );
        }
      } else if (next.full > 0) {
        layer.wallFace(next.reveal ?? 'white', x0, z0, x1, z1, y + a, y + b, nx, nz);
      } else {
        layer.wallFace(plan.outside, x0, z0, x1, z1, y + a, y + b, nx, nz);
      }
    }
  };

  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const c = grid[i][j];
      if (!c.solid.length) continue;
      const [x0, x1, z0, z1] = [xs[i], xs[i + 1], zs[j], zs[j + 1]];
      side(c, at(i + 1, j), x1, z0, x1, z1, 1, 0);
      side(c, at(i - 1, j), x0, z0, x0, z1, -1, 0);
      side(c, at(i, j + 1), x0, z1, x1, z1, 0, 1);
      side(c, at(i, j - 1), x0, z0, x1, z0, 0, -1);
      for (const [a, b] of c.solid) {
        // Cut wall tops read as solid poche when a storey is sliced open
        layer.flat(b >= c.full - 0.001 ? 'cut' : 'white', x0, z0, x1, z1, y + b, 1);
        if (a > 0.001) layer.flat(c.reveal ?? 'white', x0, z0, x1, z1, y + a, -1);
      }
    }
  }

  return ops
    .filter((o) => o.p1 > o.p0)
    .map((o) => ({ op: o.op, a0: o.a0, a1: o.a1, p0: o.p0, p1: o.p1, sill: o.sill, head: o.head }));
}

/** Horizontal slab with rectangular holes: separate finishes for top, underside and edges. */
export function buildSlab(
  layer: Layer,
  rect: { x0: number; z0: number; x1: number; z1: number },
  holes: Array<{ x0: number; z0: number; x1: number; z1: number }>,
  y0: number,
  y1: number,
  mats: { top: MatKey; under: MatKey; edge: MatKey }
) {
  const clampX = (v: number) => Math.min(rect.x1, Math.max(rect.x0, v));
  const clampZ = (v: number) => Math.min(rect.z1, Math.max(rect.z0, v));
  const xs = uniq([rect.x0, rect.x1, ...holes.flatMap((h) => [clampX(h.x0), clampX(h.x1)])]);
  const zs = uniq([rect.z0, rect.z1, ...holes.flatMap((h) => [clampZ(h.z0), clampZ(h.z1)])]);
  const solid = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= zs.length - 1) return false;
    const cx = (xs[i] + xs[i + 1]) / 2;
    const cz = (zs[j] + zs[j + 1]) / 2;
    return !holes.some((h) => cx > h.x0 && cx < h.x1 && cz > h.z0 && cz < h.z1);
  };
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < zs.length - 1; j++) {
      if (!solid(i, j)) continue;
      const [a, b, c, d] = [xs[i], zs[j], xs[i + 1], zs[j + 1]];
      layer.flat(mats.top, a, b, c, d, y1, 1);
      layer.flat(mats.under, a, b, c, d, y0, -1);
      if (!solid(i + 1, j)) layer.wallFace(mats.edge, c, b, c, d, y0, y1, 1, 0);
      if (!solid(i - 1, j)) layer.wallFace(mats.edge, a, b, a, d, y0, y1, -1, 0);
      if (!solid(i, j + 1)) layer.wallFace(mats.edge, a, d, c, d, y0, y1, 0, 1);
      if (!solid(i, j - 1)) layer.wallFace(mats.edge, a, b, c, b, y0, y1, 0, -1);
    }
}

/**
 * Frame, glazing or door for an opening that has been cut. The leaf goes on `leaf`; doors that
 * are normally shut also get a second, open leaf on `opened` for when the house is walked through.
 */
export function fitOpening(layer: Layer, leaf: Layer, opened: Layer | null, cut: CutOpening, y: number) {
  const { op, a0, a1, p0, p1, sill, head } = cut;
  const horiz = op.orientation === 'horizontal';
  const mid = (p0 + p1) / 2;
  /** box in (along, up, across) coordinates */
  const put = (mat: MatKey, a: number, h: number, p: number, w: number, hh: number, t: number, ease = 0.012) =>
    horiz ? layer.box(mat, a, y + h, p, w, hh, t, { ease }) : layer.box(mat, p, y + h, a, t, hh, w, { ease });
  const w = a1 - a0;

  if (op.kind === 'window' || op.kind === 'sliding-door') {
    const f = 0.17;
    const t = 0.24;
    put('frame', a0, sill, mid - t / 2, w, f, t);
    put('frame', a0, head - f, mid - t / 2, w, f, t);
    put('frame', a0, sill, mid - t / 2, f, head - sill, t);
    put('frame', a1 - f, sill, mid - t / 2, f, head - sill, t);
    const transom = op.kind === 'sliding-door' ? head - 1.5 : head;
    if (op.kind === 'sliding-door') put('frame', a0, transom - f / 2, mid - t / 2, w, f, t);
    if (w > 2.2) {
      // Two sashes on separate tracks, overlapping at the meeting stile
      const c = (a0 + a1) / 2;
      put('frame', c - 0.11, sill, mid - 0.1, 0.2, transom - sill, 0.09);
      put('frame', c - 0.09, sill, mid + 0.01, 0.2, transom - sill, 0.09);
      if (op.kind === 'sliding-door') {
        put('frame', a0 + f, sill + f, mid + 0.01, 0.13, transom - sill - f, 0.09);
        put('frame', a1 - f - 0.13, sill + f, mid - 0.1, 0.13, transom - sill - f, 0.09);
        put('chrome', c + 0.2, sill + 3.1, mid + 0.1, 0.06, 1.0, 0.09);
      }
    }
    put('glass', a0 + f, sill + f, mid - 0.015, w - 2 * f, head - sill - 2 * f, 0.03, 0);
    if (op.kind === 'window') put('marble', a0 - 0.12, sill - 0.1, p0 - 0.1, w + 0.24, 0.1, p1 - p0 + 0.2);
    return;
  }

  if (op.kind !== 'door') return;

  // Hardwood frame, architrave and a flush leaf with a lever handle
  const j = 0.17;
  const depth = p1 - p0 + 0.09;
  put('timberDark', a0, 0, p0 - 0.045, j, head, depth);
  put('timberDark', a1 - j, 0, p0 - 0.045, j, head, depth);
  put('timberDark', a0, head - j, p0 - 0.045, w, j, depth);

  const leafW = w - 2 * j;
  const start = op.hingeSide === 'start';
  const hinge = start ? a0 + j : a1 - j;
  const hang = (layer: Layer, open: number) => {
    const phi = op.swingDir * open;
    const theta = horiz ? (start ? -phi : Math.PI + phi) : start ? -Math.PI / 2 + phi : Math.PI / 2 - phi;
    const [hx, hz] = horiz ? [hinge, mid] : [mid, hinge];
    const m = new THREE.Matrix4().makeTranslation(hx, y, hz).multiply(new THREE.Matrix4().makeRotationY(theta));
    doorLeaf(layer, m, leafW, head - j);
  };
  hang(leaf, opened ? 0 : 1.3);
  if (opened) hang(opened, 1.3);
}

function doorLeaf(layer: Layer, m: THREE.Matrix4, leafW: number, height: number) {
  layer.with(m, () => {
    layer.box('door', 0.01, 0.03, -0.065, leafW - 0.02, height - 0.05, 0.13, { ease: 0.01 });
    for (const s of [-1, 1]) {
      const z = s * 0.07;
      // Raised beads forming two panels
      for (const [py, ph] of [
        [0.55, 2.3],
        [3.45, height - 4.1],
      ]) {
        const px = 0.36;
        const pw = leafW - 0.72;
        const b = 0.06;
        layer.box('timberDark', px, py, z - 0.015, pw, b, 0.03, { ease: 0.008 });
        layer.box('timberDark', px, py + ph, z - 0.015, pw, b, 0.03, { ease: 0.008 });
        layer.box('timberDark', px, py, z - 0.015, b, ph, 0.03, { ease: 0.008 });
        layer.box('timberDark', px + pw - b, py, z - 0.015, b, ph + b, 0.03, { ease: 0.008 });
      }
      layer.box('chrome', leafW - 0.28, 3.0, z - 0.02, 0.14, 0.5, 0.04, { ease: 0.01 });
      layer.box('chrome', leafW - 0.62, 3.26, z + s * 0.1 - 0.025, 0.46, 0.06, 0.05, { ease: 0.015 });
    }
  });
}
