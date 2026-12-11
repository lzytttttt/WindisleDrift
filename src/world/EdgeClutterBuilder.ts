import * as THREE from 'three';
import { FARM_LAYOUT, GRID_ORIGIN_X, GRID_ORIGIN_Z } from '../config/v07FarmConfig';
import { LANDMARKS } from '../config/worldConfig';
import { createRng } from '../core/utils';
import { patchGhibliToonMaterial } from '../shaders/ghibliToonPatch';
import { bakeGeometryBottomAO } from '../utils/bakeVertexAO';
import { makeToonGradient } from '../utils/ColoredMeshBuilder';
import type { TerrainSampler } from './TerrainSampler';

interface RingAnchor {
  x: number;
  z: number;
  radiusX: number;
  radiusZ: number;
  count: number;
  avoidAngle?: number;
  avoidWidth?: number;
}

const FENCE_MIN_X = GRID_ORIGIN_X - 2.2;
const FENCE_MAX_X = GRID_ORIGIN_X + (FARM_LAYOUT.cols - 1) * FARM_LAYOUT.pitch + 2.2;
const FENCE_MIN_Z = GRID_ORIGIN_Z - 2.2;
const FENCE_MAX_Z = GRID_ORIGIN_Z + (FARM_LAYOUT.rows - 1) * FARM_LAYOUT.pitch + 2.2;

const RING_ANCHORS: RingAnchor[] = [
  // Red cottage: leave the front door path (positive Z) clear.
  { x: LANDMARKS.cottage.x, z: LANDMARKS.cottage.z, radiusX: 3.45, radiusZ: 2.95, count: 18, avoidAngle: Math.PI / 2, avoidWidth: 0.34 },
  // Catbus station: leave the boarding edge clear.
  { x: LANDMARKS.station.x, z: LANDMARKS.station.z, radiusX: 4.35, radiusZ: 3.25, count: 16, avoidAngle: -Math.PI / 2, avoidWidth: 0.36 },
  // Well, artisan table and shipping crate share one low ring band.
  { x: FARM_LAYOUT.well.x, z: FARM_LAYOUT.well.z, radiusX: 1.35, radiusZ: 1.35, count: 6 },
  { x: FARM_LAYOUT.artisanTable.x, z: FARM_LAYOUT.artisanTable.z, radiusX: 1.55, radiusZ: 1.4, count: 6 },
  { x: FARM_LAYOUT.shippingBin.x, z: FARM_LAYOUT.shippingBin.z, radiusX: 1.45, radiusZ: 1.35, count: 6 },
  // Summit pavilion stone skirt.
  { x: LANDMARKS.pavilion.x, z: LANDMARKS.pavilion.z, radiusX: 5.0, radiusZ: 4.4, count: 22 },
];

const STONE_COUNT = 75;

function buildTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const blades = 4;
  for (let b = 0; b < blades; b++) {
    const angle = (b / blades) * Math.PI * 2 + 0.37;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const sideX = -dz;
    const sideZ = dx;
    const width = 0.075 + (b % 2) * 0.02;
    const lean = 0.16 + (b % 3) * 0.045;
    const height = 0.42 + (b % 2) * 0.12;
    positions.push(
      sideX * width, 0, sideZ * width,
      -sideX * width, 0, -sideZ * width,
      dx * lean, height, dz * lean,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  bakeGeometryBottomAO(geometry, 0.36, 0.3);
  return geometry;
}

function buildPebbleGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(0.22, 0);
  geometry.scale(1.28, 0.56, 1.0);
  bakeGeometryBottomAO(geometry, 0.2, 0.24);
  return geometry;
}

function addRing(
  rng: () => number,
  anchor: RingAnchor,
  out: { x: number; z: number }[],
): void {
  let placed = 0;
  let attempts = 0;
  while (placed < anchor.count && attempts < anchor.count * 20) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    if (anchor.avoidAngle !== undefined && anchor.avoidWidth !== undefined) {
      const delta = Math.atan2(
        Math.sin(angle - anchor.avoidAngle),
        Math.cos(angle - anchor.avoidAngle),
      );
      if (Math.abs(delta) < anchor.avoidWidth) continue;
    }
    const radius = 0.9 + rng() * 0.22;
    out.push({
      x: anchor.x + Math.cos(angle) * anchor.radiusX * radius,
      z: anchor.z + Math.sin(angle) * anchor.radiusZ * radius,
    });
    placed++;
  }
}

function addFenceRing(
  rng: () => number,
  out: { x: number; z: number }[],
): void {
  const width = FENCE_MAX_X - FENCE_MIN_X;
  const depth = FENCE_MAX_Z - FENCE_MIN_Z;
  const perimeter = width * 2 + depth * 2;
  const gate = { x: FENCE_MIN_X, z: FARM_LAYOUT.entrance.z };
  let placed = 0;
  // 44 stratified slots leave room for the four gate-adjacent rejects.
  for (let slot = 0; slot < 44 && placed < 36; slot++) {
    const t = (slot + 0.18 + rng() * 0.64) / 44;
    let distance = t * perimeter;
    let x = FENCE_MIN_X;
    let z = FENCE_MIN_Z;
    if (distance < width) {
      x = FENCE_MIN_X + distance;
    } else if ((distance -= width) < depth) {
      x = FENCE_MAX_X;
      z = FENCE_MIN_Z + distance;
    } else if ((distance -= depth) < width) {
      x = FENCE_MAX_X - distance;
      z = FENCE_MAX_Z;
    } else {
      distance -= width;
      x = FENCE_MIN_X;
      z = FENCE_MAX_Z - distance;
    }
    // Keep the west entrance lane readable.
    if (Math.hypot(x - gate.x, z - gate.z) < 2.4) continue;
    out.push({
      x: x + (x === FENCE_MIN_X ? -0.26 : x === FENCE_MAX_X ? 0.26 : (rng() - 0.5) * 0.2),
      z: z + (z === FENCE_MIN_Z ? -0.26 : z === FENCE_MAX_Z ? 0.26 : (rng() - 0.5) * 0.2),
    });
    placed++;
  }
}

/**
 * v1.1 edge blending clutter.
 *
 * Two static InstancedMeshes (one draw call each) plant the architecture into
 * the meadow: a deterministic ring of tiny grass tufts and half-buried moss
 * pebbles. No per-frame CPU updates, no external textures.
 */
export class EdgeClutterBuilder {
  readonly group = new THREE.Group();
  private tuftGeometry: THREE.BufferGeometry;
  private pebbleGeometry: THREE.BufferGeometry;
  private tuftMaterial: THREE.MeshToonMaterial;
  private pebbleMaterial: THREE.MeshToonMaterial;
  private gradient: THREE.Texture;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    private readonly terrain: TerrainSampler,
  ) {
    this.group.name = 'EdgeClutterV11';
    this.gradient = makeToonGradient();
    this.tuftGeometry = buildTuftGeometry();
    this.pebbleGeometry = buildPebbleGeometry();
    this.tuftMaterial = patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        vertexColors: true,
        gradientMap: this.gradient,
        side: THREE.DoubleSide,
      }),
      { rimScale: 0.55 },
    );
    this.pebbleMaterial = patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        vertexColors: true,
        gradientMap: this.gradient,
      }),
      { rimScale: 0.45 },
    );

    const rng = createRng(11015);
    const tuftSpots: { x: number; z: number }[] = [];
    for (const anchor of RING_ANCHORS) addRing(rng, anchor, tuftSpots);
    addFenceRing(rng, tuftSpots);

    const stoneSpots: { x: number; z: number }[] = [];
    for (const anchor of RING_ANCHORS) {
      addRing(rng, { ...anchor, count: Math.max(4, Math.round(anchor.count * 0.55)) }, stoneSpots);
    }
    addFenceRing(rng, stoneSpots);
    while (stoneSpots.length > STONE_COUNT) stoneSpots.pop();

    this.buildTufts(rng, tuftSpots);
    this.buildStones(rng, stoneSpots);
    scene.add(this.group);
  }

  private buildTufts(rng: () => number, spots: { x: number; z: number }[]): void {
    const mesh = new THREE.InstancedMesh(this.tuftGeometry, this.tuftMaterial, spots.length);
    mesh.name = 'EdgeClutterTufts';
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    const axisY = new THREE.Vector3(0, 1, 0);
    const palette = [0x4e8c4b, 0x6da85d, 0x7fb05a, 0x5d9550];

    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i];
      position.set(spot.x, this.terrain.getHeight(spot.x, spot.z) - 0.02, spot.z);
      quaternion.setFromAxisAngle(axisY, rng() * Math.PI * 2);
      const s = 0.75 + rng() * 0.75;
      scale.set(s, s * (0.82 + rng() * 0.35), s);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(i, matrix);
      color.setHex(palette[Math.floor(rng() * palette.length)]);
      const light = 0.86 + rng() * 0.28;
      color.multiplyScalar(light);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);
  }

  private buildStones(rng: () => number, spots: { x: number; z: number }[]): void {
    const mesh = new THREE.InstancedMesh(this.pebbleGeometry, this.pebbleMaterial, spots.length);
    mesh.name = 'EdgeClutterPebbles';
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    const axisY = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i];
      position.set(spot.x, this.terrain.getHeight(spot.x, spot.z) - 0.03, spot.z);
      quaternion.setFromAxisAngle(axisY, rng() * Math.PI * 2);
      const s = 0.62 + rng() * 0.72;
      scale.set(s, s * (0.72 + rng() * 0.3), s);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(i, matrix);

      const roll = rng();
      if (roll < 0.58) color.setHex(0xb9b3a4);
      else if (roll < 0.86) color.setHex(0x6f9457);
      else if (roll < 0.95) color.setHex(0xf6f2e2);
      else color.setHex(0xf0c95b);
      const light = 0.88 + rng() * 0.2;
      color.multiplyScalar(light);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);
  }

  /** Idempotent teardown: two geometries, two materials, one gradient map. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.tuftGeometry.dispose();
    this.pebbleGeometry.dispose();
    this.tuftMaterial.dispose();
    this.pebbleMaterial.dispose();
    this.gradient.dispose();
    this.group.removeFromParent();
  }
}
