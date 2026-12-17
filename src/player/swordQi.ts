import * as THREE from 'three';
import { gameWorld, services, type Hittable } from '../gameplay/world';
import { terrainHeight } from '../world/terrain';
import { LAYER_FX } from '../render/postfx';
import { PALETTE } from '../render/palette';

const SPEED = 64;
const RANGE = 115;
/** 劍氣能鎖定的距離與角度（鏡頭前方的錐） */
const LOCK_RANGE = 100;
const LOCK_COS = Math.cos(THREE.MathUtils.degToRad(15));
export const QI_COST = 15;

const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const frag = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  // u：沿弧（0..1，中間最厚），v：由內緣到外緣
  float mid = 1.0 - abs(vUv.x - 0.5) * 2.0;
  float core = smoothstep(0.0, 0.45, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
  float dry = step(0.22, h21(floor(vec2(vUv.x * 40.0, vUv.y * 6.0))));
  vec3 col = mix(uColor, vec3(0.97, 0.99, 1.0), smoothstep(0.5, 0.95, core) * 0.75);
  float a = smoothstep(0.0, 0.3, mid) * (0.45 + 0.55 * core) * mix(0.6, 1.0, dry) * uAlpha;
  // 外緣（凸面）一道墨色筆鋒：中段最粗、兩端收尖，帶飛白
  float rimW = mix(0.05, 0.2, smoothstep(0.0, 0.7, mid));
  float rim = smoothstep(1.0 - rimW - 0.06, 1.0 - rimW, vUv.y) * smoothstep(0.0, 0.18, mid);
  float rdry = step(0.3, h21(floor(vec2(vUv.x * 70.0, 2.0))));
  rim *= mix(0.45, 1.0, rdry);
  col = mix(col, vec3(0.118, 0.114, 0.106), rim * 0.9);
  a = max(a, rim * 0.92 * uAlpha);
  if (a < 0.02) discard;
  gl_FragColor = vec4(col, a);
}
`;

/** 新月形的一道劍氣（本地 +Z 是飛行方向，凸面朝前） */
function crescentGeometry(R: number, thick: number, span: number): THREE.BufferGeometry {
  const N = 18;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const a = (u - 0.5) * span;
    const w = thick * (0.15 + 0.85 * Math.sin(u * Math.PI));
    for (const [v, r] of [[0, R - w], [1, R]] as const) {
      pos.push(Math.sin(a) * r, 0, Math.cos(a) * r - R);
      uv.push(u, v);
    }
    if (i < N) {
      const b = i * 2;
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const GEO = crescentGeometry(0.85, 0.32, 2.2);

interface Shot {
  holder: THREE.Group; mat: THREE.ShaderMaterial; pos: THREE.Vector3; prev: THREE.Vector3; dir: THREE.Vector3;
  travelled: number; target: Hittable | null; fade: number; roll: number;
}

export interface QiEvents {
  onHit?: (h: Hittable, point: THREE.Vector3) => void;
}

/** 劍氣：Q 發出一道新月形劍氣；準星附近有靈鼓時自動鎖定、略為追蹤 */
export class SwordQi {
  private shots: Shot[] = [];
  cooldown = 0;
  /** 目前鎖定的目標（HUD 畫準星用） */
  locked: Hittable | null = null;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private events: QiEvents = {}) {}

  /** 視線是否被山擋住（沿線取樣地形） */
  private clearLine(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const d = a.distanceTo(b);
    const n = Math.max(2, Math.ceil(d / 2));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
      if (terrainHeight(x, z) > y + 0.4) return false;
    }
    return true;
  }

  /** 找鏡頭正前方可以鎖定的遠處目標 */
  updateLock(camPos: THREE.Vector3, camDir: THREE.Vector3, from: THREE.Vector3) {
    let best: Hittable | null = null;
    let bestC = LOCK_COS;
    for (const h of gameWorld.hittables) {
      if (!h.ranged) continue;
      if (h.hitPoint.distanceTo(from) > LOCK_RANGE) continue;
      const v = this.tmp.subVectors(h.hitPoint, camPos);
      const len = v.length();
      if (len < 1e-3) continue;
      const c = v.dot(camDir) / len;
      if (c <= bestC) continue;
      if (!this.clearLine(from, h.hitPoint)) continue;
      best = h;
      bestC = c;
    }
    this.locked = best;
  }

  /** 沒有鎖定時的落點：沿鏡頭視線往前，碰到山就停在山上 */
  aimPoint(camPos: THREE.Vector3, camDir: THREE.Vector3, skip: number, out: THREE.Vector3): THREE.Vector3 {
    for (let t = skip; t < 110; t += 2) {
      out.copy(camPos).addScaledVector(camDir, t);
      if (terrainHeight(out.x, out.z) > out.y) return out;
    }
    return out.copy(camPos).addScaledVector(camDir, 110);
  }

  fire(from: THREE.Vector3, dir: THREE.Vector3, target: Hittable | null) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: PALETTE.azure.clone() }, uAlpha: { value: 1 } },
      vertexShader: vert, fragmentShader: frag,
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(GEO, mat);
    mesh.layers.set(LAYER_FX);
    mesh.renderOrder = 58;
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.layers.set(LAYER_FX);
    this.scene.add(holder);
    const roll = (Math.random() - 0.5) * 0.9;
    this.shots.push({ holder, mat, pos: from.clone(), prev: from.clone(), dir: dir.clone().normalize(), travelled: 0, target, fade: -1, roll });
    this.place(this.shots[this.shots.length - 1]);
  }

  private place(s: Shot) {
    s.holder.position.copy(s.pos);
    s.holder.lookAt(this.tmp2.copy(s.pos).add(s.dir));
    s.holder.rotateZ(s.roll);
  }

  private kill(s: Shot) {
    s.fade = 0.12;
  }

  update(dt: number) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      if (s.fade >= 0) {
        s.fade -= dt;
        s.mat.uniforms.uAlpha.value = Math.max(0, s.fade / 0.12);
        s.holder.scale.multiplyScalar(1 + dt * 6);
        if (s.fade <= 0) {
          this.scene.remove(s.holder);
          s.mat.dispose();
          this.shots.splice(i, 1);
        }
        continue;
      }
      // 鎖定的目標：微微追蹤
      if (s.target) {
        const want = this.tmp.subVectors(s.target.hitPoint, s.pos).normalize();
        s.dir.lerp(want, Math.min(1, dt * 14)).normalize();
      }
      s.prev.copy(s.pos);
      const step = SPEED * dt;
      s.pos.addScaledVector(s.dir, step);
      s.travelled += step;
      this.place(s);
      if (Math.random() < 0.7) services.burst(s.pos, 1, { color: PALETTE.azure, speed: 0.4, size: 0.12, grav: 0, life: 0.35, drag: 3 });

      // 命中機關：線段到命中點的距離
      let done = false;
      for (const h of gameWorld.hittables) {
        const d = segDist(s.prev, s.pos, h.hitPoint);
        if (d > h.hitRadius + 0.45) continue;
        const point = h.hitPoint.clone().lerp(s.pos, 0.4);
        const r = h.onHit({ kind: 'qi', power: 0.6, dir: s.dir.clone().setY(0).normalize(), point });
        if (r.hit) {
          this.events.onHit?.(h, point);
          services.burst(point, 22, { color: PALETTE.azure, speed: 6, size: 0.1, grav: 1, life: 0.5 });
          this.kill(s);
          done = true;
          break;
        }
      }
      if (done) continue;
      // 打到山壁：碎成墨點
      if (terrainHeight(s.pos.x, s.pos.z) > s.pos.y) {
        services.burst(s.pos, 14, { speed: 4, size: 0.14, up: 1, life: 0.5 });
        services.sfx('clang', 0.25);
        this.kill(s);
        continue;
      }
      if (s.travelled > RANGE) this.kill(s);
    }
  }
}

function segDist(a: THREE.Vector3, b: THREE.Vector3, p: THREE.Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const l2 = abx * abx + aby * aby + abz * abz;
  let t = l2 > 0 ? ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(a.x + abx * t - p.x, a.y + aby * t - p.y, a.z + abz * t - p.z);
}
