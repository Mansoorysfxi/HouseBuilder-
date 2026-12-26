import { RefObject, useEffect, useRef, useState } from 'react';

interface Options {
  /** Area shown when not zoomed in: x, y, width, height */
  base: [number, number, number, number];
  enabled: boolean;
  /** May one finger move the drawing? Not while it is used for editing. */
  pan: boolean;
  /** Two fingers are down: drop whatever the first one had started */
  onPinch?: () => void;
}

const MOST = 6;

/**
 * Pinch to zoom, drag to move and double tap to zoom in or out on an SVG drawing.
 * Works on the viewBox itself, so positions read off the drawing stay correct while zoomed.
 */
export function usePinchZoom(ref: RefObject<SVGSVGElement | null>, options: Options) {
  const opt = useRef(options);
  opt.current = options;
  const [zoomed, setZoomed] = useState(false);
  const reset = useRef(() => {});
  const { enabled } = options;
  const key = options.base.join(' ');

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const [x0, y0, w, h] = opt.current.base;
    // Middle of the view, and magnification
    const view = { x: x0 + w / 2, y: y0 + h / 2, k: 1 };
    const fingers = new Map<number, [number, number]>();
    let moved = false;
    let from: [number, number] = [0, 0];
    let tap = { t: 0, x: 0, y: 0 };

    const show = () => {
      view.k = Math.min(MOST, Math.max(1, view.k));
      // Zoomed out the drawing sits centred; further in, its edges can reach the middle of the screen
      const slack = (size: number) => (size / 2) * Math.min(1, (view.k - 1) * 2);
      view.x = Math.min(x0 + w / 2 + slack(w), Math.max(x0 + w / 2 - slack(w), view.x));
      view.y = Math.min(y0 + h / 2 + slack(h), Math.max(y0 + h / 2 - slack(h), view.y));
      el.setAttribute('viewBox', `${view.x - w / view.k / 2} ${view.y - h / view.k / 2} ${w / view.k} ${h / view.k}`);
      setZoomed(view.k > 1.02);
    };
    /** Drawing units per screen pixel */
    const unit = () => {
      const r = el.getBoundingClientRect();
      return 1 / (Math.min(r.width / w, r.height / h) * view.k);
    };
    const zoomAt = (cx: number, cy: number, k: number) => {
      const r = el.getBoundingClientRect();
      const [dx, dy] = [cx - r.left - r.width / 2, cy - r.top - r.height / 2];
      const [px, py] = [view.x + dx * unit(), view.y + dy * unit()];
      view.k = Math.min(MOST, Math.max(1, k));
      view.x = px - dx * unit();
      view.y = py - dy * unit();
    };

    const down = (e: PointerEvent) => {
      if (!fingers.size) {
        moved = false;
        from = [e.clientX, e.clientY];
      }
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size < 2) return;
      moved = true;
      e.stopPropagation();
      opt.current.onPinch?.();
    };
    const move = (e: PointerEvent) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      if (fingers.size === 1) {
        if (!opt.current.pan || view.k <= 1.02) return;
        if (!moved && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 7) return;
        moved = true;
        view.x -= (e.clientX - was[0]) * unit();
        view.y -= (e.clientY - was[1]) * unit();
      } else {
        const [a, b] = [...fingers.values()];
        const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        fingers.set(e.pointerId, [e.clientX, e.clientY]);
        const [c, d] = [...fingers.values()];
        const now = [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2];
        zoomAt(mid[0], mid[1], view.k * (Math.hypot(c[0] - d[0], c[1] - d[1]) / Math.max(1, gap)));
        view.x -= (now[0] - mid[0]) * unit();
        view.y -= (now[1] - mid[1]) * unit();
      }
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      show();
    };
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || fingers.size || moved || e.type === 'pointercancel' || !opt.current.pan) return;
      const again = performance.now() - tap.t < 320 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 30;
      tap = { t: again ? 0 : performance.now(), x: e.clientX, y: e.clientY };
      if (!again) return;
      if (view.k > 1.02) view.k = 1;
      else zoomAt(e.clientX, e.clientY, 2.6);
      show();
    };
    // A drag or pinch that ends on a room is not a tap on it
    const click = (e: MouseEvent) => moved && e.stopPropagation();

    el.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    el.addEventListener('click', click, true);
    reset.current = () => {
      view.k = 1;
      show();
    };
    show();
    return () => {
      el.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      el.removeEventListener('click', click, true);
      el.setAttribute('viewBox', key);
      setZoomed(false);
    };
  }, [ref, enabled, key]);

  return { zoomed, reset: () => reset.current() };
}
