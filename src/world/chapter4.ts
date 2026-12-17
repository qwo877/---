import * as THREE from 'three';
import { ribbonPost } from './props';
import { floatIsland } from './islands';
import { waterfall, type FxRefs } from './scenery2';
import { terrainHeight, valleyCenter, SUMMIT, SEA_Y } from './terrain';
import { Lantern, TriggerZone } from '../gameplay/mechanisms';
import { Stele, SpiritOrb } from '../gameplay/mechanisms2';
import { SpiritDrum, FloatingStone, summonStones, SpiritRing, NoFlyZone } from '../gameplay/mechanisms3';
import { ThunderSea, cloudPuffs, type MassSpec } from '../gameplay/thunder';
import { WindGust } from '../gameplay/wind';
import { WindStreaks } from '../fx/windFx';
import { services } from '../gameplay/world';
import { PoemSpot } from '../gameplay/poemSpots';
import { mulberry32 } from '../util/noise';

const V = THREE.Vector3;

function hintZone(cx: number, cz: number, r: number, y0: number, y1: number, text: string, seconds = 6) {
  new TriggerZone(new V(cx - r, y0, cz - r), new V(cx + r, y1, cz + r), () => services.hint(text, seconds));
}

/** 浮島上的石燈：落在島上任何地方就點亮（島比較大，不必走到燈旁邊） */
function isleLantern(scene: THREE.Scene, id: string, isle: { x: number; z: number; top: number; r: number }, ox: number, oz: number, yaw: number) {
  const l = new Lantern(scene, id, isle.x + ox, isle.top, isle.z + oz, yaw);
  const r = isle.r * 0.85;
  new TriggerZone(new V(isle.x - r, isle.top - 0.5, isle.z - r), new V(isle.x + r, isle.top + 3, isle.z + r), () => l.light());
  return l;
}

/** 島與島之間的位置：a → b 的比例 t（y 另外指定） */
function lerp2(a: [number, number], b: [number, number], t: number): [number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// 浮島（x, z, 頂面高, 半徑）
export const ISLES = {
  i1: { x: 58, z: -286, top: 184, r: 8 },     // 雲根島
  i2: { x: 104, z: -332, top: 196, r: 9 },    // 鶴棲島
  i3: { x: 90, z: -388, top: 220, r: 8 },     // 雷池島
  i4: { x: 24, z: -460, top: 250, r: 11 },    // 天階台（終章由此登天階）
};

/**
 * 雲道：靈環那條路。r = 兩側留空的寬度（雷海不會劈進來）。
 * 井口 → 雲根島 → 鶴棲島 →（罡風，走浮石）→ 雷池島 → 天階台
 */
const ROUTE: { a: THREE.Vector3; b: THREE.Vector3; r: number }[] = (() => {
  const { i1, i2, i3, i4 } = ISLES;
  // 最後一段是天階：從天階台一路到峰頂（雷海不會劈到走天階的人）
  const toTop = new V(i4.x - SUMMIT.x, 0, i4.z - SUMMIT.z).normalize();
  const stairTop = new V(SUMMIT.x + toTop.x * (SUMMIT.r + 4), SUMMIT.y + 2, SUMMIT.z + toTop.z * (SUMMIT.r + 4));
  const pts = [new V(2, 180, -276), new V(i1.x, i1.top + 2, i1.z), new V(i2.x, i2.top + 2, i2.z), new V(i3.x, i3.top + 2, i3.z), new V(i4.x, i4.top + 2, i4.z), stairTop];
  const r = [16, 16, 12, 17, 14];
  return r.map((rr, i) => ({ a: pts[i], b: pts[i + 1], r: rr }));
})();

const _c = new V();
/** 點到雲道的水平距離、雲道在那裡的高度與寬度 */
function routeInfo(x: number, z: number): { d: number; y: number; r: number } {
  let best = { d: Infinity, y: 0, r: 0 };
  for (const s of ROUTE) {
    const vx = s.b.x - s.a.x, vz = s.b.z - s.a.z;
    const t = Math.max(0, Math.min(1, ((x - s.a.x) * vx + (z - s.a.z) * vz) / (vx * vx + vz * vz)));
    _c.copy(s.a).lerp(s.b, t);
    const d = Math.hypot(x - _c.x, z - _c.z);
    if (d - s.r < best.d - best.r) best = { d, y: _c.y, r: s.r };
  }
  return best;
}

/**
 * 第四章「雲深不知處」：
 * 劍冢井底以劍氣射響靈鼓、召出浮石 → 築基碑（踏劍、御劍）→ 踏劍過崖 → 御劍穿靈環盤旋而上、破雲而出 →
 * 雲海浮島：雷海裡只有雲道過得去（靈環、天雷）、罡風（不能御劍，一陣一陣的強風，射靈鼓召浮石走上去）→ 天階台。
 */
export function buildChapter4(scene: THREE.Scene, fx: FxRefs) {
  const g = new THREE.Group();
  g.name = 'chapter4';
  scene.add(g);
  const lanterns: Lantern[] = [];
  const steles: Stele[] = [];
  const drums: SpiritDrum[] = [];

  // ── 井底：劍氣與浮石（岩架是峭壁伸出的地形，見 terrain.ts 的 WELL_LEDGES） ──
  // 第一組浮石：從劍冢北緣跨過深谷，上到第一塊岩架（80.2）
  const stonesA = [
    new FloatingStone(scene, -1.0, 73.6, -272.8, 1.15, 401),
    new FloatingStone(scene, 2.4, 75.9, -274.9, 1.05, 402),
    new FloatingStone(scene, 0.2, 78.1, -276.2, 1.05, 403),
  ];
  drums.push(new SpiritDrum(scene, 6.8, 81.6, -276.2, (instant: boolean) => {
    summonStones(stonesA, 0.3, instant);
    if (!instant) services.hint('浮石從雲霧裡升上來了——跳上去', 4);
  }));

  // 第二組：沿峭壁往右上到第二塊岩架（91：石燈、築基碑）
  const stonesB = [
    new FloatingStone(scene, 0.6, 82.4, -279.0, 1.0, 405),
    new FloatingStone(scene, 3.4, 84.6, -277.4, 1.0, 406),
    new FloatingStone(scene, 0.4, 86.8, -276.2, 1.0, 407),
    new FloatingStone(scene, 3.6, 89.0, -277.0, 1.0, 408),
  ];
  hintZone(-3.8, -279.0, 2.6, 79, 84, '還有一面靈鼓……抬頭往右上方找找', 5);
  drums.push(new SpiritDrum(scene, 10.2, 97.2, -275.6, (instant: boolean) => {
    summonStones(stonesB, 0.3, instant);
    if (!instant) services.hint('第二組浮石——一路往右上', 4);
  }));
  lanterns.push(new Lantern(scene, 'qi', 11.6, 91, -280.6, -1.1));
  steles.push(new Stele(scene, 8.6, 91, -280.9, 0, [
    '（碑面上是兩個古篆：築基。）',
    '（「煉氣圓滿，則氣凝丹田，如磐石立基。」）',
    '（「基既立，劍與身通：一念召之，可踏於足下；再念御之，可乘風而行。」）',
    '（你握著靈劍吐納——丹田裡那團暖流慢慢沉下來，凝成了一塊。）',
  ], 'zhuji'));

  // 踏劍：往左跨過峭壁前 14 公尺的空中，到第三塊岩架（95.5）
  hintZone(-11.45, -279.3, 3, 94, 99, '御劍：按住 F 召劍飛起。WASD 飛、空白鍵上升、C 下降、Shift 疾飛。靈力一直在耗——穿過靈環補回來', 9);

  // ── 御劍上升：九個靈環沿著井壁盤旋而上，破雲而出 ──
  const helix: THREE.Vector3[] = [];
  for (let k = 0; k <= 9; k++) {
    const a = -2.3 + k * 0.85;
    helix.push(new V(Math.cos(a) * 6.5, 101 + k * 8.6, -273 + Math.sin(a) * 6.5));
  }
  for (let k = 0; k < 9; k++) {
    const prev = helix[Math.max(0, k - 1)], next = helix[k + 1];
    new SpiritRing(scene, helix[k], next.clone().sub(prev), 12, 2.4, 'helix');
  }
  // 破雲之後的第一個環：轉向東邊的雲根島
  new SpiritRing(scene, new V(10, 181, -278), new V(1, 0.1, -0.15), 4, 2.6);

  // ── 雲海浮島 ──
  const { i1, i2, i3, i4 } = ISLES;
  floatIsland(g, { ...i1, seed: 41, grass: 150, pines: 2, rocks: 3, roots: 7 });
  lanterns.push(isleLantern(scene, 'isle1', i1, -3, 3, Math.PI * 0.75));
  hintZone(i1.x, i1.z, 7, i1.top - 1, i1.top + 4, '落地歇一歇，靈力就會回滿。四周都是雷海，只有靈環那條雲道過得去——往東北飛', 7);
  ribbonPost(g, i1.x + 4.5, i1.top, i1.z - 4.5);

  // 雲根島 → 鶴棲島：兩個靈環＋雲道上方第一朵會劈的雷雲
  new SpiritRing(scene, new V(74, 190, -302), new V(1, 0.1, -1), 0);
  new SpiritRing(scene, new V(89, 194, -317), new V(1, 0.1, -1), 0);
  new TriggerZone(new V(62, 176, -306), new V(80, 214, -290), () =>
    services.hint('頭頂的雲在變黑、冒雷光——要打雷了！底下亮起金光柱的地方會被劈中，快閃開', 6));

  floatIsland(g, { ...i2, seed: 42, grass: 170, pines: 3, rocks: 3, roots: 8 });
  lanterns.push(isleLantern(scene, 'isle2', i2, -4, 4, -2.9));
  waterfall(scene, { x: i2.x + 8.4, z: i2.z + 2, width: 1.2, top: i2.top - 0.2, bottom: i2.top - 26, yaw: Math.PI / 2, arc: 1.2, mist: 0 }, fx);
  // 彩蛋〈一夢〉：鶴棲島東南的雲邊，平石上擱著一隻青瓷枕（黃粱一夢）
  new PoemSpot(scene, 'yimeng', 'pillow', i2.x + 3.7, i2.top, i2.z + 3.9, 0.8);

  // ── 罡風：鶴棲島往雷池島，飛劍駕馭不住，還一陣一陣往東吹；三面靈鼓各召三顆浮石，一步步走上去 ──
  const dir = new V(i3.x - i2.x, 0, i3.z - i2.z).normalize();
  const perp = new V(-dir.z, 0, dir.x);
  const P0: [number, number] = [i2.x + dir.x * i2.r, i2.z + dir.z * i2.r];
  const P1: [number, number] = [i3.x - dir.x * i3.r, i3.z - dir.z * i3.r];
  const gale: FloatingStone[] = [];
  for (let i = 0; i < 9; i++) {
    const t = (i + 1) / 10;
    const [x, z] = lerp2(P0, P1, t);
    const side = (i % 2 ? 1 : -1) * 1.4;
    gale.push(new FloatingStone(scene, x + perp.x * side, i2.top + (i3.top - i2.top) * t, z + perp.z * side, 1.55, 420 + i));
  }
  const drumAt = (t: number, side: number, up: number, group: FloatingStone[], text: string) => {
    const [x, z] = lerp2(P0, P1, t);
    drums.push(new SpiritDrum(scene, x + perp.x * side, i2.top + (i3.top - i2.top) * t + up, z + perp.z * side, (instant: boolean) => {
      summonStones(group, 0.3, instant);
      if (!instant && text) services.hint(text, 4);
    }));
  };
  drumAt(0.16, 6.5, 4.5, gale.slice(0, 3), '浮石升起來了。風一起就停步站穩，風過了再跳；踩空了還能踏劍');
  drumAt(0.45, -7, 4, gale.slice(3, 6), '');
  drumAt(0.76, 6.5, 4, gale.slice(6, 9), '最後三顆。雷池島就在上面');
  const segLen = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]);
  new NoFlyZone((p) => {
    if (p.y < 176 || p.y > 252) return false;
    const rx = p.x - P0[0], rz = p.z - P0[1];
    const along = rx * dir.x + rz * dir.z;
    const across = rx * perp.x + rz * perp.z;
    return along > -1 && along < segLen + 1 && Math.abs(across) < 22;
  }, '罡風太烈，飛劍駕馭不住！射響靈鼓召出浮石，一步步走上去（踏劍還能用）');
  // 一陣一陣的罡風（和第三章吊橋的谷風一樣：站定不按方向就會壓低身子站穩）
  const gx0 = Math.min(P0[0], P1[0]) - 9, gx1 = Math.max(P0[0], P1[0]) + 9;
  new WindGust(scene, new V(gx0, i2.top - 4, P1[1] - 1), new V(gx1, i3.top + 14, P0[1] + 0.5), perp, fx,
    { calm: 2.4, warn: 0.9, gust: 1.6, strength: 3.2 }, '罡風一陣一陣的：風聲一起就停步站穩（不按方向），風過了再跳');
  const mid = lerp2(P0, P1, 0.5);
  const streaks = new WindStreaks(70,
    new V(mid[0], i2.top - 4, mid[1]).addScaledVector(dir, -28).addScaledVector(perp, -22), perp,
    new V(56, 36, 44), fx, 13);
  streaks.strength = 0.4;
  scene.add(streaks.mesh);
  hintZone(i2.x, i2.z, 8, i2.top - 1, i2.top + 4, '北邊那段罡風太烈，御劍會被吹散。站在島邊找找靈鼓，射響它召出浮石走過去', 7);

  floatIsland(g, { ...i3, seed: 43, grass: 120, pines: 2, rocks: 2, roots: 6 });
  lanterns.push(isleLantern(scene, 'isle3', i3, -2, 4, -2.4));
  hintZone(i3.x, i3.z, 7, i3.top - 1, i3.top + 4, '最後一段：雲道上方的雷雲更密了。順著靈環往上飛，西北邊就是天階台', 7);

  // 雷池島 → 天階台：三個往上托的靈環
  const from = new V(i3.x, i3.top, i3.z), to = new V(i4.x, i4.top, i4.z);
  const legDir = to.clone().sub(from).normalize();
  for (const t of [0.24, 0.5, 0.76]) {
    const p = from.clone().lerp(to, t);
    p.y += 3;
    new SpiritRing(scene, p, legDir, 7, 2.6);
  }
  new SpiritOrb(scene, ...from.clone().lerp(to, 0.88).toArray() as [number, number, number]);

  // ── 天階台：終章的起點 ──
  floatIsland(g, { ...i4, seed: 44, grass: 220, pines: 3, rocks: 3, roots: 9 });
  lanterns.push(isleLantern(scene, 'stairs', i4, 4, -3, -0.2));
  new TriggerZone(new V(i4.x - 9, i4.top - 1, i4.z - 9), new V(i4.x + 9, i4.top + 5, i4.z + 9), () => services.chapterClear(4));

  // ── 雷海：雲海上空佈滿雷雲，只有雲道與浮島四周留出空間 ──
  const isles = [i1, i2, i3, i4];
  const specs: MassSpec[] = [];
  const rnd = mulberry32(5150);
  for (let gx = -50; gx <= 212; gx += 21) {
    for (let gz = -246; gz >= -526; gz -= 21) {
      const x = gx + (rnd() - 0.5) * 9, z = gz + (rnd() - 0.5) * 9;
      if (Math.hypot(x - 30, z + 365) > 228) continue;                       // 雲海區外
      if (terrainHeight(x, z) > 166) continue;                                 // 主峰
      if (Math.hypot(x - SUMMIT.x, z - SUMMIT.z) < 74) continue;               // 峰頂四周（仙門結界）
      if (z > -296 && Math.abs(x - valleyCenter(z)) < 28) continue;           // 井口
      const ri = routeInfo(x, z);
      if (ri.d < ri.r + 7) continue;                                           // 雲道
      if (isles.some((s) => Math.hypot(x - s.x, z - s.z) < s.r + 13)) continue; // 浮島四周
      if (ri.d < 48) {
        // 雲道兩側：上下兩層，夾出一道雲牆
        specs.push({ c: new V(x, ri.y - 10 + rnd() * 6, z), r: 7 + rnd() * 3 });
        specs.push({ c: new V(x + (rnd() - 0.5) * 6, ri.y + 6 + rnd() * 9, z + (rnd() - 0.5) * 6), r: 7 + rnd() * 3 });
      } else {
        specs.push({ c: new V(x, 192 + rnd() * 62, z), r: 7.5 + rnd() * 3.5 });
      }
    }
  }
  // 雲道上方會劈的雷雲（照節奏劈，可以閃）
  const above = (a: { x: number; z: number; top: number }, b: { x: number; z: number; top: number }, t: number, up: number, side: number, r: number) => {
    const p = new V(a.x, a.top, a.z).lerp(new V(b.x, b.top, b.z), t);
    const s = new V(-(b.z - a.z), 0, b.x - a.x).normalize();
    p.addScaledVector(s, side);
    p.y += up;
    specs.push({ c: p, r, corridor: true });
  };
  above(i1, i2, 0.5, 22, 0, 9);
  above(i3, i4, 0.36, 24, 3, 11);
  above(i3, i4, 0.66, 24, -3, 11);
  const inIsle = (p: THREE.Vector3) => isles.some((s) => Math.hypot(p.x - s.x, p.z - s.z) < s.r + 8 && p.y > s.top - 12 && p.y < s.top + 22);
  const thunder = new ThunderSea(scene, fx, specs,
    (p) => {
      if (p.z > -292 && Math.abs(p.x - valleyCenter(p.z)) < 24) return true;   // 井口
      if (inIsle(p)) return true;
      if (Math.hypot(p.x - SUMMIT.x, p.z - SUMMIT.z) < 80 && p.y > 226) return true;
      for (const s of ROUTE) {
        const vx = s.b.x - s.a.x, vz = s.b.z - s.a.z;
        const t = Math.max(0, Math.min(1, ((p.x - s.a.x) * vx + (p.z - s.a.z) * vz) / (vx * vx + vz * vz)));
        _c.copy(s.a).lerp(s.b, t);
        const dv = p.y - _c.y;
        if (Math.hypot(p.x - _c.x, p.z - _c.z) < s.r && dv > -16 && dv < 18) return true;
      }
      return false;
    },
    (p) => p.z < -240 && p.y > 172 && p.y < 300 && Math.hypot(p.x - 30, p.z + 365) < 235,
    '雷海太密，闖不過去！只有靈環那條雲道有空隙——回到雲道上');

  const seaPuffs: { x: number; y: number; z: number; r: number }[] = [];
  const prnd = mulberry32(777);
  const exitA = new V(2, 0, -276), exitB = new V(i1.x, 0, i1.z);
  for (let i = 0; i < 600 && seaPuffs.length < 56; i++) {
    const a = prnd() * Math.PI * 2, dd = Math.sqrt(prnd()) * 215;
    const x = 30 + Math.cos(a) * dd, z = -365 + Math.sin(a) * dd;
    if (z > -250 || terrainHeight(x, z) > SEA_Y - 10) continue;
    if (Math.hypot(x - SUMMIT.x, z - SUMMIT.z) < SUMMIT.r + 36) continue;
    if (isles.some((s) => Math.hypot(x - s.x, z - s.z) < s.r + 18)) continue;
    const vx = exitB.x - exitA.x, vz = exitB.z - exitA.z;
    const t = Math.max(0, Math.min(1, ((x - exitA.x) * vx + (z - exitA.z) * vz) / (vx * vx + vz * vz)));
    if (Math.hypot(x - exitA.x - vx * t, z - exitA.z - vz * t) < 26) continue;
    seaPuffs.push({ x, y: SEA_Y - 1 + prnd() * 1.5, z, r: 8 + prnd() * 7 });
  }
  cloudPuffs(scene, new V(30, SEA_Y, -365), seaPuffs, 91, 0);

  /** 讀檔：已經走過的段落，靈鼓直接亮著、浮石直接在位 */
  function restore(level: number) {
    if (level >= 1) { drums[0].activate(true); drums[1].activate(true); }
    if (level >= 3) for (let i = 2; i < 5; i++) drums[i].activate(true);
  }

  // 畫卷地圖用：雷雲的位置（x, z, 半徑）
  const storm = specs.filter((s) => !s.corridor).map((s) => [s.c.x, s.c.z, s.r] as [number, number, number]);
  return { lanterns, steles, drums, restore, thunder, masses: specs.length, storm };
}
