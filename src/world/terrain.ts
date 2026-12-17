import * as THREE from 'three';
import { fbm2, ridged2, smoothstep, valueNoise2 } from '../util/noise';
import { makeInkMaterial } from '../render/inkMaterial';

export const WORLD_SIZE = 900;
export const RAVINE_FLOOR = -32;

/** 主峰位置（山頂仙宗方向，玩家永遠看得到） */
export const MAIN_PEAK = new THREE.Vector2(0, -345);

// ── 第四章「雲深不知處」與終章：主峰四周是一片雲海，浮島繞著主峰往上；峰頂削平成仙宗的白玉廣場 ──
/** 雲海的雲面高度 */
export const SEA_Y = 175;
/** 峰頂廣場（終章） */
export const SUMMIT = { x: 0, z: -345, y: 296, r: 32 };
/** 雲海區：主峰四周的大圓（高度在 SKY_Y 以上、z 在 SKY_Z 以北） */
const SKY_C = new THREE.Vector2(30, -365);
const SKY_R = 235;
const SKY_Y = 95;
const SKY_Z = -226;

// ── 山谷：從山門一路往北攀升到主峰腳下（第一～三章），岩台長在谷壁上 ──
export const valleyCenter = (z: number) => 3 * Math.sin(z * 0.04);
export const valleyHalf = (z: number) =>
  17 + (valueNoise2(z * 0.05, 3.3, 5) - 0.5) * 6 + (valueNoise2(z * 0.13, 9.1, 6) - 0.5) * 3;
/** 東側谷壁內緣的 x（棧道沿著它走） */
export const eastWallX = (z: number) => valleyCenter(z) + valleyHalf(z);
const wallTop = (z: number) => 22 + (100 - z) * 0.14 + Math.max(0, -100 - z) * 0.55;
const valleyMask = (z: number) => smoothstep(97, 92, z) * smoothstep(-286, -274, z);

interface Shelf { cx: number; cz: number; hx: number; hz: number; h: number; edge: number; wobble: number; }
/** 可行走的岩台（全是地形的一部分） */
export const SHELVES: Shelf[] = [
  { cx: 0, cz: 91, hx: 30, hz: 7, h: 8.5, edge: 1.2, wobble: 0.5 },        // 山門台
  { cx: 0, cz: 74, hx: 30, hz: 10, h: 11.2, edge: 1.0, wobble: 0.45 },      // 銅鐘台
  { cx: 0, cz: 41.5, hx: 30, hz: 7.5, h: 17, edge: 1.0, wobble: 0.45 },     // 石燈台（北邊接吊橋）
  { cx: 0, cz: -23, hx: 30, hz: 17, h: 21, edge: 1.0, wobble: 0.45 },       // 古松台
  { cx: 0, cz: -70, hx: 34, hz: 30.5, h: 32.6, edge: 1.2, wobble: 0.45 },   // 後山崖（第二章起點：踏雲碑）
  // 第二章「言師採藥去」
  { cx: 0, cz: -116.25, hx: 30, hz: 8.75, h: 33.4, edge: 1.0, wobble: 0.4 }, // 竹林台（前面要二段跳）
  { cx: 0, cz: -142, hx: 30, hz: 5, h: 34.2, edge: 1.0, wobble: 0.4 },       // 斬竹過澗
  { cx: 0, cz: -165, hx: 30, hz: 5, h: 34, edge: 1.0, wobble: 0.4 },         // 壁行過澗
  { cx: 0, cz: -192, hx: 30, hz: 7, h: 37, edge: 1.0, wobble: 0.4 },         // 飛瀑潭（前面是靈燈）
  { cx: 0, cz: -207.5, hx: 30, hz: 8.5, h: 55, edge: 1.0, wobble: 0.35 },    // 瀑頂藥圃
  // 第三章「只在此山中」：中間是棧道與石林，盡頭是劍冢
  { cx: 0, cz: -262, hx: 30, hz: 9, h: 72, edge: 1.0, wobble: 0.35 },       // 劍冢
];

/**
 * 第二章壁行岩脊：西側（左手邊）谷壁伸出的山嘴，橫跨斬竹台與壁行台之間的山澗。
 * 東面是一整片平直峭壁（貼金符、可壁行）；脊頂往西陡升併入谷壁，太陡站不住，上面是松林。
 * faceX 對齊地形網格線（-59.6 + 0.9k），崖面才會畫得筆直。
 */
export const SPUR = { faceX: -2.0, z0: -163, z1: -144, top: 41, rise: 1.7, round: 2.5, edge: 1.0 };
function spurHeight(x: number, z: number, floor: number, xc: number, half: number): number {
  const s = SPUR;
  if (x > s.faceX + s.edge || z > s.z1 + s.edge + 1.5 || z < s.z0 - s.edge - 1.5) return -Infinity;
  const dx = xc - x; // 往西的距離（谷心為 0）
  if (dx > half + 7) return -Infinity; // 已經埋進谷壁裡
  // 平面：往西延伸進谷壁的長條，東側兩角倒圓
  const cz = (s.z0 + s.z1) / 2, hz = (s.z1 - s.z0) / 2;
  const qx = x - s.faceX + s.round;
  const qz = Math.abs(z - cz) - hz + s.round;
  let d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - s.round;
  // 南北兩端的崖面不規則一點；東面保持平直（壁行用）
  d += (valueNoise2(x * 0.35, z * 0.35, 77) - 0.5) * 1.4 * smoothstep(0.5, 4, s.faceX - x);
  if (d >= s.edge) return -Infinity;
  const back = Math.max(0, s.faceX - x);
  // 崖頂邊緣高低錯落（壁行碰撞面頂在 39.6，崖頂最低也在 40 以上）
  const lip = (valueNoise2(z * 0.32, 3.1, 79) - 0.5) * 1.8 + (valueNoise2(z * 1.1, 5.3, 80) - 0.5) * 0.4;
  let crest = s.top + lip + back * s.rise + (valueNoise2(x * 0.18, z * 0.18, 78) - 0.5) * 1.6 * smoothstep(0, 3, back);
  crest = Math.min(crest, wallTop(z) - 8);
  if (d <= 0) return crest;
  return THREE.MathUtils.lerp(crest, floor, Math.pow(d / s.edge, 0.7));
}

/**
 * 飛瀑潭的「煙囪」：瀑頂崖壁伸出的兩道岩壁，夾出一道岩縫；縫底卡著一塊大石（石楣）。
 * 在縫裡左右蹬牆上到大石（47）→ 抓上西岩壁頂（51.4）→ 翻上瀑頂（55）。
 * 東岩壁頂（52.6）是選擇性的：從西岩壁跳過岩縫，半空吃到靈氣光點再二段跳才搆得到。
 * 內側兩面與大石正面都對齊網格線、旁邊再加一條細縫線（見 createTerrain），畫出來才是垂直的。
 */
export const CHIMNEY = { westFace: 3.4, eastFace: 7.9, backZ: -197.3, frontZ: -193.7, floor: 37, ledge: 47 };
export interface Outcrop { x0: number; x1: number; z0: number; z1: number; h: number; round: number; weather?: number; }
const OUTCROPS: Outcrop[] = [
  { x0: 0.7, x1: CHIMNEY.westFace, z0: -202.5, z1: CHIMNEY.frontZ, h: 51.4, round: 0.3, weather: 1.6 },  // 西岩壁
  { x0: CHIMNEY.eastFace, x1: 10.6, z0: -202.5, z1: CHIMNEY.frontZ, h: 52.6, round: 0.3, weather: 2.0 }, // 東岩壁
  { x0: CHIMNEY.westFace, x1: CHIMNEY.eastFace, z0: -202.5, z1: CHIMNEY.backZ, h: CHIMNEY.ledge, round: 0 }, // 縫底大石
];
function outcropHeight(o: Outcrop, x: number, z: number, floor: number): number {
  if (x < o.x0 - 0.4 || x > o.x1 + 0.4 || z < o.z0 - 0.4 || z > o.z1 + 0.4) return -Infinity;
  const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2, bx = (o.x1 - o.x0) / 2, bz = (o.z1 - o.z0) / 2;
  const qx = Math.abs(x - cx) - bx + o.round, qz = Math.abs(z - cz) - bz + o.round;
  const d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - o.round;
  const edge = 0.3; // 很快落到地面：細縫線上那一點就已經是地面高度
  if (d >= edge) return -Infinity;
  // 頂面：靠崖那段平（可站），往潭那頭風化、變低變不平
  let top = o.h;
  if (o.weather) {
    const k = smoothstep(o.z1 - 3.4, o.z1, z);
    top -= o.weather * k + (valueNoise2(x * 0.9, z * 0.9, 81) - 0.5) * 0.5 * k;
  }
  if (d <= 0) return top;
  return THREE.MathUtils.lerp(top, floor, Math.pow(d / edge, 0.7));
}

/**
 * 第四章井底：劍冢北面峭壁伸出的三塊岩架（地形：後半併進峭壁，底下一路接到谷底，像從崖壁長出來的岩肋）。
 * 左右兩側與前緣都對齊網格線（x = -59.6 + 0.9k、z = -290 + 0.9m），旁邊再加細縫線，崖面才會是垂直的。
 */
export const WELL_LEDGES: Outcrop[] = [
  { x0: -8.3, x1: -1.1, z0: -285, z1: -277.4, h: 80.2, round: 0.3, weather: 0.2 },   // 第一塊：浮石上來（西緣貼著第三塊，踏劍失手會掉在這裡）
  { x0: 6.1, x1: 12.4, z0: -285, z1: -277.4, h: 91, round: 0.3, weather: 0.2 },      // 第二塊：石燈、築基碑
  { x0: -14.6, x1: -8.3, z0: -285, z1: -277.4, h: 95.5, round: 0.3, weather: 0.2 },  // 第三塊：踏劍過去、御劍起飛
];

// ── 飛瀑的水從哪來：西壁高處的細瀑 → 瀑頂藥圃旁的小水潭 → 溪流 → 崖口落成飛瀑 → 潭 → 出水口再落入深谷 ──
/** 西側谷壁升過瀑頂藥圃（h=55）的位置：細瀑就從這面壁上落下 */
function westWallFoot(z: number, level: number): number {
  const xc = valleyCenter(z), half = valleyHalf(z);
  for (let dx = half - 2; dx < half + 8; dx += 0.05) {
    const x = xc - dx;
    const wallK = smoothstep(half, half + 5, dx + (valueNoise2(x * 0.15, z * 0.15, 41) - 0.5) * 3);
    const wallH = wallTop(z) + (fbm2(x * 0.04, z * 0.04, 3, 51) - 0.5) * 12;
    if (THREE.MathUtils.lerp(RAVINE_FLOOR, wallH, wallK) > level + 0.3) return x;
  }
  return xc - half - 2.7;
}
export const SRC_Z = -211.5;
export const SRC_FOOT = westWallFoot(SRC_Z, 55);
const SRC_X = SRC_FOOT + 2.4;
interface Creek { pts: [number, number][]; hw0: number; hw1: number; depth: number; level: number; }
export const CREEKS: Creek[] = [
  // 瀑頂藥圃：源頭水潭 → 菜畦西側 → 崖口（終點越過崖緣，河道把崖口切出缺口）
  { pts: [[SRC_X + 1.4, SRC_Z + 0.5], [(SRC_X + 1.4 - 12.6) / 2, -209.9], [-12.6, -207.6], [-11.3, -204.6], [-9.8, -201.9], [-7.9, -200.3], [-7.0, -198.2]],
    hw0: 0.7, hw1: 1.15, depth: 0.42, level: 55 },
  // 飛瀑潭：出水口往南，從岩台南緣落入深谷
  { pts: [[-7.5, -194.2], [-8.5, -191.2], [-9.0, -188.3], [-8.8, -185.6], [-8.7, -182.5]],
    hw0: 0.75, hw1: 0.6, depth: 0.36, level: 37 },
];
export const PONDS = [
  { x: SRC_X, z: SRC_Z, r: 1.9, depth: 0.45, level: 55 },   // 細瀑落下的源頭水潭
  { x: -7.0, z: -196.4, r: 2.9, depth: 0.5, level: 37 },    // 飛瀑潭
];
/** 水面比岸低多少 */
export const WATER_SINK = 0.16;
const WATER_BOX = [-30, -3, -216, -181];

/** 點到折線的距離與沿線參數（0..1） */
function polyDist(x: number, z: number, pts: [number, number][]): [number, number] {
  let best = Infinity, along = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const vx = bx - ax, vz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    const d = Math.hypot(x - ax - vx * t, z - az - vz * t);
    if (d < best) { best = d; along = (i + t) / (pts.length - 1); }
  }
  return [best, along];
}

/** 溪流河道與水潭往下挖的深度 */
export function waterCarve(x: number, z: number): number {
  if (x < WATER_BOX[0] || x > WATER_BOX[1] || z < WATER_BOX[2] || z > WATER_BOX[3]) return 0;
  let c = 0;
  for (const k of CREEKS) {
    const [d, along] = polyDist(x, z, k.pts);
    const hw = k.hw0 + (k.hw1 - k.hw0) * along;
    if (d < hw + 0.4) c = Math.max(c, k.depth * (1 - smoothstep(hw - 0.3, hw + 0.35, d)));
  }
  for (const p of PONDS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r + 0.4) c = Math.max(c, p.depth * (1 - smoothstep(p.r - 0.6, p.r + 0.3, d)));
  }
  return c;
}

/** 後山崖（一、二章交界）草叢裡踩出來的小徑 */
export const TRAIL: [number, number][] = [
  [0.4, -39.4], [-1.0, -46], [0.9, -53.5], [2.2, -60.5], [0.8, -68], [-1.6, -75], [-1.9, -81.5], [0.0, -87.5], [0.5, -94], [0.0, -100.6],
];
export function trailDistance(x: number, z: number): number {
  if (z > -36 || z < -104) return Infinity;
  return polyDist(x, z, TRAIL)[0];
}

function shelfHeight(s: Shelf, x: number, z: number, floor: number): number {
  const dx = Math.abs(x - s.cx) - s.hx, dz = Math.abs(z - s.cz) - s.hz;
  let d = Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
  // 離跳躍路線（x≈0）越遠，崖緣越不規則、往谷壁退縮成山嘴形；路線附近保持精準
  const away = s.hx > 10 ? smoothstep(5, 16, Math.abs(x - s.cx)) : 0;
  d += (valueNoise2(x * 0.2 + s.cz, z * 0.2, 31) - 0.5) * 2 * (s.wobble + away * 2.2);
  d += away * away * 3.0;
  if (d >= s.edge) return -Infinity;
  if (d <= 0) return s.h;
  // 崖面：上緣略圓、往下陡落
  return THREE.MathUtils.lerp(s.h, floor, Math.pow(d / s.edge, 0.7));
}

/** 山村土路（地形著色用） */
const ROADS: [number, number][][] = [
  [[0, 186], [-2, 172], [1.5, 160], [0, 148], [-2.5, 134], [0, 122]],
  [[-1.5, 168], [-9, 166.5]],
  [[1.5, 160], [10, 159.5]],
  [[0, 146], [-11, 141]],
  [[-1, 140], [11, 137]],
];
function segDist(px: number, pz: number, a: [number, number], b: [number, number]) {
  const vx = b[0] - a[0], vz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((px - a[0]) * vx + (pz - a[1]) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(px - a[0] - vx * t, pz - a[1] - vz * t);
}
export function roadDistance(x: number, z: number): number {
  let d = Infinity;
  ROADS.forEach((r, ri) => {
    for (let i = 0; i < r.length - 1; i++) d = Math.min(d, segDist(x, z, r[i], r[i + 1]) - (ri === 0 ? 0.5 : 0));
  });
  return d;
}

function naturalHeight(x: number, z: number): number {
  let h = (fbm2(x * 0.006, z * 0.006, 5, 3) - 0.45) * 26;
  const dx = x - MAIN_PEAK.x, dz = z - MAIN_PEAK.y;
  const d = Math.sqrt(dx * dx + dz * dz);
  const ridge = ridged2(x * 0.012, z * 0.012, 4, 11);
  h += 270 * Math.exp(-Math.pow(d / 115, 1.35)) * (0.75 + 0.45 * ridge);
  const peaks: [number, number, number, number][] = [
    [-170, -140, 120, 60], [190, -170, 135, 65], [-260, -320, 160, 80],
    [280, -330, 150, 75], [-320, 40, 90, 70], [330, 60, 100, 70],
  ];
  for (const [px, pz, ph, pr] of peaks) {
    const pd = Math.hypot(x - px, z - pz);
    h += ph * Math.exp(-Math.pow(pd / pr, 1.5)) * (0.7 + 0.5 * ridge);
  }
  // 起點山村平坦
  const flat = smoothstep(70, 30, Math.hypot(x, z - 150));
  h = h * (1 - flat) + 2 * flat;
  h -= smoothstep(330, 450, Math.hypot(x, z * 0.9)) * 60;
  return h;
}

/** 地形高度（解析函式：渲染與碰撞共用） */
export function terrainHeight(x: number, z: number): number {
  let h = naturalHeight(x, z);
  const vm = valleyMask(z);
  if (vm > 0) {
    const half = valleyHalf(z);
    const dx = Math.abs(x - valleyCenter(z));
    const wallK = smoothstep(half, half + 5, dx + (valueNoise2(x * 0.15, z * 0.15, 41) - 0.5) * 3);
    const wallH = Math.max(h, wallTop(z) + (fbm2(x * 0.04, z * 0.04, 3, 51) - 0.5) * 12);
    let carved = THREE.MathUtils.lerp(RAVINE_FLOOR, wallH, wallK);
    for (const s of SHELVES) carved = Math.max(carved, shelfHeight(s, x, z, RAVINE_FLOOR));
    carved = Math.max(carved, spurHeight(x, z, RAVINE_FLOOR, valleyCenter(z), half));
    for (const o of OUTCROPS) carved = Math.max(carved, outcropHeight(o, x, z, RAVINE_FLOOR));
    carved -= waterCarve(x, z);
    h = THREE.MathUtils.lerp(h, carved, vm);
  }

  // 井底北面峭壁伸出的岩架
  if (z < -270 && z > -290) for (const l of WELL_LEDGES) h = Math.max(h, outcropHeight(l, x, z, RAVINE_FLOOR));

  // 峰頂：削成平整的白玉廣場，外圈收成圓潤的崖緣
  const sd = Math.hypot(x - SUMMIT.x, z - SUMMIT.z);
  if (sd < SUMMIT.r + 22) {
    // 廣場邊緣往外是一圈不規則、往下收的山肩（不是直上直下的圓柱）
    const n = (fbm2(x * 0.06, z * 0.06, 3, 93) - 0.5) * 9 + (valueNoise2(x * 0.3, z * 0.3, 91) - 0.5) * 2;
    const k = smoothstep(SUMMIT.r + 20, SUMMIT.r, sd + Math.max(0, n) * smoothstep(SUMMIT.r, SUMMIT.r + 4, sd));
    h = THREE.MathUtils.lerp(h, SUMMIT.y, Math.pow(k, 1.4));
  }

  // 石階所在的山坡：從山村緩緩升到山門台（在山谷之後取最大值，接縫不會出現坑）
  const ramp = smoothstep(24, 15, Math.abs(x)) * smoothstep(125, 120, z) * smoothstep(80, 86, z);
  if (ramp > 0) {
    const rampH = 2 + THREE.MathUtils.clamp((121 - z) / 24, 0, 1) * 6.5;
    h = Math.max(h, THREE.MathUtils.lerp(h, rampH, ramp));
  }
  return h;
}

export function terrainNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 0.35;
  const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

/**
 * 站立用的坡面法線：每個方向取兩側（單邊差分）裡比較平的那一邊。
 * 站在崖緣上（一邊平、一邊是峭壁）算平地，不會被當成陡坡滑下去；真正的斜坡兩邊都斜，照樣會滑。
 */
export function standNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 0.3;
  const h = terrainHeight(x, z);
  const xp = terrainHeight(x + e, z) - h, xm = h - terrainHeight(x - e, z);
  const zp = terrainHeight(x, z + e) - h, zm = h - terrainHeight(x, z - e);
  const gx = Math.abs(xp) < Math.abs(xm) ? xp : xm;
  const gz = Math.abs(zp) < Math.abs(zm) ? zp : zm;
  return out.set(-gx, e, -gz).normalize();
}

/** 不等距網格：關卡走廊細、遠景粗 */
function axis(min: number, max: number, fineMin: number, fineMax: number, fine: number, coarse: number): number[] {
  const out: number[] = [];
  let v = min;
  while (v < max) {
    out.push(v);
    v += v >= fineMin && v < fineMax ? fine : coarse;
  }
  out.push(max);
  return out;
}

/**
 * 在網格裡插入貼著某條線的細縫線：峭壁頂在網格線上、腳在 0.05 外的細縫線上，
 * 畫出來就是垂直的（否則 0.9 的網格會把短峭壁畫成斜的，人貼牆時會像陷進石頭裡）。
 */
function withSlivers(base: number[], extra: number[]): number[] {
  const all = [...base, ...extra].sort((a, b) => a - b);
  return all.filter((v, i) => i === 0 || v - all[i - 1] > 0.01);
}
const SLIVER_X = [
  SPUR.faceX + 0.05,                                   // 壁行岩脊東面
  CHIMNEY.westFace + 0.05, CHIMNEY.eastFace - 0.05,    // 煙囪內側兩面
  0.7 - 0.05, 10.6 + 0.05,                             // 兩道岩壁外側
  ...WELL_LEDGES.flatMap((l) => [l.x0 - 0.05, l.x1 + 0.05]), // 井底岩架兩側
];
const SLIVER_Z = [CHIMNEY.backZ + 0.05, CHIMNEY.frontZ + 0.05, WELL_LEDGES[0].z1 + 0.05];

export function createTerrain(): THREE.Mesh {
  const H = WORLD_SIZE / 2;
  const xs = withSlivers(axis(-H, H, -62, 62, 0.9, 3.2), SLIVER_X);
  const zs = withSlivers(axis(-H, H, -292, 200, 0.9, 3.2), SLIVER_Z);
  const nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = (j * nx + i) * 3;
      pos[k] = xs[i];
      pos[k + 1] = terrainHeight(xs[i], zs[j]);
      pos[k + 2] = zs[j];
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(nx * nz * 3);
  for (let v = 0; v < nx * nz; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const steep = 1 - nrm.getY(v);
    const moss = fbm2(x * 0.05, z * 0.05, 3, 21);
    let c = 0.92 - smoothstep(0.25, 0.75, steep) * 0.55;
    c -= smoothstep(0.55, 0.8, moss) * 0.18 * (1 - steep);
    c += smoothstep(120, 200, y) * 0.08;
    // 土路：較深的淡赭墨，邊緣斑駁
    if (z > 115) {
      const rd = roadDistance(x, z) + (valueNoise2(x * 1.3, z * 1.3, 77) - 0.5) * 0.9;
      c -= smoothstep(1.6, 0.6, rd) * 0.2;
    }
    // 後山崖的小徑：踩禿的泥土，比村裡的路窄、淡
    const td = trailDistance(x, z);
    if (td < 2) c -= smoothstep(1.25, 0.45, td + (valueNoise2(x * 1.5, z * 1.5, 79) - 0.5) * 0.7) * 0.17;
    // 溪岸濕土
    const wc = waterCarve(x, z);
    if (wc > 0.01) c -= smoothstep(0.0, 0.2, wc) * 0.12;
    colors[v * 3] = c;
    colors[v * 3 + 1] = c * 0.985;
    colors[v * 3 + 2] = c * 0.955;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = makeInkMaterial({ vertexColors: true, stroke: 0.85, strokeScale: 0.35, lift: 0.22 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrain';
  return mesh;
}

/**
 * 空氣牆：山門以北只能待在谷內（不能爬上兩側谷壁或繞到山壁頂上），也不能走出谷底盡頭。
 * 回傳往內推的水平法線（沒碰到則為 null）。
 */
const _wallN = new THREE.Vector2();
export function clampPlayArea(pos: THREE.Vector3): THREE.Vector2 | null {
  const PLAY_NORTH = -300;
  let hit = false;
  _wallN.set(0, 0);
  // 雲海區：主峰四周一個大圓（第四章以後御劍飛行的範圍）
  if (pos.y > SKY_Y && pos.z < SKY_Z) {
    const dx = pos.x - SKY_C.x, dz = pos.z - SKY_C.y;
    const d = Math.hypot(dx, dz);
    if (d > SKY_R) {
      pos.x = SKY_C.x + (dx / d) * SKY_R;
      pos.z = SKY_C.y + (dz / d) * SKY_R;
      _wallN.set(-dx / d, -dz / d);
      return _wallN;
    }
    return null;
  }
  if (pos.z < 100) {
    const xc = valleyCenter(pos.z);
    const lim = valleyHalf(pos.z) - 0.4;
    const dx = pos.x - xc;
    if (Math.abs(dx) > lim) {
      if (pos.z > 95 && Math.abs(dx) > lim + 1.5) {
        // 從山村外側往北走：擋在谷口那條線上，而不是把人瞬移進谷裡
        pos.z = 100;
        _wallN.y = 1;
      } else if (pos.y > SKY_Y && pos.z < SKY_Z + 30 && Math.abs(dx) > lim + 1.5) {
        // 從雲海往南飛到谷外：擋在雲海區的南界，而不是瞬移進谷裡
        pos.z = SKY_Z - 0.01;
        _wallN.set(0, -1);
      } else {
        pos.x = xc + Math.sign(dx) * lim;
        _wallN.x = -Math.sign(dx);
      }
      hit = true;
    }
  }
  if (pos.z < PLAY_NORTH) {
    pos.z = PLAY_NORTH;
    _wallN.y = 1;
    hit = true;
  }
  return hit ? _wallN : null;
}

/** 劍冢所在的井底（四面峭壁、往上是第四章的御劍上升路線）：不算墜入雲海 */
export function inGraveWell(x: number, z: number): boolean {
  return z > -300 && Math.abs(x - valleyCenter(z)) < valleyHalf(z) + 1;
}

/** 墜入雲海：在雲海區、雲面以下（且不在谷內、井底） */
export function lostInClouds(p: THREE.Vector3): boolean {
  if (p.z > SKY_Z || p.y > SEA_Y - 6) return false;
  if (inGraveWell(p.x, p.z)) return false;
  return Math.hypot(p.x - SKY_C.x, p.z - SKY_C.y) < SKY_R + 20;
}

/** 是否在山谷內（佈景散佈時避開） */
export function inValley(x: number, z: number, margin = 4): boolean {
  if (valleyMask(z) < 0.5) return false;
  return Math.abs(x - valleyCenter(z)) < valleyHalf(z) + margin;
}
