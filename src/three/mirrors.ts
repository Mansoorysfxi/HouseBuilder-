import * as THREE from 'three';
import { QUALITY } from './quality';

/**
 * Bathroom mirrors.
 *
 * The one mirror in sight is drawn for real: the room is rendered again from behind the glass
 * into a texture of its own. The others stay plain polished panels, so there is never more
 * than one extra view to draw, and none at all in rooms without a mirror.
 */

const uniforms = {
  tView: { value: null as THREE.Texture | null },
  uToView: { value: new THREE.Matrix4() },
};

export const mirrorGlass = new THREE.ShaderMaterial({
  name: 'mirror',
  uniforms,
  vertexShader: 'uniform mat4 uToView; varying vec4 vUv4; void main(){ vUv4 = uToView * modelMatrix * vec4( position, 1. ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }',
  fragmentShader: 'uniform sampler2D tView; varying vec4 vUv4; void main(){ gl_FragColor = vec4( texture2DProj( tView, vUv4 ).rgb * vec3( .9, .93, .92 ), 1. ); }',
  toneMapped: false,
});

/** Size of the reflected picture relative to the screen */
const SCALE = QUALITY.mirror;

export class Mirrors {
  private target: THREE.WebGLRenderTarget | null = null;
  private cam = new THREE.PerspectiveCamera();
  private frustum = new THREE.Frustum();

  constructor(private renderer: THREE.WebGLRenderer) {}

  /** Draw the nearest mirror that `sees` accepts; the camera must already be placed. */
  draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera, all: THREE.Mesh[], size: { w: number; h: number }, sees: ((at: THREE.Vector3, normal: THREE.Vector3) => boolean) | null) {
    let best: THREE.Mesh | null = null;
    let near = Infinity;
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const [p, n, face] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    if (sees && all.length && SCALE) {
      this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const m of all) {
        p.setFromMatrixPosition(m.matrixWorld);
        n.set(0, 0, 1).transformDirection(m.matrixWorld);
        const d = p.distanceTo(eye);
        if (d >= near || eye.clone().sub(p).dot(n) < 0.05 || !this.frustum.intersectsObject(m) || !sees(p, n)) continue;
        [best, near] = [m, d];
        face.copy(n);
      }
    }
    for (const m of all) m.visible = false;
    if (!best) return;

    const [w, h] = [Math.round(size.w * SCALE), Math.round(size.h * SCALE)];
    this.target ??= new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: QUALITY.samples });
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);

    // The same eye on the far side of the glass
    p.setFromMatrixPosition(best.matrixWorld);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(face, p);
    const over = (v: THREE.Vector3) => v.addScaledVector(face, -2 * plane.distanceToPoint(v));
    const ahead = over(new THREE.Vector3(0, 0, -1).applyMatrix4(camera.matrixWorld));
    const cam = this.cam;
    cam.position.copy(over(eye.clone()));
    cam.up.set(0, 1, 0).transformDirection(camera.matrixWorld).reflect(face);
    cam.lookAt(ahead);
    cam.near = camera.near;
    cam.far = camera.far;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    // Left and right change places, and with them the sub-pixel offset
    cam.projectionMatrix.elements[8] *= -1;

    const toView = uniforms.uToView.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    // Only the part of the picture that the glass will show
    const g = (best.geometry as THREE.PlaneGeometry).parameters;
    const box = new THREE.Box2();
    let whole = false;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const q = new THREE.Vector4((x * g.width) / 2, (y * g.height) / 2, 0, 1).applyMatrix4(best.matrixWorld).applyMatrix4(toView);
      if (q.w < 0.05) whole = true;
      box.expandByPoint(new THREE.Vector2(q.x / q.w, q.y / q.w));
    }
    if (whole) box.set(new THREE.Vector2(-1, -1), new THREE.Vector2(1, 1));
    box.min.clampScalar(-1, 1);
    box.max.clampScalar(-1, 1);
    const [x0, y0] = [Math.max(0, Math.floor((box.min.x * 0.5 + 0.5) * w) - 2), Math.max(0, Math.floor((box.min.y * 0.5 + 0.5) * h) - 2)];
    const [x1, y1] = [Math.min(w, Math.ceil((box.max.x * 0.5 + 0.5) * w) + 2), Math.min(h, Math.ceil((box.max.y * 0.5 + 0.5) * h) + 2)];
    if (x1 <= x0 || y1 <= y0) return;
    this.target.scissor.set(x0, y0, x1 - x0, y1 - y0);
    this.target.scissorTest = true;
    toView.premultiply(new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1));

    // Start the view at the glass (oblique near plane, after Lengyel), leaving out the wall behind it
    const local = plane.clone().applyMatrix4(cam.matrixWorldInverse);
    const clip = new THREE.Vector4(local.normal.x, local.normal.y, local.normal.z, local.constant);
    const e = cam.projectionMatrix.elements;
    const corner = new THREE.Vector4((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(corner));
    [e[2], e[6], e[10], e[14]] = [clip.x, clip.y, clip.z + 1, clip.w];
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.target);
    r.clear();
    r.render(scene, cam);
    r.setRenderTarget(prev);
    uniforms.tView.value = this.target.texture;
    best.visible = true;
  }

  dispose() {
    this.target?.dispose();
    uniforms.tView.value = null;
  }
}
