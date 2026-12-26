import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { HouseDesign } from './types/house';
import { createDefaultHouseDesign, migrateHouseDesign } from './data/defaultHouse';
import { PUBLISHED, publicFile } from './utils/published';

const STORAGE_KEY = 'housebuilder_design_v1';
const LIMIT = 60;
/** Repeated edits of the same control within this time become one undo step */
const MERGE_MS = 900;

interface History {
  past: HouseDesign[];
  present: HouseDesign;
  future: HouseDesign[];
  /** State before a drag, stored as an undo step once the drag changes something */
  before: HouseDesign | null;
  lastKey: string | null;
  lastAt: number;
}

type Action =
  | { type: 'edit'; update: (d: HouseDesign) => HouseDesign; record: boolean; key: string | null; at: number }
  | { type: 'load'; design: HouseDesign }
  | { type: 'hold' }
  | { type: 'undo' }
  | { type: 'redo' };

function reduce(s: History, a: Action): History {
  const push = (d: HouseDesign) => [...s.past.slice(1 - LIMIT), d];
  switch (a.type) {
    case 'edit': {
      const next = a.update(s.present);
      if (next === s.present) return s;
      const present = { ...next, meta: { ...next.meta, updatedAt: new Date(a.at).toISOString() } };
      if (!a.record) {
        // Mid-drag: the first real movement stores the position it started from
        return s.before ? { ...s, present, past: push(s.before), future: [], before: null, lastKey: null } : { ...s, present };
      }
      const merge = a.key !== null && a.key === s.lastKey && a.at - s.lastAt < MERGE_MS;
      return { past: merge ? s.past : push(s.present), present, future: [], before: null, lastKey: a.key, lastAt: a.at };
    }
    case 'load':
      return { past: [], present: a.design, future: [], before: null, lastKey: null, lastAt: 0 };
    case 'hold':
      return { ...s, before: s.present };
    case 'undo':
      if (!s.past.length) return s;
      return { ...s, past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future], before: null, lastKey: null };
    case 'redo':
      if (!s.future.length) return s;
      return { ...s, past: push(s.present), present: s.future[0], future: s.future.slice(1), before: null, lastKey: null };
  }
}

const usable = (d: unknown): d is HouseDesign => {
  const h = d as HouseDesign | null;
  return !!h?.floors?.ground && !!h.facade;
};

function fromBrowser(): HouseDesign | null {
  try {
    // Carry over a design kept under an earlier name
    const old = Object.keys(localStorage).find((k) => k !== STORAGE_KEY && /^housebuilder_\w+_v1$/.test(k));
    if (old) {
      if (!localStorage.getItem(STORAGE_KEY)) localStorage.setItem(STORAGE_KEY, JSON.stringify(migrateHouseDesign(JSON.parse(localStorage.getItem(old)!))));
      localStorage.removeItem(old);
    }
    const d = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return usable(d) && d.schemaVersion === '1.0.0' ? migrateHouseDesign(d) : null;
  } catch {
    return null;
  }
}

async function fromProject(): Promise<HouseDesign | null> {
  try {
    const from = PUBLISHED ? publicFile('/saved-design.json') : '/api/saved-design';
    const res = await fetch(from, { cache: 'no-cache', signal: AbortSignal.timeout(PUBLISHED ? 10000 : 4000) });
    const d = res.ok ? await res.json() : null;
    return usable(d) ? migrateHouseDesign(d) : null;
  } catch {
    // Not reachable; the browser copy is used instead
    return null;
  }
}

export type SaveState = 'saving' | 'saved' | 'browser';

/** The design with undo history, kept in sync with this browser and saved-design.json. */
export function useDesignStore() {
  const [state, dispatch] = useReducer(reduce, null, () => ({
    past: [],
    present: fromBrowser() ?? createDefaultHouseDesign(),
    future: [],
    before: null,
    lastKey: null,
    lastAt: 0,
  }));
  /** Nothing is written until the saved copy has been read, or a blank start could overwrite it */
  const [ready, setReady] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const onDisk = useRef<HouseDesign | null>(null);
  const design = state.present;

  useEffect(() => {
    let live = true;
    fromProject().then((disk) => {
      if (!live) return;
      const local = fromBrowser();
      if (disk) {
        const localIsNewer = local && Date.parse(local.meta.updatedAt) > Date.parse(disk.meta.updatedAt);
        if (!localIsNewer) {
          onDisk.current = disk;
          dispatch({ type: 'load', design: disk });
        }
      }
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  const save = useCallback(async (d: HouseDesign): Promise<boolean> => {
    // Visitors keep their changes in their own browser
    if (PUBLISHED) {
      setSaveState('browser');
      return false;
    }
    setSaveState('saving');
    try {
      const res = await fetch('/api/saved-design', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(d),
      });
      if (!res.ok) throw new Error(String(res.status));
      onDisk.current = d;
      setSaveState('saved');
      return true;
    } catch {
      setSaveState('browser');
      return false;
    }
  }, []);

  useEffect(() => {
    if (!ready || design === onDisk.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(design));
    } catch {
      // Storage full or blocked; the project file still gets written
    }
    setSaveState('saving');
    const t = window.setTimeout(() => save(design), 700);
    return () => window.clearTimeout(t);
  }, [design, ready, save]);

  const edit = useCallback((update: (d: HouseDesign) => HouseDesign, opts: { record?: boolean; key?: string } = {}) => {
    dispatch({ type: 'edit', update, record: opts.record ?? true, key: opts.key ?? null, at: Date.now() });
  }, []);

  return {
    design,
    ready,
    saveState,
    edit,
    /** Call when a drag starts, so the whole drag is one undo step */
    hold: useCallback(() => dispatch({ type: 'hold' }), []),
    undo: useCallback(() => dispatch({ type: 'undo' }), []),
    redo: useCallback(() => dispatch({ type: 'redo' }), []),
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    saveNow: useCallback(() => save(design), [save, design]),
  };
}
