import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import { clamp, createRng, damp } from '../core/utils';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import type { TerrainSampler } from './TerrainSampler';

type SheepState = 'GRAZE' | 'WANDER' | 'HOP_AWAY' | 'VISIT';

interface Sheep {
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  yaw: number;
  state: SheepState;
  timer: number;
  targetX: number;
  targetZ: number;
  hop: number;
  hopVel: number;
  phase: number;
  cooldown: number;
}

interface Gull {
  side: number;
  ahead: number;
  height: number;
  phase: number;
  x: number;
  y: number;
  z: number;
}

const SHEEP_SPOTS = [
  { x: 22, z: 18 },
  { x: 31, z: 11 },
  { x: 17, z: 27 },
  { x: 94, z: -18 },
  { x: 103, z: -21 },
  { x: 86, z: 4 },
];

/**
 * Gentle ambient life: six fluffy sheep on the station and windmill slopes,
 * plus 2–3 wingman seagulls that join during water runs and glider flight.
 * Sheep share one InstancedMesh; gulls share another.
 */
export class CompanionAnimals {
  private terrain: TerrainSampler;
  private events: EventBus;
  private rng = createRng(76031);
  private sheepMesh: THREE.InstancedMesh;
  private sheep: Sheep[] = [];
  private gullMesh: THREE.InstancedMesh;
  private gulls: Gull[] = [];
  private gullActive = false;
  private gullTimer = 0;
  private gullCooldown = 8;
  private gullHintShown = false;
  private campfireSpot: { x: number; z: number } | null = null;
  private campfireHost: Sheep | null = null;
  private matrix = new THREE.Matrix4();
  private position = new THREE.Vector3();
  private quaternion = new THREE.Quaternion();
  private euler = new THREE.Euler();
  private scale = new THREE.Vector3();

  constructor(scene: THREE.Scene, terrain: TerrainSampler, events: EventBus) {
    this.terrain = terrain;
    this.events = events;
    this.sheepMesh = this.buildSheepMesh();
    scene.add(this.sheepMesh);
    for (let i = 0; i < SHEEP_SPOTS.length; i++) {
      const spot = SHEEP_SPOTS[i];
      const x = spot.x + (this.rng() - 0.5) * 3;
      const z = spot.z + (this.rng() - 0.5) * 3;
      this.sheep.push({
        homeX: x,
        homeZ: z,
        x,
        z,
        yaw: this.rng() * Math.PI * 2,
        state: 'GRAZE',
        timer: 2 + this.rng() * 4,
        targetX: x,
        targetZ: z,
        hop: 0,
        hopVel: 0,
        phase: this.rng() * Math.PI * 2,
        cooldown: 0,
      });
    }
    this.gullMesh = this.buildGullMesh();
    scene.add(this.gullMesh);
    for (let i = 0; i < 3; i++) {
      this.gulls.push({
        side: i === 1 ? 0 : i === 0 ? -1 : 1,
        ahead: 4.5 + i * 1.6,
        height: 1.8 + i * 0.6,
        phase: this.rng() * Math.PI * 2,
        x: 0,
        y: -100,
        z: 0,
      });
    }
  }

  private buildSheepMesh(): THREE.InstancedMesh {
    const builder = new ColoredMeshBuilder();
    builder.add(new THREE.SphereGeometry(0.62, 10, 8), 0xf6f2e8, 0, 0.72, 0, 0, 0, 0, 1.1, 0.84, 1.35);
    builder.add(new THREE.SphereGeometry(0.35, 9, 7), 0xf9f7f0, 0.08, 0.88, 0.58);
    builder.add(new THREE.SphereGeometry(0.26, 8, 6), 0x5b4a41, 0.1, 0.96, 0.88, 0, 0, 0, 0.85, 0.9, 0.9);
    for (const side of [-1, 1]) {
      builder.add(new THREE.SphereGeometry(0.1, 6, 5), 0x4d3e36, 0.1 + side * 0.24, 1.06, 0.95, 0, 0, side * 0.5, 0.8, 1.2, 0.5);
      builder.add(new THREE.SphereGeometry(0.045, 5, 4), 0xffffff, 0.08 + side * 0.09, 1.02, 1.12);
    }
    builder.add(new THREE.SphereGeometry(0.07, 5, 4), 0x332a26, 0.1, 0.9, 1.14);
    for (const sx of [-0.34, 0.34]) {
      for (const sz of [-0.38, 0.38]) {
        builder.add(new THREE.CylinderGeometry(0.075, 0.09, 0.42, 5), 0x57443a, sx, 0.22, sz);
      }
    }
    const geo = builder.buildGeometry();
    const mat = makeToonVertexMaterial(makeToonGradient());
    const mesh = new THREE.InstancedMesh(geo ?? new THREE.SphereGeometry(0.5, 6, 5), mat, SHEEP_SPOTS.length);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return mesh;
  }

  private buildGullMesh(): THREE.InstancedMesh {
    const builder = new ColoredMeshBuilder();
    builder.add(new THREE.SphereGeometry(0.22, 8, 6), 0xfbfaf4, 0, 0, 0, 0, 0, 0, 1, 0.7, 1.8);
    builder.add(new THREE.SphereGeometry(0.13, 7, 5), 0xf4f2e9, 0, 0.07, 0.34, 0, 0, 0, 1, 0.9, 0.9);
    builder.add(new THREE.ConeGeometry(0.05, 0.23, 5), 0xf0b23e, 0, 0.05, 0.49, Math.PI / 2, 0, 0);
    for (const side of [-1, 1]) {
      builder.add(new THREE.BoxGeometry(0.86, 0.035, 0.24), 0xffffff, side * 0.52, 0.06, -0.02, 0, 0, side * 0.18);
      builder.add(new THREE.BoxGeometry(0.34, 0.03, 0.16), 0xd7d5cc, side * 0.76, 0.04, -0.11, 0, 0, side * 0.12);
    }
    builder.add(new THREE.ConeGeometry(0.14, 0.3, 4), 0xeae7dc, 0, 0.02, -0.42, -Math.PI / 2, 0, 0);
    const geo = builder.buildGeometry();
    const mat = makeToonVertexMaterial(makeToonGradient());
    const mesh = new THREE.InstancedMesh(geo ?? new THREE.SphereGeometry(0.2, 6, 5), mat, 3);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return mesh;
  }

  update(dt: number, time: number, state: VehicleState): void {
    this.updateSheep(dt, time, state);
    this.updateGulls(dt, time, state);
  }

  private updateSheep(dt: number, time: number, state: VehicleState): void {
    for (let i = 0; i < this.sheep.length; i++) {
      const sheep = this.sheep[i];
      sheep.cooldown = Math.max(0, sheep.cooldown - dt);
      const distance = Math.hypot(state.position.x - sheep.x, state.position.z - sheep.z);
      if (
        distance < 6 &&
        Math.abs(state.speed) > 0.4 &&
        sheep.cooldown <= 0 &&
        sheep.state !== 'HOP_AWAY' &&
        sheep.state !== 'VISIT'
      ) {
        this.startHop(sheep, state.position.x, state.position.z);
        sheep.cooldown = 4;
      }

      if (sheep.state === 'VISIT') {
        const camp = this.campfireSpot;
        if (!camp) {
          sheep.state = 'WANDER';
          sheep.timer = 2 + this.rng() * 2;
          this.pickWanderTarget(sheep);
        } else {
          const dx = sheep.targetX - sheep.x;
          const dz = sheep.targetZ - sheep.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.45) {
            sheep.x += (dx / d) * 0.72 * dt;
            sheep.z += (dz / d) * 0.72 * dt;
            sheep.yaw = damp(sheep.yaw, Math.atan2(dx, dz), 3.2, dt);
          } else {
            sheep.yaw = damp(
              sheep.yaw,
              Math.atan2(camp.x - sheep.x, camp.z - sheep.z),
              2.4,
              dt,
            );
          }
        }
      } else if (sheep.state === 'HOP_AWAY') {
        sheep.timer -= dt;
        const dx = sheep.targetX - sheep.x;
        const dz = sheep.targetZ - sheep.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.3) {
          const speed = 2.4;
          sheep.x += (dx / d) * speed * dt;
          sheep.z += (dz / d) * speed * dt;
          sheep.yaw = Math.atan2(dx, dz);
        }
        sheep.hopVel -= 9.5 * dt;
        sheep.hop += sheep.hopVel * dt;
        if (sheep.hop <= 0) {
          sheep.hop = 0;
          sheep.hopVel = 0;
        }
        if (sheep.timer <= 0) {
          sheep.state = 'WANDER';
          sheep.timer = 2 + this.rng() * 3;
          this.pickWanderTarget(sheep);
        }
      } else if (sheep.state === 'WANDER') {
        sheep.timer -= dt;
        const dx = sheep.targetX - sheep.x;
        const dz = sheep.targetZ - sheep.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.4) {
          sheep.x += (dx / d) * 0.45 * dt;
          sheep.z += (dz / d) * 0.45 * dt;
          sheep.yaw = damp(sheep.yaw, Math.atan2(dx, dz), 2.5, dt);
        }
        if (sheep.timer <= 0) {
          sheep.state = 'GRAZE';
          sheep.timer = 3 + this.rng() * 5;
        }
      } else {
        sheep.timer -= dt;
        if (sheep.timer <= 0) {
          sheep.state = 'WANDER';
          sheep.timer = 3 + this.rng() * 3;
          this.pickWanderTarget(sheep);
        }
      }

      const ground = this.terrain.getHeight(sheep.x, sheep.z);
      const graze = sheep.state === 'GRAZE' ? 0.1 : 0;
      this.euler.set(graze + Math.sin(time * 1.5 + sheep.phase) * 0.015, sheep.yaw, 0);
      this.quaternion.setFromEuler(this.euler);
      this.position.set(sheep.x, ground + 0.02 + sheep.hop, sheep.z);
      const breathe = 1 + Math.sin(time * 1.8 + sheep.phase) * 0.018;
      this.scale.set(breathe, breathe * (1 + sheep.hop * 0.04), breathe);
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.sheepMesh.setMatrixAt(i, this.matrix);
    }
    this.sheepMesh.instanceMatrix.needsUpdate = true;
  }

  private startHop(sheep: Sheep, fromX: number, fromZ: number): void {
    let dx = sheep.x - fromX;
    let dz = sheep.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    sheep.targetX = clamp(sheep.homeX + dx * (3.5 + this.rng() * 2.5), -200, 200);
    sheep.targetZ = clamp(sheep.homeZ + dz * (3.5 + this.rng() * 2.5), -200, 200);
    sheep.state = 'HOP_AWAY';
    sheep.timer = 0.85 + this.rng() * 0.45;
    sheep.hop = 0.001;
    sheep.hopVel = 2.6 + this.rng() * 1.2;
  }

  private pickWanderTarget(sheep: Sheep): void {
    const a = this.rng() * Math.PI * 2;
    const r = 1.5 + this.rng() * 4.5;
    sheep.targetX = sheep.homeX + Math.cos(a) * r;
    sheep.targetZ = sheep.homeZ + Math.sin(a) * r;
  }

  private updateGulls(dt: number, time: number, state: VehicleState): void {
    this.gullCooldown = Math.max(0, this.gullCooldown - dt);
    const canSummon =
      state.mode === 'GLIDING' || (state.mode === 'WATER_FLOAT' && Math.abs(state.speed) > 12);
    if (!this.gullActive && canSummon && this.gullCooldown <= 0) {
      this.gullActive = true;
      this.gullTimer = 8 + this.rng() * 4;
      this.gullCooldown = 24;
      if (!this.gullHintShown) {
        this.gullHintShown = true;
        this.events.emit('hint', { text: '海鸥们从侧上方俯冲下来，在翼尖旁陪你飞一段', duration: 3.2 });
      }
    }

    if (this.gullActive) {
      this.gullTimer -= dt;
      if (this.gullTimer <= 0) {
        this.gullActive = false;
        this.gullCooldown = 20 + this.rng() * 8;
      }
    }

    const fx = Math.sin(state.heading);
    const fz = Math.cos(state.heading);
    const rx = Math.cos(state.heading);
    const rz = -Math.sin(state.heading);
    const leaving = this.gullActive && this.gullTimer < 1.8;
    for (let i = 0; i < this.gulls.length; i++) {
      const gull = this.gulls[i];
      if (!this.gullActive) {
        this.scale.set(0.001, 0.001, 0.001);
        this.position.set(gull.x, -100, gull.z);
        this.quaternion.identity();
        this.matrix.compose(this.position, this.quaternion, this.scale);
        this.gullMesh.setMatrixAt(i, this.matrix);
        continue;
      }
      const wobble = Math.sin(time * 1.3 + gull.phase) * 0.8;
      const spread = leaving ? 2.6 : 1;
      const ahead = gull.ahead + Math.sin(time * 0.9 + gull.phase) * 1.0;
      const side = gull.side * (4.8 + Math.sin(time * 1.1 + gull.phase) * 0.7) * spread;
      const targetX = state.position.x + fx * ahead + rx * side;
      const targetZ = state.position.z + fz * ahead + rz * side;
      const targetY = state.position.y + gull.height + wobble + (leaving ? 3.5 : 0);
      gull.x = damp(gull.x, targetX, 2.8, dt);
      gull.y = damp(gull.y, targetY, 2.2, dt);
      gull.z = damp(gull.z, targetZ, 2.8, dt);
      const bank = gull.side * (leaving ? 0.45 : 0.2) + Math.sin(time * 2.2 + gull.phase) * 0.08;
      this.euler.set(Math.sin(time * 1.9 + gull.phase) * 0.06, state.heading, bank);
      this.quaternion.setFromEuler(this.euler);
      const flap = 1 + Math.sin(time * 9 + gull.phase) * 0.09;
      this.scale.set(1, flap, 1);
      this.position.set(gull.x, gull.y, gull.z);
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.gullMesh.setMatrixAt(i, this.matrix);
    }
    this.gullMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * V5.3 campfire companion: the nearest sheep within 32 m ambles to a spot
   * 4.5 m from the fire and quietly keeps the camper company.
   */
  setCampfireSpot(x: number, z: number): void {
    this.campfireSpot = { x, z };
    let best: Sheep | null = null;
    let bestDist = 32;
    for (const sheep of this.sheep) {
      const d = Math.hypot(sheep.x - x, sheep.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = sheep;
      }
    }
    if (this.campfireHost && this.campfireHost !== best && this.campfireHost.state === 'VISIT') {
      this.campfireHost.state = 'WANDER';
      this.campfireHost.timer = 2 + this.rng() * 2;
      this.pickWanderTarget(this.campfireHost);
    }
    this.campfireHost = best;
    if (!best) return;
    const dx = best.x - x;
    const dz = best.z - z;
    const d = Math.hypot(dx, dz) || 1;
    best.targetX = x + (dx / d) * 4.5;
    best.targetZ = z + (dz / d) * 4.5;
    best.state = 'VISIT';
    best.timer = 0;
    best.cooldown = 4;
  }

  clearCampfireSpot(): void {
    this.campfireSpot = null;
    if (this.campfireHost && this.campfireHost.state === 'VISIT') {
      this.campfireHost.state = 'WANDER';
      this.campfireHost.timer = 2 + this.rng() * 2;
      this.pickWanderTarget(this.campfireHost);
    }
    this.campfireHost = null;
  }

  /** Grounded sheep anchors for the v0.4 contact-shadow layer. */
  getShadowSpots(): { x: number; z: number; y: number }[] {
    return this.sheep.map((sheep) => ({
      x: sheep.x,
      z: sheep.z,
      y: this.terrain.getHeight(sheep.x, sheep.z),
    }));
  }

  /** Horn on the meadow makes nearby sheep hop away with a happy little jolt. */
  horn(px: number, pz: number): void {
    for (const sheep of this.sheep) {
      const d = Math.hypot(sheep.x - px, sheep.z - pz);
      if (d < 13 && sheep.state !== 'HOP_AWAY') {
        this.startHop(sheep, px, pz);
        sheep.cooldown = 3;
      }
    }
  }

  getDebugSnapshot(): Record<string, unknown> {
    return {
      sheep: this.sheep.map((s) => ({
        x: Number(s.x.toFixed(1)),
        z: Number(s.z.toFixed(1)),
        state: s.state,
      })),
      gulls: {
        active: this.gullActive,
        timer: Number(this.gullTimer.toFixed(1)),
      },
    };
  }
}
