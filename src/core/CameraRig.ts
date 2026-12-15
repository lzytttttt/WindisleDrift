import * as THREE from 'three';
import { angleDelta, clamp, damp, lerp, smootherstep } from './utils';
import { DRIVE_FEEL } from '../config/v13Config';
import type { VehicleState } from './types';
import type { TerrainSampler } from '../world/TerrainSampler';
import type { WaterSampler } from '../world/WaterSampler';

interface CameraMode {
  name: string;
  distance: number;
  height: number;
  lookAhead: number;
  lookHeight: number;
}

const MODES: CameraMode[] = [
  { name: '标准', distance: 9.6, height: 3.65, lookAhead: 3.0, lookHeight: 1.5 },
  { name: '贴地电影', distance: 6.4, height: 1.55, lookAhead: 3.4, lookHeight: 0.95 },
  { name: '俯瞰', distance: 10.5, height: 8.2, lookAhead: 0.5, lookHeight: 0.6 },
];

/**
 * Spring-follow chase camera with mouse orbit, auto recentre, terrain
 * collision and a free orbiting photo mode.
 */
export class CameraRig {
  modeIndex = 0;
  photoMode = false;
  private orbitYaw = 0;
  private orbitPitch = 0.12;
  private idleTime = 0;
  private zoom = 1;
  private photoFov = 50;
  private targetFov = 55;
  private smoothPos = new THREE.Vector3();
  private smoothLook = new THREE.Vector3();
  private desired = new THREE.Vector3();
  private look = new THREE.Vector3();
  private forward = new THREE.Vector3();
  private initialized = false;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly terrain: TerrainSampler;
  private readonly water: WaterSampler;
  private modeToast: (name: string) => void;
  private shake = 0;
  private shakeTime = 0;
  private dialogueBlend = 0;
  private dialogueActive = false;
  private dialoguePos = new THREE.Vector3();
  private dialogueLook = new THREE.Vector3();
  private right = new THREE.Vector3();
  private cameraPos = new THREE.Vector3();
  private cameraLook = new THREE.Vector3();
  private introActive = false;
  private introT = 0;
  private introFromFov = 55;
  private introFromPos = new THREE.Vector3();
  private introFromLook = new THREE.Vector3();
  private campfireMode = false;
  private campfireFocus = new THREE.Vector3();
  private campfireAngle = 0;
  private scenicMode = false;
  private farmMode = false;
  private farmBlend = 0;
  private farmPos = new THREE.Vector3();
  private farmLook = new THREE.Vector3();
  // ---- v1.3 camera stability ---------------------------------------------
  private smoothHeading = 0;
  private smoothedSpeed = 0;
  private smoothedSteer = 0;
  private resyncFollow = true;

  constructor(
    camera: THREE.PerspectiveCamera,
    terrain: TerrainSampler,
    water: WaterSampler,
    modeToast: (name: string) => void,
  ) {
    this.camera = camera;
    this.terrain = terrain;
    this.water = water;
    this.modeToast = modeToast;
  }

  cycleMode(): string {
    if (this.photoMode) return '拍照模式';
    this.modeIndex = (this.modeIndex + 1) % MODES.length;
    this.modeToast(`视角 · ${MODES[this.modeIndex].name}`);
    return MODES[this.modeIndex].name;
  }

  setPhoto(active: boolean): void {
    this.photoMode = active;
    if (active) {
      this.photoFov = this.camera.fov;
      this.orbitYaw = 0;
      this.orbitPitch = 0.18;
    } else {
      this.targetFov = 55;
    }
  }

  /** v0.8: soft low side-front camera for the cozy fishing minigame. */
  enterFishingMode(vehiclePos: THREE.Vector3, target: THREE.Vector3): void {
    const dx = target.x - vehiclePos.x;
    const dz = target.z - vehiclePos.z;
    const length = Math.hypot(dx, dz) || 1;
    const dirX = dx / length;
    const dirZ = dz / length;
    let sideX = -dirZ;
    let sideZ = dirX;
    const cameraSide =
      (this.camera.position.x - vehiclePos.x) * sideX +
      (this.camera.position.z - vehiclePos.z) * sideZ;
    if (cameraSide < 0) {
      sideX = -sideX;
      sideZ = -sideZ;
    }
    this.dialoguePos.set(
      vehiclePos.x + sideX * 3.2 - dirX * 5.1,
      vehiclePos.y + 2.35,
      vehiclePos.z + sideZ * 3.2 - dirZ * 5.1,
    );
    const floor = this.terrain.getHeight(this.dialoguePos.x, this.dialoguePos.z) + 1.15;
    if (this.dialoguePos.y < floor) this.dialoguePos.y = floor;
    this.dialogueLook.set(
      target.x,
      target.y + 0.65,
      target.z,
    );
    this.dialogueActive = true;
  }

  exitFishingMode(): void {
    this.dialogueActive = false;
  }

  /** Cinematic two-shot for NPC conversations: 45° side-front, 44° lens. */
  enterDialogueMode(npcPos: THREE.Vector3, vehiclePos: THREE.Vector3): void {
    const dx = npcPos.x - vehiclePos.x;
    const dz = npcPos.z - vehiclePos.z;
    const separation = Math.hypot(dx, dz) || 1;
    const dirX = dx / separation;
    const dirZ = dz / separation;
    // Perpendicular side vector; pick a stable side that looks toward the sea.
    let sideX = -dirZ;
    let sideZ = dirX;
    if (sideX * vehiclePos.x + sideZ * vehiclePos.z < 0) {
      sideX = -sideX;
      sideZ = -sideZ;
    }
    const midX = (npcPos.x + vehiclePos.x) * 0.5;
    const midZ = (npcPos.z + vehiclePos.z) * 0.5;
    const midY = (npcPos.y + vehiclePos.y) * 0.5 + 1.2;
    const dist = clamp(separation * 1.65 + 3.2, 6.5, 12.5);
    this.dialoguePos.set(
      midX + sideX * dist - dirX * 1.1,
      midY + 1.55,
      midZ + sideZ * dist - dirZ * 1.1,
    );
    this.dialogueLook.set(midX + dirX * 0.2, midY - 0.15, midZ + dirZ * 0.2);
    this.dialogueActive = true;
  }

  exitDialogueMode(): void {
    this.dialogueActive = false;
  }

  addShake(strength: number): void {
    this.shake = Math.max(
      this.shake,
      clamp(strength * DRIVE_FEEL.cameraShakeScale, 0, DRIVE_FEEL.cameraShakeMax),
    );
  }

  /** Seamless title-to-gameplay swoop: blend from the title camera into the chase rig. */
  beginIntro(fromPos: THREE.Vector3, fromLook: THREE.Vector3): void {
    this.introActive = true;
    this.introT = 0;
    this.introFromFov = this.camera.fov;
    this.introFromPos.copy(fromPos);
    this.introFromLook.copy(fromLook);
    this.smoothPos.copy(fromPos);
    this.smoothLook.copy(fromLook);
    this.initialized = true;
  }

  get isIntroActive(): boolean {
    return this.introActive;
  }

  enterCampfire(focus: THREE.Vector3): void {
    this.campfireMode = true;
    this.campfireFocus.copy(focus);
    this.campfireAngle = Math.atan2(this.camera.position.x - focus.x, this.camera.position.z - focus.z);
    this.modeToast('篝火露营 · 慢下来听一会儿风');
  }

  exitCampfire(): void {
    this.campfireMode = false;
    this.resyncFollow = true;
  }

  get isCampfireMode(): boolean {
    return this.campfireMode;
  }

  setScenic(active: boolean): void {
    this.scenicMode = active;
  }

  get isScenicMode(): boolean {
    return this.scenicMode;
  }

  /** v0.7: warm 42° miniature-farm overlook. Driving is locked by the UI. */
  enterFarmMode(focus: THREE.Vector3): void {
    this.farmMode = true;
    const height = 17.2;
    const distance = 19.4;
    this.focusFarmCamera(focus, height, distance);
    this.modeToast('农艺模式 · 42° 晴风农庄');
  }

  private focusFarmCamera(focus: THREE.Vector3, height: number, distance: number): void {
    this.farmLook.set(focus.x, focus.y + 0.9, focus.z);
    this.farmPos.set(focus.x - 5.4, focus.y + height, focus.z + distance);
  }

  exitFarmMode(): void {
    this.farmMode = false;
    this.resyncFollow = true;
  }

  get isFarmMode(): boolean {
    return this.farmMode;
  }

  private updateFarmCamera(dt: number): void {
    this.farmBlend = damp(this.farmBlend, this.farmMode ? 1 : 0, 7.2, dt);
    if (!this.farmMode && this.farmBlend < 0.0015) {
      this.farmBlend = 0;
      return;
    }
    const t = smootherstep(0, 1, this.farmBlend);
    this.cameraPos.copy(this.smoothPos);
    this.cameraLook.copy(this.smoothLook);
    this.cameraPos.lerp(this.farmPos, t);
    this.cameraLook.lerp(this.farmLook, t);
    this.camera.position.copy(this.cameraPos);
    this.camera.lookAt(this.cameraLook);
    const fov = lerp(55, 48, t);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateCampfire(dt: number): void {
    this.campfireAngle += dt * 0.085;
    const focus = this.campfireFocus;
    const radius = 11.6;
    const x = focus.x + Math.cos(this.campfireAngle) * radius;
    const z = focus.z + Math.sin(this.campfireAngle) * radius;
    const ground = this.terrain.getHeight(x, z) + 1.9;
    const focusGround = this.terrain.getHeight(focus.x, focus.z);
    const y = Math.max(ground, focusGround + 2.5) + Math.sin(this.campfireAngle * 0.7) * 0.2;
    this.camera.position.set(x, y, z);
    this.camera.lookAt(focus.x, focus.y + 0.55, focus.z);
    this.targetFov = 48;
    if (Math.abs(this.camera.fov - this.targetFov) > 0.01) {
      this.camera.fov = this.targetFov;
      this.camera.updateProjectionMatrix();
    }
    this.smoothPos.copy(this.camera.position);
    this.smoothLook.set(focus.x, focus.y + 0.55, focus.z);
  }

  snap(state: VehicleState): void {
    this.smoothHeading = state.heading;
    this.smoothedSpeed = state.speed;
    this.smoothedSteer = state.steerAngle;
    this.resyncFollow = false;
    this.computeDesired(state, 0, 0, 0, 0);
    this.smoothPos.copy(this.desired);
    this.smoothLook.copy(this.look);
    this.applyFloor(1.2, 0);
    this.camera.position.copy(this.smoothPos);
    this.camera.lookAt(this.smoothLook);
    this.initialized = true;
  }

  update(
    dt: number,
    state: VehicleState,
    orbitDX: number,
    orbitDY: number,
    wheelDelta: number,
    time: number,
  ): void {
    if (this.campfireMode) {
      this.updateCampfire(dt);
      return;
    }
    if (this.farmMode || this.farmBlend > 0.001) {
      this.updateFarmCamera(dt);
      return;
    }
    if (orbitDX !== 0 || orbitDY !== 0) {
      this.orbitYaw -= orbitDX * 0.0048;
      this.orbitPitch = clamp(this.orbitPitch + orbitDY * 0.0035, -0.42, 1.0);
      this.idleTime = 0;
    } else {
      this.idleTime += dt;
    }

    if (this.photoMode) {
      this.photoFov = clamp(this.photoFov + wheelDelta * 0.012, 25, 75);
    } else if (wheelDelta !== 0) {
      this.zoom = clamp(this.zoom + wheelDelta * 0.0008, 0.72, 1.55);
    }

    if (!this.photoMode && this.idleTime > 2.4) {
      this.orbitYaw = damp(this.orbitYaw, 0, 1.8, dt);
      this.orbitPitch = damp(this.orbitPitch, 0.12, 1.8, dt);
    }
    if (this.scenicMode && !this.photoMode) {
      this.orbitYaw = damp(this.orbitYaw, Math.sin(time * 0.075) * 0.55, 0.8, dt);
      this.orbitPitch = damp(this.orbitPitch, 0.2, 0.8, dt);
    }

    const safeDt = Math.min(dt, 0.05);
    if (!this.initialized || this.resyncFollow) {
      this.smoothHeading = state.heading;
      this.smoothedSpeed = state.speed;
      this.smoothedSteer = state.steerAngle;
      this.resyncFollow = false;
    } else {
      this.smoothHeading +=
        angleDelta(this.smoothHeading, state.heading) *
        (1 - Math.exp(-DRIVE_FEEL.cameraHeadingLambda * safeDt));
      this.smoothedSpeed = damp(this.smoothedSpeed, state.speed, DRIVE_FEEL.cameraSpeedLambda, safeDt);
      this.smoothedSteer = damp(
        this.smoothedSteer,
        state.steerAngle,
        DRIVE_FEEL.cameraSteerLambda,
        safeDt,
      );
    }

    this.computeDesired(state, orbitDX, orbitDY, wheelDelta, time);

    if (!this.initialized) {
      this.snap(state);
      return;
    }

    if (this.introActive) {
      this.introT = Math.min(1, this.introT + dt / 1.4);
      const t = smootherstep(0, 1, this.introT);
      this.cameraPos.copy(this.introFromPos).lerp(this.desired, t);
      this.cameraLook.copy(this.introFromLook).lerp(this.look, t);
      this.camera.position.copy(this.cameraPos);
      this.camera.lookAt(this.cameraLook);
      this.camera.fov = lerp(this.introFromFov, 55, t);
      this.camera.updateProjectionMatrix();
      this.smoothPos.copy(this.cameraPos);
      this.smoothLook.copy(this.cameraLook);
      if (this.introT >= 1) {
        this.introActive = false;
        this.snap(state);
      }
      return;
    }

    const follow = this.photoMode ? 3.2 : 6.2;
    this.smoothPos.x = damp(this.smoothPos.x, this.desired.x, follow, dt);
    this.smoothPos.y = damp(this.smoothPos.y, this.desired.y, follow * 0.85, dt);
    this.smoothPos.z = damp(this.smoothPos.z, this.desired.z, follow, dt);

    this.smoothLook.x = damp(this.smoothLook.x, this.look.x, 8.5, dt);
    this.smoothLook.y = damp(this.smoothLook.y, this.look.y, 8.5, dt);
    this.smoothLook.z = damp(this.smoothLook.z, this.look.z, 8.5, dt);

    this.applyFloor(this.photoMode ? 0.7 : 1.2, time);

    this.dialogueBlend = damp(this.dialogueBlend, this.dialogueActive ? 1 : 0, 5.2, dt);
    const dialogueT = smootherstep(0, 1, this.dialogueBlend);
    this.cameraPos.copy(this.smoothPos);
    this.cameraLook.copy(this.smoothLook);
    if (dialogueT > 0.001) {
      this.cameraPos.lerp(this.dialoguePos, dialogueT);
      this.cameraLook.lerp(this.dialogueLook, dialogueT);
      const floor = this.terrain.getHeight(this.cameraPos.x, this.cameraPos.z) + 1.0;
      if (this.cameraPos.y < floor) this.cameraPos.y = floor;
    }

    this.camera.position.copy(this.cameraPos);
    this.camera.lookAt(this.cameraLook);

    if (this.shake > 0.0005) {
      this.shakeTime += dt;
      const fall = Math.exp(-DRIVE_FEEL.cameraShakeDecay * dt);
      this.camera.position.x += Math.sin(this.shakeTime * 61) * this.shake * 0.7;
      this.camera.position.y += Math.cos(this.shakeTime * 53) * this.shake * 0.55;
      this.camera.position.z += Math.sin(this.shakeTime * 47 + 1.3) * this.shake * 0.6;
      this.shake *= fall;
    } else {
      this.shake = 0;
    }

    let speedFov: number;
    if (this.photoMode) {
      speedFov = this.photoFov;
    } else {
      const smoothSpeed = Math.abs(this.smoothedSpeed);
      const speedRatio = clamp(smoothSpeed / 24, 0, 1);
      speedFov = 55 + speedRatio * 5;
      if (state.mode === 'GLIDING') {
        speedFov = 64 + clamp((smoothSpeed - 15) / 9, 0, 1) * 2;
      } else if (state.isBoosting || state.miniTurbo > 0) {
        speedFov = 66;
      } else if (state.drifting) {
        speedFov = Math.max(speedFov, 62);
      }
      if (dialogueT > 0.001) speedFov = 55 + (44 - 55) * dialogueT + (speedFov - 55) * (1 - dialogueT);
    }
    this.targetFov = damp(this.targetFov, speedFov, DRIVE_FEEL.cameraFovLambda, safeDt);
    if (Math.abs(this.camera.fov - this.targetFov) > 0.01) {
      this.camera.fov = this.targetFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private computeDesired(
    state: VehicleState,
    _orbitDX: number,
    _orbitDY: number,
    _wheelDelta: number,
    _time: number,
  ): void {
    const mode = MODES[this.modeIndex];
    const heading = state.heading;
    this.forward.set(Math.sin(heading), 0, Math.cos(heading));
    this.right.set(Math.cos(heading), 0, -Math.sin(heading));

    const speedRatio = clamp(Math.abs(this.smoothedSpeed) / 24, 0, 1);
    const gliding = state.mode === 'GLIDING';
    const lookAhead = this.photoMode ? 0 : mode.lookAhead + (gliding ? 3.2 : 0);
    const steerPeek = this.photoMode ? 0 : this.smoothedSteer * speedRatio * 2.2;
    this.look.set(
      state.position.x + this.forward.x * lookAhead + this.right.x * steerPeek,
      state.position.y + (this.photoMode ? 1.1 : mode.lookHeight + (gliding ? 0.7 : 0)),
      state.position.z + this.forward.z * lookAhead + this.right.z * steerPeek,
    );

    let yaw: number;
    let pitch: number;
    let distance: number;
    let height: number;

    if (this.photoMode) {
      yaw = this.smoothHeading + Math.PI + this.orbitYaw;
      pitch = this.orbitPitch;
      distance = 10.5;
      height = 1.2;
    } else {
      yaw = this.smoothHeading + Math.PI + this.orbitYaw;
      pitch = this.orbitPitch;
      distance = mode.distance * this.zoom + (gliding ? 3.5 : 0);
      height = mode.height + (gliding ? 1.3 : 0);
      if (state.pitch > 0.12) {
        height += clamp((state.pitch - 0.12) * 4.5, 0, 0.9);
        distance += clamp((state.pitch - 0.12) * 6.0, 0, 1.2);
      } else if (state.pitch < -0.12) {
        height -= clamp((-state.pitch - 0.12) * 2.2, 0, 0.42);
        distance += 0.4;
      }
    }

    const horiz = distance * Math.cos(pitch * 0.9);
    this.desired.set(
      this.look.x + Math.sin(yaw) * horiz,
      this.look.y + height + Math.sin(pitch) * distance * 0.85,
      this.look.z + Math.cos(yaw) * horiz,
    );
    this.raiseCameraOverTerrain();
  }

  /**
   * Keeps the chase camera above the uphill bank on switchbacks and snow
   * slopes: sample the sight line and lift the camera clear of the ridge.
   */
  private raiseCameraOverTerrain(): void {
    let lift = 0;
    const samples = 10;
    let blockT = 1;
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      const x = this.look.x + (this.desired.x - this.look.x) * t;
      const z = this.look.z + (this.desired.z - this.look.z) * t;
      const ground = this.terrain.getHeight(x, z) + 1.35;
      const lineY = this.look.y + (this.desired.y - this.look.y) * t;
      const need = ground - lineY;
      if (need > 0.05 && blockT === 1) blockT = (i - 1) / samples;
      if (need > lift) lift = need;
    }

    // If a bank blocks the sight line, pull the camera in front of it first.
    if (blockT < 0.98) {
      const t = Math.max(0.32, blockT * 0.9);
      const bx = this.look.x + (this.desired.x - this.look.x) * t;
      const bz = this.look.z + (this.desired.z - this.look.z) * t;
      this.desired.x = bx;
      this.desired.z = bz;
      const bankTop = this.terrain.getHeight(bx, bz) + 1.7;
      if (this.desired.y < bankTop) this.desired.y = bankTop;
    }

    if (lift > 0) {
      this.desired.y += Math.min(lift + 0.8, 11.0);
    }
    const groundAtCamera = this.terrain.getHeight(this.desired.x, this.desired.z) + 1.5;
    if (this.desired.y < groundAtCamera) this.desired.y = groundAtCamera;
  }

  private applyFloor(clearance: number, time: number): void {
    const ground = this.terrain.getHeight(this.smoothPos.x, this.smoothPos.z);
    // v1.3: deterministic water sampling from the render clock, not performance.now().
    const water = this.water.getOceanSurface(this.smoothPos.x, this.smoothPos.z, time);
    const floor = Math.max(ground, water) + clearance;
    if (this.smoothPos.y < floor) this.smoothPos.y = floor;
    if (!this.photoMode && this.smoothLook.y < ground + 0.6) {
      this.smoothLook.y = ground + 0.6;
    }
  }

  get modeName(): string {
    return MODES[this.modeIndex].name;
  }

  get currentFov(): number {
    return this.camera.fov;
  }
}
