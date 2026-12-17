import * as THREE from 'three';
import { inkGlobals } from '../render/inkMaterial';
import { LAYER_FX } from '../render/postfx';
import { mulberry32 } from '../util/noise';
import type { FxRefs } from '../world/scenery2';

const vert = /* glsl */ `
attribute vec2 aCorner;   // x: 沿風向 -0.5..0.5，y: 橫向 -0.5..0.5
attribute vec4 aSeed;     // xyz: 盒內位置 0..1（z 為起始相位），w: 出現門檻
attribute vec3 aParam;    // 長、寬、速度
uniform float uTime;
uniform float uStrength;
uniform vec3 uOrigin;
uniform vec3 uAxisX;
uniform vec3 uAxisZ;
uniform vec3 uSize;
varying vec2 vUv;
varying float vViewZ;
varying float vAlpha;
void main() {
  float ph = fract(aSeed.z + uTime * aParam.z / uSize.z);
  vec3 c = uOrigin + uAxisX * (aSeed.x * uSize.x) + vec3(0.0, aSeed.y * uSize.y, 0.0) + uAxisZ * (ph * uSize.z);
  c.y += sin(ph * 6.2831 + aSeed.x * 20.0) * 0.35;
  vec3 toCam = normalize(cameraPosition - c);
  vec3 side = normalize(cross(uAxisZ, toCam) + 1e-4);
  vec3 p = c + uAxisZ * aCorner.x * aParam.x + side * aCorner.y * aParam.y;
  vUv = aCorner + 0.5;
  // 只有強度超過門檻的那幾道才出現；穿過盒子時淡入淡出
  vAlpha = smoothstep(aSeed.w, aSeed.w + 0.15, uStrength) * sin(ph * 3.14159);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const frag = /* glsl */ `
uniform vec3 uPaper;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
uniform float uStrength;
varying vec2 vUv;
varying float vViewZ;
varying float vAlpha;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  // 乾筆拖出的一道風痕：頭重尾輕、中間斷續（飛白）
  float u = vUv.x, v = vUv.y;
  float taper = smoothstep(0.0, 0.12, u) * smoothstep(1.0, 0.35, u);
  float thick = mix(0.18, 0.5, smoothstep(1.0, 0.1, u));
  float across = 1.0 - smoothstep(thick * 0.6, thick, abs(v - 0.5));
  float dry = step(0.28, h21(vec2(floor(u * 26.0), floor(v * 5.0) + 3.0)));
  float a = taper * across * mix(0.55, 1.0, dry) * vAlpha * 0.55;
  vec2 suv = gl_FragCoord.xy / uResolution;
  float d = texture2D(tDepth, suv).x;
  float sceneZ = (uNear * uFar) / (uFar - d * (uFar - uNear));
  a *= smoothstep(0.0, 0.6, sceneZ - vViewZ);
  if (a < 0.02) discard;
  gl_FragColor = vec4(mix(vec3(0.118, 0.114, 0.106), uPaper, 0.35), a);
}
`;

/**
 * 風痕：一道道淡墨乾筆沿風向掃過一個盒子。
 * origin = 盒子上風那一角；axisZ = 風向；size = (橫寬, 高, 沿風長)。
 */
export class WindStreaks {
  readonly mesh: THREE.Mesh;
  private uniforms: Record<string, THREE.IUniform>;

  constructor(count: number, origin: THREE.Vector3, axisZ: THREE.Vector3, size: THREE.Vector3, fx: FxRefs, seed = 7) {
    const rnd = mulberry32(seed);
    const corner: number[] = [], sd: number[] = [], par: number[] = [], idx: number[] = [];
    for (let i = 0; i < count; i++) {
      const s = [rnd(), rnd(), rnd(), rnd() * 0.8];
      const p = [2.5 + rnd() * 4.5, 0.05 + rnd() * 0.07, 16 + rnd() * 12];
      for (const [cx, cy] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
        corner.push(cx, cy);
        sd.push(...s);
        par.push(...p);
      }
      const b = i * 4;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const geo = new THREE.BufferGeometry();
    // position 只是佔位（實際位置在 shader 算）；給個大包圍盒避免被裁掉
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 12), 3));
    geo.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(sd, 4));
    geo.setAttribute('aParam', new THREE.Float32BufferAttribute(par, 3));
    geo.setIndex(idx);
    const axisX = new THREE.Vector3(axisZ.z, 0, -axisZ.x).normalize();
    this.uniforms = {
      uTime: inkGlobals.uTime, uPaper: inkGlobals.uPaper,
      tDepth: { value: fx.depth }, uResolution: { value: fx.resolution },
      uNear: { value: fx.camera.near }, uFar: { value: fx.camera.far },
      uStrength: { value: 0 },
      uOrigin: { value: origin.clone() }, uAxisX: { value: axisX }, uAxisZ: { value: axisZ.clone().normalize() }, uSize: { value: size.clone() },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag,
      transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_FX);
    this.mesh.renderOrder = 22;
  }

  /** 0 = 無風、1 = 最強的一陣 */
  set strength(v: number) { this.uniforms.uStrength.value = v; this.mesh.visible = v > 0.01; }
  get strength() { return this.uniforms.uStrength.value as number; }
}
