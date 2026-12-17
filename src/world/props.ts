import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { terrainHeight, terrainNormal } from './terrain';
import { addBox, addCyl } from './colliders';
import { mulberry32 } from '../util/noise';
import { makeRockBox, makeRockGeometry, rockMat } from './rock';
import { pineGeometry } from './pine';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 同一種材質的小零件合成一個網格 */
function mergedMesh(geos: THREE.BufferGeometry[], mat: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)))!, mat);
}

export const stoneMat = makeInkMaterial({ base: '#ddd7ca', stroke: 0.2, strokeScale: 0.5, lift: 0.22 });
export const woodMat = makeInkMaterial({ base: '#9a9282', stroke: 0.3, strokeScale: 2.5, lift: 0.12 });
export const darkWoodMat = makeInkMaterial({ base: '#5e5850', stroke: 0.25, strokeScale: 3 });
export const vermilionMat = makeInkMaterial({ base: PALETTE.vermilion, accent: 1, stroke: 0.1, lift: 0.1 });
export const roofMat = makeInkMaterial({ base: '#45413b', stroke: 0.35, strokeScale: 4 });
export const plasterMat = makeInkMaterial({ base: '#f4f0e6', stroke: 0.1, strokeScale: 2, lift: 0.35 });
const ribbonMat = makeInkMaterial({ base: PALETTE.vermilion, accent: 1, stroke: 0, side: THREE.DoubleSide });
const goldMat = makeInkMaterial({ base: PALETTE.gold, accent: 1, stroke: 0 });

/** 方形石階／平台（同時加入碰撞）。yaw 與碰撞體一致 */
export function stoneBlock(group: THREE.Group, x: number, z: number, w: number, d: number, top: number,
  yaw = 0, mat: THREE.Material = stoneMat, bottomY?: number) {
  const bottom = bottomY ?? Math.min(terrainHeight(x, z) - 1, top - 0.5);
  const h = top - bottom;
  const geo = new THREE.BoxGeometry(w, h, d);
  // 倒角感：頂面四邊略縮，避免像積木
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > h / 2 - 1e-4) { p.setX(i, p.getX(i) * 0.97); p.setZ(i, p.getZ(i) * (d > 0.6 ? 0.96 : 1)); }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, bottom + h / 2, z);
  m.rotation.y = -yaw;
  group.add(m);
  return addBox(m.position, new THREE.Vector3(w, h, d), yaw);
}

/** 岩台：從谷底升起的大石台 */
export function rockMesa(group: THREE.Group, x: number, z: number, w: number, d: number, top: number, bottom: number, seed: number, yaw = 0) {
  const h = top - bottom;
  const m = new THREE.Mesh(makeRockBox(w, h, d, seed), rockMat);
  m.position.set(x, bottom + h / 2, z);
  m.rotation.y = -yaw;
  group.add(m);
  return addBox(new THREE.Vector3(x, bottom + h / 2, z), new THREE.Vector3(w, h, d), yaw);
}

/** 石柱 */
export function rockPillar(group: THREE.Group, x: number, z: number, r: number, top: number, bottom: number, seed: number) {
  const h = top - bottom;
  const m = new THREE.Mesh(makeRockGeometry(r, h, 7, seed), rockMat);
  m.position.set(x, bottom + h / 2, z);
  group.add(m);
  return addCyl(x, z, r, bottom, top);
}

/** 石階：從 (x, z0) 往 yaw 方向爬 n 階 */
export function stairs(group: THREE.Group, x: number, z: number, yaw: number, n: number, y0: number, rise: number, run: number, width: number) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  for (let i = 0; i < n; i++) {
    stoneBlock(group, x + fx * run * i, z + fz * run * i, width, run * 1.05, y0 + rise * (i + 1), -yaw);
  }
}

/** 牌坊山門（朱砂） */
export function paifang(group: THREE.Group, x: number, z: number, y: number, yaw: number, scale = 1) {
  const g = new THREE.Group();
  for (const sx of [-2.6, 2.6]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 6, 8), vermilionMat);
    p.position.set(sx, 3, 0);
    g.add(p);
  }
  const beam1 = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.4, 0.5), vermilionMat);
  beam1.position.y = 4.6;
  const beam2 = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.45, 0.55), vermilionMat);
  beam2.position.y = 5.7;
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.7, 0.2), goldMat);
  plaque.position.set(0, 5.15, 0.2);
  const s = new THREE.Shape();
  s.moveTo(-4.6, 0.25); s.quadraticCurveTo(-3.6, -0.05, -3.2, 0.05); s.lineTo(3.2, 0.05);
  s.quadraticCurveTo(3.6, -0.05, 4.6, 0.25); s.lineTo(3.4, 0.9); s.lineTo(-3.4, 0.9); s.closePath();
  const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 1.2, bevelEnabled: false }), roofMat);
  roof.position.set(0, 5.95, -0.6);
  g.add(beam1, beam2, plaque, roof);
  const top: THREE.BufferGeometry[] = [new THREE.BoxGeometry(7.0, 0.22, 0.32).translate(0, 6.95, 0)];
  for (const sx of [-1, 1]) {
    top.push(new THREE.BoxGeometry(0.34, 0.5, 0.28).rotateZ(-sx * 0.5).translate(sx * 3.55, 7.12, 0));
    top.push(new THREE.BoxGeometry(0.2, 0.3, 0.2).rotateZ(-sx * 0.9).translate(sx * 3.8, 7.4, 0));
  }
  for (let i = -3; i <= 3; i++) top.push(new THREE.CylinderGeometry(0.08, 0.08, 0.1, 7).rotateX(Math.PI / 2).translate(i * 0.98, 6.17, 0.64));
  g.add(mergedMesh(top, roofMat));
  const brk: THREE.BufferGeometry[] = [];
  for (let i = -3; i <= 3; i++) brk.push(new THREE.BoxGeometry(0.3, 0.22, 0.62).translate(i * 0.95, 5.93, 0));
  brk.push(new THREE.BoxGeometry(1.84, 0.9, 0.16).translate(0, 5.15, 0.13)); // 匾額邊框
  for (const sx of [-2.6, 2.6]) brk.push(new THREE.CylinderGeometry(0.42, 0.5, 0.5, 8).translate(sx, 0.25, 0)); // 柱礎
  g.add(mergedMesh(brk, darkWoodMat));
  g.scale.setScalar(scale);
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  group.add(g);
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  for (const sx of [-2.6, 2.6]) addCyl(x + sx * scale * cs, z - sx * scale * sn, 0.35 * scale, y, y + 6 * scale);
}

/** 紅布條綁在木樁上（路線標記） */
export function ribbonPost(group: THREE.Group, x: number, y: number, z: number, rot = 0) {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.0, 6), darkWoodMat);
  post.position.set(x, y + 1.0, z);
  group.add(post);
  const knot = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.035, 5, 10), ribbonMat);
  knot.rotation.x = Math.PI / 2;
  knot.position.set(x, y + 1.85, z);
  group.add(knot);
  for (const [len, off] of [[0.9, 0.06], [0.7, -0.06]]) {
    const geo = new THREE.PlaneGeometry(0.12, len, 1, 5);
    geo.translate(0, -len / 2, 0);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(-p.getY(i) * 2.5) * 0.15 + (-p.getY(i)) * 0.25);
    const m = new THREE.Mesh(geo, ribbonMat);
    m.position.set(x + off, y + 1.82, z);
    m.rotation.y = rot;
    group.add(m);
  }
  addCyl(x, z, 0.12, y, y + 2);
}

/** 村舍：白牆、木框、黑瓦捲簷 */
export function house(group: THREE.Group, x: number, z: number, yaw: number, w = 6, d = 4.5, wallH = 2.8) {
  const y = terrainHeight(x, z);
  const g = new THREE.Group();
  const walls = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, d), plasterMat);
  walls.position.y = wallH / 2;
  g.add(walls);
  for (const sx of [-w / 2, w / 2]) for (const sz of [-d / 2, d / 2]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.22, wallH, 0.22), darkWoodMat);
    col.position.set(sx, wallH / 2, sz);
    g.add(col);
  }
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.9, 0.08), darkWoodMat);
  door.position.set(0, 0.95, d / 2 + 0.02);
  g.add(door);
  // 石台基、門框門楣、兩側格窗
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.36, d + 0.5), stoneMat);
  plinth.position.y = 0.1;
  g.add(plinth);
  const wood: THREE.BufferGeometry[] = [], frame: THREE.BufferGeometry[] = [];
  frame.push(new THREE.BoxGeometry(1.56, 0.16, 0.16).translate(0, 2.0, d / 2 + 0.05));
  for (const sx of [-0.66, 0.66]) frame.push(new THREE.BoxGeometry(0.13, 2.0, 0.15).translate(sx, 1.0, d / 2 + 0.05));
  frame.push(new THREE.BoxGeometry(0.03, 1.8, 0.1).translate(0, 0.95, d / 2 + 0.07)); // 兩扇門的中縫
  if (w >= 5) {
    for (const sx of [-1, 1]) {
      const cx = sx * (w / 2 - 1.15);
      frame.push(new THREE.BoxGeometry(1.0, 0.82, 0.08).translate(cx, 1.62, d / 2 + 0.03));
      for (const ox of [-0.25, 0, 0.25]) wood.push(new THREE.BoxGeometry(0.035, 0.66, 0.04).translate(cx + ox, 1.62, d / 2 + 0.08));
      for (const oy of [-0.16, 0.16]) wood.push(new THREE.BoxGeometry(0.84, 0.035, 0.04).translate(cx, 1.62 + oy, d / 2 + 0.08));
      wood.push(new THREE.BoxGeometry(1.12, 0.07, 0.12).translate(cx, 1.18, d / 2 + 0.07)); // 窗台
    }
  }
  g.add(mergedMesh(frame, darkWoodMat), mergedMesh(wood, woodMat));
  const s = new THREE.Shape();
  const hw = w / 2 + 0.9;
  s.moveTo(-hw, 0.25); s.quadraticCurveTo(-hw + 0.8, -0.05, -hw + 1.2, 0.0);
  s.lineTo(0, 1.6); s.lineTo(hw - 1.2, 0.0); s.quadraticCurveTo(hw - 0.8, -0.05, hw, 0.25);
  s.lineTo(0, 1.95); s.closePath();
  const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: d + 1.2, bevelEnabled: false }), roofMat);
  roof.position.set(0, wallH - 0.05, -(d + 1.2) / 2);
  g.add(roof);
  // 屋脊（兩端起翹）、坡面上一道道筒瓦、簷口一排瓦當
  const ry = wallH - 0.05, D = d + 1.2;
  const tiles: THREE.BufferGeometry[] = [];
  tiles.push(new THREE.BoxGeometry(0.3, 0.26, D + 0.5).translate(0, ry + 2.02, 0));
  for (const sz of [-1, 1]) {
    tiles.push(new THREE.BoxGeometry(0.28, 0.5, 0.34).rotateX(sz * 0.55).translate(0, ry + 2.26, sz * (D / 2 + 0.3)));
    tiles.push(new THREE.BoxGeometry(0.2, 0.3, 0.2).rotateX(sz * 0.9).translate(0, ry + 2.52, sz * (D / 2 + 0.45)));
  }
  const slope = Math.atan2(1.7, hw), len = Math.hypot(hw, 1.7);
  const nx = Math.sin(slope), ny = Math.cos(slope);
  const rows = Math.max(4, Math.round(D / 0.42));
  for (const sx of [-1, 1]) {
    for (let i = 0; i < rows; i++) {
      const z = -D / 2 + (i + 0.5) * (D / rows);
      tiles.push(new THREE.BoxGeometry(len - 0.25, 0.09, 0.12).rotateZ(-sx * slope).translate(sx * (hw / 2 + 0.06 * nx), ry + 1.1 + 0.06 * ny, z));
      tiles.push(new THREE.CylinderGeometry(0.085, 0.085, 0.1, 7).rotateZ(Math.PI / 2).translate(sx * (hw + 0.02), ry + 0.3, z));
    }
  }
  g.add(mergedMesh(tiles, roofMat));
  g.position.set(x, y, z);
  g.rotation.y = -yaw;
  group.add(g);
  addBox(new THREE.Vector3(x, y + wallH / 2, z), new THREE.Vector3(w, wallH + 1, d), yaw).noGrab = true;
}

let pineAssets: { mat: THREE.ShaderMaterial; variants: THREE.BufferGeometry[] } | null = null;
function getPineAssets() {
  pineAssets ??= {
    mat: makeInkMaterial({ vertexColors: true, stroke: 0.2, strokeScale: 2.2, side: THREE.DoubleSide, lift: 0.18 }),
    variants: [pineGeometry(11, { height: 7 }), pineGeometry(23, { height: 8, lean: 0.45 }), pineGeometry(37, { height: 6, branches: 3 })],
  };
  return pineAssets;
}

/** 在指定位置種松樹（含樹幹碰撞）：spots = [x, y, z, 縮放, 傾斜] */
export function plantPines(group: THREE.Group, spots: [number, number, number, number, number][], seed: number) {
  const { mat, variants } = getPineAssets();
  const rnd = mulberry32(seed);
  const lists: THREE.Matrix4[][] = [[], [], []];
  for (const [x, y, z, sc, tilt] of spots) {
    const yaw = rnd() * Math.PI * 2;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
    // 長在斜坡上：樹身微微朝外（東）傾
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -tilt));
    lists[Math.floor(rnd() * 3)].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.3, z), q, new THREE.Vector3(sc, sc, sc)));
    addCyl(x, z, 0.32 * sc, y - 1.5, y + 6 * sc).noGrab = true;
  }
  lists.forEach((l, i) => {
    if (!l.length) return;
    const im = new THREE.InstancedMesh(variants[i], mat, l.length);
    l.forEach((m, j) => im.setMatrixAt(j, m));
    im.frustumCulled = false;
    group.add(im);
  });
}

/** 散佈松樹（3 種造型）與岩石 */
export function scatterPines(group: THREE.Group, count: number, seed: number, avoid: (x: number, z: number) => boolean) {
  const { mat, variants } = getPineAssets();
  const rnd = mulberry32(seed);
  const n = new THREE.Vector3();
  const lists: THREE.Matrix4[][] = [[], [], []];
  for (let tries = 0; tries < count * 30 && lists.reduce((a, l) => a + l.length, 0) < count; tries++) {
    const x = (rnd() - 0.5) * 760, z = (rnd() - 0.5) * 760;
    if (avoid(x, z)) continue;
    const y = terrainHeight(x, z);
    if (y < -4 || y > 160 || 1 - terrainNormal(x, z, n).y > 0.5) continue;
    const sc = 0.8 + rnd() * 0.8;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.2, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * Math.PI * 2, 0)), new THREE.Vector3(sc, sc, sc));
    lists[Math.floor(rnd() * 3)].push(m);
  }
  lists.forEach((l, i) => {
    const im = new THREE.InstancedMesh(variants[i], mat, l.length);
    l.forEach((m, j) => im.setMatrixAt(j, m));
    im.frustumCulled = false;
    group.add(im);
  });
}

export function scatterRocks(group: THREE.Group, count: number, seed: number, avoid: (x: number, z: number) => boolean) {
  const geo = makeRockGeometry(1, 1.1, 6, 5);
  const im = new THREE.InstancedMesh(geo, rockMat, count);
  const rnd = mulberry32(seed);
  const n = new THREE.Vector3();
  let k = 0;
  for (let tries = 0; tries < count * 30 && k < count; tries++) {
    const x = (rnd() - 0.5) * 760, z = (rnd() - 0.5) * 760;
    if (avoid(x, z)) continue;
    const y = terrainHeight(x, z);
    if (y < -6 || 1 - terrainNormal(x, z, n).y > 0.6) continue;
    const sc = 0.5 + rnd() * 2.5;
    im.setMatrixAt(k++, new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.2 * sc, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 6.28, 0)), new THREE.Vector3(sc, sc * 0.6, sc)));
  }
  im.count = k;
  im.frustumCulled = false;
  group.add(im);
}
