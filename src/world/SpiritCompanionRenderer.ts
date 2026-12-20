/**
 * v1.4 「风土灵芽 · 庄园物语」— 灵芽伙伴「小穗」程序化 3D 渲染器。
 *
 * 全部造型由 Three.js 基础几何与共享材质拼出（无外部模型 / 贴图 / 点光源）：
 *   苔石花圃（1 合并网格）+ 茎 + 圆头身体 + 脸（眼 / 腮红 / 嘴）+ 顶叶 ×2 + 手叶 ×2
 *   + 花瓣 InstancedMesh ×8 + 花心 + 光环 Torus + 漂浮光点 Points ×7
 *   + 事件粒子池 InstancedMesh ×24。
 * 常规阶段 15 个 draw call（萌芽 13、低画质 12），均 ≤ 16。
 *
 * 四阶段由视觉状态里的 stage 映射为 growth 0..3 并平滑 damp；三路径通过每帧
 * Color.lerp 缓动配色；事件只做表现反馈，不写入任何玩法状态、不注册碰撞。
 */

import * as THREE from 'three';
import {
  COMPANION_PATHS,
  SPIRIT_HOME,
  type CompanionPathId,
  type CompanionStageId,
} from '../config/v14Config';
import type { EventBus } from '../core/EventBus';
import { clamp, createRng, damp, lerp, smoothstep } from '../core/utils';
import { ColoredMeshBuilder } from '../utils/ColoredMeshBuilder';
import { disposeObject3D } from '../utils/disposeObject3D';
import type { TerrainSampler } from './TerrainSampler';

export interface SpiritVisualState {
  stage: CompanionStageId;
  path: CompanionPathId | null;
  mood: number;
}

export interface SpiritCompanionOptions {
  getVisualState: () => SpiritVisualState;
}

type CareAction = 'pet' | 'play' | 'feed';
type HarvestQuality = 'normal' | 'silver' | 'gold';

const STAGE_GROWTH: Record<CompanionStageId, number> = {
  sprout: 0,
  leaf: 1,
  bud: 2,
  bloom: 3,
};

/** 抽叶 3、含苞 5、花冠 7 个漂浮光点；萌芽阶段不显示。 */
const STAGE_POINTS: Record<CompanionStageId, number> = {
  sprout: 0,
  leaf: 3,
  bud: 5,
  bloom: 7,
};

const PETAL_COUNT = 8;
const POINT_CAPACITY = 7;
const PARTICLE_CAPACITY = 24;
const EVOLUTION_BURST_COOLDOWN = 0.25;

const PLANT_ROOT_Y = 0.115;
const BODY_LIFT = 0.33;
const STIFFNESS_GRAVITY = 10;

function buildPathAccents(): Record<CompanionPathId, THREE.Color> {
  const map = {} as Record<CompanionPathId, THREE.Color>;
  for (const def of COMPANION_PATHS) map[def.id] = new THREE.Color(def.accent);
  return map;
}

/** 路径主题色唯一来源：COMPANION_PATHS[*].accent（dew 青 / harvest 金 / artisan 粉）。 */
const PATH_ACCENTS = buildPathAccents();
/** 尚未选择路径时的奶油黄。 */
const UNCHOSEN_ACCENT = new THREE.Color(0xf3d486);

const COLOR_GOLD = new THREE.Color(0xffd166);
const COLOR_PALE_GOLD = new THREE.Color(0xffe9b2);
const COLOR_PINK = new THREE.Color(0xff9fbd);
const COLOR_ROSE = new THREE.Color(0xffc7d8);
const COLOR_LEAF = new THREE.Color(0x9bd36e);
const COLOR_MINT = new THREE.Color(0xa9e6b4);
const COLOR_SKY = new THREE.Color(0x9adcf0);
const COLOR_SILVER = new THREE.Color(0xe4eef3);
const COLOR_WHITE = new THREE.Color(0xfffaf0);
const COLOR_CREAM = new THREE.Color(0xfff0c8);

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  spinX: number;
  spinY: number;
  rotX: number;
  rotY: number;
  drag: number;
  gravity: number;
  color: THREE.Color;
}

export class SpiritCompanionRenderer {
  readonly group: THREE.Group;

  private readonly scene: THREE.Scene;
  private readonly options: SpiritCompanionOptions;
  private readonly unsubscribers: Array<() => void> = [];
  private disposed = false;

  private readonly rng = createRng(0x5eed14);

  // ---- visual state -----------------------------------------------------
  private targetGrowth = 0;
  private growth = 0;
  private moodGlow = 0.6;
  private readonly accent = new THREE.Color(UNCHOSEN_ACCENT);

  // ---- animation state --------------------------------------------------
  private clock = 0;
  private hopY = 0;
  private hopVel = 0;
  private landSquash = 0;
  private spinRemaining = 0;
  private morphPulse = 0;
  private haloPulse = 0;
  private haloReveal = 0;
  private haloSpin = 0;
  private lowDetail = false;
  private lastEvolutionBurstAt = -10;

  // ---- derived / cached -------------------------------------------------
  private petalScale = -1;
  private petalTilt = -1;
  private currentStemH = 0.46;
  private lastPointCount = -1;

  // ---- scene objects ----------------------------------------------------
  private readonly leafGeo: THREE.BufferGeometry;
  private readonly leafMat: THREE.MeshStandardMaterial;
  private readonly swayGroup: THREE.Group;
  private readonly stemMesh: THREE.Mesh;
  private readonly bodyGroup: THREE.Group;
  private readonly headMat: THREE.MeshStandardMaterial;
  private readonly blushMat: THREE.MeshStandardMaterial;
  private readonly topLeafL: THREE.Group;
  private readonly topLeafR: THREE.Group;
  private readonly handLeafL: THREE.Group;
  private readonly handLeafR: THREE.Group;
  private readonly petalGroup: THREE.Group;
  private readonly petalMesh: THREE.InstancedMesh;
  private readonly petalMat: THREE.MeshStandardMaterial;
  private readonly coreMesh: THREE.Mesh;
  private readonly coreMat: THREE.MeshStandardMaterial;
  private readonly haloPivot: THREE.Group;
  private readonly haloMesh: THREE.Mesh;
  private readonly haloMat: THREE.MeshBasicMaterial;
  private readonly points: THREE.Points;
  private readonly pointGeometry: THREE.BufferGeometry;
  private readonly pointPositions: Float32Array;
  private readonly pointsMat: THREE.PointsMaterial;
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particles: Particle[] = [];
  private particleCursor = 0;
  private particlesActive = false;

  // ---- reusable temporaries (no per-frame allocation) -------------------
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpDummy = new THREE.Object3D();

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSampler,
    events: EventBus,
    options: SpiritCompanionOptions,
  ) {
    this.scene = scene;
    this.options = options;
    this.group = new THREE.Group();
    this.group.name = 'WindisleSpiritCompanion';

    // 落位：苔石花圃贴在 SPIRIT_HOME 的地面上，面向农艺镜头方向。
    const groundY = terrain.getHeight(SPIRIT_HOME.x, SPIRIT_HOME.z);
    this.group.position.set(SPIRIT_HOME.x, groundY, SPIRIT_HOME.z);
    this.group.rotation.y = -0.28;

    // ---------------------------------------------------------- flowerbed
    const base = this.buildFlowerbed();
    this.group.add(base);

    // ---------------------------------------------------------- plant rig
    this.swayGroup = new THREE.Group();
    this.swayGroup.name = 'SpiritSway';
    this.swayGroup.position.y = PLANT_ROOT_Y;
    this.group.add(this.swayGroup);

    const stemGeo = new THREE.CylinderGeometry(0.09, 0.145, 1, 10, 1);
    stemGeo.translate(0, 0.5, 0);
    const stemMat = new THREE.MeshStandardMaterial({
      color: 0x86b96a,
      roughness: 0.7,
      metalness: 0,
      emissive: 0x1d3315,
      emissiveIntensity: 0.3,
    });
    this.stemMesh = new THREE.Mesh(stemGeo, stemMat);
    this.stemMesh.name = 'SpiritStem';
    this.stemMesh.castShadow = false;
    this.swayGroup.add(this.stemMesh);

    this.bodyGroup = new THREE.Group();
    this.bodyGroup.name = 'SpiritBody';
    this.swayGroup.add(this.bodyGroup);

    // ---------------------------------------------------------- head
    this.headMat = new THREE.MeshStandardMaterial({
      color: 0xf6f0d3,
      roughness: 0.55,
      metalness: 0,
      emissive: 0xf3d486,
      emissiveIntensity: 0.08,
    });
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), this.headMat);
    headMesh.name = 'SpiritHead';
    headMesh.scale.set(0.43, 0.39, 0.41);
    headMesh.castShadow = false;
    this.bodyGroup.add(headMesh);

    // ---------------------------------------------------------- face (3 draw calls)
    this.blushMat = this.buildFace(this.bodyGroup);

    // ---------------------------------------------------------- leaves
    const leafGeo = new THREE.SphereGeometry(1, 12, 8);
    leafGeo.scale(0.115, 0.195, 0.038);
    leafGeo.translate(0, 0.155, 0);
    this.leafGeo = leafGeo;
    this.leafMat = new THREE.MeshStandardMaterial({
      color: 0x83bd68,
      roughness: 0.62,
      metalness: 0,
      emissive: 0x1f3a16,
      emissiveIntensity: 0.26,
    });
    this.topLeafL = this.makeLeafPivot('SpiritTopLeafL', -0.105, 0.345, 0.0);
    this.topLeafR = this.makeLeafPivot('SpiritTopLeafR', 0.105, 0.345, 0.0);
    this.handLeafL = this.makeLeafPivot('SpiritHandLeafL', -0.405, -0.03, 0.015);
    this.handLeafR = this.makeLeafPivot('SpiritHandLeafR', 0.405, -0.03, 0.015);
    this.bodyGroup.add(this.topLeafL, this.topLeafR, this.handLeafL, this.handLeafR);

    // ---------------------------------------------------------- bud / corolla
    this.petalGroup = new THREE.Group();
    this.petalGroup.name = 'SpiritPetalGroup';
    this.petalGroup.position.set(0, 0.315, 0);
    this.bodyGroup.add(this.petalGroup);

    const petalGeo = new THREE.SphereGeometry(1, 12, 8);
    petalGeo.scale(0.112, 0.235, 0.034);
    petalGeo.translate(0, 0.205, 0);
    this.petalMat = new THREE.MeshStandardMaterial({
      color: 0xf3d486,
      roughness: 0.48,
      metalness: 0,
      emissive: 0xf3d486,
      emissiveIntensity: 0.3,
    });
    this.petalMesh = new THREE.InstancedMesh(petalGeo, this.petalMat, PETAL_COUNT);
    this.petalMesh.name = 'SpiritPetals';
    this.petalMesh.castShadow = false;
    // 实例矩阵只在开合度 / 缩放变化时重写，常规帧不触发批量上传。
    this.petalMesh.frustumCulled = false;
    this.petalGroup.add(this.petalMesh);

    this.coreMat = new THREE.MeshStandardMaterial({
      color: 0xfff0c8,
      roughness: 0.35,
      metalness: 0,
      emissive: 0xf3d486,
      emissiveIntensity: 1,
    });
    this.coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), this.coreMat);
    this.coreMesh.name = 'SpiritCore';
    this.coreMesh.position.y = 0.07;
    this.coreMesh.castShadow = false;
    this.petalGroup.add(this.coreMesh);

    // ---------------------------------------------------------- halo (Lv.6+)
    this.haloPivot = new THREE.Group();
    this.haloPivot.name = 'SpiritHaloPivot';
    this.haloPivot.visible = false;
    this.group.add(this.haloPivot);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0xf3d486,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    const haloGeo = new THREE.TorusGeometry(0.78, 0.022, 6, 56);
    this.haloMesh = new THREE.Mesh(haloGeo, this.haloMat);
    this.haloMesh.name = 'SpiritHalo';
    this.haloMesh.rotation.x = Math.PI / 2 - 0.26;
    this.haloMesh.frustumCulled = false;
    this.haloPivot.add(this.haloMesh);

    // ---------------------------------------------------------- floating motes
    this.pointPositions = new Float32Array(POINT_CAPACITY * 3);
    this.pointGeometry = new THREE.BufferGeometry();
    this.pointGeometry.setAttribute('position', new THREE.BufferAttribute(this.pointPositions, 3));
    this.pointGeometry.setDrawRange(0, 0);
    this.pointsMat = new THREE.PointsMaterial({
      color: 0xf3d486,
      size: 0.12,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.points = new THREE.Points(this.pointGeometry, this.pointsMat);
    this.points.name = 'SpiritLightPoints';
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.group.add(this.points);

    // ---------------------------------------------------------- event particle pool
    const particleGeo = new THREE.OctahedronGeometry(0.06, 0);
    const particleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, PARTICLE_CAPACITY);
    this.particleMesh.name = 'SpiritParticles';
    this.particleMesh.castShadow = false;
    this.particleMesh.frustumCulled = false;
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.visible = false;
    this.group.add(this.particleMesh);

    const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < PARTICLE_CAPACITY; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        size: 1,
        spinX: 0,
        spinY: 0,
        rotX: 0,
        rotY: 0,
        drag: 1.5,
        gravity: 3.4,
        color: new THREE.Color(0xffffff),
      });
      this.particleMesh.setMatrixAt(i, zeroMatrix);
      this.particleMesh.setColorAt(i, COLOR_WHITE);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.particleMesh.instanceColor.needsUpdate = true;
    }

    // ---------------------------------------------------------- initial state
    const initial = this.options.getVisualState();
    const initialGrowth = STAGE_GROWTH[initial.stage] ?? 0;
    this.targetGrowth = initialGrowth;
    this.growth = initialGrowth;
    const initialAccent = (initial.path && PATH_ACCENTS[initial.path]) || UNCHOSEN_ACCENT;
    this.accent.copy(initialAccent);
    this.moodGlow = smoothstep(30, 86, clamp(Number.isFinite(initial.mood) ? initial.mood : 72, 0, 100));
    this.haloReveal = initialGrowth >= 2 ? 1 : 0;
    // 以 dt=0 / time=0 做一次无过渡的初始求值，保证首帧造型与存档阶段一致。
    this.update(0, 0, false);

    // ---------------------------------------------------------- events
    this.unsubscribers.push(
      events.on('companion:care', (payload) => this.handleCare(payload.action, payload.favorite)),
      events.on('farm:harvested', (payload) =>
        this.handleHarvest(payload.quality, payload.extraQuantity),
      ),
      events.on('companion:levelup', () => this.handleEvolution()),
      events.on('companion:evolved', () => this.handleEvolution()),
      events.on('companion:path-chosen', ({ path }) => this.handlePathChosen(path)),
    );

    scene.add(this.group);
  }

  // ====================================================================== update

  update(dt: number, time: number, lowDetail = false): void {
    if (this.disposed) return;
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    const t = Number.isFinite(time) ? time : 0;
    this.clock += step;

    const state = this.options.getVisualState();
    const targetGrowth = STAGE_GROWTH[state.stage] ?? 0;
    const stageIndex = targetGrowth;

    // ---- low quality: hide particles, motes and halo --------------------
    if (lowDetail && !this.lowDetail) this.clearParticles();
    this.lowDetail = lowDetail;

    // ---- growth morph ---------------------------------------------------
    const previousTarget = this.targetGrowth;
    this.targetGrowth = targetGrowth;
    this.growth = damp(this.growth, targetGrowth, 3.2, step);
    if (targetGrowth > previousTarget + 0.001) {
      // Stage advanced by state change (even without an event): pop + halo blink.
      this.morphPulse = Math.min(1.1, this.morphPulse + 0.55 + 0.15 * (targetGrowth - previousTarget));
      this.haloPulse = Math.max(this.haloPulse, 0.5);
    }
    this.morphPulse = damp(this.morphPulse, 0, 4.4, step);
    this.haloPulse = damp(this.haloPulse, 0, 3.3, step);

    const g = this.growth;
    const g01 = clamp(g / 3, 0, 1);

    // ---- mood + path colours (frame-rate independent lerp) --------------
    const mood = clamp(Number.isFinite(state.mood) ? state.mood : 72, 0, 100);
    this.moodGlow = damp(this.moodGlow, smoothstep(30, 86, mood), 3.2, step);
    const targetAccent = (state.path && PATH_ACCENTS[state.path]) || UNCHOSEN_ACCENT;
    this.accent.lerp(targetAccent, 1 - Math.exp(-4.5 * step));
    const glow = this.moodGlow;

    // ---- hop physics ----------------------------------------------------
    if (this.hopY > 0 || this.hopVel > 0) {
      this.hopVel -= STIFFNESS_GRAVITY * step;
      this.hopY += this.hopVel * step;
      if (this.hopY <= 0) {
        this.hopY = 0;
        this.hopVel = 0;
        this.landSquash = 0.15;
      }
    }
    this.landSquash = damp(this.landSquash, 0, 9.5, step);
    this.spinRemaining = Math.max(0, this.spinRemaining - step * 10.5);

    // ---- proportions driven by growth -----------------------------------
    const bodyScale = lerp(0.78, 1.06, smoothstep(0, 3, g));
    const stemH = lerp(0.46, 0.92, smoothstep(0, 3, g));
    const stemWidth = lerp(0.88, 1.12, g01);
    this.currentStemH = stemH;
    this.stemMesh.scale.set(stemWidth, stemH, stemWidth);

    const energy = 0.75 + 0.45 * glow;
    const breath = Math.sin(t * 1.8) * 0.05;
    const bodyLocalSwayY = stemH + BODY_LIFT * bodyScale + breath * (0.8 + 0.2 * glow) + this.hopY;
    const bodyWorldY = PLANT_ROOT_Y + bodyLocalSwayY;

    this.swayGroup.rotation.z = Math.sin(t * 0.9) * 0.032 * energy;
    this.swayGroup.rotation.x = Math.sin(t * 0.72 + 0.9) * 0.022 * energy;

    const pulse = 1 + this.morphPulse * 0.11;
    const stretch = clamp(this.hopVel, 0, 3.2) * 0.016;
    const breathe = Math.sin(t * 1.8) * 0.022;
    const sxz = pulse * (1 - breathe * 0.6) + this.landSquash * 0.22 - stretch * 0.35;
    const sy = pulse * (1 + breathe) + stretch - this.landSquash * 0.35;
    this.bodyGroup.position.set(0, bodyLocalSwayY, 0);
    this.bodyGroup.scale.set(bodyScale * sxz, bodyScale * sy, bodyScale * sxz);
    this.bodyGroup.rotation.y = this.spinRemaining + Math.sin(t * 0.45) * 0.07;

    // ---- leaves ---------------------------------------------------------
    const leafScale = lerp(0.78, 1.12, g01);
    this.topLeafL.scale.setScalar(leafScale);
    this.topLeafR.scale.setScalar(leafScale);
    const flap = clamp(this.hopY * 3.2, 0, 0.28);
    this.topLeafL.rotation.z = 0.42 + Math.sin(t * 2.2) * 0.13 * energy - flap;
    this.topLeafR.rotation.z = -0.42 + Math.sin(t * 2.2 + 0.9) * 0.13 * energy + flap;
    this.topLeafL.rotation.x = 0.1 + Math.sin(t * 1.6 + 0.3) * 0.08 * energy;
    this.topLeafR.rotation.x = 0.1 + Math.sin(t * 1.6 + 1.1) * 0.08 * energy;

    const handReveal = smoothstep(0.55, 1.15, g);
    const handVisible = handReveal > 0.01;
    this.handLeafL.visible = handVisible;
    this.handLeafR.visible = handVisible;
    const handScale = 1.28 * handReveal * lerp(1.0, 1.06, g01);
    this.handLeafL.scale.setScalar(handScale);
    this.handLeafR.scale.setScalar(handScale);
    const handSway = Math.sin(t * 1.9 + 0.4) * 0.15 * energy;
    const armLift = clamp(this.hopY * 2.4, 0, 0.4);
    this.handLeafL.rotation.z = 1.95 - armLift + handSway;
    this.handLeafR.rotation.z = -1.95 + armLift + handSway;
    this.handLeafL.rotation.x = Math.sin(t * 1.45) * 0.1 * energy;
    this.handLeafR.rotation.x = Math.sin(t * 1.45 + 1.2) * 0.1 * energy;

    // ---- bud → corolla morph -------------------------------------------
    // 含苞 ~0.55（半开），花冠 1.0（完全打开，Lv.10）。
    const openScale =
      g <= 2
        ? lerp(0.22, 0.55, smoothstep(0.2, 2.0, g))
        : lerp(0.55, 1.0, smoothstep(2.0, 3.0, g));
    const petalScale = openScale * (1 + this.morphPulse * 0.08);
    const petalTilt = lerp(0.1, 1.04, smoothstep(1.45, 3.0, g)) + this.morphPulse * 0.12;
    if (
      Math.abs(petalScale - this.petalScale) > 0.0015 ||
      Math.abs(petalTilt - this.petalTilt) > 0.003
    ) {
      this.petalScale = petalScale;
      this.petalTilt = petalTilt;
      this.writePetalMatrices(petalScale, petalTilt);
    }
    this.petalGroup.rotation.y = t * 0.16;
    const coreOpen = clamp((petalScale - 0.22) / 0.78, 0, 1);
    this.coreMesh.scale.setScalar(lerp(0.52, 1.0, coreOpen) * (1 + Math.sin(t * 2.6) * 0.05));

    // ---- path / mood tinted materials ----------------------------------
    this.petalMat.color.copy(this.accent).lerp(COLOR_CREAM, 0.16);
    this.petalMat.emissive.copy(this.accent);
    this.petalMat.emissiveIntensity = 0.22 + glow * 0.42 + (stageIndex >= 3 ? 0.14 : 0);
    this.coreMat.color.copy(this.accent).lerp(COLOR_WHITE, 0.45);
    this.coreMat.emissive.copy(this.accent);
    this.coreMat.emissiveIntensity = 0.78 + glow * 0.52 + this.haloPulse * 0.4;
    this.headMat.emissive.copy(this.accent);
    this.headMat.emissiveIntensity = 0.04 + glow * 0.08;
    this.blushMat.emissiveIntensity = 0.18 + glow * 0.22;

    // ---- halo (Lv.6+) ---------------------------------------------------
    this.haloReveal = damp(this.haloReveal, stageIndex >= 2 ? 1 : 0, 3.5, step);
    this.haloSpin += step * (0.85 + this.haloPulse * 2.4 + glow * 0.35);
    this.haloPivot.visible = !lowDetail && this.haloReveal > 0.02;
    if (this.haloPivot.visible) {
      this.haloPivot.position.y = bodyWorldY + 0.28 * bodyScale + Math.sin(t * 1.35) * 0.035;
      this.haloPivot.rotation.y = this.haloSpin;
      this.haloMesh.scale.setScalar(1 + this.haloPulse * 0.26 + Math.sin(t * 1.8) * 0.03);
      this.haloMat.color.copy(this.accent).lerp(COLOR_WHITE, 0.22);
      this.haloMat.opacity = this.haloReveal * (0.36 + 0.24 * glow + this.haloPulse * 0.45);
    }

    // ---- floating motes (3 / 5 / 7 by stage) ----------------------------
    const pointCount = STAGE_POINTS[state.stage] ?? 0;
    if (pointCount !== this.lastPointCount) {
      this.pointGeometry.setDrawRange(0, pointCount);
      this.lastPointCount = pointCount;
    }
    this.points.visible = !lowDetail && pointCount > 0;
    if (this.points.visible) {
      this.updatePoints(t, pointCount, bodyWorldY, bodyScale);
      this.pointsMat.color.copy(this.accent).lerp(COLOR_WHITE, 0.28);
      this.pointsMat.opacity = 0.62 + 0.3 * glow + 0.08 * Math.sin(t * 2.1);
    }

    // ---- event particles -------------------------------------------------
    this.updateParticles(step);
  }

  // ====================================================================== events

  private handleCare(action: CareAction, favorite: boolean): void {
    if (this.disposed) return;
    if (action === 'play') {
      this.jump(2.25);
      this.addSpin(2.4);
      this.emitParticles(10, [COLOR_LEAF, this.accent, COLOR_SKY, COLOR_CREAM, COLOR_MINT], 1.0, 1.0);
    } else if (action === 'feed' && favorite) {
      this.jump(2.05);
      this.haloPulse = Math.max(this.haloPulse, 0.35);
      this.emitParticles(12, [COLOR_PINK, COLOR_GOLD, COLOR_ROSE, this.accent], 1.05, 1.08);
    } else if (action === 'feed') {
      this.jump(1.9);
      this.emitParticles(8, [this.accent, COLOR_CREAM, COLOR_PALE_GOLD], 0.88, 0.92);
    } else {
      this.jump(1.9);
      this.emitParticles(7, [this.accent, COLOR_MINT, COLOR_CREAM, COLOR_LEAF], 0.85, 0.92);
    }
  }

  private handleHarvest(quality: HarvestQuality, extraQuantity: number): void {
    if (this.disposed) return;
    const bonus = Number.isFinite(extraQuantity) ? extraQuantity : 0;
    if (quality === 'gold' || bonus > 0) {
      this.jump(quality === 'gold' ? 2.95 : 2.45);
      this.haloPulse = Math.max(this.haloPulse, 0.35);
      this.emitParticles(
        quality === 'gold' ? 16 : 14,
        [COLOR_GOLD, COLOR_PALE_GOLD, this.accent, COLOR_WHITE],
        1.15,
        1.12,
      );
    } else if (quality === 'silver') {
      this.jump(1.35);
      this.emitParticles(6, [COLOR_SILVER, COLOR_WHITE, this.accent], 0.8, 0.86);
    }
  }

  /** levelup 与 evolved 常在同一帧成对触发：0.25s 冷却内只爆发一次。 */
  private handleEvolution(): void {
    if (this.disposed) return;
    if (this.clock - this.lastEvolutionBurstAt < EVOLUTION_BURST_COOLDOWN) return;
    this.lastEvolutionBurstAt = this.clock;
    this.jump(2.15);
    this.addSpin(Math.PI * 2);
    this.haloPulse = 1;
    this.morphPulse = Math.min(1.3, this.morphPulse + 0.7);
    this.emitParticles(12, [this.accent, COLOR_GOLD, COLOR_WHITE, COLOR_CREAM], 1.08, 1.06);
  }

  private handlePathChosen(path: CompanionPathId): void {
    if (this.disposed) return;
    const accent = PATH_ACCENTS[path] ?? UNCHOSEN_ACCENT;
    // update() 会读取 getVisualState().path 持续换色；这里只做一次小爆发与旋转。
    this.jump(1.7);
    this.addSpin(6.2);
    this.haloPulse = Math.max(this.haloPulse, 0.7);
    this.emitParticles(10, [accent, COLOR_WHITE, COLOR_CREAM], 0.95, 1.0);
  }

  private jump(velocity: number): void {
    this.hopVel = Math.max(this.hopVel, velocity);
    this.landSquash = 0;
  }

  private addSpin(radians: number): void {
    this.spinRemaining = Math.min(Math.PI * 4, this.spinRemaining + radians);
  }

  // ====================================================================== builders

  private buildFlowerbed(): THREE.Mesh {
    const b = new ColoredMeshBuilder();
    // 苔石矮边（直径 1.9m、沿高 0.085m）
    b.add(new THREE.CylinderGeometry(0.9, 0.95, 0.085, 24), 0x9aa08f, 0, 0.0425, 0);
    // 边缘小卵石
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.25;
      const r = 0.895 + (i % 2) * 0.02;
      b.add(
        new THREE.IcosahedronGeometry(0.072 + (i % 3) * 0.012, 0),
        i % 2 === 0 ? 0xb9b8a5 : 0xc7c2ad,
        Math.cos(a) * r,
        0.072,
        Math.sin(a) * r,
        0.4 * i,
        a,
        0.2 * i,
        1.15,
        0.62,
        0.9,
      );
    }
    // 苔藓土床 + 中央小土丘
    b.add(new THREE.CylinderGeometry(0.79, 0.83, 0.045, 22), 0x6f9c58, 0, 0.095, 0);
    b.add(new THREE.CylinderGeometry(0.54, 0.6, 0.03, 20), 0x7eab62, 0, 0.118, 0);
    // 苔藓团
    b.add(new THREE.IcosahedronGeometry(0.15, 1), 0x88b86c, -0.6, 0.125, 0.4, 0, 0.4, 0, 1.05, 0.62, 1.05);
    b.add(new THREE.IcosahedronGeometry(0.125, 1), 0x7caa62, 0.66, 0.12, -0.28, 0, 0.9, 0, 1.05, 0.62, 1.05);
    b.add(new THREE.IcosahedronGeometry(0.11, 1), 0x93c276, 0.12, 0.112, -0.68, 0, 0.2, 0, 1.05, 0.62, 1.05);
    // 小蘑菇 A（右前，珊瑚色）
    b.add(new THREE.CylinderGeometry(0.042, 0.062, 0.19, 8), 0xf2e5ca, 0.5, 0.19, 0.32, 0.06, 0, -0.1);
    b.add(new THREE.SphereGeometry(0.155, 12, 8), 0xd8775d, 0.5, 0.3, 0.32, 0, 0, 0, 1, 0.62, 1);
    b.add(new THREE.SphereGeometry(0.036, 6, 5), 0xf8edd8, 0.44, 0.378, 0.4, 0, 0, 0, 1, 0.55, 1);
    b.add(new THREE.SphereGeometry(0.027, 6, 5), 0xf8edd8, 0.58, 0.386, 0.27, 0, 0, 0, 1, 0.55, 1);
    b.add(new THREE.SphereGeometry(0.022, 6, 5), 0xf8edd8, 0.41, 0.368, 0.25, 0, 0, 0, 1, 0.55, 1);
    // 小蘑菇 B（左后，蜜色）
    b.add(new THREE.CylinderGeometry(0.034, 0.05, 0.145, 7), 0xf2e5ca, -0.5, 0.175, 0.34, -0.05, 0, 0.08);
    b.add(new THREE.SphereGeometry(0.118, 10, 7), 0xdfa15f, -0.5, 0.255, 0.34, 0, 0, 0, 1, 0.62, 1);
    b.add(new THREE.SphereGeometry(0.025, 6, 5), 0xf8edd8, -0.455, 0.31, 0.4, 0, 0, 0, 1, 0.55, 1);
    b.add(new THREE.SphereGeometry(0.02, 6, 5), 0xf8edd8, -0.55, 0.312, 0.29, 0, 0, 0, 1, 0.55, 1);

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    const geo = b.buildGeometry() ?? new THREE.CylinderGeometry(0.9, 0.95, 0.085, 24);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'SpiritFlowerbed';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** 脸：眼睛（含高光）InstancedMesh ×4 + 腮红 InstancedMesh ×2 + 小嘴网格（3 draw calls）。 */
  private buildFace(body: THREE.Group): THREE.MeshStandardMaterial {
    const eyeGeo = new THREE.SphereGeometry(0.058, 14, 10);
    eyeGeo.scale(1, 1.16, 0.55);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const eyes = new THREE.InstancedMesh(eyeGeo, eyeMat, 4);
    eyes.name = 'SpiritEyes';
    eyes.castShadow = false;
    const eyeInk = new THREE.Color(0x2a211e);
    const eyeShine = new THREE.Color(0xfffdf6);
    // 0/1: 黑亮圆眼；2/3: 左上角的小高光（同一 InstancedMesh，靠 instanceColor 区分）。
    this.placeStaticInstance(eyes, 0, -0.13, 0.045, 0.376, 0, -0.24, 0);
    this.placeStaticInstance(eyes, 1, 0.13, 0.045, 0.376, 0, 0.24, 0);
    this.placeStaticInstance(eyes, 2, -0.148, 0.078, 0.411, 0, -0.24, 0, 0.27);
    this.placeStaticInstance(eyes, 3, 0.112, 0.078, 0.411, 0, 0.24, 0, 0.27);
    eyes.setColorAt(0, eyeInk);
    eyes.setColorAt(1, eyeInk);
    eyes.setColorAt(2, eyeShine);
    eyes.setColorAt(3, eyeShine);
    eyes.instanceMatrix.needsUpdate = true;
    if (eyes.instanceColor) eyes.instanceColor.needsUpdate = true;
    body.add(eyes);

    const blushGeo = new THREE.SphereGeometry(1, 12, 8);
    blushGeo.scale(0.075, 0.048, 0.022);
    const blushMat = new THREE.MeshStandardMaterial({
      color: 0xf5a3a8,
      roughness: 0.85,
      metalness: 0,
      emissive: 0xe36a78,
      emissiveIntensity: 0.25,
    });
    const blush = new THREE.InstancedMesh(blushGeo, blushMat, 2);
    blush.name = 'SpiritBlush';
    blush.castShadow = false;
    for (let i = 0; i < 2; i++) {
      const dir = i === 0 ? -1 : 1;
      this.placeStaticInstance(blush, i, dir * 0.252, -0.075, 0.318, 0, dir * 0.62, 0);
    }
    blush.instanceMatrix.needsUpdate = true;
    body.add(blush);

    const mouthGeo = new THREE.TorusGeometry(0.055, 0.013, 6, 14, Math.PI);
    mouthGeo.rotateZ(Math.PI);
    const mouthMat = new THREE.MeshStandardMaterial({
      color: 0x4a342d,
      roughness: 0.6,
      metalness: 0,
      emissive: 0x2a1914,
      emissiveIntensity: 0.2,
    });
    const mouth = new THREE.Mesh(mouthGeo, mouthMat);
    mouth.name = 'SpiritMouth';
    mouth.position.set(0, -0.035, 0.396);
    mouth.castShadow = false;
    body.add(mouth);

    return blushMat;
  }

  private makeLeafPivot(name: string, x: number, y: number, z: number): THREE.Group {
    const pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(x, y, z);
    const blade = new THREE.Mesh(this.leafGeo, this.leafMat);
    blade.name = `${name}Blade`;
    blade.castShadow = false;
    pivot.add(blade);
    return pivot;
  }

  private placeStaticInstance(
    mesh: THREE.InstancedMesh,
    index: number,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    scale = 1,
  ): void {
    const dummy = this.tmpDummy;
    dummy.position.set(x, y, z);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  }

  /** 8 片花瓣：外圈 4 片 + 内圈 4 片（等比缩放），仅在开合度变化时调用。 */
  private writePetalMatrices(scale: number, tilt: number): void {
    const axis = this.tmpVecA;
    const pos = this.tmpVecB;
    const scl = this.tmpVecC;
    const q = this.tmpQuat;
    const m = this.tmpMatrix;
    for (let i = 0; i < PETAL_COUNT; i++) {
      const ring = i % 2;
      const angle = (i / PETAL_COUNT) * Math.PI * 2 + ring * (Math.PI / PETAL_COUNT);
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      // 绕切向轴旋转，使花瓣的 +Y 朝径向外侧倾倒 tilt 弧度。
      axis.set(s, 0, -c);
      q.setFromAxisAngle(axis, tilt + ring * 0.085);
      pos.set(c * 0.042, 0.018 + ring * 0.012, s * 0.042);
      scl.setScalar(scale * (ring === 0 ? 1 : 0.86));
      m.compose(pos, q, scl);
      this.petalMesh.setMatrixAt(i, m);
    }
    this.petalMesh.instanceMatrix.needsUpdate = true;
  }

  private updatePoints(time: number, count: number, bodyWorldY: number, bodyScale: number): void {
    const arr = this.pointPositions;
    const centerY = bodyWorldY + 0.06 * bodyScale;
    const energy = 0.8 + 0.4 * this.moodGlow;
    for (let i = 0; i < count; i++) {
      const a = time * (0.55 + i * 0.085) * energy + i * 1.9;
      const rx = 0.62 + 0.12 * Math.sin(i * 2.1 + 0.5);
      const rz = 0.5 + 0.1 * Math.cos(i * 1.4);
      const i3 = i * 3;
      arr[i3] = Math.cos(a) * rx;
      arr[i3 + 1] = centerY + ((i % 3) - 1) * 0.22 + Math.sin(time * 1.3 + i * 1.7) * 0.1;
      arr[i3 + 2] = Math.sin(a) * rz + Math.cos(a * 0.7 + i) * 0.05;
    }
    const attr = this.pointGeometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  // ====================================================================== particles

  private emitParticles(
    count: number,
    palette: readonly THREE.Color[],
    power: number,
    sizeScale: number,
  ): void {
    if (this.disposed || this.lowDetail || count <= 0 || palette.length === 0) return;
    const rng = this.rng;
    const total = Math.min(count, PARTICLE_CAPACITY * 2);
    for (let n = 0; n < total; n++) {
      const index = this.particleCursor;
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_CAPACITY;
      const p = this.particles[index];
      const angle = rng() * Math.PI * 2;
      const radius = 0.1 + rng() * 0.32;
      p.x = Math.cos(angle) * radius;
      p.z = Math.sin(angle) * radius;
      // 从花圃上方 / 茎叶周围喷出，而不是从角色脚下。
      p.y = PLANT_ROOT_Y + 0.24 + this.currentStemH * 0.62 + rng() * 0.34;
      const outward = (0.55 + rng() * 1.35) * power;
      p.vx = Math.cos(angle) * outward;
      p.vz = Math.sin(angle) * outward + 0.2;
      p.vy = (1.85 + rng() * 1.4) * power;
      p.age = 0;
      p.life = 0.68 + rng() * 0.62;
      p.size = (0.72 + rng() * 0.68) * sizeScale * (0.85 + 0.2 * power);
      p.spinX = (rng() - 0.5) * 7.5;
      p.spinY = (rng() - 0.5) * 7.5;
      p.rotX = rng() * Math.PI * 2;
      p.rotY = rng() * Math.PI * 2;
      p.drag = 1.5 + rng() * 0.7;
      p.gravity = 3.1 + rng() * 0.9;
      const swatch = palette[Math.min(palette.length - 1, Math.floor(rng() * palette.length))];
      p.color.copy(swatch).lerp(COLOR_WHITE, rng() * 0.28);
      p.active = true;
      this.particleMesh.setColorAt(index, p.color);
      this.writeParticleMatrix(index, p, p.size * 0.35);
    }
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.particlesActive = true;
    this.particleMesh.visible = true;
  }

  private writeParticleMatrix(index: number, p: Particle, scale: number): void {
    this.tmpVecA.set(p.x, p.y, p.z);
    this.tmpEuler.set(p.rotX, p.rotY, 0);
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpVecB.setScalar(scale);
    this.tmpMatrix.compose(this.tmpVecA, this.tmpQuat, this.tmpVecB);
    this.particleMesh.setMatrixAt(index, this.tmpMatrix);
  }

  private clearParticles(): void {
    let dirty = false;
    for (let i = 0; i < PARTICLE_CAPACITY; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.active = false;
      this.tmpMatrix.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, this.tmpMatrix);
      dirty = true;
    }
    if (dirty) this.particleMesh.instanceMatrix.needsUpdate = true;
    this.particlesActive = false;
    this.particleMesh.visible = false;
  }

  /** 只在有粒子存活时推进并上传 24 个粒子实例矩阵，静止时零上传。 */
  private updateParticles(step: number): void {
    if (this.lowDetail) {
      if (this.particlesActive || this.particleMesh.visible) this.clearParticles();
      return;
    }
    let anyActive = false;
    let matrixDirty = false;
    for (let i = 0; i < PARTICLE_CAPACITY; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += step;
      if (p.age >= p.life) {
        p.active = false;
        this.tmpMatrix.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, this.tmpMatrix);
        matrixDirty = true;
        continue;
      }
      anyActive = true;
      const drag = Math.exp(-p.drag * step);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag - p.gravity * step;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.z += p.vz * step;
      if (p.y < 0.2) {
        p.y = 0.2;
        p.vy = Math.abs(p.vy) * 0.22;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
      p.rotX += p.spinX * step;
      p.rotY += p.spinY * step;
      const t01 = p.age / p.life;
      const fade = t01 < 0.68 ? 1 : Math.max(0, 1 - (t01 - 0.68) / 0.32);
      const pop = t01 < 0.14 ? 0.35 + (t01 / 0.14) * 0.65 : 1;
      this.writeParticleMatrix(i, p, p.size * fade * pop);
      matrixDirty = true;
    }
    if (matrixDirty) this.particleMesh.instanceMatrix.needsUpdate = true;
    this.particlesActive = anyActive;
    this.particleMesh.visible = anyActive;
  }

  // ====================================================================== dispose

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const off of this.unsubscribers) off();
    this.unsubscribers.length = 0;
    this.clearParticles();
    this.scene.remove(this.group);
    disposeObject3D(this.group);
  }
}
