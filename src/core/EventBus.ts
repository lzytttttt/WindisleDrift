import type * as THREE from 'three';
import type { QualityLevel, RegionId, TimeOfDay, VehicleMode, WeatherType } from './types';
import type { ArtisanSummaryLine, CropId, FarmItemId } from '../config/v07FarmConfig';
import type {
  CompanionPathId,
  CompanionStageId,
  HarvestQuality,
} from '../config/v14Config';
import type {
  DungeonBoonId,
  DungeonDiscoveryEvent,
  DungeonLoreId,
  DungeonRelicId,
  DungeonRuneId,
  DungeonRunSummary,
  DungeonSfxKind,
  DungeonTileType,
  DungeonUpgradeId,
} from '../config/v15Config';
import type { DecorId, FishId, FishingZone } from '../config/v08Config';
import type {
  ActiveBuff,
  BottleQuestReward,
  CookingStation,
  HomesteadSynergyState,
  NpcVisitPlan,
} from '../config/v09Config';
import type { NPCId } from '../npc/NPCTypes';

export interface GameEvents {
  'region-changed': { region: RegionId; name: string; poetic: string };
  'beacon-collected': { id: number; name: string; count: number; total: number };
  'beacons-complete': { total: number };
  'hint': { text: string; duration: number };
  'splash': { strength: number };
  'horn': { x: number; z: number };
  'photo-mode': { active: boolean };
  'hud-hidden': { hidden: boolean };
  'time-changed': { time: TimeOfDay };
  'mute-changed': { muted: boolean };
  'vehicle-mode': { mode: VehicleMode };
  'debug-toggle': { open: boolean };
  'beacon-near': { active: boolean; name: string };

  // ---- v0.2 -----------------------------------------------------------
  'vehicle:driftStart': { isSnow: boolean };
  'vehicle:driftEnd': { charged: boolean };
  'vehicle:miniTurbo': { intensity: number };
  'vehicle:impactShake': { strength: number };
  'npc:hornReact': { npcId: string; emote: string };
  'npc:dialogueStart': { npcId: string; npcName: string; npcPos: THREE.Vector3 };
  'npc:dialogueEnd': { npcId: string };
  'npc:catMeow': { npcId: string };
  'delivery:accepted': { questId: string; cargoType: 'flower_basket' | 'lantern' | 'mailbag' };
  'delivery:completed': { questId: string; unlockedPaintId: string };
  'shard:collected': { shardId: number; totalCollected: number };
  'challenge:started': { challengeId: string; totalRings: number };
  'challenge:ringPassed': { challengeId: string; ringIndex: number; totalRings: number };
  'challenge:finished': { challengeId: string; timeSec: number; isNewBest: boolean };
  'challenge:cancelled': { challengeId: string };
  'postcard:unlocked': { postcardId: string; title: string };
  'bell:rung': { position: THREE.Vector3 };
  'paint:changed': { paintId: string; name: string };
  'sonar:pulse': { targetX: number; targetZ: number; label: string };
  'journal:toggle': { open: boolean };

  // ---- v0.3 ------------------------------------------------------------
  'weather-changed': { weather: WeatherType; name: string };
  'vehicle:glider': { open: boolean };
  'vehicle:thermal': { active: boolean; name: string };
  'vehicle:landed': { mode: VehicleMode; water: boolean; strength: number };
  'tram:bell': { near: boolean };
  'tram:whistle': { x: number; z: number };
  'sky-chime:rung': { position: THREE.Vector3 };
  'quality-changed': { level: QualityLevel };
  'music-changed': { enabled: boolean };

  // ---- v0.4 ------------------------------------------------------------
  'worldmap:toggle': { open: boolean };
  'landmark:unlocked': { id: string; name: string };
  'campfire:toggle': { active: boolean };
  'autopilot:toggle': { active: boolean };

  // ---- v0.5 ------------------------------------------------------------
  'autopilot:route': { route: 'mainland' | 'island'; name: string };
  'campfire:timelapse': { active: boolean };
  'celebration:started': { seconds: number };

  // ---- v0.6 ------------------------------------------------------------
  'npc:met': { npcId: string; npcName: string };

  // ---- v0.7 farming ----------------------------------------------------
  'farm:mode': { active: boolean };
  'farm:plot': {
    index: number;
    action: 'till' | 'plant' | 'water' | 'harvest' | 'grow' | 'reset';
    cropId?: CropId;
  };
  'farm:day': { day: number; source: 'sleep' | 'natural' };
  'farm:coins': { coins: number; delta: number };
  'farm:watered': {
    count: number;
    source: 'rain' | 'sprinkler' | 'canal' | 'horn' | 'manual' | 'companion';
  };
  'farm:shop-open': { open: boolean };
  'farm:shop-purchased': { itemId: string; name: string };
  'farm:order-accepted': { orderId: string; npcId: NPCId };
  'farm:order-completed': {
    orderId: string;
    npcId: NPCId;
    itemId: FarmItemId;
    coins: number;
    hearts: number;
  };
  'farm:hearts': { npcId: NPCId; hearts: number };
  'farm:gift': { npcId: NPCId; message: string };
  'farm:sleep-fade': { active: boolean };
  'farm:daily-summary': { open: boolean };
  'farm:till': { x: number; y: number; z: number };
  'farm:water': { x: number; y: number; z: number };
  'farm:harvest': { x: number; y: number; z: number; cropId: CropId };
  'farm:ship': { itemId: FarmItemId; quantity: number };
  'farm:coin': { amount: number };
  'farm:chime': {
    kind: 'shop' | 'ship' | 'moon' | 'morning' | 'lotus' | 'spirit' | 'levelup' | 'chapter';
  };

  // ---- v1.4 terroir + Windbell Sprout + homestead chronicle ------------
  'farm:harvested': {
    index: number;
    cropId: CropId;
    quality: HarvestQuality;
    score: number;
    quantity: number;
    extraQuantity: number;
    bonusCoins: number;
    homesteadXp: number;
    companionXp: number;
    rotated: boolean;
    bonusSeed: boolean;
    companionSeed: boolean;
    golden: boolean;
    x: number;
    y: number;
    z: number;
  };
  'farm:artisan-settled': {
    lines: ArtisanSummaryLine[];
    totalQuantity: number;
    bonusQuantity: number;
  };
  'companion:xp': { xp: number; delta: number; level: number; source: string };
  'companion:levelup': {
    level: number;
    stage: CompanionStageId;
    title: string;
    unlockText: string;
  };
  'companion:evolved': {
    from: CompanionStageId;
    to: CompanionStageId;
    level: number;
    title: string;
  };
  'companion:care': {
    action: 'pet' | 'play' | 'feed';
    message: string;
    xp: number;
    mood: number;
    satiety: number;
    favorite: boolean;
    itemId?: FarmItemId;
    homesteadXp: number;
  };
  'companion:path-chosen': {
    path: CompanionPathId;
    previous: CompanionPathId | null;
    firstTime: boolean;
  };
  'homestead:xp': { xp: number; delta: number; level: number; source: string };
  'homestead:levelup': {
    level: number;
    title: string;
    coins: number;
    seeds: { cropId: CropId; count: number }[];
    text: string;
  };
  'homestead:chapter-completed': {
    chapterId: string;
    title: string;
    coins: number;
    xp: number;
    seeds: { cropId: CropId; count: number }[];
    text: string;
  };
  'homestead:badge-earned': { badgeId: string; name: string; description: string };

  // ---- v0.8 fishing + homestead decor / market day ---------------------
  'fishing:cast': { x: number; y: number; z: number };
  'fishing:bite': { waterZone: FishingZone; speciesId?: FishId; shadowTier?: string };
  'fishing:hooked': { waterZone: FishingZone };
  'fishing:caught': {
    fishId: FishId;
    lengthCm: number;
    isBottle: boolean;
    letterIndex?: number;
    zone?: FishingZone;
    x?: number;
    z?: number;
  };
  'fishing:escaped': void;
  'decor:placed': { slotIndex: number; decorId: DecorId | null };
  'decor:purchased': { decorId: DecorId; name: string };
  'market:dayStarted': { day: number };

  // ---- v0.9 interconnection -------------------------------------------
  'fishing:burst_warning': { speciesId: string; durationSec: number };
  'fishing:burst_start': { speciesId: string; force: number };
  'fishing:burst_end': { speciesId: string };
  'photo:captured': { landmarkId: string; timeOfDay: TimeOfDay; x: number; z: number };
  'cooking:crafted': { recipeId: string; station: CookingStation; firstTime: boolean };
  'buff:changed': { activeBuff: ActiveBuff | null };
  'market:special_order_fulfilled': { orderId: string; recipeId: string; rewardGold: number };
  'homestead:synergy_updated': HomesteadSynergyState;
  'homestead:visit_gift': { npcId: NPCId; giftItem: string; giftLabel: string };
  'npc:visit_scheduled': NpcVisitPlan | null;
  'bottle:quest_completed': {
    bottleId: string;
    stampName: string;
    rewards: BottleQuestReward;
    day: number;
    totalStamps: number;
  };
  // ---- v1.0 onboarding + finale ---------------------------------------
  'onboarding:progress': {
    stepsDone: string[];
    completed: boolean;
    skipped: boolean;
  };
  'onboarding:step': { id: string; label: string };
  'onboarding:completed': { rewardGold: number };
  'finale:started': { watchedCount: number };
  'finale:ended': { completed: boolean };
  // ---- v1.3 Windisle Town --------------------------------------------------
  'town:bell': { x: number; z: number };

  // ---- v1.5 Tidal Echoes / Slumbering Cloister ------------------------------
  'dungeon:run-started': { day: number; id: number; seed: number; lanternMax: number };
  'dungeon:step': {
    floorIndex: number;
    tileId: number;
    type: DungeonTileType;
    fresh: boolean;
    spent: number;
    lantern: number;
    message: string;
  };
  'dungeon:discovery': DungeonDiscoveryEvent;
  'dungeon:altar-opened': { tileId: number; options: DungeonBoonId[] };
  'dungeon:altar-skipped': { tileId: number };
  'dungeon:boon-chosen': {
    boonId: DungeonBoonId;
    name: string;
    tileId: number;
    effectSummary: string;
  };
  'dungeon:trial-started': {
    tileId: number;
    sequence: DungeonRuneId[];
    isFinal: boolean;
    intro: string;
    title: string;
  };
  'dungeon:trial-progress': {
    tileId: number;
    rune: DungeonRuneId;
    correct: boolean;
    progress: number;
    length: number;
    lantern: number;
    failures: number;
  };
  'dungeon:trial-solved': {
    tileId: number;
    isFinal: boolean;
    sequence: DungeonRuneId[];
    sandGained: number;
    message: string;
    title: string;
  };
  'dungeon:trial-skipped': { tileId: number };
  'dungeon:floor-changed': {
    floorIndex: number;
    name: string;
    lantern: number;
    lanternMax: number;
    restored: number;
  };
  'dungeon:run-ended': DungeonRunSummary;
  'dungeon:upgrade-bought': {
    upgradeId: DungeonUpgradeId;
    level: number;
    cost: number;
    sand: number;
    name: string;
    effectText: string;
  };
  'dungeon:relic-found': { relicId: DungeonRelicId; name: string };
  'dungeon:lore-found': { loreId: DungeonLoreId; title: string };
  'dungeon:sfx': { kind: DungeonSfxKind };
}

type Listener<T> = (payload: T) => void;

/** Tiny type-safe event bus decoupling physics, audio, particles and UI. */
export class EventBus {
  private listeners = new Map<keyof GameEvents, Set<Listener<never>>>();

  on<K extends keyof GameEvents>(event: K, listener: Listener<GameEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<never>);
    return () => {
      set?.delete(listener as Listener<never>);
    };
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      (listener as Listener<GameEvents[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
