import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { addBox, addCyl, removeCollider, type CylCollider } from '../world/colliders';
import { gameWorld, services, type AttackInfo, type Hittable, type Updatable } from './world';
import { makeRockGeometry, rockMat } from '../world/rock';

const woodMat = makeInkMaterial({ base: '#a39a8a', stroke: 0.35, strokeScale: 3, lift: 0.15 });
const darkWoodMat = makeInkMaterial({ base: '#6b655b', stroke: 0.3, strokeScale: 3 });
const bronzeMat = makeInkMaterial({ base: PALETTE.gold, accent: 1, stroke: 0.15, strokeScale: 6 });
const stoneMat = makeInkMaterial({ base: '#d6d0c2', stroke: 0.25, strokeScale: 0.8, lift: 0.18 });
const crackMat = makeInkMaterial({ base: PALETTE.gold, accent: 1, emissive: 0.6, stroke: 0 });
const unlitMat = makeInkMaterial({ base: '#4a463f', stroke: 0 });
const litMat = makeInkMaterial({ base: '#ffb36b', accent: 1, emissive: 0.95, stroke: 0 });
const roofMat = makeInkMaterial({ base: '#4a4640', stroke: 0.3, strokeScale: 3 });

/** 木人樁：練習用，被打會晃 */
export class Dummy implements Hittable, Updatable {
  readonly group = new THREE.Group();
  hitPoint: THREE.Vector3;
  hitRadius = 0.55;
  hits = 0;
  private sway = 0;
  private swayV = 0;
  private axis = new THREE.Vector3(1, 0, 0);

  constructor(scene: THREE.Scene, x: number, y: number, z: number, private onFirstHits?: (n: number) => void) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 1.7, 8), woodMat);
    post.position.y = 0.85;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), woodMat);
    head.position.y = 1.85;
    this.group.add(post, head);
    for (const [h, rot] of [[1.35, 0.4], [1.1, -0.5], [0.7, 0.9]] as const) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 5), darkWoodMat);
      arm.rotation.set(Math.PI / 2, 0, rot);
      arm.position.y = h;
      this.group.add(arm);
    }
    this.group.position.set(x, y, z);
    scene.add(this.group);
    addCyl(x, z, 0.3, y, y + 1.9);
    this.hitPoint = new THREE.Vector3(x, y + 1.15, z);
    gameWorld.hittables.push(this);
    gameWorld.updatables.push(this);
  }

  onHit(a: AttackInfo) {
    this.hits++;
    services.stat('dummy');
    this.axis.set(a.dir.z, 0, -a.dir.x).normalize();
    this.swayV += a.kind === 'heavy' ? 7 : 4;
    services.burst(a.point, a.kind === 'heavy' ? 26 : 12, { speed: 5, size: 0.14 });
    services.sfx('wood', a.power);
    this.onFirstHits?.(this.hits);
    return { hit: true };
  }

  update(dt: number) {
    this.swayV += -this.sway * 60 * dt - this.swayV * 5 * dt;
    this.sway += this.swayV * dt;
    this.group.quaternion.setFromAxisAngle(this.axis, this.sway * 0.25);
  }
}

/** 升起的石柱（銅鐘觸發） */
export class RisingPillar implements Updatable {
  readonly mesh: THREE.Mesh;
  private col: CylCollider;
  private t = 0;
  private active = false;
  private hiddenTop: number;
  private done = false;

  constructor(scene: THREE.Scene, private x: number, private z: number, r: number, private top: number, private bottom: number, private delay: number) {
    this.hiddenTop = bottom + 0.5;
    const h = top - bottom;
    const geo = makeRockGeometry(r, h, 7, Math.floor(x * 13 + z * 7));
    this.mesh = new THREE.Mesh(geo, rockMat);
    this.mesh.position.set(x, this.hiddenTop - h / 2, z);
    scene.add(this.mesh);
    this.col = addCyl(x, z, r, bottom, this.hiddenTop);
    gameWorld.updatables.push(this);
  }

  raise() { this.active = true; }

  update(dt: number) {
    if (!this.active || this.done) return;
    this.t += dt;
    const k = THREE.MathUtils.smoothstep(this.t - this.delay, 0, 1.4);
    if (this.t > this.delay && this.t - dt <= this.delay) {
      services.sfx('rumble');
      services.shake(0.25);
    }
    const curTop = THREE.MathUtils.lerp(this.hiddenTop, this.top, k);
    const h = this.top - this.bottom;
    this.mesh.position.y = curTop - h / 2;
    this.col.top = curTop;
    if (k > 0 && k < 1 && Math.random() < 0.5) {
      services.burst(new THREE.Vector3(this.x, this.bottom + 1, this.z), 2, { speed: 3, size: 0.25, grav: 2 });
    }
    if (k >= 1) this.done = true;
  }
}

/** 銅鐘：任何招式擊中都會響，第一次觸發連動 */
export class Bell implements Hittable, Updatable {
  readonly group = new THREE.Group();
  hitPoint: THREE.Vector3;
  hitRadius = 1.0;
  private bell: THREE.Group;
  private ang = 0;
  private angV = 0;
  private rung = false;

  constructor(scene: THREE.Scene, x: number, y: number, z: number, yaw: number, private onRing: () => void) {
    for (const s of [-1.1, 1.1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.2, 0.22), darkWoodMat);
      post.position.set(s, 1.6, 0);
      this.group.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.22, 0.26), darkWoodMat);
    beam.position.y = 3.15;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.0, 0.6, 4, 1), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.z = 0.5;
    roof.position.y = 3.55;
    this.group.add(beam, roof);
    this.bell = new THREE.Group();
    this.bell.position.y = 3.0;
    const prof = [new THREE.Vector2(0.05, 0), new THREE.Vector2(0.38, -0.12), new THREE.Vector2(0.42, -0.8),
      new THREE.Vector2(0.55, -1.25), new THREE.Vector2(0.5, -1.3)];
    const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 16), bronzeMat);
    (body.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.03, 6, 16), bronzeMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = -0.7;
    this.bell.add(body, band);
    this.group.add(this.bell);
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    scene.add(this.group);
    for (const s of [-1.1, 1.1]) addCyl(x + Math.cos(yaw) * s, z - Math.sin(yaw) * s, 0.18, y, y + 3.3);
    this.hitPoint = new THREE.Vector3(x, y + 2.0, z);
    gameWorld.hittables.push(this);
    gameWorld.updatables.push(this);
  }

  onHit(a: AttackInfo) {
    this.angV += (a.kind === 'heavy' ? 2.2 : 1.3) * Math.sign(a.dir.x + a.dir.z || 1);
    services.sfx('bell', a.power);
    services.burst(this.hitPoint, 18, { color: PALETTE.gold, speed: 6, size: 0.1, grav: 3, life: 0.5 });
    services.shake(0.15);
    if (!this.rung) {
      this.rung = true;
      this.onRing();
    }
    return { hit: true, solid: true };
  }

  update(dt: number) {
    this.angV += -this.ang * 9 * dt - this.angV * 0.9 * dt;
    this.ang += this.angV * dt;
    this.bell.rotation.x = this.ang * 0.35;
  }
}

/** 裂岩：輕擊打不動，重擊擊碎 */
export class CrackedRock implements Hittable, Updatable {
  readonly group = new THREE.Group();
  hitPoint: THREE.Vector3;
  hitRadius: number;
  private col;
  private broken = false;
  private chunks: { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3 }[] = [];
  private hinted = false;

  constructor(private scene: THREE.Scene, x: number, y: number, z: number, w: number, h: number, d: number, yaw: number) {
    const rock = new THREE.Mesh(makeRockGeometry(Math.max(w, d) * 0.55, h, 8, 77), rockMat);
    rock.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
    rock.position.y = h / 2;
    this.group.add(rock);
    // 金色裂紋：有顏色＝可互動
    for (let i = 0; i < 5; i++) {
      const crack = new THREE.Mesh(new THREE.BoxGeometry(0.06, h * (0.35 + Math.random() * 0.3), 0.06), crackMat);
      crack.position.set((Math.random() - 0.5) * w * 0.6, h * (0.3 + Math.random() * 0.4), d * 0.5);
      crack.rotation.z = (Math.random() - 0.5) * 1.2;
      this.group.add(crack);
    }
    this.group.position.set(x, y, z);
    this.group.rotation.y = -yaw;
    scene.add(this.group);
    this.col = addBox(new THREE.Vector3(x, y + h / 2, z), new THREE.Vector3(w, h, d), yaw);
    this.col.noGrab = true;
    this.hitPoint = new THREE.Vector3(x, y + 1.0, z);
    this.hitRadius = Math.max(w, d) * 0.5;
    gameWorld.hittables.push(this);
    gameWorld.updatables.push(this);
  }

  onHit(a: AttackInfo) {
    if (this.broken) return { hit: false };
    if (a.kind !== 'heavy') {
      services.sfx('clang', a.power);
      services.burst(a.point, 8, { color: PALETTE.gold, speed: 4, size: 0.08, life: 0.35 });
      if (!this.hinted) { this.hinted = true; services.hint('岩石太硬了：按住右鍵蓄力，放開重擊', 5); }
      return { hit: true, solid: true };
    }
    this.broken = true;
    removeCollider(this.col);
    services.sfx('crack', 1);
    services.shake(0.5);
    services.burst(this.hitPoint, 60, { speed: 9, size: 0.3, up: 3 });
    // 碎塊飛散
    const base = this.group.children[0] as THREE.Mesh;
    this.group.remove(...this.group.children);
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(makeRockGeometry(0.35 + Math.random() * 0.35, 0.6, 6, i * 5), base.material as THREE.Material);
      m.position.set((Math.random() - 0.5) * 1.5, 0.5 + Math.random() * 1.5, (Math.random() - 0.5) * 1.5);
      this.group.add(m);
      const v = new THREE.Vector3((Math.random() - 0.5) * 6, 3 + Math.random() * 5, (Math.random() - 0.5) * 6).addScaledVector(a.dir, 6);
      this.chunks.push({ m, v, w: new THREE.Vector3(Math.random() * 6, Math.random() * 6, 0) });
    }
    return { hit: true, solid: true };
  }

  update(dt: number) {
    if (!this.chunks.length) return;
    for (const c of this.chunks) {
      c.v.y -= 20 * dt;
      c.m.position.addScaledVector(c.v, dt);
      c.m.rotation.x += c.w.x * dt;
      c.m.rotation.y += c.w.y * dt;
      c.m.scale.multiplyScalar(Math.exp(-1.2 * dt));
    }
    if (this.chunks[0].m.scale.x < 0.05) {
      this.scene.remove(this.group);
      this.chunks.length = 0;
    }
  }
}

/** 拒馬木樁路障：輕擊打 4 下或蓄力重擊 1 下就打爆 */
export class WoodBarricade implements Hittable, Updatable {
  readonly group = new THREE.Group();
  hitPoint: THREE.Vector3;
  hitRadius: number;
  private hp = 4;
  private col;
  private broken = false;
  private shake = 0;
  private hinted = false;
  private pieces: { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3 }[] = [];

  constructor(private scene: THREE.Scene, x: number, y: number, z: number, width: number, yaw: number) {
    const ropeMat = makeInkMaterial({ base: PALETTE.vermilion, accent: 1, stroke: 0 });
    // 交叉的削尖木樁
    const n = Math.max(2, Math.round(width / 0.9));
    for (let i = 0; i < n; i++) {
      const px = -width / 2 + (i + 0.5) * (width / n);
      for (const lean of [0.45, -0.45]) {
        const stake = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.0, 6), woodMat);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.3, 6), darkWoodMat);
        tip.position.y = 1.15;
        stake.add(pole, tip);
        stake.position.set(px, 1.0, 0);
        stake.rotation.x = lean;
        this.group.add(stake);
      }
    }
    for (const h of [0.75, 1.35]) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, width + 0.2, 6), darkWoodMat);
      beam.rotation.z = Math.PI / 2;
      beam.position.y = h;
      this.group.add(beam);
      const rope = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 4, 8), ropeMat);
      rope.position.set(0, h, 0);
      rope.rotation.y = Math.PI / 2;
      this.group.add(rope);
    }
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    scene.add(this.group);
    this.col = addBox(new THREE.Vector3(x, y + 1.1, z), new THREE.Vector3(width + 0.4, 2.2, 1.0), -yaw);
    this.col.noGrab = true;
    this.hitPoint = new THREE.Vector3(x, y + 1.0, z);
    this.hitRadius = width * 0.5;
    gameWorld.hittables.push(this);
    gameWorld.updatables.push(this);
  }

  onHit(a: AttackInfo) {
    if (this.broken) return { hit: false };
    this.hp -= a.kind === 'heavy' ? 4 : 1;
    this.shake = 1;
    services.burst(a.point, 10, { color: '#8a8272', speed: 4, size: 0.1, life: 0.5 });
    if (this.hp > 0) {
      services.sfx('wood', a.power);
      if (!this.hinted) { this.hinted = true; services.hint('木樁很結實：再多打幾下，或按住右鍵蓄力重擊', 5); }
      return { hit: true, solid: true };
    }
    this.broken = true;
    removeCollider(this.col);
    services.sfx('splinter', 1);
    services.shake(0.4);
    services.burst(this.hitPoint, 40, { color: '#8a8272', speed: 8, size: 0.16, up: 2 });
    // 木樁四散
    for (const child of [...this.group.children]) {
      const m = child as THREE.Mesh;
      const v = new THREE.Vector3((Math.random() - 0.5) * 5, 3 + Math.random() * 4, (Math.random() - 0.5) * 5).addScaledVector(a.dir, 5);
      this.pieces.push({ m, v, w: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8) });
    }
    return { hit: true, solid: true };
  }

  update(dt: number) {
    if (!this.broken) {
      this.shake = Math.max(0, this.shake - dt * 5);
      this.group.rotation.z = Math.sin(performance.now() * 0.06) * this.shake * 0.05;
      return;
    }
    if (!this.pieces.length) return;
    for (const p of this.pieces) {
      p.v.y -= 20 * dt;
      p.m.position.addScaledVector(p.v, dt);
      p.m.rotation.x += p.w.x * dt;
      p.m.rotation.z += p.w.z * dt;
      p.m.scale.multiplyScalar(Math.exp(-0.9 * dt));
    }
    if (this.pieces[0].m.scale.x < 0.06) {
      this.scene.remove(this.group);
      this.pieces.length = 0;
    }
  }
}

/** 石燈：靠近即點亮，成為重生點 */
export class Lantern implements Updatable {
  readonly group = new THREE.Group();
  lit = false;
  private windowMesh: THREE.Mesh;

  constructor(scene: THREE.Scene, readonly id: string, x: number, y: number, z: number, readonly respawnYaw: number, lit = false) {
    const parts: [THREE.BufferGeometry, number][] = [
      [new THREE.BoxGeometry(0.9, 0.3, 0.9), 0.15],
      [new THREE.CylinderGeometry(0.18, 0.22, 1.0, 6), 0.8],
      [new THREE.BoxGeometry(0.8, 0.15, 0.8), 1.37],
    ];
    for (const [g, py] of parts) {
      const m = new THREE.Mesh(g, stoneMat);
      m.position.y = py;
      this.group.add(m);
    }
    this.windowMesh = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.55), unlitMat);
    this.windowMesh.position.y = 1.7;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.5, 4), roofMat);
    cap.rotation.y = Math.PI / 4;
    cap.position.y = 2.2;
    this.group.add(this.windowMesh, cap);
    this.group.position.set(x, y, z);
    scene.add(this.group);
    addCyl(x, z, 0.5, y, y + 2.4);
    gameWorld.updatables.push(this);
    if (lit) this.light(true);
  }

  get respawnPos(): THREE.Vector3 {
    const p = this.group.position;
    return new THREE.Vector3(p.x + Math.sin(this.respawnYaw) * 1.6, p.y, p.z + Math.cos(this.respawnYaw) * 1.6);
  }

  light(silent = false) {
    if (this.lit) return;
    this.lit = true;
    this.windowMesh.material = litMat;
    if (!silent) {
      const p = this.group.position.clone();
      p.y += 1.7;
      services.burst(p, 24, { color: '#ffb36b', speed: 3, size: 0.09, grav: -2, life: 1.0 });
      services.sfx('light');
      services.toast('石燈已點亮');
    }
    services.checkpoint(this.id, this.respawnPos, this.respawnYaw);
  }

  update() {
    if (!this.lit && services.playerPos.distanceTo(this.group.position) < 2.4) this.light();
  }
}

/** 觸發區（章節結束等） */
export class TriggerZone implements Updatable {
  private fired = false;
  constructor(private min: THREE.Vector3, private max: THREE.Vector3, private onEnter: () => void) {
    gameWorld.updatables.push(this);
  }
  update() {
    if (this.fired) return;
    const p = services.playerPos;
    if (p.x > this.min.x && p.x < this.max.x && p.y > this.min.y && p.y < this.max.y && p.z > this.min.z && p.z < this.max.z) {
      this.fired = true;
      this.onEnter();
    }
  }
}
