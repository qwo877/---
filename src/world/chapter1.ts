import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';
import { RAVINE_FLOOR, terrainHeight, inValley } from './terrain';
import { addCyl } from './colliders';
import { taperedTube, needleCluster } from './pine';
import {
  stoneBlock, rockMesa, rockPillar, stairs, paifang, ribbonPost, house, scatterPines, scatterRocks,
} from './props';
import { Bell, Dummy, Lantern, RisingPillar, TriggerZone, WoodBarricade } from '../gameplay/mechanisms';
import { shot } from '../camera/director';
import { suspensionBridge } from './bridge';
import { ChildNPC } from '../gameplay/npc';
import { Villager } from '../gameplay/villager';
import { field, fence, well, haystack, woodpile, roadPebbles, scatterGrass } from './village';
import { roadDistance } from './terrain';
import { services } from '../gameplay/world';
import { PoemTablet } from '../gameplay/poemSpots';

const B = RAVINE_FLOOR - 2;

export interface ChapterInfo {
  spawn: THREE.Vector3;
  spawnYaw: number;
  lanterns: Lantern[];
  /** 古松下的採藥童子（通關後換台詞） */
  child: ChildNPC;
}

function hintZone(cx: number, cz: number, r: number, y0: number, y1: number, text: string, seconds = 6) {
  new TriggerZone(new THREE.Vector3(cx - r, y0, cz - r), new THREE.Vector3(cx + r, y1, cz + r), () => services.hint(text, seconds));
}

/** 千年古松：樹冠松針團就是踏台，盤旋而上 */
function giantPine(group: THREE.Group, x: number, y: number, z: number, pads: [number, number, number, number][]) {
  const trunkMat = makeInkMaterial({ vertexColors: false, base: '#7d776c', stroke: 0.9, strokeScale: 0.9 });
  const padMat = makeInkMaterial({ vertexColors: true, stroke: 0.2, strokeScale: 1.6, side: THREE.DoubleSide, lift: 0.3 });
  const trunkPts = [
    new THREE.Vector3(x, y - 2, z), new THREE.Vector3(x + 0.8, y + 4, z + 0.4), new THREE.Vector3(x - 0.6, y + 9, z - 0.5),
    new THREE.Vector3(x + 0.4, y + 14, z + 0.3), new THREE.Vector3(x - 0.2, y + 17, z),
  ];
  group.add(new THREE.Mesh(taperedTube(trunkPts, 1.45, 0.45, 9), trunkMat));
  // 盤根
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    const root = taperedTube([
      new THREE.Vector3(x, y + 1.2, z),
      new THREE.Vector3(x + Math.cos(a) * 1.8, y + 0.2, z + Math.sin(a) * 1.8),
      new THREE.Vector3(x + Math.cos(a) * 3.0, y - 0.4, z + Math.sin(a) * 3.0),
    ], 0.55, 0.12, 5);
    group.add(new THREE.Mesh(root, trunkMat));
  }
  addCyl(x, z, 1.35, y - 2, y + 17);
  const curve = new THREE.CatmullRomCurve3(trunkPts);
  pads.forEach(([px, ph, pz, pr], i) => {
    // 枝：從樹幹對應高度伸到松針團
    const t = THREE.MathUtils.clamp((ph - 0.6 - (y - 2)) / 19, 0.05, 0.98);
    const base = curve.getPointAt(t);
    const end = new THREE.Vector3(px, ph - 0.45, pz);
    const mid = base.clone().lerp(end, 0.55);
    mid.y -= 0.6;
    group.add(new THREE.Mesh(taperedTube([base, mid, end], 0.42, 0.16, 6), trunkMat));
    // 松針團頂面（約 0.08·w）對齊可站立的高度
    const w = pr * 1.15;
    const pad = new THREE.Mesh(needleCluster(w, pr * 1.05, 17 + i * 5, 1), padMat);
    pad.position.set(px, ph - w * 0.09, pz);
    pad.rotation.y = i * 1.3;
    group.add(pad);
    addCyl(px, pz, pr, ph - 0.9, ph);
  });
  // 樹冠：樹梢上方幾團大松針，不可站立
  const top = trunkPts[trunkPts.length - 1];
  const crown: [number, number, number, number][] = [[0, 1.0, 0, 3.4], [1.8, 0.2, 1.2, 2.4], [-1.9, 0.4, -0.8, 2.6], [0.4, 1.9, -0.6, 2.2]];
  crown.forEach(([dx, dy, dz, w], i) => {
    const c = new THREE.Mesh(needleCluster(w, w * 0.8, 91 + i * 13, 1), padMat);
    c.position.set(top.x + dx, top.y + dy, top.z + dz);
    c.rotation.y = i * 2.1;
    group.add(c);
  });
}

export function buildChapter1(scene: THREE.Scene): ChapterInfo {
  const g = new THREE.Group();
  g.name = 'chapter1';
  scene.add(g);
  const lanterns: Lantern[] = [];

  // ── 山腳村 ──
  house(g, -15, 166, 0.15);
  house(g, 15, 160, -0.2, 7, 5);
  house(g, -17, 141, 0.1, 5, 4);
  house(g, 16, 136, -0.1);
  lanterns.push(new Lantern(scene, 'village', 3.2, terrainHeight(3.2, 171), 171, Math.PI, true));
  new Dummy(scene, -5.5, terrainHeight(-5.5, 150), 150, (n) => { if (n === 3) services.hint('三連擊：連按左鍵　｜　重擊：按住右鍵蓄力再放開', 6); });
  new Dummy(scene, 5.5, terrainHeight(5.5, 150), 150);
  hintZone(0, 158, 9, -5, 20, '左鍵攻擊木人樁試試看', 5);
  for (const [x, z] of [[-3.6, 160], [3.6, 128], [-3.6, 124]]) ribbonPost(g, x, terrainHeight(x, z), z, 0.4);
  // 村口石碑（彩蛋）：碑陽刻製作者的〈頌曰〉，碑陰刻五首詩的題目——詩散在上山的路上
  const TABLET: [number, number] = [-4.8, 175];
  new PoemTablet(scene, TABLET[0], terrainHeight(TABLET[0], TABLET[1]), TABLET[1], 1.05);

  // 山村生活：菜畦、籬笆、水井、草垛、柴堆、路邊草與石子
  field(g, -25, 152, 9, 7);
  fence(g, [[-20, 149.5], [-20, 148], [-30, 148], [-30, 156.5], [-20, 156.5], [-20, 155]]);
  well(g, -7, 135);
  haystack(g, 22, 150);
  haystack(g, 24.5, 153.5, 0.8);
  haystack(g, -26, 132, 0.9);
  woodpile(g, 12.5, 145.5, 0);
  roadPebbles(g, 140, 5);
  const inBox = (x: number, z: number, x0: number, x1: number, z0: number, z1: number) => x > x0 && x < x1 && z > z0 && z < z1;
  scatterGrass(g, 1600, 19, (x, z, rnd) => {
    const rd = roadDistance(x, z);
    if (rd < 1.3) return false;
    if (inBox(x, z, -31, -19, 147, 157.5) || inBox(x, z, -9, -5, 133, 137) || inBox(x, z, 10, 16, 143, 149)) return false;
    if (Math.hypot(x - TABLET[0], z - TABLET[1]) < 1.5) return false;
    for (const [hx, hz] of [[-15, 166], [15, 160], [-17, 141], [16, 136]]) if (Math.abs(x - hx) < 4.5 && Math.abs(z - hz) < 3.8) return false;
    return rd < 3.5 || rnd() < 0.3;
  }, [-34, 34, 114, 194]);
  new Villager(scene, -24, 151.5, Math.PI / 2, {
    name: '鋤地的農夫', robe: '#cfc6b3', hat: 'straw', tool: 'hoe',
    lines: ['又一個要上山的？前些年也來過好幾個，沒一個下來說過話。', '穿過山門就是谷口。谷底全是雲，看著軟，掉下去可就……總之當心點。'],
  });
  new Villager(scene, 17.2, 163.6, 0.2, {
    name: '門口的老婆婆', robe: '#b9b1a1', hat: 'grey', tool: 'none', sit: true, scale: 0.92,
    lines: ['孩子，我年輕時遇過一位道長。他說仙門啊，「只在此山中」。', '谷裡那口銅鐘，老一輩都說：敲響了，山會給人讓路。'],
  });
  new Villager(scene, 14.1, 147.0, Math.PI, {
    name: '劈柴的樵夫', robe: '#a8a091', hat: 'bun', tool: 'axe',
    lines: ['那兩根木人樁是我立的，給村裡娃兒練拳腳。你也打兩下吧。', '左鍵連打三下；碰上擋路的拒馬，就按住右鍵，蓄足了勁再放，一下就劈開了。'],
  });

  // ── 古松石階與山門（石階嵌在山坡上，山門立在谷口岩台） ──
  stairs(g, 0, 120, Math.PI, 12, 2.0, 0.54, 2, 6);
  paifang(g, 0, 93.5, terrainHeight(0, 93.5), 0);
  hintZone(0, 88, 7, 7, 12, '跳向高處的邊緣會自動抓住，再按空白鍵翻上去', 6);

  // ── 岩台一：銅鐘（岩台都是山體的一部分，見 terrain.ts 的 SHELVES） ──
  const risers = [
    new RisingPillar(scene, 0, 60.5, 1.6, 12.4, B, 0.2),
    new RisingPillar(scene, -3.5, 56.5, 1.5, 13.6, B, 0.9),
    new RisingPillar(scene, 0, 52.5, 1.6, 14.8, B, 1.6),
  ];
  new Bell(scene, 4, 11.2, 70, 0, () => {
    risers.forEach((r) => r.raise());
    services.hint('鐘聲迴盪，谷中石柱緩緩升起', 5);
    // 鏡頭：從鐘旁越過斷崖，看三根石柱一根根升起
    services.cine(shot([
      [0, -2, 19, 72, -1, 4, 55],
      [2.2, 9, 16, 63, -1, 8, 56],
      [4.2, 8, 18.5, 58, -2, 12, 54],
    ]), 'bell');
  });
  hintZone(0, 72, 7, 10, 15, '前方無路……試著敲響銅鐘', 5);
  ribbonPost(g, -5.5, 11.2, 66);

  // ── 岩台二：吊橋與拒馬木樁 ──
  lanterns.push(new Lantern(scene, 'mesa2', -4, 17, 44.5, Math.PI));
  rockPillar(g, 0, 15, 1.8, 17, B, 33);   // 吊橋對岸的石柱
  const bridge = suspensionBridge(g, new THREE.Vector3(0, 17, 34.8), new THREE.Vector3(0, 17, 16.9), 2.2, 0.9);
  const bp = bridge.deck(0.1);
  new WoodBarricade(scene, bp.x, bp.y, bp.z, 2.2, bridge.yaw);
  ribbonPost(g, -1.15, 17, 15.7);

  // ── 斷崖石柱 ──
  const hops: [number, number, number, number][] = [[2, 10.5, 1.4, 17.8], [-1.5, 6, 1.3, 18.6], [1.5, 1.5, 1.3, 19.4], [-1, -2.8, 1.4, 20.2]];
  hops.forEach(([x, z, r, top], i) => rockPillar(g, x, z, r, top, B, 40 + i));

  // ── 岩台三：千年古松與童子 ──
  lanterns.push(new Lantern(scene, 'pine', -6, 21, -11, Math.PI));
  giantPine(g, 0, 21, -31, [
    [3.2, 23.4, -29, 1.7], [2.2, 24.6, -34.2, 1.6], [-2.8, 25.8, -34.0, 1.6], [-3.6, 27.0, -29.0, 1.6],
    [0.5, 28.2, -26.6, 1.6], [4.0, 29.4, -30.5, 1.6], [1.5, 30.6, -35.0, 1.6], [0, 31.8, -37.6, 1.5],
  ]);
  const child = new ChildNPC(scene, 4.8, 21, -20, Math.PI * 0.85, [
    '（老松樹下，一個揹著藥簍的童子正在打盹。）',
    '……嗯？又是個要上山的。',
    '你問師父？師父採藥去了。',
    '就在這座山裡頭——不過雲這麼深，誰曉得在哪兒呢。',
    '真想找，就順著這棵老松爬上去吧。',
  ], () => services.hint('攀上古松，跳往後方山崖', 6));
  hintZone(0, -16, 8, 20, 26, '松下有人……走近按 E 交談', 5);

  // ── 出口：後山崖 ──
  new TriggerZone(new THREE.Vector3(-15, 31, -62), new THREE.Vector3(15, 40, -42), () => services.chapterClear());

  // 遠處主峰的仙宗（目標地標）在終章 chapter5.ts 裡蓋

  // 佈景
  const village = (x: number, z: number) => Math.abs(x) < 26 && z > 112 && z < 195;
  const stairsHill = (x: number, z: number) => Math.abs(x) < 20 && z > 84 && z <= 112;
  const avoid = (x: number, z: number) => inValley(x, z, 6) || village(x, z) || stairsHill(x, z);
  scatterPines(g, 520, 7, avoid);
  scatterRocks(g, 240, 9, avoid);

  return { spawn: new THREE.Vector3(0, terrainHeight(0, 178), 178), spawnYaw: Math.PI, lanterns, child };
}
