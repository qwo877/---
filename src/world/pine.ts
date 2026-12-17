import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, valueNoise2 } from '../util/noise';

/** 每個頂點塗上灰階（墨色深淺） */
export function paint(geo: THREE.BufferGeometry, fn: (x: number, y: number, z: number, ny: number) => number) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = g.attributes.normal as THREE.BufferAttribute;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const v = fn(p.getX(i), p.getY(i), p.getZ(i), n.getY(i));
    c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

/** 漸細的彎曲枝幹，末端封頂（不再露出切口） */
export function taperedTube(points: THREE.Vector3[], r0: number, r1: number, radial = 6): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const segs = Math.max(4, points.length * 3);
  const geo = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const seg = Math.floor(i / (radial + 1));
    const t = seg / segs;
    curve.getPointAt(t, c);
    v.fromBufferAttribute(pos, i).sub(c).multiplyScalar(THREE.MathUtils.lerp(r0, r1, t));
    pos.setXYZ(i, c.x + v.x, c.y + v.y, c.z + v.z);
  }
  geo.computeVertexNormals();
  const tip = curve.getPointAt(1);
  const cap = new THREE.SphereGeometry(r1 * 1.05, radial, 4);
  cap.translate(tip.x, tip.y, tip.z);
  const a = geo.toNonIndexed();
  const b = cap.toNonIndexed();
  for (const g of [a, b]) if (g.attributes.uv) g.deleteAttribute('uv');
  return mergeGeometries([a, b])!;
}

/**
 * 松針團：淡墨暈底＋一簇簇放射狀的松針筆觸（像國畫裡的車輪松針）。
 * 回傳已上色（vertex color）的幾何；頂面在 y ≈ +0.08·w。
 */
export function needleCluster(w: number, d: number, seed: number, detail = 1): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  // 淡墨暈底：扁平、邊緣參差
  const wash = new THREE.IcosahedronGeometry(1, detail);
  const p = wash.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const jag = 1 + 0.18 * Math.sin(a * 5 + seed) + 0.1 * Math.sin(a * 11 + seed * 1.7);
    p.setXYZ(i, x * w * 0.78 * jag, y * w * (y > 0 ? 0.07 : 0.09), z * d * 0.78 * jag);
  }
  wash.computeVertexNormals();
  parts.push(paint(wash, (_x, y) => (y > 0 ? 0.74 : 0.86)));

  // 松針：每簇是一把扇形的細三角
  const fans = Math.round(4 + w * 2.2);
  const blades = 9;
  const pos: number[] = [];
  for (let f = 0; f < fans; f++) {
    const fa = rnd() * Math.PI * 2;
    const fr = Math.sqrt(rnd()) * 0.62;
    const cx = Math.cos(fa) * fr * w, cz = Math.sin(fa) * fr * d;
    const cy = w * 0.07;
    const out = Math.atan2(cz, cx) + (rnd() - 0.5) * 0.8;
    const len = w * (0.3 + rnd() * 0.18);
    for (let b = 0; b < blades; b++) {
      const ang = out + (b / (blades - 1) - 0.5) * Math.PI * 1.35;
      const L = len * (0.75 + rnd() * 0.35);
      const tx = cx + Math.cos(ang) * L, tz = cz + Math.sin(ang) * L;
      const ty = cy - L * 0.12 + (rnd() - 0.5) * 0.03;
      const px = -Math.sin(ang) * 0.035 * w, pz = Math.cos(ang) * 0.035 * w;
      pos.push(cx - px, cy + 0.02, cz - pz, cx + px, cy + 0.02, cz + pz, tx, ty, tz);
    }
  }
  const nGeo = new THREE.BufferGeometry();
  nGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  nGeo.computeVertexNormals();
  parts.push(paint(nGeo, (x, _y, z) => 0.1 + 0.08 * valueNoise2(x * 3 + seed, z * 3, seed)));
  return mergeGeometries(parts)!;
}

export interface PineOptions { height?: number; lean?: number; branches?: number; padScale?: number; detail?: number; }

/** 一棵寫意松：彎曲樹幹＋斜伸枝＋層疊松針團＋樹冠 */
export function pineGeometry(seed: number, o: PineOptions = {}): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const H = o.height ?? 7;
  const lean = o.lean ?? 0.25;
  const detail = o.detail ?? 0;
  const parts: THREE.BufferGeometry[] = [];
  const dir = rnd() * Math.PI * 2;
  const trunkPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    const bend = Math.sin(t * Math.PI * 1.2 + rnd()) * lean * H * 0.18 + t * lean * H * 0.25;
    trunkPts.push(new THREE.Vector3(Math.cos(dir) * bend, t * H, Math.sin(dir) * bend));
  }
  parts.push(paint(taperedTube(trunkPts, H * 0.055, H * 0.018, 6),
    (x, y, z) => 0.42 + 0.18 * valueNoise2(y * 2.5, Math.atan2(z, x) * 2, seed)));

  const curve = new THREE.CatmullRomCurve3(trunkPts);
  const padScale = o.padScale ?? 1;
  // 樹冠：頂上兩三團交疊，蓋住樹梢
  const top = curve.getPointAt(1);
  for (let k = 0; k < 3; k++) {
    const cw = H * (0.2 - k * 0.04) * padScale;
    const c = needleCluster(cw, cw * 0.8, seed + 100 + k, detail);
    c.rotateY(rnd() * 6.28);
    c.translate(top.x + (rnd() - 0.5) * H * 0.08, top.y - k * H * 0.03 + H * 0.015, top.z + (rnd() - 0.5) * H * 0.08);
    parts.push(c);
  }
  const nb = o.branches ?? 4;
  for (let b = 0; b < nb; b++) {
    const t = 0.42 + (b / nb) * 0.45 + rnd() * 0.05;
    const base = curve.getPointAt(t);
    const ang = dir + Math.PI * (0.6 + rnd() * 0.8) * (b % 2 ? 1 : -1) + rnd() * 0.5;
    const len = H * (0.35 - t * 0.18) * (0.8 + rnd() * 0.4);
    const end = new THREE.Vector3(base.x + Math.cos(ang) * len, base.y + len * (0.1 + rnd() * 0.25), base.z + Math.sin(ang) * len);
    const mid = base.clone().lerp(end, 0.5);
    mid.y -= len * 0.12;
    parts.push(paint(taperedTube([base, mid, end], H * 0.022, H * 0.008, 5), () => 0.4));
    const pw = len * (0.55 + rnd() * 0.25) * padScale;
    const pad = needleCluster(pw, pw * 0.75, seed + b * 7, detail);
    pad.rotateY(-ang);
    pad.translate(end.x - Math.cos(ang) * pw * 0.2, end.y + H * 0.01, end.z - Math.sin(ang) * pw * 0.2);
    parts.push(pad);
  }
  return mergeGeometries(parts)!;
}
