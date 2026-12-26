import React, { useRef, useState } from 'react';
import {
  Columns2,
  DoorClosed,
  DoorOpen,
  Lightbulb,
  Moon,
  Sun,
  Sunset,
} from 'lucide-react';
import {
  AccentMaterial,
  FacadeConfig,
  FloorId,
  FloorPlan,
  HouseMeta,
  TimeOfDay,
} from '../types/house';
import { formatFeetInches } from '../utils/units';
import { publicFile } from '../utils/published';
import { usePinchZoom } from '../utils/usePinchZoom';

interface FrontElevationCanvasProps {
  meta: HouseMeta;
  floors: Record<FloorId, FloorPlan>;
  facade: FacadeConfig;
  timeOfDay: TimeOfDay;
  onChangeTimeOfDay: (t: TimeOfDay) => void;
  onToggleCarGateOpen: () => void;
  onToggleStairsGateOpen: () => void;
  onToggleLighting: () => void;
  phone?: boolean;
}

const PX = 24; // pixels per foot horizontally & vertically
const LEFT_PAD = 74;
const RIGHT_PAD = 88;
const TOP_PAD = 56;
const GROUND_PAD = 64;

function getGlassPalette(tint: FacadeConfig['glassTint'], timeOfDay: TimeOfDay) {
  if (timeOfDay === 'night') {
    return {
      fill: tint === 'bronze-warm' ? '#463322' : '#263244',
      glow: '#ffcf87',
      reflection: 'rgba(255,220,165,0.22)',
    };
  }
  if (tint === 'smoked-grey') {
    return {
      fill: '#353e4a',
      glow: '#9fb0c4',
      reflection: 'rgba(255,255,255,0.22)',
    };
  }
  if (tint === 'bronze-warm') {
    return {
      fill: '#5c4635',
      glow: '#d8b48e',
      reflection: 'rgba(255,236,210,0.26)',
    };
  }
  return {
    fill: '#5a809c',
    glow: '#c8e4f8',
    reflection: 'rgba(255,255,255,0.32)',
  };
}

function getAccentPatternId(material: AccentMaterial): string | null {
  switch (material) {
    case 'exposed-brick':
      return 'url(#pat-brick)';
    case 'wood-slats':
      return 'url(#pat-wood-slats)';
    case 'travertine':
      return 'url(#pat-travertine)';
    case 'dark-stone':
      return 'url(#pat-stone)';
    case 'concrete-grooved':
      return 'url(#pat-concrete)';
    default:
      return null;
  }
}

export const FrontElevationCanvas: React.FC<FrontElevationCanvasProps> = ({
  meta,
  floors,
  facade,
  timeOfDay,
  onChangeTimeOfDay,
  onToggleCarGateOpen,
  onToggleStairsGateOpen,
  onToggleLighting,
  phone = false,
}) => {
  const [comparePhoto, setComparePhoto] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const gfH = floors.ground.ceilingHeightFt;
  const gfSlab = floors.ground.slabThicknessFt;
  const ffH = floors.first.ceilingHeightFt;
  const ffSlab = floors.first.slabThicknessFt;
  const tfH = floors.third.ceilingHeightFt;
  const plinthH = meta.plinthHeightFt;

  const totalHeightFt = plinthH + gfH + gfSlab + ffH + ffSlab + tfH + 1.5;
  const houseW = meta.plotWidthFt * PX;
  const svgW = LEFT_PAD + houseW + RIGHT_PAD;
  const svgH = TOP_PAD + totalHeightFt * PX + GROUND_PAD;

  usePinchZoom(svgRef, { base: [0, 0, svgW, svgH], enabled: phone, pan: true });

  const yAt = (ftAboveStreet: number) => svgH - GROUND_PAD - ftAboveStreet * PX;
  const xAt = (ftFromLeft: number) => LEFT_PAD + ftFromLeft * PX;

  // Exact structural bays matching image.jpeg + user's 3 reference photos:
  // 0..0.85       Left boundary column
  // 0.85..10.00   Left wide Car Porch Gate bay (9'-2")
  // 10.00..10.85  Intermediate RCC gate pillar (separating Car Gate & Stairs Gate)
  // 10.85..13.70  Right thin Pedestrian / Stairs Gate bay (2'-10")
  // 13.70..15.20  Left stairwell masonry pier (rising continuously through mumty)
  // 15.20..20.55  Right stairwell arch bay (twin smaller arches at ground + grand arch up to mumty)
  // 20.55..22.00  Right stairwell masonry pier
  const leftPierW = 0.85;
  const leftBayStart = leftPierW;
  const midGatePillarStart = 10.0;
  const midGatePillarEnd = 10.85;
  const leftBayEnd = 13.7; // Full left+center opening up to left stairwell brick pier
  const centerPierStart = leftBayEnd;
  const centerPierEnd = 15.2;
  const rightBayStart = centerPierEnd;
  const rightBayEnd = 20.55;
  const rightPierStart = rightBayEnd;

  // Vertical elevation levels
  const zPlinth = plinthH;
  const zGroundArchWallTop = zPlinth + 8.3;
  const zGfTop = zPlinth + gfH;
  const zFfFloor = zGfTop + gfSlab;
  const zFfTop = zFfFloor + ffH;
  const zTfFloor = zFfTop + ffSlab;
  const boundaryWallH = facade.roofBoundaryHeightFt ?? 4.5;
  const zParapetTop = zTfFloor + boundaryWallH;
  const zMumtyTop = zTfFloor + tfH;

  const isGrandMumtyArch =
    facade.stairWindowStyle === 'grand-mumty-arch' ||
    facade.stairWindowStyle === 'grand-mumty-arch-louvers';

  // Pull 3rd floor room, bath & mumty positions dynamically from the 3rd floor plan
  const thirdStairs = floors.third.rooms.find((r) => r.type === 'stairs');
  const thirdRoom = floors.third.rooms.find(
    (r) => r.type === 'bedroom' || (r.isEnclosed && r.type !== 'stairs' && r.type !== 'bath')
  );
  const thirdBath = floors.third.rooms.find((r) => r.type === 'bath');
  const mumtyPlanLeftX = thirdStairs?.x ?? 10.5;

  const glass = getGlassPalette(facade.glassTint, timeOfDay);
  const accentPat = getAccentPatternId(facade.accentMaterial);
  const lightsOn = facade.lighting.enabled && (timeOfDay === 'night' || timeOfDay === 'golden');
  const lightOpacity = timeOfDay === 'night' ? 0.92 : timeOfDay === 'golden' ? 0.5 : 0;

  const skyGrad =
    timeOfDay === 'day'
      ? ['#a9c9dc', '#cbdfe8', '#edf4f4']
      : timeOfDay === 'golden'
        ? ['#5b6d8f', '#d9a184', '#f6d9b0']
        : ['#0d1826', '#17283a', '#2a3f50'];

  const renderSconce = (cx: number, cy: number, key: string) => (
    <g key={key}>
      {lightsOn && facade.lighting.wallSconces && (
        <>
          <polygon
            points={`${cx - 3},${cy - 4} ${cx + 3},${cy - 4} ${cx + 15},${cy - 38} ${cx - 15},${cy - 38}`}
            fill="url(#light-cone-up)"
            opacity={lightOpacity}
          />
          <polygon
            points={`${cx - 3},${cy + 4} ${cx + 3},${cy + 4} ${cx + 16},${cy + 42} ${cx - 16},${cy + 42}`}
            fill="url(#light-cone-down)"
            opacity={lightOpacity}
          />
        </>
      )}
      <rect
        x={cx - 3.5}
        y={cy - 7}
        width={7}
        height={14}
        rx={1.5}
        fill="#1f2329"
        stroke="#525a66"
        strokeWidth={0.8}
      />
      {lightsOn && facade.lighting.wallSconces && (
        <rect
          x={cx - 2.5}
          y={cy - 5}
          width={5}
          height={10}
          rx={1}
          fill={facade.lighting.warmColor}
          opacity={0.95}
        />
      )}
    </g>
  );

  // Reusable gate leaf renderer so both the large left Car Gate and thin right Stairs Gate share a cohesive style
  const renderGateLeaf = (gx: number, gy: number, gw: number, gh: number, isThin: boolean) => {
    const slatCount = isThin ? 12 : 14;
    const barCount = isThin ? 6 : 16;
    const cncCols = isThin ? 2 : 7;

    if (facade.porchGateStyle === 'vertical-black-slats') {
      const pitch = 6.2;
      const count = Math.max(4, Math.floor((gw - 4) / pitch));
      const actualPitch = (gw - 4) / count;
      const slatW = actualPitch * 0.64;

      return (
        <g>
          {/* 100% solid opaque matte black steel sheet backing (NOT see-through anywhere) */}
          <rect
            x={gx}
            y={gy}
            width={gw}
            height={gh}
            fill="#0d0f13"
          />
          {/* Dense full-height matte black vertical rectangular fluted lines over solid backing */}
          {Array.from({ length: count }).map((_, i) => {
            const sx = gx + 2 + i * actualPitch;
            return (
              <g key={i}>
                <rect
                  x={sx}
                  y={gy + 1}
                  width={slatW}
                  height={gh - 2}
                  fill={facade.porchGateColor}
                />
                {/* Crisp metallic left-edge highlight for 3D fluted steel depth */}
                <line
                  x1={sx + 0.6}
                  y1={gy + 1}
                  x2={sx + 0.6}
                  y2={gy + gh - 1}
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth={0.85}
                />
              </g>
            );
          })}
          {/* Crisp matte outer frame border */}
          <rect
            x={gx}
            y={gy}
            width={gw}
            height={gh}
            fill="none"
            stroke="#0b0d10"
            strokeWidth={2.2}
          />
          {/* Subtle bottom runner rail */}
          <rect x={gx} y={gy + gh - 4} width={gw} height={4} fill="#14171c" />
          {/* Flush double-leaf center split seam on large car gate */}
          {!isThin && (
            <line
              x1={gx + gw * 0.5}
              y1={gy}
              x2={gx + gw * 0.5}
              y2={gy + gh}
              stroke="#07080a"
              strokeWidth={2.2}
            />
          )}
        </g>
      );
    }

    return (
      <g>
        <rect
          x={gx}
          y={gy}
          width={gw}
          height={gh}
          fill={facade.porchGateColor}
          stroke="#0f1115"
          strokeWidth={2.2}
        />
        {!isThin && (
          <line
            x1={gx + gw * 0.5}
            y1={gy}
            x2={gx + gw * 0.5}
            y2={gy + gh}
            stroke="rgba(0,0,0,0.55)"
            strokeWidth={2.2}
          />
        )}

        {facade.porchGateStyle === 'horizontal-slats' &&
          Array.from({ length: slatCount }).map((_, i) => (
            <rect
              key={i}
              x={gx + 5}
              y={gy + 7 + i * ((gh - 14) / slatCount)}
              width={gw - 10}
              height={7}
              fill={i % 4 === 0 ? facade.porchGateAccentColor : '#3a3f47'}
              rx={1}
            />
          ))}

        {facade.porchGateStyle === 'wood-metal' && (
          <>
            {Array.from({ length: 10 }).map((_, i) => (
              <rect
                key={i}
                x={gx + 6}
                y={gy + 10 + i * ((gh - 20) / 10)}
                width={gw - 12}
                height={10}
                fill={facade.porchGateAccentColor}
                rx={1}
              />
            ))}
            <rect
              x={isThin ? gx + 8 : gx + gw * 0.5 + 8}
              y={gy + gh * 0.42}
              width={4}
              height={26}
              rx={2}
              fill="#d4d4d8"
            />
          </>
        )}

        {facade.porchGateStyle === 'cnc-geometric' && (
          <>
            <rect
              x={gx + 8}
              y={gy + 10}
              width={gw - 16}
              height={gh - 20}
              fill="none"
              stroke={facade.porchGateAccentColor}
              strokeWidth={1.6}
            />
            {Array.from({ length: cncCols }).map((_, i) => {
              const colW = (gw - 18) / cncCols;
              const cx = gx + 9 + i * colW;
              return (
                <g key={i} stroke={facade.porchGateAccentColor} strokeWidth={1.2} opacity={0.85}>
                  <line x1={cx} y1={gy + 10} x2={cx + colW} y2={gy + gh - 10} />
                  <line x1={cx + colW} y1={gy + 10} x2={cx} y2={gy + gh - 10} />
                </g>
              );
            })}
          </>
        )}

        {facade.porchGateStyle === 'vertical-bars' &&
          Array.from({ length: barCount }).map((_, i) => (
            <rect
              key={i}
              x={gx + 6 + i * ((gw - 12) / barCount)}
              y={gy + 7}
              width={3.5}
              height={gh - 14}
              fill={i % 3 === 0 ? facade.porchGateAccentColor : '#444b54'}
            />
          ))}

        {facade.porchGateStyle === 'minimal-solid' && (
          <>
            {[0.25, 0.5, 0.75].map((t, i) => (
              <line
                key={i}
                x1={gx + 4}
                y1={gy + gh * t}
                x2={gx + gw - 4}
                y2={gy + gh * t}
                stroke={facade.porchGateAccentColor}
                strokeWidth={1.3}
                opacity={0.78}
              />
            ))}
            <rect
              x={isThin ? gx + 8 : gx + gw * 0.5 + 8}
              y={gy + gh * 0.39}
              width={4.5}
              height={32}
              rx={2}
              fill={facade.porchGateAccentColor}
            />
          </>
        )}
      </g>
    );
  };

  // Feedback #1: Ground Floor Porch + Intermediate Pillar + Split Double Gates (Big Left Car Gate + Thin Right Stairs Gate)
  const renderPorchAndGates = () => {
    const x0 = xAt(leftBayStart);
    const fullW = (leftBayEnd - leftBayStart) * PX;
    const yTop = yAt(zGfTop);
    const yFloor = yAt(zPlinth);
    const h = yFloor - yTop;

    const gateH = 7.6 * PX;
    const gateY = yFloor - gateH;

    const pillarX = xAt(midGatePillarStart);
    const pillarW = (midGatePillarEnd - midGatePillarStart) * PX;
    const pillarH = 8.1 * PX;
    const pillarY = yFloor - pillarH;
    // With bars passing over the pillar, its lamp hangs on the front
    const lampY = facade.gateGrille ? pillarY + 1.7 * PX : pillarY - 12;

    const carGateW = (midGatePillarStart - leftBayStart) * PX;
    const stairsGateX = xAt(midGatePillarEnd);
    const stairsGateW = (leftBayEnd - midGatePillarEnd) * PX;

    const carTranslate = facade.porchGateOpen ? -carGateW * 0.82 : 0;
    const stairsTranslate = facade.stairsGateOpen ? stairsGateW * 0.85 : 0;

    return (
      <g>
        {/* Recessed Porch & Stair Entry Interior Wall */}
        <rect x={x0} y={yTop} width={fullW} height={h} fill={facade.secondaryWallColor} />
        <rect x={x0} y={yTop} width={fullW} height={h} fill="rgba(0,0,0,0.3)" />

        {/* Recessed ceiling soffit & cove LED */}
        <rect x={x0} y={yTop} width={fullW} height={14} fill="rgba(0,0,0,0.38)" />
        {lightsOn && facade.lighting.coveLeds && (
          <rect
            x={x0 + 8}
            y={yTop + 4}
            width={fullW - 16}
            height={4}
            fill={facade.lighting.warmColor}
            opacity={lightOpacity}
          />
        )}

        {/* Slanted RCC Stair Flight rising visibly behind the right stairs gate (matches gate-pillar-reference.jpg!) */}
        <polygon
          points={`${xAt(8.5)},${yTop} ${xAt(10.0)},${yTop} ${xAt(leftBayEnd)},${
            yTop + 5.2 * PX
          } ${xAt(leftBayEnd)},${yTop + 6.4 * PX}`}
          fill="#6e6b65"
          stroke="rgba(0,0,0,0.35)"
          strokeWidth={1}
        />
        {/* Interior staircase shadow pocket behind thin stairs gate */}
        <rect
          x={xAt(midGatePillarEnd)}
          y={yTop + 5.6 * PX}
          width={stairsGateW}
          height={h - 5.6 * PX}
          fill="rgba(0,0,0,0.28)"
        />
        {/* First concrete steps rising at bottom of stairs entry */}
        {[0, 1, 2, 3].map((step) => (
          <rect
            key={step}
            x={xAt(midGatePillarEnd) + 6 + step * 12}
            y={yFloor - (step + 1) * 8}
            width={stairsGateW - 8 - step * 12}
            height={7}
            fill="rgba(215,210,200,0.24)"
          />
        ))}

        {/* Back Porch Wall: Centered Main Double Entrance Door + Symmetrical Sidelights (synced with Ground Floor plan) */}
        {(() => {
          const gfMainDoor = floors.ground.openings.find(
            (o) => o.id === 'gf-o-main-door' || o.kind === 'double-door'
          );
          const assemblyW = Math.min(carGateW * 0.64, Math.max(carGateW * 0.54, ((gfMainDoor?.width ?? 4) + 1.8) * PX));
          const assemblyH = (gfMainDoor?.height ?? 8.2) * PX;
          const rawCenterX = gfMainDoor
            ? xAt(gfMainDoor.x - 0.32)
            : x0 + carGateW * 0.5;
          const minCenter = x0 + assemblyW / 2 + 10;
          const maxCenter = x0 + carGateW - assemblyW / 2 - 22;
          const centerX = Math.max(minCenter, Math.min(maxCenter, rawCenterX));
          const frameLeft = centerX - assemblyW / 2;
          const frameTop = yFloor - assemblyH;
          const sideW = assemblyW * 0.19;
          const doorLeft = frameLeft + sideW;
          const doorW = assemblyW - sideW * 2;
          const transomY = frameTop + 1.45 * PX;

          return (
            <g>
              {/* Outer aluminum entrance frame */}
              <rect
                x={frameLeft}
                y={frameTop}
                width={assemblyW}
                height={assemblyH}
                fill={timeOfDay === 'night' ? '#33281d' : '#1d2229'}
                stroke="#cbd5e1"
                strokeWidth={2.4}
              />
              {/* Top transom bar */}
              <line
                x1={frameLeft}
                y1={transomY}
                x2={frameLeft + assemblyW}
                y2={transomY}
                stroke="#cbd5e1"
                strokeWidth={2}
              />
              {/* Symmetrical left & right sidelight mullions */}
              <line
                x1={doorLeft}
                y1={frameTop}
                x2={doorLeft}
                y2={yFloor}
                stroke="#cbd5e1"
                strokeWidth={2}
              />
              <line
                x1={doorLeft + doorW}
                y1={frameTop}
                x2={doorLeft + doorW}
                y2={yFloor}
                stroke="#cbd5e1"
                strokeWidth={2}
              />
              {/* Centered Double Wooden Entrance Doors (two matching leaves + center seam + dual handles) */}
              <rect
                x={doorLeft + 1.5}
                y={transomY + 1.5}
                width={doorW - 3}
                height={yFloor - transomY - 1.5}
                fill="#5e3e28"
              />
              <line
                x1={centerX}
                y1={transomY + 1.5}
                x2={centerX}
                y2={yFloor}
                stroke="#2c1b10"
                strokeWidth={1.8}
              />
              <rect
                x={centerX - 6}
                y={yFloor - 3.6 * PX}
                width={2.5}
                height={18}
                rx={1}
                fill="#d4d4d8"
              />
              <rect
                x={centerX + 3.5}
                y={yFloor - 3.6 * PX}
                width={2.5}
                height={18}
                rx={1}
                fill="#d4d4d8"
              />
              {/* Drawing Room side door on right inner porch wall */}
              <rect
                x={x0 + carGateW * 0.88}
                y={yFloor - 7.0 * PX}
                width={carGateW * 0.1}
                height={7.0 * PX}
                fill="#2b313a"
                stroke="#94a3b8"
                strokeWidth={1.5}
              />
            </g>
          );
        })()}

        {facade.splitDoubleGates ? (
          <>
            {/* Clip & render Left BIG Car Porch Gate */}
            <clipPath id="car-gate-clip">
              <rect x={x0} y={yTop} width={carGateW} height={h} />
            </clipPath>
            <g clipPath="url(#car-gate-clip)">
              <g
                transform={`translate(${carTranslate}, 0)`}
                style={{ transition: 'transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)' }}
              >
                {renderGateLeaf(x0 + 2, gateY, carGateW - 4, gateH, false)}
              </g>
            </g>

            {/* Clip & render Right THIN Pedestrian / Stairs Gate */}
            <clipPath id="stairs-gate-clip">
              <rect x={stairsGateX} y={yTop} width={stairsGateW} height={h} />
            </clipPath>
            <g clipPath="url(#stairs-gate-clip)">
              <g
                transform={`translate(${stairsTranslate}, 0)`}
                style={{ transition: 'transform 0.4s cubic-bezier(0.22, 1, 0.36, 1)' }}
              >
                {renderGateLeaf(stairsGateX + 2, gateY, stairsGateW - 4, gateH, true)}
              </g>
            </g>

            {/* Intermediate Concrete Gate Pillar separating Big Car Gate & Thin Stairs Gate! */}
            <g>
              <rect
                x={pillarX}
                y={pillarY}
                width={pillarW}
                height={pillarH}
                fill={facade.primaryWallColor}
                stroke="rgba(0,0,0,0.22)"
                strokeWidth={1.2}
              />
              {/* Pillar top cap / coping */}
              <rect
                x={pillarX - 2}
                y={pillarY - 4}
                width={pillarW + 4}
                height={6}
                fill={facade.trimColor}
                rx={1}
              />
              {/* Subtle pillar lamp on top of intermediate gate pillar */}
              <rect
                x={pillarX + pillarW / 2 - 4}
                y={lampY}
                width={8}
                height={8}
                rx={1.5}
                fill="#1d2128"
              />
              {lightsOn && facade.lighting.wallSconces && (
                <>
                  <circle
                    cx={pillarX + pillarW / 2}
                    cy={lampY + 4}
                    r={18}
                    fill={facade.lighting.warmColor}
                    opacity={lightOpacity * 0.25}
                  />
                  <rect
                    x={pillarX + pillarW / 2 - 2.5}
                    y={lampY + 1.5}
                    width={5}
                    height={5}
                    fill={facade.lighting.warmColor}
                  />
                </>
              )}
            </g>
          </>
        ) : (
          <>
            <clipPath id="porch-single-clip">
              <rect x={x0} y={yTop} width={fullW} height={h} />
            </clipPath>
            <g clipPath="url(#porch-single-clip)">
              <g
                transform={`translate(${facade.porchGateOpen ? -fullW * 0.78 : 0}, 0)`}
                style={{ transition: 'transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)' }}
              >
                {renderGateLeaf(x0 + 2, gateY, fullW - 4, gateH, false)}
              </g>
            </g>
          </>
        )}

        {/* Fixed security grille between the gates and the slab */}
        {facade.gateGrille && (
          <g stroke={facade.porchGateColor} fill="none">
            {Array.from({ length: Math.round(fullW / (0.36 * PX)) - 1 }, (_, i) => {
              const x = x0 + ((i + 1) * fullW) / Math.round(fullW / (0.36 * PX));
              const overPillar = facade.splitDoubleGates && x > pillarX - 1 && x < pillarX + pillarW + 1;
              return <path key={i} d={`M${x} ${yTop}V${overPillar ? pillarY - 4 : gateY}`} strokeWidth={2} />;
            })}
            <path d={`M${x0} ${(yTop + gateY) / 2}H${x0 + fullW}`} strokeWidth={2.4} />
            <rect x={x0 + 2} y={yTop + 2} width={fullW - 4} height={gateY - yTop - 3} strokeWidth={4} />
            {facade.splitDoubleGates && <path d={`M${pillarX - 2} ${yTop}V${gateY}M${pillarX + pillarW + 2} ${yTop}V${gateY}`} strokeWidth={4} />}
          </g>
        )}
      </g>
    );
  };

  // Ground Floor Right Wall: Twin Smaller Arches directly beneath the Grand Mumty Arch
  const renderGroundRightWall = () => {
    const x0 = xAt(rightBayStart);
    const w = (rightBayEnd - rightBayStart) * PX;
    const wallTopFt = zGroundArchWallTop;
    const yTop = yAt(wallTopFt);
    const h = (wallTopFt - zPlinth) * PX;

    const isArch =
      facade.groundRightWall === 'twin-arches-brick' ||
      facade.groundRightWall === 'twin-arches-plaster' ||
      facade.groundRightWall === 'twin-arches-lit';

    const baseFill =
      facade.groundRightWall === 'twin-arches-brick'
        ? '#a55239'
        : facade.groundRightWall === 'stone-cladding'
          ? '#4b4844'
          : facade.groundRightWall === 'modern-slats'
            ? '#23262b'
            : facade.primaryWallColor;

    const archW = w * 0.36;
    const archH = h * 0.58;
    const archY = yAt(zPlinth) - archH;
    const arch1X = x0 + w * 0.1;
    const arch2X = x0 + w * 0.54;

    return (
      <g>
        {/* Stairwell opening pocket above twin-arch wall (only when NOT continuous grand arch) */}
        {!isGrandMumtyArch && (
          <rect
            x={x0}
            y={yAt(zGfTop)}
            width={w}
            height={(zGfTop - wallTopFt) * PX}
            fill={timeOfDay === 'night' ? '#1e2026' : '#32363d'}
          />
        )}

        {/* Lower twin-arch wall */}
        <rect x={x0} y={yTop} width={w} height={h} fill={baseFill} />
        {facade.groundRightWall === 'twin-arches-brick' && (
          <rect x={x0} y={yTop} width={w} height={h} fill="url(#pat-brick)" opacity={0.9} />
        )}
        {facade.groundRightWall === 'stone-cladding' && (
          <rect x={x0} y={yTop} width={w} height={h} fill="url(#pat-stone)" opacity={0.95} />
        )}

        {/* Twin Smaller Arches */}
        {isArch &&
          [arch1X, arch2X].map((ax, idx) => {
            const r = archW / 2;
            const path = `M ${ax} ${yAt(zPlinth)} V ${archY + r} A ${r} ${r} 0 0 1 ${
              ax + archW
            } ${archY + r} V ${yAt(zPlinth)} Z`;
            return (
              <g key={idx}>
                <path
                  d={path}
                  fill={
                    facade.groundRightWall === 'twin-arches-brick'
                      ? '#7d3b27'
                      : facade.secondaryWallColor
                  }
                  stroke="rgba(0,0,0,0.28)"
                  strokeWidth={1.8}
                />
                {facade.groundRightWall === 'twin-arches-brick' && (
                  <path d={path} fill="url(#pat-brick)" opacity={0.75} />
                )}
                <path
                  d={`M ${ax + 3.5} ${yAt(zPlinth)} V ${archY + r} A ${r - 3.5} ${
                    r - 3.5
                  } 0 0 1 ${ax + archW - 3.5} ${archY + r} V ${yAt(zPlinth)}`}
                  fill="none"
                  stroke="rgba(0,0,0,0.22)"
                  strokeWidth={2}
                />
                {lightsOn &&
                  (facade.groundRightWall === 'twin-arches-lit' || facade.lighting.archUplights) && (
                    <path d={path} fill="url(#arch-glow)" opacity={lightOpacity * 0.9} />
                  )}
              </g>
            );
          })}

        {facade.groundRightWall === 'modern-slats' && (
          <g>
            {Array.from({ length: 10 }).map((_, i) => (
              <rect
                key={i}
                x={x0 + 6 + i * ((w - 12) / 10)}
                y={yTop + 10}
                width={(w - 12) / 10 - 3.5}
                height={h - 20}
                fill={facade.accentColor}
                rx={1}
              />
            ))}
          </g>
        )}

        {facade.groundRightWall === 'clean-planter' && (
          <g>
            <rect
              x={x0 + 10}
              y={yAt(zPlinth + 2.2)}
              width={w - 20}
              height={2.2 * PX}
              fill={facade.trimColor}
              rx={2}
            />
            {[0.25, 0.5, 0.75].map((t, i) => (
              <ellipse
                key={i}
                cx={x0 + w * t}
                cy={yAt(zPlinth + 2.7)}
                rx={12}
                ry={11}
                fill={i % 2 === 0 ? '#3a6b48' : '#4f855c'}
              />
            ))}
          </g>
        )}

        <rect x={x0 - 2} y={yTop - 5} width={w + 4} height={6} fill={facade.trimColor} />
      </g>
    );
  };

  // Feedback #3: 1st Floor Terrace — Low ~3 ft Front Wall + Black Rectangular Metal Bars on BOTH Sides
  const renderFirstFloorTerrace = () => {
    const x0 = xAt(leftBayStart);
    const w = (leftBayEnd - leftBayStart) * PX;
    const yTop = yAt(zFfTop);
    const yFloor = yAt(zFfFloor);
    const h = yFloor - yTop;

    const wallFt = facade.terraceWallHeightFt ?? 3.0;
    const lowWallH = wallFt * PX;
    const lowWallY = yFloor - lowWallH;
    const railH = 3.4 * PX;
    const railY = yFloor - railH;
    const barColor = facade.terraceBarColor ?? '#16181c';

    // Symmetrical side metal bar panels on BOTH left and right sides of the terrace opening
    const sideBandW = w * 0.21;
    const barsTopY = yTop + 4;
    const barsH = lowWallY - barsTopY;

    return (
      <g>
        {/* Recessed Terrace Back Wall */}
        <rect x={x0} y={yTop} width={w} height={h} fill={facade.secondaryWallColor} />
        <rect x={x0} y={yTop} width={w} height={h} fill="rgba(0,0,0,0.16)" />

        {/* Slanted RCC Stair Flight Underside visible at top-right corner of terrace (matches first-floor-terrace-reference.jpg!) */}
        <polygon
          points={`${x0 + w * 0.68},${yTop} ${x0 + w * 0.8},${yTop} ${x0 + w},${
            yTop + 4.8 * PX
          } ${x0 + w},${yTop + 6.0 * PX}`}
          fill="#6e6b65"
          stroke="rgba(0,0,0,0.28)"
          strokeWidth={1}
        />

        {/* Terrace Ceiling Soffit */}
        <polygon
          points={`${x0},${yTop} ${x0 + w},${yTop} ${x0 + w - 12},${yTop + 18} ${x0 + 12},${
            yTop + 18
          }`}
          fill={
            facade.terraceCeilingFinish === 'teak-wood'
              ? '#8f5a32'
              : facade.terraceCeilingFinish === 'dark-slats'
                ? '#272a30'
                : '#dfd8cd'
          }
        />
        {lightsOn && facade.lighting.coveLeds && (
          <>
            {[0.25, 0.5, 0.72].map((t, i) => (
              <g key={i}>
                <circle cx={x0 + w * t} cy={yTop + 10} r={3.5} fill={facade.lighting.warmColor} />
                <polygon
                  points={`${x0 + w * t - 4},${yTop + 13} ${x0 + w * t + 4},${yTop + 13} ${
                    x0 + w * t + 26
                  },${yTop + 86} ${x0 + w * t - 26},${yTop + 86}`}
                  fill="url(#light-cone-down)"
                  opacity={lightOpacity * 0.75}
                />
              </g>
            ))}
          </>
        )}

        {/* Terrace Entrance Door, as placed on the 1st Floor plan: solid timber unless it is changed to a sliding glass door */}
        <g>
          {floors.first.openings
            .filter((o) => o.id === 'ff-o-terrace-door')
            .map((door) => {
              const doorW = door.width * PX;
              const doorH = door.height * PX;
              const left = xAt(door.x) - doorW / 2;
              const top = yFloor - doorH;
              if (door.kind === 'sliding-door')
                return (
                  <g key={door.id}>
                    <rect x={left} y={top} width={doorW} height={doorH} fill={glass.fill} stroke={facade.windowFrameColor} strokeWidth={3.2} />
                    {timeOfDay === 'night' && <rect x={left + 3} y={top + 3} width={doorW - 6} height={doorH - 6} fill={glass.glow} opacity={0.28} />}
                    <line x1={left} y1={top + 1.5 * PX} x2={left + doorW} y2={top + 1.5 * PX} stroke={facade.windowFrameColor} strokeWidth={2.4} />
                    <line x1={left + doorW / 2} y1={top + 1.5 * PX} x2={left + doorW / 2} y2={yFloor} stroke={facade.windowFrameColor} strokeWidth={2} />
                  </g>
                );
              const inset = 0.34 * PX;
              const handleX = door.hingeSide === 'end' ? left + 0.3 * PX : left + doorW - 0.3 * PX;
              return (
                <g key={door.id}>
                  <rect x={left} y={top} width={doorW} height={doorH} fill="#5e3e28" stroke="#2c1b10" strokeWidth={3.2} />
                  {/* Upper and lower raised panels */}
                  <rect x={left + inset} y={top + inset} width={doorW - 2 * inset} height={doorH - 3.5 * PX - inset} fill="none" stroke="#3f2818" strokeWidth={1.6} />
                  <rect x={left + inset} y={yFloor - 2.9 * PX} width={doorW - 2 * inset} height={2.3 * PX} fill="none" stroke="#3f2818" strokeWidth={1.6} />
                  <rect x={handleX - 1.5} y={yFloor - 3.6 * PX} width={3} height={0.6 * PX} rx={1} fill="#d4d4d8" />
                </g>
              );
            })}
          {/* Small rectangular opening visible on right rear wall */}
          <rect
            x={x0 + w * 0.8}
            y={yFloor - 5.6 * PX}
            width={w * 0.12}
            height={2.4 * PX}
            fill={glass.fill}
            stroke={facade.windowFrameColor}
            strokeWidth={2}
          />
        </g>

        {/* Feedback #3 Default: Low ~3 ft Front Wall + Black Rectangular Vertical Metal Bars on BOTH Sides */}
        {(facade.terraceRailing === 'low-wall-side-bars' ||
          facade.terraceRailing === 'low-wall-horizontal-side-bars') && (
          <g>
            {/* Left & Right Black Rectangular Metal Bar Screens */}
            {[x0 + 3, x0 + w - sideBandW - 3].map((bx, sideIdx) => {
              const innerW = sideBandW;
              return (
                <g key={sideIdx}>
                  {/* Outer black rectangular box-section steel perimeter frame */}
                  <rect
                    x={bx}
                    y={barsTopY}
                    width={innerW}
                    height={barsH}
                    fill="none"
                    stroke={barColor}
                    strokeWidth={4}
                  />
                  {facade.terraceRailing === 'low-wall-side-bars'
                    ? /* Vertical black rectangular metal bars (box-section pipes) */
                      Array.from({ length: 5 }).map((_, i) => {
                        const spacing = innerW / 6;
                        return (
                          <g key={i}>
                            <rect
                              x={bx + (i + 1) * spacing - 3.2}
                              y={barsTopY}
                              width={6.4}
                              height={barsH}
                              fill={barColor}
                            />
                            {/* Subtle bevel highlight for crisp rectangular metal bar depth */}
                            <line
                              x1={bx + (i + 1) * spacing - 2.2}
                              y1={barsTopY + 2}
                              x2={bx + (i + 1) * spacing - 2.2}
                              y2={barsTopY + barsH - 2}
                              stroke="rgba(255,255,255,0.16)"
                              strokeWidth={1}
                            />
                          </g>
                        );
                      })
                    : /* Horizontal black rectangular metal bars */
                      Array.from({ length: 8 }).map((_, i) => {
                        const spacing = barsH / 9;
                        return (
                          <g key={i}>
                            <rect
                              x={bx}
                              y={barsTopY + (i + 1) * spacing - 3}
                              width={innerW}
                              height={6}
                              fill={barColor}
                            />
                            <line
                              x1={bx + 2}
                              y1={barsTopY + (i + 1) * spacing - 2}
                              x2={bx + innerW - 2}
                              y2={barsTopY + (i + 1) * spacing - 2}
                              stroke="rgba(255,255,255,0.16)"
                              strokeWidth={1}
                            />
                          </g>
                        );
                      })}
                </g>
              );
            })}

            {/* Low ~3 ft Solid Front Wall across the terrace */}
            <rect
              x={x0}
              y={lowWallY}
              width={w}
              height={lowWallH}
              fill={facade.primaryWallColor}
              stroke="rgba(0,0,0,0.16)"
              strokeWidth={1}
            />
            {/* Crisp coping rail along top of the ~3 ft wall */}
            <rect x={x0} y={lowWallY - 4} width={w} height={5} fill={facade.trimColor} />
          </g>
        )}

        {/* Alternate Terrace Railing Styles */}
        {facade.terraceRailing === 'glass-black' && (
          <g>
            <rect
              x={x0}
              y={railY + 5}
              width={w}
              height={railH - 5}
              fill={glass.fill}
              fillOpacity={0.34}
              stroke={facade.windowFrameColor}
              strokeWidth={1.5}
            />
            <rect x={x0} y={railY} width={w} height={5} fill={facade.windowFrameColor} />
            {[0.25, 0.5, 0.75].map((t, i) => (
              <rect
                key={i}
                x={x0 + w * t - 2}
                y={railY}
                width={4}
                height={railH}
                fill={facade.windowFrameColor}
              />
            ))}
          </g>
        )}

        {facade.terraceRailing === 'glass-frosted' && (
          <g>
            <rect
              x={x0}
              y={railY + 4}
              width={w}
              height={railH - 4}
              fill="#d8e3ec"
              fillOpacity={0.55}
              stroke="#94a3b8"
              strokeWidth={1.5}
            />
            <rect x={x0} y={railY} width={w} height={4.5} fill="#2d333b" />
          </g>
        )}

        {facade.terraceRailing === 'horizontal-bars' && (
          <g>
            <rect x={x0} y={railY} width={w} height={5} fill={barColor} />
            {[0.22, 0.44, 0.66, 0.86].map((t, i) => (
              <rect key={i} x={x0} y={railY + railH * t} width={w} height={3.5} fill={barColor} />
            ))}
            {[0.33, 0.66].map((t, i) => (
              <rect key={i} x={x0 + w * t - 2} y={railY} width={4} height={railH} fill={barColor} />
            ))}
          </g>
        )}

        {facade.terraceRailing === 'cnc-panel' && (
          <g>
            <rect x={x0} y={railY} width={w} height={railH} fill={barColor} fillOpacity={0.88} />
            {Array.from({ length: 12 }).map((_, i) => (
              <rect
                key={i}
                x={x0 + 8 + i * ((w - 16) / 12)}
                y={railY + 8}
                width={(w - 16) / 12 - 6}
                height={railH - 16}
                fill="none"
                stroke={facade.accentColor}
                strokeWidth={1.5}
              />
            ))}
          </g>
        )}

        {facade.terraceRailing === 'solid-parapet-glass' && (
          <g>
            <rect
              x={x0}
              y={lowWallY}
              width={w}
              height={lowWallH}
              fill={facade.primaryWallColor}
              stroke="rgba(0,0,0,0.14)"
            />
            <rect x={x0} y={lowWallY - 4} width={w} height={4.5} fill={facade.trimColor} />
            <rect
              x={x0}
              y={lowWallY - 1.3 * PX}
              width={w}
              height={1.25 * PX}
              fill={glass.fill}
              fillOpacity={0.38}
            />
            <rect x={x0} y={lowWallY - 1.35 * PX} width={w} height={4} fill={barColor} />
          </g>
        )}
      </g>
    );
  };

  // Feedback #2 & #7: Continuous Grand Tall Arch on Right Stairwell Tower rising uninterrupted
  // directly from the top sill of the Ground Twin-Arch wall ALL THE WAY UP into the Mumty Area!
  const renderGrandStairwellTower = () => {
    const towerX = xAt(centerPierStart);
    const towerW = (meta.plotWidthFt - centerPierStart) * PX;
    const bayX = xAt(rightBayStart);
    const bayW = (rightBayEnd - rightBayStart) * PX;

    // Continuous from right above the bottom twin-arch wall (zGroundArchWallTop) all the way up to Mumty!
    const yArchBottom = isGrandMumtyArch ? yAt(zGroundArchWallTop) : yAt(zFfFloor);
    const yTowerBase = isGrandMumtyArch ? yAt(zPlinth) : yAt(zFfFloor);
    const yMumtyTop = yAt(zMumtyTop);
    const yFfSlab = yAt(zFfTop);
    const yGfSlab = yAt(zGfTop);

    // Grand arch geometry: full semi-circular arch mirroring the smaller bottom arches, crowning inside the mumty!
    const archInset = 4;
    const ax = bayX + archInset;
    const aw = bayW - archInset * 2;
    const r = aw / 2;
    const archCrownY = yMumtyTop + 1.4 * PX; // Crowns near top of mumty tower
    const springY = archCrownY + r;
    const grandArchPath = `M ${ax} ${yArchBottom} V ${springY} A ${r} ${r} 0 0 1 ${
      ax + aw
    } ${springY} V ${yArchBottom} Z`;

    const isBrickTower =
      facade.mumtyDesign === 'brick-feature' || facade.accentMaterial === 'exposed-brick';

    return (
      <g>
        {/* Continuous Stairwell + Mumty Tower Masonry Wall from Plinth all the way up to Mumty Top (zero seam!) */}
        <rect
          x={towerX}
          y={yMumtyTop}
          width={towerW}
          height={yTowerBase - yMumtyTop}
          fill={
            facade.mumtyDesign === 'brick-feature'
              ? '#9e4c34'
              : facade.accentZone === 'stair-tower' || facade.accentZone === 'full-accent'
                ? facade.accentColor
                : facade.primaryWallColor
          }
        />
        {facade.mumtyDesign === 'brick-feature' && (
          <rect
            x={towerX}
            y={yMumtyTop}
            width={towerW}
            height={yTowerBase - yMumtyTop}
            fill="url(#pat-brick)"
          />
        )}
        {facade.mumtyDesign !== 'brick-feature' &&
          accentPat &&
          (facade.accentZone === 'stair-tower' || facade.accentZone === 'full-accent') && (
            <rect
              x={towerX}
              y={yMumtyTop}
              width={towerW}
              height={yTowerBase - yMumtyTop}
              fill={accentPat}
              opacity={0.78}
            />
          )}

        {isGrandMumtyArch ? (
          <g>
            {/* Outer architectural arch molding surround */}
            <path
              d={`M ${ax - 6} ${yArchBottom} V ${springY} A ${r + 6} ${r + 6} 0 0 1 ${
                ax + aw + 6
              } ${springY} V ${yArchBottom}`}
              fill="none"
              stroke={facade.trimColor}
              strokeWidth={4.5}
              opacity={0.75}
            />

            {/* Clipped interior of the Continuous Grand Tall Arch (Ground Arch Sill -> Mumty Crown) */}
            <clipPath id="grand-arch-clip">
              <path d={grandArchPath} />
            </clipPath>

            {/* Glass backdrop */}
            <path d={grandArchPath} fill={glass.fill} />
            {timeOfDay === 'night' && (
              <path d={grandArchPath} fill={glass.glow} opacity={0.28} />
            )}

            <g clipPath="url(#grand-arch-clip)">
              {/* Interior slanted concrete stair flights visible climbing behind the single continuous grand arch */}
              <polygon
                points={`${ax},${yArchBottom - 6} ${ax + aw},${yGfSlab - 34} ${ax + aw},${
                  yGfSlab - 20
                } ${ax},${yArchBottom + 8}`}
                fill="rgba(0,0,0,0.34)"
              />
              <polygon
                points={`${ax + aw},${yGfSlab - 34} ${ax},${yFfSlab + 54} ${ax},${yFfSlab + 68} ${
                  ax + aw
                },${yGfSlab - 20}`}
                fill="rgba(255,255,255,0.12)"
              />
              <polygon
                points={`${ax},${yFfSlab + 54} ${ax + aw},${springY + 46} ${ax + aw},${
                  springY + 60
                } ${ax},${yFfSlab + 68}`}
                fill="rgba(0,0,0,0.3)"
              />

              {/* Subtle recessed interior mid-landings behind glazing */}
              <rect
                x={ax}
                y={yFfSlab - 3}
                width={aw}
                height={7}
                fill="rgba(20,24,30,0.35)"
              />

              {/* Continuous dark aluminum mullions inside the grand arch */}
              <line
                x1={ax + aw / 2}
                y1={archCrownY}
                x2={ax + aw / 2}
                y2={yArchBottom}
                stroke={facade.windowFrameColor}
                strokeWidth={2.6}
              />
              <line
                x1={ax}
                y1={springY}
                x2={ax + aw}
                y2={springY}
                stroke={facade.windowFrameColor}
                strokeWidth={2.6}
              />
              {[0.2, 0.4, 0.6, 0.8].map((t, i) => (
                <line
                  key={i}
                  x1={ax}
                  y1={springY + (yArchBottom - springY) * t}
                  x2={ax + aw}
                  y2={springY + (yArchBottom - springY) * t}
                  stroke={facade.windowFrameColor}
                  strokeWidth={2}
                />
              ))}

              {/* Optional architectural louvers inside the Grand Mumty Arch */}
              {facade.stairWindowStyle === 'grand-mumty-arch-louvers' &&
                Array.from({ length: 9 }).map((_, i) => (
                  <rect
                    key={i}
                    x={ax + 5 + i * ((aw - 10) / 9)}
                    y={archCrownY}
                    width={(aw - 10) / 9 - 4.5}
                    height={yArchBottom - archCrownY}
                    fill={facade.accentColor}
                    opacity={0.78}
                  />
                ))}

              {/* Glass sunlight reflection streak */}
              <polygon
                points={`${ax + 6},${springY + 4} ${ax + aw * 0.48},${springY + 4} ${ax + 6},${
                  yArchBottom - 60
                }`}
                fill={glass.reflection}
              />

              {/* Warm arch uplight glow at Golden Hour / Night */}
              {lightsOn && facade.lighting.archUplights && (
                <path d={grandArchPath} fill="url(#arch-glow)" opacity={lightOpacity * 0.55} />
              )}
            </g>

            {/* Crisp recessed arch frame border */}
            <path
              d={grandArchPath}
              fill="none"
              stroke={facade.windowFrameColor}
              strokeWidth={3.8}
            />
            {/* Deep inner arch reveal shadow */}
            <path
              d={`M ${ax + 3} ${yArchBottom} V ${springY} A ${r - 3} ${r - 3} 0 0 1 ${
                ax + aw - 3
              } ${springY} V ${yArchBottom}`}
              fill="none"
              stroke="rgba(0,0,0,0.28)"
              strokeWidth={2.2}
            />
          </g>
        ) : (
          /* Non-arch alternate stairwell styles */
          <g>
            <rect
              x={bayX}
              y={yAt(zFfTop - 0.3)}
              width={bayW}
              height={yArchBottom - yAt(zFfTop - 0.3)}
              fill={glass.fill}
              stroke={facade.windowFrameColor}
              strokeWidth={3.5}
            />
            {facade.stairWindowStyle === 'louvered-screen' &&
              Array.from({ length: 9 }).map((_, i) => (
                <rect
                  key={i}
                  x={bayX + 5 + i * ((bayW - 10) / 9)}
                  y={yAt(zFfTop - 0.3)}
                  width={(bayW - 10) / 9 - 4}
                  height={yArchBottom - yAt(zFfTop - 0.3)}
                  fill={facade.accentColor}
                />
              ))}
            {facade.stairWindowStyle === 'horizontal-slits' && (
              <>
                <rect
                  x={bayX}
                  y={yAt(zFfTop - 0.3)}
                  width={bayW}
                  height={yArchBottom - yAt(zFfTop - 0.3)}
                  fill={facade.primaryWallColor}
                />
                {[0.14, 0.42, 0.7].map((t, i) => {
                  const h = yArchBottom - yAt(zFfTop - 0.3);
                  return (
                    <rect
                      key={i}
                      x={bayX + 10}
                      y={yAt(zFfTop - 0.3) + h * t}
                      width={bayW - 20}
                      height={h * 0.16}
                      fill={glass.fill}
                      stroke={facade.windowFrameColor}
                      strokeWidth={2.5}
                    />
                  );
                })}
              </>
            )}
            {facade.stairWindowStyle === 'breeze-blocks' && (
              <g fill={facade.primaryWallColor} stroke="rgba(0,0,0,0.2)" strokeWidth={0.8}>
                {Array.from({ length: 8 }).map((_, row) =>
                  Array.from({ length: 4 }).map((__, col) => {
                    const h = yArchBottom - yAt(zFfTop - 0.3);
                    const bw = bayW / 4;
                    const bh = h / 8;
                    const bx = bayX + col * bw;
                    const by = yAt(zFfTop - 0.3) + row * bh;
                    return (
                      <path
                        key={`${row}-${col}`}
                        d={`M ${bx} ${by} H ${bx + bw} V ${by + bh} H ${bx} Z M ${bx + 5} ${
                          by + 5
                        } V ${by + bh - 5} H ${bx + bw - 5} V ${by + 5} Z`}
                        fillRule="evenodd"
                      />
                    );
                  })
                )}
              </g>
            )}
            {/* Mumty upper ventilator */}
            <rect
              x={bayX + 10}
              y={yMumtyTop + 26}
              width={bayW - 20}
              height={2.6 * PX}
              fill={glass.fill}
              stroke={facade.windowFrameColor}
              strokeWidth={2.5}
            />
          </g>
        )}

        {/* Mumty Top Crown / Coping */}
        {facade.mumtyDesign === 'cantilever-hood' ? (
          <g>
            <rect
              x={towerX - 16}
              y={yMumtyTop - 13}
              width={towerW + 22}
              height={15}
              fill={facade.trimColor}
            />
            {lightsOn && facade.lighting.coveLeds && (
              <rect
                x={towerX - 12}
                y={yMumtyTop + 2}
                width={towerW + 14}
                height={3.5}
                fill={facade.lighting.warmColor}
                opacity={lightOpacity}
              />
            )}
          </g>
        ) : (
          <g>
            <rect
              x={towerX - 4}
              y={yMumtyTop - 8}
              width={towerW + 8}
              height={9}
              fill={isBrickTower ? '#2b2623' : facade.trimColor}
            />
            {facade.mumtyDesign === 'arched-crown' && lightsOn && facade.lighting.coveLeds && (
              <rect
                x={towerX + 4}
                y={yMumtyTop + 1}
                width={towerW - 8}
                height={3}
                fill={facade.lighting.warmColor}
                opacity={lightOpacity * 0.85}
              />
            )}
          </g>
        )}
      </g>
    );
  };

  // Feedback #4, #5 & #9: 3rd Floor Roof — Flat Same-Level Boundary Wall on left half +
  // Clean Solid Mumty Extension Wall extending from the Grand Arch Tower leftward to the middle of the front (synced to 2D tf-stairs.x).
  const renderThirdFloorLeftRoof = () => {
    const mumtyLeftFt = Math.min(centerPierStart, Math.max(5.5, mumtyPlanLeftX));
    const mumtyExtX = xAt(mumtyLeftFt);
    const mumtyExtW = Math.max(0, (centerPierStart - mumtyLeftFt) * PX);

    const wallStartX = xAt(0);
    const wallFullW = mumtyLeftFt * PX;
    const leftX = xAt(leftBayStart);
    const leftW = Math.max(0, (mumtyLeftFt - leftBayStart) * PX);
    const yFloor = yAt(zTfFloor);
    const yParapet = yAt(zParapetTop);
    const parapetH = yFloor - yParapet;
    const yMumtyTop = yAt(zMumtyTop);
    const mumtyH = yFloor - yMumtyTop;

    // Only show behind-room silhouette if the room on the 3rd-floor plan actually extends
    // further left than the Mumty (stairhead) width. When same width, it sits flush behind the Mumty!
    const roomExtendsLeftOfMumty =
      thirdRoom && thirdRoom.x < mumtyLeftFt - 0.5;
    const visibleRoomRightFt = Math.min(mumtyLeftFt, thirdRoom ? thirdRoom.x + thirdRoom.w : 0);
    const visibleRoomW =
      roomExtendsLeftOfMumty && thirdRoom
        ? Math.max(0, visibleRoomRightFt - Math.max(0.75, thirdRoom.x))
        : 0;

    const bathExtendsLeftOfMumty =
      thirdBath && thirdBath.x < mumtyLeftFt - 0.5;

    return (
      <g>
        {/* Behind 3rd Floor Room — only visible if wider to the left than the Mumty */}
        {roomExtendsLeftOfMumty && thirdRoom && visibleRoomW > 0.5 && (
          <g>
            <rect
              x={xAt(Math.max(0.75, thirdRoom.x))}
              y={yAt(zTfFloor + tfH - 0.8)}
              width={visibleRoomW * PX}
              height={(tfH - 0.8) * PX}
              fill={facade.secondaryWallColor}
              stroke="rgba(0,0,0,0.22)"
              strokeWidth={1.5}
            />
            <rect
              x={xAt(Math.max(0.75, thirdRoom.x))}
              y={yAt(zTfFloor + tfH - 0.8)}
              width={visibleRoomW * PX}
              height={(tfH - 0.8) * PX}
              fill="rgba(10,16,28,0.14)"
            />
            <rect
              x={xAt(Math.max(0.75, thirdRoom.x)) - 3}
              y={yAt(zTfFloor + tfH - 0.8) - 5}
              width={visibleRoomW * PX + 6}
              height={6}
              fill={facade.trimColor}
            />
            {visibleRoomW >= 3.5 && (
              <>
                <rect
                  x={xAt(Math.max(0.75, thirdRoom.x) + visibleRoomW * 0.25)}
                  y={yAt(zTfFloor + tfH - 3.0)}
                  width={visibleRoomW * 0.45 * PX}
                  height={3.4 * PX}
                  fill={glass.fill}
                  stroke={facade.windowFrameColor}
                  strokeWidth={2.2}
                />
                {timeOfDay === 'night' && (
                  <rect
                    x={xAt(Math.max(0.75, thirdRoom.x) + visibleRoomW * 0.25) + 2}
                    y={yAt(zTfFloor + tfH - 3.0) + 2}
                    width={visibleRoomW * 0.45 * PX - 4}
                    height={3.4 * PX - 4}
                    fill={glass.glow}
                    opacity={0.32}
                  />
                )}
              </>
            )}
          </g>
        )}

        {/* Corner Bath silhouette only if placed further left than Mumty */}
        {bathExtendsLeftOfMumty && thirdBath && (
          <rect
            x={xAt(Math.max(0.75, thirdBath.x))}
            y={yAt(zTfFloor + tfH - 1.6)}
            width={Math.min(mumtyLeftFt - Math.max(0.75, thirdBath.x), thirdBath.w) * PX}
            height={(tfH - 1.6) * PX}
            fill={facade.secondaryWallColor}
            opacity={0.78}
          />
        )}

        {/* Optional Pergola / Canopy (Defaults to 'none' per Feedback #4) */}
        {facade.roofPergola === 'wood-pergola' && (
          <g>
            <rect x={leftX} y={yAt(zTfFloor + 7.8)} width={leftW + 10} height={8} fill="#7d4f2a" />
            {Array.from({ length: 10 }).map((_, i) => (
              <rect
                key={i}
                x={leftX + 10 + i * ((leftW - 16) / 10)}
                y={yAt(zTfFloor + 8.3)}
                width={9}
                height={15}
                fill="#9e6638"
              />
            ))}
          </g>
        )}

        {facade.roofPergola === 'metal-canopy' && (
          <g>
            <rect x={leftX - 8} y={yAt(zTfFloor + 8.2)} width={leftW + 22} height={10} fill="#1f242b" />
            <rect x={leftX + 6} y={yAt(zTfFloor + 8.2)} width={6} height={8.2 * PX} fill="#252a32" />
          </g>
        )}

        {facade.roofPergola === 'concrete-hood' && (
          <rect
            x={xAt(0) - 6}
            y={yAt(zTfFloor + 8.6)}
            width={houseW + 12}
            height={1.0 * PX}
            fill={facade.trimColor}
          />
        )}

        {/* Feedback #4, #5 & #9 Default: ONE seamless continuous plastered wall combining the flat left Roof Boundary Wall + solid Mumty Extension Wall (zero vertical seam!) */}
        {(facade.roofParapetStyle === 'solid-boundary-wall' ||
          facade.roofParapetStyle === 'solid-coping') ? (
          <g>
            <path
              d={
                mumtyExtW > 2
                  ? `M ${wallStartX} ${yFloor} V ${yParapet} H ${mumtyExtX} V ${yMumtyTop} H ${
                      mumtyExtX + mumtyExtW + 2
                    } V ${yFloor} Z`
                  : `M ${wallStartX} ${yFloor} V ${yParapet} H ${wallStartX + wallFullW} V ${yFloor} Z`
              }
              fill={facade.primaryWallColor}
            />
            {/* Subtle shadow only along the joint where the solid Mumty meets the accented Grand Arch Tower */}
            {mumtyExtW > 2 && (
              <rect
                x={mumtyExtX + mumtyExtW - 4}
                y={yMumtyTop}
                width={4}
                height={mumtyH}
                fill="rgba(0,0,0,0.12)"
              />
            )}
            {/* Flat coping on the left boundary wall — butts cleanly flush against the Mumty rise without poking in */}
            <rect
              x={wallStartX - 2}
              y={yParapet - 5}
              width={wallFullW + 2}
              height={6}
              fill={facade.trimColor}
            />
            {/* Flush top coping across the Mumty extension aligned continuously with the Grand Arch Tower crown */}
            {mumtyExtW > 2 && (
              <>
                <rect
                  x={mumtyExtX - 2}
                  y={yMumtyTop - 8}
                  width={mumtyExtW + 4}
                  height={9}
                  fill={facade.trimColor}
                />
                {lightsOn && facade.lighting.coveLeds && (
                  <rect
                    x={mumtyExtX + 4}
                    y={yMumtyTop + 1}
                    width={Math.max(0, mumtyExtW - 8)}
                    height={2.5}
                    fill={facade.lighting.warmColor}
                    opacity={lightOpacity * 0.75}
                  />
                )}
              </>
            )}
          </g>
        ) : (
          /* Non-solid parapet styles still render the clean solid Mumty extension cleanly */
          mumtyExtW > 2 && (
            <g>
              <rect
                x={mumtyExtX}
                y={yMumtyTop}
                width={mumtyExtW + 2}
                height={mumtyH}
                fill={facade.primaryWallColor}
              />
              <rect
                x={mumtyExtX - 2}
                y={yMumtyTop - 8}
                width={mumtyExtW + 4}
                height={9}
                fill={facade.trimColor}
              />
            </g>
          )
        )}

        {facade.roofParapetStyle === 'parapet-with-glass' && (
          <g>
            <rect
              x={wallStartX}
              y={yParapet}
              width={leftPierW * PX}
              height={parapetH}
              fill={facade.primaryWallColor}
            />
            <rect
              x={leftX}
              y={yFloor - 2.4 * PX}
              width={leftW}
              height={2.4 * PX}
              fill={facade.primaryWallColor}
            />
            <rect x={leftX} y={yFloor - 2.5 * PX} width={leftW} height={4} fill={facade.trimColor} />
            <rect
              x={leftX + 6}
              y={yParapet + 4}
              width={leftW - 12}
              height={Math.max(16, parapetH - 2.5 * PX)}
              fill={glass.fill}
              fillOpacity={0.35}
              stroke={facade.windowFrameColor}
              strokeWidth={1.5}
            />
            <rect x={wallStartX - 2} y={yParapet} width={wallFullW + 4} height={4.5} fill={facade.windowFrameColor} />
          </g>
        )}

        {facade.roofParapetStyle === 'parapet-with-louvers' && (
          <g>
            <rect
              x={wallStartX}
              y={yParapet}
              width={leftPierW * PX}
              height={parapetH}
              fill={facade.primaryWallColor}
            />
            <rect
              x={leftX}
              y={yFloor - 2.5 * PX}
              width={leftW}
              height={2.5 * PX}
              fill={facade.primaryWallColor}
            />
            <rect x={wallStartX - 2} y={yParapet} width={wallFullW + 4} height={4} fill={facade.trimColor} />
            {Array.from({ length: 16 }).map((_, i) => (
              <rect
                key={i}
                x={leftX + 6 + i * ((leftW - 12) / 16)}
                y={yParapet + 4}
                width={6}
                height={Math.max(14, parapetH - 2.5 * PX)}
                fill={facade.accentColor}
              />
            ))}
          </g>
        )}

        {facade.roofParapetStyle === 'stepped-modern' && (
          <g>
            <path
              d={`M ${wallStartX} ${yFloor} V ${yParapet - 10} H ${wallStartX + wallFullW * 0.55} V ${
                yParapet + 8
              } H ${wallStartX + wallFullW} V ${yFloor} Z`}
              fill={facade.primaryWallColor}
            />
            <rect x={wallStartX} y={yParapet - 14} width={wallFullW * 0.55} height={5} fill={facade.trimColor} />
            <rect
              x={wallStartX + wallFullW * 0.55}
              y={yParapet + 4}
              width={wallFullW * 0.45}
              height={5}
              fill={facade.trimColor}
            />
          </g>
        )}
      </g>
    );
  };

  return (
    <div className="canvas">
      <div className="tools">
        <div className="segmented" role="group" aria-label="Time of day">
          {(
            [
              ['day', 'Day', Sun],
              ['golden', 'Golden', Sunset],
              ['night', 'Night', Moon],
            ] as const
          ).map(([id, name, Icon]) => (
            <button key={id} type="button" className={timeOfDay === id ? 'on' : ''} aria-pressed={timeOfDay === id} onClick={() => onChangeTimeOfDay(id)}>
              <Icon size={15} /> {name}
            </button>
          ))}
        </div>
        <div className="tool-group">
          <button type="button" className={`btn quiet ${facade.porchGateOpen ? 'on' : ''}`} aria-pressed={facade.porchGateOpen} onClick={onToggleCarGateOpen}>
            {facade.porchGateOpen ? <DoorOpen size={16} /> : <DoorClosed size={16} />}
            <span>Car gate</span>
          </button>
          {facade.splitDoubleGates && (
            <button type="button" className={`btn quiet ${facade.stairsGateOpen ? 'on' : ''}`} aria-pressed={facade.stairsGateOpen} onClick={onToggleStairsGateOpen}>
              {facade.stairsGateOpen ? <DoorOpen size={16} /> : <DoorClosed size={16} />}
              <span>Stairs gate</span>
            </button>
          )}
          <button type="button" className={`btn quiet ${facade.lighting.enabled ? 'on' : ''}`} aria-pressed={facade.lighting.enabled} onClick={onToggleLighting}>
            <Lightbulb size={16} />
            <span>Lights</span>
          </button>
          <button type="button" className={`btn quiet ${comparePhoto ? 'on' : ''}`} aria-pressed={comparePhoto} onClick={() => setComparePhoto((v) => !v)} title="Show the site photo next to the drawing">
            <Columns2 size={16} />
            <span>Site photo</span>
          </button>
        </div>
      </div>

      {/* Elevation Stage (+ Optional Side-by-Side Real Photo Comparison) */}
      <div className={`elevation ${comparePhoto ? 'compare' : ''}`}>
        {comparePhoto && (
          <figure className="site-photo">
            <img src={publicFile('/reference/elevation.jpeg')} alt="The house under construction, seen from the street" />
            <figcaption>The structure as built</figcaption>
          </figure>
        )}

        <div className="paper">
          <svg ref={svgRef} viewBox={`0 0 ${svgW} ${svgH}`} className="elevation-svg">
            <defs>
              <linearGradient id="sky-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={skyGrad[0]} />
                <stop offset="60%" stopColor={skyGrad[1]} />
                <stop offset="100%" stopColor={skyGrad[2]} />
              </linearGradient>

              <linearGradient id="light-cone-up" x1="0" y1="1" x2="0" y2="0">
                <stop offset="0%" stopColor={facade.lighting.warmColor} stopOpacity="0.85" />
                <stop offset="100%" stopColor={facade.lighting.warmColor} stopOpacity="0" />
              </linearGradient>
              <linearGradient id="light-cone-down" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={facade.lighting.warmColor} stopOpacity="0.85" />
                <stop offset="100%" stopColor={facade.lighting.warmColor} stopOpacity="0" />
              </linearGradient>
              <linearGradient id="arch-glow" x1="0" y1="1" x2="0" y2="0">
                <stop offset="0%" stopColor={facade.lighting.warmColor} stopOpacity="0.85" />
                <stop offset="70%" stopColor={facade.lighting.warmColor} stopOpacity="0.22" />
                <stop offset="100%" stopColor={facade.lighting.warmColor} stopOpacity="0" />
              </linearGradient>

              <pattern id="pat-brick" width="20" height="10" patternUnits="userSpaceOnUse">
                <rect width="20" height="10" fill="#a24c34" />
                <path
                  d="M 0 0 H 20 M 0 5 H 20 M 10 0 V 5 M 0 5 V 10 M 20 5 V 10"
                  stroke="rgba(235,215,195,0.45)"
                  strokeWidth="1"
                />
                <rect x="1" y="1" width="8" height="3.5" fill="rgba(130,45,24,0.35)" />
                <rect x="11" y="6" width="8" height="3.5" fill="rgba(185,90,55,0.28)" />
              </pattern>

              <pattern id="pat-wood-slats" width="10" height="40" patternUnits="userSpaceOnUse">
                <rect width="10" height="40" fill="#5e3a20" />
                <rect x="1.5" y="0" width="6.5" height="40" fill="#9c663b" />
                <line x1="8" y1="0" x2="8" y2="40" stroke="rgba(0,0,0,0.35)" strokeWidth="1" />
              </pattern>

              <pattern id="pat-travertine" width="36" height="18" patternUnits="userSpaceOnUse">
                <rect width="36" height="18" fill="#d9c6aa" />
                <path
                  d="M 0 0 H 36 M 0 9 H 36 M 18 0 V 9 M 0 9 V 18"
                  stroke="rgba(120,98,74,0.28)"
                  strokeWidth="0.9"
                />
              </pattern>

              <pattern id="pat-stone" width="28" height="14" patternUnits="userSpaceOnUse">
                <rect width="28" height="14" fill="#3f3c39" />
                <rect x="1" y="1" width="12" height="5" fill="#4f4c48" />
                <rect x="15" y="1" width="12" height="5" fill="#353230" />
                <rect x="7" y="8" width="14" height="5" fill="#4a4642" />
              </pattern>

              <pattern id="pat-concrete" width="40" height="16" patternUnits="userSpaceOnUse">
                <rect width="40" height="16" fill="#596068" />
                <line x1="0" y1="15" x2="40" y2="15" stroke="rgba(0,0,0,0.35)" strokeWidth="1.4" />
                <line x1="0" y1="14" x2="40" y2="14" stroke="rgba(255,255,255,0.12)" strokeWidth="0.8" />
              </pattern>
            </defs>

            {/* Sky Background */}
            <rect x={0} y={0} width={svgW} height={svgH} fill="url(#sky-grad)" />

            {timeOfDay === 'night' &&
              [
                [52, 42],
                [118, 28],
                [210, 56],
                [380, 34],
                [540, 48],
                [615, 25],
                [650, 74],
              ].map(([sx, sy], i) => (
                <circle key={i} cx={sx} cy={sy} r={1.2} fill="#e2e8f0" opacity={0.6} />
              ))}

            {/* Right Neighbor Attached Wall (matching image.jpeg) */}
            {facade.showContext.neighborWall && (
              <g opacity={timeOfDay === 'night' ? 0.55 : 0.92}>
                <rect
                  x={xAt(meta.plotWidthFt)}
                  y={yAt(zFfTop - 1.5)}
                  width={RIGHT_PAD}
                  height={(zFfTop - 1.5) * PX}
                  fill="#9e9b93"
                  stroke="rgba(0,0,0,0.15)"
                />
                <rect
                  x={xAt(meta.plotWidthFt) + 18}
                  y={yAt(zFfTop - 5.5)}
                  width={RIGHT_PAD - 18}
                  height={28}
                  fill="#87847d"
                />
              </g>
            )}

            {/* 3rd Floor Left Roof Boundary Wall + Dynamic 3rd Floor Room */}
            {renderThirdFloorLeftRoof()}

            {/* Main Building Shell (Ground + 1st Floor) */}
            <rect
              x={xAt(0)}
              y={yAt(zTfFloor)}
              width={houseW}
              height={(zTfFloor - zPlinth) * PX}
              fill={facade.primaryWallColor}
            />

            {/* Optional Accent Material on Terrace Frame */}
            {facade.accentZone === 'terrace-frame' && (
              <g>
                <rect
                  x={xAt(0)}
                  y={yAt(zTfFloor)}
                  width={centerPierEnd * PX}
                  height={(zTfFloor - zFfFloor) * PX}
                  fill={facade.accentColor}
                />
                {accentPat && (
                  <rect
                    x={xAt(0)}
                    y={yAt(zTfFloor)}
                    width={centerPierEnd * PX}
                    height={(zTfFloor - zFfFloor) * PX}
                    fill={accentPat}
                    opacity={0.78}
                  />
                )}
              </g>
            )}

            {/* Ground Floor Left: Split Double Gates + Intermediate Pillar + Porch */}
            {renderPorchAndGates()}

            {/* 1st Floor Left: Recessed Terrace + ~3 ft Front Wall + Black Rectangular Side Metal Bars */}
            {renderFirstFloorTerrace()}

            {/* Continuous Right Stairwell Tower + Grand Tall Arch Rising Uninterrupted from Bottom Arch Sill up to Mumty! */}
            {renderGrandStairwellTower()}

            {/* Ground Floor Right: Twin Smaller Arches sitting cleanly beneath the continuous Grand Arch */}
            {renderGroundRightWall()}

            {/* Optional Center Pier Accent on Ground Floor (when accentZone is center-pier only) */}
            {facade.accentZone === 'center-pier' && (
              <g>
                <rect
                  x={xAt(centerPierStart)}
                  y={yAt(zMumtyTop)}
                  width={(centerPierEnd - centerPierStart) * PX}
                  height={(zMumtyTop - zPlinth) * PX}
                  fill={facade.accentColor}
                />
                {accentPat && (
                  <rect
                    x={xAt(centerPierStart)}
                    y={yAt(zMumtyTop)}
                    width={(centerPierEnd - centerPierStart) * PX}
                    height={(zMumtyTop - zPlinth) * PX}
                    fill={accentPat}
                    opacity={0.8}
                  />
                )}
              </g>
            )}

            {/* Ground->1st RCC Slab Band: stops cleanly at stairwell pier when Grand Mumty Arch is active so there is ZERO break! */}
            <g>
              <rect
                x={xAt(0) - 3}
                y={yAt(zGfTop + gfSlab)}
                width={(isGrandMumtyArch ? centerPierStart : meta.plotWidthFt) * PX + (isGrandMumtyArch ? 4 : 6)}
                height={gfSlab * PX + 2}
                fill={facade.trimColor}
              />
              {lightsOn && facade.lighting.coveLeds && (
                <rect
                  x={xAt(leftBayStart)}
                  y={yAt(zGfTop) + 1}
                  width={(leftBayEnd - leftBayStart) * PX}
                  height={3}
                  fill={facade.lighting.warmColor}
                  opacity={lightOpacity}
                />
              )}
            </g>

            {/* 1st->3rd RCC Slab Band: stops cleanly at stairwell pier when Grand Mumty Arch is active so the tall arch rises uninterrupted! */}
            <g>
              <rect
                x={xAt(0) - 3}
                y={yAt(zFfTop + ffSlab)}
                width={(isGrandMumtyArch ? centerPierStart : meta.plotWidthFt) * PX + (isGrandMumtyArch ? 4 : 6)}
                height={ffSlab * PX + 2}
                fill={facade.trimColor}
              />
              {lightsOn && facade.lighting.coveLeds && (
                <rect
                  x={xAt(leftBayStart)}
                  y={yAt(zFfTop) + 1}
                  width={(leftBayEnd - leftBayStart) * PX}
                  height={3}
                  fill={facade.lighting.warmColor}
                  opacity={lightOpacity}
                />
              )}
            </g>

            {/* Plinth base and the single ramp up to both gates */}
            <rect
              x={xAt(0)}
              y={yAt(zPlinth)}
              width={houseW}
              height={zPlinth * PX}
              fill="#55524e"
            />
            <polygon
              points={`${xAt(leftBayStart)},${yAt(zPlinth)} ${xAt(leftBayEnd)},${yAt(
                zPlinth
              )} ${xAt(leftBayEnd) + 3},${yAt(0)} ${xAt(leftBayStart) - 6},${yAt(0)}`}
              fill="#7c7770"
            />

            {/* House Number Plaque on Stairwell Left Pier */}
            {facade.showContext.houseNumber && (
              <g>
                <rect
                  x={xAt(centerPierStart + 0.15)}
                  y={yAt(zPlinth + 5.8)}
                  width={(centerPierEnd - centerPierStart - 0.3) * PX}
                  height={22}
                  rx={3}
                  fill="#181b20"
                  stroke={facade.lighting.warmColor}
                  strokeWidth={lightsOn ? 1.3 : 0.6}
                />
                <text
                  x={xAt((centerPierStart + centerPierEnd) / 2)}
                  y={yAt(zPlinth + 5.8) + 14.5}
                  textAnchor="middle"
                  fontSize={9}
                  fontWeight={700}
                  fill={lightsOn ? facade.lighting.warmColor : '#f1f5f9'}
                  fontFamily="inherit"
                >
                  {facade.showContext.houseNumber}
                </text>
              </g>
            )}

            {/* Architectural Up/Down Wall Sconces */}
            {renderSconce(xAt(leftPierW / 2), yAt(zPlinth + 6.8), 'sc-gf-l')}
            {renderSconce(xAt((centerPierStart + centerPierEnd) / 2), yAt(zPlinth + 8.0), 'sc-gf-c')}
            {renderSconce(xAt(rightPierStart + 0.72), yAt(zPlinth + 6.8), 'sc-gf-r')}
            {renderSconce(xAt((centerPierStart + centerPierEnd) / 2), yAt(zFfFloor + 5.5), 'sc-ff-c')}
            {renderSconce(xAt(rightPierStart + 0.72), yAt(zFfFloor + 5.5), 'sc-ff-r')}

            {/* Street Pavement */}
            <rect
              x={0}
              y={yAt(0)}
              width={svgW}
              height={GROUND_PAD}
              fill={timeOfDay === 'night' ? '#1c2028' : '#8f877b'}
            />
            <line x1={0} y1={yAt(0)} x2={svgW} y2={yAt(0)} stroke="#4b4741" strokeWidth={2.5} />

            {/* Optional Front Planter Box beneath Twin Arches */}
            {facade.showContext.planterBox && (
              <g>
                <rect
                  x={xAt(rightBayStart + 0.3)}
                  y={yAt(1.3)}
                  width={(rightBayEnd - rightBayStart - 0.6) * PX}
                  height={1.3 * PX}
                  fill={facade.trimColor}
                  rx={2}
                />
                {[0.22, 0.5, 0.78].map((t, i) => (
                  <circle
                    key={i}
                    cx={xAt(rightBayStart + 0.3 + (rightBayEnd - rightBayStart - 0.6) * t)}
                    cy={yAt(1.6)}
                    r={9.5}
                    fill={timeOfDay === 'night' ? '#203b2a' : i % 2 === 0 ? '#3b7349' : '#4f8c5d'}
                  />
                ))}
              </g>
            )}

            {/* Street Tree on Right (matching image.jpeg) */}
            {facade.showContext.streetTree && (
              <g opacity={timeOfDay === 'night' ? 0.65 : 0.95}>
                <rect x={xAt(22.9)} y={yAt(4.8)} width={6} height={4.8 * PX} fill="#5c4230" />
                <circle cx={xAt(23.1)} cy={yAt(6.2)} r={30} fill="#2f5e39" />
                <circle cx={xAt(22.4)} cy={yAt(5.5)} r={22} fill="#3d7348" />
                <circle cx={xAt(23.8)} cy={yAt(5.6)} r={22} fill="#254c2e" />
              </g>
            )}

            {/* Left Architectural Elevation Level Callouts */}
            <g
              fontFamily="inherit"
              fontSize={phone ? 11 : 8.5}
              fill={timeOfDay === 'day' ? '#0f172a' : '#cbd5e1'}
            >
              {[
                { label: 'MUMTY', z: zMumtyTop },
                { label: 'ROOF WALL', z: zParapetTop },
                { label: '3RD FLR', z: zTfFloor },
                { label: '1ST FLR', z: zFfFloor },
                { label: 'PLINTH', z: zPlinth },
              ].map((lv) => (
                <g key={lv.label}>
                  <line
                    x1={8}
                    y1={yAt(lv.z)}
                    x2={xAt(0) - 8}
                    y2={yAt(lv.z)}
                    stroke="currentColor"
                    strokeDasharray="3 3"
                    opacity={0.45}
                  />
                  <text x={8} y={yAt(lv.z) - 4} fontWeight={600}>
                    {lv.label}
                  </text>
                  <text x={8} y={yAt(lv.z) + (phone ? 12 : 9)} opacity={0.7}>
                    +{formatFeetInches(lv.z)}
                  </text>
                </g>
              ))}
            </g>

            {/* Width Callout at Bottom */}
            <g fontFamily="inherit" fontSize={phone ? 13 : 10} fill="#e2e8f0">
              <line
                x1={xAt(0)}
                y1={svgH - 22}
                x2={xAt(meta.plotWidthFt)}
                y2={svgH - 22}
                stroke="#cbd5e1"
                strokeWidth={1.2}
              />
              <line x1={xAt(0)} y1={svgH - 28} x2={xAt(0)} y2={svgH - 16} stroke="#cbd5e1" />
              <line
                x1={xAt(meta.plotWidthFt)}
                y1={svgH - 28}
                x2={xAt(meta.plotWidthFt)}
                y2={svgH - 16}
                stroke="#cbd5e1"
              />
              <rect
                x={xAt(meta.plotWidthFt / 2) - 66}
                y={svgH - 31}
                width={132}
                height={18}
                fill="#14201f"
              />
              <text x={xAt(meta.plotWidthFt / 2)} y={svgH - 19} textAnchor="middle" fontWeight={600}>
                {formatFeetInches(meta.plotWidthFt)} wide
              </text>
            </g>
          </svg>
        </div>
      </div>

      <div className="readout">
        <span>
          Total height <b>{formatFeetInches(zMumtyTop)}</b>
        </span>
        <span>
          Roof wall <b>{formatFeetInches(boundaryWallH)}</b>
        </span>
      </div>
    </div>
  );
};
