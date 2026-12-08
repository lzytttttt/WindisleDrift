import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANDMARKS } from '../config/worldConfig';
import type { AtmosphereState } from '../core/Atmosphere';
import { clamp } from '../core/utils';
import type { TerrainSampler } from './TerrainSampler';

const RAY_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RAY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
void main() {
  float edge = smoothstep(0.02, 0.22, vUv.x) * (1.0 - smoothstep(0.78, 0.98, vUv.x));
  float ends = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
  float breathe = 0.82 + 0.18 * sin(uTime * 0.55 + vUv.y * 5.0);
  float alpha = edge * ends * breathe * uOpacity;
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

const BEAM_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec2 vUv;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const BEAM_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec2 vUv;
void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  float facing = pow(abs(dot(normalize(vNormalW), V)), 1.35);
  float lengthFade = smoothstep(0.0, 0.1, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
  float flicker = 0.9 + 0.1 * sin(uTime * 1.7 + vUv.y * 8.0);
  float alpha = facing * lengthFade * flicker * uOpacity;
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

/**
 * V5.2 stylised volumetric light: three soft camphor-tree god rays that follow
 * the sun azimuth and breathe slowly, plus the lighthouse's rotating feathered
 * beam. Both materials are additive, depth-write-free and cheap.
 */
export class GodRaySystem {
  readonly group = new THREE.Group();
  private terrain: TerrainSampler;
  private camphorGroup = new THREE.Group();
  private lighthouseGroup = new THREE.Group();
  private camphorMat: THREE.ShaderMaterial;
  private lighthouseMat: THREE.ShaderMaterial;
  private baseLighthouseYaw = 0;

  constructor(scene: THREE.Scene, terrain: TerrainSampler) {
    this.terrain = terrain;
    this.group.name = 'GodRaySystem';

    this.camphorMat = new THREE.ShaderMaterial({
      vertexShader: RAY_VERT,
      fragmentShader: RAY_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(0xfff1c6) },
        uOpacity: { value: 0.06 },
        uTime: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.camphorGroup.name = 'CamphorGodRays';
    this.camphorGroup.add(new THREE.Mesh(this.buildCamphorRays(), this.camphorMat));
    const camphor = LANDMARKS.camphor;
    this.camphorGroup.position.set(
      camphor.x,
      this.terrain.getHeight(camphor.x, camphor.z) + 0.15,
      camphor.z,
    );
    this.group.add(this.camphorGroup);

    this.lighthouseMat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(0xffe4a3) },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.lighthouseGroup.name = 'LighthouseBeam';
    this.lighthouseGroup.add(new THREE.Mesh(this.buildLighthouseBeam(), this.lighthouseMat));
    const lighthouse = LANDMARKS.lighthouse;
    this.lighthouseGroup.position.set(
      lighthouse.x,
      this.terrain.getHeight(lighthouse.x, lighthouse.z) + 14.75,
      lighthouse.z,
    );
    this.baseLighthouseYaw = Math.atan2(-52, -150);
    this.lighthouseGroup.rotation.y = this.baseLighthouseYaw;
    this.group.add(this.lighthouseGroup);

    scene.add(this.group);
  }

  private buildCamphorRays(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const sheets = [
      { yaw: 0.2, top: 0.7, bottom: 2.1, slant: 3.4, z: 0.1, offsetX: 0 },
      { yaw: 1.25, top: 0.55, bottom: 1.7, slant: 2.9, z: -0.3, offsetX: 0.6 },
      { yaw: 2.3, top: 0.8, bottom: 2.4, slant: 3.8, z: 0.5, offsetX: -0.5 },
    ];
    for (const sheet of sheets) {
      const geo = new THREE.BufferGeometry();
      const topY = 9.2;
      const bottomY = 0.1;
      const topHalf = sheet.top * 0.5;
      const bottomHalf = sheet.bottom * 0.5;
      const topX = sheet.offsetX;
      const bottomX = sheet.offsetX + sheet.slant;
      const z = sheet.z;
      const positions = [
        topX - topHalf, topY, z,
        topX + topHalf, topY, z,
        bottomX - bottomHalf, bottomY, z,
        bottomX + bottomHalf, bottomY, z,
      ];
      const uvs = [0, 0, 1, 0, 0, 1, 1, 1];
      const indices = [0, 2, 1, 1, 2, 3];
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      geo.applyMatrix4(new THREE.Matrix4().makeRotationY(sheet.yaw));
      parts.push(geo);
      // Crossed second sheet doubles the sense of volume at negligible cost.
      const cross = geo.clone();
      cross.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2));
      parts.push(cross);
    }
    return mergeGeometries(parts, false) ?? new THREE.BufferGeometry();
  }

  private buildLighthouseBeam(): THREE.BufferGeometry {
    const cone = new THREE.CylinderGeometry(2.2, 0.16, 32, 14, 1, true);
    cone.rotateX(Math.PI / 2);
    cone.translate(0, 0, 16);
    const back = cone.clone();
    back.rotateY(Math.PI);
    return mergeGeometries([cone.toNonIndexed(), back.toNonIndexed()], false) ?? new THREE.BufferGeometry();
  }

  setLowDetail(low: boolean): void {
    this.group.visible = !low;
  }

  update(dt: number, time: number, atm: AtmosphereState): void {
    if (!this.group.visible) return;
    const daylight = clamp(1 - atm.starStrength * 1.15, 0, 1);
    const sunLift = clamp(atm.sunDir.y * 1.8, 0, 1);
    this.camphorMat.uniforms.uTime.value = time;
    this.camphorMat.uniforms.uOpacity.value =
      daylight * (0.055 + sunLift * 0.095) * (0.82 + Math.sin(time * 0.31) * 0.18);
    this.camphorGroup.rotation.y = Math.atan2(atm.sunDir.z, -atm.sunDir.x);

    this.lighthouseMat.uniforms.uTime.value = time;
    this.lighthouseGroup.rotation.y += dt * 0.55;
    this.lighthouseMat.uniforms.uOpacity.value =
      (0.01 + clamp(atm.lampStrength, 0, 1) * 0.13) * (0.86 + Math.sin(time * 1.9) * 0.14);
  }
}
