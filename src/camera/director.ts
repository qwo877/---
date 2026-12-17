import * as THREE from 'three';

/** 一個鏡頭關鍵格：第 t 秒時鏡頭在 eye、看著 look */
export interface ShotKey { t: number; eye: THREE.Vector3; look: THREE.Vector3; }
export interface Shot {
  keys: ShotKey[];
  /** 下方黑邊上的字 */
  caption?: string;
  /** 隨時間換句的字幕：[第幾秒, 字] */
  captions?: [number, string][];
  /** 鏡頭結束（或被跳過）時 */
  onEnd?: () => void;
  /** 期間時間流速（慢動作）；預設 1 */
  timeScale?: number;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const _e = new THREE.Vector3(), _l = new THREE.Vector3(), _q = new THREE.Quaternion();

/**
 * 演出鏡頭：接管鏡頭沿關鍵格移動（Catmull-Rom 平滑、頭尾緩入緩出），上下黑邊、字幕；
 * 結束後花一小段時間把鏡頭拉回跟隨鏡頭。期間角色不動（世界照常運轉）。按空白鍵／E／左鍵可跳過。
 */
export class Director {
  private shot: Shot | null = null;
  private t = 0;
  private dur = 0;
  private eyeCurve: THREE.CatmullRomCurve3 | null = null;
  private lookCurve: THREE.CatmullRomCurve3 | null = null;
  // 結束後拉回跟隨鏡頭
  private blend = 0;
  private fromPos = new THREE.Vector3();
  private fromQuat = new THREE.Quaternion();
  private played = new Set<string>();

  constructor(private camera: THREE.PerspectiveCamera, private hud: HTMLElement, private caption: HTMLElement) {}

  get active() { return this.shot !== null; }
  /** 開頭半秒內不給跳過（按下開始的那一下不算） */
  get canSkip() { return this.shot !== null && this.t > 0.5; }
  private capIdx = -1;
  get timeScale() { return this.shot?.timeScale ?? 1; }

  /** 播放；id 有給的話同一個鏡頭只播一次 */
  play(shot: Shot, id?: string) {
    if (id) {
      if (this.played.has(id)) return false;
      this.played.add(id);
    }
    if (this.shot) this.finish();
    this.shot = shot;
    this.t = 0;
    this.dur = shot.keys[shot.keys.length - 1].t;
    const keys = shot.keys.length === 1 ? [shot.keys[0], shot.keys[0]] : shot.keys;
    this.eyeCurve = new THREE.CatmullRomCurve3(keys.map((k) => k.eye.clone()), false, 'centripetal');
    this.lookCurve = new THREE.CatmullRomCurve3(keys.map((k) => k.look.clone()), false, 'centripetal');
    this.hud.classList.add('cine');
    this.caption.textContent = shot.caption ?? '';
    this.caption.classList.remove('cap-in');
    this.capIdx = -1;
    return true;
  }

  skip() { if (this.shot) this.finish(); }

  private finish() {
    const s = this.shot!;
    this.shot = null;
    this.fromPos.copy(this.camera.position);
    this.fromQuat.copy(this.camera.quaternion);
    this.blend = 0.0001;
    this.hud.classList.remove('cine');
    this.caption.classList.remove('cap-in');
    s.onEnd?.();
  }

  /** 演出中就擺好鏡頭並回傳 true（這一格不必跑跟隨鏡頭） */
  update(dt: number): boolean {
    if (!this.shot) return false;
    this.t += dt;
    const keys = this.shot.keys;
    const tt = Math.min(this.t, this.dur);
    // 時間 → 曲線參數：先找所在的段落，再整體緩入緩出
    let u = 0;
    if (keys.length > 1) {
      const te = smooth(this.dur > 0 ? tt / this.dur : 1) * this.dur;
      let i = 0;
      while (i < keys.length - 2 && te > keys[i + 1].t) i++;
      const span = keys[i + 1].t - keys[i].t;
      u = (i + (span > 0 ? THREE.MathUtils.clamp((te - keys[i].t) / span, 0, 1) : 1)) / (keys.length - 1);
    }
    this.eyeCurve!.getPoint(u, _e);
    this.lookCurve!.getPoint(u, _l);
    this.camera.position.copy(_e);
    this.camera.lookAt(_l);
    const caps = this.shot.captions;
    if (caps) {
      let ci = -1;
      while (ci < caps.length - 1 && this.t >= caps[ci + 1][0]) ci++;
      if (ci !== this.capIdx) {
        this.capIdx = ci;
        this.caption.textContent = ci >= 0 ? caps[ci][1] : '';
        // 每換一句就重新淡入
        this.caption.classList.remove('cap-in');
        void this.caption.offsetWidth;
        this.caption.classList.add('cap-in');
      }
    }
    if (this.t >= this.dur) this.finish();
    return true;
  }

  /** 跟隨鏡頭擺好之後呼叫：剛結束的演出把鏡頭平順地交還 */
  afterFollow(dt: number) {
    if (this.blend <= 0) return;
    this.blend += dt / 0.8;
    if (this.blend >= 1) { this.blend = 0; return; }
    const k = smooth(this.blend);
    this.camera.position.lerpVectors(this.fromPos, this.camera.position, k);
    _q.copy(this.camera.quaternion);
    this.camera.quaternion.slerpQuaternions(this.fromQuat, _q, k);
  }
}

/** 繞著某點轉半圈的鏡頭（境界突破、得劍） */
export function orbitShot(center: THREE.Vector3, yaw: number, o: { dur?: number; radius?: number; from?: number; to?: number; h0?: number; h1?: number; lookY?: number; caption?: string; onEnd?: () => void } = {}): Shot {
  const dur = o.dur ?? 3.2, r = o.radius ?? 4.2;
  const from = o.from ?? -0.9, to = o.to ?? 0.9, h0 = o.h0 ?? 1.2, h1 = o.h1 ?? 2.6;
  const keys: ShotKey[] = [];
  const n = 5;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    const a = yaw + from + (to - from) * f;
    const rr = r * (1.15 - 0.25 * f);
    keys.push({
      t: dur * f,
      eye: new THREE.Vector3(center.x + Math.sin(a) * rr, center.y + h0 + (h1 - h0) * f, center.z + Math.cos(a) * rr),
      look: new THREE.Vector3(center.x, center.y + (o.lookY ?? 1.3), center.z),
    });
  }
  return { keys, caption: o.caption, onEnd: o.onEnd };
}

/** 簡寫：[t, eye xyz, look xyz] */
export function shot(keys: [number, number, number, number, number, number, number][], extra: Omit<Shot, 'keys'> = {}): Shot {
  return { ...extra, keys: keys.map(([t, ex, ey, ez, lx, ly, lz]) => ({ t, eye: new THREE.Vector3(ex, ey, ez), look: new THREE.Vector3(lx, ly, lz) })) };
}
