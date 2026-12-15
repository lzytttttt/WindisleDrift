import * as THREE from 'three';
import { RAILWAY_POINTS } from '../config/v02Config';
import type { AtmosphereState } from '../core/Atmosphere';
import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import { createRng } from '../core/utils';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import { roundedBoxGeometry } from '../utils/modelCraft';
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
    const L = CAR_LENGTH;
    const half = L / 2;

    // ---- Bogies: dark frames, axles, eight visible wheels and leaf springs.
    builder.add(new THREE.BoxGeometry(1.34, 0.22, 3.1), DARK, 0, 0.34, 0);
    for (const bz of [-1.34, 1.34]) {
      builder.add(new THREE.BoxGeometry(1.52, 0.16, 0.18), 0x2e2b28, 0, 0.27, bz - 0.26);
      builder.add(new THREE.BoxGeometry(1.52, 0.16, 0.18), 0x2e2b28, 0, 0.27, bz + 0.26);
      for (const side of [-1, 1]) {
        builder.add(new THREE.CylinderGeometry(0.255, 0.255, 0.17, 14), 0x282623, side * 0.84, 0.245, bz, 0, 0, Math.PI / 2);
        builder.add(new THREE.CylinderGeometry(0.1, 0.1, 0.2, 10), BRASS, side * 0.86, 0.245, bz, 0, 0, Math.PI / 2);
        // leaf spring stack
        builder.add(new THREE.BoxGeometry(0.08, 0.06, 0.78), 0x3f3c37, side * 0.62, 0.44, bz);
        builder.add(new THREE.BoxGeometry(0.07, 0.05, 0.56), 0x56524b, side * 0.62, 0.5, bz);
        builder.add(new THREE.BoxGeometry(0.06, 0.04, 0.34), 0x6a655d, side * 0.62, 0.55, bz);
      }
    }

    // ---- Rounded riveted hull: brick skirt, brass belt, cream saloon, navy trim.
    builder.add(roundedBoxGeometry(1.86, 0.34, L, 0.12, 2), BRICK, 0, 0.66, 0);
    builder.add(roundedBoxGeometry(1.9, 0.12, L + 0.03, 0.05, 2), 0xa9483b, 0, 0.49, 0);
    builder.add(roundedBoxGeometry(1.93, 0.1, L + 0.06, 0.045, 2), BRASS, 0, 0.835, 0);
    builder.add(roundedBoxGeometry(1.82, 0.76, L - 0.06, 0.17, 2), CREAM, 0, 1.26, 0);
    builder.add(roundedBoxGeometry(1.86, 0.13, L - 0.04, 0.05, 2), BLUE, 0, 1.01, 0);
    builder.add(roundedBoxGeometry(1.86, 0.08, L - 0.08, 0.035, 2), 0xe6d8be, 0, 1.67, 0);
    // vertical saloon pillars between windows
    for (const side of [-1, 1]) {
      for (const z of [-1.94, -1.2, -0.46, 0.46, 1.2, 1.94]) {
        builder.add(roundedBoxGeometry(0.07, 0.64, 0.075, 0.025, 1), CREAM_DARK, side * 0.9, 1.34, z);
      }
      // brass handrail along the open platform ends
      builder.add(new THREE.CylinderGeometry(0.025, 0.025, 0.82, 6), BRASS, side * 0.93, 1.2, -half + 0.06);
      builder.add(new THREE.CylinderGeometry(0.025, 0.025, 0.82, 6), BRASS, side * 0.93, 1.2, half - 0.06);
    }

    // ---- Arched cream roof with navy edge gutter and riveted canvas ribs.
    const roof = new THREE.CylinderGeometry(0.93, 0.93, L - 0.26, 18, 1, false);
    roof.rotateX(Math.PI / 2);
    builder.add(roof, CREAM_DARK, 0, 1.69, 0, 0, 0, 0, 1, 0.4, 1);
    for (const side of [-1, 1]) {
      builder.add(new THREE.BoxGeometry(0.08, 0.07, L - 0.2), 0x315f7c, side * 0.88, 1.75, 0);
    }
    for (const z of [-1.55, -0.78, 0, 0.78, 1.55]) {
      const rib = new THREE.TorusGeometry(0.935, 0.035, 5, 12, Math.PI);
      builder.add(rib, 0xd8c8ab, 0, 1.69, z, 0, Math.PI / 2, 0, 1, 0.42, 1);
    }
    // clerestory roof lantern and brass end caps
    builder.add(roundedBoxGeometry(0.66, 0.14, 2.05, 0.06, 2), CREAM, 0, 2.09, -0.1);
    builder.add(roundedBoxGeometry(0.72, 0.05, 2.14, 0.02, 1), BRASS, 0, 2.02, -0.1);
    for (const z of [-1.18, 0.98]) {
      builder.add(new THREE.SphereGeometry(0.09, 7, 5), BRASS, 0, 2.08, z);
    }
    // clerestory little glowing portholes
    // steam funnel near the forward third, plus twin brass roof horns
    builder.add(new THREE.CylinderGeometry(0.13, 0.18, 0.46, 10), DARK, 0, 2.16, 1.28);
    builder.add(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 10), BRASS, 0, 2.42, 1.28);
    builder.add(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 10), 0x232220, 0, 2.47, 1.28);
    for (const z of [-1.28, -1.06]) {
      builder.add(new THREE.CylinderGeometry(0.055, 0.085, 0.2, 8), BRASS, 0.34, 2.24, z);
    }
    if (index === 0) {
      // trolley pole arching back toward the overhead wire + brass contact shoe
      const polePts = [
        new THREE.Vector3(-0.3, 2.06, 0.2),
        new THREE.Vector3(-0.3, 2.56, -0.15),
        new THREE.Vector3(-0.3, 2.9, -0.82),
      ];
      builder.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(polePts), 10, 0.045, 6, false), BRASS);
      builder.add(new THREE.SphereGeometry(0.1, 8, 6), BRASS, -0.3, 2.06, 0.2);
      builder.add(roundedBoxGeometry(0.16, 0.1, 0.34, 0.03, 1), DARK, -0.3, 2.92, -0.95);
      builder.add(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 6), BRASS, -0.3, 2.96, -0.95, 0, 0, Math.PI / 2);
    }
    // front bell dome
    builder.add(new THREE.SphereGeometry(0.13, 10, 7), BRASS, 0, 2.02, 1.82);
    builder.add(new THREE.CylinderGeometry(0.035, 0.05, 0.14, 6), BRASS, 0, 2.15, 1.82);

    // ---- Front & rear ends: rounded cheeks, brass bumper beam, buffers, cowcatcher.
    for (const end of [-1, 1]) {
      const ez = end * (half - 0.02);
      builder.add(roundedBoxGeometry(1.74, 0.74, 0.16, 0.07, 2), CREAM_DARK, 0, 1.28, ez);
      builder.add(roundedBoxGeometry(1.8, 0.32, 0.18, 0.07, 2), BRICK, 0, 0.68, ez);
      builder.add(roundedBoxGeometry(1.84, 0.12, 0.22, 0.05, 2), BRASS, 0, 0.85, ez);
      // bumper beam and round buffers
      builder.add(roundedBoxGeometry(1.88, 0.13, 0.14, 0.05, 1), DARK, 0, 0.44, end * (half + 0.16));
      for (const bx of [-0.58, 0.58]) {
        builder.add(new THREE.CylinderGeometry(0.11, 0.11, 0.24, 12), DARK, bx, 0.44, end * (half + 0.28), Math.PI / 2, 0, 0);
        builder.add(new THREE.CylinderGeometry(0.145, 0.145, 0.055, 12), BRASS, bx, 0.44, end * (half + 0.4), Math.PI / 2, 0, 0);
      }
      // slanted cowcatcher slats
      builder.add(new THREE.BoxGeometry(1.46, 0.07, 0.54), DARK, 0, 0.26, end * (half + 0.16), -end * 0.42, 0, 0);
      for (let k = -2; k <= 2; k++) {
        builder.add(new THREE.BoxGeometry(0.07, 0.09, 0.62), BRASS, k * 0.27, 0.3, end * (half + 0.18), -end * 0.42, 0, 0);
      }
      // boarding steps below the saloon doors
      builder.add(new THREE.BoxGeometry(0.44, 0.07, 0.5), DARK, 0, 0.26, end * (half + 0.03));
    }

    // ---- Side saloon doors with brass handles & lower kick plates.
    for (const side of [-1, 1]) {
      builder.add(roundedBoxGeometry(0.055, 0.6, 0.56, 0.02, 1), CREAM_DARK, side * 0.915, 1.35, 0);
      builder.add(roundedBoxGeometry(0.06, 0.16, 0.54, 0.02, 1), BLUE, side * 0.925, 1.04, 0);
      builder.add(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 6), BRASS, side * 0.95, 1.32, 0.18);
    }

    const bodyMesh = builder.build(this.bodyMat);
    const group = new THREE.Group();
    group.name = `SeaTramCar${index}`;
    if (bodyMesh) {
      bodyMesh.frustumCulled = false;
      group.add(bodyMesh);
    }

    // ---- Emissive layer: ten saloon windows, clerestory lights, door windows,
    // round headlamp lenses, destination board and two tail lamps.
    const windowBuilder = new ColoredMeshBuilder();
    for (const side of [-1, 1]) {
      for (const wz of [-1.57, -0.84, 0.84, 1.57]) {
        windowBuilder.add(roundedBoxGeometry(0.055, 0.46, 0.58, 0.035, 2), WARM, side * 0.905, 1.36, wz);
        // little cream sash bar across each window
        windowBuilder.add(new THREE.BoxGeometry(0.02, 0.035, 0.56), 0xf7e4b8, side * 0.94, 1.36, wz);
      }
      // door window
      windowBuilder.add(roundedBoxGeometry(0.045, 0.34, 0.34, 0.03, 2), 0xffe6ac, side * 0.94, 1.47, 0);
      // clerestory glazing strip
      for (const lz of [-0.92, -0.52, -0.12, 0.28, 0.68]) {
        windowBuilder.add(new THREE.BoxGeometry(0.04, 0.09, 0.26), 0xffe5a8, side * 0.335, 2.09, lz);
      }
    }
    for (const end of [-1, 1]) {
      // round headlamp / tail-lamp lenses in brass buckets
      windowBuilder.add(new THREE.CylinderGeometry(0.13, 0.13, 0.07, 14), end > 0 ? 0xfff3ca : 0xff7a5e, 0, 1.42, end * (half + 0.04), Math.PI / 2, 0, 0);
      // illuminated destination board
      windowBuilder.add(roundedBoxGeometry(0.62, 0.19, 0.035, 0.03, 1), 0xffe6b0, 0, 1.87, end * (half + 0.03));
      // two small marker lamps beside the board
      for (const mx of [-0.44, 0.44]) {
        windowBuilder.add(new THREE.SphereGeometry(0.055, 8, 6), 0xffe2a0, mx, 1.87, end * (half + 0.05));
      }
    }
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
