import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';
import { addBox } from './colliders';
import { woodMat, darkWoodMat } from './props';
import { mulberry32 } from '../util/noise';

const ropeMat = makeInkMaterial({ base: '#4e4a43', stroke: 0, lift: 0.1 });

/**
 * 吊橋：木板沿下垂弧線排開，兩側麻繩扶手與吊索，兩端木樁。
 * 每片木板都是碰撞體；兩側有看不見的護欄，不會從橋邊掉下去。
 * 回傳 deck(t)：橋面上 t∈[0,1] 的位置（放路障用）。
 */
export function suspensionBridge(group: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, width = 2.2, sag = 0.9) {
  const rnd = mulberry32(17);
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.hypot(dir.x, dir.z);
  const yaw = Math.atan2(dir.x, dir.z); // 橋的走向（three 慣例）
  const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const deck = (t: number, out = new THREE.Vector3()) =>
    out.copy(a).lerp(b, t).setY(THREE.MathUtils.lerp(a.y, b.y, t) - 4 * sag * t * (1 - t));

  // 木板
  const n = Math.round(len / 0.55);
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    deck(t, p);
    deck(Math.min(1, t + 0.02), q);
    const slope = Math.atan2(q.y - p.y, Math.hypot(q.x - p.x, q.z - p.z));
    const plank = new THREE.Mesh(new THREE.BoxGeometry(width * (0.94 + rnd() * 0.06), 0.08, 0.44), i % 7 === 3 ? darkWoodMat : woodMat);
    plank.position.set(p.x, p.y - 0.04, p.z);
    plank.rotation.set(-slope, yaw + (rnd() - 0.5) * 0.06, 0, 'YXZ');
    group.add(plank);
    // 碰撞：每片板子一塊，略為重疊避免縫隙
    addBox(new THREE.Vector3(p.x, p.y - 0.25, p.z), new THREE.Vector3(width, 0.5, len / n + 0.08), -yaw).noGrab = true;
  }
  // 兩側看不見的護欄
  const segs = Math.ceil(len / 1.5);
  for (let i = 0; i < segs; i++) {
    const t = (i + 0.5) / segs;
    deck(t, p);
    for (const s of [-1, 1]) {
      const c = p.clone().addScaledVector(side, s * (width / 2 + 0.12));
      addBox(new THREE.Vector3(c.x, p.y + 0.5, c.z), new THREE.Vector3(0.2, 1.8, len / segs + 0.1), -yaw).noGrab = true;
    }
  }

  // 兩端木樁
  for (const end of [a, b]) {
    for (const s of [-1, 1]) {
      const c = end.clone().addScaledVector(side, s * (width / 2 + 0.15));
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 2.2, 7), darkWoodMat);
      post.position.set(c.x, end.y + 0.55, c.z);
      group.add(post);
    }
  }

  // 麻繩：扶手（垂得比橋面少）、橋面邊繩、吊索
  const rail = (s: number, h: number, railSag: number) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      deck(t, p).addScaledVector(side, s * (width / 2 + 0.1));
      p.y += h + 4 * (sag - railSag) * t * (1 - t);
      pts.push(p.clone());
    }
    return pts;
  };
  for (const s of [-1, 1]) {
    for (const [h, rs] of [[1.05, 0.5], [0.02, sag]] as const) {
      const curve = new THREE.CatmullRomCurve3(rail(s, h, rs));
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.035, 5, false), ropeMat));
    }
    const top = rail(s, 1.05, 0.5);
    for (let i = 1; i < 24; i += 2) {
      const tp = top[i];
      const t = i / 24;
      deck(t, q).addScaledVector(side, s * (width / 2 + 0.1));
      const h = tp.y - q.y;
      const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, h, 4), ropeMat);
      hanger.position.set(tp.x, q.y + h / 2, tp.z);
      group.add(hanger);
    }
  }
  return { deck, yaw };
}
