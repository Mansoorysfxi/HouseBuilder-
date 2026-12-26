import React, { useEffect, useRef, useState } from 'react';
import { Box, Camera, ChevronDown, ChevronLeft, ChevronRight, DoorClosed, DoorOpen, House, Lightbulb, LightbulbOff, Map as MapIcon, Moon, PencilRuler, PersonStanding, Sun, Sunset } from 'lucide-react';
import { FloorId, HouseDesign, TimeOfDay } from '../types/house';
import { CameraId, Cutaway, DEFAULT_AZIMUTH, HouseEngine, Pick, STOREYS, VIEWS, Whereabouts } from '../three/engine';
import { Place, canVisit, mainRoom, tour } from '../utils/rooms';
import { recover } from '../three/quality';
import { Marker, MiniPlan } from './MiniPlan';
import { FacadeOutline } from './thumbs';

interface House3DViewerProps {
  design: HouseDesign;
  /** False while another tab is showing; the scene is kept but not drawn */
  active: boolean;
  timeOfDay: TimeOfDay;
  onChangeTimeOfDay: (t: TimeOfDay) => void;
  cutaway: Cutaway;
  onChangeCutaway: (c: Cutaway) => void;
  /** The room being stood in, or null when looking at the house from outside */
  inside: Place | null;
  onChangeInside: (p: Place | null) => void;
  onToggleCarGate: () => void;
  onToggleStairsGate: () => void;
  onPick: (pick: Pick) => void;
  onEditFloor: (floor: FloorId) => void;
  onNotify: (msg: string) => void;
  phone: boolean;
  /** The options sheet is up and leaves only a strip of the picture */
  covered: boolean;
}

const CAMERAS: CameraId[] = ['corner', 'street', 'entrance', 'terrace', 'aerial', 'rear'];

const TIMES: Array<[TimeOfDay, string, typeof Sun]> = [
  ['day', 'Day', Sun],
  ['golden', 'Golden hour', Sunset],
  ['night', 'Night', Moon],
];

const LEVELS: Array<[Cutaway, string]> = [
  ['full', 'Whole house'],
  ['third', '3rd floor'],
  ['first', '1st floor'],
  ['ground', 'Ground floor'],
];

const FLOOR_TABS: Array<[FloorId, string]> = [
  ['ground', 'Ground'],
  ['first', '1st'],
  ['third', '3rd'],
];

const same = (a: Place | null, b: Place | null) => a?.floor === b?.floor && a?.room === b?.room;

const save = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const House3DViewer: React.FC<House3DViewerProps> = ({
  design,
  active,
  timeOfDay,
  onChangeTimeOfDay,
  cutaway,
  onChangeCutaway,
  inside,
  onChangeInside,
  onToggleCarGate,
  onToggleStairsGate,
  onPick,
  onEditFloor,
  onNotify,
  phone,
  covered,
}) => {
  const host = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const engine = useRef<HouseEngine | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const marker = useRef<Marker>(null);
  /** Last known position, so the marker can be drawn as soon as the plan appears */
  const where = useRef<Whereabouts | null>(null);
  /** Where the camera is, or is on its way to */
  const at = useRef<Place | null>(null);
  const insideRef = useRef(onChangeInside);
  insideRef.current = onChangeInside;

  const [camera, setCamera] = useState<CameraId | null>('corner');
  const [azimuth, setAzimuth] = useState(DEFAULT_AZIMUTH);
  const [started, setStarted] = useState(false);
  const [preparing, setPreparing] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [job, setJob] = useState<{ label: string; progress: number | null } | null>(null);
  const [roomLamps, setRoomLamps] = useState(true);
  const [hint, setHint] = useState(false);
  /** Phone: which drawer of the dock is open */
  const [tray, setTray] = useState<'light' | 'map' | null>(null);

  useEffect(() => {
    let e: HouseEngine;
    try {
      e = new HouseEngine(host.current!, {
        onPick: (p) => pickRef.current(p),
        onUserMove: () => setCamera(null),
        onWalk: () => setHint(false),
        onWhere: (w) => {
          where.current = w;
          marker.current?.move(w.x, w.z, w.yaw, w.half);
          if (w.guided || !w.room || !at.current) return;
          const here = { floor: STOREYS[w.storey], room: w.room.id };
          if (same(here, at.current) || !canVisit(w.room.type, w.room.x1 - w.room.x0, w.room.z1 - w.room.z0)) return;
          // Walked into another room without being asked to
          at.current = here;
          insideRef.current(here);
        },
        onPreparing: setPreparing,
        onTrouble: (cause) =>
          setFailed(
            recover(cause)
              ? 'Switching to a lighter version of the 3D view…'
              : 'The 3D view could not run on this device. Closing other tabs or apps and loading the page again may help. The plans and the front view still work.'
          ),
        // Written straight to the element: this fires for every refined frame
        onProgress: (p) => {
          setStarted(true);
          if (!bar.current) return;
          bar.current.style.transform = `scaleX(${p})`;
          bar.current.style.opacity = p >= 1 ? '0' : '1';
        },
      });
    } catch (err) {
      console.error(err);
      setFailed('This browser could not start 3D graphics (WebGL). Try Chrome or Edge with hardware acceleration on.');
      return;
    }
    engine.current = e;
    return () => {
      engine.current = null;
      e.dispose();
    };
  }, []);

  useEffect(() => {
    engine.current?.setDesign(design);
  }, [design]);
  useEffect(() => {
    engine.current?.setTime(timeOfDay, azimuth);
  }, [timeOfDay, azimuth]);
  useEffect(() => {
    engine.current?.setPaused(!active);
  }, [active]);

  // Frame the house in the part of the screen the controls leave free
  useEffect(() => {
    if (!phone) engine.current?.setInsets({ top: 16, bottom: 64 });
    else if (covered) engine.current?.setInsets({ top: 58, bottom: 12 });
    else engine.current?.setInsets({ top: 66, bottom: window.innerHeight < 500 ? 74 : 124 });
  }, [phone, covered]);
  useEffect(() => setTray(null), [covered, !inside]);

  const fly = (id: CameraId) => {
    setCamera(id);
    engine.current?.fly(id);
  };

  // Lifting storeys off looks down into the rooms; putting them back returns to the street
  const shown = useRef<Cutaway>('full');
  useEffect(() => {
    const was = shown.current;
    if (was === cutaway) return;
    shown.current = cutaway;
    engine.current?.setCutaway(cutaway);
    if (was === 'full') fly('dollhouse');
    else if (cutaway === 'full') fly('corner');
  }, [cutaway]);

  useEffect(() => {
    if (same(inside, at.current)) return;
    if (inside && !at.current) {
      setHint(true);
      setCamera(null);
    } else if (!inside) {
      setHint(false);
      setCamera(cutaway === 'full' ? 'corner' : 'dollhouse');
    }
    at.current = inside;
    engine.current?.visit(inside);
  }, [inside]);
  useEffect(() => {
    if (!hint) return;
    const t = window.setTimeout(() => setHint(false), 9000);
    return () => window.clearTimeout(t);
  }, [hint]);
  useEffect(() => {
    engine.current?.setRoomLamps(roomLamps);
  }, [roomLamps]);
  // The plan has just been drawn, perhaps for another floor
  useEffect(() => {
    const w = where.current;
    if (w && inside) marker.current?.move(w.x, w.z, w.yaw, w.half);
  }, [inside, tray]);

  const pickCamera = (id: CameraId) => {
    if (cutaway !== 'full') {
      shown.current = 'full';
      engine.current?.setCutaway('full');
      onChangeCutaway('full');
    }
    fly(id);
  };

  const run = async (label: string, work: (e: HouseEngine) => Promise<string>) => {
    const e = engine.current;
    if (!e || job) return;
    setJob({ label, progress: null });
    // Let the label paint before the work starts
    await new Promise((r) => setTimeout(r, 60));
    try {
      onNotify(await work(e));
    } catch (err) {
      console.error(err);
      onNotify(`${label} did not work. Details are in the browser console.`);
    } finally {
      setJob(null);
    }
  };

  const takePhoto = () =>
    run('Saving photo', async (e) => {
      const blob = await e.photo(3200, (progress) => setJob({ label: 'Saving photo', progress }));
      const what = inside ? stops[stop]?.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '') : camera;
      save(blob, `house-${what || 'view'}-${timeOfDay}.png`);
      return 'Photo saved to your downloads';
    });

  const exportModel = () =>
    run('Exporting 3D model', async (e) => {
      save(await e.exportGLB(), '3-marla-house.glb');
      return '3D model saved to your downloads';
    });

  const stops = tour(design);
  const stop = stops.findIndex((s) => same(s, inside));
  const goTo = (i: number) => {
    const s = stops[(i + stops.length) % stops.length];
    if (s) onChangeInside({ floor: s.floor, room: s.room });
  };
  const stepInside = () => onChangeInside(mainRoom(design, cutaway === 'full' ? 'ground' : cutaway));

  const facade = design.facade;
  const lifted = LEVELS.findIndex(([id]) => id === cutaway);

  const visitRoom = (room: string) => {
    if (!inside) return;
    // Asking again for the same room returns to its viewpoint
    if (room === inside.room) engine.current?.visit(inside);
    else onChangeInside({ floor: inside.floor, room });
  };
  const flip = (t: 'light' | 'map') => setTray((v) => (v === t ? null : t));
  const TimeIcon = TIMES.find(([id]) => id === timeOfDay)![2];

  /** One card within reach of the thumb; what is needed less often waits in a drawer above it. */
  const phoneDock = (
    <div className="dock sheet">
      {tray === 'light' && (
        <div className="tray">
          <div className="segmented" role="group" aria-label="Time of day">
            {TIMES.map(([id, name, Icon]) => (
              <button key={id} type="button" className={timeOfDay === id ? 'on' : ''} aria-pressed={timeOfDay === id} onClick={() => onChangeTimeOfDay(id)}>
                <Icon size={16} /> {name.split(' ')[0]}
              </button>
            ))}
          </div>
          <label className="tray-row">
            <span>Sun direction</span>
            <input type="range" className="range" min={-80} max={80} step={1} value={azimuth} disabled={timeOfDay === 'night'} onChange={(e) => setAzimuth(parseFloat(e.target.value))} />
          </label>
          {inside ? (
            <label className="toggle">
              Room lights
              <input type="checkbox" checked={roomLamps} onChange={() => setRoomLamps((v) => !v)} />
            </label>
          ) : (
            <>
              <label className="toggle">
                Car gate open
                <input type="checkbox" checked={facade.porchGateOpen} onChange={onToggleCarGate} />
              </label>
              {facade.splitDoubleGates && (
                <label className="toggle">
                  Stairs gate open
                  <input type="checkbox" checked={facade.stairsGateOpen} onChange={onToggleStairsGate} />
                </label>
              )}
            </>
          )}
        </div>
      )}
      {tray === 'map' && inside && (
        <div className="tray tray-map">
          <MiniPlan
            design={design}
            floor={inside.floor}
            current={inside.room}
            onVisit={(room) => {
              visitRoom(room);
              setTray(null);
            }}
            marker={marker}
          />
        </div>
      )}

      {inside ? (
        <div className="stepper" role="group" aria-label="Room">
          <button type="button" className="icon" onClick={() => goTo(stop - 1)} aria-label="Previous room">
            <ChevronLeft size={22} />
          </button>
          <button type="button" className="room-now" aria-expanded={tray === 'map'} onClick={() => flip('map')}>
            <span aria-live="polite">{stops[stop]?.name ?? 'Inside'}</span>
            <ChevronDown size={16} className={tray === 'map' ? 'up' : ''} />
          </button>
          <button type="button" className="icon" onClick={() => goTo(stop + 1)} aria-label="Next room">
            <ChevronRight size={22} />
          </button>
        </div>
      ) : (
        <div className="chips" role="group" aria-label="Camera">
          {CAMERAS.map((id) => (
            <button key={id} type="button" className={camera === id ? 'on' : ''} aria-pressed={camera === id} onClick={() => pickCamera(id)}>
              {VIEWS[id].label}
            </button>
          ))}
        </div>
      )}

      <div className="dock-foot">
        {inside && (
          <button type="button" className={`icon ${tray === 'map' ? 'on' : ''}`} aria-pressed={tray === 'map'} aria-label="Map of the rooms" onClick={() => flip('map')}>
            <MapIcon size={20} />
          </button>
        )}
        {inside ? (
          <div className="segmented" role="group" aria-label="Floor">
            {FLOOR_TABS.map(([id, name]) => (
              <button key={id} type="button" className={inside.floor === id ? 'on' : ''} aria-pressed={inside.floor === id} onClick={() => inside.floor !== id && onChangeInside(mainRoom(design, id))}>
                {name}
              </button>
            ))}
          </div>
        ) : (
          <div className="segmented" role="group" aria-label="Lift floors off to look inside">
            {LEVELS.map(([id, name]) => (
              <button key={id} type="button" className={id === cutaway ? 'on' : ''} aria-pressed={id === cutaway} aria-label={name} onClick={() => onChangeCutaway(id)}>
                {id === 'full' ? 'Whole' : name.split(' ')[0]}
              </button>
            ))}
          </div>
        )}
        <button type="button" className={`icon ${tray === 'light' ? 'on' : ''}`} aria-pressed={tray === 'light'} aria-label={inside ? 'Light' : 'Light and gates'} onClick={() => flip('light')}>
          <TimeIcon size={20} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="viewer" hidden={!active}>
      <div ref={host} className="viewer-canvas" />
      <div className="refine" aria-hidden="true">
        <div ref={bar} />
      </div>

      {failed ? (
        <div className="viewer-cover">
          <p>{failed}</p>
        </div>
      ) : (
        !started && (
          <div className="viewer-cover" role="status">
            <FacadeOutline />
            <p>Building your house…</p>
          </div>
        )
      )}

      {started && !failed && (
        <>
          <div className="side">
            <div className="segmented sheet where" role="group" aria-label="Where to look from">
              <button type="button" className={inside ? '' : 'on'} aria-pressed={!inside} onClick={() => onChangeInside(null)}>
                <House size={15} /> Outside
              </button>
              <button type="button" className={inside ? 'on' : ''} aria-pressed={!!inside} onClick={() => !inside && stepInside()}>
                <PersonStanding size={15} /> Inside
              </button>
            </div>

            {phone ? null : inside ? (
              <div className="walkmap sheet">
                <div className="segmented" role="group" aria-label="Floor">
                  {FLOOR_TABS.map(([id, name]) => (
                    <button
                      key={id}
                      type="button"
                      className={inside.floor === id ? 'on' : ''}
                      aria-pressed={inside.floor === id}
                      onClick={() => inside.floor !== id && onChangeInside(mainRoom(design, id))}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <MiniPlan
                  design={design}
                  floor={inside.floor}
                  current={inside.room}
                  onVisit={visitRoom}
                  marker={marker}
                />
              </div>
            ) : (
          <div className="levels sheet" role="group" aria-label="Lift floors off to look inside">
            {LEVELS.map(([id, name], i) => (
              <button
                key={id}
                type="button"
                className={`${id === cutaway ? 'on' : ''} ${i < lifted ? 'lifted' : ''}`}
                aria-pressed={id === cutaway}
                onClick={() => onChangeCutaway(id)}
              >
                <LevelMark i={i} />
                <span>{name}</span>
              </button>
            ))}
            {cutaway !== 'full' && (
              <button type="button" className="levels-edit" onClick={() => onEditFloor(cutaway)}>
                <PencilRuler size={15} />
                <span>Edit this plan</span>
              </button>
            )}
          </div>
            )}
          </div>

          {!covered && <div className="viewer-actions">
            <button type="button" className="btn sheet" onClick={takePhoto} disabled={!!job} title="Save this view as a large image">
              <Camera size={16} /> <span>Save photo</span>
            </button>
            <button type="button" className="btn sheet" onClick={exportModel} disabled={!!job} title="Download the house as a GLB file">
              <Box size={16} /> <span>Export 3D</span>
            </button>
          </div>}

          {phone && !covered && phoneDock}
          {!phone && <div className="dock sheet">
            {inside ? (
              <div className="dock-group" role="group" aria-label="Room">
                <button type="button" className="icon" onClick={() => goTo(stop - 1)} aria-label="Previous room" title="Previous room">
                  <ChevronLeft size={18} />
                </button>
                <span className="room-now" aria-live="polite">
                  {stops[stop]?.name ?? 'Inside'}
                </span>
                <button type="button" className="icon" onClick={() => goTo(stop + 1)} aria-label="Next room" title="Next room">
                  <ChevronRight size={18} />
                </button>
              </div>
            ) : (
              <div className="dock-group" role="group" aria-label="Camera">
                {CAMERAS.map((id) => (
                  <button key={id} type="button" className={camera === id ? 'on' : ''} aria-pressed={camera === id} onClick={() => pickCamera(id)}>
                    {VIEWS[id].label}
                  </button>
                ))}
              </div>
            )}
            <div className="dock-group" role="group" aria-label="Time of day">
              {TIMES.map(([id, name, Icon]) => (
                <button
                  key={id}
                  type="button"
                  className={`icon ${timeOfDay === id ? 'on' : ''}`}
                  aria-pressed={timeOfDay === id}
                  aria-label={name}
                  title={name}
                  onClick={() => onChangeTimeOfDay(id)}
                >
                  <Icon size={17} />
                </button>
              ))}
              <input
                type="range"
                className="range"
                min={-80}
                max={80}
                step={1}
                value={azimuth}
                aria-label="Sun direction"
                title="Sun direction"
                disabled={timeOfDay === 'night'}
                onChange={(e) => setAzimuth(parseFloat(e.target.value))}
              />
            </div>
            {inside ? (
              <div className="dock-group">
                <button type="button" className={roomLamps ? 'on' : ''} aria-pressed={roomLamps} onClick={() => setRoomLamps((v) => !v)}>
                  {roomLamps ? <Lightbulb size={16} /> : <LightbulbOff size={16} />} Room lights
                </button>
              </div>
            ) : (
            <div className="dock-group" role="group" aria-label="Gates">
              <button type="button" className={facade.porchGateOpen ? 'on' : ''} aria-pressed={facade.porchGateOpen} onClick={onToggleCarGate}>
                {facade.porchGateOpen ? <DoorOpen size={16} /> : <DoorClosed size={16} />} Car gate
              </button>
              {facade.splitDoubleGates && (
                <button type="button" className={facade.stairsGateOpen ? 'on' : ''} aria-pressed={facade.stairsGateOpen} onClick={onToggleStairsGate}>
                  {facade.stairsGateOpen ? <DoorOpen size={16} /> : <DoorClosed size={16} />} Stairs gate
                </button>
              )}
            </div>
            )}
          </div>}

          {inside && hint && !job && !preparing && !tray && !covered && (
            <div className="walk-hint" role="status">
              {phone ? 'Drag to look around. Tap the floor to walk there.' : 'Drag to look around. Click the floor to walk there, or use the arrow keys.'}
            </div>
          )}

          {(job || preparing) && (
            <div className="viewer-job sheet" role="status">
              {job ? job.label : inside ? 'Lighting the rooms' : 'Preparing the lights'}…{job?.progress != null && ` ${Math.round(job.progress * 100)}%`}
            </div>
          )}
        </>
      )}
    </div>
  );
};

/** One storey of the section drawing that doubles as the floor switch. */
const LevelMark: React.FC<{ i: number }> = ({ i }) => (
  <svg viewBox="0 0 34 24" width="34" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3">
    {i === 0 && <path d="M1 23.3H33M17 23V8H33V23M1 23V15H17" />}
    {i === 1 && <path d="M1 23.3H33M1 23V15M17 23V1M33 23V1M21.5 23V9a3.5 3.5 0 0 1 7 0V23" />}
    {i === 2 && <path d="M1 23.3H33M1 23V1M33 23V1M17 23V1M1 16H17M4 16V1M7 16V1M21.5 23V1M28.5 23V1" />}
    {i === 3 && <path d="M0 23.3H34M1 23V1M33 23V1M17 23V1M4 23V9H14V23M9 9V23M20 23V12a2.3 2.3 0 0 1 4.6 0V23M26 23V12a2.3 2.3 0 0 1 4.6 0V23" />}
  </svg>
);
