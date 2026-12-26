import * as THREE from 'three';
import { QUALITY } from './quality';
import { HouseDesign } from '../types/house';
import { Layer, seeded } from './kit';
import { MatKey, MaterialBank } from './materials';
import { Plants } from './plants';
import { SKY_CASTER_LAYER } from './skyLight';

export const PAVING_Y = 0.36;
const STREET_Z0 = 39.4;
const STREET_Z1 = 61;

/** Plain rendered house used for the neighbourhood; `front` is +1 when it faces +z. */
function neighbour(L: Layer, x: number, z: number, w: number, d: number, storeys: number, front: 1 | -1, paint: MatKey, seed: number) {
  const r = seeded(seed);
  const h = 1.2 + storeys * 11;
  const fz = front > 0 ? z + d : z;
  const out = (t: number) => (front > 0 ? fz : fz - t);
  L.box(paint, x, 0, z, w, h, d, { ease: 0.04 });
  L.box(paint, x, h, z, w, 3.2, 0.7);
  L.box(paint, x, h, z + d - 0.7, w, 3.2, 0.7);
  L.box(paint, x, h, z, 0.7, 3.2, d);
  L.box(paint, x + w - 0.7, h, z, 0.7, 3.2, d);
  L.box('neighborTrim', x - 0.12, h + 3.2, z - 0.12, w + 0.24, 0.22, d + 0.24);
  L.box('tank', x + w * 0.6, h + 0.4, z + d * 0.4, 3.2, 3.6, 3.2, { ease: 0.5 });
  for (let s = 0; s < storeys; s++) {
    const y = 1.2 + s * 11;
    if (s > 0) L.box('neighborTrim', x - 0.1, y - 0.5, out(1.6), w + 0.2, 0.5, 1.6);
    const n = w > 26 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const ww = 4 + r() * 1.6;
      const wx = x + ((i + 0.5) * w) / n - ww / 2;
      if (s === 0 && i === 0) {
        L.box('gateBack', x + 1.4, y, out(0.25), w / n - 1, 7.4, 0.25);
        continue;
      }
      L.box('neighborTrim', wx - 0.22, y + 2.8, out(0.16), ww + 0.44, 5.2, 0.16);
      L.box('black', wx, y + 3.02, out(0.2), ww, 4.76, 0.2, { ease: 0 });
      L.box('neighborTrim', wx + ww / 2 - 0.06, y + 3.02, out(0.24), 0.12, 4.76, 0.24, { ease: 0 });
    }
  }
}

/** The grey cement-rendered house attached on the right in the site photo. */
function attachedNeighbour(L: Layer, W: number, D: number, y1: number) {
  const x = W + 0.03;
  const w = 23;
  const d = D - 0.6;
  L.box('neighbor', x, 0, 0, w, y1, d, { ease: 0.03 });
  L.box('neighborTrim', x - 0.02, y1, -0.1, w + 0.1, 0.24, d + 0.22);
  // Recessed upper panels and a projecting slab edge, as built
  L.box('neighbor', x, 12.2, d, w, 0.62, 1.5, { ease: 0.03 });
  L.box('neighbor', x + 0.4, 12.82, d, 0.55, y1 - 12.82, 0.5);
  L.box('neighbor', x + 8.2, 12.82, d, 0.55, y1 - 12.82, 0.5);
  L.box('neighbor', x + w - 0.95, 12.82, d, 0.55, y1 - 12.82, 0.5);
  for (const [wx, wy, ww, wh] of [
    [x + 2.2, 15.4, 4.6, 5.0],
    [x + 11.6, 15.4, 7.6, 5.0],
  ]) {
    L.box('frame', wx, wy, d, ww, wh, 0.12);
    L.box('black', wx + 0.15, wy + 0.15, d + 0.02, ww - 0.3, wh - 0.3, 0.12, { ease: 0 });
    L.box('frame', wx + ww / 2 - 0.07, wy, d + 0.04, 0.14, wh, 0.12);
    L.box('neighborTrim', wx - 0.15, wy - 0.16, d, ww + 0.3, 0.16, 0.3);
  }
  // Ground floor: boundary wall and a plain sheet gate
  L.box('neighbor', x, 0, d, 7.4, 8.2, 0.55);
  L.box('neighborTrim', x - 0.02, 8.2, d - 0.1, 7.5, 0.18, 0.78);
  L.box('gateBack', x + 7.6, 0.9, d + 0.15, 12.2, 7.2, 0.2);
  for (let i = 0; i < 25; i++) L.box('gate', x + 7.8 + i * 0.48, 1.05, d + 0.35, 0.12, 6.9, 0.07, { ease: 0.01 });
  L.box('neighbor', x + 20, 0, d, 3, 8.2, 0.75);
}

export function buildSite(
  root: THREE.Group,
  design: HouseDesign,
  bank: MaterialBank,
  plants: Plants
): { site: THREE.Group; across: THREE.Group } {
  const site = new THREE.Group();
  site.name = 'Site';
  root.add(site);
  const L = new Layer(site);
  // The far side of the street is a separate group: the viewer hides it when the camera stands there
  const across = new THREE.Group();
  across.name = 'Across_the_street';
  site.add(across);
  const A = new Layer(across);
  const { plotWidthFt: W, plotDepthFt: D, plinthHeightFt: plinth } = design.meta;
  const ctx = design.facade.showContext;
  const r = seeded(71);

  // Earth, street, kerbs
  L.flat('ground', -330, -330, 350, STREET_Z0, -0.02, 1);
  L.flat('street', -330, STREET_Z0, 350, STREET_Z1, 0.0, 1);
  L.flat('ground', -330, STREET_Z1, 350, 360, -0.02, 1);
  for (let x = -90; x < 110; x += 3) {
    L.box('concrete', x + 0.02, -0.2, STREET_Z0 - 0.42, 2.96, 0.56, 0.42, { ease: 0.05 });
    L.box('concrete', x + 0.02, -0.2, STREET_Z1, 2.96, 0.5, 0.42, { ease: 0.05 });
  }
  // Paved apron along the built plots; bare verge beside the empty one
  L.box('sidewalk', -1.2, -0.2, D, 48, PAVING_Y + 0.2, STREET_Z0 - 0.42 - D, { ease: 0.02 });

  // One ramp across both gates, passing in front of the pillar between them
  const ramp = (x: number, w: number) => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(4.2, 0);
    s.lineTo(0, plinth - PAVING_Y);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
    // shape x -> +z, shape y -> +y, depth -> +x
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0));
    m.setPosition(x + w, PAVING_Y, D);
    L.add('sidewalk', g, m);
  };
  ramp(0.75, 12.95);

  if (ctx.neighborWall) attachedNeighbour(L, W, D, 25.5);

  // Houses across the street and further off. These also show up in the window reflections.
  const tones: MatKey[] = ['paint:#d9cfbf', 'paint:#c7c2b8', 'paint:#e4dccd', 'paint:#b9a998', 'paint:#cfd1cd', 'neighbor'];
  let x = -96;
  let i = 0;
  while (x < 120) {
    const w = 22 + Math.floor(r() * 3) * 6;
    if (r() > 0.2) neighbour(A, x, 68, w, 36, 2 + Math.floor(r() * 1.6), -1, tones[i % tones.length], 11 + i);
    x += w + (r() > 0.6 ? 20 : 0.2);
    i++;
  }
  for (const [hx, hz, hw, st, tone] of [
    [-150, -70, 30, 2, 0],
    [-196, -8, 34, 2, 2],
    [-108, -150, 30, 3, 4],
    [-60, -176, 34, 2, 1],
    [-20, -150, 28, 2, 3],
    [58, -128, 32, 3, 2],
    [96, -60, 30, 2, 0],
    [-240, -90, 34, 3, 5],
    [47, 0, 24, 2, 1],
    [72, 0, 26, 3, 4],
    [-172, 4, 26, 1, 3],
  ] as const)
    neighbour(L, hx, hz, hw, 33, st, 1, tones[tone], 90 + hx);

  // Street lights
  for (const lx of [-29, 50]) {
  const lz = D + 4.1;
  L.box('concrete', lx - 0.45, 0, lz - 0.45, 0.9, 0.7, 0.9, { ease: 0.05 });
  L.add('frame', new THREE.CylinderGeometry(0.13, 0.22, 21, 16), new THREE.Matrix4().makeTranslation(lx, 11.2, lz));
  L.bar('frame', new THREE.Vector3(lx, 21.6, lz), new THREE.Vector3(lx, 22.2, lz + 4.6), 0.15, 0.15, true);
  L.box('frame', lx - 0.32, 22.12, lz + 4.2, 0.64, 0.18, 1.9, { ease: 0.06 });
  L.box('lamp', lx - 0.24, 22.08, lz + 4.4, 0.48, 0.05, 1.5, { ease: 0 });
  }

  if (ctx.planterBox) {
    const px = 15.4;
    const pw = 4.95;
    L.box('trim', px, PAVING_Y, D + 0.22, pw, 1.75, 1.7, { ease: 0.04 });
    L.box('soil', px + 0.16, PAVING_Y + 1.74, D + 0.38, pw - 0.32, 0.04, 1.38, { ease: 0 });
    plants.hedge(site, bank, px + 0.25, PAVING_Y + 1.75, D + 0.5, pw - 0.5, 0.95, 1.15, 5);
  }

  if (ctx.streetTree) {
    // Young tree to the right of the frontage, as in the photo
    plants.tree(site, L, bank, W + 4.6, PAVING_Y, D + 3.2, 15.5, 8);
    L.box('concrete', W + 3.3, PAVING_Y, D + 1.9, 2.6, 0.2, 0.2);
    L.box('concrete', W + 3.3, PAVING_Y, D + 4.3, 2.6, 0.2, 0.2);
    L.box('concrete', W + 3.3, PAVING_Y, D + 2.1, 0.2, 0.2, 2.2);
    L.box('concrete', W + 5.7, PAVING_Y, D + 2.1, 0.2, 0.2, 2.2);
    L.box('soil', W + 3.5, PAVING_Y, D + 2.1, 2.2, 0.06, 2.2, { ease: 0 });
  }
  plants.tree(site, L, bank, -31, 0, 6, 21, 21);
  plants.tree(site, L, bank, -52, 0, -26, 25, 34);
  plants.tree(across, A, bank, -40, 0, 65, 19, 47);
  plants.tree(across, A, bank, 34, 0, 65, 18, 58);

  // Rough grass on the open plot and verges, thinning out with distance and near the wall
  const spots: Array<[number, number, number, number]> = [];
  let guard = 0;
  while (spots.length < 5200 * QUALITY.grass && guard++ < 60000) {
    const gx = -0.9 - Math.pow(r(), 1.5) * 62;
    const gz = -34 + r() * (STREET_Z0 + 33);
    const clump = Math.sin(gx * 0.42 + 1.3) * Math.sin(gz * 0.36) + 0.6 * Math.sin(gx * 1.1 + gz * 0.8);
    if (clump + r() * 1.5 < 0.72) continue;
    spots.push([gx, -0.03, gz, 0.75 + r() * 0.8]);
  }
  for (let k = 0; k < 900 * QUALITY.grass; k++) spots.push([-70 + r() * 150, -0.03, STREET_Z1 + 0.8 + r() * 5.6, 0.6 + r() * 0.7]);
  plants.grass(site, bank, spots, 13);

  L.flush(bank);
  A.flush(bank);
  across.traverse((o) => {
    o.castShadow = false;
    o.layers.disable(SKY_CASTER_LAYER);
  });
  return { site, across };
}
