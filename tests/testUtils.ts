import type { EventBus } from '../src/core/EventBus';
import { EventBus as EventBusClass } from '../src/core/EventBus';
import { EconomySystem } from '../src/gameplay/EconomySystem';
import { FarmSystem } from '../src/gameplay/FarmSystem';
import { DecorSystem } from '../src/gameplay/DecorSystem';
import { CompanionSystem } from '../src/gameplay/CompanionSystem';
import { HomesteadProgressSystem } from '../src/gameplay/HomesteadProgressSystem';
import type { PaintSystem } from '../src/gameplay/PaintSystem';
import { SaveManager } from '../src/utils/SaveManager';

export const SAVE_V12_KEY = 'windisle_drift_save_v12';
export const SAVE_V11_KEY = 'windisle_drift_save_v11';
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

export interface V14TestRig extends TestRig {
  companion: CompanionSystem;
  homesteadProgress: HomesteadProgressSystem;
}

/**
 * 与生产 Wiring 一致的最小 v1.4 测试装置：创建小穗与庄园成长系统，
 * 并把修正回调和手工坊回调接到农场 / 经济上。
 */
export function createV14Rig(): V14TestRig {
  const base = createRig();
  const companion = new CompanionSystem(base.save, base.events, base.economy);
  const homesteadProgress = new HomesteadProgressSystem(base.save, base.events, base.economy);
  base.farm.setModifiers({
    harvestXpBonus: () => companion.harvestXpBonus() + homesteadProgress.harvestXpBonus,
    restRecoveryBonus: () => homesteadProgress.restRecoveryBonus,
    companionExtraCropChance: () => companion.harvestBonusChance(),
    companionExtraCropCount: () => companion.harvestBonusExtra(),
    companionSeedRefund: () => companion.harvestBonusRefundsSeed(),
  });
  base.economy.setArtisanBonusProvider(() => ({
    chance: companion.artisanBonusChance(),
    extra: companion.artisanBonusExtra(),
  }));
  return { ...base, companion, homesteadProgress };
}
