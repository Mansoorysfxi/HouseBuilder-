import * as THREE from 'three';
import type { IndoorRoom } from './buildHouse3D';
import { EYE, Interior } from './interior';

/** Everything the interface needs to draw the "you are here" marker. */
export interface Whereabouts {
  storey: 0 | 1 | 2;
  /** Plan feet */
  x: number;
  z: number;
  /** Radians, 0 towards the rear of the plot, clockwise from above */
  yaw: number;
  /** Half the horizontal angle of view, radians */
  half: number;
  room: IndoorRoom | null;
  /** On the way to a chosen room, so the rooms passed through do not count as visits */
  guided: boolean;
}

type Pt = [number, number];

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (t: number) => t * t * (3 - 2 * t);
export const FOV = 62;

/**
 * First-person camera: drag to look, click to walk, scroll to zoom, arrow keys to stroll.
 * Holds the pose only; the engine copies it to the real camera every frame.
 */
export class Walker {
  storey: 0 | 1 | 2 = 0;
  x = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  fov = FOV;
  private fovTo = FOV;
  private spin = { yaw: 0, pitch: 0 };
  private dragging = false;
  private keys = new Set<string>();
  private trip: { path: Pt[]; at: number[]; t0: number; ms: number; from: number; yaw: number | null; pitch: number } | null = null;
  private last = 0;
  private ring: SVGSVGElement;
  private ringPath: SVGPathElement;
  private pointers = new Map<number, Pt>();
  private pinch = 0;
  private hover: Pt | null = null;
  private movedAt = 0;
  private down: { x: number; y: number; t: number; moved: boolean } | null = null;
  private off: Array<() => void> = [];
  active = false;

  constructor(
    private el: HTMLElement,
    host: HTMLElement,
    private world: () => { interior: Interior; floorY: [number, number, number]; origin: THREE.Vector3 } | null,
    private camera: THREE.PerspectiveCamera,
    private onUse: () => void
  ) {
    const ns = 'http://www.w3.org/2000/svg';
    this.ring = document.createElementNS(ns, 'svg');
    this.ring.setAttribute('class', 'walk-ring');
    this.ring.setAttribute('aria-hidden', 'true');
    this.ringPath = document.createElementNS(ns, 'path');
    this.ring.appendChild(this.ringPath);
    host.appendChild(this.ring);

    const on = <K extends keyof HTMLElementEventMap>(t: K, fn: (e: HTMLElementEventMap[K]) => void, target: HTMLElement | Window = el) => {
      target.addEventListener(t, fn as EventListener, { passive: false });
      this.off.push(() => target.removeEventListener(t, fn as EventListener));
    };
    on('pointerdown', (e) => {
      if (!this.active || e.button > 0) return;
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
      this.el.setPointerCapture(e.pointerId);
      this.down = this.pointers.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), moved: false } : null;
      this.pinch = 0;
      this.dragging = true;
      this.spin = { yaw: 0, pitch: 0 };
      this.el.style.cursor = 'grabbing';
    });
    on('pointermove', (e) => {
      if (!this.active) return;
      const was = this.pointers.get(e.pointerId);
      if (!was) {
        if (e.pointerType === 'mouse') this.point(e.clientX, e.clientY);
        return;
      }
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (this.pinch) this.zoom(this.pinch / d);
        this.pinch = d;
        return;
      }
      if (this.down && !this.down.moved) {
        if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 5) return;
        this.down.moved = true;
        this.showRing(null);
        this.onUse();
      }
      // The scene sticks to the pointer, as in a street panorama
      const k = THREE.MathUtils.degToRad(this.fov) / this.el.clientHeight;
      const yaw = -(e.clientX - was[0]) * k;
      const pitch = (e.clientY - was[1]) * k;
      this.look(yaw, pitch);
      this.movedAt = performance.now();
      this.spin.yaw = this.spin.yaw * 0.6 + yaw * 0.4;
      this.spin.pitch = this.spin.pitch * 0.6 + pitch * 0.4;
    });
    const up = (e: PointerEvent) => {
      if (!this.pointers.delete(e.pointerId)) return;
      if (this.pointers.size) return;
      this.dragging = false;
      // Only a flick carries on turning; stopping before letting go stops the view
      if (performance.now() - this.movedAt > 60) this.spin = { yaw: 0, pitch: 0 };
      this.el.style.cursor = this.active ? 'grab' : '';
      const d = this.down;
      this.down = null;
      if (!this.active || !d || d.moved || e.type === 'pointercancel' || performance.now() - d.t > 500) return;
      const to = this.landing(e.clientX, e.clientY);
      if (to) this.walkTo(to, null, this.pitch);
      this.onUse();
    };
    on('pointerup', up);
    on('pointercancel', up);
    on('pointerleave', () => this.showRing(null));
    on('wheel', (e) => {
      if (!this.active) return;
      e.preventDefault();
      this.zoom(Math.exp(Math.sign(e.deltaY) * Math.min(80, Math.abs(e.deltaY)) * 0.0011));
    });
    on(
      'keydown',
      (e) => {
        const t = e.target as HTMLElement;
        if (!this.active || e.ctrlKey || e.metaKey || e.altKey || t.matches?.('input, textarea, select')) return;
        const k = e.key.toLowerCase();
        if (!/^(arrow(up|down|left|right)|[wasdqe])$/.test(k)) return;
        e.preventDefault();
        this.keys.add(k);
        this.trip = null;
        this.showRing(null);
        this.onUse();
      },
      window
    );
    on('keyup', (e) => this.keys.delete(e.key.toLowerCase()), window);
    window.addEventListener('blur', this.release);
    this.off.push(() => window.removeEventListener('blur', this.release));
  }

  private release = () => this.keys.clear();

  setActive(on: boolean) {
    this.active = on;
    this.el.style.cursor = on ? 'grab' : '';
    if (on) return;
    this.trip = null;
    this.keys.clear();
    this.pointers.clear();
    this.dragging = false;
    this.showRing(null);
  }

  /** Normal lens, opened up on tall narrow screens so that a room still fits across them */
  private lens() {
    const a = this.el.clientWidth / Math.max(1, this.el.clientHeight);
    return a >= 1 ? FOV : Math.min(80, FOV + (1 - a) * 42);
  }

  /** Stand somewhere at once. */
  place(storey: 0 | 1 | 2, x: number, z: number, yaw: number, pitch: number) {
    Object.assign(this, { storey, x, z, yaw, pitch, fov: this.lens(), fovTo: this.lens() });
    this.trip = null;
    this.spin = { yaw: 0, pitch: 0 };
    this.showRing(null);
  }

  /** Walk there through the doors; false when there is no way on foot. */
  walkTo(to: Pt, yaw: number | null, pitch: number): boolean {
    const w = this.world();
    const path = w?.interior.walk(this.storey, [this.x, this.z], to);
    if (!path) return false;
    const at = [0];
    for (let i = 1; i < path.length; i++) at.push(at[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    const len = at[at.length - 1];
    const turn = yaw === null ? 0 : Math.abs(wrap(yaw - this.yaw));
    const ms = Math.min(3600, Math.max(380 + len * 95, turn * 520));
    if (yaw !== null) this.fovTo = this.lens();
    this.trip = { path, at, t0: performance.now(), ms, from: this.yaw, yaw, pitch };
    this.spin = { yaw: 0, pitch: 0 };
    this.showRing(null);
    return true;
  }

  get guided() {
    return !!this.trip && this.trip.yaw !== null;
  }

  private look(yaw: number, pitch: number) {
    this.yaw = wrap(this.yaw + yaw);
    this.pitch = Math.min(1.25, Math.max(-1.25, this.pitch + pitch));
    if (this.trip) this.trip.yaw = null;
  }

  private zoom(k: number) {
    this.fovTo = Math.min(82, Math.max(24, this.fovTo * k));
    this.onUse();
  }

  /** Advance to `now`; true while anything is still moving. */
  update(now: number): boolean {
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016);
    this.last = now;
    let moving = this.dragging && !!this.down?.moved;

    if (this.trip) {
      const { path, at, t0, ms, from, yaw, pitch } = this.trip;
      const t = Math.min(1, (now - t0) / ms);
      const len = at[at.length - 1];
      const along = (d: number): Pt => {
        let i = 1;
        while (i < at.length - 1 && at[i] < d) i++;
        const k = at[i] > at[i - 1] ? Math.min(1, Math.max(0, (d - at[i - 1]) / (at[i] - at[i - 1]))) : 1;
        return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * k, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * k];
      };
      const d = smooth(t) * len;
      [this.x, this.z] = path.length > 1 ? along(d) : path[0];
      if (yaw !== null) {
        // On a longer walk, look where you are going, then turn to the view
        const ahead = along(Math.min(len, d + 3));
        const [hx, hz] = [ahead[0] - this.x, ahead[1] - this.z];
        const heading = len > 7 && Math.hypot(hx, hz) > 0.4 ? Math.atan2(hx, -hz) : yaw;
        const k = smooth(Math.min(1, Math.max(0, (t - 0.45) / 0.55)));
        const want = heading + wrap(yaw - heading) * k;
        if (len > 7) this.yaw = wrap(this.yaw + wrap(want - this.yaw) * (1 - Math.exp(-dt * (4 + 14 * k))));
        else this.yaw = wrap(from + wrap(yaw - from) * smooth(t));
        this.pitch += (pitch - this.pitch) * (1 - Math.exp(-dt * 6));
      }
      if (t >= 1) {
        if (yaw !== null) this.yaw = wrap(yaw);
        this.trip = null;
      }
      moving = true;
    }

    if (this.keys.size) {
      const has = (...k: string[]) => (k.some((q) => this.keys.has(q)) ? 1 : 0);
      const turn = has('arrowright', 'e') - has('arrowleft', 'q');
      const fwd = has('arrowup', 'w') - has('arrowdown', 's');
      const side = has('d') - has('a');
      if (turn) this.yaw = wrap(this.yaw + turn * dt * 1.5);
      const w = this.world();
      if (w && (fwd || side)) {
        const v = (6.5 * dt) / Math.hypot(fwd, side);
        const [s, c] = [Math.sin(this.yaw), Math.cos(this.yaw)];
        [this.x, this.z] = w.interior.step(this.storey, this.x, this.z, (s * fwd + c * side) * v, (-c * fwd + s * side) * v);
      }
      moving = true;
    }

    if (!this.dragging && Math.abs(this.spin.yaw) + Math.abs(this.spin.pitch) > 2e-4) {
      const k = Math.exp(-dt * 11);
      this.look(this.spin.yaw, this.spin.pitch);
      this.spin.yaw *= k;
      this.spin.pitch *= k;
      moving = true;
    }
    if (Math.abs(this.fovTo - this.fov) > 0.05) {
      this.fov += (this.fovTo - this.fov) * (1 - Math.exp(-dt * 12));
      moving = true;
    }
    return moving;
  }

  pose() {
    const w = this.world();
    const c = this.camera;
    if (!w) return;
    c.position.set(w.origin.x + this.x, w.floorY[this.storey] + EYE, w.origin.z + this.z);
    c.rotation.set(this.pitch, -this.yaw, 0, 'YXZ');
    c.fov = this.fov;
    c.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------------ pointing

  private ray(px: number, py: number) {
    const r = this.el.getBoundingClientRect();
    const v = new THREE.Vector3(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1, 0.5);
    return v.unproject(this.camera).sub(this.camera.position).normalize();
  }

  /** Where a click would take you: the floor under the pointer, or the foot of the wall there. */
  private landing(px: number, py: number): Pt | null {
    const w = this.world();
    if (!w) return null;
    const d = this.ray(px, py);
    const flat = Math.hypot(d.x, d.z);
    if (flat < 0.05) return null;
    const dist = d.y < -0.02 ? Math.min(40, (EYE / -d.y) * flat) : 40;
    const to = w.interior.landing(this.storey, this.x, this.z, d.x / flat, d.z / flat, dist);
    return to && Math.hypot(to[0] - this.x, to[1] - this.z) > 0.6 ? to : null;
  }

  private point(px: number, py: number) {
    this.showRing(this.trip ? null : this.landing(px, py));
  }

  /** The marker lives in the page, not the scene, so moving the mouse never restarts the refinement. */
  private showRing(p: Pt | null) {
    this.hover = p;
    const w = this.world();
    if (!p || !w) {
      this.ring.style.opacity = '0';
      return;
    }
    const [W, H] = [this.el.clientWidth, this.el.clientHeight];
    const v = new THREE.Vector3();
    const pts: string[] = [];
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      v.set(w.origin.x + p[0] + Math.cos(a) * 0.62, w.floorY[this.storey] + 0.06, w.origin.z + p[1] + Math.sin(a) * 0.62);
      v.applyMatrix4(this.camera.matrixWorldInverse);
      if (v.z > -0.3) {
        this.ring.style.opacity = '0';
        return;
      }
      v.applyMatrix4(this.camera.projectionMatrix);
      pts.push(`${(((v.x + 1) / 2) * W).toFixed(1)} ${(((1 - v.y) / 2) * H).toFixed(1)}`);
    }
    this.ringPath.setAttribute('d', `M${pts.join('L')}Z`);
    this.ring.style.opacity = '1';
  }

  dispose() {
    this.off.forEach((f) => f());
    this.ring.remove();
  }
}
