import React, { useImperativeHandle, useRef } from 'react';
import { FloorId, HouseDesign, Room } from '../types/house';
import { canVisit, roomName } from '../utils/rooms';

export interface Marker {
  move: (x: number, z: number, yaw: number, half: number) => void;
}

interface MiniPlanProps {
  design: HouseDesign;
  floor: FloorId;
  current: string;
  onVisit: (room: string) => void;
  /** Moves the "you are here" marker directly, without rendering, many times a second */
  marker: React.Ref<Marker>;
}

const TYPE = 1.5;

/** The part of a room its name can use: what a smaller room drawn on top of it leaves free. */
const labelBox = (r: Room, all: Room[]) => {
  let { y, h } = r;
  for (const o of all) {
    if (o === r || o.w * o.h >= r.w * r.h || o.x > r.x + r.w - 1 || o.x + o.w < r.x + 1) continue;
    if (Math.abs(o.y - y) < 0.4) [y, h] = [o.y + o.h, y + h - o.y - o.h];
    else if (Math.abs(o.y + o.h - y - h) < 0.4) h = o.y - y;
  }
  return { x: r.x, y, w: r.w, h };
};

/** Name set in one or two lines, turned when the room is tall and narrow. */
const Label: React.FC<{ r: Room; all: Room[] }> = ({ r, all }) => {
  const name = roomName(r);
  const m = name.match(/^(.*?)\s*\((.*)\)$/);
  const words = name.split(' ');
  const full = m ? [m[1], m[2]] : words.length > 2 ? [words.slice(0, -1).join(' '), words[words.length - 1]] : [name];
  const box = labelBox(r, all);
  const fit = (lines: string[]) => {
    const long = Math.max(...lines.map((l) => l.length)) * TYPE * 0.56;
    const tall = lines.length * TYPE * 1.15;
    if (long < box.w - 0.5 && tall < box.h - 0.3) return { lines, turned: false };
    return long < box.h - 0.5 && tall < box.w - 0.3 ? { lines, turned: true } : null;
  };
  const best = fit(full) ?? fit([full[0]]);
  if (!best) return null;
  const { lines, turned } = best;
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  return (
    <text fontSize={TYPE} textAnchor="middle" transform={`translate(${cx} ${cy})${turned ? ' rotate(-90)' : ''}`}>
      {lines.map((l, i) => (
        <tspan key={i} x={0} y={(i - (lines.length - 1) / 2) * TYPE * 1.15 + TYPE * 0.35}>
          {l}
        </tspan>
      ))}
    </text>
  );
};

export const MiniPlan: React.FC<MiniPlanProps> = ({ design, floor, current, onVisit, marker }) => {
  const here = useRef<SVGGElement>(null);
  const cone = useRef<SVGPathElement>(null);
  const { plotWidthFt: W, plotDepthFt: D } = design.meta;
  const rooms = design.floors[floor].rooms;

  useImperativeHandle(marker, () => ({
    move: (x, z, yaw, half) => {
      here.current?.setAttribute('transform', `translate(${x.toFixed(2)} ${z.toFixed(2)}) rotate(${((yaw * 180) / Math.PI).toFixed(1)})`);
      const [s, c] = [Math.sin(half) * 7, Math.cos(half) * 7];
      cone.current?.setAttribute('d', `M0 0L${-s} ${-c}A7 7 0 0 1 ${s} ${-c}Z`);
    },
  }));

  return (
    <svg className={`mini mini-${floor}`} viewBox={`-0.3 -0.3 ${W + 0.6} ${D + 0.6}`} role="group" aria-label="Rooms on this floor">
      <rect className="mini-walls" width={W} height={D} />
      {[...rooms]
        .sort((a, b) => b.w * b.h - a.w * a.h)
        .map((r) => {
          const open = canVisit(r.type, r.w, r.h);
          const on = r.id === current;
          const go = () => onVisit(r.id);
          return (
            <g
              key={r.id}
              className={`mini-room ${on ? 'on' : ''} ${open ? '' : 'closed'}`}
              {...(open && {
                role: 'button',
                tabIndex: 0,
                'aria-label': roomName(r),
                'aria-pressed': on,
                onClick: go,
                onKeyDown: (e: React.KeyboardEvent) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  go();
                },
              })}
            >
              <title>{roomName(r)}</title>
              <rect x={r.x} y={r.y} width={r.w} height={r.h} />
              {open && <Label r={r} all={rooms} />}
            </g>
          );
        })}
      <g ref={here} className="mini-here">
        <path ref={cone} />
        <circle r={0.75} />
      </g>
    </svg>
  );
};
