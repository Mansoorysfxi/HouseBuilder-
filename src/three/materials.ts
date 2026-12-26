import * as THREE from 'three';
import { AccentMaterial, FacadeConfig, FloorFinishId } from '../types/house';
import { RecipeId, TextureLab } from './textureLab';
import { PatchOptions, patchMaterial } from './skyLight';

/**
 * Named material slots used by the geometry builders.
 * `paint:#rrggbb` (interior wall paint) and `floor:<finish>` are created on demand.
 */
export type MatKey =
  | 'wall'
  | 'wall2'
  | 'trim'
  | 'accent'
  | 'archWall'
  | 'brick'
  | 'gate'
  | 'gateBack'
  | 'gateAccent'
  | 'bar'
  | 'frame'
  | 'glass'
  | 'glassFrost'
  | 'glassClear'
  | 'door'
  | 'timberDark'
  | 'timberLight'
  | 'soffit'
  | 'white'
  | 'cut'
  | 'concrete'
  | 'plinth'
  | 'street'
  | 'sidewalk'
  | 'ground'
  | 'neighbor'
  | 'neighborTrim'
  | 'bark'
  | 'leaf'
  | 'shrub'
  | 'palm'
  | 'grass'
  | 'chrome'
  | 'ceramic'
  | 'pot'
  | 'soil'
  | 'roofTile'
  | 'plaque'
  | 'lamp'
  | 'lampIn'
  | 'sofa'
  | 'linen'
  | 'throw'
  | 'rug'
  | 'granite'
  | 'cabinet'
  | 'black'
  | 'tank'
  | 'marble'
  | `paint:${string}`
  | `floor:${string}`;

interface Spec {
  tex?: RecipeId;
  color?: THREE.ColorRepresentation;
  rough?: number;
  metal?: number;
  bump?: number;
  patch?: PatchOptions;
  extra?: (m: THREE.MeshStandardMaterial) => void;
}

const FLOORS: Record<FloorFinishId, Spec> = {
  'porcelain-cream': { tex: 'porcelain', color: '#e6dccb' },
  'porcelain-grey': { tex: 'porcelain', color: '#bdbab4' },
  'marble-carrara': { tex: 'marble', color: '#f4f4f2' },
  'wood-oak': { tex: 'planks', color: '#c39a68' },
  'wood-walnut': { tex: 'planks', color: '#74492d' },
  terrazzo: { tex: 'terrazzo', color: '#eee8dd' },
  'outdoor-paver': { tex: 'paver', color: '#b5aca0' },
  'anti-slip-tile': { tex: 'smallTile', color: '#b4c1c2' },
  'concrete-screed': { tex: 'roofTile', color: '#c9b9a4' },
};

const ACCENT_TEX: Record<AccentMaterial, RecipeId> = {
  plaster: 'plaster',
  travertine: 'travertine',
  'exposed-brick': 'brick',
  'wood-slats': 'slats',
  'dark-stone': 'ledger',
  'concrete-grooved': 'grooved',
};

const GLASS: Record<FacadeConfig['glassTint'], { color: string; opacity: number }> = {
  'smoked-grey': { color: '#10161b', opacity: 0.42 },
  'bronze-warm': { color: '#2a1a0f', opacity: 0.46 },
  'clear-blue': { color: '#1d3a48', opacity: 0.24 },
};

const texel = (r: number, g: number, b: number) => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  t.userData.flat = true;
  t.needsUpdate = true;
  return t;
};
const FLAT = { white: texel(255, 255, 255), normal: texel(128, 128, 255) };

export class MaterialBank {
  private mats = new Map<string, THREE.MeshStandardMaterial>();
  private facade!: FacadeConfig;
  private lit = false;
  /** Room lamps burn after dark, and by day only while someone is inside */
  private roomsLit = false;
  private plaqueTex: THREE.CanvasTexture | null = null;
  private plaqueText = '';

  constructor(private lab: TextureLab) {}

  get(key: MatKey): THREE.MeshStandardMaterial {
    let m = this.mats.get(key);
    if (!m) {
      m = this.create(key);
      m.name = key;
      this.mats.set(key, m);
      if (this.facade) this.tint(key, m);
    }
    return m;
  }

  /** Repaint every facade-driven slot in place. No geometry or shader work involved. */
  applyFacade(facade: FacadeConfig, lit: boolean, roomsLit = lit) {
    this.facade = facade;
    this.lit = lit;
    this.roomsLit = roomsLit;
    this.mats.forEach((m, k) => this.tint(k as MatKey, m));
  }

  private make(s: Spec): THREE.MeshStandardMaterial {
    const params = { color: s.color ?? '#ffffff', roughness: s.rough ?? 1, metalness: s.metal ?? 0 };
    const m = s.patch?.glass ? new THREE.MeshPhysicalMaterial(params) : new THREE.MeshStandardMaterial(params);
    if (s.tex) this.setTex(m, s.tex, s.bump ?? 1);
    else if (!s.patch?.glass) {
      // Untextured slots get 1x1 maps so they run the same program as everything else
      m.map = FLAT.white;
      m.normalMap = FLAT.normal;
      m.roughnessMap = FLAT.white;
    }
    // Thin walls and slabs must block the sun from both sides or light leaks into corners
    m.shadowSide = THREE.DoubleSide;
    s.extra?.(m);
    return patchMaterial(m, s.patch ?? {});
  }

  private setTex(m: THREE.MeshStandardMaterial, tex: RecipeId, bump = 1) {
    if (m.userData.tex === tex) return;
    const maps = this.lab.get(tex);
    m.map = maps.map;
    m.normalMap = maps.normalMap;
    m.roughnessMap = maps.roughnessMap;
    m.normalScale.set(bump, bump);
    m.userData.tex = tex;
  }

  private create(key: MatKey): THREE.MeshStandardMaterial {
    if (key.startsWith('paint:')) {
      return this.make({ tex: 'plaster', color: key.slice(6), bump: 0.6 });
    }
    if (key.startsWith('floor:')) {
      return this.make(FLOORS[key.slice(6) as FloorFinishId] ?? FLOORS['porcelain-cream']);
    }
    const steel = (rough: number): Spec => ({ tex: 'brushed', metal: 0.55, rough });
    switch (key) {
      case 'wall':
        return this.make({ tex: 'plaster', patch: { weather: 1 } });
      case 'wall2':
        return this.make({ tex: 'plaster', patch: { weather: 0.6 } });
      case 'trim':
        return this.make({ tex: 'plaster', rough: 0.8, patch: { weather: 0.7 } });
      case 'accent':
        return this.make({ tex: 'travertine', patch: { weather: 0.7 } });
      case 'archWall':
        return this.make({ tex: 'plaster', patch: { weather: 0.8 } });
      case 'brick':
        return this.make({ tex: 'brick', patch: { weather: 0.7 } });
      case 'gate':
        return this.make(steel(0.92));
      case 'gateBack':
        return this.make({ ...steel(1.1), color: '#0b0d10' });
      case 'gateAccent':
        return this.make({ tex: 'timber' });
      case 'bar':
        return this.make(steel(0.85));
      case 'frame':
        return this.make(steel(0.85));
      case 'glass':
      case 'glassClear':
      case 'glassFrost': {
        const m = this.make({
          rough: key === 'glassFrost' ? 0.55 : 0.02,
          patch: { glass: true },
          extra: (p) => {
            (p as THREE.MeshPhysicalMaterial).ior = 1.85;
            p.transparent = true;
            p.premultipliedAlpha = true;
            p.depthWrite = false;
            p.fog = false;
            p.side = THREE.DoubleSide;
          },
        });
        if (key === 'glassClear') {
          m.color.set('#a9c4bf');
          m.opacity = 0.07;
        }
        if (key === 'glassFrost') {
          m.color.set('#dfe8ea');
          m.opacity = 0.62;
        }
        m.userData.noCast = true;
        return m;
      }
      case 'door':
        return this.make({ tex: 'timber', color: '#7d5136', rough: 1 });
      case 'timberDark':
        return this.make({ tex: 'timber', color: '#4a2c1b' });
      case 'timberLight':
        return this.make({ tex: 'timber', color: '#b98a5c' });
      case 'soffit':
        return this.make({ tex: 'slats' });
      case 'white':
        return this.make({ tex: 'plaster', color: '#f3f1ec', bump: 0.4 });
      case 'cut':
        return this.make({ color: '#2b3233', rough: 0.95 });
      case 'concrete':
        return this.make({ tex: 'concrete', color: '#a7a198' });
      case 'plinth':
        return this.make({ tex: 'granite', color: '#8d8880', rough: 2.6, patch: { weather: 0.8 } });
      case 'street':
        return this.make({ tex: 'street', patch: { untile: true } });
      case 'sidewalk':
        return this.make({ tex: 'paver', color: '#c4b8a8', patch: { weather: 0.4 } });
      case 'ground':
        return this.make({ tex: 'ground', patch: { untile: true } });
      case 'neighbor':
        return this.make({ tex: 'concrete', color: '#b3aea6', patch: { weather: 1 } });
      case 'neighborTrim':
        return this.make({ tex: 'concrete', color: '#8d8880', patch: { weather: 0.8 } });
      case 'bark':
        return this.make({ tex: 'bark' });
      case 'leaf':
      case 'shrub':
      case 'palm':
      case 'grass': {
        const color = { leaf: '#5d7a3a', shrub: '#3f5f33', palm: '#4f7036', grass: '#85814e' }[key];
        return this.make({
          color,
          rough: key === 'grass' ? 0.9 : 0.52,
          patch: { leaf: true },
          extra: (p) => (p.side = THREE.DoubleSide),
        });
      }
      case 'chrome':
        return this.make({ color: '#d5d8db', rough: 0.22, metal: 1 });
      case 'ceramic':
        return this.make({ color: '#f4f4f1', rough: 0.12 });
      case 'pot':
        return this.make({ tex: 'concrete', color: '#5b5e5e', bump: 0.6 });
      case 'soil':
        return this.make({ tex: 'bark', color: '#7a6654' });
      case 'roofTile':
        return this.make({ tex: 'roofTile', color: '#c7b7a2', patch: { weather: 0.7 } });
      case 'plaque':
        return this.make({ rough: 0.35, metal: 0.2 });
      case 'lamp':
      case 'lampIn': {
        const m = this.make({ color: '#fff4e2', rough: 0.4 });
        m.userData.noCast = true;
        return m;
      }
      case 'sofa':
        return this.make({ tex: 'fabric', color: '#7d8583' });
      case 'linen':
        return this.make({ tex: 'fabric', color: '#efebe3', bump: 0.4 });
      case 'throw':
        return this.make({ tex: 'fabric', color: '#4d6f6b' });
      case 'rug':
        return this.make({ tex: 'fabric', color: '#c9bca8', bump: 1.4 });
      case 'granite':
        return this.make({ tex: 'granite' });
      case 'cabinet':
        return this.make({ tex: 'plaster', color: '#dcdcd6', rough: 0.5, bump: 0.15 });
      case 'black':
        return this.make({ color: '#111315', rough: 0.24 });
      case 'tank':
        return this.make({ color: '#dfe3e4', rough: 0.42 });
      case 'marble':
        return this.make({ tex: 'marble', color: '#f2f1ee' });
      default:
        return this.make({ color: '#ff00ff' });
    }
  }

  private tint(key: MatKey, m: THREE.MeshStandardMaterial) {
    const f = this.facade;
    switch (key) {
      case 'wall':
        m.color.set(f.primaryWallColor);
        break;
      case 'wall2':
        m.color.set(f.secondaryWallColor);
        break;
      case 'trim':
        m.color.set(f.trimColor);
        break;
      case 'accent':
        this.setTex(m, ACCENT_TEX[f.accentMaterial] ?? 'plaster');
        // The brick recipe carries its own colours
        m.color.set(f.accentMaterial === 'exposed-brick' ? '#ffffff' : f.accentColor);
        break;
      case 'archWall':
        if (f.groundRightWall === 'twin-arches-brick') {
          this.setTex(m, 'brick');
          m.color.set('#ffffff');
        } else if (f.groundRightWall === 'stone-cladding') {
          this.setTex(m, 'ledger');
          m.color.set(f.accentMaterial === 'dark-stone' ? f.accentColor : '#6d6a66');
        } else {
          this.setTex(m, 'plaster');
          m.color.set(f.primaryWallColor);
        }
        break;
      case 'gate':
        m.color.set(f.porchGateColor || '#24282f');
        break;
      case 'gateAccent':
        m.color.set(f.porchGateAccentColor || '#9e6638');
        break;
      case 'bar':
        m.color.set(f.terraceBarColor || '#16181c');
        break;
      case 'frame':
        m.color.set(f.windowFrameColor || '#1a1d21');
        break;
      case 'glass': {
        const g = GLASS[f.glassTint] ?? GLASS['smoked-grey'];
        m.color.set(g.color);
        m.opacity = g.opacity;
        break;
      }
      case 'soffit':
        this.setTex(m, f.terraceCeilingFinish === 'white-plaster' ? 'plaster' : 'slats');
        m.color.set(
          f.terraceCeilingFinish === 'white-plaster'
            ? '#f1eee8'
            : f.terraceCeilingFinish === 'dark-slats'
              ? '#43464a'
              : '#a9784d'
        );
        break;
      case 'lamp':
        m.emissive.set(f.lighting.warmColor || '#ffcb77');
        m.emissiveIntensity = this.lit ? 14 : 0;
        break;
      case 'lampIn':
        m.emissive.set('#ffe9d2');
        m.emissiveIntensity = this.roomsLit ? 9 : 0;
        break;
      case 'plaque':
        this.drawPlaque(m);
        break;
    }
  }

  private drawPlaque(m: THREE.MeshStandardMaterial) {
    const text = this.facade.showContext.houseNumber || '';
    if (!this.plaqueTex || this.plaqueText !== text) {
      this.plaqueTex?.dispose();
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#17191b';
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = '#ece6da';
      ctx.font = `600 ${text.length > 5 ? 96 : 138}px Archivo, Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 256, 138);
      this.plaqueTex = new THREE.CanvasTexture(c);
      this.plaqueTex.colorSpace = THREE.SRGBColorSpace;
      this.plaqueTex.anisotropy = 8;
      this.plaqueText = text;
      m.map = this.plaqueTex;
      if (!m.emissiveMap) m.needsUpdate = true;
      m.emissiveMap = this.plaqueTex;
    }
    m.emissive.set(this.lit ? '#ffdca8' : '#000000');
    m.emissiveIntensity = this.lit ? 1.4 : 0;
  }

  forEach(fn: (m: THREE.MeshStandardMaterial) => void) {
    this.mats.forEach(fn);
  }

  dispose() {
    this.mats.forEach((m) => m.dispose());
    this.mats.clear();
    this.plaqueTex?.dispose();
  }
}
