import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { MatKey, MaterialBank } from './materials';
import { mirrorGlass } from './mirrors';
import { SKY_CASTER_LAYER } from './skyLight';

/**
 * Geometry batching. Builders describe parts in feet; everything sharing a material is
 * merged into one mesh. UVs are always in feet (see textureLab), and boxes get a small
 * eased edge because nothing on a real building has a zero-radius corner.
 */

class Buf {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
}

// --- eased box template: 6 faces x 4 verts, plus edge strips and corner triangles ---
const FACES: Array<[axis: number, sign: number]> = [
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [2, 1],
  [2, -1],
];
const vertId = (axis: number, sign: number, s: number[]) => {
  const f = FACES.findIndex((q) => q[0] === axis && q[1] === sign);
  const [a, b] = [0, 1, 2].filter((k) => k !== axis);
  return f * 4 + (s[a] > 0 ? 1 : 0) + (s[b] > 0 ? 2 : 0);
};
const templatePos = (v: number, b: number): THREE.Vector3 => {
  const [axis, sign] = FACES[v >> 2];
  const others = [0, 1, 2].filter((k) => k !== axis);
  const p = [0, 0, 0];
  p[axis] = sign;
  p[others[0]] = (v & 1 ? 1 : -1) * (1 - b);
  p[others[1]] = (v & 2 ? 1 : -1) * (1 - b);
  return new THREE.Vector3(...(p as [number, number, number]));
};
const FACE_IDX: number[] = [];
const EASE_IDX: number[] = [];
(() => {
  const push = (out: number[], a: number, b: number, c: number) => {
    const [A, B, C] = [a, b, c].map((v) => templatePos(v, 0.2));
    const n = B.clone().sub(A).cross(C.clone().sub(A));
    const mid = A.clone().add(B).add(C);
    if (n.dot(mid) >= 0) out.push(a, b, c);
    else out.push(a, c, b);
  };
  for (let f = 0; f < 6; f++) {
    push(FACE_IDX, f * 4, f * 4 + 1, f * 4 + 3);
    push(FACE_IDX, f * 4, f * 4 + 3, f * 4 + 2);
  }
  for (let a = 0; a < 3; a++)
    for (let b = a + 1; b < 3; b++) {
      const c = 3 - a - b;
      for (const sa of [1, -1])
        for (const sb of [1, -1]) {
          const s0 = [0, 0, 0];
          s0[a] = sa;
          s0[b] = sb;
          const lo = [...s0];
          lo[c] = -1;
          const hi = [...s0];
          hi[c] = 1;
          const a0 = vertId(a, sa, lo);
          const a1 = vertId(a, sa, hi);
          const b0 = vertId(b, sb, lo);
          const b1 = vertId(b, sb, hi);
          push(EASE_IDX, a0, a1, b1);
          push(EASE_IDX, a0, b1, b0);
        }
    }
  for (const x of [1, -1])
    for (const y of [1, -1])
      for (const z of [1, -1]) {
        const s = [x, y, z];
        push(EASE_IDX, vertId(0, x, s), vertId(1, y, s), vertId(2, z, s));
      }
})();

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();

/** Edge radius from which a box counts as soft */
const SOFT = 0.08;

export interface BoxOpts {
  /** Edge easing in feet; 0 for a plain box */
  ease?: number;
  /** Turn the texture 90 degrees (e.g. wood grain running horizontally) */
  turn?: boolean;
}

export class Layer {
  private bufs = new Map<MatKey, Buf>();
  private m: THREE.Matrix4 | null = null;

  constructor(readonly object: THREE.Object3D) {}

  private buf(mat: MatKey): Buf {
    let b = this.bufs.get(mat);
    if (!b) this.bufs.set(mat, (b = new Buf()));
    return b;
  }

  /** Run `fn` with an extra local transform applied to everything it adds. */
  with(matrix: THREE.Matrix4, fn: () => void) {
    const prev = this.m;
    this.m = prev ? prev.clone().multiply(matrix) : matrix;
    fn();
    this.m = prev;
  }

  /** Rotate about a vertical axis through (x, z). */
  turned(x: number, z: number, radians: number, fn: () => void) {
    const m = new THREE.Matrix4()
      .makeTranslation(x, 0, z)
      .multiply(new THREE.Matrix4().makeRotationY(radians))
      .multiply(new THREE.Matrix4().makeTranslation(-x, 0, -z));
    this.with(m, fn);
  }

  private vert(b: Buf, x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) {
    if (this.m) {
      _v.set(x, y, z).applyMatrix4(this.m);
      _n.set(nx, ny, nz).applyMatrix3(_nm.getNormalMatrix(this.m)).normalize();
      b.pos.push(_v.x, _v.y, _v.z);
      b.nor.push(_n.x, _n.y, _n.z);
    } else {
      b.pos.push(x, y, z);
      b.nor.push(nx, ny, nz);
    }
    b.uv.push(u, v);
  }

  /** Box from its minimum corner. */
  box(mat: MatKey, x: number, y: number, z: number, w: number, h: number, d: number, opts: BoxOpts = {}) {
    if (w <= 0.001 || h <= 0.001 || d <= 0.001) return;
    if ((opts.ease ?? 0) >= SOFT) {
      // Upholstery: properly rounded, not just a chamfer
      const r = Math.min(opts.ease!, w * 0.48, h * 0.48, d * 0.48);
      this.add(mat, new RoundedBoxGeometry(w, h, d, 3, r), new THREE.Matrix4().makeTranslation(x + w / 2, y + h / 2, z + d / 2));
      return;
    }
    const b = this.buf(mat);
    const base = b.pos.length / 3;
    const e = Math.min(opts.ease ?? 0.025, w * 0.35, h * 0.35, d * 0.35);
    const half = [w / 2, h / 2, d / 2];
    const mid = [x + half[0], y + half[1], z + half[2]];
    for (let v = 0; v < 24; v++) {
      const [axis, sign] = FACES[v >> 2];
      const p = [0, 0, 0];
      const n = [0, 0, 0];
      n[axis] = sign;
      let k = 0;
      for (let a = 0; a < 3; a++) {
        if (a === axis) p[a] = mid[a] + sign * half[a];
        else {
          p[a] = mid[a] + (v & (k === 0 ? 1 : 2) ? 1 : -1) * (half[a] - e);
          k++;
        }
      }
      let u = axis === 0 ? p[2] : p[0];
      let t = axis === 1 ? p[2] : p[1];
      if (opts.turn) [u, t] = [t, u];
      this.vert(b, p[0], p[1], p[2], n[0], n[1], n[2], u, t);
    }
    for (const i of FACE_IDX) b.idx.push(base + i);
    if (e > 0) for (const i of EASE_IDX) b.idx.push(base + i);
  }

  /** Vertical rectangle between two plan points, facing (nx, nz). */
  wallFace(mat: MatKey, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, nx: number, nz: number) {
    if (y1 - y0 < 0.001) return;
    const b = this.buf(mat);
    const base = b.pos.length / 3;
    const uAt = (x: number, z: number) => (nx !== 0 ? z : x);
    const pts: Array<[number, number, number]> = [
      [x0, y0, z0],
      [x1, y0, z1],
      [x1, y1, z1],
      [x0, y1, z0],
    ];
    for (const [x, y, z] of pts) this.vert(b, x, y, z, nx, 0, nz, uAt(x, z), y);
    // Winding: edge x up gives the default normal; flip when it disagrees
    const flip = -(z1 - z0) * nx + (x1 - x0) * nz < 0;
    if (flip) b.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Horizontal rectangle facing up (+1) or down (-1). */
  flat(mat: MatKey, x0: number, z0: number, x1: number, z1: number, y: number, dir: 1 | -1) {
    const b = this.buf(mat);
    const base = b.pos.length / 3;
    for (const [x, z] of [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ])
      this.vert(b, x, y, z, 0, dir, 0, x, z);
    if (dir > 0) b.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Any other geometry, box-projected so textures keep their real scale. */
  add(mat: MatKey, geo: THREE.BufferGeometry, matrix?: THREE.Matrix4) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (matrix) g.applyMatrix4(matrix);
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const b = this.buf(mat);
    const A = new THREE.Vector3();
    const B = new THREE.Vector3();
    const C = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      A.fromBufferAttribute(p, i);
      B.fromBufferAttribute(p, i + 1);
      C.fromBufferAttribute(p, i + 2);
      const f = B.clone().sub(A).cross(C.clone().sub(A));
      const ax = Math.abs(f.x);
      const ay = Math.abs(f.y);
      const az = Math.abs(f.z);
      const axis = ay >= ax && ay >= az ? 1 : ax >= az ? 0 : 2;
      for (const [k, q] of [A, B, C].entries()) {
        const j = i + k;
        const base = b.pos.length / 3;
        this.vert(
          b,
          q.x,
          q.y,
          q.z,
          n.getX(j),
          n.getY(j),
          n.getZ(j),
          axis === 0 ? q.z : q.x,
          axis === 1 ? q.z : q.y
        );
        b.idx.push(base);
      }
    }
    if (g !== geo) g.dispose();
    geo.dispose();
  }

  cylinder(mat: MatKey, x: number, y: number, z: number, rTop: number, rBottom: number, h: number, seg = 24) {
    this.add(mat, new THREE.CylinderGeometry(rTop, rBottom, h, seg), new THREE.Matrix4().makeTranslation(x, y + h / 2, z));
  }

  /** Flat disc standing upright, facing +z. */
  cylinderZ(mat: MatKey, x: number, y: number, z: number, r: number, t: number, seg = 40) {
    const g = new THREE.CylinderGeometry(r, r, t, seg);
    g.rotateX(Math.PI / 2);
    this.add(mat, g, new THREE.Matrix4().makeTranslation(x, y, z + t / 2));
  }

  /** Round or square bar between two points. */
  bar(mat: MatKey, a: THREE.Vector3, c: THREE.Vector3, w: number, h = w, round = false) {
    const dir = c.clone().sub(a);
    const len = dir.length();
    const z = dir.clone().normalize();
    const ref = Math.abs(z.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const x = ref.clone().cross(z).normalize();
    const y = z.clone().cross(x);
    const m = new THREE.Matrix4().makeBasis(x, y, z).setPosition(a.clone().add(c).multiplyScalar(0.5));
    if (round) {
      const g = new THREE.CylinderGeometry(w / 2, w / 2, len, 10);
      g.rotateX(Math.PI / 2);
      this.add(mat, g, m);
    } else {
      this.with(m, () => this.box(mat, -w / 2, -h / 2, -len / 2, w, h, len, { ease: 0.01 }));
    }
  }

  /** Mirror glass facing +z, a mesh of its own so that it can show a reflection. */
  mirror(x: number, y: number, z: number, w: number, h: number) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mirrorGlass);
    mesh.name = 'Mirror';
    mesh.userData.mirror = true;
    mesh.visible = false;
    const at = new THREE.Matrix4().makeTranslation(x + w / 2, y + h / 2, z);
    if (this.m) at.premultiply(this.m);
    at.decompose(mesh.position, mesh.quaternion, mesh.scale);
    this.object.add(mesh);
  }

  /** Emit merged meshes onto the layer's object. */
  flush(bank: MaterialBank) {
    this.bufs.forEach((b, key) => {
      if (!b.idx.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setIndex(b.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
      const mat = bank.get(key);
      const mesh = new THREE.Mesh(g, mat);
      const casts = !mat.userData.noCast;
      mesh.name = key.replace(/[:#]/g, '_');
      mesh.userData.part = key;
      mesh.castShadow = casts;
      mesh.receiveShadow = true;
      if (casts) mesh.layers.enable(SKY_CASTER_LAYER);
      if (key.startsWith('glass')) mesh.renderOrder = 5;
      this.object.add(mesh);
    });
    this.bufs.clear();
  }
}

/** Deterministic random numbers so plants do not reshuffle on every rebuild. */
export function seeded(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
