import * as THREE from 'three';
import { terrainHeight, SPUR, CHIMNEY, CREEKS, PONDS, WATER_SINK, SRC_FOOT, SRC_Z, trailDistance, valleyCenter } from './terrain';
import { addBox, addCyl } from './colliders';
import { makeRockGeometry, rockMat } from './rock';
import { ribbonPost, plantPines } from './props';
import { field, scatterGrass, scatterPampas, roadPebbles } from './village';
import { bambooGrove, waterfall, creekSurface, pondSurface, talisman, type FxRefs } from './scenery2';
import { Lantern, TriggerZone } from '../gameplay/mechanisms';
import { Stele, CuttableBamboo, SpiritLantern, SpiritOrb, HerbBasket } from '../gameplay/mechanisms2';
import { services } from '../gameplay/world';
import { PoemSpot } from '../gameplay/poemSpots';
import { mulberry32, valueNoise2 } from '../util/noise';
import { makeInkMaterial } from '../render/inkMaterial';

const B = -34;

export type FxCtx = FxRefs;

function hintZone(cx: number, cz: number, r: number, y0: number, y1: number, text: string, seconds = 6) {
  new TriggerZone(new THREE.Vector3(cx - r, y0, cz - r), new THREE.Vector3(cx + r, y1, cz + r), () => services.hint(text, seconds));
}

const vineMat = makeInkMaterial({ base: '#4d4a42', stroke: 0, side: THREE.DoubleSide, lift: 0.05 });
/** 從崖頂垂下的一條藤蔓（貼著崖面）；yaw = 崖面朝向 */
function hangVine(g: THREE.Group, x: number, yTop: number, z: number, L: number, yaw: number, seed: number) {
  const pos: number[] = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const w0 = 0.07 * (1 - t0 * 0.7), w1 = 0.07 * (1 - t1 * 0.7);
    const a0 = Math.sin(t0 * 7 + seed) * 0.12, a1 = Math.sin(t1 * 7 + seed) * 0.12;
    const ya = -t0 * L, yb = -t1 * L;
    pos.push(a0 - w0, ya, 0, a0 + w0, ya, 0, a1 + w1, yb, 0, a0 - w0, ya, 0, a1 + w1, yb, 0, a1 - w1, yb, 0);
    // 一片葉子
    if (i % 2 === 1) {
      const sd = (i % 4 === 1 ? 1 : -1) * 0.22;
      pos.push(a0, ya, 0, a0 + sd, ya - 0.1, 0, a0 + sd * 0.4, ya - 0.24, 0);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const vine = new THREE.Mesh(geo, vineMat);
  vine.position.set(x, yTop, z);
  vine.rotation.y = yaw;
  g.add(vine);
}

/**
 * 飛瀑潭的煙囪：瀑頂崖壁伸出的兩道岩壁（地形，見 terrain.ts 的 CHIMNEY）。
 * 內側兩面貼金符，背後是看不見的壁行碰撞面；岩壁腳下散些落石，外側垂幾條藤。
 */
function chimney(g: THREE.Group) {
  const C = CHIMNEY;
  const z0 = C.backZ + 0.05, z1 = C.frontZ - 0.3; // 內側筆直、可以蹬的那段
  const cz = (z0 + z1) / 2, len = z1 - z0;
  const top = C.ledge + 1.5, bottom = C.floor - 1;
  for (const [face, side] of [[C.westFace + 0.07, 1], [C.eastFace - 0.07, -1]] as const) {
    // 方塊整個埋在岩壁裡，只有朝縫的那一面露在崖面前一點點
    const c = addBox(new THREE.Vector3(face - side * 0.4, (top + bottom) / 2, cz), new THREE.Vector3(0.8, top - bottom, len), 0);
    c.runnable = true;
    c.noGrab = true;
    c.noStand = true;
    for (let i = 0; i < 4; i++) {
      talisman(g, face + side * 0.01, 39.2 + i * 2.1, cz + (i % 2 ? 0.6 : -0.6), side > 0 ? Math.PI / 2 : -Math.PI / 2);
    }
  }
  // 落石（不擋住岩縫入口）
  for (const [x, z, s, seed] of [[0.0, -195.6, 0.8, 11], [-0.3, -197.9, 0.6, 12], [11.4, -195.4, 0.9, 13], [1.8, -192.9, 0.75, 15], [9.6, -193.0, 0.7, 16]] as const) {
    boulder(g, x, z, s, seed);
  }
  // 外側與端面垂下的藤
  for (const [x, z, yaw, L, k] of [[0.63, -196.2, -Math.PI / 2, 3.5, 1], [0.63, -198.1, -Math.PI / 2, 5.2, 2], [10.67, -195.4, Math.PI / 2, 4.4, 3],
    [10.67, -197.6, Math.PI / 2, 2.6, 4], [1.7, -193.63, 0, 3.0, 5], [9.4, -193.63, 0, 4.8, 6]] as const) {
    const inX = x < 5 ? Math.max(x, 1.0) + 0.3 : Math.min(x, 10.3) - 0.3;
    hangVine(g, x, terrainHeight(inX, Math.min(z, C.frontZ - 0.3)) - 0.1, z, L, yaw, k);
  }
}

function boulder(group: THREE.Group, x: number, z: number, s: number, seed: number) {
  const m = new THREE.Mesh(makeRockGeometry(1, 1.1, 6, seed), rockMat);
  m.position.set(x, terrainHeight(x, z) - 0.25 * s, z);
  m.scale.set(s, s * 0.62, s * 0.9);
  m.rotation.y = seed * 1.7;
  group.add(m);
  addCyl(x, z, 0.8 * s, m.position.y - 1, m.position.y + 0.6 * s);
}

const near = (x: number, z: number, cx: number, cz: number, r: number) => Math.hypot(x - cx, z - cz) < r;

/** 彩蛋〈緣起〉：後山崖西側、離小徑老遠的芒草叢裡，一個石墩上擱著烏紗帽（掛冠而去） */
const HAT_Z = -70.5;
const HAT_X = valleyCenter(HAT_Z) - 10.4;

/** 後山崖（一、二章交界）：芒草與野草之間踩出來的一條小徑 */
function backCliffMeadow(g: THREE.Group) {
  const onShelf = (x: number, z: number) => Math.abs(terrainHeight(x, z) - 32.6) < 0.25;
  const clear = (x: number, z: number, r: number) =>
    near(x, z, 4.5, -90, 2.2 + r) || near(x, z, -5, -93, 1.4 + r) || near(x, z, 0.3, -41, 1.5 + r) ||
    near(x, z, HAT_X, HAT_Z, 0.8 + r * 0.35); // 石墩四周只留一小塊空地，芒草把它掩住
  const area: [number, number, number, number] = [-19, 19, -100.5, -39.5];
  scatterGrass(g, 1900, 83, (x, z, rnd) => {
    if (!onShelf(x, z) || clear(x, z, 0)) return false;
    const td = trailDistance(x, z);
    if (td < 0.75) return false;
    if (td < 1.6) return rnd() < 0.35;
    return valueNoise2(x * 0.25, z * 0.25, 5) > 0.4 || rnd() < 0.1; // 成叢、留白
  }, area, { sway: 0.16, lift: 0.3 });
  scatterPampas(g, 400, 84, (x, z, rnd) => {
    if (!onShelf(x, z) || clear(x, z, 1.4)) return false;
    const td = trailDistance(x, z);
    if (td < 2.0) return false;
    if (td < 3.6) return rnd() < 0.6; // 小徑兩旁一路都是高草
    return valueNoise2(x * 0.17, z * 0.17, 9) > 0.52;
  }, area);
  roadPebbles(g, 110, 85, area, trailDistance, [0.85, 1.9]);
  // 靠谷壁幾株松、幾塊石頭
  const xc = (z: number) => valleyCenter(z);
  const pines: [number, number, number, number, number][] = [];
  for (const [dx, z, s] of [[-13, -50, 1.1], [12.5, -58, 1.2], [-12, -71, 0.95], [13.5, -79, 1.05], [-13.5, -86, 1.15], [11.5, -45, 0.9], [-14.5, -63, 1.0]] as const) {
    const x = xc(z) + dx;
    if (onShelf(x, z)) pines.push([x, terrainHeight(x, z), z, s, 0.04]);
  }
  plantPines(g, pines, 86);
  for (const [dx, z, s, seed] of [[-9.5, -52, 1.3, 1], [8.8, -66, 1.7, 2], [-8, -79, 1.1, 3], [10.5, -88, 1.4, 4], [-11, -96, 1.6, 5], [7.5, -47, 0.9, 6]] as const) {
    const x = xc(z) + dx;
    if (onShelf(x, z)) boulder(g, x, z, s, seed);
  }
}

/** 壁行岩脊：東面貼金符（看不見的壁行碰撞面貼著崖面），脊上一片松林 */
function spurRunFace(g: THREE.Group) {
  const s = SPUR;
  const z0 = s.z0 + s.round, z1 = s.z1 - s.round; // 筆直的那段崖面
  const len = z1 - z0;
  const top = s.top - 1.4;
  const c = addBox(new THREE.Vector3(s.faceX + 0.06 - 0.4, (B + top) / 2, (z0 + z1) / 2), new THREE.Vector3(0.8, top - B, len), 0);
  c.runnable = true;
  c.noGrab = true;
  c.noStand = true;
  for (let i = 0; i < Math.floor(len / 2.2); i++) {
    talisman(g, s.faceX + 0.08, 37.9 - (i % 2) * 0.55, z1 - 1.1 - i * 2.2, Math.PI / 2);
  }
  // 崖頂垂下的藤蔓（貼著崖面，不擋路）
  const vr = mulberry32(89);
  for (let k = 0; k < 13; k++) {
    const z = s.z0 + 1.2 + vr() * (s.z1 - s.z0 - 2.4);
    hangVine(g, s.faceX + 0.07, terrainHeight(s.faceX - 0.08, z) - 0.1, z, 1.8 + vr() * 4.2, Math.PI / 2, k);
  }
  // 脊上的松林：站不住的陡坡＋一棵挨一棵的樹
  const rnd = mulberry32(87);
  const spots: [number, number, number, number, number][] = [];
  for (let z = s.z0 + 1.0; z <= s.z1 - 1.0; z += 1.9) {
    for (let back = 0.9; back < 12; back += 1.8 + rnd() * 0.8) {
      const x = s.faceX - back - rnd() * 0.5;
      const zz = z + (rnd() - 0.5) * 1.2;
      if (rnd() < 0.18) continue;
      spots.push([x, terrainHeight(x, zz), zz, 0.75 + rnd() * 0.5, 0.12 + rnd() * 0.22]);
    }
  }
  plantPines(g, spots, 88);
}

/** 飛瀑的水源：西壁細瀑 → 水潭 → 溪流 → 飛瀑 → 潭 → 出水口落入深谷 */
function waterworks(scene: THREE.Scene, g: THREE.Group, fx: FxRefs) {
  const top55 = 55 - WATER_SINK, top37 = 37 - WATER_SINK;
  // 源頭：谷壁頂上落下的一道細瀑
  const wallTopY = Math.min(terrainHeight(SRC_FOOT - 4, SRC_Z) - 0.6, 128);
  waterfall(scene, { x: SRC_FOOT - 1.6, z: SRC_Z, width: 1.3, top: wallTopY, bottom: top55, yaw: Math.PI / 2, arc: 3.6, mist: 7 }, fx);
  for (const p of PONDS) pondSurface(scene, p.x, p.z, p.r + 0.3, p.level - WATER_SINK, fx);
  // 溪流＋崖口飛瀑
  const [herb, outflow] = CREEKS;
  const a = creekSurface(scene, herb.pts, herb.hw0, herb.hw1, top55, fx, herb.level);
  waterfall(scene, { x: a.lip.x, z: a.lip.z, width: 2.6, top: top55, bottom: top37, yaw: Math.atan2(a.dir.x, a.dir.z), arc: 2.0 }, fx);
  const b = creekSurface(scene, outflow.pts, outflow.hw0, outflow.hw1, top37, fx, outflow.level);
  waterfall(scene, { x: b.lip.x, z: b.lip.z, width: 1.5, top: top37, bottom: 12, yaw: Math.atan2(b.dir.x, b.dir.z), arc: 1.8, mist: 0 }, fx);
  // 溪岸：野草、卵石
  const creekDist = (x: number, z: number) => {
    let d = Infinity;
    for (const k of CREEKS) for (let i = 0; i < k.pts.length - 1; i++) {
      const [ax, az] = k.pts[i], [bx, bz] = k.pts[i + 1];
      const vx = bx - ax, vz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
      d = Math.min(d, Math.hypot(x - ax - vx * t, z - az - vz * t));
    }
    for (const p of PONDS) d = Math.min(d, Math.hypot(x - p.x, z - p.z) - p.r + 1);
    return d;
  };
  const flat = (x: number, z: number) => { const h = terrainHeight(x, z); return Math.abs(h - 55) < 0.2 || Math.abs(h - 37) < 0.2; };
  scatterGrass(g, 320, 91, (x, z, rnd) => {
    if (!flat(x, z)) return false;
    const d = creekDist(x, z);
    return d > 1.3 && d < 2.6 && rnd() < 0.8;
  }, [-28, -3, -216, -182], { sway: 0.14 });
  roadPebbles(g, 70, 92, [-28, -3, -216, -182], creekDist, [1.05, 1.6]);
}

/** 第二章「言師採藥去」：竹海與飛瀑 */
export function buildChapter2(scene: THREE.Scene, fx: FxCtx) {
  const g = new THREE.Group();
  g.name = 'chapter2';
  scene.add(g);
  const lanterns: Lantern[] = [];
  const steles: Stele[] = [];

  backCliffMeadow(g);
  new PoemSpot(scene, 'yuanqi', 'hat', HAT_X, terrainHeight(HAT_X, HAT_Z), HAT_Z, 1.3);
  new TriggerZone(new THREE.Vector3(-30, 28, -98), new THREE.Vector3(30, 45, -84), () => services.chapterEnter(2));

  // ── 踏雲碑：煉氣突破 ──
  steles.push(new Stele(scene, 4.5, 32.6, -90, 0, [
    '（碑上刻著四個大字：踏雲而上。）',
    '（底下是一段小字：「凡人修行，始於煉氣。靜心吐納，引天地清氣入體，循經脈周天而行，歸於丹田。」）',
    '（「氣聚丹田，則身輕如燕：足可踏雲再躍，身可附壁而行，劍可凌空而下。」）',
    '（你照著碑文靜心吐納、引氣周天——一股暖流自丹田升起。）',
  ], 'lianqi'));
  lanterns.push(new Lantern(scene, 'ch2', -5, 32.6, -93, Math.PI));
  hintZone(0, -98, 6, 30, 40, '二段跳：空中再按一次空白鍵（消耗靈力）', 6);

  // ── 竹林台 ──
  bambooGrove(g, 170, 51, [-24, 24, -124, -108], terrainHeight, (x, z) => Math.abs(x - 0.4) > 2.6 && terrainHeight(x, z) > 33 && !(Math.abs(x - 0.8) < 2 && z < -121));
  new CuttableBamboo(scene, 0.8, terrainHeight(0.8, -124.1), -124.1, 14, Math.PI);
  hintZone(0, -121, 4, 30, 40, '前面的山澗太寬了……這根老竹又高又直，砍倒它試試', 6);

  // ── 斬竹台 → 壁行岩脊（左手邊谷壁伸出來的山嘴） ──
  lanterns.push(new Lantern(scene, 'bamboo', -5, 34.2, -141, Math.PI));
  hintZone(1.5, -145, 3.5, 32, 40, '壁行：貼著左手邊有金符的山壁起跳，會順著崖壁跑過去；跑的途中可以按空白鍵蹬牆', 7);
  spurRunFace(g);

  // ── 壁行台 → 靈燈 ──
  lanterns.push(new Lantern(scene, 'wall', -5, 34, -164, Math.PI));
  hintZone(0, -168, 4, 32, 40, '下劈：空中按右鍵往下劈，劈中靈燈會被彈得更高', 7);
  new SpiritLantern(scene, 0, 35.2, -173.5);
  new SpiritLantern(scene, -1.2, 36.2, -177.8);
  new SpiritLantern(scene, 0.4, 37.2, -182);

  // ── 飛瀑潭：瀑頂崖壁伸出的兩道岩壁，岩縫裡左右蹬牆往上 ──
  waterworks(scene, g, fx);
  lanterns.push(new Lantern(scene, 'pool', 9, 37, -188, Math.PI));
  chimney(g);
  hintZone(5.65, -192.5, 3, 35, 42, '兩面岩壁之間：跳上去貼住，再按空白鍵蹬到對面，一路往上', 7);
  hintZone(5.65, -198.3, 2.2, 46, 50, '上到石楣了：跳起來抓住左邊的岩壁頂，再從那裡翻上瀑頂', 6);
  new SpiritOrb(scene, 5.65, 53.0, -198.3); // 岩縫上空：跳往東岩壁時吃到，可以再二段跳
  ribbonPost(g, 11.2, 37, -192.2);
  // 彩蛋〈尋仙〉：東岩壁頂（選擇性的平台）上插著一根竹杖
  new PoemSpot(scene, 'xunxian', 'staff', 9.5, terrainHeight(9.5, -197.9), -197.9, 0.5);

  // ── 瀑頂藥圃：字條 ──
  field(g, -6, -208, 7, 5);
  lanterns.push(new Lantern(scene, 'falltop', 4, 55, -203, Math.PI));
  new HerbBasket(scene, -2, 55, -204.5, [
    '（藥簍裡裝了半簍草藥，簍邊壓著一張字條。）',
    '「採藥去了，日落前回。若有人尋來，叫他自己上山。」',
    '（字跡瀟灑，落款只有一個「師」字。墨跡還沒乾透。）',
  ], () => services.chapterClear(2));

  return { lanterns, steles };
}
