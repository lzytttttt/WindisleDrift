import * as THREE from 'three';
import { DEBUG_TUNING, WORLD } from '../config/worldConfig';
import { isInsideFarm } from '../config/v07FarmConfig';
import { isInsideTownPaved } from '../config/v13Config';
import { isInsideCloisterPaved } from '../config/v15Config';
import type { AtmosphereState } from '../core/Atmosphere';
import type { VehicleState } from '../core/types';
import { createRng, smoothstep } from '../core/utils';
import { grassFragmentShader, grassVertexShader } from '../shaders/grassShader';
import { createSunShadowUniforms } from '../shaders/shadowUniforms';
import { SHARED_ART_UNIFORMS } from '../shaders/sharedArtUniforms';
import type { TerrainSampler } from './TerrainSampler';

const TARGET_GRASS = 25000;

function buildBladeGeometry(): THREE.BufferGeometry {
  const pts: number[] = [];
  const blades = 3;
  for (let b = 0; b < blades; b++) {
    const ang = (b / blades) * Math.PI * 2;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const offset = 0.06;
    const w = 0.09;
    const lean = 0.14;
    // one triangle per blade, anchored around the tuft centre
    pts.push(
      dx * offset - dz * w, 0, dz * offset + dx * w,
      dx * offset + dz * w, 0, dz * offset - dx * w,
      dx * (offset + lean), 1, dz * (offset + lean),
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * 25k ecologically aware grass tufts. One InstancedMesh, one draw call.
 * Height fades out smoothly toward the snowline and blades part around the
 * rover using the shared uVehiclePos uniform.
 */
export class GrassSystem {
  readonly mesh: THREE.InstancedMesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private interactive = 0;
  private fullCount = 0;

  constructor(scene: THREE.Scene, terrain: TerrainSampler) {
    const rng = createRng(81721);
    const geometry = buildBladeGeometry();
    const material = new THREE.ShaderMaterial({
      vertexShader: grassVertexShader,
      fragmentShader: grassFragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uWindStrength: { value: DEBUG_TUNING.grassWind },
        uVehicleActive: { value: 0 },
        uVehiclePos: { value: new THREE.Vector3(0, 0, 0) },
        uGrassBase: { value: new THREE.Color(0x358246) },
        uGrassTip: { value: new THREE.Color(0xa9e052) },
        uSunColor: { value: new THREE.Color(0xfff7e0) },
        uSunDir: SHARED_ART_UNIFORMS.uSunDir,
        uShadowTint: SHARED_ART_UNIFORMS.uShadowTint,
        uFogColor: { value: new THREE.Color(0xc5ebff) },
        uFogDensity: { value: 0.00185 },
        uCloudTime: SHARED_ART_UNIFORMS.uCloudTime,
        uWindDir: SHARED_ART_UNIFORMS.uWindDir,
        uCloudShadowStrength: SHARED_ART_UNIFORMS.uCloudShadowStrength,
        uHeightFogDensity: SHARED_ART_UNIFORMS.uHeightFogDensity,
        uHeightFogBaseY: SHARED_ART_UNIFORMS.uHeightFogBaseY,
        uHeightFogFalloff: SHARED_ART_UNIFORMS.uHeightFogFalloff,
        uSunScatterColor: SHARED_ART_UNIFORMS.uSunScatterColor,
        uSunScatterStrength: SHARED_ART_UNIFORMS.uSunScatterStrength,
        ...createSunShadowUniforms(),
      },
      side: THREE.DoubleSide,
      fog: false,
    });
    this.uniforms = material.uniforms;

    const mesh = new THREE.InstancedMesh(geometry, material, TARGET_GRASS);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    const phases = new Float32Array(TARGET_GRASS);
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    const axisY = new THREE.Vector3(0, 1, 0);

    let count = 0;
    let attempts = 0;
    while (count < TARGET_GRASS && attempts < 160000) {
      attempts++;
      const roll = rng();
      let cx = 0;
      let cz = 8;
      let radius = 100;
      if (roll < 0.4) {
        cx = 62;
        cz = 0;
        radius = 112;
      } else if (roll < 0.68) {
        cx = -58;
        cz = 12;
        radius = 76;
      } else if (roll < 0.88) {
        cx = 25;
        cz = 168;
        radius = 54;
      } else {
        cx = 0;
        cz = 0;
        radius = WORLD.radius - 16;
      }
      const ang = rng() * Math.PI * 2;
      const rr = Math.sqrt(rng()) * radius;
      const x = cx + Math.cos(ang) * rr;
      const z = cz + Math.sin(ang) * rr;
      const y = terrain.getHeight(x, z);
      if (y < 2.0 || y > 22.5) continue;
      if (terrain.getRoadDistance(x, z) < 1.2) continue;
      if (isInsideFarm(x, z, 0.4)) continue;
      if (isInsideTownPaved(x, z, 0.5)) continue;
      if (isInsideCloisterPaved(x, z, 0.45)) continue;

      const heightFade = 1 - smoothstep(18.5, 23.0, y) * 0.72;
      const h = (0.5 + rng() * 0.74) * heightFade;
      const w = 0.78 + rng() * 0.72;
      position.set(x, y, z);
      quaternion.setFromAxisAngle(axisY, rng() * Math.PI * 2);
      scale.set(w, h, w);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(count, matrix);

      const tint = 0.82 + rng() * 0.34;
      const warm = rng() * 0.1;
      color.setRGB(tint, tint + warm * 0.3, tint - warm * 0.15);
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
    u.uWindStrength.value = DEBUG_TUNING.grassWind;
    const targetActive = state.mode === 'WATER_FLOAT' ? 0 : Math.min(1, Math.abs(state.speed) / 2.5);
    this.interactive += (targetActive - this.interactive) * Math.min(1, dt * 6);
    u.uVehicleActive.value = this.interactive;
    (u.uVehiclePos.value as THREE.Vector3).set(state.position.x, state.position.y, state.position.z);
    (u.uGrassBase.value as THREE.Color).copy(atm.grassBase);
    (u.uGrassTip.value as THREE.Color).copy(atm.grassTip);
    (u.uSunColor.value as THREE.Color).copy(atm.sunColor);
    (u.uFogColor.value as THREE.Color).copy(atm.fogColor);
    u.uFogDensity.value = atm.fogDensity;
  }
}
