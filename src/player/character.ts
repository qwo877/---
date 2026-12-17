import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { Ribbon } from './ribbon';
import type { CombatPose } from './combat';

export type Gender = 'male' | 'female';

interface Preset {
  scale: number; shoulder: number; hip: number; waist: number; skirtFlare: number;
  ribbonLen: number; longHair: boolean;
}
const PRESETS: Record<Gender, Preset> = {
  male: { scale: 1.0, shoulder: 0.2, hip: 0.1, waist: 0.15, skirtFlare: 0.3, ribbonLen: 1.25, longHair: false },
  female: { scale: 0.94, shoulder: 0.17, hip: 0.095, waist: 0.13, skirtFlare: 0.36, ribbonLen: 0.95, longHair: true },
};

const robeMat = makeInkMaterial({ base: '#fbf9f3', stroke: 0.08, strokeScale: 4, lift: 0.5 });
const innerMat = makeInkMaterial({ base: '#cfc9bd', stroke: 0.05, strokeScale: 4, lift: 0.35 });
const darkMat = makeInkMaterial({ base: '#3a3733', stroke: 0.05, strokeScale: 6, lift: 0.2 });
const hairMat = makeInkMaterial({ base: '#26241f', stroke: 0.2, strokeScale: 8 });
const skinMat = makeInkMaterial({ base: PALETTE.skin, accent: 0.7, stroke: 0, lift: 0.5 });
const sashMat = makeInkMaterial({ base: PALETTE.vermilion, accent: 1, stroke: 0 });
const goldMat = makeInkMaterial({ base: PALETTE.gold, accent: 1, stroke: 0 });
const robeSideMat = makeInkMaterial({ base: '#fbf9f3', stroke: 0.08, strokeScale: 4, lift: 0.5, side: THREE.DoubleSide });
const innerSideMat = makeInkMaterial({ base: '#cfc9bd', stroke: 0.05, strokeScale: 4, lift: 0.35, side: THREE.DoubleSide });
const jadeMat = makeInkMaterial({ base: '#cfe3df', accent: 0.6, stroke: 0, lift: 0.45 });
const lipMat = makeInkMaterial({ base: '#a85048', accent: 0.8, stroke: 0, lift: 0.2 });

/** 貼在胸前的一條帶子（交領）：沿著折線、z 依高度貼著胸口 */
function lapelStrip(pts: [number, number][], w: number, zAt: (y: number) => number, mat: THREE.Material): THREE.Mesh {
  const pos: number[] = [];
  const idx: number[] = [];
  const seg = 6;
  const all: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < seg; k++) {
      const t = k / seg;
      all.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]);
    }
  }
  all.push(pts[pts.length - 1]);
  for (let i = 0; i < all.length; i++) {
    const a = all[Math.max(0, i - 1)], b = all[Math.min(all.length - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    dx /= l; dy /= l;
    const nx = -dy * w / 2, ny = dx * w / 2;
    const [x, y] = all[i];
    pos.push(x + nx, y + ny, zAt(y + ny), x - nx, y - ny, zAt(y - ny));
    if (i < all.length - 1) {
      const v = i * 2;
      idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

function limb(len: number, r: number, mat: THREE.Material): THREE.Mesh {
  const g = new THREE.CapsuleGeometry(r, Math.max(0.01, len - r * 2), 4, 8);
  g.translate(0, -len / 2, 0);
  return new THREE.Mesh(g, mat);
}

function pivot(parent: THREE.Object3D, x: number, y: number, z = 0): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export interface AnimState {
  speed: number; sprint: boolean; grounded: boolean; vy: number; turn: number;
  pose?: CombatPose; hang?: boolean; mantle?: number; sliding?: boolean;
  flip?: number; wallSide?: number; wallrun?: boolean; dash?: boolean;
  /** 頂風站穩 0..1；windLean = 風在角色左右方向的分量（-1..1，正 = 往角色本地 +x 吹） */
  brace?: number; windLean?: number;
  /** 腳下踩著飛劍：'step' = 踏劍、'fly' = 御劍；bank = 轉彎側傾 */
  sword?: 'step' | 'fly' | null; bank?: number;
}

const spiritMat = makeInkMaterial({ base: PALETTE.azure, accent: 1, emissive: 0.7, stroke: 0 });

const woodSwordMat = makeInkMaterial({ base: '#b9a98c', accent: 0.5, stroke: 0.3, strokeScale: 12, lift: 0.25 });
const ease = (a: number, b: number, t: number) => THREE.MathUtils.smoothstep(t, a, b);

export class Character {
  readonly root = new THREE.Group();
  readonly ribbons: Ribbon[] = [];
  gender: Gender;
  private body!: THREE.Group;
  private hips!: THREE.Group;
  private torso!: THREE.Group;
  private head!: THREE.Group;
  private skirtF!: THREE.Mesh;
  private skirtB!: THREE.Mesh;
  private legs: { hip: THREE.Group; knee: THREE.Group }[] = [];
  private arms: { sh: THREE.Group; el: THREE.Group }[] = [];
  private anchors: THREE.Object3D[] = [];
  /** 劍尖（刀光、命中點用） */
  swordTip = new THREE.Object3D();
  private sword = new THREE.Group();
  private handMount = new THREE.Object3D();
  private backMount = new THREE.Object3D();
  private armed = false;
  private sinceAttack = 99;
  private blade: THREE.Mesh | null = null;
  private spirit = false;
  /** 腳下的飛劍（踏劍、御劍時出現） */
  readonly rideSword = new THREE.Group();
  /** 飛劍劍尾（拖光用） */
  readonly rideTail = new THREE.Object3D();
  private rideK = 0;

  /** 換成劍冢得到的靈劍（天青發光） */
  setSpiritSword(on: boolean) {
    this.spirit = on;
    if (this.blade) {
      this.blade.material = on ? spiritMat : woodSwordMat;
      this.blade.scale.set(on ? 1.3 : 1, on ? 1.2 : 1, on ? 1.3 : 1);
    }
  }

  /** 出招時劍在手上，收招一陣子後背回身後 */
  setArmed(armed: boolean) {
    if (armed === this.armed) return;
    this.armed = armed;
    if (armed) {
      this.handMount.add(this.sword);
      this.sword.position.set(0, -0.26, 0.02);
      this.sword.rotation.set(Math.PI / 2, 0, 0);
    } else {
      this.backMount.add(this.sword);
      this.sword.position.set(-0.13, 0.5, -0.17);
      this.sword.rotation.set(0.12, 0, Math.PI + 0.5);
    }
  }
  private phase = 0;
  private air = 0;
  private lean = 0;
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();

  constructor(gender: Gender, private scene: THREE.Scene) {
    this.gender = gender;
    this.build();
  }

  setGender(g: Gender) {
    if (g === this.gender) return;
    this.gender = g;
    this.build();
  }

  private build() {
    this.root.clear();
    for (const r of this.ribbons) this.scene.remove(r.mesh);
    this.ribbons.length = 0;
    this.legs = [];
    this.arms = [];
    this.anchors = [];
    const P = PRESETS[this.gender];

    this.body = pivot(this.root, 0, 0);
    this.body.scale.setScalar(P.scale);
    this.hips = pivot(this.body, 0, 0.95);

    // 下身：褲腿、靴（靴頭微翹）
    for (const side of [-1, 1]) {
      const hip = pivot(this.hips, side * P.hip, 0);
      hip.add(limb(0.47, 0.068, innerMat));
      const knee = pivot(hip, 0, -0.47);
      knee.add(limb(0.44, 0.056, innerMat));
      const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.12, 3, 8), darkMat);
      boot.rotation.x = Math.PI / 2 - 0.12;
      boot.position.set(0, -0.43, 0.045);
      boot.scale.set(1, 1, 0.72);
      knee.add(boot);
      this.legs.push({ hip, knee });
    }

    // 下擺：前後兩片，各自跟著往前、往後的那條腿擺（跑跳時膝蓋不會穿出來）
    const prof = [
      new THREE.Vector2(P.waist + 0.006, 0.0), new THREE.Vector2(P.waist + 0.05, -0.14),
      new THREE.Vector2(P.skirtFlare * 0.78, -0.42), new THREE.Vector2(P.skirtFlare, -0.66), new THREE.Vector2(P.skirtFlare * 1.03, -0.69),
    ];
    this.skirtF = new THREE.Mesh(new THREE.LatheGeometry(prof, 9, -Math.PI / 2, Math.PI), robeSideMat);
    this.skirtB = new THREE.Mesh(new THREE.LatheGeometry(prof, 9, Math.PI / 2, Math.PI), robeSideMat);
    this.hips.add(this.skirtF, this.skirtB);
    // 腰間玉佩：玉環＋朱紅流蘇（掛在右胯）
    const pend = pivot(this.hips, -P.waist - 0.02, -0.05, 0.05);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.1, 4), sashMat);
    cord.position.y = -0.05;
    const jade = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.011, 6, 14), jadeMat);
    jade.position.y = -0.13;
    const pendTassel = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.13, 6), sashMat);
    pendTassel.position.y = -0.23;
    pendTassel.rotation.x = Math.PI;
    pend.add(cord, jade, pendTassel);

    // 上身：細腰、胸背、圓肩（前後略扁）
    this.torso = pivot(this.hips, 0, 0.02);
    const tprof = [
      new THREE.Vector2(P.waist, 0.0), new THREE.Vector2(P.waist * 1.06, 0.12), new THREE.Vector2(P.shoulder * 0.88, 0.3),
      new THREE.Vector2(P.shoulder * 0.96, 0.41), new THREE.Vector2(P.shoulder * 0.66, 0.5), new THREE.Vector2(0.045, 0.545),
    ];
    const chest = new THREE.Mesh(new THREE.LatheGeometry(tprof, 16), robeMat);
    chest.scale.z = 0.8;
    this.torso.add(chest);
    // 交領：淺灰的內衣領由左頸斜到右腰（右衽），右邊短短一段
    const rAt = (y: number) => {
      for (let i = 0; i < tprof.length - 1; i++) {
        const a = tprof[i], b = tprof[i + 1];
        if (y >= a.y && y <= b.y) return THREE.MathUtils.lerp(a.x, b.x, (y - a.y) / (b.y - a.y));
      }
      return P.waist;
    };
    this.torso.add(lapelStrip([[-0.05, 0.5], [0.0, 0.33], [0.075, 0.08]], 0.038, (y) => rAt(y) * 0.8 + 0.004, innerSideMat));
    this.torso.add(lapelStrip([[0.05, 0.5], [0.028, 0.42]], 0.034, (y) => rAt(y) * 0.8 + 0.003, innerSideMat));
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.016, 6, 14), innerMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.52;
    collar.scale.y = 0.85;
    this.torso.add(collar);
    // 腰帶：朱紅，前面打結、垂兩條帶子
    const sash = new THREE.Mesh(new THREE.CylinderGeometry(P.waist + 0.016, P.waist + 0.016, 0.09, 16), sashMat);
    sash.position.y = 0.03;
    sash.scale.z = 0.82;
    const knot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.03), sashMat);
    knot.position.set(0.035, 0.03, (P.waist + 0.016) * 0.82 + 0.01);
    this.torso.add(sash, knot);
    for (const [dx, len, rz] of [[0.025, 0.2, 0.08], [0.05, 0.16, -0.12]] as const) {
      const end = new THREE.Mesh(new THREE.BoxGeometry(0.026, len, 0.008), sashMat);
      end.position.set(dx, 0.03 - len / 2, (P.waist + 0.016) * 0.82 + 0.018);
      end.rotation.z = rz;
      this.torso.add(end);
    }

    // 頭：脖子、臉、眉眼、瀏海與鬢髮
    this.head = pivot(this.torso, 0, 0.56);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.1, 8), skinMat);
    neck.position.y = -0.02;
    this.head.add(neck);
    const headM = new THREE.Mesh(new THREE.SphereGeometry(0.118, 18, 14), skinMat);
    headM.position.y = 0.115;
    headM.scale.set(0.9, 1.04, 0.94);
    this.head.add(headM);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), hairMat);
      eye.position.set(s * 0.043, 0.104, 0.098);
      eye.scale.set(1.3, 0.78, 0.42);
      eye.rotation.z = s * 0.14;
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.014, 0.014), hairMat);
      brow.position.set(s * 0.047, 0.142, 0.097);
      brow.rotation.z = s * 0.22;
      // 鬢髮：耳前垂下的一縷
      const lock = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.15, 3, 6), hairMat);
      lock.position.set(s * 0.098, 0.07, 0.035);
      lock.rotation.z = s * 0.1;
      // 瀏海：從中分往兩旁撥
      const bang = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.13, 4), hairMat);
      bang.position.set(s * 0.05, 0.17, 0.088);
      bang.rotation.set(-0.25, 0, s * 0.62 + Math.PI);
      bang.scale.z = 0.35;
      this.head.add(eye, brow, lock, bang);
    }
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.005, 0.006), lipMat);
    mouth.position.set(0, 0.056, 0.107);
    this.head.add(mouth);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.127, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
    cap.position.set(0, 0.125, -0.012);
    cap.rotation.x = -0.25;
    this.head.add(cap);

    if (!P.longHair) {
      // 少年：頭頂髮髻＋金簪＋朱紅髮帶兩條
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), hairMat);
      bun.position.set(0, 0.26, -0.03);
      this.head.add(bun);
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 4), goldMat);
      pin.rotation.z = Math.PI / 2;
      pin.position.set(0, 0.27, -0.03);
      this.head.add(pin);
      this.addRibbon(pivot(this.head, -0.02, 0.25, -0.07), 9, P.ribbonLen, 0.045, PALETTE.vermilion, 1);
      this.addRibbon(pivot(this.head, 0.02, 0.25, -0.07), 8, P.ribbonLen * 0.8, 0.04, PALETTE.vermilion, 1);
      this.addRibbon(pivot(this.head, 0, 0.22, -0.09), 6, 0.35, 0.08, '#26241f', 0, 0.6);
    } else {
      // 少女：長髮＋側髻＋髮飾＋髮帶
      for (const s of [-1, 1]) {
        const side = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), hairMat);
        side.position.set(s * 0.09, 0.22, -0.05);
        this.head.add(side);
      }
      const flower = new THREE.Mesh(new THREE.OctahedronGeometry(0.03), goldMat);
      flower.position.set(0.1, 0.25, -0.02);
      this.head.add(flower);
      this.addRibbon(pivot(this.head, 0, 0.13, -0.11), 10, 0.85, 0.2, '#26241f', 0, 0.35);
      this.addRibbon(pivot(this.head, -0.05, 0.18, -0.1), 9, P.ribbonLen, 0.04, PALETTE.vermilion, 1);
      this.addRibbon(pivot(this.head, 0.05, 0.18, -0.1), 9, P.ribbonLen * 0.9, 0.04, PALETTE.vermilion, 1);
    }

    // 手臂：圓肩、上臂、前臂藏在大袖裡，袖口一圈滾邊，露出手
    for (const side of [-1, 1]) {
      const sh = pivot(this.torso, side * P.shoulder, 0.46);
      const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), robeMat);
      shoulderCap.scale.set(1, 0.85, 0.8);
      sh.add(shoulderCap);
      sh.add(limb(0.28, 0.05, robeMat));
      const el = pivot(sh, 0, -0.28);
      el.add(limb(0.24, 0.04, robeMat));
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 6), skinMat);
      hand.position.set(0, -0.272, 0.008);
      hand.scale.set(0.82, 1.15, 0.7);
      el.add(hand);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.15, 0.33, 14, 1, true).translate(0, -0.165, 0), robeSideMat);
      el.add(sleeve);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.011, 4, 22), innerMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -0.33;
      el.add(cuff);
      this.arms.push({ sh, el });
      if (side === -1) {
        // 右手木劍：劍身沿手前方
        const sword = new THREE.Group();
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.72, 0.012), woodSwordMat);
        blade.position.y = 0.42;
        const guard = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.035), darkMat);
        guard.position.y = 0.06;
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 6), darkMat);
        sword.add(blade, guard, grip);
        this.sword = sword;
        this.blade = blade;
        if (this.spirit) { blade.material = spiritMat; blade.scale.set(1.3, 1.2, 1.3); }
        this.handMount = el;
        this.swordTip = new THREE.Object3D();
        this.swordTip.position.y = 0.78;
        sword.add(this.swordTip);
      }
    }
    // 腰後衣帶
    this.addRibbon(pivot(this.torso, 0.06, 0.03, -P.waist), 7, 0.6, 0.05, PALETTE.vermilion, 1);
    // 腳下飛劍：比手上的靈劍大一號，劍尖朝前
    this.rideSword.clear();
    const rb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 1.45), spiritMat);
    rb.position.z = 0.22;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.2, 4), spiritMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 1.04;
    tip.scale.set(1, 1, 0.25);
    const rg = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.07), goldMat);
    rg.position.z = -0.53;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.3, 6), darkMat);
    grip.rotation.x = Math.PI / 2;
    grip.position.z = -0.72;
    const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.35, 4), sashMat);
    tassel.position.set(0, -0.12, -0.9);
    tassel.rotation.x = 0.9;
    this.rideTail.position.set(0, 0, -0.8);
    this.rideSword.add(rb, tip, rg, grip, tassel, this.rideTail);
    this.rideSword.position.y = -0.03;
    this.rideSword.visible = false;
    this.root.add(this.rideSword);
    // 背劍的位置：劍柄在右肩後，劍身斜向左下
    this.backMount = pivot(this.torso, 0, 0, 0);
    this.armed = true;
    this.setArmed(false);

    this.root.updateMatrixWorld(true);
    for (let i = 0; i < this.ribbons.length; i++) {
      this.ribbons[i].reset(this.anchors[i].getWorldPosition(this.tmpA));
    }
  }

  private addRibbon(anchor: THREE.Object3D, n: number, len: number, w: number,
    color: THREE.ColorRepresentation, accent: number, taper = 0.5) {
    const r = new Ribbon(n, len * PRESETS[this.gender].scale, w, color, accent, taper, 0.6);
    this.ribbons.push(r);
    this.anchors.push(anchor);
    this.scene.add(r.mesh);
  }

  /** 程序動畫；在 root 位置/朝向更新後呼叫 */
  animate(dt: number, s: AnimState, wind: THREE.Vector3) {
    const run = Math.min(s.speed / 7, 1.4);
    this.phase += dt * (4 + s.speed * 1.25);
    const ph = this.phase;
    this.air = THREE.MathUtils.damp(this.air, s.grounded ? 0 : 1, 12, dt);
    this.lean = THREE.MathUtils.damp(this.lean, s.sprint ? 0.42 : run * 0.18, 6, dt);
    const sw = Math.sin(ph) * 0.9 * Math.min(run, 1) * (1 - this.air);
    const idle = Math.sin(performance.now() * 0.002) * 0.015 * (1 - run);

    this.body.position.y = Math.abs(Math.sin(ph)) * 0.06 * Math.min(run, 1) * (1 - this.air) + idle;
    this.hips.rotation.x = this.lean;
    this.hips.rotation.z = s.turn * 0.15;
    this.torso.rotation.y = Math.sin(ph) * 0.12 * run * (1 - this.air);
    this.head.rotation.x = -this.lean * 0.7;

    // 腿：跑步擺動；空中收腿
    this.legs.forEach((l, i) => {
      const sgn = i === 0 ? 1 : -1;
      const tuck = this.air * (s.vy > 0 ? 1.1 : 0.6);
      l.hip.rotation.x = -this.lean + sgn * sw - tuck * (i === 0 ? 1 : 0.4);
      l.knee.rotation.x = Math.max(0, -sgn * Math.cos(ph) * 1.1 * Math.min(run, 1)) * (1 - this.air) + tuck * 1.4;
    });
    // 手臂：一般擺手；疾行時雙臂後揚（輕功跑）
    this.arms.forEach((a, i) => {
      const sgn = i === 0 ? -1 : 1;
      const back = s.sprint && s.grounded ? 1 : 0;
      const normal = sgn * sw * 0.8;
      a.sh.rotation.x = THREE.MathUtils.lerp(normal, 1.1, back) - this.air * 0.9 + this.lean * 0.3;
      a.sh.rotation.z = (i === 0 ? -1 : 1) * (0.12 + this.air * 0.9 + back * 0.15);
      a.el.rotation.x = -0.35 - Math.max(0, normal) * 0.4 - back * 0.2;
    });
    this.applyActionPose(s);

    // 下擺隨速度後飄；強風時往下風處掀
    this.updateSkirt(s);

    // 飄帶
    this.root.updateMatrixWorld(true);
    const back = this.tmpB.set(0, 0, -1).applyQuaternion(this.root.quaternion);
    for (let i = 0; i < this.ribbons.length; i++) {
      this.ribbons[i].update(dt, this.anchors[i].getWorldPosition(this.tmpA), back, wind);
    }
  }

  /** 下擺：基本隨速度後飄；前片跟著最往前的那條腿、後片跟著最往後的那條腿 */
  private updateSkirt(s: AnimState) {
    const run = Math.min(s.speed / 7, 1.4);
    const base = -Math.min(run, 1.2) * 0.25 - this.air * 0.15;
    const a = this.legs[0].hip.rotation.x, b = this.legs[1].hip.rotation.x;
    this.skirtF.rotation.x = Math.min(base, Math.min(a, b) * 0.85);
    this.skirtB.rotation.x = Math.max(base, Math.max(a, b) * 0.85);
    const wl = (s.windLean ?? 0) * 0.3;
    this.skirtF.rotation.z = wl;
    this.skirtB.rotation.z = wl;
  }

  /** 招式、掛邊、翻越、滑坡的姿勢覆寫（右臂 arms[0] 持劍） */
  private applyActionPose(s: AnimState) {
    const [R, L] = this.arms;
    const p = s.pose;
    const attacking = !!p && p.kind !== 'none';
    this.sinceAttack = attacking ? 0 : this.sinceAttack + 1 / 60;
    this.setArmed(this.sinceAttack < 1.4);
    this.body.rotation.set(0, 0, 0);

    // 腳下的飛劍：踏劍時出現、御劍時劍身隨升降仰俯、隨轉彎側傾
    const onSword = !!s.sword;
    this.rideK = THREE.MathUtils.clamp(this.rideK + (onSword ? 1 : -1) * (1 / 60) * 8, 0, 1);
    this.rideSword.visible = this.rideK > 0.02;
    this.rideSword.scale.setScalar(0.4 + 0.6 * this.rideK);
    this.sword.visible = !onSword;
    if (onSword) {
      const fly = s.sword === 'fly';
      const bank = s.bank ?? 0;
      const pitch = THREE.MathUtils.clamp(-s.vy * 0.03, -0.32, 0.32);
      this.rideSword.rotation.set(fly ? pitch : 0, 0, fly ? bank * 0.45 : 0);
      this.rideSword.position.y = -0.03 + (fly ? 0 : Math.sin(performance.now() * 0.006) * 0.03);
      this.body.rotation.x = fly ? pitch * 0.8 : 0;
      this.body.rotation.z = fly ? bank * 0.4 : 0;
      this.body.position.y = 0.02;
      const run = Math.min(1, s.speed / 20);
      if (fly) {
        // 一腳前一腳後站在劍上，身子前傾；右手捏劍訣在胸前，左手往後揚
        this.hips.rotation.x = 0.1 + run * 0.28;
        this.head.rotation.x = -this.hips.rotation.x * 0.8;
        this.torso.rotation.y = 0;
        this.legs[0].hip.rotation.x = -0.32 - this.hips.rotation.x;
        this.legs[0].knee.rotation.x = 0.3;
        this.legs[1].hip.rotation.x = 0.22 - this.hips.rotation.x;
        this.legs[1].knee.rotation.x = 0.5;
        R.sh.rotation.set(-0.75, 0, 0.5);
        R.el.rotation.x = -1.75;
        L.sh.rotation.set(0.55 + run * 0.5, 0, 0.3 + run * 0.2);
        L.el.rotation.x = -0.25;
      } else {
        // 踏劍：屈膝蹲穩，兩手張開保持平衡
        this.body.position.y = -0.1;
        this.hips.rotation.x = 0.18;
        this.head.rotation.x = -0.1;
        this.legs.forEach((l, i) => { l.hip.rotation.x = -0.55 + i * 0.1; l.knee.rotation.x = 0.95; });
        R.sh.rotation.set(-0.25, 0, -1.05);
        R.el.rotation.x = -0.35;
        L.sh.rotation.set(-0.25, 0, 1.05);
        L.el.rotation.x = -0.35;
      }
      if (p && p.kind === 'qi') this.qiArm(p.t);
      return;
    }
    if (p && p.kind === 'qi') {
      this.qiArm(p.t);
      this.legs[0].hip.rotation.x = -0.4;
      this.legs[1].hip.rotation.x = 0.3;
      this.legs[0].knee.rotation.x = 0.35;
      this.torso.rotation.y = THREE.MathUtils.lerp(-0.5, 0.35, ease(0.0, 0.5, p.t));
      return;
    }

    // 二段跳：向前翻身一圈（踏雲）
    if (s.flip !== undefined && s.flip >= 0 && !attacking) {
      this.hips.rotation.x = THREE.MathUtils.smoothstep(s.flip, 0, 1) * Math.PI * 2;
      this.legs.forEach((l) => { l.hip.rotation.x = -1.3; l.knee.rotation.x = 1.8; });
      for (const a of this.arms) { a.sh.rotation.set(-0.6, 0, 0); a.el.rotation.x = -1.4; }
      return;
    }
    // 壁行：身體斜向牆，腳下飛快；貼牆時面向牆、雙手撐牆
    if (s.wallrun) {
      const side = s.wallSide ?? 0;
      if (side !== 0) {
        this.body.rotation.z = -side * 0.38;
        const ph = performance.now() * 0.022;
        this.legs.forEach((l, i) => {
          const sg = i === 0 ? 1 : -1;
          l.hip.rotation.x = Math.sin(ph) * 1.0 * sg - 0.3;
          l.knee.rotation.x = Math.max(0, Math.cos(ph) * sg) * 1.3;
        });
        const wallArm = side > 0 ? R : L;
        wallArm.sh.rotation.set(-0.3, 0, side > 0 ? -1.2 : 1.2);
        (side > 0 ? L : R).sh.rotation.set(1.0, 0, 0);
      } else {
        for (const a of this.arms) { a.sh.rotation.set(-2.2, 0, 0); a.el.rotation.x = -0.6; }
        this.legs.forEach((l, i) => { l.hip.rotation.x = -0.8 + i * 0.5; l.knee.rotation.x = 1.0; });
      }
      return;
    }
    // 瞬影：身體前傾、雙臂後揚
    if (s.dash && !attacking) {
      this.hips.rotation.x = 0.75;
      for (const a of this.arms) { a.sh.rotation.set(1.3, 0, 0); a.el.rotation.x = -0.2; }
      this.legs.forEach((l, i) => { l.hip.rotation.x = -0.9 + i * 1.2; l.knee.rotation.x = 0.6; });
      return;
    }
    if (p && p.kind === 'airslash') {
      const e = ease(0.02, 0.45, p.t);
      R.sh.rotation.set(-1.5, 0, THREE.MathUtils.lerp(-1.6, 0.9, e));
      R.el.rotation.x = -0.2;
      L.sh.rotation.set(-0.6, 0, 1.0);
      this.torso.rotation.y = THREE.MathUtils.lerp(-0.7, 0.7, e);
      this.legs.forEach((l) => { l.hip.rotation.x = -0.9; l.knee.rotation.x = 1.2; });
      return;
    }
    if (p && p.kind === 'plunge') {
      // 雙手倒握劍往下刺，身體縮起
      R.sh.rotation.set(-0.15, 0, 0.25);
      R.el.rotation.x = 1.6;
      L.sh.rotation.set(-0.15, 0, -0.25);
      L.el.rotation.x = 1.6;
      this.hips.rotation.x = 0.35;
      this.legs.forEach((l) => { l.hip.rotation.x = -1.0; l.knee.rotation.x = 1.6; });
      return;
    }
    if (p && p.kind !== 'none') {
      const t = p.t;
      let shx = 0, shz = 0, twist = 0, crouch = 0, lean = 0.1;
      if (p.kind === 'light1') {
        const e = ease(0.05, 0.5, t);
        shx = -1.45; shz = THREE.MathUtils.lerp(-1.5, 0.7, e); twist = THREE.MathUtils.lerp(-0.6, 0.6, e);
      } else if (p.kind === 'light2') {
        const e = ease(0.05, 0.5, t);
        shx = -1.35; shz = THREE.MathUtils.lerp(0.8, -1.4, e); twist = THREE.MathUtils.lerp(0.55, -0.6, e);
      } else if (p.kind === 'light3') {
        const e = ease(0.15, 0.55, t);
        shx = THREE.MathUtils.lerp(-2.9, -0.5, e); shz = -0.2; lean = 0.15 + e * 0.3; crouch = e * 0.08;
      } else if (p.kind === 'charge') {
        shx = -2.9; shz = -0.35; twist = -0.35 * p.charge; crouch = 0.1 * p.charge; lean = -0.05;
      } else if (p.kind === 'heavy') {
        const e = ease(0.08, 0.35, t);
        shx = THREE.MathUtils.lerp(-2.95, -0.35, e); shz = -0.15; lean = 0.1 + e * 0.45; crouch = 0.06 + e * 0.12;
      }
      R.sh.rotation.set(shx, 0, shz);
      R.el.rotation.x = -0.25;
      L.sh.rotation.set(-0.9, 0, 0.5);
      L.el.rotation.x = -1.2;
      this.torso.rotation.y = twist;
      this.hips.rotation.x = lean;
      this.body.position.y -= crouch;
      this.legs[0].hip.rotation.x = -0.35 - crouch * 2;
      this.legs[1].hip.rotation.x = 0.3;
      this.legs[0].knee.rotation.x = 0.4 + crouch * 3;
      this.legs[1].knee.rotation.x = 0.2 + crouch * 2;
      return;
    }
    if (s.hang) {
      for (const a of this.arms) { a.sh.rotation.set(-2.85, 0, 0); a.el.rotation.x = -0.15; }
      this.hips.rotation.x = 0.05;
      this.torso.rotation.y = 0;
      this.legs.forEach((l, i) => { l.hip.rotation.x = -0.2 + i * 0.25; l.knee.rotation.x = 0.35; });
      return;
    }
    if (s.mantle !== undefined && s.mantle >= 0) {
      const m = s.mantle;
      for (const a of this.arms) { a.sh.rotation.set(THREE.MathUtils.lerp(-2.6, -0.2, m), 0, 0); a.el.rotation.x = -0.3; }
      this.hips.rotation.x = 0.5 * Math.sin(m * Math.PI);
      this.legs.forEach((l) => { l.hip.rotation.x = -1.2 * Math.sin(m * Math.PI); l.knee.rotation.x = 1.4 * Math.sin(m * Math.PI); });
      return;
    }
    if (s.sliding) {
      R.sh.rotation.set(-0.4, 0, -1.0);
      L.sh.rotation.set(-0.4, 0, 1.0);
      this.hips.rotation.x = -0.2;
      return;
    }
    // 強風：身子往風來的方向側傾；站穩時壓低重心、屈膝、抬袖擋風
    const wl = s.windLean ?? 0, br = s.brace ?? 0;
    if (Math.abs(wl) > 0.02 || br > 0.02) {
      const lerp = THREE.MathUtils.lerp;
      this.body.rotation.z = wl * (0.14 + br * 0.16);
      if (br > 0.02) {
        this.body.position.y -= 0.16 * br;
        this.hips.rotation.x = lerp(this.hips.rotation.x, 0.32, br);
        this.head.rotation.x = lerp(this.head.rotation.x, 0.15, br);
        R.sh.rotation.set(lerp(R.sh.rotation.x, -1.65, br), 0, lerp(R.sh.rotation.z, 0.55, br));
        R.el.rotation.x = lerp(R.el.rotation.x, -1.55, br);
        L.sh.rotation.set(lerp(L.sh.rotation.x, 0.25, br), 0, lerp(L.sh.rotation.z, 0.45, br));
        this.legs.forEach((l, i) => {
          l.hip.rotation.x = lerp(l.hip.rotation.x, i === 0 ? -0.75 : 0.15, br);
          l.knee.rotation.x = lerp(l.knee.rotation.x, i === 0 ? 0.95 : 0.55, br);
        });
      }
    }
  }

  /** 發劍氣：右手由左後往前一甩，劍訣指向前方 */
  private qiArm(t: number) {
    const [R, L] = this.arms;
    const e = ease(0.0, 0.45, t);
    R.sh.rotation.set(-1.5, 0, THREE.MathUtils.lerp(1.0, -0.15, e));
    R.el.rotation.x = THREE.MathUtils.lerp(-1.2, -0.05, e);
    L.sh.rotation.set(-0.4, 0, 0.8);
    L.el.rotation.x = -1.0;
  }

  resetRibbons() {
    this.root.updateMatrixWorld(true);
    for (let i = 0; i < this.ribbons.length; i++) this.ribbons[i].reset(this.anchors[i].getWorldPosition(this.tmpA));
  }
}
