import React, { useId } from 'react';
import {
  AccentMaterial,
  FacadeConfig,
  GroundRightWallStyle,
  PorchGateStyle,
  RoofParapetStyle,
  StairWindowStyle,
  TerraceRailingStyle,
} from '../types/house';

/** Small drawings used in place of dropdown text, so options are chosen by looking at them. */

const lines = (n: number, a: number, b: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 0.5)) / n);

const archPath = (x0: number, x1: number, y0: number, spring: number) => {
  const r = (x1 - x0) / 2;
  return `M${x0} ${y0}V${spring}A${r} ${r} 0 0 1 ${x1} ${spring}V${y0}Z`;
};

function AccentFill({ id, material, color }: { id: string; material: AccentMaterial; color: string }) {
  const joint = 'rgba(0,0,0,.28)';
  const light = 'rgba(255,255,255,.35)';
  const base = material === 'exposed-brick' ? '#a4573c' : color;
  const size: Record<AccentMaterial, [number, number]> = {
    plaster: [4, 4],
    travertine: [10, 10],
    'exposed-brick': [5, 3.4],
    'wood-slats': [2.2, 4],
    'dark-stone': [7, 4],
    'concrete-grooved': [4, 5],
  };
  const [w, h] = size[material];
  return (
    <pattern id={id} width={w} height={h} patternUnits="userSpaceOnUse">
      <rect width={w} height={h} fill={base} />
      {material === 'travertine' && <path d={`M0 0H${w}M0 5H${w}M3 0V5M8 5V10`} stroke={joint} strokeWidth=".35" />}
      {material === 'exposed-brick' && <path d={`M0 0H${w}M0 1.7H${w}M1 0V1.7M3.5 1.7V3.4`} stroke="rgba(255,235,215,.55)" strokeWidth=".35" />}
      {material === 'wood-slats' && <path d={`M0 0V${h}`} stroke="rgba(0,0,0,.5)" strokeWidth=".7" />}
      {material === 'dark-stone' && <path d={`M0 0H${w}M0 2H${w}M2 0V2M5 2V4`} stroke={light} strokeWidth=".25" />}
      {material === 'concrete-grooved' && <path d={`M0 0H${w}`} stroke={joint} strokeWidth=".6" />}
    </pattern>
  );
}

const FT = 5;
const Y = (ft: number) => 184 - ft * FT;
const X = (ft: number) => 4 + ft * FT;

/** Front elevation in miniature, drawn from the facade settings themselves. */
export const FacadeThumb: React.FC<{ facade: FacadeConfig; className?: string }> = ({ facade: f, className }) => {
  const id = useId().replace(/:/g, '');
  const accent = `url(#${id})`;
  const tower = f.accentZone === 'stair-tower' || f.accentZone === 'full-accent';
  const pier = tower || f.accentZone === 'center-pier';
  const glass = { 'smoked-grey': '#5b6568', 'bronze-warm': '#7b6149', 'clear-blue': '#8fb3c4' }[f.glassTint];
  const grand = f.stairWindowStyle.startsWith('grand') || f.stairWindowStyle === 'arched-glass';
  const lowerWall =
    f.groundRightWall === 'twin-arches-brick' ? '#a4573c' : f.groundRightWall === 'stone-cladding' ? '#5d5b58' : f.primaryWallColor;
  return (
    <svg viewBox="0 0 118 190" className={className} aria-hidden="true">
      <defs>
        <AccentFill id={id} material={f.accentMaterial} color={f.accentColor} />
      </defs>
      <rect x={X(0)} y={Y(27.6)} width={22 * FT} height={26.1 * FT} fill={f.primaryWallColor} />
      <rect x={X(10.4)} y={Y(34.4)} width={11.6 * FT} height={12 * FT} fill={f.primaryWallColor} />
      {tower && <rect x={X(13.7)} y={Y(34.4)} width={8.3 * FT} height={32.9 * FT} fill={accent} />}
      {!tower && pier && <rect x={X(13.7)} y={Y(34.4)} width={1.5 * FT} height={32.9 * FT} fill={accent} />}
      {/* porch */}
      <rect x={X(0.85)} y={Y(11)} width={12.85 * FT} height={9.5 * FT} fill="#6f6a63" />
      <rect x={X(3.9)} y={Y(8.6)} width={3.6 * FT} height={7.1 * FT} fill="#70452c" />
      <rect x={X(0.85)} y={Y(8.8)} width={(f.splitDoubleGates ? 9.15 : 12.85) * FT} height={7.3 * FT} fill={f.porchGateColor} />
      {f.splitDoubleGates && (
        <>
          <rect x={X(10.85)} y={Y(8.8)} width={2.85 * FT} height={7.3 * FT} fill={f.porchGateColor} />
          <rect x={X(10)} y={Y(9.6)} width={0.85 * FT} height={8.1 * FT} fill={f.primaryWallColor} />
        </>
      )}
      {lines(f.splitDoubleGates ? 13 : 18, X(1), X(f.splitDoubleGates ? 9.9 : 13.6)).map((x) => (
        <path key={x} d={`M${x} ${Y(8.6)}V${Y(1.7)}`} stroke={f.porchGateAccentColor} strokeWidth=".7" />
      ))}
      {f.gateGrille && lines(19, X(1), X(13.6)).map((x) => <path key={x} d={`M${x} ${Y(11)}V${Y(8.8)}`} stroke={f.porchGateColor} strokeWidth=".9" />)}
      {/* terrace */}
      <rect x={X(0.85)} y={Y(21.8)} width={12.85 * FT} height={(9.2 - f.terraceWallHeightFt) * FT} fill="#7b766e" />
      <rect x={X(0.85)} y={Y(21.8)} width={12.85 * FT} height={4} fill={f.terraceCeilingFinish === 'teak-wood' ? '#a9784d' : f.terraceCeilingFinish === 'dark-slats' ? '#3b3e42' : '#efece6'} />
      <rect x={X(5.65)} y={Y(20)} width={3.5 * FT} height={(7.4 - f.terraceWallHeightFt) * FT} fill="#70452c" />
      {f.terraceRailing.startsWith('low-wall') &&
        [1.2, 1.9, 2.6, 3.3, 11.2, 11.9, 12.6, 13.3].map((x) => (
          <path key={x} d={`M${X(x)} ${Y(21.8)}V${Y(12.6 + f.terraceWallHeightFt)}`} stroke={f.terraceBarColor} strokeWidth="1.1" />
        ))}
      <rect x={X(-0.25)} y={Y(12.4)} width={14 * FT} height={1.1 * FT} fill={f.trimColor} />
      <rect x={X(-0.25)} y={Y(23)} width={14 * FT} height={1.1 * FT} fill={f.trimColor} />
      <rect x={X(-0.1)} y={Y(27.9)} width={10.6 * FT} height={1.7} fill={f.trimColor} />
      <rect x={X(10.3)} y={Y(34.8)} width={11.9 * FT} height={2} fill={f.trimColor} />
      {/* stair tower */}
      {f.stairWindowStyle === 'horizontal-slits' ? (
        lines(8, 14, 32).map((y) => <rect key={y} x={X(15.4)} y={Y(y)} width={5 * FT} height={3} fill={glass} />)
      ) : (
        <>
          <path
            d={grand ? archPath(X(15.2), X(20.55), Y(12.6), Y(30.2)) : `M${X(15.2)} ${Y(12.6)}V${Y(32.6)}H${X(20.55)}V${Y(12.6)}Z`}
            fill={glass}
            stroke={f.trimColor}
            strokeWidth="1.8"
          />
          <path d={`M${X(17.87)} ${Y(12.6)}V${Y(32.4)}${[15.6, 18.6, 21.6, 24.6, 27.6].map((y) => `M${X(15.3)} ${Y(y)}H${X(20.45)}`).join('')}`} stroke={f.windowFrameColor} strokeWidth=".9" />
        </>
      )}
      {/* twin arches */}
      <rect x={X(15.2)} y={Y(11.8)} width={5.35 * FT} height={10.3 * FT} fill={lowerWall} />
      {f.groundRightWall.startsWith('twin') &&
        [16.65, 19.1].map((c) => (
          <path key={c} d={archPath(X(c - 0.95), X(c + 0.95), Y(2.3), Y(7.2))} fill={f.lighting.archUplights ? '#fff7e6' : f.secondaryWallColor} stroke={f.trimColor} strokeWidth="1" />
        ))}
      {f.groundRightWall === 'modern-slats' && lines(9, X(15.3), X(20.4)).map((x) => <path key={x} d={`M${x} ${Y(11.4)}V${Y(1.9)}`} stroke={f.porchGateAccentColor} strokeWidth="1.6" />)}
      <rect x={X(0)} y={Y(1.5)} width={22 * FT} height={1.5 * FT} fill="#35322f" />
    </svg>
  );
};

/** Outline of the same front, drawn stroke by stroke while the model is prepared. */
export const FacadeOutline: React.FC = () => (
  <svg viewBox="0 0 118 190" className="outline" aria-hidden="true" fill="none">
    <path pathLength={1} d={`M0 ${Y(0)}H118`} />
    <path pathLength={1} d={`M${X(0)} ${Y(0)}V${Y(27.6)}H${X(10.4)}V${Y(34.4)}H${X(22)}V${Y(0)}`} />
    <path pathLength={1} d={`M${X(0)} ${Y(23)}H${X(13.7)}M${X(0)} ${Y(11.4)}H${X(13.7)}M${X(13.7)} ${Y(0)}V${Y(34.4)}`} />
    <path pathLength={1} d={archPath(X(15.2), X(20.55), Y(12.6), Y(30.2))} />
    <path pathLength={1} d={`${archPath(X(15.7), X(17.6), Y(1.5), Y(7.2))}${archPath(X(18.15), X(20.05), Y(1.5), Y(7.2))}`} />
    <path pathLength={1} d={`M${X(0.85)} ${Y(0)}V${Y(8.8)}H${X(10)}V${Y(0)}M${X(10.85)} ${Y(0)}V${Y(8.8)}H${X(13.7)}`} />
    <path pathLength={1} d={`M${X(0.85)} ${Y(15.6)}H${X(13.7)}${[1.6, 2.4, 3.2, 11.3, 12.1, 12.9].map((x) => `M${X(x)} ${Y(15.6)}V${Y(21.9)}`).join('')}`} />
  </svg>
);

const Frame: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg viewBox="0 0 60 40" className="thumb" aria-hidden="true">
    {children}
  </svg>
);

const S = '#14201f';

export const GateThumb: React.FC<{ v: PorchGateStyle }> = ({ v }) => (
  <Frame>
    {v === 'vertical-black-slats' && (
      <>
        <rect x="4" y="5" width="52" height="31" fill="#20262a" />
        {lines(15, 5, 55).map((x) => <path key={x} d={`M${x} 6V35`} stroke="#5a656a" strokeWidth=".9" />)}
      </>
    )}
    {v === 'wood-metal' && (
      <>
        <rect x="4" y="5" width="52" height="31" fill="#20262a" />
        {lines(6, 6, 35).map((y) => <rect key={y} x="7" y={y - 1.8} width="46" height="3.4" fill="#a9784d" />)}
      </>
    )}
    {v === 'horizontal-slats' && (
      <>
        <rect x="4" y="5" width="52" height="31" fill="#20262a" />
        {lines(9, 6, 35).map((y) => <path key={y} d={`M6 ${y}H54`} stroke="#5a656a" strokeWidth="1.1" />)}
      </>
    )}
    {v === 'cnc-geometric' && (
      <>
        <rect x="4" y="5" width="52" height="31" fill="#20262a" />
        {lines(6, 5, 55).flatMap((x) => lines(4, 6, 35).map((y) => <path key={`${x}${y}`} d={`M${x} ${y - 3}l3 3-3 3-3-3z`} fill="#dfe8e6" />))}
      </>
    )}
    {v === 'minimal-solid' && (
      <>
        <rect x="4" y="5" width="52" height="31" fill="#20262a" />
        <path d="M30 5V36" stroke="#6d777b" strokeWidth=".8" />
        <path d="M27.5 13V27M32.5 13V27" stroke="#c9a157" strokeWidth="1.5" />
      </>
    )}
    {v === 'vertical-bars' && (
      <>
        <rect x="4.7" y="5.7" width="50.6" height="29.6" fill="none" stroke={S} strokeWidth="1.6" />
        <path d="M5 28H55" stroke={S} strokeWidth="1.3" />
        {lines(12, 5, 55).map((x) => <path key={x} d={`M${x} 6V35`} stroke={S} strokeWidth="1" />)}
      </>
    )}
  </Frame>
);

export const RailingThumb: React.FC<{ v: TerraceRailingStyle }> = ({ v }) => {
  const glass = v === 'glass-frosted' ? '#dfe8ea' : '#b9d0d4';
  return (
    <Frame>
      <rect x="3" y="3" width="54" height="3.5" fill={S} />
      <rect x="3" y="35" width="54" height="3" fill={S} />
      {v.startsWith('low-wall') && (
        <>
          <rect x="5" y="23" width="50" height="12" fill="#e6ddcf" stroke={S} strokeWidth=".6" />
          {v === 'low-wall-side-bars'
            ? [7, 10, 13, 16, 44, 47, 50, 53].map((x) => <path key={x} d={`M${x} 6.5V23`} stroke={S} strokeWidth="1.3" />)
            : lines(6, 7, 23).map((y) => <path key={y} d={`M5 ${y}H18M42 ${y}H55`} stroke={S} strokeWidth="1.2" />)}
        </>
      )}
      {(v === 'glass-black' || v === 'glass-frosted') && (
        <>
          <rect x="5" y="19" width="50" height="16" fill={glass} stroke={S} strokeWidth="1.2" />
          <path d="M21.6 19V35M38.3 19V35" stroke={S} strokeWidth=".9" />
        </>
      )}
      {v === 'horizontal-bars' && (
        <>
          {lines(5, 19, 34).map((y) => <path key={y} d={`M5 ${y}H55`} stroke={S} strokeWidth="1.1" />)}
          <path d="M5 18V35M30 18V35M55 18V35" stroke={S} strokeWidth="1.5" />
        </>
      )}
      {v === 'cnc-panel' && (
        <>
          <rect x="5" y="18" width="50" height="17" fill="#2a3134" />
          {lines(8, 5, 55).flatMap((x) => lines(2, 18, 35).map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.1" fill="#eef3f2" />))}
        </>
      )}
      {v === 'solid-parapet-glass' && (
        <>
          <rect x="5" y="27" width="50" height="8" fill="#e6ddcf" stroke={S} strokeWidth=".6" />
          <rect x="5" y="19" width="50" height="8" fill={glass} stroke={S} strokeWidth=".9" />
        </>
      )}
    </Frame>
  );
};

export const StairThumb: React.FC<{ v: StairWindowStyle }> = ({ v }) => {
  const g = '#a9bcc0';
  const arch = archPath(21, 39, 37, 12);
  return (
    <Frame>
      <rect x="15" y="1" width="30" height="38" fill="#dccbb0" />
      {(v === 'grand-mumty-arch' || v === 'arched-glass') && (
        <>
          <path d={arch} fill={g} stroke={S} strokeWidth="1.4" />
          <path d="M30 3V37M21 13H39M21 21H39M21 29H39" stroke={S} strokeWidth=".9" />
        </>
      )}
      {v === 'grand-mumty-arch-louvers' && (
        <>
          <path d={arch} fill={g} stroke={S} strokeWidth="1.4" />
          {lines(6, 21, 39).map((x) => <path key={x} d={`M${x} ${x < 24 || x > 36 ? 8 : 4.4}V37`} stroke={S} strokeWidth="1.1" />)}
        </>
      )}
      {v === 'tall-glass' && (
        <>
          <rect x="21" y="4" width="18" height="33" fill={g} stroke={S} strokeWidth="1.4" />
          <path d="M30 4V37M21 12H39M21 20.5H39M21 29H39" stroke={S} strokeWidth=".9" />
        </>
      )}
      {v === 'louvered-screen' && lines(8, 20, 40).map((x) => <path key={x} d={`M${x} 4V37`} stroke={S} strokeWidth="1.4" />)}
      {v === 'horizontal-slits' && lines(7, 3, 38).map((y) => <rect key={y} x="21" y={y - 1.2} width="18" height="2.4" fill={S} />)}
      {v === 'breeze-blocks' &&
        lines(4, 20.5, 39.5).flatMap((x) => lines(7, 3, 38).map((y) => <rect key={`${x}${y}`} x={x - 1.9} y={y - 1.9} width="3.8" height="3.8" fill="none" stroke={S} strokeWidth=".9" />))}
    </Frame>
  );
};

export const GroundWallThumb: React.FC<{ v: GroundRightWallStyle }> = ({ v }) => {
  const id = useId().replace(/:/g, '');
  const wall = v === 'twin-arches-brick' ? `url(#${id})` : v === 'stone-cladding' ? `url(#${id}s)` : '#ede6da';
  return (
    <Frame>
      <defs>
        <pattern id={id} width="6" height="4" patternUnits="userSpaceOnUse">
          <rect width="6" height="4" fill="#a4573c" />
          <path d="M0 0H6M0 2H6M2 0V2M5 2V4" stroke="rgba(255,235,215,.6)" strokeWidth=".4" />
        </pattern>
        <pattern id={`${id}s`} width="9" height="5" patternUnits="userSpaceOnUse">
          <rect width="9" height="5" fill="#55524e" />
          <path d="M0 0H9M0 2.5H9M3 0V2.5M7 2.5V5" stroke="rgba(255,255,255,.3)" strokeWidth=".4" />
        </pattern>
      </defs>
      <rect x="8" y="2" width="44" height="36" fill={wall} stroke={S} strokeWidth=".6" />
      {v.startsWith('twin') && (
        <>
          <path d={archPath(13, 27, 38, 15)} fill={v === 'twin-arches-lit' ? '#ffe9bd' : '#d8cfbf'} stroke={S} strokeWidth="1.1" />
          <path d={archPath(33, 47, 38, 15)} fill={v === 'twin-arches-lit' ? '#ffe9bd' : '#d8cfbf'} stroke={S} strokeWidth="1.1" />
        </>
      )}
      {v === 'modern-slats' && lines(12, 9, 51).map((x) => <path key={x} d={`M${x} 4V38`} stroke="#8a5d38" strokeWidth="2" />)}
      {v === 'clean-planter' && (
        <>
          <rect x="13" y="30" width="34" height="8" fill="#4c4a47" />
          {lines(6, 14, 46).map((x) => <circle key={x} cx={x} cy="28.5" r="3.4" fill="#5d7a3a" />)}
        </>
      )}
    </Frame>
  );
};

export const ParapetThumb: React.FC<{ v: RoofParapetStyle }> = ({ v }) => (
  <Frame>
    <rect x="3" y="33" width="54" height="4" fill={S} />
    {v === 'solid-boundary-wall' && <><rect x="4" y="11" width="52" height="22" fill="#ede6da" stroke={S} strokeWidth=".6" /><rect x="3" y="9" width="54" height="3" fill={S} /></>}
    {v === 'solid-coping' && <><rect x="4" y="21" width="52" height="12" fill="#ede6da" stroke={S} strokeWidth=".6" /><rect x="3" y="19" width="54" height="3" fill={S} /></>}
    {v === 'parapet-with-glass' && <><rect x="4" y="22" width="52" height="11" fill="#ede6da" stroke={S} strokeWidth=".6" /><rect x="4" y="11" width="52" height="11" fill="#b9d0d4" stroke={S} strokeWidth="1" /><path d="M21 11V22M39 11V22" stroke={S} strokeWidth=".8" /></>}
    {v === 'parapet-with-louvers' && <><rect x="4" y="22" width="52" height="11" fill="#ede6da" stroke={S} strokeWidth=".6" />{lines(14, 4, 56).map((x) => <path key={x} d={`M${x} 10V22`} stroke={S} strokeWidth="1.2" />)}</>}
    {v === 'stepped-modern' && <><path d="M4 33V10H33V18H56V33Z" fill="#ede6da" stroke={S} strokeWidth=".6" /><path d="M3 9.5H34M33 17.5H57" stroke={S} strokeWidth="2.2" /></>}
  </Frame>
);

/** CSS backgrounds that read as the real material at swatch size. */
export const materialBackground = (m: AccentMaterial, color: string): React.CSSProperties => {
  switch (m) {
    case 'exposed-brick':
      return {
        background:
          'linear-gradient(#cbb9a6 1.5px, transparent 1.5px) 0 0/100% 7px, linear-gradient(90deg, #cbb9a6 1.5px, transparent 1.5px) 0 0/16px 14px, linear-gradient(90deg, #cbb9a6 1.5px, transparent 1.5px) 8px 7px/16px 14px, #a4573c',
      };
    case 'wood-slats':
      return { background: `repeating-linear-gradient(90deg, rgba(0,0,0,.6) 0 1.5px, transparent 1.5px 7px), ${color}` };
    case 'travertine':
      return { background: `linear-gradient(rgba(60,40,20,.3) 1px, transparent 1px) 0 0/100% 13px, repeating-linear-gradient(1deg, rgba(255,255,255,.22) 0 1px, transparent 1px 4px), ${color}` };
    case 'dark-stone':
      return { background: `repeating-linear-gradient(0deg, rgba(0,0,0,.55) 0 1px, transparent 1px 5px), linear-gradient(90deg, rgba(255,255,255,.14), transparent 30%, rgba(255,255,255,.1) 60%, transparent), ${color}` };
    case 'concrete-grooved':
      return { background: `repeating-linear-gradient(0deg, rgba(0,0,0,.45) 0 1.5px, transparent 1.5px 11px), ${color}` };
    default:
      return { background: color };
  }
};
