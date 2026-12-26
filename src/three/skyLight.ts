import * as THREE from 'three';
import { QUALITY } from './quality';
import { ROOM_PARS, roomUniforms } from './roomLight';

/**
 * Shadowed sky light.
 *
 * Image-based lighting on its own lights the back of a porch as brightly as the roof,
 * which is what makes real-time architecture look fake. Here the scene depth is rendered
 * from SKY_N directions spread over the sky into one atlas, and every surface tests itself
 * against all of them. That gives real, directional sky occlusion (soft contact shadows,
 * dark porch corners, no sky reflections indoors) at a fixed cost, even while orbiting.
 *
 * While the camera rests, the directions are continually swapped for new ones and the
 * frames averaged, so the result converges to a smooth, noise-free sky.
 */

export const SKY_N = QUALITY.sky;
const GX = QUALITY.skyCols;
const GY = Math.ceil(SKY_N / GX);
const TILE = QUALITY.skyTile;
const HALF = 40; // ft covered either side of the house centre
const REACH = 70; // ft, half the depth range

/** Meshes on this layer block sky light. */
export const SKY_CASTER_LAYER = 2;

const skyDirs = Array.from({ length: SKY_N }, () => new THREE.Vector3(0, 1, 0));

export const skyUniforms = {
  uSkyAtlas: { value: null as THREE.Texture | null },
  uSkyDir: { value: skyDirs },
  uSkyBox: { value: new THREE.Vector4(0, 14, 2, HALF) },
  /** Irradiance reaching fully enclosed corners after several bounces */
  uBounce: { value: new THREE.Color(0, 0, 0) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color(0, 0, 0) },
};

export class SkyVisibility {
  private target: THREE.WebGLRenderTarget;
  private camera = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 0, REACH * 2);
  private depthMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  private cursor = 0;
  private spin = 0;

  constructor(private renderer: THREE.WebGLRenderer) {
    const depth = new THREE.DepthTexture(GX * TILE, GY * TILE, THREE.UnsignedIntType);
    depth.format = THREE.DepthFormat;
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = THREE.LinearFilter;
    depth.magFilter = THREE.LinearFilter;
    this.target = new THREE.WebGLRenderTarget(GX * TILE, GY * TILE, {
      format: THREE.RedFormat,
      type: THREE.UnsignedByteType,
      depthTexture: depth,
      generateMipmaps: false,
    });
    skyUniforms.uSkyAtlas.value = depth;
    this.camera.layers.set(SKY_CASTER_LAYER);
  }

  /** Re-render every direction (after the geometry or the cutaway changed). */
  refreshAll(scene: THREE.Scene) {
    this.cursor = 0;
    this.spin = 0;
    this.render(scene, SKY_N);
  }

  /** Swap `count` directions for fresh ones; called once per accumulated frame. */
  advance(scene: THREE.Scene, count: number) {
    this.render(scene, count);
  }

  private render(scene: THREE.Scene, count: number) {
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevOverride = scene.overrideMaterial;
    const prevAuto = r.shadowMap.autoUpdate;
    const prevClear = r.autoClear;
    r.shadowMap.autoUpdate = false;
    r.autoClear = false;
    scene.overrideMaterial = this.depthMat;

    for (let k = 0; k < count; k++) {
      const i = this.cursor;
      // Fibonacci hemisphere, uniform in solid angle, re-jittered on every lap
      const jitter = this.spin === 0 ? 0.5 : (this.spin * 0.618034 + i * 0.754877) % 1;
      const y = Math.max(0.035, 1 - (i + jitter) / SKY_N);
      const a = i * 2.39996323 + this.spin * 1.327;
      const s = Math.sqrt(1 - y * y);
      const d = skyDirs[i].set(Math.cos(a) * s, y, Math.sin(a) * s).normalize();

      const c = skyUniforms.uSkyBox.value;
      this.camera.position.set(c.x + d.x * REACH, c.y + d.y * REACH, c.z + d.z * REACH);
      if (Math.abs(d.y) > 0.99) this.camera.up.set(1, 0, 0);
      else this.camera.up.set(0, 1, 0);
      this.camera.lookAt(c.x, c.y, c.z);
      this.camera.updateMatrixWorld(true);

      const tx = (i % GX) * TILE;
      const ty = Math.floor(i / GX) * TILE;
      this.target.viewport.set(tx, ty, TILE, TILE);
      this.target.scissor.set(tx, ty, TILE, TILE);
      this.target.scissorTest = true;
      r.setRenderTarget(this.target);
      r.clear(false, true, false);
      r.render(scene, this.camera);

      this.cursor = (this.cursor + 1) % SKY_N;
      if (this.cursor === 0) this.spin++;
    }

    scene.overrideMaterial = prevOverride;
    r.shadowMap.autoUpdate = prevAuto;
    r.autoClear = prevClear;
    r.setRenderTarget(prevTarget);
  }

  dispose() {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.depthMat.dispose();
    skyUniforms.uSkyAtlas.value = null;
  }
}

const PARS = /* glsl */ `
uniform highp sampler2DShadow uSkyAtlas;
uniform vec3 uSkyDir[ ${SKY_N} ];
uniform vec4 uSkyBox;
uniform vec3 uBounce;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSurface; // weathering, untiling, leaf translucency
varying vec3 vWPos;
${ROOM_PARS}
float skyTap( int i, vec3 p ) {
  vec3 d = uSkyDir[ i ];
  vec3 r = normalize( abs( d.y ) > .99 ? cross( vec3( 1., 0., 0. ), d ) : cross( vec3( 0., 1., 0. ), d ) );
  vec3 u = cross( d, r );
  vec3 q = p - uSkyBox.xyz;
  vec2 st = vec2( dot( q, r ), dot( q, u ) ) / uSkyBox.w * .5 + .5;
  if ( any( lessThan( st, vec2( .004 ) ) ) || any( greaterThan( st, vec2( .996 ) ) ) ) return 1.;
  float z = .5 - dot( q, d ) / ${(REACH * 2).toFixed(1)};
  vec2 tile = vec2( mod( float( i ), ${GX}. ), floor( float( i ) / ${GX}. ) );
  return textureLod( uSkyAtlas, vec3( ( tile + st ) / vec2( ${GX}., ${GY}. ), z - .0006 ), 0. );
}
float wh( vec3 p ) { p = fract( p * .1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
float wn( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f );
  return mix( mix( mix( wh( i ), wh( i + vec3( 1, 0, 0 ) ), f.x ), mix( wh( i + vec3( 0, 1, 0 ) ), wh( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( wh( i + vec3( 0, 0, 1 ) ), wh( i + vec3( 1, 0, 1 ) ), f.x ), mix( wh( i + vec3( 0, 1, 1 ) ), wh( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
`;

const SKY_APPLY = /* glsl */ `
{
  vec3 sN = transformNormalByInverseViewMatrix( nonPerturbedNormal, viewMatrix );
  vec3 sNp = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
  vec3 sR = transformDirectionByInverseViewMatrix( reflect( - geometryViewDir, geometryNormal ), viewMatrix );
  vec3 sP = vWPos + sN * .17;
  vec3 rQ = vWPos - uPlan + sN * .16;
  int room = roomAt( rQ );
  float dw = 1e-4, dv = 0., rw = 1e-4, rv = 0.;
  // In a room only surfaces that reflect something above them look at the sky
  if ( room < 0 || sR.y > 0. ) for ( int i = 0; i < ${SKY_N}; i ++ ) {
    float c = max( dot( sNp, uSkyDir[ i ] ), 0. );
    float s = max( dot( sR, uSkyDir[ i ] ), 0. ); s *= s; s *= s; s *= s;
    float v = ( c + s ) > .002 ? skyTap( i, sP ) : 0.;
    dw += c; dv += c * v; rw += s; rv += s * v;
  }
  float skyVis = dv / dw;
  float open = mix( .3, 1., skyVis );
  float up = saturate( sNp.y * .5 + .5 );
  if ( room >= 0 ) {
    // Indoors the solved room light replaces the open-air estimate
    irradiance = roomLight( room, rQ, sNp );
    #ifdef USE_ENVMAP
      radiance = mix( roomLight( room, rQ, sR ) * RECIPROCAL_PI, radiance, rv / rw * step( 0., sR.y ) );
    #endif
  } else {
    irradiance = irradiance * mix( open, skyVis, up ) + uBounce * ( 1. - skyVis );
    #ifdef USE_ENVMAP
      radiance *= mix( open, rv / rw, smoothstep( -.25, .15, sR.y ) );
    #endif
  }
  float through = uSurface.z;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    if ( through > 0. ) through *= getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity,
      directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
  #endif
  reflectedLight.directDiffuse += uSunCol * diffuseColor.rgb * vec3( 1.1, 1.15, .55 )
    * ( .2 * through * skyVis * skyVis * max( - dot( sNp, uSunDir ), 0. ) );
}
`;

// Slow colour drift, faint rain streaks and splash-back so large walls never look like flat fills
const WEATHER = /* glsl */ `
{
  float a = wn( vWPos * .22 ) * .6 + wn( vWPos * .9 ) * .4;
  float streak = wn( vec3( vWPos.x * 3.2, vWPos.y * .16, vWPos.z * 3.2 ) );
  float splash = smoothstep( 2.6, 1.4, vWPos.y + a * .9 );
  diffuseColor.rgb *= 1. + ( a - .5 ) * .10 * uSurface.x;
  diffuseColor.rgb *= 1. - smoothstep( .55, .95, streak ) * .055 * uSurface.x;
  diffuseColor.rgb *= mix( vec3( 1. ), vec3( .82, .76, .68 ), splash * .6 * uSurface.x );
}
`;

export interface PatchOptions {
  /** 0..1 amount of large-scale weathering */
  weather?: number;
  leaf?: boolean;
  glass?: boolean;
  /** Blend a second, rotated copy of the texture so large areas do not show the repeat */
  untile?: boolean;
}

const UNTILE = /* glsl */ `
{
  vec4 t2 = texture2D( map, mat2( .8, -.6, .6, .8 ) * vMapUv * .41 + .31 );
  vec4 t1 = texture2D( map, vMapUv );
  float k = smoothstep( .35, .65, wn( vec3( vWPos.xz * .045, 3. ) ) * .7 + wn( vec3( vWPos.xz * .17, 8. ) ) * .3 ) * uSurface.y;
  diffuseColor.rgb *= mix( t1.rgb, t2.rgb, k ) * mix( 1., .82 + .36 * wn( vec3( vWPos.xz * .021, 1. ) ), uSurface.y );
}
`;

/** Hook the shadowed sky (and optional weathering / glass / leaf response) into a PBR material. */
export function patchMaterial<T extends THREE.MeshStandardMaterial>(mat: T, opts: PatchOptions = {}): T {
  // Per-material amounts are uniforms, not defines, so every surface shares one compiled program
  const uSurface = { value: new THREE.Vector3(opts.weather ?? 0, opts.untile ? 1 : 0, opts.leaf ? 1 : 0) };

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, skyUniforms, roomUniforms, { uSurface });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        { vec4 wq = vec4( transformed, 1. );
          #ifdef USE_INSTANCING
            wq = instanceMatrix * wq;
          #endif
          vWPos = ( modelMatrix * wq ).xyz; }`
      );
    let f = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${SKY_APPLY}`);
    if (!opts.glass) f = f.replace('#include <map_fragment>', `${UNTILE}\n${WEATHER}`);
    if (opts.glass) {
      // Real panes are never optically flat, and reflections must not fade with opacity
      f = f
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          normal = normalize( normal + .011 * ( vec3( wn( vWPos * .75 ), wn( vWPos * .75 + 9. ), wn( vWPos * .75 + 21. ) ) - .5 ) );`
        )
        .replace(
          '#include <opaque_fragment>',
          `float gF = pow( 1. - saturate( dot( geometryNormal, geometryViewDir ) ), 5. );
          float gA = opacity + ( 1. - opacity ) * ( .07 + .93 * gF );
          gl_FragColor = vec4( totalDiffuse * opacity + totalSpecular + totalEmissiveRadiance, gA );`
        )
        .replace('#include <premultiplied_alpha_fragment>', '');
    }
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => (opts.glass ? 'hb:glass' : 'hb:solid');
  return mat;
}
