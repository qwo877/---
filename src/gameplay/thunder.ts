import * as THREE from 'three';
import { makeInkMaterial, inkGlobals } from '../render/inkMaterial';
import { PALETTE } from '../render/palette';
import { LAYER_FX } from '../render/postfx';
import { mulberry32 } from '../util/noise';
import type { FxRefs } from '../world/scenery2';
import { gameWorld, services, type Updatable } from './world';

/** 一團雷雲的設定：中心（雲底）、半徑；corridor = 雲道上方的雷雲（照節奏劈，可以閃） */
export interface MassSpec { c: THREE.Vector3; r: number; corridor?: boolean; }

interface Blob { x: number; y: number; z: number; s: number; }
interface Mass {
  c: THREE.Vector3; r: number; corridor: boolean;
  first: number; count: number; blobs: Blob[];
  state: 'idle' | 'charge' | 'strike' | 'fade';
  t: number; dur: number;
  dark: number; shown: number; flash: number; shownFlash: number;
  top: THREE.Vector3; bottom: THREE.Vector3;
  real: boolean; hitDone: boolean;
  next: number;
  bolt: Bolt | null; col: Column | null;
}

const CHARGE_CORRIDOR = 1.15;   // 雲道上的雷：蓄雷（由白轉黑）多久才劈
const CHARGE_INTRUDER = 0.6;    // 闖進雷海：很快就劈
const SOUND_RANGE = 90;          // 雷聲只在這距離內聽得到
const COLUMN_RANGE = 80;         // 預兆光柱只在這距離內看得到
const HIT_R = 2.3;

const cloudVert = /* glsl */ `
varying vec3 vN;
varying vec3 vC;
varying float vDist;
void main() {
  vec4 local = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    n = mat3(instanceMatrix) * n;
  #endif
  vec4 w = modelMatrix * local;
  vN = normalize(mat3(modelMatrix) * n);
  vC = vec3(1.0, 0.0, 0.0);
  #ifdef USE_INSTANCING_COLOR
    vC = instanceColor;
  #endif
  vec4 mv = viewMatrix * w;
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;
const cloudFrag = /* glsl */ `
uniform vec3 uPaper;
uniform vec3 uSunDir;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vN;
varying vec3 vC;
varying float vDist;
void main() {
  // 白雲：紙色，背光處只淡淡一階灰；蓄雷時轉成墨色（vC.r 1 → 0），雲裡閃雷光（vC.g）
  vec3 n = normalize(vN);
  float lam = dot(n, normalize(uSunDir)) * 0.5 + 0.5;
  float k = lam * 0.6 + (n.y * 0.5 + 0.5) * 0.4;
  vec3 white = uPaper * mix(0.88, 1.03, smoothstep(0.3, 0.55, k));
  vec3 ink = vec3(0.118, 0.114, 0.106);
  vec3 storm = mix(ink * 1.3, ink * 2.6, smoothstep(0.3, 0.7, k));
  float dark = 1.0 - vC.r;
  vec3 col = mix(white, storm, dark);
  col += vec3(1.0, 0.93, 0.62) * vC.g * 0.9;
  float fog = smoothstep(uFogNear, uFogFar, vDist);
  col = mix(col, uPaper, fog * (1.0 - dark * 0.6));
  gl_FragColor = vec4(col, 1.0);
}
`;

/** 白雲團的材質（實例顏色：r = 白→墨、g = 雲裡的雷光） */
export function makeCloudMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uPaper: inkGlobals.uPaper, uSunDir: inkGlobals.uSunDir, uFogNear: inkGlobals.uFogNear, uFogFar: inkGlobals.uFogFar },
    vertexShader: cloudVert, fragmentShader: cloudFrag,
  });
}

/**
 * 祥雲：一團團白雲（同雷海的雲團畫法，但不打雷），整群繞著中心慢慢飄。
 * specs：雲團中心與半徑；回傳整群（每格自己轉）。
 */
export function cloudPuffs(scene: THREE.Scene, center: THREE.Vector3, specs: { x: number; y: number; z: number; r: number }[], seed = 3, drift = 0.01) {
  const rnd = mulberry32(seed);
  const blobs: { x: number; y: number; z: number; s: number }[] = [];
  for (const sp of specs) {
    const n = 5 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * sp.r * 0.85;
      const k = 1 - d / (sp.r * 1.1);
      blobs.push({ x: sp.x - center.x + Math.cos(a) * d, y: sp.y - center.y + k * 2 + rnd(), z: sp.z - center.z + Math.sin(a) * d, s: 1.8 + rnd() * 1.6 + k * 1.6 });
    }
  }
  const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), makeCloudMaterial(), blobs.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), c = new THREE.Color(1, 0, 0);
  blobs.forEach((b, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
    sc.set(b.s, b.s * (0.42 + rnd() * 0.16), b.s * (0.85 + rnd() * 0.3));
    inst.setMatrixAt(i, m4.compose(new THREE.Vector3(b.x, b.y, b.z), q, sc));
    inst.setColorAt(i, c);
  });
  inst.frustumCulled = false;
  const g = new THREE.Group();
  g.position.copy(center);
  g.add(inst);
  scene.add(g);
  gameWorld.updatables.push({ update(dt: number) { g.rotation.y += dt * drift; } });
  return g;
}

/** 一道雷：十幾段細長方塊排成鋸齒（有墨線描邊） */
class Bolt {
  readonly group = new THREE.Group();
  private segs: THREE.Mesh[] = [];
  busy = false;
  constructor(scene: THREE.Scene, mat: THREE.Material, geo: THREE.BufferGeometry) {
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(geo, mat);
      this.segs.push(m);
      this.group.add(m);
    }
    this.group.visible = false;
    scene.add(this.group);
  }
  layout(top: THREE.Vector3, bottom: THREE.Vector3, rnd: () => number) {
    const n = 11;
    const pts: THREE.Vector3[] = [];
    const len = top.distanceTo(bottom);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const j = i === 0 || i === n ? 0 : Math.min(1.4, len * 0.03);
      pts.push(top.clone().lerp(bottom, t).add(new THREE.Vector3((rnd() - 0.5) * 2 * j, 0, (rnd() - 0.5) * 2 * j)));
    }
    const up = new THREE.Vector3(0, 1, 0);
    const place = (m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, w: number) => {
      const d = b.clone().sub(a);
      m.position.copy(a).addScaledVector(d, 0.5);
      m.quaternion.setFromUnitVectors(up, d.clone().normalize());
      m.scale.set(w, d.length(), w);
      m.visible = true;
    };
    for (let i = 0; i < n; i++) place(this.segs[i], pts[i], pts[i + 1], 0.5 - i * 0.026);
    for (let k = 0; k < 3; k++) {
      const m = this.segs[n + k];
      if (k === 2) { m.visible = false; continue; }
      const from = pts[3 + k * 3];
      const to = from.clone().add(new THREE.Vector3((rnd() - 0.5) * 7, -3 - rnd() * 4, (rnd() - 0.5) * 7));
      place(m, from, to, 0.2);
    }
  }
}

const colVert = /* glsl */ `
varying vec2 vUv;
varying float vViewZ;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;
const colFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
varying vec2 vUv;
varying float vViewZ;
void main() {
  // 預兆光柱：被山、島、雲擋住的部分不畫；兩端淡出，柱身有往下流的光紋
  float d = texture2D(tDepth, gl_FragCoord.xy / uResolution).x;
  float sceneZ = (uNear * uFar) / (uFar - d * (uFar - uNear));
  float occ = smoothstep(0.0, 1.2, sceneZ - vViewZ);
  float ends = smoothstep(0.0, 0.1, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
  float flow = 0.75 + 0.25 * sin(vUv.y * 40.0 + uTime * 14.0);
  float a = uOpacity * occ * ends * flow;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

/** 預兆光柱 */
class Column {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  busy = false;
  constructor(scene: THREE.Scene, fx: FxRefs) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: PALETTE.gold.clone() }, uOpacity: { value: 0 }, uTime: inkGlobals.uTime,
        tDepth: { value: fx.depth }, uResolution: { value: fx.resolution },
        uNear: { value: fx.camera.near }, uFar: { value: fx.camera.far },
      },
      vertexShader: colVert, fragmentShader: colFrag,
      transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 1, 18, 1, true), this.mat);
    this.mesh.layers.set(LAYER_FX);
    this.mesh.renderOrder = 30;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  place(top: THREE.Vector3, bottom: THREE.Vector3) {
    const d = bottom.clone().sub(top);
    this.mesh.position.copy(top).addScaledVector(d, 0.5);
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize().negate());
    this.mesh.scale.set(1, d.length(), 1);
  }
}

/**
 * 雷海：主峰四周的空中佈滿雷雲，只有雲道（靈環那條路）與浮島附近有空間。
 * - 平常是白雲；要打雷時慢慢轉黑、冒出點點雷光，劈下的那一下全黑，之後再慢慢褪回白色。
 * - 雲道上方的雷雲：玩家在底下時照節奏劈，會往「接下來會到的地方」劈，地上先亮起金色光柱，可以閃。
 * - 闖出雲道、進到雷海：附近的雷雲很快就追著劈，幾乎躲不掉（也就沒辦法繞路）。
 * - 遠處偶爾有雷光（只有畫面）；雷聲、閃光、光柱都只在附近才有。
 */
export class ThunderSea implements Updatable {
  private masses: Mass[] = [];
  private corridor: Mass[] = [];
  private inst: THREE.InstancedMesh;
  private bolts: Bolt[] = [];
  private cols: Column[] = [];
  private rnd = mulberry32(911);
  private intrudeCd = 0;
  private ambientCd = 1;
  private flashCd = 0;
  private hinted = false;
  private tmp = new THREE.Vector3();
  private tmpC = new THREE.Color();
  private dirty = false;

  constructor(scene: THREE.Scene, fx: FxRefs, specs: MassSpec[],
    private safe: (p: THREE.Vector3) => boolean, private inStorm: (p: THREE.Vector3) => boolean, private hintText: string) {
    // 雲團：每團 7～9 個扁圓的白雲，用同一個實例網格畫
    const blobsAll: Blob[][] = specs.map((sp) => {
      const n = 7 + Math.floor(this.rnd() * 3);
      const out: Blob[] = [];
      for (let i = 0; i < n; i++) {
        const a = this.rnd() * Math.PI * 2, d = Math.sqrt(this.rnd()) * sp.r * 0.85;
        const k = 1 - d / (sp.r * 1.1);
        out.push({ x: sp.c.x + Math.cos(a) * d, y: sp.c.y + 1 + k * 2.6 + this.rnd() * 1.4, z: sp.c.z + Math.sin(a) * d, s: 2.6 + this.rnd() * 2.2 + k * 2.2 });
      }
      return out;
    });
    const total = blobsAll.reduce((a, b) => a + b.length, 0);
    const mat = makeCloudMaterial();
    this.inst = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), mat, total);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    let k = 0;
    specs.forEach((sp, i) => {
      const first = k;
      for (const b of blobsAll[i]) {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.rnd() * 6.28);
        sc.set(b.s, b.s * (0.42 + this.rnd() * 0.16), b.s * (0.85 + this.rnd() * 0.3));
        this.inst.setMatrixAt(k, m4.compose(new THREE.Vector3(b.x, b.y, b.z), q, sc));
        this.inst.setColorAt(k, this.tmpC.setRGB(1, 0, 0));
        k++;
      }
      const m: Mass = {
        c: sp.c.clone(), r: sp.r, corridor: !!sp.corridor, first, count: k - first, blobs: blobsAll[i],
        state: 'idle', t: 0, dur: 0, dark: 0, shown: 0, flash: 0, shownFlash: 0, top: new THREE.Vector3(), bottom: new THREE.Vector3(),
        real: false, hitDone: false, next: 1 + this.rnd() * 1.5, bolt: null, col: null,
      };
      this.masses.push(m);
      if (m.corridor) this.corridor.push(m);
    });
    this.inst.instanceMatrix.needsUpdate = true;
    this.inst.instanceColor!.needsUpdate = true;
    this.inst.frustumCulled = false;
    scene.add(this.inst);
    const boltMat = makeInkMaterial({ base: '#fff4cc', accent: 1, emissive: 1.0, stroke: 0 });
    const boltGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 5; i++) this.bolts.push(new Bolt(scene, boltMat, boltGeo));
    for (let i = 0; i < 3; i++) this.cols.push(new Column(scene, fx));
    gameWorld.updatables.push(this);
  }

  private covers(m: Mass, p: THREE.Vector3) {
    return Math.hypot(p.x - m.c.x, p.z - m.c.z) < m.r + 5 && p.y < m.c.y + 2 && p.y > m.c.y - 55;
  }

  /** 開始蓄雷：real = 會打到玩家（目標是玩家接下來的位置），否則雷落在雲底下隨便一處 */
  private charge(m: Mass, dur: number, real: boolean) {
    const p = services.playerPos;
    m.state = 'charge';
    m.t = 0;
    m.dur = dur;
    m.real = real;
    m.hitDone = false;
    if (real) {
      const v = services.playerVel;
      const tx = p.x + v.x * dur, tz = p.z + v.z * dur, ty = p.y + 0.9 + Math.max(-4, Math.min(4, v.y * dur * 0.5));
      // 雷從雲底往目標劈；雲不在正上方時就斜斜劈過來
      m.top.set(m.c.x + (tx - m.c.x) * 0.6, m.c.y, m.c.z + (tz - m.c.z) * 0.6);
      m.bottom.set(tx, ty, tz).addScaledVector(this.tmp.set(tx - m.top.x, ty - m.top.y, tz - m.top.z).normalize(), 12);
    } else {
      const a = this.rnd() * Math.PI * 2, d = Math.sqrt(this.rnd()) * m.r;
      m.top.set(m.c.x + Math.cos(a) * d, m.c.y, m.c.z + Math.sin(a) * d);
      m.bottom.copy(m.top).y -= 30 + this.rnd() * 20;
    }
    // 預兆光柱（只給會打到人的雷，而且在附近才畫）
    if (real && p.distanceTo(m.bottom) < COLUMN_RANGE) {
      const col = this.cols.find((c) => !c.busy);
      if (col) { col.busy = true; m.col = col; col.place(m.top, m.bottom); col.mesh.visible = true; col.mat.uniforms.uOpacity.value = 0; }
    }
    const d = p.distanceTo(m.c);
    if (d < 45) services.sfx('rumbleFar', Math.max(0.15, 1 - d / 45) * (real ? 1 : 0.5));
  }

  private strike(m: Mass) {
    m.state = 'strike';
    m.t = 0;
    if (m.corridor) m.next = 0.5 + this.rnd() * 0.9;
    const bolt = this.bolts.find((b) => !b.busy);
    if (bolt) { bolt.busy = true; m.bolt = bolt; bolt.layout(m.top, m.bottom, this.rnd); bolt.group.visible = true; }
    if (m.col) { m.col.mesh.visible = false; m.col.busy = false; m.col = null; }
    const p = services.playerPos;
    const d = segDist(m.top, m.bottom, this.tmp.copy(p).setY(p.y + 0.9));
    if (d < SOUND_RANGE) services.sfx('thunder', Math.pow(1 - d / SOUND_RANGE, 1.5) * (m.real ? 1 : 0.6));
    if (m.real && d < 30) {
      if (this.flashCd <= 0) { services.flash(0.5 * (1 - d / 30)); this.flashCd = 1.2; }
      services.shake(0.35 * (1 - d / 30));
    }
    if (d < 120) services.burst(m.bottom.clone().lerp(m.top, 0.2), 14, { color: PALETTE.gold, speed: 5, size: 0.1, grav: 2, life: 0.4 });
    this.checkHit(m);
  }

  private checkHit(m: Mass) {
    if (!m.real || m.hitDone) return;
    const p = services.playerPos;
    if (segDist(m.top, m.bottom, this.tmp.copy(p).setY(p.y + 0.9)) < HIT_R) {
      m.hitDone = true;
      const dx = p.x - m.bottom.x, dz = p.z - m.bottom.z, l = Math.hypot(dx, dz) || 1;
      services.struck(new THREE.Vector3(dx / l, 0, dz / l));
    }
  }

  /** 雲團表面一點（雷光從這裡冒出來） */
  private surfacePoint(m: Mass, out: THREE.Vector3) {
    const b = m.blobs[Math.floor(this.rnd() * m.blobs.length)];
    const a = this.rnd() * Math.PI * 2, e = (this.rnd() - 0.3) * 1.2;
    return out.set(b.x + Math.cos(a) * Math.cos(e) * b.s * 1.02, b.y + Math.sin(e) * b.s * 0.5, b.z + Math.sin(a) * Math.cos(e) * b.s * 1.02);
  }

  private step(m: Mass, dt: number) {
    m.t += dt;
    const p = services.playerPos;
    if (m.state === 'charge') {
      const k = Math.min(1, m.t / m.dur);
      m.dark = Math.max(m.dark, 0.85 * k * k);
      // 點點雷光：越接近劈下越密（雲裡一閃＋雲面迸出的光點）
      if (p.distanceTo(m.c) < 170) {
        if (this.rnd() < dt * (2 + 9 * k)) m.flash = 0.5 + this.rnd() * 0.5;
        if (this.rnd() < dt * (8 + 34 * k)) services.burst(this.surfacePoint(m, this.tmp), 1, { color: '#fff3c4', speed: 0.3, size: 0.7 + this.rnd() * 0.6, grav: 0, life: 0.12 });
      }
      if (m.col) {
        const fade = 1 - THREE.MathUtils.smoothstep(p.distanceTo(m.bottom), COLUMN_RANGE - 25, COLUMN_RANGE);
        m.col.mat.uniforms.uOpacity.value = THREE.MathUtils.smoothstep(k, 0.2, 0.9) * 0.32 * fade;
      }
      if (m.t >= m.dur) this.strike(m);
    } else if (m.state === 'strike') {
      m.dark = 1;
      m.flash = m.t < 0.08 ? 1 : m.flash;
      if (m.bolt) m.bolt.group.visible = m.t < 0.07 || (m.t > 0.11 && m.t < 0.22);
      if (m.t < 0.2) this.checkHit(m);
      if (m.t > 0.32) {
        if (m.bolt) { m.bolt.group.visible = false; m.bolt.busy = false; m.bolt = null; }
        m.state = 'fade';
        m.t = 0;
      }
    } else if (m.state === 'fade') {
      m.dark = Math.max(0, 1 - m.t / 1.6);
      if (m.t >= 1.6) { m.state = 'idle'; m.dark = 0; }
    }
    m.flash = Math.max(0, m.flash - dt * 9);
    if (Math.abs(m.dark - m.shown) > 0.01 || Math.abs(m.flash - m.shownFlash) > 0.02) {
      m.shown = m.dark;
      m.shownFlash = m.flash;
      this.tmpC.setRGB(1 - m.dark * 0.95, m.flash, 0);
      for (let i = 0; i < m.count; i++) this.inst.setColorAt(m.first + i, this.tmpC);
      this.dirty = true;
    }
  }

  update(dt: number) {
    const p = services.playerPos;
    this.flashCd -= dt;
    // 雲道上方的雷雲：玩家在底下就照節奏劈
    for (const m of this.corridor) {
      if (m.state !== 'idle' && m.state !== 'fade') continue;
      m.next -= dt;
      if (m.next <= 0 && this.covers(m, p)) this.charge(m, CHARGE_CORRIDOR, true);
    }
    // 闖進雷海：最近的雷雲很快就追著劈
    this.intrudeCd -= dt;
    if (this.inStorm(p) && !this.safe(p)) {
      if (!this.hinted) { this.hinted = true; services.hint(this.hintText, 6); }
      if (this.intrudeCd <= 0) {
        let best: Mass | null = null, bd = Infinity;
        for (const m of this.masses) {
          if (m.state !== 'idle' || m.corridor) continue;
          const d = Math.hypot(m.c.x - p.x, m.c.z - p.z) + Math.max(0, p.y - m.c.y) * 2;
          if (d < bd) { bd = d; best = m; }
        }
        if (best && bd < 60) { this.charge(best, CHARGE_INTRUDER, true); this.intrudeCd = 0.95 + this.rnd() * 0.3; }
      }
    }
    // 遠處的雷光（只有畫面；聲音隨距離）
    this.ambientCd -= dt;
    if (this.ambientCd <= 0 && p.y > 150) {
      this.ambientCd = 0.8 + this.rnd() * 1.6;
      for (let tries = 0; tries < 6; tries++) {
        const m = this.masses[Math.floor(this.rnd() * this.masses.length)];
        const d = Math.hypot(m.c.x - p.x, m.c.z - p.z);
        if (m.state === 'idle' && !m.corridor && d > 35 && d < 170) { this.charge(m, 1.0 + this.rnd() * 0.6, false); break; }
      }
    }
    for (const m of this.masses) if (m.state !== 'idle') this.step(m, dt);
    if (this.dirty) { this.inst.instanceColor!.needsUpdate = true; this.dirty = false; }
  }
}

function segDist(a: THREE.Vector3, b: THREE.Vector3, p: THREE.Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const l2 = abx * abx + aby * aby + abz * abz;
  let t = l2 > 0 ? ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(a.x + abx * t - p.x, a.y + aby * t - p.y, a.z + abz * t - p.z);
}
