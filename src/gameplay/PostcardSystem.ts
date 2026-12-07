import * as THREE from 'three';
import { POSTCARDS, type PostcardDef } from '../config/v02Config';
import type { EventBus } from '../core/EventBus';
import type { SaveManager } from '../utils/SaveManager';
import { makePostcardStampDataUrl } from '../utils/ProceduralSignTexture';
import type { TerrainSampler } from '../world/TerrainSampler';
import type { WaterSampler } from '../world/WaterSampler';

interface TargetPoint {
  position: THREE.Vector3;
  vehicle: boolean;
}

/**
 * Six photo-mode stamp achievements. On shutter, the camera frustum is tested
 * against the configured landmark points (2-of-3 for wide landscape shots).
 */
export class PostcardSystem {
  private events: EventBus;
  private save: SaveManager;
  private targets = new Map<string, TargetPoint[]>();
  private stamps = new Map<string, string>();
  private frustum = new THREE.Frustum();
  private projection = new THREE.Matrix4();
  private vehiclePoint = new THREE.Vector3();

  constructor(events: EventBus, save: SaveManager, terrain: TerrainSampler, water: WaterSampler) {
    this.events = events;
    this.save = save;
    for (const card of POSTCARDS) {
      this.stamps.set(card.id, makePostcardStampDataUrl(card.title));
      this.targets.set(
        card.id,
        card.targets.map((target) => {
          const y = target.vehicle
            ? 0
            : target.absoluteY !== undefined
              ? target.absoluteY
              : (target.water ? water.getSurface(target.x, target.z, 0) : terrain.getHeight(target.x, target.z)) +
                (target.yOffset ?? 1.5);
          return {
            position: new THREE.Vector3(target.x, y, target.z),
            vehicle: target.vehicle ?? false,
          };
        }),
      );
    }
  }

  /** Called by App when the player takes a screenshot in photo mode. */
  capture(camera: THREE.PerspectiveCamera, vehiclePos: THREE.Vector3): PostcardDef[] {
    camera.updateMatrixWorld();
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection);
    const unlocked: PostcardDef[] = [];
    for (const card of POSTCARDS) {
      if (this.save.data.unlockedPostcards.includes(card.id)) continue;
      const points = this.targets.get(card.id);
      if (!points || !points.length) continue;
      const first = points[0].position;
      if (camera.position.distanceTo(first) > card.maxDistance) continue;
      let visible = 0;
      for (const point of points) {
        this.vehiclePoint.copy(point.vehicle ? vehiclePos : point.position);
        if (point.vehicle) this.vehiclePoint.y += 1.0;
        if (this.frustum.containsPoint(this.vehiclePoint)) visible++;
      }
      const required = points.length >= 3 ? 2 : points.length;
      if (visible >= required) {
        this.save.unlockPostcard(card.id);
        unlocked.push(card);
        this.events.emit('postcard:unlocked', { postcardId: card.id, title: card.title });
      }
    }
    if (unlocked.length) {
      this.events.emit('hint', {
        text: `明信片盖章 · ${unlocked.map((c) => `《${c.title}》`).join(' ')}`,
        duration: 5,
      });
    }
    return unlocked;
  }

  get all(): readonly PostcardDef[] {
    return POSTCARDS;
  }

  get unlockedCount(): number {
    return this.save.data.unlockedPostcards.length;
  }

  stampFor(id: string): string {
    return this.stamps.get(id) ?? '';
  }

  isUnlocked(id: string): boolean {
    return this.save.data.unlockedPostcards.includes(id);
  }

  getDebugSnapshot(): Record<string, unknown> {
    return {
      unlocked: this.save.data.unlockedPostcards,
      total: POSTCARDS.length,
    };
  }
}
