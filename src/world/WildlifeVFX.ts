import * as THREE from 'three';
import { clamp, createRng } from '../core/utils';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import type { TerrainSampler } from './TerrainSampler';
import type { WaterSampler } from './WaterSampler';
import type { VehicleVFX } from '../vehicle/VehicleVFX';

interface ButterflyData {
  cx: number;
  cz: number;
  y: number;
  phase: number;
  radiusX: number;
  radiusZ: number;
  scale: number;
}

interface DolphinState {
  active: boolean;
  delay: number;
  duration: number;
  startX: number;
  startZ: number;
  startY: number;
  dirX: number;
  dirZ: number;
  sideOffset: number;
  splashStart: boolean;
  splashEnd: boolean;
}

/**
 * v0.2 living world details: 45 instanced wing-flapping butterflies over the
 * flower sea and a pair of dolphins that leap through the southern strait
 * every 18–28 seconds.
 */
export class WildlifeVFX {
  readonly group = new THREE.Group();
  private water: WaterSampler;
  private vfx: VehicleVFX;
  private rng = createRng(8801);
  private butterflyMesh: THREE.InstancedMesh;
  private butterflyData: ButterflyData[] = [];
  private butterflyUniforms = { uTime: { value: 0 } };
  private dolphinMeshes: THREE.Mesh[] = [];
  private dolphins: DolphinState[] = [];
  private jumpTimer = 8;
  private dolphinTimer = 0;
  private sequenceActive = false;
  private matrix = new THREE.Matrix4();
  private pos = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private scale = new THREE.Vector3(1, 1, 1);
  private euler = new THREE.Euler();
  private splashColor = new THREE.Color(0xdaf7ff);

  constructor(scene: THREE.Scene, terrain: TerrainSampler, water: WaterSampler, vfx: VehicleVFX) {
    this.water = water;
    this.vfx = vfx;

    const wingGeo = this.buildButterflyGeometry();
    const wingPhases = new Float32Array(45);
    const wingColors = new Float32Array(45 * 3);
    const palette = [0xfff0a8, 0x9fd8ff, 0xfffdf4, 0xffc4d8, 0xffd98a];
    for (let i = 0; i < 45; i++) {
      wingPhases[i] = this.rng() * Math.PI * 2;
      const c = new THREE.Color(palette[Math.floor(this.rng() * palette.length)]);
      wingColors[i * 3] = c.r;
      wingColors[i * 3 + 1] = c.g;
      wingColors[i * 3 + 2] = c.b;
    }
    wingGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(wingPhases, 1));
    wingGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(wingColors, 3));
    const wingMat = new THREE.ShaderMaterial({
      uniforms: this.butterflyUniforms,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        varying vec3 vColor;
        void main() {
          vec3 p = position;
          float side = p.x < -0.001 ? -1.0 : (p.x > 0.001 ? 1.0 : 0.0);
          float theta = sin(uTime * 14.0 + aPhase) * 1.12 * side;
          float c = cos(theta);
          float s = sin(theta);
          p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
          vColor = aColor;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vColor;
        void main() {
          gl_FragColor = vec4(vColor, 0.94);
        }
      `,
    });
    this.butterflyMesh = new THREE.InstancedMesh(wingGeo, wingMat, 45);
    this.butterflyMesh.frustumCulled = false;
    this.butterflyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 45; i++) {
      const cx = 74 + this.rng() * 44;
      const cz = -22 + this.rng() * 36;
      const ground = terrain.getHeight(cx, cz);
      this.butterflyData.push({
        cx,
        cz,
        y: Math.max(ground, 0.8) + 1.5 + this.rng() * 2.4,
        phase: this.rng() * Math.PI * 2,
        radiusX: 3 + this.rng() * 6,
        radiusZ: 2.5 + this.rng() * 5.5,
        scale: 0.65 + this.rng() * 0.7,
      });
    }
    this.group.add(this.butterflyMesh);

    this.buildDolphins();
    scene.add(this.group);
  }

  private buildButterflyGeometry(): THREE.BufferGeometry {
    const vertices = new Float32Array([
      // left upper wing
      0, 0, 0.05, -0.34, 0.02, 0.12, -0.2, 0.02, -0.06,
      0, 0, 0.05, -0.2, 0.02, -0.06, 0, 0, -0.06,
      // right upper wing
      0, 0, 0.05, 0.2, 0.02, -0.06, 0.34, 0.02, 0.12,
      0, 0, 0.05, 0, 0, -0.06, 0.2, 0.02, -0.06,
      // slim body
      0.035, 0.02, 0.1, -0.035, 0.02, 0.1, 0.035, 0.02, -0.14,
      0.035, 0.02, -0.14, -0.035, 0.02, 0.1, -0.035, 0.02, -0.14,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.computeVertexNormals();
    return geo;
  }

  private buildDolphins(): void {
    const builder = new ColoredMeshBuilder();
    builder.add(new THREE.SphereGeometry(0.5, 10, 7), 0x37556f, 0, 0, 0, 0, 0, 0, 0.72, 0.62, 1.85);
    builder.add(new THREE.SphereGeometry(0.28, 8, 6), 0xe9f4f8, 0, -0.14, 0.1, 0, 0, 0, 0.75, 0.45, 1.5);
    builder.add(new THREE.ConeGeometry(0.13, 0.48, 5), 0x2f4c64, 0, 0.42, 0.05, 0.15, 0, 0);
    builder.add(new THREE.ConeGeometry(0.34, 0.36, 4), 0x2f4c64, 0, 0, -0.92, Math.PI / 2, 0, 0, 1, 1, 0.35);
    builder.add(new THREE.ConeGeometry(0.12, 0.3, 5), 0x2f4c64, 0, -0.05, 1.05, Math.PI / 2, 0, 0);
    builder.add(new THREE.ConeGeometry(0.09, 0.25, 4), 0x2f4c64, 0.32, 0.02, 0.3, 0, 0, 1.1);
    builder.add(new THREE.ConeGeometry(0.09, 0.25, 4), 0x2f4c64, -0.32, 0.02, 0.3, 0, 0, -1.1);
    // small smiling eye dots
    builder.add(new THREE.SphereGeometry(0.035, 5, 4), 0x1b2a33, 0.2, 0.13, 0.63);
    builder.add(new THREE.SphereGeometry(0.035, 5, 4), 0x1b2a33, -0.2, 0.13, 0.63);
    const geo = builder.buildGeometry();
    if (!geo) return;
    const mat = makeToonVertexMaterial(makeToonGradient());
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.dolphinMeshes.push(mesh);
      this.dolphins.push({
        active: false,
        delay: i * 0.35,
        duration: 1.75,
        startX: 0,
        startZ: 0,
        startY: 0,
        dirX: 0,
        dirZ: 1,
        sideOffset: i === 0 ? -2.2 : 2.2,
        splashStart: false,
        splashEnd: false,
      });
    }
  }

  private startDolphinJump(): void {
    const x = 18 + this.rng() * 44;
    const z = 98 + this.rng() * 58;
    const ang = -0.9 + this.rng() * 1.8;
    const dirX = Math.sin(ang);
    const dirZ = Math.cos(ang);
    const startY = this.water.getSurface(x, z, 0) + 0.1;
    for (const d of this.dolphins) {
      d.active = true;
      d.startX = x;
      d.startZ = z;
      d.startY = startY;
      d.dirX = dirX;
      d.dirZ = dirZ;
      d.splashStart = false;
      d.splashEnd = false;
    }
    this.dolphinTimer = 0;
    this.sequenceActive = true;
  }

  update(dt: number, time: number, vehicleX: number, vehicleZ: number): void {
    this.butterflyUniforms.uTime.value = time;

    for (let i = 0; i < this.butterflyData.length; i++) {
      const b = this.butterflyData[i];
      const a = time * 0.32 + b.phase;
      const x = b.cx + Math.sin(a) * b.radiusX;
      const z = b.cz + Math.sin(a * 2 + 0.7) * b.radiusZ;
      const y = b.y + Math.sin(a * 2.6 + b.phase) * 0.55;
      const dx = Math.cos(a) * b.radiusX * 0.32;
      const dz = Math.cos(a * 2 + 0.7) * b.radiusZ * 0.64;
      this.euler.set(0, Math.atan2(dx, dz), Math.sin(a * 3) * 0.16);
      this.quat.setFromEuler(this.euler);
      this.pos.set(x, y, z);
      const near = Math.hypot(x - vehicleX, z - vehicleZ) < 5 ? 1.2 : 1;
      this.scale.setScalar(b.scale * near);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.butterflyMesh.setMatrixAt(i, this.matrix);
    }
    this.butterflyMesh.instanceMatrix.needsUpdate = true;

    this.jumpTimer -= dt;
    if (this.jumpTimer <= 0 && !this.sequenceActive) {
      this.jumpTimer = 18 + this.rng() * 10;
      this.startDolphinJump();
    }

    if (!this.sequenceActive) return;
    this.dolphinTimer += dt;
    let anyActive = false;
    for (let i = 0; i < this.dolphins.length; i++) {
      const d = this.dolphins[i];
      const mesh = this.dolphinMeshes[i];
      if (!d.active) continue;
      const elapsed = this.dolphinTimer - d.delay;
      if (elapsed < 0) {
        mesh.visible = false;
        anyActive = true;
        continue;
      }
      const t = clamp(elapsed / d.duration, 0, 1);
      if (t >= 1) {
        d.active = false;
        mesh.visible = false;
        continue;
      }
      anyActive = true;
      const travel = 13;
      const sideX = -d.dirZ;
      const sideZ = d.dirX;
      const x = d.startX + d.dirX * travel * t + sideX * d.sideOffset;
      const z = d.startZ + d.dirZ * travel * t + sideZ * d.sideOffset;
      const y = d.startY + Math.sin(t * Math.PI) * 3.5;
      const pitch = -Math.cos(t * Math.PI) * 0.85;
      this.euler.set(pitch, Math.atan2(d.dirX, d.dirZ), 0, 'YXZ');
      this.quat.setFromEuler(this.euler);
      mesh.position.set(x, y, z);
      mesh.quaternion.copy(this.quat);
      mesh.scale.setScalar(1);
      mesh.visible = true;
      if (!d.splashStart) {
        d.splashStart = true;
        this.vfx.splashRing(
          d.startX + sideX * d.sideOffset,
          d.startY + 0.04,
          d.startZ + sideZ * d.sideOffset,
          0xffffff,
          1.2,
          0.9,
        );
      }
      if (!d.splashEnd && t > 0.94) {
        d.splashEnd = true;
        this.vfx.splashRing(x, d.startY + 0.04, z, 0xffffff, 1.4, 1.1);
        this.vfx.burst(x, d.startY + 0.2, z, 0.5, this.splashColor);
      }
    }
    if (!anyActive) {
      this.sequenceActive = false;
      this.jumpTimer = 18 + this.rng() * 10;
    }
  }
}
