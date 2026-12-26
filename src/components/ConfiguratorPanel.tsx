import React, { useEffect, useMemo, useRef } from 'react';
import { ArrowLeft, Copy, Download, FlipHorizontal2, PersonStanding, RotateCcw, RotateCw, Trash2, Upload, X } from 'lucide-react';
import {
  AccentMaterial,
  CeilingStyleId,
  FacadeConfig,
  FloorFinishId,
  FloorId,
  GroundRightWallStyle,
  HouseDesign,
  MumtyDesignStyle,
  Opening,
  OpeningKind,
  PorchGateStyle,
  RoofParapetStyle,
  RoofPergolaStyle,
  Room,
  RoomType,
  StairWindowStyle,
  TerraceRailingStyle,
} from '../types/house';
import { FACADE_PRESETS, THIRD_FLOOR_LAYOUTS } from '../data/defaultHouse';
import { FLOOR_FINISHES, formatArea, formatFeetInches, ROOM_TYPE_META } from '../utils/units';
import { Place, canVisit } from '../utils/rooms';
import { FacadeThumb, GateThumb, GroundWallThumb, materialBackground, ParapetThumb, RailingThumb, StairThumb } from './thumbs';
import { Choice, Field, NumberField, Range, Swatches, Tiles, Toggle } from './ui';
import { PUBLISHED } from '../utils/published';

export type PanelTab = 'styles' | 'facade' | 'inspector' | 'export';

export type FacadeSection = 'walls' | 'stone' | 'gates' | 'arches' | 'terrace' | 'stair' | 'roof' | 'lights' | 'street';

interface ConfiguratorPanelProps {
  design: HouseDesign;
  activeFloor: FloorId;
  onSelectFloor: (floor: FloorId) => void;
  activeTab: PanelTab;
  onChangeTab: (tab: PanelTab) => void;
  /** Exterior section to bring into view; `n` changes on every request */
  focus: { section: FacadeSection; n: number } | null;
  selectedItem: { kind: 'room' | 'opening'; id: string } | null;
  onSelectItem: (item: { kind: 'room' | 'opening'; id: string } | null) => void;
  /** Show a room from the inside in 3D */
  onStepInside: (p: Place) => void;
  /** Already standing in the selected room */
  inside: boolean;
  /** On a phone the panel is a sheet that has to be put away again... */
  onClose?: () => void;
  /** ...and holds what there is no room for in the bar */
  onStartOver?: () => void;
  onUpdateFacade: (patch: Partial<FacadeConfig>) => void;
  onApplyPreset: (presetKey: string) => void;
  onApplyThirdFloorLayout: (layoutKey: string) => void;
  onUpdateRoom: (floor: FloorId, roomId: string, patch: Partial<Room>) => void;
  onDeleteRoom: (floor: FloorId, roomId: string) => void;
  onUpdateOpening: (floor: FloorId, openingId: string, patch: Partial<Opening>) => void;
  onDeleteOpening: (floor: FloorId, openingId: string) => void;
  onUpdateFloorHeight: (floor: FloorId, ceilingHeightFt: number) => void;
  onImportDesign: (jsonText: string) => void;
  onNotify: (msg: string) => void;
}

const WALL_PAINT: Array<[string, string]> = [
  ['#ede6da', 'Warm cream'],
  ['#f3eadb', 'Ivory'],
  ['#f0f1f2', 'Off-white'],
  ['#dfd8cd', 'Sand'],
  ['#d2c7b8', 'Stone beige'],
  ['#b8b2a6', 'Mushroom'],
  ['#6c727a', 'Slate grey'],
  ['#383c42', 'Charcoal'],
];
const TRIM_PAINT: Array<[string, string]> = [
  ['#302e2b', 'Espresso'],
  ['#1c2026', 'Black'],
  ['#23272e', 'Graphite'],
  ['#4a4540', 'Umber'],
  ['#7a736a', 'Taupe'],
  ['#d9cfc0', 'Sandstone'],
  ['#f3f1ec', 'White'],
];
const STONE_TINT: Array<[string, string]> = [
  ['#d6c4ab', 'Classic travertine'],
  ['#d4be9e', 'Honey'],
  ['#9c663b', 'Teak'],
  ['#7a5638', 'Walnut'],
  ['#a34d34', 'Terracotta'],
  ['#484e56', 'Slate'],
  ['#3d3a37', 'Basalt'],
  ['#2c3138', 'Black stone'],
];
const METAL: Array<[string, string]> = [
  ['#16181c', 'Matte black'],
  ['#24282f', 'Charcoal'],
  ['#3b414c', 'Gunmetal'],
  ['#5b5048', 'Bronze'],
  ['#9e6638', 'Wood tone'],
  ['#c9a157', 'Brass'],
];
const ROOM_PAINT: Array<[string, string]> = [
  ['#f7f4ef', 'Soft white'],
  ['#f5f2ec', 'Warm white'],
  ['#edf1f2', 'Cool white'],
  ['#e8e2d8', 'Linen'],
  ['#dbe3e0', 'Pale sage'],
  ['#e3dfe8', 'Pale lilac'],
  ['#3c4452', 'Ink blue'],
];

const FLOORS: Array<[FloorId, string]> = [
  ['ground', 'Ground'],
  ['first', '1st'],
  ['third', '3rd'],
];

const Section: React.FC<{ id?: FacadeSection; title: string; children: React.ReactNode }> = ({ id, title, children }) => (
  <section className="group" data-section={id}>
    <h3>{title}</h3>
    {children}
  </section>
);

export const ConfiguratorPanel: React.FC<ConfiguratorPanelProps> = ({
  design,
  activeFloor,
  onSelectFloor,
  activeTab,
  onChangeTab,
  focus,
  selectedItem,
  onSelectItem,
  onStepInside,
  inside,
  onClose,
  onStartOver,
  onUpdateFacade: set,
  onApplyPreset,
  onApplyThirdFloorLayout,
  onUpdateRoom,
  onDeleteRoom,
  onUpdateOpening,
  onDeleteOpening,
  onUpdateFloorHeight,
  onImportDesign,
  onNotify,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const floor = design.floors[activeFloor];
  const f = design.facade;

  const room = selectedItem?.kind === 'room' ? (floor.rooms.find((r) => r.id === selectedItem.id) ?? null) : null;
  const opening = selectedItem?.kind === 'opening' ? (floor.openings.find((o) => o.id === selectedItem.id) ?? null) : null;

  // A surface was clicked in 3D: bring its controls into view and mark them briefly
  useEffect(() => {
    if (!focus || activeTab !== 'facade') return;
    const el = bodyRef.current?.querySelector<HTMLElement>(`[data-section="${focus.section}"]`);
    if (!el) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }, [focus, activeTab]);

  useEffect(() => {
    if (activeTab === 'inspector') bodyRef.current?.scrollTo({ top: 0 });
  }, [selectedItem, activeTab]);

  const stats = useMemo(() => {
    const area = (rooms: Room[]) => Math.round(rooms.reduce((s, r) => s + r.w * r.h, 0));
    const perFloor = FLOORS.map(([id]) => {
      const fl = design.floors[id];
      return {
        id,
        label: fl.shortLabel,
        covered: area(fl.rooms.filter((r) => r.isEnclosed)),
        open: area(fl.rooms.filter((r) => !r.isEnclosed)),
        height: fl.ceilingHeightFt,
      };
    });
    const { ground, first, third } = design.floors;
    return {
      perFloor,
      covered: perFloor.reduce((s, p) => s + p.covered, 0),
      height:
        design.meta.plinthHeightFt +
        ground.ceilingHeightFt +
        ground.slabThicknessFt +
        first.ceilingHeightFt +
        first.slabThicknessFt +
        third.ceilingHeightFt,
    };
  }, [design]);

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(design, null, 2));
      onNotify('Design copied');
    } catch {
      onNotify('Your browser blocked copying. Use Download instead.');
    }
  };

  const downloadJson = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(design, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `house-design-3marla-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const editRoom = (patch: Partial<Room>) => room && onUpdateRoom(activeFloor, room.id, patch);
  const editOpening = (patch: Partial<Opening>) => opening && onUpdateOpening(activeFloor, opening.id, patch);

  const floorTabs = (
    <div className="segmented" role="group" aria-label="Floor">
      {FLOORS.map(([id, name]) => (
        <button key={id} type="button" className={id === activeFloor ? 'on' : ''} aria-pressed={id === activeFloor} onClick={() => onSelectFloor(id)}>
          {name}
        </button>
      ))}
    </div>
  );

  return (
    <aside className="panel" aria-label="Design options">
      <div className="panel-tabs" role="tablist">
        {(
          [
            ['styles', 'Styles'],
            ['facade', 'Exterior'],
            ['inspector', 'Rooms'],
            ['export', 'Project'],
          ] as Array<[PanelTab, string]>
        ).map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={activeTab === id} onClick={() => onChangeTab(id)}>
            {name}
          </button>
        ))}
        {onClose && (
          <span className="panel-close" role="none">
            <button type="button" className="btn quiet square" onClick={onClose} aria-label="Close options">
              <X size={20} />
            </button>
          </span>
        )}
      </div>

      <div className="panel-body" ref={bodyRef} key={activeTab === 'inspector' ? 'inspector' : activeTab}>
        {activeTab === 'styles' && (
          <>
            <Section title="Whole-house styles">
              <div className="presets">
                {Object.entries(FACADE_PRESETS).map(([key, p]) => {
                  const on = f.styleName === p.config.styleName;
                  return (
                    <button key={key} type="button" className={`preset ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onApplyPreset(key)}>
                      <span className="preset-art">
                        <FacadeThumb facade={p.config} />
                      </span>
                      <span className="preset-name">{p.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="note">A style changes colours, gates, railings and windows. Your floor plans and house number stay as they are.</p>
            </Section>
            <Section title="3rd floor layout">
              <div className="rows">
                {Object.entries(THIRD_FLOOR_LAYOUTS).map(([key, l]) => (
                  <button key={key} type="button" className="row-btn" onClick={() => onApplyThirdFloorLayout(key)}>
                    <strong>{l.name}</strong>
                    <span>{l.description}</span>
                  </button>
                ))}
              </div>
              <p className="note">This replaces the rooms on the 3rd floor. Undo brings them back.</p>
            </Section>
          </>
        )}

        {activeTab === 'facade' && (
          <>
            <Section id="walls" title="Walls and trim">
              <Swatches label="Wall paint" value={f.primaryWallColor} options={WALL_PAINT} onChange={(c) => set({ primaryWallColor: c })} />
              <Swatches label="Porch and terrace walls" value={f.secondaryWallColor} options={WALL_PAINT} onChange={(c) => set({ secondaryWallColor: c })} />
              <Swatches label="Slab bands and coping" value={f.trimColor} options={TRIM_PAINT} onChange={(c) => set({ trimColor: c })} />
            </Section>

            <Section id="stone" title="Feature cladding">
              <Tiles<AccentMaterial>
                label="Material"
                value={f.accentMaterial}
                options={[
                  ['travertine', 'Travertine'],
                  ['exposed-brick', 'Red brick'],
                  ['wood-slats', 'Wood slats'],
                  ['dark-stone', 'Slate stone'],
                  ['concrete-grooved', 'Grooved concrete'],
                  ['plaster', 'Plaster'],
                ]}
                onChange={(accentMaterial) => set({ accentMaterial })}
                render={(m) => <i className="material" style={materialBackground(m, f.accentColor)} />}
              />
              {f.accentMaterial !== 'exposed-brick' && (
                <Swatches label="Tint" value={f.accentColor} options={STONE_TINT} onChange={(c) => set({ accentColor: c })} />
              )}
              <Choice<FacadeConfig['accentZone']>
                label="Where it goes"
                value={f.accentZone}
                options={[
                  ['stair-tower', 'Stair tower and pier'],
                  ['center-pier', 'Centre pier only'],
                  ['terrace-frame', 'Around the terrace'],
                  ['full-accent', 'Whole right wing'],
                ]}
                onChange={(accentZone) => set({ accentZone })}
              />
            </Section>

            <Section id="gates" title="Gates">
              <Tiles<PorchGateStyle>
                label="Pattern"
                value={f.porchGateStyle}
                options={[
                  ['vertical-black-slats', 'Fluted'],
                  ['wood-metal', 'Steel and wood'],
                  ['horizontal-slats', 'Louvres'],
                  ['cnc-geometric', 'Laser-cut'],
                  ['minimal-solid', 'Plain sheet'],
                  ['vertical-bars', 'Open bars'],
                ]}
                onChange={(porchGateStyle) => set({ porchGateStyle })}
                render={(v) => <GateThumb v={v} />}
              />
              <Swatches label="Gate colour" value={f.porchGateColor} options={METAL} onChange={(c) => set({ porchGateColor: c })} />
              <Swatches label="Gate accent" value={f.porchGateAccentColor} options={METAL} onChange={(c) => set({ porchGateAccentColor: c })} />
              <Toggle label="Security grille above the gates" checked={f.gateGrille} onChange={(gateGrille) => set({ gateGrille })} />
              <Toggle label="Pillar between car and stairs gates" checked={f.splitDoubleGates} onChange={(splitDoubleGates) => set({ splitDoubleGates })} />
            </Section>

            <Section id="arches" title="Wall beside the gates">
              <Tiles<GroundRightWallStyle>
                label="Finish"
                value={f.groundRightWall}
                options={[
                  ['twin-arches-lit', 'Arches, uplit'],
                  ['twin-arches-plaster', 'Arches, plain'],
                  ['twin-arches-brick', 'Arches, brick'],
                  ['modern-slats', 'Slats'],
                  ['stone-cladding', 'Stone'],
                  ['clean-planter', 'Planter'],
                ]}
                onChange={(groundRightWall) => set({ groundRightWall })}
                render={(v) => <GroundWallThumb v={v} />}
              />
            </Section>

            <Section id="terrace" title="1st floor terrace">
              <Tiles<TerraceRailingStyle>
                label="Railing"
                value={f.terraceRailing}
                options={[
                  ['low-wall-side-bars', 'Side bars'],
                  ['low-wall-horizontal-side-bars', 'Side louvres'],
                  ['solid-parapet-glass', 'Wall and glass'],
                  ['glass-black', 'Glass'],
                  ['glass-frosted', 'Frosted glass'],
                  ['horizontal-bars', 'Steel bars'],
                  ['cnc-panel', 'Laser-cut'],
                ]}
                onChange={(terraceRailing) => set({ terraceRailing })}
                render={(v) => <RailingThumb v={v} />}
              />
              {f.terraceRailing.startsWith('low-wall') && (
                <Range
                  label="Front wall height"
                  value={f.terraceWallHeightFt ?? 3}
                  display={formatFeetInches(f.terraceWallHeightFt ?? 3)}
                  min={2.5}
                  max={4}
                  step={0.25}
                  onChange={(terraceWallHeightFt) => set({ terraceWallHeightFt })}
                />
              )}
              <Swatches label="Bar colour" value={f.terraceBarColor ?? '#16181c'} options={METAL} onChange={(c) => set({ terraceBarColor: c })} />
              <Choice<FacadeConfig['terraceCeilingFinish']>
                label="Ceiling"
                value={f.terraceCeilingFinish}
                options={[
                  ['teak-wood', 'Teak slats'],
                  ['dark-slats', 'Charcoal slats'],
                  ['white-plaster', 'White plaster'],
                ]}
                onChange={(terraceCeilingFinish) => set({ terraceCeilingFinish })}
              />
            </Section>

            <Section id="stair" title="Stair window">
              <Tiles<StairWindowStyle>
                label="Shape"
                value={f.stairWindowStyle}
                options={[
                  ['grand-mumty-arch', 'Grand arch'],
                  ['grand-mumty-arch-louvers', 'Arch, louvred'],
                  ['tall-glass', 'Tall glass'],
                  ['louvered-screen', 'Louvre screen'],
                  ['horizontal-slits', 'Slits'],
                  ['breeze-blocks', 'Jali blocks'],
                ]}
                onChange={(stairWindowStyle) => set({ stairWindowStyle })}
                render={(v) => <StairThumb v={v} />}
              />
              <Choice<FacadeConfig['glassTint']>
                label="Glass"
                value={f.glassTint}
                options={[
                  ['smoked-grey', 'Smoked grey'],
                  ['bronze-warm', 'Warm bronze'],
                  ['clear-blue', 'Clear'],
                ]}
                onChange={(glassTint) => set({ glassTint })}
              />
              <Swatches label="Window frames" value={f.windowFrameColor} options={METAL} onChange={(c) => set({ windowFrameColor: c })} />
            </Section>

            <Section id="roof" title="Roof">
              <Tiles<RoofParapetStyle>
                label="Boundary wall"
                value={f.roofParapetStyle}
                options={[
                  ['solid-boundary-wall', 'Full wall'],
                  ['solid-coping', 'Low wall'],
                  ['parapet-with-glass', 'Wall and glass'],
                  ['parapet-with-louvers', 'Wall and louvres'],
                  ['stepped-modern', 'Stepped'],
                ]}
                onChange={(roofParapetStyle) => set({ roofParapetStyle })}
                render={(v) => <ParapetThumb v={v} />}
              />
              {(f.roofParapetStyle === 'solid-boundary-wall' || f.roofParapetStyle === 'solid-coping') && (
                <Range
                  label="Wall height"
                  value={f.roofBoundaryHeightFt ?? 4.5}
                  display={formatFeetInches(f.roofBoundaryHeightFt ?? 4.5)}
                  min={3.5}
                  max={6}
                  step={0.25}
                  onChange={(roofBoundaryHeightFt) => set({ roofBoundaryHeightFt })}
                />
              )}
              <Choice<MumtyDesignStyle>
                label="Mumty top"
                value={f.mumtyDesign}
                options={[
                  ['arched-crown', 'Raised crown'],
                  ['cantilever-hood', 'Projecting hood with light'],
                  ['flush-modern', 'Flush coping'],
                  ['brick-feature', 'Exposed brick'],
                ]}
                onChange={(mumtyDesign) => set({ mumtyDesign })}
              />
              <Choice<RoofPergolaStyle>
                label="Shade over the roof"
                value={f.roofPergola}
                options={[
                  ['none', 'None'],
                  ['wood-pergola', 'Wood pergola'],
                  ['metal-canopy', 'Steel canopy'],
                  ['concrete-hood', 'Concrete hood'],
                ]}
                onChange={(roofPergola) => set({ roofPergola })}
              />
            </Section>

            <Section id="lights" title="Lights at dusk and night">
              <Toggle label="All facade lights" checked={f.lighting.enabled} onChange={(enabled) => set({ lighting: { ...f.lighting, enabled } })} />
              <Toggle label="Porch and terrace ceiling" checked={f.lighting.coveLeds} onChange={(coveLeds) => set({ lighting: { ...f.lighting, coveLeds } })} />
              <Toggle label="Up and down wall lights" checked={f.lighting.wallSconces} onChange={(wallSconces) => set({ lighting: { ...f.lighting, wallSconces } })} />
              <Toggle label="Uplights in the twin arches" checked={f.lighting.archUplights} onChange={(archUplights) => set({ lighting: { ...f.lighting, archUplights } })} />
            </Section>

            <Section id="street" title="Street">
              <Field label="House number">
                <input
                  type="text"
                  className="input"
                  aria-label="House number"
                  value={f.showContext.houseNumber}
                  maxLength={10}
                  placeholder="None"
                  onChange={(e) => set({ showContext: { ...f.showContext, houseNumber: e.target.value } })}
                />
              </Field>
              <Toggle label="Planter below the arches" checked={f.showContext.planterBox} onChange={(planterBox) => set({ showContext: { ...f.showContext, planterBox } })} />
              <Toggle label="Street tree" checked={f.showContext.streetTree} onChange={(streetTree) => set({ showContext: { ...f.showContext, streetTree } })} />
              <Toggle label="House next door" checked={f.showContext.neighborWall} onChange={(neighborWall) => set({ showContext: { ...f.showContext, neighborWall } })} />
            </Section>
          </>
        )}

        {activeTab === 'inspector' && (
          <>
            {!room && !opening && (
              <>
                <section className="group">
                  {floorTabs}
                  <Range
                    label="Ceiling height"
                    value={floor.ceilingHeightFt}
                    display={formatFeetInches(floor.ceilingHeightFt)}
                    min={8.5}
                    max={13}
                    step={0.5}
                    onChange={(h) => onUpdateFloorHeight(activeFloor, h)}
                  />
                </section>
                <Section title="Rooms">
                  <div className="rows">
                    {floor.rooms.map((r) => (
                      <button key={r.id} type="button" className="room-row" onClick={() => onSelectItem({ kind: 'room', id: r.id })}>
                        <i style={{ background: FLOOR_FINISHES[r.floorFinish].color }} />
                        <span>{r.name.toLowerCase()}</span>
                        <em>
                          {formatFeetInches(r.w)} × {formatFeetInches(r.h)}
                        </em>
                      </button>
                    ))}
                  </div>
                </Section>
              </>
            )}

            {room && (
              <>
                <section className="group">
                  <div className="crumb">
                    <button type="button" className="btn quiet" onClick={() => onSelectItem(null)}>
                      <ArrowLeft size={15} /> {floor.shortLabel.replace(/ floor$/i, '')} floor
                    </button>
                    <button
                      type="button"
                      className="btn quiet danger"
                      onClick={() => {
                        onDeleteRoom(activeFloor, room.id);
                        onSelectItem(null);
                      }}
                    >
                      <Trash2 size={15} /> Delete room
                    </button>
                  </div>
                  {!inside && canVisit(room.type, room.w, room.h) && (
                    <button type="button" className="btn" onClick={() => onStepInside({ floor: activeFloor, room: room.id })}>
                      <PersonStanding size={16} /> See it from inside
                    </button>
                  )}
                  <Field label="Name" value={formatArea(room.w, room.h)}>
                    <input type="text" className="input" aria-label="Room name" value={room.name} onChange={(e) => editRoom({ name: e.target.value })} />
                  </Field>
                  <Field label="Floor finish" value={FLOOR_FINISHES[room.floorFinish].label}>
                    <div className="finishes">
                      {(Object.keys(FLOOR_FINISHES) as FloorFinishId[]).map((id) => {
                        const fin = FLOOR_FINISHES[id];
                        return (
                          <button
                            key={id}
                            type="button"
                            className={`swatch ${room.floorFinish === id ? 'on' : ''}`}
                            style={{ background: `linear-gradient(${fin.patternColor} 1px, transparent 1px) 0 0/100% 9px, linear-gradient(90deg, ${fin.patternColor} 1px, transparent 1px) 0 0/9px 100%, ${fin.color}` }}
                            title={fin.label}
                            aria-label={fin.label}
                            aria-pressed={room.floorFinish === id}
                            onClick={() => editRoom({ floorFinish: id })}
                          />
                        );
                      })}
                    </div>
                  </Field>
                  <Swatches label="Wall paint" value={room.wallColor} options={ROOM_PAINT} onChange={(wallColor) => editRoom({ wallColor })} />
                  <Choice<CeilingStyleId>
                    label="Ceiling"
                    value={room.ceilingStyle}
                    options={[
                      ['cove-led', 'False ceiling with cove light'],
                      ['plain-gypsum', 'Plain plaster'],
                      ['wood-slats', 'Wood slats'],
                      ['exposed-concrete', 'Exposed concrete'],
                      ['open-sky', 'Open to sky'],
                    ]}
                    onChange={(ceilingStyle) => editRoom({ ceilingStyle })}
                  />
                </section>
                <Section title="Size and position">
                  <div className="pair">
                    <NumberField label="Width" value={room.w} display={formatFeetInches(room.w)} min={2} max={20.5} onChange={(w) => editRoom({ w })} />
                    <NumberField label="Depth" value={room.h} display={formatFeetInches(room.h)} min={2} max={32.5} onChange={(h) => editRoom({ h })} />
                    <NumberField label="From left" value={room.x} display={formatFeetInches(room.x)} min={0.5} max={20} onChange={(x) => editRoom({ x })} />
                    <NumberField label="From back" value={room.y} display={formatFeetInches(room.y)} min={0.5} max={32} onChange={(y) => editRoom({ y })} />
                  </div>
                  <div className="pair">
                    <Choice<RoomType>
                      label="Used as"
                      value={room.type}
                      options={(Object.keys(ROOM_TYPE_META) as RoomType[]).map((k) => [k, ROOM_TYPE_META[k].label])}
                      onChange={(type) => editRoom({ type, isEnclosed: ROOM_TYPE_META[type].defaultEnclosed })}
                    />
                    <Choice<'in' | 'out'>
                      label="Roof"
                      value={room.isEnclosed ? 'in' : 'out'}
                      options={[
                        ['in', 'Indoors'],
                        ['out', 'Open'],
                      ]}
                      onChange={(v) => editRoom({ isEnclosed: v === 'in' })}
                    />
                  </div>
                  <Field label="Notes">
                    <textarea
                      className="input"
                      rows={3}
                      aria-label="Notes"
                      value={room.notes ?? ''}
                      placeholder="Anything the contractor should know"
                      onChange={(e) => editRoom({ notes: e.target.value })}
                    />
                  </Field>
                </Section>
              </>
            )}

            {opening && (
              <section className="group">
                <div className="crumb">
                  <button type="button" className="btn quiet" onClick={() => onSelectItem(null)}>
                    <ArrowLeft size={15} /> {floor.shortLabel.replace(/ floor$/i, '')} floor
                  </button>
                  <button
                    type="button"
                    className="btn quiet danger"
                    onClick={() => {
                      onDeleteOpening(activeFloor, opening.id);
                      onSelectItem(null);
                    }}
                  >
                    <Trash2 size={15} /> Delete
                  </button>
                </div>
                <Field label="Name">
                  <input type="text" className="input" aria-label="Name" value={opening.label ?? ''} onChange={(e) => editOpening({ label: e.target.value })} />
                </Field>
                <Choice<OpeningKind>
                  label="Type"
                  value={opening.kind}
                  options={[
                    ['door', 'Single door'],
                    ['double-door', 'Double door'],
                    ['sliding-door', 'Sliding glass door'],
                    ['window', 'Window'],
                    ['gate', 'Gate'],
                  ]}
                  onChange={(kind) => editOpening({ kind })}
                />
                <div className="triple">
                  <NumberField label="Width" value={opening.width} min={1} max={14} onChange={(width) => editOpening({ width })} />
                  <NumberField label="Height" value={opening.height} min={1.5} max={10} onChange={(height) => editOpening({ height })} />
                  <NumberField label="Sill" value={opening.sillHeight} min={0} max={7} onChange={(sillHeight) => editOpening({ sillHeight })} />
                </div>
                <div className="pair">
                  <button type="button" className="btn" onClick={() => editOpening({ orientation: opening.orientation === 'horizontal' ? 'vertical' : 'horizontal' })}>
                    <RotateCw size={15} /> Rotate
                  </button>
                  <button type="button" className="btn" onClick={() => editOpening({ swingDir: opening.swingDir === 1 ? -1 : 1 })}>
                    <FlipHorizontal2 size={15} /> Flip swing
                  </button>
                </div>
              </section>
            )}
          </>
        )}

        {activeTab === 'export' && (
          <>
            <Section title="The house in numbers">
              <dl className="facts">
                <div>
                  <dt>Plot</dt>
                  <dd>
                    {design.meta.plotWidthFt}′ × {design.meta.plotDepthFt}′, {design.meta.marla} marla
                  </dd>
                </div>
                <div>
                  <dt>Covered area</dt>
                  <dd>{stats.covered.toLocaleString()} sq ft</dd>
                </div>
                <div>
                  <dt>Height</dt>
                  <dd>{formatFeetInches(stats.height)}</dd>
                </div>
              </dl>
              <table className="areas">
                <thead>
                  <tr>
                    <th>Floor</th>
                    <th>Covered</th>
                    <th>Open</th>
                    <th>Ceiling</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.perFloor.map((p) => (
                    <tr key={p.id}>
                      <th>{p.label}</th>
                      <td>{p.covered}</td>
                      <td>{p.open}</td>
                      <td>{formatFeetInches(p.height)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>

            <Section title="Design file">
              <p className="note">
                Changes save on their own {PUBLISHED ? 'in this browser' : 'to saved-design.json in the project folder'}. Download a copy to keep a version or share it.
              </p>
              <div className="pair">
                <button type="button" className="btn" onClick={downloadJson}>
                  <Download size={15} /> Download
                </button>
                <button type="button" className="btn" onClick={copyJson}>
                  <Copy size={15} /> Copy
                </button>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="application/json"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  file?.text().then(onImportDesign);
                }}
              />
              <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
                <Upload size={15} /> Open a design file
              </button>
            </Section>

            {onStartOver && (
              <Section title="Start over">
                <p className="note">Puts back the original plans and colours. You can undo this.</p>
                <button type="button" className="btn" onClick={onStartOver}>
                  <RotateCcw size={15} /> Start over
                </button>
              </Section>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
