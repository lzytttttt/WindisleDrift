import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WEATHER_DEFS, WEATHER_ORDER } from '../config/v03Config';
import type { EventBus } from '../core/EventBus';
import type { VehicleState, WeatherType } from '../core/types';
import { clamp, createRng, damp } from '../core/utils';
import { auroraFragmentShader, auroraVertexShader } from '../shaders/auroraShader';
import type { TerrainSampler } from './TerrainSampler';

const RAIN_COUNT = 600;
const TRANSITION_LAMBDA = 1.35;

export interface WeatherFrame {
  fogScale: number;
  sunScale: number;
  lampBoost: number;
  rainIntensity: number;
  mist: number;
  aurora: number;
}

export const EMPTY_WEATHER_FRAME: WeatherFrame = {
  fogScale: 1,
  sunScale: 1,
  lampBoost: 0,
  rainIntensity: 0,
  mist: 0,
  aurora: 0,
};

interface MistPlane {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  baseX: number;
  baseZ: number;
  baseY: number;
  phase: number;
  baseOpacity: number;
}

interface Meteor {
  line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  positions: Float32Array;
  life: number;
  maxLife: number;
  start: THREE.Vector3;
  velocity: THREE.Vector3;
  active: boolean;
}

const RAIN_VERT = /* glsl */ `
attribute vec3 aOffset;
attribute float aSeed;
uniform float uTime;
varying vec2 vUv;
varying float vSeed;
varying float vDepth;
void main() {
  vUv = uv;
  vSeed = aSeed;
  vec3 p = position;
  p.x *= 0.6 + aSeed * 2.4;
  float fall = mod(aOffset.y - uTime * (15.0 + aSeed * 7.0), 26.0) - 13.0;
  p.y += fall;
  p.x += aOffset.x + p.y * 0.13;
  p.z += aOffset.z;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const RAIN_FRAG = /* glsl */ `
precision highp float;
uniform float uIntensity;
varying vec2 vUv;
varying float vSeed;
varying float vDepth;
void main() {
  float edge = smoothstep(0.0, 0.45, vUv.x) * smoothstep(1.0, 0.55, vUv.x);
  float ends = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
  float nearFade = smoothstep(1.6, 5.0, vDepth);
  float alpha = uIntensity * (0.16 + vSeed * 0.22) * edge * ends * nearFade;
  if (alpha < 0.005) discard;
  gl_FragColor = vec4(0.93, 0.98, 1.0, alpha);
}
`;

const RAINBOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RAINBOW_FRAG = /* glsl */ `
precision highp float;
uniform float uStrength;
varying vec2 vUv;

vec3 band(float t) {
  vec3 c1 = vec3(1.00, 0.55, 0.56);
  vec3 c2 = vec3(1.00, 0.76, 0.48);
  vec3 c3 = vec3(0.98, 0.94, 0.57);
  vec3 c4 = vec3(0.63, 0.92, 0.63);
  vec3 c5 = vec3(0.55, 0.83, 0.98);
  vec3 c6 = vec3(0.60, 0.66, 0.98);
  vec3 c7 = vec3(0.83, 0.62, 0.98);
  if (t < 0.142) return mix(c1, c2, smoothstep(0.0, 0.142, t));
  if (t < 0.285) return mix(c2, c3, smoothstep(0.142, 0.285, t));
  if (t < 0.428) return mix(c3, c4, smoothstep(0.285, 0.428, t));
  if (t < 0.571) return mix(c4, c5, smoothstep(0.428, 0.571, t));
  if (t < 0.714) return mix(c5, c6, smoothstep(0.571, 0.714, t));
  if (t < 0.857) return mix(c6, c7, smoothstep(0.714, 0.857, t));
  return c7;
}

void main() {
  float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
  float ends = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
  float alpha = edge * ends * uStrength * 0.46;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(band(vUv.x), alpha);
}
`;

/**
 * Four-state Ghibli weather: clear, sun shower with sea ripples + rainbow,
 * valley mist and a star-night aurora with meteors. All geometry and shaders
 * are generated in code and stay behind a single 3 s cross-fade.
 */
export class WeatherSystem {
  weather: WeatherType = 'CLEAR';
  autoCycle = true;
  readonly group = new THREE.Group();
  private events: EventBus;
  private weights: Record<WeatherType, number> = {
    CLEAR: 1,
    SUNSHOWER: 0,
    MISTY: 0,
    AURORA: 0,
  };
  private rainGroup = new THREE.Group();
  private rainUniforms: Record<string, THREE.IUniform>;
  private rainbowMesh: THREE.Mesh;
  private rainbowUniforms: Record<string, THREE.IUniform>;
  private mistPlanes: MistPlane[] = [];
  private auroraMaterial: THREE.ShaderMaterial | null = null;
  private auroraMesh: THREE.Mesh | null = null;
  private meteors: Meteor[] = [];
  private meteorTimer = 5.5;
  private autoTimer = 180 + Math.random() * 120;
  private rng = createRng(44117);

  constructor(scene: THREE.Scene, terrain: TerrainSampler, events: EventBus) {
    this.events = events;
    this.group.name = 'WeatherSystem';
    scene.add(this.group);

    this.rainUniforms = {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
    };
    this.buildRain();
    this.rainbowUniforms = { uStrength: { value: 0 } };
    this.rainbowMesh = this.buildRainbow();
    this.buildMist(terrain);
    this.buildAurora();
    this.buildMeteors();
    scene.add(this.rainGroup);
    scene.add(this.rainbowMesh);
    for (const m of this.mistPlanes) scene.add(m.mesh);
    if (this.auroraMesh) scene.add(this.auroraMesh);
    for (const m of this.meteors) scene.add(m.line);
  }

  private buildRain(): void {
    const rng = createRng(6631);
    const offsets = new Float32Array(RAIN_COUNT * 3);
    const seeds = new Float32Array(RAIN_COUNT);
    const planeA = new THREE.PlaneGeometry(0.034, 1.35);
    const planeB = planeA.clone();
    planeB.rotateY(Math.PI / 2);
    const base = mergeGeometries([planeA, planeB], false) as THREE.BufferGeometry;
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    geo.instanceCount = RAIN_COUNT;
    for (let i = 0; i < RAIN_COUNT; i++) {
      offsets[i * 3] = (rng() - 0.5) * 36;
      offsets[i * 3 + 1] = rng() * 26;
      offsets[i * 3 + 2] = (rng() - 0.5) * 36;
      seeds[i] = rng();
    }
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERT,
      fragmentShader: RAIN_FRAG,
      uniforms: this.rainUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.rainGroup.add(mesh);
    base.dispose();
    planeA.dispose();
    planeB.dispose();
  }

  private buildRainbow(): THREE.Mesh {
    const segments = 110;
    const radius = 112;
    const halfWidth = 6.2;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const angle = Math.PI * t;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      for (let edge = 0; edge < 2; edge++) {
        const r = radius + (edge === 0 ? -halfWidth : halfWidth);
        positions.push(ca * r, sa * r * 0.735, 0);
        uvs.push(edge, t);
      }
      if (i < segments) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mat = new THREE.ShaderMaterial({
      vertexShader: RAINBOW_VERT,
      fragmentShader: RAINBOW_FRAG,
      uniforms: this.rainbowUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const start = { x: 127, z: 30 };
    const end = { x: 25, z: 168 };
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    mesh.position.set((start.x + end.x) * 0.5, 0.2, (start.z + end.z) * 0.5);
    mesh.rotation.y = Math.atan2(-dz, dx);
    mesh.frustumCulled = false;
    mesh.renderOrder = -2;
    mesh.visible = false;
    return mesh;
  }

  private buildMist(terrain: TerrainSampler): void {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 128, 128);
      for (let i = 0; i < 9; i++) {
        const cx = 20 + Math.random() * 88;
        const cy = 28 + Math.random() * 72;
        const r = 18 + Math.random() * 34;
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, 'rgba(255,255,255,0.30)');
        grad.addColorStop(0.6, 'rgba(250,253,255,0.13)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 128, 128);
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    const spots = [
      { x: -58, z: -78, y: 5.5, s: 1.5 },
      { x: -78, z: 8, y: 2.2, s: 1.15 },
      { x: -94, z: 45, y: 1.5, s: 1.35 },
      { x: 3, z: 8, y: 2.4, s: 1.0 },
    ];
    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i];
      const baseY = Math.max(terrain.getHeight(spot.x, spot.z), 0) + spot.y;
      const mat = new THREE.MeshBasicMaterial({
        map: texture,
        color: 0xf4fbff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: true,
      });
      const geo = new THREE.PlaneGeometry(36 * spot.s, 20 * spot.s);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(spot.x, baseY, spot.z);
      mesh.rotation.y = i * 0.8;
      mesh.renderOrder = 2;
      mesh.visible = false;
      this.mistPlanes.push({
        mesh,
        baseX: spot.x,
        baseZ: spot.z,
        baseY,
        phase: i * 1.7,
        baseOpacity: 0.6 / (1 + i * 0.12),
      });
    }
  }

  private buildAurora(): void {
    const layerGeometries: THREE.BufferGeometry[] = [];
    for (let layer = 0; layer < 2; layer++) {
      const geo = new THREE.PlaneGeometry(240, 62, 60, 6);
      const positions = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i);
        const y = positions.getY(i);
        const z = Math.sin(x * 0.025 + layer * 1.7) * 10 + Math.sin(x * 0.061 + 1.3) * 5;
        positions.setZ(i, z);
        positions.setY(i, y + Math.sin(x * 0.042 + layer) * 3);
      }
      geo.computeVertexNormals();
      const phases = new Float32Array(positions.count);
      phases.fill(layer * 2.1);
      geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
      const matrix = new THREE.Matrix4();
      const quat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0, layer === 0 ? 0.12 : -0.08, 0),
      );
      matrix.compose(
        new THREE.Vector3(layer === 0 ? -28 : 24, layer === 0 ? 92 : 108, layer === 0 ? -196 : -218),
        quat,
        new THREE.Vector3(1, 1, 1).multiplyScalar(layer === 0 ? 1.05 : 0.86),
      );
      geo.applyMatrix4(matrix);
      layerGeometries.push(geo);
    }
    const merged = mergeGeometries(layerGeometries, false) as THREE.BufferGeometry;
    this.auroraMaterial = new THREE.ShaderMaterial({
      vertexShader: auroraVertexShader,
      fragmentShader: auroraFragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uStrength: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.auroraMesh = new THREE.Mesh(merged, this.auroraMaterial);
    this.auroraMesh.frustumCulled = false;
    this.auroraMesh.renderOrder = -4;
    this.auroraMesh.visible = false;
  }

  private buildMeteors(): void {
    for (let i = 0; i < 1; i++) {
      const positions = new Float32Array(6);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
      const mat = new THREE.LineBasicMaterial({
        color: 0xffe4a3,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      this.meteors.push({
        line,
        positions,
        life: 0,
        maxLife: 1.2,
        start: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        active: false,
      });
    }
  }

  next(announce = true): WeatherType {
    const index = WEATHER_ORDER.indexOf(this.weather);
    return this.setWeather(WEATHER_ORDER[(index + 1) % WEATHER_ORDER.length], announce);
  }

  setWeather(weather: WeatherType, announce = true): WeatherType {
    if (weather === this.weather) {
      // Still announce if the same weather is explicitly requested by a dialogue.
      if (announce) this.emitWeather();
      return this.weather;
    }
    this.weather = weather;
    this.autoTimer = 180 + this.rng() * 120;
    if (announce) this.emitWeather();
    return weather;
  }

  private emitWeather(): void {
    const def = WEATHER_DEFS[this.weather];
    this.events.emit('weather-changed', { weather: this.weather, name: def.name });
    this.events.emit('hint', { text: `天气 · ${def.name} · ${def.hint}`, duration: 4.4 });
  }

  update(dt: number, time: number, state: VehicleState): WeatherFrame {
    if (this.autoCycle) {
      this.autoTimer -= dt;
      if (this.autoTimer <= 0) {
        const index = WEATHER_ORDER.indexOf(this.weather);
        const choices = WEATHER_ORDER.filter((_, i) => i !== index);
        this.setWeather(choices[Math.floor(this.rng() * choices.length)]);
      }
    }

    for (const type of WEATHER_ORDER) {
      const target = type === this.weather ? 1 : 0;
      this.weights[type] = damp(this.weights[type], target, TRANSITION_LAMBDA, dt);
      if (this.weights[type] < 0.002) this.weights[type] = 0;
    }

    const rain = this.weights.SUNSHOWER;
    const mist = this.weights.MISTY;
    const aurora = this.weights.AURORA;
    this.rainGroup.visible = rain > 0.01;
    this.rainGroup.position.set(state.position.x, state.position.y, state.position.z);
    this.rainUniforms.uTime.value = time;
    this.rainUniforms.uIntensity.value = rain;

    this.rainbowMesh.visible = rain > 0.01;
    this.rainbowUniforms.uStrength.value = rain;

    for (const plane of this.mistPlanes) {
      const opacity = mist * plane.baseOpacity * (0.72 + Math.sin(time * 0.18 + plane.phase) * 0.22);
      plane.mesh.visible = opacity > 0.008;
      plane.mesh.material.opacity = Math.max(0, opacity);
      plane.mesh.position.x = plane.baseX + Math.sin(time * 0.035 + plane.phase) * 7;
      plane.mesh.position.z = plane.baseZ + Math.cos(time * 0.028 + plane.phase) * 5;
      plane.mesh.position.y = plane.baseY + Math.sin(time * 0.22 + plane.phase) * 0.35;
      plane.mesh.rotation.y = plane.phase * 0.7 + Math.sin(time * 0.03 + plane.phase) * 0.08;
    }

    if (this.auroraMaterial && this.auroraMesh) {
      this.auroraMaterial.uniforms.uTime.value = time;
      this.auroraMaterial.uniforms.uStrength.value = aurora;
      this.auroraMesh.visible = aurora > 0.01;
    }

    this.updateMeteors(dt, time, aurora);

    return {
      fogScale: 1 + mist * 0.65 + rain * 0.08 + aurora * 0.12,
      sunScale: 1 - rain * 0.12 - mist * 0.22 - aurora * 0.34,
      lampBoost: mist * 0.55 + aurora * 0.3,
      rainIntensity: rain,
      mist,
      aurora,
    };
  }

  private updateMeteors(dt: number, time: number, aurora: number): void {
    if (aurora < 0.4) {
      this.meteorTimer = Math.max(this.meteorTimer, 2.0);
      for (const meteor of this.meteors) {
        meteor.active = false;
        meteor.line.visible = false;
      }
      return;
    }
    this.meteorTimer -= dt;
    if (this.meteorTimer <= 0) {
      this.meteorTimer = 4 + this.rng() * 4;
      const meteor = this.meteors.find((m) => !m.active);
      if (meteor) {
        meteor.active = true;
        meteor.life = meteor.maxLife;
        meteor.start.set(-160 + this.rng() * 300, 150 + this.rng() * 60, -190 + this.rng() * 70);
        meteor.velocity.set(-18 - this.rng() * 26, -52 - this.rng() * 34, 10 + this.rng() * 30);
        meteor.line.visible = true;
      }
    }
    for (const meteor of this.meteors) {
      if (!meteor.active) continue;
      meteor.life -= dt;
      if (meteor.life <= 0) {
        meteor.active = false;
        meteor.line.visible = false;
        continue;
      }
      const t = 1 - meteor.life / meteor.maxLife;
      const headX = meteor.start.x + meteor.velocity.x * t;
      const headY = meteor.start.y + meteor.velocity.y * t;
      const headZ = meteor.start.z + meteor.velocity.z * t;
      const tailT = Math.max(0, t - 0.16);
      meteor.positions[0] = meteor.start.x + meteor.velocity.x * tailT;
      meteor.positions[1] = meteor.start.y + meteor.velocity.y * tailT;
      meteor.positions[2] = meteor.start.z + meteor.velocity.z * tailT;
      meteor.positions[3] = headX;
      meteor.positions[4] = headY;
      meteor.positions[5] = headZ;
      meteor.line.geometry.getAttribute('position').needsUpdate = true;
      meteor.line.material.opacity =
        Math.sin(Math.min(1, t * 1.4) * Math.PI) * 0.85 * clamp(aurora, 0, 1);
      void time;
    }
  }

  get currentName(): string {
    return WEATHER_DEFS[this.weather].name;
  }

  get exposure(): WeatherFrame {
    return {
      fogScale: 1 + this.weights.MISTY * 0.65 + this.weights.SUNSHOWER * 0.08 + this.weights.AURORA * 0.12,
      sunScale:
        1 -
        this.weights.SUNSHOWER * 0.12 -
        this.weights.MISTY * 0.22 -
        this.weights.AURORA * 0.34,
      lampBoost: this.weights.MISTY * 0.55 + this.weights.AURORA * 0.3,
      rainIntensity: this.weights.SUNSHOWER,
      mist: this.weights.MISTY,
      aurora: this.weights.AURORA,
    };
  }
}
