import * as THREE from 'three';
import { terrainHeight } from './terrain';

/** 簡易碰撞體：圓柱（石柱、樹幹）與可旋轉方塊（石階、平台、樹枝） */
/** noGrab：頂緣不能抓；runnable：可壁行；noStand：頂面不能站（貼在崖面上的隱形壁行面） */
interface Base { bottom: number; top: number; enabled: boolean; noGrab?: boolean; runnable?: boolean; noStand?: boolean; }
export interface CylCollider extends Base { kind: 'cyl'; x: number; z: number; r: number; }
export interface BoxCollider extends Base { kind: 'box'; x: number; z: number; hx: number; hz: number; yaw: number; }
export type Collider = CylCollider | BoxCollider;

export const colliders: Collider[] = [];

export function addBox(center: THREE.Vector3, size: THREE.Vector3, yaw = 0): BoxCollider {
  const c: BoxCollider = {
    kind: 'box', x: center.x, z: center.z, hx: size.x / 2, hz: size.z / 2, yaw,
    bottom: center.y - size.y / 2, top: center.y + size.y / 2, enabled: true,
  };
  colliders.push(c);
  return c;
}

export function addCyl(x: number, z: number, r: number, bottom: number, top: number): CylCollider {
  const c: CylCollider = { kind: 'cyl', x, z, r, bottom, top, enabled: true };
  colliders.push(c);
  return c;
}

export function removeCollider(c: Collider) {
  const i = colliders.indexOf(c);
  if (i >= 0) colliders.splice(i, 1);
}

export function clearColliders() { colliders.length = 0; }

function toBoxLocal(c: BoxCollider, x: number, z: number): [number, number] {
  const dx = x - c.x, dz = z - c.z;
  const cs = Math.cos(-c.yaw), sn = Math.sin(-c.yaw);
  return [dx * cs - dz * sn, dx * sn + dz * cs];
}

export function insideCollider(c: Collider, x: number, z: number, pad: number): boolean {
  if (c.kind === 'cyl') return Math.hypot(x - c.x, z - c.z) <= c.r + pad;
  const [lx, lz] = toBoxLocal(c, x, z);
  return Math.abs(lx) <= c.hx + pad && Math.abs(lz) <= c.hz + pad;
}

export interface GroundHit { y: number; collider: Collider | null; }
const _hit: GroundHit = { y: 0, collider: null };

/** 腳下地面：地形與所有頂面中，不高於 y + stepUp 的最高者（腳掌 0.25 容差） */
export function groundInfo(x: number, z: number, y: number, stepUp = 0.6, pad = 0.25): GroundHit {
  _hit.y = terrainHeight(x, z);
  _hit.collider = null;
  for (const c of colliders) {
    if (!c.enabled || c.noStand) continue;
    if (c.top <= y + stepUp && c.top > _hit.y && insideCollider(c, x, z, pad)) {
      _hit.y = c.top;
      _hit.collider = c;
    }
  }
  return _hit;
}

export function groundAt(x: number, z: number, y: number, stepUp = 0.6): number {
  return groundInfo(x, z, y, stepUp).y;
}

/** 水平推出：身體與碰撞體重疊時把位置推到外面；回傳撞到的碰撞體 */
export function pushOut(pos: THREE.Vector3, radius: number, height: number, stepUp = 0.6): Collider | null {
  let hit: Collider | null = null;
  for (const c of colliders) {
    if (!c.enabled || c.top <= pos.y + stepUp || c.bottom >= pos.y + height) continue;
    if (c.kind === 'cyl') {
      const dx = pos.x - c.x, dz = pos.z - c.z;
      const d = Math.hypot(dx, dz), min = c.r + radius;
      if (d < min && d > 1e-5) {
        pos.x = c.x + (dx / d) * min;
        pos.z = c.z + (dz / d) * min;
        hit = c;
      }
    } else {
      const [lx, lz] = toBoxLocal(c, pos.x, pos.z);
      const ex = c.hx + radius, ez = c.hz + radius;
      if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
        let nx = lx, nz = lz;
        if (ex - Math.abs(lx) < ez - Math.abs(lz)) nx = Math.sign(lx || 1) * ex;
        else nz = Math.sign(lz || 1) * ez;
        const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
        pos.x = c.x + nx * cs - nz * sn;
        pos.z = c.z + nx * sn + nz * cs;
        hit = c;
      }
    }
  }
  return hit;
}

export interface WallHit { nx: number; nz: number; c: Collider | null; dist: number; }

/** 找身旁可以壁行的牆（只有標記 runnable 的方塊），回傳朝外的水平法線 */
export function findRunWall(pos: THREE.Vector3, reach: number, out: WallHit): boolean {
  let best = Infinity;
  for (const c of colliders) {
    if (!c.enabled || !c.runnable || c.kind !== 'box') continue;
    if (pos.y + 1.2 < c.bottom || pos.y + 0.5 > c.top) continue;
    const [lx, lz] = toBoxLocal(c, pos.x, pos.z);
    const ox = Math.abs(lx) - c.hx, oz = Math.abs(lz) - c.hz;
    let nlx = 0, nlz = 0, d = Infinity;
    if (ox >= -0.05 && oz < 0) { d = ox; nlx = Math.sign(lx); }
    else if (oz >= -0.05 && ox < 0) { d = oz; nlz = Math.sign(lz); }
    if (d > reach || d >= best) continue;
    best = d;
    const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    out.nx = nlx * cs - nlz * sn;
    out.nz = nlx * sn + nlz * cs;
    out.c = c;
    out.dist = d;
  }
  return best < Infinity;
}

/** 頭頂天花板（跳躍撞頭） */
export function ceilingAt(x: number, z: number, y: number): number {
  let ceil = Infinity;
  for (const c of colliders) {
    if (c.enabled && c.bottom >= y && c.bottom < ceil && insideCollider(c, x, z, 0)) ceil = c.bottom;
  }
  return ceil;
}

/**
 * 找前方可抓的邊緣：在 (x,z) 朝 dir 探測，回傳邊緣頂高與牆面點。
 * 條件：頂面在手可及範圍 [minY, maxY]，且頂上有站立空間。
 */
export function findLedge(pos: THREE.Vector3, dir: THREE.Vector3, minY: number, maxY: number,
  out: { top: number; x: number; z: number }): boolean {
  const hereT = terrainHeight(pos.x, pos.z);
  for (const reach of [0.55, 0.8, 1.05]) {
    const px = pos.x + dir.x * reach, pz = pos.z + dir.z * reach;
    let best = -Infinity;
    // 地形崖緣：前方地形落在手可及範圍、再往前仍平坦、而且比腳下高一截
    const t = terrainHeight(px, pz);
    if (t >= minY && t <= maxY && t > hereT + 0.5) {
      const further = terrainHeight(px + dir.x * 0.6, pz + dir.z * 0.6);
      if (further > t - 0.35 && further < t + 0.6) best = t;
    }
    for (const c of colliders) {
      if (!c.enabled || c.noGrab) continue;
      if (c.top >= minY && c.top <= maxY && c.top > best && insideCollider(c, px, pz, 0.05)) best = c.top;
    }
    if (best === -Infinity) continue;
    // 頂上要有 1.6 的空間，且不是比邊緣更高的牆
    let blocked = false;
    for (const c of colliders) {
      if (c.enabled && c.bottom < best + 1.6 && c.top > best + 0.05 && insideCollider(c, px + dir.x * 0.3, pz + dir.z * 0.3, 0)) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    out.top = best;
    out.x = px;
    out.z = pz;
    return true;
  }
  return false;
}
