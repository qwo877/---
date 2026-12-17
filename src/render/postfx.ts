import * as THREE from 'three';
import { inkGlobals } from './inkMaterial';

/** 圖層約定 */
export const LAYER_WORLD = 0;     // 不透明世界：參與描邊
export const LAYER_FX = 1;        // 雲、霧、粒子：合成後再畫，讀深度做軟交界
export const LAYER_SKY = 3;       // 天空：只進顏色，不進法線

const quadVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const compositeFrag = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tNormal;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
uniform vec3 uPaper;
uniform float uLine;
uniform float uInvert;
varying vec2 vUv;

float linDepth(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return (uNear * uFar) / (uFar - d * (uFar - uNear));
}
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}

void main() {
  vec3 col = texture2D(tColor, vUv).rgb;
  float dc = linDepth(vUv);

  // 筆壓：用螢幕空間低頻雜訊讓線寬抖動
  vec2 px = 1.0 / uResolution;
  float pressure = vnoise(vUv * uResolution / 90.0);
  float w = mix(0.7, 1.9, pressure);
  vec2 o = px * w;

  float dl = linDepth(vUv - vec2(o.x, 0.0));
  float dr = linDepth(vUv + vec2(o.x, 0.0));
  float dd = linDepth(vUv - vec2(0.0, o.y));
  float du = linDepth(vUv + vec2(0.0, o.y));
  float lap = abs(dl + dr - 2.0 * dc) + abs(du + dd - 2.0 * dc);
  float edgeD = smoothstep(0.035, 0.12, lap / max(dc, 0.001));
  // 背景（天空）與物體的交界一定要有線
  float far = step(uFar * 0.98, dc);
  float farN = step(uFar * 0.98, min(min(dl, dr), min(dd, du)));
  edgeD = max(edgeD, abs(far - farN));

  vec3 nc = texture2D(tNormal, vUv).xyz * 2.0 - 1.0;
  vec3 nl = texture2D(tNormal, vUv - vec2(o.x, 0.0)).xyz * 2.0 - 1.0;
  vec3 nr = texture2D(tNormal, vUv + vec2(o.x, 0.0)).xyz * 2.0 - 1.0;
  vec3 nd = texture2D(tNormal, vUv - vec2(0.0, o.y)).xyz * 2.0 - 1.0;
  vec3 nu = texture2D(tNormal, vUv + vec2(0.0, o.y)).xyz * 2.0 - 1.0;
  float nEdge = (1.0 - dot(nc, nl)) + (1.0 - dot(nc, nr)) + (1.0 - dot(nc, nd)) + (1.0 - dot(nc, nu));
  float edgeN = smoothstep(0.35, 0.9, nEdge) * (1.0 - far);

  float edge = max(edgeD, edgeN * 0.8);
  // 遠處線條淡化（遠山淡）
  float distFade = 1.0 - smoothstep(60.0, 650.0, dc) * 0.85;
  // 乾筆：線條偶有斷續
  float dry = smoothstep(0.15, 0.5, vnoise(vUv * uResolution / 6.0 + pressure * 13.0));
  edge *= distFade * mix(0.55, 1.0, dry) * uLine;
  vec3 ink = vec3(0.118, 0.114, 0.106);
  col = mix(col, ink, clamp(edge, 0.0, 0.92));

  // 宣紙纖維與暈染
  float fiber = vnoise(vUv * uResolution / 2.5) * 0.6 + vnoise(vUv * uResolution / 14.0) * 0.4;
  col *= mix(0.95, 1.03, fiber);
  // 四周微微泛黃、壓暗，像舊畫卷
  vec2 c = vUv - 0.5;
  float vig = smoothstep(0.35, 0.85, length(c * vec2(1.1, 1.0)));
  col = mix(col, col * vec3(0.86, 0.8, 0.7), vig * 0.55);

  // 打擊幀：黑白反相（墨變紙、紙變墨）
  vec3 inv = (uPaper + ink) - col;
  col = mix(col, inv, uInvert);

  gl_FragColor = vec4(col, 1.0);
}
`;

export class InkPipeline {
  readonly rtScene: THREE.WebGLRenderTarget;
  readonly rtNormal: THREE.WebGLRenderTarget;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private composite: THREE.ShaderMaterial;
  private normalMat = new THREE.MeshNormalMaterial();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
  ) {
    const depth = new THREE.DepthTexture(1, 1);
    depth.type = THREE.UnsignedIntType;
    this.rtScene = new THREE.WebGLRenderTarget(1, 1, { depthTexture: depth, samples: 0 });
    this.rtNormal = new THREE.WebGLRenderTarget(1, 1);
    this.composite = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.rtScene.texture },
        tDepth: { value: depth },
        tNormal: { value: this.rtNormal.texture },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
        uPaper: inkGlobals.uPaper,
        uLine: { value: 1 },
        uInvert: { value: 0 },
      },
      vertexShader: quadVert,
      fragmentShader: compositeFrag,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.composite);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  /** 描邊濃淡（畫質設定） */
  set lines(v: number) { this.composite.uniforms.uLine.value = v; }

  /** 打擊幀強度 0..1 */
  set invert(v: number) { this.composite.uniforms.uInvert.value = v; }

  get depthTexture(): THREE.DepthTexture {
    return this.rtScene.depthTexture as THREE.DepthTexture;
  }

  setSize(w: number, h: number, pixelRatio: number) {
    const W = Math.floor(w * pixelRatio), H = Math.floor(h * pixelRatio);
    this.rtScene.setSize(W, H);
    this.rtNormal.setSize(W, H);
    (this.composite.uniforms.uResolution.value as THREE.Vector2).set(W, H);
  }

  render() {
    const r = this.renderer, cam = this.camera;
    this.composite.uniforms.uNear.value = cam.near;
    this.composite.uniforms.uFar.value = cam.far;
    r.autoClear = true;

    // 1. 顏色＋深度（世界與天空）
    cam.layers.set(LAYER_WORLD);
    cam.layers.enable(LAYER_SKY);
    r.setRenderTarget(this.rtScene);
    r.setClearColor(inkGlobals.uPaper.value, 1);
    r.render(this.scene, cam);

    // 2. 法線（只有世界）
    cam.layers.set(LAYER_WORLD);
    this.scene.overrideMaterial = this.normalMat;
    r.setRenderTarget(this.rtNormal);
    r.setClearColor(0x8080ff, 1);
    r.render(this.scene, cam);
    this.scene.overrideMaterial = null;

    // 3. 合成描邊到畫面
    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCam);

    // 4. 雲霧粒子疊上（自行讀深度做遮擋）
    r.autoClear = false;
    cam.layers.set(LAYER_FX);
    r.render(this.scene, cam);
    r.autoClear = true;
    cam.layers.set(LAYER_WORLD);
  }
}
