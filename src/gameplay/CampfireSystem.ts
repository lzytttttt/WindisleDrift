import * as THREE from 'three';
import type { VehicleState } from '../core/types';
import {
  ColoredMeshBuilder,
  makeToonGradient,
  makeToonVertexMaterial,
} from '../utils/ColoredMeshBuilder';
import type { TerrainSampler } from '../world/TerrainSampler';

const PARTICLE_VERT = /* glsl */ `
attribute float aAlpha;
attribute float aSize;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (240.0 / max(-mv.z, 1.0));
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha;
}
`;

const PARTICLE_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.04, d) * vAlpha;
  gl_FragColor = vec4(uColor, a);
}
`;

interface Spark {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  phase: number;
}

interface PointsRig {
  points: THREE.Points;
  positions: Float32Array;
  alphas: Float32Array;
  sizes: Float32Array;
  sparks: Spark[];
  cursor: number;
}

function makePointsRig(count: number, color: number, additive: boolean): PointsRig {
  const positions = new Float32Array(count * 3);
  const alphas = new Float32Array(count);
  const sizes = new Float32Array(count);
  for (let i = 0; i < count; i++) positions[i * 3 + 1] = -100;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    uniforms: { uColor: { value: new THREE.Color(color) } },
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 4;
  const sparks: Spark[] = [];
  for (let i = 0; i < count; i++) {
    sparks.push({ life: 0, maxLife: 1, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, size: 0.5, phase: 0 });
  }
  return { points, positions, alphas, sizes, sparks, cursor: 0 };
}

function spawn(
  rig: PointsRig,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  size: number,
  life: number,
  phase = 0,
): void {
  const index = rig.cursor;
  rig.cursor = (rig.cursor + 1) % rig.sparks.length;
  const sp = rig.sparks[index];
  sp.life = life;
  sp.maxLife = life;
  sp.x = x;
  sp.y = y;
  sp.z = z;
  sp.vx = vx;
  sp.vy = vy;
  sp.vz = vz;
  sp.size = size;
  sp.phase = phase;
}

function stepRig(rig: PointsRig, dt: number, gravity: number, rise: number, drag = 0): void {
  const i3 = rig.positions;
  for (let i = 0; i < rig.sparks.length; i++) {
    const sp = rig.sparks[i];
    const p3 = i * 3;
    if (sp.life <= 0) {
      rig.alphas[i] = 0;
      continue;
    }
    sp.life -= dt;
    sp.vy += rise * dt - gravity * dt;
    if (drag > 0) {
      sp.vx *= Math.exp(-drag * dt);
      sp.vz *= Math.exp(-drag * dt);
    }
    sp.x += sp.vx * dt;
    sp.y += sp.vy * dt;
    sp.z += sp.vz * dt;
    const t = Math.max(0, sp.life / sp.maxLife);
    i3[p3] = sp.x;
    i3[p3 + 1] = sp.y;
    i3[p3 + 2] = sp.z;
    rig.alphas[i] = t * t;
    rig.sizes[i] = sp.size * (0.7 + (1 - t) * 0.8);
  }
  (rig.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  (rig.points.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
  (rig.points.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
}

/**
 * B-key camp: striped side awning, warm stone-ring fire, a little stool and a
 * steaming enamel kettle. All geometry is procedural and merged, the campfire
 * light fades in, and fireflies / embers keep the vignette alive while parked.
 */
export class CampfireSystem {
  readonly group = new THREE.Group();
  readonly fireLocal = new THREE.Vector3(4.15, 0.35, 0.45);
  private terrain: TerrainSampler;
  private campRoot = new THREE.Group();
  private awning = new THREE.Group();
  private flames: THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>[] = [];
  private light: THREE.PointLight;
  private embers: PointsRig;
  private steam: PointsRig;
  private fireflies: PointsRig;
  private firefliesBase: { angle: number; radius: number; height: number; speed: number; phase: number }[] = [];
  private active = false;
  private time = 0;
  private emberTimer = 0;
  private steamTimer = 0;
  private centerWorld = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  constructor(scene: THREE.Scene, terrain: TerrainSampler) {
    this.terrain = terrain;
    this.group.name = 'CampfireSystem';
    this.group.visible = false;
    this.group.add(this.campRoot);

    this.buildCamp();
    this.buildAwning();
    this.buildFlames();

    this.light = new THREE.PointLight(0xffa55c, 0, 18, 2);
    this.light.position.set(this.fireLocal.x, 1.0, this.fireLocal.z);
    this.campRoot.add(this.light);

    this.embers = makePointsRig(54, 0xffa04a, true);
    this.steam = makePointsRig(18, 0xf6f4ec, false);
    this.fireflies = makePointsRig(18, 0xffe9a0, true);
    this.campRoot.add(this.embers.points, this.steam.points, this.fireflies.points);

    for (let i = 0; i < this.fireflies.sparks.length; i++) {
      this.firefliesBase.push({
        angle: (i / this.fireflies.sparks.length) * Math.PI * 2,
        radius: 2.0 + Math.random() * 2.8,
        height: 0.4 + Math.random() * 1.8,
        speed: 0.25 + Math.random() * 0.5,
        phase: Math.random() * Math.PI * 2,
      });
    }

    scene.add(this.group);
  }

  private buildCamp(): void {
    const builder = new ColoredMeshBuilder();
    // ring of warm stones
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      builder.add(
        new THREE.DodecahedronGeometry(0.26 + (i % 3) * 0.035, 0),
        i % 2 === 0 ? 0x9a9b94 : 0x7d807a,
        this.fireLocal.x + Math.cos(a) * 0.86,
        0.2,
        this.fireLocal.z + Math.sin(a) * 0.86,
        i * 0.6,
        i * 0.3,
      );
    }
    // crossed logs
    builder.add(new THREE.CylinderGeometry(0.13, 0.16, 1.35, 7), 0x7c5238, this.fireLocal.x, 0.34, this.fireLocal.z, Math.PI / 2, 0.5, 0.18);
    builder.add(new THREE.CylinderGeometry(0.12, 0.15, 1.28, 7), 0x6f4932, this.fireLocal.x, 0.43, this.fireLocal.z, Math.PI / 2, -0.7, -0.14);
    builder.add(new THREE.CylinderGeometry(0.1, 0.12, 1.0, 6), 0x8a5c3d, this.fireLocal.x, 0.52, this.fireLocal.z, 0.2, 1.2, Math.PI / 2);
    // little fold-out stool
    const sx = 4.05;
    const sz = -1.45;
    builder.add(new THREE.BoxGeometry(0.7, 0.1, 0.48), 0xb98957, sx, 0.72, sz);
    for (const dx of [-0.26, 0.26]) {
      for (const dz of [-0.17, 0.17]) {
        builder.add(new THREE.CylinderGeometry(0.035, 0.045, 0.7, 5), 0x7a5435, sx + dx, 0.36, sz + dz, 0, 0, dx > 0 ? -0.06 : 0.06);
      }
    }
    // enamel kettle on a small tripod over the fire
    const kx = this.fireLocal.x - 0.05;
    const kz = this.fireLocal.z + 0.05;
    builder.add(new THREE.CylinderGeometry(0.24, 0.28, 0.34, 10), 0xdfe9e3, kx, 1.02, kz);
    builder.add(new THREE.CylinderGeometry(0.1, 0.12, 0.08, 8), 0xc9d8d2, kx, 1.22, kz);
    builder.add(new THREE.TorusGeometry(0.17, 0.025, 5, 10, Math.PI), 0x5f6f6a, kx, 1.18, kz, 0, 0, 0);
    builder.add(new THREE.CylinderGeometry(0.035, 0.055, 0.34, 6), 0xdfe9e3, kx + 0.3, 1.06, kz, 0, 0, -0.85);
    builder.add(new THREE.SphereGeometry(0.06, 6, 5), 0xdfe9e3, kx + 0.46, 1.17, kz);
    for (const a of [0, 2.1, 4.2]) {
      builder.add(
        new THREE.CylinderGeometry(0.025, 0.03, 1.05, 5),
        0x5d4b39,
        kx + Math.cos(a) * 0.4,
        0.52,
        kz + Math.sin(a) * 0.4,
        Math.sin(a) * 0.32,
        0,
        -Math.cos(a) * 0.32,
      );
    }
    // small firewood stack and a lantern
    for (let i = 0; i < 4; i++) {
      builder.add(
        new THREE.CylinderGeometry(0.09, 0.1, 0.85, 6),
        0x8a6240,
        2.55 + (i % 2) * 0.0,
        0.14 + Math.floor(i / 2) * 0.16,
        -1.8 + (i % 2) * 0.2,
        0,
        0.25,
        Math.PI / 2,
      );
    }
    builder.add(new THREE.CylinderGeometry(0.09, 0.11, 0.42, 7), 0xd9a74a, 3.2, 0.38, -0.5);
    builder.add(new THREE.CylinderGeometry(0.07, 0.07, 0.32, 7), 0xffe3a0, 3.2, 0.75, -0.5);
    builder.add(new THREE.ConeGeometry(0.11, 0.13, 7), 0x7a5a3a, 3.2, 0.95, -0.5);

    const mesh = builder.build(makeToonVertexMaterial(makeToonGradient()));
    if (mesh) {
      mesh.frustumCulled = false;
      this.campRoot.add(mesh);
    }
  }

  private buildAwning(): void {
    const segmentsX = 4;
    const segmentsZ = 5;
    const x0 = 1.15;
    const x1 = 3.5;
    const z0 = -1.75;
    const z1 = 1.15;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const cream = new THREE.Color(0xfff3d9);
    const red = new THREE.Color(0xd9534f);
    for (let i = 0; i <= segmentsX; i++) {
      const tx = i / segmentsX;
      const x = x0 + (x1 - x0) * tx;
      for (let j = 0; j <= segmentsZ; j++) {
        const tz = j / segmentsZ;
        const z = z0 + (z1 - z0) * tz;
        const y = 2.28 - tx * 0.52 + Math.sin(tz * Math.PI) * 0.1;
        positions.push(x, y, z);
        const stripe = Math.floor(((z - z0) / (z1 - z0)) * 7) % 2 === 0;
        const c = stripe ? red : cream;
        colors.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < segmentsX; i++) {
      for (let j = 0; j < segmentsZ; j++) {
        const a = i * (segmentsZ + 1) + j;
        const b = a + segmentsZ + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshToonMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      gradientMap: makeToonGradient(),
    });
    const cloth = new THREE.Mesh(geo, mat);
    cloth.castShadow = false;
    this.awning.add(cloth);

    const builder = new ColoredMeshBuilder();
    for (const z of [z0 + 0.08, z1 - 0.08]) {
      builder.add(new THREE.CylinderGeometry(0.045, 0.055, 2.15, 6), 0xd9a74a, x1 - 0.02, 1.08, z);
      builder.add(new THREE.CylinderGeometry(0.02, 0.02, 0.95, 5), 0xfff3d9, x1 - 0.02, 2.06, z, 0, 0, 1.42);
    }
    builder.add(new THREE.CylinderGeometry(0.028, 0.028, 1.25, 5), 0xfff3d9, 2.3, 2.04, z0 + 0.08, 0, 0, Math.PI / 2);
    builder.add(new THREE.CylinderGeometry(0.028, 0.028, 1.25, 5), 0xfff3d9, 2.3, 2.04, z1 - 0.08, 0, 0, Math.PI / 2);
    const poles = builder.build(makeToonVertexMaterial(makeToonGradient()));
    if (poles) {
      poles.frustumCulled = false;
      this.awning.add(poles);
    }
    this.campRoot.add(this.awning);
  }

  private buildFlames(): void {
    const defs: { color: number; radius: number; height: number; y: number; opacity: number }[] = [
      { color: 0xff5a1e, radius: 0.42, height: 1.0, y: 0.55, opacity: 0.55 },
      { color: 0xff8a2f, radius: 0.3, height: 0.82, y: 0.5, opacity: 0.5 },
      { color: 0xffc867, radius: 0.16, height: 0.5, y: 0.45, opacity: 0.35 },
    ];
    for (const def of defs) {
      const mat = new THREE.MeshBasicMaterial({
        color: def.color,
        transparent: true,
        opacity: def.opacity * 0.86,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const flame = new THREE.Mesh(new THREE.ConeGeometry(def.radius, def.height, 7), mat);
      flame.position.set(this.fireLocal.x, def.y, this.fireLocal.z);
      flame.frustumCulled = false;
      this.campRoot.add(flame);
      this.flames.push(flame);
    }
  }

  get isActive(): boolean {
    return this.active;
  }

  get center(): THREE.Vector3 {
    return this.centerWorld;
  }

  canOpen(state: VehicleState): { ok: boolean; reason: string } {
    if (state.mode !== 'LAND') return { ok: false, reason: '需要先把海鸥号稳稳停在陆地上' };
    if (state.currentRegion === 'SKY_ISLAND') {
      return { ok: false, reason: '浮石上的风太轻，篝火会飘起来 · 回到大陆再露营吧' };
    }
    if (Math.abs(state.speed) > 1.2) return { ok: false, reason: '先让车轮慢慢停下来，再展开营地' };
    const slope = this.terrain.getSlopeDegrees(state.position.x, state.position.z);
    if (slope > 10) return { ok: false, reason: '这片坡地有点斜，找一块更平坦的草地吧' };
    return { ok: true, reason: '' };
  }

  open(state: VehicleState): void {
    const ground = this.terrain.getHeight(state.position.x, state.position.z);
    this.campRoot.position.set(state.position.x, ground, state.position.z);
    this.campRoot.rotation.y = state.heading;
    this.campRoot.updateMatrixWorld(true);
    this.active = true;
    this.group.visible = true;
    this.awning.visible = true;
    this.light.intensity = 14;
    this.time = 0;
    this.tmp.set(this.fireLocal.x, 0.5, this.fireLocal.z).applyMatrix4(this.campRoot.matrixWorld);
    this.centerWorld.copy(this.tmp);
    for (let i = 0; i < 16; i++) {
      spawn(
        this.fireflies,
        this.centerWorld.x + (Math.random() - 0.5) * 4,
        this.centerWorld.y + 0.6 + Math.random() * 1.8,
        this.centerWorld.z + (Math.random() - 0.5) * 4,
        0,
        0,
        0,
        0.075,
        1,
        Math.random() * 6.28,
      );
    }
  }

  close(): void {
    this.active = false;
    this.group.visible = false;
    this.light.intensity = 0;
    for (const flame of this.flames) flame.visible = false;
    for (const rig of [this.embers, this.steam, this.fireflies]) {
      for (let i = 0; i < rig.sparks.length; i++) {
        rig.sparks[i].life = 0;
        rig.alphas[i] = 0;
      }
    }
  }

  update(dt: number, time: number): void {
    if (!this.active) return;
    this.time += dt;
    const flicker = 0.86 + Math.sin(time * 12.3) * 0.07 + Math.sin(time * 27.1 + 1.7) * 0.045;
    this.light.intensity = 15 * flicker;
    this.light.position.set(this.fireLocal.x, 0.9 + Math.sin(time * 9) * 0.06, this.fireLocal.z);

    for (let i = 0; i < this.flames.length; i++) {
      const flame = this.flames[i];
      flame.visible = true;
      const wobble = Math.sin(time * (10 + i * 3) + i) * 0.12;
      flame.scale.set(1 + wobble, 0.9 + Math.sin(time * (8 + i * 2.4) + i * 1.7) * 0.18, 1 + wobble * 0.7);
      flame.rotation.y = time * (1.1 + i * 0.4);
      flame.rotation.z = Math.sin(time * 3.4 + i) * 0.08;
    }

    this.emberTimer -= dt;
    if (this.emberTimer <= 0) {
      this.emberTimer = 0.035;
      const angle = Math.random() * Math.PI * 2;
      spawn(
        this.embers,
        this.centerWorld.x + Math.cos(angle) * 0.25,
        this.centerWorld.y + 0.85,
        this.centerWorld.z + Math.sin(angle) * 0.25,
        (Math.random() - 0.5) * 0.7,
        0.8 + Math.random() * 1.4,
        (Math.random() - 0.5) * 0.7,
        0.1 + Math.random() * 0.09,
        1.2 + Math.random() * 1.2,
      );
    }
    this.steamTimer -= dt;
    if (this.steamTimer <= 0) {
      this.steamTimer = 0.28;
      const kx = this.centerWorld.x + 0.35;
      const kz = this.centerWorld.z - 0.15;
      spawn(this.steam, kx, this.centerWorld.y + 1.0, kz, 0.06, 0.32, 0.02, 0.16, 2.2 + Math.random(), 0.5);
    }

    stepRig(this.embers, dt, 0.38, 0.0, 0.6);
    stepRig(this.steam, dt, -0.12, 0.1, 1.2);

    for (let i = 0; i < this.fireflies.sparks.length; i++) {
      const base = this.firefliesBase[i];
      const sp = this.fireflies.sparks[i];
      if (sp.life <= 0) {
        sp.life = 1;
        sp.maxLife = 1;
      }
      const angle = base.angle + time * base.speed;
      const r = base.radius + Math.sin(time * 0.9 + base.phase) * 0.7;
      sp.x = this.centerWorld.x + Math.cos(angle) * r;
      sp.z = this.centerWorld.z + Math.sin(angle) * r;
      sp.y = this.centerWorld.y + base.height + Math.sin(time * 1.7 + base.phase) * 0.45;
      sp.life = 1;
      const blink = 0.35 + 0.65 * Math.abs(Math.sin(time * 1.6 + base.phase));
      this.fireflies.positions[i * 3] = sp.x;
      this.fireflies.positions[i * 3 + 1] = sp.y;
      this.fireflies.positions[i * 3 + 2] = sp.z;
      this.fireflies.alphas[i] = blink;
      this.fireflies.sizes[i] = 0.075;
    }
    (this.fireflies.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.fireflies.points.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (this.fireflies.points.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;

    this.tmp.set(this.fireLocal.x, 0.5, this.fireLocal.z).applyMatrix4(this.campRoot.matrixWorld);
    this.centerWorld.copy(this.tmp);
    this.awning.rotation.z = Math.sin(time * 1.2) * 0.004;
    this.awning.rotation.x = Math.sin(time * 0.9 + 0.5) * 0.003;
  }
}
