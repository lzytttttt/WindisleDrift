import * as THREE from 'three';
import { clamp, damp } from './utils';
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

  snap(state: VehicleState): void {
    this.computeDesired(state, 0, 0, 0, 0);
    this.smoothPos.copy(this.desired);
    this.smoothLook.copy(this.look);
    this.applyFloor(1.2);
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

    this.computeDesired(state, orbitDX, orbitDY, wheelDelta, time);

    if (!this.initialized) {
      this.snap(state);
      return;
    }

    const follow = this.photoMode ? 3.2 : 6.2;
    this.smoothPos.x = damp(this.smoothPos.x, this.desired.x, follow, dt);
    this.smoothPos.y = damp(this.smoothPos.y, this.desired.y, follow * 0.85, dt);
    this.smoothPos.z = damp(this.smoothPos.z, this.desired.z, follow, dt);

    this.smoothLook.x = damp(this.smoothLook.x, this.look.x, 8.5, dt);
    this.smoothLook.y = damp(this.smoothLook.y, this.look.y, 8.5, dt);
    this.smoothLook.z = damp(this.smoothLook.z, this.look.z, 8.5, dt);

    this.applyFloor(this.photoMode ? 0.7 : 1.2);
    this.camera.position.copy(this.smoothPos);
    this.camera.lookAt(this.smoothLook);

    const speedFov = this.photoMode
      ? this.photoFov
      : 55 + clamp(Math.abs(state.speed) / 24, 0, 1) * 4.5;
    this.targetFov = damp(this.targetFov, speedFov, 3.2, dt);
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

    this.look.set(
      state.position.x + this.forward.x * (this.photoMode ? 0 : mode.lookAhead),
      state.position.y + (this.photoMode ? 1.1 : mode.lookHeight),
      state.position.z + this.forward.z * (this.photoMode ? 0 : mode.lookAhead),
    );

    let yaw: number;
    let pitch: number;
    let distance: number;
    let height: number;

    if (this.photoMode) {
      yaw = heading + Math.PI + this.orbitYaw;
      pitch = this.orbitPitch;
      distance = 10.5;
      height = 1.2;
    } else {
      yaw = heading + Math.PI + this.orbitYaw;
      pitch = this.orbitPitch;
      distance = mode.distance * this.zoom;
      height = mode.height;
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

  private applyFloor(clearance: number): void {
    const ground = this.terrain.getHeight(this.smoothPos.x, this.smoothPos.z);
    const water = this.water.getOceanSurface(this.smoothPos.x, this.smoothPos.z, performance.now() / 1000);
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
