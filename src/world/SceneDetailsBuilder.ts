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
import { LANDMARKS, MOUNTAIN_ROAD, SOUTH_ROAD } from '../config/worldConfig';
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

const WOOD = 0x8b5e3c;
const WOOD_DARK = 0x62432c;
const RED = 0xd9534f;
const STONE = 0x909a99;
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

    // red umbrella leaning on the bench
    this.cyl(WOOD_DARK, 0.026, 0.026, 1.55, 6, 1.05, stationY + 0.78, 3.72, 0, 0, 0.42);
    this.cone(RED, 0.62, 0.34, 10, 0.8, stationY + 1.5, 3.95, 0, 0, 0.42);
    this.sphere(RED, 0.08, 0.8, stationY + 1.68, 3.95);

    // red dome postbox at the crossroads
    const mx = MAILBOX_POS.x;
    const mz = MAILBOX_POS.z;
    const my = this.terrain.getHeight(mx, mz);
    this.mailboxPosition.set(mx, my, mz);
    this.cyl(STONE_DARK, 0.32, 0.4, 0.24, 10, mx, my + 0.12, mz);
    this.cyl(RED, 0.34, 0.36, 0.92, 12, mx, my + 0.68, mz);
    this.sphere(RED, 0.34, mx, my + 1.12, mz, 1, 0.75, 1);
    this.box(0x6d2f28, 0.32, 0.055, 0.07, mx, my + 0.95, mz + 0.34);
    this.cyl(0x6d2f28, 0.06, 0.08, 0.12, 8, mx, my + 1.35, mz);
    this.physics.addObstacle(mx, mz, 0.48);

    // jizo at the camphor roots with a red bib and moss
    const camphor = LANDMARKS.camphor;
    const cy = this.terrain.getHeight(camphor.x, camphor.z);
    const jx = camphor.x - 2.15;
    const jz = camphor.z - 1.5;
    const jy = this.terrain.getHeight(jx, jz);
    this.sphere(STONE, 0.3, jx, jy + 0.25, jz, 1, 1.2, 0.9);
    this.sphere(STONE_DARK, 0.19, jx, jy + 0.65, jz);
    this.box(RED, 0.36, 0.24, 0.05, jx, jy + 0.42, jz + 0.24);
    this.bush(MOSS, 0.2, jx + 0.2, jy + 0.78, jz - 0.05, 1, 0.5, 1);
    this.bush(MOSS, 0.22, jx - 0.22, jy + 0.12, jz + 0.1, 1, 0.5, 1);
    // tiny stone lantern beside jizo
    this.cyl(STONE, 0.06, 0.09, 0.38, 6, jx + 0.62, jy + 0.19, jz);
    this.box(STONE_DARK, 0.24, 0.2, 0.24, jx + 0.62, jy + 0.46, jz);
    this.cone(STONE, 0.2, 0.16, 6, jx + 0.62, jy + 0.62, jz);
    this.glowBox(0.12, 0.12, 0.12, jx + 0.62, jy + 0.46, jz + 0.1);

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
      const x = p.x + nx * 2.7;
      const z = p.z + nz * 2.7;
      const y = this.terrain.getHeight(x, z);
      spaced.push({ x, z, y });
      this.woodBox(0.11, 0.92, 0.11, x, y + 0.44, z, PAINT_WOOD_DARK);
    }
    for (let i = 0; i < spaced.length - 1; i++) {
      const a = spaced[i];
      const b = spaced[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const y1 = (a.y + b.y) * 0.5 + 0.36;
      const y2 = (a.y + b.y) * 0.5 + 0.68;
      for (const y of [y1, y2]) {
        this.woodBox(0.055, 0.055, len, (a.x + b.x) * 0.5, y, (a.z + b.z) * 0.5, PAINT_WOOD, 0, yaw, 0);
      }
    }
    // second shorter run on the west side of the station
    for (let i = 0; i < 6; i++) {
      const x = -7.5 - i * 1.35;
      const z = 9.5 + Math.sin(i * 0.6) * 1.2;
      const y = this.terrain.getHeight(x, z);
      this.woodBox(0.1, 0.78, 0.1, x, y + 0.38, z, PAINT_WOOD_DARK);
      if (i > 0) {
        const prevX = -7.5 - (i - 1) * 1.35;
        const prevZ = 9.5 + Math.sin((i - 1) * 0.6) * 1.2;
        const prevY = this.terrain.getHeight(prevX, prevZ);
        const dx = x - prevX;
        const dz = z - prevZ;
        this.woodBox(0.05, 0.05, Math.hypot(dx, dz), (x + prevX) * 0.5, (y + prevY) * 0.5 + 0.56, (z + prevZ) * 0.5, PAINT_WOOD, 0, Math.atan2(dx, dz), 0);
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
      const tiltX = (this.rng() - 0.5) * 0.105;
      const tiltZ = (this.rng() - 0.5) * 0.105;
      this.woodCyl(0.11, 0.15, 7.4, 7, x, ground + 3.55, z, PAINT_WOOD_DARK, tiltX, 0, tiltZ);
      this.woodBox(1.55, 0.12, 0.12, x, ground + 6.55, z, PAINT_WOOD_DARK, 0, Math.atan2(-p.tx, -p.tz), 0);
      this.cyl(0xd8d3c4, 0.055, 0.07, 0.2, 6, x + p.tz * 0.62, ground + 6.72, z - p.tx * 0.62);
      this.cyl(0xd8d3c4, 0.055, 0.07, 0.2, 6, x - p.tz * 0.62, ground + 6.72, z + p.tx * 0.62);
      this.physics.addObstacle(x, z, 0.28);
      anchors.push({
        left: new THREE.Vector3(x + p.tz * 0.62, ground + 6.86, z - p.tx * 0.62),
        right: new THREE.Vector3(x - p.tz * 0.62, ground + 6.86, z + p.tx * 0.62),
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
    this.box(STONE, 4.2, 0.5, 3.4, hx, hy + 0.18, hz);
    this.box(WOOD, 3.7, 2.3, 3.0, hx, hy + 1.58, hz);
    this.box(0xb64a3e, 4.4, 0.16, 1.9, hx, hy + 3.0, hz - 0.78, 0.5, 0, 0);
    this.box(0xb64a3e, 4.4, 0.16, 1.9, hx, hy + 3.0, hz + 0.78, -0.5, 0, 0);
    this.box(WOOD_DARK, 0.88, 1.55, 0.1, hx - 0.8, hy + 1.1, hz + 1.53);
    this.box(WOOD_DARK, 1.2, 0.1, 1.7, hx + 0.9, hy + 2.55, hz + 1.58, 0, 0, 0);
    this.glowBox(0.72, 0.62, 0.06, hx + 0.9, hy + 1.9, hz + 1.55);
    this.box(WOOD_DARK, 0.74, 0.66, 0.05, hx + 0.9, hy + 1.9, hz + 1.52);
    this.cyl(STONE_DARK, 0.28, 0.32, 1.1, 7, hx + 1.7, hy + 3.35, hz - 0.5);
    this.physics.addObstacle(hx, hz, 3.1);

    // golden hay bales at the mill
    for (const [x, z, r] of [
      [hx - 3.4, hz + 2.6, 0.55],
      [hx - 2.3, hz + 3.3, 0.48],
      [hx - 3.0, hz + 4.0, 0.42],
    ] as [number, number, number][]) {
      const y = this.terrain.getHeight(x, z);
      this.cyl(HAY, r, r * 1.05, 0.95, 10, x, y + 0.5, z);
      this.cone(0xc7963f, r * 1.05, 0.42, 10, x, y + 1.12, z);
    }

    // three-way fingerpost at the flower-road fork
    const sx = FLOWER_SIGNPOST_POS.x;
    const sz = FLOWER_SIGNPOST_POS.z;
    const sy = this.terrain.getHeight(sx, sz);
    this.cyl(WOOD_DARK, 0.09, 0.13, 2.9, 7, sx, sy + 1.4, sz);
    this.box(WOOD_DARK, 1.28, 1.28, 0.1, sx, sy + 2.05, sz);
    this.addTexturedBoard(makeSignpostTexture(), 1.16, 1.16, sx - 0.02, sy + 2.05, sz + 0.06, -Math.PI / 2);
    this.physics.addObstacle(sx, sz, 0.3);

    // laundry line with four wind-blown cloths
    const a = { x: hx - 4.0, z: hz - 3.3 };
    const b = { x: hx + 3.2, z: hz - 3.9 };
    const ay = this.terrain.getHeight(a.x, a.z);
    const by = this.terrain.getHeight(b.x, b.z);
    this.cyl(WOOD_DARK, 0.055, 0.075, 2.7, 6, a.x, ay + 1.35, a.z);
    this.cyl(WOOD_DARK, 0.055, 0.075, 2.7, 6, b.x, by + 1.35, b.z);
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
    }
    cloth.instanceMatrix.needsUpdate = true;
    this.group.add(cloth);

    // flower crates and a little stone path
    for (let i = 0; i < 4; i++) {
      const x = hx - 2.0 + i * 1.1;
      const z = hz + 2.2;
      const y = this.terrain.getHeight(x, z);
      this.box(0xa78154, 0.62, 0.36, 0.62, x, y + 0.18, z);
      this.bush(0xff9fbe, 0.26, x, y + 0.47, z, 1, 0.7, 1);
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

    // turning wooden waterwheel
    const wheelX = WATERWHEEL_POS.x;
    const wheelZ = WATERWHEEL_POS.z;
    const wheelGround = this.terrain.getHeight(wheelX, wheelZ);
    const wheelWater = this.water.getSurface(wheelX, wheelZ, 0);
    const wheelY = Math.max(wheelGround, wheelWater) + 1.55;
    this.woodCyl(0.12, 0.16, 2.1, 6, wheelX - 0.75, wheelGround + 0.9, wheelZ - 0.65, PAINT_WOOD_DARK);
    this.woodCyl(0.12, 0.16, 2.1, 6, wheelX + 0.75, wheelGround + 0.9, wheelZ - 0.65, PAINT_WOOD_DARK);
    this.woodBox(1.8, 0.14, 0.14, wheelX, wheelY, wheelZ - 0.65, PAINT_WOOD_DARK);
    const wheelBuilder = new ColoredMeshBuilder();
    wheelBuilder.add(new THREE.TorusGeometry(1.45, 0.1, 6, 24), PAINT_WOOD, 0, 0, 0);
    wheelBuilder.add(new THREE.TorusGeometry(1.45, 0.1, 6, 24), PAINT_WOOD_DARK, 0, 0, 0, 0, 0, 0, 0.55, 0.55, 1);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      wheelBuilder.add(
        new THREE.BoxGeometry(0.09, 2.8, 0.09),
        PAINT_WOOD_LIGHT,
        0,
        0,
        0,
        0,
        0,
        a,
      );
      wheelBuilder.add(
        new THREE.BoxGeometry(0.62, 0.24, 0.08),
        PAINT_WOOD_DARK,
        Math.sin(a) * 1.45,
        Math.cos(a) * 1.45,
        0,
        0,
        0,
        a,
      );
    }
    const wheelGeo = wheelBuilder.buildGeometry();
    if (wheelGeo) {
      const wheelMesh = new THREE.Mesh(wheelGeo, this.woodMat);
      wheelMesh.frustumCulled = false;
      const outer = new THREE.Group();
      outer.position.set(wheelX, wheelY, wheelZ - 0.62);
      outer.rotation.y = 0.48;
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

    // warm mountain hut on a stone plinth, raised to the uphill ground
    const hx = SNOW_HUT_POS.x;
    const hz = SNOW_HUT_POS.z;
    let groundMax = this.terrain.getHeight(hx, hz);
    for (const [ox, oz] of [
      [-2.1, -1.6],
      [2.1, -1.6],
      [-2.1, 1.6],
      [2.1, 1.6],
    ] as [number, number][]) {
      groundMax = Math.max(groundMax, this.terrain.getHeight(hx + ox, hz + oz));
    }
    const hy = groundMax + 0.3;
    this.stoneBox(4.9, 4.0, 3.8, hx, hy - 1.75, hz);
    this.stoneBox(4.8, 0.55, 3.6, hx, hy + 0.15, hz);
    this.woodBox(4.2, 2.4, 3.1, hx, hy + 1.55, hz, PAINT_WOOD_DARK);
    this.box(SNOW, 5.0, 0.24, 2.0, hx, hy + 3.05, hz - 0.85, 0.52, 0, 0);
    this.box(SNOW, 5.0, 0.24, 2.0, hx, hy + 3.05, hz + 0.85, -0.52, 0, 0);
    this.woodBox(0.95, 1.6, 0.1, hx - 0.7, hy + 1.15, hz + 1.58, PAINT_WOOD_DARK);
    this.glowBox(0.9, 0.66, 0.06, hx + 0.9, hy + 1.95, hz + 1.58);
    this.woodBox(0.94, 0.7, 0.05, hx + 0.9, hy + 1.95, hz + 1.55, PAINT_WOOD_DARK);
    this.stoneBox(0.62, 1.25, 0.62, hx + 1.55, hy + 3.0, hz - 0.45, PAINT_STONE_DARK);
    // icicles along the eaves
    for (let i = 0; i < 7; i++) {
      const ix = hx - 2.2 + i * 0.72;
      this.cone(0xeaf8ff, 0.06, 0.38 + (i % 3) * 0.08, 4, ix, hy + 2.75, hz + 1.92, Math.PI, 0, 0);
    }
    this.smokeOrigin.set(hx + 1.55, hy + 3.7, hz - 0.45);
    this.physics.addObstacle(hx, hz, 3.0);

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

    // torii gate at the lookout entrance
    const tx = TORII_POS.x;
    const tz = TORII_POS.z;
    const ty = this.terrain.getHeight(tx, tz);
    this.toriiPosition.set(tx, ty, tz);
    for (const side of [-1, 1]) {
      this.cyl(0xc53d32, 0.18, 0.24, 4.2, 8, tx + side * 2.0, ty + 2.1, tz);
      this.physics.addObstacle(tx + side * 2.0, tz, 0.32);
    }
    this.box(0xc53d32, 5.2, 0.32, 0.36, tx, ty + 4.2, tz);
    this.box(0xb2342b, 4.6, 0.22, 0.3, tx, ty + 3.55, tz);
    this.box(0x6b2c25, 4.8, 0.12, 0.42, tx, ty + 4.44, tz);
    this.box(0x8b2e27, 0.4, 0.5, 0.4, tx, ty + 4.55, tz);

    // ema rack with tiny swaying plaques
    const ex = tx + 4.4;
    const ez = tz + 1.4;
    const ey = this.terrain.getHeight(ex, ez);
    this.box(WOOD_DARK, 1.8, 0.1, 0.08, ex, ey + 1.8, ez);
    this.box(WOOD_DARK, 0.08, 1.8, 0.08, ex - 0.85, ey + 0.9, ez);
    this.box(WOOD_DARK, 0.08, 1.8, 0.08, ex + 0.85, ey + 0.9, ez);
    for (let i = 0; i < 6; i++) {
      this.box(0xe8d6b3, 0.18, 0.24, 0.03, ex - 0.65 + i * 0.26, ey + 1.56, ez + 0.02, 0, 0, (i % 2 ? 1 : -1) * 0.06);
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

    // v0.9 snow-coast buoy: the quiet marker from drift bottle #3.
    const buoyX = SNOW_BUOY_ZONE.x;
    const buoyZ = SNOW_BUOY_ZONE.z;
    const buoyY = this.water.getSurface(buoyX, buoyZ, 0);
    this.cyl(0xe05a47, 0.32, 0.38, 0.16, 10, buoyX, buoyY - 0.02, buoyZ);
    this.cyl(0xf7f0e2, 0.12, 0.16, 0.72, 8, buoyX, buoyY + 0.36, buoyZ);
    this.box(0xe05a47, 0.58, 0.12, 0.12, buoyX, buoyY + 0.52, buoyZ);
    this.cone(0xe05a47, 0.2, 0.32, 8, buoyX, buoyY + 0.86, buoyZ);
    this.glowBox(0.13, 0.13, 0.13, buoyX, buoyY + 1.06, buoyZ);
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
