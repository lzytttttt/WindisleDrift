import {
  DECOR_ANCHORS,
  DECOR_ITEMS,
  MARKET,
  type DecorId,
} from '../config/v08Config';
import type { EventBus } from '../core/EventBus';
import type { SaveManager } from '../utils/SaveManager';

export interface DecorActionResult {
  ok: boolean;
  message: string;
  slotIndex?: number;
}

/**
 * 8-anchor homestead decoration ledger + the every-5-days Starwind Market Day.
 * Pure save-data logic: Vitest can run this in Node without a renderer.
 */
export class DecorSystem {
  revision = 0;
  private save: SaveManager;
  private events: EventBus;
  private lastMarketDayAnnounced = 0;

  constructor(save: SaveManager, events: EventBus) {
    this.save = save;
    this.events = events;
    events.on('decor:purchased', () => {
      this.revision++;
    });
  }

  get decor() {
    return this.save.data.decor;
  }

  get slotCount(): number {
    return DECOR_ANCHORS.length;
  }

  get isMarketDay(): boolean {
    return this.save.data.farm.day % MARKET.interval === 0;
  }

  get orderMultiplier(): number {
    return this.isMarketDay ? MARKET.orderMultiplier : 1;
  }

  get shopDiscount(): number {
    return this.isMarketDay ? MARKET.shopDiscount : 1;
  }

  owns(decorId: DecorId): number {
    return this.decor.ownedCounts[decorId] ?? 0;
  }

  placedCount(decorId: DecorId): number {
    let count = 0;
    for (const slot of this.decor.placedSlots) {
      if (slot === decorId) count++;
    }
    return count;
  }

  available(decorId: DecorId): number {
    return Math.max(0, this.owns(decorId) - this.placedCount(decorId));
  }

  placedAt(slotIndex: number): DecorId | null {
    return this.decor.placedSlots[slotIndex] ?? null;
  }

  place(slotIndex: number, decorId: DecorId): DecorActionResult {
    if (slotIndex < 0 || slotIndex >= DECOR_ANCHORS.length) {
      return { ok: false, message: '这处庭院锚点不在地图里' };
    }
    const current = this.placedAt(slotIndex);
    if (current === decorId) {
      return { ok: false, message: `「${DECOR_ITEMS[decorId].name}」已经摆在这里了`, slotIndex };
    }
    if (this.available(decorId) <= 0) {
      return { ok: false, message: `还没有可用的「${DECOR_ITEMS[decorId].name}」· 先去小葵商店买一件` };
    }
    this.decor.placedSlots[slotIndex] = decorId;
    this.revision++;
    this.save.touch();
    this.events.emit('decor:placed', { slotIndex, decorId });
    this.events.emit('farm:chime', { kind: 'shop' });
    return {
      ok: true,
      message: `把「${DECOR_ITEMS[decorId].name}」摆在了${DECOR_ANCHORS[slotIndex].label}`,
      slotIndex,
    };
  }

  remove(slotIndex: number): DecorActionResult {
    if (slotIndex < 0 || slotIndex >= DECOR_ANCHORS.length) {
      return { ok: false, message: '这处庭院锚点不在地图里' };
    }
    const current = this.placedAt(slotIndex);
    if (!current) return { ok: false, message: '这里还空着，可以先挑一件摆件', slotIndex };
    this.decor.placedSlots[slotIndex] = null;
    this.revision++;
    this.save.touch();
    this.events.emit('decor:placed', { slotIndex, decorId: null });
    return {
      ok: true,
      message: `收回「${DECOR_ITEMS[current].name}」，放回了农庄木箱`,
      slotIndex,
    };
  }

  /** Called once per frame; announces the market dawn exactly once per day. */
  update(): void {
    const day = this.save.data.farm.day;
    if (!this.isMarketDay || this.lastMarketDayAnnounced === day) return;
    this.lastMarketDayAnnounced = day;
    this.events.emit('market:dayStarted', { day });
  }

  /** Debug / acceptance helper: jump straight to a market dawn announcement. */
  announceMarketDay(day = this.save.data.farm.day): void {
    this.lastMarketDayAnnounced = day;
    this.events.emit('market:dayStarted', { day });
  }
}
