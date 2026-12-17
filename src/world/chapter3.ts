import * as THREE from 'three';
import { eastWallX, valleyCenter, valleyHalf } from './terrain';
import { addBox } from './colliders';
import { rockPillar, darkWoodMat, woodMat } from './props';
import { swordField, type FxRefs } from './scenery2';
import { Lantern, TriggerZone } from '../gameplay/mechanisms';
import { Stele, SpiritLantern, SpiritOrb, CrumblingPlank, RopeDrawbridge, SwordShrine } from '../gameplay/mechanisms2';
import { WindGust } from '../gameplay/wind';
import { services } from '../gameplay/world';
import { PoemSpot } from '../gameplay/poemSpots';
import { shot } from '../camera/director';
import { makeInkMaterial } from '../render/inkMaterial';

const B = -34;

function hintZone(cx: number, cz: number, r: number, y0: number, y1: number, text: string, seconds = 6) {
  new TriggerZone(new THREE.Vector3(cx - r, y0, cz - r), new THREE.Vector3(cx + r, y1, cz + r), () => services.hint(text, seconds));
}

/** 棧道木板：釘在崖壁上的一片板子＋斜撐 */
function plank(group: THREE.Group, x: number, z: number, top: number, w = 2.0, d = 1.05) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), woodMat);
  m.position.set(x, top - 0.1, z);
  group.add(m);
  const brace = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.6, 0.12), darkWoodMat);
  brace.position.set(x + w / 2 - 0.25, top - 0.85, z);
  brace.rotation.z = 0.55;
  group.add(brace);
  addBox(new THREE.Vector3(x, top - 0.25, z), new THREE.Vector3(w, 0.5, d + 0.06), 0).noGrab = true;
}

/** 第三章「只在此山中」：懸空棧道、吊索橋（谷風）、石林、劍冢 */
export function buildChapter3(scene: THREE.Scene, fx: FxRefs) {
  const g = new THREE.Group();
  g.name = 'chapter3';
  scene.add(g);
  const lanterns: Lantern[] = [];
  const steles: Stele[] = [];

  // ── 瞬影碑（瀑頂東側） ──
  steles.push(new Stele(scene, 9, 55, -210.5, 0, [
    '（碑上只有兩個字：瞬影。）',
    '（「煉氣既足，氣隨念轉。念動於前，身已先至——身隨意動，一念千里。」）',
    '（你凝神一想——身形在原地留下一道淡淡的墨影。）',
  ], 'dash'));

  // ── 懸空棧道：沿東側崖壁北上 ──
  const px = (z: number) => eastWallX(z) - 1.4;
  let h = 55;
  for (let z = -215.6; z > -224.6; z -= 1.0) { plank(g, px(z), z, h); h += 0.4; }
  const gapTop = h - 0.4; // 58.6 左右
  hintZone(px(-222), -222, 3, 50, 70, '瞬影：空中按 Shift 往前衝刺（消耗靈力）。前面這段，跳起來再衝過去', 7);
  // 斷口 7.5 之後是會崩的板子
  let z2 = -232.1;
  for (let i = 0; i < 6; i++) {
    const top = gapTop + i * 0.4;
    if (i < 4) new CrumblingPlank(scene, px(z2), top, z2, 2.0, 1.0, 0);
    else plank(g, px(z2), z2, top);
    z2 -= 1.0;
  }
  hintZone(px(-231), -231, 3, 50, 70, '板子在晃……別停下來！', 4);
  // 東岸平台＋吊索橋
  const landZ = -240;
  const landTop = gapTop + 2.4;
  const lx = px(landZ) - 0.4;
  const land = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.4, 4.4), woodMat);
  land.position.set(lx, landTop - 0.2, landZ);
  g.add(land);
  addBox(new THREE.Vector3(lx, landTop - 0.25, landZ), new THREE.Vector3(3.4, 0.5, 4.4), 0).noGrab = true;
  lanterns.push(new Lantern(scene, 'plank', lx + 0.6, landTop, landZ + 1.4, Math.PI));
  const westX = valleyCenter(landZ) - valleyHalf(landZ) + 3.6;
  const hinge = new THREE.Vector3(lx - 1.8, landTop, landZ);
  const length = hinge.x - westX - 1.6;
  // 橋往西跨過深谷；谷風從北邊（主峰）往南灌，南側扶手繩早斷了
  const drawbridge = new RopeDrawbridge(scene, hinge, length, -Math.PI / 2, 2.2, 1);
  hintZone(lx, landZ, 3, landTop - 2, landTop + 4, '橋板被繩子綁著立在這裡……砍斷朱繩', 6);
  const gust = new WindGust(scene,
    new THREE.Vector3(hinge.x - length - 0.6, landTop - 6, landZ - 2.2), new THREE.Vector3(hinge.x + 0.3, landTop + 7, landZ + 8),
    new THREE.Vector3(0, 0, 1), fx, undefined, '谷風一陣陣灌過橋面！風聲一起就停步站穩（不按方向），或朝風來的方向頂著走');
  drawbridge.onDown = () => services.hint('橋倒下來了。聽——谷裡的風一陣一陣的', 5);
  // 鏡頭：從南邊看橋板轟然倒向對岸
  drawbridge.onFall = () => services.cine(shot([
    [0, hinge.x + 2.5, landTop + 2.5, landZ + 8, hinge.x - 2, landTop + length * 0.55, landZ],
    [1.4, hinge.x - length * 0.35, landTop + 3.5, landZ + 13, hinge.x - length * 0.5, landTop + 1.5, landZ],
    [3.0, hinge.x - length * 0.5, landTop + 6, landZ + 15, hinge.x - length * 0.62, landTop, landZ],
  ]), 'bridge');

  // ── 石林：一根根石柱往北上到劍冢 ──
  const p1x = hinge.x - length - 0.6;
  rockPillar(g, p1x, landZ, 2.2, landTop, B, 71);
  const pillars: [number, number, number, number][] = [
    [p1x + 3.5, -245.2, 1.8, landTop + 2.5],
    [p1x + 8, -247.8, 1.7, landTop + 5],
  ];
  pillars.forEach(([x, z, r, top], i) => rockPillar(g, x, z, r, top, B, 72 + i));
  const p4: [number, number, number, number] = [p1x + 15.5, -250.6, 1.7, 69.6];
  rockPillar(g, p4[0], p4[1], p4[2], p4[3], B, 75);
  new SpiritLantern(scene, p1x + 11.8, landTop + 5.6, -249.3);
  new SpiritOrb(scene, p1x + 8, landTop + 6.3, -247.8);
  hintZone(p1x + 8, -247.8, 2.5, landTop + 3, landTop + 9, '前面那根太高了：跳起來朝靈燈下劈', 6);

  // ── 劍冢 ──
  lanterns.push(new Lantern(scene, 'grave', -6, 72, -256.5, Math.PI));
  const graveSteles = [[-9, -267, 0.2], [8, -268, -0.3], [-4, -270, 0.1], [11, -260, -0.5]] as const;
  // 彩蛋〈問道〉：西邊崖腳下、劍叢深處一塊半埋的斷碑（抬頭只看得見雲）
  const POEM_STELE: [number, number] = [-11.6, -264.5];
  new PoemSpot(scene, 'wendao', 'stele', POEM_STELE[0], 72, POEM_STELE[1], 1.25);
  const arriveX = p4[0];
  const segD = (x: number, z: number, ax: number, az: number, bx: number, bz: number) => {
    const vx = bx - ax, vz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    return Math.hypot(x - ax - vx * t, z - az - vz * t);
  };
  swordField(g, 0, -263, 13, 7, 72, 220, 31, (x, z) =>
    Math.hypot(x, z + 263) < 3.4 ||                                   // 靈劍四周
    (z > -261.5 && x > Math.min(-1.4, arriveX - 2.2) && x < Math.max(1.4, arriveX + 2.2)) || // 從石林上來的路
    Math.hypot(x + 6, z + 256.5) < 2.4 ||                              // 石燈
    segD(x, z, -6, -256.5, -1.2, -260.5) < 1.3 ||                      // 石燈走到靈劍的小路
    graveSteles.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 1.3) ||
    Math.hypot(x - POEM_STELE[0], z - POEM_STELE[1]) < 1.6);
  const stele = makeInkMaterial({ base: '#bfb9ab', stroke: 0.5, strokeScale: 2, lift: 0.1 });
  for (const [x, z, r] of graveSteles) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.4, 0.3), stele);
    s.position.set(x, 72 + 1.1, z);
    s.rotation.set(0.08, r, 0.05);
    g.add(s);
    addBox(new THREE.Vector3(x, 72 + 1.1, z), new THREE.Vector3(1.2, 2.6, 0.45), -r).noGrab = true;
  }
  const shrine = new SwordShrine(scene, 0, 72, -263.5, () => services.obtainSword());
  new TriggerZone(new THREE.Vector3(-20, 70, -262), new THREE.Vector3(20, 80, -253), () =>
    services.hint('劍冢……千百把古劍裡，只有一把還在發光', 5));

  return { lanterns, steles, landZ, landTop, gust, drawbridge, shrine };
}
