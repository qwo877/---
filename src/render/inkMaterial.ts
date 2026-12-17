import * as THREE from 'three';
import { PALETTE } from './palette';

/** 全域共享的水墨參數（時辰切換時只改這裡） */
export const inkGlobals = {
  uSunDir: { value: new THREE.Vector3(-0.5, 0.75, -0.45).normalize() },
  uPaper: { value: PALETTE.paper.clone() },
  uFogNear: { value: 60 },
  uFogFar: { value: 520 },
  uMistHeight: { value: 6 },
  uTime: { value: 0 },
  /** 角色位置：草被人撥開 */
  uPlayerPos: { value: new THREE.Vector3(0, -999, 0) },
};

const vert = /* glsl */ `
uniform float uSway;
uniform float uTime;
uniform vec3 uPlayerPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vColor;
varying float vViewDist;

void main() {
  vec4 local = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    n = mat3(instanceMatrix) * n;
  #endif
  vec4 world = modelMatrix * local;
  // 草葉隨風擺動：越靠上擺得越多
  if (uSway > 0.0) {
    float hgt = max(position.y, 0.0);
    float ph = world.x * 0.31 + world.z * 0.23;
    float w = sin(uTime * 1.7 + ph) * 0.65 + sin(uTime * 2.9 + ph * 1.9) * 0.35;
    world.xz += vec2(0.85, 0.45) * (w + 0.35) * uSway * hgt * hgt;
    // 人走過時往兩旁撥開、壓低
    vec2 dp = world.xz - uPlayerPos.xz;
    float dd = length(dp);
    float push = (1.0 - smoothstep(0.25, 1.0, dd)) * (1.0 - smoothstep(1.5, 2.5, abs(world.y - uPlayerPos.y)));
    world.xz += dp / max(dd, 1e-3) * push * hgt * 0.55;
    world.y -= push * hgt * 0.3;
  }
  vWorldPos = world.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * n);
  #ifdef USE_COLOR
    vColor = color;
  #else
    vColor = vec3(1.0);
  #endif
  // 實例顏色（雷海的雲團各自由白轉黑）
  #ifdef USE_INSTANCING_COLOR
    vColor *= instanceColor;
  #endif
  vec4 mv = viewMatrix * world;
  vViewDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const frag = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uPaper;
uniform float uFogNear;
uniform float uFogFar;
uniform float uMistHeight;
uniform float uTime;
uniform vec3 uBase;       // 物件墨色（1 = 白、0 = 焦墨）或點睛色
uniform float uAccent;    // 0 = 純墨色，1 = 保留色相（有靈之物）
uniform float uStroke;    // 皴法筆觸強度
uniform float uStrokeScale;
uniform float uEmissive;  // 自發光（劍光、靈燈）
uniform float uLift;      // 提亮暗部（角色用，較乾淨的動畫感）
uniform float uBrick;     // 石磚鋪地：磚長（公尺），0 = 不鋪
uniform float uBrickRatio;// 磚寬 / 磚長
uniform float uDissolve;  // 若隱若現（天階）：1 = 開
uniform vec3 uPlayerPos;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vColor;
varying float vViewDist;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                 mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                 mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

// 沿坡面方向拉長的筆觸（皴法）：在切平面上做各向異性雜訊
float cunStroke(vec3 p, vec3 n) {
  vec3 up = vec3(0.0, 1.0, 0.0);
  vec3 slopeDir = normalize(up - n * dot(up, n) + 1e-4);
  vec3 side = normalize(cross(n, slopeDir) + 1e-4);
  float a = dot(p, slopeDir) * 0.35;
  float b = dot(p, side) * 2.6;
  float s = noise3(vec3(a, b, dot(p, n) * 0.5));
  s += 0.5 * noise3(vec3(a * 2.1, b * 2.3, 3.7));
  return s / 1.5;
}

void main() {
  vec3 n = normalize(vWorldNormal);
  if (!gl_FrontFacing) n = -n;
  float lam = dot(n, normalize(uSunDir));
  float shade = lam * 0.5 + 0.5;            // half-lambert 0..1
  shade *= mix(0.78, 1.0, smoothstep(-0.2, 0.6, n.y)); // 陡壁較深

  // 皴法筆觸：只在坡面明顯（平地留白），暗部更重
  float steepK = mix(0.18, 1.0, smoothstep(0.08, 0.55, 1.0 - abs(n.y)));
  float strokeAmt = uStroke * steepK;
  float st = cunStroke(vWorldPos * uStrokeScale, n);
  shade += (st - 0.5) * strokeAmt * (1.2 - shade);

  // 墨分五色：分成 4 階並保留軟邊
  float q = shade * 3.0;
  float qi = floor(q);
  float qf = smoothstep(0.42, 0.58, fract(q));
  float tone = (qi + qf) / 3.0;
  tone = clamp(mix(tone, 1.0, uLift), 0.0, 1.0);

  vec3 base = uBase * vColor;
  float lum = dot(base, vec3(0.299, 0.587, 0.114));
  // 純墨：明度 × 光影 → 紙到墨的漸層
  vec3 inkCol = mix(vec3(0.118, 0.114, 0.106), uPaper, clamp(tone * (0.35 + 0.75 * lum), 0.0, 1.0));
  // 點睛色：保留色相，用墨壓暗部
  vec3 accentCol = mix(base * 0.45, mix(base, uPaper, 0.12), smoothstep(0.15, 0.85, tone));
  vec3 col = mix(inkCol, accentCol, uAccent);

  // 飛白：暗部偶爾露出紙色
  float dry = noise3(vWorldPos * vec3(0.9, 6.0, 0.9) * uStrokeScale);
  col = mix(col, uPaper, smoothstep(0.82, 0.95, dry) * (1.0 - tone) * 0.35 * strokeAmt);

  // 石磚：錯縫鋪的磚，每塊深淺略不同，磚縫是一道淡墨
  if (uBrick > 0.0) {
    vec2 sz = vec2(uBrick, uBrick * uBrickRatio);
    vec2 bp = vWorldPos.xz / sz;
    float row = floor(bp.y);
    bp.x += mod(row, 2.0) * 0.5;
    vec2 cell = floor(bp);
    vec2 f = fract(bp);
    float dEdge = min(min(f.x, 1.0 - f.x) * sz.x, min(f.y, 1.0 - f.y) * sz.y);
    float seam = 1.0 - smoothstep(0.012, 0.04, dEdge);
    float tint = (hash(vec3(cell, 7.0)) - 0.5) * 0.07;
    col *= 1.0 + tint;
    col = mix(col, mix(col, vec3(0.118, 0.114, 0.106), 0.55), seam * (0.75 - 0.35 * smoothstep(20.0, 80.0, vViewDist)));
  }

  col += base * uEmissive;

  // 若隱若現：離人越遠越淡、隨時間一陣陣隱去又凝回來；邊緣化成雲氣
  if (uDissolve > 0.5) {
    float dist = distance(vWorldPos, uPlayerPos);
    float pulse = 0.5 + 0.5 * sin(uTime * 1.25 - dist * 0.22 + vWorldPos.y * 0.3);
    float vis = 1.0 - smoothstep(8.0, 30.0, dist) * (0.45 + 0.5 * pulse);
    float n = noise3(vWorldPos * 1.3 + vec3(0.0, uTime * 0.5, uTime * 0.2));
    n = n * 0.7 + 0.3 * noise3(vWorldPos * 4.1 - vec3(uTime * 0.3));
    if (n > vis + 0.02) discard;
    float edge = smoothstep(vis - 0.18, vis + 0.02, n);
    col = mix(col, uPaper * 1.04, edge * 0.85);
  }

  // 距離霧（褪成紙白）＋ 山腰雲氣（低處更白）
  float fog = smoothstep(uFogNear, uFogFar, vViewDist);
  float mist = smoothstep(uMistHeight + 14.0, uMistHeight - 10.0, vWorldPos.y) * 0.55;
  mist *= smoothstep(25.0, 120.0, vViewDist);
  float f = clamp(max(fog, mist) * (1.0 - uEmissive * 0.6), 0.0, 1.0);
  col = mix(col, uPaper, f);

  gl_FragColor = vec4(col, 1.0);
}
`;

export interface InkOptions {
  base?: THREE.ColorRepresentation;
  accent?: number;
  stroke?: number;
  strokeScale?: number;
  emissive?: number;
  lift?: number;
  vertexColors?: boolean;
  side?: THREE.Side;
  /** 隨風擺動幅度（草用；物件需放在不進法線緩衝的圖層，否則描邊會有殘影） */
  sway?: number;
  /** 石磚鋪地：磚長（公尺）與寬長比 */
  brick?: number;
  brickRatio?: number;
  /** 若隱若現（天階）：離人遠的地方一陣陣化成雲氣；物件需放在不進法線緩衝的圖層 */
  dissolve?: boolean;
}

export function makeInkMaterial(opts: InkOptions = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...inkGlobals,
      uBase: { value: new THREE.Color(opts.base ?? '#ffffff') },
      uAccent: { value: opts.accent ?? 0 },
      uStroke: { value: opts.stroke ?? 0.6 },
      uStrokeScale: { value: opts.strokeScale ?? 0.5 },
      uEmissive: { value: opts.emissive ?? 0 },
      uLift: { value: opts.lift ?? 0 },
      uSway: { value: opts.sway ?? 0 },
      uBrick: { value: opts.brick ?? 0 },
      uBrickRatio: { value: opts.brickRatio ?? 0.5 },
      uDissolve: { value: opts.dissolve ? 1 : 0 },
    },
    vertexShader: vert,
    fragmentShader: frag,
    vertexColors: opts.vertexColors ?? false,
    side: opts.side ?? THREE.FrontSide,
  });
}
