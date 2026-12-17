import * as THREE from 'three';

export type AttackKind = 'light' | 'heavy' | 'air' | 'plunge' | 'qi';

/** 招式命中資訊 */
export interface AttackInfo {
  kind: AttackKind;
  power: number;            // 輕擊 0.3–0.5，重擊 0.6–1
  dir: THREE.Vector3;       // 攻擊方向（水平）
  point: THREE.Vector3;     // 命中點
}

/** 可被招式打到的機關 */
export interface Hittable {
  hitPoint: THREE.Vector3;
  hitRadius: number;
  /** 劍氣可以鎖定的遠處目標（靈鼓等）；鎖定時準星會套在它身上 */
  ranged?: boolean;
  /** 回傳 true 代表確實命中（觸發頓幀與特效）；solid = 打在硬物上（重擊可破） */
  onHit(a: AttackInfo): { hit: boolean; solid?: boolean; bounce?: number };
}

/** 可按 E 互動的物件 */
export interface Interactable {
  pos: THREE.Vector3;
  radius: number;
  prompt: string;
  enabled: boolean;
  onInteract(): void;
}

export interface Updatable {
  update(dt: number): void;
}

/** 機關需要的外部服務（由 main 注入：特效、音效、提示、存檔點） */
import type { Shot } from '../camera/director';

export const services = {
  burst: (_at: THREE.Vector3, _n: number, _opts?: Record<string, unknown>) => {},
  sfx: (_name: string, _power?: number) => {},
  toast: (_text: string) => {},
  hint: (_text: string, _seconds?: number) => {},
  shake: (_amount: number) => {},
  checkpoint: (_id: string, _pos: THREE.Vector3, _yaw: number) => {},
  dialogue: (_speaker: string, _lines: string[], _onDone?: () => void) => {},
  chapterClear: (_chapter?: number) => {},
  chapterEnter: (_chapter: number) => {},
  breakthrough: (_kind: 'lianqi' | 'dash' | 'zhuji') => {},
  obtainSword: () => {},
  addEnergy: (_v: number) => {},
  refreshAir: () => {},
  playerPos: new THREE.Vector3(),
  /** 玩家腳下的碰撞體（碎板判斷用） */
  playerGround: null as unknown,
  /** 這一格的風（陣風區寫入，main 每格交給角色後歸零） */
  wind: new THREE.Vector3(),
  /** 這一格是否禁止御劍（罡風、仙門結界寫入，main 每格交給角色後歸零） */
  noFly: false,
  noFlyText: '',
  /** 玩家目前的速度與是否在御劍（天雷瞄準、靈環判定用） */
  playerVel: new THREE.Vector3(),
  playerFlying: false,
  /** 天雷劈中：把人從飛劍上打下來（dir = 水平擊退方向） */
  struck: (_dir: THREE.Vector3) => {},
  /** 穿過靈環：補靈力；up > 0 時往上托一把；tag 標記是哪一組環（成就用） */
  ringPass: (_up: number, _tag?: string) => {},
  /** 畫面閃一下（天雷） */
  flash: (_amount: number) => {},
  /** 叩開仙門之後：結局 */
  ending: () => {},
  /** 演出鏡頭（id 有給就只播一次）；回傳是否真的播了 */
  cine: (_shot: Shot, _id?: string): boolean => false,
  /** 成就：直接達成／累計一筆（stat 名稱見 core/achievements.ts） */
  achieve: (_id: string) => {},
  stat: (_name: string, _key?: string) => {},
  /** 彩蛋：讀一首製作者的詩（村口石碑或散在山裡的五首；id 見 core/poems.ts） */
  poem: (_id: string) => {},
};

/** 關卡中的機關登記處 */
export const gameWorld = {
  hittables: [] as Hittable[],
  interactables: [] as Interactable[],
  updatables: [] as Updatable[],
  clear() {
    this.hittables.length = 0;
    this.interactables.length = 0;
    this.updatables.length = 0;
  },
};
