import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { addBox, addCyl, groundAt, type BoxCollider } from '../world/colliders';
import { gameWorld, services, type AttackInfo, type Hittable, type Interactable, type Updatable } from './world';

const stoneMat = makeInkMaterial({ base: '#cfc9bb', stroke: 0.5, strokeScale: 1.5, lift: 0.15 });
const goldMat = makeInkMaterial({ base: PALETTE.gold, accent: 1, emissive: 0.35, stroke: 0 });
const azureMat = makeInkMaterial({ base: PALETTE.azure, accent: 1, emissive: 0.85, stroke: 0 });
const dimAzureMat = makeInkMaterial({ base: '#7fa9b0', accent: 0.6, stroke: 0, lift: 0.2 });
const bambooMat = makeInkMaterial({ base: '#8e9a7f', accent: 0.35, stroke: 0.35, strokeScale: 6, lift: 0.1 });
const woodMat = makeInkMaterial({ base: '#9a9282', stroke: 0.3, strokeScale: 2.5, lift: 0.12 });
const darkWoodMat = makeInkMaterial({ base: '#5e5850', stroke: 0.25, strokeScale: 3 });
const ropeMat = makeInkMaterial({ base: PALETTE.vermilion, accent: 1, stroke: 0 });

/** 參悟碑：按 E 參悟 → 境界突破、解鎖身法 */
export class Stele implements Interactable, Updatable {
  readonly group = new THREE.Group();
  pos: THREE.Vector3;
  radius = 3.4;
  prompt = 'E　參悟石碑';
  enabled = true;
  private glow: THREE.Mesh;
  private t = 0;

  constructor(scene: THREE.Scene, x: number, y: number, z: number, yaw: number,
    private lines: string[], private kind: 'lianqi' | 'dash' | 'zhuji') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.4, 1.0), stoneMat);
    base.position.y = 0.2;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.6, 0.32), stoneMat);
    slab.position.y = 1.7;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.3, 0.5), stoneMat);
    cap.position.y = 3.15;
    this.group.add(base, slab, cap);
    // 金色刻文（兩行直書）
    for (const cx of [-0.25, 0.25]) for (let i = 0; i < 6; i++) {
      const ch = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.04), goldMat);
      ch.position.set(cx, 2.6 - i * 0.32, 0.17);
      this.group.add(ch);
    }
    this.glow = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.04, 6, 32), azureMat);
    this.glow.rotation.x = Math.PI / 2;
    this.glow.position.y = 0.45;
    this.group.add(this.glow);
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    scene.add(this.group);
    this.pos = this.group.position;
    addBox(new THREE.Vector3(x, y + 1.6, z), new THREE.Vector3(1.6, 3.2, 0.6), -yaw).noGrab = true;
    gameWorld.interactables.push(this);
    gameWorld.updatables.push(this);
  }

  /** 讀檔時已參悟過 */
  markUsed() { this.enabled = false; this.glow.visible = false; }

  onInteract() {
    services.dialogue('石碑', this.lines, () => {
      if (!this.enabled) return;
      this.markUsed();
      services.breakthrough(this.kind);
    });
  }

  update(dt: number) {
    this.t += dt;
    this.glow.scale.setScalar(1 + Math.sin(this.t * 2) * 0.05);
  }
}

/** 可斬斷的老竹：倒下橫跨山澗成為竹橋 */
export class CuttableBamboo implements Hittable, Updatable {
  readonly pivot = new THREE.Group();
  hitPoint: THREE.Vector3;
  hitRadius = 0.6;
  private state: 'stand' | 'fall' | 'down' = 'stand';
  private t = 0;
  private finalPitch = Math.PI / 2;
  private segs: BoxCollider[] = [];
  private col: ReturnType<typeof addCyl>;

  constructor(scene: THREE.Scene, private x: number, private y: number, private z: number, private height: number, private fallYaw: number) {
    const stalk = new THREE.Group();
    const nodes = Math.round(height / 1.4);
    for (let i = 0; i < nodes; i++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 1.36, 8), bambooMat);
      seg.position.y = i * 1.4 + 0.7;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.035, 4, 10), darkWoodMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = i * 1.4 + 1.39;
      stalk.add(seg, ring);
    }
    // 竹葉：頂上幾撮
    for (let k = 0; k < 6; k++) {
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.1, 3), makeInkMaterial({ base: '#4f5a48', stroke: 0, side: THREE.DoubleSide }));
      leaf.position.set(Math.cos(k) * 0.5, height - 0.6 - (k % 3) * 0.7, Math.sin(k) * 0.5);
      leaf.rotation.set(1.2 + (k % 2) * 0.4, k, 0.3);
      stalk.add(leaf);
    }
    this.pivot.add(stalk);
    this.pivot.position.set(x, y, z);
    this.pivot.rotation.order = 'YXZ'; // 先繞 X 倒下、再轉向倒的方向
    this.pivot.rotation.y = fallYaw;
    scene.add(this.pivot);
    this.hitPoint = new THREE.Vector3(x, y + 1.2, z);
    this.col = addCyl(x, z, 0.3, y, y + height);
    gameWorld.hittables.push(this);
    gameWorld.updatables.push(this);
  }

  onHit(a: AttackInfo) {
    if (this.state !== 'stand') return { hit: false };
    this.state = 'fall';
    this.col.enabled = false;
    services.sfx('splinter', a.power);
    services.burst(this.hitPoint, 16, { color: '#6d7a62', speed: 4, size: 0.12 });
    services.hint('竹子倒下來了', 2);
    // 倒下後竹梢落在對岸地面：算出最後的傾角
    const tipX = this.x + Math.sin(this.fallYaw) * this.height, tipZ = this.z + Math.cos(this.fallYaw) * this.height;
    const tipY = groundAt(tipX, tipZ, this.y + 20, 0);
    this.finalPitch = Math.PI / 2 - Math.atan2(tipY - this.y, this.height);
    return { hit: true, solid: true };
  }

  update(dt: number) {
    if (this.state !== 'fall') return;
    this.t += dt;
    const k = Math.min(1, (this.t / 1.1) ** 2);
    this.pivot.rotation.x = k * this.finalPitch;
    if (k >= 1) {
      this.state = 'down';
      services.sfx('rumble');
      services.shake(0.3);
      // 竹橋碰撞：沿竹身切成小段，寬 0.9
      const n = Math.ceil(this.height / 1.0);
      const dirX = Math.sin(this.fallYaw), dirZ = Math.cos(this.fallYaw);
      const rise = Math.cos(this.finalPitch); // 每單位竹長的上升量
      const run = Math.sin(this.finalPitch);
      for (let i = 0; i < n; i++) {
        const s = (i + 0.5) * (this.height / n);
        const cx = this.x + dirX * s * run, cz = this.z + dirZ * s * run;
        const top = this.y + s * rise + 0.24;
        const c = addBox(new THREE.Vector3(cx, top - 0.3, cz), new THREE.Vector3(0.9, 0.6, (this.height / n) * run + 0.1), -this.fallYaw);
        c.noGrab = true;
        this.segs.push(c);
      }
    }
  }
}

/** 靈燈：下劈命中彈得很高，空中斬也能小彈；用過暗一下再亮 */
export class SpiritLantern implements Hittable, Updatable {
  readonly group = new THREE.Group();
  hitPoint: THREE.Vector3;
  hitRadius = 0.65;
  private body: THREE.Mesh;
  private cool = 0;
  private t = Math.random() * 6;
  private baseY: number;

  constructor(scene: THREE.Scene, x: number, y: number, z: number) {
    this.body = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), azureMat);
    this.body.scale.set(0.9, 1.25, 0.9);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.25, 6), darkWoodMat);
    cap.position.y = 0.6;
    const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 4), ropeMat);
    tassel.position.y = -0.75;
    this.group.add(this.body, cap, tassel);
    this.group.position.set(x, y, z);
    scene.add(this.group);
    this.baseY = y;
    this.hitPoint = this.group.position;
    gameWorld.hittables.push(this);
    gameWorld.updatables.push(this);
  }

  onHit(a: AttackInfo) {
    if (this.cool > 0) return { hit: false };
    if (a.kind !== 'plunge' && a.kind !== 'air') return { hit: false };
    this.cool = 1.3;
    this.body.material = dimAzureMat;
    services.sfx('chime', a.kind === 'plunge' ? 1 : 0.6);
    services.burst(this.group.position, 18, { color: PALETTE.azure, speed: 5, size: 0.1, grav: 2, life: 0.6 });
    return { hit: true, bounce: a.kind === 'plunge' ? 12.5 : 8 };
  }

  update(dt: number) {
    this.t += dt;
    this.group.position.y = this.baseY + Math.sin(this.t * 1.7) * 0.18;
    this.group.rotation.y += dt * 0.8;
    if (this.cool > 0) {
      this.cool -= dt;
      if (this.cool <= 0) this.body.material = azureMat;
    }
  }
}

/** 靈氣光點：碰到回復靈力與空中身法，數秒後重現 */
export class SpiritOrb implements Updatable {
  readonly mesh: THREE.Mesh;
  private off = 0;
  private t = Math.random() * 6;
  constructor(scene: THREE.Scene, private x: number, private y: number, private z: number) {
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), azureMat);
    this.mesh.position.set(x, y, z);
    scene.add(this.mesh);
    gameWorld.updatables.push(this);
  }
  update(dt: number) {
    this.t += dt;
    if (this.off > 0) {
      this.off -= dt;
      if (this.off <= 0) this.mesh.visible = true;
      return;
    }
    this.mesh.position.y = this.y + Math.sin(this.t * 2.2) * 0.15;
    const p = services.playerPos;
    if (Math.hypot(p.x - this.x, p.z - this.z) < 1.1 && p.y + 1.0 > this.y - 1.0 && p.y < this.y + 0.8) {
      this.mesh.visible = false;
      this.off = 5;
      services.addEnergy(40);
      services.refreshAir();
      services.sfx('chime', 0.4);
      services.burst(this.mesh.position, 10, { color: PALETTE.azure, speed: 2, size: 0.08, grav: -1, life: 0.5 });
    }
  }
}

/** 會崩的木板：踩上去 0.55 秒後掉落，4 秒後復原 */
export class CrumblingPlank implements Updatable {
  readonly mesh: THREE.Mesh;
  private col: BoxCollider;
  private t = -1;
  private fallen = 0;
  private home = new THREE.Vector3();
  constructor(scene: THREE.Scene, x: number, top: number, z: number, w: number, d: number, yaw: number) {
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), woodMat);
    this.mesh.position.set(x, top - 0.11, z);
    this.mesh.rotation.y = -yaw;
    this.home.copy(this.mesh.position);
    scene.add(this.mesh);
    this.col = addBox(new THREE.Vector3(x, top - 0.25, z), new THREE.Vector3(w, 0.5, d), yaw);
    this.col.noGrab = true;
    gameWorld.updatables.push(this);
  }
  update(dt: number) {
    if (this.fallen > 0) {
      this.fallen -= dt;
      this.mesh.position.y -= dt * (8 + (4 - this.fallen) * 10);
      if (this.fallen <= 0) {
        this.mesh.position.copy(this.home);
        this.mesh.visible = true;
        this.col.enabled = true;
        this.t = -1;
      }
      return;
    }
    if (this.t < 0 && services.playerGround === this.col) {
      this.t = 0;
      services.sfx('creak');
    }
    if (this.t >= 0) {
      this.t += dt;
      this.mesh.position.x = this.home.x + Math.sin(this.t * 60) * 0.03;
      if (this.t > 0.55) {
        this.col.enabled = false;
        this.fallen = 4;
        services.burst(this.home, 8, { color: '#8a8272', speed: 2, size: 0.1 });
      }
    }
  }
}

/**
 * 吊索橋：橋板直立綁在近岸，斬斷繩索後倒下橫跨深谷。
 * openSide（本地 ±x，+1 = 橋往前看的左手邊）那一側的扶手繩早已斷了：沒有護欄，會被風吹下去。
 */
export class RopeDrawbridge implements Hittable, Updatable {
  readonly pivot = new THREE.Group();
  hitPoint: THREE.Vector3;
  hitRadius = 0.6;
  private rope: THREE.Mesh;
  private state: 'up' | 'fall' | 'down' = 'up';
  private t = 0;
  private segs: BoxCollider[] = [];
  onDown?: () => void;
  /** 朱繩被砍斷、橋開始倒下 */
  onFall?: () => void;

  constructor(scene: THREE.Scene, hinge: THREE.Vector3, private length: number, private yaw: number, width = 2.2, private openSide = 0) {
    // 橋板沿 pivot 的 +Z 方向；立起時繞 X 軸轉 -90°
    for (let i = 0; i < Math.round(length / 0.6); i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, 0.52), i % 6 === 2 ? darkWoodMat : woodMat);
      plank.position.set(0, -0.06, 0.3 + i * 0.6);
      this.pivot.add(plank);
    }
    for (const s of [-1, 1]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, length), darkWoodMat);
      beam.position.set(s * (width / 2 - 0.08), -0.16, length / 2);
      this.pivot.add(beam);
    }
    // 扶手：兩側立柱；完好那側拉著麻繩，斷掉那側只剩幾截垂下的繩頭
    const posts = Math.max(2, Math.round(length / 3.2));
    for (const s of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= posts; i++) {
        const z = 0.2 + (i / posts) * (length - 0.4);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 1.05, 5), darkWoodMat);
        post.position.set(s * (width / 2 - 0.06), 0.47, z);
        this.pivot.add(post);
        pts.push(new THREE.Vector3(s * (width / 2 - 0.06), 0.92, z));
      }
      for (let i = 0; i < posts; i++) {
        const a = pts[i], b = pts[i + 1];
        if (s === openSide) {
          // 斷繩：從柱頭垂下一截
          if (i % 2 === 0) this.pivot.add(ropeSeg(a, a.clone().add(new THREE.Vector3(s * 0.08, -0.55, 0.35))));
          continue;
        }
        const mid = a.clone().lerp(b, 0.5);
        mid.y -= 0.16;
        this.pivot.add(ropeSeg(a, mid), ropeSeg(mid, b));
      }
    }
    this.pivot.position.copy(hinge);
    this.pivot.rotation.set(-Math.PI / 2, yaw, 0, 'YXZ');
    scene.add(this.pivot);
    // 近岸木樁與朱繩（打這個結）
    const back = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const postPos = hinge.clone().addScaledVector(back, 1.6);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 2.4, 7), darkWoodMat);
    post.position.set(postPos.x, hinge.y + 1.2, postPos.z);
    scene.add(post);
    addCyl(postPos.x, postPos.z, 0.2, hinge.y, hinge.y + 2.4);
    const top = hinge.clone().setY(hinge.y + length);
    const from = new THREE.Vector3(postPos.x, hinge.y + 2.2, postPos.z);
    const ropeLen = from.distanceTo(top);
    this.rope = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, ropeLen, 5), ropeMat);
    this.rope.position.copy(from).lerp(top, 0.5);
    this.rope.lookAt(top);
    this.rope.rotateX(Math.PI / 2);
    scene.add(this.rope);
    const knot = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.05, 5, 10), ropeMat);
    knot.position.copy(from);
    scene.add(knot);
    this.knot = knot;
    this.hitPoint = from.clone().setY(hinge.y + 1.3);
    gameWorld.hittables.push(this);
    gameWorld.updatables.push(this);
    this.hinge = hinge.clone();
    this.width = width;
  }
  private knot: THREE.Mesh;
  private hinge: THREE.Vector3;
  private width: number;

  onHit(a: AttackInfo) {
    if (this.state !== 'up') return { hit: false };
    this.state = 'fall';
    this.rope.visible = false;
    this.knot.visible = false;
    services.sfx('splinter', 0.6);
    services.burst(this.hitPoint, 12, { color: PALETTE.vermilion, speed: 3, size: 0.08 });
    this.onFall?.();
    void a;
    return { hit: true };
  }

  update(dt: number) {
    if (this.state !== 'fall') return;
    this.t += dt;
    const k = Math.min(1, (this.t / 1.4) ** 2.2);
    this.pivot.rotation.x = -Math.PI / 2 * (1 - k);
    if (k >= 1) {
      this.state = 'down';
      services.sfx('crack', 1);
      services.shake(0.6);
      const dx = Math.sin(this.yaw), dz = Math.cos(this.yaw);
      services.burst(this.hinge.clone().addScaledVector(new THREE.Vector3(dx, 0, dz), this.length), 30, { speed: 5, size: 0.2 });
      const n = Math.ceil(this.length / 1.5);
      for (let i = 0; i < n; i++) {
        const s = (i + 0.5) * (this.length / n);
        const c = addBox(new THREE.Vector3(this.hinge.x + dx * s, this.hinge.y - 0.25, this.hinge.z + dz * s),
          new THREE.Vector3(this.width, 0.5, this.length / n + 0.1), -this.yaw);
        c.noGrab = true;
        this.segs.push(c);
        // 護欄：只有繩子還在的那一側
        for (const sd of [-1, 1]) {
          if (sd === this.openSide) continue;
          const ox = Math.cos(this.yaw) * sd * (this.width / 2 + 0.12), oz = -Math.sin(this.yaw) * sd * (this.width / 2 + 0.12);
          addBox(new THREE.Vector3(this.hinge.x + dx * s + ox, this.hinge.y + 0.5, this.hinge.z + dz * s + oz),
            new THREE.Vector3(0.2, 1.8, this.length / n + 0.1), -this.yaw).noGrab = true;
        }
      }
      this.onDown?.();
    }
  }
}

const hempMat = makeInkMaterial({ base: '#8a8170', stroke: 0, lift: 0.1 });
/** 一段麻繩（兩點之間的細圓柱） */
function ropeSeg(a: THREE.Vector3, b: THREE.Vector3): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, a.distanceTo(b), 4), hempMat);
  m.position.copy(a).lerp(b, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}

/** 藥簍與字條：第二章結尾 */
export class HerbBasket implements Interactable {
  readonly group = new THREE.Group();
  pos: THREE.Vector3;
  radius = 2.8;
  prompt = 'E　查看藥簍';
  enabled = true;
  constructor(scene: THREE.Scene, x: number, y: number, z: number, private lines: string[], private onRead: () => void) {
    const bsk = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.3, 0.7, 10, 1, true), makeInkMaterial({ base: '#a0957f', stroke: 0.6, strokeScale: 10, lift: 0.1, side: THREE.DoubleSide }));
    bsk.position.y = 0.35;
    const herbs = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 0), makeInkMaterial({ base: '#6f8a5a', accent: 0.6, stroke: 0.2 }));
    herbs.position.y = 0.7;
    herbs.scale.set(1, 0.6, 1);
    const note = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.02, 0.5), makeInkMaterial({ base: '#f7f2e6', stroke: 0, lift: 0.4 }));
    note.position.set(0.55, 0.02, 0.2);
    note.rotation.y = 0.4;
    const seal = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.08), ropeMat);
    seal.position.set(0.6, 0.04, 0.35);
    this.group.add(bsk, herbs, note, seal);
    this.group.position.set(x, y, z);
    scene.add(this.group);
    this.pos = this.group.position;
    addCyl(x, z, 0.45, y, y + 0.8);
    gameWorld.interactables.push(this);
  }
  onInteract() {
    services.dialogue('藥簍裡的字條', this.lines, () => {
      if (!this.enabled) return;
      this.enabled = false;
      this.onRead();
    });
  }
}

/** 劍冢中央的靈劍：拔劍即劍靈認主 */
export class SwordShrine implements Interactable, Updatable {
  readonly group = new THREE.Group();
  pos: THREE.Vector3;
  radius = 3.8;
  prompt = 'E　拔劍';
  enabled = true;
  private sword = new THREE.Group();
  private t = 0;
  private taken = false;
  /** 讀檔時靈劍已經拔走了 */
  markTaken() {
    this.taken = true;
    this.enabled = false;
    this.sword.visible = false;
  }

  constructor(scene: THREE.Scene, x: number, y: number, z: number, private onTake: () => void) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 0), stoneMat);
    rock.scale.set(1.2, 0.7, 1.0);
    rock.position.y = 0.6;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.6, 0.02), azureMat);
    blade.position.y = 0.6;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.08), goldMat);
    guard.position.y = 1.45;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.34, 6), darkWoodMat);
    grip.position.y = 1.65;
    this.sword.add(blade, guard, grip);
    this.sword.position.y = 0.9;
    this.sword.rotation.z = 0.08;
    this.group.add(rock, this.sword);
    this.group.position.set(x, y, z);
    scene.add(this.group);
    this.pos = this.group.position;
    addCyl(x, z, 1.4, y, y + 1.2);
    gameWorld.interactables.push(this);
    gameWorld.updatables.push(this);
  }
  onInteract() {
    if (this.taken) return;
    this.taken = true;
    this.enabled = false;
    this.onTake();
  }
  update(dt: number) {
    this.t += dt;
    if (!this.taken) {
      if (Math.random() < dt * 6) {
        const p = this.group.position.clone();
        p.x += (Math.random() - 0.5) * 1.5;
        p.z += (Math.random() - 0.5) * 1.5;
        p.y += 1 + Math.random();
        services.burst(p, 1, { color: PALETTE.azure, speed: 0.4, size: 0.07, grav: -0.8, life: 1.2 });
      }
    } else if (this.sword.visible) {
      // 拔出後飛起旋轉、化作光點
      this.sword.position.y += dt * 4;
      this.sword.rotation.y += dt * 12;
      if (this.sword.position.y > 4) this.sword.visible = false;
    }
  }
}
