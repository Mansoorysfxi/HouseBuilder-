import * as THREE from 'three';
import { TimeOfDay } from '../types/house';

export interface Atmosphere {
  sunElevation: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  /** Angular radius used when softening shadows, in degrees */
  sunSize: number;
  bounce: THREE.Color;
  fog: THREE.Color;
  fogDensity: number;
  exposure: number;
  bloom: number;
  sky: {
    zenith: THREE.Color;
    horizon: THREE.Color;
    glow: THREE.Color;
    ground: THREE.Color;
    cloudLit: THREE.Color;
    cloudShade: THREE.Color;
    hill: THREE.Color;
    cloud: number;
    stars: number;
  };
}

/** Scene-linear colour */
const L = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);

export const ATMOSPHERES: Record<TimeOfDay, Atmosphere> = {
  // Clear winter morning light, like the site photo
  day: {
    sunElevation: 40,
    sunColor: L(1, 0.93, 0.82),
    sunIntensity: 9.5,
    sunSize: 0.55,
    bounce: L(0.5, 0.44, 0.36),
    fog: L(0.62, 0.74, 0.88),
    fogDensity: 0.0013,
    exposure: 0.5,
    bloom: 0.035,
    sky: {
      zenith: L(0.1, 0.27, 0.68),
      horizon: L(0.72, 0.86, 1.0),
      glow: L(1.1, 0.95, 0.72),
      ground: L(0.42, 0.36, 0.29),
      cloudLit: L(1.55, 1.52, 1.48),
      cloudShade: L(0.62, 0.7, 0.82),
      hill: L(0.42, 0.54, 0.7),
      cloud: 0.35,
      stars: 0,
    },
  },
  golden: {
    sunElevation: 14,
    sunColor: L(1, 0.62, 0.33),
    sunIntensity: 8.4,
    sunSize: 0.8,
    bounce: L(0.26, 0.2, 0.17),
    fog: L(0.86, 0.56, 0.38),
    fogDensity: 0.002,
    exposure: 0.54,
    bloom: 0.045,
    sky: {
      zenith: L(0.13, 0.27, 0.58),
      horizon: L(1.15, 0.74, 0.5),
      glow: L(2.6, 1.2, 0.45),
      ground: L(0.24, 0.17, 0.12),
      cloudLit: L(2.0, 1.12, 0.72),
      cloudShade: L(0.46, 0.4, 0.5),
      hill: L(0.42, 0.29, 0.29),
      cloud: 0.6,
      stars: 0,
    },
  },
  // Blue hour: enough sky left to read the building, lamps doing the work
  night: {
    sunElevation: 38,
    sunColor: L(0.45, 0.62, 1),
    sunIntensity: 0.1,
    sunSize: 1.5,
    bounce: L(0.012, 0.014, 0.022),
    fog: L(0.02, 0.032, 0.07),
    fogDensity: 0.0026,
    exposure: 1.3,
    bloom: 0.11,
    sky: {
      zenith: L(0.008, 0.02, 0.07),
      horizon: L(0.055, 0.085, 0.17),
      glow: L(0, 0, 0),
      ground: L(0.012, 0.013, 0.018),
      cloudLit: L(0.05, 0.065, 0.12),
      cloudShade: L(0.016, 0.026, 0.06),
      hill: L(0.012, 0.02, 0.045),
      cloud: 0.45,
      stars: 1,
    },
  },
};

export class SkyDome {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      uniforms: {
        uSun: { value: new THREE.Vector3(0, 1, 0) },
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color() },
        uGround: { value: new THREE.Color() },
        uLit: { value: new THREE.Color() },
        uShade: { value: new THREE.Color() },
        uHill: { value: new THREE.Color() },
        uCloud: { value: 0.4 },
        uStars: { value: 0 },
        uDisc: { value: 1 },
        uGain: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * mat4( mat3( viewMatrix ) ) * vec4( position, 1. );
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uSun, uZenith, uHorizon, uGlow, uGround, uLit, uShade, uHill;
        uniform float uCloud, uStars, uDisc, uGain;
        #define saturate( x ) clamp( x, 0., 1. )
        float h2( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
        float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f );
          return mix( mix( h2( i ), h2( i + vec2( 1, 0 ) ), f.x ), mix( h2( i + vec2( 0, 1 ) ), h2( i + 1. ), f.x ), f.y ); }
        float fbm( vec2 p ) { float s = 0., a = .5; mat2 m = mat2( 1.6, 1.2, -1.2, 1.6 );
          for ( int i = 0; i < 6; i ++ ) { s += a * vn( p ); p = m * p + 3.7; a *= .5; } return s; }
        float cloudAt( vec2 p ) { vec2 q = p + .55 * vec2( fbm( p * .7 + 4. ), fbm( p * .7 + 11. ) ); return fbm( q * vec2( .8, 1.5 ) ); }
        void main() {
          vec3 d = normalize( vDir );
          float y = max( d.y, 0. );
          vec3 c = mix( uZenith, uHorizon, .82 * pow( 1. - y, 4.5 ) + .18 * pow( 1. - y, 1.4 ) );
          float sd = max( dot( d, uSun ), 0. );
          c += uGlow * ( .10 * pow( sd, 5. ) + .30 * pow( sd, 40. ) + uDisc * 1.2 * pow( sd, 700. ) );
          if ( uStars > 0. ) {
            vec2 sp = d.xz / ( .4 + y ) * 170.; float st = h2( floor( sp ) );
            c += uStars * step( .9965, st ) * smoothstep( .42, .0, length( fract( sp ) - .5 ) ) * .5 * smoothstep( .1, .5, y );
          }
          if ( d.y > .004 ) {
            vec2 p = d.xz / ( d.y + .16 ) * .95 + vec2( 5.3, 1.7 );
            float n = cloudAt( p );
            float dens = smoothstep( .60 - .16 * uCloud, .86 - .10 * uCloud, n );
            float toward = cloudAt( p + normalize( uSun.xz + 1e-3 ) * .16 );
            float lit = saturate( .62 + ( n - toward ) * 3.4 );
            vec3 cc = mix( uShade, uLit, lit ) + uGlow * .5 * pow( sd, 10. );
            c = mix( c, cc, dens * smoothstep( .015, .22, d.y ) * .86 );
          }
          // Low hazy ridge line all round, as north of Rawalpindi
          float az = atan( d.x, d.z );
          float r1 = .018 + .040 * ( vn( vec2( az * 3.1 + 7., 1. ) ) * .65 + vn( vec2( az * 11., 4. ) ) * .25 + vn( vec2( az * 37., 9. ) ) * .1 );
          float r2 = .008 + .026 * ( vn( vec2( az * 5.3 + 3., 7. ) ) * .7 + vn( vec2( az * 21., 2. ) ) * .3 );
          c = mix( mix( uHorizon, uHill, .55 ), c, smoothstep( r1 - .0016, r1 + .0016, d.y ) );
          c = mix( mix( uHorizon, uHill, .95 ), c, smoothstep( r2 - .0016, r2 + .0016, d.y ) );
          c = mix( uGround, c, smoothstep( -.012, .0, d.y ) );
          gl_FragColor = vec4( c * mix( 1., uGain, smoothstep( -.05, .02, d.y ) ), 1. );
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.mesh.name = 'Sky';
  }

  set(a: Atmosphere, sun: THREE.Vector3) {
    const u = this.mat.uniforms;
    u.uSun.value.copy(sun);
    u.uZenith.value.copy(a.sky.zenith);
    u.uHorizon.value.copy(a.sky.horizon);
    u.uGlow.value.copy(a.sky.glow);
    u.uGround.value.copy(a.sky.ground);
    u.uLit.value.copy(a.sky.cloudLit);
    u.uShade.value.copy(a.sky.cloudShade);
    u.uHill.value.copy(a.sky.hill);
    u.uCloud.value = a.sky.cloud;
    u.uStars.value = a.sky.stars;
  }

  /**
   * Seen directly, the sky is lifted a little (as a photographer would in post) and shows the sun.
   * When it is captured as a light source neither applies: the directional light supplies the sun.
   */
  showDisc(on: boolean) {
    this.mat.uniforms.uDisc.value = on ? 1 : 0;
    this.mat.uniforms.uGain.value = on ? 1.45 : 1;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
