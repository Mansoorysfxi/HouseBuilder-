import * as THREE from 'three';
import { QUALITY } from './quality';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0., 1. ); }';

/** scene (HDR, MSAA) -> running average -> bloom -> grade and tone map */
export class Pipeline {
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private hdr: THREE.WebGLRenderTarget;
  private accum: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private mips: THREE.WebGLRenderTarget[] = [];
  private w = 1;
  private h = 1;

  private mix = new THREE.ShaderMaterial({
    uniforms: { tPrev: { value: null }, tCur: { value: null }, uW: { value: 1 } },
    vertexShader: VERT,
    // Clamping keeps a single sparkling sample from leaving a permanent bright dot
    fragmentShader: `varying vec2 vUv; uniform sampler2D tPrev, tCur; uniform float uW;
      void main(){ vec4 c = min( texture2D( tCur, vUv ), vec4( 24. ) );
        gl_FragColor = uW >= 1. ? c : mix( texture2D( tPrev, vUv ), c, uW ); }`,
    depthTest: false,
    depthWrite: false,
  });
  private down = new THREE.ShaderMaterial({
    uniforms: { t: { value: null }, uPx: { value: new THREE.Vector2() } },
    vertexShader: VERT,
    fragmentShader: `varying vec2 vUv; uniform sampler2D t; uniform vec2 uPx;
      void main(){ vec3 s = texture2D( t, vUv ).rgb * 4.;
        s += texture2D( t, vUv + uPx * vec2( 1., 1. ) ).rgb + texture2D( t, vUv + uPx * vec2( -1., 1. ) ).rgb;
        s += texture2D( t, vUv + uPx * vec2( 1., -1. ) ).rgb + texture2D( t, vUv - uPx ).rgb;
        gl_FragColor = vec4( s / 8., 1. ); }`,
    depthTest: false,
    depthWrite: false,
  });
  private up = new THREE.ShaderMaterial({
    uniforms: { t: { value: null }, uPx: { value: new THREE.Vector2() } },
    vertexShader: VERT,
    fragmentShader: `varying vec2 vUv; uniform sampler2D t; uniform vec2 uPx;
      void main(){ vec3 s = vec3( 0. );
        s += ( texture2D( t, vUv + uPx * vec2( -2., 0. ) ).rgb + texture2D( t, vUv + uPx * vec2( 2., 0. ) ).rgb );
        s += ( texture2D( t, vUv + uPx * vec2( 0., -2. ) ).rgb + texture2D( t, vUv + uPx * vec2( 0., 2. ) ).rgb );
        s += 2. * ( texture2D( t, vUv + uPx ).rgb + texture2D( t, vUv - uPx ).rgb );
        s += 2. * ( texture2D( t, vUv + uPx * vec2( 1., -1. ) ).rgb + texture2D( t, vUv + uPx * vec2( -1., 1. ) ).rgb );
        gl_FragColor = vec4( s / 12., 1. ); }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  private out = new THREE.ShaderMaterial({
    uniforms: {
      t: { value: null },
      tBloom: { value: null },
      uBloom: { value: 0.04 },
      uAspect: { value: 1 },
      uBalance: { value: new THREE.Vector3(1, 1, 1) },
      toneMappingExposure: { value: 1 },
    },
    vertexShader: VERT,
    fragmentShader: `varying vec2 vUv; uniform sampler2D t, tBloom; uniform float uBloom, uAspect; uniform vec3 uBalance;
      #include <common>
      #include <tonemapping_pars_fragment>
      float n( vec2 p ){ vec3 q = fract( vec3( p.xyx ) * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
      void main(){
        vec3 c = mix( texture2D( t, vUv ).rgb, texture2D( tBloom, vUv ).rgb / 5., uBloom ) * uBalance;
        vec2 v = ( vUv - .5 ) * vec2( min( uAspect, 1.6 ), 1. );
        c *= 1. - .26 * smoothstep( .35, 1.15, length( v ) * 1.25 );
        // The neutral curve keeps paint true to its swatch; only highlights are rolled off
        c = mix( NeutralToneMapping( c ), AgXToneMapping( c * 2.4 ), .25 );
        float l = dot( c, vec3( .2126, .7152, .0722 ) );
        c = max( mix( vec3( l ), c, 1.06 ), 0. );
        c = mix( c, c * c * ( 3. - 2. * c ), .12 );
        c = mix( c * 12.92, 1.055 * pow( c, vec3( 1. / 2.4 ) ) - .055, step( .0031308, c ) );
        c += ( n( gl_FragCoord.xy ) - .5 ) / 255.;
        gl_FragColor = vec4( clamp( c, 0., 1. ), 1. );
      }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

  constructor(private renderer: THREE.WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.hdr = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: QUALITY.samples });
    // Phones cannot smooth between the pixels of a full float picture, and would show black instead
    const fine = !QUALITY.thrifty && renderer.extensions.has('OES_texture_float_linear') && renderer.extensions.has('EXT_color_buffer_float');
    const acc = () =>
      new THREE.WebGLRenderTarget(1, 1, {
        type: fine ? THREE.FloatType : THREE.HalfFloatType,
        depthBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
    this.accum = [acc(), acc()];
    for (let i = 0; i < 6; i++) this.mips.push(new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
  }

  /** Size in device pixels */
  setSize(w: number, h: number) {
    this.w = Math.max(2, Math.round(w));
    this.h = Math.max(2, Math.round(h));
    this.hdr.setSize(this.w, this.h);
    this.accum.forEach((t) => t.setSize(this.w, this.h));
    this.mips.forEach((t, i) => t.setSize(Math.max(1, this.w >> (i + 1)), Math.max(1, this.h >> (i + 1))));
  }

  get size() {
    return { w: this.w, h: this.h };
  }

  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.cam);
  }

  /** Render the scene once and fold it into the average as sample number `n` (0 restarts). */
  sample(scene: THREE.Scene, camera: THREE.Camera, n: number) {
    this.renderer.setRenderTarget(this.hdr);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    const [prev, next] = this.accum;
    this.mix.uniforms.tPrev.value = prev.texture;
    this.mix.uniforms.tCur.value = this.hdr.texture;
    this.mix.uniforms.uW.value = 1 / (n + 1);
    this.pass(this.mix, next);
    this.accum = [next, prev];
  }

  /** Compile everything the scene needs without blocking the page. */
  async compile(scene: THREE.Scene, camera: THREE.Camera) {
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.hdr);
    const done = this.renderer.compileAsync(scene, camera);
    this.renderer.setRenderTarget(prev);
    await done;
  }

  /** Bloom, grade and write to the screen or a target. */
  present(exposure: number, bloom: number, to: THREE.WebGLRenderTarget | null = null, lamplight = false) {
    const src = this.accum[0];
    let from: THREE.WebGLRenderTarget = src;
    for (const m of this.mips) {
      this.down.uniforms.t.value = from.texture;
      this.down.uniforms.uPx.value.set(1 / from.width, 1 / from.height);
      this.pass(this.down, m);
      from = m;
    }
    const auto = this.renderer.autoClear;
    this.renderer.autoClear = false;
    for (let i = this.mips.length - 1; i > 0; i--) {
      this.up.uniforms.t.value = this.mips[i].texture;
      this.up.uniforms.uPx.value.set(1 / this.mips[i].width, 1 / this.mips[i].height);
      this.pass(this.up, this.mips[i - 1]);
    }
    this.renderer.autoClear = auto;
    const u = this.out.uniforms;
    u.t.value = src.texture;
    u.tBloom.value = this.mips[0].texture;
    u.uBloom.value = bloom;
    // Indoors, neutralise most of the lamps' warmth as a camera would
    if (lamplight) u.uBalance.value.set(0.94, 1, 1.1);
    else u.uBalance.value.set(1, 1, 1);
    u.uAspect.value = this.w / this.h;
    u.toneMappingExposure.value = exposure;
    this.pass(this.out, to);
    this.renderer.setRenderTarget(null);
  }

  dispose() {
    [this.hdr, ...this.accum, ...this.mips].forEach((t) => t.dispose());
    [this.mix, this.down, this.up, this.out].forEach((m) => m.dispose());
    this.quad.geometry.dispose();
  }
}
