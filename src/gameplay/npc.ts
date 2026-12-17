import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { addCyl } from '../world/colliders';
import { gameWorld, services, type Interactable, type Updatable } from './world';

const robe = makeInkMaterial({ base: '#e9e3d4', stroke: 0.08, lift: 0.4 });
const hair = makeInkMaterial({ base: '#26241f', stroke: 0.15 });
const skin = makeInkMaterial({ base: PALETTE.skin, accent: 0.7, stroke: 0, lift: 0.5 });
const sash = makeInkMaterial({ base: '#3f7f86', accent: 0.8, stroke: 0, lift: 0.2 });
const basket = makeInkMaterial({ base: '#a0957f', stroke: 0.5, strokeScale: 10, lift: 0.1 });
const herb = makeInkMaterial({ base: '#6f8a5a', accent: 0.6, stroke: 0.2 });

/** 採藥童子：坐在松下打盹，可交談 */
export class ChildNPC implements Interactable, Updatable {
  readonly group = new THREE.Group();
  pos: THREE.Vector3;
  radius = 3.2;
  prompt = 'E　交談';
  enabled = true;
  private head: THREE.Group;
  private t = Math.random() * 10;
  private talked = false;

  constructor(scene: THREE.Scene, x: number, y: number, z: number, yaw: number,
    private lines: string[], private after?: () => void) {
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.75, 10), robe);
    body.position.y = 0.38;
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 10), sash);
    belt.position.y = 0.5;
    this.head = new THREE.Group();
    this.head.position.y = 0.82;
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), skin);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
    cap.position.set(0, 0.02, -0.02);
    cap.rotation.x = -0.3;
    this.head.add(face, cap);
    for (const s of [-1, 1]) {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), hair);
      bun.position.set(s * 0.12, 0.15, -0.02);
      this.head.add(bun);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 5, 4), hair);
      eye.position.set(s * 0.055, 0.0, 0.145);
      this.head.add(eye);
    }
    // 藥簍
    const bsk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.4, 8, 1, true), basket);
    (bsk.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
    bsk.position.set(0, 0.6, -0.3);
    const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), herb);
    leaves.position.set(0, 0.82, -0.3);
    leaves.scale.set(1, 0.6, 1);
    this.group.add(body, belt, this.head, bsk, leaves);
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    scene.add(this.group);
    this.pos = this.group.position;
    addCyl(x, z, 0.4, y, y + 1.1);
    gameWorld.interactables.push(this);
    gameWorld.updatables.push(this);
  }

  /** 換台詞（例如通關之後）；after 會在下一次說完時呼叫 */
  setLines(lines: string[], after?: () => void) {
    this.lines = lines;
    this.after = after;
    this.talked = false;
  }

  onInteract() {
    services.dialogue('採藥童子', this.lines, () => {
      if (!this.talked) {
        this.talked = true;
        this.after?.();
      }
    });
  }

  update(dt: number) {
    this.t += dt;
    // 打盹點頭；玩家靠近時抬頭
    const near = services.playerPos.distanceTo(this.pos) < 4;
    const nod = near ? 0 : Math.max(0, Math.sin(this.t * 0.9)) * 0.35;
    this.head.rotation.x = THREE.MathUtils.damp(this.head.rotation.x, nod, 4, dt);
    if (near) {
      const dx = services.playerPos.x - this.pos.x, dz = services.playerPos.z - this.pos.z;
      const want = Math.atan2(dx, dz) - this.group.rotation.y;
      this.head.rotation.y = THREE.MathUtils.damp(this.head.rotation.y, THREE.MathUtils.clamp(Math.atan2(Math.sin(want), Math.cos(want)), -0.9, 0.9), 5, dt);
    }
  }
}
