import * as THREE from 'three';
import { CeilingStyleId } from '../types/house';
import { Layer } from './kit';

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface CeilingLights {
  /** Height of the light source inside the fitting */
  y: number;
  strip?: Rect & { y: number };
}

/** Round surface-mounted fitting: a shallow shade with a lit panel up inside it. */
export function lightPanel(L: Layer, x: number, y: number, z: number, r = 0.72) {
  const shade = [
    [r - 0.05, -0.02],
    [r, -0.02],
    [r, -0.3],
    [r - 0.05, -0.3],
    [r - 0.05, -0.02],
  ].map(([a, b]) => new THREE.Vector2(a, b));
  L.add('black', new THREE.LatheGeometry(shade, 48), new THREE.Matrix4().makeTranslation(x, y, z));
  L.cylinder('lampIn', x, y - 0.08, z, r - 0.06, r - 0.06, 0.02, 48);
}

const recessed = (L: Layer, x: number, y: number, z: number) => {
  L.cylinder('white', x, y - 0.03, z, 0.24, 0.24, 0.035, 24);
  L.cylinder('lampIn', x, y - 0.04, z, 0.17, 0.17, 0.02, 24);
};

/** The ceiling chosen for a room, hung from the slab above it. */
export function fitCeiling(L: Layer, r: Rect, y: number, style: CeilingStyleId): CeilingLights {
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const small = Math.min(w, d) < 6;
  const shade = small ? 0.5 : 0.72;

  if (style === 'cove-led' && !small) {
    // Dropped border with an upstand that hides the LED strip washing the ceiling above it
    const b = Math.min(1.7, Math.min(w, d) * 0.15);
    const drop = 0.72;
    const t = 0.2;
    const bottom = y - drop;
    const ring = (inset: number, width: number, y0: number, h: number, mat: 'white' | 'lampIn') => {
      const [x0, z0, x1, z1] = [r.x0 + inset, r.z0 + inset, r.x1 - inset, r.z1 - inset];
      L.box(mat, x0, y0, z0, x1 - x0, h, width, { ease: 0 });
      L.box(mat, x0, y0, z1 - width, x1 - x0, h, width, { ease: 0 });
      L.box(mat, x0, y0, z0 + width, width, h, z1 - z0 - 2 * width, { ease: 0 });
      L.box(mat, x1 - width, y0, z0 + width, width, h, z1 - z0 - 2 * width, { ease: 0 });
    };
    ring(0, b, bottom, t, 'white');
    ring(b - 0.08, 0.08, bottom, t + 0.13, 'white');
    ring(b - 0.36, 0.1, bottom + t, 0.03, 'lampIn');
    for (const x of [r.x0 + b / 2, r.x1 - b / 2]) for (const z of [r.z0 + b / 2, cz, r.z1 - b / 2]) recessed(L, x, bottom, z);
    lightPanel(L, cx, y, cz, shade);
    const i = b - 0.31;
    return { y: y - 0.19, strip: { x0: r.x0 + i, z0: r.z0 + i, x1: r.x1 - i, z1: r.z1 - i, y: bottom + t + 0.08 } };
  }

  if (style === 'wood-slats') {
    L.box('black', r.x0, y - 0.03, r.z0, w, 0.03, d, { ease: 0 });
    const n = Math.max(4, Math.round(Math.min(w, d) / 0.42));
    const across = w < d;
    for (let i = 0; i < n; i++) {
      const p = ((across ? w : d) * (i + 0.14)) / n;
      const s = ((across ? w : d) / n) * 0.72;
      if (across) L.box('timberLight', r.x0 + p, y - 0.2, r.z0, s, 0.17, d, { ease: 0.015 });
      else L.box('timberLight', r.x0, y - 0.2, r.z0 + p, w, 0.17, s, { ease: 0.015, turn: true });
    }
    lightPanel(L, cx, y - 0.2, cz, shade);
    return { y: y - 0.39 };
  }

  if (style === 'exposed-concrete') L.box('concrete', r.x0, y - 0.02, r.z0, w, 0.02, d, { ease: 0 });
  else {
    // Plain gypsum with a small shadow-line cornice
    const c = 0.12;
    for (const [x, z, a, b] of [
      [r.x0, r.z0, w, c],
      [r.x0, r.z1 - c, w, c],
      [r.x0, r.z0, c, d],
      [r.x1 - c, r.z0, c, d],
    ])
      L.box('white', x, y - 0.2, z, a, 0.2, b, { ease: 0.02 });
  }
  lightPanel(L, cx, y, cz, shade);
  return { y: y - 0.19 };
}
