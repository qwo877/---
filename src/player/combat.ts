import * as THREE from 'three';
import type { Input } from '../core/input';
import type { PlayerController } from './controller';
import { gameWorld, type Hittable, type AttackKind } from '../gameplay/world';

export type PoseKind = 'none' | 'light1' | 'light2' | 'light3' | 'charge' | 'heavy' | 'airslash' | 'plunge' | 'qi';
export interface CombatPose { kind: PoseKind; t: number; charge: number; }

interface Swing { kind: PoseKind; dur: number; act0: number; act1: number; lunge: number; radius: number; power: number; }

const LIGHT: Swing[] = [
  { kind: 'light1', dur: 0.34, act0: 0.08, act1: 0.22, lunge: 3.2, radius: 1.05, power: 0.35 },
  { kind: 'light2', dur: 0.34, act0: 0.08, act1: 0.22, lunge: 3.2, radius: 1.05, power: 0.35 },
  { kind: 'light3', dur: 0.48, act0: 0.14, act1: 0.3, lunge: 5.0, radius: 1.25, power: 0.5 },
];
const AIRSLASH: Swing = { kind: 'airslash', dur: 0.32, act0: 0.04, act1: 0.22, lunge: 0, radius: 1.3, power: 0.4 };
const CHARGE_TIME = 0.8;
const MIN_CHARGE = 0.18;

export interface CombatEvents {
  onSwing?: (kind: PoseKind, power: number) => void;
  onHit?: (target: Hittable, point: THREE.Vector3, kind: AttackKind, power: number, solid: boolean) => void;
  onChargeFull?: () => void;
  onPlunge?: () => void;
}

/** 招式：地面三連擊、蓄力重擊；空中斬（滯空）、下劈（彈跳） */
export class Combat {
  pose: CombatPose = { kind: 'none', t: 0, charge: 0 };
  private swing: Swing | null = null;
  private swingT = 0;
  private comboIndex = 0;
  private queued = false;
  private recover = 0;
  private charging = false;
  private charge = 0;
  private chargeFullFired = false;
  private hitThisSwing = new Set<Hittable>();
  private center = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private airSlashLeft = 1;
  private plungeHits = new Set<Hittable>();

  constructor(private player: PlayerController, private events: CombatEvents = {}) {}

  get busy() { return this.swing !== null || this.charging; }

  /** 發劍氣的揮劍姿勢（地面、空中、劍上都可以；傷害由劍氣本身判定） */
  castQi() {
    this.charging = false;
    this.queued = false;
    this.swing = { kind: 'qi', dur: 0.3, act0: 9, act1: 9, lunge: 0, radius: 0, power: 0 };
    this.swingT = 0;
    this.hitThisSwing.clear();
  }

  update(dt: number, input: Input, enabled: boolean) {
    const p = this.player;
    this.recover = Math.max(0, this.recover - dt);
    const onGround = enabled && p.state === 'ground';
    const inAir = enabled && p.state === 'air' && p.abilities.airAttack;
    if (p.state !== 'air') this.airSlashLeft = 1;
    if (!p.plunging) this.plungeHits.clear();

    // ── 空中 ──
    if (inAir && !p.plunging) {
      if (input.wasPressed('Mouse2') && p.startPlunge()) {
        this.swing = null;
        this.charging = false;
        this.events.onPlunge?.();
      } else if (input.wasPressed('Mouse0') && !this.swing && this.airSlashLeft > 0) {
        this.airSlashLeft--;
        p.airHang(0.3);
        this.start(AIRSLASH);
      }
    }
    if (p.plunging) this.detectPlunge();

    // ── 地面：蓄力重擊 ──
    if (onGround && !this.swing && input.wasPressed('Mouse2')) {
      this.charging = true;
      this.charge = 0;
      this.chargeFullFired = false;
    }
    if (this.charging) {
      if (!onGround) this.charging = false;
      else {
        this.charge = Math.min(1, this.charge + dt / CHARGE_TIME);
        if (this.charge >= 1 && !this.chargeFullFired) { this.chargeFullFired = true; this.events.onChargeFull?.(); }
        if (!input.isDown('Mouse2')) {
          this.charging = false;
          const power = 0.6 + 0.4 * Math.max(0, (this.charge - MIN_CHARGE) / (1 - MIN_CHARGE));
          this.start({ kind: 'heavy', dur: 0.5, act0: 0.12, act1: 0.26, lunge: 4 + this.charge * 4, radius: 1.45, power });
        }
      }
    }

    // ── 地面：三連擊 ──
    if (input.wasPressed('Mouse0') && onGround && !this.charging) {
      if (!this.swing && this.recover <= 0) {
        this.comboIndex = 0;
        this.start(LIGHT[0]);
      } else if (this.swing && this.swing.kind.startsWith('light') && this.swingT > this.swing.act0) {
        this.queued = true;
      }
    }

    if (this.swing) {
      const s = this.swing;
      this.swingT += dt;
      const t = this.swingT / s.dur;
      if (this.swingT >= s.act0 && this.swingT <= s.act1) this.detectHits(s);
      if (this.queued && t > 0.6 && s.kind.startsWith('light') && this.comboIndex < 2) {
        this.queued = false;
        this.comboIndex++;
        this.start(LIGHT[this.comboIndex]);
      } else if (t >= 1) {
        if (s.kind === 'light3' || s.kind === 'heavy') this.recover = 0.22;
        this.swing = null;
        this.queued = false;
      }
      const stillValid = s.kind === 'qi' ? enabled : s.kind === 'airslash' ? enabled && p.state === 'air' : onGround;
      if (!stillValid && this.swing) { this.swing = null; this.queued = false; }
    }

    if (p.plunging) this.pose = { kind: 'plunge', t: 0, charge: 0 };
    else if (this.swing) this.pose = { kind: this.swing.kind, t: Math.min(1, this.swingT / this.swing.dur), charge: this.charge };
    else if (this.charging) this.pose = { kind: 'charge', t: 0, charge: this.charge };
    else this.pose = { kind: 'none', t: 0, charge: 0 };
    const airSwing = this.swing?.kind === 'airslash';
    const qiSwing = this.swing?.kind === 'qi';
    p.moveScale = this.swing ? (qiSwing ? 0.9 : airSwing ? 0.85 : 0.12) : this.charging ? 0.25 : 1;
    p.lockFacing = this.swing !== null && !airSwing;
  }

  private start(s: Swing) {
    this.swing = s;
    this.swingT = 0;
    this.queued = false;
    this.hitThisSwing.clear();
    if (s.lunge > 0) this.player.lunge(s.lunge);
    this.events.onSwing?.(s.kind, s.power);
  }

  private detectHits(s: Swing) {
    const p = this.player;
    this.dir.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    this.center.copy(p.pos).addScaledVector(this.dir, 1.0).y += 1.0;
    const kind: AttackKind = s.kind === 'heavy' ? 'heavy' : s.kind === 'airslash' ? 'air' : 'light';
    for (const h of gameWorld.hittables) {
      if (this.hitThisSwing.has(h)) continue;
      if (this.center.distanceTo(h.hitPoint) > s.radius + h.hitRadius) continue;
      this.hitThisSwing.add(h);
      const point = h.hitPoint.clone().lerp(this.center, 0.5);
      const r = h.onHit({ kind, power: s.power, dir: this.dir.clone(), point });
      if (r.bounce) p.bounce(r.bounce);
      if (r.hit) this.events.onHit?.(h, point, kind, s.power, !!r.solid);
    }
  }

  /** 下劈途中：腳下的東西（靈燈、木蓋）被劈中 */
  private detectPlunge() {
    const p = this.player;
    this.center.copy(p.pos);
    this.center.y += 0.1;
    this.dir.set(0, -1, 0);
    for (const h of gameWorld.hittables) {
      if (this.plungeHits.has(h)) continue;
      const dx = h.hitPoint.x - this.center.x, dz = h.hitPoint.z - this.center.z;
      const dy = h.hitPoint.y - this.center.y;
      if (Math.hypot(dx, dz) > 0.9 + h.hitRadius || dy > 0.9 || dy < -1.6) continue;
      this.plungeHits.add(h);
      const point = h.hitPoint.clone().lerp(this.center, 0.5);
      const r = h.onHit({ kind: 'plunge', power: 0.9, dir: this.dir.clone(), point });
      if (r.bounce) p.bounce(r.bounce);
      if (r.hit) this.events.onHit?.(h, point, 'plunge', 0.9, !!r.solid);
      if (r.bounce) break;
    }
  }

  /** 下劈落地的震波：周圍 1.8 內的機關受到一擊 */
  plungeShockwave() {
    const p = this.player;
    for (const h of gameWorld.hittables) {
      if (h.hitPoint.distanceTo(p.pos) > 1.8 + h.hitRadius) continue;
      const dir = h.hitPoint.clone().sub(p.pos).setY(0).normalize();
      const r = h.onHit({ kind: 'plunge', power: 0.9, dir, point: h.hitPoint.clone() });
      if (r.hit) this.events.onHit?.(h, h.hitPoint, 'plunge', 0.9, !!r.solid);
    }
  }
}
