import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FloorId, HouseDesign, TimeOfDay } from '../types/house';
import { BuiltHouse, IndoorRoom, Lamp, buildHouse3D } from './buildHouse3D';
import { Interior } from './interior';
import { MaterialBank } from './materials';
import { Mirrors } from './mirrors';
import { Pipeline } from './pipeline';
import { Plants } from './plants';
import { QUALITY, drawing } from './quality';
import { RoomLight, roomUniforms } from './roomLight';
import { ATMOSPHERES, SkyDome } from './sky';
import { SKY_CASTER_LAYER, SkyVisibility, skyUniforms } from './skyLight';
import { TextureLab } from './textureLab';
import { Walker, Whereabouts } from './walk';
import { Place, canVisit } from '../utils/rooms';

export type CameraId = 'street' | 'corner' | 'entrance' | 'terrace' | 'aerial' | 'rear' | 'dollhouse';
export type Cutaway = 'full' | 'third' | 'first' | 'ground';

type Focus = 'house' | 'front' | 'porch' | 'terrace';

interface View {
  label: string;
  focus: Focus;
  /** Degrees round from straight in front; negative is the open-plot side */
  az: number;
  /** Eye height in feet: the camera stays level so walls stay upright. Otherwise give `el`. */
  eye?: number;
  el?: number;
  fov: number;
}

/** Cameras are described by what they frame; distance and lens shift are solved for the window. */
export const VIEWS: Record<CameraId, View> = {
  corner: { label: 'Corner', focus: 'house', az: -34, eye: 6.4, fov: 34 },
  street: { label: 'Street', focus: 'front', az: 3, eye: 6, fov: 30 },
  entrance: { label: 'Entrance', focus: 'porch', az: 9, eye: 5.6, fov: 44 },
  terrace: { label: 'Terrace', focus: 'terrace', az: -24, eye: 19.4, fov: 38 },
  aerial: { label: 'Aerial', focus: 'house', az: -36, el: 34, fov: 28 },
  rear: { label: 'Rear', focus: 'house', az: -142, el: 22, fov: 30 },
  dollhouse: { label: 'Inside', focus: 'house', az: -22, el: 60, fov: 26 },
};

interface Pose {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  /** Lens shift in clip space */
  sx: number;
  sy: number;
  fov: number;
}

/** Degrees; lights the front fully and rakes across the open side, which gives the massing its depth */
export const DEFAULT_AZIMUTH = -18;

/** Frames averaged once the camera rests; after this the renderer goes idle. */
const SETTLE_FRAMES = QUALITY.frames;
const OPEN_FLOOR_LIGHT = new THREE.Color('#ffd9a6');
/** Milliseconds of stillness before refinement starts */
const SETTLE_DELAY = 140;

const halton = (i: number, b: number) => {
  let f = 1;
  let r = 0;
  for (let k = i; k > 0; k = Math.floor(k / b)) {
    f /= b;
    r += f * (k % b);
  }
  return r;
};

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Which facade fields change shape; everything else is just a repaint. */
function shapeKey(d: HouseDesign): string {
  const {
    primaryWallColor: _a,
    secondaryWallColor: _b,
    trimColor: _c,
    accentColor: _d,
    accentMaterial: _e,
    porchGateColor: _f,
    porchGateAccentColor: _g,
    porchGateOpen: _h,
    stairsGateOpen: _i,
    terraceBarColor: _j,
    terraceCeilingFinish: _k,
    windowFrameColor: _l,
    glassTint: _m,
    styleName: _n,
    ...shape
  } = d.facade;
  const { updatedAt: _o, ...meta } = d.meta;
  return JSON.stringify([shape, meta, d.floors]);
}

export interface Pick {
  /** Material slot of the surface */
  part: string;
  floor: 'ground' | 'first' | 'third' | 'tower' | 'roof';
  /** Where on the plan, in feet from the rear-left corner */
  x: number;
  y: number;
}

export type { Whereabouts };
export const STOREYS: FloorId[] = ['ground', 'first', 'third'];

export interface EngineEvents {
  /** Fires with every step or turn while walking through the house */
  onWhere?: (w: Whereabouts) => void;
  /** The visitor has looked round or walked by themselves */
  onWalk?: () => void;
  onPick?: (pick: Pick) => void;
  /** 0..1 progress of the refinement; 1 when settled */
  onProgress?: (p: number) => void;
  onUserMove?: () => void;
  /** True while shaders for the current lighting are still being prepared */
  onPreparing?: (busy: boolean) => void;
  /** The device could not run a shader, or took the graphics away; nothing more will be drawn */
  onTrouble?: (cause: 'lost' | 'shader') => void;
}

export class HouseEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(36, 1, 0.4, 900);
  private controls: OrbitControls;
  private pipeline: Pipeline;
  private mirrors: Mirrors;
  private lab: TextureLab;
  private bank: MaterialBank;
  private plants = new Plants();
  private sky = new SkyDome();
  private skyVis: SkyVisibility;
  private pmrem: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;
  private sun = new THREE.DirectionalLight(0xffffff, 1);
  private sunDir = new THREE.Vector3(0, 1, 0);

  private house: BuiltHouse | null = null;
  private design: HouseDesign | null = null;
  private key = '';
  private time: TimeOfDay = 'day';
  private azimuth = DEFAULT_AZIMUTH;
  private cutaway: Cutaway = 'full';

  private frame = 0;
  private lastMove = 0;
  private raf = 0;
  private dead = false;
  private paused = false;
  private busy = false;
  private shift = { x: 0, y: 0 };
  /** The preset being shown, until the user moves the camera */
  private view: CameraId | null = 'corner';
  private insets = { left: 0, right: 0, top: 16, bottom: 64 };
  private gate = { car: 0, carTo: 0, stairs: 0, stairsTo: 0 };
  private flight: {
    t0: number;
    ms: number;
    from: Pose;
    to: Pose;
  } | null = null;
  private dirtyShape = false;
  private dirtyScene = true;
  private texturesReady = false;
  private dirtyLight = true;
  /** Which light set-ups (all lamps off, all on, only those in the rooms) have compiled shaders */
  private compiled = { off: false, on: false, in: false };
  private compiling = false;
  private observer: ResizeObserver;

  /** Walking through the house rather than looking at it from outside */
  private indoors = false;
  private walker: Walker;
  private interior: Interior | null = null;
  private roomLight = new RoomLight(() => {
    this.metered = false;
    if (this.indoors) this.touch();
  });
  private roomLightStale = true;
  private roomLampsOn = true;
  private lampRoom = '';
  private exposure = 1;
  private metered = false;
  private veil: HTMLDivElement;

  constructor(private container: HTMLElement, private events: EngineEvents = {}) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onLost);
    this.renderer.debug.onShaderError = (gl, program, vs, fs) => {
      if (gl.isContextLost() || this.dead) return;
      console.error('Shader:', gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs));
      this.fail('shader');
    };

    this.pipeline = new Pipeline(this.renderer);
    this.mirrors = new Mirrors(this.renderer);
    this.lab = new TextureLab(this.renderer);
    this.bank = new MaterialBank(this.lab);
    this.skyVis = new SkyVisibility(this.renderer);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    this.scene.add(this.sky.mesh);
    this.scene.fog = new THREE.FogExp2(0xffffff, 0.001);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(QUALITY.sunMap, QUALITY.sunMap);
    const sc = this.sun.shadow.camera;
    sc.near = 10;
    sc.far = 260;
    sc.left = -48;
    sc.right = 48;
    sc.top = 46;
    sc.bottom = -46;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 1.6;
    this.scene.add(this.sun, this.sun.target);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 220;
    this.controls.maxPolarAngle = Math.PI * 0.52;
    this.controls.zoomToCursor = true;
    this.controls.addEventListener('start', () => {
      this.flight = null;
      this.view = null;
      this.events.onUserMove?.();
    });
    this.controls.addEventListener('change', () => this.touch());

    this.applyPose(this.solve('corner'));
    this.bindPicking();
    this.walker = new Walker(
      this.renderer.domElement,
      container,
      () => this.house && this.interior && { interior: this.interior, floorY: this.house.floorY, origin: this.house.root.position },
      this.camera,
      () => this.events.onWalk?.()
    );
    this.veil = document.createElement('div');
    this.veil.className = 'walk-veil';
    container.appendChild(this.veil);

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    this.events.onPreparing?.(true);
    this.lab.warm().then(() => (this.texturesReady = true));
    this.raf = requestAnimationFrame(this.tick);
  }

  private onLost = (e: Event) => {
    e.preventDefault();
    this.fail('lost');
  };

  private fail(cause: 'lost' | 'shader') {
    if (this.dead || this.troubled) return;
    this.troubled = true;
    cancelAnimationFrame(this.raf);
    this.events.onTrouble?.(cause);
  }
  private troubled = false;

  // ------------------------------------------------------------------ state

  setDesign(design: HouseDesign) {
    this.design = design;
    this.bank.applyFacade(design.facade, this.lit(), this.lit() || (this.indoors && this.roomLampsOn));
    this.gate.carTo = design.facade.porchGateOpen ? 1 : 0;
    this.gate.stairsTo = design.facade.stairsGateOpen ? 1 : 0;
    const key = shapeKey(design);
    if (key !== this.key) {
      this.key = key;
      this.dirtyShape = true;
    }
    this.touch();
  }

  setTime(time: TimeOfDay, azimuth: number) {
    const relight = time !== this.time;
    this.time = time;
    this.azimuth = azimuth;
    if (relight) this.paintLamps();
    this.dirtyLight = true;
    this.touch();
  }

  private paintLamps() {
    if (this.design) this.bank.applyFacade(this.design.facade, this.lit(), this.lit() || (this.indoors && this.roomLampsOn));
  }

  // ------------------------------------------------------------------ indoors

  /**
   * Go to a room's viewpoint: on foot when it is on the same storey, with a short fade otherwise.
   * `null` steps back outside.
   */
  visit(to: Place | null) {
    if (!to) {
      if (!this.indoors) return;
      this.cut(() => {
        this.setIndoors(false);
        this.fly(this.cutaway === 'full' ? 'corner' : 'dollhouse', true);
      });
      return;
    }
    this.controls.enabled = false;
    this.flight = null;
    this.view = null;
    this.pending = to;
    if (this.house && !this.dirtyShape) this.goPending();
  }
  private pending: Place | null = null;

  private goPending() {
    const to = this.pending;
    const h = this.house;
    if (!to || !h) return;
    this.pending = null;
    const storey = STOREYS.indexOf(to.floor) as 0 | 1 | 2;
    if (!this.interior) this.survey();
    const list = h.rooms.filter((r) => r.storey === storey);
    const room = list.find((r) => r.id === to.room) ?? list.filter((r) => canVisit(r.type, r.x1 - r.x0, r.z1 - r.z0)).sort((a, b) => (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0))[0];
    const v = room && this.interior!.viewpoint(room);
    if (!v) return;
    if (this.indoors && this.walker.storey === storey && this.walker.walkTo([v.x, v.z], v.yaw, v.pitch)) {
      this.touch();
      return;
    }
    this.roomLight.setFocus(storey);
    this.cut(() => {
      this.walker.place(storey, v.x, v.z, v.yaw, v.pitch);
      this.setIndoors(true);
    });
  }

  /** Run a jump behind a quick fade. */
  private cut(go: () => void) {
    this.veil.style.opacity = '1';
    window.clearTimeout(this.cutTimer);
    this.cutTimer = window.setTimeout(() => {
      if (this.dead) return;
      go();
      this.touch();
      this.unveil = true;
      this.cutAt = performance.now();
      this.events.onPreparing?.(this.indoors && !this.roomLight.ready);
    }, 240);
  }
  private cutTimer = 0;
  private cutAt = 0;
  private unveil = false;

  private setIndoors(on: boolean) {
    this.controls.enabled = !on;
    this.walker.setActive(on);
    roomUniforms.uIndoor.value = on ? 1 : 0;
    if (on === this.indoors) return;
    drawing(true);
    this.indoors = on;
    if (on) {
      this.shift.x = 0;
      this.shift.y = 0;
      this.metered = false;
    }
    this.lampRoom = '';
    this.applyCutaway();
    this.paintLamps();
    this.dirtyScene = true;
    this.dirtyLight = true;
  }

  /** Lamps in the rooms; off shows what the windows alone give. */
  setRoomLamps(on: boolean) {
    if (on === this.roomLampsOn) return;
    this.roomLampsOn = on;
    this.roomLightStale = true;
    this.lampRoom = '';
    this.paintLamps();
    this.touch();
  }

  /** Read the walkable space and the light probes off the model as built. */
  private survey() {
    if (!this.house || !this.design) return;
    const plan = { w: this.design.meta.plotWidthFt, d: this.design.meta.plotDepthFt };
    this.house.root.updateMatrixWorld(true);
    const w = Math.max(1, this.container.clientWidth);
    this.interior = new Interior(this.house, plan, w / Math.max(1, this.container.clientHeight));
    this.roomLight.setHouse(this.house, plan);
    this.roomLightStale = true;
  }

  private solveRoomLight() {
    if (!this.house) return;
    this.roomLightStale = false;
    this.roomLight.setLight(ATMOSPHERES[this.time], this.sunDir, this.roomLampsOn ? this.house.roomLamps : [], this.walker.storey);
  }

  private where(): Whereabouts {
    const w = this.walker;
    return {
      storey: w.storey,
      x: w.x,
      z: w.z,
      yaw: w.yaw,
      half: Math.atan(Math.tan(THREE.MathUtils.degToRad(w.fov / 2)) * this.camera.aspect),
      room: this.interior?.roomAt(w.storey, w.x, w.z) ?? null,
      guided: w.guided,
    };
  }

  /** Move the shadow-casting lamps to the rooms around the camera, or to the front of the house. */
  private assignLamps(room: IndoorRoom | null) {
    const h = this.house;
    if (!h) return;
    let use: Lamp[];
    if (this.indoors) {
      const w = this.walker;
      const near = (l: Lamp) => Math.hypot(l.x - w.x, l.z - w.z) + (room && l.x > room.x0 && l.x < room.x1 && l.z > room.z0 && l.z < room.z1 ? -100 : 0);
      use = this.roomLampsOn ? h.roomLamps.filter((l) => l.storey === w.storey).sort((a, b) => near(a) - near(b)) : [];
    } else {
      use = h.streetLamps.filter((l) => l.of.visible);
      if (this.cutaway !== 'full') {
        // A floor with its ceiling off gets a lamp above it that reaches into every room
        const top = this.cutaway === 'ground' ? h.storeys[0] : this.cutaway === 'first' ? h.storeys[1] : h.storeys[1] + 11;
        use.sort((a, b) => b.y - a.y);
        use.unshift({ storey: 0, x: 11, y: top + 8, z: 15.5, cd: 480, reach: 46, color: OPEN_FLOOR_LIGHT });
      }
    }
    h.pool.forEach((l, i) => {
      const s = use[i];
      l.intensity = s ? s.cd : 0;
      if (!s) return;
      l.position.set(s.x, s.y, s.z);
      l.color.copy(s.color);
      l.distance = s.reach;
      l.shadow.camera.far = s.reach;
      l.userData.base = l.position.clone();
      l.shadow.needsUpdate = true;
    });
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Expose for the room the way an eye adapts, from how much light the solver found in it. */
  private meter(room: IndoorRoom | null) {
    const outside = ATMOSPHERES[this.time].exposure;
    // Under the porch or terrace roof, open up a little for the shade
    if (!room?.indoor) return room ? outside * (this.time === 'night' ? 1 : 2.2) : outside;
    const lv = this.roomLight.level(room.key);
    return lv === null ? 1.1 : Math.min(5.5, Math.max(0.55, 2.5 / (lv + 0.35)));
  }

  /** Stop drawing while the view is hidden; edits are picked up on return. */
  setPaused(p: boolean) {
    if (p === this.paused) return;
    this.paused = p;
    if (!p) this.resize();
  }

  setCutaway(c: Cutaway) {
    if (c === this.cutaway) return;
    this.cutaway = c;
    this.applyCutaway();
    this.dirtyScene = true;
    if (this.view && !this.flight) this.fly(this.view);
    this.touch();
  }

  fly(id: CameraId, instant = false) {
    if (this.indoors) return;
    this.view = id;
    // Hidden views have no size to frame for; resize() applies the preset when they come back
    if (!this.container.clientWidth || !this.container.clientHeight) {
      this.flight = null;
      return;
    }
    const to = this.solve(id);
    if (instant) {
      this.flight = null;
      this.applyPose(to);
    } else
      this.flight = {
        t0: performance.now(),
        ms: 1400,
        from: {
          pos: this.camera.position.clone(),
          target: this.controls.target.clone(),
          sx: this.shift.x,
          sy: this.shift.y,
          fov: this.camera.fov,
        },
        to,
      };
    this.touch();
  }

  /** Pixels covered by interface along each edge; presets frame the house in what is left. */
  setInsets(i: { left?: number; right?: number; top?: number; bottom?: number }) {
    Object.assign(this.insets, i);
    this.reframe();
    this.touch();
  }

  private lit() {
    return this.time !== 'day' && !!this.design?.facade.lighting.enabled;
  }

  private applyPose(p: Pose) {
    this.camera.position.copy(p.pos);
    this.controls.target.copy(p.target);
    this.shift.x = p.sx;
    this.shift.y = p.sy;
    this.camera.fov = p.fov;
    this.controls.update();
  }

  private focusBox(f: Focus): THREE.Box3 {
    const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
      new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    const all = box(-11, 0, -17, 11, 37, 18);
    const h = this.house;
    if (h) {
      h.root.updateMatrixWorld(true);
      const b = new THREE.Box3();
      const one = new THREE.Box3();
      for (const g of [h.ground, h.first, h.third, h.tower, h.lids])
        if (g.visible)
          g.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || m.userData.plant) return;
            m.geometry.boundingBox ?? m.geometry.computeBoundingBox();
            b.union(one.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld));
          });
      if (!b.isEmpty()) all.copy(b);
    }
    all.min.y = Math.max(0, all.min.y);
    if (f === 'house') return all;
    if (f === 'front') return box(all.min.x, 0, 17, all.max.x, all.max.y, 18.6);
    if (f === 'porch') return box(-11.4, 0, 16, 11, 12.6, 18.6);
    return box(-11.6, 11.4, 8, 3.6, 24.6, 17.4);
  }

  /** Find the distance and lens shift that frame a preset in the visible part of the window. */
  private solve(id: CameraId): Pose {
    const v = VIEWS[id];
    const box = this.focusBox(v.focus);
    const c = box.getCenter(new THREE.Vector3());
    const az = THREE.MathUtils.degToRad(v.az);
    const el = THREE.MathUtils.degToRad(v.el ?? 0);
    const away = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const fwd = away.clone().negate();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd);
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const { left, right: rt, top, bottom } = this.insets;
    const tv = Math.tan(THREE.MathUtils.degToRad(v.fov / 2));
    const th = (tv * w) / h;
    const tight = v.focus === 'house' ? 0.88 : 0.95;
    const fitW = Math.max(0.2, (w - left - rt) / w) * tight;
    const fitH = Math.max(0.2, (h - top - bottom) / h) * tight;

    const pos = new THREE.Vector3();
    const q = new THREE.Vector3();
    const span = (d: number) => {
      pos.copy(c).addScaledVector(away, d);
      if (v.eye !== undefined) pos.y = v.eye;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, near = Infinity;
      for (let i = 0; i < 8; i++) {
        q.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(pos);
        const z = q.dot(fwd);
        near = Math.min(near, z);
        const x = q.dot(right) / z / th;
        const y = q.dot(up) / z / tv;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      return { x0, x1, y0, y1, ok: near > 3 && (x1 - x0) / 2 <= fitW && (y1 - y0) / 2 <= fitH };
    };
    let lo = 4;
    let hi = 215;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (span(mid).ok) hi = mid;
      else lo = mid;
    }
    const s = span(hi);
    return {
      pos: pos.clone(),
      target: pos.clone().addScaledVector(fwd, v.focus === 'porch' ? hi + 5 : hi),
      sx: (left - rt) / w - (s.x0 + s.x1) / 2,
      sy: (bottom - top) / h - (s.y0 + s.y1) / 2,
      fov: v.fov,
    };
  }

  private applyCutaway() {
    const h = this.house;
    if (!h) return;
    const c = this.indoors ? 'full' : this.cutaway;
    h.lids.visible = c === 'full';
    h.third.visible = c === 'full' || c === 'third';
    h.tower.visible = c === 'full' || c === 'third';
    h.first.visible = c !== 'ground';
    // Doors stand open for whoever is inside and look shut from the street
    h.doors.shut.forEach((g) => (g.visible = !this.indoors));
    h.doors.open.forEach((g) => (g.visible = this.indoors));
    this.assignLamps(null);
  }

  private rebuild() {
    if (!this.design) return;
    const isFirst = !this.house;
    const w = this.walker;
    const was = this.indoors && this.interior ? { room: this.interior.roomAt(w.storey, w.x, w.z), clear: this.interior.clear(w.storey, w.x, w.z) } : null;
    if (this.house) {
      this.scene.remove(this.house.root);
      this.house.dispose();
    }
    this.house = buildHouse3D(this.design, this.bank, this.plants);
    this.scene.add(this.house.root);
    this.applyCutaway();
    if (isFirst) {
      this.gate.car = this.gate.carTo;
      this.gate.stairs = this.gate.stairsTo;
    }
    this.reframe();
    this.interior = null;
    this.lampRoom = '';
    if (this.indoors) {
      this.survey();
      if (was) this.stayIn(was.room, was.clear);
    }
    this.dirtyScene = true;
    this.dirtyLight = true;
  }

  /** Keep the visitor in the room being edited when its walls or furniture move past them. */
  private stayIn(room: IndoorRoom | null, wasClear: boolean) {
    const i = this.interior;
    const w = this.walker;
    if (!i || !this.house) return;
    const here = i.roomAt(w.storey, w.x, w.z);
    if (here?.key === room?.key && (!wasClear || i.clear(w.storey, w.x, w.z))) return;
    // A room that was deleted leaves its visitor in whichever one they now find themselves nearest to
    const to = this.house.rooms.find((r) => r.key === room?.key) ?? here;
    const v = to && i.viewpoint(to);
    if (v) w.place(w.storey, v.x, v.z, v.yaw, v.pitch);
  }

  /** Anything visible changed: restart the average. */
  private touch() {
    this.frame = 0;
    this.lastMove = performance.now();
  }

  // ------------------------------------------------------------------ light

  private relight() {
    const a = ATMOSPHERES[this.time];
    const phi = THREE.MathUtils.degToRad(90 - a.sunElevation);
    const theta = THREE.MathUtils.degToRad(this.azimuth);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    this.sun.color.copy(a.sunColor);
    this.sun.intensity = a.sunIntensity;
    this.placeSun(this.sunDir);
    this.sky.set(a, this.sunDir);
    (this.scene.fog as THREE.FogExp2).color.copy(a.fog);
    (this.scene.fog as THREE.FogExp2).density = a.fogDensity;
    skyUniforms.uBounce.value.copy(a.bounce);
    skyUniforms.uSunDir.value.copy(this.sunDir);
    skyUniforms.uSunCol.value.copy(a.sunColor).multiplyScalar(a.sunIntensity / Math.PI);

    this.lampsFor(this.slot());
    this.roomLightStale = true;
    this.captureEnvironment();
    this.renderer.shadowMap.needsUpdate = true;
  }

  private placeSun(dir: THREE.Vector3) {
    this.sun.position.copy(dir).multiplyScalar(130);
    this.sun.position.y += 12;
    this.sun.target.position.set(0, 12, 2);
    this.sun.target.updateMatrixWorld();
  }

  /**
   * Reflections and sky light come from the real surroundings: the street, the houses
   * opposite and the sky are captured from in front of the facade with the house hidden.
   */
  private captureEnvironment() {
    const h = this.house;
    // Hide meshes rather than groups: the lamps stay in the scene, so no shader is rebuilt
    const parts: THREE.Mesh[] = [];
    for (const g of h ? [h.ground, h.first, h.third, h.tower, h.lids] : [])
      g.traverse((o) => (o as THREE.Mesh).isMesh && parts.push(o as THREE.Mesh));
    const old = this.env;

    const capture = () =>
      this.pmrem.fromScene(this.scene, 0, 0.5, 900, { size: 256, position: new THREE.Vector3(0, 13, 21) });

    this.sky.showDisc(false);
    if (h) h.across.visible = true;
    parts.forEach((m) => (m.visible = false));
    const siteSeen = h?.site.visible ?? true;
    // First pass: sky only, so the second pass has something to light the street with
    if (h) h.site.visible = false;
    this.scene.environment = null;
    const skyOnly = capture();
    if (h) {
      h.site.visible = siteSeen;
      this.scene.environment = skyOnly.texture;
      this.renderer.shadowMap.needsUpdate = true;
      this.env = capture();
      skyOnly.dispose();
    } else this.env = skyOnly;
    this.scene.environment = this.env.texture;
    parts.forEach((m) => (m.visible = true));
    this.sky.showDisc(true);
    old?.dispose();
  }

  // ------------------------------------------------------------------ loop

  private resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY.pixels));
    this.renderer.setSize(w, h);
    this.fit(this.pace.now);
    this.camera.aspect = w / h;
    this.reframe();
    this.touch();
  }

  /** Draw at a share of the canvas resolution; the last pass scales it back up. */
  private fit(share: number) {
    this.pace.now = share;
    const c = this.renderer.domElement;
    this.pipeline.setSize(c.width * share, c.height * share);
  }
  /** Share of the resolution drawn now and while moving, and how the last moving frames went */
  private pace = { now: 1, moving: 1, last: 0, n: 0, sum: 0 };

  /** On a phone, trade resolution for smoothness until a moving picture keeps up with the finger. */
  private keepPace(now: number, still: boolean) {
    const p = this.pace;
    if (still) p.last = 0;
    else {
      const dt = now - p.last;
      if (p.last && dt < 500) {
        p.sum += dt;
        if (++p.n === 12) {
          if (p.sum / p.n > 38 && p.moving > 0.5) p.moving = Math.max(0.5, p.moving * 0.82);
          p.n = p.sum = 0;
        }
      }
      p.last = now;
    }
    const want = still ? 1 : p.moving;
    if (want === p.now) return;
    this.fit(want);
    this.frame = 0;
  }

  /** Fit the current preset to the window again, also while the camera is on its way there. */
  private reframe() {
    if (this.indoors || !this.view || !this.container.clientWidth || !this.container.clientHeight) return;
    const pose = this.solve(this.view);
    if (this.flight) this.flight.to = pose;
    else this.applyPose(pose);
  }

  /** Projection with lens shift and a sub-pixel offset for anti-aliasing. */
  private project(jx: number, jy: number) {
    const cam = this.camera;
    cam.updateProjectionMatrix();
    const { w, h } = this.pipeline.size;
    cam.projectionMatrix.elements[8] += -this.shift.x + (jx * 2) / w;
    cam.projectionMatrix.elements[9] += -this.shift.y + (jy * 2) / h;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  private animate(now: number): boolean {
    let moving = false;
    if (this.flight) {
      const f = this.flight;
      const t = Math.min(1, (now - f.t0) / f.ms);
      const k = ease(t);
      this.camera.position.lerpVectors(f.from.pos, f.to.pos, k);
      this.controls.target.lerpVectors(f.from.target, f.to.target, k);
      this.shift.x = THREE.MathUtils.lerp(f.from.sx, f.to.sx, k);
      this.shift.y = THREE.MathUtils.lerp(f.from.sy, f.to.sy, k);
      this.camera.fov = THREE.MathUtils.lerp(f.from.fov, f.to.fov, k);
      if (t >= 1) this.flight = null;
      moving = true;
    }
    const g = this.gate;
    if (Math.abs(g.car - g.carTo) > 0.001 || Math.abs(g.stairs - g.stairsTo) > 0.001) {
      g.car += (g.carTo - g.car) * 0.09;
      g.stairs += (g.stairsTo - g.stairs) * 0.09;
      if (Math.abs(g.car - g.carTo) <= 0.001 && Math.abs(g.stairs - g.stairsTo) <= 0.001) {
        g.car = g.carTo;
        g.stairs = g.stairsTo;
        this.dirtyScene = true;
      }
      this.renderer.shadowMap.needsUpdate = true;
      moving = true;
    }
    const gates = this.house?.gates;
    if (gates) {
      gates.carLeft.rotation.y = g.car * 1.48;
      gates.carRight.rotation.y = -g.car * 1.48;
      if (gates.stairs) gates.stairs.rotation.y = -g.stairs * 1.48;
    }
    return moving;
  }

  private tick = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.tick);
    if (this.paused || this.busy || !this.texturesReady) return;
    if (this.dirtyShape) {
      this.dirtyShape = false;
      this.rebuild();
    }
    if (!this.house) return;
    if (this.pending) this.goPending();
    const slot = this.slot();
    if (!this.compiled[slot]) {
      this.prepare(slot);
      return;
    }

    if (this.animate(now)) this.touch();
    if (this.indoors) {
      if (this.walker.update(now)) this.touch();
      this.walker.pose();
    } else {
      this.controls.update();
      if (this.camera.position.y < 1.6) this.camera.position.y = 1.6;
    }

    if (this.dirtyScene) {
      this.dirtyScene = false;
      this.scene.updateMatrixWorld(true);
      this.skyVis.refreshAll(this.scene);
      this.lampShadows();
      this.touch();
    }
    if (this.dirtyLight) {
      this.dirtyLight = false;
      this.relight();
      this.touch();
    }
    if (this.indoors) {
      if (this.roomLightStale) this.solveRoomLight();
      if (this.settling) {
        // The eye keeps adapting for a moment after a step into a brighter or darker room
        this.settling = false;
        this.touch();
      }
      if (this.frame === 0) {
        const w = this.where();
        this.events.onWhere?.(w);
        const key = `${w.storey}${w.room?.key}`;
        if (key !== this.lampRoom) {
          this.lampRoom = key;
          this.assignLamps(w.room);
        }
        const want = this.meter(w.room);
        this.exposure = this.metered ? this.exposure + (want - this.exposure) * 0.14 : want;
        this.metered = this.metered || this.roomLight.ready;
        if (Math.abs(want - this.exposure) > want * 0.02) this.settling = true;
      }
    } else this.exposure = ATMOSPHERES[this.time].exposure;

    this.house.across.visible = this.camera.position.z < 42;
    const still = now - this.lastMove > SETTLE_DELAY;
    if (this.frame >= SETTLE_FRAMES && this.pace.now === 1) return;
    if (!still && this.frame > 0) return;
    if (QUALITY.thrifty) this.keepPace(now, still);
    this.step(this.frame);
    this.pipeline.present(this.exposure, ATMOSPHERES[this.time].bloom, null, this.indoors);
    this.frame++;
    // Going in for the first time: wait a moment for the rooms to be lit
    if (this.unveil && (!this.indoors || this.roomLight.ready || now - this.cutAt > (QUALITY.thrifty ? 3500 : 6000))) {
      this.unveil = false;
      this.events.onPreparing?.(false);
      this.veil.style.opacity = '0';
    }
    this.events.onProgress?.(this.frame / SETTLE_FRAMES);
    if (this.frame !== SETTLE_FRAMES) return;
    drawing(false);
    // Idle now: get the other light set-ups ready so switching to or from night is immediate
    this.prepareRest();
    // ...and the rooms, so that stepping inside is too
    if (!this.interior) window.setTimeout(() => !this.dead && !this.interior && !this.dirtyShape && this.frame >= SETTLE_FRAMES && (this.survey(), this.solveRoomLight()), 400);
  };
  private settling = false;

  /** Phones leave the lamps outside dark for whoever is indoors, which needs shaders of its own. */
  private shaderSet(s: 'off' | 'on' | 'in') {
    return s === 'in' && !QUALITY.thrifty ? 'on' : s;
  }

  private slot() {
    return this.shaderSet(this.indoors ? 'in' : this.lit() ? 'on' : 'off');
  }

  private async prepareRest() {
    for (const s of [this.shaderSet('in'), 'off', 'on'] as const) if (!this.compiled[s] && !this.dead && !this.troubled) await this.prepare(s, true);
    if (this.frame >= SETTLE_FRAMES) drawing(false);
  }

  private lampsFor(slot: 'off' | 'on' | 'in') {
    const pool: THREE.Light[] = this.house?.pool ?? [];
    this.house?.lights.forEach((l) => (l.visible = slot === 'on' || (slot === 'in' && pool.includes(l))));
  }

  private async prepare(slot: 'off' | 'on' | 'in', quietly = false) {
    if (this.compiling || this.compiled[slot] || !this.house) return;
    this.compiling = true;
    if (!quietly) this.events.onPreparing?.(true);
    drawing(true);
    const lights = this.house.lights;
    if (!this.scene.environment) {
      // Materials compile differently with and without an environment, so make sure there is one
      this.sky.set(ATMOSPHERES[this.time], this.sunDir);
      this.house.root.visible = false;
      this.env = this.pmrem.fromScene(this.scene, 0, 0.5, 900, { size: 256 });
      this.scene.environment = this.env.texture;
      this.house.root.visible = true;
    }
    const was = lights.map((l) => l.visible);
    this.lampsFor(slot);
    const done = this.pipeline.compile(this.scene, this.camera);
    lights.forEach((l, i) => (l.visible = was[i]));
    await done;
    this.compiling = false;
    this.compiled[slot] = true;
    if (this.dead) return;
    this.events.onPreparing?.(false);
  }

  /** One sample of the final image; samples differ in pixel offset, sun position and sky directions. */
  private step(i: number) {
    if (i === 0) {
      this.project(0, 0);
      this.placeSun(this.sunDir);
      if (this.refined) {
        this.renderer.shadowMap.needsUpdate = true;
        this.refined = false;
      }
    } else {
      this.project(halton(i, 2) - 0.5, halton(i, 3) - 0.5);
      const a = ATMOSPHERES[this.time];
      const r = Math.tan(THREE.MathUtils.degToRad(a.sunSize)) * Math.sqrt(halton(i, 5));
      const p = halton(i, 7) * Math.PI * 2;
      const right = new THREE.Vector3(0, 1, 0).cross(this.sunDir).normalize();
      const up = this.sunDir.clone().cross(right);
      this.placeSun(
        this.sunDir
          .clone()
          .addScaledVector(right, Math.cos(p) * r)
          .addScaledVector(up, Math.sin(p) * r)
          .normalize()
      );
      this.renderer.shadowMap.needsUpdate = true;
      this.skyVis.advance(this.scene, QUALITY.skyStep);
      this.refined = true;
    }
    if (this.indoors) this.softenLamps(i);
    this.mirrors.draw(this.scene, this.camera, this.house?.mirrors ?? [], this.pipeline.size, this.indoors ? this.seesMirror : null);
    this.pipeline.sample(this.scene, this.camera, i);
  }
  private refined = false;

  private seesMirror = (at: THREE.Vector3, normal: THREE.Vector3) => {
    const w = this.walker;
    const h = this.house;
    if (!h || !this.interior || Math.abs(at.y - this.camera.position.y) > 5) return false;
    // Any part of the glass will do, not just its middle
    return [-0.9, 0, 0.9].some((k) =>
      this.interior!.sees(w.storey, w.x, w.z, at.x - h.root.position.x + normal.x * 0.4 - normal.z * k, at.z - h.root.position.z + normal.z * 0.4 + normal.x * k)
    );
  };

  /** Move the nearest lamps about within their fittings from sample to sample, for soft shadows. */
  private softenLamps(i: number) {
    this.house?.pool.forEach((l, k) => {
      const base = l.userData.base as THREE.Vector3 | undefined;
      if (!base || !l.intensity || (i > 0 && k > 0 && i % 4 !== k % 4)) return;
      const r = i === 0 ? 0 : 0.52 * Math.sqrt(halton(i, 2));
      const a = halton(i, 3) * Math.PI * 2;
      const [x, z] = [base.x + Math.cos(a) * r, base.z + Math.sin(a) * r];
      if (i === 0 && l.position.x === x && l.position.z === z) return;
      l.position.set(x, base.y, z);
      l.updateMatrixWorld();
      l.shadow.needsUpdate = true;
      this.renderer.shadowMap.needsUpdate = true;
    });
  }

  /** Lamp shadows only change with the geometry; the sun's map is redrawn for every sample. */
  private lampShadows() {
    this.house?.lights.forEach((l) => {
      const s = (l as THREE.PointLight).shadow;
      if (l.castShadow && s) s.needsUpdate = true;
    });
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ------------------------------------------------------------------ picking

  private bindPicking() {
    const el = this.renderer.domElement;
    let down: { x: number; y: number; t: number } | null = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.button === 0) down = { x: e.clientX, y: e.clientY, t: performance.now() };
    });
    el.addEventListener('pointerup', (e) => {
      if (!down) return;
      const still = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4 && performance.now() - down.t < 450;
      down = null;
      if (!still || !this.house || this.indoors) return;
      const r = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.project(0, 0);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, this.camera);
      ray.layers.enable(SKY_CASTER_LAYER);
      const h = this.house;
      const groups = ([['ground', h.ground], ['first', h.first], ['third', h.third], ['tower', h.tower], ['roof', h.lids]] as const).filter(([, g]) => g.visible);
      const hit = ray.intersectObjects(groups.map(([, g]) => g), true).find((i) => i.object.userData.part);
      if (!hit) return;
      const floor = groups.find(([, g]) => {
        let o: THREE.Object3D | null = hit.object;
        while (o && o !== g) o = o.parent;
        return !!o;
      })![0];
      const p = h.root.worldToLocal(hit.point.clone());
      this.events.onPick?.({ part: hit.object.userData.part as string, floor, x: p.x, y: p.z });
    });
  }

  // ------------------------------------------------------------------ output

  /** Fully refined still at `width` pixels, independent of the window size. */
  async photo(width = 3200, onProgress?: (p: number) => void): Promise<Blob> {
    this.busy = true;
    const { w, h } = this.pipeline.size;
    const aspect = w / h;
    const max = Math.min(this.renderer.capabilities.maxTextureSize, QUALITY.photo);
    const pw = Math.min(width, max, Math.floor(max * aspect));
    const ph = Math.round(pw / aspect);
    const out = new THREE.WebGLRenderTarget(pw, ph, { depthBuffer: false });
    try {
      this.pipeline.setSize(pw, ph);
      const n = 64;
      for (let i = 0; i < n; i++) {
        this.step(i);
        if (i % 2 === 1) {
          onProgress?.((i + 1) / n);
          await new Promise((r) => requestAnimationFrame(r));
        }
      }
      this.pipeline.present(this.exposure, ATMOSPHERES[this.time].bloom, out, this.indoors);
      const px = new Uint8Array(pw * ph * 4);
      this.renderer.readRenderTargetPixels(out, 0, 0, pw, ph, px);
      const canvas = document.createElement('canvas');
      canvas.width = pw;
      canvas.height = ph;
      const ctx = canvas.getContext('2d')!;
      const img = ctx.createImageData(pw, ph);
      for (let y = 0; y < ph; y++) img.data.set(px.subarray(y * pw * 4, (y + 1) * pw * 4), (ph - 1 - y) * pw * 4);
      ctx.putImageData(img, 0, 0);
      return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode image'))), 'image/png'));
    } finally {
      out.dispose();
      this.busy = false;
      this.resize();
    }
  }

  /** The house itself (without street, neighbours or plants) as a binary glTF. */
  async exportGLB(): Promise<Blob> {
    if (!this.house) throw new Error('Nothing to export yet');
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
    const h = this.house;
    const root = new THREE.Group();
    root.name = 'House';
    // glTF is in metres
    root.scale.setScalar(0.3048);

    const made: Array<THREE.Material | THREE.Texture> = [];
    const texs = new Map<THREE.Texture, THREE.Texture | null>();
    const mats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    const tex = (t: THREE.Texture | null) => {
      if (!t || t.userData.flat) return null;
      if (!texs.has(t)) {
        const c = this.lab.toCanvasTexture(t);
        if (c) made.push(c);
        texs.set(t, c ?? t);
      }
      return texs.get(t) ?? null;
    };
    const plain = (m: THREE.MeshStandardMaterial) => {
      let c = mats.get(m);
      if (!c) {
        c = new THREE.MeshStandardMaterial({
          name: m.name,
          color: m.color,
          roughness: Math.min(1, m.roughness),
          metalness: m.metalness,
          map: tex(m.map),
          normalMap: tex(m.normalMap),
          roughnessMap: tex(m.roughnessMap),
          transparent: m.transparent,
          opacity: m.opacity,
          side: m.side,
        });
        // One combined map satisfies glTF's metallic-roughness packing
        c.metalnessMap = m.metalness > 0 ? null : c.roughnessMap;
        made.push(c);
        mats.set(m, c);
      }
      return c;
    };
    for (const g of [h.ground, h.first, h.third, h.tower, h.lids]) {
      const copy = new THREE.Group();
      copy.name = g.name;
      const walk = (src: THREE.Object3D, dst: THREE.Object3D) => {
        for (const o of src.children) {
          if ((o as THREE.Light).isLight || o.userData.plant || o.userData.mirror || (!o.visible && !o.userData.shut) || (o.visible && o.name === 'Doors_open')) continue;
          let n: THREE.Object3D;
          if ((o as THREE.Mesh).isMesh) {
            const m = o as THREE.Mesh;
            n = new THREE.Mesh(m.geometry, plain(m.material as THREE.MeshStandardMaterial));
          } else n = new THREE.Group();
          n.name = o.name;
          n.position.copy(o.position);
          n.quaternion.copy(o.quaternion);
          n.scale.copy(o.scale);
          dst.add(n);
          walk(o, n);
        }
      };
      walk(g, copy);
      root.add(copy);
    }
    root.updateMatrixWorld(true);
    try {
      const data = (await new GLTFExporter().parseAsync(root, { binary: true, maxTextureSize: 1024 })) as ArrayBuffer;
      return new Blob([data], { type: 'model/gltf-binary' });
    } finally {
      made.forEach((m) => m.dispose());
    }
  }

  dispose() {
    this.dead = true;
    drawing(false);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost);
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.controls.dispose();
    this.walker.dispose();
    this.roomLight.dispose();
    this.veil.remove();
    this.house?.dispose();
    this.plants.dispose();
    this.bank.dispose();
    this.lab.dispose();
    this.sky.dispose();
    this.skyVis.dispose();
    this.env?.dispose();
    this.pmrem.dispose();
    this.pipeline.dispose();
    this.mirrors.dispose();
    this.sun.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
