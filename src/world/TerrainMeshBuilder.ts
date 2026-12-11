import * as THREE from 'three';
import { WORLD } from '../config/worldConfig';
import type { AtmosphereState } from '../core/Atmosphere';
import { terrainFragmentShader, terrainVertexShader } from '../shaders/terrainBiomeShader';
import { SHARED_ART_UNIFORMS } from '../shaders/sharedArtUniforms';
import { TextureLibrary, type LoadedArtTextures } from '../utils/TextureLibrary';
import type { TerrainSampler } from './TerrainSampler';
import type { BiomeWeights } from '../core/types';

/**
 * One continuous 520 m terrain mesh with per-vertex biome weights and
 * analytic normals. A single draw call for the whole main landmass + island.
 */
export class TerrainMeshBuilder {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private tmpBiome: BiomeWeights = { sand: 0, meadow: 0, flowerSea: 0, valley: 0, snow: 0, road: 0 };

  constructor(scene: THREE.Scene, terrain: TerrainSampler, art: LoadedArtTextures = TextureLibrary.textures) {
    const size = WORLD.radius * 2;
    const geometry = new THREE.PlaneGeometry(size, size, WORLD.segments, WORLD.segments);
    geometry.rotateX(-Math.PI / 2);

    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const count = pos.count;
    const biome0 = new Float32Array(count * 4);
    const biome1 = new Float32Array(count * 2);

    for (let i = 0; i < count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = terrain.getHeight(x, z);
      pos.setY(i, h);
      const b = terrain.getBiomeWeights(x, z, h, this.tmpBiome);
      biome0[i * 4] = b.sand;
      biome0[i * 4 + 1] = b.meadow;
      biome0[i * 4 + 2] = b.flowerSea;
      biome0[i * 4 + 3] = b.snow;
      biome1[i * 2] = b.valley;
      biome1[i * 2 + 1] = b.road;
    }
    pos.needsUpdate = true;
    geometry.setAttribute('aBiome0', new THREE.BufferAttribute(biome0, 4));
    geometry.setAttribute('aBiome1', new THREE.BufferAttribute(biome1, 2));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();

    const customUniforms: Record<string, THREE.IUniform> = {
      uSunDir: { value: new THREE.Vector3(0.3, 0.9, 0.2) },
      uSunColor: { value: new THREE.Color(0xfff7e0) },
      uHemiSky: { value: new THREE.Color(0x9ad9ff) },
      uShadowTint: { value: new THREE.Color(0x4e74a6) },
      uSnowLit: { value: new THREE.Color(0xf7fbff) },
      uSnowShadow: { value: new THREE.Color(0x7ca8de) },
      uGrassBase: { value: new THREE.Color(0x358246) },
      uGrassTip: { value: new THREE.Color(0xa9e052) },
      uFlowerGround: { value: new THREE.Color(0x7bc45a) },
      uSandColor: { value: new THREE.Color(0xf2e2b8) },
      uSandWet: { value: new THREE.Color(0xd8c396) },
      uRoadColor: { value: new THREE.Color(0xd9bc91) },
      uRockColor: { value: new THREE.Color(0x968b82) },
      uRockSnow: { value: new THREE.Color(0x7c8696) },
      uFogColor: { value: new THREE.Color(0xc5ebff) },
      uFogDensity: { value: 0.00185 },
      uSunIntensity: { value: 3.0 },
      uHemiIntensity: { value: 1.55 },
      uTime: { value: 0 },
      uGrassTex: { value: art.paintedGrass },
      uCliffTex: { value: art.paintedCliff },
      uPaperTex: { value: art.paperGrain },
    };
    this.uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.lights,
      customUniforms,
    ]) as Record<string, THREE.IUniform>;
    // UniformsUtils.merge() clones Three objects; restore the shared singleton
    // texture references so the four WebP sources are uploaded exactly once.
    this.uniforms.uGrassTex = { value: art.paintedGrass };
    this.uniforms.uCliffTex = { value: art.paintedCliff };
    this.uniforms.uPaperTex = { value: art.paperGrain };
    // v1.1: mount the shared art singletons after the UniformsUtils merge.
    this.uniforms.uSunDir = SHARED_ART_UNIFORMS.uSunDir;
    this.uniforms.uShadowTint = SHARED_ART_UNIFORMS.uShadowTint;
    this.uniforms.uCloudTime = SHARED_ART_UNIFORMS.uCloudTime;
    this.uniforms.uWindDir = SHARED_ART_UNIFORMS.uWindDir;
    this.uniforms.uCloudShadowStrength = SHARED_ART_UNIFORMS.uCloudShadowStrength;
    this.uniforms.uHeightFogDensity = SHARED_ART_UNIFORMS.uHeightFogDensity;
    this.uniforms.uHeightFogBaseY = SHARED_ART_UNIFORMS.uHeightFogBaseY;
    this.uniforms.uHeightFogFalloff = SHARED_ART_UNIFORMS.uHeightFogFalloff;
    this.uniforms.uSunScatterColor = SHARED_ART_UNIFORMS.uSunScatterColor;
    this.uniforms.uSunScatterStrength = SHARED_ART_UNIFORMS.uSunScatterStrength;

    const material = new THREE.ShaderMaterial({
      vertexShader: terrainVertexShader,
      fragmentShader: terrainFragmentShader,
      uniforms: this.uniforms,
      lights: true,
      fog: false,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'ContinuousMainland';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    const material = this.mesh.material;
    if (Array.isArray(material)) {
      for (const entry of material) entry.dispose();
    } else {
      material.dispose();
    }
    this.mesh.removeFromParent();
  }

  updateAtmosphere(atm: AtmosphereState, time: number): void {
    const u = this.uniforms;
    // uSunDir / uShadowTint / fog / cloud uniforms are shared v1.1 singletons
    // already updated once per frame by SkyAndWeather.
    u.uSunColor.value.copy(atm.sunColor);
    u.uHemiSky.value.copy(atm.hemiSky);
    u.uSnowLit.value.copy(atm.snowLit);
    u.uSnowShadow.value.copy(atm.snowShadow);
    u.uGrassBase.value.copy(atm.grassBase);
    u.uGrassTip.value.copy(atm.grassTip);
    u.uFogColor.value.copy(atm.fogColor);
    u.uFogDensity.value = atm.fogDensity;
    u.uSunIntensity.value = atm.sunIntensity;
    u.uHemiIntensity.value = atm.hemiIntensity;
    u.uTime.value = time;
    // flower soil warms with the grass tip
    (u.uFlowerGround.value as THREE.Color).copy(atm.grassTip).lerp(atm.grassBase, 0.35);
  }
}
