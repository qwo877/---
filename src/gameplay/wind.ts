import * as THREE from 'three';
import { smoothstep } from '../util/noise';
import { WindStreaks } from '../fx/windFx';
import type { FxRefs } from '../world/scenery2';
import { gameWorld, services, type Updatable } from './world';

export interface GustTiming {
  /** 無風 */ calm: number;
  /** 預兆：風聲漸起、風痕出現，幾乎不推人 */ warn: number;
  /** 陣風 */ gust: number;
  /** 最強時把人往下風處推的速度（m/s） */ strength: number;
}

/**
 * 山谷陣風：在盒子範圍內一陣一陣把人往下風處推。
 * 風起前先有風聲與風痕；站定不動（不按方向）會壓低身子站穩，或朝風來的方向頂著走。
 */
export class WindGust implements Updatable {
  private t = 0;
  private hinted = false;
  readonly streaks: WindStreaks;
  /** 目前推力 0..1 */
  level = 0;
  active = true;

  constructor(scene: THREE.Scene, private min: THREE.Vector3, private max: THREE.Vector3, private dir: THREE.Vector3,
    fx: FxRefs, private o: GustTiming = { calm: 2.6, warn: 0.9, gust: 1.8, strength: 4.2 }, private hintText = '') {
    this.dir = dir.clone().setY(0).normalize();
    // 風痕的盒子：比作用範圍更寬，從上風處十幾公尺外吹過來
    const ax = new THREE.Vector3(this.dir.z, 0, -this.dir.x);
    const cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2;
    const halfW = Math.abs(ax.x) * (max.x - min.x) / 2 + Math.abs(ax.z) * (max.z - min.z) / 2 + 4;
    const origin = new THREE.Vector3(cx, min.y + 2, cz).addScaledVector(ax, -halfW).addScaledVector(this.dir, -16);
    this.streaks = new WindStreaks(80, origin, this.dir, new THREE.Vector3(halfW * 2, max.y - min.y - 2, 30), fx);
    scene.add(this.streaks.mesh);
    gameWorld.updatables.push(this);
  }

  private inside(p: THREE.Vector3) {
    return p.x > this.min.x && p.x < this.max.x && p.y > this.min.y && p.y < this.max.y && p.z > this.min.z && p.z < this.max.z;
  }

  update(dt: number) {
    const { calm, warn, gust, strength } = this.o;
    const prev = this.t;
    this.t = (this.t + dt) % (calm + warn + gust);
    const t = this.t;
    let push = 0, vis = 0;
    if (t >= calm && t < calm + warn) {
      const k = (t - calm) / warn;
      push = 0.04 * k;
      vis = 0.4 * k;
    } else if (t >= calm + warn) {
      const g = t - calm - warn;
      push = smoothstep(0, 0.35, g) * (1 - smoothstep(gust - 0.5, gust, g));
      vis = Math.max(0.4, push) * (1 - smoothstep(gust - 0.45, gust, g));
    }
    if (!this.active) { push = 0; vis = 0; }
    this.level = push;
    this.streaks.strength = vis;

    const p = services.playerPos;
    const inside = this.inside(p);
    const dist = Math.max(this.min.x - p.x, p.x - this.max.x, this.min.z - p.z, p.z - this.max.z, 0);
    if (this.active && dist < 9 && prev < calm && t >= calm) services.sfx('gust', 1 - dist / 14);
    if (!inside || !this.active) return;
    if (!this.hinted && this.hintText) { this.hinted = true; services.hint(this.hintText, 7); }
    if (prev < calm + warn && t >= calm + warn) services.shake(0.12);
    services.wind.set(this.dir.x * strength * push, 0, this.dir.z * strength * push);
  }
}
