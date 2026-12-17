import * as THREE from 'three';
import type { Input } from '../core/input';
import { groundInfo, pushOut, ceilingAt, findLedge, findRunWall, type WallHit } from '../world/colliders';
import { terrainNormal, standNormal, terrainHeight, clampPlayArea } from '../world/terrain';

const WALK = 6.0;
const SPRINT = 10.5;
const ACCEL_GROUND = 60;
const ACCEL_AIR = 18;
const JUMP_V = 8.2;
const DOUBLE_JUMP_V = 8.0;
const GRAVITY = 24;
const FALL_MULT = 1.45;
const COYOTE = 0.12;
const BUFFER = 0.14;
const RADIUS = 0.32;
const HEIGHT = 1.7;
const STEEP_NY = 0.64;
const HANG_DROP = 1.72;
const MANTLE_TIME = 0.34;
const VAULT_TIME = 0.22;
const DASH_SPEED = 17;
const DASH_TIME = 0.2;
const WALLRUN_SPEED = 10;
const WALLRUN_TIME = 1.1;
const CLING_TIME = 1.6;
const PLUNGE_V = -26;
// 踏劍：空中短按 F，腳下召出飛劍站一下（可再跳）；長按就御劍飛行
const STEP_TIME = 1.1;
const STEP_JUMP_V = 8.8;
const HOLD_TO_FLY = 0.22;
const FLY_SPEED = 14;
const FLY_BOOST = 24;
const FLY_UP = 7;
const FLY_DOWN = -10;
const FLY_SINK = -1.2;
/** 御劍耗靈（每秒）：平飛、往上、疾飛 */
const FLY_DRAIN = 6, FLY_UP_DRAIN = 7, FLY_BOOST_DRAIN = 20;
export const COST = { doubleJump: 20, dash: 25, swordStep: 20, takeoff: 15 };

export type MoveState = 'ground' | 'air' | 'ledge' | 'mantle' | 'wallrun' | 'swordstep' | 'fly';
export interface Abilities {
  doubleJump: boolean; wallRun: boolean; airAttack: boolean; airDash: boolean;
  swordQi: boolean; swordStep: boolean; swordFly: boolean;
}
export type FlyEnd = 'manual' | 'energy' | 'land' | 'blocked' | 'struck';

export interface ControllerEvents {
  onLand?: (impact: number) => void;
  onJump?: () => void;
  onDoubleJump?: () => void;
  onDash?: () => void;
  onWallRun?: () => void;
  onWallJump?: () => void;
  onPlungeLand?: (impact: number) => void;
  onGrab?: () => void;
  onMantle?: () => void;
  onFall?: () => void;
  onNoEnergy?: () => void;
  onSwordStep?: () => void;
  onSwordJump?: () => void;
  onFlyStart?: () => void;
  onFlyEnd?: (why: FlyEnd) => void;
}

/** 角色控制：走跑跳、抓邊翻越、陡坡、二段跳、瞬影、壁行／蹬牆、下劈彈跳、踏劍、御劍飛行、靈力 */
export class PlayerController {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = Math.PI;
  state: MoveState = 'air';
  sprinting = false;
  sliding = false;
  turnRate = 0;
  moveScale = 1;
  lockFacing = false;
  killY = -12;
  abilities: Abilities = { doubleJump: false, wallRun: false, airAttack: false, airDash: false, swordQi: false, swordStep: false, swordFly: false };
  energy = 100;
  readonly maxEnergy = 100;
  airJumpsLeft = 0;
  airDashLeft = 0;
  /** 二段跳翻身動畫進度 0..1（-1 = 沒有） */
  flip = -1;
  dashT = 0;
  hangT = 0;
  plunging = false;
  /** 壁行：牆在角色哪一側（+1 右、-1 左、0 = 貼牆） */
  wallSide = 0;
  /** 外力風（m/s，水平）：地面與空中都會被帶著走；站定不動時只剩一點點 */
  readonly wind = new THREE.Vector3();
  /** 頂風站穩的程度 0..1（動畫用） */
  brace = 0;
  /** 這一格不能御劍（罡風、仙門結界） */
  flyBlocked = false;
  /** 這次離地還能踏劍幾次 */
  stepsLeft = 2;
  /** 御劍時的側傾（動畫用，-1..1） */
  bank = 0;
  /** 踏劍站了多久 */
  stepT = 0;
  private fHold = 0;
  private summonCd = 0;
  private flyT = 0;
  private ringT = 0;
  private coyote = 0;
  private buffer = 0;
  private wish = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private facing = new THREE.Vector3();
  private ledge = { top: 0, x: 0, z: 0 };
  private mantleFrom = new THREE.Vector3();
  private mantleTo = new THREE.Vector3();
  private mantleT = 0;
  private mantleDur = MANTLE_TIME;
  private grabCooldown = 0;
  private wallCooldown = 0;
  private n = new THREE.Vector3();
  private slideDir = new THREE.Vector3();
  private onTerrain = true;
  private wall: WallHit = { nx: 0, nz: 0, c: null, dist: 0 };
  private wallAlong = new THREE.Vector3();
  private wallT = 0;
  private cling = false;
  private sinceFlat = 0;
  private noCut = 0;

  constructor(private events: ControllerEvents = {}) {}

  get grounded() { return this.state === 'ground'; }
  get horizontalSpeed() { return Math.hypot(this.vel.x, this.vel.z); }
  get mantleProgress() { return this.state === 'mantle' ? Math.min(1, this.mantleT / this.mantleDur) : -1; }

  teleport(p: THREE.Vector3, yaw: number) {
    this.pos.copy(p);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.state = 'air';
    this.plunging = false;
    this.dashT = 0;
    this.fHold = 0;
    this.bank = 0;
  }

  get flying() { return this.state === 'fly'; }
  /** 腳下有飛劍（踏劍或御劍） */
  get onSword() { return this.state === 'fly' || this.state === 'swordstep'; }

  lunge(speed: number) {
    this.vel.x = Math.sin(this.yaw) * speed;
    this.vel.z = Math.cos(this.yaw) * speed;
  }

  refreshAir() {
    this.airJumpsLeft = 1;
    this.airDashLeft = 1;
    this.stepsLeft = 2;
  }

  /** 天雷劈中：從飛劍上被打下來（沒在劍上也會被震開） */
  knockOff(dir: THREE.Vector3) {
    const wasSword = this.onSword;
    this.energy = Math.max(0, this.energy - 20);
    this.state = 'air';
    this.plunging = false;
    this.dashT = 0;
    this.vel.set(dir.x * 6, wasSword ? -1 : 4, dir.z * 6);
    this.summonCd = 0.45;
    this.stepsLeft = Math.max(this.stepsLeft, 1); // 給一次重新召劍的機會
    if (wasSword) this.events.onFlyEnd?.('struck');
  }

  /** 穿過靈環：補靈力、回復空中身法；御劍時加速一陣，up > 0 時往上托 */
  ringBoost(up: number) {
    this.addEnergy(30);
    this.refreshAir();
    if (this.state === 'fly') {
      this.ringT = 1.3;
      if (up > 0) this.vel.y = Math.max(this.vel.y, up);
    } else if (this.state === 'air' && up > 0) this.vel.y = Math.max(this.vel.y, up * 0.75);
  }

  addEnergy(v: number) { this.energy = Math.min(this.maxEnergy, this.energy + v); }

  /** 下劈：空中急墜 */
  startPlunge(): boolean {
    if (this.state !== 'air' || this.plunging) return false;
    this.plunging = true;
    this.dashT = 0;
    this.vel.x *= 0.3;
    this.vel.z *= 0.3;
    this.vel.y = PLUNGE_V;
    return true;
  }

  /** 被靈燈等彈起 */
  bounce(v: number) {
    this.plunging = false;
    this.vel.y = v;
    this.state = 'air';
    this.refreshAir();
    this.flip = 0;
    this.noCut = 0.4;
  }

  /** 空中斬的短暫滯空 */
  airHang(t: number) {
    this.hangT = t;
    this.vel.y = Math.max(this.vel.y, 1.2);
  }

  update(dt: number, input: Input, camForward: THREE.Vector3) {
    this.grabCooldown -= dt;
    this.wallCooldown -= dt;
    if (this.flip >= 0) { this.flip += dt / 0.42; if (this.flip >= 1) this.flip = -1; }
    this.readWish(input, camForward);
    this.buffer = input.wasPressed('Space') ? BUFFER : this.buffer - dt;
    this.fHold = input.isDown('KeyF') ? this.fHold + dt : 0;
    this.summonCd -= dt;
    const fPressed = input.wasPressed('KeyF');

    if (this.state === 'fly') return this.updateFly(dt, input, fPressed);
    if (this.state === 'swordstep') return this.updateSwordStep(dt, input);
    if (this.state === 'ledge') return this.updateLedge(input);
    if (this.state === 'mantle') return this.updateMantle(dt);
    if (this.state === 'wallrun') return this.updateWallRun(dt, input);

    // 踏劍：空中按 F；地上長按 F 直接御劍起飛
    if (this.state === 'air' && fPressed && this.abilities.swordStep && this.summonCd <= 0 && this.moveScale > 0.5) {
      if (this.stepsLeft <= 0 || this.energy < COST.swordStep) this.events.onNoEnergy?.();
      else { this.startSwordStep(); return; }
    }
    if (this.state === 'ground' && this.fHold >= HOLD_TO_FLY && this.fHold - dt < HOLD_TO_FLY && this.abilities.swordFly &&
      !this.flyBlocked && this.moveScale > 0.5) {
      if (this.energy < COST.takeoff) this.events.onNoEnergy?.();
      else {
        this.energy -= COST.takeoff;
        this.pos.y += 0.05;
        this.vel.y = 6.5;
        this.startFly();
        return;
      }
    }

    const moving = this.wish.lengthSq() > 0;
    this.sprinting = moving && this.moveScale > 0.9 && (input.isDown('ShiftLeft') || input.isDown('ShiftRight'));
    const maxSpeed = (this.sprinting ? SPRINT : WALK) * this.moveScale;
    const accel = this.state === 'ground' ? (moving ? ACCEL_GROUND : ACCEL_GROUND * 1.8) : ACCEL_AIR;

    this.sliding = false;
    if (this.state === 'ground' && this.onTerrain) {
      standNormal(this.pos.x, this.pos.z, this.n);
      if (this.n.y < STEEP_NY) {
        this.sliding = true;
        const len = Math.hypot(this.n.x, this.n.z) || 1;
        this.slideDir.set(this.n.x / len, 0, this.n.z / len);
        const ny = this.n.y;
        const into = this.wish.dot(this.slideDir);
        if (into < 0) this.wish.addScaledVector(this.slideDir, -into);
        const vUp = -(this.vel.x * this.slideDir.x + this.vel.z * this.slideDir.z);
        if (vUp > 0) { this.vel.x += this.slideDir.x * vUp; this.vel.z += this.slideDir.z * vUp; }
        const slide = GRAVITY * (1 - ny) * 1.4;
        this.vel.x += this.slideDir.x * slide * dt;
        this.vel.z += this.slideDir.z * slide * dt;
      }
    }

    // 頂風站穩：在地上、不按方向 → 完全不被吹動（站穩的姿勢只在風夠大時才擺）
    const planted = this.state === 'ground' && !moving;
    this.brace = THREE.MathUtils.damp(this.brace, planted && this.wind.lengthSq() > 0.36 ? 1 : 0, 10, dt);

    // 水平速度（瞬影與下劈時不受操控）；風把目標速度整個往下風處帶
    if (this.dashT <= 0 && !this.plunging && (!this.sliding || this.state !== 'ground')) {
      const wk = planted ? 0 : 1;
      const tx = this.wish.x * maxSpeed + this.wind.x * wk, tz = this.wish.z * maxSpeed + this.wind.z * wk;
      const dvx = tx - this.vel.x, dvz = tz - this.vel.z;
      const dv = Math.hypot(dvx, dvz);
      // 空中保留超過上限的慣性（蹬牆、瞬影後不會被瞬間煞住）
      const over = this.state === 'air' && this.horizontalSpeed > maxSpeed + 0.5 && moving &&
        (this.vel.x * this.wish.x + this.vel.z * this.wish.z) > 0.7 * this.horizontalSpeed;
      if (dv > 0 && !over) {
        const k = Math.min(1, (accel * dt) / dv);
        this.vel.x += dvx * k;
        this.vel.z += dvz * k;
      }
    }

    const prevYaw = this.yaw;
    if (moving && !this.lockFacing && this.dashT <= 0) {
      let d = Math.atan2(this.wish.x, this.wish.z) - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 12);
    }
    let dy = this.yaw - prevYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.turnRate = THREE.MathUtils.damp(this.turnRate, (dy / Math.max(dt, 1e-4)) * 0.1, 8, dt);
    this.facing.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));

    // 跳躍：地面（含土狼時間）→ 空中二段跳
    this.coyote = this.state === 'ground' ? COYOTE : this.coyote - dt;
    // 剛離開平地（例如崖緣的圓角）不算陡坡：崖邊起跳一樣是完整的一跳
    this.sinceFlat = this.state === 'ground' && !this.sliding ? 0 : this.sinceFlat + dt;
    if (this.buffer > 0 && this.coyote > 0 && this.moveScale > 0.5) {
      const weak = this.sliding && this.sinceFlat > 0.3;
      this.vel.y = weak ? JUMP_V * 0.6 : JUMP_V;
      if (weak) { this.vel.x += this.slideDir.x * 4; this.vel.z += this.slideDir.z * 4; }
      this.state = 'air';
      this.coyote = 0;
      this.buffer = 0;
      this.events.onJump?.();
    } else if (this.buffer > 0 && this.state === 'air' && this.abilities.doubleJump && this.airJumpsLeft > 0 && !this.plunging) {
      this.buffer = 0;
      if (this.energy >= COST.doubleJump) {
        this.energy -= COST.doubleJump;
        this.airJumpsLeft--;
        this.vel.y = DOUBLE_JUMP_V;
        this.dashT = 0;
        // 二段跳可以改方向
        if (moving) {
          const sp = Math.max(this.horizontalSpeed, WALK);
          this.vel.x = this.wish.x * sp;
          this.vel.z = this.wish.z * sp;
          this.yaw = Math.atan2(this.wish.x, this.wish.z);
        }
        this.flip = 0;
        this.events.onDoubleJump?.();
      } else this.events.onNoEnergy?.();
    }

    // 瞬影：空中按 Shift
    if (this.state === 'air' && this.abilities.airDash && !this.plunging && this.airDashLeft > 0 &&
      (input.wasPressed('ShiftLeft') || input.wasPressed('ShiftRight'))) {
      if (this.energy >= COST.dash) {
        this.energy -= COST.dash;
        this.airDashLeft--;
        const d = moving ? this.wish : this.facing;
        this.vel.set(d.x * DASH_SPEED, 0, d.z * DASH_SPEED);
        this.yaw = Math.atan2(d.x, d.z);
        this.dashT = DASH_TIME;
        this.events.onDash?.();
      } else this.events.onNoEnergy?.();
    }

    // 重力（瞬影中無重力、空中斬滯空、下劈急墜）
    if (this.dashT > 0) {
      this.dashT -= dt;
      this.vel.y = 0;
      if (this.dashT <= 0) { this.vel.x *= 0.62; this.vel.z *= 0.62; }
    } else if (this.plunging) {
      this.vel.y = PLUNGE_V;
    } else {
      // 放開跳鍵提早下落（蹬牆、彈起後的短時間內不算，點一下也能蹬滿）
      this.noCut -= dt;
      if (!input.isDown('Space') && this.vel.y > 0 && this.state === 'air' && this.hangT <= 0 && this.noCut <= 0) this.vel.y -= GRAVITY * 1.2 * dt;
      let g = this.vel.y < 0 ? GRAVITY * FALL_MULT : GRAVITY;
      if (this.hangT > 0) { this.hangT -= dt; g *= 0.2; }
      this.vel.y = Math.max(this.vel.y - g * dt, -45);
    }

    // 位移與碰撞
    const oldX = this.pos.x, oldZ = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const wallHit = pushOut(this.pos, RADIUS, HEIGHT);
    const cliff = this.blockTerrainWall(oldX, oldZ, dt);
    const bound = clampPlayArea(this.pos);
    if (bound) {
      const out = -(this.vel.x * bound.x + this.vel.z * bound.y);
      if (out > 0) { this.vel.x += out * bound.x; this.vel.z += out * bound.y; }
    }
    if ((wallHit || cliff) && moving && this.state === 'ground' && this.tryVault()) return;

    this.pos.y += this.vel.y * dt;
    const ceil = ceilingAt(this.pos.x, this.pos.z, this.pos.y + HEIGHT - 0.2);
    if (this.pos.y + HEIGHT > ceil && this.vel.y > 0) {
      this.pos.y = ceil - HEIGHT;
      this.vel.y = 0;
    }

    const wasGround = this.state === 'ground';
    const gi = groundInfo(this.pos.x, this.pos.z, this.pos.y + 0.05, wasGround ? 0.7 : 0.25);
    this.onTerrain = gi.collider === null;
    this.groundCollider = gi.collider;
    if (this.pos.y <= gi.y + (wasGround ? 0.35 : 0) && this.vel.y <= 0) {
      if (!wasGround) {
        if (this.plunging) this.events.onPlungeLand?.(-this.vel.y);
        else this.events.onLand?.(-this.vel.y);
      }
      this.pos.y = gi.y;
      this.vel.y = 0;
      this.state = 'ground';
      this.plunging = false;
      this.dashT = 0;
      this.hangT = 0;
      this.refreshAir();
    } else {
      this.state = 'air';
      if (this.vel.y < 3 && this.grabCooldown <= 0 && moving && !this.plunging && this.tryGrab()) return;
      if (this.abilities.wallRun && this.wallCooldown <= 0 && !this.plunging && this.dashT <= 0 && this.tryWallRun()) return;
    }

    if (this.state === 'ground') this.addEnergy(45 * dt);
    if (this.pos.y < this.killY) this.events.onFall?.();
  }

  /** 腳下的碰撞體（碎板等機關用） */
  groundCollider: ReturnType<typeof groundInfo>['collider'] = null;

  private startSwordStep() {
    this.energy -= COST.swordStep;
    this.stepsLeft--;
    this.state = 'swordstep';
    this.stepT = 0;
    this.plunging = false;
    this.dashT = 0;
    this.hangT = 0;
    this.flip = -1;
    this.vel.y = 0;
    this.events.onSwordStep?.();
  }

  /** 踏劍：站在飛劍上，水平慣性很快煞住；空白鍵從劍上再跳，按住 F 就御劍 */
  private updateSwordStep(dt: number, input: Input) {
    this.stepT += dt;
    const k = Math.exp(-9 * dt);
    this.vel.x *= k;
    this.vel.z *= k;
    this.vel.y = 0;
    this.turnToward(this.wish, dt, 10);
    this.moveHorizontal(dt);
    if (this.buffer > 0) {
      this.buffer = 0;
      this.state = 'air';
      this.vel.y = STEP_JUMP_V;
      const sp = Math.max(WALK, Math.hypot(this.vel.x, this.vel.z));
      if (this.wish.lengthSq() > 0) {
        this.vel.x = this.wish.x * sp;
        this.vel.z = this.wish.z * sp;
        this.yaw = Math.atan2(this.wish.x, this.wish.z);
      }
      this.noCut = 0.2;
      this.summonCd = 0.25;
      this.events.onSwordJump?.();
      return;
    }
    if (this.abilities.swordFly && !this.flyBlocked && input.isDown('KeyF') && this.fHold >= HOLD_TO_FLY) { this.startFly(); return; }
    if (this.stepT > STEP_TIME || input.wasPressed('KeyC') || input.wasPressed('ControlLeft')) {
      this.state = 'air';
      this.summonCd = 0.3;
      return;
    }
    // 劍剛好落在地面上：直接站著
    const gi = groundInfo(this.pos.x, this.pos.z, this.pos.y + 0.05, 0.25);
    if (this.pos.y <= gi.y + 0.02) { this.pos.y = gi.y; this.state = 'ground'; this.refreshAir(); }
  }

  private startFly() {
    this.state = 'fly';
    this.flyT = 0;
    this.plunging = false;
    this.dashT = 0;
    this.flip = -1;
    this.events.onFlyStart?.();
  }

  private endFly(why: FlyEnd) {
    this.state = 'air';
    this.summonCd = why === 'manual' ? 0.25 : 0.5;
    this.sprinting = false;
    this.events.onFlyEnd?.(why);
  }

  /**
   * 御劍飛行：方向鍵依鏡頭方向飛（不按就懸停、慢慢往下沉），空白鍵往上、C 往下、Shift 疾飛。
   * 一直耗靈力，耗盡飛劍就散了；穿過靈環補靈力。碰到地面自動落地。
   */
  private updateFly(dt: number, input: Input, fPressed: boolean) {
    this.flyT += dt;
    this.ringT -= dt;
    if (this.flyBlocked) { this.endFly('blocked'); return; }
    if (fPressed && this.flyT > 0.3) { this.endFly('manual'); return; }
    const moving = this.wish.lengthSq() > 0;
    const up = input.isDown('Space');
    const down = input.isDown('KeyC') || input.isDown('ControlLeft');
    const boost = moving && (input.isDown('ShiftLeft') || input.isDown('ShiftRight'));
    this.energy -= (FLY_DRAIN + (up ? FLY_UP_DRAIN : 0) + (boost ? FLY_BOOST_DRAIN : 0)) * dt;
    if (this.energy <= 0) { this.energy = 0; this.endFly('energy'); return; }
    this.sprinting = boost;

    const sp = (boost ? FLY_BOOST : FLY_SPEED) + (this.ringT > 0 ? 6 : 0);
    const tx = this.wish.x * sp + this.wind.x, tz = this.wish.z * sp + this.wind.z;
    const acc = moving ? (boost ? 24 : 15) : 9;
    const dvx = tx - this.vel.x, dvz = tz - this.vel.z;
    const dv = Math.hypot(dvx, dvz);
    if (dv > 0) {
      const k = Math.min(1, (acc * dt) / dv);
      this.vel.x += dvx * k;
      this.vel.z += dvz * k;
    }
    const ty = up ? FLY_UP : down ? FLY_DOWN : FLY_SINK;
    // 靈環往上托的那一把慢慢收（比一般的升降回得慢）
    this.vel.y += (ty - this.vel.y) * (1 - Math.exp(-(this.vel.y > ty ? 1.8 : 4) * dt));

    const prevYaw = this.yaw;
    const hs = this.horizontalSpeed;
    if (hs > 1.5) this.turnToward(this.tmpDir.set(this.vel.x / hs, 0, this.vel.z / hs), dt, 6);
    else this.turnToward(this.wish, dt, 6);
    let dyaw = this.yaw - prevYaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    this.turnRate = THREE.MathUtils.damp(this.turnRate, (dyaw / Math.max(dt, 1e-4)) * 0.1, 8, dt);
    this.bank = THREE.MathUtils.damp(this.bank, THREE.MathUtils.clamp(-dyaw / Math.max(dt, 1e-4) * 0.35, -1, 1), 5, dt);

    this.moveHorizontal(dt);
    this.pos.y += this.vel.y * dt;
    const ceil = ceilingAt(this.pos.x, this.pos.z, this.pos.y + HEIGHT - 0.2);
    if (this.pos.y + HEIGHT > ceil && this.vel.y > 0) { this.pos.y = ceil - HEIGHT; this.vel.y = 0; }
    const gi = groundInfo(this.pos.x, this.pos.z, this.pos.y + 0.05, 0.4);
    this.groundCollider = null;
    if (this.pos.y <= gi.y) {
      this.pos.y = gi.y;
      if (this.vel.y <= 0.5 && this.flyT > 0.35) {
        this.vel.y = 0;
        this.state = 'ground';
        this.groundCollider = gi.collider;
        this.onTerrain = gi.collider === null;
        this.refreshAir();
        this.sprinting = false;
        this.events.onFlyEnd?.('land');
        this.events.onLand?.(4);
        return;
      }
      if (this.vel.y < 0) this.vel.y = 0;
    }
    if (this.pos.y < this.killY) this.events.onFall?.();
  }

  private tmpDir = new THREE.Vector3();

  private turnToward(dir: THREE.Vector3, dt: number, rate: number) {
    if (dir.lengthSq() < 1e-6) return;
    let d = Math.atan2(dir.x, dir.z) - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * rate);
  }

  /** 水平移動＋碰撞（碰撞體、地形峭壁、活動範圍） */
  private moveHorizontal(dt: number) {
    const oldX = this.pos.x, oldZ = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    pushOut(this.pos, RADIUS, HEIGHT);
    this.blockTerrainWall(oldX, oldZ, dt);
    const bound = clampPlayArea(this.pos);
    if (bound) {
      const out = -(this.vel.x * bound.x + this.vel.z * bound.y);
      if (out > 0) { this.vel.x += out * bound.x; this.vel.z += out * bound.y; }
    }
  }

  private blockTerrainWall(oldX: number, oldZ: number, dt: number): boolean {
    const maxY = this.pos.y + (this.state === 'ground' ? 0.75 : 0.3);
    if (!this.terrainHit(this.pos.x, this.pos.z, maxY)) return false;
    terrainNormal(this.hitX, this.hitZ, this.n);
    let nx = this.n.x, nz = this.n.z;
    let hl = Math.hypot(nx, nz);
    if (hl < 0.05) {
      // 探到平頂裡面（法線朝上）：就當牆面迎著移動方向
      const sp = Math.hypot(this.vel.x, this.vel.z) || 1;
      nx = -this.vel.x / sp; nz = -this.vel.z / sp; hl = 1;
    }
    nx /= hl; nz /= hl;
    this.pos.x = oldX;
    this.pos.z = oldZ;
    const into = this.vel.x * nx + this.vel.z * nz;
    if (into < 0) { this.vel.x -= into * nx; this.vel.z -= into * nz; }
    const sx = oldX + this.vel.x * dt, sz = oldZ + this.vel.z * dt;
    if (!this.terrainHit(sx, sz, maxY)) { this.pos.x = sx; this.pos.z = sz; }
    return true;
  }

  private hitX = 0;
  private hitZ = 0;
  /** 身體碰到比 maxY 高的地形：檢查中心，以及往移動方向的身體邊緣（垂直崖面才不會半個身子陷進石頭） */
  private terrainHit(x: number, z: number, maxY: number): boolean {
    if (terrainHeight(x, z) > maxY) { this.hitX = x; this.hitZ = z; return true; }
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp < 0.01) return false;
    const k = (RADIUS * 0.9) / sp;
    const px = x + this.vel.x * k, pz = z + this.vel.z * k;
    if (terrainHeight(px, pz) > maxY) { this.hitX = px; this.hitZ = pz; return true; }
    return false;
  }

  private readWish(input: Input, camForward: THREE.Vector3) {
    this.fwd.copy(camForward).setY(0).normalize();
    this.right.set(-this.fwd.z, 0, this.fwd.x);
    this.wish.set(0, 0, 0);
    if (input.isDown('KeyW')) this.wish.add(this.fwd);
    if (input.isDown('KeyS')) this.wish.sub(this.fwd);
    if (input.isDown('KeyD')) this.wish.add(this.right);
    if (input.isDown('KeyA')) this.wish.sub(this.right);
    if (this.wish.lengthSq() > 0) this.wish.normalize();
  }

  private tryGrab(): boolean {
    if (this.wish.dot(this.facing) < 0.3) return false;
    if (!findLedge(this.pos, this.facing, this.pos.y + 0.6, this.pos.y + 2.1, this.ledge)) return false;
    this.state = 'ledge';
    this.vel.set(0, 0, 0);
    this.dashT = 0;
    this.refreshAir();
    this.pos.set(this.ledge.x - this.facing.x * 0.5, this.ledge.top - HANG_DROP, this.ledge.z - this.facing.z * 0.5);
    this.events.onGrab?.();
    return true;
  }

  private tryVault(): boolean {
    if (!findLedge(this.pos, this.facing, this.pos.y + 0.65, this.pos.y + 1.35, this.ledge)) return false;
    this.startMantle(VAULT_TIME);
    return true;
  }

  /** 空中碰到可壁行的牆：順著牆跑（沿牆速度夠）或貼牆（正面撞上，可蹬牆） */
  private tryWallRun(): boolean {
    // 吸附範圍放寬：離牆 0.8 內起跳就會貼上去（動畫感的「飛簷」）
    if (!findRunWall(this.pos, RADIUS + 0.5, this.wall)) return false;
    const nx = this.wall.nx, nz = this.wall.nz;
    const vn = this.vel.x * nx + this.vel.z * nz;
    if (vn > 1.5) return false; // 正在離開牆
    if (this.wish.lengthSq() === 0) return false;
    this.wallAlong.set(this.vel.x - vn * nx, 0, this.vel.z - vn * nz);
    const along = this.wallAlong.length();
    this.cling = along < 3;
    if (this.cling) this.wallAlong.set(0, 0, 0);
    else this.wallAlong.divideScalar(along);
    this.state = 'wallrun';
    this.wallT = 0;
    this.plunging = false;
    this.vel.y = this.cling ? Math.max(Math.min(this.vel.y, 2), -2) : Math.max(this.vel.y, 3.4);
    // 牆在哪一側：along × n 的 y 分量
    this.wallSide = this.cling ? 0 : Math.sign(this.wallAlong.z * nx - this.wallAlong.x * nz) || 1;
    this.events.onWallRun?.();
    return true;
  }

  private updateWallRun(dt: number, input: Input) {
    this.wallT += dt;
    const stillWall = findRunWall(this.pos, RADIUS + 0.6, this.wall);
    const nx = this.wall.nx, nz = this.wall.nz;
    const away = this.wish.x * nx + this.wish.z * nz > 0.6;
    if (!stillWall || away || this.wallT > (this.cling ? CLING_TIME : WALLRUN_TIME)) {
      this.state = 'air';
      this.wallCooldown = 0.3;
      if (stillWall) { this.vel.x += nx * 1.5; this.vel.z += nz * 1.5; }
      return;
    }
    // 蹬牆跳：往外＋往上＋順著原本方向，並回復二段跳與瞬影
    if (this.buffer > 0) {
      this.buffer = 0;
      this.vel.set(nx * 8 + this.wallAlong.x * 4, 10.5, nz * 8 + this.wallAlong.z * 4);
      this.noCut = 0.35;
      this.yaw = Math.atan2(this.vel.x, this.vel.z);
      this.state = 'air';
      this.wallCooldown = 0.18;
      this.refreshAir();
      this.events.onWallJump?.();
      return;
    }
    if (this.cling) {
      this.vel.x = 0;
      this.vel.z = 0;
      this.vel.y = Math.max(this.vel.y - GRAVITY * 0.25 * dt, -3);
      this.yaw = Math.atan2(-nx, -nz);
    } else {
      this.vel.x = this.wallAlong.x * WALLRUN_SPEED;
      this.vel.z = this.wallAlong.z * WALLRUN_SPEED;
      this.vel.y -= GRAVITY * 0.45 * dt;
      this.yaw = Math.atan2(this.wallAlong.x, this.wallAlong.z);
    }
    this.pos.addScaledVector(this.vel, dt);
    // 貼著牆面
    if (findRunWall(this.pos, RADIUS + 0.6, this.wall)) {
      const k = RADIUS + 0.03 - this.wall.dist;
      this.pos.x += this.wall.nx * k;
      this.pos.z += this.wall.nz * k;
    }
    pushOut(this.pos, RADIUS, HEIGHT);
    clampPlayArea(this.pos);
    const gi = groundInfo(this.pos.x, this.pos.z, this.pos.y + 0.05, 0.25);
    if (this.pos.y <= gi.y && this.vel.y <= 0) {
      this.pos.y = gi.y;
      this.vel.y = 0;
      this.state = 'ground';
      this.refreshAir();
    }
    if (this.pos.y < this.killY) this.events.onFall?.();
    void input;
  }

  private startMantle(dur: number) {
    this.state = 'mantle';
    this.mantleT = 0;
    this.mantleDur = dur;
    this.mantleFrom.copy(this.pos);
    this.mantleTo.set(this.ledge.x + this.facing.x * 0.35, this.ledge.top, this.ledge.z + this.facing.z * 0.35);
    this.vel.set(0, 0, 0);
    this.events.onMantle?.();
  }

  private updateLedge(input: Input) {
    this.facing.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const back = this.wish.dot(this.facing) < -0.5;
    if (back || input.wasPressed('KeyC') || input.wasPressed('ControlLeft')) {
      this.state = 'air';
      this.grabCooldown = 0.35;
      this.vel.set(-this.facing.x * 2, 0, -this.facing.z * 2);
      return;
    }
    if (this.buffer > 0 || this.wish.dot(this.facing) > 0.5) {
      this.buffer = 0;
      this.startMantle(MANTLE_TIME);
    }
  }

  private updateMantle(dt: number) {
    this.mantleT += dt;
    const t = Math.min(1, this.mantleT / this.mantleDur);
    const up = THREE.MathUtils.smoothstep(t, 0, 0.6);
    const fwd = THREE.MathUtils.smoothstep(t, 0.35, 1);
    this.pos.set(
      THREE.MathUtils.lerp(this.mantleFrom.x, this.mantleTo.x, fwd),
      THREE.MathUtils.lerp(this.mantleFrom.y, this.mantleTo.y, up),
      THREE.MathUtils.lerp(this.mantleFrom.z, this.mantleTo.z, fwd),
    );
    if (t >= 1) {
      this.state = 'ground';
      this.vel.set(this.facing.x * 2, 0, this.facing.z * 2);
    }
  }
}
