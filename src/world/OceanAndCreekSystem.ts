import * as THREE from 'three';
import { CREEK, DEBUG_TUNING, WORLD } from '../config/worldConfig';
import type { AtmosphereState } from '../core/Atmosphere';
import { creekFragmentShader, creekVertexShader, oceanFragmentShader, oceanVertexShader } from '../shaders/waterShader';
import { SHARED_ART_UNIFORMS } from '../shaders/sharedArtUniforms';
import type { TerrainSampler } from './TerrainSampler';
import type { WaterSampler } from './WaterSampler';

/**
 * One large stylised sea plane fed by the baked terrain heightmap, plus the
 * ribbon of snowmelt water that winds through the misty creek valley.
 */
export class OceanAndCreekSystem {
  readonly oceanMesh: THREE.Mesh;
  readonly creekMesh: THREE.Mesh;
  private oceanUniforms: Record<string, THREE.IUniform>;
  private creekUniforms: Record<string, THREE.IUniform>;

  constructor(scene: THREE.Scene, terrain: TerrainSampler, _water: WaterSampler) {
    const oceanGeo = new THREE.PlaneGeometry(900, 900, 96, 96);
    oceanGeo.rotateX(-Math.PI / 2);
    this.oceanUniforms = {
      uTime: { value: 0 },
      uWaveAmp: { value: 0.14 * DEBUG_TUNING.waveHeight },
      uHeightMap: { value: terrain.heightmapTexture },
      uWorldRadius: { value: WORLD.radius },
      uWaterShallow: { value: new THREE.Color(0x39d6c4) },
      uWaterDeep: { value: new THREE.Color(0x1973b8) },
      uFogColor: { value: new THREE.Color(0xc5ebff) },
      uSunDir: SHARED_ART_UNIFORMS.uSunDir,
      uSunColor: { value: new THREE.Color(0xfff7e0) },
      uSkyColor: { value: new THREE.Color(0xb8e6ff) },
      uFogDensity: { value: 0.00185 },
      uSunIntensity: { value: 3.0 },
      uRainIntensity: { value: 0 },
      uDaylightFactor: { value: 1 },
      uHeightFogDensity: SHARED_ART_UNIFORMS.uHeightFogDensity,
      uHeightFogBaseY: SHARED_ART_UNIFORMS.uHeightFogBaseY,
      uHeightFogFalloff: SHARED_ART_UNIFORMS.uHeightFogFalloff,
      uSunScatterColor: SHARED_ART_UNIFORMS.uSunScatterColor,
      uSunScatterStrength: SHARED_ART_UNIFORMS.uSunScatterStrength,
    };
    const oceanMat = new THREE.ShaderMaterial({
      vertexShader: oceanVertexShader,
      fragmentShader: oceanFragmentShader,
      uniforms: this.oceanUniforms,
      fog: false,
      transparent: false,
    });
    this.oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this.oceanMesh.name = 'StylisedOcean';
    this.oceanMesh.frustumCulled = false;
    this.oceanMesh.renderOrder = 1;
    scene.add(this.oceanMesh);

    this.creekUniforms = {
      uTime: { value: 0 },
      uWaterShallow: { value: new THREE.Color(0x62d8c8) },
      uWaterDeep: { value: new THREE.Color(0x2d6e9e) },
      uFogColor: { value: new THREE.Color(0xc5ebff) },
      uSunColor: { value: new THREE.Color(0xfff7e0) },
      uFogDensity: { value: 0.00185 },
    };
    const creekMat = new THREE.ShaderMaterial({
      vertexShader: creekVertexShader,
      fragmentShader: creekFragmentShader,
      uniforms: this.creekUniforms,
      fog: false,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: true,
    });
    this.creekMesh = new THREE.Mesh(this.buildCreekGeometry(), creekMat);
    this.creekMesh.name = 'SnowmeltCreek';
    this.creekMesh.frustumCulled = false;
    this.creekMesh.renderOrder = 2;
    scene.add(this.creekMesh);
  }

  private buildCreekGeometry(): THREE.BufferGeometry {
    const curvePoints = CREEK.map((p) => new THREE.Vector3(p.x, p.y ?? 0, p.z));
    const curve = new THREE.CatmullRomCurve3(curvePoints, false, 'catmullrom', 0.35);
    const segments = 150;
    const positions: number[] = [];
    const uvs: number[] = [];
    const alphas: number[] = [];
    const indices: number[] = [];
    const widths = CREEK.map((p) => p.width ?? 4);

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const point = curve.getPoint(t);
      if (point.y < 0.0 && i > 0) break;
      const tangent = curve.getTangent(t);
      let px = -tangent.z;
      let pz = tangent.x;
      const inv = 1 / (Math.hypot(px, pz) || 1);
      px *= inv;
      pz *= inv;

      const wIndex = t * (widths.length - 1);
      const wi = Math.min(widths.length - 2, Math.floor(wIndex));
      const wf = wIndex - wi;
      const halfWidth = widths[wi] + (widths[wi + 1] - widths[wi]) * wf;
      const alpha = Math.min(1, Math.max(0, point.y / 1.5));

      positions.push(point.x - px * halfWidth, point.y + 0.035, point.z - pz * halfWidth);
      positions.push(point.x + px * halfWidth, point.y + 0.035, point.z + pz * halfWidth);
      uvs.push(0, t * 22, 1, t * 22);
      alphas.push(alpha, alpha);
    }

    const pairCount = positions.length / 6;
    for (let i = 0; i < pairCount - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('aAlpha', new THREE.Float32BufferAttribute(alphas, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  setRainIntensity(value: number): void {
    this.oceanUniforms.uRainIntensity.value = value;
  }

  update(_dt: number, time: number, atm: AtmosphereState): void {
    const o = this.oceanUniforms;
    o.uTime.value = time;
    o.uWaveAmp.value = 0.14 * DEBUG_TUNING.waveHeight;
    o.uWaterShallow.value.copy(atm.waterShallow);
    o.uWaterDeep.value.copy(atm.waterDeep);
    o.uFogColor.value.copy(atm.fogColor);
    o.uSunColor.value.copy(atm.sunColor);
    o.uSkyColor.value.copy(atm.skyHorizon).lerp(atm.skyZenith, 0.24);
    o.uFogDensity.value = atm.fogDensity;
    o.uSunIntensity.value = atm.sunIntensity;
    o.uDaylightFactor.value = Math.min(1, Math.max(0, atm.sunIntensity / 3)) * (1 - atm.starStrength * 0.55);

    const c = this.creekUniforms;
    c.uTime.value = time;
    c.uWaterShallow.value.copy(atm.waterShallow).lerp(atm.grassTip, 0.12);
    c.uWaterDeep.value.copy(atm.waterDeep);
    c.uFogColor.value.copy(atm.fogColor);
    c.uSunColor.value.copy(atm.sunColor);
    c.uFogDensity.value = atm.fogDensity;
  }
}
