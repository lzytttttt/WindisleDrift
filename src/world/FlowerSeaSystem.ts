import * as THREE from 'three';
import { DEBUG_TUNING } from '../config/worldConfig';
import { isInsideFarm } from '../config/v07FarmConfig';
import { isInsideTownPaved } from '../config/v13Config';
import { isInsideCloisterPaved } from '../config/v15Config';
import type { AtmosphereState } from '../core/Atmosphere';
import type { VehicleState } from '../core/types';
import { createRng, smoothstep } from '../core/utils';
import { flowerFragmentShader, flowerVertexShader } from '../shaders/grassShader';
import { createSunShadowUniforms } from '../shaders/shadowUniforms';
import { SHARED_ART_UNIFORMS } from '../shaders/sharedArtUniforms';
import { fbm2 } from './noise';
import type { TerrainSampler } from './TerrainSampler';

const TARGET_FLOWERS = 12000;

/**
 * 12k billboarded flower clusters painted in broad noise-driven colour bands
 * (butter yellow, cornflower, cherry pink, cream). Same wind field and rover
 * parting as the grass so the meadow and flower sea feel like one fabric.
 */
export class FlowerSeaSystem {
  readonly mesh: THREE.InstancedMesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private interactive = 0;
  private fullCount = 0;

  constructor(scene: THREE.Scene, terrain: TerrainSampler) {
    const rng = createRng(48213);
    const geometry = new THREE.PlaneGeometry(1, 1, 1, 1);
    geometry.translate(0, 0.5, 0);

    const material = new THREE.ShaderMaterial({
      vertexShader: flowerVertexShader,
      fragmentShader: flowerFragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uWindStrength: { value: DEBUG_TUNING.flowerWind },
        uVehicleActive: { value: 0 },
        uVehiclePos: { value: new THREE.Vector3(0, 0, 0) },
        uStemColor: { value: new THREE.Color(0x4d8a45) },
        uSunColor: { value: new THREE.Color(0xfff7e0) },
        uShadowTint: { value: new THREE.Color(0x4e74a6) },
        uFogColor: { value: new THREE.Color(0xc5ebff) },
        uFogDensity: { value: 0.00185 },
        uCloudTime: SHARED_ART_UNIFORMS.uCloudTime,
        uWindDir: SHARED_ART_UNIFORMS.uWindDir,
        uCloudShadowStrength: SHARED_ART_UNIFORMS.uCloudShadowStrength,
        ...createSunShadowUniforms(),
      },
      side: THREE.DoubleSide,
      fog: false,
    });
    this.uniforms = material.uniforms;

    const mesh = new THREE.InstancedMesh(geometry, material, TARGET_FLOWERS);
    mesh.frustumCulled = false;

    const phases = new Float32Array(TARGET_FLOWERS);
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const flowerPalette = [
      new THREE.Color(0xf2c63a),
      new THREE.Color(0xf07fa6),
      new THREE.Color(0x4b8fe0),
      new THREE.Color(0xf3ddb0),
    ];
    const color = new THREE.Color();
    const axisY = new THREE.Vector3(0, 1, 0);

    let count = 0;
    let attempts = 0;
    while (count < TARGET_FLOWERS && attempts < 220000) {
      attempts++;
      const roll = rng();
      let cx = 95;
      let cz = -2;
      let radius = 78;
      let acceptance = 0.92;
      if (roll >= 0.72 && roll < 0.88) {
        cx = 72;
        cz = 25;
        radius = 50;
        acceptance = 0.7;
      } else if (roll >= 0.88 && roll < 0.96) {
        cx = 4;
        cz = 10;
        radius = 34;
        acceptance = 0.32;
      } else if (roll >= 0.96) {
        cx = 25;
        cz = 168;
        radius = 50;
        acceptance = 0.26;
      }
      const ang = rng() * Math.PI * 2;
      const rr = Math.sqrt(rng()) * radius;
      const x = cx + Math.cos(ang) * rr;
      const z = cz + Math.sin(ang) * rr;
      const y = terrain.getHeight(x, z);
      if (y < 1.8 || y > 20.5) continue;
      if (rng() > acceptance) continue;
      if (terrain.getRoadDistance(x, z) < 1.1) continue;
      if (isInsideFarm(x, z, 0.4)) continue;
      if (isInsideTownPaved(x, z, 0.45)) continue;
      if (isInsideCloisterPaved(x, z, 0.4)) continue;

      const band = fbm2(x * 0.0175 + 3.2, z * 0.0175 - 5.1, 3);
      const v = band * 0.5 + 0.5;
      let index = 0;
      if (v > 0.58) index = 1;
      if (v > 0.66) index = 2;
      if (v > 0.74) index = 3;
      if (rng() < 0.05) index = Math.floor(rng() * 4);
      color.copy(flowerPalette[index]);
      const light = 0.94 + rng() * 0.14;
      color.multiplyScalar(light);

      const size = (0.62 + rng() * 0.58) * (1 - smoothstep(18.5, 21.0, y) * 0.45);
      position.set(x, y, z);
      quaternion.setFromAxisAngle(axisY, rng() * Math.PI * 2);
      scale.set(size * 0.9, size * 1.05, size);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(count, matrix);
      mesh.setColorAt(count, color);
      phases[count] = rng();
      count++;
    }

    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    this.fullCount = count;
    this.mesh = mesh;
    scene.add(mesh);
  }

  /** Quality preset: shrink the visible instance count without rebuilding. */
  setCount(target: number): void {
    this.mesh.count = Math.max(1, Math.min(this.fullCount, Math.round(target)));
  }

  update(dt: number, time: number, state: VehicleState, atm: AtmosphereState): void {
    const u = this.uniforms;
    u.uTime.value = time;
    u.uWindStrength.value = DEBUG_TUNING.flowerWind;
    const targetActive = state.mode === 'WATER_FLOAT' ? 0 : Math.min(1, Math.abs(state.speed) / 2.5);
    this.interactive += (targetActive - this.interactive) * Math.min(1, dt * 6);
    u.uVehicleActive.value = this.interactive;
    (u.uVehiclePos.value as THREE.Vector3).set(state.position.x, state.position.y, state.position.z);
    (u.uStemColor.value as THREE.Color).copy(atm.grassBase);
    (u.uSunColor.value as THREE.Color).copy(atm.sunColor);
    (u.uShadowTint.value as THREE.Color).copy(atm.shadowTint);
    (u.uFogColor.value as THREE.Color).copy(atm.fogColor);
    u.uFogDensity.value = atm.fogDensity;
  }
}
