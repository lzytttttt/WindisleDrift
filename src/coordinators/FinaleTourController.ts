import * as THREE from 'three';
import type { SkyAndWeather } from '../world/SkyAndWeather';
import type { CameraRig } from '../core/CameraRig';
import type { EventBus } from '../core/EventBus';
import type { TimeOfDay, VehicleState } from '../core/types';
import type { SaveManager } from '../utils/SaveManager';
import { FINALE_TOUR_CONFIG } from '../config/v10Config';
import type { FinaleOverlay } from '../ui/FinaleOverlay';

export interface FinaleTourDeps {
  camera: THREE.PerspectiveCamera;
  cameraRig: CameraRig;
  sky: SkyAndWeather;
  events: EventBus;
  save: SaveManager;
  overlay: FinaleOverlay;
  getState: () => VehicleState;
  onCinematicChange?: (active: boolean) => void;
}

/**
 * v1.0 30-second sunset tour. A CatmullRom camera/lookAt pair flies from the
 * station flower sea to the snow pavilion, the homestead and the final sea
 * panorama. ESC or the overlay button restores the exact previous camera, time
 * and sky auto-cycle instantly.
 */
export class FinaleTourController {
  private deps: FinaleTourDeps;
  private positionCurve: THREE.CatmullRomCurve3;
  private lookCurve: THREE.CatmullRomCurve3;
  private elapsed = 0;
  private active = false;
  private savedCamPos = new THREE.Vector3();
  private savedCamQuat = new THREE.Quaternion();
  private savedFov = 55;
  private savedTime: TimeOfDay = 'NOON';
  private savedAutoCycle = true;

  constructor(deps: FinaleTourDeps) {
    this.deps = deps;
    const waypoints = FINALE_TOUR_CONFIG.waypoints;
    this.positionCurve = new THREE.CatmullRomCurve3(
      waypoints.map((wp) => new THREE.Vector3(...wp.pos)),
      false,
      'catmullrom',
      0.35,
    );
    this.lookCurve = new THREE.CatmullRomCurve3(
      waypoints.map((wp) => new THREE.Vector3(...wp.lookAt)),
      false,
      'catmullrom',
      0.35,
    );
  }

  get isActive(): boolean {
    return this.active;
  }

  get isUnlocked(): boolean {
    return this.deps.save.data.finale.unlocked;
  }

  start(): boolean {
    if (this.active) return false;
    this.deps.save.syncFinaleUnlock();
    if (!this.deps.save.data.finale.unlocked) return false;
    const { camera, sky, overlay, events, save } = this.deps;
    this.savedCamPos.copy(camera.position);
    this.savedCamQuat.copy(camera.quaternion);
    this.savedFov = camera.fov;
    this.savedTime = sky.timeOfDay;
    this.savedAutoCycle = sky.autoCycle;
    sky.autoCycle = false;
    sky.setTime('GOLDEN');
    this.active = true;
    this.elapsed = 0;
    save.recordFinaleWatched();
    overlay.show();
    this.deps.onCinematicChange?.(true);
    events.emit('finale:started', { watchedCount: save.data.finale.watchedCount });
    this.applyCamera(0);
    return true;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.elapsed = Math.min(FINALE_TOUR_CONFIG.durationSec, this.elapsed + dt);
    const t = this.elapsed / FINALE_TOUR_CONFIG.durationSec;
    this.applyCamera(t);
    this.deps.overlay.setProgress(t);
    if (this.elapsed >= FINALE_TOUR_CONFIG.durationSec) this.stop(true);
  }

  private applyCamera(t: number): void {
    const { camera } = this.deps;
    const eased = t * t * (3 - 2 * t);
    const pos = this.positionCurve.getPoint(eased);
    const look = this.lookCurve.getPoint(eased);
    camera.position.copy(pos);
    camera.lookAt(look);
    const fov = t < 0.35 ? 46 + t * 12 : t > 0.82 ? 50 - (t - 0.82) * 16 : 50;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  stop(completed: boolean): void {
    if (!this.active) return;
    this.active = false;
    const { camera, cameraRig, sky, overlay, events, save } = this.deps;
    sky.autoCycle = this.savedAutoCycle;
    sky.setTime(this.savedTime);
    camera.position.copy(this.savedCamPos);
    camera.quaternion.copy(this.savedCamQuat);
    camera.fov = this.savedFov;
    camera.updateProjectionMatrix();
    cameraRig.snap(this.deps.getState());
    overlay.hide();
    this.deps.onCinematicChange?.(false);
    events.emit('finale:ended', { completed });
    if (completed) {
      events.emit('hint', {
        text: `风屿日落巡礼 · 第 ${save.data.finale.watchedCount} 次回望 · 风还在继续`,
        duration: 5.5,
      });
    }
  }

  /** No GPU resources of its own; just restore the player cleanly. */
  dispose(): void {
    if (this.active) this.stop(false);
  }
}
