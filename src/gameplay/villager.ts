import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { addCyl } from '../world/colliders';
import { terrainHeight } from '../world/terrain';
import { gameWorld, services, type Interactable, type Updatable } from './world';

const skin = makeInkMaterial({ base: PALETTE.skin, accent: 0.7, stroke: 0, lift: 0.45 });
const hair = makeInkMaterial({ base: '#3a3833', stroke: 0.1 });
const greyHair = makeInkMaterial({ base: '#bdb8ae', stroke: 0.1, lift: 0.3 });
const straw = makeInkMaterial({ base: '#d9ccb0', accent: 0.35, stroke: 0.6, strokeScale: 9, lift: 0.15 });
const wood = makeInkMaterial({ base: '#8f8676', stroke: 0.3, strokeScale: 4, lift: 0.1 });
const iron = makeInkMaterial({ base: '#4b4843', stroke: 0 });

export interface VillagerOpts {
  name: string;
  robe: THREE.ColorRepresentation;
  hat: 'straw' | 'grey' | 'bun';
  tool: 'hoe' | 'axe' | 'none';
  sit?: boolean;
  scale?: number;
  lines: string[];
}

/** 山村村民：會做事（鋤地／劈柴／坐著），靠近會抬頭，按 E 交談 */
export class Villager implements Interactable, Updatable {
  readonly group = new THREE.Group();
  pos: THREE.Vector3;
  radius = 3.2;
  prompt = 'E　交談';
  enabled = true;
  private head = new THREE.Group();
  private arms = new THREE.Group();
  private t = Math.random() * 10;
  private baseYaw: number;

  constructor(scene: THREE.Scene, x: number, z: number, yaw: number, private o: VillagerOpts) {
    const robeMat = makeInkMaterial({ base: o.robe, stroke: 0.12, strokeScale: 4, lift: 0.3 });
    const s = o.scale ?? 1;
    const sit = !!o.sit;
    const hipY = sit ? 0.45 : 0.0;
    const bodyH = sit ? 0.75 : 1.25;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, sit ? 0.42 : 0.34, bodyH, 10), robeMat);
    body.position.y = hipY + bodyH / 2;
    this.group.add(body);
    if (sit) {
      const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.28, 0.42, 8), wood);
      stool.position.y = 0.21;
      this.group.add(stool);
    }
    const neckY = hipY + bodyH;
    this.head.position.y = neckY + 0.14;
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), skin);
    this.head.add(face);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 5, 4), hair);
      eye.position.set(sx * 0.05, 0.01, 0.138);
      this.head.add(eye);
    }
    if (o.hat === 'straw') {
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.26, 14), straw);
      hat.position.y = 0.16;
      this.head.add(hat);
    } else {
      const capMat = o.hat === 'grey' ? greyHair : hair;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.158, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), capMat);
      cap.position.set(0, 0.02, -0.02);
      cap.rotation.x = -0.3;
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), capMat);
      bun.position.set(0, 0.12, -0.1);
      this.head.add(cap, bun);
    }
    this.group.add(this.head);

    // 雙手合握工具，整組一起擺動
    this.arms.position.set(0, neckY - 0.12, 0.05);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.42, 3, 6), robeMat);
      arm.position.set(sx * 0.12, -0.05, 0.22);
      arm.rotation.x = Math.PI / 2.6;
      this.arms.add(arm);
    }
    if (o.tool !== 'none') {
      const len = o.tool === 'hoe' ? 1.5 : 0.85;
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, len, 5), wood);
      handle.rotation.x = Math.PI / 2;
      handle.position.set(0, -0.12, 0.35 + len / 2);
      const head = new THREE.Mesh(o.tool === 'hoe' ? new THREE.BoxGeometry(0.22, 0.32, 0.04) : new THREE.BoxGeometry(0.06, 0.24, 0.2), iron);
      head.position.set(0, o.tool === 'hoe' ? -0.26 : -0.16, 0.35 + len);
      this.arms.add(handle, head);
    }
    this.group.add(this.arms);
    const y = terrainHeight(x, z);
    this.group.position.set(x, y, z);
    this.group.scale.setScalar(s);
    this.baseYaw = yaw;
    this.group.rotation.y = yaw;
    scene.add(this.group);
    this.pos = this.group.position;
    addCyl(x, z, 0.45 * s, y, y + 1.6 * s);
    gameWorld.interactables.push(this);
    gameWorld.updatables.push(this);
  }

  onInteract() {
    services.dialogue(this.o.name, this.o.lines);
  }

  update(dt: number) {
    this.t += dt;
    const near = services.playerPos.distanceTo(this.pos) < 4.5;
    const o = this.o;
    // 工作動作：舉起 → 落下 → 停一下（靠近時停手）
    let swing = 0;
    if (!near && o.tool !== 'none') {
      const period = o.tool === 'hoe' ? 1.8 : 1.4;
      const ph = (this.t % period) / period;
      swing = ph < 0.45 ? THREE.MathUtils.smoothstep(ph, 0, 0.45) : ph < 0.6 ? 1 - THREE.MathUtils.smoothstep(ph, 0.45, 0.6) : 0;
    }
    this.arms.rotation.x = THREE.MathUtils.damp(this.arms.rotation.x, -swing * 1.5 + (o.tool === 'none' ? 0.4 : 0.25), 14, dt);
    this.head.rotation.x = THREE.MathUtils.damp(this.head.rotation.x, near ? -0.05 : 0.25 - swing * 0.2, 5, dt);
    // 轉頭看玩家
    let want = 0;
    if (near) {
      const dx = services.playerPos.x - this.pos.x, dz = services.playerPos.z - this.pos.z;
      const a = Math.atan2(dx, dz) - this.baseYaw;
      want = THREE.MathUtils.clamp(Math.atan2(Math.sin(a), Math.cos(a)), -1.0, 1.0);
    }
    this.head.rotation.y = THREE.MathUtils.damp(this.head.rotation.y, want, 5, dt);
    this.group.position.y = terrainHeight(this.pos.x, this.pos.z) + Math.sin(this.t * 1.6) * 0.008;
  }
}
