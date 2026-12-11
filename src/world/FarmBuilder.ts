import * as THREE from 'three';
import type { AtmosphereState } from '../core/Atmosphere';
import {
  FARM_LAYOUT,
  FARM_PLOTS,
  FARM_SPRINKLER_ANCHORS,
  GRID_ORIGIN_X,
  GRID_ORIGIN_Z,
} from '../config/v07FarmConfig';
import { clamp, damp } from '../core/utils';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import { disposeObject3D } from '../utils/disposeObject3D';
import { bakeGeometryBottomAO } from '../utils/bakeVertexAO';
import { patchGhibliToonMaterial } from '../shaders/ghibliToonPatch';
import type { LoadedArtTextures } from '../utils/TextureLibrary';
import type { AmphibiousPhysics } from '../vehicle/AmphibiousPhysics';
import type { TerrainSampler } from '../world/TerrainSampler';
import type { FarmSystem } from '../gameplay/FarmSystem';

const WATER_PARTICLE_COUNT = 64;

const waterVertexShader = /* glsl */ `
attribute float aAlpha;
attribute float aSize;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (230.0 / max(-mv.z, 1.0));
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha;
}
`;

const waterFragmentShader = /* glsl */ `
precision highp float;
uniform vec3 uColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.06, d) * vAlpha;
  gl_FragColor = vec4(uColor, a);
}
`;

interface WaterParticle {
  x: number;
  y: number;
  z: number;
  phase: number;
  speed: number;
}

interface SprinklerRig {
  group: THREE.Group;
  arms: THREE.Group;
  anchor: { x: number; z: number };
  spin: number;
}

interface WaterAnchor {
  x: number;
  z: number;
}

function makeSignTexture(lines: string[], accent: string, sub = ''): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);
  ctx.fillStyle = '#6d4a30';
  ctx.beginPath();
  ctx.roundRect(8, 12, 496, 232, 22);
  ctx.fill();
  ctx.fillStyle = '#f6e6c8';
  ctx.beginPath();
  ctx.roundRect(22, 26, 468, 204, 16);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(34, 38, 444, 180, 12);
  ctx.stroke();
  ctx.fillStyle = '#5b4632';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 62px "Songti SC", "Microsoft YaHei", serif';
  ctx.fillText(lines[0] ?? '', 256, 106);
  if (lines[1]) {
    ctx.fillStyle = '#8d6b4d';
    ctx.font = '500 32px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(lines[1], 256, 176);
  }
  if (sub) {
    ctx.fillStyle = '#b06045';
    ctx.font = '600 25px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(sub, 256, 214);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 晴风小农庄的静态木石微景观 + 可升级实体：
 * 拱门、栅栏、青石水井、出货木箱、休憩标牌、洒水器、稻草人、手工坊与串灯。
 */
export class FarmBuilder {
  readonly group = new THREE.Group();
  readonly focus = new THREE.Vector3();
  private terrain: TerrainSampler;
  private physics: AmphibiousPhysics;
  private gradient = makeToonGradient();
  private woodMat: THREE.MeshToonMaterial;
  private stoneMat: THREE.MeshToonMaterial;
  private vertexMat: THREE.MeshToonMaterial;
  private signMesh!: THREE.Mesh;
  private restSignSwing!: THREE.Group;
  private binLid!: THREE.Group;
  private pathStones: THREE.InstancedMesh | null = null;
  private pathStoneMat: THREE.MeshToonMaterial | null = null;
  private binLidTimer = 0;
  private scarecrowGroup!: THREE.Group;
  private artisanGroup!: THREE.Group;
  private sprinklers: SprinklerRig[] = [];
  private stringLights!: THREE.Points;
  private waterPoints!: THREE.Points;
  private waterPositions!: Float32Array;
  private waterAlphas!: Float32Array;
  private waterSizes!: Float32Array;
  private waterParticles: WaterParticle[] = [];
  private waterAnchors: WaterAnchor[] = [
    { x: FARM_SPRINKLER_ANCHORS[0].x, z: FARM_SPRINKLER_ANCHORS[0].z },
    { x: FARM_SPRINKLER_ANCHORS[1].x, z: FARM_SPRINKLER_ANCHORS[1].z },
  ];
  private waterAnchorCount = 0;
  private lastRevision = -1;
  private plotGroundY: number[] = [];
  private lowDetail = false;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSampler,
    physics: AmphibiousPhysics,
    art: LoadedArtTextures,
    farm: FarmSystem,
  ) {
    this.terrain = terrain;
    this.physics = physics;
    this.group.name = 'WindisleFarm';
    this.focus.set(FARM_LAYOUT.centerX, 0, FARM_LAYOUT.centerZ);
    this.focus.y = terrain.getHeight(FARM_LAYOUT.centerX, FARM_LAYOUT.centerZ);

    this.woodMat = patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        map: art.paintedWood,
        vertexColors: true,
        gradientMap: this.gradient,
      }),
      { rimScale: 0.75 },
    );
    this.stoneMat = patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        map: art.paintedCliff,
        vertexColors: true,
        gradientMap: this.gradient,
      }),
      { rimScale: 0.75 },
    );
    this.vertexMat = patchGhibliToonMaterial(
      makeToonVertexMaterial(this.gradient),
      { rimScale: 0.9 },
    );

    for (const plot of FARM_PLOTS) {
      this.plotGroundY[plot.index] = terrain.getHeight(plot.x, plot.z);
    }

    this.buildStatic();
    this.buildStonePath();
    this.buildUpgrades();
    this.buildWater();
    scene.add(this.group);
    this.sync(farm);
  }

  private buildStatic(): void {
    const minX = GRID_ORIGIN_X - 2.2;
    const maxX = GRID_ORIGIN_X + (FARM_LAYOUT.cols - 1) * FARM_LAYOUT.pitch + 2.2;
    const minZ = GRID_ORIGIN_Z - 2.2;
    const maxZ = GRID_ORIGIN_Z + (FARM_LAYOUT.rows - 1) * FARM_LAYOUT.pitch + 2.2;

    const wood = new ColoredMeshBuilder();
    const stone = new ColoredMeshBuilder();

    // Long painted fence, with a 3.6 m opening at the west gate. Every rail is
    // sampled at both endpoints and pitched to the true terrain slope, so a
    // horizontal beam can never float or dive into the plateau.
    const addRail = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      yOffset: number,
    ): void => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const dy = this.terrain.getHeight(x1, z1) - this.terrain.getHeight(x0, z0);
      const horiz = Math.hypot(dx, dz);
      if (horiz < 0.001) return;
      const len = Math.hypot(horiz, dy);
      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.atan2(dy, horiz);
      const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3((x0 + x1) * 0.5, (this.terrain.getHeight(x0, z0) + this.terrain.getHeight(x1, z1)) * 0.5 + yOffset, (z0 + z1) * 0.5),
        quat,
        new THREE.Vector3(1, 1, 1),
      );
      wood.addMatrix(new THREE.BoxGeometry(0.075, 0.09, len), 0xd8bd9b, matrix);
    };

    const fenceSide = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      gapCenter: number | null,
    ): void => {
      const length = Math.hypot(x1 - x0, z1 - z0);
      const count = Math.max(2, Math.round(length / 2.1));
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const x = x0 + (x1 - x0) * t;
        const z = z0 + (z1 - z0) * t;
        if (gapCenter !== null && Math.abs(z - gapCenter) < 1.9) continue;
        const ground = this.terrain.getHeight(x, z);
        wood.add(
          bakeGeometryBottomAO(new THREE.CylinderGeometry(0.075, 0.09, 1.05, 6), 0.45, 0.18),
          0xe8d4b6,
          x,
          ground + 0.52,
          z,
          0,
          0,
          0,
        );
        wood.add(new THREE.SphereGeometry(0.09, 6, 4), 0xc79c70, x, ground + 1.07, z);
      }
      const spans: [number, number][] = [];
      if (gapCenter === null) {
        spans.push([0, 1]);
      } else {
        spans.push(
          [0, (gapCenter - 1.9 - z0) / (z1 - z0)],
          [(gapCenter + 1.9 - z0) / (z1 - z0), 1],
        );
      }
      for (const [t0, t1] of spans) {
        if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) continue;
        const sx0 = x0 + (x1 - x0) * t0;
        const sz0 = z0 + (z1 - z0) * t0;
        const sx1 = x0 + (x1 - x0) * t1;
        const sz1 = z0 + (z1 - z0) * t1;
        for (const offset of [0.38, 0.78]) {
          addRail(sx0, sz0, sx1, sz1, offset);
        }
      }
    };

    fenceSide(minX, minZ, maxX, minZ, null);
    fenceSide(minX, maxZ, maxX, maxZ, null);
    fenceSide(minX, minZ, minX, maxZ, FARM_LAYOUT.entrance.z);
    fenceSide(maxX, minZ, maxX, maxZ, null);

    // entrance arch
    const entrance = FARM_LAYOUT.entrance;
    const archGround = this.terrain.getHeight(entrance.x, entrance.z);
    for (const side of [-1, 1]) {
      wood.add(
        new THREE.CylinderGeometry(0.13, 0.16, 3.05, 7),
        0xe6cda8,
        entrance.x,
        archGround + 1.52,
        entrance.z + side * 1.7,
      );
      wood.add(
        new THREE.SphereGeometry(0.18, 7, 5),
        0xc99b67,
        entrance.x,
        archGround + 3.06,
        entrance.z + side * 1.7,
      );
    }
    wood.add(
      new THREE.BoxGeometry(0.22, 0.2, 3.9),
      0xd8b98e,
      entrance.x,
      archGround + 3.15,
      entrance.z,
    );
    wood.add(
      new THREE.TorusGeometry(1.55, 0.1, 6, 16, Math.PI),
      0xd8b98e,
      entrance.x,
      archGround + 3.15,
      entrance.z,
      0,
      Math.PI / 2,
      0.12,
    );
    // Hanging "晴风农庄" board on the arch, readable from the approach.
    const archSign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.35, 1.08),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture(['晴风农庄'], '#d9534f', 'F · 照料农庄'),
        transparent: true,
        side: THREE.DoubleSide,
        toneMapped: true,
      }),
    );
    archSign.position.set(entrance.x - 0.14, archGround + 3.72, entrance.z);
    archSign.rotation.y = -Math.PI / 2;
    archSign.frustumCulled = false;
    this.group.add(archSign);

    // stepping stones from the gate into the farm
    for (let i = 0; i < 5; i++) {
      const x = entrance.x + 0.9 + i * 0.95;
      const z = entrance.z + Math.sin(i * 1.7) * 0.15;
      const ground = this.terrain.getHeight(x, z);
      stone.add(new THREE.CylinderGeometry(0.42, 0.46, 0.08, 7), 0xd8d4c8, x, ground + 0.04, z);
    }

    // farm sign / wooden board
    const farmSign = FARM_LAYOUT.farmSign;
    const signGround = this.terrain.getHeight(farmSign.x, farmSign.z);
    wood.add(new THREE.CylinderGeometry(0.07, 0.08, 2.5, 6), 0xd9b98f, farmSign.x, signGround + 1.25, farmSign.z);
    wood.add(new THREE.BoxGeometry(0.15, 0.15, 1.85), 0xd9b98f, farmSign.x, signGround + 2.2, farmSign.z);
    const signTexture = makeSignTexture(['晴风农庄'], '#d9534f', 'F · 照料农庄');
    this.signMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.0, 1.0),
      new THREE.MeshBasicMaterial({ map: signTexture, transparent: true, side: THREE.DoubleSide, toneMapped: true }),
    );
    this.signMesh.position.set(farmSign.x - 0.09, signGround + 1.95, farmSign.z);
    this.signMesh.rotation.y = -Math.PI / 2;
    this.signMesh.frustumCulled = false;

    // Rest sign at the cottage path entrance. The pole, beam and hanging board
    // share one rotated parent; only the board swings on a local X pivot, so it
    // can never cut through the beam.
    const rest = FARM_LAYOUT.restSign;
    const restGround = this.terrain.getHeight(rest.x, rest.z);
    const restGroup = new THREE.Group();
    restGroup.position.set(rest.x, restGround, rest.z);
    restGroup.rotation.y = Math.PI / 2 - 0.45;
    const restWoodMat = patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({ color: 0xd9b98f, gradientMap: this.gradient }),
      { rimScale: 0.75 },
    );
    const restPole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.075, 1.65, 6),
      restWoodMat,
    );
    restPole.position.set(0, 0.82, 0);
    const restBeam = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.1, 0.1), restWoodMat);
    restBeam.position.set(0, 1.42, 0);
    restGroup.add(restPole, restBeam);
    this.restSignSwing = new THREE.Group();
    this.restSignSwing.position.set(0, 1.42, 0);
    for (const side of [-0.38, 0.38]) {
      const cord = new THREE.Mesh(
        new THREE.CylinderGeometry(0.01, 0.01, 0.07, 4),
        restWoodMat,
      );
      cord.position.set(side, -0.035, 0.06);
      this.restSignSwing.add(cord);
    }
    const restBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(1.35, 0.64),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture(['睡到清晨'], '#8a6fa8', '🌙 F · 守火待旦'),
        transparent: true,
        side: THREE.DoubleSide,
        toneMapped: true,
      }),
    );
    restBoard.position.set(0, -0.09, 0.06);
    restBoard.frustumCulled = false;
    restBoard.userData.sharedResource = false;
    this.restSignSwing.add(restBoard);
    restGroup.add(this.restSignSwing);
    restGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.frustumCulled = false;
    });
    this.group.add(restGroup);

    // well: painted stone ring, little shingle roof and a hanging bucket
    const well = FARM_LAYOUT.well;
    const wellGround = this.terrain.getHeight(well.x, well.z);
    stone.add(
      bakeGeometryBottomAO(new THREE.CylinderGeometry(0.82, 0.9, 0.72, 10), 0.55, 0.22),
      0xd6d2c5,
      well.x,
      wellGround + 0.36,
      well.z,
    );
    stone.add(new THREE.TorusGeometry(0.72, 0.14, 5, 12), 0xb9b5a8, well.x, wellGround + 0.72, well.z, Math.PI / 2);
    stone.add(new THREE.CylinderGeometry(0.62, 0.62, 0.02, 12), 0x5e8ea0, well.x, wellGround + 0.55, well.z);
    for (const side of [-1, 1]) {
      wood.add(
        new THREE.CylinderGeometry(0.075, 0.09, 2.2, 6),
        0xd9b98f,
        well.x + side * 0.88,
        wellGround + 1.12,
        well.z,
      );
    }
    wood.add(new THREE.BoxGeometry(2.05, 0.12, 0.12), 0xd2ad82, well.x, wellGround + 2.15, well.z);
    // Ghibli gabled shingle roof: two pitched boards meeting at a capped ridge,
    // 0.53 m above the crossbeam. The old vertical cylinder disc is gone.
    wood.add(
      new THREE.BoxGeometry(1.55, 0.09, 0.88),
      0xb85a4a,
      well.x,
      wellGround + 2.48,
      well.z - 0.36,
      -0.52,
      0,
      0,
    );
    wood.add(
      new THREE.BoxGeometry(1.55, 0.09, 0.88),
      0xb85a4a,
      well.x,
      wellGround + 2.48,
      well.z + 0.36,
      0.52,
      0,
      0,
    );
    wood.add(new THREE.BoxGeometry(1.62, 0.11, 0.16), 0x8f3f34, well.x, wellGround + 2.69, well.z);
    for (const side of [-1, 1]) {
      wood.add(
        new THREE.BoxGeometry(0.09, 0.42, 0.72),
        0xd2ad82,
        well.x + side * 0.66,
        wellGround + 2.33,
        well.z,
      );
    }
    wood.add(new THREE.CylinderGeometry(0.18, 0.22, 0.2, 7), 0xb98957, well.x, wellGround + 1.48, well.z);
    wood.add(new THREE.CylinderGeometry(0.016, 0.016, 0.66, 4), 0x8b6a49, well.x, wellGround + 1.8, well.z);

    // Shipping bin: four feet touch the ground, one dynamic lid only (the old
    // static lid was removed so there is no Z-fighting duplicate).
    const bin = FARM_LAYOUT.shippingBin;
    const binGround = this.terrain.getHeight(bin.x, bin.z);
    for (const dx of [-0.68, 0.68]) {
      for (const dz of [-0.46, 0.46]) {
        wood.add(
          new THREE.BoxGeometry(0.14, 0.12, 0.14),
          0x8b6a49,
          bin.x + dx,
          binGround + 0.06,
          bin.z + dz,
        );
      }
    }
    wood.add(new THREE.BoxGeometry(1.6, 0.95, 1.15), 0xd9b98f, bin.x, binGround + 0.55, bin.z);
    wood.add(new THREE.BoxGeometry(1.2, 0.38, 0.08), 0x8b6a49, bin.x, binGround + 0.55, bin.z + 0.61);
    wood.add(new THREE.SphereGeometry(0.055, 6, 4), 0xffd15c, bin.x, binGround + 0.67, bin.z + 0.63);
    this.binLid = new THREE.Group();
    const lidMaterial = this.woodMat.clone();
    lidMaterial.vertexColors = false;
    lidMaterial.color.setHex(0xe8d4b6);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.11, 1.2), lidMaterial);
    lid.position.set(0, 0.055, 0.56);
    lid.castShadow = false;
    this.binLid.add(lid);
    this.binLid.position.set(bin.x, binGround + 1.03, bin.z - 0.56);
    this.group.add(this.binLid);
    this.group.add(this.signMesh);

    const woodMesh = wood.build(this.woodMat);
    if (woodMesh) {
      woodMesh.receiveShadow = true;
      woodMesh.frustumCulled = false;
      this.group.add(woodMesh);
    }
    const stoneMesh = stone.build(this.stoneMat);
    if (stoneMesh) {
      stoneMesh.receiveShadow = true;
      stoneMesh.frustumCulled = false;
      this.group.add(stoneMesh);
    }

    // small flower boxes beside the gate
    const flowers = new ColoredMeshBuilder();
    for (let i = 0; i < 6; i++) {
      const x = entrance.x + 0.7 + (i % 3) * 0.5;
      const z = entrance.z + 2.2 + Math.floor(i / 3) * 0.45;
      const ground = this.terrain.getHeight(x, z);
      flowers.add(new THREE.SphereGeometry(0.16, 6, 4), 0x7fb95c, x, ground + 0.12, z, 0, 0, 0, 1, 0.5, 1);
      flowers.add(new THREE.SphereGeometry(0.09, 6, 4), i % 2 ? 0xff9eb8 : 0xffd15c, x, ground + 0.25, z);
    }
    const flowerMesh = flowers.build(this.vertexMat);
    if (flowerMesh) {
      flowerMesh.frustumCulled = false;
      this.group.add(flowerMesh);
    }

    // collision so the Gull cannot nose-dive through the key props.
    this.physics.addObstacle(well.x, well.z, 1.05);
    this.physics.addObstacle(bin.x, bin.z, 0.95);
    this.physics.addObstacle(farmSign.x, farmSign.z, 0.4);
    this.physics.addObstacle(rest.x, rest.z, 0.35);
  }

  /**
   * One InstancedMesh draws the Y-shaped pebble path: cottage → workshop →
   * gate, plus branches to the well and shipping bin. 28 slightly irregular
   * slabs make the whole golden triangle readable in a single draw call.
   */
  private buildStonePath(): void {
    const lines: [number, number][][] = [
      [
        [19.2, -0.15],
        [18.2, 1.6],
        [19.0, 3.4],
        [19.6, 6.6],
        [20.7, 8.4],
        [22.45, 10.0],
      ],
      [
        [22.45, 10.0],
        [22.35, 8.7],
        [22.05, 7.1],
        [22.2, 5.2],
      ],
      [
        [22.45, 10.0],
        [22.35, 11.4],
        [22.2, 12.6],
        [22.2, 13.8],
      ],
    ];
    const perLine = [13, 7, 8];
    const total = perLine.reduce((sum, n) => sum + n, 0);
    const geo = new THREE.CylinderGeometry(0.42, 0.46, 0.06, 7);
    this.pathStoneMat = patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({
        color: 0xd8d4c8,
        map: this.stoneMat.map,
        gradientMap: this.gradient,
      }),
      { rimScale: 0.65 },
    );
    this.pathStones = new THREE.InstancedMesh(geo, this.pathStoneMat, total);
    this.pathStones.name = 'HomesteadPebblePath';
    this.pathStones.receiveShadow = true;
    this.pathStones.frustumCulled = false;
    this.pathStones.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const pos = new THREE.Vector3();
    let instance = 0;
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const points = lines[lineIndex].map(([x, z]) => new THREE.Vector3(x, 0, z));
      const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.35);
      const count = perLine[lineIndex];
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const point = curve.getPoint(t);
        const side = (i % 2 === 0 ? 1 : -1) * 0.12;
        const x = point.x + side * Math.cos(t * Math.PI * 2.3);
        const z = point.z + side * Math.sin(t * Math.PI * 2.3);
        const y = this.terrain.getHeight(x, z) + 0.015;
        pos.set(x, y, z);
        quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t * 6.2 + lineIndex);
        const s = 0.88 + (i % 3) * 0.08;
        scale.set(s, 1, s);
        matrix.compose(pos, quat, scale);
        this.pathStones.setMatrixAt(instance, matrix);
        instance++;
      }
    }
    this.pathStones.instanceMatrix.needsUpdate = true;
    this.group.add(this.pathStones);
  }

  private buildUpgrades(): void {
    // ---- turnip scarecrow ------------------------------------------------
    this.scarecrowGroup = new THREE.Group();
    const scarecrow = new ColoredMeshBuilder();
    const sc = FARM_LAYOUT.scarecrow;
    const scGround = this.terrain.getHeight(sc.x, sc.z);
    scarecrow.add(new THREE.CylinderGeometry(0.055, 0.075, 1.9, 6), 0x9a744c, 0, 0.95, 0);
    scarecrow.add(new THREE.BoxGeometry(1.45, 0.09, 0.09), 0xa88458, 0, 1.38, 0);
    scarecrow.add(new THREE.ConeGeometry(0.42, 0.9, 7), 0xd6b87a, 0, 0.78, 0, 0, 0, 0, 1, 1, 0.7);
    scarecrow.add(new THREE.SphereGeometry(0.27, 8, 6), 0xfff4df, 0, 1.72, 0);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      scarecrow.add(
        new THREE.ConeGeometry(0.065, 0.32, 5),
        0x6f9c50,
        Math.cos(a) * 0.11,
        2.0,
        Math.sin(a) * 0.11,
        0.25,
        a,
        0,
      );
    }
    scarecrow.add(new THREE.CylinderGeometry(0.52, 0.52, 0.05, 12), 0xd9b46e, 0, 2.0, 0);
    scarecrow.add(new THREE.CylinderGeometry(0.3, 0.42, 0.18, 9), 0xd9b46e, 0, 2.13, 0);
    scarecrow.add(new THREE.SphereGeometry(0.045, 5, 4), 0x4d3b2c, -0.09, 1.73, 0.25);
    scarecrow.add(new THREE.SphereGeometry(0.045, 5, 4), 0x4d3b2c, 0.09, 1.73, 0.25);
    scarecrow.add(new THREE.CylinderGeometry(0.01, 0.01, 0.12, 4), 0xe19a58, 0, 2.2, 0, 0, 0, 0.2);
    const scMesh = scarecrow.build(this.vertexMat);
    if (scMesh) {
      scMesh.frustumCulled = false;
      scMesh.receiveShadow = true;
      this.scarecrowGroup.add(scMesh);
    }
    this.scarecrowGroup.position.set(sc.x, scGround, sc.z);
    this.scarecrowGroup.rotation.y = -0.35;
    this.scarecrowGroup.visible = false;
    this.group.add(this.scarecrowGroup);
    this.physics.addObstacle(sc.x, sc.z, 0.45);

    // ---- artisan table ---------------------------------------------------
    this.artisanGroup = new THREE.Group();
    const at = FARM_LAYOUT.artisanTable;
    const atGround = this.terrain.getHeight(at.x, at.z);
    const table = new ColoredMeshBuilder();
    table.add(new THREE.BoxGeometry(2.2, 0.12, 1.1), 0xd8b98e, 0, 0.84, 0);
    for (const dx of [-0.9, 0.9]) {
      for (const dz of [-0.4, 0.4]) {
        table.add(new THREE.CylinderGeometry(0.055, 0.07, 0.82, 5), 0xa87a4e, dx, 0.42, dz);
      }
    }
    table.add(new THREE.CylinderGeometry(0.16, 0.14, 0.3, 8), 0xcfe5d8, -0.62, 1.05, 0.05);
    table.add(new THREE.CylinderGeometry(0.13, 0.12, 0.22, 8), 0xe7c26b, -0.2, 1.01, 0.12);
    table.add(new THREE.SphereGeometry(0.16, 7, 5), 0xd9534f, 0.35, 1.0, 0, 0, 0, 0, 1, 0.75, 1);
    table.add(new THREE.CylinderGeometry(0.24, 0.2, 0.08, 9), 0x8b6a49, 0.72, 0.94, -0.1);
    table.add(new THREE.CylinderGeometry(0.08, 0.1, 0.06, 7), 0xe8c070, 0.72, 0.85, -0.1);
    table.add(new THREE.BoxGeometry(0.5, 0.22, 0.35), 0xa87a4e, 0.02, 1.02, -0.3);
    // v0.9 low-poly smoking rack: a little barrel, grill slats and a crooked chimney.
    table.add(new THREE.CylinderGeometry(0.36, 0.42, 0.5, 10), 0x8a5c3d, 1.35, 0.25, 0.05);
    table.add(new THREE.TorusGeometry(0.37, 0.035, 4, 12), 0xb9885a, 1.35, 0.5, 0.05, Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      table.add(
        new THREE.BoxGeometry(0.58, 0.035, 0.035),
        0xb8a46b,
        1.35,
        0.54,
        -0.18 + i * 0.12,
      );
    }
    table.add(new THREE.CylinderGeometry(0.05, 0.065, 0.46, 6), 0x6f4932, 1.58, 0.72, 0.05);
    table.add(new THREE.ConeGeometry(0.09, 0.12, 6), 0x5d4b39, 1.58, 0.99, 0.05);
    const tableMesh = table.build(this.vertexMat);
    if (tableMesh) {
      tableMesh.frustumCulled = false;
      tableMesh.receiveShadow = true;
      this.artisanGroup.add(tableMesh);
    }
    this.artisanGroup.position.set(at.x, atGround, at.z);
    this.artisanGroup.rotation.y = -0.25;
    this.artisanGroup.visible = false;
    this.group.add(this.artisanGroup);
    this.physics.addObstacle(at.x, at.z, 0.9);

    // ---- two rotating wooden sprinklers -----------------------------------
    for (let i = 0; i < 2; i++) {
      const anchor = FARM_SPRINKLER_ANCHORS[i];
      const ground = this.terrain.getHeight(anchor.x, anchor.z);
      const group = new THREE.Group();
      group.position.set(anchor.x, ground, anchor.z);
      const base = new ColoredMeshBuilder();
      base.add(new THREE.CylinderGeometry(0.46, 0.54, 0.12, 10), 0xb9b5a8, 0, 0.06, 0);
      base.add(new THREE.CylinderGeometry(0.055, 0.07, 1.0, 6), 0xa87a4e, 0, 0.58, 0);
      base.add(new THREE.SphereGeometry(0.11, 7, 5), 0xd9a74a, 0, 1.1, 0);
      const baseMesh = base.build(this.vertexMat);
      if (baseMesh) {
        baseMesh.frustumCulled = false;
        group.add(baseMesh);
      }
      const arms = new THREE.Group();
      arms.position.y = 1.03;
      const armBuilder = new ColoredMeshBuilder();
      for (let arm = 0; arm < 4; arm++) {
        const a = (arm / 4) * Math.PI * 2;
        const x = Math.cos(a) * 0.48;
        const z = Math.sin(a) * 0.48;
        armBuilder.add(
          new THREE.CylinderGeometry(0.022, 0.028, 0.94, 5),
          0xa87a4e,
          x * 0.5,
          0,
          z * 0.5,
          Math.PI / 2,
          a,
          0,
        );
        armBuilder.add(new THREE.SphereGeometry(0.055, 6, 4), 0xd9a74a, x, 0, z);
        armBuilder.add(new THREE.SphereGeometry(0.025, 5, 4), 0xbfe9f2, x * 1.06, -0.04, z * 1.06);
      }
      armBuilder.add(new THREE.SphereGeometry(0.1, 7, 5), 0xd9a74a, 0, 0, 0);
      const armsMesh = armBuilder.build(this.vertexMat);
      if (armsMesh) {
        armsMesh.frustumCulled = false;
        arms.add(armsMesh);
      }
      group.add(arms);
      group.visible = false;
      this.group.add(group);
      this.sprinklers.push({ group, arms, anchor, spin: i * 1.7 });
      this.physics.addObstacle(anchor.x, anchor.z, 0.55);
    }

    // ---- warm string lights unlocked by the east terrace expansion -------
    const lightPositions: number[] = [];
    const eastX = GRID_ORIGIN_X + (FARM_LAYOUT.cols - 1) * FARM_LAYOUT.pitch + 1.8;
    for (let i = 0; i < 16; i++) {
      const z = GRID_ORIGIN_Z - 1.2 + (i / 15) * ((FARM_LAYOUT.rows - 1) * FARM_LAYOUT.pitch + 2.4);
      const y = this.terrain.getHeight(eastX, z) + 2.2 + Math.sin(i * 0.7) * 0.12;
      lightPositions.push(eastX, y, z);
    }
    const lightGeo = new THREE.BufferGeometry();
    lightGeo.setAttribute('position', new THREE.Float32BufferAttribute(lightPositions, 3));
    this.stringLights = new THREE.Points(
      lightGeo,
      new THREE.PointsMaterial({
        color: 0xffd98a,
        size: 0.3,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      }),
    );
    this.stringLights.frustumCulled = false;
    this.stringLights.visible = false;
    this.group.add(this.stringLights);
  }

  private buildWater(): void {
    this.waterPositions = new Float32Array(WATER_PARTICLE_COUNT * 3);
    this.waterAlphas = new Float32Array(WATER_PARTICLE_COUNT);
    this.waterSizes = new Float32Array(WATER_PARTICLE_COUNT);
    for (let i = 0; i < WATER_PARTICLE_COUNT; i++) {
      this.waterParticles.push({
        x: 0,
        y: -100,
        z: 0,
        phase: (i / WATER_PARTICLE_COUNT) * Math.PI * 2,
        speed: 0.7 + (i % 5) * 0.18,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.waterPositions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    geo.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(this.waterAlphas, 1).setUsage(THREE.DynamicDrawUsage),
    );
    geo.setAttribute(
      'aSize',
      new THREE.BufferAttribute(this.waterSizes, 1).setUsage(THREE.DynamicDrawUsage),
    );
    this.waterPoints = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        vertexShader: waterVertexShader,
        fragmentShader: waterFragmentShader,
        uniforms: { uColor: { value: new THREE.Color(0xcdf6ff) } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.waterPoints.frustumCulled = false;
    this.waterPoints.renderOrder = 4;
    this.group.add(this.waterPoints);
  }

  get plotCount(): number {
    return FARM_PLOTS.length;
  }

  plotAt(index: number): { x: number; y: number; z: number } {
    const plot = FARM_PLOTS[index] ?? FARM_PLOTS[0];
    return { x: plot.x, y: this.plotGroundY[index] ?? 0, z: plot.z };
  }

  setLowDetail(low: boolean): void {
    this.lowDetail = low;
    if (low) {
      this.waterPoints.visible = false;
      this.stringLights.visible = false;
    }
  }

  triggerShippingBin(): void {
    this.binLidTimer = 1.1;
  }

  sync(farm: FarmSystem): void {
    if (farm.revision === this.lastRevision) return;
    this.lastRevision = farm.revision;
    const upgrades = farm.farm.upgrades;
    this.scarecrowGroup.visible = upgrades.scarecrow;
    this.artisanGroup.visible = upgrades.artisanTable;
    for (let i = 0; i < this.sprinklers.length; i++) {
      this.sprinklers[i].group.visible = i < upgrades.sprinklerCount;
    }
    this.stringLights.visible = upgrades.expanded24 && !this.lowDetail;
  }

  update(dt: number, time: number, atm: AtmosphereState, farm: FarmSystem): void {
    this.sync(farm);
    const watering = farm.wateringFlash > 0;
    for (const rig of this.sprinklers) {
      if (!rig.group.visible) continue;
      if (watering) rig.spin += dt * 5.2;
      rig.arms.rotation.y = rig.spin;
      rig.arms.rotation.z = Math.sin(time * 1.6 + rig.anchor.x) * 0.03;
    }
    this.updateWater(time, farm);
    if (this.stringLights.visible) {
      (this.stringLights.material as THREE.PointsMaterial).opacity =
        0.62 + 0.28 * Math.abs(Math.sin(time * 1.3)) + atm.lampStrength * 0.1;
    }
    this.signMesh.rotation.z = Math.sin(time * 1.1) * 0.008;
    this.restSignSwing.rotation.x = Math.sin(time * 0.9 + 1.1) * 0.03;
    if (this.binLidTimer > 0) {
      this.binLidTimer = Math.max(0, this.binLidTimer - dt);
      const open = this.binLidTimer > 0.65 ? 1 : clamp(this.binLidTimer / 0.65, 0, 1);
      this.binLid.rotation.x = damp(this.binLid.rotation.x, -open * 0.95, 12, dt);
    } else {
      this.binLid.rotation.x = damp(this.binLid.rotation.x, 0, 8, dt);
    }
  }

  private updateWater(time: number, farm: FarmSystem): void {
    const flash = farm.wateringFlash;
    const active = flash > 0 && !this.lowDetail;
    this.waterPoints.visible = active;
    if (!active) return;
    const useFocused =
      farm.waterFx !== null &&
      (farm.lastWateredSource === 'manual' || farm.lastWateredSource === 'horn');
    if (useFocused) {
      this.waterAnchors[0].x = farm.waterFx!.x;
      this.waterAnchors[0].z = farm.waterFx!.z;
      this.waterAnchorCount = 1;
    } else {
      this.waterAnchorCount = 0;
      for (const rig of this.sprinklers) {
        if (!rig.group.visible) continue;
        const anchor = this.waterAnchors[this.waterAnchorCount];
        anchor.x = rig.anchor.x;
        anchor.z = rig.anchor.z;
        this.waterAnchorCount++;
      }
      if (this.waterAnchorCount === 0) {
        this.waterAnchors[0].x = FARM_SPRINKLER_ANCHORS[0].x;
        this.waterAnchors[0].z = FARM_SPRINKLER_ANCHORS[0].z;
        this.waterAnchorCount = 1;
      }
    }
    for (let i = 0; i < this.waterParticles.length; i++) {
      const sp = this.waterParticles[i];
      const anchor = this.waterAnchors[i % this.waterAnchorCount];
      const t = (time * sp.speed + sp.phase) % 1;
      const angle = sp.phase + time * 0.4;
      const radius = 1.1 + t * 2.6;
      const x = anchor.x + Math.cos(angle) * radius;
      const z = anchor.z + Math.sin(angle) * radius;
      const ground = this.terrain.getHeight(x, z);
      const y = ground + 1.05 - t * t * 1.0;
      this.waterPositions[i * 3] = x;
      this.waterPositions[i * 3 + 1] = y;
      this.waterPositions[i * 3 + 2] = z;
      this.waterAlphas[i] = Math.sin(t * Math.PI) * 0.8 * clamp(flash, 0, 1);
      this.waterSizes[i] = 0.09 + (i % 4) * 0.018;
    }
    const geom = this.waterPoints.geometry;
    (geom.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geom.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (geom.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Release merged wood/stone meshes, sign canvases, particles and materials. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.sprinklers.length = 0;
    this.waterParticles.length = 0;
    disposeObject3D(this.group);
    this.gradient.dispose();
    this.group.removeFromParent();
  }
}
