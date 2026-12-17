import * as THREE from 'three';
import { makeInkMaterial } from '../render/inkMaterial';

/** Verlet 飄帶：髮帶、長髮、衣帶共用。根部跟著錨點，其餘受重力、風、拖曳 */
export class Ribbon {
  readonly mesh: THREE.Mesh;
  private pts: THREE.Vector3[] = [];
  private prev: THREE.Vector3[] = [];
  private geo: THREE.BufferGeometry;
  private seg: number;
  private tmp = new THREE.Vector3();
  private side = new THREE.Vector3();

  constructor(
    private count: number,
    private length: number,
    private width: number,
    color: THREE.ColorRepresentation,
    accent = 1,
    private taper = 0.4,
    private stiffness = 0.0,
  ) {
    this.seg = length / (count - 1);
    for (let i = 0; i < count; i++) {
      this.pts.push(new THREE.Vector3(0, -i * this.seg, 0));
      this.prev.push(new THREE.Vector3(0, -i * this.seg, 0));
    }
    this.geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 2 * 3);
    const nrm = new Float32Array(count * 2 * 3);
    const idx: number[] = [];
    for (let i = 0; i < count - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    this.geo.setIndex(idx);
    const mat = makeInkMaterial({ base: color, accent, stroke: 0.15, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }

  /** 把整條瞬移到錨點下方（換角色或重生時） */
  reset(anchor: THREE.Vector3) {
    for (let i = 0; i < this.count; i++) {
      this.pts[i].set(anchor.x, anchor.y - i * this.seg, anchor.z);
      this.prev[i].copy(this.pts[i]);
    }
  }

  update(dt: number, anchor: THREE.Vector3, backDir: THREE.Vector3, wind: THREE.Vector3) {
    const g = -9.8 * 0.55;
    const damp = 0.965;
    const dt2 = Math.min(dt, 1 / 30) ** 2;
    this.pts[0].copy(anchor);
    this.prev[0].copy(anchor);
    for (let i = 1; i < this.count; i++) {
      const p = this.pts[i], q = this.prev[i];
      this.tmp.copy(p).sub(q).multiplyScalar(damp);
      q.copy(p);
      p.add(this.tmp);
      p.y += g * dt2;
      p.addScaledVector(wind, dt2 * (0.4 + i / this.count));
      // 一點點往背後的回復力，讓飄帶自然垂在身後
      p.addScaledVector(backDir, this.stiffness * dt2 * 6);
    }
    // Follow-the-leader：由根到尾逐節拉回，長度一次到位；
    // 修正量大部分同步到前一幀位置，避免修正變成速度而越拉越長
    for (let i = 1; i < this.count; i++) {
      const a = this.pts[i - 1], b = this.pts[i];
      this.tmp.copy(b).sub(a);
      const d = this.tmp.length() || 1e-5;
      this.tmp.multiplyScalar(this.seg / d).add(a).sub(b); // 修正向量
      b.add(this.tmp);
      this.prev[i].addScaledVector(this.tmp, 0.85);
    }
    this.rebuild(backDir);
  }

  private rebuild(backDir: THREE.Vector3) {
    const pos = this.geo.attributes.position as THREE.BufferAttribute;
    const nrm = this.geo.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < this.count; i++) {
      const p = this.pts[i];
      const nxt = this.pts[Math.min(i + 1, this.count - 1)];
      const prv = this.pts[Math.max(i - 1, 0)];
      this.tmp.copy(nxt).sub(prv).normalize();
      this.side.copy(this.tmp).cross(backDir).normalize();
      if (this.side.lengthSq() < 1e-4) this.side.set(1, 0, 0);
      const w = this.width * (1 - (i / (this.count - 1)) * this.taper) * 0.5;
      pos.setXYZ(i * 2, p.x - this.side.x * w, p.y - this.side.y * w, p.z - this.side.z * w);
      pos.setXYZ(i * 2 + 1, p.x + this.side.x * w, p.y + this.side.y * w, p.z + this.side.z * w);
      const n = this.tmp.cross(this.side).normalize();
      nrm.setXYZ(i * 2, n.x, n.y, n.z);
      nrm.setXYZ(i * 2 + 1, n.x, n.y, n.z);
    }
    pos.needsUpdate = true;
    nrm.needsUpdate = true;
    this.geo.computeBoundingSphere();
  }
}
