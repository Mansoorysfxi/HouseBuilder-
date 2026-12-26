export type FloorId = 'ground' | 'first' | 'third';

export type RoomType =
  | 'bedroom'
  | 'living'
  | 'guest'
  | 'kitchen'
  | 'bath'
  | 'dress'
  | 'porch'
  | 'terrace'
  | 'stairs'
  | 'open'
  | 'storage'
  | 'rooftop';

export type FloorFinishId =
  | 'porcelain-cream'
  | 'porcelain-grey'
  | 'marble-carrara'
  | 'wood-oak'
  | 'wood-walnut'
  | 'terrazzo'
  | 'outdoor-paver'
  | 'anti-slip-tile'
  | 'concrete-screed';

export type CeilingStyleId =
  | 'plain-gypsum'
  | 'cove-led'
  | 'wood-slats'
  | 'exposed-concrete'
  | 'open-sky';

export interface Room {
  id: string;
  name: string;
  type: RoomType;
  /** Feet from left plot boundary (0..plotWidthFt) */
  x: number;
  /** Feet from back plot boundary (0..plotDepthFt) */
  y: number;
  /** Width along X axis (feet) */
  w: number;
  /** Depth along Y axis (feet) */
  h: number;
  floorFinish: FloorFinishId;
  wallColor: string;
  ceilingStyle: CeilingStyleId;
  isEnclosed: boolean;
  notes?: string;
}

export type OpeningKind =
  | 'door'
  | 'double-door'
  | 'sliding-door'
  | 'window'
  | 'arch'
  | 'gate';

export interface Opening {
  id: string;
  kind: OpeningKind;
  orientation: 'horizontal' | 'vertical';
  /** Center X in feet */
  x: number;
  /** Center Y in feet */
  y: number;
  /** Width along wall in feet */
  width: number;
  /** Height in feet (for 3D extrusion) */
  height: number;
  /** Sill height from floor slab in feet */
  sillHeight: number;
  /** Door swing direction (+1 or -1 perpendicular to wall) */
  swingDir: 1 | -1;
  /** Hinge position along the opening */
  hingeSide: 'start' | 'end';
  label?: string;
}

export interface FloorPlan {
  id: FloorId;
  label: string;
  shortLabel: string;
  ceilingHeightFt: number;
  slabThicknessFt: number;
  referenceImage?: string;
  rooms: Room[];
  openings: Opening[];
}

export type AccentMaterial =
  | 'plaster'
  | 'travertine'
  | 'exposed-brick'
  | 'wood-slats'
  | 'dark-stone'
  | 'concrete-grooved';

export type GroundRightWallStyle =
  | 'twin-arches-brick'
  | 'twin-arches-plaster'
  | 'twin-arches-lit'
  | 'modern-slats'
  | 'stone-cladding'
  | 'clean-planter';

export type PorchGateStyle =
  | 'vertical-black-slats'
  | 'horizontal-slats'
  | 'cnc-geometric'
  | 'wood-metal'
  | 'minimal-solid'
  | 'vertical-bars';

export type TerraceRailingStyle =
  | 'low-wall-side-bars'
  | 'low-wall-horizontal-side-bars'
  | 'glass-black'
  | 'glass-frosted'
  | 'horizontal-bars'
  | 'cnc-panel'
  | 'solid-parapet-glass';

export type StairWindowStyle =
  | 'grand-mumty-arch'
  | 'grand-mumty-arch-louvers'
  | 'tall-glass'
  | 'louvered-screen'
  | 'horizontal-slits'
  | 'arched-glass'
  | 'breeze-blocks';

export type RoofParapetStyle =
  | 'solid-boundary-wall'
  | 'solid-coping'
  | 'parapet-with-glass'
  | 'parapet-with-louvers'
  | 'stepped-modern';

export type RoofPergolaStyle =
  | 'none'
  | 'wood-pergola'
  | 'metal-canopy'
  | 'concrete-hood';

export type MumtyDesignStyle =
  | 'arched-crown'
  | 'flush-modern'
  | 'cantilever-hood'
  | 'brick-feature'
  | 'slatted-box';

export interface FacadeConfig {
  styleName: string;
  primaryWallColor: string;
  secondaryWallColor: string;
  trimColor: string;
  accentMaterial: AccentMaterial;
  accentColor: string;
  accentZone: 'stair-tower' | 'center-pier' | 'terrace-frame' | 'full-accent';
  groundRightWall: GroundRightWallStyle;
  /** Feedback #1: Intermediate pillar splitting left car gate & right stairs gate */
  splitDoubleGates: boolean;
  /** Feedback #13: fixed steel bars closing the space between the gates and the slab */
  gateGrille: boolean;
  porchGateStyle: PorchGateStyle;
  porchGateColor: string;
  porchGateAccentColor: string;
  porchGateOpen: boolean;
  stairsGateOpen: boolean;
  /** Feedback #3: 1st floor terrace low wall (~3ft) + black rectangular side bars */
  terraceRailing: TerraceRailingStyle;
  terraceWallHeightFt: number;
  terraceBarColor: string;
  terraceCeilingFinish: 'white-plaster' | 'teak-wood' | 'dark-slats';
  /** Feedback #2: Tall grand arch spanning 1st floor stairwell up into mumty */
  stairWindowStyle: StairWindowStyle;
  windowFrameColor: string;
  glassTint: 'clear-blue' | 'smoked-grey' | 'bronze-warm';
  /** Feedback #4: Solid masonry boundary wall on 3rd floor (no terrace/pergola) */
  roofParapetStyle: RoofParapetStyle;
  roofBoundaryHeightFt: number;
  roofPergola: RoofPergolaStyle;
  mumtyDesign: MumtyDesignStyle;
  lighting: {
    enabled: boolean;
    coveLeds: boolean;
    wallSconces: boolean;
    archUplights: boolean;
    warmColor: string;
  };
  showContext: {
    neighborWall: boolean;
    streetTree: boolean;
    planterBox: boolean;
    houseNumber: string;
  };
}

export interface HouseMeta {
  name: string;
  plotWidthFt: number;
  plotDepthFt: number;
  marla: number;
  location: string;
  architect: string;
  plinthHeightFt: number;
  exteriorWallFt: number;
  interiorWallFt: number;
  updatedAt: string;
}

export interface HouseDesign {
  schemaVersion: '1.0.0';
  feedbackRevision?: number;
  meta: HouseMeta;
  floors: Record<FloorId, FloorPlan>;
  facade: FacadeConfig;
}

export type TimeOfDay = 'day' | 'golden' | 'night';

export type EditorTool = 'select' | 'add-room' | 'add-door' | 'add-window';

export type ViewMode = 'model3d' | 'split' | 'plan' | 'elevation' | 'reference';
