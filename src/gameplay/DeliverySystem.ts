import * as THREE from 'three';
import { DELIVERY_QUESTS, type DeliveryQuest } from '../config/v02Config';
import { CROPS, type FarmItemId } from '../config/v07FarmConfig';
import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import { clamp } from '../core/utils';
import type { SaveManager } from '../utils/SaveManager';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import type { GullVehicleModel } from '../vehicle/GullVehicleModel';
import type { VehicleVFX } from '../vehicle/VehicleVFX';

let cargoMaterial: THREE.MeshToonMaterial | null = null;

function material(): THREE.MeshToonMaterial {
  if (!cargoMaterial) cargoMaterial = makeToonVertexMaterial(makeToonGradient());
  return cargoMaterial;
}

function buildFlowerBasket(): THREE.Group {
  const group = new THREE.Group();
  const builder = new ColoredMeshBuilder();
  builder.add(new THREE.CylinderGeometry(0.26, 0.19, 0.22, 9, 1, true), 0xb8864e, 0, 0.13, 0);
  builder.add(new THREE.TorusGeometry(0.26, 0.025, 5, 12), 0x8c5f31, 0, 0.24, 0, Math.PI / 2, 0, 0);
  builder.add(new THREE.TorusGeometry(0.19, 0.025, 5, 12), 0x8c5f31, 0, 0.02, 0, Math.PI / 2, 0, 0);
  builder.add(new THREE.TorusGeometry(0.2, 0.022, 5, 10, Math.PI), 0x8c5f31, 0, 0.3, 0, 0, 0, 0);
  const palette = [0xff8fab, 0xffd15c, 0xfff0f4, 0x9fd8ff, 0xffa75e];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = 0.05 + (i % 3) * 0.06;
    builder.add(
      new THREE.SphereGeometry(0.07, 6, 5),
      palette[i % palette.length],
      Math.cos(a) * r,
      0.3 + Math.sin(i * 1.7) * 0.055,
      Math.sin(a) * r,
    );
  }
  builder.add(new THREE.CylinderGeometry(0.02, 0.02, 0.34, 5), 0x4e8c4b, 0.1, 0.36, 0.02, 0.1, 0, 0.45);
  const mesh = builder.build(material());
  if (mesh) {
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}

function buildLantern(): THREE.Group {
  const group = new THREE.Group();
  const frame = new ColoredMeshBuilder();
  frame.add(new THREE.CylinderGeometry(0.18, 0.2, 0.05, 8), 0xd9a74a, 0, 0.03, 0);
  frame.add(new THREE.CylinderGeometry(0.16, 0.18, 0.05, 8), 0xd9a74a, 0, 0.4, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    frame.add(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 4), 0xb9852e, Math.cos(a) * 0.17, 0.21, Math.sin(a) * 0.17);
  }
  frame.add(new THREE.TorusGeometry(0.13, 0.018, 4, 10, Math.PI), 0xd9a74a, 0, 0.42, 0, 0, 0, 0);
  const frameMesh = frame.build(material());
  if (frameMesh) {
    frameMesh.frustumCulled = false;
    group.add(frameMesh);
  }
  const glassMat = new THREE.MeshBasicMaterial({
    color: 0xffc774,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.16, 0.34, 10), glassMat);
  glass.position.y = 0.21;
  group.add(glass);
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffe9b0 }),
  );
  core.position.y = 0.2;
  group.add(core);
  return group;
}

function buildMailbag(): THREE.Group {
  const group = new THREE.Group();
  const builder = new ColoredMeshBuilder();
  builder.add(new THREE.BoxGeometry(0.46, 0.32, 0.24), 0x8b5a3c, 0, 0.18, 0);
  builder.add(new THREE.BoxGeometry(0.48, 0.14, 0.26), 0x74452d, 0, 0.34, 0, 0.12, 0, 0);
  builder.add(new THREE.SphereGeometry(0.06, 8, 6), 0xb83b31, 0, 0.24, 0.15);
  builder.add(new THREE.BoxGeometry(0.05, 0.3, 0.02), 0x567fa8, 0.05, 0.18, 0.13, 0, 0, 0.1);
  builder.add(new THREE.BoxGeometry(0.38, 0.03, 0.02), 0x567fa8, 0, 0.08, 0.13);
  builder.add(new THREE.TorusGeometry(0.15, 0.025, 4, 10, Math.PI), 0xd9a74a, 0, 0.36, 0);
  const mesh = builder.build(material());
  if (mesh) {
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}

function farmItemColor(itemId: FarmItemId): number {
  if (itemId in CROPS) return CROPS[itemId as keyof typeof CROPS].accentColor;
  return itemId === 'berry_jam' ? 0xd94b55 : itemId === 'mint_tea' ? 0x9fe0d2 : 0xffc451;
}

/** Roof-top farm order crate: real produce stuffed into a woven basket. */
function buildFarmBasket(items: { itemId: FarmItemId; quantity: number }[]): THREE.Group {
  const group = new THREE.Group();
  const builder = new ColoredMeshBuilder();
  builder.add(new THREE.CylinderGeometry(0.34, 0.24, 0.22, 9, 1, true), 0xb8864e, 0, 0.16, 0);
  builder.add(new THREE.TorusGeometry(0.34, 0.028, 5, 12), 0x8c5f31, 0, 0.27, 0, Math.PI / 2, 0, 0);
  builder.add(new THREE.TorusGeometry(0.24, 0.028, 5, 12), 0x8c5f31, 0, 0.05, 0, Math.PI / 2, 0, 0);
  for (const item of items) {
    const color = farmItemColor(item.itemId);
    for (let i = 0; i < Math.min(5, item.quantity + 1); i++) {
      const a = (i / 5) * Math.PI * 2 + item.itemId.length;
      const r = 0.07 + (i % 3) * 0.09;
      builder.add(
        new THREE.SphereGeometry(0.09, 7, 5),
        color,
        Math.cos(a) * r,
        0.3 + (i % 2) * 0.06,
        Math.sin(a) * r,
      );
    }
  }
  builder.add(new THREE.BoxGeometry(0.16, 0.12, 0.02), 0xfff2d9, 0, 0.25, 0.31, 0.1, 0, 0);
  const mesh = builder.build(material());
  if (mesh) {
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}

/**
 * Three-stage Wind Post chain. The cargo is a real mesh attached to the roof
 * rack; accepting and completing a quest only changes save state + visuals.
 */
export class DeliverySystem {
  private vehicle: GullVehicleModel;
  private vfx: VehicleVFX;
  private events: EventBus;
  private save: SaveManager;
  private cargoGroup: THREE.Group | null = null;
  private farmCargoGroup: THREE.Group | null = null;
  private petalTimer = 0;

  constructor(vehicle: GullVehicleModel, vfx: VehicleVFX, events: EventBus, save: SaveManager) {
    this.vehicle = vehicle;
    this.vfx = vfx;
    this.events = events;
    this.save = save;

    const active = this.activeQuest;
    if (active) this.attachCargo(active.cargo);
  }

  get activeQuest(): DeliveryQuest | null {
    const id = this.save.data.activeDeliveryId;
    if (!id) return null;
    return DELIVERY_QUESTS.find((q) => q.id === id) ?? null;
  }

  isCompleted(id: string): boolean {
    return this.save.data.completedDeliveries.includes(id);
  }

  isActive(id: string): boolean {
    return this.save.data.activeDeliveryId === id;
  }

  canAccept(id: string): boolean {
    const quest = DELIVERY_QUESTS.find((q) => q.id === id);
    if (!quest) return false;
    if (this.isCompleted(id)) return false;
    return this.save.data.activeDeliveryId === null;
  }

  accept(id: string): boolean {
    const quest = DELIVERY_QUESTS.find((q) => q.id === id);
    if (!quest || !this.canAccept(id)) return false;
    this.save.setActiveDelivery(id);
    this.attachCargo(quest.cargo);
    this.events.emit('delivery:accepted', { questId: id, cargoType: quest.cargo });
    this.events.emit('hint', {
      text: `接受委托「${quest.title}」· 货物已放上车顶`,
      duration: 4.2,
    });
    return true;
  }

  complete(id: string): boolean {
    const quest = DELIVERY_QUESTS.find((q) => q.id === id);
    if (!quest || !this.isActive(id)) return false;
    const px = this.vehicle.root.position.x;
    const py = this.vehicle.root.position.y;
    const pz = this.vehicle.root.position.z;
    this.vfx.goldenBurst(px, py + 1.2, pz);
    this.vfx.splashRing(px, py + 0.15, pz, 0xffe6a0, 1.4, 1.2);
    this.clearCargo();
    this.save.completeDelivery(id);
    this.save.unlockPaint(quest.rewardPaint);
    if (quest.id === 'snow_bell') this.save.setBellRung(false);
    if (quest.id === 'sea_reply') this.save.unlockSonar();
    this.events.emit('delivery:completed', { questId: id, unlockedPaintId: quest.rewardPaint });
    this.events.emit('hint', {
      text: `委托「${quest.title}」完成 · 解锁新涂装`,
      duration: 4.6,
    });
    return true;
  }

  private attachCargo(cargo: 'flower_basket' | 'lantern' | 'mailbag'): void {
    this.clearCargo();
    const group =
      cargo === 'flower_basket' ? buildFlowerBasket() : cargo === 'lantern' ? buildLantern() : buildMailbag();
    group.name = `Cargo_${cargo}`;
    this.vehicle.attachCargo(group);
    this.cargoGroup = group;
  }

  private clearCargo(): void {
    if (this.cargoGroup) {
      this.vehicle.clearCargo();
      this.cargoGroup = null;
    }
  }

  /** v0.7: one accepted daily farm order rides in its own roof basket. */
  setFarmCargo(items: { itemId: FarmItemId; quantity: number }[]): void {
    this.vehicle.clearFarmCargo();
    this.farmCargoGroup = null;
    if (items.length === 0) return;
    const group = buildFarmBasket(items);
    group.name = 'FarmOrderBasket';
    this.vehicle.attachFarmCargo(group);
    this.farmCargoGroup = group;
  }

  get hasFarmCargo(): boolean {
    return this.farmCargoGroup !== null;
  }

  update(dt: number, state: VehicleState, time: number): void {
    if (!this.cargoGroup) return;
    if (this.save.data.activeDeliveryId !== 'flower_mail') return;
    if (Math.abs(state.speed) < 3) return;
    this.petalTimer -= dt;
    if (this.petalTimer > 0) return;
    this.petalTimer = 0.25;
    const fx = Math.sin(state.heading);
    const fz = Math.cos(state.heading);
    const x = state.position.x - fx * 0.6;
    const z = state.position.z - fz * 0.6;
    const y = state.position.y + 1.35;
    this.vfx.petalPuff(x, y, z, time);
  }

  get debugData(): Record<string, unknown> {
    return {
      active: this.save.data.activeDeliveryId,
      completed: this.save.data.completedDeliveries,
      hasCargo: this.cargoGroup !== null,
      total: DELIVERY_QUESTS.length,
      progress: clamp(this.save.data.completedDeliveries.length / DELIVERY_QUESTS.length, 0, 1),
    };
  }
}
