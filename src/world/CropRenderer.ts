import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AtmosphereState } from '../core/Atmosphere';
import {
  CROP_IDS,
  CROPS,
  FARM_COLORS,
  FARM_PLOTS,
  plotCenter,
  type CropId,
} from '../config/v07FarmConfig';
import type { TerrainSampler } from '../world/TerrainSampler';
import type { FarmSystem } from '../gameplay/FarmSystem';
import { ColoredMeshBuilder, makeToonGradient } from '../utils/ColoredMeshBuilder';
import { disposeObject3D } from '../utils/disposeObject3D';
import { TextureLibrary } from '../utils/TextureLibrary';

const CROP_CAPACITY = 24;

const cropVertexShader = /* glsl */ `
attribute float aStage;
attribute float aStageIndex;
attribute float aGlow;
attribute float aFacing;
attribute vec3 color;

uniform float uTime;
uniform float uWind;
uniform float uSunYaw;

varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying float vStage;
varying float vGlow;

void main() {
  if (abs(aStage - aStageIndex) > 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 p = position;
  vec3 n = normal;
  if (aFacing > 0.5) {
    float c = cos(uSunYaw);
    float s = sin(uSunYaw);
    p.xz = mat2(c, -s, s, c) * p.xz;
    n.xz = mat2(c, -s, s, c) * n.xz;
  }
  float h = clamp(p.y, 0.0, 1.4);
  // Mature crops breathe in the vertex shader so instance matrices stay static.
  float breathe = 1.0 + step(2.5, aStage) * sin(uTime * 2.35 + p.x * 0.7 + p.z * 0.9) * 0.022;
  p.xz *= breathe;
  vec4 inst = instanceMatrix * vec4(p, 1.0);
  vec3 world = (modelMatrix * inst).xyz;
  float sway = sin(uTime * 1.85 + world.x * 0.83 + world.z * 0.71) * 0.025 * uWind * h;
  world.x += sway;
  world.z += sway * 0.45;
  vColor = color;
  vStage = aStage;
  vGlow = aGlow;
  vWorldPos = world;
  // instanceMatrix is constrained to uniform scale, so mat3(instanceMatrix)
  // preserves normals. If non-uniform squash is ever added, correct with the
  // inverse-transpose (or divide by the per-axis instance scale) instead.
  vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const cropFragmentShader = /* glsl */ `
precision highp float;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHemiSky;
uniform vec3 uShadowTint;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform float uNight;

varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying float vStage;
varying float vGlow;

void main() {
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uSunDir);
  float ndl = max(dot(N, L), 0.0);
  float band = smoothstep(-0.05, 0.08, ndl) * 0.44 + smoothstep(0.1, 0.55, ndl) * 0.36 + smoothstep(0.55, 0.92, ndl) * 0.2;
  vec3 col = mix(vColor * mix(vec3(1.0), uShadowTint, 0.52), vColor * uSunColor, band * 0.78);
  col += vColor * uHemiSky * (0.06 + N.y * 0.055);
  // mature firefly melons / sky lotuses glow softly after sunset.
  float glowPulse = 0.78 + 0.22 * sin(uTime * 2.15 + vWorldPos.x * 1.3);
  col += vColor * vGlow * (0.18 + uNight * 0.62) * glowPulse;
  col += vec3(1.0, 0.88, 0.55) * vGlow * 0.08;
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, 1.12);

  vec3 V = normalize(cameraPosition - vWorldPos);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.08;
  col += uHemiSky * rim;

  float fogF = 1.0 - exp(-pow(-(viewMatrix * vec4(vWorldPos, 1.0)).z * uFogDensity, 2.0));
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

const sparkleVertexShader = /* glsl */ `
attribute float aAlpha;
attribute float aSize;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (220.0 / max(-mv.z, 1.0));
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha;
}
`;

const sparkleFragmentShader = /* glsl */ `
precision highp float;
uniform vec3 uColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.05, d) * vAlpha;
  gl_FragColor = vec4(uColor, a);
}
`;

interface CropMeshState {
  mesh: THREE.InstancedMesh;
  stageAttr: THREE.InstancedBufferAttribute;
  glowAttr: THREE.InstancedBufferAttribute;
  plotIndices: number[];
  stageValues: number[];
  yawBase: number[];
}

interface Sparkle {
  x: number;
  y: number;
  z: number;
  phase: number;
  size: number;
}

function leaf(
  builder: ColoredMeshBuilder,
  color: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 0.16,
  sy = 0.035,
  sz = 0.08,
): void {
  builder.add(new THREE.SphereGeometry(1, 7, 5), color, x, y, z, rx, ry, rz, sx, sy, sz);
}

function buildStageGeometry(cropId: CropId, stage: number): THREE.BufferGeometry {
  const crop = CROPS[cropId];
  const b = new ColoredMeshBuilder();
  const leafColor = crop.leafColor;
  const seedColor = crop.seedColor;
  const accent = crop.accentColor;
  const stemColor = 0x4f7f3e;

  if (stage === 0) {
    b.add(new THREE.SphereGeometry(1, 8, 5), 0x6b4a34, 0, 0.07, 0, 0, 0, 0, 0.2, 0.07, 0.2);
    b.add(new THREE.SphereGeometry(1, 6, 4), seedColor, 0.07, 0.17, 0.04, 0, 0, 0, 0.042, 0.028, 0.042);
    return b.buildGeometry()!;
  }

  const tall = cropId === 'sunflower' ? 1.05 : 0.58;
  b.add(new THREE.CylinderGeometry(0.018, 0.026, tall, 5), stemColor, 0, tall * 0.5, 0);
  leaf(b, leafColor, -0.1, tall * 0.36, 0.02, 0.15, 0.15, -0.5, 0.13, 0.025, 0.06);
  leaf(b, leafColor, 0.11, tall * 0.5, -0.02, -0.12, -0.2, 0.55, 0.14, 0.025, 0.065);
  if (stage >= 2) {
    leaf(b, leafColor, -0.08, tall * 0.68, 0.04, 0.2, 0.4, -0.6, 0.12, 0.022, 0.055);
    b.add(new THREE.SphereGeometry(1, 7, 5), accent, 0, tall * 0.86, 0.03, 0, 0, 0, 0.075, 0.09, 0.075);
  }
  if (stage === 2) {
    if (cropId === 'glow_melon') {
      b.add(new THREE.SphereGeometry(1, 8, 6), seedColor, 0.12, 0.16, 0.06, 0, 0, 0, 0.09, 0.08, 0.09);
    }
    if (cropId === 'dewberry') {
      b.add(new THREE.SphereGeometry(1, 6, 4), 0xd94b55, -0.12, 0.22, 0.06, 0, 0, 0, 0.045, 0.045, 0.045);
      b.add(new THREE.SphereGeometry(1, 6, 4), 0xd94b55, 0.13, 0.28, -0.04, 0, 0, 0, 0.04, 0.04, 0.04);
    }
    return b.buildGeometry()!;
  }

  // stage 3: mature, crop-specific silhouettes ------------------------------
  switch (cropId) {
    case 'turnip': {
      b.add(new THREE.SphereGeometry(1, 10, 7), 0xfff6e8, 0, 0.23, 0, 0, 0, 0, 0.21, 0.17, 0.21);
      b.add(new THREE.SphereGeometry(1, 6, 4), 0xf0d9bd, 0, 0.36, 0, 0, 0, 0, 0.1, 0.09, 0.1);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        leaf(b, leafColor, Math.cos(a) * 0.12, 0.47, Math.sin(a) * 0.12, 0.25, a, 0.5, 0.1, 0.03, 0.17);
      }
      break;
    }
    case 'dewberry': {
      b.add(new THREE.SphereGeometry(1, 8, 6), leafColor, 0, 0.3, 0, 0, 0, 0, 0.28, 0.24, 0.26);
      b.add(new THREE.SphereGeometry(1, 8, 6), leafColor, -0.18, 0.36, 0.08, 0, 0, 0, 0.18, 0.16, 0.18);
      b.add(new THREE.SphereGeometry(1, 8, 6), leafColor, 0.18, 0.32, -0.08, 0, 0, 0, 0.18, 0.17, 0.18);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const r = 0.18 + (i % 3) * 0.04;
        b.add(
          new THREE.SphereGeometry(1, 6, 4),
          0xe8454f,
          Math.cos(a) * r,
          0.26 + (i % 4) * 0.055,
          Math.sin(a) * r,
          0,
          0,
          0,
          0.055,
          0.055,
          0.055,
        );
      }
      break;
    }
    case 'frost_mint': {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const r = 0.11 + (i % 2) * 0.06;
        leaf(
          b,
          i % 2 === 0 ? leafColor : accent,
          Math.cos(a) * r,
          0.18 + (i % 3) * 0.08,
          Math.sin(a) * r,
          Math.sin(a) * 0.5,
          a,
          Math.cos(a) * 0.5,
          0.1,
          0.035,
          0.18,
        );
      }
      b.add(new THREE.SphereGeometry(1, 6, 4), 0xe8fffc, 0, 0.46, 0, 0, 0, 0, 0.09, 0.1, 0.09);
      break;
    }
    case 'glow_melon': {
      b.add(new THREE.SphereGeometry(1, 12, 9), seedColor, 0.02, 0.27, 0.02, 0, 0, 0, 0.27, 0.24, 0.27);
      b.add(new THREE.SphereGeometry(1, 8, 6), accent, -0.15, 0.08, -0.12, 0, 0, 0, 0.12, 0.035, 0.08);
      b.add(new THREE.SphereGeometry(1, 8, 6), leafColor, 0.2, 0.09, 0.14, 0, 0, 0, 0.1, 0.03, 0.07);
      for (let i = 0; i < 3; i++) {
        b.add(
          new THREE.TorusGeometry(0.245, 0.016, 4, 14),
          0xd99a3d,
          0.02,
          0.27,
          0.02,
          Math.PI / 2,
          (i / 3) * Math.PI,
          0,
        );
      }
      b.add(new THREE.CylinderGeometry(0.025, 0.035, 0.15, 5), stemColor, 0.02, 0.5, 0.02, 0, 0, 0.25);
      break;
    }
    case 'sunflower': {
      b.add(new THREE.CylinderGeometry(0.026, 0.038, 1.04, 6), stemColor, 0, 0.52, 0);
      leaf(b, leafColor, -0.15, 0.36, 0.02, 0.12, 0.2, -0.6, 0.18, 0.03, 0.08);
      leaf(b, leafColor, 0.16, 0.6, -0.02, -0.1, -0.3, 0.6, 0.18, 0.03, 0.08);
      // petals form a flat disc facing +Z so the instance yaw can follow the sun.
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        b.add(
          new THREE.SphereGeometry(1, 6, 4),
          accent,
          Math.cos(a) * 0.22,
          1.02 + Math.sin(a) * 0.22,
          0.1,
          0,
          0,
          -a,
          0.065,
          0.13,
          0.035,
        );
      }
      b.add(new THREE.SphereGeometry(1, 9, 7), 0x8a5a30, 0, 1.02, 0.13, 0, 0, 0, 0.15, 0.15, 0.07);
      break;
    }
    case 'sky_lotus': {
      b.add(new THREE.CylinderGeometry(0.018, 0.03, 0.48, 5), stemColor, 0, 0.24, 0);
      for (let layer = 0; layer < 2; layer++) {
        const petals = 7 - layer * 2;
        for (let i = 0; i < petals; i++) {
          const a = (i / petals) * Math.PI * 2 + layer * 0.4;
          const r = 0.14 + layer * 0.09;
          b.add(
            new THREE.SphereGeometry(1, 6, 4),
            layer === 0 ? accent : crop.seedColor,
            Math.cos(a) * r,
            0.52 + layer * 0.08,
            Math.sin(a) * r,
            0.45,
            -a,
            0,
            0.06,
            0.035,
            0.19,
          );
        }
      }
      b.add(new THREE.SphereGeometry(1, 8, 6), 0xfff8d0, 0, 0.58, 0, 0, 0, 0, 0.075, 0.075, 0.075);
      b.add(new THREE.SphereGeometry(1, 6, 4), 0xd8fff6, 0.12, 0.64, -0.06, 0, 0, 0, 0.035, 0.035, 0.035);
      break;
    }
  }
  return b.buildGeometry()!;
}

function buildCropGeometry(cropId: CropId): THREE.BufferGeometry {
  const stages: THREE.BufferGeometry[] = [];
  const facing = cropId === 'sunflower' ? 1 : 0;
  for (let stage = 0; stage < 4; stage++) {
    const geo = buildStageGeometry(cropId, stage);
    const count = geo.getAttribute('position').count;
    const stageAttr = new Float32Array(count);
    stageAttr.fill(stage);
    geo.setAttribute('aStage', new THREE.BufferAttribute(stageAttr, 1));
    const facingAttr = new Float32Array(count);
    facingAttr.fill(facing);
    geo.setAttribute('aFacing', new THREE.BufferAttribute(facingAttr, 1));
    stages.push(geo);
  }
  const merged = mergeGeometries(stages, false)!;
  for (const geo of stages) geo.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * 24 soil beds + 6 crops × 4 stages. Crops share one InstancedMesh per crop
 * type (stage is selected per instance in a tiny vertex branch), keeping the
 * whole farm inside ~9 draw calls while every plant still has its own
 * procedural Ghibli silhouette.
 *
 * Expansion threshold: if the farm ever grows past 64 plots, or a single crop
 * mesh exceeds ~400 vertices, split the four growth stages into four separate
 * InstancedMesh buckets instead of paying the per-instance stage branch.
 */
export class CropRenderer {
  readonly group = new THREE.Group();
  private terrain: TerrainSampler;
  private soil: THREE.InstancedMesh;
  private cropMeshes = new Map<CropId, CropMeshState>();
  private material: THREE.ShaderMaterial;
  private soilMaterial: THREE.MeshToonMaterial;
  private sparkles: THREE.Points;
  private sparklePositions: Float32Array;
  private sparkleAlphas: Float32Array;
  private sparkleSizes: Float32Array;
  private sparkleData: Sparkle[] = [];
  private matureSpots: { x: number; y: number; z: number; cropId: CropId }[] = [];
  private lastRevision = -1;
  private lowDetail = false;
  private disposed = false;
  private _tmpMat = new THREE.Matrix4();
  private _tmpQuat = new THREE.Quaternion();
  private _tmpPos = new THREE.Vector3();
  private _tmpScale = new THREE.Vector3();
  private _tmpColor = new THREE.Color();
  private _tmpUp = new THREE.Vector3(0, 1, 0);
  private _tmpNormal = new THREE.Vector3();

  constructor(scene: THREE.Scene, terrain: TerrainSampler, _farm: FarmSystem) {
    this.terrain = terrain;
    this.group.name = 'CropRenderer';
    this.material = new THREE.ShaderMaterial({
      vertexShader: cropVertexShader,
      fragmentShader: cropFragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uWind: { value: 1 },
        uSunYaw: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.4, 0.85, 0.3) },
        uSunColor: { value: new THREE.Color(0xfff7e0) },
        uHemiSky: { value: new THREE.Color(0x9ad9ff) },
        uShadowTint: { value: new THREE.Color(0x4e74a6) },
        uFogColor: { value: new THREE.Color(0xc5ebff) },
        uFogDensity: { value: 0.00185 },
        uNight: { value: 0 },
      },
      side: THREE.DoubleSide,
    });

    this.soilMaterial = new THREE.MeshToonMaterial({
      color: 0xffffff,
      map: TextureLibrary.textures.paintedGrass,
      gradientMap: makeToonGradient(),
    });

    const soilGeo = new THREE.BoxGeometry(2.2, 0.08, 2.2);
    this.soil = new THREE.InstancedMesh(soilGeo, this.soilMaterial, FARM_PLOTS.length);
    this.soil.name = 'FarmSoilBeds';
    this.soil.receiveShadow = true;
    this.soil.frustumCulled = false;
    this.soil.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(this.soil);

    for (const cropId of CROP_IDS) {
      const geometry = buildCropGeometry(cropId);
      const stageAttr = new THREE.InstancedBufferAttribute(new Float32Array(CROP_CAPACITY), 1);
      const glowAttr = new THREE.InstancedBufferAttribute(new Float32Array(CROP_CAPACITY), 1);
      stageAttr.setUsage(THREE.DynamicDrawUsage);
      glowAttr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('aStageIndex', stageAttr);
      geometry.setAttribute('aGlow', glowAttr);
      const mesh = new THREE.InstancedMesh(geometry, this.material, CROP_CAPACITY);
      mesh.name = `CropMesh_${cropId}`;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      this.group.add(mesh);
      this.cropMeshes.set(cropId, {
        mesh,
        stageAttr,
        glowAttr,
        plotIndices: [],
        stageValues: [],
        yawBase: [],
      });
    }

    this.sparklePositions = new Float32Array(64 * 3);
    this.sparkleAlphas = new Float32Array(64);
    this.sparkleSizes = new Float32Array(64);
    for (let i = 0; i < 64; i++) {
      this.sparkleData.push({
        x: 0,
        y: -100,
        z: 0,
        phase: (i / 64) * Math.PI * 2,
        size: 0.06,
      });
    }
    const sparkleGeo = new THREE.BufferGeometry();
    sparkleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.sparklePositions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    sparkleGeo.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(this.sparkleAlphas, 1).setUsage(THREE.DynamicDrawUsage),
    );
    sparkleGeo.setAttribute(
      'aSize',
      new THREE.BufferAttribute(this.sparkleSizes, 1).setUsage(THREE.DynamicDrawUsage),
    );
    this.sparkles = new THREE.Points(
      sparkleGeo,
      new THREE.ShaderMaterial({
        vertexShader: sparkleVertexShader,
        fragmentShader: sparkleFragmentShader,
        uniforms: { uColor: { value: new THREE.Color(0xfff0a8) } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.sparkles.frustumCulled = false;
    this.sparkles.renderOrder = 3;
    this.group.add(this.sparkles);

    scene.add(this.group);
  }

  setLowDetail(low: boolean): void {
    this.lowDetail = low;
    this.sparkles.visible = !low;
  }

  sync(farm: FarmSystem): void {
    if (farm.revision === this.lastRevision) return;
    this.lastRevision = farm.revision;
    this.matureSpots.length = 0;
    const matrix = this._tmpMat;
    const quaternion = this._tmpQuat;
    const position = this._tmpPos;
    const scale = this._tmpScale;
    const color = this._tmpColor;
    const up = this._tmpUp;
    const normal = this._tmpNormal;

    for (const state of this.cropMeshes.values()) {
      state.plotIndices.length = 0;
      state.stageValues.length = 0;
      state.yawBase.length = 0;
    }

    for (const plot of farm.plots) {
      const center = plotCenter(plot.index);
      const ground = this.terrain.getHeight(center.x, center.z);
      const n = this.terrain.getNormal(center.x, center.z);
      normal.set(n.x, n.y, n.z).normalize();
      quaternion.setFromUnitVectors(up, normal);
      position.set(center.x, ground + 0.05, center.z);
      scale.set(1, 1, 1);
      matrix.compose(position, quaternion, scale);
      this.soil.setMatrixAt(plot.index, matrix);

      if (!plot.unlocked) color.setHex(FARM_COLORS.grassLocked);
      else if (!plot.tilled) color.setHex(FARM_COLORS.grass);
      else if (plot.watered) color.setHex(FARM_COLORS.watered);
      else color.setHex(FARM_COLORS.tilledDry);
      this.soil.setColorAt(plot.index, color);
    }
    this.soil.instanceMatrix.needsUpdate = true;
    if (this.soil.instanceColor) this.soil.instanceColor.needsUpdate = true;

    for (const plot of farm.plots) {
      if (!plot.unlocked || !plot.cropId) continue;
      const state = this.cropMeshes.get(plot.cropId);
      if (!state) continue;
      const center = plotCenter(plot.index);
      const ground = this.terrain.getHeight(center.x, center.z);
      const stage = farm.stageOf(plot);
      state.plotIndices.push(plot.index);
      state.stageValues.push(stage);
      const yawBase = (plot.index * 2.399) % (Math.PI * 2);
      state.yawBase.push(yawBase);
      if (plot.mature) {
        this.matureSpots.push({ x: center.x, y: ground + 0.7, z: center.z, cropId: plot.cropId });
      }
    }

    for (const [cropId, state] of this.cropMeshes) {
      const count = state.plotIndices.length;
      state.mesh.count = count;
      state.mesh.visible = count > 0;
      const cropScale = cropId === 'sunflower' ? 1.28 : 1.16;
      for (let i = 0; i < count; i++) {
        const plotIndex = state.plotIndices[i];
        const center = plotCenter(plotIndex);
        const ground = this.terrain.getHeight(center.x, center.z);
        // Sun-facing crops must not receive a random Y rotation: the vertex
        // shader's local uSunYaw rotation becomes the true world azimuth only
        // when the instance matrix has no yaw. Scale is always uniform, which
        // keeps mat3(instanceMatrix) normal-safe.
        const yaw = cropId === 'sunflower' ? 0 : state.yawBase[i];
        quaternion.setFromAxisAngle(up, yaw);
        position.set(center.x, ground + 0.02, center.z);
        scale.set(cropScale, cropScale, cropScale);
        matrix.compose(position, quaternion, scale);
        state.mesh.setMatrixAt(i, matrix);
        state.stageAttr.setX(i, state.stageValues[i]);
        const glow = state.stageValues[i] === 3 && (cropId === 'glow_melon' || cropId === 'sky_lotus') ? 1 : 0;
        state.glowAttr.setX(i, glow);
      }
      state.mesh.instanceMatrix.needsUpdate = true;
      state.stageAttr.needsUpdate = true;
      state.glowAttr.needsUpdate = true;
      state.mesh.computeBoundingSphere();
    }
  }

  update(_dt: number, time: number, atm: AtmosphereState, farm: FarmSystem): void {
    this.sync(farm);
    const uniforms = this.material.uniforms;
    uniforms.uTime.value = time;
    uniforms.uWind.value = 0.72 + Math.sin(time * 0.37) * 0.18;
    uniforms.uSunYaw.value = Math.atan2(atm.sunDir.x, atm.sunDir.z);
    (uniforms.uSunDir.value as THREE.Vector3).copy(atm.sunDir);
    (uniforms.uSunColor.value as THREE.Color).copy(atm.sunColor);
    (uniforms.uHemiSky.value as THREE.Color).copy(atm.hemiSky);
    (uniforms.uShadowTint.value as THREE.Color).copy(atm.shadowTint);
    (uniforms.uFogColor.value as THREE.Color).copy(atm.fogColor);
    uniforms.uFogDensity.value = atm.fogDensity;
    uniforms.uNight.value = atm.starStrength;
    this.animateSparkles(time, atm);
  }

  private animateSparkles(time: number, atm: AtmosphereState): void {
    if (this.lowDetail) return;
    const active = atm.starStrength > 0.18 || time % 9 < 2.2;
    for (let i = 0; i < this.sparkleData.length; i++) {
      const sp = this.sparkleData[i];
      const spot = this.matureSpots[i % Math.max(1, this.matureSpots.length)];
      if (!spot || !active || this.matureSpots.length === 0) {
        this.sparkleAlphas[i] = 0;
        this.sparklePositions[i * 3 + 1] = -100;
        continue;
      }
      const orbit = time * (0.55 + (i % 4) * 0.12) + sp.phase;
      const radius = 0.18 + (i % 5) * 0.055;
      const x = spot.x + Math.cos(orbit) * radius;
      const z = spot.z + Math.sin(orbit) * radius;
      const y = spot.y + 0.22 + Math.sin(orbit * 1.7) * 0.22;
      this.sparklePositions[i * 3] = x;
      this.sparklePositions[i * 3 + 1] = y;
      this.sparklePositions[i * 3 + 2] = z;
      this.sparkleAlphas[i] = 0.35 + 0.65 * Math.abs(Math.sin(time * 1.7 + sp.phase));
      this.sparkleSizes[i] = 0.07 + (i % 3) * 0.012;
    }
    const geom = this.sparkles.geometry;
    (geom.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geom.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (geom.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    this.sparkles.visible = !this.lowDetail && this.matureSpots.length > 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cropMeshes.clear();
    this.matureSpots.length = 0;
    this.sparkleData.length = 0;
    disposeObject3D(this.group);
    this.group.removeFromParent();
  }
}
