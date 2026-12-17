import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeInkMaterial } from '../render/inkMaterial';
import { terrainHeight, roadDistance } from './terrain';
import { addBox, addCyl } from './colliders';
import { mulberry32 } from '../util/noise';
import { paint } from './pine';
import { makeRockGeometry, rockMat } from './rock';
import { woodMat, darkWoodMat, roofMat, stoneMat } from './props';
import { LAYER_SKY } from '../render/postfx';

const strawMat = makeInkMaterial({ base: '#d9ccb0', accent: 0.35, stroke: 0.6, strokeScale: 6, lift: 0.15 });
const earthMat = makeInkMaterial({ base: '#9b9282', stroke: 0.4, strokeScale: 2, lift: 0.1 });
const sproutMat = makeInkMaterial({ base: '#7f8f6a', accent: 0.5, stroke: 0, lift: 0.15 });
const grassMat = makeInkMaterial({ vertexColors: true, stroke: 0, side: THREE.DoubleSide, lift: 0.1 });

/** 草叢：幾片細長草葉，像寫意的幾筆 */
function tuftGeometry(seed: number): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const pos: number[] = [];
  const blades = 5 + Math.floor(rnd() * 3);
  for (let i = 0; i < blades; i++) {
    const a = rnd() * Math.PI * 2;
    const h = 0.25 + rnd() * 0.35;
    const lean = 0.15 + rnd() * 0.25;
    const w = 0.025;
    const bx = Math.cos(a) * 0.05, bz = Math.sin(a) * 0.05;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    pos.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, bx + Math.cos(a) * lean, h, bz + Math.sin(a) * lean);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return paint(g, (_x, y) => 0.52 - y * 0.42);
}

export interface GrassOpts {
  /** 隨風擺動幅度；> 0 時放到不進法線緩衝的圖層（見 inkMaterial 的 sway） */
  sway?: number;
  scale?: [number, number];
  /** 提亮（淡墨草） */
  lift?: number;
  /** 地面高度（預設是地形；浮島上用島頂高度） */
  heightAt?: (x: number, z: number) => number;
}

function placeInstances(im: THREE.InstancedMesh, count: number, rnd: () => number,
  accept: (x: number, z: number, rnd: () => number) => boolean, area: [number, number, number, number], scale: [number, number],
  heightAt: (x: number, z: number) => number = terrainHeight) {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let k = 0;
  for (let t = 0; t < count * 20 && k < count; t++) {
    const x = area[0] + rnd() * (area[1] - area[0]), z = area[2] + rnd() * (area[3] - area[2]);
    if (!accept(x, z, rnd)) continue;
    const sc = scale[0] + rnd() * (scale[1] - scale[0]);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    im.setMatrixAt(k++, m.compose(p.set(x, heightAt(x, z) - 0.02, z), q, s.set(sc, sc, sc)));
  }
  im.count = k;
  im.frustumCulled = false;
}

export function scatterGrass(group: THREE.Group, count: number, seed: number,
  accept: (x: number, z: number, rnd: () => number) => boolean, area: [number, number, number, number], opts: GrassOpts = {}) {
  const geo = mergeGeometries([tuftGeometry(seed), tuftGeometry(seed + 1).translate(0.18, 0, 0.1)])!;
  const mat = opts.sway || opts.lift
    ? makeInkMaterial({ vertexColors: true, stroke: 0, side: THREE.DoubleSide, lift: opts.lift ?? 0.1, sway: opts.sway ?? 0 })
    : grassMat;
  const im = new THREE.InstancedMesh(geo, mat, count);
  placeInstances(im, count, mulberry32(seed), accept, area, opts.scale ?? [0.7, 1.6], opts.heightAt);
  if (opts.sway) im.layers.set(LAYER_SKY);
  group.add(im);
}

/** 芒草：一叢細長的葉子＋幾支抽穗（穗頭淡、像飛白） */
function pampasGeometry(seed: number): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const pos: number[] = [];
  const shade: number[] = [];
  const blade = (a: number, h: number, lean: number, w: number, base: number, tip: number) => {
    const bx = Math.cos(a) * 0.06, bz = Math.sin(a) * 0.06;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    // 兩段折線：先往上、再往外垂
    const mx = bx + Math.cos(a) * lean * 0.45, mz = bz + Math.sin(a) * lean * 0.45, my = h * 0.72;
    const tx = bx + Math.cos(a) * lean, tz = bz + Math.sin(a) * lean, ty = h * 0.86;
    pos.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, mx + px * 0.6, my, mz + pz * 0.6);
    pos.push(bx - px, 0, bz - pz, mx + px * 0.6, my, mz + pz * 0.6, mx - px * 0.6, my, mz - pz * 0.6);
    pos.push(mx - px * 0.6, my, mz - pz * 0.6, mx + px * 0.6, my, mz + pz * 0.6, tx, ty, tz);
    shade.push(base, base, (base + tip) / 2, base, (base + tip) / 2, (base + tip) / 2, (base + tip) / 2, (base + tip) / 2, tip);
  };
  const blades = 9 + Math.floor(rnd() * 5);
  for (let i = 0; i < blades; i++) blade(rnd() * Math.PI * 2, 0.7 + rnd() * 0.6, 0.35 + rnd() * 0.45, 0.03, 0.5, 0.74);
  // 抽穗：細莖＋穗頭
  const plumes = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < plumes; i++) {
    const a = rnd() * Math.PI * 2;
    const h = 1.2 + rnd() * 0.5;
    const lean = 0.12 + rnd() * 0.2;
    blade(a, h * 0.8, lean * 0.8, 0.012, 0.5, 0.6);
    // 穗頭：幾片細長、往一側垂的淡色羽片
    const hx = Math.cos(a) * lean * 0.75, hz = Math.sin(a) * lean * 0.75, hy = h * 0.69;
    for (let j = 0; j < 4; j++) {
      const b = a + (j - 1.5) * 0.35;
      const L = 0.28 + rnd() * 0.12;
      const px = -Math.sin(b) * 0.035, pz = Math.cos(b) * 0.035;
      pos.push(hx - px, hy, hz - pz, hx + px, hy, hz + pz, hx + Math.cos(b) * L * 0.5, hy + L * 0.75, hz + Math.sin(b) * L * 0.5);
      shade.push(0.78, 0.78, 0.92);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const col = new Float32Array(shade.length * 3);
  shade.forEach((v, i) => { col[i * 3] = v; col[i * 3 + 1] = v * 0.99; col[i * 3 + 2] = v * 0.95; });
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** 散佈芒草叢（會隨風擺） */
export function scatterPampas(group: THREE.Group, count: number, seed: number,
  accept: (x: number, z: number, rnd: () => number) => boolean, area: [number, number, number, number]) {
  const mat = makeInkMaterial({ vertexColors: true, stroke: 0, side: THREE.DoubleSide, lift: 0.32, sway: 0.075 });
  const rnd = mulberry32(seed);
  for (const v of [0, 1]) {
    const im = new THREE.InstancedMesh(pampasGeometry(seed * 3 + v), mat, Math.ceil(count / 2));
    placeInstances(im, Math.ceil(count / 2), rnd, accept, area, [0.75, 1.25]);
    im.layers.set(LAYER_SKY);
    group.add(im);
  }
}

/** 沿路邊的小石子（預設是山村土路） */
export function roadPebbles(group: THREE.Group, count: number, seed: number,
  area: [number, number, number, number] = [-20, 20, 118, 190], dist: (x: number, z: number) => number = roadDistance, band: [number, number] = [1.2, 2.4]) {
  const im = new THREE.InstancedMesh(makeRockGeometry(1, 0.8, 6, 3), rockMat, count);
  const rnd = mulberry32(seed);
  let k = 0;
  for (let t = 0; t < count * 40 && k < count; t++) {
    const x = area[0] + rnd() * (area[1] - area[0]), z = area[2] + rnd() * (area[3] - area[2]);
    const rd = dist(x, z);
    if (rd < band[0] || rd > band[1]) continue;
    const sc = 0.12 + rnd() * 0.22;
    im.setMatrixAt(k++, new THREE.Matrix4().compose(new THREE.Vector3(x, terrainHeight(x, z) - sc * 0.2, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 6.28, 0)), new THREE.Vector3(sc, sc * 0.7, sc)));
  }
  im.count = k;
  group.add(im);
}

/** 竹籬笆：沿折線立樁、橫兩道欄 */
export function fence(group: THREE.Group, pts: [number, number][]) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 1.6));
    for (let k = 0; k <= n; k++) {
      const x = x0 + ((x1 - x0) * k) / n, z = z0 + ((z1 - z0) * k) / n;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.1, 5), darkWoodMat);
      post.position.set(x, terrainHeight(x, z) + 0.5, z);
      post.rotation.z = (Math.sin(x * 7 + z) - 0.5) * 0.08;
      group.add(post);
    }
    const yaw = Math.atan2(z1 - z0, x1 - x0);
    const y = (terrainHeight(x0, z0) + terrainHeight(x1, z1)) / 2;
    for (const h of [0.45, 0.85]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.05), woodMat);
      rail.position.set((x0 + x1) / 2, y + h, (z0 + z1) / 2);
      rail.rotation.y = -yaw;
      group.add(rail);
    }
    addBox(new THREE.Vector3((x0 + x1) / 2, y + 0.55, (z0 + z1) / 2), new THREE.Vector3(len, 1.1, 0.12), yaw);
  }
}

/** 菜畦：一壟壟土和嫩苗 */
export function field(group: THREE.Group, cx: number, cz: number, w: number, d: number) {
  const rows = Math.floor(d / 1.1);
  for (let r = 0; r < rows; r++) {
    const z = cz - d / 2 + 0.55 + r * 1.1;
    const y = terrainHeight(cx, z);
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, 0.55), earthMat);
    ridge.position.set(cx, y + 0.05, z);
    group.add(ridge);
    for (let i = 0; i < Math.floor(w / 0.9); i++) {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 4), sproutMat);
      sp.position.set(cx - w / 2 + 0.45 + i * 0.9, y + 0.3, z);
      group.add(sp);
    }
  }
}

export function well(group: THREE.Group, x: number, z: number) {
  const y = terrainHeight(x, z);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.0, 0.8, 12, 1, true), stoneMat);
  (ring.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
  ring.position.set(x, y + 0.4, z);
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.85, 12), makeInkMaterial({ base: '#2a2925', stroke: 0 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(x, y + 0.25, z);
  group.add(ring, water);
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 0.14), darkWoodMat);
    post.position.set(x + s * 1.05, y + 1.1, z);
    group.add(post);
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.6, 0.6, 4), roofMat);
  roof.rotation.y = Math.PI / 4;
  roof.scale.z = 0.6;
  roof.position.set(x, y + 2.45, z);
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.3, 8), woodMat);
  bucket.position.set(x + 0.6, y + 0.95, z + 0.2);
  group.add(roof, bucket);
  addCyl(x, z, 1.05, y, y + 0.8);
}

export function haystack(group: THREE.Group, x: number, z: number, s = 1) {
  const y = terrainHeight(x, z);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.0 * s, 1.15 * s, 1.0 * s, 10), strawMat);
  base.position.set(x, y + 0.5 * s, z);
  const top = new THREE.Mesh(new THREE.ConeGeometry(1.1 * s, 1.3 * s, 10), strawMat);
  top.position.set(x, y + 1.6 * s, z);
  top.rotation.z = 0.06;
  group.add(base, top);
  addCyl(x, z, 1.1 * s, y, y + 2.2 * s);
}

export function woodpile(group: THREE.Group, x: number, z: number, yaw: number) {
  const y = terrainHeight(x, z);
  const g = new THREE.Group();
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 4 - r; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 1.6, 7), woodMat);
      log.rotation.z = Math.PI / 2;
      log.position.set(0, 0.17 + r * 0.3, (i - (3 - r) / 2) * 0.34);
      g.add(log);
    }
  }
  const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.5, 8), darkWoodMat);
  stump.position.set(1.6, 0.25, 0.3);
  g.add(stump);
  g.position.set(x, y, z);
  g.rotation.y = -yaw;
  group.add(g);
  addBox(new THREE.Vector3(x, y + 0.5, z), new THREE.Vector3(1.6, 1.0, 1.4), yaw);
}
