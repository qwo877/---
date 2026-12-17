import * as THREE from 'three';
import { LAYER_FX } from '../render/postfx';

const MAX = 600;

const ptVert = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
varying float vViewZ;
varying float vSeed;
uniform float uScale;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewZ = -mv.z;
  vAlpha = aAlpha;
  vColor = aColor;
  vSeed = fract(position.x * 13.1 + position.z * 7.7);
  // aSize 是世界單位；uScale = 視窗高 / (2·tan(fov/2))，換算成像素，並設上限
  gl_PointSize = min(48.0, aSize * uScale / max(0.5, -mv.z));
  gl_Position = projectionMatrix * mv;
}
`;
const ptFrag = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
varying float vAlpha;
varying vec3 vColor;
varying float vViewZ;
varying float vSeed;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float ang = atan(c.y, c.x);
  // 墨點邊緣不規則
  float edge = 0.42 + 0.06 * sin(ang * 5.0 + vSeed * 20.0) + 0.04 * sin(ang * 9.0 + vSeed * 7.0);
  float d = length(c);
  float a = smoothstep(edge, edge - 0.08, d) * vAlpha;
  vec2 suv = gl_FragCoord.xy / uResolution;
  float sd = texture2D(tDepth, suv).x;
  float sceneZ = (uNear * uFar) / (uFar - sd * (uFar - uNear));
  a *= smoothstep(0.0, 0.4, sceneZ - vViewZ);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor, a);
}
`;

interface P { pos: THREE.Vector3; vel: THREE.Vector3; life: number; max: number; size: number; color: THREE.Color; grav: number; drag: number; }

/** 墨點粒子：落地墨濺、命中墨爆、點燈火星、化墨飛散 */
export class InkParticles {
  readonly points: THREE.Points;
  private ps: P[] = [];
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private color = new Float32Array(MAX * 3);

  constructor(depth: THREE.DepthTexture, resolution: THREE.Vector2, camera: THREE.PerspectiveCamera) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: depth }, uResolution: { value: resolution },
        uNear: { value: camera.near }, uFar: { value: camera.far }, uScale: { value: 300 },
      },
      vertexShader: ptVert, fragmentShader: ptFrag,
      transparent: true, depthTest: false, depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.layers.set(LAYER_FX);
    this.points.frustumCulled = false;
    this.points.renderOrder = 50;
  }

  setViewportHeight(h: number, fovDeg = 62) {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  burst(at: THREE.Vector3, n: number, opts: {
    color?: THREE.ColorRepresentation; speed?: number; up?: number; size?: number; life?: number;
    grav?: number; dir?: THREE.Vector3; spread?: number; drag?: number;
  } = {}) {
    const col = new THREE.Color(opts.color ?? '#1e1d1b');
    for (let i = 0; i < n; i++) {
      if (this.ps.length >= MAX) this.ps.shift();
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6 + 0.2, Math.random() - 0.5).normalize();
      if (opts.dir) v.lerp(opts.dir, 1 - (opts.spread ?? 0.6)).normalize();
      v.multiplyScalar((opts.speed ?? 4) * (0.4 + Math.random() * 0.8));
      v.y += opts.up ?? 0;
      const life = (opts.life ?? 0.7) * (0.6 + Math.random() * 0.6);
      this.ps.push({
        pos: at.clone(), vel: v, life, max: life, size: (opts.size ?? 0.18) * (0.5 + Math.random()),
        color: col, grav: opts.grav ?? 9, drag: opts.drag ?? 1.5,
      });
    }
  }

  update(dt: number) {
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i];
      p.life -= dt;
      if (p.life <= 0) { this.ps.splice(i, 1); continue; }
      p.vel.y -= p.grav * dt;
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.pos.addScaledVector(p.vel, dt);
    }
    const n = this.ps.length;
    for (let i = 0; i < n; i++) {
      const p = this.ps[i];
      const k = p.life / p.max;
      this.pos.set([p.pos.x, p.pos.y, p.pos.z], i * 3);
      this.size[i] = p.size * (0.6 + 0.6 * (1 - k));
      this.alpha[i] = Math.min(1, k * 2.2) * 0.9;
      this.color.set([p.color.r, p.color.g, p.color.b], i * 3);
    }
    this.geo.setDrawRange(0, n);
    for (const k of ['position', 'aSize', 'aAlpha', 'aColor']) (this.geo.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
  }
}

const slashVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const slashFrag = /* glsl */ `
uniform float uT;
uniform vec3 uColor;
varying vec2 vUv;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  // u：沿弧線（0 起筆 → 1 收筆），v：筆鋒寬度
  float head = uT * 1.6;
  float along = smoothstep(head, head - 0.25, vUv.x) * smoothstep(head - 1.0, head - 0.55, vUv.x);
  float width = sin(vUv.x * 3.14159) * 0.9 + 0.1;
  float core = 1.0 - smoothstep(width * 0.35, width * 0.5, abs(vUv.y - 0.5));
  float dry = step(0.25, h21(floor(vec2(vUv.x * 60.0, vUv.y * 9.0))));
  float a = along * core * mix(0.55, 1.0, dry) * (1.0 - smoothstep(0.7, 1.0, uT));
  if (a < 0.02) discard;
  gl_FragColor = vec4(uColor, a * 0.85);
}
`;

/** 刀光：一筆墨痕弧線 */
export class SlashFx {
  private pool: { mesh: THREE.Mesh; t: number; dur: number }[] = [];
  constructor(private scene: THREE.Scene) {}

  spawn(origin: THREE.Vector3, yaw: number, roll: number, radius: number, color: THREE.ColorRepresentation, dur = 0.26) {
    const geo = new THREE.RingGeometry(radius * 0.72, radius, 32, 1, -Math.PI * 0.55, Math.PI * 1.1);
    // RingGeometry 的 uv 是平面投影，改成沿弧線 / 徑向
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      const a = Math.atan2(y, x);
      const r = Math.hypot(x, y);
      uv.setXY(i, 1 - (a + Math.PI * 0.55) / (Math.PI * 1.1), (r - radius * 0.72) / (radius * 0.28));
    }
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uColor: { value: new THREE.Color(color) } },
      vertexShader: slashVert, fragmentShader: slashFrag,
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.layers.set(LAYER_FX);
    mesh.renderOrder = 60;
    mesh.position.copy(origin);
    mesh.rotation.set(-Math.PI / 2, 0, 0);
    const holder = new THREE.Group();
    holder.position.copy(origin);
    holder.rotation.set(0, yaw, roll);
    mesh.position.set(0, 0, 0);
    holder.add(mesh);
    holder.traverse((o) => o.layers.set(LAYER_FX));
    this.scene.add(holder);
    this.pool.push({ mesh: holder as unknown as THREE.Mesh, t: 0, dur });
  }

  update(dt: number) {
    for (let i = this.pool.length - 1; i >= 0; i--) {
      const s = this.pool[i];
      s.t += dt;
      const inner = s.mesh.children[0] as THREE.Mesh;
      (inner.material as THREE.ShaderMaterial).uniforms.uT.value = s.t / s.dur;
      if (s.t >= s.dur) {
        this.scene.remove(s.mesh);
        inner.geometry.dispose();
        (inner.material as THREE.Material).dispose();
        this.pool.splice(i, 1);
      }
    }
  }
}
