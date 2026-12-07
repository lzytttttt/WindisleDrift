import { PAINTS, type PaintConfig } from '../config/v02Config';
import type { EventBus } from '../core/EventBus';
import type { SaveManager } from '../utils/SaveManager';
import type { GullVehicleModel } from '../vehicle/GullVehicleModel';

/** Four hot-swappable Ghibli paint presets, persisted in the local save. */
export class PaintSystem {
  private vehicle: GullVehicleModel;
  private events: EventBus;
  private save: SaveManager;
  private current: PaintConfig;

  constructor(vehicle: GullVehicleModel, events: EventBus, save: SaveManager) {
    this.vehicle = vehicle;
    this.events = events;
    this.save = save;
    const saved = PAINTS.find((p) => p.id === save.data.currentPaintId);
    this.current = saved && save.data.unlockedPaints.includes(saved.id) ? saved : PAINTS[0];
    this.apply(this.current, false);

    events.on('delivery:completed', ({ unlockedPaintId }) => {
      this.unlock(unlockedPaintId);
    });
  }

  /** Unlock through quest rewards (does not auto-equip). */
  unlock(id: string): boolean {
    const paint = PAINTS.find((p) => p.id === id);
    if (!paint) return false;
    if (this.save.data.unlockedPaints.includes(id)) return false;
    this.save.unlockPaint(id);
    return true;
  }

  select(id: string): boolean {
    const paint = PAINTS.find((p) => p.id === id);
    if (!paint || !this.save.data.unlockedPaints.includes(id)) return false;
    if (this.current.id === id) return false;
    this.current = paint;
    this.apply(paint, true);
    this.save.setCurrentPaint(id);
    this.events.emit('paint:changed', { paintId: id, name: paint.name });
    return true;
  }

  private apply(paint: PaintConfig, toast: boolean): void {
    this.vehicle.applyPaint(paint);
    if (toast) {
      this.events.emit('hint', { text: `涂装 · ${paint.name}`, duration: 2.4 });
    }
  }

  get currentPaint(): PaintConfig {
    return this.current;
  }

  get all(): readonly PaintConfig[] {
    return PAINTS;
  }

  isUnlocked(id: string): boolean {
    return this.save.data.unlockedPaints.includes(id);
  }
}
