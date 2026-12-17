import * as THREE from 'three';
import { inkGlobals } from '../render/inkMaterial';
import { LAYER_FX } from '../render/postfx';
import { SEA_Y, SUMMIT } from './terrain';

const vert = /* glsl */ `
varying vec3 vWorld;
varying float vViewZ;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vec4 mv = viewMatrix * w;
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

// 雲：紙白雲團＋淡墨勾邊，讀場景深度做軟交界
const frag = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
uniform vec3 uPaper;
uniform float uTime;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uScale;
uniform float uCover;
uniform float uOpacity;
uniform vec2 uWind;
varying vec3 vWorld;
varying float vViewZ;

float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; }
  return s;
}

void main() {
  vec2 p = vWorld.xz * uScale + uWind * uTime;
  float dens = fbm(p) + 0.35 * fbm(p * 0.37 - uWind * uTime * 0.5);
  dens /= 1.35;
  float mask = 1.0 - smoothstep(uRadius * 0.55, uRadius, length(vWorld.xz - uCenter));
  float cov = dens - (1.0 - uCover);
  float a = smoothstep(0.0, 0.16, cov) * mask;

  // 淡墨勾邊：只在雲團外緣
  float rim = smoothstep(0.0, 0.03, cov) * (1.0 - smoothstep(0.03, 0.08, cov));
  vec3 ink = vec3(0.118, 0.114, 0.106);
  vec3 col = mix(uPaper * 1.03, uPaper * 0.93, smoothstep(0.3, 0.0, cov));
  col = mix(col, mix(uPaper, ink, 0.45), rim * 0.7 * mask);

  // 與地形軟交界
  vec2 suv = gl_FragCoord.xy / uResolution;
  float d = texture2D(tDepth, suv).x;
  float sceneZ = (uNear * uFar) / (uFar - d * (uFar - uNear));
  float soft = smoothstep(0.0, 18.0, sceneZ - vViewZ);
  // 太靠近鏡頭時淡出，穿雲時不會撞到一片平面
  float nearFade = smoothstep(6.0, 40.0, vViewZ);

  a *= soft * nearFade * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(col, a);
}
`;

export interface CloudLayer {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  /** 畫質設為「低」時可以省掉的那幾層 */
  optional?: boolean;
}

export function createCloudLayer(opts: {
  y: number; center: THREE.Vector2; radius: number; scale: number; cover: number;
  opacity?: number; wind?: THREE.Vector2; depth: THREE.DepthTexture;
  resolution: THREE.Vector2; camera: THREE.PerspectiveCamera;
}): CloudLayer {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tDepth: { value: opts.depth },
      uResolution: { value: opts.resolution },
      uNear: { value: opts.camera.near },
      uFar: { value: opts.camera.far },
      uPaper: inkGlobals.uPaper,
      uTime: inkGlobals.uTime,
      uCenter: { value: opts.center },
      uRadius: { value: opts.radius },
      uScale: { value: opts.scale },
      uCover: { value: opts.cover },
      uOpacity: { value: opts.opacity ?? 1 },
      uWind: { value: opts.wind ?? new THREE.Vector2(0.02, 0.008) },
    },
    vertexShader: vert,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
  });
  const geo = new THREE.PlaneGeometry(opts.radius * 2, opts.radius * 2, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(opts.center.x, opts.y, opts.center.y);
  mesh.layers.set(LAYER_FX);
  mesh.frustumCulled = false;
  return { mesh, material };
}

/** 建立雲海與山腰雲帶；回傳全部，主程式負責排序（由遠到近） */
export function createClouds(depth: THREE.DepthTexture, resolution: THREE.Vector2, camera: THREE.PerspectiveCamera): CloudLayer[] {
  const layers: CloudLayer[] = [];
  // 遠方雲海（世界邊緣下沉處）
  layers.push(createCloudLayer({ y: -18, center: new THREE.Vector2(0, 0), radius: 1400, scale: 0.006, cover: 0.78, depth, resolution, camera }));
  // 山腰雲帶（遠山）
  const bands: [number, number, number, number, number][] = [
    [-200, -150, 70, 180, 0.42],
    [210, -180, 80, 180, 0.42],
  ];
  for (const [x, z, y, r, cover] of bands) {
    layers.push({ ...createCloudLayer({ y, center: new THREE.Vector2(x, z), radius: r, scale: 0.014, cover, opacity: 0.92, depth, resolution, camera }), optional: true });
  }
  // 主峰四周的雲海（第四章）：三層疊出厚度，雲面在 SEA_Y 上下；谷內看上去是一片雲頂
  const seaC = new THREE.Vector2(30, -365);
  layers.push(createCloudLayer({ y: SEA_Y - 6, center: seaC, radius: 330, scale: 0.008, cover: 0.82, opacity: 0.97, depth, resolution, camera, wind: new THREE.Vector2(0.012, 0.004) }));
  layers.push(createCloudLayer({ y: SEA_Y, center: seaC, radius: 320, scale: 0.013, cover: 0.5, opacity: 0.95, depth, resolution, camera }));
  layers.push({ ...createCloudLayer({ y: SEA_Y + 6, center: seaC, radius: 300, scale: 0.02, cover: 0.32, opacity: 0.9, depth, resolution, camera, wind: new THREE.Vector2(0.03, 0.01) }), optional: true });
  // 峰頂四周的一圈薄雲（終章）
  layers.push(createCloudLayer({ y: SUMMIT.y - 24, center: new THREE.Vector2(SUMMIT.x, SUMMIT.z - 20), radius: 150, scale: 0.02, cover: 0.36, opacity: 0.8, depth, resolution, camera }));
  layers.forEach((l, i) => (l.mesh.renderOrder = i));
  return layers;
}
