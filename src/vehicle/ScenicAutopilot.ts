import * as THREE from 'three';
import {
  ISLAND_SCENIC_ROUTE,
  SCENIC_ROUTE,
  SCENIC_ROUTE_LABELS,
  type ScenicRouteId,
} from '../config/v04Config';
import type { DriveInput, ObstacleCircle, VehicleState } from '../core/types';
import { angleDelta, clamp } from '../core/utils';

interface RouteData {
  curve: THREE.CatmullRomCurve3;
  length: number;
  /** Flattened x/z samples used for zero-allocation nearest-point projection. */
  samples: Float32Array;
}

const SAMPLE_COUNT = 240;
const LOOK_AHEAD = 10;
const LEASH = 14;
const STALL_SPEED = 0.8;
const STALL_DELAY = 2.2;
const REVERSE_TIME = 1.0;

/**
 * U-key scenic cruise. The Gull follows a closed loop at a leisurely ~9 m/s,
 * with a 14 m closed-loop leash, zero-GC vector reuse, SpatialGrid look-ahead
 * avoidance and a short reverse-out recovery when a slope or prop blocks it.
 *
 * V5.3 adds a second water-land route: station → south beach → sea arch →
 * Starlight Isle lighthouse → flower-sea coast.
 */
export class ScenicAutopilot {
  active = false;
  private routes: Record<ScenicRouteId, RouteData>;
  private routeKey: ScenicRouteId = 'mainland';
  private route: RouteData;
  private progress = 0;
  private input: DriveInput = { throttle: 0, steer: 0, boost: false, jump: false };
  private target = new THREE.Vector3();
  private obstacles: ObstacleCircle[] = [];
  private obstacleProvider: ((x: number, z: number, out: ObstacleCircle[]) => ObstacleCircle[]) | null = null;
  private stuckTime = 0;
  private reverseTimer = 0;
  private reverseSteer = 0;
  private steerLock = 0;

  constructor() {
    this.routes = {
      mainland: this.buildRoute(SCENIC_ROUTE),
      island: this.buildRoute(ISLAND_SCENIC_ROUTE),
    };
    this.route = this.routes.mainland;
  }

  private buildRoute(points: { x: number; z: number }[]): RouteData {
    const vectors = points.map((p) => new THREE.Vector3(p.x, 0, p.z));
    const curve = new THREE.CatmullRomCurve3(vectors, true, 'centripetal');
    const length = Math.max(1, curve.getLength());
    const samples = new Float32Array(SAMPLE_COUNT * 2);
    const point = new THREE.Vector3();
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      curve.getPointAt(i / SAMPLE_COUNT, point);
      samples[i * 2] = point.x;
      samples[i * 2 + 1] = point.z;
    }
    return { curve, length, samples };
  }

  /** Injected once by GameplayCoordinator so the cruise can peek at props. */
  setObstacleProvider(
    provider: (x: number, z: number, out: ObstacleCircle[]) => ObstacleCircle[],
  ): void {
    this.obstacleProvider = provider;
  }

  start(state: VehicleState): void {
    this.progress = this.nearestProgress(state.position.x, state.position.z);
    this.stuckTime = 0;
    this.reverseTimer = 0;
    this.steerLock = 0;
    this.active = true;
  }

  stop(): void {
    this.active = false;
    this.stuckTime = 0;
    this.reverseTimer = 0;
  }

  get routeId(): ScenicRouteId {
    return this.routeKey;
  }

  get routeName(): string {
    return SCENIC_ROUTE_LABELS[this.routeKey];
  }

  /** Switch sightseeing loops in place and smoothly re-project to the nearest point. */
  setRoute(routeId: ScenicRouteId, state: VehicleState): string {
    if (routeId === this.routeKey) return this.routeName;
    this.routeKey = routeId;
    this.route = this.routes[routeId];
    this.progress = this.nearestProgress(state.position.x, state.position.z);
    this.stuckTime = 0;
    this.reverseTimer = 0;
    this.steerLock = 0;
    return this.routeName;
  }

  cycleRoute(state: VehicleState): string {
    return this.setRoute(this.routeKey === 'mainland' ? 'island' : 'mainland', state);
  }

  private nearestProgress(x: number, z: number): number {
    let best = 0;
    let bestDist = Infinity;
    const samples = this.route.samples;
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const dx = samples[i * 2] - x;
      const dz = samples[i * 2 + 1] - z;
      const d = dx * dx + dz * dz;
      if (d < bestDist) {
        bestDist = d;
        best = i / SAMPLE_COUNT;
      }
    }
    return best;
  }

  getInput(dt: number, state: VehicleState): DriveInput {
    if (this.reverseTimer > 0) {
      this.reverseTimer = Math.max(0, this.reverseTimer - dt);
      this.input.throttle = -0.55;
      this.input.steer = this.reverseSteer;
      this.input.boost = false;
      this.input.jump = false;
      return this.input;
    }

    // 14 m closed-loop leash: progress waits for the Gull to catch up.
    this.route.curve.getPointAt((this.progress + LOOK_AHEAD / this.route.length) % 1, this.target);
    const leashDist = Math.hypot(
      this.target.x - state.position.x,
      this.target.z - state.position.z,
    );
    if (leashDist < LEASH) {
      const advanceSpeed = clamp(Math.max(3.5, Math.abs(state.speed)), 3.5, 9.5);
      this.progress = (this.progress + (advanceSpeed * dt) / this.route.length) % 1;
      this.route.curve.getPointAt(
        (this.progress + LOOK_AHEAD / this.route.length) % 1,
        this.target,
      );
    }

    const desired = Math.atan2(
      this.target.x - state.position.x,
      this.target.z - state.position.z,
    );
    const delta = angleDelta(state.heading, desired);

    // SpatialGrid look-ahead: softly lean away from trees, rocks and the tram.
    let avoid = 0;
    let frontBlocked = false;
    if (this.obstacleProvider) {
      const fx = Math.sin(state.heading);
      const fz = Math.cos(state.heading);
      const rx = Math.cos(state.heading);
      const rz = -Math.sin(state.heading);
      const obstacles = this.obstacleProvider(state.position.x, state.position.z, this.obstacles);
      for (let i = 0; i < obstacles.length; i++) {
        const ob = obstacles[i];
        const dx = ob.x - state.position.x;
        const dz = ob.z - state.position.z;
        const forward = dx * fx + dz * fz;
        if (forward < -0.5 || forward > 7) continue;
        const lateral = dx * rx + dz * rz;
        const clearance = ob.radius + 2.2;
        if (Math.abs(lateral) > clearance) continue;
        const near = 1 - clamp(forward / 7, 0, 1);
        const side = 1 - clamp(Math.abs(lateral) / clearance, 0, 1);
        avoid += (lateral >= 0 ? 1 : -1) * near * side * 1.35;
        if (forward < 4.2 && Math.abs(lateral) < ob.radius + 1.4) frontBlocked = true;
      }
    }
    avoid = clamp(avoid, -1.5, 1.5);

    // Stall detection: brake, re-project, then back out for one second.
    if (Math.abs(state.speed) < STALL_SPEED) {
      this.stuckTime += dt;
    } else {
      this.stuckTime = Math.max(0, this.stuckTime - dt * 2);
    }
    if (this.stuckTime > STALL_DELAY) {
      this.stuckTime = 0;
      this.reverseTimer = REVERSE_TIME;
      this.progress = this.nearestProgress(state.position.x, state.position.z);
      this.reverseSteer = clamp(delta * 1.6, -0.8, 0.8);
      this.input.throttle = -0.55;
      this.input.steer = this.reverseSteer;
      this.input.boost = false;
      this.input.jump = false;
      return this.input;
    }

    this.steerLock += (clamp(-delta * 1.8 + avoid, -1, 1) - this.steerLock) * Math.min(1, dt * 5);
    this.input.steer = clamp(this.steerLock, -1, 1);

    const targetSpeed = state.mode === 'WATER_FLOAT' ? 10 : 9;
    const speedError = targetSpeed - state.speed;
    let throttle = clamp(speedError / 7, -0.45, 0.7);
    if (Math.abs(delta) > 0.85 || frontBlocked) throttle = Math.min(throttle, 0.24);
    this.input.throttle = throttle;
    this.input.boost = false;
    this.input.jump = false;
    return this.input;
  }

  get currentTarget(): THREE.Vector3 {
    return this.target;
  }

  getDebugSnapshot(): Record<string, unknown> {
    return {
      active: this.active,
      route: this.routeKey,
      progress: Number(this.progress.toFixed(3)),
      reverse: Number(this.reverseTimer.toFixed(2)),
      target: `${this.target.x.toFixed(1)}, ${this.target.z.toFixed(1)}`,
    };
  }
}
