import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeInkMaterial } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { LAYER_FX } from '../render/postfx';
import { addCyl, type CylCollider } from '../world/colliders';
import { islandGeometry, islandMat } from '../world/islands';
import { mulberry32 } from '../util/noise';
import { gameWorld, services, type AttackInfo, type Hittable, type Updatable } from './world';

const goldMat = makeInkMaterial({ base: PALETTE.gold, accent: 1, emissive: 0.35, stroke: 0 });
const azureMat = makeInkMaterial({ base: PALETTE.azure, accent: 1, emissive: 0.85, stroke: 0 });
const dimAzureMat = makeInkMaterial({ base: '#8fb3b8', accent: 0.5, emissive: 0.1, stroke: 0, lift: 0.3 });
const paperMat = makeInkMaterial({ base: '#f6f1e4', stroke: 0, lift: 0.55, side: THREE.DoubleSide });
const sealMat = makeInkMaterial({ base: PALETTE.vermilion, accent: 1, stroke: 0, side: THREE.DoubleSide });

/** 角度差（-π..π） */
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

const lacquerMat = makeInkMaterial({ base: '#9e2c26', accent: 1, stroke: 0.14, strokeScale: 3, lift: 0.08 });
const skinMat = makeInkMaterial({ base: '#ece2cb', stroke: 0.05, strokeScale: 2, lift: 0.5, side: THREE.DoubleSide });
const skinLitMat = makeInkMaterial({ base: '#bfe6ea', accent: 0.8, emissive: 0.55, stroke: 0, lift: 0.4, side: THREE.DoubleSide });
const inkDotMat = makeInkMaterial({ base: '#2a2826', stroke: 0, side: THREE.DoubleSide });

/** 鼓身：中間鼓起的桶形（沿本地 z 軸，鼓面在 z = ±L/2） */
function drumBodyGeometry(r: number, L: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10 - 0.5;
    pts.push(new THREE.Vector2(r * (0.86 + 0.14 * Math.cos(t * Math.PI)), t * L));
  }
  const g = new THREE.LatheGeometry(pts, 28);
  g.rotateX(Math.PI / 2);
  return g;
}

/**
 * 靈鼓：浮在半空的朱漆堂鼓，鼓面朝著玩家。太遠了只有劍氣打得到；
 * 射中「咚」一聲，鼓身一震、鼓面泛起一圈天青色的波紋，之後鼓面一直亮著，觸發 onActivate（召出浮石等）。
 */
export class SpiritDrum implements Hittable, Updatable {
  readonly group = new THREE.Group();
  private face = new THREE.Group();
  private heads: THREE.Mesh[] = [];
  private wave: THREE.Mesh;
  private waveMat: THREE.MeshBasicMaterial;
  hitPoint: THREE.Vector3;
  hitRadius = 1.35;
  ranged = true;
  active = false;
  /** 整面鼓放大一點，遠遠也認得出來 */
  private readonly size = 1.3;
  private t = Math.random() * 6;
  private shake = 0;
  private waveT = -1;
  private baseY: number;

  constructor(scene: THREE.Scene, x: number, y: number, z: number, private onActivate: (instant: boolean) => void) {
    const R = 0.74, L = 1.0;
    this.face.add(new THREE.Mesh(drumBodyGeometry(R, L), lacquerMat));
    // 兩面鼓皮，中間一個墨點
    for (const s of [-1, 1]) {
      const head = new THREE.Mesh(new THREE.CircleGeometry(R * 0.86, 28), skinMat);
      head.position.z = s * (L / 2 + 0.005);
      if (s < 0) head.rotation.y = Math.PI;
      this.face.add(head);
      this.heads.push(head);
      const dot = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.17, 20), inkDotMat);
      dot.position.z = s * (L / 2 + 0.012);
      if (s < 0) dot.rotation.y = Math.PI;
      this.face.add(dot);
    }
    // 鼓釘兩圈、鼓腰兩道金箍、頂上兩個吊環：合併成一個網格
    const gold: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        gold.push(new THREE.SphereGeometry(0.035, 6, 4).translate(Math.cos(a) * R * 0.88, Math.sin(a) * R * 0.88, s * (L / 2 - 0.04)));
      }
      gold.push(new THREE.TorusGeometry(R * 0.97, 0.028, 5, 32).translate(0, 0, s * 0.24));
      gold.push(new THREE.TorusGeometry(0.1, 0.022, 5, 12).rotateY(Math.PI / 2).translate(0, R * 0.97, s * 0.3));
    }
    this.face.add(new THREE.Mesh(mergeGeometries(gold.map((g) => g.toNonIndexed()))!, goldMat));
    // 鼓身底下兩條朱紅流蘇
    const red: THREE.BufferGeometry[] = [];
    for (const sz of [-0.28, 0.28]) red.push(new THREE.CylinderGeometry(0.016, 0.016, 0.8, 4).translate(0, -R - 0.42, sz));
    this.face.add(new THREE.Mesh(mergeGeometries(red.map((g) => g.toNonIndexed()))!, sealMat));
    // 擊中時鼓面泛起的波紋
    this.waveMat = new THREE.MeshBasicMaterial({ color: PALETTE.azure, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    this.wave = new THREE.Mesh(new THREE.RingGeometry(R * 0.9, R * 1.05, 40), this.waveMat);
    this.wave.position.z = L / 2 + 0.02;
    this.wave.layers.set(LAYER_FX);
    this.wave.visible = false;
    this.face.add(this.wave);

    this.group.add(this.face);
    this.group.position.set(x, y, z);
    this.baseY = y;
    scene.add(this.group);
    this.hitPoint = this.group.position;
    gameWorld.hittables.push(this);
    gameWorld.updatables.push(this);
  }

  onHit(a: AttackInfo) {
    services.stat('drum');
    if (this.active) {
      // 已經響過的鼓：再打也會咚一聲，但不再觸發
      services.sfx('drum', 0.4);
      this.shake = 0.6;
      return { hit: true };
    }
    this.activate();
    void a;
    return { hit: true };
  }

  /** 擊響；silent = 讀檔時已經響過（直接亮著，不放音效） */
  activate(silent = false) {
    if (this.active) return;
    this.active = true;
    this.ranged = false;
    for (const h of this.heads) h.material = skinLitMat;
    if (!silent) {
      this.shake = 1;
      this.waveT = 0;
      services.sfx('drum', 1);
      services.burst(this.group.position, 30, { color: PALETTE.azure, speed: 5, size: 0.1, grav: 0, life: 0.7 });
      services.shake(0.15);
    }
    this.onActivate(silent);
  }

  update(dt: number) {
    this.t += dt;
    this.group.position.y = this.baseY + Math.sin(this.t * 1.2) * 0.14;
    // 鼓面轉向玩家
    const p = services.playerPos;
    const want = Math.atan2(p.x - this.group.position.x, p.z - this.group.position.z);
    this.face.rotation.y += angDiff(want, this.face.rotation.y) * Math.min(1, dt * 3);
    // 擊中後一震
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.face.rotation.z = Math.sin(this.t * 38) * 0.12 * this.shake;
    this.face.scale.setScalar(this.size * (1 + Math.sin(this.t * 30) * 0.05 * this.shake));
    if (this.waveT >= 0) {
      this.waveT += dt;
      const k = this.waveT / 0.7;
      this.wave.visible = k < 1;
      this.wave.scale.setScalar(1 + k * 3.2);
      this.waveMat.opacity = (1 - k) * 0.8;
      if (k >= 1) this.waveT = -1;
    }
  }
}

/**
 * 浮石：平時沉在雲霧裡看不到；被召喚時從下方升起到定位，之後在原處微微浮沉（可以站）。
 */
export class FloatingStone implements Updatable {
  readonly mesh: THREE.Mesh;
  readonly col: CylCollider;
  private state: 'hidden' | 'wait' | 'rise' | 'up' = 'hidden';
  private t = 0;
  private wait = 0;
  private ph = Math.random() * 6;
  private depth: number;

  constructor(scene: THREE.Scene, private x: number, private top: number, private z: number, r: number, seed: number) {
    this.depth = r * 1.6;
    const { geo, rMin } = islandGeometry(r, this.depth, seed, 9);
    this.mesh = new THREE.Mesh(geo, islandMat);
    this.mesh.position.set(x, top - 30, z);
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.col = addCyl(x, z, rMin * 0.98, top - this.depth * 0.6, top);
    this.col.enabled = false;
    gameWorld.updatables.push(this);
  }

  get raised() { return this.state === 'up'; }

  summon(delay = 0, instant = false) {
    if (this.state !== 'hidden') return;
    if (instant) {
      this.state = 'up';
      this.mesh.visible = true;
      this.col.enabled = true;
      return;
    }
    this.state = 'wait';
    this.wait = delay;
  }

  update(dt: number) {
    if (this.state === 'hidden') return;
    if (this.state === 'wait') {
      this.wait -= dt;
      if (this.wait <= 0) { this.state = 'rise'; this.t = 0; this.mesh.visible = true; }
      return;
    }
    this.t += dt;
    if (this.state === 'rise') {
      const k = Math.min(1, this.t / 1.3);
      const e = 1 - Math.pow(1 - k, 3);
      this.mesh.position.y = this.top - 30 * (1 - e);
      if (Math.random() < 0.5) services.burst(this.mesh.position.clone().setY(this.mesh.position.y - this.depth * 0.6), 1, { color: '#e9e4d8', speed: 1, size: 0.4, grav: -0.4, life: 0.8 });
      if (k >= 1) {
        this.state = 'up';
        this.col.enabled = true;
        services.burst(new THREE.Vector3(this.x, this.top, this.z), 14, { color: PALETTE.azure, speed: 2.5, size: 0.08, grav: -0.5, life: 0.7 });
      }
      return;
    }
    const bob = Math.sin(this.t * 1.1 + this.ph) * 0.08;
    this.mesh.position.y = this.top + bob;
    this.col.top = this.top + bob;
    this.col.bottom = this.top + bob - this.depth * 0.6;
  }
}

/** 依序召喚一組浮石（一顆接一顆升起） */
export function summonStones(stones: FloatingStone[], stagger = 0.28, instant = false) {
  stones.forEach((s, i) => s.summon(i * stagger, instant));
  if (!instant) services.sfx('rumble');
}

/**
 * 靈環：天青色的環。穿過去（或從中間飛過）補靈力、回復空中身法；
 * 御劍時會加速一陣，up > 0 的環還會把人往上托（上升用）。
 */
export class SpiritRing implements Updatable {
  readonly group = new THREE.Group();
  private torus: THREE.Mesh;
  private cool = 0;
  private R: number;
  private chest = new THREE.Vector3();

  constructor(scene: THREE.Scene, readonly center: THREE.Vector3, normal: THREE.Vector3, private up = 0, radius = 2.4, private tag = '') {
    this.R = radius;
    this.torus = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.1, 6, 44), azureMat);
    this.group.add(this.torus);
    // 環上四顆小金珠
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const b = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), goldMat);
      b.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
      this.torus.add(b);
    }
    this.group.position.copy(center);
    this.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize());
    scene.add(this.group);
    gameWorld.updatables.push(this);
  }

  update(dt: number) {
    this.torus.rotation.z += dt * 0.6;
    if (this.cool > 0) {
      this.cool -= dt;
      if (this.cool <= 0) this.torus.material = azureMat;
      return;
    }
    this.chest.copy(services.playerPos).y += 0.9;
    if (this.chest.distanceTo(this.center) < this.R * 0.95) {
      this.cool = 3;
      this.torus.material = dimAzureMat;
      services.ringPass(this.up, this.tag);
      services.sfx('ring');
      services.burst(this.center, 26, { color: PALETTE.azure, speed: 5, size: 0.09, grav: 0, life: 0.6 });
    }
  }
}

/** 禁空區（罡風、仙門結界）：玩家在裡面時不能御劍，飛進來會被打回原形 */
export class NoFlyZone implements Updatable {
  constructor(private test: (p: THREE.Vector3) => boolean, private text: string) {
    gameWorld.updatables.push(this);
  }
  update() {
    if (this.test(services.playerPos)) {
      services.noFly = true;
      services.noFlyText = this.text;
    }
  }
}
