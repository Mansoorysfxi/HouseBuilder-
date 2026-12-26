import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Box, Check, CloudOff, House, Images, LayoutDashboard, Loader, PanelRightClose, PanelRightOpen, Redo2, RotateCcw, SlidersHorizontal, Undo2 } from 'lucide-react';
import { FacadeConfig, FloorId, FloorPlan, Opening, Room, TimeOfDay, ViewMode } from './types/house';
import { createDefaultHouseDesign, FACADE_PRESETS, migrateHouseDesign, THIRD_FLOOR_LAYOUTS } from './data/defaultHouse';
import { FloorPlanEditor } from './components/FloorPlanEditor';
import { FrontElevationCanvas } from './components/FrontElevationCanvas';
import { ConfiguratorPanel, FacadeSection, PanelTab } from './components/ConfiguratorPanel';
import { ReferenceGallery } from './components/ReferenceGallery';
import { SaveState, useDesignStore } from './useDesignStore';
import type { Cutaway, Pick } from './three/engine';
import { Place, canVisit, mainRoom } from './utils/rooms';
import { PUBLISHED } from './utils/published';
import { usePhone } from './utils/usePhone';

const House3DViewer = lazy(() => import('./components/House3DViewer').then((m) => ({ default: m.House3DViewer })));

type Selection = { kind: 'room' | 'opening'; id: string } | null;

const VIEWS: Array<[ViewMode, string]> = [
  ['model3d', '3D'],
  ['plan', 'Floor plans'],
  ['elevation', 'Elevation'],
  ['split', 'Side by side'],
  ['reference', 'Site reference'],
];

/** On a phone two drawings side by side are too small to read, so that view is left out */
const PHONE_VIEWS: Array<[ViewMode, string, typeof Box]> = [
  ['model3d', '3D', Box],
  ['plan', 'Plans', LayoutDashboard],
  ['elevation', 'Front', House],
  ['reference', 'Site', Images],
];

const SAVE_LABEL: Record<SaveState, [string, typeof Check, string]> = {
  saved: ['Saved', Check, PUBLISHED ? 'Changes you make are kept in this browser' : 'Saved to saved-design.json in the project folder'],
  saving: ['Saving', Loader, 'Saving your changes'],
  browser: PUBLISHED
    ? ['Saved in this browser', Check, 'Only you see your changes. Download the design file to share them.']
    : ['Saved in this browser', CloudOff, 'The project folder could not be reached. Click to try again.'],
};

/** Which controls change the surface that was clicked in 3D */
const SECTION_OF: Record<string, FacadeSection> = {
  wall: 'walls',
  wall2: 'walls',
  trim: 'walls',
  accent: 'stone',
  brick: 'arches',
  archWall: 'arches',
  gate: 'gates',
  gateBack: 'gates',
  gateAccent: 'gates',
  bar: 'terrace',
  soffit: 'terrace',
  glass: 'stair',
  glassFrost: 'terrace',
  frame: 'stair',
  lamp: 'lights',
  roofTile: 'roof',
  plaque: 'street',
};

export function App() {
  const store = useDesignStore();
  const { design, ready, edit } = store;

  const [viewMode, setViewMode] = useState<ViewMode>('model3d');
  const [activeFloor, setActiveFloor] = useState<FloorId>('ground');
  const [cutaway, setCutaway] = useState<Cutaway>('full');
  /** Room being walked through in 3D; null while looking from outside */
  const [inside, setInside] = useState<Place | null>(null);
  const [panelTab, setPanelTab] = useState<PanelTab>('styles');
  const phone = usePhone();
  const [panelOpen, setPanelOpen] = useState(() => window.innerWidth > 900 && !phone);
  const [focus, setFocus] = useState<{ section: FacadeSection; n: number } | null>(null);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('day');
  const [selected, setSelected] = useState<Selection>(null);
  const [toast, setToast] = useState<{ msg: string; undo: boolean } | null>(null);
  const toastTimer = useRef(0);

  const notify = useCallback((msg: string, undo = false) => {
    window.clearTimeout(toastTimer.current);
    setToast({ msg, undo });
    toastTimer.current = window.setTimeout(() => setToast(null), undo ? 6000 : 3200);
  }, []);

  // ------------------------------------------------------------------ edits

  const editFloor = useCallback(
    (floorId: FloorId, change: (f: FloorPlan) => Partial<FloorPlan>, opts?: { record?: boolean; key?: string }) =>
      edit((d) => ({ ...d, floors: { ...d.floors, [floorId]: { ...d.floors[floorId], ...change(d.floors[floorId]) } } }), opts),
    [edit]
  );

  const updateRoom = useCallback(
    (floorId: FloorId, id: string, patch: Partial<Room>, record = true) =>
      editFloor(floorId, (f) => ({ rooms: f.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)) }), { record, key: `${id}:${Object.keys(patch)}` }),
    [editFloor]
  );

  const updateOpening = useCallback(
    (floorId: FloorId, id: string, patch: Partial<Opening>, record = true) =>
      editFloor(floorId, (f) => ({ openings: f.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)) }), { record, key: `${id}:${Object.keys(patch)}` }),
    [editFloor]
  );

  const addRoom = useCallback(
    (floorId: FloorId, room: Room) => {
      editFloor(floorId, (f) => ({ rooms: [...f.rooms, room] }));
      setPanelTab('inspector');
    },
    [editFloor]
  );

  const addOpening = useCallback(
    (floorId: FloorId, opening: Opening) => {
      editFloor(floorId, (f) => ({ openings: [...f.openings, opening] }));
      setPanelTab('inspector');
    },
    [editFloor]
  );

  const deleteRoom = useCallback(
    (floorId: FloorId, id: string) => {
      editFloor(floorId, (f) => ({ rooms: f.rooms.filter((r) => r.id !== id) }));
      notify('Room deleted', true);
    },
    [editFloor, notify]
  );

  const deleteOpening = useCallback(
    (floorId: FloorId, id: string) => {
      editFloor(floorId, (f) => ({ openings: f.openings.filter((o) => o.id !== id) }));
      notify('Deleted', true);
    },
    [editFloor, notify]
  );

  const updateFacade = useCallback(
    (patch: Partial<FacadeConfig>) =>
      edit((d) => ({ ...d, facade: { ...d.facade, styleName: 'Custom Design', ...patch } }), { key: `facade:${Object.keys(patch)}` }),
    [edit]
  );

  /** Opening a gate or switching lights is not a change of style */
  const updateState = (patch: Partial<FacadeConfig>) => updateFacade({ ...patch, styleName: design.facade.styleName });

  const applyPreset = useCallback(
    (key: string) => {
      const preset = FACADE_PRESETS[key];
      if (!preset) return;
      edit((d) => {
        const { showContext, porchGateOpen, stairsGateOpen } = d.facade;
        return { ...d, facade: { ...structuredClone(preset.config), showContext, porchGateOpen, stairsGateOpen } };
      });
      notify(`${preset.label} applied`, true);
    },
    [edit, notify]
  );

  const applyThirdFloor = useCallback(
    (key: string) => {
      const layout = THIRD_FLOOR_LAYOUTS[key];
      if (!layout) return;
      editFloor('third', () => ({ rooms: structuredClone(layout.rooms), openings: structuredClone(layout.openings) }));
      setActiveFloor('third');
      setSelected(null);
      notify('3rd floor layout replaced', true);
    },
    [editFloor, notify]
  );

  const reset = () => {
    edit(() => createDefaultHouseDesign());
    setSelected(null);
    notify('Everything is back to the original plans', true);
  };

  const importDesign = useCallback(
    (text: string) => {
      try {
        const d = JSON.parse(text);
        if (!d?.floors?.ground || !d.facade) throw new Error('not a design');
        edit(() => migrateHouseDesign(d));
        setSelected(null);
        notify('Design opened', true);
      } catch {
        notify('That file is not a house design. Choose a .json file downloaded from here.');
      }
    },
    [edit, notify]
  );

  const saveNow = useCallback(async () => {
    if (await store.saveNow()) notify('Saved to saved-design.json');
    else notify(PUBLISHED ? 'Your changes are kept in this browser.' : 'Could not reach the project folder. Your changes are safe in this browser.');
  }, [store, notify]);

  // -------------------------------------------------------------- selection

  const select = useCallback(
    (item: Selection) => {
      setSelected(item);
      if (item) setPanelTab('inspector');
      // Choosing a room from the list while walking round takes you there
      if (!inside || viewMode !== 'model3d' || item?.kind !== 'room') return;
      const r = design.floors[activeFloor].rooms.find((q) => q.id === item.id);
      if (r && canVisit(r.type, r.w, r.h)) setInside({ floor: activeFloor, room: r.id });
    },
    [inside, viewMode, activeFloor, design.floors]
  );

  /** Step into a room, move to another, or back out. The panel follows along with that room's finishes. */
  const goInside = useCallback((p: Place | null) => {
    setInside(p);
    if (!p) return;
    setActiveFloor(p.floor);
    setSelected({ kind: 'room', id: p.room });
    setPanelTab((t) => (t === 'styles' || t === 'facade' ? 'inspector' : t));
  }, []);

  const goToFloor = useCallback(
    (f: FloorId) => {
      setActiveFloor(f);
      setSelected(null);
      if (viewMode !== 'model3d') return;
      if (inside) goInside(mainRoom(design, f));
      else setCutaway(f);
    },
    [viewMode, inside, design, goInside]
  );

  const changeCutaway = useCallback((c: Cutaway) => {
    setCutaway(c);
    if (c === 'full') return;
    setActiveFloor(c);
    setSelected(null);
  }, []);

  /** Clicking the model opens the controls for that surface, or for the room when looking inside. */
  const pickSurface = useCallback(
    (p: Pick) => {
      // On a phone a stray tap must not bring up a sheet over half the screen
      if (phone && !panelOpen) return;
      const inside = p.floor === 'ground' || p.floor === 'first' || p.floor === 'third';
      const section = SECTION_OF[p.part];
      const indoorPart = p.part.startsWith('floor:') || p.part.startsWith('paint:') || !section;
      if (cutaway !== 'full' && inside && indoorPart) {
        const floor = p.floor as FloorId;
        const off = (r: Room) => Math.max(r.x - p.x, p.x - r.x - r.w, r.y - p.y, p.y - r.y - r.h);
        const room = [...design.floors[floor].rooms].sort((a, b) => off(a) - off(b) || a.w * a.h - b.w * b.h)[0];
        if (room && off(room) < 0.6) {
          setActiveFloor(floor);
          select({ kind: 'room', id: room.id });
          setPanelOpen(true);
        }
        return;
      }
      if (!section) return;
      setPanelTab('facade');
      setPanelOpen(true);
      setFocus((f) => ({ section, n: (f?.n ?? 0) + 1 }));
    },
    [cutaway, design.floors, select, phone, panelOpen]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.matches?.('input, textarea, select') && (el as HTMLInputElement).type !== 'range') return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        store.redo();
      } else if (mod && key === 's') {
        e.preventDefault();
        saveNow();
      } else if (e.key === 'Escape') {
        if (inside && viewMode === 'model3d') setInside(null);
        else setSelected(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected && (viewMode === 'plan' || viewMode === 'split')) {
        // Only where the selection is visible on the plan
        e.preventDefault();
        if (selected.kind === 'room') deleteRoom(activeFloor, selected.id);
        else deleteOpening(activeFloor, selected.id);
        setSelected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store, saveNow, selected, viewMode, activeFloor, inside, deleteRoom, deleteOpening]);

  // ----------------------------------------------------------------- layout

  const [saveText, SaveIcon, saveHint] = SAVE_LABEL[store.saveState];
  const toggleCarGate = () => updateState({ porchGateOpen: !design.facade.porchGateOpen });
  const toggleStairsGate = () => updateState({ stairsGateOpen: !design.facade.stairsGateOpen });
  const hasPanel = viewMode !== 'reference';
  useEffect(() => {
    if (phone && viewMode === 'split') setViewMode('plan');
  }, [phone, viewMode]);
  useEffect(() => {
    if (phone) setPanelOpen(false);
  }, [phone]);

  return (
    <div className={phone ? 'app phone' : 'app'}>
      <header className="bar">
        <div className="brand">
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
            <path d="M3 22V10a4 4 0 0 1 8 0v12M13 22V10a4 4 0 0 1 8 0v12M1 22h22" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
          <div>
            <strong>HouseBuilder</strong>
            <span>
              {design.meta.location && `${design.meta.location}, `}
              {design.meta.plotWidthFt}′ × {design.meta.plotDepthFt}′
            </span>
          </div>
        </div>

        {!phone && (
          <nav className="views" aria-label="Views">
            {VIEWS.map(([id, name]) => (
              <button key={id} type="button" aria-current={viewMode === id ? 'page' : undefined} onClick={() => setViewMode(id)}>
                {name}
              </button>
            ))}
          </nav>
        )}

        <div className="bar-actions">
          <button type="button" className="btn quiet square" onClick={store.undo} disabled={!store.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)">
            <Undo2 size={17} />
          </button>
          <button type="button" className="btn quiet square" onClick={store.redo} disabled={!store.canRedo} aria-label="Redo" title="Redo (Ctrl+Y)">
            <Redo2 size={17} />
          </button>
          {!phone && (
            <>
              <button type="button" className="btn quiet square" onClick={reset} aria-label="Start over from the original plans" title="Start over from the original plans">
                <RotateCcw size={16} />
              </button>
              <button type="button" className={`btn quiet save ${store.saveState}`} onClick={saveNow} title={saveHint}>
                <SaveIcon size={15} /> <span>{saveText}</span>
              </button>
            </>
          )}
          {hasPanel && !phone && (
            <button
              type="button"
              className="btn quiet square"
              onClick={() => setPanelOpen((o) => !o)}
              aria-expanded={panelOpen}
              aria-label={panelOpen ? 'Hide options' : 'Show options'}
              title={panelOpen ? 'Hide options' : 'Show options'}
            >
              {panelOpen ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
            </button>
          )}
        </div>
      </header>

      <main className={`work ${hasPanel && panelOpen ? 'with-panel' : ''}`}>
        <section className={`stage view-${viewMode}`}>
          {ready && (
            <Suspense fallback={null}>
              <House3DViewer
                design={design}
                active={viewMode === 'model3d'}
                timeOfDay={timeOfDay}
                onChangeTimeOfDay={setTimeOfDay}
                cutaway={cutaway}
                onChangeCutaway={changeCutaway}
                inside={inside}
                onChangeInside={goInside}
                onToggleCarGate={toggleCarGate}
                onToggleStairsGate={toggleStairsGate}
                onPick={pickSurface}
                onEditFloor={(f) => {
                  setActiveFloor(f);
                  setViewMode('plan');
                }}
                onNotify={notify}
                phone={phone}
                covered={phone && panelOpen}
              />
            </Suspense>
          )}

          {(viewMode === 'plan' || viewMode === 'split') && (
            <div className="pane">
              <FloorPlanEditor
                meta={design.meta}
                floors={design.floors}
                activeFloor={activeFloor}
                onSelectFloor={goToFloor}
                selectedItem={selected}
                onSelectItem={select}
                onUpdateRoom={updateRoom}
                onAddRoom={addRoom}
                onUpdateOpening={updateOpening}
                onAddOpening={addOpening}
                onSnapshotHistory={store.hold}
                compact={viewMode === 'split'}
                phone={phone}
                onOpenOptions={() => setPanelOpen(true)}
                onStepInside={(p) => {
                  goInside(p);
                  setViewMode('model3d');
                }}
              />
            </div>
          )}

          {(viewMode === 'elevation' || viewMode === 'split') && (
            <div className="pane">
              <FrontElevationCanvas
                meta={design.meta}
                floors={design.floors}
                facade={design.facade}
                timeOfDay={timeOfDay}
                onChangeTimeOfDay={setTimeOfDay}
                onToggleCarGateOpen={toggleCarGate}
                onToggleStairsGateOpen={toggleStairsGate}
                onToggleLighting={() => updateState({ lighting: { ...design.facade.lighting, enabled: !design.facade.lighting.enabled } })}
                phone={phone}
              />
            </div>
          )}

          {viewMode === 'reference' && <ReferenceGallery />}
        </section>

        {hasPanel && panelOpen && (
          <ConfiguratorPanel
            design={design}
            activeFloor={activeFloor}
            onSelectFloor={goToFloor}
            activeTab={panelTab}
            onChangeTab={setPanelTab}
            focus={focus}
            selectedItem={selected}
            onSelectItem={select}
            onStepInside={(p) => {
              goInside(p);
              setViewMode('model3d');
              if (phone) setPanelOpen(false);
            }}
            onClose={phone ? () => setPanelOpen(false) : undefined}
            onStartOver={phone ? reset : undefined}
            inside={viewMode === 'model3d' && !!inside}
            onUpdateFacade={updateFacade}
            onApplyPreset={applyPreset}
            onApplyThirdFloorLayout={applyThirdFloor}
            onUpdateRoom={updateRoom}
            onDeleteRoom={deleteRoom}
            onUpdateOpening={updateOpening}
            onDeleteOpening={deleteOpening}
            onUpdateFloorHeight={(id, h) => editFloor(id, () => ({ ceilingHeightFt: h }), { key: `${id}:height` })}
            onImportDesign={importDesign}
            onNotify={notify}
          />
        )}
      </main>

      {phone && (
        <nav className="tabbar" aria-label="Views">
          {PHONE_VIEWS.map(([id, name, Icon]) => (
            <button
              key={id}
              type="button"
              aria-current={viewMode === id ? 'page' : undefined}
              onClick={() => {
                setViewMode(id);
                setPanelOpen(false);
              }}
            >
              <Icon size={21} />
              {name}
            </button>
          ))}
          <button type="button" className="tabbar-options" disabled={!hasPanel} aria-expanded={hasPanel && panelOpen} onClick={() => setPanelOpen((o) => !o)}>
            <SlidersHorizontal size={21} />
            Customise
          </button>
        </nav>
      )}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.msg}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={() => {
                store.undo();
                setToast(null);
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
