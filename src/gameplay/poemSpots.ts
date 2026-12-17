import * as THREE from 'three';
import { makeInkMaterial, inkGlobals } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { LAYER_SKY } from '../render/postfx';
import { addBox, addCyl } from '../world/colliders';
import { mulberry32 } from '../util/noise';
import { PROLOGUE, POEMS, type Poem } from '../core/poems';
import { gameWorld, services, type Interactable, type Updatable } from './world';

/**
 * 彩蛋：製作者寫的詩（詩的內容見 core/poems.ts）。
 * - 村口石碑（PoemTablet）：碑陽刻〈頌曰〉，碑陰刻五首的題目。
 * - 五處小物（PoemSpot）：烏紗帽、竹杖、斷碑、青瓷枕、斗笠；還沒讀過的會飄起幾點淡金光。
 * 按 E 交給 services.poem(id)，由 main 開詩箋、記進存檔、算成就。
 */

const stoneMat = makeInkMaterial({ base: '#d4cec1', stroke: 0.35, strokeScale: 1.4, lift: 0.18 });
const oldStoneMat = makeInkMaterial({ base: '#bdb7aa', stroke: 0.6, strokeScale: 2.2, lift: 0.1 });
const inkMat = makeInkMaterial({ base: '#2a2826', stroke: 0, lift: 0.06 });
const paperMat = makeInkMaterial({ base: '#f7f2e6', stroke: 0, lift: 0.5, side: THREE.DoubleSide });
const sealMat = makeInkMaterial({ base: PALETTE.vermilion, accent: 1, stroke: 0 });
const bambooMat = makeInkMaterial({ base: '#a49c80', accent: 0.25, stroke: 0.3, strokeScale: 6, lift: 0.14 });
const gourdMat = makeInkMaterial({ base: '#b29a6a', accent: 0.35, stroke: 0.15, lift: 0.12 });
const strawMat = makeInkMaterial({ base: '#cfc2a2', accent: 0.25, stroke: 0.55, strokeScale: 8, lift: 0.16, side: THREE.DoubleSide });
const celadonMat = makeInkMaterial({ base: '#a9c9bc', accent: 0.55, stroke: 0.04, lift: 0.45 });
/** 劍冢斷碑：比四周的石頭淡一些，碑文才看得出來 */
const steleMat = makeInkMaterial({ base: '#cdc7ba', stroke: 0.5, strokeScale: 2.2, lift: 0.32 });
/** 村口石碑：背光那面也要淡，刻字才看得清 */
const tabletMat = makeInkMaterial({ base: '#e2ddd1', stroke: 0.18, strokeScale: 1.2, lift: 0.55 });

/** 場景裡的五處：id → 物件（讀檔時把讀過的標起來） */
export const poemSpots = new Map<string, PoemSpot>();

export type PoemProp = 'hat' | 'staff' | 'stele' | 'pillow' | 'bamboohat';

const PROMPTS: Record<PoemProp, string> = {
  hat: 'E　看看烏紗帽', staff: 'E　看看竹杖', stele: 'E　讀斷碑', pillow: 'E　看看青瓷枕', bamboohat: 'E　看看斗笠',
};

/** 小物的造型：原點在地面中心、正面朝 +z；回傳冒光點的位置（本地）與會隨風擺的東西 */
type Built = { glint: THREE.Vector3; flutter?: THREE.Object3D };

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

/** 石墩：鼓形的矮石凳 */
function stool(g: THREE.Group) {
  g.add(mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.46, 12), stoneMat, 0, 0.23, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 12), stoneMat, 0, 0.44, 0));
}

/** 一張詩箋：細長的紙，一角蓋著朱印 */
function slip(w: number, d: number): THREE.Group {
  const s = new THREE.Group();
  s.add(mesh(new THREE.BoxGeometry(w, 0.006, d), paperMat));
  s.add(mesh(new THREE.BoxGeometry(w * 0.32, 0.008, w * 0.32), sealMat, w * 0.18, 0.002, d * 0.36));
  return s;
}

const BUILD: Record<PoemProp, (g: THREE.Group, poem?: Poem) => Built> = {
  /** 緣起：芒草叢裡的石墩上，擱著一頂落了灰的烏紗帽，帽下壓著詩箋（掛冠而去） */
  hat(g) {
    stool(g);
    const hat = new THREE.Group();
    hat.add(mesh(new THREE.CylinderGeometry(0.15, 0.165, 0.13, 16), inkMat, 0, 0.065, 0.03));
    const back = mesh(new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), inkMat, 0, 0.1, -0.07);
    back.scale.set(1.1, 1.35, 0.7);
    hat.add(back);
    // 兩邊的展腳：扁長的帽翅
    for (const s of [-1, 1]) {
      const wing = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.5, 10), inkMat, s * 0.36, 0.17, -0.1);
      wing.rotation.z = Math.PI / 2 + s * 0.07;
      wing.scale.set(1, 1, 0.18);
      hat.add(wing);
    }
    hat.position.y = 0.47;
    hat.rotation.set(0.04, 0.55, 0.1);
    g.add(hat);
    const sl = slip(0.1, 0.26);
    sl.position.set(0.05, 0.475, 0.2);
    sl.rotation.y = -0.35;
    g.add(sl);
    return { glint: new THREE.Vector3(0, 0.8, 0) };
  },

  /** 尋仙：插在岩縫裡的竹杖，掛著葫蘆，杖頭繫一張詩箋（隨風擺） */
  staff(g) {
    const staff = new THREE.Group();
    staff.add(mesh(new THREE.CylinderGeometry(0.022, 0.028, 1.6, 7), bambooMat, 0, 0.72, 0));
    for (const y of [0.15, 0.55, 0.95, 1.32]) staff.add(mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.03, 7), bambooMat, 0, y, 0));
    // 葫蘆：細繩吊在杖頭下
    staff.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 4), inkMat, 0.06, 1.33, 0));
    const gourd = new THREE.Group();
    gourd.add(mesh(new THREE.SphereGeometry(0.075, 12, 10), gourdMat, 0, -0.07, 0));
    gourd.add(mesh(new THREE.SphereGeometry(0.05, 10, 8), gourdMat, 0, 0.03, 0));
    gourd.add(mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.04, 6), sealMat, 0, 0.09, 0));
    gourd.position.set(0.06, 1.17, 0);
    staff.add(gourd);
    // 杖頭：朱繩打個結，垂一張詩箋
    const knot = mesh(new THREE.TorusGeometry(0.03, 0.009, 5, 10), sealMat, 0, 1.42, 0);
    knot.rotation.x = Math.PI / 2;
    staff.add(knot);
    const hang = new THREE.Group();
    hang.position.set(-0.03, 1.42, 0.01);
    const paper = mesh(new THREE.PlaneGeometry(0.08, 0.32), paperMat, -0.02, -0.17, 0);
    const mark = mesh(new THREE.PlaneGeometry(0.03, 0.03), sealMat, -0.02, -0.29, 0.002);
    hang.add(paper, mark);
    staff.add(hang);
    staff.rotation.set(-0.05, 0, 0.13);
    g.add(staff);
    // 杖腳的幾塊碎石
    for (const [x, z, s] of [[0.1, 0.06, 0.07], [-0.08, -0.05, 0.05], [0.02, -0.1, 0.06]] as const) {
      const r = mesh(new THREE.DodecahedronGeometry(s, 0), oldStoneMat, x, s * 0.5, z);
      r.rotation.set(x * 9, z * 7, 0.3);
      g.add(r);
    }
    return { glint: new THREE.Vector3(-0.2, 1.3, 0), flutter: hang };
  },

  /** 問道：劍冢崖腳下半埋的斷碑，碑面刻著這首詩（碑上不加標點），字磨得斑駁 */
  stele(g, poem) {
    // 碑的輪廓（公尺，原點在碑腳中間）：上緣斷成鋸齒
    const outline: [number, number][] = [[-0.4, 0], [0.4, 0], [0.4, 1.02], [0.24, 1.16], [0.08, 1.08], [-0.1, 1.33], [-0.24, 1.29], [-0.4, 1.44]];
    const s = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    const body = mesh(new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: false }).translate(0, 0, -0.11), steleMat, 0, 0.2, 0);
    const stele = new THREE.Group();
    stele.add(body);
    if (poem) {
      const cols = [poem.title, ...poem.lines.map((l) => l.replace(/[，。；？！、]/g, ''))];
      // 碑面 0.8 × 1.44，畫布原點在碑面中間；只刻在往內縮一圈的輪廓裡
      const text = carving(cols, 0.8, 1.44, 0.064, 0.077, {
        top: 0.42, wear: 1,
        clip: outline.map(([x, y]) => [x * 0.88, (y - 0.72) * 0.94] as [number, number]),
      });
      text.position.set(0, 0.2 + 0.72, 0.112);
      stele.add(text);
    }
    stele.rotation.set(-0.07, 0, 0.05);
    g.add(stele);
    g.add(mesh(new THREE.BoxGeometry(1.05, 0.26, 0.5), oldStoneMat, 0, 0.1, 0));
    // 斷下來的碑角
    const chip = mesh(new THREE.BoxGeometry(0.34, 0.16, 0.2), oldStoneMat, 0.62, 0.08, 0.32);
    chip.rotation.set(0.2, 0.7, 0.15);
    g.add(chip);
    return { glint: new THREE.Vector3(0, 1.0, 0.25) };
  },

  /** 一夢：雲邊平石上一隻青瓷枕，兩端各開一個小孔；枕裡塞著詩箋（《枕中記》） */
  pillow(g) {
    const rock = mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.26, 7), stoneMat, 0, 0.13, 0);
    rock.scale.set(1.3, 1, 0.9);
    g.add(rock);
    // 枕面中間凹下去
    const geo = new THREE.BoxGeometry(0.46, 0.16, 0.22, 10, 2, 2);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0) p.setY(i, p.getY(i) - 0.045 * (1 - Math.pow(p.getX(i) / 0.23, 2)));
    }
    geo.computeVertexNormals();
    const pillow = new THREE.Group();
    pillow.add(mesh(geo, celadonMat));
    for (const s of [-1, 1]) {
      const hole = mesh(new THREE.CircleGeometry(0.032, 12), inkMat, s * 0.2305, 0.0, 0);
      hole.rotation.y = s * Math.PI / 2;
      pillow.add(hole);
    }
    // 詩箋從一頭的孔裡露出一角
    const tip = mesh(new THREE.BoxGeometry(0.07, 0.004, 0.04), paperMat, 0.255, -0.004, 0);
    tip.rotation.y = 0.2;
    pillow.add(tip);
    pillow.add(mesh(new THREE.BoxGeometry(0.018, 0.006, 0.018), sealMat, 0.28, -0.002, 0.008));
    pillow.position.y = 0.34;
    pillow.rotation.y = 0.35;
    g.add(pillow);
    return { glint: new THREE.Vector3(0, 0.62, 0) };
  },

  /** 歸嘆：問道殿後、崖邊的石墩上擱著一頂舊斗笠，笠下壓著詩箋（人已不在） */
  bamboohat(g) {
    stool(g);
    // 斗笠：微微外凸的圓錐；一邊搭在石墩上、一邊翹起，詩箋從翹起的那邊露出來
    const profile = [[0, 0.2], [0.05, 0.19], [0.16, 0.13], [0.28, 0.06], [0.37, 0.012], [0.39, 0]]
      .map(([r, y]) => new THREE.Vector2(r, y));
    const hat = new THREE.Group();
    hat.add(mesh(new THREE.LatheGeometry(profile, 24), strawMat));
    hat.add(mesh(new THREE.SphereGeometry(0.03, 8, 6), strawMat, 0, 0.2, 0));
    hat.position.set(0.03, 0.578, 0);
    hat.rotation.set(0.05, 0, 0.26);
    g.add(hat);
    const sl = slip(0.1, 0.24);
    sl.position.set(0.17, 0.477, 0.1);
    sl.rotation.y = 0.9;
    g.add(sl);
    return { glint: new THREE.Vector3(0, 0.85, 0) };
  },
};

/** 散在山裡的一首詩：一件小物＋可互動 */
export class PoemSpot implements Interactable, Updatable {
  readonly group = new THREE.Group();
  pos: THREE.Vector3;
  radius = 2.3;
  prompt: string;
  enabled = true;
  private found = false;
  private t = Math.random() * 10;
  private glint = new THREE.Vector3();
  private flutter?: THREE.Object3D;

  constructor(scene: THREE.Scene, readonly poemId: string, kind: PoemProp, x: number, y: number, z: number, yaw = 0) {
    this.prompt = PROMPTS[kind];
    const built = BUILD[kind](this.group, POEMS.find((p) => p.id === poemId));
    this.flutter = built.flutter;
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    scene.add(this.group);
    this.pos = new THREE.Vector3(x, y, z);
    this.glint.copy(built.glint).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(this.pos);
    if (kind === 'hat' || kind === 'bamboohat') addCyl(x, z, 0.44, y, y + 0.48);
    else if (kind === 'pillow') addCyl(x, z, 0.62, y, y + 0.26);
    else if (kind === 'staff') addCyl(x, z, 0.08, y, y + 1.5).noGrab = true;
    else addBox(new THREE.Vector3(x, y + 0.8, z), new THREE.Vector3(1.0, 1.6, 0.5), -yaw).noGrab = true;
    gameWorld.interactables.push(this);
    gameWorld.updatables.push(this);
    poemSpots.set(poemId, this);
  }

  /** 讀過了：不再冒光點 */
  markFound() {
    this.found = true;
    this.prompt = 'E　再讀一遍';
  }

  onInteract() { services.poem(this.poemId); }

  update(dt: number) {
    this.t += dt;
    if (this.flutter) this.flutter.rotation.z = Math.sin(this.t * 2.1) * 0.14 + Math.sin(this.t * 5.3) * 0.05;
    if (this.found || services.playerPos.distanceTo(this.glint) > 70) return;
    if (Math.random() < dt * 2.4) {
      const p = this.glint.clone();
      p.x += (Math.random() - 0.5) * 0.5;
      p.z += (Math.random() - 0.5) * 0.5;
      p.y += Math.random() * 0.25;
      services.burst(p, 1, { color: PALETTE.gold, speed: 0.25, size: 0.07, grav: -0.45, life: 1.8, drag: 1 });
    }
  }
}

// ── 村口石碑：碑陽〈頌曰〉、碑陰五首的題目（字畫在畫布上，貼在碑面前；照樣隨距離褪成紙白） ──

const carveVert = /* glsl */ `
varying vec2 vUv;
varying float vDist;
varying float vY;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vY = w.y;
  vec4 mv = viewMatrix * w;
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;
const carveFrag = /* glsl */ `
uniform sampler2D map;
uniform float uFogNear;
uniform float uFogFar;
uniform float uMistHeight;
varying vec2 vUv;
varying float vDist;
varying float vY;
void main() {
  vec4 t = texture2D(map, vUv);
  float fog = smoothstep(uFogNear, uFogFar, vDist);
  float mist = smoothstep(uMistHeight + 14.0, uMistHeight - 10.0, vY) * 0.55 * smoothstep(25.0, 120.0, vDist);
  float a = t.a * (1.0 - clamp(max(fog, mist), 0.0, 1.0));
  if (a < 0.01) discard;
  gl_FragColor = vec4(t.rgb, a);
}
`;

interface CarveOpts {
  /** 第一個字的上緣離畫布頂端多遠（公尺）；不給就上下置中 */
  top?: number;
  /** 只刻在這個輪廓裡（公尺，原點在畫布中間）：斷碑的斷口 */
  clip?: [number, number][];
  /** 風化：隨機磨掉一些筆畫（0..1） */
  wear?: number;
}

/** 直書刻字（右起）：一列一個字串；淡淡的亮邊像刻進石頭。字型載入後重畫一次 */
function carving(cols: string[], w: number, h: number, size: number, colGap: number, o: CarveOpts = {}): THREE.Mesh {
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * 512);
  cv.height = Math.round(h * 512);
  const tex = new THREE.CanvasTexture(cv);
  tex.anisotropy = 4;
  const px = size * 512, gap = colGap * 512;
  const longest = Math.max(...cols.map((c) => [...c].length));
  const draw = () => {
    const c = cv.getContext('2d')!;
    c.clearRect(0, 0, cv.width, cv.height);
    c.save();
    if (o.clip) {
      c.beginPath();
      o.clip.forEach(([x, y], i) => {
        const X = (x + w / 2) * 512, Y = (h / 2 - y) * 512;
        if (i) c.lineTo(X, Y);
        else c.moveTo(X, Y);
      });
      c.closePath();
      c.clip();
    }
    c.font = `700 ${px}px "LXGW WenKai TC", "DFKai-SB", "KaiTi", serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const step = px * 1.1;
    const x0 = cv.width / 2 + ((cols.length - 1) * gap) / 2;
    const y0 = o.top !== undefined ? o.top * 512 + px / 2 : cv.height / 2 - ((longest - 1) * step) / 2;
    cols.forEach((col, i) => {
      [...col].forEach((ch, j) => {
        const x = x0 - i * gap, y = y0 + j * step;
        c.fillStyle = 'rgba(250,246,236,0.5)';
        c.fillText(ch, x + px * 0.03, y + px * 0.03);
        c.fillStyle = 'rgba(40,38,34,0.92)';
        c.fillText(ch, x, y);
      });
    });
    c.restore();
    if (o.wear) {
      // 一個個小坑把筆畫磨掉一些（固定的亂數，重畫時一樣）
      const rnd = mulberry32(17);
      c.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 900 * o.wear; i++) {
        c.globalAlpha = 0.35 + rnd() * 0.65;
        c.beginPath();
        c.arc(rnd() * cv.width, rnd() * cv.height, 1 + rnd() * px * 0.12, 0, Math.PI * 2);
        c.fill();
      }
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
    }
    tex.needsUpdate = true;
  };
  draw();
  document.fonts?.load(`700 ${px}px "LXGW WenKai TC"`, cols.join('')).then(draw, () => {});
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, uFogNear: inkGlobals.uFogNear, uFogFar: inkGlobals.uFogFar, uMistHeight: inkGlobals.uMistHeight },
    vertexShader: carveVert, fragmentShader: carveFrag, transparent: true, depthWrite: false,
  }));
  // 只進顏色：不進法線緩衝，碑面不會多出一圈描邊
  m.layers.set(LAYER_SKY);
  return m;
}

/** 村口石碑：碑座、碑身、圓首；按 E 讀碑 */
export class PoemTablet implements Interactable {
  readonly group = new THREE.Group();
  pos: THREE.Vector3;
  radius = 2.9;
  prompt = 'E　讀碑';
  enabled = true;

  constructor(scene: THREE.Scene, x: number, y: number, z: number, yaw: number) {
    const g = this.group;
    g.add(mesh(new THREE.BoxGeometry(1.75, 0.4, 0.9), stoneMat, 0, 0.2, 0));
    g.add(mesh(new THREE.BoxGeometry(1.45, 0.18, 0.66), stoneMat, 0, 0.49, 0));
    const bodyH = 2.1, bodyY = 0.58;
    g.add(mesh(new THREE.BoxGeometry(1.15, bodyH, 0.26), tabletMat, 0, bodyY + bodyH / 2, 0));
    const head = new THREE.Shape();
    head.absarc(0, 0, 0.575, 0, Math.PI, false);
    head.closePath();
    g.add(mesh(new THREE.ExtrudeGeometry(head, { depth: 0.26, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, -0.13), tabletMat, 0, bodyY + bodyH, 0));
    // 碑額〈頌曰〉、碑陽四句、碑陰五個題目
    const title = carving([PROLOGUE.title], 0.5, 0.5, 0.17, 0.2);
    title.position.set(0, bodyY + bodyH + 0.22, 0.132);
    const front = carving(PROLOGUE.lines, 1.0, 1.95, 0.14, 0.215);
    front.position.set(0, bodyY + bodyH / 2, 0.132);
    const back = carving(POEMS.map((p) => p.title), 1.0, 1.95, 0.15, 0.19);
    back.position.set(0, bodyY + bodyH / 2 + 0.35, -0.132);
    back.rotation.y = Math.PI;
    g.add(title, front, back);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    scene.add(g);
    this.pos = g.position;
    addBox(new THREE.Vector3(x, y + 1.5, z), new THREE.Vector3(1.6, 3.0, 0.7), -yaw).noGrab = true;
    gameWorld.interactables.push(this);
  }

  onInteract() { services.poem(PROLOGUE.id); }
}
