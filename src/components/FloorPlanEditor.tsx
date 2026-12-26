import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DoorOpen,
  Footprints,
  Magnet,
  MousePointer2,
  PaintRoller,
  Pencil,
  PlusSquare,
  Ruler,
  Sofa,
  SlidersHorizontal,
  SquareSplitHorizontal,
  X,
} from 'lucide-react';
import {
  EditorTool,
  FloorId,
  FloorPlan,
  HouseMeta,
  Opening,
  Room,
} from '../types/house';
import {
  clamp,
  FLOOR_FINISHES,
  formatArea,
  formatFeetInches,
  ROOM_TYPE_META,
  snapFeet,
} from '../utils/units';
import { BEDSIDE, COUNTER, SOFA, Side, bedPlace, guestSeats, kitchenRuns, openSidesOf } from '../utils/walls';
import { publicFile } from '../utils/published';
import { Place, canVisit, roomName } from '../utils/rooms';
import { usePinchZoom } from '../utils/usePinchZoom';

interface FloorPlanEditorProps {
  meta: HouseMeta;
  floors: Record<FloorId, FloorPlan>;
  activeFloor: FloorId;
  onSelectFloor: (floor: FloorId) => void;
  selectedItem: { kind: 'room' | 'opening'; id: string } | null;
  onSelectItem: (item: { kind: 'room' | 'opening'; id: string } | null) => void;
  onUpdateRoom: (floor: FloorId, roomId: string, patch: Partial<Room>, recordHistory?: boolean) => void;
  onAddRoom: (floor: FloorId, room: Room) => void;
  onUpdateOpening: (
    floor: FloorId,
    openingId: string,
    patch: Partial<Opening>,
    recordHistory?: boolean
  ) => void;
  onAddOpening: (floor: FloorId, opening: Opening) => void;
  onSnapshotHistory: () => void;
  compact?: boolean;
  /** Phone layout: the plan is for looking at until editing is switched on */
  phone?: boolean;
  onOpenOptions?: () => void;
  onStepInside?: (p: Place) => void;
}

type DragState =
  | {
      mode: 'move-room';
      roomId: string;
      startMouseX: number;
      startMouseY: number;
      origX: number;
      origY: number;
    }
  | {
      mode: 'resize-room';
      roomId: string;
      handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
      startMouseX: number;
      startMouseY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    }
  | {
      mode: 'move-opening';
      openingId: string;
      startMouseX: number;
      startMouseY: number;
      origX: number;
      origY: number;
    };

const SCALE = 22; // SVG units per foot
const MARGIN = 62; // Margin around plot for architectural dimensions

export const FloorPlanEditor: React.FC<FloorPlanEditorProps> = ({
  meta,
  floors,
  activeFloor,
  onSelectFloor,
  selectedItem,
  onSelectItem,
  onUpdateRoom,
  onAddRoom,
  onUpdateOpening,
  onAddOpening,
  onSnapshotHistory,
  compact = false,
  phone = false,
  onOpenOptions,
  onStepInside,
}) => {
  const floor = floors[activeFloor];
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [tool, setTool] = useState<EditorTool>('select');
  const [showDimensions, setShowDimensions] = useState(true);
  const [showFixtures, setShowFixtures] = useState(true);
  const [finishMode, setFinishMode] = useState<'blueprint' | 'materials'>('blueprint');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [overlayOpacity, setOverlayOpacity] = useState(0);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [hoverCoords, setHoverCoords] = useState<{ x: number; y: number } | null>(null);

  const plotW = meta.plotWidthFt * SCALE;
  const plotH = meta.plotDepthFt * SCALE;
  const viewW = plotW + MARGIN * 2;
  const viewH = plotH + MARGIN * 2;

  // On a phone a finger that means to move the plan would move a room, so editing is asked for first
  const [editing, setEditing] = useState(false);
  const locked = phone && !editing;
  /** Lettering, larger where the plan is drawn small */
  const type = phone ? 1.28 : 1;
  // Trimmed margins on a phone leave more of its width to the plan itself
  const trim = phone ? 26 : 0;
  const viewBox = `${trim} ${trim} ${viewW - trim * 2} ${viewH - trim * 2}`;
  usePinchZoom(svgRef, {
    base: [trim, trim, viewW - trim * 2, viewH - trim * 2],
    enabled: phone,
    pan: locked,
    onPinch: () => setDragState(null),
  });

  const clientToFeet = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const local = pt.matrixTransform(ctm.inverse());
    return {
      x: (local.x - MARGIN) / SCALE,
      y: (local.y - MARGIN) / SCALE,
    };
  }, []);

  useEffect(() => {
    if (!dragState) return;
    const step = snapEnabled ? 0.25 : 0.05;

    const handlePointerMove = (e: PointerEvent) => {
      const pos = clientToFeet(e.clientX, e.clientY);
      const dx = pos.x - dragState.startMouseX;
      const dy = pos.y - dragState.startMouseY;

      if (dragState.mode === 'move-room') {
        const room = floor.rooms.find((r) => r.id === dragState.roomId);
        if (!room) return;
        const nx = clamp(
          snapFeet(dragState.origX + dx, step),
          0.5,
          meta.plotWidthFt - 0.5 - room.w
        );
        const ny = clamp(
          snapFeet(dragState.origY + dy, step),
          0.5,
          meta.plotDepthFt - 0.5 - room.h
        );
        onUpdateRoom(activeFloor, dragState.roomId, { x: nx, y: ny }, false);
      } else if (dragState.mode === 'resize-room') {
        const minSize = 2.0;
        let { origX: x, origY: y, origW: w, origH: h } = dragState;
        const handle = dragState.handle;

        if (handle.includes('e')) {
          w = clamp(snapFeet(dragState.origW + dx, step), minSize, meta.plotWidthFt - 0.5 - x);
        }
        if (handle.includes('s')) {
          h = clamp(snapFeet(dragState.origH + dy, step), minSize, meta.plotDepthFt - 0.5 - y);
        }
        if (handle.includes('w')) {
          const right = dragState.origX + dragState.origW;
          const newX = clamp(snapFeet(dragState.origX + dx, step), 0.5, right - minSize);
          x = newX;
          w = right - newX;
        }
        if (handle.includes('n')) {
          const bottom = dragState.origY + dragState.origH;
          const newY = clamp(snapFeet(dragState.origY + dy, step), 0.5, bottom - minSize);
          y = newY;
          h = bottom - newY;
        }
        onUpdateRoom(
          activeFloor,
          dragState.roomId,
          {
            x: Number(x.toFixed(2)),
            y: Number(y.toFixed(2)),
            w: Number(w.toFixed(2)),
            h: Number(h.toFixed(2)),
          },
          false
        );
      } else if (dragState.mode === 'move-opening') {
        const nx = clamp(snapFeet(dragState.origX + dx, step), 0.5, meta.plotWidthFt - 0.5);
        const ny = clamp(snapFeet(dragState.origY + dy, step), 0.5, meta.plotDepthFt - 0.5);
        onUpdateOpening(activeFloor, dragState.openingId, { x: nx, y: ny }, false);
      }
    };

    const handlePointerUp = () => {
      setDragState(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [
    dragState,
    clientToFeet,
    snapEnabled,
    floor.rooms,
    meta.plotWidthFt,
    meta.plotDepthFt,
    activeFloor,
    onUpdateRoom,
    onUpdateOpening,
  ]);

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const pos = clientToFeet(e.clientX, e.clientY);
    const step = snapEnabled ? 0.5 : 0.25;
    const fx = clamp(snapFeet(pos.x, step), 1, meta.plotWidthFt - 1);
    const fy = clamp(snapFeet(pos.y, step), 1, meta.plotDepthFt - 1);

    if (tool === 'add-room') {
      const newW = 8;
      const newH = 8;
      const room: Room = {
        id: `${activeFloor}-room-${Date.now()}`,
        name: 'ROOM',
        type: 'bedroom',
        x: clamp(snapFeet(fx - newW / 2, 0.25), 0.75, meta.plotWidthFt - 0.75 - newW),
        y: clamp(snapFeet(fy - newH / 2, 0.25), 0.75, meta.plotDepthFt - 0.75 - newH),
        w: newW,
        h: newH,
        floorFinish: 'porcelain-cream',
        wallColor: '#f5f2ec',
        ceilingStyle: 'cove-led',
        isEnclosed: true,
      };
      onAddRoom(activeFloor, room);
      onSelectItem({ kind: 'room', id: room.id });
      setTool('select');
      return;
    }

    if (tool === 'add-door') {
      const opening: Opening = {
        id: `${activeFloor}-door-${Date.now()}`,
        kind: 'door',
        orientation: 'horizontal',
        x: fx,
        y: fy,
        width: 3.0,
        height: 7.0,
        sillHeight: 0,
        swingDir: 1,
        hingeSide: 'start',
        label: 'Door',
      };
      onAddOpening(activeFloor, opening);
      onSelectItem({ kind: 'opening', id: opening.id });
      setTool('select');
      return;
    }

    if (tool === 'add-window') {
      const opening: Opening = {
        id: `${activeFloor}-win-${Date.now()}`,
        kind: 'window',
        orientation: 'horizontal',
        x: fx,
        y: fy,
        width: 4.0,
        height: 4.5,
        sillHeight: 3.0,
        swingDir: 1,
        hingeSide: 'start',
        label: 'Window',
      };
      onAddOpening(activeFloor, opening);
      onSelectItem({ kind: 'opening', id: opening.id });
      setTool('select');
      return;
    }

    // Clicked empty background in select mode
    if ((e.target as SVGElement).dataset?.bg === 'true') {
      onSelectItem(null);
    }
  };

  /** The room or opening tapped on a phone, for the card under the plan */
  const chosen = (() => {
    const room = selectedItem?.kind === 'room' && floor.rooms.find((r) => r.id === selectedItem.id);
    if (room)
      return {
        name: roomName(room),
        size: `${formatFeetInches(room.w)} × ${formatFeetInches(room.h)}, ${formatArea(room.w, room.h)}`,
        place: canVisit(room.type, room.w, room.h) ? { floor: activeFloor, room: room.id } : null,
      };
    const op = selectedItem?.kind === 'opening' && floor.openings.find((o) => o.id === selectedItem.id);
    return op ? { name: op.label ?? 'Opening', size: `${formatFeetInches(op.width)} wide, ${formatFeetInches(op.height)} high`, place: null } : null;
  })();

  // Compute summary areas for current floor
  const coveredSqFt = Math.round(
    floor.rooms.filter((r) => r.isEnclosed).reduce((sum, r) => sum + r.w * r.h, 0)
  );
  const openSqFt = Math.round(
    floor.rooms.filter((r) => !r.isEnclosed).reduce((sum, r) => sum + r.w * r.h, 0)
  );

  // Render architectural fixture glyphs inside each room
  const renderFixtures = (room: Room) => {
    if (!showFixtures) return null;
    const rx = MARGIN + room.x * SCALE;
    const ry = MARGIN + room.y * SCALE;
    const rw = room.w * SCALE;
    const rh = room.h * SCALE;
    const stroke = 'rgba(20,32,31,0.34)';
    const accentStroke =
      'rgba(11,122,117,0.85)';

    if (room.type === 'stairs') {
      const midY = ry + rh / 2;
      const straightW = rw * 0.68;
      const steps = 7;
      const stepW = straightW / steps;
      const pivotX = rx + straightW;
      const pivotY = midY;
      return (
        <g pointerEvents="none">
          {/* Upper & lower flight divider */}
          <line x1={rx} y1={midY} x2={pivotX} y2={midY} stroke={stroke} strokeWidth={1.6} />
          {/* Straight treads */}
          {Array.from({ length: steps }).map((_, i) => {
            const tx = rx + i * stepW;
            return (
              <g key={i}>
                <line x1={tx} y1={ry} x2={tx} y2={midY} stroke={stroke} strokeWidth={1} />
                <line x1={tx} y1={midY} x2={tx} y2={ry + rh} stroke={stroke} strokeWidth={1} />
              </g>
            );
          })}
          {/* Winders on right */}
          <line x1={pivotX} y1={ry} x2={pivotX} y2={ry + rh} stroke={stroke} strokeWidth={1} />
          <line x1={pivotX} y1={pivotY} x2={rx + rw} y2={ry} stroke={stroke} strokeWidth={1} />
          <line
            x1={pivotX}
            y1={pivotY}
            x2={rx + rw}
            y2={ry + rh * 0.25}
            stroke={stroke}
            strokeWidth={1}
          />
          <line x1={pivotX} y1={pivotY} x2={rx + rw} y2={midY} stroke={stroke} strokeWidth={1} />
          <line
            x1={pivotX}
            y1={pivotY}
            x2={rx + rw}
            y2={ry + rh * 0.75}
            stroke={stroke}
            strokeWidth={1}
          />
          <line x1={pivotX} y1={pivotY} x2={rx + rw} y2={ry + rh} stroke={stroke} strokeWidth={1} />
          {/* Direction arrow (U-turn up) */}
          <path
            d={`M ${rx + 12} ${ry + rh * 0.76} L ${rx + rw * 0.82} ${ry + rh * 0.76} L ${
              rx + rw * 0.82
            } ${ry + rh * 0.24} L ${rx + rw * 0.35} ${ry + rh * 0.24}`}
            fill="none"
            stroke={accentStroke}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={`M ${rx + rw * 0.35 + 8} ${ry + rh * 0.24 - 5} L ${rx + rw * 0.35} ${
              ry + rh * 0.24
            } L ${rx + rw * 0.35 + 8} ${ry + rh * 0.24 + 5}`}
            fill="none"
            stroke={accentStroke}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    }

    if (room.type === 'open') {
      return (
        <g pointerEvents="none">
          <line
            x1={rx}
            y1={ry}
            x2={rx + rw}
            y2={ry + rh}
            stroke="rgba(20,32,31,0.4)"
            strokeDasharray="4 4"
            strokeWidth={1.2}
          />
          <line
            x1={rx + rw}
            y1={ry}
            x2={rx}
            y2={ry + rh}
            stroke="rgba(20,32,31,0.4)"
            strokeDasharray="4 4"
            strokeWidth={1.2}
          />
        </g>
      );
    }

    const rect = { x0: room.x, z0: room.y, x1: room.x + room.w, z1: room.y + room.h };
    /** Box standing against a wall, given in feet along the wall and out from it */
    const box = (side: Side, from: number, to: number, near: number, far: number) => {
      const [x0, y0, x1, y1] = {
        n: [from, near, to, far],
        s: [room.w - to, room.h - far, room.w - from, room.h - near],
        w: [near, room.h - to, far, room.h - from],
        e: [room.w - far, from, room.w - near, to],
      }[side];
      return { x: rx + x0 * SCALE, y: ry + y0 * SCALE, width: (x1 - x0) * SCALE, height: (y1 - y0) * SCALE };
    };

    if (room.type === 'storage' || room.type === 'dress') {
      const open = openSidesOf(rect, room, floor.rooms);
      return (
        <g pointerEvents="none" stroke={stroke} strokeWidth={1.1}>
          <line x1={rx + 2} y1={ry + 2} x2={rx + rw - 2} y2={ry + rh - 2} />
          <line x1={rx + rw - 2} y1={ry + 2} x2={rx + 2} y2={ry + rh - 2} strokeWidth={0.7} strokeDasharray="3 3" />
          {/* Doors towards the room it opens into */}
          {[...open].map((side) => (
            <rect key={side} {...box(side, 0, side === 'n' || side === 's' ? room.w : room.h, 0, 0.14)} fill="#ffffff" stroke="#14201f" />
          ))}
        </g>
      );
    }

    if (room.type === 'guest') {
      if (Math.min(room.w, room.h) < SOFA + 3.5) return null;
      const { side, sofa, left, right } = guestSeats(rect, floor.openings, openSidesOf(rect, room, floor.rooms));
      const len = side === 'n' || side === 's' ? room.w : room.h;
      return (
        <g pointerEvents="none" fill="none" stroke={stroke} strokeWidth={1.2}>
          <rect {...box(side, sofa[0], sofa[1], 0.15, SOFA)} rx={5} />
          <rect {...box(side, sofa[0], sofa[1], 0.15, 0.9)} rx={4} />
          {left && <rect {...box(side, 0.15, SOFA, left[0], left[1])} rx={5} />}
          {left && <rect {...box(side, 0.15, 0.9, left[0], left[1])} rx={4} />}
          {right && <rect {...box(side, len - SOFA, len - 0.15, right[0], right[1])} rx={5} />}
          {right && <rect {...box(side, len - 0.9, len - 0.15, right[0], right[1])} rx={4} />}
        </g>
      );
    }

    if (room.type === 'kitchen') {
      if (room.w < 4 || room.h < 4) return null;
      const { main, second, sinkOn } = kitchenRuns(rect, floor.openings, openSidesOf(rect, room, floor.rooms));
      const sinkRun = sinkOn === 'second' && second ? second : main;
      const hobRun = sinkRun === main ? second : main;
      const sink = sinkRun.from + (sinkRun.to - sinkRun.from) * 0.45;
      const hob = hobRun && (hobRun.from + hobRun.to) / 2;
      return (
        <g pointerEvents="none" fill="none" stroke={stroke} strokeWidth={1.2}>
          {[main, second].map((r) => r && <rect key={r.side} {...box(r.side, r.from, r.to, 0.1, COUNTER)} />)}
          <rect {...box(sinkRun.side, sink - 0.75, sink + 0.75, 0.5, 1.6)} rx={2} />
          {hobRun &&
            hob &&
            [-0.42, 0.42].flatMap((a) =>
              [0.7, 1.45].map((o) => {
                const b = box(hobRun.side, hob + a, hob + a, o, o);
                return <circle key={`${a},${o}`} cx={b.x} cy={b.y} r={4.5} />;
              })
            )}
        </g>
      );
    }

    if (room.type === 'bedroom') {
      if (room.w < 7 || room.h < 7) return null;
      const { side, at, w, d, tables } = bedPlace(rect, floor.openings, openSidesOf(rect, room, floor.rooms));
      const [from, to, pillow] = [at - w / 2, at + w / 2, w * 0.42];
      return (
        <g pointerEvents="none" fill="none" stroke={stroke} strokeWidth={1.2}>
          <rect {...box(side, from, to, 0.2, d + 0.3)} rx={4} />
          {[from + w * 0.05, from + w * 0.53].map((p) => (
            <rect key={p} {...box(side, p, p + pillow, 0.45, 1.6)} rx={3} />
          ))}
          <rect {...box(side, from, to, 2.4, 2.4)} strokeDasharray="3 3" />
          {tables[0] && <rect {...box(side, from - BEDSIDE, from - BEDSIDE + 1.45, 0.1, 1.4)} rx={2} />}
          {tables[1] && <rect {...box(side, to + BEDSIDE - 1.45, to + BEDSIDE, 0.1, 1.4)} rx={2} />}
        </g>
      );
    }

    if (room.type === 'bath' && rw >= 60 && rh >= 45) {
      return (
        <g pointerEvents="none">
          {/* Toilet */}
          <rect x={rx + 8} y={ry + 6} width={14} height={8} rx={2} fill="none" stroke={stroke} />
          <ellipse cx={rx + 15} cy={ry + 21} rx={6.5} ry={8.5} fill="none" stroke={stroke} />
          {/* Vanity sink */}
          <rect
            x={rx + rw - 28}
            y={ry + 6}
            width={20}
            height={13}
            rx={4}
            fill="none"
            stroke={stroke}
          />
          <circle cx={rx + rw - 18} cy={ry + 12.5} r={2} fill="none" stroke={stroke} />
        </g>
      );
    }

    if (room.type === 'living' && rw >= 140 && rh >= 140) {
      return (
        <g pointerEvents="none">
          {/* Subtle L-sofa outline */}
          <path
            d={`M ${rx + 14} ${ry + 16} H ${rx + 96} V ${ry + 36} H ${rx + 36} V ${ry + 98} H ${
              rx + 14
            } Z`}
            fill="none"
            stroke={stroke}
            strokeWidth={1.2}
          />
          <rect x={rx + 50} y={ry + 50} width={38} height={24} rx={3} fill="none" stroke={stroke} />
        </g>
      );
    }

    if (room.type === 'porch' && rw >= 150 && rh >= 200) {
      const cw = Math.min(110, rw * 0.54);
      const ch = Math.min(205, rh * 0.72);
      const cx = rx + (rw - cw) / 2;
      const cy = ry + (rh - ch) / 2 + 12;
      return (
        <g pointerEvents="none" opacity={0.55}>
          <rect
            x={cx}
            y={cy}
            width={cw}
            height={ch}
            rx={22}
            fill="none"
            stroke={stroke}
            strokeDasharray="6 4"
            strokeWidth={1.3}
          />
          <rect x={cx + 12} y={cy + 34} width={cw - 24} height={ch - 78} rx={10} fill="none" stroke={stroke} />
        </g>
      );
    }

    return null;
  };

  // Render an architectural door / window / gate symbol
  const renderOpening = (op: Opening) => {
    const isSelected = selectedItem?.kind === 'opening' && selectedItem.id === op.id;
    const cx = MARGIN + op.x * SCALE;
    const cy = MARGIN + op.y * SCALE;
    const span = op.width * SCALE;
    const half = span / 2;
    const isHoriz = op.orientation === 'horizontal';

    const startDrag = (e: React.PointerEvent) => {
      if (locked) return;
      e.stopPropagation();
      onSelectItem({ kind: 'opening', id: op.id });
      if (tool !== 'select') return;
      onSnapshotHistory();
      const pos = clientToFeet(e.clientX, e.clientY);
      setDragState({
        mode: 'move-opening',
        openingId: op.id,
        startMouseX: pos.x,
        startMouseY: pos.y,
        origX: op.x,
        origY: op.y,
      });
    };

    const color = isSelected
      ? '#0b7a75'
      : op.kind === 'window'
        ? '#c8372d'
        : '#14201f';

    if (op.kind === 'window') {
      return (
        <g
          key={op.id}
          onPointerDown={startDrag}
          style={{ cursor: tool === 'select' ? 'move' : 'pointer' }}
        >
          {isHoriz ? (
            <>
              <rect
                x={cx - half}
                y={cy - 4.5}
                width={span}
                height={9}
                fill="#ffffff"
                stroke={color}
                strokeWidth={isSelected ? 2 : 1.5}
              />
              <line x1={cx - half} y1={cy} x2={cx + half} y2={cy} stroke={color} strokeWidth={1.2} />
            </>
          ) : (
            <>
              <rect
                x={cx - 4.5}
                y={cy - half}
                width={9}
                height={span}
                fill="#ffffff"
                stroke={color}
                strokeWidth={isSelected ? 2 : 1.5}
              />
              <line x1={cx} y1={cy - half} x2={cx} y2={cy + half} stroke={color} strokeWidth={1.2} />
            </>
          )}
        </g>
      );
    }

    if (op.kind === 'gate') {
      const gateTag = (op.label ?? 'GATE').toUpperCase();
      const shortText =
        op.width < 4.5
          ? `${gateTag} (${formatFeetInches(op.width)})`
          : `${gateTag} (${formatFeetInches(op.width)})`;
      return (
        <g
          key={op.id}
          onPointerDown={startDrag}
          style={{ cursor: tool === 'select' ? 'move' : 'pointer' }}
        >
          <rect
            x={isHoriz ? cx - half : cx - 5}
            y={isHoriz ? cy - 5 : cy - half}
            width={isHoriz ? span : 10}
            height={isHoriz ? 10 : span}
            fill="#ffffff"
            stroke={color}
            strokeWidth={isSelected ? 2.5 : 2}
            strokeDasharray="6 3"
          />
          <text
            x={cx}
            y={cy + 18}
            textAnchor="middle"
            fontSize={op.width < 4.5 ? 7.5 : 8.5}
            fill="#14201f"
            fontFamily="inherit"
            fontWeight={600}
          >
            {shortText}
          </text>
        </g>
      );
    }

    if (op.kind === 'sliding-door') {
      return (
        <g
          key={op.id}
          onPointerDown={startDrag}
          style={{ cursor: tool === 'select' ? 'move' : 'pointer' }}
        >
          {isHoriz ? (
            <>
              <rect
                x={cx - half}
                y={cy - 4.5}
                width={span}
                height={9}
                fill="#ffffff"
                stroke={color}
                strokeWidth={isSelected ? 2 : 1.5}
              />
              <line x1={cx - half + 2} y1={cy - 1.5} x2={cx + 6} y2={cy - 1.5} stroke={color} strokeWidth={2} />
              <line x1={cx - 6} y1={cy + 1.5} x2={cx + half - 2} y2={cy + 1.5} stroke={color} strokeWidth={2} />
            </>
          ) : (
            <>
              <rect
                x={cx - 4.5}
                y={cy - half}
                width={9}
                height={span}
                fill="#ffffff"
                stroke={color}
                strokeWidth={isSelected ? 2 : 1.5}
              />
              <line x1={cx - 1.5} y1={cy - half + 2} x2={cx - 1.5} y2={cy + 6} stroke={color} strokeWidth={2} />
              <line x1={cx + 1.5} y1={cy - 6} x2={cx + 1.5} y2={cy + half - 2} stroke={color} strokeWidth={2} />
            </>
          )}
        </g>
      );
    }

    if (op.kind === 'double-door') {
      const leaf = half;
      const dir = op.swingDir;
      return (
        <g
          key={op.id}
          onPointerDown={startDrag}
          style={{ cursor: tool === 'select' ? 'move' : 'pointer' }}
        >
          {isHoriz ? (
            <>
              <rect x={cx - half} y={cy - 4} width={span} height={8} fill="#ffffff" />
              <line x1={cx - half} y1={cy} x2={cx - half} y2={cy + dir * leaf} stroke={color} strokeWidth={2.2} />
              <line x1={cx + half} y1={cy} x2={cx + half} y2={cy + dir * leaf} stroke={color} strokeWidth={2.2} />
              <path
                d={`M ${cx - half} ${cy + dir * leaf} A ${leaf} ${leaf} 0 0 ${dir > 0 ? 0 : 1} ${cx} ${cy}`}
                fill="none"
                stroke={color}
                strokeWidth={1.2}
                strokeDasharray="3 2"
              />
              <path
                d={`M ${cx + half} ${cy + dir * leaf} A ${leaf} ${leaf} 0 0 ${dir > 0 ? 1 : 0} ${cx} ${cy}`}
                fill="none"
                stroke={color}
                strokeWidth={1.2}
                strokeDasharray="3 2"
              />
            </>
          ) : (
            <>
              <rect x={cx - 4} y={cy - half} width={8} height={span} fill="#ffffff" />
              <line x1={cx} y1={cy - half} x2={cx + dir * leaf} y2={cy - half} stroke={color} strokeWidth={2.2} />
              <line x1={cx} y1={cy + half} x2={cx + dir * leaf} y2={cy + half} stroke={color} strokeWidth={2.2} />
              <path
                d={`M ${cx + dir * leaf} ${cy - half} A ${leaf} ${leaf} 0 0 ${dir > 0 ? 1 : 0} ${cx} ${cy}`}
                fill="none"
                stroke={color}
                strokeWidth={1.2}
                strokeDasharray="3 2"
              />
              <path
                d={`M ${cx + dir * leaf} ${cy + half} A ${leaf} ${leaf} 0 0 ${dir > 0 ? 0 : 1} ${cx} ${cy}`}
                fill="none"
                stroke={color}
                strokeWidth={1.2}
                strokeDasharray="3 2"
              />
            </>
          )}
        </g>
      );
    }

    // Standard single door
    const dir = op.swingDir;
    const isStart = op.hingeSide === 'start';
    if (isHoriz) {
      const hingeX = isStart ? cx - half : cx + half;
      const latchX = isStart ? cx + half : cx - half;
      const sweep = (isStart && dir > 0) || (!isStart && dir < 0) ? 0 : 1;
      return (
        <g
          key={op.id}
          onPointerDown={startDrag}
          style={{ cursor: tool === 'select' ? 'move' : 'pointer' }}
        >
          <rect x={cx - half} y={cy - 4} width={span} height={8} fill="#ffffff" />
          <line x1={hingeX} y1={cy} x2={hingeX} y2={cy + dir * span} stroke={color} strokeWidth={2.2} />
          <path
            d={`M ${hingeX} ${cy + dir * span} A ${span} ${span} 0 0 ${sweep} ${latchX} ${cy}`}
            fill="none"
            stroke={color}
            strokeWidth={1.2}
            strokeDasharray="3 2"
          />
          <circle cx={hingeX} cy={cy} r={2.5} fill={color} />
        </g>
      );
    } else {
      const hingeY = isStart ? cy - half : cy + half;
      const latchY = isStart ? cy + half : cy - half;
      const sweep = (isStart && dir > 0) || (!isStart && dir < 0) ? 1 : 0;
      return (
        <g
          key={op.id}
          onPointerDown={startDrag}
          style={{ cursor: tool === 'select' ? 'move' : 'pointer' }}
        >
          <rect x={cx - 4} y={cy - half} width={8} height={span} fill="#ffffff" />
          <line x1={cx} y1={hingeY} x2={cx + dir * span} y2={hingeY} stroke={color} strokeWidth={2.2} />
          <path
            d={`M ${cx + dir * span} ${hingeY} A ${span} ${span} 0 0 ${sweep} ${cx} ${latchY}`}
            fill="none"
            stroke={color}
            strokeWidth={1.2}
            strokeDasharray="3 2"
          />
          <circle cx={cx} cy={hingeY} r={2.5} fill={color} />
        </g>
      );
    }
  };

  return (
    <div className="canvas">
      <div className="tools">
        <div className="segmented" role="group" aria-label="Floor">
          {(['ground', 'first', 'third'] as FloorId[]).map((fid) => (
            <button key={fid} type="button" className={activeFloor === fid ? 'on' : ''} aria-pressed={activeFloor === fid} onClick={() => onSelectFloor(fid)}>
              {floors[fid].shortLabel}
            </button>
          ))}
        </div>

        {phone && (
          <button
            type="button"
            className={`btn ${editing ? 'on' : ''}`}
            aria-pressed={editing}
            onClick={() => {
              setEditing((v) => !v);
              setTool('select');
            }}
          >
            {editing ? 'Done' : <><Pencil size={15} /> Edit</>}
          </button>
        )}

        {!locked && <div className="tool-group" role="group" aria-label="Tools">
          {(
            [
              ['select', 'Select', 'Select, move and resize', MousePointer2],
              ['add-room', 'Room', 'Add a room', PlusSquare],
              ['add-door', 'Door', 'Add a door', DoorOpen],
              ['add-window', 'Window', 'Add a window', SquareSplitHorizontal],
            ] as const
          ).map(([id, name, hint, Icon]) => (
            <button key={id} type="button" className={`btn quiet ${tool === id ? 'on' : ''}`} aria-pressed={tool === id} aria-label={hint} title={hint} onClick={() => setTool(id)}>
              <Icon size={16} />
              {!compact && <span>{name}</span>}
            </button>
          ))}
        </div>}

        <div className="tool-group" role="group" aria-label="Show">
          {(
            [
              [finishMode === 'materials', () => setFinishMode((m) => (m === 'blueprint' ? 'materials' : 'blueprint')), 'Floor finishes', PaintRoller],
              [showFixtures, () => setShowFixtures((v) => !v), 'Furniture and fixtures', Sofa],
              [showDimensions, () => setShowDimensions((v) => !v), 'Dimensions', Ruler],
              [snapEnabled, () => setSnapEnabled((v) => !v), 'Snap to 3 inches', Magnet],
            ] as const
          ).slice(0, locked ? 3 : 4).map(([on, flip, name, Icon]) => (
            <button key={name} type="button" className={`btn quiet square ${on ? 'on' : ''}`} aria-pressed={on} aria-label={name} title={name} onClick={flip}>
              <Icon size={16} />
            </button>
          ))}
        </div>

        {floor.referenceImage && (
          <label className="underlay" title="Fade the architect's original plan in underneath">
            <span>Original plan</span>
            <input type="range" className="range" min={0} max={0.7} step={0.05} value={overlayOpacity} onChange={(e) => setOverlayOpacity(parseFloat(e.target.value))} />
          </label>
        )}
      </div>

      {tool !== 'select' && (
        <div className="hint" role="status">
          {phone ? 'Tap' : 'Click'} on the plan to place the {tool.replace('add-', '')}.
          <button type="button" className="btn quiet" onClick={() => setTool('select')}>
            Cancel
          </button>
        </div>
      )}

      {/* Main SVG Architectural Canvas */}
      <div className="paper">
        <svg
          ref={svgRef}
          viewBox={viewBox}
          className="plan"
          onClick={handleCanvasClick}
          onPointerMove={(e) => {
            const pos = clientToFeet(e.clientX, e.clientY);
            if (
              pos.x >= 0 &&
              pos.x <= meta.plotWidthFt &&
              pos.y >= 0 &&
              pos.y <= meta.plotDepthFt
            ) {
              setHoverCoords(pos);
            } else {
              setHoverCoords(null);
            }
          }}
          onPointerLeave={() => setHoverCoords(null)}
        >
          <defs>
            {/* 1-foot CAD grid pattern */}
            <pattern id="grid-1ft" width={SCALE} height={SCALE} patternUnits="userSpaceOnUse">
              <path
                d={`M ${SCALE} 0 L 0 0 0 ${SCALE}`}
                fill="none"
                stroke="rgba(20,32,31,0.07)"
                strokeWidth="0.7"
              />
            </pattern>
            {/* Exterior masonry hatch */}
            <pattern
              id="wall-hatch"
              width={6}
              height={6}
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line x1={0} y1={0} x2={0} y2={6} stroke="#14201f" strokeWidth={0.9} />
            </pattern>
          </defs>

          {/* Outer clickable background */}
          <rect
            x={0}
            y={0}
            width={viewW}
            height={viewH}
            fill="transparent"
            data-bg="true"
          />

          {/* Plot Boundary Shell */}
          <g>
            {/* Plot base */}
            <rect
              x={MARGIN}
              y={MARGIN}
              width={plotW}
              height={plotH}
              fill="#3d4a48"
              stroke="#14201f"
              strokeWidth={2}
              data-bg="true"
            />
            {/* Architectural 1ft Grid */}
            <rect
              x={MARGIN}
              y={MARGIN}
              width={plotW}
              height={plotH}
              fill="url(#grid-1ft)"
              pointerEvents="none"
            />

            {/* Optional original blueprint underlay */}
            {floor.referenceImage && overlayOpacity > 0 && (
              <image
                href={publicFile(floor.referenceImage)}
                x={MARGIN - 64}
                y={MARGIN - 122}
                width={plotW + 140}
                height={plotH + 266}
                opacity={overlayOpacity}
                preserveAspectRatio="xMidYMid meet"
                pointerEvents="none"
              />
            )}

            {/* 9" Exterior Structural Wall Frame */}
            <path
              d={`M ${MARGIN} ${MARGIN} H ${MARGIN + plotW} V ${MARGIN + plotH} H ${MARGIN} Z M ${
                MARGIN + meta.exteriorWallFt * SCALE
              } ${MARGIN + meta.exteriorWallFt * SCALE} V ${
                MARGIN + plotH - meta.exteriorWallFt * SCALE
              } H ${MARGIN + plotW - meta.exteriorWallFt * SCALE} V ${
                MARGIN + meta.exteriorWallFt * SCALE
              } Z`}
              fill="#ffffff" fillOpacity={0.12}
              fillRule="evenodd"
              pointerEvents="none"
            />
            <path
              d={`M ${MARGIN} ${MARGIN} H ${MARGIN + plotW} V ${MARGIN + plotH} H ${MARGIN} Z M ${
                MARGIN + meta.exteriorWallFt * SCALE
              } ${MARGIN + meta.exteriorWallFt * SCALE} V ${
                MARGIN + plotH - meta.exteriorWallFt * SCALE
              } H ${MARGIN + plotW - meta.exteriorWallFt * SCALE} V ${
                MARGIN + meta.exteriorWallFt * SCALE
              } Z`}
              fill="url(#wall-hatch)"
              fillRule="evenodd"
              pointerEvents="none"
            />
          </g>

          {/* Rooms Layer */}
          {floor.rooms.map((room) => {
            const isSelected = selectedItem?.kind === 'room' && selectedItem.id === room.id;
            const metaInfo = ROOM_TYPE_META[room.type];
            const finishInfo = FLOOR_FINISHES[room.floorFinish];
            const rx = MARGIN + room.x * SCALE;
            const ry = MARGIN + room.y * SCALE;
            const rw = room.w * SCALE;
            const rh = room.h * SCALE;

            const fillColor =
              finishMode === 'materials' ? finishInfo.color : metaInfo.tint;
            const textColor = '#14201f';
            const subTextColor =
              'rgba(20,32,31,0.72)';

            return (
              <g
                key={room.id}
                onClick={locked ? () => onSelectItem({ kind: 'room', id: room.id }) : undefined}
                onPointerDown={(e) => {
                  if (locked) return;
                  e.stopPropagation();
                  onSelectItem({ kind: 'room', id: room.id });
                  if (tool !== 'select') return;
                  onSnapshotHistory();
                  const pos = clientToFeet(e.clientX, e.clientY);
                  setDragState({
                    mode: 'move-room',
                    roomId: room.id,
                    startMouseX: pos.x,
                    startMouseY: pos.y,
                    origX: room.x,
                    origY: room.y,
                  });
                }}
                style={{ cursor: tool === 'select' ? 'grab' : 'crosshair' }}
              >
                <rect
                  x={rx}
                  y={ry}
                  width={rw}
                  height={rh}
                  fill={fillColor}
                  fillOpacity={overlayOpacity > 0 ? 1 - overlayOpacity : 1}
                  stroke={isSelected ? '#0b7a75' : '#14201f'}
                  strokeWidth={isSelected ? 3 : 1}
                  strokeDasharray={room.isEnclosed ? undefined : '5 3'}
                />

                {/* Fixtures */}
                {renderFixtures(room)}

                {/* Room Name + Dimension Callout */}
                {(() => {
                  const isVerticalLabel = rw < 72 && rh > rw * 1.25;
                  const labelX = rx + rw / 2;
                  const labelY =
                    room.id === 'gf-stairs' ? ry + rh * 0.76 : ry + rh / 2;
                  return (
                    <g
                      pointerEvents="none"
                      transform={
                        isVerticalLabel
                          ? `rotate(-90 ${labelX} ${labelY})`
                          : undefined
                      }
                    >
                      <text
                        x={labelX}
                        y={labelY - (showDimensions ? 4 : -4)}
                        textAnchor="middle"
                        fontSize={
                          !isVerticalLabel && rw < 85 ? 8.5 : 10.5 * type
                        }
                        fontWeight={700}
                        fill={textColor}
                        fontFamily="inherit"
                        letterSpacing="0.04em"
                      >
                        {room.name}
                      </text>
                      {showDimensions && (
                        <text
                          x={labelX}
                          y={labelY + 10 * type}
                          textAnchor="middle"
                          fontSize={
                            !isVerticalLabel && rw < 85 ? 7.5 : 9 * type
                          }
                          fill={subTextColor}
                          fontFamily="inherit"
                        >
                          {formatFeetInches(room.w)} × {formatFeetInches(room.h)}
                        </text>
                      )}
                      {showDimensions && !phone && !isVerticalLabel && rw >= 110 && rh >= 85 && room.id !== 'gf-stairs' && (
                        <text
                          x={labelX}
                          y={labelY + 23}
                          textAnchor="middle"
                          fontSize={8}
                          fill={subTextColor}
                          opacity={0.75}
                          fontFamily="inherit"
                        >
                          {formatArea(room.w, room.h)}
                        </text>
                      )}
                    </g>
                  );
                })()}

                {/* 8 Resize Handles when selected */}
                {isSelected && tool === 'select' && !locked && (
                  <g>
                    {(
                      [
                        ['nw', rx, ry, 'nwse-resize'],
                        ['n', rx + rw / 2, ry, 'ns-resize'],
                        ['ne', rx + rw, ry, 'nesw-resize'],
                        ['e', rx + rw, ry + rh / 2, 'ew-resize'],
                        ['se', rx + rw, ry + rh, 'nwse-resize'],
                        ['s', rx + rw / 2, ry + rh, 'ns-resize'],
                        ['sw', rx, ry + rh, 'nesw-resize'],
                        ['w', rx, ry + rh / 2, 'ew-resize'],
                      ] as const
                    ).map(([handle, hx, hy, cursor]) => (
                      <rect
                        key={handle}
                        x={hx - (phone ? 9 : 4.5)}
                        y={hy - (phone ? 9 : 4.5)}
                        width={phone ? 18 : 9}
                        height={phone ? 18 : 9}
                        fill="#ffffff"
                        stroke="#0b7a75"
                        strokeWidth={1.5}
                        style={{ cursor }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onSnapshotHistory();
                          const pos = clientToFeet(e.clientX, e.clientY);
                          setDragState({
                            mode: 'resize-room',
                            roomId: room.id,
                            handle,
                            startMouseX: pos.x,
                            startMouseY: pos.y,
                            origX: room.x,
                            origY: room.y,
                            origW: room.w,
                            origH: room.h,
                          });
                        }}
                      />
                    ))}
                  </g>
                )}
              </g>
            );
          })}

          {/* Openings (Doors, Windows, Gates) Layer */}
          <g>
            {floor.openings.map((op) => (
              <g key={op.id} onClick={locked ? () => onSelectItem({ kind: 'opening', id: op.id }) : undefined}>
                {renderOpening(op)}
              </g>
            ))}
          </g>

          {/* Ground Floor Intermediate Gate Pillar between Car Gate & Stairs Gate (Feedback #1) */}
          {activeFloor === 'ground' &&
            floor.openings.some((o) => o.id === 'gf-o-gate-car') &&
            floor.openings.some((o) => o.id === 'gf-o-gate-stairs') && (
              <g pointerEvents="none">
                <rect
                  x={MARGIN + 10.0 * SCALE}
                  y={MARGIN + 33.25 * SCALE}
                  width={0.85 * SCALE}
                  height={0.9 * SCALE}
                  fill="#14201f"
                  stroke="#14201f"
                  strokeWidth={1.6}
                  rx={1.5}
                />
                <text
                  x={MARGIN + 10.42 * SCALE}
                  y={MARGIN + 32.85 * SCALE}
                  textAnchor="middle"
                  fontSize={7.2}
                  fontWeight={700}
                  fill="#14201f"
                  fontFamily="inherit"
                >
                  PILLAR
                </text>
              </g>
            )}

          {/* Outer Plot Architectural Dimension Lines */}
          {showDimensions && (
            <g pointerEvents="none" fontFamily="inherit" fontSize={11} fill="#4b5a58">
              {/* Top width dimension */}
              <line x1={MARGIN} y1={MARGIN - 24} x2={MARGIN + plotW} y2={MARGIN - 24} stroke="#4b5a58" />
              <line x1={MARGIN} y1={MARGIN - 30} x2={MARGIN} y2={MARGIN - 18} stroke="#14201f" />
              <line x1={MARGIN + plotW} y1={MARGIN - 30} x2={MARGIN + plotW} y2={MARGIN - 18} stroke="#14201f" />
              <rect x={MARGIN + plotW / 2 - 42} y={MARGIN - 33} width={84} height={17} fill="#f3f6f5" />
              <text x={MARGIN + plotW / 2} y={MARGIN - 21} textAnchor="middle" fill="#14201f" fontWeight={600}>
                {formatFeetInches(meta.plotWidthFt)}
              </text>

              {/* Left depth dimension */}
              <line x1={MARGIN - 24} y1={MARGIN} x2={MARGIN - 24} y2={MARGIN + plotH} stroke="#4b5a58" />
              <line x1={MARGIN - 30} y1={MARGIN} x2={MARGIN - 18} y2={MARGIN} stroke="#14201f" />
              <line x1={MARGIN - 30} y1={MARGIN + plotH} x2={MARGIN - 18} y2={MARGIN + plotH} stroke="#14201f" />
              <rect x={MARGIN - 33} y={MARGIN + plotH / 2 - 42} width={17} height={84} fill="#f3f6f5" />
              <text
                x={MARGIN - 21}
                y={MARGIN + plotH / 2}
                textAnchor="middle"
                transform={`rotate(-90 ${MARGIN - 21} ${MARGIN + plotH / 2})`}
                fill="#14201f"
                fontWeight={600}
              >
                {formatFeetInches(meta.plotDepthFt)}
              </text>

              {/* Right neighbor boundary label */}
              <text
                x={MARGIN + plotW + 22}
                y={MARGIN + plotH / 2}
                textAnchor="middle"
                transform={`rotate(90 ${MARGIN + plotW + 22} ${MARGIN + plotH / 2})`}
                fill="#4b5a58"
                fontSize={10}
              >
                House next door
              </text>

              {/* Bottom Street Front label */}
              <rect x={MARGIN + plotW / 2 - 78} y={MARGIN + plotH + 22} width={156} height={22} fill="none" />
              <text x={MARGIN + plotW / 2} y={MARGIN + plotH + 36} textAnchor="middle" fill="#14201f" fontWeight={600} fontSize={11}>
                Street side
              </text>
            </g>
          )}
        </svg>
      </div>

      {locked && chosen ? (
        <div className="chosen">
          <div>
            <strong>{chosen.name}</strong>
            <span>{chosen.size}</span>
          </div>
          {chosen.place && (
            <button type="button" className="btn" onClick={() => onStepInside?.(chosen.place!)}>
              <Footprints size={16} /> Go in
            </button>
          )}
          <button type="button" className="btn" onClick={onOpenOptions}>
            <SlidersHorizontal size={16} /> Change
          </button>
          <button type="button" className="btn quiet square" onClick={() => onSelectItem(null)} aria-label="Close">
            <X size={18} />
          </button>
        </div>
      ) : (
      <div className="readout">
        <span>
          Covered <b>{coveredSqFt} sq ft</b>
        </span>
        <span>
          Open <b>{openSqFt} sq ft</b>
        </span>
        <span>
          Ceiling <b>{formatFeetInches(floor.ceilingHeightFt)}</b>
        </span>
        <span className="end">
          {hoverCoords ? `${formatFeetInches(hoverCoords.x)} from left, ${formatFeetInches(hoverCoords.y)} from back` : 'Drag a room to move it, or its handles to resize'}
        </span>
      </div>
      )}
    </div>
  );
};
