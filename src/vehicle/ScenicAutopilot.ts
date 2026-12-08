import * as THREE from 'three';
import { SCENIC_ROUTE } from '../config/v04Config';
import type { DriveInput, VehicleState } from '../core/types';
import { angleDelta, clamp } from '../core/utils';

/**
 * U-key scenic cruise. The Gull follows a closed coastal loop at a leisurely
 * ~9 m/s; any manual steering input hands control back immediately.
 */
export class ScenicAutopilot {
  active = false;
  private curve: THREE.CatmullRomCurve3;
  private length: number;
  private progress = 0;
  private input: DriveInput = { throttle: 0, steer: 0, boost: false, jump: false };
  private target = new THREE.Vector3();

  constructor() {
    const points = SCENIC_ROUTE.map((p) => new THREE.Vector3(p.x, 0, p.z));
    this.curve = new THREE.CatmullRomCurve3(points, true, 'centripetal');
    this.length = Math.max(1, this.curve.getLength());
  }

  start(state: VehicleState): void {
    this.progress = this.nearestProgress(state.position.x, state.position.z);
    this.active = true;
  }

  stop(): void {
    this.active = false;
  }

  private nearestProgress(x: number, z: number): number {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < 240; i++) {
      const t = i / 240;
      const p = this.curve.getPointAt(t);
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = t;
      }
    }
    return best;
  }

  getInput(dt: number, state: VehicleState): DriveInput {
    const speed = Math.max(0, state.speed);
    this.progress = (this.progress + (Math.max(3.5, speed) * dt) / this.length) % 1;
    const ahead = this.curve.getPointAt((this.progress + 12 / this.length) % 1);
    this.target.copy(ahead);
    const desired = Math.atan2(ahead.x - state.position.x, ahead.z - state.position.z);
    const delta = angleDelta(state.heading, desired);
    // physics rotates `heading -= steer * rate`; invert to point at the target.
    this.input.steer = clamp(-delta * 1.8, -1, 1);
    const speedError = 9 - state.speed;
    this.input.throttle = clamp(speedError / 7, -0.45, 0.7);
    if (Math.abs(delta) > 0.85) this.input.throttle = Math.min(this.input.throttle, 0.28);
    this.input.boost = false;
    this.input.jump = false;
    return this.input;
  }

  get currentTarget(): THREE.Vector3 {
    return this.target;
  }
}
