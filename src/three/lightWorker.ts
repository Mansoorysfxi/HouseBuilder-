/**
 * Bounced light for the rooms, solved off the main thread.
 *
 * Every room carries a coarse grid of probes. Each probe collects light from all directions
 * by tracing rays through the real model: sky and sun through the windows, lamps, and light
 * that has already bounced (read back from the previous pass, so bounces build up without
 * extra rays). The answer is stored per probe as light arriving from six sides, which is
 * exact for walls, floors and ceilings and smooth on everything else.
 */

export interface RoomGrid {
  storey: number;
  /** Corner of the first probe and distance to the last one */
  min: [number, number, number];
  size: [number, number, number];
  n: [number, number, number];
  /** Where this room starts along the x axis of the packed volume */
  at: number;
}

export interface TraceLamp {
  storey: number;
  x: number;
  y: number;
  z: number;
  /** Candela per channel */
  rgb: [number, number, number];
  /** Radius of the light panel */
  r: number;
  /** Hidden LED strip running round this rectangle instead of a panel */
  strip?: { x0: number; z0: number; x1: number; z1: number };
}

export interface SceneMsg {
  kind: 'scene';
  /** Nine floats per triangle */
  tri: Float32Array;
  mat: Uint16Array;
  albedo: Float32Array;
  rooms: RoomGrid[];
  /** Packed volume: width, height and depth of one of its six slabs */
  dim: [number, number, number];
  map: { data: Uint8Array; w: number; h: number; perFt: number };
  storeys: [number, number];
  /** Rays per probe and pass */
  rays: number;
}

export interface LightMsg {
  kind: 'light';
  job: number;
  sunDir: [number, number, number];
  sun: [number, number, number];
  zenith: [number, number, number];
  horizon: [number, number, number];
  lamps: TraceLamp[];
  focus: number;
}

export interface FocusMsg {
  kind: 'focus';
  storey: number;
}

export interface VolumeMsg {
  job: number;
  /** Half-float RGBA */
  data: Uint16Array;
  /** Mean light level per room, for setting the exposure */
  level: Float32Array;
  storey: number;
  pass: number;
  done: boolean;
}

let RAYS = 64;
const PASSES = 8;

// ------------------------------------------------------------------ triangles

/** Bounding volume hierarchy over the model, flattened into typed arrays. */
class Bvh {
  private box: Float32Array;
  private ref: Int32Array;
  private tri: Float32Array;
  readonly id: Int32Array;
  private stack = new Int32Array(96);
  t = 0;
  back = false;
  nx = 0;
  ny = 0;
  nz = 0;

  constructor(src: Float32Array) {
    const n = src.length / 9;
    const lo = new Float32Array(n * 3);
    const hi = new Float32Array(n * 3);
    const mid = new Float32Array(n * 3);
    for (let i = 0; i < n; i++)
      for (let a = 0; a < 3; a++) {
        const [p, q, r] = [src[i * 9 + a], src[i * 9 + 3 + a], src[i * 9 + 6 + a]];
        lo[i * 3 + a] = Math.min(p, q, r);
        hi[i * 3 + a] = Math.max(p, q, r);
        mid[i * 3 + a] = (lo[i * 3 + a] + hi[i * 3 + a]) / 2;
      }
    const order = new Int32Array(n).map((_, i) => i);
    const box = new Float32Array(Math.max(1, n * 2) * 6);
    const ref = new Int32Array(Math.max(1, n * 2) * 2);
    let used = 1;
    const B = 12;
    const cnt = new Int32Array(B);
    const bb = new Float32Array(B * 6);
    const area = (b: ArrayLike<number>, o: number) => {
      const [x, y, z] = [b[o + 3] - b[o], b[o + 4] - b[o + 1], b[o + 5] - b[o + 2]];
      return x < 0 ? 0 : x * y + y * z + z * x;
    };
    const grow = (b: Float32Array, o: number, t: number) => {
      for (let a = 0; a < 3; a++) {
        b[o + a] = Math.min(b[o + a], lo[t * 3 + a]);
        b[o + 3 + a] = Math.max(b[o + 3 + a], hi[t * 3 + a]);
      }
    };
    const empty = (b: Float32Array, o: number) => {
      b.fill(Infinity, o, o + 3);
      b.fill(-Infinity, o + 3, o + 6);
    };
    const merge = (b: Float32Array, o: number, c: Float32Array, p: number) => {
      for (let a = 0; a < 3; a++) {
        b[o + a] = Math.min(b[o + a], c[p + a]);
        b[o + 3 + a] = Math.max(b[o + 3 + a], c[p + 3 + a]);
      }
    };
    const left = new Float32Array(6);
    const cost = new Float32Array(B);

    const todo: Array<[number, number, number]> = [[0, 0, n]];
    while (todo.length) {
      const [node, a0, a1] = todo.pop()!;
      const o = node * 6;
      empty(box, o);
      let [cx0, cy0, cz0, cx1, cy1, cz1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let i = a0; i < a1; i++) {
        const t = order[i];
        grow(box, o, t);
        cx0 = Math.min(cx0, mid[t * 3]);
        cx1 = Math.max(cx1, mid[t * 3]);
        cy0 = Math.min(cy0, mid[t * 3 + 1]);
        cy1 = Math.max(cy1, mid[t * 3 + 1]);
        cz0 = Math.min(cz0, mid[t * 3 + 2]);
        cz1 = Math.max(cz1, mid[t * 3 + 2]);
      }
      const c0 = [cx0, cy0, cz0];
      const ext = [cx1 - cx0, cy1 - cy0, cz1 - cz0];
      let best = Infinity;
      let bestAxis = -1;
      let bestBin = 0;
      if (a1 - a0 > 3)
        for (let a = 0; a < 3; a++) {
          if (ext[a] < 1e-5) continue;
          cnt.fill(0);
          for (let b = 0; b < B; b++) empty(bb, b * 6);
          const k = (B * 0.9999) / ext[a];
          for (let i = a0; i < a1; i++) {
            const t = order[i];
            const b = ((mid[t * 3 + a] - c0[a]) * k) | 0;
            cnt[b]++;
            grow(bb, b * 6, t);
          }
          empty(left, 0);
          let c = 0;
          for (let b = 0; b < B - 1; b++) {
            c += cnt[b];
            merge(left, 0, bb, b * 6);
            cost[b] = c ? c * area(left, 0) : Infinity;
          }
          empty(left, 0);
          c = 0;
          for (let b = B - 1; b > 0; b--) {
            c += cnt[b];
            merge(left, 0, bb, b * 6);
            const s = c ? cost[b - 1] + c * area(left, 0) : Infinity;
            if (s < best) [best, bestAxis, bestBin] = [s, a, b];
          }
        }
      if (bestAxis < 0 || best >= (a1 - a0) * area(box, o)) {
        ref[node * 2] = a0;
        ref[node * 2 + 1] = a1 - a0;
        if (a1 - a0 > 12) {
          // Many overlapping triangles: halve them anyway so leaves stay small
          const m = (a0 + a1) >> 1;
          ref[node * 2] = used;
          ref[node * 2 + 1] = 0;
          todo.push([used, a0, m], [used + 1, m, a1]);
          used += 2;
        }
        continue;
      }
      const k = (B * 0.9999) / ext[bestAxis];
      let i = a0;
      let j = a1 - 1;
      while (i <= j) {
        const t = order[i];
        if ((((mid[t * 3 + bestAxis] - c0[bestAxis]) * k) | 0) < bestBin) i++;
        else {
          order[i] = order[j];
          order[j--] = t;
        }
      }
      ref[node * 2] = used;
      ref[node * 2 + 1] = 0;
      todo.push([used, a0, i], [used + 1, i, a1]);
      used += 2;
    }
    this.box = box.slice(0, used * 6);
    this.ref = ref.slice(0, used * 2);
    this.id = order;
    this.tri = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) {
      const s = order[i] * 9;
      for (let a = 0; a < 3; a++) {
        this.tri[i * 9 + a] = src[s + a];
        this.tri[i * 9 + 3 + a] = src[s + 3 + a] - src[s + a];
        this.tri[i * 9 + 6 + a] = src[s + 6 + a] - src[s + a];
      }
    }
  }

  /** Nearest triangle along the ray (or just any, for shadow tests); -1 when it escapes. */
  hit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, any: boolean): number {
    const { box, ref, tri, stack } = this;
    const [ix, iy, iz] = [1 / (dx || 1e-12), 1 / (dy || 1e-12), 1 / (dz || 1e-12)];
    let t = max;
    let found = -1;
    let sp = 0;
    stack[sp++] = 0;
    while (sp) {
      const node = stack[--sp];
      const o = node * 6;
      const x0 = (box[o] - ox) * ix;
      const x1 = (box[o + 3] - ox) * ix;
      const y0 = (box[o + 1] - oy) * iy;
      const y1 = (box[o + 4] - oy) * iy;
      const z0 = (box[o + 2] - oz) * iz;
      const z1 = (box[o + 5] - oz) * iz;
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1));
      const far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1));
      if (far < 0 || near > far || near > t) continue;
      const count = ref[node * 2 + 1];
      const first = ref[node * 2];
      if (!count) {
        // Visit the nearer child first
        const l = first * 6;
        const cl = (box[l] + box[l + 3] - 2 * ox) * dx + (box[l + 1] + box[l + 4] - 2 * oy) * dy + (box[l + 2] + box[l + 5] - 2 * oz) * dz;
        const r = l + 6;
        const cr = (box[r] + box[r + 3] - 2 * ox) * dx + (box[r + 1] + box[r + 4] - 2 * oy) * dy + (box[r + 2] + box[r + 5] - 2 * oz) * dz;
        if (cl < cr) {
          stack[sp++] = first + 1;
          stack[sp++] = first;
        } else {
          stack[sp++] = first;
          stack[sp++] = first + 1;
        }
        continue;
      }
      for (let i = first; i < first + count; i++) {
        const q = i * 9;
        const e1x = tri[q + 3], e1y = tri[q + 4], e1z = tri[q + 5];
        const e2x = tri[q + 6], e2y = tri[q + 7], e2z = tri[q + 8];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-9 && det < 1e-9) continue;
        const inv = 1 / det;
        const sx = ox - tri[q], sy = oy - tri[q + 1], sz = oz - tri[q + 2];
        const u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (d < 1e-3 || d >= t) continue;
        t = d;
        found = i;
        if (any) return found;
        this.back = det < 0;
      }
    }
    if (found >= 0) {
      const q = found * 9;
      const nx = tri[q + 4] * tri[q + 8] - tri[q + 5] * tri[q + 7];
      const ny = tri[q + 5] * tri[q + 6] - tri[q + 3] * tri[q + 8];
      const nz = tri[q + 3] * tri[q + 7] - tri[q + 4] * tri[q + 6];
      const l = Math.hypot(nx, ny, nz) || 1;
      this.nx = nx / l;
      this.ny = ny / l;
      this.nz = nz / l;
      this.t = t;
    }
    return found;
  }
}

// --------------------------------------------------------------------- solver

let seed = 1;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

let scene: (SceneMsg & { bvh: Bvh }) | null = null;
let light: LightMsg | null = null;
let focus = 0;
/** Bumped whenever the work in hand is out of date */
let epoch = 0;

/** Running sum, its weight, and the finished average the next pass reads from */
let sum = new Float32Array(0);
let mean = new Float32Array(0);
let bad = new Float32Array(0);
let passes = [0, 0, 0];
let level = new Float32Array(0);

const out3 = new Float32Array(3);

function roomAt(s: SceneMsg, x: number, y: number, z: number): number {
  const { data, w, h, perFt } = s.map;
  const i = (x * perFt) | 0;
  const j = (z * perFt) | 0;
  if (x < 0 || z < 0 || i >= w || j >= h) return -1;
  const id = data[(j * w + i) * 4 + (y < s.storeys[0] ? 0 : y < s.storeys[1] ? 1 : 2)] - 1;
  if (id < 0) return -1;
  const r = s.rooms[id];
  return y > r.min[1] + r.size[1] + 0.8 ? -1 : id;
}

/** Light already known to arrive at a point in a room, on a surface facing n. */
function readBack(s: SceneMsg, id: number, x: number, y: number, z: number, nx: number, ny: number, nz: number) {
  const r = s.rooms[id];
  const [W, H, D] = s.dim;
  const c = (v: number, a: number) => Math.round(Math.min(1, Math.max(0, (v - r.min[a]) / r.size[a])) * (r.n[a] - 1));
  const base = (c(z, 2) * H + c(y, 1)) * W + r.at + c(x, 0);
  const slab = W * H * D;
  const a = (base + slab * (nx > 0 ? 0 : 1)) * 3;
  const b = (base + slab * (ny > 0 ? 2 : 3)) * 3;
  const d = (base + slab * (nz > 0 ? 4 : 5)) * 3;
  const [wx, wy, wz] = [nx * nx, ny * ny, nz * nz];
  for (let k = 0; k < 3; k++) out3[k] = mean[a + k] * wx + mean[b + k] * wy + mean[d + k] * wz;
}

const pt = new Float32Array(3);
/** A random point on a lamp */
function onLamp(l: TraceLamp) {
  if (l.strip) {
    const { x0, z0, x1, z1 } = l.strip;
    const [w, d] = [x1 - x0, z1 - z0];
    let u = rnd() * 2 * (w + d);
    if (u < w) [pt[0], pt[2]] = [x0 + u, z0];
    else if ((u -= w) < d) [pt[0], pt[2]] = [x1, z0 + u];
    else if ((u -= d) < w) [pt[0], pt[2]] = [x0 + u, z1];
    else [pt[0], pt[2]] = [x0, z0 + u - w];
  } else {
    const a = rnd() * 6.2832;
    const r = l.r * Math.sqrt(rnd());
    pt[0] = l.x + Math.cos(a) * r;
    pt[2] = l.z + Math.sin(a) * r;
  }
  pt[1] = l.y;
}

function onePass(s: SceneMsg & { bvh: Bvh }, li: LightMsg, roomId: number, pass: number) {
  const { bvh, mat, albedo, dim } = s;
  const r = s.rooms[roomId];
  const [W, H, D] = dim;
  const slab = W * H * D;
  const [sx, sy, sz] = li.sunDir;
  const sunUp = li.sun[0] + li.sun[1] + li.sun[2] > 0.01;
  const lamps = li.lamps.filter((l) => l.storey === r.storey);
  const strips = lamps.filter((l) => l.strip);
  const weights = new Float32Array(lamps.length);
  const acc = new Float64Array(18);
  const w = pass + 1;
  seed = Math.imul(pass + 1, 0x2545f491);
  const u1 = rnd();
  const u2 = rnd();
  const skyE = [0, 1, 2].map((k) => (li.zenith[k] * 0.45 + li.horizon[k] * 0.55) * Math.PI);
  const earth = [0.36, 0.31, 0.25].map((a, k) => (a * (li.sun[k] * sy + skyE[k] * 0.8)) / Math.PI);

  for (let iz = 0; iz < r.n[2]; iz++)
    for (let iy = 0; iy < r.n[1]; iy++)
      for (let ix = 0; ix < r.n[0]; ix++) {
        const cell = (iz * H + iy) * W + r.at + ix;
        const px = r.min[0] + (r.size[0] * ix) / (r.n[0] - 1);
        const py = r.min[1] + (r.size[1] * iy) / (r.n[1] - 1);
        const pz = r.min[2] + (r.size[2] * iz) / (r.n[2] - 1);
        acc.fill(0);
        let backs = 0;
        for (let k = 0; k < RAYS; k++) {
          // Every probe repeats the same random choices: whatever error is left is then the
          // same everywhere instead of showing up as blotches between neighbouring probes
          seed = Math.imul(pass * RAYS + k + 1, 0x9e3779b1);
          const dy = 1 - (2 * (k + u1)) / RAYS;
          const q = Math.sqrt(1 - dy * dy);
          const a = 6.2831853 * ((k * 0.61803399 + u2) % 1);
          const dx = Math.cos(a) * q;
          const dz = Math.sin(a) * q;
          let L0 = 0, L1 = 0, L2 = 0;
          const h = bvh.hit(px, py, pz, dx, dy, dz, 400, false);
          if (h < 0) {
            if (dy > 0) {
              const m = Math.pow(1 - dy, 3);
              L0 = li.zenith[0] + (li.horizon[0] - li.zenith[0]) * m;
              L1 = li.zenith[1] + (li.horizon[1] - li.zenith[1]) * m;
              L2 = li.zenith[2] + (li.horizon[2] - li.zenith[2]) * m;
            } else [L0, L1, L2] = earth;
          } else if (bvh.back) backs++;
          else {
            const { nx, ny, nz, t } = bvh;
            const m = mat[bvh.id[h]] * 3;
            const hx = px + dx * t + nx * 0.02;
            const hy = py + dy * t + ny * 0.02;
            const hz = pz + dz * t + nz * 0.02;
            let e0 = 0, e1 = 0, e2 = 0;
            const cs = nx * sx + ny * sy + nz * sz;
            if (sunUp && cs > 0 && bvh.hit(hx, hy, hz, sx, sy, sz, 400, true) < 0) {
              e0 = li.sun[0] * cs;
              e1 = li.sun[1] * cs;
              e2 = li.sun[2] * cs;
            }
            // One lamp per hit, picked in proportion to what it could contribute
            let total = 0;
            for (let i = 0; i < lamps.length; i++) {
              const l = lamps[i];
              const d2 = (l.x - hx) ** 2 + (l.y - hy) ** 2 + (l.z - hz) ** 2;
              total += weights[i] = l.rgb[1] / Math.max(l.strip ? 24 : 2, d2);
            }
            if (total > 0) {
              let u = rnd() * total;
              let i = 0;
              while (i < lamps.length - 1 && (u -= weights[i]) > 0) i++;
              const l = lamps[i];
              onLamp(l);
              const vx = pt[0] - hx, vy = pt[1] - hy, vz = pt[2] - hz;
              const d2 = vx * vx + vy * vy + vz * vz;
              const d = Math.sqrt(d2);
              const c = (nx * vx + ny * vy + nz * vz) / d;
              if (c > 0 && bvh.hit(hx, hy, hz, vx / d, vy / d, vz / d, d - 0.05, true) < 0) {
                const g = ((c / Math.max(l.strip ? 0.8 : 0.35, d2)) * total) / weights[i];
                e0 += l.rgb[0] * g;
                e1 += l.rgb[1] * g;
                e2 += l.rgb[2] * g;
              }
            }
            const id = roomAt(s, hx + nx * 0.12, hy + ny * 0.12, hz + nz * 0.12);
            if (id >= 0) {
              readBack(s, id, hx, hy, hz, nx, ny, nz);
              e0 += out3[0];
              e1 += out3[1];
              e2 += out3[2];
            } else {
              e0 += skyE[0] * 0.4;
              e1 += skyE[1] * 0.4;
              e2 += skyE[2] * 0.4;
            }
            L0 = (albedo[m] * e0) / Math.PI;
            L1 = (albedo[m + 1] * e1) / Math.PI;
            L2 = (albedo[m + 2] * e2) / Math.PI;
          }
          const g = (4 * Math.PI) / RAYS;
          const f = (dx > 0 ? 0 : 3) as number;
          const ax = Math.abs(dx) * g;
          acc[f] += L0 * ax;
          acc[f + 1] += L1 * ax;
          acc[f + 2] += L2 * ax;
          const fy = dy > 0 ? 6 : 9;
          const ay = Math.abs(dy) * g;
          acc[fy] += L0 * ay;
          acc[fy + 1] += L1 * ay;
          acc[fy + 2] += L2 * ay;
          const fz = dz > 0 ? 12 : 15;
          const az = Math.abs(dz) * g;
          acc[fz] += L0 * az;
          acc[fz + 1] += L1 * az;
          acc[fz + 2] += L2 * az;
        }
        // LED strips are too thin for rays to find, so ask them directly
        for (const l of strips)
          for (let k = 0; k < 8; k++) {
            seed = Math.imul(pass * 8 + k + 1, 0x7f4a7c15);
            onLamp(l);
            const vx = pt[0] - px, vy = pt[1] - py, vz = pt[2] - pz;
            const d2 = vx * vx + vy * vy + vz * vz;
            const d = Math.sqrt(d2);
            if (d < 0.02 || bvh.hit(px, py, pz, vx / d, vy / d, vz / d, d - 0.05, true) >= 0) continue;
            const g = 1 / (8 * Math.max(0.5, d2) * d);
            const put = (f: number, c: number) => {
              for (let q = 0; q < 3; q++) acc[f + q] += l.rgb[q] * g * c;
            };
            put(vx > 0 ? 0 : 3, Math.abs(vx));
            put(vy > 0 ? 6 : 9, Math.abs(vy));
            put(vz > 0 ? 12 : 15, Math.abs(vz));
          }
        for (let f = 0; f < 6; f++)
          for (let k = 0; k < 3; k++) sum[(cell + slab * f) * 3 + k] += acc[f * 3 + k] * w;
        bad[cell] += backs / RAYS;
      }
}

/** Average so far; probes buried in furniture or walls borrow from their neighbours. */
function settle(s: SceneMsg, li: LightMsg, roomId: number, pass: number) {
  const r = s.rooms[roomId];
  const [W, H, D] = s.dim;
  const slab = W * H * D;
  const total = ((pass + 1) * (pass + 2)) / 2;
  const [nx, ny, nz] = r.n;
  const at = (x: number, y: number, z: number) => (z * H + y) * W + r.at + x;
  const count = nx * ny * nz;
  const ok = new Uint8Array(count);
  const local = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  let lv = 0;
  let good = 0;
  const lamps = li.lamps.filter((l) => l.storey === r.storey && !l.strip);
  const inside = lamps.filter((l) => l.x > r.min[0] - 0.4 && l.x < r.min[0] + r.size[0] + 0.4 && l.z > r.min[2] - 0.4 && l.z < r.min[2] + r.size[2] + 0.4);

  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const c = at(x, y, z);
        if (bad[c] / (pass + 1) > 0.2) continue;
        ok[local(x, y, z)] = 1;
        good++;
        for (let f = 0; f < 6; f++) {
          for (let k = 0; k < 3; k++) mean[(c + slab * f) * 3 + k] = sum[(c + slab * f) * 3 + k] / total;
          lv += mean[(c + slab * f) * 3 + 1] / 6;
        }
        for (const l of inside) {
          const d2 =
            (l.x - r.min[0] - (r.size[0] * x) / (nx - 1)) ** 2 + (l.y - r.min[1] - (r.size[1] * y) / (ny - 1)) ** 2 + (l.z - r.min[2] - (r.size[2] * z) / (nz - 1)) ** 2;
          lv += (l.rgb[1] * 0.25) / Math.max(4, d2);
        }
      }
  level[roomId] = good ? lv / good : 0;
  for (let lap = 0; lap < 6; lap++) {
    const found: number[] = [];
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          if (ok[local(x, y, z)]) continue;
          const c = at(x, y, z);
          let n = 0;
          const v = new Float32Array(18);
          for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
            const [qx, qy, qz] = [x + dx, y + dy, z + dz];
            if (qx < 0 || qy < 0 || qz < 0 || qx >= nx || qy >= ny || qz >= nz || !ok[local(qx, qy, qz)]) continue;
            const q = at(qx, qy, qz);
            for (let f = 0; f < 6; f++) for (let k = 0; k < 3; k++) v[f * 3 + k] += mean[(q + slab * f) * 3 + k];
            n++;
          }
          if (!n) continue;
          for (let f = 0; f < 6; f++) for (let k = 0; k < 3; k++) mean[(c + slab * f) * 3 + k] = v[f * 3 + k] / n;
          found.push(local(x, y, z));
        }
    if (!found.length) break;
    found.forEach((i) => (ok[i] = 1));
  }
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
const half = (v: number) => {
  f32[0] = Math.min(v, 65000);
  const x = u32[0];
  const e = (x >>> 23) & 255;
  if (e < 103) return 0;
  if (e < 113) return ((x & 0x7fffff) | 0x800000) >> (126 - e);
  return ((e - 112) << 10) | ((x >>> 13) & 0x3ff);
};

const ctx = self as unknown as Worker;
const breathe = () => new Promise((r) => setTimeout(r, 0));
let running = false;

async function run() {
  if (running) return;
  running = true;
  while (scene && light) {
    const [s, li, mine] = [scene, light, epoch];
    // A usable first look at every storey comes before polishing the one in view
    const due = (k: number, n: number) => passes[k] < n && s.rooms.some((r) => r.storey === k);
    const next = due(focus, 2) ? focus : ([0, 1, 2].find((k) => due(k, 1)) ?? [focus, 0, 1, 2].find((k) => due(k, PASSES)));
    if (next === undefined) break;
    const pass = passes[next];
    const rooms = s.rooms.map((r, i) => [r, i] as const).filter(([r]) => r.storey === next);
    let last = performance.now();
    for (const [, id] of rooms) {
      onePass(s, li, id, pass);
      if (performance.now() - last > 40) {
        await breathe();
        last = performance.now();
        if (epoch !== mine) break;
      }
    }
    if (epoch !== mine) continue;
    rooms.forEach(([, id]) => settle(s, li, id, pass));
    passes[next]++;
    // Early passes change visibly, later ones hardly at all
    if ((next === focus ? [1, 2, 4, PASSES] : [1, PASSES]).includes(pass + 1)) {
      const n = mean.length / 3;
      const data = new Uint16Array(n * 4);
      for (let i = 0; i < n; i++) {
        data[i * 4] = half(mean[i * 3]);
        data[i * 4 + 1] = half(mean[i * 3 + 1]);
        data[i * 4 + 2] = half(mean[i * 3 + 2]);
        data[i * 4 + 3] = 15360;
      }
      const msg: VolumeMsg = { job: li.job, data, level: level.slice(), storey: next, pass: pass + 1, done: pass + 1 === PASSES };
      ctx.postMessage(msg, [data.buffer]);
    }
    await breathe();
  }
  running = false;
}

ctx.onmessage = (e: MessageEvent<SceneMsg | LightMsg | FocusMsg>) => {
  const m = e.data;
  if (m.kind === 'focus') focus = m.storey;
  else {
    epoch++;
    if (m.kind === 'scene') {
      scene = Object.assign(m, { bvh: new Bvh(m.tri) });
      light = null;
      RAYS = m.rays;
      const n = m.dim[0] * m.dim[1] * m.dim[2];
      bad = new Float32Array(n);
      sum = new Float32Array(n * 18);
      mean = new Float32Array(n * 18);
      level = new Float32Array(m.rooms.length);
    } else {
      light = m;
      focus = m.focus;
    }
    // `mean` survives a change of light: it is a better first guess than darkness
    sum.fill(0);
    bad.fill(0);
    passes = [0, 0, 0];
  }
  run();
};
