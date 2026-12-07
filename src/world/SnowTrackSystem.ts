import * as THREE from 'three';
import type { VehicleState } from '../core/types';
import { createRng } from '../core/utils';
import type { TerrainSampler } from './TerrainSampler';

const MAX_TRACKS = 400;
const STEP_DISTANCE = 0.75;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * 400-slot ring buffer of pressed snow tire prints. One InstancedMesh, zero
 * per-frame allocations, aligned to the analytic terrain normal.
 */
export class SnowTrackSystem {
  readonly mesh: THREE.InstancedMesh;
  private terrain: TerrainSampler;
  private rng = createRng(4813);
  private cursor = 0;
  private accum = 0;
  private matrix = new THREE.Matrix4();
  private pos = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private qTilt = new THREE.Quaternion();
  private qYaw = new THREE.Quaternion();
  private scale = new THREE.Vector3();
  private normalVec = new THREE.Vector3();
  private normal = { x: 0, y: 1, z: 0 };

  constructor(scene: THREE.Scene, terrain: TerrainSampler) {
    this.terrain = terrain;
    const geo = new THREE.PlaneGeometry(0.34, 0.72);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x7ca8de,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_TRACKS);
    this.mesh.name = 'SnowTireTracks';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.matrix.makeScale(0, 0, 0);
    for (let i = 0; i < MAX_TRACKS; i++) this.mesh.setMatrixAt(i, this.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);
  }

  update(dt: number, state: VehicleState): void {
    const onSnow = state.mode === 'LAND' && state.surfaceBiome.snow > 0.45;
    if (!onSnow || Math.abs(state.speed) < 1.2) {
      this.accum = Math.min(this.accum, STEP_DISTANCE * 0.9);
      return;
    }
    this.accum += Math.abs(state.speed) * dt;
    while (this.accum >= STEP_DISTANCE) {
      this.accum -= STEP_DISTANCE;
      this.stampPair(state);
    }
  }

  private stampPair(state: VehicleState): void {
    const fx = Math.sin(state.heading);
    const fz = Math.cos(state.heading);
    const rx = Math.cos(state.heading);
    const rz = -Math.sin(state.heading);
    for (const side of [-1, 1]) {
      const x = state.position.x - fx * 1.12 + rx * side * 0.92;
      const z = state.position.z - fz * 1.12 + rz * side * 0.92;
      const y = this.terrain.getHeight(x, z) + 0.022;
      this.terrain.getNormal(x, z, this.normal);
      this.normalVec.set(this.normal.x, this.normal.y, this.normal.z);
      this.qTilt.setFromUnitVectors(UP, this.normalVec);
      this.qYaw.setFromAxisAngle(UP, state.heading);
      this.quat.copy(this.qTilt).multiply(this.qYaw);
      this.pos.set(x, y, z);
      const wobble = 0.9 + this.rng() * 0.2;
      this.scale.set(wobble, 1, 0.94 + this.rng() * 0.12);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.mesh.setMatrixAt(this.cursor, this.matrix);
      this.cursor = (this.cursor + 1) % MAX_TRACKS;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.matrix.makeScale(0, 0, 0);
    for (let i = 0; i < MAX_TRACKS; i++) this.mesh.setMatrixAt(i, this.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.cursor = 0;
    this.accum = 0;
  }
}
