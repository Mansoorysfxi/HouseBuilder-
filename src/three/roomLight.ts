import * as THREE from 'three';
import type { BuiltHouse, IndoorRoom, Lamp } from './buildHouse3D';
import { Atmosphere } from './sky';
import type { FocusMsg, LightMsg, RoomGrid, SceneMsg, TraceLamp, VolumeMsg } from './lightWorker';
import { QUALITY } from './quality';
import { isCupboard } from '../utils/walls';

/** Rooms the shader can address, over all storeys */
const MAX_ROOMS = 40;
const MAP_PER_FT = 8;

const blank3D = () => {
  const t = new THREE.Data3DTexture(new Uint16Array([0, 0, 0, 0]), 1, 1, 1);
  t.format = THREE.RGBAFormat;
  t.type = THREE.HalfFloatType;
  t.needsUpdate = true;
  return t;
};
const blank2D = () => {
  const t = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
};

export const roomUniforms = {
  /** 1 while the camera is inside the house */
  uIndoor: { value: 0 },
  /** World position of the plan's rear-left corner */
  uPlan: { value: new THREE.Vector3() },
  /** Plan width and depth, then the heights where the 1st and 3rd floors start */
  uPlanSize: { value: new THREE.Vector4(1, 1, 1, 1) },
  uRoomVol: { value: blank3D() as THREE.Data3DTexture },
  /**
   * Which room each spot belongs to, one storey per channel, followed by three texels per room:
   * first probe + offset, 1 / extent, probe counts. A texture, because phones have no space for
   * a table this long among the shader's uniforms.
   */
  uRoomMap: { value: blank2D() as THREE.DataTexture },
  uVolSize: { value: new THREE.Vector3(1, 1, 1) },
};

export const ROOM_PARS = /* glsl */ `
uniform float uIndoor;
uniform vec3 uPlan;
uniform vec4 uPlanSize;
uniform highp sampler3D uRoomVol;
uniform highp sampler2D uRoomMap;
uniform vec3 uVolSize;

vec4 roomRow( int id, int k ) {
  int w = textureSize( uRoomMap, 0 ).x, i = id * 3 + k;
  return texelFetch( uRoomMap, ivec2( i % w, int( uPlanSize.y * ${MAP_PER_FT}. + .5 ) + i / w ), 0 );
}
int roomAt( vec3 q ) {
  if ( uIndoor < .5 || q.x < 0. || q.z < 0. || q.x > uPlanSize.x || q.z > uPlanSize.y ) return -1;
  vec4 m = texelFetch( uRoomMap, ivec2( min( q.xz, uPlanSize.xy - .001 ) * ${MAP_PER_FT}. ), 0 );
  int id = int( ( q.y < uPlanSize.z ? m.r : q.y < uPlanSize.w ? m.g : m.b ) + .5 ) - 1;
  if ( id < 0 ) return -1;
  return q.y > roomRow( id, 0 ).y + 1. / roomRow( id, 1 ).y + .8 ? -1 : id;
}
vec3 roomLight( int id, vec3 q, vec3 n ) {
  vec4 a = roomRow( id, 0 );
  vec3 t = clamp( ( q - a.xyz ) * roomRow( id, 1 ).xyz, 0., 1. ) * ( roomRow( id, 2 ).xyz - 1. ) + .5;
  t.x += a.w;
  vec3 s = 1. / vec3( uVolSize.xy, uVolSize.z * 6. );
  vec3 w = n * n;
  return w.x * textureLod( uRoomVol, vec3( t.xy, t.z + ( n.x > 0. ? 0. : uVolSize.z ) ) * s, 0. ).rgb
    + w.y * textureLod( uRoomVol, vec3( t.xy, t.z + ( n.y > 0. ? 2. : 3. ) * uVolSize.z ) * s, 0. ).rgb
    + w.z * textureLod( uRoomVol, vec3( t.xy, t.z + ( n.z > 0. ? 4. : 5. ) * uVolSize.z ) * s, 0. ).rgb;
}
`;

/** Every visible triangle of the house in plan coordinates, with its material slot. */
export function collectTriangles(house: BuiltHouse, skip: (part: string) => boolean, minArea = 0) {
  const pos: number[] = [];
  const part: number[] = [];
  const parts: string[] = [];
  const mats: THREE.MeshStandardMaterial[] = [];
  const toPlan = house.root.matrixWorld.clone().invert();
  const m = new THREE.Matrix4();
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const [e, f] = [new THREE.Vector3(), new THREE.Vector3()];
  const walk = (o: THREE.Object3D) => {
    if (o.userData.shut || o.userData.plant) return;
    const mesh = o as THREE.Mesh;
    const key = o.userData.part as string | undefined;
    if (mesh.isMesh && key && !skip(key)) {
      const id = parts.push(key) - 1;
      mats.push(mesh.material as THREE.MeshStandardMaterial);
      m.multiplyMatrices(toPlan, mesh.matrixWorld);
      const p = mesh.geometry.attributes.position;
      const idx = mesh.geometry.index;
      const n = idx ? idx.count : p.count;
      for (let i = 0; i < n; i += 3) {
        const at = (k: number) => (idx ? idx.getX(i + k) : i + k);
        a.fromBufferAttribute(p, at(0)).applyMatrix4(m);
        b.fromBufferAttribute(p, at(1)).applyMatrix4(m);
        c.fromBufferAttribute(p, at(2)).applyMatrix4(m);
        if (minArea && e.subVectors(b, a).cross(f.subVectors(c, a)).length() < minArea * 2) continue;
        pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        part.push(id);
      }
    }
    o.children.forEach(walk);
  };
  [house.ground, house.first, house.third, house.tower, house.lids].forEach(walk);
  return { pos, part, parts, mats };
}

/** Feeds the light worker and hands its results to the materials. */
export class RoomLight {
  private worker: Worker | null = null;
  private job = 0;
  private dim: [number, number, number] = [1, 1, 1];
  private rooms: IndoorRoom[] = [];
  private levels = new Map<string, number>();
  /** Storeys with a first and with a finished result for the current model and light */
  private lit = new Set<number>();
  private finished = new Set<number>();
  private focus = 0;

  constructor(private onUpdate: () => void) {}

  /** Is there light to show on the storey in view? */
  get ready() {
    return this.lit.has(this.focus);
  }

  /** ...and is it the final result? */
  get done() {
    return this.finished.has(this.focus);
  }

  private expire() {
    this.lit.clear();
    this.finished.clear();
  }

  /** The model changed: lay out the probes again and send the new geometry. */
  setHouse(house: BuiltHouse, plan: { w: number; d: number }) {
    // The doors of a built-in cupboard are lit by the room they face, not by the dark behind them
    const open = house.rooms.filter((r) => !isCupboard(r.type, r.x1 - r.x0, r.z1 - r.z0));
    const rooms = open.filter((r) => r.indoor).slice(0, MAX_ROOMS);
    this.rooms = rooms;
    this.expire();

    const inset = 0.22;
    let at = 0;
    const grids: RoomGrid[] = rooms.map((r) => {
      const lo = [r.x0, r.y0, r.z0].map((v) => v + inset);
      const size = [r.x1 - r.x0, r.y1 - r.y0, r.z1 - r.z0].map((v) => Math.max(0.2, v - 2 * inset));
      const n = size.map((v, k) => Math.max(2, Math.round(v / (k === 1 ? 1.2 : 1.45)) + 1));
      const g = { storey: r.storey, min: lo, size, n, at } as RoomGrid;
      at += n[0];
      return g;
    });
    this.dim = [Math.max(1, at), Math.max(1, ...grids.map((g) => g.n[1])), Math.max(1, ...grids.map((g) => g.n[2]))];

    // Which room each spot on each storey belongs to; walls go to the room they face
    const w = Math.ceil(plan.w * MAP_PER_FT);
    const h = Math.ceil(plan.d * MAP_PER_FT);
    const map = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const [x, z] = [(i + 0.5) / MAP_PER_FT, (j + 0.5) / MAP_PER_FT];
        for (let s = 0; s < 3; s++) {
          let best: IndoorRoom | null = null;
          let bd = 1.0;
          for (const r of open) {
            if (r.storey !== s) continue;
            const d = Math.max(r.x0 - x, x - r.x1, r.z0 - z, z - r.z1, 0);
            const small = best && d === 0 && bd === 0 && (r.x1 - r.x0) * (r.z1 - r.z0) < (best.x1 - best.x0) * (best.z1 - best.z0);
            if (d < bd || small) [best, bd] = [r, d];
          }
          map[(j * w + i) * 4 + s] = best && best.indoor ? rooms.indexOf(best) + 1 : 0;
        }
      }

    const u = roomUniforms;
    u.uPlan.value.setFromMatrixPosition(house.root.matrixWorld);
    u.uPlanSize.value.set(w / MAP_PER_FT, h / MAP_PER_FT, house.storeys[0], house.storeys[1]);
    u.uVolSize.value.set(...this.dim);
    const rows = Math.ceil((MAX_ROOMS * 3) / w);
    const table = new Float32Array(w * (h + rows) * 4);
    table.set(map);
    grids.forEach((g, i) => {
      table.set([...g.min, g.at], (w * h + i * 3) * 4);
      table.set(g.size.map((v) => 1 / v), (w * h + i * 3 + 1) * 4);
      table.set(g.n, (w * h + i * 3 + 2) * 4);
    });
    u.uRoomMap.value.dispose();
    const tex = new THREE.DataTexture(table, w, h + rows, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    u.uRoomMap.value = tex;
    // Until the first pass is in, a plain even light
    const [W, H, D] = this.dim;
    const even = new Uint16Array(W * H * D * 6 * 4).fill(THREE.DataUtils.toHalfFloat(0.9));
    this.setVolume(even);
    this.levels.clear();

    const t = collectTriangles(house, (p) => /^(glass|lamp|grass|leaf|palm|shrub|plaque|chrome|gate|frame|bar)/.test(p), 0.03);
    const albedo = new Float32Array(t.mats.length * 3);
    t.mats.forEach((mat, i) => {
      albedo[i * 3] = Math.min(0.88, mat.color.r * 0.94);
      albedo[i * 3 + 1] = Math.min(0.88, mat.color.g * 0.94);
      albedo[i * 3 + 2] = Math.min(0.88, mat.color.b * 0.94);
    });
    const msg: SceneMsg = {
      kind: 'scene',
      tri: new Float32Array(t.pos),
      mat: new Uint16Array(t.part),
      albedo,
      rooms: grids,
      dim: this.dim,
      map: { data: map, w, h, perFt: MAP_PER_FT },
      storeys: house.storeys,
      rays: QUALITY.rays,
    };
    this.post(msg, [msg.tri.buffer, msg.mat.buffer]);
  }

  setLight(a: Atmosphere, sunDir: THREE.Vector3, lamps: Lamp[], storey: number) {
    const v = (c: THREE.Color, k = 1): [number, number, number] => [c.r * k, c.g * k, c.b * k];
    this.job++;
    const msg: LightMsg = {
      kind: 'light',
      job: this.job,
      sunDir: [sunDir.x, sunDir.y, sunDir.z],
      sun: v(a.sunColor, a.sunIntensity),
      zenith: v(a.sky.zenith),
      horizon: v(a.sky.horizon),
      lamps: lamps.flatMap((l): TraceLamp[] => {
        const base = { storey: l.storey, x: l.x, z: l.z, r: 0.5 };
        const panel = { ...base, y: l.y, rgb: v(l.color, l.cd) };
        return l.strip ? [panel, { ...base, y: l.strip.y, rgb: v(l.color, l.strip.cd), strip: l.strip }] : [panel];
      }),
      focus: storey,
    };
    this.expire();
    this.focus = storey;
    this.post(msg);
  }

  /** Solve this storey first. */
  setFocus(storey: number) {
    this.focus = storey;
    const msg: FocusMsg = { kind: 'focus', storey };
    this.worker?.postMessage(msg);
  }

  /** Average light in a room, or null when it is not known yet. */
  level(id: string): number | null {
    return this.levels.get(id) ?? null;
  }

  private post(msg: SceneMsg | LightMsg, transfer: Transferable[] = []) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./lightWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<VolumeMsg>) => {
        if (e.data.job !== this.job) return;
        this.setVolume(e.data.data);
        this.rooms.forEach((r, i) => e.data.level[i] > 0 && this.levels.set(r.key, e.data.level[i]));
        this.lit.add(e.data.storey);
        if (e.data.done) this.finished.add(e.data.storey);
        if (e.data.storey === this.focus) this.onUpdate();
      };
      this.worker.onerror = (e) => console.error('Room light worker:', e.message);
    }
    this.worker.postMessage(msg, transfer);
  }

  private setVolume(data: Uint16Array) {
    const [W, H, D] = this.dim;
    if (data.length !== W * H * D * 24) return;
    const t = new THREE.Data3DTexture(data, W, H, D * 6);
    t.format = THREE.RGBAFormat;
    t.type = THREE.HalfFloatType;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    roomUniforms.uRoomVol.value.dispose();
    roomUniforms.uRoomVol.value = t;
  }

  dispose() {
    this.worker?.terminate();
    roomUniforms.uIndoor.value = 0;
    roomUniforms.uRoomVol.value.dispose();
    roomUniforms.uRoomVol.value = blank3D();
    roomUniforms.uRoomMap.value.dispose();
    roomUniforms.uRoomMap.value = blank2D();
  }
}
