import * as THREE from 'three';
import { Opening, Room } from '../types/house';
import { BEDSIDE, BedPlace, GuestSeats, OPPOSITE, Rect, SOFA, Side, bedPlace, guestSeats, kitchenRuns, openSidesOf, rankWalls, sideOf } from '../utils/walls';
import { Layer } from './kit';
import { MatKey } from './materials';

/** Local frame with the wall along x at z = 0 and the room in front of it. */
function frame(r: Rect, side: Side, y: number): { m: THREE.Matrix4; w: number; d: number } {
  const [ox, oz, rot] = (
    {
      n: [r.x0, r.z0, 0],
      s: [r.x1, r.z1, Math.PI],
      w: [r.x0, r.z1, Math.PI / 2],
      e: [r.x1, r.z0, -Math.PI / 2],
    } as const
  )[side];
  const m = new THREE.Matrix4().makeTranslation(ox, y, oz).multiply(new THREE.Matrix4().makeRotationY(rot));
  const along = side === 'n' || side === 's';
  return { m, w: along ? r.x1 - r.x0 : r.z1 - r.z0, d: along ? r.z1 - r.z0 : r.x1 - r.x0 };
}

function bed(L: Layer, { at, w: bw, d: bd, tables }: BedPlace) {
  if (bw < 3 || bd < 5) return;
  const x = at - bw / 2;
  L.box('rug', x - 1.1, 0, 2.2, bw + 2.2, 0.05, bd - 0.6, { ease: 0.02 });
  L.box('timberDark', x - 0.1, 0.35, 0.3, bw + 0.2, 0.55, bd, { ease: 0.04 });
  L.box('black', x + 0.3, 0, 0.7, bw - 0.6, 0.35, bd - 0.9, { ease: 0 });
  // Upholstered headboard in vertical channels
  const ch = Math.round((bw + 0.7) / 0.72);
  for (let i = 0; i < ch; i++) {
    const cw = (bw + 0.7) / ch;
    L.box('sofa', x - 0.35 + i * cw, 0.3, 0.06, cw, 3.6, 0.28, { ease: 0.09 });
  }
  artwork(L, at, 4.75, Math.min(4.2, bw * 0.72), 2.3, 1);
  L.box('linen', x, 0.88, 0.36, bw, 0.75, bd - 0.1, { ease: 0.16 });
  L.box('linen', x - 0.09, 1.0, 2.5, bw + 0.18, 0.74, bd - 2.3, { ease: 0.13 });
  L.box('throw', x - 0.11, 1.04, bd - 1.9, bw + 0.22, 0.74, 1.35, { ease: 0.1 });
  const pw = bw * 0.42;
  for (const px of [x + bw * 0.05, x + bw * 0.53]) {
    L.box('linen', px, 1.6, 0.42, pw, 0.42, 1.25, { ease: 0.18 });
    L.with(new THREE.Matrix4().makeTranslation(px + 0.12, 1.75, 1.15).multiply(new THREE.Matrix4().makeRotationX(-0.75)), () =>
      L.box('sofa', 0, 0, 0, pw - 0.24, 0.32, 0.95, { ease: 0.14 })
    );
  }
  if (tables[0]) lampTable(L, x - BEDSIDE, 0.1);
  if (tables[1]) lampTable(L, x + bw + BEDSIDE - 1.45, 0.1);
}

/** Small cabinet with a lit table lamp. */
function lampTable(L: Layer, x: number, z: number) {
  L.box('timberLight', x, 0.3, z, 1.45, 1.35, 1.3, { ease: 0.03 });
  L.box('timberDark', x + 0.05, 0.98, z + 1.3, 1.35, 0.025, 0.012, { ease: 0 });
  L.cylinder('ceramic', x + 0.72, 1.65, z + 0.55, 0.12, 0.2, 0.6);
  L.cylinder('linen', x + 0.72, 2.2, z + 0.55, 0.32, 0.46, 0.62);
  L.cylinder('lampIn', x + 0.72, 2.815, z + 0.55, 0.3, 0.3, 0.012);
  L.cylinder('lampIn', x + 0.72, 2.19, z + 0.55, 0.42, 0.42, 0.012);
}

/** Framed abstract in the room's own colours. */
function artwork(L: Layer, cx: number, y: number, w: number, h: number, seed: number) {
  const x = cx - w / 2;
  L.box('black', x, y, 0.02, w, h, 0.1, { ease: 0.01 });
  L.box('linen', x + 0.06, y + 0.06, 0.1, w - 0.12, h - 0.12, 0.03, { ease: 0 });
  const [iw, ih] = [w - 0.7, h - 0.7];
  const [ix, iy] = [x + 0.35, y + 0.35];
  const mats = seed % 2 ? (['rug', 'throw', 'timberLight', 'sofa'] as const) : (['timberLight', 'rug', 'sofa', 'throw'] as const);
  L.box(mats[0], ix, iy, 0.13, iw, ih, 0.006, { ease: 0 });
  L.box(mats[1], ix, iy, 0.136, iw * 0.62, ih * 0.46, 0.006, { ease: 0 });
  L.cylinderZ(mats[2], ix + iw * 0.64, iy + ih * 0.62, 0.142, Math.min(iw, ih) * 0.24, 0.006);
  L.box(mats[3], ix + iw * 0.3, iy + ih * 0.12, 0.148, iw * 0.7, ih * 0.1, 0.006, { ease: 0 });
}

/** Split air conditioner high on the wall. */
function airCon(L: Layer, cx: number, top: number) {
  L.box('cabinet', cx - 1.45, top - 0.95, 0.02, 2.9, 0.95, 0.68, { ease: 0.09 });
  L.box('black', cx - 1.3, top - 0.88, 0.5, 2.6, 0.07, 0.19, { ease: 0 });
}

/** Pleated curtains drawn back to either side of an opening `w` wide, hung from a rail. */
function curtains(L: Layer, cx: number, w: number, top: number) {
  const gather = Math.min(1.25, 0.5 + w * 0.16);
  const half = w / 2 + gather * 0.75;
  L.bar('black', new THREE.Vector3(cx - half - 0.25, top, 0.3), new THREE.Vector3(cx + half + 0.25, top, 0.3), 0.07, 0.07, true);
  const n = Math.round(gather / 0.17);
  for (const s of [-1, 1])
    for (let i = 0; i < n; i++) {
      const g = new THREE.CylinderGeometry(0.115, 0.14, top - 0.06, 10, 1, true);
      L.add('linen', g, new THREE.Matrix4().makeTranslation(cx + s * (half - (i + 0.5) * (gather / n)), (top + 0.06) / 2, 0.3 + (i % 2 ? 0.05 : -0.05)));
    }
}

function tvWall(L: Layer, w: number) {
  const uw = Math.min(5.6, w - 1.6);
  const x = (w - uw) / 2;
  L.box('timberLight', x, 0.55, 0.05, uw, 1.15, 1.25, { ease: 0.03 });
  for (let i = 1; i < 3; i++) L.box('timberDark', x + (uw * i) / 3, 0.6, 1.3, 0.025, 1.05, 0.01, { ease: 0 });
  L.box('black', x + uw * 0.12, 2.6, 0.06, uw * 0.76, uw * 0.42, 0.14, { ease: 0.02 });
}

/** Upholstered seat `sw` wide with its back to the wall: an armchair, or a sofa for two or three. */
function couch(L: Layer, x: number, sw: number, pillows = true) {
  const arm = 0.55;
  L.box('sofa', x, 0.35, 0.15, sw, 0.8, 2.9, { ease: 0.1 });
  L.box('sofa', x, 0.35, 0.15, sw, 2.3, 0.75, { ease: 0.16 });
  L.box('sofa', x, 0.35, 0.15, arm, 1.65, 2.9, { ease: 0.15 });
  L.box('sofa', x + sw - arm, 0.35, 0.15, arm, 1.65, 2.9, { ease: 0.15 });
  const n = sw > 5.6 ? 3 : sw > 3.4 ? 2 : 1;
  const cw = (sw - 2 * arm) / n;
  for (let i = 0; i < n; i++) {
    L.box('sofa', x + arm + i * cw + 0.02, 1.1, 0.85, cw - 0.04, 0.5, 2.15, { ease: 0.13 });
    L.box('sofa', x + arm + i * cw + 0.04, 1.5, 0.72, cw - 0.08, 1.25, 0.6, { ease: 0.18 });
  }
  if (pillows) L.box('throw', x + arm + 0.1, 1.62, 1.15, 1.25, 1.15, 0.45, { ease: 0.17 });
  if (pillows && n > 1) L.box('linen', x + sw - arm - 1.35, 1.62, 1.15, 1.2, 1.1, 0.42, { ease: 0.17 });
  for (const lx of [x + 0.2, x + sw - 0.35]) for (const lz of [0.4, 2.7]) L.box('black', lx, 0, lz, 0.15, 0.36, 0.15, { ease: 0.01 });
}

/** Room for receiving guests: sofas on three sides of a low table. */
function sittingRoom(L: Layer, w: number, s: GuestSeats) {
  const [x0, x1] = s.sofa;
  const { x, z, r } = s.table;
  const end = Math.max(z + r + 0.8, s.left?.[1] ?? 0, s.right?.[1] ?? 0);
  const [r0, r1] = [s.left ? 1.5 : x0 - 0.3, w - (s.right ? 1.5 : w - x1 - 0.3)];
  L.box('rug', r0, 0, 1.9, r1 - r0, 0.05, end - 1.5, { ease: 0.02 });
  couch(L, x0, x1 - x0);
  const pic = Math.min(2.1, (x1 - x0) * 0.36);
  artwork(L, x - pic * 0.62, 4.1, pic, 2.7, 2);
  artwork(L, x + pic * 0.62, 4.1, pic, 2.7, 3);
  if (s.left) {
    const [a, b] = s.left;
    L.with(new THREE.Matrix4().makeTranslation(0, 0, b).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)), () => {
      couch(L, 0, b - a);
      artwork(L, (b - a) / 2, 4.3, Math.min(3.4, b - a - 0.4), 2.1, 1);
    });
    if (x0 > 2.2) lampTable(L, (x0 - 1.45) / 2, 0.25);
  }
  if (s.right) {
    const [a, b] = s.right;
    L.with(new THREE.Matrix4().makeTranslation(w, 0, a).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2)), () => couch(L, 0, b - a, b - a > 3.4));
    if (w - x1 > 2.2) lampTable(L, (w + x1 - 1.45) / 2, 0.25);
  }
  L.cylinder('marble', x, 1.2, z, r, r, 0.12, 48);
  L.cylinder('timberDark', x, 0.05, z, r * 0.42, r * 0.55, 1.15, 32);
  L.box('timberLight', x - 0.55, 1.32, z - 0.3, 0.9, 0.08, 0.65, { ease: 0.01 });
  L.cylinder('ceramic', x + r * 0.45, 1.32, z + 0.15, 0.15, 0.21, 0.45);
}

function lounge(L: Layer, w: number, d: number) {
  const sw = Math.min(7.0, w - 1.2);
  const x = (w - sw) / 2;
  L.box('rug', x - 0.2, 0, 1.6, sw + 0.4, 0.05, Math.min(5.4, d - 2.6), { ease: 0.02 });
  artwork(L, w / 2 - sw * 0.17, 4.1, sw * 0.3, 2.7, 2);
  artwork(L, w / 2 + sw * 0.19, 4.1, sw * 0.3, 2.7, 3);
  couch(L, x, sw);
  if (d > 6.4) {
    const tw = Math.min(3.8, sw * 0.6);
    const tx = (w - tw) / 2;
    L.box('marble', tx, 1.15, 4.0, tw, 0.12, 1.9, { ease: 0.03 });
    L.box('timberDark', tx + 0.2, 0.05, 4.2, tw - 0.4, 0.2, 1.5, { ease: 0.02 });
    for (const lx of [tx + 0.2, tx + tw - 0.36]) for (const lz of [4.15, 5.6]) L.box('black', lx, 0.05, lz, 0.13, 1.1, 0.13, { ease: 0.01 });
    L.box('timberLight', tx + 0.5, 1.27, 4.5, 0.95, 0.09, 0.7, { ease: 0.01 });
    L.cylinder('ceramic', tx + tw - 0.8, 1.27, 4.9, 0.17, 0.24, 0.5);
  }
}

function counterRun(L: Layer, w: number, from: number, opts: { hob?: boolean; sink?: boolean; uppers?: boolean; splash?: number }) {
  const len = w - from;
  if (len < 1.4) return;
  L.box('black', from, 0, 0.02, len, 0.33, 1.7, { ease: 0 });
  L.box('cabinet', from, 0.33, 0.02, len, 2.4, 1.9, { ease: 0.01 });
  L.box('granite', from - 0.02, 2.73, 0.02, len + 0.04, 0.12, 2.08, { ease: 0.03 });
  L.wallFace('marble', from, 0.03, w, 0.03, 2.85, Math.max(2.86, opts.splash ?? 4.9), 0, 1);
  const n = Math.max(1, Math.round(len / 1.6));
  for (let i = 0; i < n; i++) {
    const cx = from + (len * i) / n;
    const cw = len / n;
    if (i) L.box('black', cx - 0.012, 0.36, 1.915, 0.024, 2.34, 0.01, { ease: 0 });
    L.box('chrome', cx + cw / 2 - 0.35, 2.48, 1.93, 0.7, 0.045, 0.06, { ease: 0.01 });
  }
  if (opts.sink) {
    const sx = from + len * 0.45;
    L.box('chrome', sx - 0.95, 2.855, 0.4, 1.9, 0.02, 1.25, { ease: 0 });
    L.box('black', sx - 0.82, 2.862, 0.5, 1.64, 0.02, 1.05, { ease: 0 });
    L.cylinder('chrome', sx, 2.86, 0.27, 0.045, 0.06, 1.0, 12);
    L.bar('chrome', new THREE.Vector3(sx, 3.84, 0.27), new THREE.Vector3(sx, 3.84, 0.9), 0.07);
  }
  if (opts.hob) {
    const hx = from + len * 0.5;
    L.box('black', hx - 1.0, 2.855, 0.4, 2.0, 0.035, 1.3, { ease: 0.01 });
    for (const [dx, dz] of [
      [-0.5, 0.75],
      [0.5, 0.75],
      [-0.5, 1.35],
      [0.5, 1.35],
    ])
      L.cylinder('gateBack', hx + dx, 2.89, dz, 0.24, 0.26, 0.05, 20);
    L.box('chrome', hx - 1.0, 5.1, 0.05, 2.0, 0.3, 1.5, { ease: 0.02 });
    L.box('chrome', hx - 0.35, 5.4, 0.05, 0.7, 2.4, 0.7, { ease: 0.02 });
  }
  if (opts.uppers) {
    const parts: Array<[number, number]> = opts.hob ? [[from, len * 0.5 - 1.05], [from + len * 0.5 + 1.05, len * 0.5 - 1.05]] : [[from, len]];
    for (const [ux, uw] of parts) {
      if (uw < 0.8) continue;
      L.box('timberLight', ux, 4.95, 0.02, uw, 2.5, 1.1, { ease: 0.012, turn: false });
      const k = Math.max(1, Math.round(uw / 1.5));
      for (let i = 1; i < k; i++) L.box('timberDark', ux + (uw * i) / k - 0.012, 4.97, 1.115, 0.024, 2.46, 0.01, { ease: 0 });
    }
  }
}

function vanity(L: Layer, x: number) {
  L.box('timberLight', x, 1.4, 0.02, 2.5, 1.2, 1.5, { ease: 0.02 });
  L.box('marble', x - 0.05, 2.6, 0.02, 2.6, 0.12, 1.6, { ease: 0.02 });
  L.cylinder('ceramic', x + 1.25, 2.72, 0.85, 0.66, 0.5, 0.42, 32);
  L.cylinder('black', x + 1.25, 3.125, 0.85, 0.55, 0.55, 0.02, 32);
  L.cylinder('chrome', x + 1.25, 2.72, 0.16, 0.035, 0.045, 0.95, 12);
  L.bar('chrome', new THREE.Vector3(x + 1.25, 3.62, 0.16), new THREE.Vector3(x + 1.25, 3.62, 0.62), 0.06);
  L.box('chrome', x + 0.15, 4.1, 0.03, 2.2, 2.9, 0.06, { ease: 0.02 });
  L.mirror(x + 0.18, 4.13, 0.094, 2.14, 2.84);
}

/** Hand basin for a cloakroom, no deeper than it has to be */
function handBasin(L: Layer, x: number) {
  L.box('ceramic', x - 0.6, 2.35, 0.02, 1.2, 0.42, 0.82, { ease: 0.09 });
  L.box('black', x - 0.44, 2.768, 0.24, 0.88, 0.006, 0.46, { ease: 0 });
  L.cylinder('chrome', x, 2.77, 0.13, 0.03, 0.035, 0.42, 12);
  L.bar('chrome', new THREE.Vector3(x, 3.17, 0.13), new THREE.Vector3(x, 3.17, 0.42), 0.05);
  L.box('chrome', x - 0.62, 3.7, 0.02, 1.24, 2.0, 0.05, { ease: 0.02 });
  L.mirror(x - 0.59, 3.73, 0.074, 1.18, 1.94);
}

function toilet(L: Layer, x: number) {
  L.box('ceramic', x - 0.62, 1.25, 0.03, 1.24, 1.3, 0.62, { ease: 0.08 });
  const bowl = new THREE.CylinderGeometry(0.62, 0.42, 1.25, 28);
  bowl.scale(1, 1, 1.32);
  L.add('ceramic', bowl, new THREE.Matrix4().makeTranslation(x, 0.63, 1.3));
  const seat = new THREE.CylinderGeometry(0.65, 0.65, 0.09, 28);
  seat.scale(1, 1, 1.32);
  L.add('ceramic', seat, new THREE.Matrix4().makeTranslation(x, 1.31, 1.3));
}

function bathroom(L: Layer, w: number, d: number) {
  if (w >= 7.5) {
    // Walk-in shower behind a glass screen, then WC, then vanity
    L.box('glassClear', 3.0, 0, 0.05, 0.04, 6.6, Math.min(3.2, d - 1.4), { ease: 0 });
    L.box('chrome', 2.98, 6.6, 0.05, 0.08, 0.06, Math.min(3.2, d - 1.4), { ease: 0 });
    L.box('chrome', 1.4, 3.4, 0.05, 0.1, 3.4, 0.08, { ease: 0.01 });
    L.bar('chrome', new THREE.Vector3(1.45, 6.75, 0.1), new THREE.Vector3(1.45, 6.75, 1.1), 0.06);
    L.cylinder('chrome', 1.45, 6.68, 1.1, 0.36, 0.36, 0.05, 28);
    toilet(L, 4.3);
    vanity(L, 5.5);
  } else {
    toilet(L, 0.95);
    if (w > 4.4) vanity(L, w - 2.75);
  }
}

/** Hanging clothes: material, length, thickness */
const CLOTHES: Array<[MatKey, number, number]> = [
  ['linen', 2.9, 0.13],
  ['throw', 3.5, 0.17],
  ['black', 3.1, 0.12],
  ['sofa', 2.7, 0.18],
  ['linen', 3.9, 0.12],
  ['paint:#7d3b34', 3.2, 0.15],
  ['paint:#3f5871', 2.8, 0.14],
];

/**
 * Built-in wardrobe with hanging space behind pairs of doors and shelves behind the last one.
 * The lofts over it go up to the ceiling. They and the top come off with the ceiling, so that
 * from above it reads as a wardrobe and not as a piece of floor.
 */
function wardrobe(L: Layer, above: Layer, m: THREE.Matrix4, w: number, d: number, height: number) {
  const h = Math.min(7.6, height - 0.1);
  const front = d - 0.1;
  const n = Math.max(2, Math.round(w / 1.6));
  const leaf = (w - 0.04) / n;
  const leaves = (K: Layer, y0: number, y1: number) => {
    for (let i = 0; i < n; i++) K.box('timberLight', 0.02 + i * leaf + 0.012, y0, front, leaf - 0.024, y1 - y0, 0.07, { ease: 0.012 });
    // Behind the gaps, so that nothing shows between closed doors
    for (let i = 1; i < n; i++) K.box('timberDark', 0.02 + i * leaf - 0.05, y0, front - 0.03, 0.1, y1 - y0, 0.025, { ease: 0 });
  };

  L.with(m, () => {
    L.box('black', 0.05, 0, 0.05, w - 0.1, 0.28, d - 0.4, { ease: 0 });
    L.box('timberLight', 0.02, 0.28, 0.02, w - 0.04, 0.06, front - 0.02, { ease: 0 });
    L.box('timberLight', 0.02, 0.28, 0.02, w - 0.04, h - 0.28, 0.05, { ease: 0 });
    for (const x of [0.02, w - 0.08]) L.box('timberLight', x, 0.28, 0.02, 0.06, h - 0.28, front - 0.02, { ease: 0 });
    leaves(L, 0.32, h);
    for (let i = 0; i < n; i++) {
      // Handles meet where a pair of doors does
      const x = 0.02 + leaf * (i % 2 || i === n - 1 ? i + 0.1 : i + 0.9);
      L.box('chrome', x - 0.025, 3.1, front + 0.07, 0.05, 1.5, 0.06, { ease: 0.01 });
    }
    const shelves = n % 2 ? n - 1 : n - 2;
    for (let i = 0; i < n; i += 2) {
      const [x0, x1] = [Math.max(0.08, 0.02 + i * leaf), i >= shelves ? w - 0.08 : 0.02 + (i + 2) * leaf];
      if (x1 < w - 0.1) L.box('timberLight', x1 - 0.03, 0.34, 0.07, 0.06, h - 0.34, front - 0.1, { ease: 0 });
      const depth = front - 0.12;
      if (i >= shelves) {
        for (let k = 0; k < 5; k++) {
          const y = 0.34 + k * ((h - 1.1) / 4);
          if (k) L.box('timberLight', x0, y - 0.05, 0.07, x1 - x0, 0.05, depth, { ease: 0 });
          const piles = Math.max(1, Math.floor((x1 - x0) / 1.25));
          for (let p = 0; p < piles; p++) {
            const [mat] = CLOTHES[(k * 2 + p * 3) % CLOTHES.length];
            const pw = Math.min(1.05, (x1 - x0) / piles - 0.16);
            const px = x0 + ((p + 0.5) * (x1 - x0)) / piles - pw / 2;
            for (let q = 0; q < 2 + ((k + p) % 2); q++) L.box(q % 2 ? 'linen' : mat, px, y + q * 0.17, 0.2, pw, 0.16, Math.min(1.1, depth - 0.25), { ease: 0.04 });
          }
        }
        continue;
      }
      const mid = 0.07 + depth / 2;
      const rail = h - 0.55;
      L.box('chrome', x0, rail, mid - 0.04, x1 - x0, 0.08, 0.08, { ease: 0.01 });
      const wide = Math.min(1.35, depth - 0.1);
      let k = i;
      for (let x = x0 + 0.14; x < x1 - 0.3; k++) {
        const [mat, len, thick] = CLOTHES[k % CLOTHES.length];
        L.box(mat, x, rail - 0.12 - len, mid - wide / 2, thick, len, wide, { ease: 0.05 });
        x += thick + 0.07 + (k % 3) * 0.05;
      }
    }
  });
  above.with(m, () => {
    if (height - h < 1) {
      above.box('timberLight', 0.02, h, 0.02, w - 0.04, 0.06, d - 0.05, { ease: 0 });
      return;
    }
    above.box('timberDark', 0.02, h, 0.02, w - 0.04, height - h, front - 0.02, { ease: 0 });
    leaves(above, h + 0.03, height - 0.03);
  });
}

/** `above` takes what comes off together with the ceiling. */
export function furnishRoom(L: Layer, above: Layer, room: Room, all: Room[], openings: Opening[], floorY: number, rect: Rect, height: number) {
  const w = rect.x1 - rect.x0;
  const d = rect.z1 - rect.z0;

  const openSides = openSidesOf(rect, room, all);
  const walls = rankWalls(rect, openings, openSides);
  const on = (side: Side, fn: (w: number, d: number) => void) => {
    const f = frame(rect, side, floorY);
    L.with(f.m, () => fn(f.w, f.d));
  };

  /** Position of an opening along a wall, in that wall's own frame */
  const spanOn = (o: Opening, side: Side): [number, number] => {
    const c = side === 'n' ? o.x - rect.x0 : side === 's' ? rect.x1 - o.x : side === 'w' ? rect.z1 - o.y : o.y - rect.z0;
    return [c - o.width / 2, c + o.width / 2];
  };
  /** Television on the longest stretch of a wall without a door or window in it */
  const television = (side: Side) =>
    on(side, (a) => {
      let [best, at] = [0, 0];
      let from = 0;
      const cuts = openings.filter((o) => sideOf(o, rect) === side).map((o) => spanOn(o, side));
      for (const [s, e] of [...cuts.sort((p, q) => p[0] - q[0]), [a, a]]) {
        if (s - from > best) [best, at] = [s - from, from];
        from = Math.max(from, e);
      }
      if (best > a - 0.01) tvWall(L, a);
      else if (best > 3.4) L.with(new THREE.Matrix4().makeTranslation(at - 0.4, 0, 0), () => tvWall(L, best + 0.8));
    });

  const cove = room.ceilingStyle === 'cove-led' ? 0.9 : 0.4;
  if (room.type === 'bedroom' || room.type === 'living' || room.type === 'guest')
    for (const o of openings) {
      if ((o.kind !== 'window' && o.kind !== 'sliding-door') || o.width < 1.3) continue;
      const side = sideOf(o, rect);
      if (!side) continue;
      const along = side === 'n' ? o.x - rect.x0 : side === 's' ? rect.x1 - o.x : side === 'w' ? rect.z1 - o.y : o.y - rect.z0;
      on(side, (a) => {
        const need = o.width / 2 + 1.3;
        if (along - need > -0.6 && along + need < a + 0.6) curtains(L, along, o.width, Math.min(height - cove, o.sillHeight + o.height + 0.7));
      });
    }

  switch (room.type) {
    case 'bedroom': {
      if (w < 7 || d < 7) return;
      const place = bedPlace(rect, openings, openSides);
      on(place.side, () => bed(L, place));
      on(OPPOSITE[place.side], (a) => airCon(L, a / 2, height - cove - 0.35));
      if ((place.side === 'n' || place.side === 's' ? d : w) > 9.8) television(OPPOSITE[place.side]);
      break;
    }
    case 'living':
      if (w < 6 || d < 6) return;
      on(walls[0], (a, b) => lounge(L, a, b));
      on(walls[0], (a) => airCon(L, a / 2, height - cove - 0.35));
      if (walls.indexOf(OPPOSITE[walls[0]]) < 3 && !openSides.has(OPPOSITE[walls[0]])) television(OPPOSITE[walls[0]]);
      break;
    case 'guest': {
      if (Math.min(w, d) < SOFA + 3.5) return;
      const seats = guestSeats(rect, openings, openSides);
      on(seats.side, (a) => {
        sittingRoom(L, a, seats);
        airCon(L, seats.table.x, height - cove - 0.35);
      });
      break;
    }
    case 'kitchen': {
      if (w < 4 || d < 4) return;
      const { main, second, sinkOn, sill } = kitchenRuns(rect, openings, openSides);
      // The hob and its hood go on the other run, against solid wall
      const [sink, hob] = [{ sink: true, splash: Math.min(4.9, sill - 0.12) }, { hob: true }];
      on(main.side, () => counterRun(L, main.to, main.from, { ...(sinkOn === 'main' ? { sink: true } : hob), uppers: true }));
      if (second) on(second.side, () => counterRun(L, second.to, second.from, sinkOn === 'main' ? hob : sink));
      break;
    }
    case 'bath':
      if (w < 3 || d < 2.4) return;
      if (Math.max(w, d) < 6) {
        // Cloakroom: WC facing the door, basin on the side the door does not fold back against
        const door = openings.find((o) => o.kind === 'door' && sideOf(o, rect));
        const from = (door && sideOf(door, rect)) ?? 's';
        const start = door?.hingeSide === 'start';
        const beside: Side = from === 'w' || from === 'e' ? (start ? 's' : 'n') : start ? 'e' : 'w';
        const endsAtDoor = ({ n: 'e', s: 'w', w: 'n', e: 's' } as const)[beside] === from;
        on(OPPOSITE[from], (a) => toilet(L, a / 2));
        on(beside, (a) => handBasin(L, endsAtDoor ? a - 1.75 : 1.75));
        break;
      }
      on(w >= d ? 'n' : walls[0], (a, b) => bathroom(L, a, b));
      break;
    case 'storage':
    case 'dress': {
      // Doors open towards whichever long side is clear
      const side: Side = w >= d ? (openSides.has('s') ? 'n' : 's') : openSides.has('w') ? 'e' : 'w';
      const f = frame(rect, side === 's' ? (openSides.has('n') ? 's' : 'n') : side, floorY);
      wardrobe(L, above, f.m, f.w, Math.min(2.1, f.d), height);
      break;
    }
  }
}

/** Two lounge chairs with a side table between them, in a row along z with their backs to a wall at `x`, facing +x. */
export function terraceSet(L: Layer, x: number, y: number, z: number) {
  const chair = (cx: number, cz: number, rot: number) =>
    L.with(new THREE.Matrix4().makeTranslation(cx, y, cz).multiply(new THREE.Matrix4().makeRotationY(rot)), () => {
      for (const lx of [-0.95, 0.87]) {
        L.box('bar', lx, 0, -0.95, 0.08, 1.9, 0.08, { ease: 0.01 });
        L.box('bar', lx, 0, 0.85, 0.08, 1.9, 0.08, { ease: 0.01 });
        L.box('timberLight', lx - 0.04, 1.88, -0.95, 0.16, 0.08, 1.9, { ease: 0.02, turn: true });
      }
      L.box('bar', -0.9, 0.85, -0.9, 1.8, 0.07, 1.75, { ease: 0.01 });
      L.box('linen', -0.84, 0.92, -0.75, 1.68, 0.46, 1.6, { ease: 0.13 });
      L.with(new THREE.Matrix4().makeTranslation(0, 1.2, -0.72).multiply(new THREE.Matrix4().makeRotationX(-0.2)), () =>
        L.box('linen', -0.82, 0, -0.2, 1.64, 1.6, 0.42, { ease: 0.14 })
      );
    });
  chair(x + 1.4, z - 1.65, Math.PI / 2 - 0.08);
  chair(x + 1.4, z + 1.65, Math.PI / 2 + 0.08);
  L.cylinder('bar', x + 1.2, y, z, 0.07, 0.07, 1.45, 12);
  L.cylinder('bar', x + 1.2, y, z, 0.42, 0.44, 0.05, 32);
  L.cylinder('marble', x + 1.2, y + 1.45, z, 0.6, 0.6, 0.09, 36);
}
