import { FloorFinishId, RoomType } from '../types/house';

/** Convert decimal feet (e.g., 9.4167) to architectural string like 9'-5" */
export function formatFeetInches(feet: number): string {
  const safe = Math.max(0, feet);
  let wholeFeet = Math.floor(safe);
  let inches = Math.round((safe - wholeFeet) * 12);
  if (inches === 12) {
    wholeFeet += 1;
    inches = 0;
  }
  return `${wholeFeet}'-${inches}"`;
}

export function formatArea(w: number, h: number): string {
  return `${Math.round(w * h)} sq ft`;
}

/** Snap a foot measurement to nearest increment (default 0.25 ft = 3 in, or 0.5 ft = 6 in) */
export function snapFeet(val: number, step = 0.25): number {
  return Math.round(val / step) * step;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export const ROOM_TYPE_META: Record<
  RoomType,
  { label: string; tint: string; defaultEnclosed: boolean }
> = {
  bedroom: {
    label: 'Bedroom',
    tint: '#ffffff',
    defaultEnclosed: true,
  },
  living: {
    label: 'Living room',
    tint: '#ffffff',
    defaultEnclosed: true,
  },
  guest: {
    label: 'Guest room',
    tint: '#ffffff',
    defaultEnclosed: true,
  },
  kitchen: {
    label: 'Kitchen',
    tint: '#f7faf9',
    defaultEnclosed: true,
  },
  bath: {
    label: 'Bathroom',
    tint: '#e8f1f0',
    defaultEnclosed: true,
  },
  dress: {
    label: 'Dressing',
    tint: '#f1f4f3',
    defaultEnclosed: true,
  },
  porch: {
    label: 'Car porch',
    tint: '#eef1ef',
    defaultEnclosed: false,
  },
  terrace: {
    label: 'Terrace',
    tint: '#eaf1e8',
    defaultEnclosed: false,
  },
  stairs: {
    label: 'Staircase',
    tint: '#f7faf9',
    defaultEnclosed: true,
  },
  open: {
    label: 'Open to sky (OTS)',
    tint: '#dde5e3',
    defaultEnclosed: false,
  },
  storage: {
    label: 'Wardrobe',
    tint: '#f1f4f3',
    defaultEnclosed: true,
  },
  rooftop: {
    label: 'Open roof',
    tint: '#eef1ef',
    defaultEnclosed: false,
  },
};

export const FLOOR_FINISHES: Record<
  FloorFinishId,
  { label: string; color: string; patternColor: string; description: string }
> = {
  'porcelain-cream': {
    label: 'Cream Porcelain (24×24")',
    color: '#e9dfd1',
    patternColor: '#d4c6b2',
    description: 'Warm matte large-format tiles',
  },
  'porcelain-grey': {
    label: 'Warm Grey Porcelain',
    color: '#c7c5c0',
    patternColor: '#adaba5',
    description: 'Modern concrete-look tiles',
  },
  'marble-carrara': {
    label: 'White Carrara Marble',
    color: '#f1f2f0',
    patternColor: '#d0d5db',
    description: 'Polished white veined marble',
  },
  'wood-oak': {
    label: 'Natural Oak Wood',
    color: '#c79c6d',
    patternColor: '#a87d4e',
    description: 'Warm oak plank laminate/wood',
  },
  'wood-walnut': {
    label: 'Dark Walnut Plank',
    color: '#7a573d',
    patternColor: '#5c3f2a',
    description: 'Rich dark wood finish',
  },
  terrazzo: {
    label: 'Speckled Terrazzo',
    color: '#ddd7cd',
    patternColor: '#9e9589',
    description: 'Classic aggregate stone terrazzo',
  },
  'outdoor-paver': {
    label: 'Tuff / Exterior Paver',
    color: '#9c9790',
    patternColor: '#7a756e',
    description: 'Heavy-duty car porch & terrace pavers',
  },
  'anti-slip-tile': {
    label: 'Anti-Slip Bath Tile',
    color: '#b7c7c9',
    patternColor: '#8ea3a6',
    description: 'Matte textured ceramic wet-area tile',
  },
  'concrete-screed': {
    label: 'Roof Weather-Shield Tile',
    color: '#b8a99a',
    patternColor: '#99897a',
    description: 'Heat-reflective roof insulation tile',
  },
};
