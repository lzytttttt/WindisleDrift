import * as THREE from 'three';
import { SKY_ISLAND } from '../config/v03Config';
import type { AtmosphereState } from '../core/Atmosphere';
import type { EventBus } from '../core/EventBus';
import { createRng } from '../core/utils';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import { disposeObject3D } from '../utils/disposeObject3D';
import type { FlightPlatform } from '../config/v03Config';

const ROCK = 0x5c7a5b;
const ROCK_DARK = 0x3f5747;
const MOSS = 0x6f9d63;
const LAWN = 0x7dbb68;
const LAWN_LIGHT = 0x9fd47a;
const STONE = 0xece8da;
const STONE_SHADE = 0xcfc9b8;
const BLOSSOM = 0xf4b8cb;
const BLOSSOM_LIGHT = 0xffd5e1;
const TRUNK = 0x6d4a3c;
const BRASS = 0xd9a74a;

/**
 * Floating sky-stone gazebo at (10, 34, 95). The island breathes ±0.4 m,
 * exposes a flat lawn for landing, and carries the seventh hidden postcard.
 */
export class SkyIslandBuilder {
  readonly group = new THREE.Group();
  readonly platform: FlightPlatform;
  readonly chimePosition = new THREE.Vector3();
  private events: EventBus;
  private vineGroup = new THREE.Group();
  private crystalMesh: THREE.Mesh | null = null;
  private crystalMat = new THREE.MeshBasicMaterial({
    color: 0xa9e9ff,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private chimePivot = new THREE.Group();
  private chimeSwing = 0;
  private chimeSwingVel = 0;
  private localChime = new THREE.Vector3(1.4, 3.1, -1.2);
  private baseY = SKY_ISLAND.y;

  constructor(scene: THREE.Scene, events: EventBus) {
    this.events = events;
    this.group.name = 'SkyIsland';
    this.group.position.set(SKY_ISLAND.x, SKY_ISLAND.y, SKY_ISLAND.z);
    this.buildStaticIsland();
    this.buildVines();
    this.buildCrystals();
    this.buildChime();
    scene.add(this.group);

    this.platform = {
      x: SKY_ISLAND.x,
      z: SKY_ISLAND.z,
      radius: SKY_ISLAND.lawnRadius + 1.4,
      getTopY: () => this.group.position.y,
    };
    this.updateChimeWorldPosition();
  }

  private buildStaticIsland(): void {
    const rng = createRng(73019);
    const builder = new ColoredMeshBuilder();

    // inverted mossy rock cone, with hand-jittered silhouettes
    const rockGeo = new THREE.CylinderGeometry(
      SKY_ISLAND.lawnRadius + 2.2,
      2.6,
      15.5,
      16,
      4,
      false,
    );
    const pos = rockGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const radial = Math.hypot(x, z);
      if (radial > 0.1) {
        const wobble = 1 + Math.sin(x * 0.7 + z * 0.5) * 0.045 + (rng() - 0.5) * 0.06;
        pos.setX(i, x * wobble);
        pos.setZ(i, z * wobble);
      }
      if (y < 0.5) pos.setY(i, y + (rng() - 0.5) * 0.42);
    }
    rockGeo.computeVertexNormals();
    builder.add(rockGeo, ROCK, 0, -7.75, 0);

    // mossy underside rings
    for (let i = 0; i < 3; i++) {
      const r = 12.4 - i * 3.2;
      const y = -2.6 - i * 3.1;
      builder.add(new THREE.TorusGeometry(r, 0.5 + i * 0.15, 5, 16), i % 2 === 0 ? MOSS : ROCK_DARK, 0, y, 0, Math.PI / 2, 0, 0);
    }

    // flat emerald lawn
    builder.add(new THREE.CylinderGeometry(SKY_ISLAND.lawnRadius, SKY_ISLAND.lawnRadius + 1.0, 0.8, 20), LAWN, 0, -0.4, 0);
    builder.add(new THREE.CylinderGeometry(SKY_ISLAND.lawnRadius + 0.25, SKY_ISLAND.lawnRadius + 0.8, 0.24, 20), LAWN_LIGHT, 0, 0.02, 0);

    // scattered pale stones along the rim
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rng() * 0.2;
      const r = SKY_ISLAND.lawnRadius - 0.7 + rng() * 0.3;
      builder.add(
        new THREE.DodecahedronGeometry(0.45 + rng() * 0.35, 0),
        rng() > 0.5 ? STONE : STONE_SHADE,
        Math.cos(a) * r,
        0.18,
        Math.sin(a) * r,
        rng() * 2,
        rng() * 2,
        rng() * 2,
      );
    }

    // tiny grass tufts
    for (let i = 0; i < 34; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * (SKY_ISLAND.lawnRadius - 2.6);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.hypot(x - 1.8, z + 1.0) < 4.4) continue;
      builder.add(new THREE.ConeGeometry(0.11 + rng() * 0.1, 0.5 + rng() * 0.45, 4), rng() > 0.4 ? LAWN_LIGHT : 0x6daf5a, x, 0.26, z);
    }

    // white stone gazebo
    const gx = 1.8;
    const gz = -1.0;
    builder.add(new THREE.CylinderGeometry(3.25, 3.45, 0.26, 16), STONE, gx, 0.18, gz);
    builder.add(new THREE.CylinderGeometry(2.7, 2.8, 0.18, 16), STONE_SHADE, gx, 0.38, gz);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const cx = gx + Math.cos(a) * 2.35;
      const cz = gz + Math.sin(a) * 2.35;
      builder.add(new THREE.CylinderGeometry(0.15, 0.19, 2.6, 8), STONE, cx, 1.72, cz);
      builder.add(new THREE.SphereGeometry(0.22, 7, 5), STONE_SHADE, cx, 3.02, cz);
    }
    builder.add(new THREE.ConeGeometry(3.35, 1.55, 12), 0xf6f1e4, gx, 3.72, gz);
    builder.add(new THREE.CylinderGeometry(0.1, 0.14, 0.5, 6), BRASS, gx, 4.72, gz);
    builder.add(new THREE.SphereGeometry(0.19, 8, 6), BRASS, gx, 5.03, gz);

    // lone cherry tree
    const tx = -5.6;
    const tz = -2.6;
    builder.add(new THREE.CylinderGeometry(0.34, 0.55, 4.4, 8), TRUNK, tx, 2.2, tz, 0.08, 0, -0.08);
    const branches = [
      [-0.9, 3.3, 0.25],
      [0.9, 3.6, -0.3],
      [-0.2, 3.9, -0.9],
      [0.45, 5.0, 0.55],
    ];
    for (const [bx, by, bz] of branches) {
      builder.add(new THREE.CylinderGeometry(0.1, 0.19, 1.8, 6), TRUNK, tx + bx * 0.5, by, tz + bz * 0.5, bz * 0.4, 0, -bx * 0.5);
      builder.add(new THREE.SphereGeometry(1.3 + rng() * 0.55, 9, 7), rng() > 0.45 ? BLOSSOM : BLOSSOM_LIGHT, tx + bx, by + 0.85, tz + bz);
    }
    builder.add(new THREE.SphereGeometry(1.65, 10, 8), BLOSSOM_LIGHT, tx + 0.5, 5.7, tz - 0.2);

    // a few tiny floating companion rocks
    for (let i = 0; i < 5; i++) {
      const a = rng() * Math.PI * 2;
      const r = SKY_ISLAND.lawnRadius + 3.5 + rng() * 2.5;
      builder.add(
        new THREE.DodecahedronGeometry(0.5 + rng() * 0.55, 0),
        ROCK,
        Math.cos(a) * r,
        -3.5 - rng() * 4.5,
        Math.sin(a) * r,
        rng() * 2,
        rng() * 2,
        rng() * 2,
      );
    }

    const material = makeToonVertexMaterial(makeToonGradient());
    const mesh = builder.build(material);
    if (mesh) {
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  private buildVines(): void {
    const rng = createRng(8871);
    const builder = new ColoredMeshBuilder();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rng() * 0.25;
      const radius = 10.2 + rng() * 3.0;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      const drop = 3.5 + rng() * 4.6;
      builder.add(new THREE.CylinderGeometry(0.035, 0.07, drop, 4), 0x4f7f4a, x, -1.2 - drop * 0.5, z, (rng() - 0.5) * 0.16, 0, (rng() - 0.5) * 0.16);
      for (let j = 0; j < 3; j++) {
        builder.add(new THREE.SphereGeometry(0.12 + rng() * 0.1, 5, 4), 0x79a85e, x + (rng() - 0.5) * 0.5, -1.6 - drop * (j / 3), z + (rng() - 0.5) * 0.5, 0, 0, 0, 1.4, 0.45, 1.0);
      }
    }
    const mesh = builder.build(makeToonVertexMaterial(makeToonGradient()));
    if (mesh) {
      mesh.frustumCulled = false;
      this.vineGroup.add(mesh);
      this.group.add(this.vineGroup);
    }
  }

  private buildCrystals(): void {
    const builder = new ColoredMeshBuilder();
    const spots = [
      { x: -1.0, y: -13.2, z: 1.2, s: 1.0 },
      { x: 1.8, y: -11.4, z: -2.6, s: 0.7 },
      { x: 3.6, y: -9.6, z: 3.0, s: 0.55 },
    ];
    for (const spot of spots) {
      builder.add(new THREE.OctahedronGeometry(1.05 * spot.s, 0), 0xa9e9ff, spot.x, spot.y, spot.z, 0.2, 0.5, 0.1, 0.7, 1.8, 0.7);
      builder.add(new THREE.OctahedronGeometry(0.5 * spot.s, 0), 0xd9f8ff, spot.x + 0.9, spot.y + 0.6, spot.z - 0.3, 0, 0.3, 0.2, 0.6, 1.2, 0.6);
    }
    const geo = builder.buildGeometry();
    if (geo) {
      this.crystalMesh = new THREE.Mesh(geo, this.crystalMat);
      this.crystalMesh.frustumCulled = false;
      this.group.add(this.crystalMesh);
    }
  }

  private buildChime(): void {
    this.chimePivot.position.copy(this.localChime);
    const builder = new ColoredMeshBuilder();
    builder.add(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 5), 0xcbb48b, 0, -0.5, 0);
    builder.add(new THREE.CylinderGeometry(0.06, 0.06, 0.15, 6), BRASS, 0, -0.05, 0);
    builder.add(new THREE.CylinderGeometry(0.13, 0.3, 0.5, 10, 1, true), 0xe7bd62, 0, -1.05, 0);
    builder.add(new THREE.TorusGeometry(0.28, 0.045, 4, 12), 0xc89b42, 0, -1.3, 0, Math.PI / 2, 0, 0);
    builder.add(new THREE.SphereGeometry(0.1, 7, 5), 0xa87b2b, 0, -1.3, 0);
    // little paper wish tags
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      builder.add(new THREE.BoxGeometry(0.18, 0.3, 0.02), 0xfff3cf, Math.cos(a) * 0.42, -0.55, Math.sin(a) * 0.42, 0, a, 0.12);
    }
    const mesh = builder.build(makeToonVertexMaterial(makeToonGradient()));
    if (mesh) {
      mesh.frustumCulled = false;
      this.chimePivot.add(mesh);
    }
    this.chimePivot.frustumCulled = false;
    this.group.add(this.chimePivot);
  }

  ringChime(): void {
    this.chimeSwingVel += 3.2;
    this.events.emit('sky-chime:rung', { position: this.chimePosition.clone() });
  }

  private updateChimeWorldPosition(): void {
    this.chimePosition.set(
      this.group.position.x + this.localChime.x,
      this.group.position.y + this.localChime.y - 1.0,
      this.group.position.z + this.localChime.z,
    );
  }

  update(dt: number, time: number, atm: AtmosphereState): void {
    this.group.position.y = this.baseY + Math.sin(time * SKY_ISLAND.bobSpeed) * SKY_ISLAND.bobAmplitude;
    this.group.rotation.y = Math.sin(time * 0.045) * 0.03;
    this.vineGroup.rotation.x = Math.sin(time * 0.45) * 0.028;
    this.vineGroup.rotation.z = Math.cos(time * 0.37) * 0.024;
    if (this.crystalMesh) {
      const pulse = 0.78 + Math.sin(time * 1.6) * 0.12 + atm.lampStrength * 0.12;
      this.crystalMat.opacity = Math.min(1, pulse);
      this.crystalMesh.scale.setScalar(0.98 + Math.sin(time * 1.2) * 0.035);
    }
    this.chimeSwingVel += -this.chimeSwing * 9 * dt;
    this.chimeSwingVel *= Math.exp(-1.8 * dt);
    this.chimeSwing += this.chimeSwingVel * dt;
    this.chimePivot.rotation.z = this.chimeSwing * 0.16;
    this.chimePivot.rotation.x = this.chimeSwing * 0.08;
    this.updateChimeWorldPosition();
  }

  dispose(): void {
    disposeObject3D(this.group);
    this.group.removeFromParent();
  }

  get topY(): number {
    return this.group.position.y;
  }

  getDebugSnapshot(): Record<string, unknown> {
    return {
      x: SKY_ISLAND.x,
      y: Number(this.group.position.y.toFixed(2)),
      z: SKY_ISLAND.z,
      chime: {
        x: Number(this.chimePosition.x.toFixed(1)),
        y: Number(this.chimePosition.y.toFixed(1)),
        z: Number(this.chimePosition.z.toFixed(1)),
      },
    };
  }
}
