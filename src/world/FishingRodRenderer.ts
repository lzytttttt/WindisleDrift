import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import type { WaterSampler } from './WaterSampler';
import type { FishingSystem } from '../gameplay/FishingSystem';
import type { FishShadowTier } from '../config/v09Config';
import { disposeObject3D } from '../utils/disposeObject3D';

const ROD_LENGTH = 1.9;
const SHADOW_COLOR = 0x0d2b3e;
const SAFE_COLOR = 0xf8fafc;
const WARN_COLOR = 0xf59e0b;
const DANGER_COLOR = 0xef4444;

interface ShadowRig {
  group: THREE.Group;
  tail: THREE.Mesh | null;
}

function makeShadowFish(
  material: THREE.MeshBasicMaterial,
  length: number,
  height: number,
  width: number,
  bottle: boolean,
): ShadowRig {
  const group = new THREE.Group();
  if (bottle) {
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, length, 10), material);
    glass.rotation.z = Math.PI / 2;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.06, 0.12, 8), material);
    neck.rotation.z = Math.PI / 2;
    neck.position.x = length * 0.56;
    const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.06, 8), material);
    cork.rotation.z = Math.PI / 2;
    cork.position.x = length * 0.64;
    group.add(glass, neck, cork);
    return { group, tail: null };
  }
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), material);
  body.scale.set(length * 0.5, height * 0.5, width * 0.5);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(height * 0.52, length * 0.3, 5), material);
  tail.rotation.z = -Math.PI / 2;
  tail.position.x = -length * 0.6;
  const fin = new THREE.Mesh(new THREE.ConeGeometry(height * 0.28, height * 0.55, 4), material);
  fin.rotation.x = Math.PI / 2;
  fin.position.set(-length * 0.02, height * 0.42, 0);
  group.add(body, tail, fin);
  return { group, tail };
}

/**
 * v0.9 fishing renderer: bamboo rod, tension-tinted bobber, expanding ripples,
 * four underwater fish silhouettes that arc toward the float, and the final
 * catch jump. All temporaries are preallocated.
 */
export class FishingRodRenderer {
  readonly group = new THREE.Group();
  private water: WaterSampler;
  private rod: THREE.Mesh;
  private line: THREE.Line;
  private linePositions = new Float32Array(6);
  private bobber = new THREE.Group();
  private bobberRed: THREE.Mesh;
  private bobberWhite: THREE.Mesh;
  private bobberAntenna: THREE.Mesh;
  private bobberRedMat: THREE.MeshToonMaterial;
  private bobberWhiteMat: THREE.MeshToonMaterial;
  private antennaMat: THREE.MeshBasicMaterial;
  private lineMat: THREE.LineBasicMaterial;
  private rippleA: THREE.Mesh;
  private rippleB: THREE.Mesh;
  private rippleMatA: THREE.MeshBasicMaterial;
  private rippleMatB: THREE.MeshBasicMaterial;
  private fish = new THREE.Group();
  private shadowRoot = new THREE.Group();
  private shadows: Record<FishShadowTier, ShadowRig>;
  private shadowMat: THREE.MeshBasicMaterial;
  private active = false;
  private castAnim = 0;
  private rippleTimer = 0;
  private biteTimer = 0;
  private dangerRippleTimer = 0;
  private fishTimer = 0;
  private fishDuration = 1.1;
  private fishFrom = new THREE.Vector3();
  private fishTo = new THREE.Vector3();
  private start = new THREE.Vector3();
  private bobberPos = new THREE.Vector3();
  private target = new THREE.Vector3();
  private shadowPos = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private quat = new THREE.Quaternion();
  private tmpColor = new THREE.Color();
  private disposed = false;

  constructor(scene: THREE.Scene, water: WaterSampler, events: EventBus) {
    this.water = water;
    this.group.name = 'FishingRod';
    this.group.visible = false;

    const rodGeo = new THREE.CylinderGeometry(0.016, 0.036, 1, 5);
    rodGeo.translate(0, 0.5, 0);
    this.rod = new THREE.Mesh(
      rodGeo,
      new THREE.MeshToonMaterial({ color: 0xb8a46b }),
    );
    this.rod.frustumCulled = false;
    this.group.add(this.rod);

    this.linePositions[0] = 0;
    this.linePositions[1] = 1.7;
    this.linePositions[2] = 0;
    this.linePositions[3] = 0;
    this.linePositions[4] = 0;
    this.linePositions[5] = 0;
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.linePositions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    this.lineMat = new THREE.LineBasicMaterial({
      color: 0xfff8e8,
      transparent: true,
      opacity: 0.72,
    });
    this.line = new THREE.Line(lineGeo, this.lineMat);
    this.line.frustumCulled = false;
    this.group.add(this.line);

    this.bobberRedMat = new THREE.MeshToonMaterial({ color: 0xe3564f });
    this.bobberWhiteMat = new THREE.MeshToonMaterial({ color: 0xfff7e8 });
    this.antennaMat = new THREE.MeshBasicMaterial({ color: 0xffe0a0 });
    this.bobberRed = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), this.bobberRedMat);
    this.bobberWhite = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), this.bobberWhiteMat);
    this.bobberWhite.position.y = -0.08;
    this.bobberAntenna = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5),
      this.antennaMat,
    );
    this.bobberAntenna.position.y = 0.15;
    this.bobber.add(this.bobberRed, this.bobberWhite, this.bobberAntenna);
    this.bobber.frustumCulled = false;
    this.group.add(this.bobber);

    this.rippleMatA = new THREE.MeshBasicMaterial({
      color: 0xe9fdff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.rippleMatB = this.rippleMatA.clone();
    const rippleGeo = new THREE.RingGeometry(0.38, 0.46, 38);
    rippleGeo.rotateX(-Math.PI / 2);
    this.rippleA = new THREE.Mesh(rippleGeo, this.rippleMatA);
    this.rippleB = new THREE.Mesh(rippleGeo, this.rippleMatB);
    this.rippleA.frustumCulled = false;
    this.rippleB.frustumCulled = false;
    this.rippleA.renderOrder = 5;
    this.rippleB.renderOrder = 5;
    this.group.add(this.rippleA, this.rippleB);

    const fishMat = new THREE.MeshToonMaterial({ color: 0xa8d8e8 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.18, 9, 7), fishMat);
    body.scale.set(1.6, 0.8, 0.7);
    const tail = new THREE.Mesh(
      new THREE.ConeGeometry(0.12, 0.22, 5),
      new THREE.MeshToonMaterial({ color: 0xe7b968 }),
    );
    tail.rotation.z = Math.PI / 2;
    tail.position.x = -0.28;
    const fin = new THREE.Mesh(
      new THREE.ConeGeometry(0.07, 0.3, 5),
      new THREE.MeshToonMaterial({ color: 0xd7f2ff }),
    );
    fin.rotation.x = Math.PI / 2;
    fin.position.y = 0.14;
    this.fish.add(body, tail, fin);
    this.fish.visible = false;
    this.fish.frustumCulled = false;
    this.group.add(this.fish);

    // Underwater silhouettes: small / medium / large / bottle.
    this.shadowMat = new THREE.MeshBasicMaterial({
      color: SHADOW_COLOR,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.shadows = {
      small: makeShadowFish(this.shadowMat, 0.45, 0.1, 0.07, false),
      medium: makeShadowFish(this.shadowMat, 0.75, 0.2, 0.13, false),
      large: makeShadowFish(this.shadowMat, 1.15, 0.34, 0.22, false),
      bottle: makeShadowFish(this.shadowMat, 0.42, 0.13, 0.13, true),
    };
    for (const tier of Object.keys(this.shadows) as FishShadowTier[]) {
      this.shadows[tier].group.visible = false;
      this.shadows[tier].group.frustumCulled = false;
      this.shadowRoot.add(this.shadows[tier].group);
    }
    this.group.add(this.shadowRoot);

    scene.add(this.group);

    events.on('fishing:cast', () => {
      this.active = true;
      this.castAnim = 0;
      this.rippleTimer = 0.7;
      this.biteTimer = 0;
      this.fishTimer = 0;
      this.dangerRippleTimer = 0;
      this.fish.visible = false;
      this.shadowRoot.visible = true;
      this.group.visible = true;
    });
    events.on('fishing:bite', () => {
      this.biteTimer = 1.1;
      this.rippleTimer = 1;
    });
    events.on('fishing:caught', () => {
      this.biteTimer = 0;
      this.fishTimer = this.fishDuration;
      this.fish.visible = true;
      this.hideShadows();
    });
    events.on('fishing:escaped', () => {
      this.active = false;
      this.fishTimer = 0;
      this.fish.visible = false;
      this.hideShadows();
      this.group.visible = false;
    });
  }

  private hideShadows(): void {
    for (const tier of Object.keys(this.shadows) as FishShadowTier[]) {
      this.shadows[tier].group.visible = false;
    }
  }

  private setTensionColor(fishing: FishingSystem): void {
    const tension = fishing.reelTension;
    const danger = fishing.isBursting || tension > fishing.safeZoneMax;
    const warning = !danger && tension > fishing.safeZoneMax - 0.15;
    const color = danger ? DANGER_COLOR : warning ? WARN_COLOR : SAFE_COLOR;
    this.tmpColor.setHex(color);
    this.lineMat.color.copy(this.tmpColor);
    this.bobberWhiteMat.color.copy(this.tmpColor);
    this.antennaMat.color.copy(this.tmpColor);
    const bobberTint = danger ? DANGER_COLOR : warning ? WARN_COLOR : 0xe3564f;
    this.bobberRedMat.color.setHex(bobberTint);
    this.lineMat.opacity = danger ? 0.95 : warning ? 0.84 : 0.72;
  }

  private updateShadows(dt: number, time: number, fishing: FishingSystem, surface: number): void {
    const tier = fishing.currentFeelTier;
    if (!tier || !fishing.castPoint) {
      this.hideShadows();
      return;
    }
    const phase = fishing.phase;
    if (phase !== 'waiting' && phase !== 'reeling') {
      this.hideShadows();
      return;
    }
    const rig = this.shadows[tier];
    for (const key of Object.keys(this.shadows) as FishShadowTier[]) {
      this.shadows[key].group.visible = key === tier;
    }
    const angle = 0.75 + (tier === 'large' ? 1.7 : tier === 'bottle' ? 2.8 : 0.9);
    let radius = 1.6;
    if (phase === 'waiting') {
      const remain = Math.max(0, fishing.waitTimer);
      const approach = remain <= 1.8 ? 1 - remain / 1.8 : 0;
      radius = 1.6 * (1 - approach);
    } else {
      radius = 0.22 + Math.sin(time * 5.2) * 0.08;
    }
    const wave = Math.sin(time * 1.9) * 0.05;
    this.shadowPos.set(
      this.target.x + Math.cos(angle + time * 0.22) * radius,
      surface - 0.18 + wave,
      this.target.z + Math.sin(angle + time * 0.22) * radius,
    );
    rig.group.position.copy(this.shadowPos);
    rig.group.rotation.y = Math.atan2(-Math.cos(angle), -Math.sin(angle)) + time * 0.08;
    rig.group.rotation.z = Math.sin(time * 3.4) * 0.06;
    if (rig.tail) rig.tail.rotation.y = Math.sin(time * (phase === 'reeling' ? 15 : 7)) * 0.5;
    void dt;
  }

  update(dt: number, time: number, state: VehicleState, fishing: FishingSystem): void {
    if (!this.active) {
      if (this.fishTimer > 0) {
        this.fishTimer = Math.max(0, this.fishTimer - dt);
        this.updateFishJump(dt);
      }
      return;
    }
    const cast = fishing.castPoint;
    if (!cast) {
      this.group.visible = false;
      return;
    }
    const rightX = Math.cos(state.heading);
    const rightZ = -Math.sin(state.heading);
    this.start.set(
      state.position.x + rightX * 1.05,
      state.position.y + 0.95,
      state.position.z + rightZ * 1.05,
    );
    const surface = this.water.getSurface(cast.x, cast.z, time);
    this.target.set(cast.x, surface + 0.03, cast.z);

    const casting = fishing.phase === 'casting';
    if (casting) {
      this.castAnim = Math.min(1, this.castAnim + dt / 0.85);
      const t = this.castAnim;
      this.bobberPos.lerpVectors(this.start, this.target, t);
      this.bobberPos.y += Math.sin(t * Math.PI) * 2.6;
    } else {
      this.bobberPos.copy(this.target);
      if (fishing.phase === 'bite') {
        this.bobberPos.y -= 0.2;
      } else if (fishing.phase === 'reeling') {
        this.bobberPos.y -= 0.06 + Math.sin(time * 18) * 0.035;
      } else {
        this.bobberPos.y += Math.sin(time * 1.6) * 0.05;
      }
    }

    this.dir.subVectors(this.bobberPos, this.start);
    const dist = Math.max(0.001, this.dir.length());
    this.dir.multiplyScalar(1 / dist);
    this.quat.setFromUnitVectors(this.up, this.dir);
    this.rod.position.copy(this.start);
    this.rod.quaternion.copy(this.quat);
    this.rod.scale.set(1, ROD_LENGTH, 1);
    this.linePositions[0] = this.start.x + this.dir.x * ROD_LENGTH;
    this.linePositions[1] = this.start.y + this.dir.y * ROD_LENGTH;
    this.linePositions[2] = this.start.z + this.dir.z * ROD_LENGTH;
    this.linePositions[3] = this.bobberPos.x;
    this.linePositions[4] = this.bobberPos.y;
    this.linePositions[5] = this.bobberPos.z;
    this.line.geometry.getAttribute('position').needsUpdate = true;
    this.bobber.position.copy(this.bobberPos);
    this.bobber.visible = !casting || this.castAnim > 0.25;

    this.setTensionColor(fishing);
    this.updateShadows(dt, time, fishing, surface);

    this.rippleTimer = Math.max(0, this.rippleTimer - dt);
    this.biteTimer = Math.max(0, this.biteTimer - dt);
    // Danger / burst: 2.5x more frequent splash rings around the bobber.
    if (fishing.phase === 'reeling' && (fishing.isBursting || fishing.reelTension > fishing.safeZoneMax)) {
      this.dangerRippleTimer -= dt;
      if (this.dangerRippleTimer <= 0) {
        this.dangerRippleTimer = fishing.isBursting ? 0.18 : 0.34;
        this.rippleTimer = Math.max(this.rippleTimer, 0.62);
      }
    }
    this.updateRipples(time);
    if (this.fishTimer > 0) {
      this.fishTimer = Math.max(0, this.fishTimer - dt);
      this.updateFishJump(dt);
    }
    if (this.fishTimer <= 0 && fishing.phase === 'result') {
      this.fish.visible = false;
      this.bobber.visible = false;
    }
  }

  private updateRipples(time: number): void {
    const active = this.rippleTimer > 0;
    this.rippleA.visible = active;
    this.rippleB.visible = active;
    if (!active) return;
    const pulse = 1 - this.rippleTimer;
    this.rippleA.position.set(this.target.x, this.target.y, this.target.z);
    this.rippleB.position.set(this.target.x, this.target.y, this.target.z);
    const sA = 1 + pulse * 2.6;
    const sB = 1 + Math.max(0, pulse - 0.25) * 3.2;
    this.rippleA.scale.set(sA, 1, sA);
    this.rippleB.scale.set(sB, 1, sB);
    this.rippleMatA.opacity = Math.max(0, 0.62 - pulse * 0.62);
    this.rippleMatB.opacity = Math.max(0, 0.42 - pulse * 0.42);
    if (this.biteTimer > 0) {
      const bitePulse = Math.sin(time * 22) * 0.05;
      this.rippleA.scale.x += bitePulse;
      this.rippleA.scale.z += bitePulse;
    }
  }

  private updateFishJump(dt: number): void {
    if (this.fishTimer <= 0) {
      this.fish.visible = false;
      return;
    }
    const t = 1 - this.fishTimer / this.fishDuration;
    this.fishFrom.copy(this.target);
    this.fishTo.set(this.start.x, this.start.y + 0.5, this.start.z);
    this.fish.position.lerpVectors(this.fishFrom, this.fishTo, t);
    this.fish.position.y += Math.sin(t * Math.PI) * 1.6;
    this.fish.rotation.z = -0.5 + Math.sin(t * Math.PI) * 1.8;
    this.fish.rotation.y = Math.atan2(this.fishTo.x - this.fishFrom.x, this.fishTo.z - this.fishFrom.z);
    this.fish.visible = true;
    void dt;
  }

  /** Release rod, line, bobber, ripples, fish and all underwater silhouettes. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    disposeObject3D(this.group);
    this.group.removeFromParent();
  }
}
