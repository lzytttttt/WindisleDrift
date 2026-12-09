import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import type { WaterSampler } from './WaterSampler';
import type { FishingSystem } from '../gameplay/FishingSystem';

const ROD_LENGTH = 1.9;

/**
 * v0.8 fishing prop renderer: a slender bamboo rod reaching out from the Gull,
 * a red-and-white bobber, expanding water ripples and a tiny fish that arcs out
 * of the water on a successful catch. All temporaries are preallocated.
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
  private rippleA: THREE.Mesh;
  private rippleB: THREE.Mesh;
  private rippleMatA: THREE.MeshBasicMaterial;
  private rippleMatB: THREE.MeshBasicMaterial;
  private fish = new THREE.Group();
  private active = false;
  private castAnim = 0;
  private rippleTimer = 0;
  private biteTimer = 0;
  private fishTimer = 0;
  private fishDuration = 1.1;
  private fishFrom = new THREE.Vector3();
  private fishTo = new THREE.Vector3();
  private start = new THREE.Vector3();
  private bobberPos = new THREE.Vector3();
  private target = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private quat = new THREE.Quaternion();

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
    this.line = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: 0xfff8e8, transparent: true, opacity: 0.72 }),
    );
    this.line.frustumCulled = false;
    this.group.add(this.line);

    this.bobberRed = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 10, 8),
      new THREE.MeshToonMaterial({ color: 0xe3564f }),
    );
    this.bobberWhite = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 10, 8),
      new THREE.MeshToonMaterial({ color: 0xfff7e8 }),
    );
    this.bobberWhite.position.y = -0.08;
    this.bobberAntenna = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5),
      new THREE.MeshBasicMaterial({ color: 0xffe0a0 }),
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

    scene.add(this.group);

    events.on('fishing:cast', () => {
      this.active = true;
      this.castAnim = 0;
      this.rippleTimer = 0.7;
      this.biteTimer = 0;
      this.fishTimer = 0;
      this.fish.visible = false;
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
    });
    events.on('fishing:escaped', () => {
      this.active = false;
      this.fishTimer = 0;
      this.fish.visible = false;
      this.group.visible = false;
    });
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

    this.rippleTimer = Math.max(0, this.rippleTimer - dt);
    this.biteTimer = Math.max(0, this.biteTimer - dt);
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
}
