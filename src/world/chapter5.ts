import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeInkMaterial } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { LAYER_FX, LAYER_SKY } from '../render/postfx';
import { addBox, addCyl, type BoxCollider } from './colliders';
import { SUMMIT } from './terrain';
import { floatIsland } from './islands';
import { plantPines } from './props';
import { terrainHeight } from './terrain';
import { ISLES } from './chapter4';
import { createCloudLayer } from './clouds';
import type { FxRefs } from './scenery2';
import { Lantern, TriggerZone, Dummy, Bell } from '../gameplay/mechanisms';
import { NoFlyZone } from '../gameplay/mechanisms3';
import { cloudPuffs } from '../gameplay/thunder';
import { Disciple, type Activity } from '../gameplay/disciple';
import { ChildNPC } from '../gameplay/npc';
import { PoemSpot } from '../gameplay/poemSpots';
import { gameWorld, services, type AttackInfo, type Hittable, type Interactable, type Updatable } from '../gameplay/world';

const V = THREE.Vector3;

const jadeMat = makeInkMaterial({ base: '#f5f3ec', stroke: 0.12, strokeScale: 1.1, lift: 0.42 });
const jadeDarkMat = makeInkMaterial({ base: '#cfccc2', stroke: 0.15, strokeScale: 1.1, lift: 0.3 });
const redMat = makeInkMaterial({ base: PALETTE.vermilion, accent: 1, stroke: 0.08, lift: 0.08 });
const deepRedMat = makeInkMaterial({ base: '#8f2a24', accent: 1, stroke: 0.1, lift: 0.05 });
const goldMat = makeInkMaterial({ base: PALETTE.gold, accent: 1, emissive: 0.15, stroke: 0 });
const tileMat = makeInkMaterial({ base: '#403d39', stroke: 0.45, strokeScale: 3.5, side: THREE.DoubleSide });
const plasterMat = makeInkMaterial({ base: '#f6f2e8', stroke: 0.08, strokeScale: 2, lift: 0.4 });
const latticeMat = makeInkMaterial({ base: '#4a3d35', stroke: 0.1 });
const paperMat = makeInkMaterial({ base: '#f3ecdc', stroke: 0, lift: 0.5 });
const tealMat = makeInkMaterial({ base: '#4f7471', accent: 0.75, stroke: 0.1, lift: 0.12 });
const bronzeMat = makeInkMaterial({ base: '#8a7a55', accent: 0.6, stroke: 0.25, strokeScale: 5 });
const inkMat = makeInkMaterial({ base: '#2a2826', stroke: 0 });
const woodMat = makeInkMaterial({ base: '#8f8574', stroke: 0.3, strokeScale: 3, lift: 0.12 });
const craneMat = makeInkMaterial({ base: '#fbfaf6', stroke: 0, lift: 0.6, side: THREE.DoubleSide });
const craneInkMat = makeInkMaterial({ base: '#232120', stroke: 0, side: THREE.DoubleSide });
/** 廣場的石磚（錯縫鋪）與御道的大石板 */
const pavingMat = makeInkMaterial({ base: '#ece8de', stroke: 0.08, strokeScale: 1.2, lift: 0.38, brick: 0.95, brickRatio: 0.5 });
const slabMat = makeInkMaterial({ base: '#f4f1e9', stroke: 0.08, strokeScale: 1.2, lift: 0.42, brick: 1.5, brickRatio: 1 });
/** 天階：若隱若現（離人遠的地方一陣陣化成雲氣） */
const stairJadeMat = makeInkMaterial({ base: '#f5f3ec', stroke: 0.12, strokeScale: 1.1, lift: 0.42, dissolve: true });

/** 把幾何體擺到位置／朝向後回傳（合併用） */
function placed(geo: THREE.BufferGeometry, x: number, y: number, z: number, rotY = 0, rotX = 0, rotZ = 0) {
  const m = new THREE.Matrix4().compose(new V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ, 'YXZ')), new V(1, 1, 1));
  return geo.applyMatrix4(m);
}

/** 同一種材質的零件都合併成一個網格 */
class Parts {
  private by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(mat: THREE.Material, geo: THREE.BufferGeometry) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const list = this.by.get(mat) ?? [];
    list.push(g);
    this.by.set(mat, list);
  }
  build(parent: THREE.Object3D) {
    for (const [mat, list] of this.by) parent.add(new THREE.Mesh(mergeGeometries(list)!, mat));
  }
}

/**
 * 飛簷屋頂：四面坡往上收成一條屋脊，坡面內凹、四角起翹。
 * w × d 是簷口外緣，h 是屋脊高；原點在簷口中心。
 */
export function roofGeometry(w: number, d: number, h: number, lift = 0.9, ridge = -1): THREE.BufferGeometry {
  const N = 40, M = 8;
  const rx = ridge >= 0 ? ridge : Math.max(0.05, (w - d) / 2);
  const pos: number[] = [];
  for (let j = 0; j <= M; j++) {
    const t = j / M;
    const hx = THREE.MathUtils.lerp(w / 2, rx, Math.pow(t, 0.85));
    const hz = THREE.MathUtils.lerp(d / 2, 0.06, Math.pow(t, 0.85));
    const y = h * Math.pow(t, 1.55);
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * Math.PI * 2 + Math.PI / 4;
      const c = Math.cos(a), s = Math.sin(a);
      const m = Math.max(Math.abs(c), Math.abs(s));
      const ux = c / m, uz = s / m;
      // 四角起翹：越靠角、越靠簷口翹得越高，也略往外伸
      const corner = Math.pow(Math.min(Math.abs(c), Math.abs(s)) / m, 3);
      const eave = Math.pow(1 - t, 4);
      const flare = 1 + 0.07 * corner * eave;
      pos.push(ux * hx * flare, y + lift * corner * eave, uz * hz * flare);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < M; j++) {
    for (let k = 0; k < N; k++) {
      const a = j * (N + 1) + k, b = a + 1, c = a + N + 1, e = c + 1;
      idx.push(a, c, b, b, c, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** 屋頂上某一點（u, v ∈ [-1,1] 是簷口方框上的位置，t 0 = 簷口、1 = 屋脊），和 roofGeometry 同一套算法 */
function roofPoint(w: number, d: number, h: number, lift: number, ridge: number, u: number, v: number, t: number) {
  const rx = ridge >= 0 ? ridge : Math.max(0.05, (w - d) / 2);
  const hx = THREE.MathUtils.lerp(w / 2, rx, Math.pow(t, 0.85));
  const hz = THREE.MathUtils.lerp(d / 2, 0.06, Math.pow(t, 0.85));
  const m = Math.max(Math.abs(u), Math.abs(v));
  const corner = Math.pow(Math.min(Math.abs(u), Math.abs(v)) / m, 3);
  const eave = Math.pow(1 - t, 4);
  const flare = 1 + 0.07 * corner * eave;
  return new V((u / m) * hx * flare, h * Math.pow(t, 1.55) + lift * corner * eave, (v / m) * hz * flare);
}

/**
 * 屋頂的細節：簷口一圈瓦當、四條戧脊上的走獸、四角翹起的仙人。
 * oy 是屋頂原點的高度（在殿宇本地座標）。
 */
function roofDetails(parts: Parts, w: number, d: number, h: number, lift: number, ridge: number, oy: number) {
  // 瓦當：沿簷口方框每 0.42 公尺一個，朝外
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
    const len = nz !== 0 ? w : d;
    const n = Math.max(2, Math.floor(len / 0.42));
    for (let i = 1; i < n; i++) {
      const s = (i / n) * 2 - 1;
      const u = nz !== 0 ? s : nx, v = nz !== 0 ? nz : s;
      const p = roofPoint(w, d, h, lift, ridge, u, v, 0);
      const disc = new THREE.CylinderGeometry(0.1, 0.1, 0.07, 8).rotateX(Math.PI / 2).rotateY(Math.atan2(nx, nz));
      parts.add(inkMat, disc.translate(p.x, p.y + oy - 0.04, p.z));
    }
  }
  // 戧脊走獸：每個角三隻小獸，沿著戧脊往上排
  for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    for (let k = 0; k < 3; k++) {
      const p = roofPoint(w, d, h, lift, ridge, u, v, 0.07 + k * 0.07);
      parts.add(inkMat, new THREE.SphereGeometry(0.14 - k * 0.015, 6, 5).scale(0.8, 1.15, 1).translate(p.x, p.y + oy + 0.16, p.z));
    }
    const tip = roofPoint(w, d, h, lift, ridge, u, v, 0);
    parts.add(inkMat, new THREE.ConeGeometry(0.1, 0.42, 5).translate(tip.x, tip.y + oy + 0.22, tip.z));
  }
}

/** 斗拱：沿著柱網外圈一組一組的拱，上漆青綠（彩畫） */
function brackets(parts: Parts, W: number, D: number, y: number, spacing = 0.95) {
  const ring: [number, number][] = [];
  for (const [nz] of [[1], [-1]] as const) {
    const n = Math.max(2, Math.round(W / spacing));
    for (let i = 0; i <= n; i++) ring.push([-W / 2 + (i / n) * W, nz * D / 2]);
  }
  for (const [nx] of [[1], [-1]] as const) {
    const n = Math.max(2, Math.round(D / spacing));
    for (let i = 1; i < n; i++) ring.push([nx * W / 2, -D / 2 + (i / n) * D]);
  }
  for (const [x, z] of ring) {
    parts.add(tealMat, new THREE.BoxGeometry(0.26, 0.16, 0.26).translate(x, y, z));
    parts.add(tealMat, new THREE.BoxGeometry(0.46, 0.12, 0.2).translate(x, y + 0.14, z));
    parts.add(deepRedMat, new THREE.BoxGeometry(0.16, 0.1, 0.42).translate(x, y + 0.26, z));
  }
}

/** 匾額：深色底、金字 */
function plaque(text: string, w: number, h: number): THREE.Mesh {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = Math.round(512 * (h / w));
  const c = cv.getContext('2d')!;
  c.fillStyle = '#25242b';
  c.fillRect(0, 0, cv.width, cv.height);
  c.strokeStyle = '#d9a93f';
  c.lineWidth = 10;
  c.strokeRect(12, 12, cv.width - 24, cv.height - 24);
  c.fillStyle = '#e2b54a';
  const fs = Math.min(cv.height * 0.62, (cv.width * 0.86) / text.length);
  c.font = `700 ${fs}px "LXGW WenKai TC", "DFKai-SB", "KaiTi", serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, cv.width / 2, cv.height / 2 + fs * 0.04);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.18), [
    goldMat, goldMat, goldMat, goldMat, new THREE.MeshBasicMaterial({ map: tex }), goldMat,
  ]);
  return m;
}

/**
 * 殿宇：台基與台階、柱礎朱柱、格扇門（木格糊紙）、額枋彩畫、斗拱、飛簷（瓦當、走獸）、匾額。
 * tiers = 2 是重簷（上面再一層）。原點在台基頂面中心，正面朝 +z。
 */
function hall(g: THREE.Group, x: number, y: number, z: number, yaw: number, W: number, D: number, name: string, tiers = 2, base = 1.3) {
  const h = new THREE.Group();
  const P = new Parts();
  P.add(jadeMat, new THREE.BoxGeometry(W + 4, base, D + 4).translate(0, -base / 2, 0));
  const steps = Math.max(2, Math.round(base / 0.32));
  for (let i = 0; i < steps; i++) {
    P.add(jadeDarkMat, new THREE.BoxGeometry(Math.min(6, W * 0.5), base / steps, 0.6).translate(0, -base + (base / steps) * (i + 0.5), D / 2 + 2 + 0.6 * (steps - i) - 0.3));
  }
  const Hc = tiers === 2 ? 5.2 : 4.2;
  const cols = Math.max(4, Math.round(W / 2.8) + 1);
  for (let i = 0; i < cols; i++) {
    const cx = -W / 2 + (i / (cols - 1)) * W;
    for (const cz of [-D / 2, D / 2]) {
      P.add(redMat, new THREE.CylinderGeometry(0.28, 0.32, Hc, 10).translate(cx, Hc / 2, cz));
      P.add(jadeMat, new THREE.CylinderGeometry(0.42, 0.46, 0.22, 10).translate(cx, 0.11, cz));
    }
  }
  for (const cx of [-W / 2, W / 2]) for (let k = 1; k < 3; k++) {
    const cz = -D / 2 + (k / 3) * D;
    P.add(redMat, new THREE.CylinderGeometry(0.28, 0.32, Hc, 10).translate(cx, Hc / 2, cz));
  }
  P.add(plasterMat, new THREE.BoxGeometry(W - 0.4, Hc - 0.6, D - 1.2).translate(0, (Hc - 0.6) / 2, -0.4));
  // 正面格扇門：深色門框、糊紙、木格
  const bay = W / (cols - 1);
  for (let i = 0; i < cols - 1; i++) {
    const cx = -W / 2 + (i + 0.5) * bay;
    const pw = bay - 0.7, ph = Hc - 1.1, pz = D / 2 - 0.6;
    P.add(latticeMat, new THREE.BoxGeometry(pw + 0.16, ph + 0.16, 0.1).translate(cx, ph / 2 + 0.15, pz));
    P.add(paperMat, new THREE.BoxGeometry(pw, ph, 0.04).translate(cx, ph / 2 + 0.15, pz + 0.06));
    for (let k = 1; k < 5; k++) P.add(latticeMat, new THREE.BoxGeometry(0.05, ph, 0.05).translate(cx - pw / 2 + (k / 5) * pw, ph / 2 + 0.15, pz + 0.09));
    for (let k = 1; k < 7; k++) P.add(latticeMat, new THREE.BoxGeometry(pw, 0.05, 0.05).translate(cx, 0.15 + (k / 7) * ph, pz + 0.09));
    P.add(latticeMat, new THREE.BoxGeometry(pw, 0.28, 0.08).translate(cx, 0.15 + ph * 0.32, pz + 0.1));
  }
  // 額枋＋青綠彩畫帶
  P.add(deepRedMat, new THREE.BoxGeometry(W + 0.9, 0.62, D + 0.9).translate(0, Hc + 0.3, 0));
  P.add(tealMat, new THREE.BoxGeometry(W + 0.94, 0.16, D + 0.94).translate(0, Hc + 0.2, 0));
  brackets(P, W + 0.6, D + 0.6, Hc + 0.72);
  const rw1 = W + 6, rd1 = D + 6;
  if (tiers === 2) {
    const r1 = roofGeometry(rw1, rd1, 2.0, 1.0, rw1 / 2 - 1);
    P.add(tileMat, r1.translate(0, Hc + 1.0, 0));
    roofDetails(P, rw1, rd1, 2.0, 1.0, rw1 / 2 - 1, Hc + 1.0);
    P.add(plasterMat, new THREE.BoxGeometry(W - 1, 2.0, D - 1.6).translate(0, Hc + 2.6, 0));
    P.add(deepRedMat, new THREE.BoxGeometry(W - 0.6, 0.5, D - 1.2).translate(0, Hc + 3.7, 0));
    brackets(P, W - 0.4, D - 1.0, Hc + 4.05, 0.9);
    const rw2 = W + 3.4, rd2 = D + 3.4, H2 = Hc + 4.35;
    P.add(tileMat, roofGeometry(rw2, rd2, 4.6, 1.2).translate(0, H2, 0));
    roofDetails(P, rw2, rd2, 4.6, 1.2, -1, H2);
    const rl = (rw2 - rd2) + 0.6;
    P.add(inkMat, new THREE.BoxGeometry(rl, 0.5, 0.45).translate(0, H2 + 4.65, 0));
    for (const s of [-1, 1]) {
      P.add(inkMat, new THREE.TorusGeometry(0.45, 0.14, 5, 10, Math.PI * 1.3).rotateZ(s > 0 ? 0.3 : Math.PI - 0.3).translate(s * (rl / 2 - 0.2), H2 + 5.0, 0));
    }
    const pl = plaque(name, 3.6, 1.2);
    pl.position.set(0, Hc + 2.7, D / 2 - 0.7);
    h.add(pl);
  } else {
    const H1 = Hc + 1.0;
    P.add(tileMat, roofGeometry(rw1 - 1, rd1 - 1, 3.4, 0.9).translate(0, H1, 0));
    roofDetails(P, rw1 - 1, rd1 - 1, 3.4, 0.9, -1, H1);
    const rl = (rw1 - rd1) + 0.6;
    P.add(inkMat, new THREE.BoxGeometry(rl, 0.42, 0.4).translate(0, H1 + 3.42, 0));
    const pl = plaque(name, 2.6, 0.9);
    pl.position.set(0, Hc + 0.35, D / 2 + 0.52);
    h.add(pl);
  }
  P.build(h);
  h.position.set(x, y, z);
  h.rotation.y = yaw;
  g.add(h);
  // 碰撞：台基與殿身
  addBox(new V(x, y - base / 2, z), new V(W + 4, base, D + 4), -yaw);
  addBox(new V(x, y + Hc / 2, z), new V(W + 0.6, Hc, D + 0.6), -yaw).noGrab = true;
  return h;
}

/** 小亭子：四柱、斗拱、攢尖頂（瓦當、走獸） */
function pavilion(g: THREE.Group, x: number, y: number, z: number, s = 1) {
  const p = new THREE.Group();
  const P = new Parts();
  for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    P.add(redMat, new THREE.CylinderGeometry(0.12, 0.14, 2.6, 8).translate(cx * 1.3, 1.3, cz * 1.3));
  }
  P.add(jadeMat, new THREE.BoxGeometry(3.4, 0.35, 3.4).translate(0, 0.17, 0));
  P.add(deepRedMat, new THREE.BoxGeometry(2.9, 0.22, 2.9).translate(0, 2.55, 0));
  brackets(P, 2.6, 2.6, 2.75, 0.85);
  P.add(tileMat, roofGeometry(4.4, 4.4, 2.2, 0.6, 0.05).translate(0, 2.95, 0));
  roofDetails(P, 4.4, 4.4, 2.2, 0.6, 0.05, 2.95);
  P.add(goldMat, new THREE.SphereGeometry(0.18, 8, 6).translate(0, 5.2, 0));
  P.build(p);
  p.scale.setScalar(s);
  p.position.set(x, y, z);
  g.add(p);
}

/** 鼓架上的大鼓：打它「咚」一聲（任何招式都可以） */
class HallDrum implements Hittable, Updatable {
  hitPoint: THREE.Vector3;
  hitRadius = 1.0;
  private drum = new THREE.Group();
  private shake = 0;
  private t = 0;
  constructor(scene: THREE.Scene, x: number, y: number, z: number, yaw: number) {
    const g = new THREE.Group();
    const R = 0.95, L = 1.0;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 10; i++) { const t = i / 10 - 0.5; pts.push(new THREE.Vector2(R * (0.86 + 0.14 * Math.cos(t * Math.PI)), t * L)); }
    const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 24).rotateX(Math.PI / 2), makeInkMaterial({ base: '#9e2c26', accent: 1, stroke: 0.14, strokeScale: 3, lift: 0.08 }));
    const skin = makeInkMaterial({ base: '#ece2cb', stroke: 0.05, lift: 0.5, side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      const head = new THREE.Mesh(new THREE.CircleGeometry(R * 0.86, 24), skin);
      head.position.z = s * (L / 2 + 0.005);
      if (s < 0) head.rotation.y = Math.PI;
      this.drum.add(head);
    }
    this.drum.add(body);
    this.drum.position.y = 1.55;
    g.add(this.drum);
    // 木架
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.9, 0.14), woodMat);
      leg.position.set(s * 1.05, 0.95, 0);
      g.add(leg);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.14, 0.14), woodMat);
    bar.position.y = 1.55;
    g.add(bar);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    scene.add(g);
    this.hitPoint = new V(x, y + 1.55, z);
    addCyl(x, z, 1.1, y, y + 2.5);
    gameWorld.hittables.push(this);
    gameWorld.updatables.push(this);
  }
  onHit(a: AttackInfo) {
    services.stat('drum');
    services.sfx('drum', a.kind === 'heavy' ? 1 : 0.6);
    services.burst(this.hitPoint, 10, { color: PALETTE.gold, speed: 3, size: 0.08, life: 0.4 });
    this.shake = 1;
    return { hit: true, solid: true };
  }
  update(dt: number) {
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt * 2.5);
    this.drum.rotation.z = Math.sin(this.t * 34) * 0.06 * this.shake;
  }
}

/** 丹爐：三足銅爐、爐口火光、頂上冒煙 */
function furnace(g: THREE.Group, x: number, y: number, z: number) {
  const f = new THREE.Group();
  const P = new Parts();
  P.add(bronzeMat, new THREE.CylinderGeometry(0.9, 1.05, 1.5, 14).translate(0, 1.45, 0));
  P.add(bronzeMat, new THREE.SphereGeometry(0.95, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 2.2, 0));
  P.add(bronzeMat, new THREE.CylinderGeometry(0.16, 0.22, 0.6, 8).translate(0, 3.3, 0));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    P.add(bronzeMat, new THREE.CylinderGeometry(0.14, 0.1, 0.8, 6).translate(Math.cos(a) * 0.7, 0.4, Math.sin(a) * 0.7));
  }
  P.add(jadeMat, new THREE.CylinderGeometry(1.5, 1.6, 0.25, 16).translate(0, 0.12, 0));
  P.build(f);
  const fire = new THREE.Mesh(new THREE.CircleGeometry(0.32, 12), makeInkMaterial({ base: '#ffb36b', accent: 1, emissive: 0.95, stroke: 0 }));
  fire.position.set(0, 1.3, 1.03);
  f.add(fire);
  f.position.set(x, y, z);
  g.add(f);
  addCyl(x, z, 1.3, y, y + 3.5);
  gameWorld.updatables.push({ update(dt: number) {
    if (Math.random() < dt * 5) services.burst(new V(x + (Math.random() - 0.5) * 0.2, y + 3.6, z + (Math.random() - 0.5) * 0.2), 1, { color: '#bdb7ab', speed: 0.4, size: 0.45, grav: -0.9, life: 2.6, drag: 0.5 });
  } });
}

/** 石棋桌與兩張石凳（棋盤上擺了幾顆黑白子） */
function goTable(g: THREE.Group, x: number, y: number, z: number, yaw: number) {
  const t = new THREE.Group();
  const P = new Parts();
  P.add(jadeDarkMat, new THREE.CylinderGeometry(0.25, 0.35, 0.7, 10).translate(0, 0.35, 0));
  P.add(jadeMat, new THREE.CylinderGeometry(0.75, 0.75, 0.12, 16).translate(0, 0.76, 0));
  P.add(paperMat, new THREE.BoxGeometry(0.8, 0.02, 0.8).translate(0, 0.83, 0));
  for (let k = 0; k < 7; k++) {
    const o = -0.35 + (k / 6) * 0.7;
    P.add(inkMat, new THREE.BoxGeometry(0.7, 0.004, 0.008).translate(0, 0.842, o));
    P.add(inkMat, new THREE.BoxGeometry(0.008, 0.004, 0.7).translate(o, 0.842, 0));
  }
  const rnd = (i: number) => Math.sin(i * 12.9898 + x) * 0.5 + 0.5;
  for (let i = 0; i < 14; i++) {
    const gx = Math.round(rnd(i) * 6) / 6 * 0.7 - 0.35, gz = Math.round(rnd(i + 31) * 6) / 6 * 0.7 - 0.35;
    P.add(i % 2 ? inkMat : jadeMat, new THREE.SphereGeometry(0.04, 6, 4).scale(1, 0.45, 1).translate(gx, 0.855, gz));
  }
  for (const s of [-1, 1]) P.add(jadeDarkMat, new THREE.CylinderGeometry(0.28, 0.32, 0.46, 10).translate(0, 0.23, s * 1.15));
  P.build(t);
  t.position.set(x, y, z);
  t.rotation.y = yaw;
  g.add(t);
  addCyl(x, z, 0.8, y, y + 0.85);
}

/** 兵器架：一排木劍 */
function weaponRack(g: THREE.Group, x: number, y: number, z: number, yaw: number) {
  const r = new THREE.Group();
  const P = new Parts();
  for (const s of [-1, 1]) P.add(woodMat, new THREE.BoxGeometry(0.12, 1.6, 0.12).translate(s * 1.2, 0.8, 0));
  P.add(woodMat, new THREE.BoxGeometry(2.6, 0.1, 0.12).translate(0, 1.45, 0));
  P.add(woodMat, new THREE.BoxGeometry(2.6, 0.1, 0.3).translate(0, 0.2, 0));
  for (let i = 0; i < 6; i++) {
    const cx = -0.95 + i * 0.38;
    P.add(woodMat, new THREE.BoxGeometry(0.05, 1.25, 0.02).rotateZ(0.06).translate(cx, 0.85, 0.08));
    P.add(latticeMat, new THREE.BoxGeometry(0.16, 0.03, 0.05).translate(cx + 0.02, 0.32, 0.08));
  }
  P.build(r);
  r.position.set(x, y, z);
  r.rotation.y = yaw;
  g.add(r);
  addBox(new V(x, y + 0.8, z), new V(2.7, 1.6, 0.4), -yaw).noGrab = true;
}

/** 仙鶴：白身、黑頸尾、丹頂，拍翅繞峰 */
class Crane implements Updatable {
  readonly root = new THREE.Group();
  private wings: THREE.Mesh[] = [];
  private t: number;
  constructor(scene: THREE.Scene, private cx: number, private cz: number, private y: number, private r: number, private speed: number, phase: number) {
    this.t = phase;
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), craneMat);
    body.scale.set(0.8, 0.75, 1.6);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 1.1, 6), craneInkMat);
    neck.rotation.x = Math.PI / 2 - 0.25;
    neck.position.set(0, 0.12, 0.95);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), craneMat);
    head.position.set(0, 0.27, 1.5);
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), makeInkMaterial({ base: PALETTE.vermilion, accent: 1, stroke: 0 }));
    crown.position.set(0, 0.35, 1.5);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.35, 4), craneInkMat);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.25, 1.72);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 5), craneInkMat);
    tail.rotation.x = -Math.PI / 2;
    tail.position.set(0, 0, -0.7);
    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 4), craneInkMat);
    legs.rotation.x = -Math.PI / 2 + 0.15;
    legs.position.set(0, -0.1, -1.0);
    this.root.add(body, neck, head, crown, beak, tail, legs);
    for (const s of [-1, 1]) {
      const shape = new THREE.Shape();
      shape.moveTo(0, 0.25); shape.lineTo(s * 1.7, 0.1); shape.lineTo(s * 2.1, -0.35); shape.lineTo(s * 0.9, -0.3); shape.lineTo(0, -0.25);
      const wing = new THREE.Mesh(new THREE.ShapeGeometry(shape), craneMat);
      wing.rotation.x = -Math.PI / 2;
      const tip = new THREE.Mesh(new THREE.ShapeGeometry((() => {
        const t = new THREE.Shape();
        t.moveTo(s * 1.4, 0.1); t.lineTo(s * 2.1, -0.35); t.lineTo(s * 1.5, -0.32);
        return t;
      })()), craneInkMat);
      tip.position.z = 0.002;
      wing.add(tip);
      const pivotG = new THREE.Group();
      pivotG.position.set(s * 0.15, 0.1, 0);
      pivotG.add(wing);
      this.root.add(pivotG);
      this.wings.push(pivotG as unknown as THREE.Mesh);
    }
    this.root.scale.setScalar(1.3);
    scene.add(this.root);
    gameWorld.updatables.push(this);
  }
  update(dt: number) {
    this.t += dt * this.speed;
    const a = this.t;
    const x = this.cx + Math.cos(a) * this.r, z = this.cz + Math.sin(a) * this.r;
    const y = this.y + Math.sin(a * 2.3) * 2.5;
    this.root.position.set(x, y, z);
    // 沿圓周飛：朝切線方向
    this.root.rotation.set(0, Math.atan2(-Math.sin(a) * Math.sign(this.speed), Math.cos(a) * Math.sign(this.speed)), Math.sign(this.speed) * 0.25);
    const flap = Math.sin(performance.now() * 0.006 + this.cx) * 0.55;
    this.wings[0].rotation.z = flap;
    this.wings[1].rotation.z = -flap;
  }
}

/** 仙門：叩三下 → 門開 → 童子走出來 → 對話 → 結局 */
class SectGate implements Interactable, Updatable {
  pos: THREE.Vector3;
  radius = 4.2;
  prompt = 'E　叩門';
  enabled = true;
  private t = -1;
  private knocks = 0;
  private leaves: THREE.Group[] = [];
  private blockers: BoxCollider[] = [];
  private glow: THREE.Mesh;
  private walkFrom = new V();
  private walkTo = new V();
  private talked = false;

  constructor(scene: THREE.Scene, private g: THREE.Group, private x: number, private y: number, private z: number, private yaw: number,
    private child: ChildNPC, private barrier: THREE.Mesh, private barrierCols: BoxCollider[]) {
    const gate = new THREE.Group();
    // 四根朱柱（中間兩根粗）、柱礎
    for (const [cx, r, hgt] of [[-3.7, 0.5, 9.5], [3.7, 0.5, 9.5], [-7.4, 0.38, 7], [7.4, 0.38, 7]] as const) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.1, hgt, 12), redMat);
      c.position.set(cx, hgt / 2, 0);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.5, r * 1.7, 0.5, 12), jadeMat);
      b.position.set(cx, 0.25, 0);
      gate.add(c, b);
    }
    // 兩扇大門（鉸鏈在中柱）：朱漆、金門釘、門環
    for (const s of [-1, 1]) {
      const pivotG = new THREE.Group();
      pivotG.position.set(s * 3.45, 0, 0);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(3.45, 7.6, 0.32), redMat);
      leaf.position.set(-s * 1.725, 3.8, 0);
      pivotG.add(leaf);
      // 門釘、門環、鋪首：合併成一個網格
      const studs: THREE.BufferGeometry[] = [];
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
        studs.push(new THREE.SphereGeometry(0.075, 6, 4).translate(-s * (0.45 + c * 0.6), 1.0 + r * 0.95, 0.18));
      }
      studs.push(new THREE.TorusGeometry(0.22, 0.04, 6, 14).translate(-s * 0.55, 3.6, 0.24));
      studs.push(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 10).rotateX(Math.PI / 2).translate(-s * 0.55, 3.85, 0.2));
      pivotG.add(new THREE.Mesh(mergeGeometries(studs.map((g) => g.toNonIndexed()))!, goldMat));
      gate.add(pivotG);
      this.leaves.push(pivotG);
    }
    // 門楣、匾額、屋頂
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.9, 0.9), deepRedMat);
    lintel.position.set(0, 8.1, 0);
    const lintel2 = new THREE.Mesh(new THREE.BoxGeometry(16, 0.6, 0.7), deepRedMat);
    lintel2.position.set(0, 6.6, 0);
    const pl = plaque('雲深不知處', 4.6, 1.15);
    pl.position.set(0, 9.25, 0.42);
    const roofMain = new THREE.Mesh(roofGeometry(11.5, 4.2, 2.6, 1.0), tileMat);
    roofMain.position.y = 9.9;
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.42, 0.4), inkMat);
    ridge.position.y = 12.5;
    gate.add(lintel, lintel2, pl, roofMain, ridge);
    for (const s of [-1, 1]) {
      const r2 = new THREE.Mesh(roofGeometry(5.2, 3.4, 1.6, 0.7), tileMat);
      r2.position.set(s * 6.6, 7.0, 0);
      gate.add(r2);
      // 兩側短牆，接到廣場的結界
      const wall = new THREE.Mesh(new THREE.BoxGeometry(3.6, 4.2, 0.7), plasterMat);
      wall.position.set(s * 9.6, 2.1, 0);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.35, 1.1), tileMat);
      cap.position.set(s * 9.6, 4.35, 0);
      gate.add(wall, cap);
    }
    // 門縫後面的天光（門開才看得到）
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(7, 7.6), new THREE.MeshBasicMaterial({ color: '#fff7e2', transparent: true, opacity: 0, depthWrite: false }));
    this.glow.position.set(0, 3.8, -0.6);
    this.glow.layers.set(LAYER_FX);
    gate.add(this.glow);
    gate.position.set(x, y, z);
    gate.rotation.y = yaw;
    g.add(gate);

    // 碰撞：柱子、門扇、兩側短牆
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const at = (lx: number, lz: number) => new V(x + lx * cs + lz * sn, 0, z - lx * sn + lz * cs);
    for (const [cx, r] of [[-3.7, 0.55], [3.7, 0.55], [-7.4, 0.42], [7.4, 0.42]] as const) {
      const p = at(cx, 0);
      addCyl(p.x, p.z, r, y, y + 9.5);
    }
    for (const cx of [-5.55, 5.55, -9.6, 9.6]) {
      const p = at(cx, 0);
      const c = addBox(new V(p.x, y + 4, p.z), new V(Math.abs(cx) > 9 ? 3.8 : 3.4, 8, 0.8), -yaw);
      c.noGrab = true;
      c.noStand = true;
    }
    const pc = at(0, 0);
    const door = addBox(new V(pc.x, y + 4, pc.z), new V(7, 8, 0.6), -yaw);
    door.noGrab = true;
    door.noStand = true;
    this.blockers.push(door);
    this.pos = at(0, 1.8).setY(y);
    gameWorld.interactables.push(this);
    gameWorld.updatables.push(this);
  }

  onInteract() {
    if (this.t >= 0) return;
    this.enabled = false;
    this.t = 0;
    this.knocks = 0;
  }

  /** 讀檔或選章：門已經開了 */
  setOpen() {
    this.enabled = false;
    this.t = 99;
    for (const [i, l] of this.leaves.entries()) l.rotation.y = (i === 0 ? 1 : -1) * 1.45;
    for (const b of this.blockers) b.enabled = false;
    for (const b of this.barrierCols) b.enabled = false;
    this.barrier.visible = false;
  }

  update(dt: number) {
    // 結界：玩家靠近時才看得到淡淡一層
    const bm = this.barrier.material as THREE.ShaderMaterial;
    bm.uniforms.uNear.value = THREE.MathUtils.damp(bm.uniforms.uNear.value, services.playerPos.distanceTo(new V(SUMMIT.x, SUMMIT.y, SUMMIT.z)) < 40 ? 1 : 0, 2, dt);
    if (this.t < 0 || this.t > 50) return;
    const prev = this.t;
    this.t += dt;
    const T = this.t;
    // 叩門三下
    for (const k of [0.05, 0.75, 1.45]) {
      if (prev < k && T >= k) {
        this.knocks++;
        services.sfx('knock');
        services.shake(0.06);
        services.hint('（咚——）'.repeat(this.knocks), 2.2);
      }
    }
    // 門開
    if (prev < 2.8 && T >= 2.8) {
      services.sfx('gate');
      services.shake(0.25);
      for (const b of this.blockers) b.enabled = false;
    }
    if (T > 2.8) {
      const k = THREE.MathUtils.smoothstep(T, 2.8, 5.6);
      this.leaves[0].rotation.y = k * 1.45;
      this.leaves[1].rotation.y = -k * 1.45;
      (this.glow.material as THREE.MeshBasicMaterial).opacity = Math.sin(Math.min(1, (T - 2.8) / 3) * Math.PI) * 0.85;
      if (Math.random() < dt * 30 && T < 6) {
        const p = new V(this.x, this.y + 2 + Math.random() * 5, this.z);
        services.burst(p, 1, { color: '#fff3d6', speed: 2, size: 0.12, grav: -0.5, life: 1.2 });
      }
    }
    // 結界散去、童子從門裡走出來
    if (prev < 4.2 && T >= 4.2) {
      this.barrier.visible = false;
      for (const b of this.barrierCols) b.enabled = false;
      const cs = Math.cos(this.yaw), sn = Math.sin(this.yaw);
      this.walkFrom.set(this.x - sn * 2.5, this.y, this.z - cs * 2.5);
      const p = services.playerPos;
      const dx = p.x - this.walkFrom.x, dz = p.z - this.walkFrom.z;
      const dl = Math.hypot(dx, dz) || 1;
      this.walkTo.set(p.x - (dx / dl) * 1.6, this.y, p.z - (dz / dl) * 1.6);
      this.child.group.visible = true;
      this.child.group.position.copy(this.walkFrom);
    }
    if (T > 4.2 && T < 6.4) {
      const k = THREE.MathUtils.smoothstep(T, 4.2, 6.2);
      this.child.group.position.lerpVectors(this.walkFrom, this.walkTo, k);
      this.child.group.position.y = this.y + Math.abs(Math.sin(T * 9)) * 0.05 * (1 - k);
      this.child.group.rotation.y = Math.atan2(this.walkTo.x - this.walkFrom.x, this.walkTo.z - this.walkFrom.z);
    }
    if (!this.talked && T >= 6.5) {
      this.talked = true;
      services.dialogue('童子', ENDING_LINES, () => services.ending());
    }
  }
}

const ENDING_LINES = [
  '（門後走出一個揹著藥簍的童子——正是在老松下打盹的那個孩子。）',
  '來啦。從松下一路上來：鐘也敲了，竹也斬了，瀑也攀了，劍也拔了。',
  '你問師父？師父採藥去了——',
  '（他終於忍不住，笑出聲來。）',
  '騙你的。你要找的師父，就是我。',
  '字條是我留的，鐘是我掛的，劍冢裡那把劍，是我替你插在那兒的。',
  '「只在此山中，雲深不知處」——要找的人，打從一開始就在你眼前。',
  '這一路，就是本門的入門試煉。山門，你已經叩開了。',
  '從今往後，你便是我門下弟子。進來吧，飯要涼了。',
];

const barrierVert = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
`;
const barrierFrag = /* glsl */ `
uniform float uTime;
uniform float uNear;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  // 結界：天青色的淡光，往上漸淡，帶著緩緩流動的符紋
  float up = 1.0 - smoothstep(0.0, 1.0, vUv.y);
  float bands = 0.5 + 0.5 * sin(vUv.x * 160.0 + uTime * 0.8) * sin(vUv.y * 18.0 - uTime * 1.3);
  float a = up * (0.06 + 0.1 * bands) * uNear;
  if (a < 0.004) discard;
  gl_FragColor = vec4(0.25, 0.71, 0.78, a);
}
`;

/** 仙宗弟子（叩開山門之後才進得去說話） */
const DISCIPLES: { id: string; name: string; act: Activity; a: number; b: number; face: 'center' | 'drum' | 'table' | 'furnace' | 'hall'; lines: string[] }[] = [
  { id: 's1', name: '練劍的師兄', act: 'sword', a: -6, b: -16, face: 'center', lines: [
    '（他收了劍，朝你一拱手。）',
    '新來的？我也是被師父從松下騙上山的。',
    '當年我在竹林那裡，斬了三十七根竹子，才找到能倒成橋的那一根。',
  ] },
  { id: 's2', name: '練劍的師姐', act: 'sword', a: -2, b: -14.5, face: 'center', lines: [
    '看招——啊，不是在跟你說。',
    '劍氣要練到射得響那幾面靈鼓，才算入門。',
    '你五面都射響了？師父那天一定在雲上笑得很開心。',
  ] },
  { id: 'sw', name: '掃地的師兄', act: 'sweep', a: -21, b: 5, face: 'center', lines: [
    '山門前的落葉，怎麼掃都掃不完。',
    '師父說掃地也是修行。我覺得他只是懶得自己掃。',
  ] },
  { id: 'g1', name: '下棋的師兄', act: 'go', a: -9, b: 12.8, face: 'table', lines: [
    '（他盯著棋盤，手裡捏著一顆黑子。）',
    '……這步棋，我再想想。',
  ] },
  { id: 'g2', name: '下棋的師姐', act: 'go', a: -9, b: 15.2, face: 'table', lines: [
    '他這一步已經想了三天了。',
    '你要不要坐下來替他下？反正他也想不出來。',
  ] },
  { id: 'm', name: '打坐的師兄', act: 'meditate', a: 9, b: -5, face: 'hall', lines: [
    '（他閉著眼睛，一動也不動。）',
    '……新來的？別吵，我正在衝擊築基。',
    '……你已經築基了？……那、那你也別吵。',
  ] },
  { id: 'r', name: '經閣的師姐', act: 'read', a: 9.5, b: -13.5, face: 'center', lines: [
    '經閣裡收著歷代弟子入門的紀錄。',
    '每個人上山的路都不一樣，可是都在松下被同一個童子騙過。',
    '你的名字，師父已經寫上去了。',
  ] },
  { id: 'a', name: '丹房的師兄', act: 'alchemy', a: 1.4, b: 12.4, face: 'furnace', lines: [
    '（他對著丹爐搧著扇子，滿臉都是灰。）',
    '爐裡煉的是「醒神丹」。',
    '師父每次在松下裝睡裝太久，真的睡著了，就得吃一顆。',
  ] },
];

/**
 * 終章「叩仙門」：天階台 → 白玉天階（三段、兩個平台，若隱若現）→ 峰頂廣場 → 叩門 → 童子即師父 → 結局。
 * 峰頂四周是仙門結界：不能御劍，只能循天階走上去。叩開山門之後可以進去逛：大殿、經閣、丹房、鐘鼓、練武場、弟子。
 */
export function buildChapter5(scene: THREE.Scene, fx: FxRefs) {
  const g = new THREE.Group();
  g.name = 'chapter5';
  scene.add(g);
  const lanterns: Lantern[] = [];
  const S = SUMMIT;
  const i4 = ISLES.i4;
  /** 山門離廣場中心的距離：整座門（含兩側短牆）都要落在廣場上，不能懸在崖緣外 */
  const GATE_R = S.r - 5;
  /** 天階頂（最上面一段梯子的終點）離廣場中心的距離 */
  const TOP_R = S.r + 4.5;

  // ── 白玉天階（若隱若現） ──
  const d = new V(S.x - i4.x, 0, S.z - i4.z).normalize();
  const e = new V(-d.z, 0, d.x);
  /** 廣場上的位置：沿天階方向 a（往大殿為正）、橫向 b */
  const P = (a: number, b: number) => new V(S.x + d.x * a + e.x * b, S.y, S.z + d.z * a + e.z * b);
  const phi = Math.atan2(d.x, d.z);
  const S0 = new V(i4.x + d.x * (i4.r - 1.5), i4.top, i4.z + d.z * (i4.r - 1.5));
  const S1 = new V(S.x - d.x * TOP_R, S.y, S.z - d.z * TOP_R);
  const L = Math.hypot(S1.x - S0.x, S1.z - S0.z);
  const LAND = 4;
  const F = (L - LAND * 2) / 3;
  const RISE = (S.y - i4.top) / 3;
  const N = 56;
  const run = F / N, rise = RISE / N;
  const W = 4.4;
  const stepGeos: THREE.BufferGeometry[] = [];
  const at = (s: number, lateral = 0) => new V(S0.x + d.x * s + d.z * lateral, 0, S0.z + d.z * s - d.x * lateral);
  for (let f = 0; f < 3; f++) {
    const s0 = f * (F + LAND), y0 = i4.top + f * RISE;
    for (let i = 0; i < N; i++) {
      const top = y0 + (i + 1) * rise;
      const c = at(s0 + (i + 0.5) * run);
      const h = rise + 0.2;
      stepGeos.push(placed(new THREE.BoxGeometry(W, h, run + 0.02), c.x, top - h / 2, c.z, phi));
      addBox(new V(c.x, top - h / 2, c.z), new V(W, h, run + 0.02), -phi).noGrab = true;
    }
    // 梯段底下的斜樑
    const slope = Math.atan2(RISE, F);
    const mid = at(s0 + F / 2);
    const len = Math.hypot(F, RISE);
    stepGeos.push(placed(new THREE.BoxGeometry(W - 0.4, 0.7, len), mid.x, y0 + RISE / 2 - 0.55, mid.z, phi, -slope));
    // 欄杆：兩側一排矮柱＋斜扶手；碰撞是一道擋住不讓人掉下去的薄牆
    for (const side of [-1, 1]) {
      const lat = side * (W / 2 + 0.12);
      for (let k = 0; k <= 12; k++) {
        const s = s0 + (k / 12) * F;
        const p = at(s, lat);
        const top = y0 + (k / 12) * RISE;
        stepGeos.push(placed(new THREE.BoxGeometry(0.22, 1.15, 0.22), p.x, top + 0.45, p.z, phi));
      }
      const pm = at(s0 + F / 2, lat);
      stepGeos.push(placed(new THREE.BoxGeometry(0.16, 0.16, len + 0.2), pm.x, y0 + RISE / 2 + 1.05, pm.z, phi, -slope));
      const wall = addBox(new V(pm.x, y0 + RISE / 2 + 0.5, pm.z), new V(0.3, RISE + 3, F + 0.3), -phi);
      wall.noGrab = true;
      wall.noStand = true;
    }
    // 平台；最上面的平台接到廣場邊緣，兩側欄杆一路延伸到山門，夾成一條走道
    const landS = s0 + F;
    const ly = y0 + RISE;
    const landLen = f < 2 ? LAND : TOP_R - S.r + 0.15;
    const wallLen = f < 2 ? LAND : TOP_R - GATE_R + 0.2;
    const lc = at(landS + landLen / 2);
    stepGeos.push(placed(new THREE.BoxGeometry(W + 1.2, 0.9, landLen), lc.x, ly - 0.45, lc.z, phi));
    addBox(new V(lc.x, ly - 0.45, lc.z), new V(W + 1.2, 0.9, landLen), -phi).noGrab = true;
    for (const side of [-1, 1]) {
      const pw = at(landS + wallLen / 2, side * (W / 2 + 0.4));
      const w = addBox(new V(pw.x, ly + 1, pw.z), new V(0.4, 3, wallLen + 0.4), -phi);
      w.noGrab = true;
      w.noStand = true;
      if (f === 2) {
        const lat = side * (W / 2 + 0.35);
        const n = Math.round(wallLen / 1.4);
        for (let k = 0; k <= n; k++) {
          const p = at(landS + (k / n) * wallLen, lat);
          stepGeos.push(placed(new THREE.BoxGeometry(0.24, 1.15, 0.24), p.x, ly + 0.55, p.z, phi));
        }
        const pm = at(landS + wallLen / 2, lat);
        stepGeos.push(placed(new THREE.BoxGeometry(0.16, 0.16, wallLen), pm.x, ly + 1.05, pm.z, phi));
        stepGeos.push(placed(new THREE.BoxGeometry(0.12, 0.12, wallLen), pm.x, ly + 0.45, pm.z, phi));
      } else {
        // 平台兩側的石燈籠
        const p = at(landS + LAND / 2, side * (W / 2 + 0.4));
        const lamp = new THREE.Group();
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.3, 0.4), jadeMat);
        post.position.y = 0.65;
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.55, 0.6), makeInkMaterial({ base: '#ffcf8a', accent: 1, emissive: 0.7, stroke: 0 }));
        box.position.y = 1.55;
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.45, 4), tileMat);
        cap.position.y = 2.05;
        cap.rotation.y = Math.PI / 4;
        lamp.add(post, box, cap);
        lamp.position.set(p.x, ly, p.z);
        g.add(lamp);
      }
    }
  }
  // 天階本身若隱若現：放在不進法線緩衝的圖層（化開的地方才不會留下描邊的殘影）
  const stairsMesh = new THREE.Mesh(mergeGeometries(stepGeos)!, stairJadeMat);
  stairsMesh.layers.set(LAYER_SKY);
  g.add(stairsMesh);
  // 天階上飄過的雲氣
  gameWorld.updatables.push({ update(dt: number) {
    const p = services.playerPos;
    if (p.distanceTo(S0) > 140 && p.distanceTo(S1) > 140) return;
    if (Math.random() < dt * 6) {
      const s = Math.random() * L;
      const q = at(s, (Math.random() - 0.5) * 12);
      const f = Math.min(2, Math.floor(s / (F + LAND)));
      q.y = i4.top + f * RISE + Math.min(1, (s - f * (F + LAND)) / F) * RISE + Math.random() * 2;
      services.burst(q, 1, { color: '#f3eee4', speed: 0.6, size: 1.6, grav: -0.15, life: 3.2, drag: 0.4 });
    }
  } });
  new TriggerZone(new V(S0.x - 6, i4.top - 1, S0.z - 6), new V(S0.x + 6, i4.top + 6, S0.z + 6), () =>
    services.hint('白玉天階在雲裡若隱若現。宗門四周有結界，不能御劍——一步一步走上去吧', 6));

  // ── 峰頂廣場：錯縫石磚、御道、太極、銅鼎 ──
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(S.r + 0.4, 72), pavingMat);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(S.x, S.y + 0.03, S.z);
  g.add(plaza);
  // 御道：山門到大殿的一條大石板路（略高一點）
  const roadLen = GATE_R + 13.5 - 6;
  const roadC = P((13.5 - 6 - GATE_R) / 2, 0);
  const road = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.08, roadLen), slabMat);
  road.position.set(roadC.x, S.y + 0.05, roadC.z);
  road.rotation.y = phi;
  g.add(road);
  const ringR = 9.5;
  const ring = new THREE.Mesh(new THREE.RingGeometry(ringR - 0.14, ringR + 0.14, 64), jadeDarkMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(S.x, S.y + 0.1, S.z);
  g.add(ring);
  const taiji = new THREE.Group();
  const half = (mat: THREE.Material, rot: number) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(6, 40, 0, Math.PI), mat);
    m.rotation.z = rot;
    taiji.add(m);
  };
  half(inkMat, 0);
  half(jadeMat, Math.PI);
  for (const [cx, mat, dot] of [[3, jadeMat, inkMat], [-3, inkMat, jadeMat]] as const) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(3, 32), mat);
    m.position.set(cx, 0, 0.01);
    const dd = new THREE.Mesh(new THREE.CircleGeometry(0.8, 20), dot);
    dd.position.set(cx, 0, 0.02);
    taiji.add(m, dd);
  }
  taiji.rotation.x = -Math.PI / 2;
  taiji.position.set(S.x, S.y + 0.11, S.z);
  g.add(taiji);
  const ding = new THREE.Group();
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.8, 1.1, 14), bronzeMat);
  bowl.position.y = 1.4;
  ding.add(bowl);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.08, 1.0, 6), bronzeMat);
    leg.position.set(Math.cos(a) * 0.7, 0.5, Math.sin(a) * 0.7);
    ding.add(leg);
  }
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 5, 10, Math.PI), bronzeMat);
    ear.position.set(s * 0.8, 2.0, 0);
    ear.rotation.y = Math.PI / 2;
    ding.add(ear);
  }
  ding.position.set(S.x, S.y, S.z);
  g.add(ding);
  addCyl(S.x, S.z, 1.2, S.y, S.y + 2.2);
  gameWorld.updatables.push({ update(dt: number) {
    if (Math.random() < dt * 4) services.burst(new V(S.x + (Math.random() - 0.5) * 0.6, S.y + 2.1, S.z + (Math.random() - 0.5) * 0.6), 1, { color: '#cfcac0', speed: 0.3, size: 0.35, grav: -0.8, life: 2.6, drag: 0.5 });
  } });

  // 欄杆一圈（只空出天階走道的寬度）；外圈是仙門結界：淡淡的天青光，擋住不讓人繞過山門
  const gateAng = Math.atan2(-d.z, -d.x);
  const railGeos: THREE.BufferGeometry[] = [];
  const barrierCols: BoxCollider[] = [];
  const segs = 96;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const dg = Math.abs(Math.atan2(Math.sin(am - gateAng), Math.cos(am - gateAng)));
    if (dg < 0.1) continue;
    const r = S.r + 0.1;
    const x0 = S.x + Math.cos(a0) * r, z0 = S.z + Math.sin(a0) * r;
    const x1 = S.x + Math.cos(a1) * r, z1 = S.z + Math.sin(a1) * r;
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const yawT = Math.atan2(x1 - x0, z1 - z0);
    railGeos.push(placed(new THREE.BoxGeometry(0.2, 1.0, 0.2), x0, S.y + 0.5, z0));
    railGeos.push(placed(new THREE.BoxGeometry(0.14, 0.16, len), mx, S.y + 1.0, mz, yawT));
    railGeos.push(placed(new THREE.BoxGeometry(0.1, 0.1, len), mx, S.y + 0.45, mz, yawT));
    const c = addBox(new V(mx, S.y + 4, mz), new V(0.5, 8, len + 0.1), -yawT);
    c.noGrab = true;
    c.noStand = true;
    barrierCols.push(c);
  }
  g.add(new THREE.Mesh(mergeGeometries(railGeos)!, jadeMat));
  const barrier = new THREE.Mesh(new THREE.CylinderGeometry(S.r + 0.4, S.r + 0.4, 16, 96, 1, true),
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uNear: { value: 0 } },
      vertexShader: barrierVert, fragmentShader: barrierFrag, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
  barrier.position.set(S.x, S.y + 8, S.z);
  barrier.layers.set(LAYER_FX);
  barrier.renderOrder = 25;
  scene.add(barrier);
  const barrierU = (barrier.material as THREE.ShaderMaterial).uniforms;
  gameWorld.updatables.push({ update(dt: number) { barrierU.uTime.value += dt; } });

  // ── 殿宇 ──
  const facing = (from: THREE.Vector3, to: THREE.Vector3) => Math.atan2(to.x - from.x, to.z - from.z);
  const center = new V(S.x, S.y, S.z);
  const hallPos = P(19, 0);
  hall(g, hallPos.x, S.y + 1.3, hallPos.z, facing(hallPos, center), 15, 8.5, '問道');
  // 西：經閣（重簷）；東：丹房（單簷）＋丹爐
  const libPos = P(4, -22);
  hall(g, libPos.x, S.y + 0.7, libPos.z, facing(libPos, P(4, 0)), 10, 6, '藏經閣', 2, 0.7);
  const alcPos = P(4, 22);
  hall(g, alcPos.x, S.y + 0.6, alcPos.z, facing(alcPos, P(4, 0)), 9, 5.5, '丹房', 1, 0.6);
  const furn = P(4, 14);
  furnace(g, furn.x, S.y, furn.z);
  // 山門內兩側：鐘亭、鼓架
  const bellPos = P(-20, 9);
  new Bell(scene, bellPos.x, S.y, bellPos.z, facing(bellPos, center) + Math.PI / 2, () => {});
  const drumPos = P(-20, -9);
  new HallDrum(scene, drumPos.x, S.y, drumPos.z, facing(drumPos, center) + Math.PI / 2);
  // 練武場（西南）：木人樁、兵器架；棋桌（東南）
  for (const [a, b] of [[-11, -14], [-11, -18], [-14.5, -16]]) {
    const p = P(a, b);
    new Dummy(scene, p.x, S.y, p.z);
  }
  const rack = P(-15, -21);
  weaponRack(g, rack.x, S.y, rack.z, facing(rack, center));
  const table = P(-9, 14);
  goTable(g, table.x, S.y, table.z, phi + Math.PI / 2);
  // 打坐的蒲團
  const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 0.16, 14), makeInkMaterial({ base: '#b9a98c', accent: 0.4, stroke: 0.4, strokeScale: 8, lift: 0.2 }));
  const cp = P(9, -5);
  cushion.position.set(cp.x, S.y + 0.08, cp.z);
  g.add(cushion);
  // 彩蛋〈歸嘆〉：問道殿後、南面崖邊的石墩上一頂舊斗笠——回頭望得見來時的山谷（叩開山門之後才進得來）
  const hatPos = P(29, 4.5);
  new PoemSpot(scene, 'guitan', 'bamboohat', hatPos.x, S.y, hatPos.z, phi + Math.PI);

  // ── 弟子 ──
  for (const dd of DISCIPLES) {
    const p = P(dd.a, dd.b);
    const target = dd.face === 'center' ? center : dd.face === 'table' ? table : dd.face === 'furnace' ? furn : dd.face === 'hall' ? hallPos : drumPos;
    const y = S.y + (dd.act === 'meditate' ? 0.16 : 0);
    new Disciple(scene, p.x, y, p.z, facing(p, target), dd.id, dd.name, dd.lines, dd.act);
  }

  // ── 浮空亭台（遠看就是浮在峰頂四周的仙宗） ──
  const floats: [number, number, number, number, number][] = [
    [-52, 20, -6, 5.5, 51], [46, 30, 16, 4.8, 52], [-16, 42, 50, 4.2, 53], [34, 14, -46, 4.0, 54],
  ];
  for (const [ox, oy, oz, r, seed] of floats) {
    const x = S.x + ox, y = S.y + oy, z = S.z + oz;
    floatIsland(g, { x, z, top: y, r, seed, grass: 0, pines: 1, rocks: 1, roots: 6 });
    pavilion(g, x, y, z, 0.85);
  }
  // 仙鶴
  const cranes: [number, number, number, number, number, number][] = [
    [S.x, S.z, S.y + 20, 52, 0.2, 0], [S.x, S.z, S.y + 30, 64, -0.16, 2], [S.x + 10, S.z - 10, S.y + 14, 44, 0.24, 4],
    [ISLES.i4.x, ISLES.i4.z, ISLES.i4.top + 14, 22, -0.3, 1], [ISLES.i2.x, ISLES.i2.z, ISLES.i2.top + 12, 18, 0.32, 3],
  ];
  for (const [x, z, y, r, sp, ph] of cranes) new Crane(scene, x, z, y, r, sp, ph);

  // ── 峰頂外緣的山肩上長著松樹（避開天階） ──
  const pines: [number, number, number, number, number][] = [];
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2 + Math.sin(i * 4.1) * 0.08;
    if (Math.abs(Math.atan2(Math.sin(a - gateAng), Math.cos(a - gateAng))) < 0.32) continue;
    const rr = S.r + 3 + (Math.sin(i * 2.7) * 0.5 + 0.5) * 6;
    const x = S.x + Math.cos(a) * rr, z = S.z + Math.sin(a) * rr;
    pines.push([x, terrainHeight(x, z), z, 0.8 + (Math.sin(i * 1.9) * 0.5 + 0.5) * 0.7, 0]);
  }
  plantPines(g, pines, 77);

  // ── 仙宗四周與上空的雲：同高度一圈祥雲慢慢繞，頭頂再一層薄雲 ──
  const puffs: { x: number; y: number; z: number; r: number }[] = [];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + Math.sin(i * 7.1) * 0.12;
    const rr = 40 + (Math.sin(i * 3.7) * 0.5 + 0.5) * 30;
    puffs.push({ x: S.x + Math.cos(a) * rr, y: S.y - 6 + (Math.sin(i * 5.3) * 0.5 + 0.5) * 22, z: S.z + Math.sin(a) * rr, r: 5 + (Math.sin(i * 2.3) * 0.5 + 0.5) * 4 });
  }
  cloudPuffs(scene, new V(S.x, S.y, S.z), puffs, 21, 0.012);
  scene.add(createCloudLayer({ y: S.y + 34, center: new THREE.Vector2(S.x, S.z), radius: 140, scale: 0.018, cover: 0.42, opacity: 0.85, ...fx, wind: new THREE.Vector2(0.015, 0.006) }).mesh);

  // ── 仙門 ──
  const gp = P(-GATE_R, 0);
  const gateYaw = Math.atan2(-d.x, -d.z); // 正面朝天階
  // 童子先藏在門後（碰撞體留在門後的廣場上，不擋路）
  const child = new ChildNPC(scene, gp.x + d.x * 2.5, S.y, gp.z + d.z * 2.5, gateYaw, [], undefined);
  child.enabled = false;
  child.group.visible = false;
  const gate = new SectGate(scene, g, gp.x, S.y, gp.z, gateYaw, child, barrier, barrierCols);
  lanterns.push(new Lantern(scene, 'summit', gp.x - d.x * 3.4 + d.z * 1.9, S.y, gp.z - d.z * 3.4 - d.x * 1.9, gateYaw + Math.PI));

  // 禁空：峰頂四周
  new NoFlyZone((p) => p.y > 228 && Math.hypot(p.x - S.x, p.z - S.z) < 82, '仙門結界：宗門四周不得御劍——循著白玉天階走上去吧');

  // 仙門的位置與往宗門裡的方向（結局鏡頭用）
  return { lanterns, gate, discipleCount: DISCIPLES.length, gatePos: new V(gp.x, S.y, gp.z), gateIn: d.clone() };
}
