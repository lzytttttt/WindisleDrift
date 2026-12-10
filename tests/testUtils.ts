import type { EventBus } from '../src/core/EventBus';
import { EventBus as EventBusClass } from '../src/core/EventBus';
import { EconomySystem } from '../src/gameplay/EconomySystem';
import { FarmSystem } from '../src/gameplay/FarmSystem';
import { DecorSystem } from '../src/gameplay/DecorSystem';
import type { PaintSystem } from '../src/gameplay/PaintSystem';
import { SaveManager } from '../src/utils/SaveManager';

export const SAVE_V10_KEY = 'windisle_drift_save_v10';
export const SAVE_V09_KEY = 'windisle_drift_save_v09';
export const SAVE_V08_KEY = 'windisle_drift_save_v08';
export const SAVE_V07_KEY = 'windisle_drift_save_v07';
export const SAVE_V06_KEY = 'windisle_drift_save_v06';
export const SAVE_V05_KEY = 'windisle_drift_save_v05';
export const SAVE_V04_KEY = 'windisle_drift_save_v04';
export const SAVE_V03_KEY = 'windisle_drift_save_v03';
export const SAVE_V02_KEY = 'windisle_drift_save_v02';

class MemoryStorage {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
}

export function installMemoryStorage(): MemoryStorage {
  const storage = new MemoryStorage();
  (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = storage;
  return storage;
}

const paintStub = {
  unlock: () => undefined,
  select: () => undefined,
} as unknown as PaintSystem;

export interface TestRig {
  save: SaveManager;
  events: EventBus;
  economy: EconomySystem;
  farm: FarmSystem;
  decor: DecorSystem;
}

export function createRig(): TestRig {
  const save = new SaveManager();
  const events = new EventBusClass();
  const economy = new EconomySystem(save, events, paintStub);
  const farm = new FarmSystem(save, events, economy);
  const decor = new DecorSystem(save, events);
  return { save, events, economy, farm, decor };
}
