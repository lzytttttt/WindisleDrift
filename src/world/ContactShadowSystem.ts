import * as THREE from 'three';
import type { VehicleState } from '../core/types';
import { clamp, lerp } from '../core/utils';
import type { SkyIslandBuilder } from './SkyIslandBuilder';
import type { TerrainSampler } from './TerrainSampler';
import type { WaterSampler } from './WaterSampler';

function makeContactTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 63);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.36, 'rgba(255,255,255,0.66)');
  grad.addColorStop(0.72, 'rgba(255,255,255,0.2)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface StaticShadowSource {
  getShadowSpots(): { x: number; z: number; y: number }[];
}

/**
 * V4.2: altitude-aware soft blob shadows.
 * One shared radial texture, one dynamic quad for the Gull and one instanced
 * mesh for the five residents + six sheep. Zero shadow-map cost.
 */
export class ContactShadowSystem {
  readonly group = new THREE.Group();
  private terrain: TerrainSampler;
  private water: WaterSampler;
  private skyIsland: SkyIslandBuilder;
  private vehicleShadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private staticShadows: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private staticSources: StaticShadowSource[] = [];
  private matrix = new THREE.Matrix4();
  private position = new THREE.Vector3();
  private quaternion = new THREE.Quaternion();
  private scale = new THREE.Vector3();
  private spots: { x: number; z: number; y: number }[] = [];

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSampler,
    water: WaterSampler,
    skyIsland: SkyIslandBuilder,
  ) {
    this.terrain = terrain;
    this.water = water;
    this.skyIsland = skyIsland;
    const texture = makeContactTexture();
    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.rotateX(-Math.PI / 2);

    const vehicleMat = new THREE.MeshBasicMaterial({
      map: texture,
      color: 0x3a5683,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.vehicleShadow = new THREE.Mesh(geometry, vehicleMat);
    this.vehicleShadow.frustumCulled = false;
    this.vehicleShadow.renderOrder = 2;
    this.group.add(this.vehicleShadow);

    const staticMat = new THREE.MeshBasicMaterial({
      map: texture,
      color: 0x3a5683,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.staticShadows = new THREE.InstancedMesh(geometry, staticMat, 12);
    this.staticShadows.count = 0;
    this.staticShadows.frustumCulled = false;
    this.staticShadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.staticShadows.renderOrder = 1;
    this.group.add(this.staticShadows);
    scene.add(this.group);
  }

  setStaticProviders(...sources: StaticShadowSource[]): void {
    this.staticSources = sources;
    let count = 0;
    for (const source of sources) count += source.getShadowSpots().length;
    this.staticShadows.count = Math.min(count, 32);
  }

  update(state: VehicleState, time: number): void {
    const px = state.position.x;
    const pz = state.position.z;
    const platformY = this.platformTop(px, pz, state.position.y);
    const ground = platformY ?? Math.max(this.terrain.getHeight(px, pz), 0);
    const water = this.water.getOceanSurface(px, pz, time);
    const support = platformY !== null ? platformY : Math.max(ground, water);
    const altitude = Math.max(0, state.position.y - support);
    const t = clamp(altitude / 35, 0, 1);

    this.vehicleShadow.position.set(px, support + 0.055, pz);
    this.vehicleShadow.rotation.y = state.heading;
    const footprint = state.mode === 'GLIDING' ? 1.08 : 1;
    const size = lerp(1, 2.2, t) * footprint;
    this.vehicleShadow.scale.set(3.1 * size, 1, 2.65 * size);
    this.vehicleShadow.material.opacity = lerp(0.42, 0.1, t) * (state.mode === 'WATER_FLOAT' ? 0.55 : 1);

    let index = 0;
    this.spots.length = 0;
    for (const source of this.staticSources) {
      for (const spot of source.getShadowSpots()) this.spots.push(spot);
    }
    for (const spot of this.spots) {
      if (index >= this.staticShadows.count) break;
      this.position.set(spot.x, spot.y + 0.04, spot.z);
      this.quaternion.identity();
      this.scale.set(1.55, 1, 1.3);
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.staticShadows.setMatrixAt(index++, this.matrix);
    }
    this.staticShadows.instanceMatrix.needsUpdate = true;
  }

  private platformTop(x: number, z: number, y: number): number | null {
    const platform = this.skyIsland.platform;
    if (Math.hypot(x - platform.x, z - platform.z) > platform.radius) return null;
    const top = platform.getTopY();
    return y >= top - 1.4 ? top : null;
  }
}
