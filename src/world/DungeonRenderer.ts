/**
 * v1.5「沉眠回廊」— 独立场景 3D 回廊渲染器。
 *
 * 完全不触碰世界 scene / 物理 / 逻辑：只读 getRun() 返回的活动远征快照，
 * 在自己的 THREE.Scene + PerspectiveCamera 中绘制 7×7 石室棋盘、主题背景、
 * 每格道具与「提灯小旅人」。静态棋盘用 InstancedMesh，稳态不逐帧上传矩阵；
 * 只在发现 / 揭示 / 访问状态变化时写矩阵与 instanceColor。
 *
 * Draw call 估算（高画质、25 间已访问石室时）：地板 1 + 潮纹环 1 + 矮墙 1 +
 * 迷雾 1 + 高亮环 1 + 背景 9–11 + 浮尘 2 + 玩家 4–5 + 道具约 50–65 ≈ 75–88。
 */

import * as THREE from 'three';
import {
  DUNGEON_CELL_COUNT,
  DUNGEON_GRID_SIZE,
  DUNGEON_RUNES,
  dungeonFloorDef,
  mixSeed,
  type DungeonFloorDef,
  type DungeonFloorPalette,
  type DungeonFloorState,
  type DungeonRelicId,
  type DungeonRuneId,
  type DungeonRunState,
  type DungeonTileState,
  type DungeonTileType,
} from '../config/v15Config';
import { clamp, damp, lerp, smoothstep } from '../core/utils';
import {
  ColoredMeshBuilder,
  makeToonGradient,
  makeToonVertexMaterial,
} from '../utils/ColoredMeshBuilder';

// ------------------------------------------------------------------ constants ---

const GRID = DUNGEON_GRID_SIZE;
const CELLS = DUNGEON_CELL_COUNT;
const HALF = 3;
const TILE = 2.7;
const PROP_Z = -0.32;
const WALL_OFFSET = 1.09;
const MOVE_TIME = 0.26;
const REVEAL_TIME = 0.42;
const CAMERA_FOV = 40;
const CAMERA_PITCH = (50 * Math.PI) / 180;
const BASE_CAMERA_DISTANCE = 30;
const TAU = Math.PI * 2;

/** north / east / south / west: unit offset, wall yaw, link bit. */
const EDGE_DEFS: readonly { dx: number; dz: number; rot: number; bit: number }[] = [
  { dx: 0, dz: -1, rot: 0, bit: 1 },
  { dx: 1, dz: 0, rot: Math.PI / 2, bit: 2 },
  { dx: 0, dz: 1, rot: 0, bit: 4 },
  { dx: -1, dz: 0, rot: Math.PI / 2, bit: 8 },
];

// ------------------------------------------------------------------- helpers ---

function tileX(tileId: number): number {
  return ((tileId % GRID) - HALF) * TILE;
}

function tileZ(tileId: number): number {
  return (Math.floor(tileId / GRID) - HALF) * TILE;
}

function hash01(seed: number, index: number): number {
  return mixSeed(seed >>> 0, index >>> 0) / 4294967296;
}

/** Non-indexed copy with crisp per-face normals (for low-poly crystals & rocks). */
function makeFlat(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.computeVertexNormals();
  return g;
}

function runeIndexOf(id: DungeonRuneId): number {
  for (const rune of DUNGEON_RUNES) {
    if (rune.id === id) return rune.index;
  }
  return 0;
}

function makeRuneColor(index: number): THREE.Color {
  const def = DUNGEON_RUNES[index] ?? DUNGEON_RUNES[0];
  return new THREE.Color(def.color);
}

function createSoftDotTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.65, 'rgba(255,255,255,0.28)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ------------------------------------------------------------------- shaders ---

const BACKDROP_VERTEX = /* glsl */ `
varying vec2 vBackdropPos;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vBackdropPos = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const BACKDROP_FRAGMENT = /* glsl */ `
uniform vec3 uDeep;
uniform vec3 uGlow;
uniform vec3 uWarm;
uniform float uTime;
uniform float uTheme;
varying vec2 vBackdropPos;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 p = vBackdropPos;
  float r = length(p);
  vec3 col = uDeep;
  col *= 1.0 - 0.42 * smoothstep(8.0, 34.0, r);

  float ripple = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float phase = fract(uTime * (0.045 + fi * 0.011) + fi * 0.31);
    float rr = mix(2.0, 30.0, phase);
    float d = (r - rr) * 1.6;
    ripple += exp(-d * d) * (1.0 - phase) * (0.65 + fi * 0.16);
  }

  float wave = 0.5 + 0.5 * sin(p.x * 0.36 + sin(p.y * 0.21 + uTime * 0.12) * 1.7);

  if (uTheme < 0.5) {
    col += uDeep * wave * 0.45;
    col += uGlow * ripple * 0.55;
    col += uGlow * 0.05 * smoothstep(0.55, 1.0, wave);
  } else if (uTheme < 1.5) {
    col += uDeep * wave * 0.35;
    col += uGlow * 0.04 * wave;
    col += uWarm * ripple * 0.26;
    float moss = smoothstep(0.72, 0.98, 0.5 + 0.5 * sin(p.x * 0.7 + p.y * 0.45 + 2.0));
    col += uGlow * moss * 0.035;
  } else {
    col += uDeep * wave * 0.5;
    col += uGlow * ripple * 0.5;
    col += uWarm * ripple * 0.2;
    vec2 sp = p * 1.35;
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    float h = hash21(cell);
    float star = step(0.955, h) * (1.0 - smoothstep(0.02, 0.28, length(f)));
    col += mix(uGlow, vec3(1.0), 0.35) * star * 0.55;
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

// -------------------------------------------------------------- data shapes ---

interface DustLayer {
  points: THREE.Points;
  base: Float32Array;
  phase: Float32Array;
  speed: Float32Array;
  rise: number;
  drift: number;
  activeCount: number;
  fullCount: number;
  lowCount: number;
}

interface SpinRecord {
  obj: THREE.Object3D;
  axis: 'x' | 'y' | 'z';
  speed: number;
  base: number;
}

interface SwayRecord {
  obj: THREE.Object3D;
  axis: 'x' | 'y' | 'z';
  amp: number;
  speed: number;
  phase: number;
  base: number;
}

interface BobRecord {
  obj: THREE.Object3D;
  baseY: number;
  amp: number;
  speed: number;
  phase: number;
}

interface RippleRecord {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  phase: number;
  speed: number;
  minScale: number;
  maxScale: number;
  opacity: number;
}

interface PulseRecord {
  mat: THREE.Material;
  base: number;
  amp: number;
  speed: number;
  phase: number;
}

interface RangeRecord {
  geometry: THREE.BufferGeometry;
  full: number;
  low: number;
}

interface RunePip {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  base: THREE.Color;
  runeIndex: number;
  /** -1: guardian-style (mapped by rune identity); >=0: heart-style slot index. */
  slot: number;
}

interface TileProp {
  tileId: number;
  type: DungeonTileType;
  group: THREE.Group;
  spin: THREE.Object3D | null;
  spinSpeed: number;
  floaters: THREE.Object3D | null;
  floatBaseY: number;
  floatAmp: number;
  floatSpeed: number;
  floatSpin: number;
  floatPhase: number;
  lid: THREE.Object3D | null;
  lidAngle: number;
  lidTarget: number;
  glowMesh: THREE.Object3D | null;
  glowPulse: number;
  aura: THREE.Object3D | null;
  beam: THREE.Object3D | null;
  pips: RunePip[];
  pipKey: string;
  appear: number;
  resolved: boolean;
  pending: boolean;
}

// -------------------------------------------------------- geometry builders ---

function makeSlabGeometry(pal: DungeonFloorPalette): THREE.BufferGeometry {
  const b = new ColoredMeshBuilder();
  const block = new THREE.CylinderGeometry(1.18, 1.26, 0.38, 8, 1);
  block.rotateY(Math.PI / 8);
  block.translate(0, -0.19, 0);
  b.add(block, pal.slabB, 0, 0, 0);
  block.dispose();

  const plate = new THREE.CylinderGeometry(1.04, 1.1, 0.03, 8, 1);
  plate.rotateY(Math.PI / 8);
  plate.translate(0, -0.015, 0);
  b.add(plate, pal.slabTop, 0, 0, 0);
  plate.dispose();

  const rim = new THREE.CylinderGeometry(1.2, 1.2, 0.035, 8, 1, true);
  rim.rotateY(Math.PI / 8);
  rim.translate(0, -0.085, 0);
  b.add(rim, pal.slabA, 0, 0, 0);
  rim.dispose();

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    const chip = makeFlat(new THREE.OctahedronGeometry(0.07, 0));
    b.add(chip, pal.slabA, Math.cos(a) * 0.84, 0.005, Math.sin(a) * 0.84, 0, 0, a, 1, 0.3, 1.5);
    chip.dispose();
  }

  const out = b.buildGeometry();
  if (!out) throw new Error('DungeonRenderer: empty slab geometry');
  out.computeBoundingSphere();
  return out;
}

function makeTileRingGeometry(pal: DungeonFloorPalette): THREE.BufferGeometry {
  const b = new ColoredMeshBuilder();
  const main = new THREE.RingGeometry(0.62, 0.7, 42, 1);
  b.add(main, pal.ring, 0, 0.03, 0, -Math.PI / 2, 0, 0);
  main.dispose();
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * TAU + 0.12;
    const dash = new THREE.RingGeometry(0.77, 0.83, 6, 1, a0, 0.32);
    b.add(dash, i % 2 === 0 ? pal.glow : pal.accent, 0, 0.03, 0, -Math.PI / 2, 0, 0);
    dash.dispose();
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    const chip = makeFlat(new THREE.OctahedronGeometry(0.06, 0));
    b.add(chip, pal.ring, Math.cos(a) * 0.91, 0.032, Math.sin(a) * 0.91, 0, 0, a, 1.5, 0.25, 0.8);
    chip.dispose();
  }
  const out = b.buildGeometry();
  if (!out) throw new Error('DungeonRenderer: empty tile ring geometry');
  out.computeBoundingSphere();
  return out;
}

function makeWallGeometry(pal: DungeonFloorPalette): THREE.BufferGeometry {
  const b = new ColoredMeshBuilder();
  const body = new THREE.BoxGeometry(1.8, 0.3, 0.15);
  body.translate(0, 0.17, 0);
  b.add(body, pal.wall, 0, 0, 0);
  body.dispose();
  const cap = new THREE.BoxGeometry(1.9, 0.07, 0.21);
  cap.translate(0, 0.355, 0);
  b.add(cap, pal.wallCap, 0, 0, 0);
  cap.dispose();
  const base = new THREE.BoxGeometry(1.9, 0.07, 0.22);
  base.translate(0, 0.04, 0);
  b.add(base, pal.slabA, 0, 0, 0);
  base.dispose();
  for (const xx of [-0.56, 0.56]) {
    const post = new THREE.BoxGeometry(0.12, 0.26, 0.2);
    post.translate(xx, 0.22, 0);
    b.add(post, pal.wallCap, 0, 0, 0);
    post.dispose();
  }
  for (let i = 0; i < 3; i++) {
    const tick = new THREE.BoxGeometry(0.11, 0.045, 0.025);
    tick.translate(-0.15 + i * 0.15, 0.21, 0.083);
    b.add(tick, pal.ring, 0, 0, 0);
    tick.dispose();
  }
  const out = b.buildGeometry();
  if (!out) throw new Error('DungeonRenderer: empty wall geometry');
  out.computeBoundingSphere();
  return out;
}

function makeMistGeometry(): THREE.BufferGeometry {
  const b = new ColoredMeshBuilder();
  const puff = makeFlat(new THREE.IcosahedronGeometry(1, 0));
  b.add(puff, 0x8a8a8a, 0, 0.58, 0, 0, 0.3, 0, 0.6, 0.1, 0.46);
  b.add(puff, 0x626262, -0.34, 0.5, 0.24, 0, 1.1, 0, 0.36, 0.075, 0.3);
  b.add(puff, 0x777777, 0.36, 0.62, -0.2, 0, 2.3, 0, 0.4, 0.085, 0.32);
  puff.dispose();
  const dot = makeFlat(new THREE.OctahedronGeometry(0.06, 0));
  b.add(dot, 0xffffff, -0.2, 0.9, 0.12, 0, 0, 0.5, 1, 1.5, 1);
  b.add(dot, 0xffffff, 0.24, 0.95, -0.1, 0, 0, 1.4, 1, 1.5, 1);
  dot.dispose();
  const out = b.buildGeometry();
  if (!out) throw new Error('DungeonRenderer: empty mist geometry');
  out.computeBoundingSphere();
  return out;
}

/**
 * 独立场景回廊渲染器。构造后只需每帧调用 update()；渲染由主循环通过
 * Engine.renderExternal(renderer.scene, renderer.camera) 或 render(renderer) 完成。
 */
export class DungeonRenderer {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(CAMERA_FOV, 16 / 9, 0.1, 160);

  private readonly getRun: () => DungeonRunState | null;
  private disposed = false;
  private lowQuality = false;

  // ---- shared (renderer-lifetime) resources --------------------------------
  private readonly gradient: THREE.Texture;
  private readonly toonMat: THREE.MeshToonMaterial;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly bgFlatMat: THREE.MeshBasicMaterial;
  private dotTexture: THREE.Texture | null = null;
  private readonly sharedMaterials: Set<THREE.Material>;
  private readonly keepTextures: Set<THREE.Texture>;

  private readonly ambientLight: THREE.AmbientLight;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly lanternLight = new THREE.PointLight(0xffcf8a, 8, 8.0, 2.0);

  // ---- player (persists across floors) -------------------------------------
  private readonly playerRoot = new THREE.Group();
  private readonly playerBody = new THREE.Group();
  private readonly lanternRig = new THREE.Group();
  private readonly lanternPendulum = new THREE.Group();
  private playerTile = -1;
  private moveT = 1;
  private moveFromX = 0;
  private moveFromZ = 0;
  private moveToX = 0;
  private moveToZ = 0;
  private landBounce = 0;
  private playerAppear = 1;

  // ---- camera ---------------------------------------------------------------
  private camTargetX = 0;
  private camTargetY = 0.4;
  private camTargetZ = 0;
  private readonly sizeTmp = new THREE.Vector2();

  // ---- run / floor state ----------------------------------------------------
  private runId = -1;
  private floorIndex = 0;
  private floorSeed = 0;
  private floorGroup: THREE.Group | null = null;
  private bgGroup: THREE.Group | null = null;
  private bgExtraGroup: THREE.Group | null = null;
  private backdropMat: THREE.ShaderMaterial | null = null;
  private floorMesh: THREE.InstancedMesh | null = null;
  private ringMesh: THREE.InstancedMesh | null = null;
  private wallMesh: THREE.InstancedMesh | null = null;
  private mistMesh: THREE.InstancedMesh | null = null;
  private mistMat: THREE.MeshBasicMaterial | null = null;
  private ringMat: THREE.MeshBasicMaterial | null = null;
  private highlightMesh: THREE.Mesh | null = null;
  private highlightMat: THREE.MeshBasicMaterial | null = null;
  private pipGeo: THREE.BufferGeometry | null = null;
  private links: number[] = [];
  private readonly discoveredFlags = new Uint8Array(CELLS);
  private readonly visitedFlags = new Uint8Array(CELLS);
  private readonly resolvedFlags = new Uint8Array(CELLS);
  private readonly reveal = new Float32Array(CELLS);
  private readonly props: (TileProp | null)[] = new Array<TileProp | null>(CELLS).fill(null);
  private revealActive = false;

  // ---- per-floor background animation records ------------------------------
  private readonly bgSpinners: SpinRecord[] = [];
  private readonly bgSways: SwayRecord[] = [];
  private readonly bgBobs: BobRecord[] = [];
  private readonly bgRipples: RippleRecord[] = [];
  private readonly dustLayers: DustLayer[] = [];
  private readonly bgPulseMats: PulseRecord[] = [];
  private readonly rangeLayers: RangeRecord[] = [];

  // ---- reusable temporaries (no per-frame allocation) ----------------------
  private readonly m4 = new THREE.Matrix4();
  private readonly v3 = new THREE.Vector3();
  private readonly s3 = new THREE.Vector3();
  private readonly q4 = new THREE.Quaternion();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly colorTmp = new THREE.Color();

  constructor(getRun: () => DungeonRunState | null) {
    this.getRun = getRun;

    this.gradient = makeToonGradient();
    this.toonMat = makeToonVertexMaterial(this.gradient);
    this.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.glowMat.color.setScalar(1.3);
    this.bgFlatMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.dotTexture = createSoftDotTexture();
    this.sharedMaterials = new Set<THREE.Material>([this.toonMat, this.glowMat, this.bgFlatMat]);
    this.keepTextures = new Set<THREE.Texture>([this.gradient]);
    if (this.dotTexture) this.keepTextures.add(this.dotTexture);

    this.scene.name = 'DungeonScene';
    this.scene.background = new THREE.Color(0x07141c);
    this.scene.fog = new THREE.FogExp2(0x07141c, 0.0135);

    this.ambientLight = new THREE.AmbientLight(0x8fbcd6, 1.15);
    this.dirLight = new THREE.DirectionalLight(0xd6efff, 1.75);
    this.dirLight.position.set(9, 18, 8);
    this.scene.add(this.ambientLight, this.dirLight);

    this.buildPlayer();
    this.playerRoot.visible = false;
    this.scene.add(this.playerRoot);

    this.refreshAspectFromWindow();
    this.camera.position.set(0, 23, 27);
    this.camera.lookAt(0, 0.4, 8.1);
  }

  // ================================================================= public API ==

  update(dt: number, time: number, active: boolean, lowQuality = false): void {
    if (this.disposed) return;
    if (lowQuality !== this.lowQuality) {
      this.lowQuality = lowQuality;
      this.applyQuality();
    }
    if (!active) return;

    const run = this.getRun();
    if (!run) {
      if (this.runId !== -1 || this.floorGroup) this.clearRun();
      return;
    }
    if (run.id !== this.runId || run.floorIndex !== this.floorIndex) {
      this.buildForRun(run);
    }

    const floorState = run.floors.find((f) => f.index === run.floorIndex) ?? run.floors[0];
    if (!floorState) return;

    const step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    const t = Number.isFinite(time) ? time : 0;

    this.refreshAspectFromWindow();
    this.syncTiles(run, floorState);
    this.updateReveal(step);
    this.updateBackground(t);
    this.updateProps(t, step);
    this.updatePlayer(step, t);
    this.updateHighlight(step, t);
    this.updateCamera(step);
    this.updateAtmosphere(t);
  }

  /** Standalone fallback (no post-processing). Lead normally uses Engine.renderExternal. */
  render(renderer: THREE.WebGLRenderer): void {
    if (this.disposed) return;
    renderer.getSize(this.sizeTmp);
    if (this.sizeTmp.x > 0 && this.sizeTmp.y > 0) {
      const aspect = this.sizeTmp.x / this.sizeTmp.y;
      if (Math.abs(aspect - this.camera.aspect) > 0.0005) {
        this.camera.aspect = aspect;
        this.camera.updateProjectionMatrix();
      }
    }
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearRun();
    this.scene.remove(this.playerRoot);
    this.disposeGroupTree(this.playerRoot);
    this.scene.remove(this.ambientLight, this.dirLight);
    this.scene.clear();
    this.gradient.dispose();
    this.dotTexture?.dispose();
    for (const mat of this.sharedMaterials) this.disposeMaterial(mat);
    this.rangeLayers.length = 0;
    this.dustLayers.length = 0;
    this.bgSpinners.length = 0;
    this.bgSways.length = 0;
    this.bgBobs.length = 0;
    this.bgRipples.length = 0;
    this.bgPulseMats.length = 0;
  }

  // ============================================================= build / state ==

  private buildForRun(run: DungeonRunState): void {
    const def = dungeonFloorDef(run.floorIndex);
    const floorState = run.floors.find((f) => f.index === run.floorIndex) ?? run.floors[0];
    if (!floorState) {
      this.clearRun();
      return;
    }
    this.clearRun();

    this.runId = run.id;
    this.floorIndex = run.floorIndex;
    this.floorSeed = run.seed >>> 0;
    const pal = def.palette;

    this.scene.background = new THREE.Color(pal.fog);
    this.scene.fog = new THREE.FogExp2(pal.fog, 0.0135);
    this.ambientLight.color.setHex(pal.ambient);
    this.ambientLight.intensity = 1.15;
    this.dirLight.color.setHex(pal.light);
    this.dirLight.intensity = 1.75;
    this.lanternLight.color.setHex(pal.point);

    this.bgGroup = this.buildBackground(def);
    this.scene.add(this.bgGroup);

    this.buildFloor(run, floorState, def);

    // Player appears on the starting tile.
    const px = tileX(run.playerTile);
    const pz = tileZ(run.playerTile);
    this.playerRoot.visible = true;
    this.playerRoot.position.set(px, 0, pz);
    this.playerRoot.scale.setScalar(0.001);
    this.playerBody.scale.set(1, 1, 1);
    this.playerTile = run.playerTile;
    this.moveT = 1;
    this.landBounce = 0;
    this.playerAppear = 0;

    if (this.highlightMesh) this.highlightMesh.position.set(px, 0, pz);

    this.refreshAspectFromWindow();
    this.syncAuxiliary(run);
    this.updateCamera(0, true);
    this.applyQuality();
  }

  private clearRun(): void {
    if (this.floorGroup) {
      this.scene.remove(this.floorGroup);
      this.disposeGroupTree(this.floorGroup);
      this.floorGroup = null;
    }
    if (this.bgGroup) {
      this.scene.remove(this.bgGroup);
      this.disposeGroupTree(this.bgGroup);
      this.bgGroup = null;
    }
    this.pipGeo?.dispose();
    this.floorMesh = null;
    this.ringMesh = null;
    this.wallMesh = null;
    this.mistMesh = null;
    this.mistMat = null;
    this.ringMat = null;
    this.highlightMesh = null;
    this.highlightMat = null;
    this.pipGeo = null;
    this.backdropMat = null;
    this.bgExtraGroup = null;
    this.links = [];
    this.props.fill(null);
    this.discoveredFlags.fill(0);
    this.visitedFlags.fill(0);
    this.resolvedFlags.fill(0);
    this.reveal.fill(0);
    this.revealActive = false;
    this.bgSpinners.length = 0;
    this.bgSways.length = 0;
    this.bgBobs.length = 0;
    this.bgRipples.length = 0;
    this.dustLayers.length = 0;
    this.bgPulseMats.length = 0;
    this.rangeLayers.length = 0;
    this.runId = -1;
    this.floorIndex = 0;
    this.floorSeed = 0;
    this.playerTile = -1;
    this.moveT = 1;
    this.landBounce = 0;
    this.playerAppear = 1;
    this.playerRoot.visible = false;
    this.playerRoot.position.set(0, 0, 0);
    this.playerRoot.scale.setScalar(1);
  }

  private buildFloor(run: DungeonRunState, floorState: DungeonFloorState, def: DungeonFloorDef): void {
    const pal = def.palette;
    const group = new THREE.Group();
    group.name = `DungeonFloor${def.index}`;
    this.floorGroup = group;
    this.scene.add(group);
    this.links = floorState.links.slice();

    // ---- instanced static board ----
    const slabGeo = makeSlabGeometry(pal);
    const ringGeo = makeTileRingGeometry(pal);
    const wallGeo = makeWallGeometry(pal);
    const mistGeo = makeMistGeometry();
    this.pipGeo = makeFlat(new THREE.OctahedronGeometry(0.11, 0).scale(1, 1.55, 1));

    this.ringMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mistMat = new THREE.MeshBasicMaterial({
      color: pal.particleA,
      vertexColors: true,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.highlightMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    const floorMesh = new THREE.InstancedMesh(slabGeo, this.toonMat, CELLS);
    floorMesh.name = 'DungeonSlabs';
    const ringMesh = new THREE.InstancedMesh(ringGeo, this.ringMat, CELLS);
    ringMesh.name = 'DungeonTideRings';
    const wallMesh = new THREE.InstancedMesh(wallGeo, this.toonMat, CELLS * 4);
    wallMesh.name = 'DungeonLowWalls';
    const mistMesh = new THREE.InstancedMesh(mistGeo, this.mistMat, CELLS);
    mistMesh.name = 'DungeonMist';
    for (const mesh of [floorMesh, ringMesh, wallMesh, mistMesh]) {
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
    }
    this.floorMesh = floorMesh;
    this.ringMesh = ringMesh;
    this.wallMesh = wallMesh;
    this.mistMesh = mistMesh;

    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < CELLS * 4; i++) wallMesh.setMatrixAt(i, zero);
    for (let i = 0; i < CELLS; i++) {
      floorMesh.setMatrixAt(i, zero);
      ringMesh.setMatrixAt(i, zero);
      mistMesh.setMatrixAt(i, zero);
      this.colorTmp.setRGB(1, 1, 1);
      floorMesh.setColorAt(i, this.colorTmp);
      this.colorTmp.setRGB(1, 1, 1);
      ringMesh.setColorAt(i, this.colorTmp);
    }

    // ---- snapshot flags ----
    const tiles = floorState.tiles;
    for (let i = 0; i < CELLS; i++) {
      const tile = tiles[i];
      this.discoveredFlags[i] = tile.discovered ? 1 : 0;
      this.visitedFlags[i] = tile.visited ? 1 : 0;
      this.resolvedFlags[i] = tile.resolved ? 1 : 0;
      this.reveal[i] = tile.discovered ? 1 : 0;
    }
    this.revealActive = false;

    // ---- visited props ----
    for (let i = 0; i < CELLS; i++) {
      if (this.visitedFlags[i] === 1) this.createPropForTile(tiles[i], i, run, true);
    }

    // ---- current-tile highlight ring ----
    const hb = new ColoredMeshBuilder();
    const hRing = new THREE.RingGeometry(0.86, 0.98, 8, 1, Math.PI / 8);
    hb.add(hRing, pal.accent, 0, 0.036, 0, -Math.PI / 2, 0, 0);
    hRing.dispose();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      const chevron = makeFlat(new THREE.OctahedronGeometry(0.075, 0));
      hb.add(chevron, pal.light, Math.cos(a) * 1.02, 0.04, Math.sin(a) * 1.02, 0, 0, a, 1.1, 0.22, 1.7);
      chevron.dispose();
    }
    const hGeo = hb.buildGeometry();
    if (hGeo) {
      hGeo.computeBoundingSphere();
      const hMesh = new THREE.Mesh(hGeo, this.highlightMat);
      hMesh.name = 'DungeonTileHighlight';
      hMesh.position.set(tileX(run.playerTile), 0, tileZ(run.playerTile));
      hMesh.frustumCulled = false;
      group.add(hMesh);
      this.highlightMesh = hMesh;
    }

    // ---- first write of instance matrices / colours for discovered tiles ----
    for (let i = 0; i < CELLS; i++) {
      if (this.discoveredFlags[i] === 0) continue;
      this.writeTileMatrices(i, 1);
      this.refreshTileTint(i);
    }
    floorMesh.instanceMatrix.needsUpdate = true;
    ringMesh.instanceMatrix.needsUpdate = true;
    wallMesh.instanceMatrix.needsUpdate = true;
    mistMesh.instanceMatrix.needsUpdate = true;
    if (floorMesh.instanceColor) floorMesh.instanceColor.needsUpdate = true;
    if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;
  }

  private syncTiles(run: DungeonRunState, floorState: DungeonFloorState): void {
    const tiles = floorState.tiles;
    let floorDirty = false;
    let wallDirty = false;
    let mistDirty = false;

    for (let i = 0; i < CELLS; i++) {
      const tile = tiles[i];
      if (tile.discovered && this.discoveredFlags[i] === 0) {
        this.discoveredFlags[i] = 1;
        this.reveal[i] = 0.0001;
        this.revealActive = true;
        this.writeTileMatrices(i, 0.0001);
        this.refreshTileTint(i);
        floorDirty = true;
        wallDirty = true;
        mistDirty = true;
      }
      if (tile.visited && this.visitedFlags[i] === 0) {
        this.visitedFlags[i] = 1;
        this.refreshTileTint(i);
        this.writeMistOnly(i, 0);
        mistDirty = true;
        if (!this.props[i]) this.createPropForTile(tile, i, run, false);
      }
      if (tile.resolved !== (this.resolvedFlags[i] === 1)) {
        this.resolvedFlags[i] = tile.resolved ? 1 : 0;
        const prop = this.props[i];
        if (prop) this.applyResolved(prop, tile.resolved, false);
      }
    }

    if (floorDirty && this.floorMesh) this.floorMesh.instanceMatrix.needsUpdate = true;
    if (floorDirty && this.ringMesh) this.ringMesh.instanceMatrix.needsUpdate = true;
    if (floorDirty && this.ringMesh?.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;
    if (wallDirty && this.wallMesh) this.wallMesh.instanceMatrix.needsUpdate = true;
    if (mistDirty && this.mistMesh) this.mistMesh.instanceMatrix.needsUpdate = true;

    if (run.playerTile !== this.playerTile) {
      if (this.playerTile >= 0) {
        this.moveFromX = this.playerRoot.position.x;
        this.moveFromZ = this.playerRoot.position.z;
        this.moveToX = tileX(run.playerTile);
        this.moveToZ = tileZ(run.playerTile);
        this.moveT = 0;
      } else {
        this.playerRoot.position.set(tileX(run.playerTile), 0, tileZ(run.playerTile));
        this.moveT = 1;
      }
      this.playerTile = run.playerTile;
    }

    this.syncAuxiliary(run);
  }

  /** Rune-pillar / pip lights and pending-altar auras, diffed against cached signatures. */
  private syncAuxiliary(run: DungeonRunState): void {
    const trial = run.trial;
    for (let i = 0; i < CELLS; i++) {
      const prop = this.props[i];
      if (!prop) continue;
      if (prop.pips.length > 0) {
        let key: string;
        if (prop.resolved) key = 'resolved';
        else if (trial && trial.tileId === prop.tileId) key = `${trial.progress}|${trial.sequence.join(',')}`;
        else key = 'idle';
        if (key !== prop.pipKey) {
          prop.pipKey = key;
          this.applyPipColors(prop, trial);
        }
      }
      if (prop.type === 'altar') {
        const want = !prop.resolved && run.pendingAltarTile === prop.tileId;
        if (prop.pending !== want) {
          prop.pending = want;
          if (prop.aura) prop.aura.visible = want;
        }
      }
    }
  }

  private applyPipColors(prop: TileProp, trial: DungeonRunState['trial']): void {
    for (const pip of prop.pips) {
      let lit = prop.resolved;
      if (!lit && trial && trial.tileId === prop.tileId) {
        if (pip.slot >= 0) {
          lit = pip.slot < trial.progress;
        } else {
          for (let k = 0; k < trial.progress && k < trial.sequence.length; k++) {
            if (runeIndexOf(trial.sequence[k]) === pip.runeIndex) {
              lit = true;
              break;
            }
          }
        }
      }
      pip.mat.color.copy(pip.base).multiplyScalar(lit ? 1.28 : 0.16);
      pip.mesh.scale.setScalar(lit ? 1.16 : 0.78);
    }
  }

  private applyResolved(prop: TileProp, resolved: boolean, instant: boolean): void {
    prop.resolved = resolved;
    switch (prop.type) {
      case 'treasure':
        prop.lidTarget = resolved ? 1 : 0;
        if (instant) {
          prop.lidAngle = prop.lidTarget;
          if (prop.lid) prop.lid.rotation.x = -1.95 * (resolved ? 1 : 0);
          if (prop.glowMesh) prop.glowMesh.visible = resolved;
        }
        break;
      case 'moss':
        if (prop.glowMesh) prop.glowMesh.visible = !resolved;
        break;
      case 'lore':
        if (prop.floaters) prop.floaters.visible = !resolved;
        if (prop.aura) prop.aura.visible = resolved;
        break;
      case 'altar':
        if (prop.glowMesh) prop.glowMesh.visible = !resolved;
        if (prop.aura) prop.aura.visible = false;
        break;
      case 'relic':
        if (prop.floaters) prop.floaters.visible = !resolved;
        if (prop.aura) prop.aura.visible = resolved;
        break;
      default:
        break;
    }
  }

  // ============================================================ instance matrices ==

  private writeTileMatrices(tileId: number, scale: number): void {
    const fm = this.floorMesh;
    const rm = this.ringMesh;
    const wm = this.wallMesh;
    const mm = this.mistMesh;
    if (!fm || !rm || !wm || !mm) return;
    const x = tileX(tileId);
    const z = tileZ(tileId);

    if (scale <= 0) {
      this.m4.makeScale(0, 0, 0);
      fm.setMatrixAt(tileId, this.m4);
      rm.setMatrixAt(tileId, this.m4);
    } else {
      this.q4.identity();
      this.v3.set(x, 0, z);
      this.s3.setScalar(scale);
      this.m4.compose(this.v3, this.q4, this.s3);
      fm.setMatrixAt(tileId, this.m4);
      rm.setMatrixAt(tileId, this.m4);
    }

    for (let d = 0; d < 4; d++) {
      const edge = EDGE_DEFS[d];
      if ((this.links[tileId] & edge.bit) !== 0) continue;
      const idx = tileId * 4 + d;
      if (scale <= 0) {
        this.m4.makeScale(0, 0, 0);
      } else {
        this.v3.set(x + edge.dx * WALL_OFFSET, 0, z + edge.dz * WALL_OFFSET);
        this.q4.setFromAxisAngle(this.upAxis, edge.rot);
        this.s3.setScalar(scale);
        this.m4.compose(this.v3, this.q4, this.s3);
      }
      wm.setMatrixAt(idx, this.m4);
    }

    if (scale > 0 && this.discoveredFlags[tileId] === 1 && this.visitedFlags[tileId] === 0) {
      this.v3.set(x, 0.58, z);
      this.q4.setFromAxisAngle(this.upAxis, hash01(this.floorSeed ^ 0x9e37, tileId) * TAU);
      this.s3.setScalar(scale * 0.95);
      this.m4.compose(this.v3, this.q4, this.s3);
      mm.setMatrixAt(tileId, this.m4);
    } else {
      this.m4.makeScale(0, 0, 0);
      mm.setMatrixAt(tileId, this.m4);
    }
  }

  private writeMistOnly(tileId: number, scale: number): void {
    const mm = this.mistMesh;
    if (!mm) return;
    if (scale <= 0) this.m4.makeScale(0, 0, 0);
    else {
      this.v3.set(tileX(tileId), 0.58, tileZ(tileId));
      this.q4.setFromAxisAngle(this.upAxis, hash01(this.floorSeed ^ 0x9e37, tileId) * TAU);
      this.s3.setScalar(scale * 0.95);
      this.m4.compose(this.v3, this.q4, this.s3);
    }
    mm.setMatrixAt(tileId, this.m4);
  }

  private refreshTileTint(tileId: number): void {
    const fm = this.floorMesh;
    const rm = this.ringMesh;
    if (!fm || !rm) return;
    const visited = this.visitedFlags[tileId] === 1;
    const shade = 0.88 + 0.22 * hash01(this.floorSeed ^ 0x51a7, tileId);
    const f = visited ? shade : 0.7 * shade;
    this.colorTmp.setRGB(f * 1.02, f, f * 0.98);
    fm.setColorAt(tileId, this.colorTmp);
    const rb = visited ? 1 : 0.42;
    this.colorTmp.setRGB(rb, rb, rb);
    rm.setColorAt(tileId, this.colorTmp);
    if (fm.instanceColor) fm.instanceColor.needsUpdate = true;
    if (rm.instanceColor) rm.instanceColor.needsUpdate = true;
  }

  private updateReveal(step: number): void {
    if (!this.revealActive) return;
    let any = false;
    let allDone = true;
    let floorDirty = false;
    for (let i = 0; i < CELLS; i++) {
      const t = this.reveal[i];
      if (t <= 0 || t >= 1) continue;
      any = true;
      const nt = Math.min(1, t + step / REVEAL_TIME);
      this.reveal[i] = nt;
      if (nt < 1) allDone = false;
      const e = 1 - Math.pow(1 - nt, 3);
      this.writeTileMatrices(i, e);
      floorDirty = true;
    }
    if (floorDirty) {
      if (this.floorMesh) this.floorMesh.instanceMatrix.needsUpdate = true;
      if (this.ringMesh) this.ringMesh.instanceMatrix.needsUpdate = true;
      if (this.wallMesh) this.wallMesh.instanceMatrix.needsUpdate = true;
      if (this.mistMesh) this.mistMesh.instanceMatrix.needsUpdate = true;
    }
    this.revealActive = any && !allDone;
  }

  // ================================================================ frame update ==

  private updateBackground(t: number): void {
    if (this.backdropMat) this.backdropMat.uniforms.uTime.value = t;
    for (const s of this.bgSpinners) {
      s.obj.rotation[s.axis] = s.base + t * s.speed;
    }
    for (const s of this.bgSways) {
      s.obj.rotation[s.axis] = s.base + Math.sin(t * s.speed + s.phase) * s.amp;
    }
    for (const b of this.bgBobs) {
      b.obj.position.y = b.baseY + Math.sin(t * b.speed + b.phase) * b.amp;
    }
    for (const r of this.bgRipples) {
      const u = (((t * r.speed + r.phase) % 1) + 1) % 1;
      const s = lerp(r.minScale, r.maxScale, u);
      r.mesh.scale.set(s, s, 1);
      r.mat.opacity = (1 - u) * r.opacity;
    }
    for (const p of this.bgPulseMats) {
      p.mat.opacity = p.base + p.amp * Math.sin(t * p.speed + p.phase);
    }
    for (const d of this.dustLayers) {
      this.updateDust(d, t);
    }
  }

  private updateDust(layer: DustLayer, t: number): void {
    const attr = layer.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const count = layer.activeCount;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const cyc = (((t * layer.speed[i] + layer.phase[i]) % 1) + 1) % 1;
      arr[i3] = layer.base[i3] + Math.sin(t * 0.42 + layer.phase[i] * 5.1) * layer.drift;
      arr[i3 + 1] = layer.base[i3 + 1] + cyc * layer.rise;
      arr[i3 + 2] = layer.base[i3 + 2] + Math.cos(t * 0.37 + layer.phase[i] * 4.3) * layer.drift;
    }
    attr.needsUpdate = true;
  }

  private updateProps(t: number, step: number): void {
    for (let i = 0; i < CELLS; i++) {
      const p = this.props[i];
      if (!p) continue;
      if (p.appear < 1) {
        p.appear = Math.min(1, p.appear + step / 0.28);
        const e = 1 - Math.pow(1 - p.appear, 3);
        p.group.scale.setScalar(0.7 + 0.3 * e);
      }
      if (p.lid) {
        if (p.lidAngle !== p.lidTarget) {
          const dv = step / 0.32;
          p.lidAngle = p.lidTarget > p.lidAngle
            ? Math.min(p.lidTarget, p.lidAngle + dv)
            : Math.max(p.lidTarget, p.lidAngle - dv);
          const e = 1 - Math.pow(1 - p.lidAngle, 2);
          p.lid.rotation.x = -1.95 * e;
          if (p.glowMesh) p.glowMesh.visible = p.lidAngle > 0.04;
        }
      }
      if (p.floaters) {
        p.floaters.position.y = p.floatBaseY + Math.sin(t * p.floatSpeed + p.floatPhase) * p.floatAmp;
        p.floaters.rotation.y = t * p.floatSpin + p.floatPhase;
      }
      if (p.spin) {
        p.spin.rotation.y = t * p.spinSpeed + p.floatPhase;
      }
      if (p.glowMesh && p.glowPulse > 0) {
        const k = 1 + p.glowPulse * Math.sin(t * 2.1 + p.floatPhase);
        p.glowMesh.scale.setScalar(k);
      }
      if (p.beam) {
        p.beam.rotation.y = t * 0.12 + p.floatPhase;
        const bs = 1 + 0.06 * Math.sin(t * 0.9 + p.floatPhase);
        p.beam.scale.set(bs, 1, bs);
      }
    }
  }

  private updatePlayer(step: number, t: number): void {
    const root = this.playerRoot;
    if (this.playerAppear < 1) {
      this.playerAppear = Math.min(1, this.playerAppear + step / 0.34);
      const e = 1 - Math.pow(1 - this.playerAppear, 3);
      root.scale.setScalar(Math.max(0.001, e));
      if (this.playerAppear >= 1) root.scale.setScalar(1);
    }

    if (this.moveT < 1) {
      this.moveT = Math.min(1, this.moveT + step / MOVE_TIME);
      const mt = this.moveT;
      const sm = mt * mt * (3 - 2 * mt);
      root.position.x = lerp(this.moveFromX, this.moveToX, sm);
      root.position.z = lerp(this.moveFromZ, this.moveToZ, sm);
      root.position.y = Math.sin(Math.PI * mt) * 0.55;
      if (mt >= 1) {
        root.position.set(this.moveToX, 0, this.moveToZ);
        this.landBounce = 1;
      }
    } else {
      root.position.y = 0;
    }

    if (this.landBounce > 0) {
      this.landBounce = Math.max(0, this.landBounce - step / 0.28);
    }

    const breath = Math.sin(t * 1.7) * 0.014;
    const air = this.moveT < 1 ? Math.sin(Math.PI * this.moveT) : 0;
    const squash = this.landBounce > 0 ? Math.sin(this.landBounce * Math.PI) * 0.09 : 0;
    this.playerBody.scale.set(
      1 + squash * 0.5 - breath * 0.3,
      1 - squash + breath + air * 0.05,
      1 + squash * 0.5 - breath * 0.3,
    );

    this.lanternRig.rotation.z = -0.14 + Math.sin(t * 1.8) * 0.045 - air * 0.06;
    this.lanternRig.rotation.x = Math.sin(t * 1.35 + 0.5) * 0.035 + air * 0.05;
    this.lanternPendulum.rotation.z = Math.sin(t * 2.15 + 0.6) * 0.12 - air * 0.18;
    this.lanternPendulum.rotation.x = Math.sin(t * 1.7 + 1.1) * 0.06;
    this.lanternLight.intensity = 8 + 1.25 * Math.sin(t * 2.3) + 0.55 * Math.sin(t * 5.1);
  }

  private updateHighlight(step: number, t: number): void {
    const hm = this.highlightMesh;
    if (!hm) return;
    hm.position.x = damp(hm.position.x, this.playerRoot.position.x, 14, step);
    hm.position.z = damp(hm.position.z, this.playerRoot.position.z, 14, step);
    hm.rotation.y = t * 0.45;
    const s = 1 + 0.035 * Math.sin(t * 2.1);
    hm.scale.set(s, 1, s);
    if (this.highlightMat) this.highlightMat.opacity = 0.68 + 0.22 * Math.sin(t * 2.3 + 0.4);
  }

  private updateAtmosphere(t: number): void {
    if (this.mistMat) this.mistMat.opacity = 0.125 + 0.035 * Math.sin(t * 1.1);
    this.glowMat.color.setScalar(1.26 + 0.06 * Math.sin(t * 1.6));
  }

  private updateCamera(step: number, snap = false): void {
    const px = this.playerRoot.position.x;
    const pz = this.playerRoot.position.z;
    if (snap) {
      this.camTargetX = px;
      this.camTargetZ = pz;
    } else {
      this.camTargetX = damp(this.camTargetX, px, 6, step);
      this.camTargetZ = damp(this.camTargetZ, pz, 6, step);
    }
    const aspect = this.camera.aspect;
    this.camTargetY = aspect < 0.85 ? 1.05 : 0.4;
    const portrait = aspect < 1 ? Math.min(1.65, 1 / Math.pow(aspect, 0.45)) : 1;
    const dist = BASE_CAMERA_DISTANCE * portrait;
    const pitch = CAMERA_PITCH;
    this.camera.position.set(
      this.camTargetX,
      this.camTargetY + Math.sin(pitch) * dist,
      this.camTargetZ + Math.cos(pitch) * dist,
    );
    this.camera.lookAt(this.camTargetX, this.camTargetY, this.camTargetZ);
  }

  private refreshAspectFromWindow(): void {
    if (typeof window === 'undefined') return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w <= 0 || h <= 0) return;
    const aspect = w / h;
    if (Math.abs(aspect - this.camera.aspect) > 0.001) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
  }

  private applyQuality(): void {
    const low = this.lowQuality;
    for (const r of this.rangeLayers) r.geometry.setDrawRange(0, low ? r.low : r.full);
    for (const d of this.dustLayers) d.activeCount = low ? d.lowCount : d.fullCount;
    if (this.bgExtraGroup) this.bgExtraGroup.visible = !low;
  }

  // ================================================================== cleanup ==

  private disposeMaterial(mat: THREE.Material): void {
    const m = mat as THREE.Material & {
      map?: THREE.Texture | null;
      alphaMap?: THREE.Texture | null;
      emissiveMap?: THREE.Texture | null;
      gradientMap?: THREE.Texture | null;
    };
    for (const tex of [m.map, m.alphaMap, m.emissiveMap, m.gradientMap]) {
      if (tex && !this.keepTextures.has(tex)) tex.dispose();
    }
    mat.dispose();
  }

  private disposeGroupTree(root: THREE.Object3D): void {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
        if (obj.geometry) geometries.add(obj.geometry);
        const mat = obj.material;
        if (Array.isArray(mat)) {
          for (const entry of mat) materials.add(entry);
        } else if (mat) {
          materials.add(mat);
        }
      }
    });
    for (const geo of geometries) geo.dispose();
    for (const mat of materials) {
      if (this.sharedMaterials.has(mat)) continue;
      this.disposeMaterial(mat);
    }
  }

  // ============================================================ geometry helpers ==

  private addPart(
    builder: ColoredMeshBuilder,
    geo: THREE.BufferGeometry,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ): void {
    builder.add(geo, color, x, y, z, rx, ry, rz, sx, sy, sz);
    geo.dispose();
  }

  private addBox(
    builder: ColoredMeshBuilder,
    color: number,
    w: number,
    h: number,
    d: number,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.addPart(builder, new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
  }

  private addCyl(
    builder: ColoredMeshBuilder,
    color: number,
    rTop: number,
    rBottom: number,
    h: number,
    seg: number,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.addPart(builder, new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1), color, x, y, z, rx, ry, rz);
  }

  private addCone(
    builder: ColoredMeshBuilder,
    color: number,
    r: number,
    h: number,
    seg: number,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.addPart(builder, new THREE.ConeGeometry(r, h, seg, 1), color, x, y, z, rx, ry, rz);
  }

  /** Flat-shaded unit icosahedron, scaled/rotated into place. */
  private flatIco(
    builder: ColoredMeshBuilder,
    color: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    const geo = makeFlat(new THREE.IcosahedronGeometry(1, 0));
    this.addPart(builder, geo, color, x, y, z, rx, ry, rz, sx, sy, sz);
  }

  /** Flat-shaded unit octahedron (crystals, gems, floating chips). */
  private flatOcta(
    builder: ColoredMeshBuilder,
    color: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    const geo = makeFlat(new THREE.OctahedronGeometry(1, 0));
    this.addPart(builder, geo, color, x, y, z, rx, ry, rz, sx, sy, sz);
  }

  /** Tapered cylinder between two arbitrary points (roots, poles, staffs). */
  private addBar(
    builder: ColoredMeshBuilder,
    color: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    r0: number,
    r1: number,
    radial = 6,
  ): void {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.0001) return;
    const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
    const quat = new THREE.Quaternion().setFromUnitVectors(this.upAxis, dir);
    const geo = new THREE.CylinderGeometry(r1, r0, len, radial, 1);
    this.v3.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    this.s3.set(1, 1, 1);
    this.m4.compose(this.v3, quat, this.s3);
    builder.addMatrix(geo, color, this.m4);
    geo.dispose();
  }

  private addRootCurve(
    builder: ColoredMeshBuilder,
    pts: [number, number, number][],
    colors: number[],
    r0: number,
    r1: number,
  ): void {
    const vectors = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(vectors, false, 'catmullrom', 0.5);
    const segs = 10;
    let prev = curve.getPoint(0);
    for (let i = 1; i <= segs; i++) {
      const cur = curve.getPoint(i / segs);
      const ra = lerp(r0, r1, (i - 1) / segs);
      const rb = lerp(r0, r1, i / segs);
      this.addBar(builder, colors[(i - 1) % colors.length], prev.x, prev.y, prev.z, cur.x, cur.y, cur.z, ra, rb, 6);
      if (i % 3 === 0) {
        this.flatIco(builder, colors[i % colors.length], cur.x, cur.y, cur.z, rb * 1.08, rb * 1.08, rb * 1.08, 0.3, i, 0.2);
      }
      prev = cur;
    }
  }

  private addDustLayer(
    group: THREE.Group,
    opts: {
      count: number;
      lowCount: number;
      colors: number[];
      cx: number;
      cz: number;
      spreadX: number;
      spreadZ: number;
      yMin: number;
      yMax: number;
      rise: number;
      drift: number;
      speedMin: number;
      speedMax: number;
      size: number;
      opacity: number;
      seed: number;
    },
  ): void {
    const pos = new Float32Array(opts.count * 3);
    const col = new Float32Array(opts.count * 3);
    const base = new Float32Array(opts.count * 3);
    const phase = new Float32Array(opts.count);
    const speed = new Float32Array(opts.count);
    const swatches = opts.colors.map((c) => new THREE.Color(c));
    for (let i = 0; i < opts.count; i++) {
      const h1 = hash01(opts.seed, i * 6);
      const h2 = hash01(opts.seed, i * 6 + 1);
      const h3 = hash01(opts.seed, i * 6 + 2);
      const h4 = hash01(opts.seed, i * 6 + 3);
      const h5 = hash01(opts.seed, i * 6 + 4);
      const h6 = hash01(opts.seed, i * 6 + 5);
      const x = opts.cx + (h1 - 0.5) * opts.spreadX;
      const y = lerp(opts.yMin, opts.yMax, h2);
      const z = opts.cz + (h3 - 0.5) * opts.spreadZ;
      base[i * 3] = x;
      base[i * 3 + 1] = y;
      base[i * 3 + 2] = z;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      phase[i] = h4;
      speed[i] = lerp(opts.speedMin, opts.speedMax, h5);
      const c = swatches[Math.min(swatches.length - 1, Math.floor(h6 * swatches.length))];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size: opts.size,
      map: this.dotTexture,
      transparent: true,
      opacity: opts.opacity,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    const points = new THREE.Points(geo, mat);
    points.name = 'DungeonDust';
    points.frustumCulled = false;
    if (this.lowQuality) geo.setDrawRange(0, opts.lowCount);
    group.add(points);
    this.dustLayers.push({
      points,
      base,
      phase,
      speed,
      rise: opts.rise,
      drift: opts.drift,
      activeCount: this.lowQuality ? opts.lowCount : opts.count,
      fullCount: opts.count,
      lowCount: opts.lowCount,
    });
    this.rangeLayers.push({ geometry: geo, full: opts.count, low: opts.lowCount });
  }

  private buildBackdrop(theme: number, pal: DungeonFloorPalette): THREE.Mesh {
    const geo = new THREE.CircleGeometry(58, 56);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      vertexShader: BACKDROP_VERTEX,
      fragmentShader: BACKDROP_FRAGMENT,
      uniforms: {
        uDeep: { value: new THREE.Color(pal.water) },
        uGlow: { value: new THREE.Color(pal.ring) },
        uWarm: { value: new THREE.Color(pal.accent) },
        uTime: { value: 0 },
        uTheme: { value: theme },
      },
      fog: false,
      depthWrite: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'DungeonBackdrop';
    mesh.position.y = -1.35;
    mesh.renderOrder = -2;
    this.backdropMat = mat;
    return mesh;
  }

  // ================================================================== backgrounds ==

  private buildBackground(def: DungeonFloorDef): THREE.Group {
    const group = new THREE.Group();
    group.name = `DungeonBackground${def.index}`;
    this.backdropMat = null;
    this.bgExtraGroup = null;
    if (def.index === 1) this.buildTideBackground(group, def.palette);
    else if (def.index === 2) this.buildRootBackground(group, def.palette);
    else this.buildStarBackground(group, def.palette);
    return group;
  }

  private buildTideBackground(group: THREE.Group, pal: DungeonFloorPalette): void {
    group.add(this.buildBackdrop(0, pal));

    const ruins = new ColoredMeshBuilder();
    const addArch = (
      cx: number,
      cz: number,
      yaw: number,
      r: number,
      top: number,
      c1: number,
      c2: number,
    ): void => {
      const bottom = -1.26;
      const centerY = top - r;
      const postH = centerY - bottom;
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      for (const side of [-1, 1] as const) {
        const px = cx + cy * r * side;
        const pz = cz - sy * r * side;
        this.addBox(ruins, c1, 0.56, postH, 0.7, px, bottom + postH / 2, pz, 0, yaw, 0);
        this.addBox(ruins, c2, 0.72, 0.2, 0.84, px, bottom + postH - 0.1, pz, 0, yaw, 0);
        this.addBox(ruins, c1, 0.82, 0.3, 0.94, px, bottom + 0.15, pz, 0, yaw, 0);
      }
      this.addPart(ruins, new THREE.TorusGeometry(r, 0.3, 6, 24, Math.PI), c1, cx, centerY, cz, 0, yaw, 0);
      this.addBox(ruins, c2, 0.8, 0.42, 0.82, cx, top + 0.28, cz, 0, yaw, 0);
      this.addBox(ruins, c1, 0.5, 0.26, 0.7, cx, top + 0.62, cz, 0, yaw, 0);
    };
    addArch(-9.6, -10.5, 0.32, 2.7, 3.2, 0x2c475a, 0x3f6074);
    addArch(9.8, -11.8, -0.28, 3.0, 3.7, 0x2c475a, 0x3f6074);
    addArch(-13.8, -1.6, 1.15, 2.4, 2.8, 0x294355, 0x38586b);
    addArch(13.6, 0.8, -1.05, 2.6, 3.0, 0x294355, 0x38586b);
    addArch(-4.6, -15.5, 0.05, 2.2, 2.6, 0x243d4e, 0x335364);

    const rubble: [number, number, number, number, number][] = [
      [-7.4, -8.0, 1.4, 0.5, 1.0],
      [6.6, -8.3, 1.1, 0.42, 0.9],
      [-11.6, 3.0, 1.6, 0.55, 1.2],
      [11.2, 4.3, 1.3, 0.5, 1.0],
      [-1.8, -12.5, 1.7, 0.6, 1.3],
      [2.6, 6.4, 1.2, 0.42, 0.9],
    ];
    rubble.forEach(([x, z, sx, sy, sz], i) => {
      this.flatIco(ruins, i % 2 === 0 ? 0x2a4353 : 0x345062, x, -1.0, z, sx, sy, sz, 0, i * 0.9, 0.1);
    });

    const lx = 9.8;
    const lz = -15.8;
    this.flatIco(ruins, 0x203846, lx, -1.05, lz, 3.2, 1.5, 2.9, 0, 0.3, 0.1);
    this.addCyl(ruins, 0x3a5563, 0.55, 0.9, 5.2, 10, lx, 2.2, lz);
    this.addCyl(ruins, 0x8da19f, 0.82, 0.86, 0.32, 10, lx, 1.45, lz);
    this.addCyl(ruins, 0x8da19f, 0.66, 0.72, 0.3, 10, lx, 3.35, lz);
    this.addCyl(ruins, 0x2c4756, 0.83, 0.62, 0.24, 10, lx, 4.95, lz);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      this.addBox(ruins, 0x6e8488, 0.07, 0.34, 0.07, lx + Math.cos(a) * 0.72, 5.2, lz + Math.sin(a) * 0.72);
    }
    this.addCone(ruins, 0x2a4453, 0.72, 0.72, 8, lx, 5.63, lz);
    this.flatIco(ruins, 0x8c9e9c, lx, 6.04, lz, 0.11, 0.13, 0.11);

    const ruinsMesh = ruins.build(this.bgFlatMat);
    if (ruinsMesh) {
      ruinsMesh.name = 'TideRuins';
      group.add(ruinsMesh);
    }

    const gl = new ColoredMeshBuilder();
    this.flatIco(gl, 0xfff0c0, lx, 5.23, lz, 0.32, 0.4, 0.32);
    this.addPart(gl, new THREE.TorusGeometry(0.38, 0.055, 5, 14), 0xffd890, lx, 5.23, lz, Math.PI / 2);
    for (const [gx, gy, gz] of [
      [-9.6, 3.75, -10.5],
      [9.8, 4.25, -11.8],
      [-13.8, 3.3, -1.6],
      [13.6, 3.5, 0.8],
      [-4.6, 3.1, -15.5],
    ] as [number, number, number][]) {
      this.flatOcta(gl, 0xffd691, gx, gy, gz, 0.085, 0.13, 0.085, 0, 0.7, 0.2);
    }
    for (const [gx, gy, gz] of [
      [-11.2, 0.25, -6.2],
      [10.6, 0.25, -4.2],
      [-8.2, 0.25, 3.2],
      [7.4, 0.25, 5.1],
    ] as [number, number, number][]) {
      this.flatOcta(gl, 0x9ff3ee, gx, gy, gz, 0.08, 0.12, 0.08, 0, 0.2, 0.4);
    }
    const glowMesh = gl.build(this.glowMat);
    if (glowMesh) {
      glowMesh.name = 'TideRuinsGlow';
      group.add(glowMesh);
    }

    // Sweeping lighthouse beam — twin cones merged into a single additive draw.
    const beamBuilder = new ColoredMeshBuilder();
    for (const s of [-1, 1] as const) {
      this.addPart(beamBuilder, new THREE.ConeGeometry(1.9, 22, 12, 1, true), 0xffffff, s * 11, 0, 0, 0, 0, s * (Math.PI / 2));
    }
    const beamGeometry = beamBuilder.buildGeometry();
    if (beamGeometry) {
      beamGeometry.computeBoundingSphere();
      const beamMat = new THREE.MeshBasicMaterial({
        color: pal.glow,
        transparent: true,
        opacity: 0.12,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        fog: false,
      });
      const beam = new THREE.Mesh(beamGeometry, beamMat);
      beam.name = 'TideLighthouseBeam';
      const pivot = new THREE.Group();
      pivot.position.set(lx, 5.05, lz);
      pivot.rotation.y = 0.6;
      pivot.add(beam);
      group.add(pivot);
      this.bgSpinners.push({ obj: pivot, axis: 'y', speed: 0.2, base: 0.6 });
      this.bgPulseMats.push({ mat: beamMat, base: 0.115, amp: 0.025, speed: 0.8, phase: 0.4 });
    }

    // Three expanding water ripples.
    const rippleGeo = new THREE.RingGeometry(0.9, 0.98, 48);
    const ripplePos: [number, number, number][] = [
      [-5.4, -2.8, 0.05],
      [4.8, 1.0, 0.42],
      [0.4, -6.2, 0.74],
    ];
    ripplePos.forEach(([cx, cz, phase], i) => {
      const mat = new THREE.MeshBasicMaterial({
        color: pal.ring,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(rippleGeo, mat);
      mesh.name = `TideRipple${i}`;
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(cx, -1.28 + i * 0.002, cz);
      group.add(mesh);
      this.bgRipples.push({ mesh, mat, phase, speed: 0.14 + i * 0.015, minScale: 0.55, maxScale: 4.6, opacity: 0.34 });
    });

    this.addDustLayer(group, {
      count: 36,
      lowCount: 7,
      colors: [pal.particleA, pal.ring, 0xbff7f0],
      cx: 0,
      cz: -0.5,
      spreadX: 19,
      spreadZ: 17,
      yMin: 0.8,
      yMax: 5.6,
      rise: 1.6,
      drift: 0.32,
      speedMin: 0.015,
      speedMax: 0.04,
      size: 0.28,
      opacity: 0.85,
      seed: 0x7a11,
    });
    this.addDustLayer(group, {
      count: 20,
      lowCount: 4,
      colors: [pal.particleB, pal.accent, 0xffe7b0],
      cx: -0.5,
      cz: -2.0,
      spreadX: 16,
      spreadZ: 13,
      yMin: 0.7,
      yMax: 4.2,
      rise: 1.3,
      drift: 0.26,
      speedMin: 0.012,
      speedMax: 0.034,
      size: 0.24,
      opacity: 0.8,
      seed: 0x7a12,
    });

    // Optional far tide-lantern cluster (hidden on low quality).
    const extra = new THREE.Group();
    extra.name = 'TideBackgroundExtra';
    const eb = new ColoredMeshBuilder();
    for (const [ex, ey, ez] of [
      [-12.0, 2.1, -8.8],
      [12.4, 2.4, -7.6],
      [-3.4, 4.9, -14.6],
      [4.2, 4.4, -14.2],
    ] as [number, number, number][]) {
      this.flatOcta(eb, ey > 4 ? 0xffdf9b : 0x9deee8, ex, ey, ez, 0.11, 0.18, 0.11, 0, ex * 0.3, 0.2);
    }
    const eMesh = eb.build(this.glowMat);
    if (eMesh) extra.add(eMesh);
    group.add(extra);
    this.bgExtraGroup = extra;
  }

  private buildRootBackground(group: THREE.Group, pal: DungeonFloorPalette): void {
    group.add(this.buildBackdrop(1, pal));

    const roots = new ColoredMeshBuilder();
    const rootPaths: [number, number, number][][] = [
      [[-13.2, -1.3, -11.2], [-11.6, 1.6, -9.8], [-9.0, 5.4, -8.8], [-10.2, 9.2, -5.0], [-13.0, 11.0, 0.2]],
      [[12.8, -1.3, -10.6], [10.8, 1.4, -9.2], [9.0, 5.0, -7.8], [10.8, 9.0, -4.2], [13.0, 10.6, 1.6]],
      [[-13.2, -1.3, 6.6], [-12.0, 2.0, 4.4], [-9.8, 5.0, 2.4], [-11.4, 8.8, -1.6], [-13.0, 9.8, -6.4]],
      [[13.0, -1.3, 7.2], [12.0, 2.2, 4.8], [9.8, 5.4, 1.8], [11.4, 8.4, -2.0], [13.0, 9.4, -6.6]],
      [[-5.2, -1.3, -15.4], [-3.4, 2.8, -14.4], [0.0, 6.8, -15.2], [4.4, 9.8, -14.0]],
    ];
    const rootCols = [0x3b3a2a, 0x484a31, 0x34392b];
    for (const path of rootPaths) this.addRootCurve(roots, path, rootCols, 0.86, 0.34);
    const twigs: [number, number, number][][] = [
      [[-12.4, -1.2, 9.0], [-11.6, 1.8, 7.2], [-12.6, 4.8, 5.4]],
      [[12.2, -1.2, 9.2], [11.6, 2.0, 7.0], [12.6, 4.4, 5.2]],
      [[-14.6, -1.2, -5.0], [-14.0, 2.6, -4.0], [-14.5, 5.6, -1.2]],
      [[14.6, -1.2, -5.0], [14.0, 2.6, -4.0], [14.5, 5.6, -1.2]],
    ];
    for (const path of twigs) this.addRootCurve(roots, path, [0x40422e, 0x363b29], 0.42, 0.16);
    const rootsMesh = roots.build(this.bgFlatMat);
    if (rootsMesh) {
      rootsMesh.name = 'RootLibraryRoots';
      group.add(rootsMesh);
    }

    const moss = new ColoredMeshBuilder();
    const mossSpots: [number, number, number][] = [
      [-11.8, 0.2, -9.2],
      [10.9, 0.2, -8.6],
      [-11.2, 0.2, 5.6],
      [11.0, 0.2, 6.2],
      [-3.4, 0.2, -13.4],
    ];
    mossSpots.forEach(([x, y, z], i) => {
      this.flatIco(moss, i % 2 ? 0x4e6c45 : 0x486344, x, y, z, 1.5, 0.35, 1.2, 0, i * 0.8, 0);
    });
    const mossMesh = moss.build(this.bgFlatMat);
    if (mossMesh) {
      mossMesh.name = 'RootLibraryMoss';
      group.add(mossMesh);
    }

    const gl = new ColoredMeshBuilder();
    const lampSpots: [number, number, number][] = [
      [-8.4, 7.4, -7.4],
      [8.6, 6.6, -6.2],
      [-11.4, 5.9, 2.8],
      [11.6, 5.6, 3.2],
      [-2.2, 8.3, -11.8],
      [4.6, 8.8, -12.4],
    ];
    lampSpots.forEach(([x, y, z], i) => {
      this.flatIco(gl, i % 2 === 0 ? 0xffd58c : 0xffe6ab, x, y, z, 0.17, 0.23, 0.17);
      this.addPart(gl, new THREE.TorusGeometry(0.22, 0.025, 5, 14), 0xe7bd72, x, y, z, Math.PI / 2);
    });
    const glMesh = gl.build(this.glowMat);
    if (glMesh) {
      glMesh.name = 'RootLibraryLamps';
      group.add(glMesh);
    }

    const pageMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.bgPulseMats.push({ mat: pageMat, base: 0.84, amp: 0.05, speed: 1.05, phase: 0.3 });
    const pageCols = [0xf2deb0, 0xe6d29c, 0xcfdfb3, 0xf7e8c2, 0xd9caa4, 0xe9d5a6];
    const makePages = (cx: number, cy: number, cz: number, dir: number, seed: number): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(cx, cy, cz);
      const pb = new ColoredMeshBuilder();
      for (let i = 0; i < 5; i++) {
        const h = hash01(seed, i * 3);
        const w = 0.48 + h * 0.16;
        const hh = 0.62 + h * 0.12;
        const geo = new THREE.PlaneGeometry(w, hh, 1, 1);
        this.addPart(
          pb,
          geo,
          pageCols[(i + seed) % pageCols.length],
          dir * (0.25 + h * 2.0),
          -i * 0.22 + h * 0.35,
          (h - 0.5) * 1.7,
          0,
          0.35 + h * 0.55,
          (h - 0.5) * 0.28,
        );
      }
      const mesh = pb.build(pageMat);
      if (mesh) pivot.add(mesh);
      return pivot;
    };
    const pagesL = makePages(-8.0, 5.9, -3.2, 1, 3);
    group.add(pagesL);
    this.bgSways.push({ obj: pagesL, axis: 'z', amp: 0.055, speed: 0.62, phase: 0.4, base: 0 });

    const extra = new THREE.Group();
    extra.name = 'RootBackgroundExtra';
    const pagesR = makePages(8.0, 5.5, -1.6, -1, 6);
    extra.add(pagesR);
    this.bgSways.push({ obj: pagesR, axis: 'z', amp: 0.05, speed: 0.55, phase: 2.2, base: 0 });

    const strandSpecs: [number, number, number, number][] = [
      [-7.4, 8.2, -6.4, 1],
      [8.2, 7.8, -5.4, -1],
    ];
    strandSpecs.forEach(([sx, sy, sz, dir], i) => {
      const pivot = new THREE.Group();
      pivot.position.set(sx, sy, sz);
      const sb = new ColoredMeshBuilder();
      this.addBar(sb, 0x46442e, 0, 0, 0, dir * 0.3, -1.8, 0.12, 0.075, 0.045, 5);
      this.addBar(sb, 0x3c3e2b, dir * 0.3, -1.8, 0.12, dir * 0.15, -3.3, 0.3, 0.045, 0.02, 5);
      this.flatIco(sb, 0x56704a, dir * 0.2, -1.8, 0.2, 0.2, 0.13, 0.2, 0.3, i, 0.2);
      this.flatOcta(sb, 0x99e6a0, dir * 0.12, -3.35, 0.3, 0.06, 0.11, 0.06, 0.2, i * 0.6, 0.1);
      const sm = sb.build(this.bgFlatMat);
      if (sm) pivot.add(sm);
      extra.add(pivot);
      this.bgSways.push({ obj: pivot, axis: 'z', amp: 0.07, speed: 0.48 + i * 0.07, phase: i * 1.4, base: 0 });
    });
    group.add(extra);
    this.bgExtraGroup = extra;

    this.addDustLayer(group, {
      count: 32,
      lowCount: 6,
      colors: [pal.particleB, pal.accent, 0xffe1a2],
      cx: 0,
      cz: -1.0,
      spreadX: 18,
      spreadZ: 16,
      yMin: 0.8,
      yMax: 5.2,
      rise: 1.5,
      drift: 0.28,
      speedMin: 0.014,
      speedMax: 0.038,
      size: 0.26,
      opacity: 0.85,
      seed: 0x7b21,
    });
    this.addDustLayer(group, {
      count: 20,
      lowCount: 4,
      colors: [pal.particleA, pal.glow, 0xc7f2b3],
      cx: -0.5,
      cz: 1.5,
      spreadX: 17,
      spreadZ: 14,
      yMin: 0.6,
      yMax: 3.8,
      rise: 1.1,
      drift: 0.34,
      speedMin: 0.012,
      speedMax: 0.03,
      size: 0.24,
      opacity: 0.8,
      seed: 0x7b22,
    });
  }

  private buildStarBackground(group: THREE.Group, pal: DungeonFloorPalette): void {
    group.add(this.buildBackdrop(2, pal));

    const domeGeo = new THREE.SphereGeometry(64, 24, 14);
    const posAttr = domeGeo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const cLow = new THREE.Color(pal.wall).multiplyScalar(0.68);
    const cHigh = new THREE.Color(pal.fog).multiplyScalar(0.6);
    for (let i = 0; i < posAttr.count; i++) {
      const k = smoothstep(0.05, 0.92, posAttr.getY(i) / 64);
      this.colorTmp.copy(cLow).lerp(cHigh, k);
      colors[i * 3] = this.colorTmp.r;
      colors[i * 3 + 1] = this.colorTmp.g;
      colors[i * 3 + 2] = this.colorTmp.b;
    }
    domeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const domeMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.name = 'StarDome';
    dome.renderOrder = -6;
    group.add(dome);

    const starCount = 110;
    const sPos = new Float32Array(starCount * 3);
    const sCol = new Float32Array(starCount * 3);
    const starA = new THREE.Color(pal.light);
    const starB = new THREE.Color(pal.particleB);
    const starC = new THREE.Color(0xffffff);
    for (let i = 0; i < starCount; i++) {
      const h1 = hash01(0x7c31, i * 4);
      const h2 = hash01(0x7c31, i * 4 + 1);
      const h3 = hash01(0x7c31, i * 4 + 2);
      const h4 = hash01(0x7c31, i * 4 + 3);
      const az = h1 * TAU;
      const el = 0.08 + h2 * 1.25;
      const r = 42 + h3 * 16;
      sPos[i * 3] = Math.cos(az) * Math.cos(el) * r;
      sPos[i * 3 + 1] = Math.sin(el) * r;
      sPos[i * 3 + 2] = Math.sin(az) * Math.cos(el) * r - 2;
      const c = h4 < 0.45 ? starA : h4 < 0.82 ? starB : starC;
      sCol[i * 3] = c.r;
      sCol[i * 3 + 1] = c.g;
      sCol[i * 3 + 2] = c.b;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.55,
      map: this.dotTexture,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
      fog: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    stars.name = 'Starfield';
    stars.frustumCulled = false;
    const starLow = 24;
    if (this.lowQuality) starGeo.setDrawRange(0, starLow);
    group.add(stars);
    this.rangeLayers.push({ geometry: starGeo, full: starCount, low: starLow });
    this.bgPulseMats.push({ mat: starMat, base: 0.88, amp: 0.12, speed: 0.85, phase: 0.2 });

    const trailMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    });
    const trailSpecs: {
      r: number;
      tube: number;
      px: number;
      py: number;
      pz: number;
      tilt: number;
      tiltY: number;
      speed: number;
      cA: number;
      cB: number;
    }[] = [
      { r: 9.4, tube: 0.052, px: 0, py: 4.4, pz: -6.5, tilt: 1.08, tiltY: 0.3, speed: 0.11, cA: pal.particleA, cB: pal.accent },
      { r: 6.3, tube: 0.04, px: 0.6, py: 5.8, pz: -4.6, tilt: 0.82, tiltY: -0.5, speed: -0.16, cA: pal.particleB, cB: pal.ring },
    ];
    trailSpecs.forEach((spec, ti) => {
      const tb = new ColoredMeshBuilder();
      const segs = 7;
      for (let k = 0; k < segs; k++) {
        const start = (k / segs) * TAU + (k % 2) * 0.08;
        this.addPart(tb, new THREE.TorusGeometry(spec.r, spec.tube, 5, 16, 0.62), k % 2 === 0 ? spec.cA : spec.cB, 0, 0, 0, 0, 0, start);
      }
      const geo = tb.buildGeometry();
      if (!geo) return;
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, trailMat);
      mesh.name = `StarTrail${ti}`;
      mesh.rotation.x = spec.tilt;
      const pivot = new THREE.Group();
      pivot.position.set(spec.px, spec.py, spec.pz);
      pivot.rotation.y = spec.tiltY;
      pivot.add(mesh);
      group.add(pivot);
      this.bgSpinners.push({ obj: pivot, axis: 'y', speed: spec.speed, base: spec.tiltY });
      this.bgSpinners.push({ obj: mesh, axis: 'z', speed: spec.speed * 0.8, base: 0 });
    });

    const crystalCols = [0xb9a8ff, 0x8fe8ff, 0x8479c9, 0xe3dcff];
    const makeCrystals = (cx: number, cy: number, cz: number, scale: number, seed: number): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(cx, cy, cz);
      const cb = new ColoredMeshBuilder();
      const defs: [number, number, number, number, number, number, number, number, number][] = [
        [0, 0, 0, 0.42, 1.35, 0.42, 0.08, 0.3, 0.06],
        [0.58, -0.25, 0.16, 0.28, 0.9, 0.28, 0.28, 0.8, 0.48],
        [-0.5, -0.3, -0.2, 0.3, 0.78, 0.3, -0.25, 0.3, -0.42],
        [0.08, -0.36, -0.42, 0.24, 0.6, 0.24, -0.5, 1.4, 0.15],
      ];
      for (let i = 0; i < defs.length; i++) {
        const [x, y, z, sx, sy, sz, rx, ry, rz] = defs[i];
        const h = hash01(seed, i);
        this.flatOcta(cb, crystalCols[i % crystalCols.length], x + (h - 0.5) * 0.2, y, z + (h - 0.5) * 0.2, sx, sy, sz, rx, ry + h, rz);
      }
      const mesh = cb.build(this.toonMat);
      if (mesh) pivot.add(mesh);
      const gb = new ColoredMeshBuilder();
      this.flatOcta(gb, 0xd8f7ff, 0.02, 1.38, 0.02, 0.1, 0.18, 0.1, 0.1, 0.4, 0.1);
      this.flatOcta(gb, 0xc9b8ff, 0.58, 0.68, 0.16, 0.07, 0.13, 0.07, 0.2, 1.1, 0.4);
      const gm = gb.build(this.glowMat);
      if (gm) pivot.add(gm);
      pivot.scale.setScalar(scale);
      return pivot;
    };

    const crA = makeCrystals(-9.6, 1.4, -9.4, 1.25, 0x4411);
    group.add(crA);
    this.bgBobs.push({ obj: crA, baseY: 1.4, amp: 0.24, speed: 0.55, phase: 0.3 });

    // Star-well halo ring & motes.
    const gl = new ColoredMeshBuilder();
    this.addPart(gl, new THREE.TorusGeometry(3.0, 0.1, 6, 44), pal.ring, 0, 2.2, -19, 0, 0, 0);
    this.addPart(gl, new THREE.TorusGeometry(2.2, 0.05, 5, 36), pal.accent, 0, 2.2, -19.05);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      this.flatOcta(gl, i % 2 === 0 ? pal.particleA : pal.particleB, Math.cos(a) * 3.3, 2.2 + Math.sin(a) * 3.3, -19, 0.07, 0.12, 0.07, 0, 0, a);
    }
    const glMesh = gl.build(this.glowMat);
    if (glMesh) {
      glMesh.name = 'StarWellHalo';
      group.add(glMesh);
    }

    // Distant vertical star-well pillar (two additive cones merged).
    const pillarBuilder = new ColoredMeshBuilder();
    this.addPart(pillarBuilder, new THREE.CylinderGeometry(0.9, 1.9, 26, 16, 1, true), 0xffffff, 0, 13, 0);
    this.addPart(pillarBuilder, new THREE.CylinderGeometry(0.36, 0.95, 23, 12, 1, true), 0xffffff, 0, 11.5, 0);
    const pillarGeometry = pillarBuilder.buildGeometry();
    if (pillarGeometry) {
      pillarGeometry.computeBoundingSphere();
      const pillarMat = new THREE.MeshBasicMaterial({
        color: pal.glow,
        transparent: true,
        opacity: 0.17,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        fog: false,
      });
      const pillar = new THREE.Mesh(pillarGeometry, pillarMat);
      pillar.name = 'StarWellPillar';
      pillar.position.set(0, 0, -19);
      group.add(pillar);
      this.bgSpinners.push({ obj: pillar, axis: 'y', speed: 0.05, base: 0 });
      this.bgPulseMats.push({ mat: pillarMat, base: 0.17, amp: 0.035, speed: 0.74, phase: 1.2 });
    }

    this.addDustLayer(group, {
      count: 36,
      lowCount: 7,
      colors: [pal.particleA, pal.light, 0xc6f4ff],
      cx: 0,
      cz: -1.0,
      spreadX: 19,
      spreadZ: 17,
      yMin: 0.8,
      yMax: 5.4,
      rise: 1.7,
      drift: 0.3,
      speedMin: 0.016,
      speedMax: 0.042,
      size: 0.3,
      opacity: 0.9,
      seed: 0x7c41,
    });
    this.addDustLayer(group, {
      count: 24,
      lowCount: 5,
      colors: [pal.particleB, pal.accent, 0xe6dcff],
      cx: 0,
      cz: -0.5,
      spreadX: 17,
      spreadZ: 15,
      yMin: 0.7,
      yMax: 4.8,
      rise: 1.4,
      drift: 0.34,
      speedMin: 0.013,
      speedMax: 0.035,
      size: 0.26,
      opacity: 0.85,
      seed: 0x7c42,
    });

    // Low-quality-hidden extra: second crystal cluster + drifting shards.
    const extra = new THREE.Group();
    extra.name = 'StarBackgroundExtra';
    const crB = makeCrystals(10.2, 1.8, -8.2, 1.0, 0x4422);
    extra.add(crB);
    this.bgBobs.push({ obj: crB, baseY: 1.8, amp: 0.2, speed: 0.47, phase: 2.1 });
    const eb = new ColoredMeshBuilder();
    for (const [ex, ey, ez] of [
      [-12.4, 5.2, -4.8],
      [12.4, 5.8, -5.6],
      [-6.8, 7.4, -11.8],
      [7.2, 7.0, -11.2],
    ] as [number, number, number][]) {
      this.flatOcta(eb, 0xe3dbff, ex, ey, ez, 0.09, 0.16, 0.09, 0.2, ex * 0.2, 0.2);
    }
    const eMesh = eb.build(this.glowMat);
    if (eMesh) extra.add(eMesh);
    group.add(extra);
    this.bgExtraGroup = extra;
  }

  // ====================================================================== props ==

  private createPropForTile(
    tile: DungeonTileState,
    tileId: number,
    run: DungeonRunState,
    initial: boolean,
  ): TileProp {
    const def = dungeonFloorDef(run.floorIndex);
    const pal = def.palette;
    const group = new THREE.Group();
    group.name = `DungeonProp_${tile.type}_${tileId}`;
    group.position.set(tileX(tileId), 0.008, tileZ(tileId) + PROP_Z);
    const seed = mixSeed(this.floorSeed ^ 0x2f6e2b1, tileId * 131 + def.index * 977);
    const rec: TileProp = {
      tileId,
      type: tile.type,
      group,
      spin: null,
      spinSpeed: 0,
      floaters: null,
      floatBaseY: 0,
      floatAmp: 0,
      floatSpeed: 1,
      floatSpin: 0,
      floatPhase: hash01(seed, 0) * TAU,
      lid: null,
      lidAngle: 0,
      lidTarget: 0,
      glowMesh: null,
      glowPulse: 0,
      aura: null,
      beam: null,
      pips: [],
      pipKey: '',
      appear: initial ? 1 : 0,
      resolved: false,
      pending: false,
    };

    switch (tile.type) {
      case 'start':
        this.buildStartProp(rec, pal, seed);
        break;
      case 'empty':
        this.buildEmptyProp(rec, pal, def, seed);
        break;
      case 'treasure':
        this.buildTreasureProp(rec, pal, seed);
        break;
      case 'moss':
        this.buildMossProp(rec, pal, seed);
        break;
      case 'lore':
        this.buildLoreProp(rec, pal, seed);
        break;
      case 'altar':
        this.buildAltarProp(rec, pal, seed);
        break;
      case 'relic':
        this.buildRelicProp(rec, tile, pal, def, seed);
        break;
      case 'guardian':
        this.buildGuardianProp(rec, pal, seed);
        break;
      case 'stairs':
        this.buildStairsProp(rec, pal, seed);
        break;
      case 'heart':
        this.buildHeartProp(rec, pal, seed);
        break;
      default:
        break;
    }

    if (!initial) group.scale.setScalar(0.7);
    this.floorGroup?.add(group);
    this.props[tileId] = rec;
    this.applyResolved(rec, tile.resolved, true);
    return rec;
  }

  private addPip(rec: TileProp, x: number, y: number, z: number, runeIndex: number, slot: number): void {
    if (!this.pipGeo) return;
    const base = makeRuneColor(runeIndex);
    const mat = new THREE.MeshBasicMaterial({ color: base.clone().multiplyScalar(0.16), toneMapped: false });
    const mesh = new THREE.Mesh(this.pipGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(0.78);
    rec.group.add(mesh);
    rec.pips.push({ mesh, mat, base, runeIndex, slot });
  }

  private addAura(rec: TileProp, color: number, inner: number, outer: number, y: number): void {
    const geo = new THREE.RingGeometry(inner, outer, 30, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const aura = new THREE.Mesh(geo, mat);
    aura.position.y = y;
    aura.visible = false;
    rec.group.add(aura);
    rec.aura = aura;
  }

  private buildStartProp(rec: TileProp, pal: DungeonFloorPalette, seed: number): void {
    const b = new ColoredMeshBuilder();
    const g = new ColoredMeshBuilder();
    this.addCyl(b, 0x6f8585, 0.46, 0.54, 0.12, 10, 0, 0.06, 0);
    this.addCyl(b, 0x8a9d96, 0.36, 0.45, 0.16, 10, 0, 0.2, 0);
    this.addCyl(b, 0x7d9292, 0.2, 0.28, 0.66, 9, 0, 0.61, 0);
    this.addCyl(b, 0xc39a5c, 0.215, 0.225, 0.065, 9, 0, 0.5, 0);
    this.addCyl(b, 0xc39a5c, 0.195, 0.205, 0.065, 9, 0, 0.78, 0);
    this.addCyl(b, 0x9cafaa, 0.35, 0.25, 0.1, 10, 0, 0.995, 0);
    this.addBox(b, 0x8ea29e, 0.36, 0.055, 0.36, 0, 1.06, 0);
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        this.addBox(b, 0x6e8386, 0.05, 0.26, 0.05, sx * 0.116, 1.2, sz * 0.116);
      }
    }
    this.addCone(b, 0x5c747d, 0.34, 0.24, 4, 0, 1.43, 0, 0, Math.PI / 4, 0);
    this.flatIco(b, 0xc59a58, 0, 1.6, 0, 0.07, 0.09, 0.07);
    this.addBox(b, 0x748a8b, 0.72, 0.08, 0.26, 0, 0.04, 0.5);
    this.addBox(b, 0x8b9e99, 0.6, 0.05, 0.22, 0, 0.1, 0.42);
    this.addBar(b, 0x6c4b32, 0.3, 0.1, 0.08, 0.32, 0.95, 0.08, 0.016, 0.012, 5);
    this.addBox(b, 0xd97854, 0.012, 0.22, 0.26, 0.33, 0.8, -0.02, 0, 0, -0.12);
    this.addBox(g, 0xffd88f, 0.18, 0.2, 0.18, 0, 1.19, 0);
    this.addBox(g, 0xfff0c3, 0.085, 0.13, 0.19, 0, 1.19, 0);
    this.addBox(g, 0xffd58a, 0.16, 0.2, 0.025, 0, 0.36, 0.236);
    this.addPart(g, new THREE.TorusGeometry(0.3, 0.026, 5, 20), 0xffd78f, 0, 0.91, 0, -Math.PI / 2);
    const body = b.build(this.toonMat);
    if (body) rec.group.add(body);
    const glow = g.build(this.glowMat);
    if (glow) rec.group.add(glow);

    const rb = new ColoredMeshBuilder();
    this.addPart(rb, new THREE.TorusGeometry(0.34, 0.016, 4, 22), 0x9eede9, 0, 0, 0, -Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      this.flatOcta(rb, i === 0 ? 0xffe3a2 : 0x8dece8, Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34, 0.045, 0.07, 0.045, 0, a, 0.2);
    }
    const ring = rb.build(this.glowMat);
    if (ring) {
      ring.position.set(0, 1.3, 0);
      rec.group.add(ring);
      rec.spin = ring;
      rec.spinSpeed = 0.6;
    }
    void pal;
    rec.floatPhase = hash01(seed, 1) * TAU;
  }

  private buildEmptyProp(
    rec: TileProp,
    pal: DungeonFloorPalette,
    def: DungeonFloorDef,
    seed: number,
  ): void {
    const b = new ColoredMeshBuilder();
    const g = new ColoredMeshBuilder();
    const v = Math.floor(hash01(seed, 17) * 3) % 3;
    if (def.index === 1) {
      if (v === 0) {
        this.flatIco(b, 0x74898a, -0.25, 0.11, 0.05, 0.34, 0.2, 0.3, 0.2, 0.4, 0.1);
        this.flatIco(b, 0x869b96, 0.16, 0.09, 0.18, 0.26, 0.17, 0.24, 0.5, 0.1, 0.2);
        this.flatIco(b, 0x667d80, 0.05, 0.2, -0.18, 0.22, 0.16, 0.2, 0.1, 0.7, 0.2);
        this.flatIco(b, 0xf0dbc4, 0.34, 0.07, 0.4, 0.16, 0.07, 0.11, 0.1, 0.5, 0.2);
        this.flatIco(b, 0x4f6b48, -0.4, 0.07, -0.2, 0.25, 0.07, 0.2, 0, 0.3, 0);
      } else if (v === 1) {
        this.addPart(g, new THREE.CircleGeometry(0.36, 20), 0x3b7c88, 0, 0.022, 0.05, -Math.PI / 2, 0, 0, 1, 0.72, 1);
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * TAU;
          this.flatIco(b, i % 2 ? 0x819691 : 0x6f8586, Math.cos(a) * 0.45, 0.05, 0.05 + Math.sin(a) * 0.34, 0.13, 0.08, 0.11, 0, a, 0);
        }
        this.addPart(g, new THREE.RingGeometry(0.2, 0.235, 20), 0x7ce8e1, 0, 0.03, 0.05, -Math.PI / 2, 0, 0, 1, 0.72, 1);
        this.flatIco(b, 0x516b47, -0.4, 0.06, -0.32, 0.22, 0.06, 0.17, 0, 0.4, 0);
      } else {
        this.addCyl(b, 0x7d9291, 0.13, 0.18, 0.34, 7, -0.2, 0.17, -0.12);
        this.flatIco(b, 0x8fa39d, -0.2, 0.38, -0.12, 0.15, 0.1, 0.14, 0, 0.6, 0);
        this.addCyl(b, 0x7d9291, 0.1, 0.15, 0.22, 7, 0.22, 0.11, 0.16);
        this.flatIco(b, 0x99aca4, 0.22, 0.25, 0.16, 0.12, 0.08, 0.12, 0, 0.2, 0);
        this.addBox(g, 0x6bdcdb, 0.2, 0.035, 0.03, -0.2, 0.24, 0.01);
        this.addBox(g, 0x6bdcdb, 0.14, 0.03, 0.03, -0.2, 0.18, 0.01);
        this.flatIco(b, 0x4c6746, 0.02, 0.05, 0.3, 0.22, 0.06, 0.18, 0, 0.8, 0);
      }
    } else if (def.index === 2) {
      if (v === 0) {
        const cols = [0x8b4c3c, 0x3d5e6a, 0xc09b5d, 0x5d6a45];
        for (let i = 0; i < 4; i++) {
          this.addBox(b, cols[i], 0.56 - i * 0.05, 0.085, 0.42, i % 2 ? 0.04 : -0.03, 0.045 + i * 0.088, i % 2 ? 0.03 : -0.02, 0, i * 0.35 - 0.25, 0);
          this.addBox(b, 0xe4d6b3, 0.5 - i * 0.05, 0.05, 0.012, 0, 0.045 + i * 0.088, 0.215 + (i % 2 ? 0.02 : -0.02));
        }
        this.flatOcta(g, 0xffdc95, 0.3, 0.34, 0.14, 0.05, 0.09, 0.05, 0, 0, 0.5);
      } else if (v === 1) {
        this.flatIco(b, 0x6b7c71, 0, 0.22, 0, 0.4, 0.32, 0.34, 0.1, 0.4, 0.1);
        this.flatIco(b, 0x547048, 0.02, 0.47, -0.02, 0.31, 0.1, 0.26, 0, 0.3, 0);
        this.addBar(b, 0x564631, -0.35, 0.03, 0.05, -0.26, 0.36, -0.08, 0.09, 0.035, 6);
        this.addBar(b, 0x564631, -0.26, 0.36, -0.08, -0.08, 0.48, 0.04, 0.04, 0.022, 6);
      } else {
        this.addBox(b, 0x664832, 0.72, 0.08, 0.3, 0, 0.13, -0.12);
        this.addBox(b, 0x7b5a3d, 0.05, 0.5, 0.3, -0.34, 0.36, -0.12, 0, 0, 0.08);
        this.addBox(b, 0x7b5a3d, 0.05, 0.3, 0.3, 0.34, 0.26, -0.12, 0, 0, -0.06);
        this.addBox(b, 0xdacba2, 0.44, 0.045, 0.3, -0.04, 0.2, -0.1, 0, 0.12, 0.04);
        this.addBox(b, 0xb26f4e, 0.38, 0.055, 0.28, 0.02, 0.26, -0.09, 0, -0.1, -0.05);
        this.addBox(b, 0xe7d7ad, 0.36, 0.03, 0.25, 0.05, 0.31, -0.06, 0, 0.2, 0.03);
        this.addBar(b, 0x506c48, 0.32, 0.4, -0.2, 0.36, 0.2, 0.08, 0.022, 0.016, 5);
      }
    } else {
      if (v === 0) {
        this.flatIco(b, 0x8582b6, -0.1, 0.12, 0, 0.34, 0.2, 0.34, 0.15, 0.4, 0.1);
        this.flatOcta(g, 0xaef1ff, 0.05, 0.55, 0.02, 0.16, 0.28, 0.16, 0.2, 0.4, 0.2);
        this.flatOcta(g, 0xe7ddff, -0.2, 0.48, 0.12, 0.07, 0.12, 0.07, 0.1, 1.1, 0.1);
        this.flatIco(b, 0x676598, 0.28, 0.06, 0.22, 0.14, 0.08, 0.12, 0, 0.4, 0);
      } else if (v === 1) {
        this.flatOcta(b, 0x8e84c4, 0, 0.3, 0, 0.22, 0.42, 0.22, 0.05, 0.3, 0.08);
        this.flatOcta(b, 0xb3a3e8, 0.28, 0.22, 0.1, 0.16, 0.3, 0.16, -0.1, 0.9, 0.35);
        this.flatOcta(b, 0x7b78b2, -0.25, 0.2, -0.06, 0.15, 0.26, 0.15, 0.1, 0.2, -0.3);
        this.flatOcta(g, 0xc2f1ff, 0.03, 0.78, 0.03, 0.08, 0.14, 0.08, 0.1, 0.2, 0.1);
        this.flatIco(b, 0x5d5a8d, 0, 0.04, 0, 0.42, 0.09, 0.36, 0, 0.5, 0);
      } else {
        this.addPart(b, new THREE.TorusGeometry(0.38, 0.045, 5, 20, 4.2), 0xb4a26a, 0, 0.42, 0, 0.55, 0, 0.4);
        this.addPart(b, new THREE.TorusGeometry(0.26, 0.03, 5, 18, 3.5), 0x8d84c0, 0, 0.42, 0, 0.55, 0.6, -1.4);
        this.flatIco(b, 0x7a78ad, 0, 0.11, 0, 0.3, 0.14, 0.3, 0.1, 0.2, 0.1);
        this.flatOcta(g, 0xa9efff, 0, 0.44, 0, 0.1, 0.16, 0.1, 0.4, 0.3, 0.2);
        this.flatIco(b, 0x5b598c, 0.3, 0.05, 0.2, 0.14, 0.07, 0.12, 0, 0.6, 0);
      }
    }
    const body = b.build(this.toonMat);
    if (body) rec.group.add(body);
    const glow = g.build(this.glowMat);
    if (glow) rec.group.add(glow);
    void pal;
  }

  private buildTreasureProp(rec: TileProp, pal: DungeonFloorPalette, seed: number): void {
    const b = new ColoredMeshBuilder();
    this.addBox(b, 0x3b2d21, 0.74, 0.1, 0.56, 0, 0.05, 0);
    this.addBox(b, 0x8a5a34, 0.66, 0.36, 0.48, 0, 0.28, 0);
    this.addBox(b, 0x6e4729, 0.7, 0.06, 0.52, 0, 0.1, 0);
    for (const xx of [-0.22, 0.22] as const) this.addBox(b, 0xc89d59, 0.06, 0.37, 0.51, xx, 0.28, 0);
    this.addBox(b, 0xd7af6c, 0.7, 0.06, 0.54, 0, 0.45, 0);
    this.addBox(b, 0xe8c684, 0.12, 0.14, 0.035, 0, 0.3, 0.255);
    for (const xx of [-0.25, 0.25] as const) {
      for (const zz of [-0.19, 0.19] as const) this.addBox(b, 0x2f241c, 0.1, 0.07, 0.1, xx, 0.045, zz);
    }
    this.flatIco(b, 0xf0dbc4, 0.43, 0.06, 0.2, 0.12, 0.06, 0.1, 0.1, 0.5, 0.2);
    this.flatIco(b, 0x506b47, -0.4, 0.045, -0.2, 0.16, 0.05, 0.13, 0, 0.4, 0);
    this.flatOcta(b, pal.accent, 0, 0.49, 0.02, 0.06, 0.1, 0.06, 0, 0, 0.5);
    const body = b.build(this.toonMat);
    if (body) rec.group.add(body);

    const lb = new ColoredMeshBuilder();
    this.addBox(lb, 0x996339, 0.68, 0.12, 0.48, 0, 0.06, 0.24);
    this.addBox(lb, 0x7c5130, 0.68, 0.05, 0.46, 0, 0.135, 0.235);
    for (const xx of [-0.22, 0.22] as const) this.addBox(lb, 0xc89d59, 0.06, 0.14, 0.5, xx, 0.075, 0.24);
    this.addBox(lb, 0xe8c684, 0.12, 0.08, 0.035, 0, 0.06, 0.49);
    this.flatIco(lb, 0xd9b170, 0, 0.17, 0.12, 0.14, 0.05, 0.13);
    const lid = new THREE.Group();
    lid.name = 'ChestLid';
    lid.position.set(0, 0.47, -0.24);
    const lidMesh = lb.build(this.toonMat);
    if (lidMesh) lid.add(lidMesh);
    rec.group.add(lid);
    rec.lid = lid;

    const gb = new ColoredMeshBuilder();
    this.addBox(gb, 0xffdd92, 0.52, 0.06, 0.36, 0, 0.455, 0);
    this.flatOcta(gb, 0xffecb5, 0, 0.8, 0, 0.07, 0.14, 0.07, 0.2, 0.4, 0.2);
    this.flatOcta(gb, 0x9ff3ee, -0.22, 0.74, -0.09, 0.05, 0.1, 0.05, 0.1, 0.8, 0.1);
    this.flatOcta(gb, 0xffe1a2, 0.24, 0.66, 0.12, 0.04, 0.08, 0.04, 0.3, 0.2, 0.2);
    const glow = gb.build(this.glowMat);
    if (glow) {
      glow.visible = false;
      rec.group.add(glow);
      rec.glowMesh = glow;
    }
    rec.lidAngle = 0;
    rec.lidTarget = 0;
    void pal;
    void seed;
  }

  private buildMossProp(rec: TileProp, pal: DungeonFloorPalette, seed: number): void {
    const b = new ColoredMeshBuilder();
    const g = new ColoredMeshBuilder();
    this.flatIco(b, 0x3f5c43, 0, 0.06, 0, 0.5, 0.14, 0.42, 0, 0.3, 0);
    this.flatIco(b, 0x4e6d4c, -0.24, 0.08, 0.2, 0.3, 0.1, 0.25, 0, 0.7, 0);
    const capGeo = new THREE.SphereGeometry(1, 8, 4, 0, TAU, 0, Math.PI / 2);
    const glowCap = new THREE.SphereGeometry(1, 8, 4, 0, TAU, 0, Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const h1 = hash01(seed, i * 3 + 10);
      const h2 = hash01(seed, i * 3 + 11);
      const h3 = hash01(seed, i * 3 + 12);
      const a = h1 * TAU;
      const r = 0.1 + h2 * 0.32;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r * 0.8;
      const stemH = 0.2 + h3 * 0.36;
      const capR = 0.1 + h3 * 0.12;
      this.addCyl(b, 0xd0c9ad, 0.026 + capR * 0.14, 0.04 + capR * 0.16, stemH, 6, x, 0.1 + stemH / 2, z);
      b.add(capGeo, 0x6e8870, x, 0.1 + stemH - 0.012, z, 0, 0, 0, capR, capR * 0.6, capR);
      g.add(glowCap, i % 3 === 0 ? pal.particleB : pal.glow, x, 0.1 + stemH - 0.006, z, 0, 0, 0, capR * 1.1, capR * 0.68, capR * 1.1);
      this.addPart(g, new THREE.CircleGeometry(capR * 0.9, 10), i % 3 === 0 ? pal.accent : pal.ring, x, 0.112, z, -Math.PI / 2, 0, 0);
    }
    capGeo.dispose();
    glowCap.dispose();
    for (let i = 0; i < 3; i++) {
      const h = hash01(seed, i + 30);
      this.flatOcta(g, pal.particleA, (h - 0.5) * 0.8, 0.65 + h * 0.35, ((h * 1.7) % 1 - 0.5) * 0.5, 0.028, 0.045, 0.028, 0.2, h * 2, 0.1);
    }
    const body = b.build(this.toonMat);
    if (body) rec.group.add(body);
    const glow = g.build(this.glowMat);
    if (glow) {
      rec.group.add(glow);
      rec.glowMesh = glow;
      rec.glowPulse = 0.045;
    }
    rec.floatPhase = hash01(seed, 7) * TAU;
  }

  private buildLoreProp(rec: TileProp, pal: DungeonFloorPalette, seed: number): void {
    const b = new ColoredMeshBuilder();
    const g = new ColoredMeshBuilder();
    this.addBox(b, 0x6f8586, 0.86, 0.12, 0.56, 0, 0.06, 0);
    this.addBox(b, 0x8a9e99, 0.74, 0.1, 0.46, 0, 0.16, 0);
    this.addBox(b, 0x768b8c, 0.62, 1.1, 0.22, 0, 0.77, 0);
    this.addBox(b, 0x8da19d, 0.72, 0.09, 0.28, 0, 1.35, 0);
    this.flatIco(b, 0x9eb1a8, 0, 1.47, 0, 0.16, 0.14, 0.13, 0, 0.6, 0);
    this.flatIco(b, 0x4f6b48, -0.3, 0.1, 0.17, 0.2, 0.07, 0.15, 0, 0.4, 0);
    this.flatIco(b, 0x5b774f, 0.3, 0.08, -0.2, 0.18, 0.06, 0.15, 0, 0.9, 0);
    for (let i = 0; i < 4; i++) {
      this.addBox(g, i === 1 ? pal.accent : pal.glow, 0.36 - i * 0.055, 0.038, 0.024, i % 2 ? 0.04 : -0.03, 1.2 - i * 0.16, 0.123);
    }
    this.flatOcta(g, pal.ring, -0.18, 1.01, 0.13, 0.05, 0.05, 0.02, 0, 0, 0.78);
    this.flatOcta(g, pal.accent, 0.2, 1.17, 0.13, 0.045, 0.045, 0.02, 0, 0, 0.78);
    this.flatOcta(g, pal.ring, 0, 1.55, 0.02, 0.045, 0.075, 0.045, 0.1, 0.4, 0.2);
    const body = b.build(this.toonMat);
    if (body) rec.group.add(body);
    const glow = g.build(this.glowMat);
    if (glow) {
      rec.group.add(glow);
      rec.glowMesh = glow;
    }

    const fb = new ColoredMeshBuilder();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.5;
      const r = 0.3 + (i % 2) * 0.12;
      this.flatOcta(fb, i % 2 === 0 ? pal.glow : pal.particleB, Math.cos(a) * r, 1.0 + i * 0.09, 0.18 + Math.sin(a) * r * 0.6, 0.05, 0.085, 0.05, 0.2, a, 0.1);
    }
    const floaters = fb.build(this.glowMat);
    if (floaters) {
      rec.group.add(floaters);
      rec.floaters = floaters;
      rec.floatBaseY = 0;
      rec.floatAmp = 0.06;
      rec.floatSpeed = 1.2;
      rec.floatSpin = 0.55;
      rec.floatPhase = hash01(seed, 3) * TAU;
    }
    // Once read, the stele gains a soft steady ring of light at its foot.
    this.addAura(rec, pal.ring, 0.5, 0.6, 0.045);
  }

  private buildAltarProp(rec: TileProp, pal: DungeonFloorPalette, seed: number): void {
    const b = new ColoredMeshBuilder();
    this.addCyl(b, pal.slabB, 0.68, 0.78, 0.12, 16, 0, 0.06, 0);
    this.addCyl(b, pal.slabTop, 0.5, 0.58, 0.12, 14, 0, 0.18, 0);
    this.addPart(b, new THREE.TorusGeometry(0.55, 0.035, 5, 24), pal.wallCap, 0, 0.235, 0, -Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + Math.PI / 6;
      this.addCyl(b, pal.wall, 0.09, 0.12, 0.1, 6, Math.cos(a) * 0.33, 0.28, Math.sin(a) * 0.33);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      this.flatIco(b, pal.wallCap, Math.cos(a) * 0.66, 0.09, Math.sin(a) * 0.66, 0.09, 0.05, 0.09, 0, a, 0);
    }
    const body = b.build(this.toonMat);
    if (body) rec.group.add(body);

    const g = new ColoredMeshBuilder();
    this.addPart(g, new THREE.TorusGeometry(0.46, 0.022, 5, 26), pal.ring, 0, 0.78, 0, -Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      this.flatOcta(g, i === 0 ? pal.accent : i === 1 ? pal.glow : pal.ring, Math.cos(a) * 0.36, 0.92 + (i % 2) * 0.08, Math.sin(a) * 0.36, 0.12, 0.2, 0.12, 0.25, a, 0.18);
    }
    const glow = g.build(this.glowMat);
    if (glow) {
      rec.group.add(glow);
      rec.glowMesh = glow;
      rec.floaters = glow;
      rec.floatBaseY = 0;
      rec.floatAmp = 0.055;
      rec.floatSpeed = 1.15;
      rec.floatSpin = 0.45;
      rec.floatPhase = hash01(seed, 21) * TAU;
    }
    this.addAura(rec, pal.accent, 0.82, 0.96, 0.04);
  }

  private buildRelicProp(
    rec: TileProp,
    tile: DungeonTileState,
    pal: DungeonFloorPalette,
    def: DungeonFloorDef,
    seed: number,
  ): void {
    const b = new ColoredMeshBuilder();
    this.addCyl(b, pal.slabB, 0.5, 0.6, 0.12, 12, 0, 0.06, 0);
    if (def.index === 2) {
      this.addBox(b, 0x6f543a, 0.5, 0.42, 0.5, 0, 0.33, 0);
      this.addBox(b, 0x8d6b45, 0.6, 0.07, 0.6, 0, 0.56, 0);
      this.addBox(b, 0x7a5c3d, 0.07, 0.34, 0.4, -0.24, 0.32, 0);
      this.addBox(b, 0x7a5c3d, 0.07, 0.34, 0.4, 0.24, 0.32, 0);
    } else {
      this.addCyl(b, pal.slabTop, 0.26, 0.36, 0.42, 10, 0, 0.33, 0);
      this.addCyl(b, pal.wallCap, 0.38, 0.44, 0.08, 12, 0, 0.58, 0);
      this.addPart(b, new THREE.TorusGeometry(0.34, 0.03, 5, 18), pal.wall, 0, 0.13, 0, -Math.PI / 2);
    }
    this.flatIco(b, 0x4e6a47, 0.34, 0.07, 0.2, 0.2, 0.06, 0.16, 0, 0.4, 0);
    const body = b.build(this.toonMat);
    if (body) rec.group.add(body);

    const relicId: DungeonRelicId = tile.relicId ?? 'tide_conch';
    const floaters = new THREE.Group();
    floaters.name = 'RelicFloat';
    floaters.position.y = def.index === 2 ? 0.74 : 0.78;
    rec.group.add(floaters);
    const rb = new ColoredMeshBuilder();
    this.buildRelicShape(rb, relicId);
    const relicMesh = rb.build(this.toonMat);
    if (relicMesh) floaters.add(relicMesh);

    const gb = new ColoredMeshBuilder();
    this.addPart(gb, new THREE.RingGeometry(0.26, 0.3, 24), pal.ring, 0, -0.02, 0, -Math.PI / 2);
    if (relicId === 'moss_wick') {
      this.flatOcta(gb, pal.glow, 0, 0.25, 0, 0.05, 0.11, 0.05, 0, 0, 0.2);
    } else if (relicId === 'tide_conch') {
      this.flatOcta(gb, pal.particleB, 0.13, 0.08, 0.06, 0.03, 0.045, 0.03, 0.1, 0.4, 0.2);
    } else if (relicId === 'keeper_bell') {
      this.flatOcta(gb, pal.accent, 0.08, -0.02, 0.08, 0.03, 0.05, 0.03, 0.1, 0.4, 0.2);
    } else if (relicId === 'echo_key') {
      this.flatOcta(gb, 0xe6f4ff, 0.1, 0.12, 0, 0.028, 0.05, 0.028, 0.2, 0.3, 0.2);
    } else if (relicId === 'star_pouch') {
      this.flatOcta(gb, pal.particleB, 0.1, 0.3, 0.02, 0.04, 0.07, 0.04, 0.2, 0.3, 0.2);
    }
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.7;
      this.flatOcta(gb, i % 2 === 0 ? pal.glow : pal.accent, Math.cos(a) * 0.27, 0.05 + i * 0.07, Math.sin(a) * 0.27, 0.024, 0.04, 0.024, 0.1, a, 0.2);
    }
    const halo = gb.build(this.glowMat);
    if (halo) floaters.add(halo);

    rec.floaters = floaters;
    rec.glowMesh = halo;
    rec.floatBaseY = floaters.position.y;
    rec.floatAmp = 0.055;
    rec.floatSpeed = 1.0;
    rec.floatSpin = 0.35;
    rec.floatPhase = hash01(seed, 31) * TAU;
    this.addAura(rec, pal.accent, 0.3, 0.38, 0.64);
  }

  private buildRelicShape(b: ColoredMeshBuilder, id: DungeonRelicId): void {
    switch (id) {
      case 'tide_conch':
        this.flatIco(b, 0xf4e2cb, -0.1, 0.02, 0, 0.17, 0.16, 0.16, 0.2, 0.3, 0.1);
        this.flatIco(b, 0xedcfb5, 0.04, 0.07, 0.03, 0.12, 0.12, 0.12, 0.2, 0.6, 0.2);
        this.flatIco(b, 0xe3b99d, 0.13, 0.11, 0.06, 0.075, 0.08, 0.075, 0.1, 0.2, 0.2);
        this.addPart(b, new THREE.ConeGeometry(0.085, 0.22, 8), 0xf8edda, 0.07, 0.02, 0.08, 0.3, 0, -1.1);
        this.addPart(b, new THREE.TorusGeometry(0.13, 0.035, 5, 14, 3.4), 0xe8c2a7, -0.12, 0.02, 0.04, 0.4, 0.2, 0.6);
        break;
      case 'root_compass':
        this.addPart(b, new THREE.CylinderGeometry(0.22, 0.24, 0.055, 14), 0xc49a58, 0, 0, 0, 0.35, 0, 0);
        this.addPart(b, new THREE.CylinderGeometry(0.185, 0.185, 0.02, 14), 0xe9dfc0, 0, 0.036, 0, 0.35, 0, 0);
        this.addBox(b, 0x4a3a2b, 0.03, 0.012, 0.29, 0, 0.06, 0, 0.35, 0, 0.55);
        this.addBox(b, 0xc65c46, 0.045, 0.014, 0.13, 0, 0.062, -0.08, 0.35, 0, 0.55);
        this.flatIco(b, 0xd9b16a, 0, 0.07, 0, 0.035, 0.02, 0.035);
        this.addPart(b, new THREE.TorusGeometry(0.24, 0.025, 5, 20), 0x8c6a3f, 0, 0, 0, 0.35, 0, 0);
        break;
      case 'moss_wick':
        this.addCyl(b, 0x7e8f7c, 0.12, 0.15, 0.22, 8, 0, 0, 0);
        this.addCyl(b, 0x9baca0, 0.14, 0.14, 0.04, 8, 0, 0.13, 0);
        this.addCyl(b, 0xc7b08a, 0.1, 0.1, 0.03, 8, 0, 0.155, 0);
        this.addPart(b, new THREE.TorusGeometry(0.105, 0.02, 5, 12), 0x5a7057, 0, 0.08, 0, -Math.PI / 2);
        break;
      case 'star_pouch':
        this.flatIco(b, 0x806a9e, 0, 0, 0, 0.17, 0.19, 0.13, 0, 0.2, 0);
        this.addCyl(b, 0xc6a25d, 0.045, 0.075, 0.08, 7, 0, 0.2, 0);
        this.addPart(b, new THREE.TorusGeometry(0.075, 0.025, 5, 12), 0xe2c075, 0, 0.19, 0, -Math.PI / 2);
        this.flatIco(b, 0xe2c075, 0, 0.27, 0, 0.05, 0.05, 0.05);
        break;
      case 'keeper_bell':
        this.addPart(b, new THREE.CylinderGeometry(0.075, 0.17, 0.24, 10), 0xd2a859, 0, 0.02, 0);
        this.addCyl(b, 0xe8c980, 0.1, 0.13, 0.045, 10, 0, -0.08, 0);
        this.addPart(b, new THREE.TorusGeometry(0.055, 0.02, 5, 12), 0xb88d49, 0, 0.15, 0, -Math.PI / 2);
        this.flatIco(b, 0x8c6a3f, 0, -0.17, 0, 0.045, 0.045, 0.045);
        this.addBar(b, 0x9c7650, 0, 0.17, 0, 0.03, 0.36, 0.02, 0.012, 0.012, 5);
        break;
      case 'echo_key':
        this.addPart(b, new THREE.TorusGeometry(0.095, 0.032, 6, 16), 0xe6d4a2, -0.08, 0.03, 0, 0, 0, 0.2);
        this.addBox(b, 0xe6d4a2, 0.035, 0.3, 0.035, 0.06, -0.04, 0, 0, 0, 0.15);
        this.addBox(b, 0xd7c18b, 0.1, 0.035, 0.035, 0.1, -0.15, 0, 0, 0, 0.15);
        this.addBox(b, 0xd7c18b, 0.08, 0.035, 0.035, 0.1, -0.1, 0, 0, 0, 0.15);
        break;
      default:
        this.flatIco(b, 0xd7c18b, 0, 0, 0, 0.16, 0.16, 0.16);
        break;
    }
  }

  private buildGuardianProp(rec: TileProp, pal: DungeonFloorPalette, seed: number): void {
    const b = new ColoredMeshBuilder();
    this.addCyl(b, pal.slabB, 0.68, 0.8, 0.18, 16, 0, 0.09, 0);
    this.addCyl(b, pal.slabTop, 0.52, 0.6, 0.16, 14, 0, 0.25, 0);
    this.addCyl(b, pal.wall, 0.2, 0.26, 0.14, 10, 0, 0.4, 0);
    this.addPart(b, new THREE.TorusGeometry(0.66, 0.028, 5, 28), pal.wallCap, 0, 0.185, 0, -Math.PI / 2);
    this.addCyl(b, pal.wallCap, 0.14, 0.2, 0.06, 8, 0, 0.49, 0);
    this.flatOcta(b, pal.ring, 0, 0.64, 0, 0.07, 0.14, 0.07, 0.2, 0.4, 0.2);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + Math.PI / 2;
      const x = Math.cos(a) * 0.66;
      const z = Math.sin(a) * 0.66;
      this.addCyl(b, pal.wall, 0.085, 0.12, 0.46, 6, x, 0.56, z);
      this.addBox(b, pal.wallCap, 0.2, 0.06, 0.2, x, 0.82, z, 0, a, 0);
      this.flatIco(b, pal.wallCap, x, 0.0, z, 0.2, 0.07, 0.18, 0, a, 0);
      this.addPip(rec, x, 0.96, z, i, -1);
    }
    const body = b.build(this.toonMat);
    if (body) rec.group.add(body);

    const gb = new ColoredMeshBuilder();
    this.addPart(gb, new THREE.TorusGeometry(0.45, 0.024, 5, 28), pal.ring, 0, 0.74, 0, -Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      this.flatOcta(gb, pal.accent, Math.cos(a) * 0.45, 0.74, Math.sin(a) * 0.45, 0.035, 0.06, 0.035, 0, a, 0.2);
    }
    const ring = gb.build(this.glowMat);
    if (ring) {
      rec.group.add(ring);
      rec.spin = ring;
      rec.spinSpeed = 0.45;
    }
    rec.floatPhase = hash01(seed, 41) * TAU;
  }

  private buildStairsProp(rec: TileProp, pal: DungeonFloorPalette, seed: number): void {
    const b = new ColoredMeshBuilder();
    const g = new ColoredMeshBuilder();
    this.addBox(b, 0x061118, 1.1, 0.03, 1.36, 0, 0.012, 0.14);
    for (let i = 0; i < 4; i++) {
      const z = 0.62 - i * 0.2;
      const top = 0.24 - i * 0.07;
      this.addBox(b, i % 2 ? pal.slabB : pal.slabA, 1.04, 0.08, 0.23, 0, top - 0.04, z);
      this.addBox(g, i % 2 ? pal.ring : pal.glow, 0.78, 0.022, 0.022, 0, top - 0.006, z + 0.115);
    }
    for (const s of [-1, 1] as const) {
      this.addBox(b, pal.slabA, 0.24, 1.25, 0.28, s * 0.7, 0.625, -0.36);
      this.addBox(b, pal.wallCap, 0.3, 0.09, 0.34, s * 0.7, 0.66, -0.36);
      this.addBox(b, pal.wallCap, 0.3, 0.09, 0.34, s * 0.7, 0.16, -0.36);
      this.addBox(g, s > 0 ? pal.glow : pal.ring, 0.035, 1.0, 0.024, s * 0.7, 0.66, -0.222);
    }
    this.addBox(b, pal.slabB, 1.7, 0.2, 0.32, 0, 1.32, -0.36);
    this.addBox(b, pal.wallCap, 1.86, 0.08, 0.4, 0, 1.44, -0.36);
    this.addCone(b, pal.wall, 0.95, 0.32, 4, 0, 1.64, -0.36, 0, Math.PI / 4, 0);
    this.flatIco(b, pal.accent, 0, 1.87, -0.36, 0.07, 0.09, 0.07);
    this.addBox(g, pal.glow, 0.86, 1.0, 0.025, 0, 0.66, -0.52);
    this.addBox(g, pal.light, 0.5, 0.7, 0.02, 0, 0.62, -0.535);
    for (let i = 0; i < 4; i++) {
      this.flatOcta(g, i % 2 ? pal.ring : pal.accent, (i - 1.5) * 0.17, 0.35 + i * 0.14, 0.12, 0.035, 0.06, 0.035, 0.1, i * 0.8, 0.1);
    }
    const body = b.build(this.toonMat);
    if (body) rec.group.add(body);
    const glow = g.build(this.glowMat);
    if (glow) rec.group.add(glow);

    const rb = new ColoredMeshBuilder();
    this.addPart(rb, new THREE.TorusGeometry(0.3, 0.024, 5, 24), pal.ring, 0, 0, 0, -Math.PI / 2);
    const ring = rb.build(this.glowMat);
    if (ring) {
      ring.position.set(0, 0.86, 0.06);
      rec.group.add(ring);
      rec.spin = ring;
      rec.spinSpeed = -0.35;
    }
    rec.floatPhase = hash01(seed, 51) * TAU;
  }

  private buildHeartProp(rec: TileProp, pal: DungeonFloorPalette, seed: number): void {
    const b = new ColoredMeshBuilder();
    this.addCyl(b, pal.slabA, 0.82, 0.94, 0.16, 16, 0, 0.08, 0);
    this.addCyl(b, pal.slabB, 0.64, 0.74, 0.22, 16, 0, 0.27, 0);
    this.addCyl(b, pal.slabTop, 0.46, 0.56, 0.22, 14, 0, 0.49, 0);
    this.addPart(b, new THREE.TorusGeometry(0.48, 0.035, 6, 26), pal.wallCap, 0, 0.6, 0, -Math.PI / 2);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + Math.PI / 2;
      this.addCyl(b, pal.wallCap, 0.07, 0.1, 0.08, 6, Math.cos(a) * 0.7, 0.2, Math.sin(a) * 0.7);
      this.addBox(b, pal.wall, 0.16, 0.05, 0.14, Math.cos(a) * 0.7, 0.245, Math.sin(a) * 0.7, 0, a, 0);
    }
    this.flatOcta(b, 0xd5c6ff, 0, 0.88, 0, 0.17, 0.32, 0.17, 0.1, 0.3, 0.08);
    this.flatOcta(b, 0x9deaff, 0, 0.88, 0, 0.08, 0.42, 0.08, 0.1, 0.3, 0.08);
    const body = b.build(this.toonMat);
    if (body) rec.group.add(body);

    const sb = new ColoredMeshBuilder();
    this.addPart(sb, new THREE.TorusGeometry(0.72, 0.028, 5, 34), pal.ring, 0, 0, 0, -Math.PI / 2);
    const pr = 0.52;
    for (let i = 0; i < 5; i++) {
      const a0 = (i / 5) * TAU + Math.PI / 2;
      const a1 = ((i + 2) / 5) * TAU + Math.PI / 2;
      const x0 = Math.cos(a0) * pr;
      const z0 = Math.sin(a0) * pr;
      const x1 = Math.cos(a1) * pr;
      const z1 = Math.sin(a1) * pr;
      const len = Math.hypot(x1 - x0, z1 - z0);
      this.addBox(sb, i % 2 ? pal.accent : pal.glow, len, 0.026, 0.04, (x0 + x1) / 2, 0, (z0 + z1) / 2, 0, -Math.atan2(z1 - z0, x1 - x0), 0);
    }
    const spin = sb.build(this.glowMat);
    if (spin) {
      spin.position.y = 0.84;
      rec.group.add(spin);
      rec.spin = spin;
      rec.spinSpeed = 0.32;
    }

    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + Math.PI / 2;
      this.addPip(rec, Math.cos(a) * 0.56, 0.9, Math.sin(a) * 0.56, i % 3, i);
    }

    const beamMat = new THREE.MeshBasicMaterial({
      color: pal.glow,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    });
    const bb = new ColoredMeshBuilder();
    this.addPart(bb, new THREE.CylinderGeometry(0.45, 0.85, 5.5, 14, 1, true), 0xffffff, 0, 0, 0);
    this.addPart(bb, new THREE.CylinderGeometry(0.18, 0.38, 5.0, 10, 1, true), 0xffffff, 0, 0, 0);
    const beamGeo = bb.buildGeometry();
    if (beamGeo) {
      beamGeo.computeBoundingSphere();
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.name = 'StarWellHeartBeam';
      beam.position.set(0, 3.36, 0);
      rec.group.add(beam);
      rec.beam = beam;
      this.bgPulseMats.push({ mat: beamMat, base: 0.18, amp: 0.035, speed: 0.8, phase: 1.2 });
    }
    rec.floatPhase = hash01(seed, 61) * TAU;
  }

  // ====================================================================== player ==

  private buildPlayer(): void {
    this.playerRoot.name = 'LanternTraveler';
    this.playerBody.name = 'TravelerBodyPivot';
    this.playerRoot.add(this.playerBody);

    const b = new ColoredMeshBuilder();
    this.addBox(b, 0x342c26, 0.13, 0.1, 0.21, -0.11, 0.055, 0.04);
    this.addBox(b, 0x342c26, 0.13, 0.1, 0.21, 0.11, 0.055, 0.04);
    this.addPart(b, new THREE.CylinderGeometry(0.24, 0.41, 0.62, 10, 1), 0xb16b40, 0, 0.38, 0);
    this.addPart(b, new THREE.TorusGeometry(0.405, 0.032, 5, 18), 0x7a4b31, 0, 0.085, 0, Math.PI / 2);
    this.addPart(b, new THREE.CylinderGeometry(0.2, 0.275, 0.4, 10, 1), 0xc28a52, 0, 0.87, 0);
    this.addPart(b, new THREE.TorusGeometry(0.255, 0.032, 5, 18), 0x5d3c2b, 0, 0.71, 0, Math.PI / 2);
    this.addBox(b, 0xd2a862, 0.075, 0.07, 0.025, 0, 0.71, 0.255);
    this.addBox(b, 0x5c3e2c, 0.045, 0.72, 0.022, -0.01, 0.9, 0.208, 0, 0, -0.58);
    this.addBox(b, 0x6d4c34, 0.2, 0.21, 0.13, -0.25, 0.72, 0, 0, 0.15, 0.06);
    this.addBox(b, 0x8b6546, 0.21, 0.075, 0.135, -0.25, 0.8, 0, 0, 0.15, 0.06);
    this.addBox(b, 0xb16b40, 0.1, 0.32, 0.11, -0.25, 0.85, 0.04, 0, 0, 0.2);
    this.addPart(b, new THREE.IcosahedronGeometry(0.062, 1), 0xf2d0a8, -0.31, 0.68, 0.06);
    this.addBox(b, 0xb16b40, 0.095, 0.3, 0.105, 0.25, 0.88, 0.07, 0, 0, -0.52);
    this.addPart(b, new THREE.IcosahedronGeometry(0.06, 1), 0xf2d0a8, 0.345, 0.77, 0.15);
    this.addPart(b, new THREE.TorusGeometry(0.205, 0.055, 6, 16), 0xd06443, 0, 1.11, 0, Math.PI / 2);
    this.addBox(b, 0xd06443, 0.085, 0.34, 0.045, -0.22, 0.95, -0.1, 0.25, 0, 0.25);
    this.addBox(b, 0xc45b3e, 0.07, 0.22, 0.04, -0.3, 0.8, -0.06, 0.15, 0, 0.35);
    this.addPart(b, new THREE.SphereGeometry(0.26, 10, 7), 0x2f565d, 0, 1.34, -0.02, 0, 0, 0, 1, 1.04, 0.96);
    this.addPart(b, new THREE.ConeGeometry(0.11, 0.24, 6), 0x2f565d, 0, 1.56, -0.12, -0.55, 0, 0);
    this.addPart(b, new THREE.TorusGeometry(0.19, 0.045, 6, 16), 0x3d6c72, 0, 1.34, 0.105);
    this.addPart(b, new THREE.SphereGeometry(0.16, 10, 7), 0xf2d0a8, 0, 1.34, 0.135, 0, 0, 0, 0.86, 1, 0.58);
    for (const sx of [-1, 1] as const) {
      this.addPart(b, new THREE.SphereGeometry(0.021, 6, 5), 0x2b2522, sx * 0.058, 1.36, 0.245);
      this.addPart(b, new THREE.SphereGeometry(0.028, 6, 4), 0xe6a285, sx * 0.1, 1.29, 0.21, 0, 0, 0, 1, 0.6, 0.3);
    }
    this.addBox(b, 0x9b5a45, 0.045, 0.012, 0.012, 0, 1.285, 0.242);
    this.addPart(b, new THREE.SphereGeometry(0.27, 10, 5, 0, TAU, 0, Math.PI * 0.48), 0x356168, 0, 1.13, -0.01, 0, 0, 0, 1, 0.55, 0.92);
    const bodyMesh = b.build(this.toonMat);
    if (bodyMesh) {
      bodyMesh.name = 'TravelerBody';
      this.playerBody.add(bodyMesh);
    }

    this.lanternRig.name = 'LanternRig';
    this.lanternRig.position.set(0.3, 0.86, 0.1);
    this.lanternRig.rotation.z = -0.14;
    this.playerBody.add(this.lanternRig);

    const pb = new ColoredMeshBuilder();
    this.addBar(pb, 0x6b4a31, 0, 0, 0, 0.28, 0.72, 0.26, 0.018, 0.013, 6);
    this.flatIco(pb, 0xd2a862, 0.28, 0.72, 0.26, 0.032, 0.032, 0.032);
    const poleMesh = pb.build(this.toonMat);
    if (poleMesh) {
      poleMesh.name = 'LanternPole';
      this.lanternRig.add(poleMesh);
    }

    this.lanternPendulum.name = 'LanternPendulum';
    this.lanternPendulum.position.set(0.28, 0.72, 0.26);
    this.lanternRig.add(this.lanternPendulum);

    const lb = new ColoredMeshBuilder();
    this.addCyl(lb, 0x6a5a3e, 0.018, 0.018, 0.1, 5, 0, -0.06, 0);
    this.addPart(lb, new THREE.ConeGeometry(0.115, 0.07, 6), 0x7e6b47, 0, -0.14, 0);
    this.addCyl(lb, 0x8d7850, 0.105, 0.095, 0.025, 6, 0, -0.312, 0);
    this.addPart(lb, new THREE.ConeGeometry(0.055, 0.07, 6), 0x7e6b47, 0, -0.36, 0);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.4;
      const c = Math.cos(a);
      const s = Math.sin(a);
      this.addBar(lb, 0x5a4c36, c * 0.094, -0.165, s * 0.094, c * 0.094, -0.3, s * 0.094, 0.012, 0.012, 5);
    }
    const cageMesh = lb.build(this.toonMat);
    if (cageMesh) {
      cageMesh.name = 'LanternCage';
      this.lanternPendulum.add(cageMesh);
    }
    const lg = new ColoredMeshBuilder();
    this.addPart(lg, new THREE.CylinderGeometry(0.076, 0.084, 0.14, 6, 1), 0xffd17a, 0, -0.235, 0);
    this.addPart(lg, new THREE.IcosahedronGeometry(0.062, 1), 0xfff0bf, 0, -0.235, 0);
    const glassMesh = lg.build(this.glowMat);
    if (glassMesh) {
      glassMesh.name = 'LanternGlass';
      this.lanternPendulum.add(glassMesh);
    }

    this.lanternLight.position.set(0, -0.235, 0);
    this.lanternLight.castShadow = false;
    this.lanternPendulum.add(this.lanternLight);

    this.playerRoot.visible = false;
  }
}
