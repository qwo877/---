import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeInkMaterial, inkGlobals } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { LAYER_FX } from '../render/postfx';
import { addBox, addCyl } from './colliders';
import { makeRockBox, rockMat } from './rock';
import { paint } from './pine';
import { mulberry32 } from '../util/noise';
import { gameWorld, services } from '../gameplay/world';
import { terrainHeight } from './terrain';

const talismanMat = makeInkMaterial({ base: PALETTE.gold, accent: 1, emissive: 0.3, stroke: 0 });

/** 一張金符（貼在可壁行的崖面上）；yaw = 符面朝向 */
export function talisman(group: THREE.Group, x: number, y: number, z: number, yaw: number) {
  const tal = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.6, 0.04), talismanMat);
  tal.position.set(x, y, z);
  tal.rotation.set((Math.sin(x * 3 + z) - 0.5) * 0.06, yaw, (Math.cos(z * 2) - 0.5) * 0.1);
  group.add(tal);
}

/** 可壁行的石壁：薄而高的岩板，兩面貼金色符籙表示「可以跑」 */
export function runWall(group: THREE.Group, x: number, z: number, len: number, yaw: number, top: number, bottom: number, thick = 0.8) {
  const h = top - bottom;
  const m = new THREE.Mesh(makeRockBox(thick, h, len, Math.floor(x * 7 + z)), rockMat);
  m.position.set(x, bottom + h / 2, z);
  m.rotation.y = yaw;
  group.add(m);
  for (const s of [-1, 1]) {
    for (let i = 0; i < Math.floor(len / 2.2); i++) {
      const tal = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.6, 0.26), talismanMat);
      tal.position.set(s * (thick / 2 + 0.03), top - 1.4 - (i % 2) * 0.5, -len / 2 + 1.1 + i * 2.2);
      m.add(tal);
      tal.position.y -= bottom + h / 2; // 轉成相對岩板中心
    }
  }
  const c = addBox(new THREE.Vector3(x, bottom + h / 2, z), new THREE.Vector3(thick, h, len), -yaw);
  c.runnable = true;
  c.noGrab = true;
  return c;
}

/** 竹子幾何：一節節竹竿＋頂上竹葉 */
function bambooGeometry(seed: number, h: number): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const nodes = Math.round(h / 1.2);
  for (let i = 0; i < nodes; i++) {
    const seg = new THREE.CylinderGeometry(0.09, 0.1, 1.16, 6);
    seg.translate(0, i * 1.2 + 0.58, 0);
    parts.push(paint(seg, (_x, y) => 0.62 - (y / h) * 0.12));
    const ring = new THREE.CylinderGeometry(0.11, 0.11, 0.05, 6);
    ring.translate(0, i * 1.2 + 1.18, 0);
    parts.push(paint(ring, () => 0.3));
  }
  // 竹葉：幾束細長三角，像「个」「介」字的撇
  const pos: number[] = [];
  for (let k = 0; k < 9; k++) {
    const y = h * (0.6 + rnd() * 0.4);
    const a = rnd() * Math.PI * 2;
    for (let l = 0; l < 4; l++) {
      const aa = a + (l - 1.5) * 0.45;
      const L = 0.7 + rnd() * 0.4;
      const bx = Math.cos(aa) * 0.1, bz = Math.sin(aa) * 0.1;
      const tx = Math.cos(aa) * L, tz = Math.sin(aa) * L;
      const px = -Math.sin(aa) * 0.06, pz = Math.cos(aa) * 0.06;
      pos.push(bx - px, y, bz - pz, bx + px, y, bz + pz, tx, y - L * 0.45, tz);
    }
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaves.computeVertexNormals();
  parts.push(paint(leaves, () => 0.18));
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

/** 竹林：實例化竹子，每根都有碰撞 */
export function bambooGrove(group: THREE.Group, count: number, seed: number, area: [number, number, number, number],
  groundY: (x: number, z: number) => number, accept: (x: number, z: number) => boolean) {
  const mat = makeInkMaterial({ vertexColors: true, stroke: 0.2, strokeScale: 6, side: THREE.DoubleSide, lift: 0.12 });
  const geos = [bambooGeometry(seed, 9), bambooGeometry(seed + 5, 11)];
  const rnd = mulberry32(seed);
  const lists: THREE.Matrix4[][] = [[], []];
  for (let t = 0; t < count * 20 && lists[0].length + lists[1].length < count; t++) {
    const x = area[0] + rnd() * (area[1] - area[0]), z = area[2] + rnd() * (area[3] - area[2]);
    if (!accept(x, z)) continue;
    const y = groundY(x, z);
    const s = 0.8 + rnd() * 0.5;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.08, rnd() * 6.28, (rnd() - 0.5) * 0.08));
    lists[rnd() < 0.5 ? 0 : 1].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.1, z), q, new THREE.Vector3(1, s, 1)));
    addCyl(x, z, 0.14, y - 1, y + 9 * s);
  }
  lists.forEach((l, i) => {
    const im = new THREE.InstancedMesh(geos[i], mat, l.length);
    l.forEach((m, j) => im.setMatrixAt(j, m));
    im.frustumCulled = false;
    group.add(im);
  });
}

const fallVert = /* glsl */ `
varying vec2 vUv;
varying float vViewZ;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;
const fallFrag = /* glsl */ `
uniform float uTime;
uniform vec3 uPaper;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
varying vec2 vUv;
varying float vViewZ;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  // 一道道往下流的白練，邊緣淡墨
  float x = vUv.x * 9.0;
  float flow = vn(vec2(x, vUv.y * 2.5 + uTime * 2.2)) * 0.6 + vn(vec2(x * 2.3, vUv.y * 6.0 + uTime * 3.4)) * 0.4;
  float streak = smoothstep(0.35, 0.75, flow);
  float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
  vec3 ink = vec3(0.118, 0.114, 0.106);
  vec3 col = mix(mix(uPaper, ink, 0.35), uPaper * 1.04, streak);
  float a = (0.55 + streak * 0.45) * edge;
  vec2 suv = gl_FragCoord.xy / uResolution;
  float d = texture2D(tDepth, suv).x;
  float sceneZ = (uNear * uFar) / (uFar - d * (uFar - uNear));
  a *= smoothstep(0.0, 1.5, sceneZ - vViewZ);
  if (a < 0.02) discard;
  gl_FragColor = vec4(col, a);
}
`;

export interface FxRefs { depth: THREE.DepthTexture; resolution: THREE.Vector2; camera: THREE.PerspectiveCamera; }

function fxUniforms(fx: FxRefs) {
  return {
    uTime: inkGlobals.uTime, uPaper: inkGlobals.uPaper, tDepth: { value: fx.depth }, uResolution: { value: fx.resolution },
    uNear: { value: fx.camera.near }, uFar: { value: fx.camera.far },
  };
}

/**
 * 瀑布：一片流動的白練。(x, z, top) 是崖口（水離開崖緣處），
 * 水往 yaw 方向拋出、沿拋物線落下，底部離崖口 arc 遠；底部有水霧。
 */
export function waterfall(scene: THREE.Scene, o: {
  x: number; z: number; width: number; top: number; bottom: number; yaw: number; arc?: number; mist?: number;
}, fx: FxRefs) {
  const h = o.top - o.bottom;
  const arc = o.arc ?? 1.5;
  const geo = new THREE.PlaneGeometry(o.width, h, 1, 16);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + h / 2) / h; // 0 底、1 頂
    p.setZ(i, Math.sqrt(Math.max(0, 1 - t)) * arc);
  }
  const mat = new THREE.ShaderMaterial({
    uniforms: fxUniforms(fx),
    vertexShader: fallVert, fragmentShader: fallFrag, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(o.x, o.bottom + h / 2, o.z);
  m.rotation.y = o.yaw;
  m.layers.set(LAYER_FX);
  m.renderOrder = 20;
  scene.add(m);
  const fx2 = Math.sin(o.yaw), fz2 = Math.cos(o.yaw);
  const mistAt = new THREE.Vector3(o.x + fx2 * arc, o.bottom + 0.4, o.z + fz2 * arc);
  const rate = o.mist ?? 14;
  gameWorld.updatables.push({
    update(dt: number) {
      if (rate > 0 && Math.random() < dt * rate) {
        const q = mistAt.clone();
        const s = (Math.random() - 0.5) * o.width;
        q.x += fz2 * s;
        q.z -= fx2 * s;
        services.burst(q, 1, { color: '#e9e4d8', speed: 1.4, size: 0.5, grav: -0.6, life: 1.6, up: 0.6 });
      }
    },
  });
  return m;
}

const waterVert = /* glsl */ `
varying vec2 vUv;
varying float vViewZ;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;
const waterFrag = /* glsl */ `
uniform float uTime;
uniform vec3 uPaper;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
uniform float uFlow;
uniform float uEdge;
varying vec2 vUv;
varying float vViewZ;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  // 淡墨水面＋順流的白色水紋（細長、像飛白）
  vec2 p = vec2(vUv.x * 3.0, vUv.y);
  float r1 = vn(vec2(p.x * 1.4, p.y * 1.2 + uTime * uFlow));
  float r2 = vn(vec2(p.x * 3.3 + 7.0, p.y * 3.1 + uTime * uFlow * 1.8));
  float ripple = smoothstep(0.58, 0.82, r1 * 0.6 + r2 * 0.4);
  float dark = smoothstep(0.62, 0.85, vn(vec2(p.x * 2.1 + 3.0, p.y * 0.8 + uTime * uFlow * 0.6)));
  vec3 ink = vec3(0.118, 0.114, 0.106);
  vec3 water = mix(uPaper * vec3(0.84, 0.9, 0.91), ink, 0.1 + dark * 0.12);
  vec3 col = mix(water, uPaper * 1.03, ripple * 0.85);
  float edge = mix(1.0, smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x), uEdge);
  float a = (0.78 + ripple * 0.2) * mix(0.45, 1.0, edge);
  vec2 suv = gl_FragCoord.xy / uResolution;
  float d = texture2D(tDepth, suv).x;
  float sceneZ = (uNear * uFar) / (uFar - d * (uFar - uNear));
  a *= smoothstep(0.0, 0.12, sceneZ - vViewZ);
  if (a < 0.02) discard;
  gl_FragColor = vec4(col, a);
}
`;

function waterMat(fx: FxRefs, flow: number, edge: number) {
  return new THREE.ShaderMaterial({
    uniforms: { ...fxUniforms(fx), uFlow: { value: flow }, uEdge: { value: edge } },
    vertexShader: waterVert, fragmentShader: waterFrag, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
}

/**
 * 溪流水面：沿折線的帶狀面，uv.y 順流遞減（水紋往下游流）。
 * 會自己找出崖口（地面低於 level − 1.2 處）在那裡收尾，回傳崖口位置與流向。
 */
export function creekSurface(scene: THREE.Scene, pts: [number, number][], hw0: number, hw1: number, y: number, fx: FxRefs, level: number) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, y, z)), false, 'centripetal');
  let endAt = 1;
  for (let u = 0.4; u <= 1; u += 0.002) {
    const c = curve.getPointAt(u);
    if (terrainHeight(c.x, c.z) < level - 1.2) { endAt = u; break; }
  }
  const lip = curve.getPointAt(endAt);
  const dir = curve.getTangentAt(endAt).setY(0).normalize();
  const total = curve.getLength() * endAt;
  const n = Math.max(8, Math.ceil(total / 0.35));
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const tan = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const u = (i / n) * endAt;
    const c = curve.getPointAt(u);
    curve.getTangentAt(u, tan);
    const nx = -tan.z, nz = tan.x;
    const l = Math.hypot(nx, nz) || 1;
    const hw = hw0 + (hw1 - hw0) * (i / n) + 0.3;
    pos.push(c.x + (nx / l) * hw, y, c.z + (nz / l) * hw, c.x - (nx / l) * hw, y, c.z - (nz / l) * hw);
    const v = (total * (1 - i / n)) / 2.2;
    uv.push(0, v, 1, v);
    if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, waterMat(fx, 1.1, 1));
  m.layers.set(LAYER_FX);
  m.renderOrder = 19;
  m.frustumCulled = false;
  scene.add(m);
  return { curve, lip, dir };
}

/** 水潭水面 */
export function pondSurface(scene: THREE.Scene, x: number, z: number, r: number, y: number, fx: FxRefs) {
  const geo = new THREE.CircleGeometry(r, 28);
  geo.rotateX(-Math.PI / 2);
  // uv 用世界座標（水紋緩緩漂）
  const p = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 0.25, -p.getZ(i) * 0.35);
  const m = new THREE.Mesh(geo, waterMat(fx, 0.25, 0));
  m.position.set(x, y, z);
  m.layers.set(LAYER_FX);
  m.renderOrder = 19;
  scene.add(m);
}

const swordMat = makeInkMaterial({ base: '#5c5953', stroke: 0, lift: 0.1 });

/** 劍冢：滿地插著的古劍 */
export function swordField(group: THREE.Group, cx: number, cz: number, rx: number, rz: number, y: number, count: number, seed: number,
  keepOut: (x: number, z: number) => boolean) {
  const blade = new THREE.BoxGeometry(0.06, 1.3, 0.015);
  blade.translate(0, 0.45, 0);
  const guard = new THREE.BoxGeometry(0.26, 0.05, 0.06);
  guard.translate(0, 1.12, 0);
  const grip = new THREE.CylinderGeometry(0.022, 0.022, 0.28, 5);
  grip.translate(0, 1.3, 0);
  const geo = mergeGeometries([blade.toNonIndexed(), guard.toNonIndexed(), grip.toNonIndexed()].map((g) => { g.deleteAttribute('uv'); return g; }))!;
  const im = new THREE.InstancedMesh(geo, swordMat, count);
  const rnd = mulberry32(seed);
  let k = 0;
  for (let t = 0; t < count * 10 && k < count; t++) {
    const x = cx + (rnd() * 2 - 1) * rx, z = cz + (rnd() * 2 - 1) * rz;
    if (keepOut(x, z)) continue;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.6, rnd() * 6.28, (rnd() - 0.5) * 0.6));
    const sc = 0.8 + rnd() * 0.5;
    im.setMatrixAt(k++, new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.3, z), q, new THREE.Vector3(1, sc, 1)));
    // 細碰撞：走過劍叢會被劍身擋開，不會穿模
    addCyl(x, z, 0.07, y - 0.5, y - 0.3 + 1.4 * sc).noGrab = true;
  }
  im.count = k;
  im.frustumCulled = false;
  group.add(im);
}
