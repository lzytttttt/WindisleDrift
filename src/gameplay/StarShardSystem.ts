import * as THREE from 'three';
import { SHARD_SPOTS } from '../config/v02Config';
import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import type { SaveManager } from '../utils/SaveManager';
import type { VehicleVFX } from '../vehicle/VehicleVFX';
import type { TerrainSampler } from '../world/TerrainSampler';
import type { WaterSampler } from '../world/WaterSampler';

interface ShardRuntime {
  x: number;
  z: number;
  baseY: number;
  water: boolean;
  offset: number;
  collected: boolean;
  phase: number;
}

/**
 * 30 "wind shards" in one InstancedMesh. Collection milestones are applied by
 * App: +30 % boost, faster drift charge, then the golden star trail.
 */
export class StarShardSystem {
  readonly mesh: THREE.InstancedMesh;
  private events: EventBus;
  private save: SaveManager;
  private vfx: VehicleVFX;
  private shards: ShardRuntime[] = [];
  private matrix = new THREE.Matrix4();
  private pos = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private scale = new THREE.Vector3(1, 1, 1);
  private axisY = new THREE.Vector3(0, 1, 0);

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSampler,
    water: WaterSampler,
    events: EventBus,
    save: SaveManager,
    vfx: VehicleVFX,
  ) {
    this.events = events;
    this.save = save;
    this.vfx = vfx;

    const geo = new THREE.OctahedronGeometry(0.32, 0);
    geo.scale(0.8, 1.25, 0.8);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd15c });
    this.mesh = new THREE.InstancedMesh(geo, mat, SHARD_SPOTS.length);
    this.mesh.name = 'WindShards';
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    SHARD_SPOTS.forEach((spot, i) => {
      const isWater = spot.water ?? false;
      const baseY = isWater ? water.getSurface(spot.x, spot.z, 0) : terrain.getHeight(spot.x, spot.z);
      const offset = spot.yOffset ?? (isWater ? 1.25 : 1.35);
      this.shards.push({
        x: spot.x,
        z: spot.z,
        baseY,
        water: isWater,
        offset,
        collected: save.data.collectedShards.includes(i),
        phase: i * 0.73,
      });
    });

    this.writeMatrices(0);
    scene.add(this.mesh);
  }

  private writeMatrices(time: number): void {
    for (let i = 0; i < this.shards.length; i++) {
      const shard = this.shards[i];
      if (shard.collected) {
        this.scale.setScalar(0);
        this.pos.set(shard.x, shard.baseY - 30, shard.z);
      } else {
        const y = shard.baseY + shard.offset + Math.sin(time * 1.4 + shard.phase) * 0.22;
        this.pos.set(shard.x, y, shard.z);
        this.quat.setFromAxisAngle(this.axisY, time * 1.6 + shard.phase);
        const pulse = 1 + Math.sin(time * 2.4 + shard.phase) * 0.08;
        this.scale.setScalar(pulse);
      }
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.mesh.setMatrixAt(i, this.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(_dt: number, time: number, state: VehicleState): void {
    this.writeMatrices(time);
    for (let i = 0; i < this.shards.length; i++) {
      const shard = this.shards[i];
      if (shard.collected) continue;
      const dx = state.position.x - shard.x;
      const dz = state.position.z - shard.z;
      if (dx * dx + dz * dz > 4.6) continue;
      shard.collected = true;
      this.scale.setScalar(0);
      this.pos.set(shard.x, shard.baseY - 30, shard.z);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.mesh.setMatrixAt(i, this.matrix);
      this.mesh.instanceMatrix.needsUpdate = true;
      this.save.markShard(i);
      const total = this.totalCollected;
      this.vfx.goldenBurst(shard.x, shard.baseY + 1.2, shard.z);
      this.events.emit('shard:collected', { shardId: i, totalCollected: total });
      this.events.emit('hint', { text: `晴风星屑 · ${total} / ${this.shards.length}`, duration: 2.4 });
    }
  }

  get totalCollected(): number {
    return this.shards.reduce((sum, shard) => (shard.collected ? sum + 1 : sum), 0);
  }

  get total(): number {
    return this.shards.length;
  }

  get collectedIds(): number[] {
    return this.shards.map((shard, i) => (shard.collected ? i : -1)).filter((i) => i >= 0);
  }

  nearestUncollected(px: number, pz: number): { x: number; z: number; label: string; distance: number } | null {
    let best: ShardRuntime | null = null;
    let bestDist = Infinity;
    for (const shard of this.shards) {
      if (shard.collected) continue;
      const d = Math.hypot(shard.x - px, shard.z - pz);
      if (d < bestDist) {
        bestDist = d;
        best = shard;
      }
    }
    return best ? { x: best.x, z: best.z, label: '晴风星屑', distance: bestDist } : null;
  }
}
