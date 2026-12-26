import React, { useEffect, useState } from 'react';

/** Shared form controls for the side panel. */

export const Field: React.FC<{ label: string; value?: string; children: React.ReactNode }> = ({ label, value, children }) => (
  <div className="field" role="group" aria-label={label}>
    <div className="field-head">
      <span>{label}</span>
      {value && <span className="field-value">{value}</span>}
    </div>
    {children}
  </div>
);

export const Swatches: React.FC<{
  label: string;
  value: string;
  options: Array<[hex: string, name: string]>;
  onChange: (hex: string) => void;
}> = ({ label, value, options, onChange }) => {
  const match = options.find(([hex]) => hex.toLowerCase() === value.toLowerCase());
  return (
    <Field label={label} value={match ? match[1] : value.toUpperCase()}>
      <div className="swatches">
        {options.map(([hex, name]) => (
          <button
            key={hex}
            type="button"
            className={`swatch ${match?.[0] === hex ? 'on' : ''}`}
            style={{ background: hex }}
            onClick={() => onChange(hex)}
            title={name}
            aria-label={name}
            aria-pressed={match?.[0] === hex}
          />
        ))}
        <label className={`swatch custom ${match ? '' : 'on'}`} title="Pick any colour" style={match ? undefined : { background: value }}>
          <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label}: pick any colour`} />
        </label>
      </div>
    </Field>
  );
};

export function Tiles<T extends string>({
  label,
  value,
  options,
  onChange,
  render,
  columns = 3,
}: {
  label: string;
  value: T;
  options: Array<[id: T, name: string]>;
  onChange: (id: T) => void;
  render: (id: T) => React.ReactNode;
  columns?: number;
}) {
  return (
    <Field label={label}>
      <div className="tiles" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {options.map(([id, name]) => (
          <button key={id} type="button" className={`tile ${id === value ? 'on' : ''}`} aria-pressed={id === value} onClick={() => onChange(id)}>
            {render(id)}
            <span>{name}</span>
          </button>
        ))}
      </div>
    </Field>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<[id: T, name: string]>;
  onChange: (id: T) => void;
}) {
  return (
    <Field label={label}>
      <select className="input" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </Field>
  );
}

export const Range: React.FC<{
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
}> = ({ label, value, display, min, max, step, onChange }) => (
  <Field label={label} value={display}>
    <input type="range" className="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
  </Field>
);

/** Number box that lets you clear and retype; the value is applied once it is a valid number. */
export const NumberField: React.FC<{
  label: string;
  value: number;
  display?: string;
  min: number;
  max: number;
  onChange: (n: number) => void;
}> = ({ label, value, display, min, max, onChange }) => {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText((t) => (parseFloat(t) === value ? t : String(Math.round(value * 1000) / 1000)));
  }, [value]);
  return (
    <Field label={label} value={display}>
      <input
        type="number"
        className="input"
        aria-label={`${label} in feet`}
        step={0.25}
        min={min}
        max={max}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseFloat(e.target.value);
          if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
        }}
        onBlur={() => setText(String(Math.round(value * 1000) / 1000))}
      />
    </Field>
  );
};

export const Toggle: React.FC<{ label: string; checked: boolean; onChange: (on: boolean) => void }> = ({ label, checked, onChange }) => (
  <label className="toggle">
    <span>{label}</span>
    <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
  </label>
);
