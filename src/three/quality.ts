/**
 * How much of the picture this device can afford.
 *
 * `full` is for computers. Phones and tablets get `lite`: the same house and the same light, with
 * fewer lamps casting shadows, smaller maps and fewer pixels. `min` is the fallback for when even
 * that runs out of memory. Decided once per page load, because shaders are built around it.
 */
export type Tier = 'full' | 'lite' | 'min';

interface Quality {
  /** Lamps that light and cast shadows directly at any one time */
  lamps: number;
  /** Directions the sky is sampled from, laid out `skyCols` to a row in tiles of `skyTile` pixels */
  sky: number;
  skyCols: number;
  skyTile: number;
  /** Directions renewed with every refined frame */
  skyStep: number;
  sunMap: number;
  lampMap: number;
  /** Size of the generated textures relative to their recipe */
  texture: number;
  /** Most device pixels drawn per page pixel */
  pixels: number;
  /** Anti-aliasing samples per pixel */
  samples: number;
  /** Frames averaged once the camera rests */
  frames: number;
  /** Rays per probe and pass when solving the light in the rooms */
  rays: number;
  /** Size of the reflection in a mirror relative to the screen; 0 leaves mirrors plain */
  mirror: number;
  /** Longest side of a saved photo */
  photo: number;
  /** Share of the grass that is planted */
  grass: number;
  /** Draw fewer pixels while moving if frames take too long, and leave out lamps that hardly show */
  thrifty: boolean;
}

const LEVELS: Record<Tier, Quality> = {
  full: { lamps: 6, sky: 32, skyCols: 8, skyTile: 512, skyStep: 6, sunMap: 4096, lampMap: 512, texture: 1, pixels: 1.75, samples: 4, frames: 96, rays: 64, mirror: 0.8, photo: 4096, grass: 1, thrifty: false },
  lite: { lamps: 2, sky: 16, skyCols: 4, skyTile: 384, skyStep: 2, sunMap: 2048, lampMap: 256, texture: 0.5, pixels: 1.5, samples: 4, frames: 48, rays: 40, mirror: 0.5, photo: 2400, grass: 0.5, thrifty: true },
  min: { lamps: 1, sky: 12, skyCols: 4, skyTile: 256, skyStep: 1, sunMap: 1024, lampMap: 256, texture: 0.25, pixels: 1, samples: 0, frames: 24, rays: 32, mirror: 0, photo: 1600, grass: 0.2, thrifty: true },
};

const TIER = 'housebuilder:quality';
const TRIES = 'housebuilder:retries';
const BUSY = 'housebuilder:drawing';

const memo = {
  get: (k: string) => {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) sessionStorage.removeItem(k);
      else sessionStorage.setItem(k, v);
    } catch {
      // Private browsing; the page just cannot remember between reloads
    }
  },
};
const isTier = (t: string | null): t is Tier => !!t && t in LEVELS;
const below = (t: Tier): Tier => (t === 'full' ? 'lite' : 'min');

/** Room for shader settings: 224 on many phones, 1024 and up on computers */
function shaderRoom(): number {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 0;
    const n = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return n;
  } catch {
    return 0;
  }
}

function decide(): Tier {
  const asked = new URLSearchParams(location.search).get('quality');
  if (isTier(asked)) return asked;
  const was = memo.get(TIER);
  // The mark is cleared on a normal exit, so finding it means the browser killed the page while drawing
  const crashed = memo.get(BUSY) !== null;
  memo.set(BUSY, null);
  if (isTier(was)) {
    if (crashed) memo.set(TIER, below(was));
    return crashed ? below(was) : was;
  }
  const start: Tier = window.matchMedia('(pointer: coarse)').matches || shaderRoom() < 400 ? 'lite' : 'full';
  if (crashed && start !== 'full') {
    memo.set(TIER, 'min');
    return 'min';
  }
  return start;
}

export const TIER_NOW: Tier = decide();
export const QUALITY = LEVELS[TIER_NOW];

/** Mark that heavy work is under way, so that a page killed in the middle of it comes back lighter. */
export function drawing(on: boolean) {
  memo.set(BUSY, on ? '1' : null);
}
window.addEventListener('pagehide', () => drawing(false));

/**
 * The graphics gave up: load the page again, more modestly if that is likely to help.
 * False when there is nothing lighter left to try.
 */
export function recover(cause: 'lost' | 'shader'): boolean {
  drawing(false);
  // Only failures in quick succession count against the device
  const [count, at] = (memo.get(TRIES) ?? '0 0').split(' ').map(Number);
  const tries = Date.now() - at < 120_000 ? count : 0;
  if (tries >= 3 || (cause === 'shader' && TIER_NOW === 'min')) return false;
  memo.set(TRIES, `${tries + 1} ${Date.now()}`);
  // Browsers also drop graphics when a tab is put away or a driver restarts, which says nothing about this device
  const innocent = cause === 'lost' && (document.hidden || (TIER_NOW === 'full' && tries === 0));
  memo.set(TIER, innocent ? TIER_NOW : below(TIER_NOW));
  // Without storage the lighter setting would be forgotten and the page would reload for ever
  if (memo.get(TRIES) === null) return false;
  location.reload();
  return true;
}
