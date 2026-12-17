import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { addCyl } from '../world/colliders';
import { gameWorld, services, type Interactable, type Updatable } from './world';

export type Activity = 'sword' | 'sweep' | 'go' | 'meditate' | 'read' | 'alchemy';

const robe = makeInkMaterial({ base: '#eef2f0', stroke: 0.08, strokeScale: 4, lift: 0.45 });
const robeSide = makeInkMaterial({ base: '#eef2f0', stroke: 0.08, strokeScale: 4, lift: 0.45, side: THREE.DoubleSide });
const inner = makeInkMaterial({ base: '#c9d3d1', stroke: 0.05, lift: 0.3 });
const sash = makeInkMaterial({ base: '#3f8f9a', accent: 0.9, stroke: 0, lift: 0.1 });
const skin = makeInkMaterial({ base: PALETTE.skin, accent: 0.7, stroke: 0, lift: 0.5 });
const hair = makeInkMaterial({ base: '#26241f', stroke: 0.15 });
const dark = makeInkMaterial({ base: '#3a3733', stroke: 0.05, lift: 0.2 });
const wood = makeInkMaterial({ base: '#b9a98c', accent: 0.5, stroke: 0.3, strokeScale: 12, lift: 0.25 });
const straw = makeInkMaterial({ base: '#d9ccb0', accent: 0.35, stroke: 0.6, strokeScale: 9, lift: 0.15 });
const paper = makeInkMaterial({ base: '#f4eedf', stroke: 0, lift: 0.5, side: THREE.DoubleSide });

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

/**
 * 仙宗弟子：淡青白道袍、天青腰帶。各自做著自己的事（練劍、掃地、對弈、打坐、讀經、煉丹），
 * 靠近會轉頭看你，按 E 交談。
 */
export class Disciple implements Interactable, Updatable {
  readonly group = new THREE.Group();
  pos: THREE.Vector3;
  radius = 3.0;
  prompt = 'E　交談';
  enabled = true;
  private hips: THREE.Group;
  private torso: THREE.Group;
  private head: THREE.Group;
  private arms: { sh: THREE.Group; el: THREE.Group }[] = [];
  private legs: { hip: THREE.Group; knee: THREE.Group }[] = [];
  private prop = new THREE.Group();
  private t = Math.random() * 10;
  private baseYaw: number;
  private sitting: boolean;

  constructor(scene: THREE.Scene, x: number, y: number, z: number, yaw: number, readonly id: string,
    private name: string, private lines: string[], private act: Activity, scale = 1) {
    this.sitting = act === 'go' || act === 'meditate';
    const body = pivot(this.group, 0, 0);
    body.scale.setScalar(scale);
    this.hips = pivot(body, 0, this.sitting ? (act === 'meditate' ? 0.22 : 0.48) : 0.93);
    for (const s of [-1, 1]) {
      const hip = pivot(this.hips, s * 0.09, 0);
      hip.add(limb(0.45, 0.064, inner));
      const knee = pivot(hip, 0, -0.45);
      knee.add(limb(0.42, 0.054, inner));
      const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.11, 3, 6), dark);
      boot.rotation.x = Math.PI / 2 - 0.12;
      boot.position.set(0, -0.41, 0.045);
      boot.scale.set(1, 1, 0.72);
      knee.add(boot);
      this.legs.push({ hip, knee });
    }
    const prof = [new THREE.Vector2(0.15, 0), new THREE.Vector2(0.19, -0.14), new THREE.Vector2(0.26, -0.42), new THREE.Vector2(0.31, -0.64)];
    const skirt = new THREE.Mesh(new THREE.LatheGeometry(this.sitting ? prof.slice(0, 3) : prof, 14), robeSide);
    this.hips.add(skirt);
    this.torso = pivot(this.hips, 0, 0.02);
    const tprof = [new THREE.Vector2(0.15, 0), new THREE.Vector2(0.16, 0.12), new THREE.Vector2(0.17, 0.3), new THREE.Vector2(0.17, 0.41),
      new THREE.Vector2(0.11, 0.5), new THREE.Vector2(0.045, 0.54)];
    const chest = new THREE.Mesh(new THREE.LatheGeometry(tprof, 14), robe);
    chest.scale.z = 0.8;
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.08, 14), sash);
    belt.position.y = 0.03;
    belt.scale.z = 0.82;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.015, 5, 12), inner);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.52;
    this.torso.add(chest, belt, collar);
    // 頭：臉、眉眼、髮髻與道冠
    this.head = pivot(this.torso, 0, 0.56);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), skin);
    face.position.y = 0.11;
    face.scale.set(0.9, 1.04, 0.94);
    this.head.add(face);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), hair);
      eye.position.set(s * 0.042, 0.1, 0.095);
      eye.scale.set(1.3, 0.72, 0.42);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.012), hair);
      brow.position.set(s * 0.045, 0.137, 0.094);
      brow.rotation.z = s * 0.2;
      this.head.add(eye, brow);
    }
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.124, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), hair);
    cap.position.set(0, 0.12, -0.012);
    cap.rotation.x = -0.25;
    const bun = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.08, 10), dark);
    bun.position.set(0, 0.25, -0.02);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 4), makeInkMaterial({ base: '#cfe3df', accent: 0.6, stroke: 0, lift: 0.4 }));
    pin.rotation.z = Math.PI / 2;
    pin.position.set(0, 0.255, -0.02);
    this.head.add(cap, bun, pin);
    // 手臂與大袖
    for (const s of [-1, 1]) {
      const sh = pivot(this.torso, s * 0.19, 0.46);
      sh.add(limb(0.27, 0.048, robe));
      const el = pivot(sh, 0, -0.27);
      el.add(limb(0.23, 0.038, robe));
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), skin);
      hand.position.set(0, -0.26, 0.008);
      hand.scale.set(0.82, 1.15, 0.7);
      el.add(hand);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.14, 0.31, 12, 1, true).translate(0, -0.155, 0), robeSide);
      el.add(sleeve);
      this.arms.push({ sh, el });
    }
    // 手上的東西
    const [R] = this.arms;
    if (act === 'sword') {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.72, 0.012), wood);
      blade.position.y = 0.42;
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.035), dark);
      guard.position.y = 0.06;
      this.prop.add(blade, guard);
      this.prop.position.set(0, -0.26, 0.02);
      this.prop.rotation.set(Math.PI / 2, 0, 0);
      R.el.add(this.prop);
    } else if (act === 'sweep') {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.5, 5), wood);
      stick.position.y = -0.35;
      const brush = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 8), straw);
      brush.position.y = -1.15;
      brush.scale.z = 0.35;
      this.prop.add(stick, brush);
      R.el.add(this.prop);
      this.prop.position.set(0, -0.25, 0.05);
    } else if (act === 'read') {
      const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 8), paper);
      scroll.rotation.z = Math.PI / 2;
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3), paper);
      sheet.position.set(0, -0.16, 0.02);
      sheet.rotation.x = -0.4;
      this.prop.add(scroll, sheet);
      this.prop.position.set(0, 0.76, 0.32);
      this.torso.add(this.prop);
    } else if (act === 'alchemy') {
      const fan = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12, 0, Math.PI), paper);
      fan.position.y = -0.38;
      fan.rotation.z = -Math.PI / 2;
      this.prop.add(fan);
      this.prop.position.set(0, -0.2, 0.04);
      R.el.add(this.prop);
    }
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    this.baseYaw = yaw;
    scene.add(this.group);
    this.pos = this.group.position;
    addCyl(x, z, 0.4, y, y + 1.6);
    gameWorld.interactables.push(this);
    gameWorld.updatables.push(this);
  }

  onInteract() {
    services.dialogue(this.name, this.lines, () => services.stat('talk', this.id));
  }

  update(dt: number) {
    const p = services.playerPos;
    const d = p.distanceTo(this.pos);
    if (d > 70) return; // 太遠就不動了
    this.t += dt;
    const t = this.t;
    const near = d < 3.6;
    const [R, L] = this.arms;
    // 預設姿勢
    for (const a of this.arms) { a.sh.rotation.set(0.05, 0, 0); a.el.rotation.set(-0.2, 0, 0); }
    this.torso.rotation.set(0, 0, 0);
    this.head.rotation.x = 0;
    this.legs.forEach((l) => { l.hip.rotation.set(0, 0, 0); l.knee.rotation.x = 0; });
    if (this.sitting) {
      if (this.act === 'meditate') {
        // 盤腿打坐：兩腿往前盤、雙手放在膝上，呼吸微微起伏
        this.legs.forEach((l, i) => { l.hip.rotation.set(-1.45, 0, (i ? -1 : 1) * 0.55); l.knee.rotation.x = 2.5; });
        for (const [i, a] of this.arms.entries()) { a.sh.rotation.set(-0.35, 0, (i ? -1 : 1) * 0.25); a.el.rotation.set(-1.2, 0, 0); }
        this.torso.position.y = 0.02 + Math.sin(t * 1.1) * 0.008;
        this.head.rotation.x = near ? 0 : 0.15;
      } else {
        // 坐在石凳上下棋：偶爾伸手落子，大部分時間撐著下巴想
        this.legs.forEach((l) => { l.hip.rotation.x = -1.5; l.knee.rotation.x = 1.5; });
        const ph = (t * 0.22) % 1;
        const reach = ph > 0.8 ? Math.sin(((ph - 0.8) / 0.2) * Math.PI) : 0;
        R.sh.rotation.set(-0.9 - reach * 0.5, 0, 0.1);
        R.el.rotation.x = -0.9 + reach * 0.6;
        L.sh.rotation.set(-0.9, 0, -0.2);
        L.el.rotation.x = -2.0;
        this.torso.rotation.x = 0.18;
        this.head.rotation.x = near ? 0 : 0.3;
      }
    } else if (this.act === 'sword' && !near) {
      // 練劍：左右劈、上撩，一步一招
      const ph = (t * 0.9) % 3;
      const k = ph % 1;
      const e = THREE.MathUtils.smoothstep(k, 0.1, 0.45);
      if (ph < 1) { R.sh.rotation.set(-1.45, 0, THREE.MathUtils.lerp(-1.4, 0.7, e)); this.torso.rotation.y = THREE.MathUtils.lerp(-0.5, 0.5, e); }
      else if (ph < 2) { R.sh.rotation.set(-1.35, 0, THREE.MathUtils.lerp(0.8, -1.3, e)); this.torso.rotation.y = THREE.MathUtils.lerp(0.5, -0.5, e); }
      else { R.sh.rotation.set(THREE.MathUtils.lerp(-2.8, -0.5, e), 0, -0.2); }
      R.el.rotation.x = -0.25;
      L.sh.rotation.set(-0.6, 0, 0.9);
      L.el.rotation.x = -1.3;
      this.legs[0].hip.rotation.x = -0.35;
      this.legs[1].hip.rotation.x = 0.3;
      this.legs[0].knee.rotation.x = 0.35;
    } else if (this.act === 'sweep' && !near) {
      // 掃地：兩手握著掃帚左右掃
      const sw = Math.sin(t * 2.4);
      R.sh.rotation.set(-0.5, 0, 0.35 + sw * 0.3);
      R.el.rotation.x = -0.5;
      L.sh.rotation.set(-0.7, 0, -0.1 + sw * 0.3);
      L.el.rotation.x = -0.9;
      this.prop.rotation.set(0.35, 0, sw * 0.35);
      this.torso.rotation.set(0.25, sw * 0.2, 0);
      this.head.rotation.x = 0.2;
    } else if (this.act === 'read') {
      // 捧著經卷讀：頭低低的，偶爾翻一下
      R.sh.rotation.set(-0.9, 0, 0.25);
      R.el.rotation.x = -1.2;
      L.sh.rotation.set(-0.9, 0, -0.25);
      L.el.rotation.x = -1.2;
      this.head.rotation.x = near ? 0.05 : 0.35 + Math.sin(t * 0.4) * 0.05;
    } else if (this.act === 'alchemy' && !near) {
      // 對著丹爐搧火
      const f = Math.sin(t * 7);
      R.sh.rotation.set(-0.9, 0, 0.15);
      R.el.rotation.set(-0.7 + f * 0.35, 0, 0);
      this.prop.rotation.z = f * 0.3;
      L.sh.rotation.set(0.2, 0, -0.2);
      this.torso.rotation.x = 0.2;
      this.head.rotation.x = 0.25;
    }
    // 靠近時轉頭看玩家（停手）
    let want = 0;
    if (near) {
      const a = Math.atan2(p.x - this.pos.x, p.z - this.pos.z) - this.baseYaw;
      want = THREE.MathUtils.clamp(Math.atan2(Math.sin(a), Math.cos(a)), -1.1, 1.1);
    }
    this.head.rotation.y = THREE.MathUtils.damp(this.head.rotation.y, want, 5, dt);
  }
}
