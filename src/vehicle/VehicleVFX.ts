import * as THREE from 'three';
import type { VehicleState } from '../core/types';
import { clamp, createRng } from '../core/utils';
import type { TerrainSampler } from '../world/TerrainSampler';
import type { WaterSampler } from '../world/WaterSampler';

const MAX_PARTICLES = 900;
const MAX_TRAIL = 46;

const PARTICLE_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (330.0 / max(-mv.z, 1.0));
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha;
  vColor = aColor;
}
`;

const PARTICLE_FRAG = /* glsl */ `
precision highp float;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.12, d) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor, a);
}
`;

const WAKE_VERT = /* glsl */ `
attribute float aAlpha;
varying float vAlpha;
varying vec2 vUv;
void main() {
  vUv = uv;
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const WAKE_FRAG = /* glsl */ `
precision highp float;
varying float vAlpha;
varying vec2 vUv;
void main() {
  float edge = smoothstep(0.0, 0.24, vUv.x) * smoothstep(1.0, 0.76, vUv.x);
  float a = vAlpha * edge * 0.18;
  if (a < 0.008) discard;
  gl_FragColor = vec4(vec3(0.93, 0.99, 1.0), a);
}
`;

interface ParticleType {
  gravity: number;
  drag: number;
}

const DUST: ParticleType = { gravity: 2.4, drag: 1.8 };
const PETAL: ParticleType = { gravity: 1.1, drag: 1.4 };
const SNOW: ParticleType = { gravity: 1.8, drag: 2.2 };
const WATER: ParticleType = { gravity: 9.0, drag: 0.6 };
const GOLD: ParticleType = { gravity: 0.7, drag: 1.4 };

interface TrailPoint {
  x: number;
  y: number;
  z: number;
  age: number;
  dirX: number;
  dirZ: number;
}

/**
 * Vehicle surface feedback: dust, grass clippings, petals, snow mist, water
 * spray, a widening V wake, splash rings and the brass horn's shockwave.
 */
export class VehicleVFX {
  readonly group = new THREE.Group();
  private terrain: TerrainSampler;
  private water: WaterSampler;
  private rng = createRng(9271);

  private positions = new Float32Array(MAX_PARTICLES * 3);
  private colors = new Float32Array(MAX_PARTICLES * 3);
  private sizes = new Float32Array(MAX_PARTICLES);
  private alphas = new Float32Array(MAX_PARTICLES);
  private vel = new Float32Array(MAX_PARTICLES * 3);
  private life = new Float32Array(MAX_PARTICLES);
  private maxLife = new Float32Array(MAX_PARTICLES);
  private gravity = new Float32Array(MAX_PARTICLES);
  private drag = new Float32Array(MAX_PARTICLES);
  private baseSize = new Float32Array(MAX_PARTICLES);
  private cursor = 0;
  private points: THREE.Points;
  private pointGeo: THREE.BufferGeometry;

  private emitAccumulator = 0;
  private trail: TrailPoint[] = [];
  private trailTimer = 0;
  private wakeGeo: THREE.BufferGeometry;
  private wakeMesh: THREE.Mesh;
  private wakePositions = new Float32Array(MAX_TRAIL * 2 * 3);
  private wakeAlphas = new Float32Array(MAX_TRAIL * 2);
  private wakeUvs = new Float32Array(MAX_TRAIL * 2 * 2);
  private wakeIndices: number[] = [];

  private rings: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = [];
  private ringData: { age: number; active: boolean; maxAge: number; scale: number }[] = [];

  private driftAccumulator = 0;
  private wasMiniTurbo = false;
  private starTrailUnlocked = false;
  private sonarLine: THREE.Line | null = null;
  private sonarMat: THREE.LineBasicMaterial | null = null;
  private sonarLife = 0;
  private sonarPositions = new Float32Array(32 * 3);

  private dustColor = new THREE.Color(0xd8c396);
  private grassColor = new THREE.Color(0x86c455);
  private snowColor = new THREE.Color(0xf6fbff);
  private waterColor = new THREE.Color(0xcdf6ff);
  private goldColor = new THREE.Color(0xffdf8d);
  private driftSparkColor = new THREE.Color(0xffb066);
  private petalColors = [
    new THREE.Color(0xffadc6),
    new THREE.Color(0xffe066),
    new THREE.Color(0x6eb5ff),
    new THREE.Color(0xfff8e7),
  ];

  constructor(terrain: TerrainSampler, water: WaterSampler) {
    this.terrain = terrain;
    this.water = water;

    this.pointGeo = new THREE.BufferGeometry();
    this.pointGeo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.pointGeo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    this.pointGeo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    this.pointGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    this.pointGeo.setDrawRange(0, MAX_PARTICLES);

    const pointMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.pointGeo, pointMat);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    this.wakeGeo = new THREE.BufferGeometry();
    this.wakeGeo.setAttribute('position', new THREE.BufferAttribute(this.wakePositions, 3).setUsage(THREE.DynamicDrawUsage));
    this.wakeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.wakeAlphas, 1).setUsage(THREE.DynamicDrawUsage));
    this.wakeGeo.setAttribute('uv', new THREE.BufferAttribute(this.wakeUvs, 2).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < MAX_TRAIL - 1; i++) {
      const a = i * 2;
      this.wakeIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.wakeGeo.setIndex(this.wakeIndices);
    const wakeMat = new THREE.ShaderMaterial({
      vertexShader: WAKE_VERT,
      fragmentShader: WAKE_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.wakeMesh = new THREE.Mesh(this.wakeGeo, wakeMat);
    this.wakeMesh.frustumCulled = false;
    this.wakeMesh.visible = false;
    this.group.add(this.wakeMesh);

    const ringGeo = new THREE.RingGeometry(0.92, 1.0, 56);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe6b0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push(mesh);
      this.ringData.push({ age: 0, active: false, maxAge: 1.3, scale: 1 });
    }
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    color: THREE.Color,
    size: number,
    life: number,
    type: ParticleType,
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    const i3 = i * 3;
    this.positions[i3] = x;
    this.positions[i3 + 1] = y;
    this.positions[i3 + 2] = z;
    this.colors[i3] = color.r;
    this.colors[i3 + 1] = color.g;
    this.colors[i3 + 2] = color.b;
    this.vel[i3] = vx;
    this.vel[i3 + 1] = vy;
    this.vel[i3 + 2] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.sizes[i] = size;
    this.baseSize[i] = size;
    this.alphas[i] = 1;
    this.gravity[i] = type.gravity;
    this.drag[i] = type.drag;
  }

  burst(x: number, y: number, z: number, strength: number, color: THREE.Color): void {
    const count = Math.round(clamp(30 + strength * 45, 24, 90));
    for (let i = 0; i < count; i++) {
      const ang = this.rng() * Math.PI * 2;
      const speed = 1.2 + this.rng() * 4.2 * strength;
      this.spawn(
        x + (this.rng() - 0.5) * 1.4,
        y + this.rng() * 0.6,
        z + (this.rng() - 0.5) * 1.4,
        Math.cos(ang) * speed,
        2.2 + this.rng() * 4.0 * strength,
        Math.sin(ang) * speed,
        color,
        0.16 + this.rng() * 0.26,
        1.1 + this.rng() * 1.5,
        WATER,
      );
    }
  }

  goldenBurst(x: number, y: number, z: number): void {
    for (let i = 0; i < 64; i++) {
      const ang = this.rng() * Math.PI * 2;
      const speed = 0.6 + this.rng() * 2.2;
      const c = this.rng() > 0.35 ? this.goldColor : this.petalColors[this.rng() > 0.5 ? 1 : 3];
      this.spawn(
        x + (this.rng() - 0.5) * 0.8,
        y + 0.8 + this.rng() * 1.4,
        z + (this.rng() - 0.5) * 0.8,
        Math.cos(ang) * speed,
        0.8 + this.rng() * 2.2,
        Math.sin(ang) * speed,
        c,
        0.12 + this.rng() * 0.2,
        1.8 + this.rng() * 1.8,
        GOLD,
      );
    }
  }

  splashRing(x: number, y: number, z: number, color = 0xfff3cf, maxAge = 1.25, size = 1): void {
    let index = -1;
    let oldest = -1;
    let oldestAge = -1;
    for (let i = 0; i < this.ringData.length; i++) {
      if (!this.ringData[i].active) {
        index = i;
        break;
      }
      if (this.ringData[i].age > oldestAge) {
        oldestAge = this.ringData[i].age;
        oldest = i;
      }
    }
    if (index < 0) index = oldest;
    if (index < 0) return;
    const ring = this.rings[index];
    const data = this.ringData[index];
    ring.position.set(x, y + 0.08, z);
    ring.visible = true;
    ring.material.color.setHex(color);
    ring.material.opacity = 0.8;
    data.age = 0;
    data.active = true;
    data.maxAge = maxAge;
    data.scale = size;
    ring.scale.setScalar(size);
  }

  horn(x: number, z: number): void {
    const y = this.water.getSurface(x, z, performance.now() / 1000);
    const ground = this.terrain.getHeight(x, z);
    this.splashRing(x, Math.max(y, ground), z, 0xffe6a8, 1.4, 0.8);
  }

  setStarTrailUnlocked(unlocked: boolean): void {
    this.starTrailUnlocked = unlocked;
  }

  /** A few petals drift off the flower basket while driving. */
  petalPuff(x: number, y: number, z: number, time: number): void {
    for (let i = 0; i < 3; i++) {
      this.spawn(
        x + (this.rng() - 0.5) * 0.5,
        y + (this.rng() - 0.5) * 0.25,
        z + (this.rng() - 0.5) * 0.5,
        (this.rng() - 0.5) * 1.8 + Math.sin(time + i) * 0.6,
        0.5 + this.rng() * 0.8,
        (this.rng() - 0.5) * 1.8 + Math.cos(time + i) * 0.6,
        this.petalColors[Math.floor(this.rng() * this.petalColors.length)],
        0.08 + this.rng() * 0.09,
        1.5 + this.rng() * 1.2,
        PETAL,
      );
    }
  }

  /** Sonar horn: a soft additive arc that points at the nearest uncollected thing. */
  sonar(originX: number, originY: number, originZ: number, targetX: number, targetZ: number): void {
    if (!this.sonarLine) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(this.sonarPositions, 3).setUsage(THREE.DynamicDrawUsage));
      this.sonarMat = new THREE.LineBasicMaterial({
        color: 0xffe6a0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.sonarLine = new THREE.Line(geo, this.sonarMat);
      this.sonarLine.frustumCulled = false;
      this.group.add(this.sonarLine);
    }
    const targetY =
      Math.max(this.terrain.getHeight(targetX, targetZ), this.water.getSurface(targetX, targetZ, performance.now() / 1000)) + 1.4;
    const dx = targetX - originX;
    const dz = targetZ - originZ;
    const distance = Math.hypot(dx, dz) || 1;
    const arc = clamp(distance * 0.18, 2.5, 14);
    for (let i = 0; i < 32; i++) {
      const t = i / 31;
      const i3 = i * 3;
      const bow = Math.sin(t * Math.PI);
      this.sonarPositions[i3] = originX + dx * t;
      this.sonarPositions[i3 + 1] = originY + (targetY - originY) * t + bow * arc;
      this.sonarPositions[i3 + 2] = originZ + dz * t;
    }
    (this.sonarLine.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.sonarLife = 2.4;
    if (this.sonarMat) this.sonarMat.opacity = 0.85;
    for (let i = 0; i < 26; i++) {
      const t = this.rng();
      this.spawn(
        originX + dx * t,
        originY + (targetY - originY) * t + Math.sin(t * Math.PI) * arc,
        originZ + dz * t,
        (this.rng() - 0.5) * 0.4,
        (this.rng() - 0.5) * 0.4,
        (this.rng() - 0.5) * 0.4,
        this.goldColor,
        0.08 + this.rng() * 0.1,
        1.1 + this.rng() * 1.2,
        GOLD,
      );
    }
  }

  private miniTurboBurst(state: VehicleState): void {
    const fx = Math.sin(state.heading);
    const fz = Math.cos(state.heading);
    for (let i = 0; i < 34; i++) {
      const side = (this.rng() - 0.5) * 2.2;
      const back = 1.2 + this.rng() * 1.2;
      const x = state.position.x - fx * back + Math.cos(state.heading) * side;
      const z = state.position.z - fz * back - Math.sin(state.heading) * side;
      const y = Math.max(this.terrain.getHeight(x, z), this.water.getSurface(x, z, performance.now() / 1000)) + 0.15;
      this.spawn(
        x,
        y,
        z,
        -fx * (2 + this.rng() * 3) + (this.rng() - 0.5) * 1.8,
        0.8 + this.rng() * 2.0,
        -fz * (2 + this.rng() * 3) + (this.rng() - 0.5) * 1.8,
        this.rng() > 0.3 ? this.goldColor : this.petalColors[1],
        0.1 + this.rng() * 0.18,
        0.8 + this.rng() * 1.1,
        GOLD,
      );
    }
  }

  update(dt: number, state: VehicleState, time: number): void {
    // --- integrate particles --------------------------------------------
    const posAttr = this.pointGeo.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = this.pointGeo.getAttribute('aColor') as THREE.BufferAttribute;
    const sizeAttr = this.pointGeo.getAttribute('aSize') as THREE.BufferAttribute;
    const alphaAttr = this.pointGeo.getAttribute('aAlpha') as THREE.BufferAttribute;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.life[i] <= 0) {
        this.alphas[i] = 0;
        continue;
      }
      const i3 = i * 3;
      this.life[i] -= dt;
      this.vel[i3 + 1] -= this.gravity[i] * dt;
      const dampFactor = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= dampFactor;
      this.vel[i3 + 1] *= 1 - Math.min(0.5, this.drag[i] * 0.12 * dt);
      this.vel[i3 + 2] *= dampFactor;
      this.positions[i3] += this.vel[i3] * dt;
      this.positions[i3 + 1] += this.vel[i3 + 1] * dt;
      this.positions[i3 + 2] += this.vel[i3 + 2] * dt;
      // petals / dust drift on a soft wind
      if (this.gravity[i] < 2.6) {
        this.positions[i3] += Math.sin(time * 1.6 + i) * 0.18 * dt;
        this.positions[i3 + 2] += Math.cos(time * 1.3 + i * 0.7) * 0.16 * dt;
      }
      const t = clamp(this.life[i] / this.maxLife[i], 0, 1);
      this.alphas[i] = Math.min(1, t * 2.2);
      this.sizes[i] = this.baseSize[i] * (0.7 + t * 0.5);
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;

    // --- wheels / stern feedback ----------------------------------------
    const forwardX = Math.sin(state.heading);
    const forwardZ = Math.cos(state.heading);
    const rightX = Math.cos(state.heading);
    const rightZ = -Math.sin(state.heading);
    const speed = Math.abs(state.speed);
    const moving = speed > 1.4;
    const mode = state.mode;
    const biome = state.surfaceBiome;

    if (moving && mode !== 'WATER_FLOAT' && mode !== 'GLIDING' && state.position.y < 30) {
      let type: ParticleType = DUST;
      let color = this.dustColor;
      let rate = speed * 1.9;
      if (biome.snow > 0.5) {
        type = SNOW;
        color = this.snowColor;
        rate = speed * 3.1;
      } else if (biome.flowerSea > 0.32) {
        type = PETAL;
        color = this.petalColors[Math.floor(this.rng() * this.petalColors.length)];
        rate = speed * 2.6;
      } else if (biome.meadow > 0.45) {
        type = PETAL;
        color = this.grassColor;
        rate = speed * 1.8;
      }
      if (mode === 'SHALLOW_WADE') {
        type = WATER;
        color = this.waterColor;
        rate = speed * 4.2;
      }
      this.emitAccumulator += rate * dt;
      while (this.emitAccumulator >= 1) {
        this.emitAccumulator -= 1;
        const side = (this.rng() - 0.5) * 1.7;
        const back = this.rng() * 1.3;
        const x = state.position.x - forwardX * (1.1 + back) + rightX * side;
        const z = state.position.z - forwardZ * (1.1 + back) + rightZ * side;
        const ground = this.terrain.getHeight(x, z);
        const y = Math.max(ground, this.water.getSurface(x, z, time)) + 0.1;
        const kick = 1.2 + speed * 0.16;
        this.spawn(
          x + (this.rng() - 0.5) * 0.4,
          y,
          z + (this.rng() - 0.5) * 0.4,
          -forwardX * kick * 0.6 + (this.rng() - 0.5) * 1.2,
          type === WATER ? 2.0 + this.rng() * 2.4 : 0.8 + this.rng() * 1.5,
          -forwardZ * kick * 0.6 + (this.rng() - 0.5) * 1.2,
          color,
          type === WATER ? 0.15 + this.rng() * 0.2 : 0.2 + this.rng() * 0.26,
          type === PETAL ? 1.8 + this.rng() * 1.2 : 0.65 + this.rng() * 0.7,
          type,
        );
      }
    } else {
      this.emitAccumulator = 0;
    }

    // water spray at the bow while cruising
    if (mode === 'WATER_FLOAT' && speed > 3) {
      this.emitAccumulator += speed * 2.4 * dt;
      while (this.emitAccumulator >= 1) {
        this.emitAccumulator -= 1;
        const side = (this.rng() - 0.5) * 2.2;
        const x = state.position.x + forwardX * 1.2 + rightX * side;
        const z = state.position.z + forwardZ * 1.2 + rightZ * side;
        const y = this.water.getSurface(x, z, time) + 0.12;
        this.spawn(
          x,
          y,
          z,
          -forwardX * 1.2 + rightX * (this.rng() - 0.5) * 3.0,
          1.5 + this.rng() * 2.0,
          -forwardZ * 1.2 + rightZ * (this.rng() - 0.5) * 3.0,
          this.waterColor,
          0.14 + this.rng() * 0.15,
          0.5 + this.rng() * 0.6,
          WATER,
        );
      }
    }

    // --- drift sparks / mini-turbo / star trail --------------------------
    if (state.drifting && mode !== 'WATER_FLOAT') {
      this.driftAccumulator += (10 + state.driftCharge * 34) * dt;
      while (this.driftAccumulator >= 1) {
        this.driftAccumulator -= 1;
        const side = this.rng() > 0.5 ? 1 : -1;
        const x = state.position.x - forwardX * 1.18 + rightX * side * 0.92;
        const z = state.position.z - forwardZ * 1.18 + rightZ * side * 0.92;
        const y = Math.max(this.terrain.getHeight(x, z), this.water.getSurface(x, z, time)) + 0.12;
        this.spawn(
          x,
          y,
          z,
          -forwardX * (2.4 + this.rng() * 2.6) + (this.rng() - 0.5) * 2.0,
          0.6 + this.rng() * 1.8,
          -forwardZ * (2.4 + this.rng() * 2.6) + (this.rng() - 0.5) * 2.0,
          state.driftCharge >= 1 ? this.goldColor : this.driftSparkColor,
          state.driftCharge >= 1 ? 0.12 + this.rng() * 0.16 : 0.07 + this.rng() * 0.1,
          0.35 + this.rng() * 0.45,
          GOLD,
        );
      }
    } else {
      this.driftAccumulator = 0;
    }

    if (state.miniTurbo > 0 && !this.wasMiniTurbo) {
      this.miniTurboBurst(state);
    }
    this.wasMiniTurbo = state.miniTurbo > 0;

    if (this.starTrailUnlocked && speed > 17 && mode !== 'GLIDING') {
      const starRate = (speed - 17) * 4.5;
      const count = Math.min(6, Math.floor(starRate * dt + this.rng()));
      for (let i = 0; i < count; i++) {
        const side = (this.rng() - 0.5) * 1.5;
        const x = state.position.x - forwardX * 1.6 + rightX * side;
        const z = state.position.z - forwardZ * 1.6 + rightZ * side;
        const y =
          Math.max(this.terrain.getHeight(x, z), this.water.getSurface(x, z, time)) + 0.35 + this.rng() * 0.6;
        this.spawn(
          x,
          y,
          z,
          -forwardX * 0.8 + (this.rng() - 0.5) * 0.7,
          0.35 + this.rng() * 0.7,
          -forwardZ * 0.8 + (this.rng() - 0.5) * 0.7,
          this.rng() > 0.25 ? this.goldColor : this.petalColors[3],
          0.06 + this.rng() * 0.12,
          0.7 + this.rng() * 0.9,
          GOLD,
        );
      }
    }

    // --- sonar beam fade -------------------------------------------------
    if (this.sonarLife > 0 && this.sonarMat) {
      this.sonarLife -= dt;
      const t = clamp(this.sonarLife / 2.4, 0, 1);
      this.sonarMat.opacity = 0.85 * t * (0.55 + 0.45 * Math.sin(time * 13));
      if (this.sonarLife <= 0) this.sonarMat.opacity = 0;
    }

    // --- wake ribbon ----------------------------------------------------
    const wakeActive = mode === 'WATER_FLOAT' && speed > 1.2;
    if (wakeActive) {
      this.trailTimer += dt;
      if (this.trailTimer > 0.055) {
        this.trailTimer = 0;
        this.trail.unshift({
          x: state.position.x - forwardX * 1.4,
          y: this.water.getSurface(state.position.x, state.position.z, time) + 0.05,
          z: state.position.z - forwardZ * 1.4,
          age: 0,
          dirX: forwardX,
          dirZ: forwardZ,
        });
        if (this.trail.length > MAX_TRAIL) this.trail.pop();
      }
    }
    for (const point of this.trail) point.age += dt;
    this.buildWake(state);

    // --- rings -----------------------------------------------------------
    for (let i = 0; i < this.rings.length; i++) {
      const data = this.ringData[i];
      if (!data.active) continue;
      data.age += dt;
      const t = data.age / data.maxAge;
      const ring = this.rings[i];
      ring.scale.setScalar(data.scale + t * 8.5);
      ring.material.opacity = Math.max(0, (1 - t) * 0.7);
      if (t >= 1) {
        data.active = false;
        ring.visible = false;
        ring.material.opacity = 0;
      }
    }
  }

  private buildWake(state: VehicleState): void {
    const n = this.trail.length;
    if (n < 2) {
      this.wakeMesh.visible = false;
      return;
    }
    this.wakeMesh.visible = true;
    for (let i = 0; i < n; i++) {
      const p = this.trail[i];
      const next = this.trail[Math.min(i + 1, n - 1)];
      const prev = this.trail[Math.max(i - 1, 0)];
      let dx = prev.x - next.x;
      let dz = prev.z - next.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      const width = (0.58 + i * 0.043) * (i === 0 ? 0.7 : 1);
      const px = -dz;
      const pz = dx;
      const i2 = i * 2;
      const i6 = i2 * 3;
      this.wakePositions[i6] = p.x - px * width;
      this.wakePositions[i6 + 1] = p.y;
      this.wakePositions[i6 + 2] = p.z - pz * width;
      this.wakePositions[i6 + 3] = p.x + px * width;
      this.wakePositions[i6 + 4] = p.y;
      this.wakePositions[i6 + 5] = p.z + pz * width;
      this.wakeUvs[i2 * 2] = 0;
      this.wakeUvs[i2 * 2 + 1] = i / n;
      this.wakeUvs[i2 * 2 + 2] = 1;
      this.wakeUvs[i2 * 2 + 3] = i / n;
      const fade = (1 - i / MAX_TRAIL) * (i === 0 ? 0.6 : 1);
      this.wakeAlphas[i2] = fade;
      this.wakeAlphas[i2 + 1] = fade;
    }
    const attrPos = this.wakeGeo.getAttribute('position') as THREE.BufferAttribute;
    const attrUv = this.wakeGeo.getAttribute('uv') as THREE.BufferAttribute;
    const attrAlpha = this.wakeGeo.getAttribute('aAlpha') as THREE.BufferAttribute;
    attrPos.needsUpdate = true;
    attrUv.needsUpdate = true;
    attrAlpha.needsUpdate = true;
    this.wakeGeo.setDrawRange(0, (n - 1) * 6);
    if (state.mode !== 'WATER_FLOAT') {
      // let the ribbon vanish as soon as the wheels touch land
      this.trail.length = 0;
      this.wakeMesh.visible = false;
    }
  }
}
