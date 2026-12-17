import * as THREE from 'three';
import { LAYER_FX } from '../render/postfx';
import type { FxRefs } from '../world/scenery2';

const vert = /* glsl */ `
attribute float aT;      // 0 = 劍尾，1 = 拖尾末端
attribute float aSide;   // -1 / 1
varying float vT;
varying float vSide;
varying float vViewZ;
void main() {
  vT = aT;
  vSide = aSide;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;
const frag = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
varying float vT;
varying float vSide;
varying float vViewZ;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  // 一道淡青的筆痕：中間亮、兩緣淡，越往後越淡、越細碎（飛白）
  float across = 1.0 - smoothstep(0.35, 1.0, abs(vSide));
  float fade = pow(1.0 - vT, 1.6);
  float dry = step(0.18 + vT * 0.5, h21(vec2(floor(vT * 60.0), floor(vSide * 3.0 + 3.0))));
  float a = across * fade * mix(0.35, 1.0, dry) * uAlpha;
  vec2 suv = gl_FragCoord.xy / uResolution;
  float d = texture2D(tDepth, suv).x;
  float sceneZ = (uNear * uFar) / (uFar - d * (uFar - uNear));
  a *= smoothstep(0.0, 0.4, sceneZ - vViewZ);
  if (a < 0.02) discard;
  vec3 col = mix(uColor, vec3(0.96, 0.99, 1.0), (1.0 - abs(vSide)) * 0.55 * (1.0 - vT));
  gl_FragColor = vec4(col, a);
}
`;

const N = 26;

/** 御劍時劍尾拖出的一道淡青筆痕（面向鏡頭的帶子，劍停下或收劍就慢慢收掉） */
export class SwordTrail {
  readonly mesh: THREE.Mesh;
  private pts: THREE.Vector3[] = [];
  private pos = new Float32Array(N * 2 * 3);
  private alpha = 0;
  private uniforms: Record<string, THREE.IUniform>;
  private _side = new THREE.Vector3();
  private _dir = new THREE.Vector3();
  private _toCam = new THREE.Vector3();

  constructor(fx: FxRefs, color: THREE.ColorRepresentation) {
    const geo = new THREE.BufferGeometry();
    const t: number[] = [], side: number[] = [], idx: number[] = [];
    for (let i = 0; i < N; i++) {
      t.push(i / (N - 1), i / (N - 1));
      side.push(-1, 1);
      if (i < N - 1) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1));
    geo.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
    geo.setIndex(idx);
    this.uniforms = {
      uColor: { value: new THREE.Color(color) }, uAlpha: { value: 0 },
      tDepth: { value: fx.depth }, uResolution: { value: fx.resolution },
      uNear: { value: fx.camera.near }, uFar: { value: fx.camera.far },
    };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag,
      transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_FX);
    this.mesh.renderOrder = 21;
    this.mesh.visible = false;
  }

  /** tail = 劍尾的位置（沒在御劍時給 null）；speed 決定筆痕寬窄 */
  update(dt: number, tail: THREE.Vector3 | null, camPos: THREE.Vector3, speed: number) {
    const target = tail ? Math.min(1, 0.35 + speed / 22) : 0;
    this.alpha += (target - this.alpha) * Math.min(1, dt * (tail ? 6 : 3));
    if (tail) {
      if (!this.pts.length || this.pts[0].distanceToSquared(tail) > 0.04) {
        this.pts.unshift(tail.clone());
        if (this.pts.length > N) this.pts.pop();
      } else this.pts[0].copy(tail);
    } else if (this.pts.length > 1 && this.alpha < 0.05) this.pts.length = 0;
    this.uniforms.uAlpha.value = this.alpha * 0.85;
    this.mesh.visible = this.alpha > 0.02 && this.pts.length > 2;
    if (!this.mesh.visible) return;
    const w = 0.1 + Math.min(0.16, speed * 0.007);
    for (let i = 0; i < N; i++) {
      const p = this.pts[Math.min(i, this.pts.length - 1)];
      const a = this.pts[Math.max(0, Math.min(i, this.pts.length - 1) - 1)], b = this.pts[Math.min(this.pts.length - 1, i + 1)];
      this._dir.subVectors(a, b);
      if (this._dir.lengthSq() < 1e-6) this._dir.set(0, 0, 1);
      this._toCam.subVectors(camPos, p);
      this._side.crossVectors(this._dir, this._toCam).normalize().multiplyScalar(w * (1 - (i / N) * 0.6));
      this.pos.set([p.x - this._side.x, p.y - this._side.y, p.z - this._side.z], i * 6);
      this.pos.set([p.x + this._side.x, p.y + this._side.y, p.z + this._side.z], i * 6 + 3);
    }
    (this.mesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
