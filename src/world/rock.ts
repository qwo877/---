import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';
import { mulberry32, valueNoise2 } from '../util/noise';

/**
 * 山石材質：斧劈皴感——多面體切面＋頂面留白、側面往下漸濃。
 * 不再用細密條紋（M0 回饋：太像斑馬紋）。
 */
export const rockMat = makeInkMaterial({ vertexColors: true, stroke: 0.35, strokeScale: 0.18, lift: 0.08 });

/**
 * 平滑法線＋逐頂點上色：頂面留白、側面往下漸濃、低頻墨斑。
 * （逐三角形上色會讓描邊在每個面都畫線，像碎玻璃。）
 */
function shadeRock(geo: THREE.BufferGeometry, topY: number, height: number, seed: number) {
  const g = geo;
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), ny = nrm.getY(i);
    const down = THREE.MathUtils.clamp((topY - y) / Math.max(height, 0.01), 0, 1);
    const blot = valueNoise2(x * 0.18 + seed, z * 0.18 + y * 0.12, seed) - 0.5;
    let v = 0.9 - Math.pow(down, 0.8) * 0.3 + blot * 0.14;
    v = THREE.MathUtils.lerp(v, 0.97, THREE.MathUtils.smoothstep(ny, 0.55, 0.85)); // 頂面留白
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

/** 石柱：不規則多邊柱，頂面平整可站 */
export function makeRockGeometry(r: number, h: number, sides = 7, seed = 1): THREE.BufferGeometry {
  const rings = Math.max(3, Math.round(h / 1.5));
  const geo = new THREE.CylinderGeometry(r, r * 1.12, h, sides, rings);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const rnd = mulberry32(seed);
  const ringOff: number[] = [];
  for (let i = 0; i <= rings; i++) ringOff.push((rnd() - 0.5) * 0.35);
  const sideK: number[] = [];
  for (let i = 0; i < sides; i++) sideK.push(0.82 + rnd() * 0.36);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const isCap = Math.abs(Math.abs(y) - h / 2) < 1e-4 && Math.hypot(x, z) < 1e-4;
    if (isCap) continue;
    const a = Math.atan2(z, x);
    const si = ((Math.round((a / (Math.PI * 2)) * sides) % sides) + sides) % sides;
    const ri = Math.round((y / h + 0.5) * rings);
    const top = y > h / 2 - 1e-4;
    const k = sideK[si] * (top ? 1 : 1 + ringOff[ri] * 0.4);
    const sx = x * k + (top ? 0 : ringOff[ri] * r * 0.25);
    pos.setXYZ(i, sx, y, z * k);
  }
  return shadeRock(geo, h / 2, h, seed);
}

/** 方形石台（大岩台、崖壁）：側面凹凸、頂面平整 */
export function makeRockBox(w: number, h: number, d: number, seed = 1): THREE.BufferGeometry {
  const sw = Math.max(2, Math.round(w / 2)), sh = Math.max(2, Math.round(h / 2)), sd = Math.max(2, Math.round(d / 2));
  const geo = new THREE.BoxGeometry(w, h, d, sw, sh, sd);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y > h / 2 - 1e-4) continue; // 頂面不動
    const n = valueNoise2(x * 0.45 + seed * 3.1, y * 0.45 + z * 0.45, seed) - 0.5;
    const n2 = valueNoise2(x * 1.3 - seed, z * 1.3 + y * 1.1, seed + 9) - 0.5;
    const out = 1 + n * 0.16 + n2 * 0.06;
    const flare = 1 + Math.max(0, (h / 2 - y) / h) * 0.12; // 底部略寬
    pos.setXYZ(i, x * out * flare, y, z * out * flare);
  }
  return shadeRock(geo, h / 2, h, seed);
}
