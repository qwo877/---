import * as THREE from 'three';
import './style.css';
import { Input } from './core/input';
import { loadSave, writeSave, clearSave } from './core/save';
import { InkPipeline } from './render/postfx';
import { inkGlobals } from './render/inkMaterial';
import { TIMES, PALETTE } from './render/palette';
import { createTerrain, eastWallX, terrainHeight, terrainNormal, lostInClouds, SUMMIT, SEA_Y } from './world/terrain';
import { createSky } from './world/sky';
import { createClouds, createCloudLayer } from './world/clouds';
import { buildChapter1 } from './world/chapter1';
import { buildChapter2 } from './world/chapter2';
import { buildChapter3 } from './world/chapter3';
import { buildChapter4 } from './world/chapter4';
import { buildChapter5 } from './world/chapter5';
import { SwordQi, QI_COST } from './player/swordQi';
import { ACHIEVEMENTS, CLIFFS, cliffAt } from './core/achievements';
import { POEMS, PROLOGUE } from './core/poems';
import { poemSpots } from './gameplay/poemSpots';
import { SpiritDrum } from './gameplay/mechanisms3';
import { Character, type Gender } from './player/character';
import { PlayerController } from './player/controller';
import { Combat } from './player/combat';
import { FollowCamera } from './camera/followCamera';
import { InkParticles, SlashFx } from './fx/inkFx';
import { Hud, type PoemPage } from './ui/hud';
import { Sfx } from './audio/sfx';
import { Music, type Mood } from './audio/music';
import { ScrollMap, type MapState } from './ui/scrollMap';
import { Director, orbitShot, shot } from './camera/director';
import { SwordTrail } from './fx/swordTrail';
import { loadSettings, saveSettings } from './core/settings';
import { gameWorld, services } from './gameplay/world';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const settings = loadSettings();
/** 畫質：低 0.7、中 1、高（裝置像素比，最多 1.5） */
const ratioFor = (q: number) => [0.7, 1, Math.min(window.devicePixelRatio, 1.5)][q];
let pixelRatio = ratioFor(settings.quality);
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1800);
const pipeline = new InkPipeline(renderer, scene, camera);
const resolution = new THREE.Vector2(1, 1);
const save = loadSave();

// ── 世界 ──
const sky = createSky();
scene.add(sky, createTerrain());
const cloudLayers = createClouds(pipeline.depthTexture, resolution, camera);
for (const c of cloudLayers) scene.add(c.mesh);
const cloudOpts = { depth: pipeline.depthTexture, resolution, camera };
scene.add(createCloudLayer({ y: -9, center: new THREE.Vector2(0, -95), radius: 210, scale: 0.02, cover: 0.62, opacity: 0.95, ...cloudOpts }).mesh);
scene.add(createCloudLayer({ y: 24, center: new THREE.Vector2(0, -205), radius: 110, scale: 0.018, cover: 0.55, opacity: 0.9, ...cloudOpts }).mesh);
const ch1 = buildChapter1(scene);
const ch2 = buildChapter2(scene, cloudOpts);
const ch3 = buildChapter3(scene, cloudOpts);
const ch4 = buildChapter4(scene, cloudOpts);
const ch5 = buildChapter5(scene, cloudOpts);
const lanterns = [...ch1.lanterns, ...ch2.lanterns, ...ch3.lanterns, ...ch4.lanterns, ...ch5.lanterns];

// ── 角色與系統 ──
const hud = new Hud();
const sfx = new Sfx();
const music = new Music(sfx);
// 瀏覽器要使用者先互動過才能出聲：第一次按鍵或點擊就開啟（標題畫面的配樂才響得起來）
const unlockAudio = () => { sfx.unlock(); sfx.setVolumes(settings); };
window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown', unlockAudio, { once: true });
const input = new Input(canvas);
const particles = new InkParticles(pipeline.depthTexture, resolution, camera);
scene.add(particles.points);
const slashes = new SlashFx(scene);
let gender: Gender = save.gender;
const character = new Character(gender, scene);
character.setSpiritSword(save.spiritSword);
scene.add(character.root);
const followCam = new FollowCamera(camera);
const wind = new THREE.Vector3(1.2, 0, 0.6);
const ribbonWind = new THREE.Vector3();
let hitStop = 0;
let impact = 0;
let flashT = 0;
const chest = new THREE.Vector3();
const camDir = new THREE.Vector3();
const aimTmp = new THREE.Vector3();
const swordTail = new THREE.Vector3();
let struckHinted = false;
let energyHintT = 0;

const feet = () => player.pos.clone().setY(player.pos.y + 0.1);
const player = new PlayerController({
  onLand: (v) => {
    if (v > 9) {
      particles.burst(feet(), Math.min(30, Math.floor(v)), { speed: 3, size: 0.16, up: 0.5, grav: 6 });
      sfx.play('land', Math.min(1, v / 25));
    }
    if (v > 14) followCam.addShake(Math.min(0.6, (v - 14) * 0.05));
  },
  onJump: () => sfx.play('jump'),
  onDoubleJump: () => {
    sfx.play('puff');
    particles.burst(feet(), 16, { color: '#e9e4d8', speed: 2.5, size: 0.35, grav: 1, life: 0.6 });
  },
  onDash: () => {
    sfx.play('whoosh');
    followCam.fovKick(1);
    particles.burst(player.pos.clone().setY(player.pos.y + 1), 22, { speed: 1.5, size: 0.22, grav: 0, life: 0.45, drag: 4 });
  },
  onWallRun: () => sfx.play('grab'),
  onWallJump: () => {
    sfx.play('puff');
    particles.burst(player.pos.clone().setY(player.pos.y + 0.8), 10, { speed: 2, size: 0.15, life: 0.4 });
  },
  onPlungeLand: (v) => {
    sfx.play('land', 1);
    followCam.addShake(0.45);
    particles.burst(feet(), 34, { speed: 6, size: 0.22, up: 1, grav: 6 });
    combat.plungeShockwave();
    void v;
  },
  onGrab: () => sfx.play('grab'),
  onFall: () => respawn('fall'),
  onNoEnergy: () => hud.energyLow(),
  onSwordStep: () => {
    sfx.play('summon');
    particles.burst(feet(), 14, { color: PALETTE.azure, speed: 2.2, size: 0.09, grav: 0, life: 0.5 });
  },
  onSwordJump: () => {
    sfx.play('puff');
    particles.burst(feet(), 12, { color: '#e9e4d8', speed: 2, size: 0.3, grav: 1, life: 0.5 });
  },
  onFlyStart: () => {
    sfx.play('summon');
    sfx.play('whoosh');
    followCam.fovKick(0.8);
    particles.burst(feet(), 24, { color: PALETTE.azure, speed: 3.5, size: 0.1, grav: 0, life: 0.6 });
  },
  onFlyEnd: (why) => {
    if (why === 'land') return;
    sfx.play('puff');
    particles.burst(feet(), 16, { color: PALETTE.azure, speed: 2.5, size: 0.09, grav: 1, life: 0.5 });
    if (why === 'energy' && energyHintT <= 0) {
      energyHintT = 12;
      hud.hint('靈力耗盡，飛劍散了——落地歇一下、或穿過靈環就能補回靈力', 4);
    } else if (why === 'blocked') hud.hint(services.noFlyText || '這裡不能御劍', 5);
  },
});
player.abilities = { ...save.abilities };
// 舊存檔（M3 以前拿到靈劍）：補上劍氣
if (save.spiritSword) player.abilities.swordQi = true;

const qi = new SwordQi(scene, {
  onHit: (h) => {
    hitStop = Math.max(hitStop, 0.04);
    followCam.addShake(0.12);
    if (h instanceof SpiritDrum && player.pos.distanceTo(h.hitPoint) > 60) unlock('farshot');
  },
});

const combat = new Combat(player, {
  onSwing: (kind, power) => {
    sfx.play('swing', power);
    const chest = player.pos.clone();
    chest.y += 1.1;
    const roll = kind === 'light1' || kind === 'airslash' ? 0.25 : kind === 'light2' ? -0.25 : -1.35;
    const yaw = player.yaw + (kind === 'light2' ? Math.PI : 0);
    const heavy = kind === 'heavy';
    const color = save.spiritSword ? PALETTE.azure : heavy ? PALETTE.gold : '#1e1d1b';
    slashes.spawn(chest, yaw, roll, heavy ? 1.9 : 1.45, color, heavy ? 0.32 : 0.24);
  },
  onHit: (_t, _p, kind) => {
    hitStop = kind === 'heavy' || kind === 'plunge' ? 0.09 : 0.05;
    followCam.addShake(kind === 'heavy' ? 0.35 : 0.12);
  },
  onChargeFull: () => {
    sfx.play('charge');
    particles.burst(character.swordTip.getWorldPosition(new THREE.Vector3()), 14, { color: PALETTE.gold, speed: 2, size: 0.07, grav: -1, life: 0.5 });
  },
  onPlunge: () => sfx.play('whoosh'),
});

// ── 存檔點與重生 ──
let checkpoint = { id: 'village', pos: ch1.spawn.clone(), yaw: ch1.spawnYaw };
let respawning = false;
/** reason：fall = 掉進深谷、sea = 墜入雲海、manual = 按 R */
function respawn(reason: 'fall' | 'sea' | 'manual' = 'manual') {
  if (respawning) return;
  respawning = true;
  if (reason !== 'manual') {
    const cliff = cliffAt(player.pos.z, reason === 'sea');
    if (cliff && !save.stats.cliffs.includes(cliff)) {
      save.stats.cliffs.push(cliff);
      writeSave(save);
      if (CLIFFS.every((c) => save.stats.cliffs.includes(c.id))) unlock('cliffs');
    }
    if (elapsed - bridgeWindT < 5) unlock('windy');
  }
  particles.burst(player.pos.clone().setY(player.pos.y + 1), 40, { speed: 4, size: 0.22, grav: -1, life: 1 });
  hud.inkWipe(() => {
    placePlayer(checkpoint.pos, checkpoint.yaw);
    sfx.play('respawn');
    respawning = false;
  });
}
// ── 成就 ──
let elapsed = 0;          // 遊戲時間（秒）
let bridgeWindT = -99;    // 最後一次在吊橋上被谷風推的時間
let flyTime = 0;          // 這一次御劍飛了多久
let helixChain = 0;       // 井底靈環連續穿過幾個
let drumChain = 0;        // 連續擊鼓幾下
let lastDrumT = -99;
let groundedSinceHelix = true;
function unlock(id: string) {
  if (save.achievements.includes(id)) return;
  const def = ACHIEVEMENTS.find((a) => a.id === id);
  if (!def) return;
  save.achievements.push(id);
  writeSave(save);
  hud.achievement(def.name, def.desc);
  sfx.play('achieve');
}
function achievementItems() {
  const st = save.stats;
  const prog: Record<string, string> = {
    cliffs: `${st.cliffs.length}／${CLIFFS.length}`,
    thunder: `${Math.min(st.thunder, 10)}／10`,
    dummy: `${Math.min(st.dummy, 100)}／100`,
    talked: `${st.talked.length}／${ch5.discipleCount}`,
  };
  return ACHIEVEMENTS.map((a) => {
    const done = save.achievements.includes(a.id);
    // 隱藏成就：達成前不露名稱與說明
    if (a.hidden && !done) return { name: '？？？', desc: '隱藏成就', done };
    return { name: a.name, desc: a.desc, done, progress: a.stat ? prog[a.stat] : undefined };
  });
}
services.achieve = (id) => unlock(id);
services.stat = (name, key) => {
  const st = save.stats;
  if (name === 'dummy') {
    st.dummy++;
    if (st.dummy % 10 === 0 || st.dummy >= 100) writeSave(save);
    if (st.dummy >= 100) unlock('dummy');
  } else if (name === 'drum') {
    drumChain = elapsed - lastDrumT < 2.5 ? drumChain + 1 : 1;
    lastDrumT = elapsed;
    if (drumChain >= 10) unlock('noisy');
  } else if (name === 'talk' && key) {
    if (!st.talked.includes(key)) { st.talked.push(key); writeSave(save); }
    if (st.talked.length >= ch5.discipleCount) unlock('disciples');
  }
};
/** 通關之後，松下的童子換台詞（「師傅，你唬我」） */
const FOOLED_LINES = [
  '（老松樹下，那個揹著藥簍的童子又在打盹。）',
  '……嗯？又是個要上山的。',
  '你問師父？師父採藥去了。',
  '（你盯著他看。）',
  '……咳。山上的飯菜不合胃口？',
  '師父就在你眼前呀——你不是早就知道了嗎？',
];
function enablePineJoke() {
  ch1.child.setLines(FOOLED_LINES, () => unlock('fooled'));
}

/** 畫卷的來時路：傳送、重生後另起一段 */
let trailBreak = true;
function placePlayer(pos: THREE.Vector3, yaw: number) {
  trailBreak = true;
  player.teleport(pos, yaw);
  player.energy = player.maxEnergy;
  followCam.snapBehind(yaw);
  syncCharacter();
  character.resetRibbons();
}

function saveAbilities() {
  save.abilities = { ...player.abilities };
  writeSave(save);
}
function syncSteles() {
  ch2.steles.forEach((s) => { if (player.abilities.doubleJump) s.markUsed(); });
  ch3.steles.forEach((s) => { if (player.abilities.airDash) s.markUsed(); });
  ch4.steles.forEach((s) => { if (player.abilities.swordFly) s.markUsed(); });
  if (save.spiritSword) ch3.shrine.markTaken();
}

/** 依解鎖的身法更新左下角的操作說明 */
function updateHelp() {
  const a = player.abilities;
  const parts = ['WASD 移動', a.doubleJump ? '空白鍵跳（空中再按＝二段跳、貼牆按＝蹬牆）' : '空白鍵跳'];
  parts.push(a.airDash ? 'Shift 疾行／空中瞬影' : 'Shift 疾行');
  parts.push(a.airAttack ? '左鍵攻擊／空中斬・右鍵蓄力重擊／空中下劈' : '左鍵攻擊・右鍵蓄力重擊');
  if (a.swordQi) parts.push('Q 劍氣');
  if (a.swordFly) parts.push('F 踏劍（空中按）／御劍（按住；飛行中空白鍵上升、C 下降）');
  parts.push('E 互動・Tab 換主角・Esc 暫停');
  hud.setHelp(parts.join('・'));
}

// ── 對外服務（機關使用） ──
services.burst = (at, n, opts) => particles.burst(at, n, opts as Parameters<InkParticles['burst']>[2]);
services.sfx = (name, power) => sfx.play(name, power);
services.toast = (t) => hud.toast(t);
services.hint = (t, s) => hud.hint(t, s);
services.shake = (a) => followCam.addShake(a);
services.flash = (a) => { flashT = Math.max(flashT, a); };
services.struck = (dir) => {
  player.knockOff(dir);
  save.stats.thunder++;
  writeSave(save);
  if (save.stats.thunder >= 10) unlock('thunder');
  sfx.play('crack', 0.6);
  followCam.addShake(0.5);
  particles.burst(player.pos.clone().setY(player.pos.y + 1), 30, { color: PALETTE.gold, speed: 6, size: 0.1, grav: 2, life: 0.6 });
  particles.burst(player.pos.clone().setY(player.pos.y + 1), 20, { speed: 4, size: 0.2, grav: 2, life: 0.7 });
  if (!struckHinted) {
    struckHinted = true;
    hud.hint('被天雷劈中，從劍上摔下來了！空中按住 F 可以重新召劍', 5);
  }
};
services.ringPass = (up, tag) => {
  player.ringBoost(up);
  if (tag === 'helix') {
    if (groundedSinceHelix) helixChain = 0;
    groundedSinceHelix = false;
    helixChain++;
    if (helixChain >= 9) unlock('nine');
  }
  if (player.flying) followCam.fovKick(0.5);
};
services.addEnergy = (v) => player.addEnergy(v);
services.refreshAir = () => player.refreshAir();
services.checkpoint = (id, pos, yaw) => {
  checkpoint = { id, pos: pos.clone(), yaw };
  save.checkpoint = id;
  writeSave(save);
};
services.dialogue = (name, lines, done) => { sfx.play('talk'); hud.dialogue(name, lines, done); };
const CARDS: Record<number, [string, string]> = {
  1: ['第一章　松下問童子', '第二章　言師採藥去'],
  2: ['第二章　言師採藥去', '第三章　只在此山中'],
  3: ['第三章　只在此山中', '第四章　雲深不知處'],
  4: ['第四章　雲深不知處', '終章　叩仙門'],
  5: ['終章　叩仙門', ''],
};
const chapterName = (n: number) => (n === 5 ? '終章' : `第${'一二三四'[n - 1]}章`);
/** 第四章開頭：劍氣怎麼用（還沒射第一面靈鼓時才提示） */
function qiHint() {
  if (ch4.drums[0].active) return;
  hud.hint('劍氣：按 Q 揮出一道劍氣（耗靈力）。把鏡頭轉向遠處的靈鼓，它會被金框框住，劍氣就會自己飛過去——北邊峭壁前就有一面', 9);
}
services.chapterClear = (n = 1) => {
  if (!save.chaptersCleared.includes(n)) save.chaptersCleared.push(n);
  if (n === 1) save.cleared = true;
  writeSave(save);
  // 已經在下一章了（讀檔、選章後又踩到章末的觸發區）：不再跳字卡
  if (entered.has(n + 1)) return;
  sfx.play('clear');
  const [done, next] = CARDS[n];
  hud.card(`${done}<small>— 完 —</small>`, 4.5);
  if (next) window.setTimeout(() => hud.card(next, 4.5), 5200);
  if (n === 2) entered.add(3);
  if (n === 3) {
    entered.add(4);
    window.setTimeout(qiHint, 10500);
  }
  if (n === 4) entered.add(5);
};
const entered = new Set<number>();
services.chapterEnter = (n) => {
  if (entered.has(n)) return;
  entered.add(n);
  hud.card(CARDS[n][0]);
};
function impactFrame() {
  impact = 1;
  followCam.addShake(0.6);
}
services.breakthrough = (kind) => {
  if (kind === 'lianqi') {
    player.abilities.doubleJump = true;
    player.abilities.wallRun = true;
    player.abilities.airAttack = true;
    hud.breakthrough('境界突破・煉氣<small>踏雲步（二段跳）・壁行・空中斬・下劈</small>', 4);
  } else if (kind === 'zhuji') {
    player.abilities.swordStep = true;
    player.abilities.swordFly = true;
    window.setTimeout(() => unlock('zhuji'), 4800);
    hud.breakthrough('境界突破・築基<small>踏劍（空中按 F）・御劍飛行（按住 F）</small>', 4.5);
    window.setTimeout(() => hud.hint('踏劍：跳起來在空中按一下 F，腳下會出現飛劍，站在劍上還能再跳一次——用它跳到左邊那塊岩架', 8), 4800);
  } else {
    player.abilities.airDash = true;
    hud.breakthrough('身法・瞬影<small>空中按 Shift 衝刺</small>', 3.5);
  }
  updateHelp();
  player.energy = player.maxEnergy;
  saveAbilities();
  impactFrame();
  sfx.play('breakthrough');
  if (kind !== 'dash') director.play(orbitShot(player.pos, player.yaw, { dur: 3.6, radius: 3.4 }));
  const c = player.pos.clone().setY(player.pos.y + 1);
  particles.burst(c, 50, { color: PALETTE.azure, speed: 7, size: 0.14, grav: 0, life: 1.1 });
  particles.burst(c, 40, { speed: 6, size: 0.25, grav: 2, life: 0.9 });
};
services.obtainSword = () => {
  save.spiritSword = true;
  player.abilities.swordQi = true;
  save.abilities = { ...player.abilities };
  writeSave(save);
  updateHelp();
  character.setSpiritSword(true);
  impactFrame();
  sfx.play('breakthrough');
  hud.breakthrough('劍靈認主<small>一把發著青光的古劍，認你為主</small>', 4);
  director.play(orbitShot(player.pos, player.yaw, { dur: 3.4, radius: 2.9, h0: 0.5, h1: 1.9, from: 1.1, to: -0.6, lookY: 1.5 }));
  particles.burst(player.pos.clone().setY(player.pos.y + 1.5), 60, { color: PALETTE.azure, speed: 8, size: 0.14, grav: 0, life: 1.2 });
  window.setTimeout(() => services.chapterClear(3), 3000);
};
hud.onAdvance = () => sfx.play('talk');

// ── 彩蛋：製作者寫的詩（村口石碑〈頌曰〉＋散在山裡的五首；五首都讀過 → 隱藏成就） ──
const allPoemsRead = () => POEMS.every((p) => save.stats.poems.includes(p.id));
const poemMarks = (fresh?: string) => POEMS.map((p) => ({ title: p.title, found: save.stats.poems.includes(p.id), fresh: p.id === fresh }));
services.poem = (id) => {
  sfx.play('poem');
  if (id === PROLOGUE.id) {
    // 村口石碑：碑陰五個題目，讀過的蓋上朱印；五首都尋齊了，就接著一首首讀下去
    const pages: PoemPage[] = [{ ...PROLOGUE, marks: poemMarks(), markLabel: '碑陰' }];
    if (allPoemsRead()) pages.push(...POEMS.map((p) => ({ ...p, tag: '製作者寫的詩', seal: true })));
    hud.showPoem(pages);
    return;
  }
  const poem = POEMS.find((p) => p.id === id);
  if (!poem) return;
  const fresh = !save.stats.poems.includes(id);
  if (fresh) {
    save.stats.poems.push(id);
    writeSave(save);
    poemSpots.get(id)?.markFound();
    hud.toast(`尋得〈${poem.title}〉　${save.stats.poems.length}／${POEMS.length}`);
  }
  if (id === 'yimeng') sfx.play('bellFar'); // 忽聞天外一聲鐘
  // 讀完收起來才跳成就（不跟詩搶畫面）
  hud.showPoem([{ ...poem, seal: true, marks: poemMarks(fresh ? id : undefined) }], () => {
    if (allPoemsRead()) unlock('poems');
  });
};

// ── 結局 ──
services.ending = () => {
  if (!save.chaptersCleared.includes(5)) save.chaptersCleared.push(5);
  writeSave(save);
  unlock('gate');
  enablePineJoke();
  sfx.play('ending');
  ch5.gate.setOpen();
  const showEnding = () => {
    state = 'ending';
    document.exitPointerLock?.();
    hud.showEnding(true);
  };
  const g = ch5.gatePos, d = ch5.gateIn;
  const at = (back: number, up: number, side = 0) => [g.x - d.x * back - d.z * side, g.y + up, g.z - d.z * back + d.x * side] as const;
  const played = director.play(shot([
    [0, ...at(10, 3.2, 2.5), ...at(0, 3.4)],
    [2.4, ...at(6.5, 6.5, 1.2), ...at(-12, 3.5)],
    [5.2, ...at(-1, 15, 0), ...at(-30, 2)],
  ], { caption: '叩仙門', onEnd: showEnding }));
  if (!played) window.setTimeout(showEnding, 1200);
};

// ── 章節起點（讀檔／選章） ──
const CHAPTER_START: Record<number, string> = { 1: 'village', 2: 'ch2', 3: 'falltop', 4: 'grave', 5: 'stairs' };
/** 第四章以後的進度（讀檔時把走過的靈鼓、浮石恢復） */
const PROGRESS: Record<string, number> = { qi: 1, isle1: 2, isle2: 2, isle3: 3, stairs: 4, summit: 4 };
function lanternById(id: string) { return lanterns.find((l) => l.id === id); }
function startAtCheckpoint(id: string | null) {
  const l = id ? lanternById(id) : undefined;
  if (l && id !== 'village') {
    checkpoint = { id: l.id, pos: l.respawnPos, yaw: l.respawnYaw };
    save.checkpoint = l.id;
    writeSave(save);
    l.light(true);
  } else checkpoint = { id: 'village', pos: ch1.spawn.clone(), yaw: ch1.spawnYaw };
  placePlayer(checkpoint.pos, checkpoint.yaw);
}
function chapterOfCheckpoint(id: string | null): number {
  if (!id || ['village', 'mesa2', 'pine'].includes(id)) return 1;
  if (['ch2', 'bamboo', 'wall', 'pool'].includes(id)) return 2;
  if (id === 'grave') return save.spiritSword ? 4 : 3;
  if (['qi', 'isle1', 'isle2', 'isle3'].includes(id)) return 4;
  if (['stairs', 'summit'].includes(id)) return 5;
  return 3;
}
syncSteles();
for (const id of save.stats.poems) poemSpots.get(id)?.markFound();
ch4.restore(PROGRESS[save.checkpoint ?? ''] ?? 0);
if (save.chaptersCleared.includes(5)) { ch5.gate.setOpen(); enablePineJoke(); }
// 舊存檔：已經築基、已經通關的（或五首詩讀齊、成就還沒跳就關掉的），直接補上成就（不跳通知）
for (const [id, ok] of [['zhuji', player.abilities.swordFly], ['gate', save.chaptersCleared.includes(5)], ['poems', allPoemsRead()]] as const) {
  if (ok && !save.achievements.includes(id)) { save.achievements.push(id); writeSave(save); }
}
updateHelp();
startAtCheckpoint(save.checkpoint);

// ── 時辰 ──
function applyTime(i: number) {
  const t = TIMES[i];
  inkGlobals.uSunDir.value.copy(t.sunDir);
  inkGlobals.uPaper.value.copy(t.paper);
  inkGlobals.uFogNear.value = t.fogNear;
  inkGlobals.uFogFar.value = t.fogFar;
  ((sky.material as THREE.ShaderMaterial).uniforms.uSunColor.value as THREE.Color).copy(t.sunColor);
  save.timeIndex = i;
  writeSave(save);
}
applyTime(save.timeIndex);

// ── 介面流程 ──
const titleScreen = document.getElementById('title-screen')!;
const pauseScreen = document.getElementById('pause-screen')!;
const hudEl = document.getElementById('hud')!;
const startBtn = document.getElementById('start-btn')!;
let state: 'title' | 'play' | 'pause' | 'ending' = 'title';
let firstStart = true;

function selectGender(g: Gender) {
  gender = g;
  character.setGender(g);
  character.setSpiritSword(save.spiritSword);
  syncCharacter();
  character.resetRibbons();
  document.querySelectorAll<HTMLButtonElement>('.gender-btn').forEach((b) => b.classList.toggle('selected', b.dataset.gender === g));
  save.gender = g;
  writeSave(save);
}
document.querySelectorAll<HTMLButtonElement>('.gender-btn').forEach((btn) => btn.addEventListener('click', () => selectGender(btn.dataset.gender as Gender)));
selectGender(gender);

// 標題：有存檔時顯示「繼續」與存檔位置；選章（測試用）
const hasProgress = !!save.checkpoint && save.checkpoint !== 'village';
if (hasProgress) {
  startBtn.textContent = '繼續';
  document.getElementById('save-row')!.classList.remove('hidden');
  document.getElementById('save-info')!.textContent = `上次停在：${chapterName(chapterOfCheckpoint(save.checkpoint))}的石燈`;
}
document.getElementById('new-game-btn')!.addEventListener('click', restartJourney);
const chapterRow = document.getElementById('chapter-row')!;
[1, 2, 3, 4, 5].forEach((n) => {
  const b = document.createElement('button');
  b.className = 'chapter-btn';
  b.textContent = `選章・${chapterName(n)}`;
  b.addEventListener('click', () => {
    // 直接進入某章：補上之前章節會學到的身法
    if (n >= 3) Object.assign(player.abilities, { doubleJump: true, wallRun: true, airAttack: true });
    if (n >= 4) {
      Object.assign(player.abilities, { airDash: true, swordQi: true });
      save.spiritSword = true;
      character.setSpiritSword(true);
    }
    if (n >= 5) {
      Object.assign(player.abilities, { swordStep: true, swordFly: true });
      ch4.restore(9);
    }
    saveAbilities();
    syncSteles();
    updateHelp();
    const id = CHAPTER_START[n];
    if (id === 'village') startAtCheckpoint(null);
    else startAtCheckpoint(id);
    firstStart = false;
    entered.add(n);
    startGame();
    hud.card(CARDS[n][0]);
    if (n === 4) window.setTimeout(qiHint, 3600);
  });
  chapterRow.appendChild(b);
});

function startGame() {
  state = 'play';
  titleScreen.classList.add('hidden');
  pauseScreen.classList.add('hidden');
  scrollMap.close();
  hudEl.classList.remove('hidden');
  sfx.unlock();
  input.requestLock();
  if (firstStart) {
    firstStart = false;
    const ch = chapterOfCheckpoint(checkpoint.id);
    entered.add(ch);
    if (hasProgress) hud.card(`${CARDS[ch][0]}<small>— 續 —</small>`);
    else playIntro();
    if (ch === 4 && checkpoint.id === 'grave') window.setTimeout(qiHint, 3600);
  }
}
startBtn.addEventListener('click', startGame);
document.getElementById('resume-btn')!.addEventListener('click', startGame);
document.getElementById('restart-btn')!.addEventListener('click', restartJourney);
canvas.addEventListener('click', () => { if (state === 'play') input.requestLock(); });
document.getElementById('ending-stay')!.addEventListener('click', () => {
  hud.showEnding(false);
  startGame();
});
document.getElementById('ending-title')!.addEventListener('click', () => location.reload());
// 成就清單：標題畫面與暫停畫面都能看
const openAchievements = () => hud.showAchievements(achievementItems());
document.getElementById('title-achieve-btn')!.addEventListener('click', openAchievements);
document.getElementById('pause-achieve-btn')!.addEventListener('click', openAchievements);
document.getElementById('achieve-close')!.addEventListener('click', () => hud.hideAchievements());
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && state === 'play') {
    state = 'pause';
    pauseScreen.classList.remove('hidden');
    hudEl.classList.add('hidden');
    writeSave(save);
    scrollMap.open(mapState());
  }
});

// ── 設定：畫質、描邊、音量、滑鼠靈敏度 ──
function applySettings() {
  const r = ratioFor(settings.quality);
  if (r !== pixelRatio) { pixelRatio = r; renderer.setPixelRatio(r); resize(); }
  for (const c of cloudLayers) if (c.optional) c.mesh.visible = settings.quality > 0;
  pipeline.lines = settings.lines;
  followCam.sens = settings.sens;
  sfx.setVolumes(settings);
}
const settingsScreen = document.getElementById('settings-screen')!;
function openSettings() {
  document.querySelectorAll<HTMLButtonElement>('#set-quality button').forEach((b) => b.classList.toggle('on', Number(b.dataset.q) === settings.quality));
  for (const k of ['lines', 'music', 'sfx', 'amb', 'sens'] as const) (document.getElementById(`set-${k}`) as HTMLInputElement).value = String(settings[k]);
  settingsScreen.classList.remove('hidden');
}
document.querySelectorAll<HTMLButtonElement>('#set-quality button').forEach((b) => b.addEventListener('click', () => {
  settings.quality = Number(b.dataset.q) as 0 | 1 | 2;
  saveSettings(settings);
  applySettings();
  openSettings();
}));
for (const k of ['lines', 'music', 'sfx', 'amb', 'sens'] as const) {
  document.getElementById(`set-${k}`)!.addEventListener('input', (e) => {
    settings[k] = Number((e.target as HTMLInputElement).value);
    saveSettings(settings);
    applySettings();
  });
}
document.getElementById('title-settings-btn')!.addEventListener('click', openSettings);
document.getElementById('pause-settings-btn')!.addEventListener('click', openSettings);
document.getElementById('settings-close')!.addEventListener('click', () => settingsScreen.classList.add('hidden'));

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  pipeline.setSize(w, h, pixelRatio);
  resolution.set(Math.floor(w * pixelRatio), Math.floor(h * pixelRatio));
  particles.setViewportHeight(h * pixelRatio);
}
window.addEventListener('resize', resize);
resize();
applySettings();

function syncCharacter() {
  character.root.position.copy(player.pos);
  if (player.state === 'ledge') character.root.position.y += 0.05;
  character.root.rotation.y = player.yaw;
}

// ── 配樂與環境音：依所在位置換調子；風、水、雲海、鳥 ──
function currentMood(): Mood {
  if (state === 'title') return 'title';
  if (state === 'ending') return 'silent';
  const p = player.pos;
  if (p.y > 278 && Math.hypot(p.x - SUMMIT.x, p.z - SUMMIT.z) < 95) return 'summit';
  if (p.y > 95 && p.z < -226) return 'sky';
  if (p.z < -215) return 'cliff';
  if (p.z < -40) return 'bamboo';
  return 'village';
}
/** 水聲的來源（x, y, z, 聽得到的半徑）：飛瀑、源頭細瀑、出水口、鶴棲島的瀑布 */
const WATER: [number, number, number, number][] = [
  [-7, 46, -197, 38], [-8.7, 25, -183, 26], [-19, 72, -211, 30], [-10, 55, -205, 16], [112.4, 184, -330, 34],
];
let birdT = 4;
function updateAmbience(dt: number) {
  const p = player.pos;
  const mood = currentMood();
  let water = 0;
  for (const [x, y, z, r] of WATER) {
    const d = Math.hypot(p.x - x, (p.y - y) * 0.6, p.z - z);
    water = Math.max(water, Math.pow(Math.max(0, 1 - d / r), 1.5));
  }
  const windBase = { title: 0.3, village: 0.25, bamboo: 0.35, cliff: 0.8, sky: 0.65, summit: 0.45, silent: 0.2 }[mood];
  const gust = 0.5 + 0.5 * Math.sin(elapsed * 0.31) * Math.sin(elapsed * 0.13 + 1.7) + Math.min(1, player.wind.length() / 3);
  sfx.ambience({ wind: windBase, water, sky: mood === 'sky' ? 1 : mood === 'summit' ? 0.4 : 0, gust: Math.min(1, gust) });
  // 鳥叫：山村、竹海才有
  birdT -= dt;
  if (birdT <= 0) {
    birdT = 3 + Math.random() * 7;
    if ((mood === 'village' || mood === 'bamboo' || mood === 'title') && p.y < 60) sfx.bird(Math.random() * 1.6 - 0.8, mood === 'bamboo' ? 1.15 : 1);
  }
}

// ── 御劍的筆痕 ──
const swordTrail = new SwordTrail(cloudOpts, PALETTE.azure);
scene.add(swordTrail.mesh);

// ── 演出鏡頭 ──
const director = new Director(camera, hudEl, document.getElementById('lb-caption')!);
services.cine = (s, id) => director.play(s, id);
/** 第四章：御劍穿過雲層、第一次破雲而出 */
function checkCloudBreak() {
  const p = player.pos;
  if (!player.flying || p.y < SEA_Y + 3 || p.y > SEA_Y + 30 || Math.hypot(p.x - 2, p.z + 276) > 40) return;
  director.play(shot([
    [0, p.x + 2, p.y - 6, p.z + 6, p.x, p.y + 2, p.z],
    [1.9, p.x - 6, p.y + 4, p.z + 14, p.x, p.y + 3, p.z - 6],
    [4.8, p.x - 3, p.y + 20, p.z + 30, SUMMIT.x, SUMMIT.y - 70, SUMMIT.z],
  ], { caption: '雲深不知處' }), 'clouds');
}

// ── 畫卷地圖：記下走過的路；暫停時展開 ──
const scrollMap = new ScrollMap(document.getElementById('scroll-map') as HTMLCanvasElement, ch4.storm);
let trailCount = save.trail.reduce((n, s) => n + s.length / 2, 0);
function recordTrail() {
  const p = player.pos;
  const segs = save.trail;
  let seg = segs[segs.length - 1];
  if (!seg || trailBreak) {
    trailBreak = false;
    if (!seg || seg.length > 0) { seg = []; segs.push(seg); }
  } else {
    const n = seg.length, dx = p.x - seg[n - 2], dz = p.z - seg[n - 1];
    if (dx * dx + dz * dz < 9) return; // 每三公尺記一點
  }
  seg.push(Math.round(p.x * 2) / 2, Math.round(p.z * 2) / 2);
  // 太長就隔一點丟一點（路線形狀還在）
  if (++trailCount > 6000) {
    trailCount = 0;
    save.trail = segs.filter((s) => s.length >= 4).map((s) => {
      const out: number[] = [];
      for (let i = 0; i < s.length; i += 2) if ((i / 2) % 2 === 0 || i === s.length - 2) out.push(s[i], s[i + 1]);
      trailCount += out.length / 2;
      return out;
    });
  }
}
function mapState(): MapState {
  const cp = lanterns.findIndex((l) => l.id === checkpoint.id);
  return {
    player: { x: player.pos.x, z: player.pos.z, yaw: player.yaw },
    lanterns: lanterns.map((l, i) => ({ x: l.group.position.x, z: l.group.position.z, lit: l.lit || i <= cp, current: l.id === checkpoint.id })),
    trail: save.trail,
    reached: Math.max(chapterOfCheckpoint(checkpoint.id), ...entered, ...save.chaptersCleared.map((n) => Math.min(5, n + 1))),
  };
}
/** 重新開始：清掉存檔再重新載入（離開頁面時就別再把舊進度寫回去） */
let discardSave = false;
function restartJourney() {
  discardSave = true;
  clearSave();
  location.reload();
}
window.addEventListener('pagehide', () => { if (!discardSave) writeSave(save); });

// ── 標題畫面：繞著山村緩緩移動的鏡頭（一圈約兩分鐘） ──
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const titleEye = new THREE.CatmullRomCurve3([V3(40, 30, 230), V3(6, 21, 214), V3(-38, 15, 190), V3(-32, 27, 150), V3(24, 25, 160)], true, 'centripetal');
const titleLook = new THREE.CatmullRomCurve3([V3(0, 40, 60), V3(0, 32, 80), V3(5, 22, 100), V3(20, 35, 60), V3(-10, 30, 70)], true, 'centripetal');
let titleT = 0;
const titleTarget = new THREE.Vector3();

/** 新的旅程：從標題的運鏡一路飛到山村裡的角色背後，四句詩一句句浮現 */
function playIntro() {
  const p = player.pos;
  const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
  director.play({
    keys: [
      { t: 0, eye: camera.position.clone(), look: titleTarget.clone() },
      { t: 4.2, eye: V3(p.x + 16, p.y + 18, p.z + 30), look: V3(p.x - 4, p.y + 10, p.z - 40) },
      { t: 8.4, eye: V3(p.x - fx * 4.6, p.y + 2.3, p.z - fz * 4.6), look: V3(p.x + fx * 6, p.y + 1.6, p.z + fz * 6) },
    ],
    captions: [[0.4, '松下問童子'], [2.4, '言師採藥去'], [4.4, '只在此山中'], [6.4, '雲深不知處']],
    onEnd: () => hud.card(CARDS[1][0]),
  });
}
const focus = new THREE.Vector3();
const tmp = new THREE.Vector3();

function tick(rawDt: number) {
  inkGlobals.uTime.value += rawDt;
  elapsed += rawDt;
  let dt = rawDt;
  if (hitStop > 0) { hitStop -= rawDt; dt = rawDt * 0.05; }
  // 打擊幀：反相閃兩下後淡出；天雷：一下短暫的反相閃光
  let inv = 0;
  if (impact > 0) {
    impact = Math.max(0, impact - rawDt * 1.6);
    const t = 1 - impact;
    inv = t < 0.06 ? 1 : t < 0.1 ? 0 : t < 0.16 ? 1 : Math.max(0, 1 - (t - 0.16) * 3) * 0.35;
  }
  if (flashT > 0) {
    inv = Math.max(inv, flashT);
    flashT = Math.max(0, flashT - rawDt * 5);
  }
  pipeline.invert = inv;
  energyHintT -= rawDt;

  if (director.active) dt *= director.timeScale;
  if (state === 'play' && director.active) {
    hud.setPrompt(null);
    if (director.canSkip && (input.wasPressed('Space') || input.wasPressed('KeyE') || input.wasPressed('Mouse0') || input.wasPressed('Enter'))) director.skip();
  } else if (state === 'play') {
    if (hud.dialogueOpen) {
      if (input.wasPressed('KeyE') || input.wasPressed('Space') || input.wasPressed('Mouse0')) hud.advance();
      player.moveScale = 1;
    } else if (hud.poemOpen) {
      if (input.wasPressed('KeyE') || input.wasPressed('Space') || input.wasPressed('Mouse0')) hud.advancePoem();
      player.moveScale = 1;
    } else {
      if (input.wasPressed('Tab')) selectGender(gender === 'male' ? 'female' : 'male');
      if (input.wasPressed('KeyR')) respawn('manual');
      combat.update(dt, input, !respawning);
      fireQi();
      player.wind.copy(services.wind);
      player.flyBlocked = services.noFly;
      player.update(dt, input, followCam.forward());
      if (!respawning && lostInClouds(player.pos)) respawn('sea');
      if (!respawning) recordTrail();
      checkCloudBreak();
      // 成就用的追蹤：吊橋上的谷風、連續穿靈環、御劍時間
      if (player.wind.lengthSq() > 1 && player.pos.z > -246 && player.pos.z < -230 && player.pos.y > 52 && player.pos.y < 75) bridgeWindT = elapsed;
      if (player.state === 'ground') groundedSinceHelix = true;
      flyTime = player.flying ? flyTime + dt : 0;
      if (flyTime > 30) unlock('glide');
      let best: (typeof gameWorld.interactables)[number] | null = null;
      let bestD = Infinity;
      for (const it of gameWorld.interactables) {
        const d = it.pos.distanceTo(player.pos);
        if (it.enabled && d < it.radius && d < bestD) { best = it; bestD = d; }
      }
      hud.setPrompt(best ? best.prompt : null);
      if (best && input.wasPressed('KeyE')) { hud.setPrompt(null); best.onInteract(); }
    }
  }
  if (hud.dialogueOpen || hud.poemOpen) hud.setPrompt(null);
  services.playerPos.copy(player.pos);
  services.playerVel.copy(player.vel);
  services.playerFlying = player.flying;
  services.playerGround = player.groundCollider;
  inkGlobals.uPlayerPos.value.copy(player.pos);
  services.wind.set(0, 0, 0); // 陣風區在下面重新寫入（下一格交給角色）
  services.noFly = false;     // 禁空區同上
  for (const u of gameWorld.updatables) u.update(dt);
  qi.update(dt);
  updateLock();

  syncCharacter();
  const gw = player.wind;
  const windLean = THREE.MathUtils.clamp((gw.x * Math.cos(player.yaw) - gw.z * Math.sin(player.yaw)) / 4.2, -1, 1);
  ribbonWind.copy(wind).addScaledVector(gw, 3);
  character.animate(dt, {
    speed: player.state === 'wallrun' ? 10 : player.horizontalSpeed, sprint: player.sprinting,
    grounded: player.grounded || player.state === 'wallrun', vy: player.vel.y, turn: player.turnRate, pose: combat.pose,
    hang: player.state === 'ledge', mantle: player.mantleProgress, sliding: player.sliding,
    flip: player.flip, wallSide: player.wallSide, wallrun: player.state === 'wallrun', dash: player.dashT > 0,
    brace: player.brace, windLean,
    sword: player.state === 'fly' ? 'fly' : player.state === 'swordstep' ? 'step' : null, bank: player.bank,
  }, ribbonWind);
  // 御劍：劍尾拖出天青光點，風聲隨速度變大
  if (player.flying) {
    character.rideTail.getWorldPosition(swordTail);
    const n = player.sprinting ? 2 : 1;
    particles.burst(swordTail, n, { color: PALETTE.azure, speed: 0.3, size: player.sprinting ? 0.16 : 0.11, grav: 0, life: 0.45, drag: 3 });
  }
  if (!player.flying) swordTrail.update(rawDt, null, camera.position, 0);
  else swordTrail.update(rawDt, swordTail, camera.position, player.vel.length());
  sfx.setFlight(player.flying ? 0.35 + Math.min(1, player.vel.length() / 24) * 0.65 : 0);
  followCam.minPitch = THREE.MathUtils.damp(followCam.minPitch, player.flying ? -0.95 : -0.55, 3, rawDt);
  hud.setEnergy(player.energy / player.maxEnergy, state === 'play' && player.abilities.doubleJump);

  if (state === 'title') {
    titleT = (titleT + rawDt / 120) % 1;
    titleEye.getPoint(titleT, camera.position);
    camera.lookAt(titleLook.getPoint(titleT, titleTarget));
  } else if (!director.update(rawDt)) {
    focus.copy(player.pos).y += player.state === 'ledge' ? 1.9 : 1.45;
    followCam.update(rawDt, input, focus, player.horizontalSpeed, player.sprinting);
    director.afterFollow(rawDt);
  }
  particles.update(dt);
  slashes.update(dt);
  hud.update(rawDt);
  music.update(rawDt, currentMood());
  updateAmbience(rawDt);
  scrollMap.idle();
  sky.position.copy(camera.position);
  input.endFrame();
}

const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  tick(Math.min(clock.getDelta(), 1 / 20));
  pipeline.render();
}
frame();

/** 劍氣：Q 發出；有鎖定就飛向靈鼓，否則沿鏡頭視線 */
function fireQi() {
  if (!input.wasPressed('KeyQ') || !player.abilities.swordQi || respawning) return;
  if (qi.cooldown > 0) return;
  if (player.energy < QI_COST) { hud.energyLow(); return; }
  player.energy -= QI_COST;
  qi.cooldown = 0.32;
  chest.copy(player.pos).y += 1.25;
  const dir = new THREE.Vector3();
  if (qi.locked) dir.subVectors(qi.locked.hitPoint, chest);
  else {
    camera.getWorldDirection(camDir);
    qi.aimPoint(camera.position, camDir, followCam.armLength + 1.5, aimTmp);
    dir.subVectors(aimTmp, chest);
  }
  dir.normalize();
  chest.addScaledVector(dir, 0.5);
  qi.fire(chest, dir, qi.locked);
  combat.castQi();
  if (!player.flying) player.yaw = Math.atan2(dir.x, dir.z);
  sfx.play('qi');
}

/** 劍氣鎖定：鏡頭正前方的靈鼓套上金框 */
const lockV = new THREE.Vector3();
function updateLock() {
  if (!player.abilities.swordQi || state !== 'play' || hud.dialogueOpen || hud.poemOpen) {
    qi.locked = null;
    hud.setLock(null);
    return;
  }
  camera.getWorldDirection(camDir);
  chest.copy(player.pos).y += 1.25;
  qi.updateLock(camera.position, camDir, chest);
  if (!qi.locked) { hud.setLock(null); return; }
  lockV.copy(qi.locked.hitPoint).project(camera);
  if (lockV.z > 1) { hud.setLock(null); return; }
  hud.setLock((lockV.x * 0.5 + 0.5) * window.innerWidth, (-lockV.y * 0.5 + 0.5) * window.innerHeight);
}

// 除錯：__game.step(秒數) 以固定 1/60 秒同步推進（背景分頁被降頻時測試用）
(window as unknown as Record<string, unknown>).__game = {
  player, character, followCam, camera, combat, hud, applyTime, input, gameWorld, ch1, ch2, ch3, ch4, ch5, services, qi,
  lostInClouds, sfx, music, currentMood, director, scrollMap,
  step(seconds: number) { for (let i = 0, n = Math.round(seconds * 60); i < n; i++) tick(1 / 60); },
  get checkpoint() { return checkpoint; },
  startAtCheckpoint,
  eastWallX,
  terrainHeight,
  terrainNormal,
  tmp,
};
