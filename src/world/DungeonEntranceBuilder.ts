/**
 * v1.5「沉眠回廊」— 世界入口「潮汐台地 · 古代观潮所」程序化 3D 地标。
 *
 * 全部造型由基础几何 + 程序化 CanvasTexture 拼出（无外链模型 / 字体 / 贴图，
 * 不新增 PointLight）。静态石作 / 青蓝符光 / 暖金灯火分别合并成 3 个顶点色网格，
 * 另有 1 个旋涡光门 + 1 个旋转门环 + 1 个潮池水镜 + 2 圈涟漪 + 1 组上浮光点。
 *
 * update(dt, time, atm) 只改材质属性与 transform，不重建任何几何。
 */

import * as THREE from 'three';
import {
  CLOISTER_LAYOUT,
  DUNGEON_TITLE,
  isNearCloisterInteraction,
  mixSeed,
} from '../config/v15Config';
import type { AtmosphereState } from '../core/Atmosphere';
import { clamp } from '../core/utils';
import {
  ColoredMeshBuilder,
  makeToonGradient,
  makeToonVertexMaterial,
} from '../utils/ColoredMeshBuilder';
import { disposeObject3D } from '../utils/disposeObject3D';
import type { AmphibiousPhysics } from '../vehicle/AmphibiousPhysics';
import type { TerrainSampler } from './TerrainSampler';

const TAU = Math.PI * 2;
/** 石台顶面相对入口基准 height 的高度（group 原点 = 入口处地面）。 */
const DECK_Y = 0.36;
const PORTAL_Y = 2.28;
const POOL_X = -1.8;
const POOL_Z = 2.05;
const LAMP_X = 2.75;
const LAMP_Z = 1.15;
const STUMP_X = 2.0;
const STUMP_Z = 2.3;
const POINT_COUNT = 24;

/** Deterministic 0..1 hash; the builder contains no randomized calls. */
function hash01(seed: number, index: number): number {
  return mixSeed(seed, index) / 4294967296;
}

// ------------------------------------------------------------- arch shapes ---

function traceGateOpening(target: THREE.Shape | THREE.Path): void {
  // Starts 10 cm above the facade base: the hole then sits strictly inside the
  // outer silhouette (earcut-safe) and leaves a low stone threshold lip.
  target.moveTo(-1.36, 0.1);
  target.lineTo(-1.36, 2.3);
  target.quadraticCurveTo(-1.2, 3.4, 0, 3.95);
  target.quadraticCurveTo(1.2, 3.4, 1.36, 2.3);
  target.lineTo(1.36, 0.1);
  target.closePath();
}

/** Moon-crescent facade silhouette with a pointed-arch opening carved out. */
function createGateFacadeShape(): THREE.Shape {
  const half = 3.58;
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  shape.bezierCurveTo(-(half + 0.52), 1.85, -(half - 0.24), 3.55, -1.95, 4.28);
  shape.quadraticCurveTo(-0.95, 4.9, 0, 5.3);
  shape.quadraticCurveTo(0.95, 4.9, 1.95, 4.28);
  shape.bezierCurveTo(half - 0.24, 3.55, half + 0.52, 1.85, half, 0);
  shape.closePath();
  const hole = new THREE.Path();
  traceGateOpening(hole);
  shape.holes.push(hole);
  return shape;
}

function createGateOpeningFillShape(): THREE.Shape {
  const shape = new THREE.Shape();
  traceGateOpening(shape);
  return shape;
}

/** Light stone band hugging the pointed arch opening. */
function createGateBandShape(thickness: number): THREE.Shape {
  const outer = 1.36 + thickness;
  const shape = new THREE.Shape();
  shape.moveTo(-outer, 0);
  shape.lineTo(-outer, 2.3);
  shape.quadraticCurveTo(-(1.2 + thickness * 0.86), 3.4 + thickness * 0.9, 0, 3.95 + thickness);
  shape.quadraticCurveTo(1.2 + thickness * 0.86, 3.4 + thickness * 0.9, outer, 2.3);
  shape.lineTo(outer, 0);
  shape.closePath();
  const hole = new THREE.Path();
  traceGateOpening(hole);
  shape.holes.push(hole);
  return shape;
}

// ----------------------------------------------------------- canvas textures ---

function createPlaqueTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Deep tidal-stone plate with a soft top sheen.
  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#1c424d');
  bg.addColorStop(0.52, '#102d37');
  bg.addColorStop(1, '#0a2029');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 256);

  // Faint tide curls in the corners.
  ctx.save();
  ctx.globalAlpha = 0.2;
  ctx.strokeStyle = '#8ee9e2';
  ctx.lineWidth = 5;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(86, 250, 62 + i * 24, Math.PI * 1.08, Math.PI * 1.86);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(938, 250, 62 + i * 24, Math.PI * 1.14, Math.PI * 1.92);
    ctx.stroke();
  }
  ctx.restore();

  // Gilt double frame with subtle corner studs.
  ctx.strokeStyle = '#c8a56c';
  ctx.lineWidth = 7;
  ctx.strokeRect(16, 16, 992, 224);
  ctx.strokeStyle = 'rgba(200,165,108,0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(29, 29, 966, 198);
  ctx.fillStyle = '#e2c082';
  for (const [px, py] of [
    [29, 29],
    [995, 29],
    [29, 227],
    [995, 227],
  ] as [number, number][]) {
    ctx.beginPath();
    ctx.arc(px, py, 8, 0, TAU);
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Main title — system CJK serif only (no external fonts).
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#f4e3bb';
  ctx.font = '600 112px "Songti SC", "STSong", "SimSun", "Noto Serif SC", serif';
  const chars = Array.from(DUNGEON_TITLE);
  const spacing = 144;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], 512 + (i - (chars.length - 1) / 2) * spacing, 100);
  }
  ctx.restore();

  // Thin divider with a small diamond at the centre.
  ctx.strokeStyle = 'rgba(200,165,108,0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(352, 166);
  ctx.lineTo(500, 166);
  ctx.moveTo(524, 166);
  ctx.lineTo(672, 166);
  ctx.stroke();
  ctx.fillStyle = '#c8a56c';
  ctx.beginPath();
  ctx.moveTo(512, 157);
  ctx.lineTo(521, 166);
  ctx.lineTo(512, 175);
  ctx.lineTo(503, 166);
  ctx.closePath();
  ctx.fill();

  // Latin sub-line, hand-spaced for a quiet engraved rhythm.
  ctx.fillStyle = '#a8e5df';
  ctx.font = '500 30px Georgia, "Times New Roman", serif';
  const sub = 'TIDAL ECHOES';
  let subWidth = 0;
  for (const ch of sub) subWidth += ctx.measureText(ch).width + 9;
  let cursor = 512 - subWidth / 2;
  for (const ch of sub) {
    ctx.fillText(ch, cursor + ctx.measureText(ch).width / 2, 204);
    cursor += ctx.measureText(ch).width + 9;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createDotTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.32, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.68, 'rgba(255,255,255,0.32)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ------------------------------------------------------------------ shaders ---

const PORTAL_VERTEX = /* glsl */ `
varying vec2 vPortalUv;
void main() {
  vPortalUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const PORTAL_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uPulse;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
varying vec2 vPortalUv;

void main() {
  vec2 p = vPortalUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float swirl = 0.5 + 0.5 * sin(a * 3.0 + r * 8.0 - uTime * 1.05);
  float swirl2 = 0.5 + 0.5 * sin(a * 2.0 - r * 13.0 + uTime * 0.75 + 1.8);
  float ribbon = smoothstep(0.32, 0.92, swirl * (0.55 + 0.45 * swirl2));
  float core = 1.0 - smoothstep(0.05, 0.72, r);
  float rim = 1.0 - smoothstep(0.72, 1.0, r);
  vec3 col = uColorC * 0.9;
  col += uColorA * rim * (0.28 + swirl * 0.7);
  col += uColorA * ribbon * 0.55 * rim;
  col += uColorB * core * (0.5 + 0.22 * swirl2);
  col += vec3(0.9, 1.0, 1.0) * (1.0 - smoothstep(0.0, 0.2, r)) * 0.45;
  col *= uPulse;
  float alpha = 1.0 - smoothstep(0.86, 1.0, r);
  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * 世界入口地标：沉眠回廊 / TIDAL ECHOES。
 * 门面中心固定为 CLOISTER_LAYOUT.x / z，朝南（+Z）。
 */
export class DungeonEntranceBuilder {
  readonly group = new THREE.Group();
  /** Ground-level gate centre in world space. */
  readonly entrancePosition = new THREE.Vector3();

  private readonly scene: THREE.Scene;
  private readonly terrain: TerrainSampler;
  private readonly physics: AmphibiousPhysics;
  private readonly baseY: number;

  private readonly gradient: THREE.Texture;
  private readonly staticMat: THREE.MeshToonMaterial;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly lampMat: THREE.MeshBasicMaterial;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly portalMat: THREE.ShaderMaterial;
  private readonly portalTime = { value: 0 };
  private readonly portalPulse = { value: 1 };
  private readonly signTexture: THREE.CanvasTexture | null;
  private readonly plaqueMat: THREE.MeshBasicMaterial | null;
  private dotTexture: THREE.Texture | null = null;

  private readonly ringPivot = new THREE.Group();
  private readonly rippleMeshes: THREE.Mesh[] = [];
  private readonly rippleMats: THREE.MeshBasicMaterial[] = [];
  private points: THREE.Points | null = null;
  private pointBaseX: Float32Array | null = null;
  private pointBaseY: Float32Array | null = null;
  private pointBaseZ: Float32Array | null = null;
  private pointPhase: Float32Array | null = null;
  private pointRise: Float32Array | null = null;
  private pointSpeed: Float32Array | null = null;

  private lowDetail = false;
  private rippleClock = 0;
  private disposed = false;

  constructor(scene: THREE.Scene, terrain: TerrainSampler, physics: AmphibiousPhysics) {
    this.scene = scene;
    this.terrain = terrain;
    this.physics = physics;
    this.baseY = terrain.getHeight(CLOISTER_LAYOUT.x, CLOISTER_LAYOUT.z);

    this.group.name = 'TidalCloisterEntrance';
    this.group.position.set(CLOISTER_LAYOUT.x, this.baseY, CLOISTER_LAYOUT.z);
    this.entrancePosition.set(CLOISTER_LAYOUT.x, this.baseY, CLOISTER_LAYOUT.z);

    this.gradient = makeToonGradient();
    this.staticMat = makeToonVertexMaterial(this.gradient);
    this.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.glowMat.color.setScalar(1.22);
    this.lampMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.ringMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    this.portalMat = new THREE.ShaderMaterial({
      vertexShader: PORTAL_VERTEX,
      fragmentShader: PORTAL_FRAGMENT,
      uniforms: {
        uTime: this.portalTime,
        uPulse: this.portalPulse,
        uColorA: { value: new THREE.Color(0x6cebe8) },
        uColorB: { value: new THREE.Color(0xffdb9a) },
        uColorC: { value: new THREE.Color(0x0a3e52) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.signTexture = createPlaqueTexture();
    this.plaqueMat = this.signTexture
      ? new THREE.MeshBasicMaterial({
          map: this.signTexture,
          transparent: true,
          alphaTest: 0.01,
          toneMapped: false,
        })
      : null;

    const stone = new ColoredMeshBuilder();
    const glow = new ColoredMeshBuilder();
    const lamp = new ColoredMeshBuilder();
    this.buildBase(stone, glow);
    this.buildFacade(stone, glow);
    this.buildWings(stone, glow);
    this.buildColumns(stone, glow);
    this.buildLamps(stone, lamp);
    this.buildPool(stone, glow);
    this.buildCourtyard(stone, glow);
    this.buildMoss(stone);
    this.flush(stone, glow, lamp);
    this.buildPortal();
    this.buildPlaqueMesh();
    this.buildRipples();
    this.buildParticles();
    this.registerObstacles();

    scene.add(this.group);
  }

  // ------------------------------------------------------------- primitives ---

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
    // ColoredMeshBuilder.add() clones the geometry; the temporary source is ours to free.
    geo.dispose();
  }

  private addBox(
    builder: ColoredMeshBuilder,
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
    this.addPart(builder, new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
  }

  private addIco(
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
    this.addPart(builder, new THREE.IcosahedronGeometry(1, 0), color, x, y, z, rx, ry, rz, sx, sy, sz);
  }

  // ------------------------------------------------------------------ base ---

  private buildBase(stone: ColoredMeshBuilder, glow: ColoredMeshBuilder): void {
    const fx = CLOISTER_LAYOUT.x;
    const fz = CLOISTER_LAYOUT.z;
    // The stone skirt reaches below the lowest footprint corner → never floats.
    const lowest = this.terrain.getFootprintMinHeight(fx, fz, 4.3, 3.35);
    const skirtBottom = lowest - this.baseY - 0.42;
    const skirtH = 0.1 - skirtBottom;

    this.addPart(
      stone,
      new THREE.CylinderGeometry(4.04, 4.16, skirtH, 30, 1),
      0x40534c,
      0,
      skirtBottom + skirtH / 2,
      0,
      0,
      0,
      0,
      1,
      1,
      0.77,
    );
    // Mossy water-line band just above the grass.
    this.addPart(
      stone,
      new THREE.TorusGeometry(4.12, 0.075, 6, 44),
      0x3c523f,
      0,
      0.075,
      0,
      Math.PI / 2,
      0,
      0,
      1,
      0.77,
      1,
    );
    // Lower plinth step.
    this.addPart(
      stone,
      new THREE.CylinderGeometry(4.26, 4.36, 0.18, 30, 1),
      0x5e7479,
      0,
      0.08,
      0,
      0,
      0,
      0,
      1,
      1,
      0.77,
    );
    // Upper deck.
    this.addPart(
      stone,
      new THREE.CylinderGeometry(3.82, 3.93, 0.2, 30, 1),
      0x7c9091,
      0,
      0.26,
      0,
      0,
      0,
      0,
      1,
      1,
      0.77,
    );
    // Pale mossy rim around the deck edge.
    this.addPart(
      stone,
      new THREE.TorusGeometry(3.865, 0.062, 6, 46),
      0x94a79b,
      0,
      DECK_Y,
      0,
      Math.PI / 2,
      0,
      0,
      1,
      0.77,
      1,
    );

    // Tide-pattern inlay arcs on the deck, opening toward the courtyard (+Z).
    // RingGeometry is rotated -90° around X: XY angle -90° lands on +Z (courtyard side)
    // and the normal faces up, so the inlays remain visible from the world camera.
    const arcDefs: [number, number, number][] = [
      [2.5, 2.56, 2.3],
      [2.68, 2.72, 1.9],
      [2.86, 2.89, 1.3],
    ];
    for (const [r0, r1, len] of arcDefs) {
      this.addPart(
        glow,
        new THREE.RingGeometry(r0, r1, 48, 1, -Math.PI / 2 - len / 2, len),
        0x4fd1d4,
        0,
        DECK_Y + 0.012,
        0,
        -Math.PI / 2,
        0,
        0,
        1,
        0.77,
        1,
      );
    }
    for (let i = 0; i < 9; i++) {
      const a = 0.45 + (i / 8) * 2.3;
      this.addBox(
        glow,
        0xc9a25f,
        0.065,
        0.018,
        0.2,
        Math.cos(a) * 2.6,
        DECK_Y + 0.016,
        Math.sin(a) * 2.6 * 0.77,
        0,
        Math.PI / 2 - a,
        0,
      );
    }

    // Two broad shallow steps down to the courtyard.
    // (tall bodies so their lower halves stay buried even where the slope dips)
    this.addBox(stone, 0x758b8d, 3.3, 0.34, 0.4, 0, 0.07, 2.98);
    this.addBox(stone, 0x6b8084, 2.7, 0.34, 0.34, 0, -0.05, 3.25);
    this.addBox(stone, 0x8da09f, 1.9, 0.035, 0.3, 0, 0.285, 2.92);
    // Step inlay glints (front faces).
    this.addBox(glow, 0x63dedd, 0.92, 0.032, 0.02, 0, 0.17, 3.185);
    this.addBox(glow, 0xd2b070, 0.6, 0.026, 0.02, 0, 0.065, 3.425);
    for (const side of [-1, 1]) {
      this.addBox(glow, 0x63dedd, 0.035, 0.08, 0.02, side * 1.06, 0.17, 3.185);
      this.addBox(glow, 0x63dedd, 0.035, 0.065, 0.02, side * 0.85, 0.065, 3.425);
    }
  }

  // ---------------------------------------------------------------- facade ---

  private buildFacade(stone: ColoredMeshBuilder, glow: ColoredMeshBuilder): void {
    const deck = DECK_Y;

    // Dark recess behind the portal so the pointed opening never shows sky.
    const cavity = createGateOpeningFillShape();
    this.addPart(stone, new THREE.ShapeGeometry(cavity, 14), 0x0a1c24, 0, deck, -0.31);
    this.addPart(stone, new THREE.ShapeGeometry(cavity, 14), 0x102a34, 0, deck, -0.18);

    // Main crescent gate body.
    const facade = new THREE.ExtrudeGeometry(createGateFacadeShape(), {
      depth: 0.78,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.07,
      bevelSegments: 2,
      curveSegments: 16,
    });
    facade.translate(0, 0, -0.28);
    this.addPart(stone, facade, 0x6d8287, 0, deck, 0);

    // Light stone band tracing the pointed arch.
    const band = new THREE.ExtrudeGeometry(createGateBandShape(0.2), {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 1,
      curveSegments: 14,
    });
    band.translate(0, 0, 0.42);
    this.addPart(stone, band, 0x8da09f, 0, deck, 0);

    // Alternating voussoir blocks along both sides of the pointed arch.
    for (const side of [-1, 1] as const) {
      for (let j = 0; j < 5; j++) {
        const t = (j + 0.5) / 5;
        const one = (1 - t) * (1 - t);
        const two = 2 * t * (1 - t);
        const three = t * t;
        const px = one * 1.36 + two * 1.2 + three * 0;
        const py = one * 2.3 + two * 3.4 + three * 3.95;
        let dx = 2 * (1 - t) * (1.2 - 1.36) + 2 * t * (0 - 1.2);
        let dy = 2 * (1 - t) * (3.4 - 2.3) + 2 * t * (3.95 - 3.4);
        const len = Math.hypot(dx, dy) || 1;
        dx /= len;
        dy /= len;
        const nx = dy;
        const ny = -dx;
        const bx = side * (px + nx * 0.1);
        const by = py + ny * 0.1;
        this.addBox(
          stone,
          j % 2 === 0 ? 0xa0b1ab : 0x879d99,
          0.27,
          0.2,
          0.13,
          bx,
          deck + by,
          0.56,
          0,
          0,
          Math.atan2(dy, side * dx),
        );
      }
    }

    // Keystone with a cyan tide gem.
    this.addBox(stone, 0xa9bab2, 0.26, 0.26, 0.19, 0, deck + 3.98, 0.585, 0, 0, Math.PI / 4);
    this.addPart(
      glow,
      new THREE.OctahedronGeometry(0.075, 0),
      0xbdf7f2,
      0,
      deck + 3.98,
      0.7,
      0,
      0,
      Math.PI / 4,
    );

    // Jamb ashlar blocks plus two long luminous tide-runed strips.
    for (const side of [-1, 1] as const) {
      for (let j = 0; j < 4; j++) {
        this.addBox(
          stone,
          j % 2 === 0 ? 0x91a5a0 : 0x7f9492,
          0.2,
          0.38,
          0.13,
          side * 1.46,
          deck + 0.74 + j * 0.46,
          0.585,
        );
      }
      this.addBox(glow, 0x66dcdc, 0.055, 1.42, 0.025, side * 1.46, deck + 1.52, 0.657);
      for (const yy of [0.98, 1.52, 2.06]) {
        this.addBox(glow, 0xd6fff5, 0.15, 0.035, 0.022, side * 1.46, deck + yy, 0.66);
      }
    }
    // Faint cyan halo just behind the waterscreen rim.
    this.addPart(
      glow,
      new THREE.TorusGeometry(1.34, 0.022, 5, 44),
      0x4bbcc6,
      0,
      PORTAL_Y,
      -0.1,
    );

    // Hand-hewn stones hugging the outer silhouette (breaks the perfect curve).
    const rimStones: [number, number][] = [
      [3.77, 0.78],
      [3.76, 1.55],
      [3.48, 2.5],
      [2.99, 3.35],
      [2.46, 3.86],
      [1.5, 4.55],
      [0.93, 4.82],
    ];
    const rimColors = [0x74898c, 0x839895, 0x677e83, 0x8da09b];
    for (const side of [-1, 1] as const) {
      rimStones.forEach(([px, py], i) => {
        const h = hash01(0x51a7, i * 2 + (side > 0 ? 1 : 0));
        const s = 0.2 + h * 0.14;
        this.addIco(
          stone,
          rimColors[(i + (side > 0 ? 1 : 0)) % rimColors.length],
          side * (px + (h - 0.5) * 0.08),
          deck + py + (h - 0.5) * 0.08,
          0.12,
          s,
          s * 1.15,
          s * 0.95,
          h * 2,
          h * 4,
          0.15,
        );
      });
    }

    // Buttress feet on the ground.
    for (const side of [-1, 1] as const) {
      this.addBox(stone, 0x62777d, 0.52, 0.62, 1.16, side * 3.34, deck + 0.31, 0.1);
      this.addBox(stone, 0x889c9a, 0.62, 0.1, 1.24, side * 3.34, deck + 0.66, 0.1);
    }

    // Plaque stone surround. The textured plane is added after the merge flush.
    this.addBox(stone, 0x3a5259, 2.04, 0.52, 0.12, 0, 4.84, 0.585);
    this.addBox(stone, 0x8fa39f, 2.14, 0.05, 0.17, 0, 5.12, 0.585);
    this.addBox(stone, 0x8fa39f, 2.14, 0.05, 0.17, 0, 4.56, 0.585);
    for (const side of [-1, 1] as const) {
      this.addBox(stone, 0x9aada8, 0.055, 0.62, 0.17, side * 1.06, 4.84, 0.585);
    }
    // Small crown star above the plaque.
    this.addPart(
      glow,
      new THREE.OctahedronGeometry(0.105, 0),
      0xf2d28b,
      0,
      deck + 4.98,
      0.57,
      0,
      0,
      Math.PI / 4,
      1,
      1.2,
      1.2,
    );
  }

  // ----------------------------------------------------------------- wings ---

  private buildWings(stone: ColoredMeshBuilder, glow: ColoredMeshBuilder): void {
    const deck = DECK_Y;
    for (const side of [-1, 1] as const) {
      const x = side * 3.04;
      this.addBox(stone, 0x6b8186, 1.0, 0.5, 1.36, x, deck + 0.25, -0.3);
      this.addBox(stone, 0x798f91, 0.86, 0.86, 1.16, x, deck + 0.93, -0.3);
      this.addBox(stone, 0x8ea2a0, 0.98, 0.14, 1.3, x, deck + 1.43, -0.3);
      this.addBox(stone, 0x6f8589, 0.64, 0.5, 0.86, x, deck + 1.75, -0.32);
      this.addBox(stone, 0x8a9e9c, 0.78, 0.12, 1.0, x, deck + 2.06, -0.32);

      // Carved curling wave scroll with a luminous pearl.
      const arc = 4.1;
      const start = side > 0 ? 0.55 : Math.PI - 0.55 - arc;
      this.addPart(
        stone,
        new THREE.TorusGeometry(0.43, 0.115, 7, 22, arc),
        0x9bafa9,
        x,
        deck + 2.5,
        -0.12,
        0,
        0,
        start,
      );
      this.addPart(
        stone,
        new THREE.TorusGeometry(0.21, 0.072, 6, 16, 3.3),
        0xb0c2ba,
        x,
        deck + 2.46,
        0.0,
        0,
        0,
        side > 0 ? 2.2 : Math.PI - 2.2 - 3.3,
      );
      this.addPart(glow, new THREE.IcosahedronGeometry(0.088, 1), 0x9af4ef, x, deck + 2.5, 0.13);
      this.addPart(
        glow,
        new THREE.TorusGeometry(0.14, 0.03, 5, 16),
        0xf0cd86,
        x,
        deck + 2.5,
        0.14,
      );
      // Two small warm tide dashes on the wing face.
      for (let j = 0; j < 2; j++) {
        this.addBox(
          glow,
          j === 0 ? 0x6de0dd : 0xf0cc84,
          0.32 - j * 0.1,
          0.04,
          0.025,
          x + side * 0.12 * (j === 0 ? -1 : 1),
          deck + 1.16 + j * 0.18,
          0.42,
        );
      }
    }
  }

  // --------------------------------------------------------------- columns ---

  private buildColumns(stone: ColoredMeshBuilder, glow: ColoredMeshBuilder): void {
    const deck = DECK_Y;
    const columns = [
      { side: -1, height: 2.0, broken: false },
      { side: 1, height: 1.28, broken: true },
    ];
    for (const col of columns) {
      const x = col.side * 2.23;
      const z = 0.44;
      const H = col.height;
      const shaftBottom = 0.69;
      this.addPart(
        stone,
        new THREE.CylinderGeometry(0.56, 0.62, 0.2, 10, 1),
        0x829693,
        x,
        deck + 0.1,
        z,
      );
      this.addPart(
        stone,
        new THREE.CylinderGeometry(0.45, 0.52, 0.12, 10, 1),
        0x94a7a0,
        x,
        deck + 0.26,
        z,
      );
      this.addPart(
        stone,
        new THREE.TorusGeometry(0.4, 0.055, 6, 20),
        0xaabbb2,
        x,
        deck + 0.33,
        z,
        Math.PI / 2,
      );
      this.addPart(
        stone,
        new THREE.CylinderGeometry(0.3, 0.37, H, 10, 3),
        0x899d99,
        x,
        shaftBottom + H / 2,
        z,
      );

      // Three glowing tide rings; the warm marker faces the courtyard.
      for (let k = 0; k < 3; k++) {
        const yy = shaftBottom + H * (0.14 + k * 0.28);
        const radius = 0.37 - 0.07 * ((yy - shaftBottom) / H) + 0.012;
        this.addPart(
          glow,
          new THREE.TorusGeometry(radius, 0.028, 5, 24),
          k === 1 ? 0xf2cf87 : 0x6be1df,
          x,
          yy,
          z,
          Math.PI / 2,
        );
        this.addPart(
          glow,
          new THREE.OctahedronGeometry(0.052, 0),
          k === 1 ? 0x6be1df : 0xf6d28c,
          x,
          yy,
          z + radius + 0.02,
          0,
          0,
          Math.PI / 4,
        );
      }

      if (!col.broken) {
        const top = shaftBottom + H;
        this.addPart(
          stone,
          new THREE.CylinderGeometry(0.47, 0.33, 0.18, 10, 1),
          0x96a9a3,
          x,
          top + 0.09,
          z,
        );
        this.addBox(stone, 0x9cb0aa, 0.84, 0.11, 0.84, x, top + 0.235, z);
        this.addPart(
          stone,
          new THREE.CylinderGeometry(0.2, 0.29, 0.18, 10, 1),
          0x899d99,
          x,
          top + 0.38,
          z,
        );
        // Small flame bowl at the top of the full column.
        this.addPart(
          stone,
          new THREE.CylinderGeometry(0.18, 0.13, 0.1, 8, 1),
          0x9eb1aa,
          x,
          top + 0.52,
          z,
        );
        this.addPart(
          glow,
          new THREE.IcosahedronGeometry(0.095, 0),
          0xffd48c,
          x,
          top + 0.63,
          z,
          0,
          0,
          0,
          1,
          1.35,
          1,
        );
      } else {
        // Jagged broken crown.
        const top = shaftBottom + H;
        const chunks: [number, number, number, number][] = [
          [0.16, 0.02, 0.14, 0.18],
          [-0.13, 0.03, 0.15, 0.22],
          [0.02, 0.05, -0.16, 0.2],
        ];
        chunks.forEach(([ox, oy, oz, s], i) => {
          this.addIco(
            stone,
            i % 2 === 0 ? 0x93a7a1 : 0x7d9291,
            x + ox,
            top + oy + s * 0.3,
            z + oz,
            s,
            s * 1.3,
            s * 0.9,
            i * 0.6,
            i * 1.1,
            0.2,
          );
        });
      }
      // Mossy skirt at the column foot.
      this.addIco(stone, 0x516b48, x - col.side * 0.34, deck + 0.09, z + 0.23, 0.3, 0.09, 0.24, 0, 0.4, 0);
      this.addIco(stone, 0x5f7a50, x + col.side * 0.36, deck + 0.1, z - 0.2, 0.24, 0.08, 0.22, 0, 1.1, 0);
    }
  }

  // ----------------------------------------------------------------- lamps ---

  private buildLamps(stone: ColoredMeshBuilder, lamp: ColoredMeshBuilder): void {
    for (const side of [-1, 1] as const) {
      const x = side * LAMP_X;
      const z = LAMP_Z;
      this.addBox(stone, 0x81958f, 0.46, 0.12, 0.46, x, 0.42, z);
      this.addPart(
        stone,
        new THREE.CylinderGeometry(0.17, 0.23, 0.3, 8, 1),
        0x92a59c,
        x,
        0.63,
        z,
      );
      this.addBox(stone, 0x9dafa5, 0.34, 0.07, 0.34, x, 0.81, z);
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          this.addBox(stone, 0x73898a, 0.055, 0.26, 0.055, x + sx * 0.125, 0.95, z + sz * 0.125);
        }
      }
      // Warm core (kept in the separate lamp material for independent flicker).
      this.addBox(lamp, 0xffd489, 0.17, 0.24, 0.17, x, 0.95, z);
      this.addBox(lamp, 0xffefc2, 0.085, 0.15, 0.085, x, 0.95, z);
      this.addBox(stone, 0x8ea29f, 0.36, 0.045, 0.36, x, 1.075, z);
      this.addPart(
        stone,
        new THREE.ConeGeometry(0.31, 0.2, 4, 1),
        0x6a8085,
        x,
        1.18,
        z,
        0,
        Math.PI / 4,
        0,
      );
      this.addPart(stone, new THREE.IcosahedronGeometry(0.065, 0), 0x9bafaa, x, 1.34, z);
      // Mossy foot.
      this.addIco(stone, 0x4f6947, x + 0.25, 0.41, z - 0.2, 0.22, 0.07, 0.18, 0, 0.7, 0);
      this.addIco(stone, 0x5d7a51, x - 0.27, 0.4, z + 0.19, 0.18, 0.06, 0.16, 0, 0.2, 0);
    }
  }

  // ------------------------------------------------------------------ pool ---

  private buildPool(stone: ColoredMeshBuilder, glow: ColoredMeshBuilder): void {
    const px = POOL_X;
    const pz = POOL_Z;
    const poolMat = new THREE.MeshBasicMaterial({
      color: 0x174553,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const pool = new THREE.Mesh(new THREE.CircleGeometry(0.8, 30), poolMat);
    pool.name = 'TidePoolWater';
    pool.rotation.x = -Math.PI / 2;
    pool.scale.set(0.92, 0.6, 1);
    pool.position.set(px, DECK_Y + 0.014, pz);
    pool.renderOrder = 1;
    this.group.add(pool);

    // Stone rim and mossy stones.
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU + 0.12;
      const h = hash01(0x20a1, i);
      const x = px + Math.cos(a) * 0.84;
      const z = pz + Math.sin(a) * 0.54;
      const sy = 0.08 + h * 0.05;
      this.addIco(
        stone,
        i % 3 === 0 ? 0x6f8582 : 0x839792,
        x,
        DECK_Y + 0.03 + sy * 0.4,
        z,
        0.19 + h * 0.12,
        sy,
        0.16 + h * 0.1,
        h * 2,
        h * 5,
        0.1,
      );
      if (i % 4 === 0) {
        this.addIco(stone, 0x4d6847, x + 0.05, DECK_Y + 0.08 + sy, z - 0.03, 0.2, 0.06, 0.17, 0, h * 3, 0);
      }
    }
    // Glints under the water surface.
    for (let i = 0; i < 5; i++) {
      const h1 = hash01(0x30b2, i * 2);
      const h2 = hash01(0x30b2, i * 2 + 1);
      this.addPart(
        glow,
        new THREE.OctahedronGeometry(0.022 + h1 * 0.02, 0),
        i % 2 === 0 ? 0x86f3ec : 0xffd790,
        px + (h1 - 0.5) * 0.9,
        DECK_Y + 0.022,
        pz + (h2 - 0.5) * 0.5,
        0,
        0,
        Math.PI / 4,
        1,
        0.4,
        1,
      );
    }
    // Two shells near the pool.
    this.addIco(stone, 0xe9d6bd, px + 0.96, DECK_Y + 0.06, pz - 0.46, 0.16, 0.08, 0.1, 0, 0.5, 0.3);
    this.addIco(stone, 0xe2c1ae, px - 0.98, DECK_Y + 0.06, pz + 0.3, 0.13, 0.07, 0.09, 0, 1.8, -0.2);
  }

  // ------------------------------------------------------------- courtyard ---

  private buildCourtyard(stone: ColoredMeshBuilder, glow: ColoredMeshBuilder): void {
    const slabX = [-0.26, 0.22, -0.12, 0.24, -0.04];
    const slabZ = [3.94, 4.2, 4.46, 4.71, 4.95];
    const slabRot = [0.08, -0.1, 0.06, -0.07, 0.03];
    for (let i = 0; i < 5; i++) {
      const lx = slabX[i];
      const lz = slabZ[i];
      const rot = slabRot[i];
      const wx = CLOISTER_LAYOUT.x + lx;
      const wz = CLOISTER_LAYOUT.z + lz;
      // Semi-buried paving slab: only a few centimetres proud of the terrain.
      const top = this.terrain.getHeight(wx, wz) - this.baseY + 0.04;
      this.addBox(stone, 0x6f8688, 0.98, 0.13, 0.58, lx, top - 0.095, lz, 0, rot, 0);
      this.addBox(stone, 0x8ea3a0, 0.88, 0.03, 0.49, lx, top - 0.015, lz, 0, rot, 0);
      // Inlaid tide ring + two short wave strokes.
      this.addPart(
        glow,
        new THREE.RingGeometry(0.17, 0.2, 18, 1),
        0x62dbdc,
        lx + Math.cos(rot) * 0.12,
        top + 0.004,
        lz - Math.sin(rot) * 0.12,
        -Math.PI / 2,
        0,
        rot,
      );
      this.addBox(glow, 0xd9b36c, 0.17, 0.014, 0.032, lx - 0.19, top + 0.004, lz + 0.1, 0, rot, 0);
      this.addBox(glow, 0xd9b36c, 0.12, 0.014, 0.032, lx - 0.16, top + 0.004, lz - 0.07, 0, rot, 0);
    }

    // A low broken stone stump on the right, out of the interactive corridor.
    const sx = STUMP_X;
    const sz = STUMP_Z;
    this.addPart(
      stone,
      new THREE.CylinderGeometry(0.26, 0.33, 0.5, 9, 1),
      0x788d8a,
      sx,
      DECK_Y + 0.24,
      sz,
      0,
      0.4,
      0,
    );
    this.addPart(
      stone,
      new THREE.CylinderGeometry(0.3, 0.3, 0.07, 9, 1),
      0x94a6a0,
      sx + 0.03,
      DECK_Y + 0.51,
      sz,
      0.08,
      0.4,
      0.12,
    );
    this.addIco(stone, 0x6d8384, sx + 0.05, DECK_Y + 0.6, sz - 0.03, 0.14, 0.11, 0.12, 0.4, 0.2, 0.3);
    // Fallen column piece lying beside it.
    this.addPart(
      stone,
      new THREE.CylinderGeometry(0.16, 0.18, 0.5, 8, 1),
      0x7e9390,
      sx + 0.46,
      DECK_Y + 0.15,
      sz - 0.28,
      Math.PI / 2 - 0.1,
      0.75,
      0,
      1,
      1,
      1,
    );
    this.addIco(stone, 0x506b48, sx + 0.47, DECK_Y + 0.26, sz - 0.26, 0.22, 0.07, 0.16, 0, 0.8, 0);
    this.addIco(stone, 0x5d7750, sx - 0.2, DECK_Y + 0.38, sz + 0.2, 0.2, 0.06, 0.17, 0, 0.3, 0);

    // Little pebbles hugging the walkway.
    const pebbles: [number, number, number][] = [
      [-0.85, 4.1, 0.11],
      [0.86, 4.35, 0.1],
      [0.9, 4.85, 0.12],
      [-0.82, 4.78, 0.09],
      [-1.2, 3.62, 0.16],
      [1.25, 3.7, 0.13],
    ];
    pebbles.forEach(([px, pz, s], i) => {
      const wy = this.terrain.getHeight(CLOISTER_LAYOUT.x + px, CLOISTER_LAYOUT.z + pz) - this.baseY;
      this.addIco(
        stone,
        i % 2 === 0 ? 0x7b8f8c : 0x6a7f7f,
        px,
        wy + s * 0.5,
        pz,
        s,
        s * 0.7,
        s * 0.85,
        0.2,
        i * 1.3,
        0.15,
      );
    });
  }

  // ---------------------------------------------------------- moss & grass ---

  private buildMoss(stone: ColoredMeshBuilder): void {
    // Mossy stones along the oval base rim (skip the front steps).
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * TAU + 0.1;
      const rx = 4.02 * Math.cos(a);
      const rz = 3.1 * Math.sin(a);
      if (rz > 2.72 && Math.abs(rx) < 2.25) continue;
      const h = hash01(0x5a17, i);
      const sy = 0.16 + h * 0.16;
      this.addIco(
        stone,
        i % 3 === 0 ? 0x73888a : i % 3 === 1 ? 0x849893 : 0x667d80,
        rx,
        0.1 + sy * 0.45,
        rz,
        0.3 + h * 0.22,
        sy,
        0.28 + h * 0.16,
        h * 2,
        h * 5,
        0.2,
      );
      if (i % 3 === 0) {
        this.addIco(
          stone,
          0x4f6947,
          rx + 0.08,
          0.1 + sy,
          rz - 0.05,
          0.31,
          0.085,
          0.27,
          0,
          h * 3.3,
          0,
        );
      }
    }

    // Low grassy mound blending the rear of the plinth into the slope.
    for (let i = 0; i < 5; i++) {
      const x = -2.8 + i * 1.4;
      const z = -1.95 - (i % 2) * 0.25;
      this.addIco(stone, i % 2 === 0 ? 0x4a6142 : 0x536d49, x, 0.06, z, 1.15, 0.3, 0.82, 0, i * 0.6, 0);
    }

    // Moss cushions on the deck & wings (kept away from the centre line).
    const cushions: [number, number, number, number][] = [
      [-3.06, -0.25, DECK_Y + 2.165, 0.3],
      [3.08, -0.3, DECK_Y + 2.165, 0.26],
      [-3.1, 1.3, DECK_Y + 0.015, 0.3],
      [1.75, 1.75, DECK_Y + 0.015, 0.2],
      [-1.0, 0.95, DECK_Y + 0.015, 0.2],
      [1.15, 1.0, DECK_Y + 0.015, 0.2],
      [-0.6, 1.55, DECK_Y + 0.015, 0.15],
      [0.62, 1.5, DECK_Y + 0.015, 0.15],
    ];
    cushions.forEach(([x, z, y, s], i) => {
      this.addIco(
        stone,
        i % 2 === 0 ? 0x516b48 : 0x5e7a50,
        x,
        y + 0.04,
        z,
        s,
        0.075,
        s * 0.85,
        0,
        i * 1.1,
        0,
      );
    });
    // Mossy shoulder caps sitting on the wing ledges (not floating).
    for (const side of [-1, 1] as const) {
      this.addIco(stone, 0x4e6846, side * 2.86, DECK_Y + 2.16, -0.55, 0.34, 0.08, 0.28, 0, side * 0.6, 0);
      this.addIco(stone, 0x5c764e, side * 3.24, DECK_Y + 2.16, -0.08, 0.24, 0.07, 0.22, 0, side * 0.3, 0);
      this.addIco(stone, 0x516b48, side * 3.24, DECK_Y + 1.535, 0.22, 0.26, 0.075, 0.22, 0, side * 1.4, 0);
    }

    // Small grass tufts around the rim.
    const tuftAngles = [0.35, 0.95, 2.15, 2.75, 3.5, 4.1, 4.95, 5.65];
    tuftAngles.forEach((a, ti) => {
      const cx = 4.02 * Math.cos(a);
      const cz = 3.04 * Math.sin(a);
      for (let b = 0; b < 3; b++) {
        const h1 = hash01(0x7201, ti * 5 + b);
        const h2 = hash01(0x7202, ti * 5 + b);
        this.addPart(
          stone,
          new THREE.ConeGeometry(0.03, 0.22 + h1 * 0.12, 4, 1),
          b === 1 ? 0x7b9559 : 0x678250,
          cx + (h2 - 0.5) * 0.22,
          0.2 + h1 * 0.08,
          cz + (h1 - 0.5) * 0.2,
          (h2 - 0.5) * 0.5,
          h1 * 2,
          (h1 - 0.5) * 0.4,
        );
      }
    });
  }

  // ----------------------------------------------------------------- flush ---

  private flush(
    stone: ColoredMeshBuilder,
    glow: ColoredMeshBuilder,
    lamp: ColoredMeshBuilder,
  ): void {
    const stoneMesh = stone.build(this.staticMat);
    if (stoneMesh) {
      stoneMesh.name = 'CloisterStone';
      this.group.add(stoneMesh);
    }
    const glowMesh = glow.build(this.glowMat);
    if (glowMesh) {
      glowMesh.name = 'CloisterTideGlow';
      this.group.add(glowMesh);
    }
    const lampMesh = lamp.build(this.lampMat);
    if (lampMesh) {
      lampMesh.name = 'CloisterLampGlow';
      this.group.add(lampMesh);
    }
  }

  // ---------------------------------------------------------------- portal ---

  private buildPortal(): void {
    const portalGeo = new THREE.CircleGeometry(1.2, 56);
    const portal = new THREE.Mesh(portalGeo, this.portalMat);
    portal.name = 'CloisterVortexPortal';
    portal.position.set(0, PORTAL_Y, 0.03);
    portal.renderOrder = 3;
    this.group.add(portal);

    // Rotating tide ring / rune beads / inner arcs merged into one additive mesh.
    const ring = new ColoredMeshBuilder();
    this.addPart(ring, new THREE.TorusGeometry(1.245, 0.038, 6, 52), 0xa6f2ee, 0, 0, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2;
      const r = 1.245;
      const warm = i % 2 === 1;
      this.addPart(
        ring,
        new THREE.OctahedronGeometry(i % 2 === 0 ? 0.072 : 0.052, 0),
        warm ? 0xffd58f : 0x9ff5f2,
        Math.cos(a) * r,
        Math.sin(a) * r,
        0.015,
        0,
        0,
        a + Math.PI / 4,
        1,
        1,
        0.55,
      );
    }
    this.addPart(ring, new THREE.TorusGeometry(1.06, 0.017, 5, 26, 1.65), 0xf7d797, 0, 0, 0, 0, 0, 0.3);
    this.addPart(ring, new THREE.TorusGeometry(1.06, 0.017, 5, 26, 1.65), 0x86eae6, 0, 0, 0, 0, 0, 3.45);
    const ringGeo = ring.buildGeometry();
    if (ringGeo) {
      ringGeo.computeBoundingSphere();
      const mesh = new THREE.Mesh(ringGeo, this.ringMat);
      mesh.name = 'CloisterPortalRing';
      this.ringPivot.position.set(0, PORTAL_Y, 0.14);
      this.ringPivot.add(mesh);
      this.group.add(this.ringPivot);
    }

    // Tiny warm sparkles suspended in front of the portal (merged into the ring mesh above
    // would rotate with it, so keep them as a few static glow beads on the frame instead).
    const beads = new ColoredMeshBuilder();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.5;
      this.addPart(
        beads,
        new THREE.OctahedronGeometry(0.03, 0),
        i % 2 === 0 ? 0xffe5a8 : 0xa6f2ee,
        Math.cos(a) * 1.12,
        PORTAL_Y + Math.sin(a) * 1.12,
        0.7,
        0,
        0,
        Math.PI / 4,
      );
    }
    const beadMesh = beads.build(this.glowMat);
    if (beadMesh) {
      beadMesh.name = 'CloisterPortalBeads';
      this.group.add(beadMesh);
    }
  }

  private buildPlaqueMesh(): void {
    if (!this.plaqueMat) return;
    const geo = new THREE.PlaneGeometry(1.86, 0.465);
    const plaque = new THREE.Mesh(geo, this.plaqueMat);
    plaque.name = 'CloisterPlaque';
    plaque.position.set(0, 4.84, 0.648);
    this.group.add(plaque);
  }

  // --------------------------------------------------------------- ripples ---

  private buildRipples(): void {
    for (let i = 0; i < 2; i++) {
      const geo = new THREE.RingGeometry(0.56, 0.62, 44);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xb4f6f0,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `CloisterPoolRipple${i}`;
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(POOL_X, DECK_Y + 0.028 + i * 0.003, POOL_Z);
      this.group.add(mesh);
      this.rippleMeshes.push(mesh);
      this.rippleMats.push(mat);
    }
  }

  // -------------------------------------------------------------- particles ---

  private buildParticles(): void {
    this.dotTexture = createDotTexture();
    const positions = new Float32Array(POINT_COUNT * 3);
    const colors = new Float32Array(POINT_COUNT * 3);
    const baseX = new Float32Array(POINT_COUNT);
    const baseY = new Float32Array(POINT_COUNT);
    const baseZ = new Float32Array(POINT_COUNT);
    const phase = new Float32Array(POINT_COUNT);
    const rise = new Float32Array(POINT_COUNT);
    const speed = new Float32Array(POINT_COUNT);
    const cyan = new THREE.Color(0x82f0ea);
    const warm = new THREE.Color(0xffd690);

    for (let i = 0; i < POINT_COUNT; i++) {
      const h1 = hash01(0x61aa, i * 5);
      const h2 = hash01(0x61aa, i * 5 + 1);
      const h3 = hash01(0x61aa, i * 5 + 2);
      const h4 = hash01(0x61aa, i * 5 + 3);
      const h5 = hash01(0x61aa, i * 5 + 4);
      const a = h1 * TAU;
      const r = 0.55 + h2 * 2.75;
      baseX[i] = Math.cos(a) * r;
      baseZ[i] = Math.sin(a) * r * 0.8 - 0.1;
      baseY[i] = 0.55 + h3 * 3.6;
      phase[i] = h4 * 6.283;
      rise[i] = 0.5 + h5 * 0.8;
      speed[i] = 0.035 + h4 * 0.035;
      const c = i % 3 === 0 ? warm : cyan;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
      positions[i * 3] = baseX[i];
      positions[i * 3 + 1] = baseY[i];
      positions[i * 3 + 2] = baseZ[i];
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.17,
      map: this.dotTexture,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    const points = new THREE.Points(geo, mat);
    points.name = 'CloisterFireflies';
    points.frustumCulled = false;
    this.group.add(points);

    this.points = points;
    this.pointBaseX = baseX;
    this.pointBaseY = baseY;
    this.pointBaseZ = baseZ;
    this.pointPhase = phase;
    this.pointRise = rise;
    this.pointSpeed = speed;
  }

  // -------------------------------------------------------------- obstacles ---

  private registerObstacles(): void {
    const x = CLOISTER_LAYOUT.x;
    const z = CLOISTER_LAYOUT.z;
    // Statics only: the courtyard / arrival point / interaction point stay clear.
    this.physics.addObstacle(x, z - 0.8, 1.7); // gate rear wall
    this.physics.addObstacle(x - 2.1, z + 0.3, 0.65); // left column
    this.physics.addObstacle(x + 2.1, z + 0.3, 0.65); // right column
    this.physics.addObstacle(x - 3.1, z - 0.6, 1.0); // left wing
    this.physics.addObstacle(x + 3.1, z - 0.6, 1.0); // right wing
    this.physics.addObstacle(x - LAMP_X, z + LAMP_Z, 0.32); // left stone lamp
    this.physics.addObstacle(x + LAMP_X, z + LAMP_Z, 0.32); // right stone lamp
    this.physics.addObstacle(x + STUMP_X, z + STUMP_Z, 0.42); // low broken stone stump
  }

  // ------------------------------------------------------------------ API ---

  /** Delegates to the config-level interaction rule (single source of truth). */
  isNearEntrance(x: number, z: number, y: number, speed: number, mode: string): boolean {
    return isNearCloisterInteraction(x, z, y, speed, mode);
  }

  setLowDetail(low: boolean): void {
    this.lowDetail = low;
    if (this.points) this.points.visible = !low;
    if (this.rippleMeshes.length > 1) this.rippleMeshes[1].visible = !low;
  }

  update(dt: number, time: number, atm: AtmosphereState): void {
    if (this.disposed) return;
    const step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    const t = Number.isFinite(time) ? time : 0;
    this.rippleClock += step;

    // Portal + rotating tide ring.
    this.ringPivot.rotation.z = t * 0.18;
    this.portalTime.value = t;
    this.portalPulse.value = 0.86 + 0.14 * Math.sin(t * 1.25);
    this.ringMat.color.setScalar(0.92 + 0.12 * Math.sin(t * 1.1 + 0.6));

    // Atmosphere-driven lamp brightness (no extra lights created).
    const lamp = clamp(Number.isFinite(atm.lampStrength) ? atm.lampStrength : 0.5, 0, 1);
    this.glowMat.color.setScalar(0.98 + 0.15 * Math.sin(t * 1.35) + lamp * 0.14);
    this.lampMat.color.setScalar(
      0.82 + 0.36 * lamp + 0.07 * Math.sin(t * 2.7) + 0.035 * Math.sin(t * 5.3),
    );

    // Pool ripples.
    for (let i = 0; i < this.rippleMeshes.length; i++) {
      if (this.lowDetail && i > 0) continue;
      const mesh = this.rippleMeshes[i];
      const mat = this.rippleMats[i];
      const ph = (((this.rippleClock * 0.22 + i * 0.5) % 1) + 1) % 1;
      const s = 0.62 + ph * 0.68;
      mesh.scale.set(0.92 * s, 0.6 * s, 1);
      mat.opacity = (1 - ph) * (0.2 + 0.22 * Math.min(1, ph * 5));
    }

    // Slowly rising fireflies.
    const points = this.points;
    if (!this.lowDetail && points && this.pointBaseX && this.pointBaseY && this.pointBaseZ) {
      const attr = points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const phase = this.pointPhase;
      const rise = this.pointRise;
      const speed = this.pointSpeed;
      if (phase && rise && speed) {
        for (let i = 0; i < POINT_COUNT; i++) {
          const cyc = (((t * speed[i] + phase[i] / TAU) % 1) + 1) % 1;
          const i3 = i * 3;
          arr[i3] = this.pointBaseX[i] + Math.sin(t * 0.55 + phase[i]) * 0.16;
          arr[i3 + 1] = this.pointBaseY[i] + cyc * rise[i];
          arr[i3 + 2] = this.pointBaseZ[i] + Math.cos(t * 0.47 + phase[i] * 1.3) * 0.12;
        }
        attr.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.remove(this.group);
    this.group.removeFromParent();
    disposeObject3D(this.group);
    this.gradient.dispose();
    this.signTexture?.dispose();
    this.dotTexture?.dispose();
    this.rippleMeshes.length = 0;
    this.rippleMats.length = 0;
    this.points = null;
    this.pointBaseX = null;
    this.pointBaseY = null;
    this.pointBaseZ = null;
    this.pointPhase = null;
    this.pointRise = null;
    this.pointSpeed = null;
  }
}
