import { useSyncExternalStore } from 'react';

/** Phones held upright, and phones on their side */
const query = window.matchMedia('(max-width: 700px), (max-height: 500px) and (pointer: coarse)');
const watch = (fn: () => void) => {
  query.addEventListener('change', fn);
  return () => query.removeEventListener('change', fn);
};

/** True on screens that get the phone layout; follows the screen when it is turned. */
export const usePhone = () => useSyncExternalStore(watch, () => query.matches);
