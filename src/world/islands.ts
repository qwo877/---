import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';
import { mulberry32, valueNoise2 } from '../util/noise';
import { addCyl, type CylCollider } from './colliders';
import { scatterGrass } from './village';
import { plantPines, darkWoodMat } from './props';
import { makeRockGeometry, rockMat } from './rock';

/** 浮島岩體：頂面留白、底下一層層往下漸濃（與山石同一種皴法） */
export const islandMat = makeInkMaterial({ vertexColors: true, stroke: 0.42, strokeScale: 0.22, lift: 0.08 });

/**
 * 浮島的形狀：平頂、外緣不規則，底下是往下收尖、一層層岩紋的倒錐。
 * 原點在頂面中心；回傳最小半徑（碰撞用，人不會站在空中）。
 */
export function islandGeometry(r: number, depth: number, seed: number, sides = 16): { geo: THREE.BufferGeometry; rMin: number } {
  const rnd = mulberry32(seed);
  const rings = Math.max(4, Math.round(depth / 1.5));
  // 外緣：繞一圈取樣雜訊（首尾相接不會有接縫）
  const k: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    k.push(0.82 + 0.32 * valueNoise2(Math.cos(a) * 1.4 + seed * 0.37, Math.sin(a) * 1.4, seed));
  }
  const rMin = r * Math.min(...k);
  const pos: number[] = [];
  const col: number[] = [];
  const ring = (rad: (i: number) => number, y: (i: number) => number, shade: (i: number) => number) => {
    const start = pos.length / 3;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const rr = rad(i);
      pos.push(Math.cos(a) * rr, y(i), Math.sin(a) * rr);
      const v = shade(i);
      col.push(v, v * 0.985, v * 0.955);
    }
    return start;
  };
  // 頂面中心
  pos.push(0, 0.06, 0);
  col.push(0.96, 0.95, 0.92);
  const rimStarts: number[] = [];
  rimStarts.push(ring((i) => r * k[i] * 0.93, () => 0.03, () => 0.95));               // 頂面外圈
  rimStarts.push(ring((i) => r * k[i], () => -0.12, () => 0.9));                       // 崖緣
  rimStarts.push(ring((i) => r * k[i] * 1.02, () => -0.55, () => 0.8));                // 唇
  const jag: number[] = [];
  for (let j = 1; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i < sides; i++) jag[i] = (rnd() - 0.5) * 0.3;
    const yy = -0.55 - (depth - 0.55) * Math.pow(t, 0.85);
    rimStarts.push(ring(
      (i) => r * k[i] * Math.pow(1 - t * 0.93, 0.75) * (1 + jag[i]),
      (i) => yy + jag[i] * 0.8,
      (i) => THREE.MathUtils.clamp(0.8 - t * 0.38 + jag[i] * 0.25 + (valueNoise2(i * 0.7, j * 0.9, seed + 3) - 0.5) * 0.12, 0.3, 0.9),
    ));
  }
  const tip = pos.length / 3;
  pos.push((rnd() - 0.5) * r * 0.2, -depth - 0.5, (rnd() - 0.5) * r * 0.2);
  col.push(0.42, 0.41, 0.4);

  const idx: number[] = [];
  const a0 = rimStarts[0];
  for (let i = 0; i < sides; i++) idx.push(0, a0 + ((i + 1) % sides), a0 + i);
  for (let r0 = 0; r0 < rimStarts.length - 1; r0++) {
    const U = rimStarts[r0], L = rimStarts[r0 + 1];
    for (let i = 0; i < sides; i++) {
      const i1 = (i + 1) % sides;
      idx.push(U + i, U + i1, L + i, U + i1, L + i1, L + i);
    }
  }
  const last = rimStarts[rimStarts.length - 1];
  for (let i = 0; i < sides; i++) idx.push(last + i, last + ((i + 1) % sides), tip);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, rMin };
}

export interface IslandOpts {
  x: number; z: number; top: number; r: number; seed: number;
  depth?: number;
  grass?: number;
  pines?: number;
  rocks?: number;
  roots?: number;
}

/** 一座浮島：岩體、碰撞、草、松、石、垂根。回傳岩體與碰撞體 */
export function floatIsland(group: THREE.Group, o: IslandOpts): { mesh: THREE.Mesh; col: CylCollider; rMin: number } {
  const depth = o.depth ?? o.r * 1.9;
  const { geo, rMin } = islandGeometry(o.r, depth, o.seed);
  const mesh = new THREE.Mesh(geo, islandMat);
  mesh.position.set(o.x, o.top, o.z);
  group.add(mesh);
  const col = addCyl(o.x, o.z, rMin * 0.97, o.top - depth * 0.55, o.top);
  const rnd = mulberry32(o.seed * 7 + 1);
  const inside = (x: number, z: number, f = 0.88) => Math.hypot(x - o.x, z - o.z) < rMin * f;
  if (o.grass) {
    scatterGrass(group, o.grass, o.seed + 3, (x, z) => inside(x, z), [o.x - o.r, o.x + o.r, o.z - o.r, o.z + o.r],
      { heightAt: () => o.top, lift: 0.2, sway: 0.13, scale: [0.6, 1.3] });
  }
  if (o.pines) {
    const spots: [number, number, number, number, number][] = [];
    for (let i = 0; i < o.pines; i++) {
      const a = rnd() * Math.PI * 2, d = rMin * (0.55 + rnd() * 0.25);
      spots.push([o.x + Math.cos(a) * d, o.top, o.z + Math.sin(a) * d, 0.55 + rnd() * 0.35, 0]);
    }
    plantPines(group, spots, o.seed + 11);
  }
  for (let i = 0; i < (o.rocks ?? 2); i++) {
    const a = rnd() * Math.PI * 2, d = rMin * (0.35 + rnd() * 0.5);
    const s = 0.3 + rnd() * 0.45;
    const m = new THREE.Mesh(makeRockGeometry(s, s * 1.1, 6, o.seed * 13 + i), rockMat);
    m.position.set(o.x + Math.cos(a) * d, o.top + s * 0.35, o.z + Math.sin(a) * d);
    m.rotation.y = rnd() * 6;
    group.add(m);
  }
  // 垂根：從崖緣垂下的幾條細根
  for (let i = 0; i < (o.roots ?? 5); i++) {
    const a = rnd() * Math.PI * 2;
    const rr = o.r * 0.9;
    const L = 1.5 + rnd() * 3.5;
    const x0 = Math.cos(a) * rr, z0 = Math.sin(a) * rr;
    const pts = [
      new THREE.Vector3(x0, -0.4, z0),
      new THREE.Vector3(x0 * 1.02 + (rnd() - 0.5) * 0.3, -0.4 - L * 0.4, z0 * 1.02 + (rnd() - 0.5) * 0.3),
      new THREE.Vector3(x0 * 0.98 + (rnd() - 0.5) * 0.5, -0.4 - L, z0 * 0.98 + (rnd() - 0.5) * 0.5),
    ];
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, 0.035 + rnd() * 0.03, 4), darkWoodMat);
    tube.position.set(o.x, o.top, o.z);
    group.add(tube);
  }
  return { mesh, col, rMin };
}
