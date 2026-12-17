import * as THREE from 'three';
import { terrainHeight } from '../world/terrain';
import type { Input } from '../core/input';

/** 第三人稱彈簧臂鏡頭：滑鼠環繞、避開地形、速度越快拉越遠越廣 */
export class FollowCamera {
  yaw = Math.PI;      // 鏡頭繞角色的水平角（0 = 鏡頭在角色 +Z 側）
  pitch = 0.32;
  /** 最低仰角（負 = 鏡頭在角色下方往上看）；御劍時放寬，方便看上方的靈環 */
  minPitch = -0.55;
  /** 滑鼠靈敏度倍率（設定） */
  sens = 1;
  private dist = 6;
  private baseDist = 6;
  private fovBase = 62;
  private target = new THREE.Vector3();
  private shake = 0;
  private tmp = new THREE.Vector3();

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  /** 鏡頭的前方（水平），給移動用 */
  forward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  addShake(amount: number) { this.shake = Math.min(1, this.shake + amount); }

  private kick = 0;
  /** 瞬間拉寬視野（瞬影、彈起） */
  fovKick(v: number) { this.kick = Math.max(this.kick, v); }

  snapBehind(playerYaw: number) {
    this.yaw = playerYaw + Math.PI;
  }

  /** 彈簧臂目前長度（劍氣瞄準時略過角色本身） */
  get armLength() { return this.dist; }

  update(dt: number, input: Input, focus: THREE.Vector3, speed: number, sprint: boolean) {
    const sens = 0.0022 * this.sens;
    this.yaw -= input.mouseDX * sens;
    this.pitch += input.mouseDY * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch, this.minPitch, 1.2);
    if (input.wheel) this.baseDist = THREE.MathUtils.clamp(this.baseDist + input.wheel * 0.6, 3, 12);

    // 速度拉遠＋視野拉寬（動畫感）
    const speedK = THREE.MathUtils.clamp(speed / 12, 0, 1);
    const wantDist = this.baseDist + speedK * 1.6;
    const wantFov = this.fovBase + speedK * 10 + (sprint ? 4 : 0) + this.kick * 14;
    this.kick = Math.max(0, this.kick - dt * 2.5);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, wantFov, this.kick > 0 ? 10 : 4, dt);
    this.camera.updateProjectionMatrix();

    this.target.lerp(focus, 1 - Math.exp(-dt * 14));
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dir = this.tmp.set(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);

    // 沿彈簧臂取樣地形，避免鑽進山裡
    let allowed = wantDist;
    for (let i = 1; i <= 12; i++) {
      const t = (i / 12) * wantDist;
      const px = this.target.x + dir.x * t, py = this.target.y + dir.y * t, pz = this.target.z + dir.z * t;
      if (py < terrainHeight(px, pz) + 0.6) { allowed = Math.max(1.2, t - 0.6); break; }
    }
    this.dist = allowed < this.dist ? allowed : THREE.MathUtils.damp(this.dist, allowed, 3, dt);

    const cam = this.camera;
    cam.position.copy(this.target).addScaledVector(dir, this.dist);
    const floor = terrainHeight(cam.position.x, cam.position.z) + 0.5;
    if (cam.position.y < floor) cam.position.y = floor;

    if (this.shake > 0) {
      const s = this.shake * this.shake * 0.25;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      this.shake = Math.max(0, this.shake - dt * 2.5);
    }
    cam.lookAt(this.target.x, this.target.y + 0.3, this.target.z);
  }
}
