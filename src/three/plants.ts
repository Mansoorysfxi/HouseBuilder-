import * as THREE from 'three';
import { Layer, seeded } from './kit';
import { MatKey, MaterialBank } from './materials';
import { SKY_CASTER_LAYER } from './skyLight';

/**
 * Plants use modelled leaves rather than picture cards: they stay crisp at any distance,
 * cast proper leaf shadows and never show the tell-tale flat planes.
 */

class LeafGeo {
  pos: number[] = [];
  idx: number[] = [];

  /** Folded lozenge leaf from `base` along `dir`, `side` is its width direction. */
  leaf(base: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, len: number, wid: number, fold: number) {
    const up = side.clone().cross(dir).normalize();
    const i = this.pos.length / 3;
    const p = (t: number, s: number, h: number) => {
      const v = base
        .clone()
        .addScaledVector(dir, t * len)
        .addScaledVector(side, s * wid)
        .addScaledVector(up, h);
      this.pos.push(v.x, v.y, v.z);
    };
    p(0, 0, 0);
    p(0.42, -0.5, fold * wid);
    p(0.42, 0.5, fold * wid);
    p(1, 0, -0.1 * len);
    this.idx.push(i, i + 3, i + 1, i, i + 2, i + 3);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setIndex(this.idx);
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    flat.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((flat.attributes.position.count) * 2), 2));
    g.dispose();
    return flat;
  }
}

/** Arching palm frond: a rib with paired leaflets, `slim` is leaflet width over length. */
function pinnateFrond(pairs: number, len: number, leaflet: number, droop: number, slim: number): THREE.BufferGeometry {
  const L = new LeafGeo();
  const at = (t: number) => new THREE.Vector3(0, -droop * t * t * len, t * len);
  for (let i = 0; i < pairs; i++) {
    const t = 0.16 + (0.84 * i) / pairs;
    const taper = Math.sin(Math.PI * (0.2 + 0.72 * t)) * 0.8 + 0.22;
    const fwd = at(t + 0.02).sub(at(t)).normalize();
    for (const s of [-1, 1]) {
      const wob = Math.sin(i * 12.9 + s * 4.1) * 0.12;
      const dir = new THREE.Vector3(s * 0.8, 0.3 + wob, 0).addScaledVector(fwd, 0.85 + wob).normalize();
      const side = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
      L.leaf(at(t), dir, side, leaflet * taper, leaflet * slim, 0.25);
    }
  }
  L.leaf(at(0.98), new THREE.Vector3(0, -droop, 1).normalize(), new THREE.Vector3(1, 0, 0), leaflet * 0.6, leaflet * slim, 0.1);
  for (let i = 0; i < 4; i++) {
    const a = at(i / 4);
    const d = at((i + 1) / 4).sub(a);
    L.leaf(a, d.clone().normalize(), new THREE.Vector3(1, 0, 0), d.length() * 1.05, len * 0.012, 0);
  }
  return L.build();
}

/** A short twig carrying small broad leaves in alternating pairs. */
function twig(leaves: number, len: number, leaf: number, seed: number): THREE.BufferGeometry {
  const L = new LeafGeo();
  const r = seeded(seed);
  for (let i = 0; i < leaves; i++) {
    const t = (i + 0.5) / leaves;
    const a = i * 2.4 + r();
    const dir = new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.75 - 0.25, 0.55 + r() * 0.5).normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    const base = new THREE.Vector3((r() - 0.5) * 0.3, (r() - 0.5) * 0.3, t * len);
    L.leaf(base, dir, side, leaf * (0.7 + r() * 0.6), leaf * 0.52, 0.16);
  }
  return L.build();
}

/** Tight rosette of simple leaves for shrubs and hedging. */
function rosette(count: number, len: number, wid: number, seed: number): THREE.BufferGeometry {
  const L = new LeafGeo();
  const r = seeded(seed);
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + r() * 0.6;
    const pitch = 0.25 + r() * 0.95;
    const dir = new THREE.Vector3(Math.cos(a) * Math.cos(pitch), Math.sin(pitch), Math.sin(a) * Math.cos(pitch));
    const side = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    L.leaf(new THREE.Vector3(0, i * 0.012, 0), dir, side, len * (0.75 + r() * 0.5), wid, 0.22);
  }
  return L.build();
}

function grassTuft(blades: number, h: number, seed: number): THREE.BufferGeometry {
  const L = new LeafGeo();
  const r = seeded(seed);
  for (let i = 0; i < blades; i++) {
    const a = r() * 6.283;
    const lean = 0.15 + r() * 0.55;
    const dir = new THREE.Vector3(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize();
    const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    L.leaf(new THREE.Vector3((r() - 0.5) * 0.25, 0, (r() - 0.5) * 0.25), dir, side, h * (0.5 + r() * 0.7), 0.035, 0);
  }
  return L.build();
}

const DOWN = new THREE.Vector3(0, 0, 1);

export class Plants {
  private geos = new Map<string, THREE.BufferGeometry>();

  private geo(id: string, make: () => THREE.BufferGeometry) {
    let g = this.geos.get(id);
    if (!g) this.geos.set(id, (g = make()));
    return g;
  }

  private scatter(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    key: MatKey,
    bank: MaterialBank,
    items: Array<{ m: THREE.Matrix4; tone: number }>,
    castsSky = true
  ) {
    const mesh = new THREE.InstancedMesh(geo, bank.get(key), items.length);
    const c = new THREE.Color();
    items.forEach((it, i) => {
      mesh.setMatrixAt(i, it.m);
      // Vary value and warmth a little so foliage does not read as one flat green
      c.setRGB(0.78 + it.tone * 0.5, 0.8 + it.tone * 0.36, 0.72 + it.tone * 0.3, THREE.LinearSRGBColorSpace);
      mesh.setColorAt(i, c);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (castsSky) mesh.layers.enable(SKY_CASTER_LAYER);
    mesh.userData.plant = true;
    mesh.name = `plant_${key}`;
    parent.add(mesh);
    return mesh;
  }

  /** Young street tree with spreading limbs and a loose crown of small leaves. */
  tree(parent: THREE.Object3D, wood: Layer, bank: MaterialBank, x: number, y: number, z: number, height: number, seed: number) {
    const r = seeded(seed);
    const items: Array<{ m: THREE.Matrix4; tone: number }> = [];
    const k = height / 17;

    const limb = (a: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number) => {
      const segs = depth === 0 ? 4 : 2;
      let p = a.clone();
      const d = dir.clone();
      for (let s = 0; s < segs; s++) {
        d.x += (r() - 0.5) * 0.22;
        d.z += (r() - 0.5) * 0.22;
        d.y += depth === 0 ? 0.02 : 0.07;
        d.normalize();
        const q = p.clone().addScaledVector(d, len / segs);
        const r0 = rad * (1 - (0.42 * s) / segs);
        const r1 = rad * (1 - (0.42 * (s + 1)) / segs);
        const g = new THREE.CylinderGeometry(r1, r0, p.distanceTo(q) * 1.03, depth === 0 ? 14 : 8, 1, true);
        const rot = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
        wood.add('bark', g, new THREE.Matrix4().compose(p.clone().add(q).multiplyScalar(0.5), rot, new THREE.Vector3(1, 1, 1)));
        p = q;
      }
      if (depth >= 2) {
        // Leaves fill a loose ball around the end of each limb
        const n = 26 + Math.floor(r() * 12);
        for (let i = 0; i < n; i++) {
          const az = r() * 6.283;
          const el = Math.asin(r() * 1.7 - 0.7);
          const f = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
          const quat = new THREE.Quaternion().setFromUnitVectors(DOWN, f);
          quat.multiply(new THREE.Quaternion().setFromAxisAngle(DOWN, r() * 6.283));
          const sc = (0.75 + r() * 0.5) * Math.sqrt(k);
          const reach = Math.cbrt(r()) * 1.75 * k;
          items.push({
            m: new THREE.Matrix4().compose(
              p.clone().addScaledVector(d, -r() * len * 0.4).add(new THREE.Vector3(f.x * reach, f.y * reach * 0.72, f.z * reach)),
              quat,
              new THREE.Vector3(sc, sc, sc)
            ),
            tone: r() * 0.55 + (f.y * 0.5 + 0.5) * 0.45,
          });
        }
        return;
      }
      const kids = depth === 0 ? 6 : 5;
      for (let i = 0; i < kids; i++) {
        const az = (i / kids) * 6.283 + r() * 0.9;
        const spread = depth === 0 ? 0.55 + r() * 0.4 : 0.6 + r() * 0.55;
        const nd = new THREE.Vector3(Math.cos(az) * spread, 0.62, Math.sin(az) * spread).addScaledVector(d, 0.35).normalize();
        const from = p.clone().addScaledVector(d, -len * (depth === 0 ? 0.2 : 0.35) * r());
        limb(from, nd, len * (depth === 0 ? 0.52 : 0.6) * (0.8 + r() * 0.4), rad * 0.46, depth + 1);
      }
    };
    limb(new THREE.Vector3(x, y - 0.2, z), new THREE.Vector3((r() - 0.5) * 0.16, 1, (r() - 0.5) * 0.1).normalize(), 8.2 * k, 0.33 * k, 0);
    this.scatter(parent, this.geo('twig', () => twig(16, 0.95, 0.34, 23)), 'leaf', bank, items);
  }

  /** Loose clipped shrub mass inside a box. */
  hedge(parent: THREE.Object3D, bank: MaterialBank, x: number, y: number, z: number, w: number, h: number, d: number, seed: number) {
    const r = seeded(seed);
    const items: Array<{ m: THREE.Matrix4; tone: number }> = [];
    const n = Math.round(w * d * 34 + w * h * 16);
    for (let i = 0; i < n; i++) {
      const u = r();
      const v = r();
      const mound = 0.62 + 0.38 * Math.sin(u * 9.4 + seed) * Math.sin(v * 3.1);
      const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 1.1, r() * 6.283, (r() - 0.5) * 1.1));
      const sc = 0.75 + r() * 0.55;
      items.push({
        m: new THREE.Matrix4().compose(
          new THREE.Vector3(x + u * w, y + Math.pow(r(), 0.6) * h * mound, z + v * d),
          quat,
          new THREE.Vector3(sc, sc, sc)
        ),
        tone: r() * 0.9,
      });
    }
    this.scatter(parent, this.geo('rosette', () => rosette(9, 0.36, 0.15, 5)), 'shrub', bank, items);
  }

  /** Areca-style palm in a square planter; fronds are folded up to stay inside `keep` (x0, z0, x1, z1). */
  pottedPalm(
    parent: THREE.Object3D,
    hard: Layer,
    bank: MaterialBank,
    x: number,
    y: number,
    z: number,
    height: number,
    seed: number,
    keep: [number, number, number, number]
  ) {
    const r = seeded(seed);
    const s = height * 0.29;
    const ph = s * 1.05;
    hard.box('pot', x - s / 2, y, z - s / 2, s, ph, s, { ease: 0.05 });
    hard.box('soil', x - s / 2 + 0.07, y + ph - 0.02, z - s / 2 + 0.07, s - 0.14, 0.03, s - 0.14, { ease: 0 });
    const items: Array<{ m: THREE.Matrix4; tone: number }> = [];
    const n = 19;
    for (let i = 0; i < n; i++) {
      const az = i * 2.4 + r() * 0.5;
      let el = 0.6 + r() * 0.75;
      let sc = (height / 5) * (0.7 + r() * 0.4);
      const out = () => {
        const reach = Math.cos(el) * 3.1 * sc + 0.45;
        const tx = x + Math.cos(az) * reach;
        const tz = z + Math.sin(az) * reach;
        return tx < keep[0] || tx > keep[2] || tz < keep[1] || tz > keep[3];
      };
      for (let k = 0; k < 9 && out(); k++) {
        el = Math.min(1.45, el + 0.12);
        sc *= 0.94;
      }
      const f = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
      const base = new THREE.Vector3(x + (r() - 0.5) * 0.25, y + ph + 0.02, z + (r() - 0.5) * 0.25);
      const stem = base.clone().addScaledVector(f, height * 0.12).add(new THREE.Vector3(0, height * 0.12, 0));
      hard.bar('shrub', base, stem, 0.035, 0.035);
      const quat = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().lookAt(new THREE.Vector3(), f.clone().negate(), new THREE.Vector3(0, 1, 0))
      );
      items.push({ m: new THREE.Matrix4().compose(stem, quat, new THREE.Vector3(sc, sc, sc)), tone: r() });
    }
    this.scatter(parent, this.geo('palm', () => pinnateFrond(26, 3.1, 0.95, 0.3, 0.085)), 'palm', bank, items);
  }

  grass(parent: THREE.Object3D, bank: MaterialBank, spots: Array<[x: number, y: number, z: number, scale: number]>, seed: number) {
    const r = seeded(seed);
    const items = spots.map(([x, y, z, s]) => {
      const sc = s * (0.6 + r() * 0.8);
      return {
        m: new THREE.Matrix4().compose(
          new THREE.Vector3(x, y, z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.283),
          new THREE.Vector3(sc, sc, sc)
        ),
        tone: r() * 0.8 - 0.1,
      };
    });
    const mesh = this.scatter(parent, this.geo('tuft', () => grassTuft(9, 0.75, 3)), 'grass', bank, items, false);
    mesh.castShadow = false;
  }

  dispose() {
    this.geos.forEach((g) => g.dispose());
    this.geos.clear();
  }
}
