import {
  BOTTLE_QUESTS,
  KEEPER_LETTER,
  RAIN_WEATHERS,
  SNOW_BUOY_ZONE,
  WEST_DECOR_ANCHOR_IDS,
  bottleQuestById,
  bottleQuestForLetter,
  isInsideSnowBuoyZone,
  type BottleQuestConfig,
  type BottleQuestReward,
  type BottleQuestStatus,
} from '../config/v09Config';
import { DECOR_ANCHORS } from '../config/v08Config';
import type { EventBus } from '../core/EventBus';
import type { TimeOfDay, WeatherType } from '../core/types';
import type { SaveManager } from '../utils/SaveManager';
import type { EconomySystem } from './EconomySystem';

export interface BottleQuestEnv {
  timeOfDay(): TimeOfDay;
  weather(): WeatherType;
  isCampfireActive(): boolean;
}

export interface BottleQuestSnapshot {
  config: BottleQuestConfig;
  status: BottleQuestStatus;
  completedDay: number | null;
  stamp: boolean;
}

/**
 * 5 封漂流瓶跨玩法寻宝链。纯事件驱动、支持任意顺序完成、天然幂等：
 * 已完成的瓶子不会重复发奖，老存档的 readBottles 会自动进入 active。
 */
export class BottleQuestSystem {
  private save: SaveManager;
  private events: EventBus;
  private economy: EconomySystem;
  private env: BottleQuestEnv;

  constructor(save: SaveManager, events: EventBus, economy: EconomySystem, env: BottleQuestEnv) {
    this.save = save;
    this.events = events;
    this.economy = economy;
    this.env = env;
    this.ensureStatus();
    // A rainy west lantern may already satisfy the second clue on load.
    this.tryComplete('bottle_02');
    events.on('fishing:caught', ({ isBottle, letterIndex, zone, x, z }) => {
      if (isBottle && letterIndex !== undefined) {
        this.activateBottle(letterIndex);
        return;
      }
      if (
        zone === 'ocean' &&
        x !== undefined &&
        z !== undefined &&
        isInsideSnowBuoyZone(x, z)
      ) {
        this.tryComplete('bottle_03');
      }
    });
    events.on('photo:captured', ({ landmarkId, timeOfDay }) => {
      if (landmarkId === 'station' && timeOfDay === 'GOLDEN') this.tryComplete('bottle_01');
    });
    events.on('decor:placed', ({ slotIndex, decorId }) => {
      if (decorId !== 'stone_lantern') return;
      const anchor = DECOR_ANCHORS[slotIndex];
      if (!anchor || !WEST_DECOR_ANCHOR_IDS.has(anchor.id)) return;
      this.tryComplete('bottle_02');
    });
    events.on('weather-changed', () => this.tryComplete('bottle_02'));
    events.on('buff:changed', ({ activeBuff }) => {
      if (!activeBuff || activeBuff.source !== 'campfire') return;
      const time = this.env.timeOfDay();
      if (time !== 'GOLDEN' && time !== 'NIGHT') return;
      if (!this.env.isCampfireActive()) return;
      this.tryComplete('bottle_04');
    });
    events.on('market:special_order_fulfilled', () => this.tryComplete('bottle_05'));
  }

  /** Fill missing bottle ids after an old / partially corrupted save. */
  private ensureStatus(): void {
    for (const quest of BOTTLE_QUESTS) {
      if (!this.save.data.bottleQuests.status[quest.bottleId]) {
        this.save.data.bottleQuests.status[quest.bottleId] = 'unread';
      }
    }
    for (const index of this.save.data.fishing.readBottles) {
      const quest = bottleQuestForLetter(index);
      if (quest && this.save.data.bottleQuests.status[quest.bottleId] === 'unread') {
        this.save.data.bottleQuests.status[quest.bottleId] = 'active';
      }
    }
  }

  getStatus(bottleId: string): BottleQuestStatus {
    return this.save.data.bottleQuests.status[bottleId] ?? 'unread';
  }

  isCompleted(bottleId: string): boolean {
    return this.getStatus(bottleId) === 'completed';
  }

  /** Called when the player finishes reading a bottle letter. */
  activateBottle(letterIndex: number): void {
    const quest = bottleQuestForLetter(letterIndex);
    if (!quest) return;
    if (this.getStatus(quest.bottleId) !== 'unread') return;
    this.save.data.bottleQuests.status[quest.bottleId] = 'active';
    this.save.touch();
    // Rainy west lantern may already be standing when the letter is opened.
    this.tryComplete('bottle_02');
  }

  activateBottleId(bottleId: string): void {
    const quest = bottleQuestById(bottleId);
    if (quest) this.activateBottle(quest.letterIndex);
  }

  private conditionMet(quest: BottleQuestConfig): boolean {
    if (quest.condition === 'rain_west_lantern') {
      return this.isRainyWestLanternStanding();
    }
    return false;
  }

  private isRainyWestLanternStanding(): boolean {
    if (!RAIN_WEATHERS.has(this.env.weather())) return false;
    for (let i = 0; i < this.save.data.decor.placedSlots.length; i++) {
      if (this.save.data.decor.placedSlots[i] !== 'stone_lantern') continue;
      const anchor = DECOR_ANCHORS[i];
      if (anchor && WEST_DECOR_ANCHOR_IDS.has(anchor.id)) return true;
    }
    return false;
  }

  tryComplete(bottleId: string): boolean {
    const quest = bottleQuestById(bottleId);
    if (!quest) return false;
    if (this.getStatus(bottleId) !== 'active') return false;
    if (quest.condition === 'rain_west_lantern' && !this.conditionMet(quest)) return false;

    const day = Math.max(1, this.save.data.farm.day);
    const reward: BottleQuestReward = { stampName: quest.stampName };
    if (quest.rewardGold) {
      reward.gold = quest.rewardGold;
      this.economy.earnCoins(quest.rewardGold);
    }
    if (quest.unlockDecorId) {
      reward.decorId = quest.unlockDecorId;
      if (!this.save.data.decor.unlockedIds.includes(quest.unlockDecorId)) {
        this.save.data.decor.unlockedIds.push(quest.unlockDecorId);
      }
      this.save.data.decor.ownedCounts[quest.unlockDecorId] =
        (this.save.data.decor.ownedCounts[quest.unlockDecorId] ?? 0) + 1;
    }
    if (quest.unlockFishId) {
      reward.fishId = quest.unlockFishId;
    }
    if (quest.unlockRecipeId) {
      reward.recipeId = quest.unlockRecipeId;
      if (!this.save.data.cooking.unlockedRecipes.includes(quest.unlockRecipeId)) {
        this.save.data.cooking.unlockedRecipes.push(quest.unlockRecipeId);
      }
    }

    this.save.data.bottleQuests.status[bottleId] = 'completed';
    if (!this.save.data.bottleQuests.stamps.includes(quest.stampName)) {
      this.save.data.bottleQuests.stamps.push(quest.stampName);
    }
    this.save.data.bottleQuests.completedDay[bottleId] = day;
    this.save.syncFinaleUnlock();
    this.save.touch();
    this.events.emit('bottle:quest_completed', {
      bottleId,
      stampName: quest.stampName,
      rewards: reward,
      day,
      totalStamps: this.save.data.bottleQuests.stamps.length,
    });
    this.events.emit('farm:chime', { kind: 'lotus' });
    return true;
  }

  get stamps(): string[] {
    return this.save.data.bottleQuests.stamps;
  }

  get completedCount(): number {
    return BOTTLE_QUESTS.filter((quest) => this.isCompleted(quest.bottleId)).length;
  }

  get keeperLetterUnlocked(): boolean {
    return this.completedCount >= BOTTLE_QUESTS.length;
  }

  get keeperLetter(): typeof KEEPER_LETTER {
    return KEEPER_LETTER;
  }

  get hiddenFishUnlocked(): boolean {
    const status = this.getStatus('bottle_03');
    return status === 'active' || status === 'completed';
  }

  get snowBuoyZone(): typeof SNOW_BUOY_ZONE {
    return SNOW_BUOY_ZONE;
  }

  snapshot(): BottleQuestSnapshot[] {
    return BOTTLE_QUESTS.map((config) => ({
      config,
      status: this.getStatus(config.bottleId),
      completedDay: this.save.data.bottleQuests.completedDay[config.bottleId] ?? null,
      stamp: this.isCompleted(config.bottleId),
    }));
  }
}
