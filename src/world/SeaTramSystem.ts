import * as THREE from 'three';
import { RAILWAY_POINTS } from '../config/v02Config';
import type { AtmosphereState } from '../core/Atmosphere';
import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import { createRng } from '../core/utils';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import type { AmphibiousPhysics } from '../vehicle/AmphibiousPhysics';

const CREAM = 0xfff6e3;
const CREAM_DARK = 0xe9ddc6;
const BRICK = 0xc95b4a;
const BLUE = 0x4d7f9f;
const BRASS = 0xd9a74a;
const DARK = 0x3c3935;
const WARM = 0xffd98a;

const CAR_LENGTH = 4.4;
const ROUND_TRIP_SECONDS = 28;
const DWELL_SECONDS = 6;

const PARTICLE_VERT = /* glsl */ `
attribute float aAlpha;
attribute float aSize;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (280.0 / max(-mv.z, 1.0));
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha;
}
`;

const PARTICLE_FRAG = /* glsl */ `
precision highp float;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.08, d) * vAlpha;
  gl_FragColor = vec4(0.92, 0.98, 1.0, a);
}
`;

interface TramCar {
  group: THREE.Group;
  windows: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  body: THREE.Mesh;
}

interface Particle {
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
}

const MAX_PARTICLES = 140;

/**
 * Two-car retro sea tram gliding along the half-submerged v0.2 railway.
 * It stops with a twin bell at each halt, kicks up silver spray, and answers
 * the Gull's horn with a warm steam whistle after a 0.4 s delay.
 */
export class SeaTramSystem {
  private events: EventBus;
  private physics: AmphibiousPhysics;
  private curve: THREE.CatmullRomCurve3;
  private length: number;
  private cars: TramCar[] = [];
  private bodyMat = makeToonVertexMaterial(makeToonGradient());
  private windowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  private glowMat: THREE.MeshBasicMaterial;
  private glowMesh: THREE.InstancedMesh | null = null;
  private glowMatrix = new THREE.Matrix4();
  private glowLocal = new THREE.Matrix4().makeTranslation(0, 0.16, 0);
  private t = 0.18;
  private direction = 1;
  private dwell = 0;
  private pathTime = 0;
  private passengerWave = 0;
  private whistlePending = 0;
  private splashAccumulator = 0;
  private group = new THREE.Group();
  private tmpPoint = new THREE.Vector3();
  private tmpTangent = new THREE.Vector3();

  private pointGeo: THREE.BufferGeometry;
  private particlesMesh!: THREE.Points;
  private pointPositions = new Float32Array(MAX_PARTICLES * 3);
  private pointAlphas = new Float32Array(MAX_PARTICLES);
  private pointSizes = new Float32Array(MAX_PARTICLES);
  private particles: Particle[] = [];
  private cursor = 0;
  private rng = createRng(31771);

  constructor(scene: THREE.Scene, events: EventBus, physics: AmphibiousPhysics) {
    this.events = events;
    this.physics = physics;
    const points = RAILWAY_POINTS.map((p) => new THREE.Vector3(p.x, 0.08, p.z));
    this.curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.32);
    this.length = this.curve.getLength();
    this.group.name = 'SeaTram';
    scene.add(this.group);
    this.glowMat = this.makeGlowMaterial();

    for (let i = 0; i < 2; i++) this.buildCar(i);

    const glowGeo = new THREE.PlaneGeometry(2.8, 5.2);
    glowGeo.rotateX(-Math.PI / 2);
    this.glowMesh = new THREE.InstancedMesh(glowGeo, this.glowMat, 2);
    this.glowMesh.frustumCulled = false;
    this.glowMesh.renderOrder = 2;
    this.group.add(this.glowMesh);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, gravity: 0 });
      this.pointAlphas[i] = 0;
      this.pointSizes[i] = 0.8;
    }
    this.pointGeo = new THREE.BufferGeometry();
    this.pointGeo.setAttribute('position', new THREE.BufferAttribute(this.pointPositions, 3).setUsage(THREE.DynamicDrawUsage));
    this.pointGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.pointAlphas, 1).setUsage(THREE.DynamicDrawUsage));
    this.pointGeo.setAttribute('aSize', new THREE.BufferAttribute(this.pointSizes, 1));
    const pointMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pointsMesh = new THREE.Points(this.pointGeo, pointMat);
    pointsMesh.frustumCulled = false;
    pointsMesh.renderOrder = 5;
    this.particlesMesh = pointsMesh;
    this.group.add(pointsMesh);
    this.placeCars();
  }

  private makeGlowMaterial(): THREE.MeshBasicMaterial {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
      grad.addColorStop(0, 'rgba(255, 220, 150, 0.75)');
      grad.addColorStop(0.45, 'rgba(255, 190, 110, 0.28)');
      grad.addColorStop(1, 'rgba(255, 170, 90, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
    }
    const texture = new THREE.CanvasTexture(canvas);
    return new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: 0xffd28c,
    });
  }

  private buildCar(index: number): void {
    const builder = new ColoredMeshBuilder();
    // undercarriage (local +Z is forward, matching the tram curve tangent)
    builder.add(new THREE.BoxGeometry(1.55, 0.26, 3.2), DARK, 0, 0.3, 0);
    for (const side of [-1, 1]) {
      for (const z of [-1.35, 1.35]) {
        builder.add(new THREE.CylinderGeometry(0.24, 0.24, 0.18, 9), 0x2c2a27, side * 0.86, 0.23, z, 0, 0, Math.PI / 2);
      }
    }
    // hull and cream upper body
    builder.add(new THREE.BoxGeometry(1.9, 0.7, CAR_LENGTH), CREAM_DARK, 0, 0.82, 0);
    builder.add(new THREE.BoxGeometry(1.96, 0.22, CAR_LENGTH + 0.08), BRICK, 0, 0.72, 0);
    builder.add(new THREE.BoxGeometry(1.92, 0.18, CAR_LENGTH - 0.3), BLUE, 0, 0.52, 0);
    builder.add(new THREE.BoxGeometry(1.72, 0.88, CAR_LENGTH - 0.55), CREAM, 0, 1.36, 0);
    // arched roof (cylinder laid along the carriage, then gently flattened)
    const roof = new THREE.CylinderGeometry(0.86, 0.86, CAR_LENGTH - 0.3, 12, 1, false);
    roof.rotateX(Math.PI / 2);
    builder.add(roof, CREAM_DARK, 0, 1.78, 0, 0, 0, 0, 1, 0.42, 1);
    // roof vents and little funnel on the front car
    builder.add(new THREE.BoxGeometry(0.7, 0.14, 0.55), BRASS, 0, 1.98, -1.1);
    builder.add(new THREE.CylinderGeometry(0.14, 0.19, 0.5, 8), DARK, 0, 2.0, 1.35);
    builder.add(new THREE.CylinderGeometry(0.21, 0.21, 0.09, 8), BRASS, 0, 2.25, 1.35);
    if (index === 0) {
      builder.add(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 5), BRASS, 0, 2.06, 0.1);
      builder.add(new THREE.BoxGeometry(0.05, 0.05, 0.9), BRASS, 0, 2.38, 0.1);
    }
    // end buffers and bell housing
    for (const z of [-CAR_LENGTH / 2 + 0.08, CAR_LENGTH / 2 - 0.08]) {
      builder.add(new THREE.BoxGeometry(1.3, 0.35, 0.24), DARK, 0, 0.72, z);
    }
    builder.add(new THREE.SphereGeometry(0.12, 6, 5), BRASS, 0, 2.46, 0.1);
    const bodyMesh = builder.build(this.bodyMat);
    const group = new THREE.Group();
    group.name = `SeaTramCar${index}`;
    if (bodyMesh) {
      bodyMesh.frustumCulled = false;
      group.add(bodyMesh);
    }

    const windowBuilder = new ColoredMeshBuilder();
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const z = -1.6 + i * 0.8;
        windowBuilder.add(new THREE.BoxGeometry(0.05, 0.46, 0.5), WARM, side * 0.875, 1.44, z);
      }
    }
    // headlamp and destination board
    windowBuilder.add(new THREE.SphereGeometry(0.14, 8, 6), 0xfff2c4, 0, 1.2, CAR_LENGTH / 2 - 0.18, 0, 0, 0, 0.65, 1, 0.65);
    windowBuilder.add(new THREE.BoxGeometry(0.58, 0.2, 0.04), 0xffe6b0, 0, 1.9, CAR_LENGTH / 2 - 0.25);
    const windowGeo = windowBuilder.buildGeometry();
    let windowMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
    if (windowGeo) {
      windowMesh = new THREE.Mesh(windowGeo, this.windowMat);
      windowMesh.frustumCulled = false;
      group.add(windowMesh);
    }
    group.position.y = 0.06;
    this.group.add(group);
    this.cars.push({ group, body: bodyMesh ?? new THREE.Mesh(), windows: windowMesh ?? new THREE.Mesh() });
  }

  private placeCars(): void {
    for (let i = 0; i < this.cars.length; i++) {
      const offset = (i * (CAR_LENGTH + 0.55)) / Math.max(1, this.length);
      const t = this.clampT(this.t - this.direction * offset);
      const point = this.curve.getPointAt(t, this.tmpPoint);
      const tangent = this.curve.getTangentAt(t, this.tmpTangent);
      const car = this.cars[i];
      car.group.position.set(point.x, 0.06, point.z);
      car.group.rotation.y =
        Math.atan2(tangent.x, tangent.z) + (this.direction < 0 ? Math.PI : 0);
      car.group.rotation.z = Math.sin(this.pathTime * 1.7 + i * 1.3) * 0.012;
    }
    this.group.position.y = 0;
  }

  private clampT(t: number): number {
    return Math.min(1, Math.max(0, t));
  }

  update(dt: number, _time: number, state: VehicleState, atm: AtmosphereState): void {
    this.pathTime += dt;
    if (this.dwell > 0) {
      this.dwell -= dt;
      if (this.dwell <= 0) {
        this.direction *= -1;
        this.dwell = 0;
      }
    } else {
      const distanceToEnd = this.direction > 0 ? 1 - this.t : this.t;
      const distanceFromStart = this.direction > 0 ? this.t : 1 - this.t;
      const ease = Math.min(1, Math.max(0.28, Math.min(distanceToEnd, distanceFromStart) / 0.07));
      this.t += (this.direction * dt * ease) / ROUND_TRIP_SECONDS;
      if (this.t >= 1) {
        this.t = 1;
        this.dwell = DWELL_SECONDS;
        this.ringBell(state);
      } else if (this.t <= 0) {
        this.t = 0;
        this.dwell = DWELL_SECONDS;
        this.ringBell(state);
      }
    }

    this.passengerWave = Math.max(0, this.passengerWave - dt);
    this.placeCars();
    if (this.glowMesh) {
      for (let i = 0; i < this.cars.length; i++) {
        this.cars[i].group.updateMatrixWorld(true);
        this.glowMatrix.multiplyMatrices(this.cars[i].group.matrixWorld, this.glowLocal);
        this.glowMesh.setMatrixAt(i, this.glowMatrix);
      }
      this.glowMesh.instanceMatrix.needsUpdate = true;
    }
    const lamp = atm.lampStrength;
    const waveGlow = this.passengerWave > 0 ? 0.14 : 0;
    this.windowMat.color.setRGB(
      0.74 + lamp * 0.36 + waveGlow,
      0.71 + lamp * 0.32 + waveGlow * 0.9,
      0.56 + lamp * 0.22 + waveGlow * 0.6,
    );
    this.glowMat.opacity = 0.08 + lamp * 0.2 + waveGlow * 0.5;

    const near = this.nearestDistance(state.position.x, state.position.z);
    const moving = this.dwell <= 0;
    if (moving) {
      this.splashAccumulator += dt * 46;
      while (this.splashAccumulator >= 1) {
        this.splashAccumulator -= 1;
        this.emitSpray();
      }
    } else {
      this.splashAccumulator = 0;
    }

    if (this.whistlePending > 0) {
      this.whistlePending -= dt;
      if (this.whistlePending <= 0) {
        this.whistlePending = 0;
        this.passengerWave = 2.6;
        this.emitSmoke();
        const lead = this.cars[0];
        this.events.emit('tram:whistle', { x: lead.group.position.x, z: lead.group.position.z });
        this.events.emit('hint', { text: '水上小电车回了一声温暖的双音汽笛 · 车窗里有乘客向你挥手', duration: 3.4 });
      }
    }

    // soft moving collider keeps the Gull from clipping through the carriages
    const lead = this.cars[0];
    this.physics.setDynamicObstacle(lead.group.position.x, lead.group.position.z, 2.25, near < 40);

    this.updateParticles(dt);
  }

  /** Low quality keeps the carriages, drops spray particles and window glow. */
  setLowDetail(low: boolean): void {
    this.particlesMesh.visible = !low;
    if (this.glowMesh) this.glowMesh.visible = !low;
  }

  /** Player horn: the tram answers only within 28 m. */
  respondHorn(px: number, pz: number): boolean {
    if (this.nearestDistance(px, pz) > 28) return false;
    if (this.whistlePending <= 0) this.whistlePending = 0.4;
    return true;
  }

  private ringBell(state: VehicleState): void {
    const near = this.nearestDistance(state.position.x, state.position.z) < 44;
    this.events.emit('tram:bell', { near });
  }

  private nearestDistance(px: number, pz: number): number {
    let best = Infinity;
    for (const car of this.cars) {
      const d = Math.hypot(car.group.position.x - px, car.group.position.z - pz);
      if (d < best) best = d;
    }
    return best;
  }

  /** Public query used by the v0.5 onboarding hints. */
  distanceTo(px: number, pz: number): number {
    return this.nearestDistance(px, pz);
  }

  private emitSpray(): void {
    const car = this.cars[this.rng() > 0.5 ? 0 : 1];
    const side = this.rng() > 0.5 ? 1 : -1;
    const local = new THREE.Vector3(side * 0.9, 0.1, (this.rng() - 0.5) * 2.4);
    car.group.updateMatrixWorld(true);
    const world = local.applyMatrix4(car.group.matrixWorld);
    this.spawnParticle(
      world.x,
      world.y + 0.08,
      world.z,
      (this.rng() - 0.5) * 1.5,
      1.0 + this.rng() * 1.8,
      (this.rng() - 0.5) * 1.5,
      0.5 + this.rng() * 0.4,
      9.0,
      0.7 + this.rng() * 0.5,
      'water',
    );
  }

  private emitSmoke(): void {
    const car = this.cars[0];
    car.group.updateMatrixWorld(true);
    const world = new THREE.Vector3(1.35, 2.36, 0).applyMatrix4(car.group.matrixWorld);
    for (let i = 0; i < 18; i++) {
      this.spawnParticle(
        world.x + (this.rng() - 0.5) * 0.5,
        world.y,
        world.z + (this.rng() - 0.5) * 0.5,
        (this.rng() - 0.5) * 1.1,
        1.0 + this.rng() * 1.6,
        (this.rng() - 0.5) * 1.1,
        1.4 + this.rng() * 1.0,
        -1.2,
        1.8 + this.rng() * 0.9,
        'smoke',
      );
    }
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    gravity: number,
    life: number,
    kind: 'water' | 'smoke',
  ): void {
    const index = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    const i3 = index * 3;
    this.pointPositions[i3] = x;
    this.pointPositions[i3 + 1] = y;
    this.pointPositions[i3 + 2] = z;
    this.pointSizes[index] = size;
    this.pointAlphas[index] = kind === 'smoke' ? 0.5 : 0.75;
    const particle = this.particles[index];
    particle.life = life;
    particle.maxLife = life;
    particle.vx = vx;
    particle.vy = kind === 'smoke' ? vy * 0.8 : vy;
    particle.vz = vz;
    particle.gravity = gravity;
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (p.life <= 0) {
        this.pointAlphas[i] = 0;
        continue;
      }
      p.life -= dt;
      const i3 = i * 3;
      p.vy -= p.gravity * dt;
      this.pointPositions[i3] += p.vx * dt;
      this.pointPositions[i3 + 1] += p.vy * dt;
      this.pointPositions[i3 + 2] += p.vz * dt;
      const t = Math.max(0, p.life / p.maxLife);
      this.pointAlphas[i] = t * (p.gravity < 0 ? 0.55 : 0.8);
      this.pointSizes[i] += dt * (p.gravity < 0 ? 1.2 : 0.2);
    }
    (this.pointGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.pointGeo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (this.pointGeo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Live car anchors for the v0.4 sun-shadow and map layers. */
  getShadowPoses(): { x: number; z: number; heading: number }[] {
    return this.cars.map((car) => ({
      x: car.group.position.x,
      z: car.group.position.z,
      heading: car.group.rotation.y,
    }));
  }

  getDebugSnapshot(): Record<string, unknown> {
    return {
      t: Number(this.t.toFixed(3)),
      direction: this.direction,
      dwell: Number(this.dwell.toFixed(2)),
      cars: this.cars.map((car) => ({
        x: Number(car.group.position.x.toFixed(1)),
        z: Number(car.group.position.z.toFixed(1)),
      })),
    };
  }
}
