import * as THREE from 'three';
import {
  BELL_POS,
  FLOWER_SIGNPOST_POS,
  MAILBOX_POS,
  POWER_POLE_PATH,
  RAILWAY_POINTS,
  SNOW_HUT_POS,
  STATION_TIMETABLE_POS,
  TORII_POS,
  WATERFALL_POS,
  WATERWHEEL_POS,
  WINDMILL_HOUSE_POS,
} from '../config/v02Config';
import { CREEK, LANDMARKS, MOUNTAIN_ROAD, SOUTH_ROAD } from '../config/worldConfig';
import { SNOW_BUOY_ZONE } from '../config/v09Config';
import type { AtmosphereState } from '../core/Atmosphere';
import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import { clamp, createRng } from '../core/utils';
import {
  ColoredMeshBuilder,
  makeToonGradient,
  makeToonVertexMaterial,
} from '../utils/ColoredMeshBuilder';
import {
  makeEnvelopeTexture,
  makeRailwaySignTexture,
  makeSignpostTexture,
  makeStationTimetableTexture,
} from '../utils/ProceduralSignTexture';
import { TextureLibrary, type LoadedArtTextures } from '../utils/TextureLibrary';
import { disposeObject3D } from '../utils/disposeObject3D';
import { applySphericalNormals } from '../utils/sphericalNormals';
import { bakeGeometryBottomAO } from '../utils/bakeVertexAO';
import { gableRoofPanel } from '../utils/modelCraft';
import type { AmphibiousPhysics } from '../vehicle/AmphibiousPhysics';
import type { TerrainSampler } from './TerrainSampler';
import type { WaterSampler } from './WaterSampler';

function softTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.4, 'rgba(245,252,255,0.5)');
  grad.addColorStop(1, 'rgba(240,250,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const WOOD_DARK = 0x62432c;
const RED = 0xd9534f;
const WARM = 0xffd98a;
const STONE = 0x8f9a96;
const STONE_DARK = 0x697575;
const MOSS = 0x6f9457;
const SNOW = 0xfbfdff;
const BRASS = 0xd9a74a;
const HAY = 0xd8ab4e;
const METAL = 0x3a4348;

// v0.6 near-white vertex tints: the painted WebP supplies the grain, the tint
// only keeps the original warm/cool grouping of each prop.
const PAINT_WOOD = 0xead6b6;
const PAINT_WOOD_DARK = 0xc9ab86;
const PAINT_WOOD_LIGHT = 0xf7ead2;
const PAINT_STONE = 0xdad5c9;
const PAINT_STONE_DARK = 0xb9b3a7;

interface LilyData {
  baseX: number;
  baseZ: number;
  baseY: number;
  phase: number;
  scale: number;
  rotation: number;
}

/**
 * v0.2 environmental storytelling pass. Every static prop is merged into one
 * vertex-coloured mesh; only genuinely animated pieces (waterfall, wheel,
 * cloth, lilies, bell, smoke) keep their own draw calls.
 */
export class SceneDetailsBuilder {
  readonly group = new THREE.Group();
  readonly bellPosition = new THREE.Vector3();
  readonly mailboxPosition = new THREE.Vector3();
  readonly toriiPosition = new THREE.Vector3();
  private terrain: TerrainSampler;
  private water: WaterSampler;
  private physics: AmphibiousPhysics;
  private events: EventBus;
  private rng = createRng(3202);
  private gradient = makeToonGradient();
  private vertexMat = makeToonVertexMaterial(this.gradient);
  private staticBuilder = new ColoredMeshBuilder();
  private glowBuilder = new ColoredMeshBuilder();
  private glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.92 });
  private woodMat: THREE.MeshToonMaterial;
  private stoneMat: THREE.MeshToonMaterial;
  private woodBuilder = new ColoredMeshBuilder();
  private stoneBuilder = new ColoredMeshBuilder();

  private waterfallUniforms!: Record<string, THREE.IUniform>;
  private waterfallMesh: THREE.Mesh | null = null;
  private waterfallMist: THREE.Points | null = null;
  private waterwheelSpin: THREE.Group | null = null;
  private waterwheelOuter: THREE.Group | null = null;
  private clothMesh: THREE.InstancedMesh | null = null;
  private clothUniforms!: Record<string, THREE.IUniform>;
  private lilyMesh!: THREE.InstancedMesh;
  private lilyData: LilyData[] = [];
  private lotusMesh!: THREE.InstancedMesh;
  private lotusData: LilyData[] = [];
  private bellPivot: THREE.Group | null = null;
  private bellSwing = 0;
  private bellSwingVel = 0;
  private smokeMesh!: THREE.InstancedMesh;
  private smokeOrigin = new THREE.Vector3();
  private smokeData: { phase: number; drift: number }[] = [];
  private envelopeMaterial!: THREE.SpriteMaterial;
  private envelopeSprite!: THREE.Sprite;
  private mailboxLetter = false;

  // reusable hot-loop objects
  private matrix = new THREE.Matrix4();
  private pos = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private scale = new THREE.Vector3();
  private euler = new THREE.Euler();
  private mistPositions!: Float32Array;
  private mistBase!: Float32Array;
  private mistPhases!: Float32Array;
  private mistGeo!: THREE.BufferGeometry;

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSampler,
    water: WaterSampler,
    physics: AmphibiousPhysics,
    events: EventBus,
    art: LoadedArtTextures = TextureLibrary.textures,
  ) {
    this.terrain = terrain;
    this.water = water;
    this.physics = physics;
    this.events = events;
    this.woodMat = makeToonVertexMaterial(this.gradient);
    this.woodMat.map = art.paintedWood;
    this.stoneMat = makeToonVertexMaterial(this.gradient);
    this.stoneMat.map = art.paintedCliff;

    this.buildStationDetails();
    this.buildFences();
    this.buildPowerLine();
    this.buildFlowerDetails();
    this.buildCreekDetails();
    this.buildSnowDetails();
    this.buildRailway();

    const staticMesh = this.staticBuilder.build(this.vertexMat);
    if (staticMesh) {
      staticMesh.name = 'SceneDetailsStatic';
      staticMesh.frustumCulled = false;
      this.group.add(staticMesh);
    }
    const glowMesh = this.glowBuilder.build(this.glowMat);
    if (glowMesh) {
      glowMesh.name = 'SceneDetailsWarmGlow';
      glowMesh.frustumCulled = false;
      this.group.add(glowMesh);
    }
    const woodMesh = this.woodBuilder.build(this.woodMat);
    if (woodMesh) {
      woodMesh.name = 'SceneDetailsPaintedWood';
      woodMesh.frustumCulled = false;
      this.group.add(woodMesh);
    }
    const stoneMesh = this.stoneBuilder.build(this.stoneMat);
    if (stoneMesh) {
      stoneMesh.name = 'SceneDetailsPaintedStone';
      stoneMesh.frustumCulled = false;
      this.group.add(stoneMesh);
    }

    scene.add(this.group);
  }

  // ---------------------------------------------------------------- helpers
  private box(
    color: number,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.staticBuilder.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
  }

  private woodBox(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color = PAINT_WOOD,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.woodBuilder.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
  }

  private woodCyl(
    rt: number,
    rb: number,
    h: number,
    seg: number,
    x: number,
    y: number,
    z: number,
    color = PAINT_WOOD_DARK,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.woodBuilder.add(new THREE.CylinderGeometry(rt, rb, h, seg), color, x, y, z, rx, ry, rz);
  }

  private stoneBox(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color = PAINT_STONE,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.stoneBuilder.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
  }

  private cyl(
    color: number,
    rt: number,
    rb: number,
    h: number,
    seg: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.staticBuilder.add(new THREE.CylinderGeometry(rt, rb, h, seg), color, x, y, z, rx, ry, rz);
  }

  private cone(
    color: number,
    r: number,
    h: number,
    seg: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.staticBuilder.add(new THREE.ConeGeometry(r, h, seg), color, x, y, z, rx, ry, rz);
  }

  private sphere(
    color: number,
    r: number,
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = 1,
    sz = 1,
  ): void {
    this.staticBuilder.add(new THREE.IcosahedronGeometry(r, 1), color, x, y, z, 0, 0, 0, sx, sy, sz);
  }

  private beamMatrix(from: [number, number, number], to: [number, number, number], width: number, height: number): THREE.Matrix4 {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const dir = b.clone().sub(a);
    const len = dir.length() || 0.001;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.divideScalar(len));
    return new THREE.Matrix4().compose(
      a.add(b).multiplyScalar(0.5),
      q,
      new THREE.Vector3(width, height, len),
    );
  }

  private addStaticMatrixGeo(geo: THREE.BufferGeometry, color: number, matrix: THREE.Matrix4): void {
    this.staticBuilder.addMatrix(geo, color, matrix);
  }

  /** Pitch-aware bar added to any ColoredMeshBuilder using the painted or flat material. */
  private addBarTo(
    builder: ColoredMeshBuilder,
    color: number,
    from: [number, number, number],
    to: [number, number, number],
    width: number,
    height = width,
  ): void {
    builder.addMatrix(new THREE.BoxGeometry(1, 1, 1), color, this.beamMatrix(from, to, width, height));
  }

  /** Triangular gable wall prism with ridge along X (span across Z). */
  private addGablePrism(
    builder: ColoredMeshBuilder,
    color: number,
    x: number,
    y: number,
    z: number,
    span: number,
    rise: number,
    thickness: number,
  ): void {
    const shape = new THREE.Shape();
    shape.moveTo(-span / 2, 0);
    shape.lineTo(span / 2, 0);
    shape.lineTo(0, rise);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, steps: 1, curveSegments: 1 });
    geo.translate(0, 0, -thickness / 2);
    geo.rotateY(Math.PI / 2);
    geo.computeVertexNormals();
    builder.add(geo, color, x, y, z);
  }

  /** v1.1 soft-canopy bush: radial normals hide the low-poly facets. */
  private bush(
    color: number,
    r: number,
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = 1,
    sz = 1,
  ): void {
    const geo = new THREE.IcosahedronGeometry(r, 1);
    geo.scale(sx, sy, sz);
    applySphericalNormals(geo, -0.16, 0.9);
    this.staticBuilder.add(geo, color, x, y, z);
  }

  private glowBox(w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): void {
    this.glowBuilder.add(new THREE.BoxGeometry(w, h, d), 0xffe3a0, x, y, z, 0, ry, 0);
  }

  private glowCyl(r: number, h: number, x: number, y: number, z: number): void {
    this.glowBuilder.add(new THREE.CylinderGeometry(r, r, h, 10), 0xffd985, x, y, z);
  }

  private addTexturedBoard(
    texture: THREE.Texture,
    width: number,
    height: number,
    x: number,
    y: number,
    z: number,
    rotationY: number,
  ): THREE.Mesh {
    const mat = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, transparent: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotationY;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  // ------------------------------------------------------------- station
  private buildStationDetails(): void {
    const station = LANDMARKS.station;
    const stationY = this.terrain.getHeight(station.x, station.z);

    // hand-painted timetable on the station wall
    const timetable = makeStationTimetableTexture();
    this.box(WOOD_DARK, 1.06, 1.5, 0.08, STATION_TIMETABLE_POS.x, stationY + 1.55, STATION_TIMETABLE_POS.z + 0.03);
    this.addTexturedBoard(timetable, 0.92, 1.3, STATION_TIMETABLE_POS.x + 0.02, stationY + 1.55, STATION_TIMETABLE_POS.z + 0.1, 0);

    // Closed vermilion parasol leaning on the bench: the old version used a
    // floating flat cone; now the furled canopy wraps its own bamboo shaft.
    const uBottom: [number, number, number] = [1.42, stationY + 0.48, 3.72];
    const uTop: [number, number, number] = [0.56, stationY + 2.22, 3.92];
    this.addBarTo(this.woodBuilder, WOOD_DARK, uBottom, uTop, 0.045, 0.045);
    // umbrella tip and ferrule
    this.staticBuilder.add(new THREE.SphereGeometry(0.055, 7, 5), BRASS, uTop[0], uTop[1], uTop[2]);
    this.cyl(WOOD_DARK, 0.035, 0.04, 0.2, 6, uBottom[0], uBottom[1] - 0.08, uBottom[2], 0, 0, 0.4);
    // furled pleated canopy: 8 slim tapered flutes hugging the shaft, flaring
    // slightly at the top; a thin red tie keeps them closed above the bench.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rTop = 0.2;
      const tLen = 0.82;
      const tm = 0.62;
      const cx = uBottom[0] + (uTop[0] - uBottom[0]) * tm + Math.cos(a) * 0.08;
      const cy = uBottom[1] + (uTop[1] - uBottom[1]) * tm;
      const cz = uBottom[2] + (uTop[2] - uBottom[2]) * tm + Math.sin(a) * 0.08;
      this.staticBuilder.add(
        new THREE.ConeGeometry(0.12, tLen, 4),
        i % 2 === 0 ? RED : 0xc94740,
        cx + Math.cos(a) * rTop * 0.26,
        cy,
        cz + Math.sin(a) * rTop * 0.26,
        Math.cos(a) * 0.26,
        -a,
        -0.42,
        0.72,
        1.0,
        0.62,
      );
    }
    // red fabric tie + wooden crook handle
    const tieX = uBottom[0] + (uTop[0] - uBottom[0]) * 0.42;
    const tieY = uBottom[1] + (uTop[1] - uBottom[1]) * 0.42;
    const tieZ = uBottom[2] + (uTop[2] - uBottom[2]) * 0.42;
    this.staticBuilder.add(new THREE.CylinderGeometry(0.17, 0.16, 0.08, 10), 0x9b3a34, tieX, tieY, tieZ, 0, 0, -0.42);
    this.staticBuilder.add(new THREE.TorusGeometry(0.11, 0.032, 6, 12, Math.PI * 1.25), WOOD_DARK, uBottom[0] + 0.02, uBottom[1] - 0.18, uBottom[2], 0, 0.3, 0.8);

    // Classic vermilion pillar postbox with domed cap, letter slot visor,
    // brass collection plate and a stepped stone foot.
    const mx = MAILBOX_POS.x;
    const mz = MAILBOX_POS.z;
    const my = this.terrain.getHeight(mx, mz);
    this.mailboxPosition.set(mx, my, mz);
    this.cyl(STONE_DARK, 0.46, 0.52, 0.16, 12, mx, my + 0.08, mz);
    this.cyl(STONE, 0.37, 0.42, 0.2, 12, mx, my + 0.25, mz);
    this.cyl(0x8f3430, 0.38, 0.42, 0.1, 14, mx, my + 0.39, mz);
    this.cyl(RED, 0.35, 0.38, 0.98, 16, mx, my + 0.92, mz);
    this.staticBuilder.add(new THREE.SphereGeometry(0.38, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), RED, mx, my + 1.3, mz, 0, 0, 0, 1, 0.9, 1);
    this.cyl(0x9d3b35, 0.39, 0.39, 0.08, 16, mx, my + 1.38, mz);
    // slot hood, opening and tiny brass latch
    this.box(0x5f2924, 0.38, 0.075, 0.16, mx, my + 1.14, mz + 0.38);
    this.box(0x8a3a32, 0.44, 0.035, 0.2, mx, my + 1.19, mz + 0.39, 0.12, 0, 0);
    this.box(0x2c1a18, 0.3, 0.045, 0.04, mx, my + 1.145, mz + 0.452);
    this.cyl(BRASS, 0.055, 0.07, 0.14, 8, mx, my + 1.52, mz + 0.0);
    this.staticBuilder.add(new THREE.SphereGeometry(0.085, 8, 6), BRASS, mx, my + 1.62, mz);
    // cream collection-time plaque below the slot
    this.box(0xf6ead2, 0.24, 0.16, 0.035, mx, my + 0.86, mz + 0.375);
    this.box(0x8f6c52, 0.17, 0.026, 0.012, mx, my + 0.89, mz + 0.397);
    this.box(0x8f6c52, 0.12, 0.026, 0.012, mx, my + 0.84, mz + 0.397);
    this.physics.addObstacle(mx, mz, 0.52);

    // Jizo at the camphor roots: stone plinth, robed body, round head, red bib
    // and a tiny offering bowl; nestled in cushions of moss.
    const camphor = LANDMARKS.camphor;
    const cy = this.terrain.getHeight(camphor.x, camphor.z);
    const jx = camphor.x - 2.55;
    const jz = camphor.z - 1.55;
    const jy = this.terrain.getHeight(jx, jz);
    this.cyl(STONE_DARK, 0.34, 0.4, 0.14, 8, jx, jy + 0.07, jz);
    this.staticBuilder.add(new THREE.SphereGeometry(0.28, 12, 9), STONE, jx, jy + 0.46, jz, 0, 0, 0, 1.0, 1.25, 0.92);
    this.staticBuilder.add(new THREE.CylinderGeometry(0.2, 0.3, 0.46, 10), STONE, jx, jy + 0.36, jz, 0, 0, 0, 1, 1, 0.9);
    this.staticBuilder.add(new THREE.SphereGeometry(0.19, 12, 9), STONE, jx, jy + 0.86, jz + 0.02, 0, 0, 0, 0.95, 1.05, 0.95);
    // red bib wraps the shoulders
    this.staticBuilder.add(new THREE.CylinderGeometry(0.24, 0.3, 0.24, 10, 1, true, -0.9, 1.8), RED, jx, jy + 0.62, jz + 0.06, 0.08, 0, 0);
    this.staticBuilder.add(new THREE.SphereGeometry(0.06, 6, 5), 0x8f8d83, jx, jy + 0.86, jz + 0.19);
    for (const side of [-1, 1]) {
      this.sphere(0x6f6e67, 0.022, jx + side * 0.07, jy + 0.9, jz + 0.18, 1, 0.6, 1);
    }
    // offering bowl and a pinch of wildflowers
    this.cyl(STONE_DARK, 0.13, 0.1, 0.09, 8, jx + 0.05, jy + 0.18, jz + 0.44);
    this.sphere(0xff9fb6, 0.05, jx + 0.02, jy + 0.25, jz + 0.44);
    this.sphere(0xffd766, 0.045, jx + 0.11, jy + 0.24, jz + 0.45);
    this.bush(MOSS, 0.22, jx + 0.26, jy + 0.84, jz - 0.03, 1, 0.42, 1);
    this.bush(MOSS, 0.25, jx - 0.25, jy + 0.1, jz + 0.08, 1.15, 0.42, 1);
    // Tiny stone lantern beside jizo: base, post, firebox, curved roof, finial.
    const lx = jx + 0.74;
    const lz = jz + 0.12;
    this.cyl(STONE_DARK, 0.15, 0.19, 0.12, 6, lx, jy + 0.06, lz);
    this.cyl(STONE, 0.07, 0.09, 0.4, 6, lx, jy + 0.31, lz);
    this.cyl(STONE, 0.17, 0.13, 0.07, 6, lx, jy + 0.53, lz);
    this.box(STONE_DARK, 0.25, 0.22, 0.25, lx, jy + 0.67, lz);
    for (const [ox, oz] of [
      [0.11, 0.11],
      [-0.11, 0.11],
      [0.11, -0.11],
      [-0.11, -0.11],
    ] as [number, number][]) {
      this.box(STONE, 0.045, 0.24, 0.045, lx + ox, jy + 0.68, lz + oz);
    }
    this.cone(STONE, 0.27, 0.2, 6, lx, jy + 0.89, lz);
    this.cyl(STONE_DARK, 0.045, 0.06, 0.13, 6, lx, jy + 1.03, lz);
    this.glowBox(0.13, 0.14, 0.13, lx, jy + 0.67, lz + 0.02);
    this.bush(MOSS, 0.16, lx - 0.13, jy + 0.87, lz + 0.05, 1.1, 0.36, 1);

    // warm hollow in the old camphor trunk
    const hollowX = camphor.x + 0.55;
    const hollowZ = camphor.z + 1.02;
    this.sphere(0x241b14, 0.2, hollowX, cy + 1.55, hollowZ, 1, 1.4, 0.6);
    this.glowBuilder.add(new THREE.IcosahedronGeometry(0.13, 1), 0xffb45c, hollowX, cy + 1.5, hollowZ + 0.06, 0, 0, 0, 1, 1.2, 0.5);

    // small stone steps down to the meadow
    for (let i = 0; i < 3; i++) {
      this.stoneBox(1.7, 0.16, 0.52, 0.8 + i * 0.12, stationY - 0.05 - i * 0.1, 8.2 + i * 0.55);
    }

    // luminous envelope above the postbox (shown during the sea-reply chain)
    this.envelopeMaterial = new THREE.SpriteMaterial({
      map: makeEnvelopeTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.envelopeSprite = new THREE.Sprite(this.envelopeMaterial);
    this.envelopeSprite.position.set(mx, my + 1.85, mz);
    this.envelopeSprite.scale.setScalar(0.52);
    this.envelopeSprite.visible = false;
    this.group.add(this.envelopeSprite);
  }

  // -------------------------------------------------------------- fences
  private buildFences(): void {
    const points = SOUTH_ROAD;
    const totalPosts = 15;
    const spaced: { x: number; z: number; y: number }[] = [];
    for (let i = 0; i < totalPosts; i++) {
      const t = i / (totalPosts - 1);
      const p = this.samplePolyline(points, t);
      const nx = -p.tz;
      const nz = p.tx;
      // West shoulder, tucked 1.6 m from the lane centre: keeps 1.3 m of clear
      // air between the rails and the Gull at spawn (the old 2.7 m offset put
      // the fence at x≈1.3 right through the parked rover's fender) and leaves
      // the east-side market tents and station steps completely unobstructed.
      const x = p.x + nx * 1.6;
      const z = p.z + nz * 1.6;
      const y = this.terrain.getHeight(x, z);
      spaced.push({ x, z, y });
      this.woodCyl(0.09, 0.115, 0.98, 7, x, y + 0.42, z, PAINT_WOOD_DARK);
      // painted cap and mossy foot make the posts read as hand-set timber
      this.woodBuilder.add(new THREE.SphereGeometry(0.12, 7, 5), PAINT_WOOD_LIGHT, x, y + 0.93, z, 0, 0, 0, 1, 0.62, 1);
      this.bush(MOSS, 0.2, x + 0.05, y + 0.04, z - 0.04, 1.15, 0.36, 1.0);
    }
    for (let i = 0; i < spaced.length - 1; i++) {
      const a = spaced[i];
      const b = spaced[i + 1];
      // Slope-pitched rails: sample both posts, then tilt the rail so it stays
      // flush across rising meadow ground instead of floating at the midpoint.
      for (const [offset, thick] of [
        [0.34, 0.06],
        [0.68, 0.055],
      ] as [number, number][]) {
        this.addBarTo(
          this.woodBuilder,
          PAINT_WOOD,
          [a.x, a.y + offset, a.z],
          [b.x, b.y + offset, b.z],
          thick,
          thick,
        );
      }
      // diagonal cross-brace in every other bay
      if (i % 2 === 0) {
        this.addBarTo(this.woodBuilder, PAINT_WOOD_DARK, [a.x, a.y + 0.2, a.z], [b.x, b.y + 0.64, b.z], 0.045, 0.045);
      }
    }
    // Second shorter run on the west side of the station, also following grade.
    const westPosts: { x: number; z: number; y: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const x = -7.5 - i * 1.35;
      const z = 9.5 + Math.sin(i * 0.6) * 1.2;
      const y = this.terrain.getHeight(x, z);
      westPosts.push({ x, z, y });
      this.woodCyl(0.085, 0.105, 0.86, 7, x, y + 0.36, z, PAINT_WOOD_DARK);
      this.woodBuilder.add(new THREE.SphereGeometry(0.11, 7, 5), PAINT_WOOD_LIGHT, x, y + 0.8, z, 0, 0, 0, 1, 0.6, 1);
      if (i > 0) {
        const prev = westPosts[i - 1];
        for (const offset of [0.34, 0.6]) {
          this.addBarTo(this.woodBuilder, PAINT_WOOD, [prev.x, prev.y + offset, prev.z], [x, y + offset, z], 0.05, 0.05);
        }
      }
    }
  }

  // ----------------------------------------------------------- power line
  private buildPowerLine(): void {
    const path = POWER_POLE_PATH;
    const lengths: number[] = [];
    let total = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const len = Math.hypot(path[i + 1].x - path[i].x, path[i + 1].z - path[i].z);
      lengths.push(len);
      total += len;
    }
    const poleCount = Math.floor(total / 26) + 1;
    const anchors: { left: THREE.Vector3; right: THREE.Vector3 }[] = [];
    for (let i = 0; i < poleCount; i++) {
      const t = (i * 26) / total;
      const p = this.samplePolyline(path, t);
      const nx = -p.tz;
      const nz = p.tx;
      const x = p.x + nx * 3.3;
      const z = p.z + nz * 3.3;
      const ground = this.terrain.getHeight(x, z);
      if (ground < 0.15) continue;
      // Pole body, stone collar, climbing pegs and double crossarms.
      this.woodCyl(0.105, 0.16, 7.5, 8, x, ground + 3.55, z, PAINT_WOOD_DARK);
      this.stoneBox(0.48, 0.28, 0.48, x, ground + 0.12, z, PAINT_STONE_DARK, 0, 0.2, 0);
      const armYaw = Math.atan2(-p.tx, -p.tz);
      this.woodBox(1.85, 0.14, 0.14, x, ground + 6.62, z, PAINT_WOOD_DARK, 0, armYaw, 0);
      this.woodBox(1.3, 0.12, 0.12, x, ground + 6.1, z, PAINT_WOOD_DARK, 0, armYaw, 0);
      const nx0 = -p.tz;
      const nz0 = p.tx;
      for (const side of [-1, 1]) {
        const ex = x + nx0 * side * 0.62;
        const ez = z + nz0 * side * 0.62;
        this.addBarTo(this.woodBuilder, PAINT_WOOD_DARK, [x + nx0 * side * 0.08, ground + 6.24, z + nz0 * side * 0.08], [ex - nx0 * side * 0.05, ground + 6.58, ez - nz0 * side * 0.05], 0.075, 0.075);
        // glass top hat insulator + brass pin
        this.cyl(0xd8d3c4, 0.055, 0.075, 0.22, 7, ex, ground + 6.79, ez);
        this.cyl(0xd8d3c4, 0.09, 0.075, 0.05, 7, ex, ground + 6.7, ez);
        this.cyl(0xd8d3c4, 0.075, 0.06, 0.045, 7, ex, ground + 6.84, ez);
        this.woodBuilder.add(new THREE.CylinderGeometry(0.025, 0.025, 0.12, 5), BRASS, ex, ground + 6.93, ez);
        // climbing pegs on alternating sides
        for (let step = 0; step < 4; step++) {
          const py = ground + 2.2 + step * 0.72;
          const sx = x + nx0 * (step % 2 === 0 ? 0.2 : -0.2);
          const sz = z + nz0 * (step % 2 === 0 ? 0.2 : -0.2);
          this.addBarTo(this.woodBuilder, 0x8a6c4e, [x, py, z], [sx, py + 0.05, sz], 0.04, 0.04);
        }
      }
      // Transformer can on every third pole.
      if (i % 3 === 1) {
        this.cyl(0x6d7b76, 0.21, 0.24, 0.62, 10, x, ground + 5.35, z);
        this.cyl(0x596661, 0.26, 0.26, 0.06, 10, x, ground + 5.68, z);
        this.woodBuilder.add(new THREE.TorusGeometry(0.07, 0.025, 5, 8), BRASS, x + nx0 * 0.22, ground + 5.52, z + nz0 * 0.22, 0, armYaw, 0);
      }
      this.physics.addObstacle(x, z, 0.28);
      anchors.push({
        left: new THREE.Vector3(x + nx0 * 0.62, ground + 7.0, z + nz0 * 0.62),
        right: new THREE.Vector3(x - nx0 * 0.62, ground + 7.0, z - nz0 * 0.62),
      });
    }

    const wirePositions: number[] = [];
    const sampleWire = (a: THREE.Vector3, b: THREE.Vector3, out: number[], segments = 10): void => {
      const span = Math.hypot(b.x - a.x, b.z - a.z);
      const sag = 0.45 + span * 0.027;
      let prevX = a.x;
      let prevY = a.y;
      let prevZ = a.z;
      for (let s = 1; s <= segments; s++) {
        const t = s / segments;
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t - Math.sin(t * Math.PI) * sag;
        const z = a.z + (b.z - a.z) * t;
        out.push(prevX, prevY, prevZ, x, y, z);
        prevX = x;
        prevY = y;
        prevZ = z;
      }
    };
    for (let i = 0; i < anchors.length - 1; i++) {
      sampleWire(anchors[i].left, anchors[i + 1].left, wirePositions);
      sampleWire(anchors[i].right, anchors[i + 1].right, wirePositions);
    }
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePositions, 3));
    const wireMat = new THREE.LineBasicMaterial({ color: 0x241f1c, transparent: true, opacity: 0.72 });
    const wires = new THREE.LineSegments(wireGeo, wireMat);
    wires.frustumCulled = false;
    this.group.add(wires);

    // a few round sparrows resting on the wires
    const birdBuilder = new ColoredMeshBuilder();
    birdBuilder.add(new THREE.SphereGeometry(0.09, 7, 5), 0x3a3833, 0, 0, 0, 0, 0, 0, 1, 0.82, 1.25);
    birdBuilder.add(new THREE.SphereGeometry(0.058, 7, 5), 0x3a3833, 0, 0.075, 0.085);
    birdBuilder.add(new THREE.ConeGeometry(0.038, 0.13, 4), 0x3a3833, 0, 0.02, -0.16, -1.2, 0, 0);
    const birdGeo = birdBuilder.buildGeometry();
    if (birdGeo) {
      const birds = new THREE.InstancedMesh(birdGeo, new THREE.MeshBasicMaterial({ color: 0x3a3833 }), 4);
      birds.frustumCulled = false;
      for (let i = 0; i < 4 && anchors.length > 1; i++) {
        const span = 1 + Math.floor(this.rng() * Math.max(1, anchors.length - 2));
        const t = 0.2 + this.rng() * 0.6;
        const a = anchors[span].left;
        const b = anchors[Math.min(span + 1, anchors.length - 1)].left;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        const y = a.y + (b.y - a.y) * t - Math.sin(t * Math.PI) * 0.9;
        this.euler.set(0, this.rng() * Math.PI * 2, 0);
        this.quat.setFromEuler(this.euler);
        this.pos.set(x, y + 0.06, z);
        this.scale.setScalar(0.85 + this.rng() * 0.4);
        this.matrix.compose(this.pos, this.quat, this.scale);
        birds.setMatrixAt(i, this.matrix);
      }
      birds.instanceMatrix.needsUpdate = true;
      this.group.add(birds);
    }
  }

  // -------------------------------------------------------------- flowers
  private buildFlowerDetails(): void {
    const hx = WINDMILL_HOUSE_POS.x;
    const hz = WINDMILL_HOUSE_POS.z;
    const hy = this.terrain.getHeight(hx, hz);
    const minH = this.terrain.getFootprintMinHeight(hx, hz, 2.3, 1.9);
    const baseTop = hy + 0.38;
    const baseBottom = Math.min(minH - 0.45, hy - 0.15);
    const wallTop = hy + 2.9;
    const plaster = 0xf4e4ca;
    // Stone footing extends downhill so the mill cottage never floats.
    this.stoneBox(4.6, baseTop - baseBottom, 3.65, hx, (baseTop + baseBottom) * 0.5, hz, PAINT_STONE);
    this.stoneBox(4.78, 0.14, 3.82, hx, baseTop - 0.02, hz, PAINT_STONE_DARK);
    this.box(plaster, 4.0, 2.5, 3.02, hx, hy + 0.45 + 1.25, hz);
    // Timber frame: sills, corner posts, top plates, mid rail and wainscot band.
    this.woodBox(4.12, 0.18, 3.14, hx, baseTop + 0.12, hz, PAINT_WOOD_DARK);
    this.woodBox(4.1, 0.15, 0.16, hx, wallTop - 0.08, hz - 1.53, PAINT_WOOD_DARK);
    this.woodBox(4.1, 0.15, 0.16, hx, wallTop - 0.08, hz + 1.53, PAINT_WOOD_DARK);
    for (const sx of [-1.98, 1.98]) {
      for (const sz of [-1.5, 1.5]) {
        this.woodBox(0.17, 2.55, 0.17, hx + sx, hy + 1.68, hz + sz, PAINT_WOOD_DARK);
      }
      // angled braces on the east gable
      this.addBarTo(this.woodBuilder, PAINT_WOOD_DARK, [hx + sx, wallTop - 0.85, hz - 1.42], [hx + sx, wallTop - 0.12, hz - 0.55], 0.1, 0.12);
      this.addBarTo(this.woodBuilder, PAINT_WOOD_DARK, [hx + sx, wallTop - 0.85, hz + 1.42], [hx + sx, wallTop - 0.12, hz + 0.55], 0.1, 0.12);
    }
    // Gable walls + correctly pitched A-frame roof (previous slabs formed a V).
    const span = 3.2;
    const rise = 1.32;
    const thickness = 0.16;
    const overhang = 0.55;
    for (const sx of [-1.98, 1.98]) {
      this.addGablePrism(this.staticBuilder, plaster, hx + sx, wallTop, hz, 3.0, rise * 0.94, 0.2);
      this.woodBox(0.12, rise * 0.8, 0.12, hx + sx * 1.02, wallTop + rise * 0.4, hz, PAINT_WOOD_DARK);
    }
    for (const side of [-1, 1] as const) {
      const p = gableRoofPanel(span, rise, overhang, thickness, side);
      this.addStaticMatrixGeo(
        new THREE.BoxGeometry(4.62, thickness, p.slopeLength),
        0xb84a3d,
        new THREE.Matrix4().compose(
          new THREE.Vector3(hx, wallTop + p.centerY, hz + p.centerZ),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(p.angle, 0, 0)),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      // shingle rows glued onto the slope
      for (let i = 1; i < 5; i++) {
        const along = ((i / 5) - 0.5) * p.slopeLength;
        const ly = p.centerY - Math.sin(p.angle) * along + (thickness * 0.5 + 0.012) * Math.cos(p.angle);
        const lz = p.centerZ + Math.cos(p.angle) * along + (thickness * 0.5 + 0.012) * Math.sin(p.angle);
        this.box(0x87352c, 4.54, 0.035, 0.055, hx, wallTop + ly, hz + lz);
      }
      for (const sx of [-2.25, 2.25]) {
        this.woodBox(0.11, 0.22, p.slopeLength + 0.05, hx + sx, wallTop + p.centerY, hz + p.centerZ, PAINT_WOOD_DARK, p.angle, 0, 0);
      }
    }
    this.woodBox(4.74, 0.14, 0.28, hx, wallTop + rise + 0.09, hz, PAINT_WOOD_DARK);
    // Stone chimney with cap and twin terracotta pots.
    this.stoneBox(0.78, 2.3, 0.78, hx + 1.42, wallTop + 0.72, hz - 0.52, PAINT_STONE_DARK);
    this.stoneBox(0.94, 0.15, 0.94, hx + 1.42, wallTop + 1.9, hz - 0.52, PAINT_STONE);
    this.cyl(0x9f4539, 0.12, 0.145, 0.34, 8, hx + 1.27, wallTop + 2.12, hz - 0.52);
    this.cyl(0x9f4539, 0.12, 0.145, 0.34, 8, hx + 1.57, wallTop + 2.12, hz - 0.52);
    this.woodBuilder.add(new THREE.TorusGeometry(0.13, 0.03, 5, 10), WARM, hx + 1.27, wallTop + 2.3, hz - 0.52, Math.PI / 2, 0, 0);
    this.woodBuilder.add(new THREE.TorusGeometry(0.13, 0.03, 5, 10), WARM, hx + 1.57, wallTop + 2.3, hz - 0.52, Math.PI / 2, 0, 0);
    this.bush(MOSS, 0.3, hx + 1.15, wallTop + 1.82, hz - 0.32, 1.2, 0.38, 1);

    // Arched front door with frame, panels, brass handle and a porch eave.
    const doorX = hx - 0.8;
    const frontZ = hz + 1.52;
    this.woodBox(1.12, 1.92, 0.14, doorX, hy + 1.4, frontZ + 0.04, PAINT_WOOD_DARK);
    this.box(0x906846, 0.86, 1.72, 0.08, doorX, hy + 1.36, frontZ + 0.13);
    this.box(0xb08660, 0.28, 0.46, 0.03, doorX - 0.19, hy + 0.86, frontZ + 0.18);
    this.box(0xb08660, 0.28, 0.46, 0.03, doorX + 0.19, hy + 0.86, frontZ + 0.18);
    this.glowBox(0.46, 0.34, 0.04, doorX, hy + 1.84, frontZ + 0.165);
    this.woodBuilder.add(new THREE.TorusGeometry(0.24, 0.04, 5, 12, Math.PI), PAINT_WOOD_DARK, doorX, hy + 1.9, frontZ + 0.19);
    this.woodBox(0.04, 0.34, 0.05, doorX, hy + 1.85, frontZ + 0.19, PAINT_WOOD_DARK);
    this.staticBuilder.add(new THREE.SphereGeometry(0.055, 8, 6), BRASS, doorX + 0.31, hy + 1.28, frontZ + 0.2);
    this.stoneBox(1.6, 0.22, 0.64, doorX, hy + 0.22, frontZ + 0.42, PAINT_STONE);
    // porch canopy
    this.box(0xb84a3d, 1.75, 0.09, 0.94, doorX, hy + 2.72, frontZ + 0.42, 0.32, 0, 0);
    this.woodBox(1.82, 0.07, 0.1, doorX, hy + 2.57, frontZ + 0.86, PAINT_WOOD_DARK, 0.32, 0, 0);
    for (const side of [-1, 1]) {
      this.addBarTo(this.woodBuilder, PAINT_WOOD_DARK, [doorX + side * 0.76, hy + 2.2, frontZ + 0.08], [doorX + side * 0.82, hy + 2.54, frontZ + 0.82], 0.075, 0.085);
    }
    this.woodBuilder.add(new THREE.BoxGeometry(0.16, 0.22, 0.16), BRASS, doorX + 0.66, hy + 2.32, frontZ + 0.56);

    // Mullioned front window with shutters and a blooming window box.
    const winX = hx + 0.86;
    const winY = hy + 1.98;
    this.woodBox(1.08, 0.92, 0.1, winX, winY, frontZ + 0.05, PAINT_WOOD_DARK);
    // Frame face: plaster backing, then glowing glass and mullions.
    this.box(plaster, 0.9, 0.74, 0.04, winX, winY, frontZ + 0.105);
    this.glowBox(0.84, 0.68, 0.04, winX, winY, frontZ + 0.135);
    this.woodBox(0.055, 0.78, 0.06, winX, winY, frontZ + 0.175, PAINT_WOOD_DARK);
    this.woodBox(0.94, 0.055, 0.06, winX, winY + 0.05, frontZ + 0.175, PAINT_WOOD_DARK);
    this.woodBox(1.28, 0.1, 0.26, winX, winY - 0.52, frontZ + 0.15, PAINT_WOOD_DARK);
    for (const side of [-1, 1]) {
      this.box(0x4f7f72, 0.28, 0.86, 0.07, winX + side * 0.72, winY, frontZ + 0.1);
      this.box(0x3f6b60, 0.22, 0.045, 0.03, winX + side * 0.72, winY + 0.18, frontZ + 0.145);
      this.box(0x3f6b60, 0.22, 0.045, 0.03, winX + side * 0.72, winY - 0.18, frontZ + 0.145);
    }
    this.woodBox(1.1, 0.2, 0.28, winX, winY - 0.74, frontZ + 0.18, PAINT_WOOD_DARK);
    for (let i = 0; i < 9; i++) {
      const fx = winX - 0.46 + i * 0.115;
      const fy = winY - 0.54 + (i % 3) * 0.035;
      this.bush(0x5c9155, 0.12, fx, winY - 0.64, frontZ + 0.2, 1, 0.62, 1);
      this.sphere(i % 3 === 0 ? 0xffd15c : i % 3 === 1 ? 0xff8fa8 : 0xfff2df, 0.075, fx, fy, frontZ + 0.25);
    }
    // east-wall window
    const sideWinZ = hz - 0.25;
    this.woodBox(1.0, 0.9, 0.1, hx + 2.01, winY, sideWinZ, PAINT_WOOD_DARK);
    this.box(plaster, 0.06, 0.72, 0.84, hx + 2.07, winY, sideWinZ);
    this.glowBox(0.06, 0.7, 0.8, hx + 2.1, winY - 0.02, sideWinZ);
    this.woodBox(0.06, 0.76, 0.05, hx + 2.13, winY, sideWinZ, PAINT_WOOD_DARK);
    this.woodBox(0.06, 0.05, 0.86, hx + 2.13, winY, sideWinZ, PAINT_WOOD_DARK);
    this.woodBox(1.22, 0.1, 0.24, hx + 2.14, winY - 0.5, sideWinZ, PAINT_WOOD_DARK);
    this.physics.addObstacle(hx, hz, 3.15);

    // Golden round hay bales: cylinders resting on their curved sides with
    // twin twine bands, plus one smaller bale for a readable silhouette.
    for (const [x, z, r, yaw] of [
      [hx - 3.35, hz + 2.55, 0.56, 0.4],
      [hx - 2.15, hz + 3.25, 0.48, 1.1],
      [hx - 3.0, hz + 4.05, 0.42, 2.2],
    ] as [number, number, number, number][]) {
      const y = this.terrain.getHeight(x, z);
      const axisAngle = yaw + Math.PI / 2;
      this.addStaticMatrixGeo(
        new THREE.CylinderGeometry(r, r, 0.9, 16),
        HAY,
        new THREE.Matrix4().compose(
          new THREE.Vector3(x, y + r * 0.92, z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, Math.PI / 2)),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      for (const off of [-0.22, 0.22]) {
        const ox = Math.cos(axisAngle) * off;
        const oz = -Math.sin(axisAngle) * off;
        this.woodBuilder.add(new THREE.TorusGeometry(r + 0.008, 0.035, 5, 16), 0xc39343, x + ox, y + r * 0.92, z + oz, 0, yaw + Math.PI / 2, 0);
      }
      // cut end spiral disc
      const ex = x + Math.cos(axisAngle) * 0.452;
      const ez = z - Math.sin(axisAngle) * 0.452;
      this.staticBuilder.add(new THREE.CircleGeometry(r * 0.78, 16), 0xd9b25e, ex, y + r * 0.92, ez, 0, yaw + Math.PI / 2, 0);
    }

    // Three-way fingerpost at the flower-road fork: stone foot, painted post,
    // arched cap, hanging signboard and two little arrow planks.
    const sx = FLOWER_SIGNPOST_POS.x;
    const sz = FLOWER_SIGNPOST_POS.z;
    const sy = this.terrain.getHeight(sx, sz);
    this.stoneBox(0.55, 0.24, 0.55, sx, sy + 0.1, sz, PAINT_STONE_DARK, 0, 0.2, 0);
    this.woodCyl(0.07, 0.1, 2.85, 8, sx, sy + 1.46, sz, PAINT_WOOD_DARK);
    this.woodBuilder.add(new THREE.SphereGeometry(0.13, 8, 6), PAINT_WOOD_LIGHT, sx, sy + 2.94, sz, 0, 0, 0, 1, 0.8, 1);
    this.woodBox(1.32, 1.32, 0.1, sx, sy + 2.12, sz, PAINT_WOOD_DARK);
    this.woodBox(1.48, 0.1, 0.22, sx, sy + 2.84, sz, PAINT_WOOD_LIGHT);
    this.addTexturedBoard(makeSignpostTexture(), 1.2, 1.2, sx - 0.075, sy + 2.12, sz, -Math.PI / 2);
    for (const [yOff, len, rot] of [
      [2.2, 0.78, 0.35],
      [1.84, 0.68, -0.6],
    ] as [number, number, number][]) {
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      this.woodBox(len, 0.17, 0.055, sx + c * 0.28, sy + yOff, sz + s * 0.28, 0xf2dfba, 0, Math.PI / 2 - rot, 0);
    }
    this.physics.addObstacle(sx, sz, 0.32);

    // laundry line with four wind-blown cloths
    const a = { x: hx - 4.0, z: hz - 3.3 };
    const b = { x: hx + 3.2, z: hz - 3.9 };
    const ay = this.terrain.getHeight(a.x, a.z);
    const by = this.terrain.getHeight(b.x, b.z);
    this.cyl(WOOD_DARK, 0.055, 0.08, 2.9, 7, a.x, ay + 1.42, a.z);
    this.cyl(WOOD_DARK, 0.055, 0.08, 2.9, 7, b.x, by + 1.42, b.z);
    this.woodBuilder.add(new THREE.SphereGeometry(0.105, 7, 5), PAINT_WOOD_LIGHT, a.x, ay + 2.9, a.z, 0, 0, 0, 1, 0.7, 1);
    this.woodBuilder.add(new THREE.SphereGeometry(0.105, 7, 5), PAINT_WOOD_LIGHT, b.x, by + 2.9, b.z, 0, 0, 0, 1, 0.7, 1);
    this.stoneBox(0.42, 0.24, 0.42, a.x, ay + 0.06, a.z, PAINT_STONE_DARK, 0, 0.3, 0);
    this.stoneBox(0.42, 0.24, 0.42, b.x, by + 0.06, b.z, PAINT_STONE_DARK, 0, 0.5, 0);
    this.woodBox(0.62, 0.085, 0.085, a.x, ay + 2.74, a.z, PAINT_WOOD_DARK);
    this.woodBox(0.62, 0.085, 0.085, b.x, by + 2.74, b.z, PAINT_WOOD_DARK);
    const topA = new THREE.Vector3(a.x, ay + 2.65, a.z);
    const topB = new THREE.Vector3(b.x, by + 2.65, b.z);
    const linePositions: number[] = [];
    let prev = topA;
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      const x = topA.x + (topB.x - topA.x) * t;
      const z = topA.z + (topB.z - topA.z) * t;
      const y = topA.y + (topB.y - topA.y) * t - Math.sin(t * Math.PI) * 0.4;
      linePositions.push(prev.x, prev.y, prev.z, x, y, z);
      prev = new THREE.Vector3(x, y, z);
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    const line = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x5f4632 }));
    line.frustumCulled = false;
    this.group.add(line);

    const clothGeo = new THREE.PlaneGeometry(0.82, 1.15, 6, 8);
    const clothMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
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
          float sway = sin(p.y * 4.2 + uTime * 2.4 + aPhase) * 0.09;
          sway += sin(p.x * 5.0 + uTime * 1.7 + aPhase * 1.7) * 0.035;
          p.z += sway * (0.35 + p.y * 0.6);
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
    this.clothUniforms = clothMat.uniforms;
    const colors = [0xffd6e2, 0xbfe3ff, 0xfff0b8, 0xd8f0c8];
    const clothPhases = new Float32Array(4);
    const clothColors = new Float32Array(12);
    for (let i = 0; i < 4; i++) {
      clothPhases[i] = this.rng() * Math.PI * 2;
      const c = new THREE.Color(colors[i]);
      clothColors[i * 3] = c.r;
      clothColors[i * 3 + 1] = c.g;
      clothColors[i * 3 + 2] = c.b;
    }
    clothGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(clothPhases, 1));
    clothGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(clothColors, 3));
    const cloth = new THREE.InstancedMesh(clothGeo, clothMat, 4);
    cloth.frustumCulled = false;
    this.clothMesh = cloth;
    const yaw = Math.atan2(-(topB.z - topA.z), topB.x - topA.x);
    for (let i = 0; i < 4; i++) {
      const t = 0.18 + i * 0.2;
      const x = topA.x + (topB.x - topA.x) * t;
      const z = topA.z + (topB.z - topA.z) * t;
      const y = topA.y + (topB.y - topA.y) * t - Math.sin(t * Math.PI) * 0.4 - 0.58;
      this.euler.set(0, yaw, 0);
      this.quat.setFromEuler(this.euler);
      this.pos.set(x, y, z);
      this.scale.set(1, 1, 1);
      this.matrix.compose(this.pos, this.quat, this.scale);
      cloth.setMatrixAt(i, this.matrix);
      // little wooden pegs pin each cloth to the sagging line
      for (const side of [-1, 1]) {
        const px = x + Math.cos(yaw) * side * 0.33;
        const pz = z - Math.sin(yaw) * side * 0.33;
        this.woodBuilder.add(new THREE.SphereGeometry(0.05, 6, 4), PAINT_WOOD_DARK, px, y + 0.59, pz, 0, 0, 0, 0.8, 1.25, 0.8);
      }
    }
    cloth.instanceMatrix.needsUpdate = true;
    this.group.add(cloth);

    // Flower crates with slatted sides and mixed blooms, plus stepping stones.
    const bloomColors = [0xff9fbe, 0xffd45c, 0xfff1dc, 0xc7b3ee];
    for (let i = 0; i < 4; i++) {
      const x = hx - 2.0 + i * 1.1;
      const z = hz + 2.2;
      const y = this.terrain.getHeight(x, z);
      this.woodBuilder.add(bakeGeometryBottomAO(new THREE.BoxGeometry(0.7, 0.34, 0.54), 0.3, 0.2), PAINT_WOOD, x, y + 0.18, z);
      for (const oz of [-0.28, 0.28]) {
        this.woodBox(0.75, 0.06, 0.05, x, y + 0.3, z + oz, PAINT_WOOD_DARK);
        this.woodBox(0.75, 0.06, 0.05, x, y + 0.1, z + oz, PAINT_WOOD_DARK);
      }
      this.box(0x4e3a2a, 0.6, 0.05, 0.44, x, y + 0.36, z);
      this.bush(0x5d9458, 0.27, x, y + 0.45, z, 1, 0.52, 1);
      for (let k = 0; k < 6; k++) {
        const fx = x + Math.cos(k * 2.3) * 0.2;
        const fz = z + Math.sin(k * 2.3) * 0.17;
        this.cyl(0x4d844a, 0.012, 0.014, 0.22, 4, fx, y + 0.55, fz);
        this.sphere(bloomColors[(i + k) % bloomColors.length], 0.085, fx, y + 0.68 + (k % 2) * 0.04, fz, 1, 0.8, 1);
        this.sphere(0xf7d774, 0.035, fx + 0.02, y + 0.72 + (k % 2) * 0.04, fz + 0.055);
      }
    }
    // irregular stepping stones leading past the crates
    for (let i = 0; i < 6; i++) {
      const sx = hx - 1.4 + i * 0.85 + Math.sin(i * 1.7) * 0.18;
      const sz = hz + 3.15 + Math.cos(i * 1.3) * 0.3;
      const sy = this.terrain.getHeight(sx, sz);
      this.stoneBox(0.64 - (i % 2) * 0.08, 0.09, 0.48 + (i % 3) * 0.04, sx, sy + 0.03, sz, PAINT_STONE, 0, i * 0.8, 0);
    }
  }

  // ---------------------------------------------------------------- creek
  private buildCreekDetails(): void {
    // waterfall rock face + scrolling water sheet
    const wx = WATERFALL_POS.x;
    const wz = WATERFALL_POS.z;
    const creekSurface = this.water.getCreekSurface(wx, wz, 0);
    const baseY = creekSurface ?? this.terrain.getHeight(wx, wz);
    for (let i = 0; i < 5; i++) {
      const sx = wx + (i - 2) * 1.4;
      const sy = baseY + 1.6 + (i % 2) * 1.2;
      const sz = wz - 0.6 - (i % 2) * 0.4;
      this.sphere(i % 2 ? STONE : STONE_DARK, 1.5, sx, sy, sz, 1.4, 1.6, 0.9);
    }
    this.bush(MOSS, 0.8, wx - 2.4, baseY + 1.0, wz + 0.5, 1.4, 0.6, 1);
    this.bush(MOSS, 0.7, wx + 2.2, baseY + 1.3, wz + 0.3, 1.2, 0.5, 1);

    const fallGeo = new THREE.PlaneGeometry(6, 11, 1, 16);
    const fallMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float wave = sin(vUv.x * 12.0 + sin(vUv.y * 8.0 + uTime * 0.7) * 1.8);
          float stripe = sin((vUv.y * 20.0 - uTime * 4.2) * 3.14159 + wave * 1.4) * 0.5 + 0.5;
          float foam = smoothstep(0.25, 0.9, stripe);
          float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
          vec3 col = mix(vec3(0.52, 0.76, 0.84), vec3(0.98, 1.0, 1.0), foam);
          gl_FragColor = vec4(col, (0.18 + foam * 0.62) * edge);
        }
      `,
    });
    this.waterfallUniforms = fallMat.uniforms;
    const fall = new THREE.Mesh(fallGeo, fallMat);
    fall.position.set(wx, baseY + 5.5, wz + 0.15);
    fall.rotation.y = -0.32;
    fall.frustumCulled = false;
    this.waterfallMesh = fall;
    this.group.add(fall);

    // mist particles at the plunge pool
    const mistCount = 64;
    this.mistPositions = new Float32Array(mistCount * 3);
    this.mistBase = new Float32Array(mistCount * 3);
    this.mistPhases = new Float32Array(mistCount);
    for (let i = 0; i < mistCount; i++) {
      const i3 = i * 3;
      const x = wx + (this.rng() - 0.5) * 5.4;
      const z = wz + (this.rng() - 0.5) * 2.4;
      const y = baseY + 0.2;
      this.mistBase[i3] = x;
      this.mistBase[i3 + 1] = y;
      this.mistBase[i3 + 2] = z;
      this.mistPositions[i3] = x;
      this.mistPositions[i3 + 1] = y;
      this.mistPositions[i3 + 2] = z;
      this.mistPhases[i] = this.rng();
    }
    this.mistGeo = new THREE.BufferGeometry();
    this.mistGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.mistPositions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    const mistMat = new THREE.PointsMaterial({
      map: softTexture(),
      size: 1.7,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      color: 0xeafaff,
    });
    const mist = new THREE.Points(this.mistGeo, mistMat);
    mist.frustumCulled = false;
    this.waterfallMist = mist;
    this.group.add(mist);

    // Turning wooden waterwheel. The old copy sat on the dry bank and hovered
    // above the creek; now it is anchored on the nearest creek centreline,
    // with its lower paddles dipping into the real water surface and a braced
    // A-frame carrying the axle from the bank.
    let segIndex = 0;
    let segT = 0;
    let bestDist = Infinity;
    for (let i = 0; i < CREEK.length - 1; i++) {
      const ca = CREEK[i];
      const cb = CREEK[i + 1];
      const abx = cb.x - ca.x;
      const abz = cb.z - ca.z;
      const lenSq = abx * abx + abz * abz || 1;
      const t = Math.max(0, Math.min(1, ((WATERWHEEL_POS.x - ca.x) * abx + (WATERWHEEL_POS.z - ca.z) * abz) / lenSq));
      const px = ca.x + abx * t;
      const pz = ca.z + abz * t;
      const d = Math.hypot(WATERWHEEL_POS.x - px, WATERWHEEL_POS.z - pz);
      if (d < bestDist) {
        bestDist = d;
        segIndex = i;
        segT = t;
      }
    }
    const ca = CREEK[segIndex];
    const cb = CREEK[segIndex + 1];
    const centerX = ca.x + (cb.x - ca.x) * segT;
    const centerZ = ca.z + (cb.z - ca.z) * segT;
    const flowLen = Math.hypot(cb.x - ca.x, cb.z - ca.z) || 1;
    const tx = (cb.x - ca.x) / flowLen;
    const tz = (cb.z - ca.z) / flowLen;
    let bankX = WATERWHEEL_POS.x - centerX;
    let bankZ = WATERWHEEL_POS.z - centerZ;
    const bankLen = Math.hypot(bankX, bankZ) || 1;
    bankX /= bankLen;
    bankZ /= bankLen;
    const wheelX = centerX + bankX * 0.85;
    const wheelZ = centerZ + bankZ * 0.85;
    const wheelWater = this.water.getCreekSurface(wheelX, wheelZ, 0) ?? this.water.getSurface(wheelX, wheelZ, 0);
    const wheelY = wheelWater + 1.32;
    // A-frame posts on the bank behind the wheel + cross beam + long axle.
    const bankBaseX = wheelX + bankX * 0.7;
    const bankBaseZ = wheelZ + bankZ * 0.7;
    const postTopY = wheelY + 0.52;
    for (const sign of [-1, 1]) {
      const px = bankBaseX + tx * sign * 0.78;
      const pz = bankBaseZ + tz * sign * 0.78;
      const gy = this.terrain.getHeight(px, pz);
      const bottom = Math.min(gy - 0.45, wheelY - 2.2);
      this.woodCyl(0.115, 0.15, postTopY - bottom, 7, px, (postTopY + bottom) * 0.5, pz, PAINT_WOOD_DARK);
      // diagonal brace back to the axle bearing
      this.addBarTo(this.woodBuilder, PAINT_WOOD_DARK, [px, postTopY - 0.7, pz], [bankBaseX, wheelY + 0.12, bankBaseZ], 0.085, 0.085);
    }
    this.addBarTo(
      this.woodBuilder,
      PAINT_WOOD_DARK,
      [bankBaseX - tx * 0.95, wheelY + 0.38, bankBaseZ - tz * 0.95],
      [bankBaseX + tx * 0.95, wheelY + 0.38, bankBaseZ + tz * 0.95],
      0.12,
      0.13,
    );
    this.addBarTo(
      this.woodBuilder,
      PAINT_WOOD_LIGHT,
      [bankBaseX - tx * 0.62, postTopY - 0.55, bankBaseZ - tz * 0.62],
      [bankBaseX + tx * 0.62, wheelY + 0.55, bankBaseZ + tz * 0.62],
      0.075,
      0.075,
    );
    // axle from wheel hub to and through the A-frame (exact quaternion alignment)
    {
      const axleGeo = new THREE.CylinderGeometry(0.115, 0.115, 1.7, 8);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(bankX, 0, bankZ).normalize());
      const m = new THREE.Matrix4().compose(new THREE.Vector3(wheelX + bankX * 0.55, wheelY, wheelZ + bankZ * 0.55), q, new THREE.Vector3(1, 1, 1));
      this.woodBuilder.addMatrix(axleGeo, PAINT_WOOD_DARK, m);
    }

    const wheelBuilder = new ColoredMeshBuilder();
    // twin outer rims, hub, eight spokes and bucket paddles
    for (const zOff of [-0.13, 0.13]) {
      wheelBuilder.add(new THREE.TorusGeometry(1.45, 0.085, 6, 28), PAINT_WOOD, 0, 0, zOff);
      wheelBuilder.add(new THREE.TorusGeometry(0.62, 0.065, 5, 20), PAINT_WOOD_DARK, 0, 0, zOff);
    }
    wheelBuilder.add(new THREE.CylinderGeometry(0.22, 0.24, 0.5, 12), PAINT_WOOD_DARK, 0, 0, 0, Math.PI / 2, 0, 0);
    wheelBuilder.add(new THREE.CylinderGeometry(0.1, 0.1, 0.62, 8), BRASS, 0, 0, 0, Math.PI / 2, 0, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      for (const zOff of [-0.13, 0.13]) {
        wheelBuilder.add(new THREE.BoxGeometry(0.085, 2.72, 0.085), PAINT_WOOD_LIGHT, Math.sin(a) * 0.02, Math.cos(a) * 0.02, zOff, 0, 0, a);
      }
      wheelBuilder.add(new THREE.BoxGeometry(0.52, 0.26, 0.42), PAINT_WOOD_DARK, Math.sin(a) * 1.5, Math.cos(a) * 1.5, 0, 0, 0, a);
      wheelBuilder.add(new THREE.BoxGeometry(0.06, 0.32, 0.46), PAINT_WOOD, Math.sin(a) * 1.75, Math.cos(a) * 1.75, 0, 0, 0, a);
    }
    const wheelGeo = wheelBuilder.buildGeometry();
    if (wheelGeo) {
      const wheelMesh = new THREE.Mesh(wheelGeo, this.woodMat);
      wheelMesh.frustumCulled = false;
      const outer = new THREE.Group();
      outer.position.set(wheelX, wheelY, wheelZ);
      // Wheel plane contains the stream direction; local +Z is the axle.
      outer.rotation.y = Math.atan2(bankX, bankZ);
      this.waterwheelOuter = outer;
      const spin = new THREE.Group();
      spin.add(wheelMesh);
      outer.add(spin);
      this.waterwheelSpin = spin;
      this.group.add(outer);
    }

    // lily pads and lotus in the tidal delta
    const lilyGeo = new THREE.CircleGeometry(0.5, 10, 0.3, Math.PI * 2 - 0.6);
    lilyGeo.rotateX(-Math.PI / 2);
    const lilyMat = new THREE.MeshToonMaterial({ color: 0x4f8f4a, gradientMap: this.gradient, side: THREE.DoubleSide });
    this.lilyMesh = new THREE.InstancedMesh(lilyGeo, lilyMat, 60);
    this.lilyMesh.frustumCulled = false;
    this.lilyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 60; i++) {
      const ang = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * 11.5;
      const baseX = -94 + Math.cos(ang) * r;
      const baseZ = 54 + Math.sin(ang) * r;
      this.lilyData.push({
        baseX,
        baseZ,
        baseY: this.water.getSurface(baseX, baseZ, 0),
        phase: this.rng() * Math.PI * 2,
        scale: 0.7 + this.rng() * 0.65,
        rotation: this.rng() * Math.PI * 2,
      });
    }
    this.group.add(this.lilyMesh);

    const lotusBuilder = new ColoredMeshBuilder();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      lotusBuilder.add(
        new THREE.ConeGeometry(0.11, 0.38, 4),
        0xfff3f5,
        Math.cos(a) * 0.12,
        0.18,
        Math.sin(a) * 0.12,
        0.5,
        -a,
        0.1,
      );
    }
    lotusBuilder.add(new THREE.SphereGeometry(0.09, 6, 5), 0xffd15c, 0, 0.18, 0);
    const lotusGeo = lotusBuilder.buildGeometry() ?? new THREE.SphereGeometry(0.2, 6, 5);
    if (lotusGeo) {
      this.lotusMesh = new THREE.InstancedMesh(lotusGeo, this.vertexMat, 15);
      this.lotusMesh.frustumCulled = false;
      this.lotusMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < 15; i++) {
        const source = this.lilyData[(i * 4) % this.lilyData.length];
        this.lotusData.push({
          ...source,
          baseX: source.baseX + (this.rng() - 0.5) * 0.3,
          baseZ: source.baseZ + (this.rng() - 0.5) * 0.3,
          scale: 1,
        });
      }
      this.group.add(this.lotusMesh);
    }

    // mossy stone lanterns along the ruined arch
    const lanternBuilder = new ColoredMeshBuilder();
    lanternBuilder.add(new THREE.CylinderGeometry(0.22, 0.3, 0.16, 6), PAINT_STONE_DARK, 0, 0.08, 0);
    lanternBuilder.add(new THREE.CylinderGeometry(0.09, 0.11, 0.55, 6), PAINT_STONE, 0, 0.43, 0);
    lanternBuilder.add(new THREE.BoxGeometry(0.36, 0.32, 0.36), PAINT_STONE_DARK, 0, 0.82, 0);
    lanternBuilder.add(new THREE.ConeGeometry(0.33, 0.22, 4), PAINT_STONE, 0, 1.06, 0);
    lanternBuilder.add(new THREE.SphereGeometry(0.12, 6, 4), MOSS, 0.15, 0.65, 0.13, 1, 0.6, 1);
    const lanternGeo = lanternBuilder.buildGeometry();
    const lanternSpots = [
      [-87.4, 16.2],
      [-83.8, 18.7],
      [-79.6, 16.1],
      [-76.8, 11.0],
      [-80.4, 6.9],
      [-85.4, 9.0],
    ];
    if (lanternGeo) {
      const lanterns = new THREE.InstancedMesh(lanternGeo, this.stoneMat, lanternSpots.length);
      lanterns.frustumCulled = false;
      lanternSpots.forEach(([x, z], i) => {
        const y = this.terrain.getHeight(x, z);
        this.euler.set(0, i * 0.9, 0);
        this.quat.setFromEuler(this.euler);
        this.pos.set(x, y, z);
        this.scale.set(1, 1, 1);
        this.matrix.compose(this.pos, this.quat, this.scale);
        lanterns.setMatrixAt(i, this.matrix);
        this.glowBox(0.2, 0.2, 0.2, x, y + 0.82, z);
      });
      lanterns.instanceMatrix.needsUpdate = true;
      this.group.add(lanterns);
    }
  }

  // ----------------------------------------------------------------- snow
  private buildSnowDetails(): void {
    // red/white guide posts every 14 m along the outside of the mountain road
    let accumulated = 7;
    for (let i = 0; i < MOUNTAIN_ROAD.length - 1; i++) {
      const a = MOUNTAIN_ROAD[i];
      const b = MOUNTAIN_ROAD[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const tx = dx / len;
      const tz = dz / len;
      const nx = -tz;
      const nz = tx;
      while (accumulated < len) {
        const t = accumulated / len;
        const x = a.x + dx * t + nx * 4.3;
        const z = a.z + dz * t + nz * 4.3;
        const y = this.terrain.getHeight(x, z);
        this.cyl(SNOW, 0.07, 0.09, 1.25, 6, x, y + 0.62, z);
        this.box(RED, 0.17, 0.18, 0.17, x, y + 0.92, z);
        this.box(RED, 0.17, 0.18, 0.17, x, y + 0.52, z);
        accumulated += 14;
      }
      accumulated -= len;
    }

    // Warm log cabin inn on a deep stone plinth, raised to the uphill ground.
    const hx = SNOW_HUT_POS.x;
    const hz = SNOW_HUT_POS.z;
    let groundMax = this.terrain.getHeight(hx, hz);
    for (const [ox, oz] of [
      [-2.4, -1.8],
      [2.4, -1.8],
      [-2.4, 1.8],
      [2.4, 1.8],
    ] as [number, number][]) {
      groundMax = Math.max(groundMax, this.terrain.getHeight(hx + ox, hz + oz));
    }
    const hy = groundMax + 0.3;
    const floorY = hy + 0.42;
    const wallTop = floorY + 2.35;
    this.stoneBox(5.3, 4.2, 4.1, hx, hy - 1.76, hz, PAINT_STONE_DARK);
    this.stoneBox(5.35, 0.55, 4.15, hx, hy + 0.14, hz, PAINT_STONE);
    this.woodBox(5.0, 0.18, 3.9, hx, floorY + 0.02, hz, PAINT_WOOD_DARK);
    // Log-cabin walls: stacked painted logs with protruding cross-notched ends.
    const logLayers = 6;
    for (let layer = 0; layer < logLayers; layer++) {
      const ly = floorY + 0.24 + layer * 0.4;
      const radius = 0.2 - (layer % 2) * 0.012;
      this.woodCyl(radius, radius, 4.9, 8, hx, ly, hz + 1.64, layer % 2 ? 0xdcbf9a : PAINT_WOOD, 0, 0, Math.PI / 2);
      this.woodCyl(radius, radius, 4.7, 8, hx, ly, hz - 1.64, layer % 2 ? 0xdcbf9a : PAINT_WOOD, 0, 0, Math.PI / 2);
      for (const side of [-1, 1]) {
        this.woodCyl(radius, radius, 3.6, 8, hx + side * 2.0, ly + 0.2, hz, layer % 2 ? PAINT_WOOD : PAINT_WOOD_DARK, Math.PI / 2, 0, 0);
        // visible cut log ends at the four corners
        this.staticBuilder.add(new THREE.CylinderGeometry(radius * 0.86, radius * 0.86, 0.05, 9), 0xe3c69f, hx + side * 2.42, ly, hz + 1.64, 0, 0, Math.PI / 2);
        this.staticBuilder.add(new THREE.CylinderGeometry(radius * 0.86, radius * 0.86, 0.05, 9), 0xe3c69f, hx + side * 2.42, ly, hz - 1.64, 0, 0, Math.PI / 2);
      }
    }
    // chinking seams inside the log body
    this.woodBox(3.94, 2.34, 3.24, hx, floorY + 1.2, hz, 0xd8bb95);
    // Dark timber gables at both ends.
    const span = 3.62;
    const rise = 1.38;
    const overhang = 0.58;
    const thickness = 0.2;
    for (const sx of [-2.0, 2.0]) {
      this.addGablePrism(this.staticBuilder, PAINT_WOOD_DARK, hx + sx, wallTop, hz, 3.3, rise * 0.9, 0.2);
      this.woodBox(0.14, rise * 0.82, 0.14, hx + sx * 1.02, wallTop + rise * 0.4, hz, PAINT_WOOD_DARK);
      this.woodBox(0.12, 0.12, 2.4, hx + sx * 1.02, wallTop + rise * 0.38, hz, PAINT_WOOD_DARK);
    }
    // A-frame roof with a warm timber underside and a thick pillowy snow coat.
    for (const side of [-1, 1] as const) {
      const p = gableRoofPanel(span, rise, overhang, thickness, side);
      this.addStaticMatrixGeo(
        new THREE.BoxGeometry(4.95, thickness, p.slopeLength),
        0x6f523c,
        new THREE.Matrix4().compose(
          new THREE.Vector3(hx, wallTop + p.centerY, hz + p.centerZ),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(p.angle, 0, 0)),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      // snow blanket sits above the timber slab, slightly inset and lumpy
      const snowLift = thickness * 0.5 + 0.11;
      const sy = wallTop + p.centerY + Math.cos(p.angle) * snowLift;
      const sz = hz + p.centerZ + Math.sin(p.angle) * snowLift;
      this.addStaticMatrixGeo(
        new THREE.BoxGeometry(5.25, 0.3, p.slopeLength * 0.98),
        SNOW,
        new THREE.Matrix4().compose(
          new THREE.Vector3(hx, sy, sz),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(p.angle, 0, 0)),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      for (let i = 0; i < 5; i++) {
        const k = (i + 0.5) / 5 - 0.5;
        const along = k * p.slopeLength * 0.9;
        this.sphere(
          SNOW,
          0.36 + (i % 2) * 0.08,
          hx - 2.0 + i * 1.0,
          wallTop + p.centerY - Math.sin(p.angle) * along + Math.cos(p.angle) * (snowLift + 0.13),
          hz + p.centerZ + Math.cos(p.angle) * along + Math.sin(p.angle) * (snowLift + 0.13),
          1.35,
          0.48,
          0.92,
        );
      }
      for (const sx of [-2.46, 2.46]) {
        this.woodBox(0.11, 0.2, p.slopeLength + 0.06, hx + sx, wallTop + p.centerY - 0.05, hz + p.centerZ, PAINT_WOOD_DARK, p.angle, 0, 0);
      }
    }
    // Pillowy snow ridge cap + rounded gable-end snow rolls.
    this.cyl(SNOW, 0.25, 0.25, 5.35, 10, hx, wallTop + rise + 0.3, hz, 0, 0, Math.PI / 2);
    for (const [ox, r] of [
      [-1.8, 0.3],
      [-0.5, 0.34],
      [0.9, 0.28],
      [2.0, 0.32],
    ] as [number, number][]) {
      this.sphere(SNOW, r, hx + ox, wallTop + rise + 0.42, hz, 1.25, 0.7, 1.2);
    }
    // Stone chimney with snow toque, rising through the back slope.
    const chimX = hx + 1.42;
    const chimZ = hz - 0.42;
    this.stoneBox(0.76, 2.55, 0.76, chimX, wallTop + 0.7, chimZ, PAINT_STONE_DARK);
    this.stoneBox(0.92, 0.16, 0.92, chimX, wallTop + 1.99, chimZ, PAINT_STONE);
    this.sphere(SNOW, 0.42, chimX, wallTop + 2.16, chimZ, 1.15, 0.5, 1.15);
    this.cyl(0x6d6f6a, 0.14, 0.16, 0.3, 8, chimX, wallTop + 2.3, chimZ);
    this.smokeOrigin.set(chimX, wallTop + 2.55, chimZ);

    // Door with plank panels, iron hinges and a festive pine wreath.
    const doorX = hx - 0.62;
    // Sits proud of the outer log faces (logs reach hz ± 1.84) so neither the
    // door nor the window is ever buried behind a wall log.
    const frontZ = hz + 1.9;
    this.woodBox(1.12, 1.94, 0.16, doorX, floorY + 0.97, frontZ + 0.02, PAINT_WOOD_DARK);
    this.woodBox(0.86, 1.72, 0.08, doorX, floorY + 0.9, frontZ + 0.11, 0xb1875e);
    for (const ox of [-0.27, 0, 0.27]) {
      this.box(0x8e6646, 0.028, 1.64, 0.02, doorX + ox, floorY + 0.9, frontZ + 0.16);
    }
    for (const hy0 of [0.42, 1.36]) {
      this.box(0x4b4642, 0.56, 0.065, 0.035, doorX - 0.15, floorY + hy0, frontZ + 0.17);
    }
    this.staticBuilder.add(new THREE.SphereGeometry(0.055, 8, 6), BRASS, doorX + 0.3, floorY + 0.92, frontZ + 0.19);
    // Green wreath with red ribbon and gold berries.
    this.woodBuilder.add(new THREE.TorusGeometry(0.25, 0.085, 6, 14), 0x467446, doorX, floorY + 1.36, frontZ + 0.21);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.bush(0x5e9257, 0.1, doorX + Math.cos(a) * 0.25, floorY + 1.36 + Math.sin(a) * 0.25, frontZ + 0.24, 1.1, 0.85, 0.6);
      if (i % 2 === 0) this.sphere(0xffd15c, 0.042, doorX + Math.cos(a + 0.2) * 0.25, floorY + 1.36 + Math.sin(a + 0.2) * 0.25, frontZ + 0.295);
    }
    this.box(0xd9534f, 0.2, 0.14, 0.06, doorX, floorY + 1.1, frontZ + 0.24, 0, 0, 0.15);
    this.stoneBox(1.65, 0.24, 0.68, doorX, floorY - 0.12, frontZ + 0.35, PAINT_STONE_DARK, 0, 0.08, 0);

    // Mullioned window with shutters and a snow-dusted sill.
    const winX = hx + 0.82;
    const winY = floorY + 1.52;
    this.woodBox(1.08, 0.96, 0.12, winX, winY, frontZ + 0.03, PAINT_WOOD_DARK);
    this.glowBox(0.86, 0.74, 0.06, winX, winY, frontZ + 0.1);
    this.woodBox(0.055, 0.82, 0.06, winX, winY, frontZ + 0.14, PAINT_WOOD_DARK);
    this.woodBox(0.92, 0.055, 0.06, winX, winY + 0.04, frontZ + 0.14, PAINT_WOOD_DARK);
    this.woodBox(1.28, 0.1, 0.26, winX, winY - 0.52, frontZ + 0.16, PAINT_WOOD_DARK);
    this.sphere(SNOW, 0.36, winX, winY - 0.45, frontZ + 0.19, 1.55, 0.28, 0.7);
    for (const side of [-1, 1]) {
      this.box(0x9d4339, 0.27, 0.88, 0.06, winX + side * 0.7, winY, frontZ + 0.08);
      this.box(0x7d342e, 0.21, 0.045, 0.03, winX + side * 0.7, winY + 0.18, frontZ + 0.12);
      this.box(0x7d342e, 0.21, 0.045, 0.03, winX + side * 0.7, winY - 0.18, frontZ + 0.12);
    }
    // side gable window
    this.woodBox(0.9, 0.8, 0.1, hx + 2.08, floorY + 1.5, hz, PAINT_WOOD_DARK);
    this.glowBox(0.06, 0.62, 0.72, hx + 2.15, floorY + 1.5, hz);
    // Warm porch lantern hanging beside the door.
    this.woodBuilder.add(new THREE.BoxGeometry(0.3, 0.06, 0.06), PAINT_WOOD_DARK, doorX + 0.8, floorY + 2.1, frontZ + 0.22);
    this.woodBuilder.add(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 4), PAINT_WOOD_DARK, doorX + 0.92, floorY + 2.0, frontZ + 0.22);
    this.woodBuilder.add(new THREE.BoxGeometry(0.2, 0.26, 0.2), BRASS, doorX + 0.92, floorY + 1.8, frontZ + 0.22);
    this.glowBox(0.15, 0.2, 0.15, doorX + 0.92, floorY + 1.8, frontZ + 0.23);
    // Firewood stack against the west wall and soft snow drifts at the corners.
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3 - Math.floor(row / 2); col++) {
        this.woodBuilder.add(
          new THREE.CylinderGeometry(0.11, 0.115, 0.72, 7),
          row % 2 ? PAINT_WOOD : PAINT_WOOD_DARK,
          hx - 2.52,
          floorY + 0.2 + row * 0.21,
          hz + 0.15 + col * 0.24 + row * 0.06,
          0,
          0,
          Math.PI / 2,
        );
      }
    }
    for (const [ox, oz, sx, sz] of [
      [-2.8, 1.9, 1.4, 0.9],
      [2.75, 1.9, 1.3, 0.8],
      [-2.7, -1.9, 1.25, 0.9],
      [2.75, -1.9, 1.3, 0.9],
    ] as [number, number, number, number][]) {
      const gy = this.terrain.getHeight(hx + ox, hz + oz);
      this.sphere(SNOW, 0.6, hx + ox, gy + 0.1, hz + oz, sx, 0.36, sz);
    }
    // Icicles hang from the front eave line at the real snow overhang.
    const frontEaveZ = hz + span / 2 + overhang - 0.05;
    const frontEaveY = wallTop - (rise / (span / 2)) * overhang - 0.02;
    for (let i = 0; i < 11; i++) {
      const ix = hx - 2.45 + i * 0.49;
      const len = 0.24 + ((i * 7) % 5) * 0.07;
      this.cone(0xdff3ff, 0.055, len, 5, ix, frontEaveY - len * 0.42, frontEaveZ, Math.PI, 0, 0);
    }
    this.physics.addObstacle(hx, hz, 3.05);

    // ceiling bell smoke puffs
    const smokeGeo = new THREE.SphereGeometry(0.3, 7, 5);
    const smokeMat = new THREE.MeshBasicMaterial({
      color: 0xf3f7f9,
      transparent: true,
      opacity: 0.27,
      depthWrite: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, 10);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 10; i++) {
      this.smokeData.push({ phase: (i / 10) * Math.PI * 2, drift: 0.3 + this.rng() * 0.5 });
    }
    this.group.add(this.smokeMesh);

    // Vermilion torii gate at the lookout entrance. Both pillars are sampled
    // independently and sunk 0.6 m below grade, so neither leg can hover over
    // the snow slope; stone footings and a curved kasagi cap finish the gate.
    const tx = TORII_POS.x;
    const tz = TORII_POS.z;
    const tyMax = Math.max(this.terrain.getHeight(tx, tz), this.terrain.getHeight(tx - 2.0, tz), this.terrain.getHeight(tx + 2.0, tz));
    const ty = tyMax;
    this.toriiPosition.set(tx, ty, tz);
    const pillarTop = ty + 4.28;
    for (const side of [-1, 1]) {
      const px = tx + side * 2.0;
      const gy = this.terrain.getHeight(px, tz);
      // Deep foundations absorb the terrain mesh's coarse slope interpolation.
      const bottom = gy - 1.9;
      this.cyl(0xc23e33, 0.17, 0.235, pillarTop - bottom, 12, px, (pillarTop + bottom) * 0.5, tz);
      // lacquer foot sleeve and deep stone footing
      this.cyl(0x4c3b35, 0.235, 0.25, 0.72, 12, px, gy + 0.22, tz);
      this.cyl(STONE_DARK, 0.44, 0.54, 1.0, 8, px, gy - 0.22, tz, 0, Math.PI / 8, 0);
      this.cyl(STONE, 0.5, 0.56, 0.16, 8, px, gy + 0.16, tz, 0, Math.PI / 8, 0);
      // wedge-shaped bearing block where the tie beam crosses the pillar
      this.box(0x7d2c27, 0.56, 0.2, 0.5, px, pillarTop - 0.92, tz);
      this.physics.addObstacle(px, tz, 0.38);
    }
    // Nuki tie beam (passes through pillars) and central gakuzuka strut.
    this.box(0xc23e33, 4.95, 0.25, 0.34, tx, pillarTop - 0.64, tz);
    this.box(0x9f3029, 5.08, 0.07, 0.38, tx, pillarTop - 0.78, tz);
    this.box(0x8f2c27, 0.44, 0.58, 0.36, tx, pillarTop - 0.26, tz);
    // Curved shimaki + dark kasagi lintel: center sections with lifted ends.
    this.box(0xc23e33, 5.35, 0.25, 0.4, tx, pillarTop + 0.02, tz);
    for (const side of [-1, 1]) {
      this.box(0xc23e33, 1.1, 0.25, 0.42, tx + side * 3.12, pillarTop + 0.12, tz, 0, 0, side * 0.2);
      this.box(0x5c2a26, 1.14, 0.13, 0.44, tx + side * 3.12, pillarTop + 0.29, tz, 0, 0, side * 0.2);
      this.box(0x5c2a26, 0.32, 0.2, 0.47, tx + side * 3.68, pillarTop + 0.38, tz, 0, 0, side * 0.34);
    }
    this.box(0x5c2a26, 5.65, 0.15, 0.48, tx, pillarTop + 0.22, tz);
    this.box(0x6f2d27, 0.5, 0.4, 0.46, tx, pillarTop + 0.36, tz);
    // Shimenawa sacred rope + zig-zag paper shide + tiny brass bells.
    const ropePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      ropePts.push(new THREE.Vector3(tx + (t - 0.5) * 3.7, pillarTop - 0.5 - Math.sin(t * Math.PI) * 0.34, tz + 0.21));
    }
    this.staticBuilder.add(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ropePts), 20, 0.062, 6, false),
      0xdcc494,
    );
    for (const [ox, len] of [
      [-0.95, 0.55],
      [-0.32, 0.64],
      [0.36, 0.58],
      [0.98, 0.52],
    ] as [number, number][]) {
      const topY = pillarTop - 0.58 - Math.sin(((ox + 1.85) / 3.7) * Math.PI) * 0.34;
      for (let k = 0; k < 3; k++) {
        this.box(0xfbf7ee, 0.13, 0.15, 0.025, tx + ox + (k % 2 ? 0.055 : -0.055), topY - 0.12 - k * len * 0.28, tz + 0.25, 0, 0, k % 2 ? 0.2 : -0.2);
      }
      this.staticBuilder.add(new THREE.SphereGeometry(0.065, 7, 5), BRASS, tx + ox + 0.28, topY + 0.01, tz + 0.24);
    }
    // Ema rack with pitched snow-capped roof and hanging wish plaques.
    const ex = tx + 4.4;
    const ez = tz + 1.4;
    const ey = this.terrain.getHeight(ex, ez);
    for (const side of [-1, 1]) {
      const postGround = this.terrain.getHeight(ex + side * 0.88, ez);
      this.stoneBox(0.34, 0.72, 0.34, ex + side * 0.88, postGround - 0.1, ez, PAINT_STONE_DARK, 0, 0.3, 0);
      this.woodCyl(0.075, 0.095, 2.5, 7, ex + side * 0.88, postGround + 1.05, ez, PAINT_WOOD_DARK);
    }
    this.woodBox(2.05, 0.1, 0.1, ex, ey + 1.9, ez, PAINT_WOOD_DARK);
    this.woodBox(1.88, 0.08, 0.08, ex, ey + 1.28, ez, PAINT_WOOD_DARK);
    // little gable roof on the rack
    for (const side of [-1, 1] as const) {
      const p = gableRoofPanel(0.62, 0.26, 0.16, 0.08, side);
      this.addStaticMatrixGeo(
        new THREE.BoxGeometry(2.36, 0.08, p.slopeLength),
        0x6f523c,
        new THREE.Matrix4().compose(
          new THREE.Vector3(ex, ey + 2.0 + p.centerY * 0.7, ez + p.centerZ),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(p.angle, 0, 0)),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      this.addStaticMatrixGeo(
        new THREE.BoxGeometry(2.42, 0.12, p.slopeLength * 0.96),
        SNOW,
        new THREE.Matrix4().compose(
          new THREE.Vector3(ex, ey + 2.06 + p.centerY * 0.7 + Math.cos(p.angle) * 0.09, ez + p.centerZ + Math.sin(p.angle) * 0.09),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(p.angle, 0, 0)),
          new THREE.Vector3(1, 1, 1),
        ),
      );
    }
    const plaqueColors = [0xe9d7b4, 0xf3e4c6, 0xe2cba4, 0xf6ecd6];
    for (let i = 0; i < 9; i++) {
      const px = ex - 0.72 + (i % 5) * 0.36;
      const py = ey + 1.66 - Math.floor(i / 5) * 0.34;
      this.woodBuilder.add(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 4), 0xcab792, px, py + 0.18, ez + 0.08);
      this.box(plaqueColors[i % plaqueColors.length], 0.25, 0.2, 0.03, px, py, ez + 0.09, 0, 0, (i % 2 ? 1 : -1) * 0.07);
      // tiny painted motif on each plaque
      this.box(i % 3 === 0 ? 0xd9534f : i % 3 === 1 ? 0x5f9a86 : 0xd9a74a, 0.1, 0.065, 0.012, px, py + 0.015, ez + 0.112);
    }

    // the interactive brass bell under the pavilion
    const bellY = this.terrain.getHeight(BELL_POS.x, BELL_POS.z) + 2.45;
    this.bellPosition.set(BELL_POS.x, bellY, BELL_POS.z);
    this.bellPivot = new THREE.Group();
    this.bellPivot.position.set(BELL_POS.x, bellY + 0.55, BELL_POS.z);
    this.cyl(WOOD_DARK, 0.035, 0.035, 0.75, 5, 0, 0.12, 0);
    this.addBellGeometry(this.bellPivot);
    this.bellPivot.frustumCulled = false;
    this.group.add(this.bellPivot);
    // small wooden striker beam beside the bell
    this.box(WOOD_DARK, 0.1, 0.1, 1.2, BELL_POS.x + 0.9, bellY + 0.4, BELL_POS.z + 0.2, 0.4, 0, 0);

    // v0.9 snow-coast buoy: the quiet marker from drift bottle #3, now with a
    // flared float collar, lattice mast, cross-arm and a proper lantern cage.
    const buoyX = SNOW_BUOY_ZONE.x;
    const buoyZ = SNOW_BUOY_ZONE.z;
    const buoyY = this.water.getSurface(buoyX, buoyZ, 0);
    this.cyl(0xf6efe0, 0.28, 0.42, 0.2, 12, buoyX, buoyY - 0.01, buoyZ);
    this.cyl(0xe05a47, 0.34, 0.4, 0.26, 12, buoyX, buoyY + 0.22, buoyZ);
    this.staticBuilder.add(new THREE.TorusGeometry(0.41, 0.055, 6, 14), 0xf7f0e2, buoyX, buoyY + 0.1, buoyZ, Math.PI / 2, 0, 0);
    this.cyl(0xf7f0e2, 0.1, 0.15, 0.85, 8, buoyX, buoyY + 0.76, buoyZ);
    for (const h of [0.46, 0.74]) {
      this.staticBuilder.add(new THREE.TorusGeometry(0.15 - h * 0.04, 0.03, 5, 12), 0xe05a47, buoyX, buoyY + h, buoyZ, Math.PI / 2, 0, 0);
    }
    // cross-arm, diagonal stays and conical top
    this.box(0xe05a47, 0.72, 0.095, 0.095, buoyX, buoyY + 0.94, buoyZ);
    for (const side of [-1, 1]) {
      this.addBarTo(this.woodBuilder, PAINT_WOOD_DARK, [buoyX + side * 0.34, buoyY + 0.92, buoyZ], [buoyX, buoyY + 0.6, buoyZ], 0.035, 0.035);
      this.staticBuilder.add(new THREE.SphereGeometry(0.07, 7, 5), 0xe05a47, buoyX + side * 0.36, buoyY + 0.94, buoyZ);
    }
    this.cyl(0xe05a47, 0.26, 0.2, 0.2, 10, buoyX, buoyY + 1.26, buoyZ);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      this.cyl(0x4b4540, 0.022, 0.022, 0.3, 5, buoyX + Math.cos(a) * 0.16, buoyY + 1.42, buoyZ + Math.sin(a) * 0.16);
    }
    this.glowBox(0.2, 0.24, 0.2, buoyX, buoyY + 1.42, buoyZ);
    this.cyl(0xe05a47, 0.04, 0.2, 0.18, 8, buoyX, buoyY + 1.66, buoyZ);
    this.staticBuilder.add(new THREE.SphereGeometry(0.055, 7, 5), BRASS, buoyX, buoyY + 1.77, buoyZ);
  }

  private addBellGeometry(parent: THREE.Group): void {
    const bellBuilder = new ColoredMeshBuilder();
    bellBuilder.add(new THREE.CylinderGeometry(0.08, 0.08, 0.22, 8), BRASS, 0, 0.48, 0);
    bellBuilder.add(new THREE.CylinderGeometry(0.24, 0.46, 0.72, 12, 1, true), 0xd8a33e, 0, 0.02, 0);
    bellBuilder.add(new THREE.TorusGeometry(0.43, 0.06, 5, 14), 0xb9852e, 0, -0.33, 0);
    bellBuilder.add(new THREE.SphereGeometry(0.13, 8, 6), 0x9a6f25, 0, -0.33, 0);
    bellBuilder.add(new THREE.TorusGeometry(0.11, 0.025, 4, 10), 0xe8c56a, 0, 0.35, 0);
    const bellGeo = bellBuilder.buildGeometry();
    if (bellGeo) {
      const bell = new THREE.Mesh(bellGeo, this.vertexMat);
      bell.frustumCulled = false;
      parent.add(bell);
    }
    const rope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 1.3, 5),
      new THREE.MeshBasicMaterial({ color: 0xcbb48b }),
    );
    rope.position.y = -0.94;
    parent.add(rope);
  }

  // -------------------------------------------------------------- railway
  private buildRailway(): void {
    const points = RAILWAY_POINTS.map((p) => new THREE.Vector3(p.x, 0, p.z));
    const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.35);
    const length = curve.getLength();
    const ties = Math.floor(length / 0.82);
    for (let i = 0; i < ties; i++) {
      const t = i / (ties - 1);
      const p = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t);
      const yaw = Math.atan2(tangent.x, tangent.z);
      this.woodBox(0.36, 0.12, 2.35, p.x, -0.15, p.z, PAINT_WOOD, 0, yaw, 0);
    }

    for (const side of [-1, 1]) {
      const railPoints: THREE.Vector3[] = [];
      for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        const p = curve.getPointAt(t);
        const tangent = curve.getTangentAt(t);
        const nx = tangent.z;
        const nz = -tangent.x;
        railPoints.push(new THREE.Vector3(p.x + nx * side * 0.56, 0.025, p.z + nz * side * 0.56));
      }
      const railCurve = new THREE.CatmullRomCurve3(railPoints, false, 'catmullrom', 0.2);
      this.staticBuilder.add(new THREE.TubeGeometry(railCurve, 90, 0.06, 4, false), METAL);
    }

    // little white halt sign and lamp at the water's end
    const end = curve.getPointAt(1);
    const endTangent = curve.getTangentAt(1);
    const signYaw = Math.atan2(-endTangent.x, -endTangent.z);
    for (const side of [-1, 1]) {
      this.box(0xe7ece9, 0.12, 2.6, 0.12, end.x + side * 0.62, 0.55, end.z + 0.2);
    }
    this.addTexturedBoard(makeRailwaySignTexture(), 1.45, 0.72, end.x, 1.35, end.z + 0.22, signYaw);
    const lampX = end.x + 1.35;
    const lampZ = end.z + 0.5;
    this.cyl(0xe7ece9, 0.055, 0.07, 2.4, 6, lampX, 0.7, lampZ);
    this.box(0xe7ece9, 0.4, 0.06, 0.06, lampX - 0.18, 1.88, lampZ);
    this.glowCyl(0.15, 0.28, lampX - 0.36, 1.72, lampZ);
    this.cyl(0xe7ece9, 0.2, 0.2, 0.08, 8, lampX - 0.36, 1.88, lampZ);
  }

  // -------------------------------------------------------------- dynamics
  setMailboxLetter(active: boolean): void {
    this.mailboxLetter = active;
  }

  ringBell(): void {
    this.bellSwingVel += 2.8;
    this.events.emit('bell:rung', { position: this.bellPosition.clone() });
  }

  private samplePolyline(
    points: readonly { x: number; z: number }[],
    tGlobal: number,
  ): { x: number; z: number; tx: number; tz: number } {
    const lengths: number[] = [];
    let total = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
      lengths.push(len);
      total += len;
    }
    let target = clamp(tGlobal, 0, 1) * total;
    for (let i = 0; i < lengths.length; i++) {
      if (target <= lengths[i] || i === lengths.length - 1) {
        const t = clamp(target / (lengths[i] || 1), 0, 1);
        const a = points[i];
        const b = points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = lengths[i] || 1;
        return {
          x: a.x + dx * t,
          z: a.z + dz * t,
          tx: dx / len,
          tz: dz / len,
        };
      }
      target -= lengths[i];
    }
    const a = points[0];
    return { x: a.x, z: a.z, tx: 0, tz: 1 };
  }

  /** Low quality hides only the purely cosmetic animated props. */
  setLowDetail(low: boolean): void {
    const visible = !low;
    if (this.clothMesh) this.clothMesh.visible = visible;
    if (this.waterfallMesh) this.waterfallMesh.visible = visible;
    if (this.waterfallMist) this.waterfallMist.visible = visible;
    if (this.waterwheelOuter) this.waterwheelOuter.visible = visible;
    this.lilyMesh.visible = visible;
    this.lotusMesh.visible = visible;
    this.smokeMesh.visible = visible;
  }

  update(dt: number, time: number, atm: AtmosphereState, vehicle: VehicleState): void {
    this.waterfallUniforms.uTime.value = time;
    this.clothUniforms.uTime.value = time;

    if (this.waterwheelSpin) {
      this.waterwheelSpin.rotation.z -= dt * 0.9;
    }

    // lily pads gently bob and part around the Gull
    for (let i = 0; i < this.lilyData.length; i++) {
      const lily = this.lilyData[i];
      const phase = lily.phase;
      let x = lily.baseX;
      let z = lily.baseZ;
      const dx = x - vehicle.position.x;
      const dz = z - vehicle.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 3.4 && dist > 0.001) {
        const push = (3.4 - dist) * 0.16;
        x += (dx / dist) * push;
        z += (dz / dist) * push;
      }
      const y = lily.baseY + 0.045 + Math.sin(time * 1.6 + phase) * 0.025;
      this.euler.set(0, lily.rotation + Math.sin(time * 0.5 + phase) * 0.1, 0);
      this.quat.setFromEuler(this.euler);
      this.pos.set(x, y, z);
      const scale = lily.scale * (1 - clamp((3.4 - dist) / 3.4, 0, 0.18));
      this.scale.set(scale, 1, scale);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.lilyMesh.setMatrixAt(i, this.matrix);
    }
    this.lilyMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.lotusData.length; i++) {
      const lotus = this.lotusData[i];
      let x = lotus.baseX;
      let z = lotus.baseZ;
      const dx = x - vehicle.position.x;
      const dz = z - vehicle.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 3.4 && dist > 0.001) {
        const push = (3.4 - dist) * 0.16;
        x += (dx / dist) * push;
        z += (dz / dist) * push;
      }
      const y =
        lotus.baseY + 0.09 + Math.sin(time * 1.6 + lotus.phase) * 0.03;
      this.euler.set(0, lotus.rotation + Math.sin(time * 0.6 + lotus.phase) * 0.24, 0);
      this.quat.setFromEuler(this.euler);
      this.pos.set(x, y, z);
      this.scale.setScalar(1);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.lotusMesh.setMatrixAt(i, this.matrix);
    }
    this.lotusMesh.instanceMatrix.needsUpdate = true;

    // waterfall mist
    for (let i = 0; i < this.mistPhases.length; i++) {
      const phase = this.mistPhases[i];
      const t = ((time * 0.18 + phase) % 1 + 1) % 1;
      const i3 = i * 3;
      this.mistPositions[i3] =
        this.mistBase[i3] + Math.sin(t * 7 + phase * 9) * (0.6 + t * 2.2);
      this.mistPositions[i3 + 1] = this.mistBase[i3 + 1] + t * 3.2;
      this.mistPositions[i3 + 2] =
        this.mistBase[i3 + 2] + Math.cos(t * 5 + phase * 7) * (0.4 + t * 1.4);
    }
    (this.mistGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    if (this.bellPivot) {
      this.bellSwingVel += -22 * this.bellSwing * dt;
      this.bellSwingVel *= Math.exp(-2.0 * dt);
      this.bellSwing += this.bellSwingVel * dt;
      this.bellPivot.rotation.z = this.bellSwing;
    }

    // hut smoke
    for (let i = 0; i < this.smokeData.length; i++) {
      const smoke = this.smokeData[i];
      const t = ((time * 0.14 + i / this.smokeData.length) % 1 + 1) % 1;
      this.pos.set(
        this.smokeOrigin.x + Math.sin(t * 4.5 + smoke.phase) * 0.7 * t + t * 0.9,
        this.smokeOrigin.y + t * 5.5,
        this.smokeOrigin.z + Math.cos(t * 3.8 + smoke.phase) * 0.5 * t,
      );
      this.scale.setScalar(0.3 + t * 1.35);
      this.quat.identity();
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.smokeMesh.setMatrixAt(i, this.matrix);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;

    // night lights
    const lamp = atm.lampStrength;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.1);
    this.glowMat.color.setRGB(
      0.3 + lamp * 0.74 + pulse * 0.04 * lamp,
      0.28 + lamp * 0.62 + pulse * 0.03 * lamp,
      0.18 + lamp * 0.38,
    );

    if (this.envelopeSprite) {
      const active = this.mailboxLetter;
      const target = active ? 0.58 + Math.sin(time * 3.2) * 0.16 : 0;
      this.envelopeMaterial.opacity += (target - this.envelopeMaterial.opacity) * Math.min(1, dt * 4);
      this.envelopeSprite.position.y =
        this.mailboxPosition.y + 1.85 + Math.sin(time * 1.8) * 0.06;
      this.envelopeSprite.visible = this.envelopeMaterial.opacity > 0.01;
    }
  }

  dispose(): void {
    disposeObject3D(this.group);
    this.gradient.dispose();
    this.group.removeFromParent();
  }
}
