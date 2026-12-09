import {
  DECOR_ANCHORS,
  type DecorId,
} from '../config/v08Config';
import {
  HOMESTEAD_SYNERGY,
  HOMESTEAD_THEMES,
  NPC_VISIT_LINES,
  VISIT_GIFT_POOL,
  WEST_DECOR_ANCHOR_IDS,
  type HomesteadSynergyState,
  type NpcVisitPlan,
} from '../config/v09Config';
import { NPC_RESIDENTS } from '../config/v06Config';
import type { WeatherType } from '../core/types';
import { createRng } from '../core/utils';
import type { EventBus } from '../core/EventBus';
import type { SaveManager } from '../utils/SaveManager';
import type { NPCId } from '../npc/NPCTypes';
import type { DecorSystem } from './DecorSystem';

const NPC_VISIT_ORDER: NPCId[] = NPC_RESIDENTS.map((resident) => resident.id);
const FARM_CENTER = { x: 31, z: 10 };

/**
 * Pure homestead synergy rules: decor pieces gently change the world, and a
 * themed corner invites one existing island resident over on the next morning.
 */
export class HomesteadSynergySystem {
  private save: SaveManager;
  private events: EventBus;
  private weather: WeatherType = 'CLEAR';
  private lastSignature = '';

  constructor(
    save: SaveManager,
    events: EventBus,
    _decor: DecorSystem,
    weatherProvider?: () => WeatherType,
  ) {
    this.save = save;
    this.events = events;
    if (weatherProvider) this.weather = weatherProvider();
    this.refresh();
  }

  get plan(): NpcVisitPlan | null {
    return this.save.data.homestead.plan;
  }

  setWeather(weather: WeatherType): void {
    this.weather = weather;
    this.refresh();
  }

  getWeather(): WeatherType {
    return this.weather;
  }

  hasPlaced(decorId: DecorId): boolean {
    for (const slot of this.save.data.decor.placedSlots) {
      if (slot === decorId) return true;
    }
    return false;
  }

  anchorFor(decorId: DecorId): { slotIndex: number; anchorId: string; x: number; z: number } | null {
    for (let i = 0; i < this.save.data.decor.placedSlots.length; i++) {
      if (this.save.data.decor.placedSlots[i] !== decorId) continue;
      const anchor = DECOR_ANCHORS[i];
      if (!anchor) continue;
      return { slotIndex: i, anchorId: anchor.id, x: anchor.x, z: anchor.z };
    }
    return null;
  }

  getState(): HomesteadSynergyState {
    const hasNightLantern = this.hasPlaced('stone_lantern');
    const westLantern = this.anchorFor('stone_lantern');
    const hasWestRainLantern =
      hasNightLantern &&
      this.weather === 'SUNSHOWER' &&
      westLantern !== null &&
      WEST_DECOR_ANCHOR_IDS.has(westLantern.anchorId);
    const canForecastWeather = this.hasPlaced('mini_windmill');
    const rareFishBonus = this.hasPlaced('jelly_pond') ? HOMESTEAD_SYNERGY.rareFishBonusJellyPond : 0;
    const marketTipMultiplier = this.hasPlaced('flower_arch')
      ? HOMESTEAD_SYNERGY.marketTipFlowerArch
      : 1;
    const autoWaterCount = this.hasPlaced('drift_windchime')
      ? HOMESTEAD_SYNERGY.windchimeAutoWater
      : 0;
    const activeThemes: string[] = [];
    for (const theme of HOMESTEAD_THEMES) {
      if (!this.hasPlaced(theme.anchorDecor)) continue;
      if (!theme.partners.some((partner) => this.hasPlaced(partner))) continue;
      activeThemes.push(theme.id);
    }
    return {
      hasNightLantern,
      hasWestRainLantern,
      canForecastWeather,
      rareFishBonus,
      marketTipMultiplier,
      autoWaterCount,
      activeThemes,
    };
  }

  /** Recompute and broadcast only when the rule output really changed. */
  refresh(): HomesteadSynergyState {
    const state = this.getState();
    const signature = JSON.stringify(state);
    if (signature !== this.lastSignature) {
      this.lastSignature = signature;
      this.events.emit('homestead:synergy_updated', state);
    }
    return state;
  }

  get canForecastWeather(): boolean {
    return this.hasPlaced('mini_windmill');
  }

  /** Pick a deterministic daily visitor when at least one theme is active. */
  createVisitPlan(day: number, rng: () => number = createRng(day * 7919 + 4409)): NpcVisitPlan | null {
    const state = this.getState();
    const theme = HOMESTEAD_THEMES.find((entry) => state.activeThemes.includes(entry.id));
    if (!theme) return null;
    const anchor =
      this.anchorFor(theme.anchorDecor) ??
      this.anchorFor('flower_arch') ??
      this.anchorFor('stone_lantern');
    if (!anchor) return null;
    const npcId =
      NPC_VISIT_ORDER[(Math.max(1, Math.floor(day)) - 1) % NPC_VISIT_ORDER.length];
    const dx = FARM_CENTER.x - anchor.x;
    const dz = FARM_CENTER.z - anchor.z;
    const length = Math.hypot(dx, dz) || 1;
    const targetX = anchor.x + (dx / length) * 1.45;
    const targetZ = anchor.z + (dz / length) * 1.45;
    const heading = Math.atan2(dx, dz);
    const gift = VISIT_GIFT_POOL[Math.floor(rng() * VISIT_GIFT_POOL.length)] ?? VISIT_GIFT_POOL[0];
    return {
      npcId,
      targetAnchorId: anchor.anchorId,
      targetX,
      targetZ,
      targetHeading: heading,
      themeId: theme.id,
      dialogueKey: `${theme.id}_${npcId}_day_${day}`,
      dialogue: `${NPC_VISIT_LINES[npcId]} ${theme.dialogue}`,
      giftItem: gift.item,
      giftLabel: gift.label,
      day: Math.max(1, Math.floor(day)),
    };
  }

  /** Called on every new day: schedule (or clear) tomorrow's visitor. */
  scheduleVisit(
    day: number,
    weather: WeatherType = this.weather,
    rng: () => number = createRng(day * 7919 + 4409),
  ): NpcVisitPlan | null {
    this.weather = weather;
    this.refresh();
    const plan = this.createVisitPlan(day, rng);
    this.save.data.homestead.plan = plan;
    this.save.data.homestead.lastVisitDay = plan ? plan.day : 0;
    this.save.data.homestead.visitedNpcId = null;
    this.save.data.homestead.visitGiftClaimed = false;
    this.save.touch();
    this.events.emit('npc:visit_scheduled', plan);
    return plan;
  }

  hasVisitToday(day: number): boolean {
    return this.plan !== null && this.plan.day === day;
  }

  /** Claim the one-per-day visit gift. Returns null when already claimed. */
  claimGift(day: number): NpcVisitPlan | null {
    const plan = this.plan;
    if (!plan || plan.day !== day) return null;
    if (this.save.data.homestead.visitGiftClaimed) return null;
    this.save.data.homestead.visitGiftClaimed = true;
    this.save.data.homestead.visitedNpcId = plan.npcId;
    this.save.data.homestead.lastVisitDay = day;
    this.save.touch();
    this.events.emit('homestead:visit_gift', {
      npcId: plan.npcId,
      giftItem: plan.giftItem,
      giftLabel: plan.giftLabel,
    });
    return plan;
  }

  get visitGiftClaimed(): boolean {
    return this.save.data.homestead.visitGiftClaimed;
  }

  get visitedNpcId(): NPCId | null {
    return this.save.data.homestead.visitedNpcId as NPCId | null;
  }
}
