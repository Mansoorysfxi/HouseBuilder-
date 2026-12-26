import * as THREE from 'three';
import { QUALITY } from './quality';

/**
 * Procedural PBR textures, synthesised on the GPU.
 *
 * Every recipe is seamless and authored at a known real-world size (`tileFt`), and all
 * geometry carries UVs measured in feet, so a 9" brick is 9" wherever it is used.
 * Most recipes are neutral (near-white) and tinted by `material.color`, which is what
 * lets paint colours change instantly without regenerating anything.
 */

export type RecipeId =
  | 'plaster'
  | 'concrete'
  | 'brick'
  | 'travertine'
  | 'ledger'
  | 'slats'
  | 'grooved'
  | 'timber'
  | 'planks'
  | 'porcelain'
  | 'marble'
  | 'terrazzo'
  | 'smallTile'
  | 'roofTile'
  | 'paver'
  | 'street'
  | 'ground'
  | 'bark'
  | 'fabric'
  | 'granite'
  | 'brushed';

interface Recipe {
  /** Edge length of one seamless tile, in feet */
  tileFt: number;
  size: number;
  /** Peak-to-peak relief in feet, drives the normal map */
  relief: number;
  /** GLSL body: reads `uv` (0..1), writes `col` (linear), `h` (0..1), `rough` (0..1) */
  glsl: string;
}

const NOISE = /* glsl */ `
precision highp float;
varying vec2 vUv;

float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }

/* value noise that wraps every 'per' cells */
float vn(vec2 p, vec2 per){
  vec2 i = floor(p), f = fract(p);
  f = f*f*f*(f*(f*6.-15.)+10.);
  vec2 a = mod(i, per), b = mod(i + 1., per);
  return mix(mix(hash(a), hash(vec2(b.x,a.y)), f.x), mix(hash(vec2(a.x,b.y)), hash(b), f.x), f.y);
}
/* fbm over the whole tile: base frequency 'f' (integers keep it seamless) */
float fbm(vec2 uv, vec2 f, int oct, float seed){
  float s = 0., a = .5, t = 0.;
  for (int i = 0; i < 8; i++) {
    if (i >= oct) break;
    s += a * vn(uv * f + seed * 17., f); t += a; a *= .52; f *= 2.;
  }
  return s / t;
}
/* seamless worley: x = F1, y = F2, z = cell id */
vec3 worley(vec2 p, vec2 per){
  vec2 i = floor(p), f = fract(p); float d1 = 9., d2 = 9., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); vec2 c = mod(i + g, per); vec2 o = hash2(c + 7.);
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; id = hash(c + 3.1); } else if (d < d2) d2 = d;
  }
  return vec3(d1, d2, id);
}
vec3 S(float r, float g, float b){ return pow(vec3(r, g, b) / 255., vec3(2.2)); }
/* rounded-rect mask in feet: 1 inside, 0 in the joint */
float tileMask(vec2 f, vec2 cell, float joint, float soft){
  vec2 d = min(f, 1. - f) * cell;
  return smoothstep(joint * .5, joint * .5 + soft, min(d.x, d.y));
}
`;

const RECIPES: Record<RecipeId, Recipe> = {
  // Painted sand-cement plaster: almost flat, with roller stipple and faint trowel mottling
  plaster: {
    tileFt: 8,
    size: 1024,
    relief: 0.006,
    glsl: `
      float broad = fbm(uv, vec2(3.), 5, 1.);
      float trowel = fbm(uv, vec2(6., 11.), 4, 2.);
      float grain = fbm(uv, vec2(180.), 2, 3.);
      col = vec3(.93 + .09 * (broad - .5) + .035 * (grain - .5));
      col *= mix(vec3(1.), vec3(1.0, .992, .975), smoothstep(.45, .8, broad));
      h = .42 * grain + .5 * trowel;
      rough = .86 + .1 * (grain - .5);`,
  },
  // Shuttered RCC / cement render
  concrete: {
    tileFt: 8,
    size: 1024,
    relief: 0.012,
    glsl: `
      float broad = fbm(uv, vec2(2., 3.), 6, 4.);
      float fine = fbm(uv, vec2(90.), 3, 5.);
      vec3 w = worley(uv * 70., vec2(70.));
      float pore = smoothstep(.16, .05, w.x) * step(.72, w.z);
      col = vec3(.80 + .42 * (broad - .5) + .12 * (fine - .5)) * (1. - .35 * pore);
      col *= mix(vec3(1.), vec3(1.03, .99, .93), broad);
      h = .55 + .3 * (fine - .5) + .5 * (broad - .5) - .6 * pore;
      rough = .84 + .12 * (fine - .5);`,
  },
  // Local kiln brick, 9" x 3" courses, running bond, colours sampled by eye from the site photo
  brick: {
    tileFt: 6,
    size: 2048,
    relief: 0.03,
    glsl: `
      vec2 n = vec2(8., 24.);
      vec2 p = uv * n; float row = floor(p.y);
      p.x += .5 * mod(row, 2.) + .06 * (hash(vec2(row, 9.)) - .5);
      vec2 id = vec2(mod(floor(p.x), n.x), row); vec2 f = fract(p);
      vec2 cell = uTile / n;
      float wob = (fbm(uv, vec2(60.), 3, 6.) - .5) * .02;
      vec2 dd = min(f, 1. - f) * cell + wob;
      float m = smoothstep(.014, .03, min(dd.x, dd.y));
      float r1 = hash(id + 1.), r2 = hash(id + 5.3), r3 = hash(id + 8.7);
      vec3 b = mix(S(176., 96., 62.), S(146., 66., 46.), r1);
      b = mix(b, S(196., 128., 84.), step(.84, r2) * .8);
      b = mix(b, S(98., 54., 46.), step(.88, r3) * .75);
      float g = fbm(uv, vec2(48.), 5, 7.), s = fbm(uv, vec2(200.), 2, 8.);
      b *= .72 + .5 * g + .16 * (s - .5);
      vec3 mort = S(176., 166., 150.) * (.8 + .4 * fbm(uv, vec2(40.), 4, 9.));
      col = mix(mort, b, m);
      h = mix(.12 + .1 * s, .62 + .22 * r2 + .3 * (g - .5) + .12 * (s - .5), m);
      rough = mix(.95, .84, m);`,
  },
  // Honed travertine cladding, 24" x 12" slabs in running bond with 1/8" joints
  travertine: {
    tileFt: 8,
    size: 2048,
    relief: 0.01,
    glsl: `
      vec2 n = vec2(4., 8.);
      vec2 p = uv * n; float row = floor(p.y);
      p.x += .5 * mod(row, 2.);
      vec2 id = vec2(mod(floor(p.x), n.x), row); vec2 f = fract(p);
      float m = tileMask(f, uTile / n, .012, .006);
      float r1 = hash(id + 2.), r2 = hash(id + 6.);
      vec2 q = uv + vec2(r1, r2);
      float warp = fbm(q, vec2(5., 7.), 4, 10.) * .05;
      float vein = fbm(q + vec2(0., warp), vec2(4., 56.), 5, 11.);
      float cloud = fbm(q, vec2(5., 9.), 4, 12.);
      float pit = smoothstep(.70, .80, fbm(q + vec2(0., warp), vec2(26., 150.), 3, 13.)) * smoothstep(.4, .7, vein);
      col = vec3(.90) * (.86 + .28 * (vein - .5) + .20 * (cloud - .5) + .15 * (r1 - .5));
      col *= mix(vec3(1.02, .985, .94), vec3(1.), vein);
      col *= 1. - .34 * pit;
      col = mix(col * .42, col, m);
      h = mix(0., .8 + .1 * r2 - .5 * pit, m);
      rough = mix(.92, .52 + .22 * vein + .3 * pit, m);`,
  },
  // Split-face ledger stone in thin random strips
  ledger: {
    tileFt: 6,
    size: 2048,
    relief: 0.075,
    glsl: `
      float rows = 30.; float y = uv.y * rows; float row = floor(y);
      float cnt = 3. + floor(hash(vec2(row, 1.)) * 3.);
      float x = uv.x * cnt + hash(vec2(row, 2.));
      float cx = mod(floor(x), cnt); vec2 f = vec2(fract(x), fract(y));
      vec2 id = vec2(cx, row);
      float m = tileMask(f, uTile / vec2(cnt, rows), .014, .02);
      float r1 = hash(id + 3.), r2 = hash(id + 7.);
      float rock = fbm(uv + r1, vec2(22., 40.), 5, 14.);
      float fine = fbm(uv, vec2(160.), 3, 15.);
      col = vec3(.86) * (.62 + .5 * r1 + .5 * (rock - .5) + .18 * (fine - .5));
      col *= mix(vec3(1.), vec3(1.12, .98, .84), step(.7, r2) * .6);
      col = mix(col * .22, col, m);
      h = mix(0., .35 + .45 * r2 + .5 * (rock - .5) + .12 * fine, m);
      rough = .82 + .12 * (fine - .5);`,
  },
  // Vertical hardwood battens, 3" centres
  slats: {
    tileFt: 4,
    size: 1024,
    relief: 0.05,
    glsl: `
      float n = 16.; float x = uv.x * n; float id = floor(x), f = fract(x);
      float m = smoothstep(.07, .11, f) * smoothstep(.93, .89, f);
      float r1 = hash(vec2(id, 4.));
      float g = fbm(vec2(uv.x, uv.y + r1), vec2(96., 3.), 5, 16.);
      float ring = fbm(vec2(uv.x, uv.y + r1), vec2(40., 2.), 3, 17.);
      col = vec3(.9) * (.70 + .38 * (r1 - .5) + .75 * (g - .5) + .3 * (ring - .5) + .1);
      col = mix(vec3(.015), col, m);
      h = mix(0., .9 + .1 * (g - .5), m);
      rough = mix(.95, .52 + .25 * (g - .5), m);`,
  },
  // Board-marked concrete with 12" recessed grooves
  grooved: {
    tileFt: 8,
    size: 1024,
    relief: 0.04,
    glsl: `
      float y = fract(uv.y * 8.); float d = min(y, 1. - y);
      float m = smoothstep(.018, .034, d);
      float broad = fbm(uv, vec2(3.), 6, 18.), fine = fbm(uv, vec2(110.), 3, 19.);
      col = vec3(.84 + .34 * (broad - .5) + .1 * (fine - .5)) * mix(.45, 1., m);
      h = mix(0., .85 + .16 * (fine - .5), m);
      rough = .82;`,
  },
  // Solid veneer / joinery: grain runs along V
  timber: {
    tileFt: 6,
    size: 1024,
    relief: 0.003,
    glsl: `
      float w = fbm(uv, vec2(3., 1.), 4, 20.);
      float g = fbm(vec2(uv.x + w * .05, uv.y), vec2(70., 2.), 6, 21.);
      float cath = sin((uv.x * 26. + w * 13.) * 6.2831853) * .5 + .5;
      float pore = smoothstep(.62, .78, fbm(vec2(uv.x + w * .05, uv.y), vec2(220., 7.), 3, 22.));
      col = vec3(.86) * (.80 + .85 * (g - .5) + .16 * (cath - .5));
      col *= 1. - .22 * pore;
      col *= mix(vec3(1.05, .97, .88), vec3(1.), g);
      h = .7 - .5 * pore + .2 * g;
      rough = .44 + .22 * (g - .5) + .12 * pore;`,
  },
  planks: {
    tileFt: 8,
    size: 1024,
    relief: 0.006,
    glsl: `
      vec2 n = vec2(2., 16.); vec2 p = uv * n; float row = floor(p.y);
      p.x += hash(vec2(row, 5.)); vec2 id = vec2(mod(floor(p.x), n.x), row); vec2 f = fract(p);
      float m = tileMask(f, uTile / n, .008, .008);
      float r1 = hash(id + 1.), r2 = hash(id + 4.);
      vec2 q = uv + vec2(r1, r2);
      float w = fbm(q, vec2(2., 6.), 4, 23.);
      float g = fbm(vec2(q.x, q.y + w * .03), vec2(4., 130.), 5, 24.);
      col = vec3(.9) * (.78 + .34 * (r1 - .5) + .55 * (g - .5) + .16 * (w - .5));
      col = mix(col * .3, col, m);
      h = mix(0., .9 + .1 * (g - .5), m);
      rough = mix(.9, .40 + .16 * (g - .5), m);`,
  },
  // 24" rectified porcelain
  porcelain: {
    tileFt: 8,
    size: 1024,
    relief: 0.004,
    glsl: `
      vec2 n = vec2(4.); vec2 id = floor(uv * n); vec2 f = fract(uv * n);
      float m = tileMask(f, uTile / n, .012, .008);
      float r1 = hash(id + 1.);
      float c = fbm(uv + r1, vec2(5.), 6, 25.);
      col = vec3(.93) * (.93 + .15 * (c - .5) + .04 * (r1 - .5));
      col = mix(col * .62, col, m);
      h = m; rough = mix(.85, .26 + .1 * (c - .5), m);`,
  },
  marble: {
    tileFt: 8,
    size: 1024,
    relief: 0.002,
    glsl: `
      vec2 n = vec2(4.); vec2 id = floor(uv * n); vec2 f = fract(uv * n);
      float m = tileMask(f, uTile / n, .006, .006);
      vec2 q = uv + hash2(id + 2.);
      vec2 wp = vec2(fbm(q, vec2(4.), 5, 26.), fbm(q, vec2(4.), 5, 27.)) - .5;
      float v = abs(fbm(q + wp * .30, vec2(4., 5.), 5, 28.) - .5);
      float v2 = abs(fbm(q + wp * .22, vec2(9., 8.), 5, 29.) - .5);
      float cloud = fbm(q, vec2(3.), 5, 30.);
      col = vec3(.93, .93, .92) * (.96 + .1 * (cloud - .5));
      col = mix(col, vec3(.38, .39, .41), .55 * smoothstep(.05, .0, v) + .22 * smoothstep(.035, .0, v2));
      col = mix(col * .7, col, m);
      h = m; rough = mix(.7, .15, m);`,
  },
  terrazzo: {
    tileFt: 4,
    size: 1024,
    relief: 0.001,
    glsl: `
      vec3 a = worley(uv * 44., vec2(44.)), b = worley(uv * 110., vec2(110.));
      col = vec3(.82, .80, .76);
      float ma = smoothstep(.02, .10, a.y - a.x) * step(.45, a.z);
      vec3 ca = mix(vec3(.62, .55, .46), mix(vec3(.30, .29, .28), vec3(.93), step(.75, a.z)), step(.6, a.z));
      col = mix(col, ca, ma * .85);
      col = mix(col, vec3(.45), smoothstep(.03, .12, b.y - b.x) * step(.82, b.z) * .6);
      h = .5; rough = .24;`,
  },
  smallTile: {
    tileFt: 4,
    size: 1024,
    relief: 0.006,
    glsl: `
      vec2 n = vec2(4.); vec2 id = floor(uv * n); vec2 f = fract(uv * n);
      float m = tileMask(f, uTile / n, .016, .01);
      float c = fbm(uv + hash(id), vec2(9.), 5, 31.), g = fbm(uv, vec2(150.), 2, 32.);
      col = vec3(.88) * (.92 + .2 * (c - .5) + .08 * (g - .5));
      col = mix(vec3(.55), col, m);
      h = mix(0., .85 + .15 * g, m); rough = mix(.9, .5, m);`,
  },
  // Heat-reflective cement roof tiles, 12"
  roofTile: {
    tileFt: 8,
    size: 1024,
    relief: 0.016,
    glsl: `
      vec2 n = vec2(8.); vec2 id = floor(uv * n); vec2 f = fract(uv * n);
      float m = tileMask(f, uTile / n, .03, .02);
      float r1 = hash(id + 5.);
      float c = fbm(uv, vec2(4.), 6, 33.), g = fbm(uv, vec2(120.), 3, 34.);
      col = vec3(.86) * (.82 + .16 * (r1 - .5) + .5 * (c - .5) + .14 * (g - .5));
      col = mix(vec3(.42, .40, .37), col, m);
      h = mix(0., .8 + .1 * r1 + .14 * g, m); rough = .88;`,
  },
  // 8" x 4" concrete "tuff" pavers in herringbone-like running bond
  paver: {
    tileFt: 4,
    size: 1024,
    relief: 0.022,
    glsl: `
      vec2 n = vec2(6., 12.); vec2 p = uv * n; float row = floor(p.y);
      p.x += .5 * mod(row, 2.); vec2 id = vec2(mod(floor(p.x), n.x), row); vec2 f = fract(p);
      float m = tileMask(f, uTile / n, .014, .022);
      float r1 = hash(id + 1.), r2 = hash(id + 9.);
      float g = fbm(uv, vec2(110.), 3, 35.), c = fbm(uv, vec2(5.), 5, 36.);
      col = vec3(.80) * (.76 + .30 * (r1 - .5) + .34 * (c - .5) + .28 * (g - .5));
      col *= mix(vec3(1.), vec3(1.10, .96, .86), step(.72, r2) * .6);
      col = mix(vec3(.17, .155, .135), col, m);
      h = mix(0., .72 + .2 * r2 + .22 * (g - .5), m); rough = .88 + .1 * (g - .5);`,
  },
  // Broom-finished concrete street, dusted like the one in the site photo
  street: {
    tileFt: 24,
    size: 2048,
    relief: 0.02,
    glsl: `
      float broad = fbm(uv, vec2(3., 2.), 7, 37.);
      float dust = smoothstep(.42, .72, fbm(uv, vec2(2., 5.), 6, 38.));
      float broom = fbm(uv, vec2(420., 5.), 2, 39.);
      float g = fbm(uv, vec2(300.), 2, 40.);
      vec2 j = abs(fract(uv * vec2(2., 1.) + .5) - .5) * vec2(12., 24.);
      float joint = smoothstep(.05, .02, min(j.x, j.y));
      vec2 cw = vec2(fbm(uv, vec2(6.), 5, 41.), fbm(uv, vec2(6.), 5, 42.)) - .5;
      vec3 w = worley(uv * 5. + cw * 1.1, vec2(5.));
      float crack = smoothstep(.007, .0, w.y - w.x) * step(.74, w.z) * smoothstep(.46, .62, broad);
      col = vec3(.255, .25, .24) * (.72 + .62 * broad + .20 * (broom - .5) + .3 * (g - .5));
      col = mix(col, vec3(.40, .335, .255) * (.75 + .5 * g), dust * .52);
      col *= 1. - .62 * max(joint, crack * .45);
      h = .6 + .28 * (broom - .5) + .3 * (g - .5) - .6 * max(joint, crack);
      rough = .90;`,
  },
  // Dry soil with patchy grass
  ground: {
    tileFt: 24,
    size: 2048,
    relief: 0.12,
    glsl: `
      float a = fbm(uv, vec2(4.), 7, 43.), b = fbm(uv, vec2(90.), 4, 44.), c = fbm(uv, vec2(9.), 6, 45.);
      float blades = fbm(uv, vec2(260., 150.), 3, 46.);
      float grass = smoothstep(.36, .66, a + .5 * (b - .5)) * .85;
      vec3 soil = mix(vec3(.235, .165, .105), vec3(.36, .275, .185), c) * (.7 + .6 * b);
      vec3 gr = mix(vec3(.105, .115, .040), vec3(.235, .205, .095), c) * (.45 + 1.1 * blades);
      col = mix(soil, gr, grass);
      h = mix(.35 + .35 * b, .3 + .7 * blades, grass); rough = .96;`,
  },
  bark: {
    tileFt: 3,
    size: 512,
    relief: 0.09,
    glsl: `
      float w = fbm(uv, vec2(5., 3.), 4, 47.);
      float r = abs(fbm(vec2(uv.x + w * .09, uv.y), vec2(18., 4.), 5, 48.) - .5) * 2.;
      float g = fbm(uv, vec2(60.), 3, 49.);
      col = mix(vec3(.10, .075, .055), vec3(.34, .27, .205), smoothstep(.03, .45, r)) * (.75 + .5 * g);
      h = smoothstep(0., .5, r) + .2 * g; rough = .94;`,
  },
  fabric: {
    tileFt: 1,
    size: 512,
    relief: 0.004,
    glsl: `
      vec2 p = uv * 48.; float a = sin(p.x * 6.2831853) * .5 + .5, b = sin(p.y * 6.2831853) * .5 + .5;
      float chk = mod(floor(p.x) + floor(p.y), 2.);
      float t = mix(a, b, chk); float n = fbm(uv, vec2(24.), 4, 50.);
      col = vec3(.88) * (.80 + .16 * t + .22 * (n - .5)); h = t; rough = .95;`,
  },
  granite: {
    tileFt: 3,
    size: 512,
    relief: 0.0005,
    glsl: `
      vec3 a = worley(uv * 90., vec2(90.)); float n = fbm(uv, vec2(70.), 4, 51.);
      col = vec3(.030) + .10 * step(.80, a.z) * smoothstep(.45, .1, a.x) + .05 * smoothstep(.55, .75, n);
      h = .5; rough = .16;`,
  },
  // Powder-coated steel: micro orange-peel, slight smudging
  brushed: {
    tileFt: 3,
    size: 512,
    relief: 0.0012,
    glsl: `
      float a = fbm(uv, vec2(120.), 3, 52.), s = fbm(uv, vec2(4.), 5, 53.);
      col = vec3(.95 + .07 * (s - .5)); h = a; rough = .40 + .20 * (s - .5) + .06 * (a - .5);`,
  },
};

export interface PBRMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

/** Lazily synthesises recipes and keeps them for the life of the renderer. */
export class TextureLab {
  private cache = new Map<RecipeId, PBRMaps>();
  private targets: THREE.WebGLRenderTarget[] = [];
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private anisotropy: number;

  private shaders = new Map<RecipeId, THREE.ShaderMaterial>();
  private relief = new THREE.ShaderMaterial({
    uniforms: { uHeight: { value: null }, uPx: { value: new THREE.Vector2() }, uSlope: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `varying vec2 vUv; uniform sampler2D uHeight; uniform vec2 uPx; uniform float uSlope;
      void main(){
        float l = texture2D(uHeight, vUv - vec2(uPx.x, 0.)).r, r = texture2D(uHeight, vUv + vec2(uPx.x, 0.)).r;
        float d = texture2D(uHeight, vUv - vec2(0., uPx.y)).r, u = texture2D(uHeight, vUv + vec2(0., uPx.y)).r;
        gl_FragColor = vec4(normalize(vec3((l - r) * uSlope, (d - u) * uSlope, 1.)) * .5 + .5, 1.);
      }`,
    depthTest: false,
    depthWrite: false,
  });

  constructor(private renderer: THREE.WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.anisotropy = Math.min(12, renderer.capabilities.getMaxAnisotropy());
  }

  /** Compile every recipe in parallel in the background; without this the first `get` calls stall the page. */
  async warm() {
    const all = new THREE.Scene();
    for (const id of Object.keys(RECIPES) as RecipeId[]) all.add(new THREE.Mesh(this.quad.geometry, this.shader(id)));
    all.add(new THREE.Mesh(this.quad.geometry, this.relief));
    const rt = new THREE.WebGLRenderTarget(1, 1);
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(rt);
    const done = this.renderer.compileAsync(all, this.camera);
    this.renderer.setRenderTarget(prev);
    rt.dispose();
    await done;
  }

  private shader(id: RecipeId) {
    let m = this.shaders.get(id);
    if (!m) {
      const r = RECIPES[id];
      m = new THREE.ShaderMaterial({
        uniforms: { uOut: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: `${NOISE}
          uniform int uOut;
          const vec2 uTile = vec2(${r.tileFt.toFixed(1)});
          void surf(vec2 uv, out vec3 col, out float h, out float rough){ col = vec3(1.); h = .5; rough = .8; ${r.glsl} }
          void main(){
            vec3 c; float h, r; surf(vUv, c, h, r);
            gl_FragColor = uOut == 0 ? vec4(h, 0., 0., 1.) : uOut == 1 ? vec4(clamp(c, 0., 1.), 1.) : vec4(1., clamp(r, .04, 1.), 0., 1.);
          }`,
        depthTest: false,
        depthWrite: false,
      });
      this.shaders.set(id, m);
    }
    return m;
  }

  get(id: RecipeId): PBRMaps {
    const hit = this.cache.get(id);
    if (hit) return hit;
    const r = { ...RECIPES[id], size: RECIPES[id].size * QUALITY.texture };
    const shader = this.shader(id);

    const target = (size: number, srgb: boolean, type: THREE.TextureDataType, mip: boolean) => {
      const t = new THREE.WebGLRenderTarget(size, size, {
        type,
        colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace,
        generateMipmaps: mip,
        minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
        depthBuffer: false,
      });
      t.texture.anisotropy = mip ? this.anisotropy : 1;
      t.texture.repeat.set(1 / r.tileFt, 1 / r.tileFt);
      t.texture.name = id;
      return t;
    };

    const draw = (mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget, out = 0) => {
      if (mat.uniforms.uOut) mat.uniforms.uOut.value = out;
      this.quad.material = mat;
      this.renderer.setRenderTarget(to);
      this.renderer.render(this.scene, this.camera);
    };

    const prev = this.renderer.getRenderTarget();
    const prevAuto = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;

    const height = target(r.size, false, THREE.HalfFloatType, false);
    draw(shader, height, 0);
    const albedo = target(r.size, true, THREE.UnsignedByteType, true);
    draw(shader, albedo, 1);
    const rough = target(r.size / 2, false, THREE.UnsignedByteType, true);
    draw(shader, rough, 2);

    const normal = target(r.size, false, THREE.UnsignedByteType, true);
    const u = this.relief.uniforms;
    u.uHeight.value = height.texture;
    u.uPx.value.set(1 / r.size, 1 / r.size);
    u.uSlope.value = (r.relief * r.size) / (2 * r.tileFt);
    draw(this.relief, normal);

    height.dispose();
    this.renderer.setRenderTarget(prev);
    this.renderer.shadowMap.autoUpdate = prevAuto;
    this.targets.push(albedo, normal, rough);

    const maps = { map: albedo.texture, normalMap: normal.texture, roughnessMap: rough.texture };
    this.cache.set(id, maps);
    return maps;
  }

  /** Copy a generated texture into a canvas so exporters can embed it as an image. */
  toCanvasTexture(tex: THREE.Texture, maxSize = 1024): THREE.CanvasTexture | null {
    const rt = this.targets.find((t) => t.texture === tex);
    if (!rt) return null;
    const full = document.createElement('canvas');
    full.width = rt.width;
    full.height = rt.height;
    const px = new Uint8Array(rt.width * rt.height * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, px);
    const ctx = full.getContext('2d')!;
    const img = ctx.createImageData(rt.width, rt.height);
    const row = rt.width * 4;
    // GL rows run bottom-up, canvas rows top-down
    for (let y = 0; y < rt.height; y++) {
      img.data.set(px.subarray(y * row, (y + 1) * row), (rt.height - 1 - y) * row);
    }
    ctx.putImageData(img, 0, 0);

    let canvas = full;
    if (rt.width > maxSize) {
      canvas = document.createElement('canvas');
      canvas.width = canvas.height = maxSize;
      canvas.getContext('2d')!.drawImage(full, 0, 0, maxSize, maxSize);
    }
    const out = new THREE.CanvasTexture(canvas);
    out.colorSpace = tex.colorSpace;
    out.wrapS = out.wrapT = THREE.RepeatWrapping;
    out.repeat.copy(tex.repeat);
    out.name = tex.name;
    return out;
  }

  dispose() {
    this.targets.forEach((t) => t.dispose());
    this.targets = [];
    this.cache.clear();
    this.shaders.forEach((m) => m.dispose());
    this.relief.dispose();
    this.quad.geometry.dispose();
  }
}
