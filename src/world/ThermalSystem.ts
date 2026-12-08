import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THERMAL_DEFS, type ThermalColumn } from '../config/v03Config';
import { createRng } from '../core/utils';
import type { TerrainSampler } from './TerrainSampler';
import type { WaterSampler } from './WaterSampler';

const LEAF_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (260.0 / max(-mv.z, 1.0));
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha;
}
`;

const LEAF_FRAG = /* glsl */ `
precision highp float;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.08, d) * vAlpha;
  gl_FragColor = vec4(1.0, 0.97, 0.82, a);
}
`;

const RIBBON_VERT = /* glsl */ `
attribute float aPhase;
varying vec2 vUv;
varying float vPhase;
void main() {
  vUv = uv;
  vPhase = aPhase;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RIBBON_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uStrength;
varying vec2 vUv;
varying float vPhase;
void main() {
  float edge = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
  float ends = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
  float ribbon = 0.62 + 0.38 * sin(vUv.y * 26.0 - uTime * 2.4 + vPhase * 6.283);
  float shimmer = 0.75 + 0.25 * sin(vUv.y * 11.0 + uTime * 1.1 + vPhase);
  vec3 color = mix(vec3(0.86, 0.97, 1.0), vec3(1.0, 0.95, 0.78), vUv.y * 0.7);
  float alpha = edge * ends * ribbon * shimmer * uStrength * 0.15;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(color, alpha);
}
`;

interface LeafParticle {
  column: number;
  angle: number;
  radius: number;
  y: number;
  speed: number;
  phase: number;
}

/**
 * Four visible spiral updraft columns. All ribbons share one merged draw call;
 * physics owns the lift while this class owns the milky spirals and leaf lights.
 */
export class ThermalSystem {
  readonly group = new THREE.Group();
  readonly columns: ThermalColumn[];
  private ribbonMaterial: THREE.ShaderMaterial;
  private pointGeo: THREE.BufferGeometry;
  private pointPositions: Float32Array;
  private pointAlphas: Float32Array;
  private leafPoints!: THREE.Points;
  private leaves: LeafParticle[] = [];
  private time = 0;

  constructor(scene: THREE.Scene, terrain: TerrainSampler, water: WaterSampler) {
    this.columns = THERMAL_DEFS.map((def) => {
      const ground = terrain.getHeight(def.x, def.z);
      const surface = Math.max(ground, water.getSurface(def.x, def.z, 0));
      return { ...def, baseY: surface, topY: surface + def.height };
    });

    const rng = createRng(51209);
    const columnGeometries: THREE.BufferGeometry[] = [];
    for (let i = 0; i < this.columns.length; i++) {
      const column = this.columns[i];
      const geo = this.buildRibbons(column);
      geo.translate(column.x, column.baseY + 0.15, column.z);
      const count = geo.getAttribute('position').count;
      const phases = new Float32Array(count);
      phases.fill(i * 0.37);
      geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
      columnGeometries.push(geo);
      for (let p = 0; p < 12; p++) {
        this.leaves.push({
          column: i,
          angle: rng() * Math.PI * 2,
          radius: 1.2 + rng() * 6.2,
          y: rng() * column.height,
          speed: 2.4 + rng() * 3.4,
          phase: rng() * Math.PI * 2,
        });
      }
    }

    const merged = mergeGeometries(columnGeometries, false) as THREE.BufferGeometry;
    this.ribbonMaterial = new THREE.ShaderMaterial({
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uStrength: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const ribbonMesh = new THREE.Mesh(merged, this.ribbonMaterial);
    ribbonMesh.frustumCulled = false;
    ribbonMesh.renderOrder = 3;
    this.group.add(ribbonMesh);

    const count = this.leaves.length;
    this.pointPositions = new Float32Array(count * 3);
    this.pointAlphas = new Float32Array(count);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) sizes[i] = 0.5 + (i % 5) * 0.13;
    this.pointGeo = new THREE.BufferGeometry();
    this.pointGeo.setAttribute('position', new THREE.BufferAttribute(this.pointPositions, 3).setUsage(THREE.DynamicDrawUsage));
    this.pointGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.pointAlphas, 1).setUsage(THREE.DynamicDrawUsage));
    this.pointGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const pointMat = new THREE.ShaderMaterial({
      vertexShader: LEAF_VERT,
      fragmentShader: LEAF_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(this.pointGeo, pointMat);
    points.frustumCulled = false;
    points.renderOrder = 4;
    this.leafPoints = points;
    this.group.add(points);
    scene.add(this.group);
    this.updatePoints(0);
  }

  private buildRibbons(column: ThermalColumn): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const segments = 54;
    const ribbons = 3;
    for (let r = 0; r < ribbons; r++) {
      const base = r * (segments + 1) * 2;
      const angleOffset = (r / ribbons) * Math.PI * 2;
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const y = t * column.height;
        const radius = column.radius * (0.34 + t * 0.3);
        const angle = angleOffset + t * Math.PI * 4.2;
        const halfWidth = 0.55 + t * 0.2;
        const px = Math.cos(angle) * radius;
        const pz = Math.sin(angle) * radius;
        const tx = -Math.sin(angle);
        const tz = Math.cos(angle);
        positions.push(px - tx * halfWidth, y, pz - tz * halfWidth);
        positions.push(px + tx * halfWidth, y, pz + tz * halfWidth);
        uvs.push(0, t, 1, t);
        if (i < segments) {
          const a = base + i * 2;
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  setLowDetail(low: boolean): void {
    this.leafPoints.visible = !low;
  }

  update(dt: number, time: number): void {
    this.time = time;
    this.ribbonMaterial.uniforms.uTime.value = time;
    this.updatePoints(dt);
  }

  private updatePoints(dt: number): void {
    for (let i = 0; i < this.leaves.length; i++) {
      const leaf = this.leaves[i];
      const column = this.columns[leaf.column];
      leaf.y += leaf.speed * dt;
      leaf.angle += dt * (0.7 + leaf.speed * 0.12);
      if (leaf.y > column.height) {
        leaf.y -= column.height;
        leaf.angle = Math.random() * Math.PI * 2;
      }
      const radius = leaf.radius * (0.6 + leaf.y / column.height * 0.65);
      const i3 = i * 3;
      this.pointPositions[i3] = column.x + Math.cos(leaf.angle) * radius;
      this.pointPositions[i3 + 1] = column.baseY + leaf.y + Math.sin(this.time * 2 + leaf.phase) * 0.25;
      this.pointPositions[i3 + 2] = column.z + Math.sin(leaf.angle) * radius;
      const fade = Math.min(1, leaf.y / 4) * Math.min(1, (column.height - leaf.y) / 6);
      this.pointAlphas[i] = Math.max(0, fade) * (0.5 + 0.4 * Math.sin(this.time * 2.4 + leaf.phase));
    }
    (this.pointGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.pointGeo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
  }
}
