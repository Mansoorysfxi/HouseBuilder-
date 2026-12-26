import * as THREE from 'three';
import { FacadeConfig, HouseDesign, Opening, Room } from '../types/house';
import { fitCeiling, lightPanel } from './ceilings';
import { furnishRoom, terraceSet } from './furniture';
import { Layer } from './kit';
import { MatKey, MaterialBank } from './materials';
import { buildPlanWalls, buildSlab, fitOpening, PlanRoom } from './planWalls';
import { QUALITY } from './quality';
import { Plants } from './plants';
import { buildSite } from './site';
import { SOFA, guestSeats, openSidesOf } from '../utils/walls';

/** A room as built, in plan coordinates. */
export interface IndoorRoom {
  /** `floor:id` */
  key: string;
  id: string;
  storey: 0 | 1 | 2;
  type: Room['type'];
  /** False for the porch and terrace, which the open sky lights */
  indoor: boolean;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y0: number;
  y1: number;
  /** Plan positions of the windows onto this room */
  windows: Array<[number, number]>;
  /** A fixed viewpoint, for spaces a solver cannot judge */
  stand?: { x: number; z: number; yaw: number; pitch: number };
}

export interface Lamp {
  storey: 0 | 1 | 2;
  x: number;
  y: number;
  z: number;
  /** Candela, and how far the light carries in feet */
  cd: number;
  reach: number;
  color: THREE.Color;
  /** LED strip hidden in the ceiling, lighting the room by reflection only */
  strip?: { x0: number; z0: number; x1: number; z1: number; y: number; cd: number };
}

/** Shadow-casting lamps are a fixed set that is moved to where it matters, so shaders never recompile. */
const LAMP_POOL = QUALITY.lamps;

export interface BuiltHouse {
  root: THREE.Group;
  site: THREE.Group;
  across: THREE.Group;
  ground: THREE.Group;
  first: THREE.Group;
  third: THREE.Group;
  tower: THREE.Group;
  lids: THREE.Group;
  gates: { carLeft: THREE.Group; carRight: THREE.Group; stairs: THREE.Group | null };
  lights: THREE.Light[];
  /** Movable lamps; see `streetLamps` and `roomLamps` for where they can go */
  pool: THREE.PointLight[];
  /** What shows from outside after dark, with the group each belongs to */
  streetLamps: Array<Lamp & { of: THREE.Group }>;
  /** One per room, used while walking through the house */
  roomLamps: Lamp[];
  rooms: IndoorRoom[];
  mirrors: THREE.Mesh[];
  /** Floor level of each storey, and the heights dividing them */
  floorY: [number, number, number];
  storeys: [number, number];
  /** Doors as seen from the street (closed) and as found when walking round (open) */
  doors: { shut: THREE.Group[]; open: THREE.Group[] };
  dispose: () => void;
}

// Facade grid measured off the plans and the site photo, in feet from the left plot line
const PILLAR_X0 = 10.0;
const PILLAR_X1 = 10.85;
const PIER_X0 = 13.7;
const PIER_X1 = 15.2;
const BAY_X1 = 20.55;
const TOWER_T = 0.85;
/** How far the stair tower stands proud of the rest of the front */
const TOWER_OUT = 0.22;
const GATE_H = 7.6;
const BATH_H = 8.6;

const isOutdoor = (r: Room) => r.type === 'porch' || r.type === 'terrace' || r.type === 'rooftop';

/** Outline of a round-headed (or flat-headed) opening. */
function headPath<T extends THREE.Path>(p: T, cx: number, r: number, y0: number, spring: number, round: boolean, reverse = false): T {
  if (reverse) {
    p.moveTo(cx + r, y0);
    p.lineTo(cx + r, spring);
    if (round) p.absarc(cx, spring, r, 0, Math.PI, false);
    else p.lineTo(cx - r, spring);
    p.lineTo(cx - r, y0);
  } else {
    p.moveTo(cx - r, y0);
    p.lineTo(cx - r, spring);
    if (round) p.absarc(cx, spring, r, Math.PI, 0, true);
    else p.lineTo(cx + r, spring);
    p.lineTo(cx + r, y0);
  }
  p.closePath();
  return p;
}

const extrude = (s: THREE.Shape, depth: number, bevel = 0) =>
  new THREE.ExtrudeGeometry(s, {
    depth,
    curveSegments: 40,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    bevelOffset: -bevel,
  });

const T = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

/** Band that follows an opening's jambs and head. */
function archBand(L: Layer, mat: MatKey, cx: number, rIn: number, rOut: number, y0: number, spring: number, round: boolean, z: number, depth: number) {
  const s = new THREE.Shape();
  s.moveTo(cx - rOut, y0);
  const top = round ? spring : spring + (rOut - rIn);
  s.lineTo(cx - rOut, top);
  if (round) s.absarc(cx, spring, rOut, Math.PI, 0, true);
  else s.lineTo(cx + rOut, top);
  s.lineTo(cx + rOut, y0);
  s.lineTo(cx + rIn, y0);
  s.lineTo(cx + rIn, spring);
  if (round) s.absarc(cx, spring, rIn, 0, Math.PI, false);
  else s.lineTo(cx - rIn, spring);
  s.lineTo(cx - rIn, y0);
  s.closePath();
  L.add(mat, extrude(s, depth, 0.012), T(0, 0, z));
}

/** Two flights and a landing: waist slab, marble treads, steel balustrade. */
function buildStair(L: Layer, xl: number, xm: number, xr: number, z0: number, z1: number, y0: number, y1: number) {
  const mid = (z0 + z1) / 2;
  const n = Math.max(12, Math.round((y1 - y0) / 0.62 / 2) * 2);
  const rise = (y1 - y0) / n;
  const half = n / 2;
  const go = (xm - xl) / (half - 1);
  const waist = 0.62;
  const yMid = y0 + half * rise;

  const flight = (yb: number, dir: 1 | -1, za: number, zb: number, grounded: boolean) => {
    const xs = dir > 0 ? xl : xm;
    const px = (d: number) => xs + dir * d;
    const s = new THREE.Shape();
    s.moveTo(px(0), yb);
    for (let i = 0; i < half; i++) {
      s.lineTo(px(i * go), yb + (i + 1) * rise);
      if (i < half - 1) s.lineTo(px((i + 1) * go), yb + (i + 1) * rise);
    }
    const run = (half - 1) * go;
    s.lineTo(px(run), yb + half * rise - waist - 0.1);
    if (grounded) s.lineTo(px((waist * go) / rise), yb);
    else s.lineTo(px(0), yb - 0.5);
    s.closePath();
    L.add('white', new THREE.ExtrudeGeometry(s, { depth: zb - za, bevelEnabled: false }), T(0, 0, za));
    for (let i = 0; i < half - 1; i++) {
      const a = px(i * go - 0.09);
      const b = px((i + 1) * go);
      L.box('marble', Math.min(a, b), yb + (i + 1) * rise - 0.02, za - 0.03, Math.abs(b - a), 0.11, zb - za + 0.06, { ease: 0.03 });
    }
    // Balustrade on the open side
    const rz = dir > 0 ? za + 0.12 : zb - 0.12;
    const top = (d: number) => yb + rise + (d / go) * rise + 2.9;
    for (let i = 0; i < half - 1; i++)
      for (const f of [0.25, 0.75]) {
        const d = (i + f) * go;
        L.box('bar', px(d) - 0.028, yb + (i + 1) * rise + 0.08, rz - 0.028, 0.056, top(d) - (yb + (i + 1) * rise) - 0.1, 0.056, { ease: 0 });
      }
    L.bar('timberDark', new THREE.Vector3(px(-0.1), top(-0.1), rz), new THREE.Vector3(px(run + 0.05), top(run + 0.05), rz), 0.17, 0.12);
  };

  flight(y0, 1, mid + 0.08, z1, true);
  flight(yMid, -1, z0, mid - 0.08, false);
  L.box('white', xm, yMid - 0.5, z0, xr - xm, 0.48, z1 - z0, { ease: 0 });
  L.box('marble', xm - 0.09, yMid - 0.02, z0, xr - xm + 0.09, 0.11, z1 - z0, { ease: 0.03 });
}

/** Fixed security bars from the top of the gates up to the slab, passing over the pillar between them. */
function gateGrille(L: Layer, x0: number, x1: number, y0: number, y1: number, z: number, pillar: { x0: number; x1: number; y: number } | null) {
  const f = 0.17;
  const rail = (a: number, b: number, y: number, h: number, t: number) => L.box('gate', a, y, z - t / 2, b - a, h, t, { ease: 0.012 });
  const post = (x: number, y: number) => L.box('gate', x, y, z - f / 2, f, y1 - y, f, { ease: 0.012 });
  rail(x0, x1, y1 - f, f, f);
  const parts = pillar
    ? [
        { a: x0, b: pillar.x0, y: y0 },
        { a: pillar.x0, b: pillar.x1, y: pillar.y },
        { a: pillar.x1, b: x1, y: y0 },
      ]
    : [{ a: x0, b: x1, y: y0 }];
  for (const p of parts) {
    rail(p.a, p.b, p.y, f, f);
    rail(p.a, p.b, (y0 + y1) / 2 + 0.25, 0.12, 0.09);
    // Square bars about 4" apart
    const n = Math.max(2, Math.round((p.b - p.a) / 0.36));
    for (let i = 1; i < n; i++) {
      const x = p.a + ((p.b - p.a) * i) / n;
      L.box('gate', x - 0.04, p.y + f * 0.5, z - 0.04, 0.08, y1 - p.y - f, 0.08, { ease: 0.008 });
    }
  }
  post(x0, y0);
  post(x1 - f, y0);
  if (pillar) for (const x of [pillar.x0 - f, pillar.x1]) post(x, y0);
}

function gateLeaf(L: Layer, w: number, h: number, f: FacadeConfig) {
  const t = 0.2;
  L.box('gate', 0, 0.12, -t / 2, w, 0.24, t);
  L.box('gate', 0, h - 0.24, -t / 2, w, 0.24, t);
  L.box('gate', 0, 0.12, -t / 2, 0.24, h - 0.12, t);
  L.box('gate', w - 0.24, 0.12, -t / 2, 0.24, h - 0.12, t);
  const [ix, iw, iy, ih] = [0.24, w - 0.48, 0.36, h - 0.6];
  const sheet = (mat: MatKey) => L.box(mat, ix, iy, -0.03, iw, ih, 0.06, { ease: 0 });

  switch (f.porchGateStyle) {
    case 'vertical-black-slats': {
      // Solid sheet with close-set flat ribs, after the reference photo: nothing shows through
      sheet('gateBack');
      const n = Math.max(6, Math.round(iw / 0.21));
      const p = iw / n;
      for (let i = 0; i < n; i++)
        for (const z of [0.03, -0.09]) L.box('gate', ix + i * p + p * 0.14, iy, z, p * 0.72, ih, 0.06, { ease: 0.012 });
      break;
    }
    case 'wood-metal': {
      sheet('gateBack');
      const n = Math.round(ih / 0.5);
      for (let i = 0; i < n; i++) L.box('gateAccent', ix + 0.04, iy + (i * ih) / n + 0.03, 0.03, iw - 0.08, ih / n - 0.06, 0.07, { turn: true });
      break;
    }
    case 'horizontal-slats': {
      sheet('gateBack');
      const n = Math.round(ih / 0.42);
      for (let i = 0; i < n; i++)
        L.box(i % 5 === 2 ? 'gateAccent' : 'gate', ix, iy + (i * ih) / n + 0.05, 0.03, iw, ih / n - 0.1, 0.08);
      break;
    }
    case 'cnc-geometric': {
      sheet('gateBack');
      const s = iw / Math.max(2, Math.round(iw / 1.15));
      const rows = Math.round(ih / s);
      const v = ih / rows;
      for (let i = 0; i < Math.round(iw / s); i++)
        for (let j = 0; j < rows; j++) {
          const cx = ix + (i + 0.5) * s;
          const cy = iy + (j + 0.5) * v;
          const a = (i + j) % 2 ? 1 : -1;
          L.bar('gate', new THREE.Vector3(cx - s / 2, cy - (a * v) / 2, 0.06), new THREE.Vector3(cx + s / 2, cy + (a * v) / 2, 0.06), 0.09, 0.07);
          L.bar('gate', new THREE.Vector3(cx - s / 2, cy, 0.05), new THREE.Vector3(cx, cy + (a * v) / 2, 0.05), 0.06, 0.05);
        }
      break;
    }
    case 'minimal-solid':
      sheet('gate');
      for (const y of [0.34, 0.68]) L.box('gateAccent', ix, h * y, 0.03, iw, 0.07, 0.03);
      break;
    default: {
      const n = Math.round(iw / 0.42);
      for (let i = 0; i <= n; i++) L.box('gate', ix + (i * iw) / n - 0.04, iy, -0.04, 0.08, ih, 0.08, { ease: 0.015 });
      for (const y of [0.4, 0.75]) L.box('gateAccent', ix, h * y, -0.05, iw, 0.12, 0.1);
    }
  }
}

/** Panelled double door with sidelights and transom in the porch wall. */
function mainEntrance(L: Layer, shut: Layer, open: Layer, a0: number, a1: number, z: number, y: number, head: number) {
  const f = 0.17;
  const side = (a1 - a0) * 0.17;
  const transom = head - 1.45;
  const [d0, d1] = [a0 + side, a1 - side];
  const c = (a0 + a1) / 2;
  const t = 0.3;
  const alu = (x: number, yy: number, w: number, h: number) => L.box('chrome', x, y + yy, z - t / 2, w, h, t, { ease: 0.015 });
  alu(a0, head - f, a1 - a0, f);
  alu(a0, transom, a1 - a0, f);
  for (const x of [a0, d0 - f / 2, d1 - f / 2, a1 - f]) alu(x, 0, f, head);
  alu(a0, 0, side, 0.3);
  alu(d1, 0, side, 0.3);
  L.box('glass', a0 + f, y + 0.3, z - 0.02, side - f * 1.5, transom - 0.3, 0.04, { ease: 0 });
  L.box('glass', d1 + f / 2, y + 0.3, z - 0.02, side - f * 1.5, transom - 0.3, 0.04, { ease: 0 });
  L.box('glass', a0 + f, y + transom + f, z - 0.02, a1 - a0 - 2 * f, head - transom - 2 * f, 0.04, { ease: 0 });

  const leaf = (L: Layer, s: number) => {
    const x0 = s < 0 ? d0 + f / 2 + 0.02 : c + 0.02;
    const w = c - d0 - f / 2 - 0.04;
    L.box('door', x0, y + 0.03, z - 0.09, w, transom - 0.06, 0.18, { ease: 0.015 });
    for (const side of [0.082, -0.096]) {
      for (let i = 1; i < 4; i++) L.box('timberDark', x0 + (w * i) / 4 - 0.022, y + 0.45, z + side, 0.044, transom - 0.95, 0.014, { ease: 0 });
      L.box('timberDark', x0 + 0.1, y + 0.4, z + side, w - 0.2, 0.05, 0.016, { ease: 0 });
      L.box('timberDark', x0 + 0.1, y + transom - 0.5, z + side, w - 0.2, 0.05, 0.016, { ease: 0 });
    }
    const hx = c + s * 0.27;
    L.box('chrome', hx - 0.045, y + 2.1, z + 0.24, 0.09, 3.1, 0.07, { ease: 0.025 });
    for (const hy of [2.4, 4.9]) L.box('chrome', hx - 0.03, y + hy, z + 0.09, 0.06, 0.06, 0.17, { ease: 0.01 });
  };
  for (const s of [-1, 1]) {
    leaf(shut, s);
    // Both leaves fold back into the living room
    open.turned(s < 0 ? d0 + f / 2 : d1 - f / 2, z, -s * 1.5, () => leaf(open, s));
  }
  L.box('granite', a0 - 0.1, y, z - 0.3, a1 - a0 + 0.2, 0.05, 1.2, { ease: 0.015 });
}

/** Keep partitions believable where the plan leaves less than a 4.5" wall between rooms. */
function clearRects(rooms: Room[]): Array<{ room: Room; x0: number; z0: number; x1: number; z1: number }> {
  const out = rooms.map((room) => ({ room, x0: room.x, z0: room.y, x1: room.x + room.w, z1: room.y + room.h }));
  const min = 0.34;
  type Box = (typeof out)[number];
  const over = (a: Box, b: Box, k: 'x' | 'z') => Math.min(a[`${k}1`], b[`${k}1`]) - Math.max(a[`${k}0`], b[`${k}0`]);
  // Rooms drawn edge to edge run into each other, and must still do so once the walls have their thickness
  const joined = out.flatMap((a) =>
    out.flatMap((b): Array<[Box, Box, 'x' | 'z']> =>
      a === b
        ? []
        : Math.abs(b.x0 - a.x1) <= 0.03 && over(a, b, 'z') > 0.5
          ? [[a, b, 'x']]
          : Math.abs(b.z0 - a.z1) <= 0.03 && over(a, b, 'x') > 0.5
            ? [[a, b, 'z']]
            : []
    )
  );
  for (const a of out)
    for (const b of out) {
      if (a === b) continue;
      const oz = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const gx = b.x0 - a.x1;
      const gz = b.z0 - a.z1;
      if (oz > 0.5 && gx > 0.03 && gx < min) {
        a.x1 -= (min - gx) / 2;
        b.x0 += (min - gx) / 2;
      }
      if (ox > 0.5 && gz > 0.03 && gz < min) {
        a.z1 -= (min - gz) / 2;
        b.z0 += (min - gz) / 2;
      }
    }
  const area = (q: Box) => (q.x1 - q.x0) * (q.z1 - q.z0);
  for (const [a, b, k] of joined) {
    if (area(a) < area(b)) a[`${k}1`] = b[`${k}0`];
    else b[`${k}0`] = a[`${k}1`];
  }
  return out;
}

const DADO = { mat: 'floor:marble-carrara' as MatKey, h: 7 };

export function buildHouse3D(design: HouseDesign, bank: MaterialBank, plants: Plants): BuiltHouse {
  const { meta, floors, facade } = design;
  const W = meta.plotWidthFt;
  const D = meta.plotDepthFt;
  const ext = meta.exteriorWallFt;

  const yG = meta.plinthHeightFt;
  const yGTop = yG + floors.ground.ceilingHeightFt;
  const yF = yGTop + floors.ground.slabThicknessFt;
  const yFTop = yF + floors.first.ceilingHeightFt;
  const yT = yFTop + floors.first.slabThicknessFt;
  const hT = floors.third.ceilingHeightFt;
  const yTop = yT + hT;
  const yArchSill = yG + 8.3;
  const parapet =
    facade.roofParapetStyle === 'solid-coping' ? Math.min(3, facade.roofBoundaryHeightFt ?? 4.5) : facade.roofBoundaryHeightFt ?? 4.5;

  const root = new THREE.Group();
  root.name = 'House';
  root.position.set(-W / 2, 0, -D / 2);
  const group = (name: string) => {
    const g = new THREE.Group();
    g.name = name;
    root.add(g);
    return g;
  };
  const { site, across } = buildSite(root, design, bank, plants);
  const ground = group('Ground_floor');
  const first = group('First_floor');
  const third = group('Third_floor');
  const tower = group('Stair_tower');
  const lids = group('Roof_slabs');
  const G = new Layer(ground);
  const F = new Layer(first);
  const R = new Layer(third);
  const K = new Layer(tower);
  const Q = new Layer(lids);

  const lights: THREE.Light[] = [];
  const warm = new THREE.Color(facade.lighting.warmColor || '#ffcb77');
  const pool: THREE.PointLight[] = [];
  for (let i = 0; i < LAMP_POOL; i++) {
    const l = new THREE.PointLight(warm, 0, 30, 2);
    l.castShadow = true;
    l.shadow.mapSize.set(QUALITY.lampMap, QUALITY.lampMap);
    l.shadow.camera.near = 0.08;
    l.shadow.bias = -0.004;
    l.shadow.normalBias = 0.08;
    l.shadow.radius = 2.5;
    l.shadow.autoUpdate = false;
    l.shadow.needsUpdate = true;
    root.add(l);
    pool.push(l);
    lights.push(l);
  }
  const streetLamps: BuiltHouse['streetLamps'] = [];
  const point = (of: THREE.Group, x: number, y: number, z: number, cd: number, reach: number, color = warm) =>
    streetLamps.push({ of, storey: 0, x, y, z, cd, reach, color });

  const rooms: IndoorRoom[] = [];
  const roomLamps: Lamp[] = [];
  const doors: BuiltHouse['doors'] = { shut: [], open: [] };
  const doorLayers: Layer[] = [];
  const doorLayer = (parent: THREE.Group, open: boolean) => {
    const g = new THREE.Group();
    g.name = open ? 'Doors_open' : 'Doors_closed';
    g.visible = !open;
    g.userData.shut = !open;
    parent.add(g);
    doors[open ? 'open' : 'shut'].push(g);
    const L = new Layer(g);
    doorLayers.push(L);
    return L;
  };
  const panelColor = new THREE.Color('#fff1e2');
  const windowsOf = (ops: Opening[], q: { x0: number; z0: number; x1: number; z1: number }) =>
    ops
      .filter((o) => o.kind === 'window' || o.kind === 'sliding-door')
      .filter((o) =>
        o.orientation === 'horizontal'
          ? o.x > q.x0 && o.x < q.x1 && Math.min(Math.abs(o.y - q.z0), Math.abs(o.y - q.z1)) < 1
          : o.y > q.z0 && o.y < q.z1 && Math.min(Math.abs(o.x - q.x0), Math.abs(o.x - q.x1)) < 1
      )
      .map((o): [number, number] => [Math.min(q.x1 - 0.4, Math.max(q.x0 + 0.4, o.x)), Math.min(q.z1 - 0.4, Math.max(q.z0 + 0.4, o.y))]);
  /** Record a room for the walk-through and hang its ceiling and lamp. */
  const settle = (
    floor: 'ground' | 'first' | 'third',
    r: Room,
    q: { x0: number; z0: number; x1: number; z1: number },
    y0: number,
    y1: number,
    above: Layer,
    ops: Opening[],
    all: Room[] = floors[floor].rooms
  ) => {
    const storey = ({ ground: 0, first: 1, third: 2 } as const)[floor];
    const indoor = !isOutdoor(r);
    rooms.push({ key: `${floor}:${r.id}`, id: r.id, storey, type: r.type, indoor, ...q, y0, y1, windows: windowsOf(ops, q) });
    // At the foot of the flight, looking up the stairs to the arch window
    if (r.type === 'stairs')
      rooms[rooms.length - 1].stand =
        floor === 'third' ? { x: xl - 0.7, z: 28.6, yaw: 1.9, pitch: -0.3 } : { x: xl - 1.1, z: 31.4, yaw: 1.62, pitch: 0.16 };
    // Between the gates, facing the front door
    if (r.type === 'porch') rooms[rooms.length - 1].stand = { x: (q.x0 + q.x1) / 2, z: q.z1 - 2.6, yaw: 0.05, pitch: -0.04 };
    // Facing the main sofa from across the table, between the doors
    if (r.type === 'guest' && Math.min(q.x1 - q.x0, q.z1 - q.z0) > SOFA + 3.5) {
      const { side, table } = guestSeats(q, ops, openSidesOf(q, r, all));
      const back = 0.8;
      rooms[rooms.length - 1].stand = {
        ...{
          n: { x: q.x0 + table.x, z: q.z1 - back, yaw: 0 },
          s: { x: q.x1 - table.x, z: q.z0 + back, yaw: Math.PI },
          w: { x: q.x1 - back, z: q.z1 - table.x, yaw: -Math.PI / 2 },
          e: { x: q.x0 + back, z: q.z0 + table.x, yaw: Math.PI / 2 },
        }[side],
        pitch: -0.16,
      };
    }
    if (!indoor || r.type === 'open') return;
    const [w, d] = [q.x1 - q.x0, q.z1 - q.z0];
    const area = w * d;
    const cd = Math.min(105, 20 + 0.5 * area);
    const [x, z] = [(q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2];
    if (r.type === 'stairs' && floor !== 'third') {
      // Nothing above to hang a light from: a wall light over the half landing
      const wx = q.x1 - 0.02;
      above.box('black', wx - 0.3, y0 + 8.3, z - 0.7, 0.3, 0.5, 1.4, { ease: 0.02 });
      above.box('lampIn', wx - 0.27, y0 + 8.28, z - 0.66, 0.22, 0.02, 1.32, { ease: 0 });
      roomLamps.push({ storey, x: wx - 0.7, y: y0 + 8.1, z, cd: 55, reach: 34, color: panelColor });
      return;
    }
    if (Math.min(w, d) < 2.4) return;
    const c = fitCeiling(above, q, y1, r.ceilingStyle);
    const strip = c.strip && { ...c.strip, cd: 26 + 0.34 * area };
    roomLamps.push({ storey, x, y: c.y, z, cd: strip ? cd * 0.72 : cd, reach: 34, color: panelColor, strip });
  };
  const spot = (parent: THREE.Object3D, p: [number, number, number], to: [number, number, number], cd: number, angle: number, reach: number) => {
    const l = new THREE.SpotLight(warm, cd, reach, angle, 0.85, 2);
    l.position.set(...p);
    l.target.position.set(...to);
    parent.add(l, l.target);
    lights.push(l);
  };
  const downlight = (L: Layer, x: number, y: number, z: number) => {
    L.cylinder('white', x, y - 0.035, z, 0.26, 0.26, 0.04, 24);
    L.cylinder('lamp', x, y - 0.045, z, 0.18, 0.18, 0.02, 24);
  };

  const stairG = floors.ground.rooms.find((r) => r.type === 'stairs');
  const stairF = floors.first.rooms.find((r) => r.type === 'stairs');
  const stairT = floors.third.rooms.find((r) => r.type === 'stairs');
  const xl = Math.max(12.4, (stairF?.x ?? 12.13) + 0.27);
  const [sx1, sz0, sz1] = [21.25, 27.32, D - TOWER_T];
  const mumtyX = Math.min(PIER_X0, Math.max(5.5, stairT?.x ?? 10.5));

  // ---------------------------------------------------------------- plan-driven storeys
  const storey = (id: 'ground' | 'first', L: Layer, above: Layer, y: number, h: number) => {
    const shut = doorLayer(L.object as THREE.Group, false);
    const open = doorLayer(L.object as THREE.Group, true);
    const plan = floors[id];
    const under = plan.rooms.find((r) => r.type === 'bath' && stairG && r.x >= stairG.x - 0.1 && r.y >= stairG.y - 0.1 && r.y + r.h <= stairG.y + stairG.h);
    const rects = clearRects(plan.rooms.filter((r) => r !== under));
    const openAir = rects.filter((q) => isOutdoor(q.room));
    const stair = rects.find((q) => q.room.type === 'stairs');

    const walls: PlanRoom[] = rects.map((q) => ({
      x0: q.x0,
      z0: q.z0,
      x1: q.x1,
      z1: q.z1,
      paint: isOutdoor(q.room) ? 'wall2' : (`paint:${q.room.wallColor || '#f7f4ef'}` as MatKey),
      skirting: q.room.isEnclosed && !['bath', 'storage', 'stairs'].includes(q.room.type),
      dado: q.room.type === 'bath' ? DADO : undefined,
    }));

    // Width of the unassigned strip a point sits in: narrow strips are walls. Measured between
    // whatever lies on opposite sides, including diagonally, so wall crossings stay solid.
    const gapAt = (x: number, z: number) => {
      const near = rects.map((q) => [Math.max(q.x0 - x, 0) + Math.min(q.x1 - x, 0), Math.max(q.z0 - z, 0) + Math.min(q.z1 - z, 0)]);
      near.push([-x, 0], [W - x, 0], [0, -z], [0, D - z]);
      let gap = Infinity;
      for (let i = 0; i < near.length; i++)
        for (let j = i + 1; j < near.length; j++) {
          const [a, b] = [near[i], near[j]];
          if (a[0] * b[0] + a[1] * b[1] >= 0) continue;
          gap = Math.min(gap, Math.max(Math.abs(a[0]), Math.abs(a[1])) + Math.max(Math.abs(b[0]), Math.abs(b[1])));
        }
      return gap;
    };

    const wallHeight = (x: number, z: number) => {
      if (x < 0 || x > W || z < 0 || z > D) return 0;
      if (x < ext) return h;
      if (z > D - TOWER_T) return 0;
      if (x > W - ext) return h;
      // Porch and terrace run straight through to the foot of the stairs
      if (stair && x < stair.x0 + 0.01 && z > stair.z0 && openAir.some((o) => o.x1 <= x + 0.01 && z > o.z0 && z < o.z1)) {
        return under && z < under.y + under.h + 0.3 ? h : 0;
      }
      return gapAt(x, z) < 1.6 ? h : 0;
    };

    const openings: Opening[] = plan.openings.map((o) => {
      if (o.kind !== 'double-door') return o;
      const width = Math.min(6.4, Math.max(5.4, o.width + 1.8));
      return { ...o, width };
    });
    if (id === 'first' && !openings.some((o) => o.orientation === 'horizontal' && Math.abs(o.y - 27.1) < 0.6 && Math.abs(o.x - 12.5) < 1.6)) {
      // Small opening on the terrace's rear wall, visible in the site photo
      openings.push({
        id: 'site-terrace-window',
        kind: 'window',
        orientation: 'horizontal',
        x: 12.55,
        y: 27.1,
        width: 1.5,
        height: 2.8,
        sillHeight: 3.2,
        swingDir: 1,
        hingeSide: 'start',
      });
    }

    const cuts = buildPlanWalls(L, {
      rooms: walls,
      openings,
      wallHeight,
      outside: 'wall',
      reveal: (o) => (o.kind === 'double-door' || o.kind === 'sliding-door' ? 'wall2' : 'white'),
      y,
      xs: [0, ext, W - ext, W, ...(under && stair ? [stair.x0] : [])],
      zs: [0, D - TOWER_T, D, ...(under ? [under.y + under.h + 0.3] : [])],
    });
    for (const c of cuts) {
      if (c.op.kind === 'double-door') {
        if (c.op.orientation === 'horizontal') mainEntrance(L, shut, open, c.a0, c.a1, c.p1 - 0.42, y, c.head);
        continue;
      }
      const facesPorch = openAir.some((o) =>
        c.op.orientation === 'vertical'
          ? Math.abs(o.x1 - c.op.x) < 0.9 && c.op.y > o.z0 && c.op.y < o.z1
          : Math.abs(o.z0 - c.op.y) < 0.9 && c.op.x > o.x0 && c.op.x < o.x1
      );
      fitOpening(L, facesPorch ? shut : L, facesPorch ? open : null, c, y);
    }

    // Finished floors and furniture
    const built = rects.map((q): Room => ({ ...q.room, x: q.x0, y: q.z0, w: q.x1 - q.x0, h: q.z1 - q.z0 }));
    for (const q of rects) {
      const { room, ...box } = q;
      settle(id, room, room.type === 'stairs' && stair ? { ...box, z1: D - TOWER_T } : box, y, y + h, above, plan.openings, built);
      if (q.room.type === 'open' && id !== 'ground') continue;
      if (q.room.type === 'stairs' && id !== 'ground') {
        L.box('floor:marble-carrara', PIER_X0 - 2, y, q.z0, xl - PIER_X0 + 2, 0.04, D - TOWER_T - q.z0, { ease: 0 });
        continue;
      }
      const z1 = isOutdoor(q.room) ? D - 0.02 : q.z1;
      const x1 = isOutdoor(q.room) && stair ? stair.x0 : q.x1;
      L.box(`floor:${q.room.floorFinish}` as MatKey, q.x0 - 0.02, y, q.z0 - 0.02, x1 - q.x0 + 0.04, 0.04, z1 - q.z0 + 0.04, { ease: 0 });
      furnishRoom(L, above, q.room, built, plan.openings, y + 0.04, q, h - 0.04);
    }
    if (id === 'ground' && stair) L.box('floor:outdoor-paver', stair.x0 - 0.4, y, D - TOWER_T - 0.02, PIER_X0 - stair.x0 + 0.42, 0.04, TOWER_T, { ease: 0 });

    if (under) {
      // Compact WC tucked beneath the upper flight
      const [ux1, uz1] = [under.x + under.w, under.y + under.h];
      L.box('white', under.x - 0.2, y, uz1, under.w + 0.5, 6.5, 0.3, { ease: 0 });
      L.box('white', ux1, y, under.y, 0.3, 6.5, under.h + 0.3, { ease: 0 });
      L.box('cut', under.x - 0.2, y + 6.5, uz1, under.w + 0.5, 0.01, 0.3, { ease: 0 });
      L.box('cut', ux1, y + 6.5, under.y, 0.3, 0.01, under.h, { ease: 0 });
      L.box(`floor:${under.floorFinish}` as MatKey, under.x, y + 0.03, under.y, under.w, 0.03, under.h, { ease: 0 });
      furnishRoom(L, above, under, [], plan.openings, y + 0.06, { x0: under.x, z0: under.y, x1: ux1, z1: uz1 }, 6.4);
      const tiled = Math.min(DADO.h, 6.5);
      L.wallFace(DADO.mat, under.x, under.y + 0.012, ux1, under.y + 0.012, y, y + tiled, 0, 1);
      L.wallFace(DADO.mat, under.x, uz1 - 0.012, ux1, uz1 - 0.012, y, y + tiled, 0, -1);
      L.wallFace(DADO.mat, ux1 - 0.012, under.y, ux1 - 0.012, uz1, y, y + tiled, -1, 0);
      above.box('white', under.x - 0.2, y + 6.52, under.y, under.w + 0.5, 0.05, under.h + 0.3, { ease: 0 });
      settle(id, { ...under, ceilingStyle: 'exposed-concrete' }, { x0: under.x, z0: under.y, x1: ux1, z1: uz1 }, y, y + 6.5, above, plan.openings);
      // Too small to stand back in: look in from the door
      const door = plan.openings.find((o) => o.kind === 'door' && o.orientation === 'vertical' && Math.abs(o.x - under.x) < 0.8 && o.y > under.y && o.y < uz1);
      if (door) rooms[rooms.length - 1].stand = { x: under.x + 0.25, z: door.y + 0.1, yaw: Math.PI / 2, pitch: -0.24 };
    }
  };

  // ---------------------------------------------------------------- ground floor
  G.box('plinth', 0, 0, 0, W, yG, D, { ease: 0.03 });
  storey('ground', G, F, yG, floors.ground.ceilingHeightFt);
  buildStair(G, xl, 18.3, sx1, sz0, sz1, yG, yF);

  const gates = { carLeft: new THREE.Group(), carRight: new THREE.Group(), stairs: null as THREE.Group | null };
  const gz = D - 0.36;
  const hang = (g: THREE.Group, x: number, w: number, mirror: boolean) => {
    g.position.set(x, yG, gz);
    ground.add(g);
    const L = new Layer(g);
    const draw = () => {
      gateLeaf(L, w, GATE_H, facade);
      L.box('chrome', w - 0.36, 3.5, 0.1, 0.09, 1.0, 0.08, { ease: 0.02 });
    };
    if (mirror) L.with(new THREE.Matrix4().makeTranslation(-w, 0, 0), () => {
      gateLeaf(L, w, GATE_H, facade);
      L.box('chrome', 0.27, 3.5, 0.1, 0.09, 1.0, 0.08, { ease: 0.02 });
    });
    else draw();
    for (const y of [0.9, 3.7, 6.6]) L.cylinder('frame', 0, y, 0, 0.09, 0.09, 0.42, 14);
    L.flush(bank);
  };
  if (facade.splitDoubleGates) {
    const span = PILLAR_X0 - ext;
    hang(gates.carLeft, ext + 0.04, span / 2 - 0.07, false);
    hang(gates.carRight, PILLAR_X0 - 0.04, span / 2 - 0.07, true);
    gates.stairs = new THREE.Group();
    hang(gates.stairs, PIER_X0 - 0.04, PIER_X0 - PILLAR_X1 - 0.1, true);
    const pw = PILLAR_X1 - PILLAR_X0;
    G.box('wall', PILLAR_X0, yG, D - 0.86, pw, 8.1, 0.86, { ease: 0.035 });
    G.box('trim', PILLAR_X0 - 0.1, yG + 8.1, D - 0.96, pw + 0.2, 0.2, 1.06, { ease: 0.03 });
    if (facade.gateGrille) {
      // The bars pass over the pillar, so its lamp hangs on the front instead
      G.box('frame', PILLAR_X0 + 0.23, yG + 6.0, D, 0.39, 0.74, 0.07, { ease: 0.015 });
      G.box('lamp', PILLAR_X0 + 0.28, yG + 6.06, D + 0.05, 0.29, 0.62, 0.17, { ease: 0.03 });
      G.box('frame', PILLAR_X0 + 0.21, yG + 6.72, D, 0.43, 0.06, 0.28, { ease: 0.015 });
    } else {
      G.box('frame', PILLAR_X0 + 0.18, yG + 8.3, D - 0.68, 0.49, 0.08, 0.49, { ease: 0.015 });
      G.box('lamp', PILLAR_X0 + 0.23, yG + 8.38, D - 0.63, 0.39, 0.42, 0.39, { ease: 0.02 });
      G.box('frame', PILLAR_X0 + 0.16, yG + 8.8, D - 0.7, 0.53, 0.07, 0.53, { ease: 0.015 });
    }
    // Video doorbell
    G.box('black', PILLAR_X0 + 0.27, yG + 4.0, D, 0.31, 0.6, 0.06, { ease: 0.03 });
    G.cylinder('chrome', PILLAR_X0 + 0.425, yG + 4.13, D + 0.055, 0.07, 0.07, 0.02, 20);
  } else {
    const span = PIER_X0 - ext;
    hang(gates.carLeft, ext + 0.04, span / 2 - 0.07, false);
    hang(gates.carRight, PIER_X0 - 0.04, span / 2 - 0.07, true);
  }

  if (facade.gateGrille)
    gateGrille(G, ext, PIER_X0, yG + GATE_H + 0.05, yGTop, gz, facade.splitDoubleGates ? { x0: PILLAR_X0, x1: PILLAR_X1, y: yG + 8.3 } : null);

  plants.pottedPalm(ground, G, bank, 2.1, yG + 0.04, 22.7, 5.4, 4, [0.9, 21.2, 13.4, 33.5]);

  // ---------------------------------------------------------------- slab over ground floor
  const shafts = (rooms: Room[]) => rooms.filter((r) => r.type === 'open').map((r) => ({ x0: r.x, z0: r.y, x1: r.x + r.w, z1: r.y + r.h }));
  const well = { x0: xl, z0: sz0 - 0.02, x1: sx1, z1: sz1 };
  const towerVoid = { x0: PIER_X0, z0: sz1, x1: W, z1: D };
  buildSlab(F, { x0: 0, z0: 0, x1: W, z1: D }, [...shafts(floors.first.rooms), well, towerVoid], yGTop, yF, {
    top: 'concrete',
    under: 'white',
    edge: 'wall',
  });
  for (const [x, z] of [
    [3.4, 24.6],
    [7.9, 24.6],
    [3.4, 30.2],
    [7.9, 30.2],
  ])
    downlight(F, x, yGTop, z);

  // Projecting slab bands across the front bay
  const band = (L: Layer, y0: number, y1: number) => {
    L.box('trim', -0.14, y0 - 0.12, D - 0.1, PIER_X0 + 0.14, y1 - y0 + 0.2, 0.44, { ease: 0.03 });
    // Shadow gap carried along the open side wall so it does not read as one blank sheet
    L.box('trim', -0.03, y0 + 0.1, 0.1, 0.05, 0.09, D - 0.3, { ease: 0 });
  };
  band(F, yGTop, yF);

  // ---------------------------------------------------------------- first floor
  storey('first', F, R, yF, floors.first.ceilingHeightFt);
  buildStair(F, xl, 18.3, sx1, sz0, sz1, yF, yT);

  const tx0 = ext;
  const tw = PIER_X0 - ext;
  const wallH = facade.terraceWallHeightFt ?? 3;
  const lowWall = (h: number) => {
    F.box('wall', tx0 - 0.01, yF, D - 0.62, tw + 0.02, h, 0.6, { ease: 0.02 });
    F.box('trim', tx0 - 0.02, yF + h, D - 0.72, tw + 0.04, 0.16, 0.84, { ease: 0.03 });
  };
  const rail = facade.terraceRailing;
  if (rail === 'low-wall-side-bars' || rail === 'low-wall-horizontal-side-bars') {
    lowWall(wallH);
    const sw = tw * 0.21;
    const b0 = yF + wallH + 0.16;
    const bh = yFTop - b0;
    const z = D - 0.44;
    for (const x of [tx0 + 0.03, PIER_X0 - sw - 0.03]) {
      F.box('bar', x, b0, z, sw, 0.14, 0.24);
      F.box('bar', x, b0 + bh - 0.14, z, sw, 0.14, 0.24);
      F.box('bar', x, b0, z, 0.14, bh, 0.24);
      F.box('bar', x + sw - 0.14, b0, z, 0.14, bh, 0.24);
      if (rail === 'low-wall-side-bars') {
        const n = 5;
        for (let i = 1; i <= n; i++) F.box('bar', x + (sw * i) / (n + 1) - 0.08, b0, z, 0.16, bh, 0.24);
      } else {
        const n = 9;
        for (let i = 1; i <= n; i++) F.box('bar', x, b0 + (bh * i) / (n + 1) - 0.08, z, sw, 0.16, 0.24);
      }
    }
  } else if (rail === 'solid-parapet-glass') {
    lowWall(2);
    F.box('glass', tx0 + 0.05, yF + 2.16, D - 0.34, tw - 0.1, 1.5, 0.05, { ease: 0 });
    F.box('bar', tx0, yF + 3.66, D - 0.4, tw, 0.1, 0.17);
  } else {
    F.box('trim', tx0, yF, D - 0.6, tw, 0.35, 0.58, { ease: 0.02 });
    F.box('bar', tx0, yF + 3.5, D - 0.4, tw, 0.12, 0.2);
    const posts = 5;
    for (let i = 0; i <= posts; i++) F.box('bar', tx0 + ((tw - 0.12) * i) / posts, yF + 0.35, D - 0.38, 0.12, 3.2, 0.16);
    if (rail === 'horizontal-bars') for (let i = 0; i < 7; i++) F.box('bar', tx0, yF + 0.7 + i * 0.4, D - 0.33, tw, 0.07, 0.07);
    else if (rail === 'cnc-panel') {
      for (let i = 0; i < 24; i++)
        for (let j = 0; j < 6; j++) {
          const s = tw / 24;
          const a = (i + j) % 2 ? 1 : -1;
          const cx = tx0 + (i + 0.5) * s;
          const cy = yF + 0.62 + j * 0.52;
          F.bar('bar', new THREE.Vector3(cx - s / 2, cy - a * 0.26, D - 0.3), new THREE.Vector3(cx + s / 2, cy + a * 0.26, D - 0.3), 0.07, 0.05);
        }
    } else F.box(rail === 'glass-frosted' ? 'glassFrost' : 'glass', tx0 + 0.05, yF + 0.4, D - 0.33, tw - 0.1, 3.05, 0.05, { ease: 0 });
  }
  // Seating keeps to the side wall: people cross the rest of the terrace between the stairs and the door
  const doorAt = floors.first.openings.filter((o) => o.kind !== 'window' && o.orientation === 'horizontal' && Math.abs(o.y - 27.1) < 0.9);
  if (doorAt.every((o) => o.x - o.width / 2 > ext + 3.2)) terraceSet(F, ext, yF + 0.04, 30.4);

  // ---------------------------------------------------------------- roof slab
  buildSlab(R, { x0: 0, z0: 0, x1: W, z1: D }, [...shafts(floors.third.rooms), well, towerVoid], yFTop, yT, {
    top: 'roofTile',
    under: 'white',
    edge: 'wall',
  });
  band(R, yFTop, yT);
  const terrace = floors.first.rooms.find((r) => r.type === 'terrace');
  const soffitZ0 = terrace?.y ?? 27.3;
  R.box('soffit', ext, yFTop - 0.1, soffitZ0, xl - ext - 0.1, 0.1, D - 0.12 - soffitZ0, { ease: 0 });
  for (const x of [3.0, 6.4, 9.8]) downlight(R, x, yFTop - 0.1, 31.2);

  // ---------------------------------------------------------------- stair tower and grand arch
  const towerMat: MatKey =
    facade.mumtyDesign === 'brick-feature' ? 'brick' : facade.accentZone === 'stair-tower' || facade.accentZone === 'full-accent' ? 'accent' : 'wall';
  const grand = facade.stairWindowStyle === 'grand-mumty-arch' || facade.stairWindowStyle === 'grand-mumty-arch-louvers';
  const round = grand || facade.stairWindowStyle === 'arched-glass';
  const cx = (PIER_X1 + BAY_X1) / 2;
  const ar = (BAY_X1 - PIER_X1) / 2 - 0.1;
  const winY0 = grand ? yArchSill + 0.14 : yF + 0.6;
  const winTop = grand ? yTop - 1.4 : yFTop - 0.4;
  const spring = round ? winTop - ar : winTop;

  const shell = new THREE.Shape();
  // Notched at the foot for the twin-arch wall
  shell.moveTo(PIER_X0, yG);
  shell.lineTo(PIER_X1, yG);
  shell.lineTo(PIER_X1, yArchSill);
  shell.lineTo(BAY_X1, yArchSill);
  shell.lineTo(BAY_X1, yG);
  shell.lineTo(W, yG);
  shell.lineTo(W, yTop);
  shell.lineTo(PIER_X0, yTop);
  shell.closePath();
  shell.holes.push(headPath(new THREE.Path(), cx, ar, winY0, spring, round));
  const towerDepth = TOWER_T + TOWER_OUT;
  K.add(towerMat, extrude(shell, towerDepth), T(0, 0, D - TOWER_T));
  // Plastered on the stairwell side
  K.add('white', extrude(shell, 0.05), T(0, 0, D - TOWER_T - 0.05));
  // The outer jamb of the tower is seen from the street
  K.box('plinth', PIER_X0 - 0.02, 0, D - 0.4, W - PIER_X0 + 0.02, yG + 0.02, 0.4 + TOWER_OUT + 0.06, { ease: 0.03 });

  if (facade.accentZone === 'center-pier') K.box('accent', PIER_X0 - 0.03, yG, D + TOWER_OUT - 0.02, PIER_X1 - PIER_X0 + 0.02, yTop - yG, 0.1, { ease: 0.02 });
  if (facade.accentZone === 'terrace-frame') {
    F.box('accent', -0.02, yF, D - 0.02, ext + 0.02, yFTop - yF, 0.12);
    F.box('accent', ext, yF, D - 0.03, tw, wallH, 0.1);
  }

  if (round) archBand(K, 'trim', cx, ar - 0.02, ar + 0.24, winY0, spring, true, D + TOWER_OUT - 0.04, 0.13);
  else archBand(K, 'trim', cx, ar - 0.02, ar + 0.18, winY0, spring, false, D + TOWER_OUT - 0.04, 0.11);
  const gzTower = D - 0.36;
  archBand(K, 'frame', cx, ar - 0.17, ar + 0.02, winY0, spring, round, gzTower - 0.1, 0.24);
  K.box('trim', PIER_X1 - 0.12, yArchSill - 0.12, D - 0.9, BAY_X1 - PIER_X1 + 0.24, 0.26, 0.9 + TOWER_OUT + 0.14, { ease: 0.035 });
  if (!grand) K.box('trim', cx - ar - 0.15, winY0 - 0.16, D - 0.6, 2 * ar + 0.3, 0.18, 0.6 + TOWER_OUT + 0.12, { ease: 0.03 });

  const style = facade.stairWindowStyle;
  /** Height of the opening at horizontal offset dx from its centre */
  const headAt = (dx: number) => (round ? spring + Math.sqrt(Math.max(0, ar * ar - dx * dx)) : spring);
  if (style === 'breeze-blocks') {
    const n = 8;
    const s = (2 * ar) / n;
    for (let i = 0; i < n; i++)
      for (let y = winY0; y < winTop - 0.1; y += s) {
        const x = cx - ar + i * s;
        const b = 0.09;
        K.box('wall', x, y, gzTower - 0.15, s, b, 0.4, { ease: 0.01 });
        K.box('wall', x, y, gzTower - 0.15, b, s, 0.4, { ease: 0.01 });
        K.bar('wall', new THREE.Vector3(x + b, y + b, gzTower + 0.05), new THREE.Vector3(x + s, y + s, gzTower + 0.05), 0.08, 0.3);
      }
  } else {
    const pane = headPath(new THREE.Shape(), cx, ar - 0.1, winY0, spring, round);
    K.add('glass', new THREE.ShapeGeometry(pane, 48), T(0, 0, gzTower));
    const bar = (x: number, y: number, w: number, h: number) => K.box('frame', x, y, gzTower - 0.09, w, h, 0.2, { ease: 0.012 });
    const cols = style === 'tall-glass' ? 3 : 2;
    for (let i = 1; i < cols; i++) {
      const x = cx - ar + (2 * ar * i) / cols;
      bar(x - 0.07, winY0, 0.14, headAt(x - cx) - winY0);
    }
    const rows = Math.max(2, Math.round((spring - winY0) / 3.7));
    for (let i = 0; i <= rows; i++) bar(cx - ar, i === 0 ? winY0 : winY0 + ((spring - winY0) * i) / rows - 0.07, 2 * ar, 0.14);
    if (style === 'grand-mumty-arch-louvers' || style === 'louvered-screen') {
      const n = 11;
      for (let i = 1; i <= n; i++) {
        const dx = -ar + (2 * ar * i) / (n + 1);
        K.box('timberDark', cx + dx - 0.05, winY0 + 0.02, gzTower + 0.14, 0.1, headAt(dx) - winY0 - 0.04, 0.36, { ease: 0.012 });
      }
    }
    if (style === 'horizontal-slits') {
      const n = 9;
      const s = (winTop - winY0) / n;
      for (let i = 0; i < n; i++) K.box(towerMat, cx - ar, winY0 + i * s, gzTower + 0.1, 2 * ar, s * 0.58, 0.42, { ease: 0.02 });
    }
  }

  // Twin arches below
  const aw = BAY_X1 - PIER_X1;
  const ah = yArchSill - yG;
  const arches = facade.groundRightWall.startsWith('twin-arches') || facade.groundRightWall === 'stone-cladding';
  const face = D + TOWER_OUT - 0.1;
  K.box('archWall', PIER_X1 - 0.02, yG, D - 0.9, aw + 0.04, ah - 0.05, 0.42, { ease: 0 });
  if (arches) {
    const s = new THREE.Shape();
    s.moveTo(PIER_X1, yG);
    s.lineTo(BAY_X1, yG);
    s.lineTo(BAY_X1, yArchSill - 0.1);
    s.lineTo(PIER_X1, yArchSill - 0.1);
    s.closePath();
    const r = aw * 0.17;
    const sill = yG + 0.9;
    const sp = yG + ah * 0.6;
    const centres = [PIER_X1 + aw * 0.27, PIER_X1 + aw * 0.73];
    for (const c of centres) s.holes.push(headPath(new THREE.Path(), c, r, sill, sp, true));
    const t = face - (D - 0.5);
    K.add('archWall', extrude(s, t), T(0, 0, D - 0.5));
    for (const c of centres) {
      archBand(K, facade.groundRightWall === 'twin-arches-brick' ? 'brick' : 'trim', c, r - 0.01, r + 0.13, sill, sp, true, face - 0.03, 0.09);
      K.box('trim', c - r - 0.2, sill - 0.14, face - 0.5, 2 * r + 0.4, 0.15, 0.62, { ease: 0.025 });
      if (facade.lighting.archUplights) {
        K.cylinder('frame', c, sill, face - 0.32, 0.11, 0.11, 0.08, 18);
        K.cylinder('lamp', c, sill + 0.075, face - 0.32, 0.075, 0.075, 0.015, 18);
        spot(tower, [c, sill + 0.14, face - 0.2], [c, sill + 5, face - 0.52], 34, 0.62, 9);
      }
    }
  } else {
    K.box('archWall', PIER_X1, yG, D - 0.5, aw, ah - 0.1, face - D + 0.5, { ease: 0 });
    if (facade.groundRightWall === 'modern-slats') {
      const n = 17;
      for (let i = 0; i < n; i++) K.box('gateAccent', PIER_X1 + 0.12 + (i * (aw - 0.24)) / n, yG + 0.3, face, 0.17, ah - 0.75, 0.16, { ease: 0.015 });
    }
  }

  if (facade.showContext.houseNumber) {
    const px = PIER_X0 + 0.18;
    const pz = D + TOWER_OUT;
    K.box('frame', px - 0.03, yG + 5.05, pz, 1.2, 0.64, 0.07, { ease: 0.015 });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.56), bank.get('plaque'));
    plate.position.set(px + 0.57, yG + 5.37, pz + 0.075);
    plate.userData.part = 'plaque';
    tower.add(plate);
  }

  // Wall lights throwing up and down the piers
  const sconce = (L: Layer, parent: THREE.Object3D, x: number, y: number, z: number) => {
    L.box('frame', x - 0.17, y - 0.42, z, 0.34, 0.84, 0.3, { ease: 0.02 });
    L.box('lamp', x - 0.12, y + 0.41, z + 0.05, 0.24, 0.02, 0.2, { ease: 0 });
    L.box('lamp', x - 0.12, y - 0.43, z + 0.05, 0.24, 0.02, 0.2, { ease: 0 });
    if (!facade.lighting.wallSconces) return;
    spot(parent, [x, y + 0.5, z + 0.24], [x, y + 6, z - 0.12], 46, 0.6, 12);
    spot(parent, [x, y - 0.5, z + 0.24], [x, y - 6, z - 0.12], 46, 0.6, 12);
  };
  const tz = D + TOWER_OUT;
  sconce(G, ground, ext / 2, yG + 6.9, D);
  sconce(K, tower, (PIER_X0 + PIER_X1) / 2, yF + 5.2, tz);
  sconce(K, tower, (BAY_X1 + W) / 2, yF + 5.2, tz);
  sconce(K, tower, (BAY_X1 + W) / 2, yG + 6.4, tz);

  // ---------------------------------------------------------------- third floor
  interface Block {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
    h: number;
  }
  const enclosed = floors.third.rooms.filter((r) => r.isEnclosed && !isOutdoor(r) && r.type !== 'open');
  const blocks: Block[] = enclosed.map((r) => ({
    x0: r.x < 1.1 ? 0 : r.x,
    z0: r.y < 1.1 ? 0 : r.y,
    x1: r.x + r.w > W - 1.4 ? W : r.x + r.w,
    z1: r.type === 'stairs' ? D - TOWER_T : r.y + r.h,
    h: r.type === 'bath' ? BATH_H : hT,
  }));
  // Close the hairline between rooms that share a wall
  for (const a of blocks) for (const b of blocks) if (a !== b && b.z0 - a.z1 > 0 && b.z0 - a.z1 < 0.7 && a.x0 < b.x1 && b.x0 < a.x1) a.z1 = b.z0;
  const t3 = 0.6;
  const rooms3: PlanRoom[] = enclosed.map((r, i) => {
    const b = blocks[i];
    const shared = (test: (o: Block) => boolean) => blocks.some((o) => o !== b && test(o));
    const overX = (o: Block) => Math.min(o.x1, b.x1) - Math.max(o.x0, b.x0) > 1;
    return {
      x0: b.x0 + (b.x0 === 0 ? ext : t3),
      x1: b.x1 - (b.x1 === W ? ext : t3),
      z0: b.z0 + (b.z0 === 0 ? ext : shared((o) => overX(o) && Math.abs(o.z1 - b.z0) < 0.05) ? 0.04 : t3),
      z1: r.type === 'stairs' ? D - TOWER_T : b.z1 - t3 * 0.75,
      paint: `paint:${r.wallColor || '#f7f4ef'}` as MatKey,
      skirting: r.type !== 'bath' && r.type !== 'stairs',
      dado: r.type === 'bath' ? DADO : undefined,
    };
  });
  const cuts3 = buildPlanWalls(R, {
    rooms: rooms3,
    openings: floors.third.openings.map((o) => {
      // Doors are often drawn a few inches off the wall line; centre them on it
      const b = blocks.find((q) => (o.orientation === 'vertical' ? o.y > q.z0 && o.y < q.z1 : o.x > q.x0 && o.x < q.x1));
      if (!b) return o;
      if (o.orientation === 'vertical') return { ...o, x: Math.abs(o.x - b.x0) < 0.9 ? b.x0 + 0.3 : Math.abs(o.x - b.x1) < 0.9 ? b.x1 - 0.3 : o.x };
      return { ...o, y: Math.abs(o.y - b.z1) < 0.9 ? b.z1 - 0.3 : Math.abs(o.y - b.z0) < 0.9 ? b.z0 + 0.3 : o.y };
    }),
    wallHeight: (x, z) => blocks.find((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1)?.h ?? 0,
    outside: 'wall',
    reveal: () => 'white',
    y: yT,
    xs: blocks.flatMap((b) => [b.x0, b.x1]),
    zs: blocks.flatMap((b) => [b.z0, b.z1]),
  });
  const shut3 = doorLayer(third, false);
  const open3 = doorLayer(third, true);
  cuts3.forEach((c) => fitOpening(R, shut3, open3, c, yT));
  for (const r of floors.third.rooms)
    if (!enclosed.includes(r)) rooms.push({ key: `third:${r.id}`, id: r.id, storey: 2, type: r.type, indoor: r.type === 'open', x0: r.x, z0: r.y, x1: r.x + r.w, z1: r.y + r.h, y0: yT, y1: yT + hT, windows: [] });
  enclosed.forEach((r, i) => {
    const q = rooms3[i];
    settle('third', r, { x0: q.x0, z0: q.z0, x1: q.x1, z1: q.z1 }, yT, yT + blocks[i].h - 0.5, Q, floors.third.openings);
    if (r.type === 'stairs') return;
    R.box(`floor:${r.floorFinish}` as MatKey, q.x0, yT, q.z0, q.x1 - q.x0, 0.04, q.z1 - q.z0, { ease: 0 });
    furnishRoom(R, Q, r, [], floors.third.openings, yT + 0.04, q, blocks[i].h - 0.54);
  });

  // Front: level boundary wall that steps up into the mumty extension as one surface
  const pStyle = facade.roofParapetStyle;
  const mid = pStyle === 'parapet-with-glass' || pStyle === 'parapet-with-louvers' ? Math.min(2.2, parapet) : parapet;
  const front = new THREE.Shape();
  front.moveTo(0, yT);
  front.lineTo(PIER_X0, yT);
  front.lineTo(PIER_X0, yTop);
  front.lineTo(mumtyX, yTop);
  if (pStyle === 'stepped-modern') {
    const sx = mumtyX * 0.55;
    front.lineTo(mumtyX, yT + parapet + 1.4);
    front.lineTo(sx, yT + parapet + 1.4);
    front.lineTo(sx, yT + mid);
  } else front.lineTo(mumtyX, yT + mid);
  front.lineTo(0, yT + mid);
  front.closePath();
  R.add('wall', extrude(front, ext), T(0, 0, D - ext));
  const cope = (x: number, y: number, z: number, w: number, d: number) => R.box('trim', x, y, z, w, 0.2, d, { ease: 0.035 });
  if (pStyle === 'stepped-modern') {
    const sx = mumtyX * 0.55;
    cope(-0.12, yT + mid, D - ext - 0.12, sx + 0.12, ext + 0.26);
    cope(sx - 0.12, yT + parapet + 1.4, D - ext - 0.12, mumtyX - sx + 0.12, ext + 0.26);
  } else cope(-0.12, yT + mid, D - ext - 0.12, mumtyX + 0.12, ext + 0.26);
  if (pStyle === 'parapet-with-glass') {
    R.box('glass', ext, yT + mid + 0.2, D - 0.42, mumtyX - ext, parapet - mid - 0.3, 0.05, { ease: 0 });
    R.box('frame', ext, yT + parapet - 0.1, D - 0.48, mumtyX - ext, 0.1, 0.17);
  }
  if (pStyle === 'parapet-with-louvers') {
    const n = Math.round(mumtyX / 0.42);
    for (let i = 0; i < n; i++) R.box('bar', 0.1 + (i * (mumtyX - 0.2)) / n, yT + mid + 0.2, D - 0.6, 0.13, parapet - mid - 0.3, 0.42, { ease: 0.012 });
    R.box('bar', 0, yT + parapet - 0.1, D - 0.62, mumtyX, 0.12, 0.46);
  }

  // Remaining sides at the same level, wherever a room does not already close the edge
  const free = (len: number, taken: Array<[number, number]>) => {
    let spans: Array<[number, number]> = [[0, len]];
    for (const [a, b] of taken)
      spans = spans.flatMap(([s, e]): Array<[number, number]> => {
        if (b <= s || a >= e) return [[s, e]];
        const o: Array<[number, number]> = [];
        if (a > s) o.push([s, a]);
        if (b < e) o.push([b, e]);
        return o;
      });
    return spans.filter(([a, b]) => b - a > 0.05);
  };
  const back = D - ext;
  for (const [a, b] of free(back, blocks.filter((q) => q.x0 === 0).map((q) => [q.z0, q.z1]))) {
    R.box('wall', 0, yT, a, ext, parapet, b - a, { ease: 0 });
    cope(-0.12, yT + parapet, a - (a === 0 ? 0.12 : 0), ext + 0.24, b - a + (a === 0 ? 0.12 : 0));
  }
  for (const [a, b] of free(D - TOWER_T, blocks.filter((q) => q.x1 === W).map((q) => [q.z0, q.z1]))) {
    R.box('wall', W - ext, yT, a, ext, parapet, b - a, { ease: 0 });
    cope(W - ext - 0.12, yT + parapet, a, ext + 0.24, b - a);
  }
  for (const [a, b] of free(W, blocks.filter((q) => q.z0 === 0).map((q) => [q.x0, q.x1]))) {
    const x0 = Math.max(a, ext);
    R.box('wall', x0, yT, 0, b - x0, parapet, ext, { ease: 0 });
    cope(x0, yT + parapet, -0.12, b - x0, ext + 0.24);
  }

  // Light well: curb and framed skylight
  for (const s of shafts(floors.third.rooms)) {
    const c = 0.35;
    const h = 1.5;
    R.box('wall', s.x0 - c, yT, s.z1, s.x1 - s.x0 + 2 * c, h, c, { ease: 0.02 });
    R.box('wall', s.x0 - c, yT, s.z0, c, h, s.z1 - s.z0, { ease: 0.02 });
    R.box('wall', s.x1, yT, s.z0, c, h, s.z1 - s.z0, { ease: 0.02 });
    R.box('glass', s.x0 - 0.1, yT + h + 0.05, s.z0, s.x1 - s.x0 + 0.2, 0.05, s.z1 - s.z0 + 0.1, { ease: 0 });
    for (let i = 0; i <= 3; i++) R.box('frame', s.x0 - 0.2 + (i * (s.x1 - s.x0 + 0.26)) / 3, yT + h, s.z0, 0.12, 0.16, s.z1 - s.z0 + 0.2);
    for (let i = 0; i <= 2; i++) R.box('frame', s.x0 - 0.2, yT + h, s.z0 + (i * (s.z1 - s.z0 + 0.06)) / 2, s.x1 - s.x0 + 0.4, 0.16, 0.12);
  }

  if (facade.roofPergola !== 'none') {
    const [px0, px1, pz0, pz1, py] = [1.2, mumtyX - 0.5, 20, D - 1.4, yT + 8.6];
    if (facade.roofPergola === 'wood-pergola') {
      for (const x of [px0, px1 - 0.45]) for (const z of [pz0, pz1 - 0.45]) R.box('timberDark', x, yT, z, 0.45, 8.6, 0.45, { ease: 0.03 });
      for (const x of [px0, px1 - 0.4]) R.box('timberDark', x, py, pz0 - 0.8, 0.4, 0.75, pz1 - pz0 + 1.6, { ease: 0.03 });
      for (let i = 0; i < 12; i++) R.box('timberLight', px0 - 0.8, py + 0.75, pz0 - 0.4 + (i * (pz1 - pz0 + 0.4)) / 11, px1 - px0 + 1.6, 0.5, 0.2, { ease: 0.02, turn: true });
    } else if (facade.roofPergola === 'metal-canopy') {
      for (const x of [px0, px1 - 0.25]) for (const z of [pz0, pz1 - 0.25]) R.box('frame', x, yT, z, 0.25, 8.6, 0.25);
      R.box('frame', px0 - 0.6, py, pz0 - 0.6, px1 - px0 + 1.2, 0.28, pz1 - pz0 + 1.2);
      R.box('soffit', px0 - 0.4, py - 0.05, pz0 - 0.4, px1 - px0 + 0.8, 0.06, pz1 - pz0 + 0.8, { ease: 0 });
    } else {
      R.box('wall', px0, yT, pz1 - 1, 1, 8.6, 1);
      R.box('wall', px0, yT, pz0, 1, 8.6, 1);
      R.box('white', 0, py, pz0 - 0.5, mumtyX, 0.5, pz1 - pz0 + 1.8, { ease: 0.03 });
      R.box('trim', -0.1, py - 0.04, pz1 + 1.2, mumtyX + 0.1, 0.6, 0.2);
    }
  }

  // Roof slabs over the enclosed rooms (these lift off in the cutaway views)
  const merged: Block[] = [];
  for (const b of [...blocks].sort((a, c) => a.z0 - c.z0)) {
    const prev = merged.find((m) => Math.abs(m.x0 - b.x0) < 0.4 && Math.abs(m.x1 - b.x1) < 0.4 && Math.abs(m.z1 - b.z0) < 0.1 && m.h === b.h);
    if (prev) prev.z1 = b.z1;
    else merged.push({ ...b });
  }
  for (const b of merged) {
    const y = yT + b.h;
    const isTower = b.z1 > D - 2;
    const z1 = isTower ? D - TOWER_T : b.z1;
    Q.box('white', b.x0, y - 0.5, b.z0, b.x1 - b.x0, 0.02, z1 - b.z0, { ease: 0 });
    Q.box('wall', b.x0, y - 0.02, b.z0, b.x1 - b.x0, 0.5, z1 - b.z0, { ease: 0.02 });
    Q.flat('roofTile', b.x0 + 0.4, b.z0 + 0.4, b.x1 - 0.4, z1 - 0.4, y + 0.49, 1);
    const rim = (x: number, z: number, w: number, d: number) => {
      Q.box('wall', x, y + 0.45, z, w, 0.55, d, { ease: 0.02 });
      Q.box('trim', x - 0.08, y + 1.0, z - 0.08, w + 0.16, 0.16, d + 0.16, { ease: 0.03 });
    };
    rim(b.x0, b.z0, b.x1 - b.x0, 0.42);
    rim(b.x0, b.z0, 0.42, z1 - b.z0);
    rim(b.x1 - 0.42, b.z0, 0.42, z1 - b.z0);
    if (!isTower) rim(b.x0, z1 - 0.42, b.x1 - b.x0, 0.42);
  }
  // Crown of the front
  if (facade.mumtyDesign === 'cantilever-hood') {
    K.box('trim', PIER_X0 - 0.7, yTop, D - TOWER_T, W - PIER_X0 + 0.9, 0.6, TOWER_T + 1.9, { ease: 0.04 });
    R.box('trim', mumtyX - 0.12, yTop, D - ext - 0.12, PIER_X0 - mumtyX, 0.24, ext + 0.26, { ease: 0.035 });
  } else {
    const h = facade.mumtyDesign === 'flush-modern' ? 0.14 : 0.34;
    const o = facade.mumtyDesign === 'flush-modern' ? 0.03 : 0.16;
    K.box('trim', PIER_X0 - o, yTop, D - TOWER_T - 0.1, W - PIER_X0 + 2 * o, h, towerDepth + 0.1 + o, { ease: 0.035 });
    R.box('trim', mumtyX - o, yTop, D - ext - 0.12, PIER_X0 - mumtyX + o, h * 0.7, ext + 0.12 + o, { ease: 0.035 });
  }

  // Rooftop services: water tank on the bathroom roof, AC condenser on the open roof
  const bath = blocks.find((b) => b.h === BATH_H);
  if (bath) {
    const y = yT + BATH_H + 0.5;
    const bx = (bath.x0 + bath.x1) / 2;
    const bz = (bath.z0 + bath.z1) / 2;
    for (const dx of [-1.1, 1.1]) Q.box('concrete', bx + dx - 0.25, y, bz - 1.5, 0.5, 0.7, 3, { ease: 0.03 });
    const profile = [
      [0, 0],
      [1.7, 0],
      [1.78, 0.1],
      [1.78, 1.0],
      [1.7, 1.08],
      [1.78, 1.16],
      [1.78, 2.1],
      [1.7, 2.18],
      [1.78, 2.26],
      [1.78, 3.1],
      [1.4, 3.6],
      [0.6, 3.85],
      [0.6, 4.05],
      [0, 4.08],
    ].map(([r, h]) => new THREE.Vector2(r, h));
    Q.add('tank', new THREE.LatheGeometry(profile, 40), T(bx, y + 0.7, bz));
    Q.bar('white', new THREE.Vector3(bx - 1.9, y + 0.95, bz), new THREE.Vector3(bx - 3.1, y + 0.95, bz), 0.14, 0.14, true);
    Q.bar('white', new THREE.Vector3(bx - 3.1, y + 0.95, bz), new THREE.Vector3(bx - 3.1, y - 0.1, bz), 0.14, 0.14, true);
  }
  const acz = 8.2;
  R.box('concrete', 1.1, yT, acz, 0.9, 0.3, 0.35);
  R.box('concrete', 1.1, yT, acz + 2.2, 0.9, 0.3, 0.35);
  R.box('cabinet', 1.0, yT + 0.3, acz - 0.1, 1.05, 2.1, 2.9, { ease: 0.04 });
  const fan = new THREE.CylinderGeometry(0.8, 0.8, 0.05, 36);
  fan.rotateZ(Math.PI / 2);
  R.add('black', fan, T(2.07, yT + 1.35, acz + 1.05));
  for (let i = 1; i < 5; i++) {
    const ring = new THREE.TorusGeometry(i * 0.18, 0.012, 6, 36);
    ring.rotateY(Math.PI / 2);
    R.add('cabinet', ring, T(2.11, yT + 1.35, acz + 1.05));
  }

  // ---------------------------------------------------------------- lighting
  if (facade.lighting.coveLeds) {
    point(ground, 5.6, yGTop - 1.0, 27.4, 210, 34);
    point(first, 6.4, yFTop - 1.1, 30.9, 190, 32);
  }
  const inner = new THREE.Color('#ffd9a6');
  const living = floors.ground.rooms.find((r) => r.type === 'living');
  const lounge = floors.first.rooms.find((r) => r.type === 'living');
  if (living) point(ground, living.x + living.w / 2, yGTop - 1.6, living.y + living.h / 2, 190, 30, inner);
  if (lounge) point(first, lounge.x + lounge.w / 2, yFTop - 1.6, lounge.y + lounge.h / 2, 210, 32, inner);
  point(tower, 17.6, yF + 4.4, 32.4, 150, 30, inner);
  point(tower, 17.6, yT + 7.2, 31.2, 150, 30, inner);
  {
    const l = new THREE.SpotLight(new THREE.Color('#ffd6a0'), 1500, 60, 1.05, 0.7, 2);
    l.position.set(-7.5, 21.9, D + 9.2);
    l.target.position.set(-6, 0, D + 10.5);
    site.add(l, l.target);
    lights.push(l);
  }

  for (const L of [G, F, R, K, Q, ...doorLayers]) L.flush(bank);

  const mirrors: THREE.Mesh[] = [];
  root.traverse((o) => o.userData.mirror && mirrors.push(o as THREE.Mesh));

  return {
    root,
    site,
    across,
    ground,
    first,
    third,
    tower,
    lids,
    gates,
    lights,
    pool,
    streetLamps,
    roomLamps,
    mirrors,
    rooms,
    floorY: [yG, yF, yT],
    storeys: [yF, yT],
    doors,
    dispose: () => {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        // Instanced plants share cached geometry owned by `Plants`
        if (m.isMesh && !m.userData.plant) m.geometry.dispose();
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
        const l = o as THREE.PointLight;
        if (l.isLight) l.dispose();
      });
    },
  };
}
