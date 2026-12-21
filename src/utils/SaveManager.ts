import type { QualityLevel } from '../core/types';
import { DEFAULT_UNLOCKED_LANDMARKS } from '../config/v04Config';
import { NPC_RESIDENTS } from '../config/v06Config';
import {
  ARTISAN,
  CROP_IDS,
  CROPS,
  FARM_PLOTS,
  INITIAL_PLOT_INDICES,
  isArtisanId,
  isCropId,
  isFarmItemId,
  type ArtisanId,
  type CropId,
  type DailyOrder,
  type FarmPlotState,
  type FarmSaveData,
  type FarmUpgrades,
} from '../config/v07FarmConfig';
import {
  BOTTLE_QUESTS,
  RECIPE_IDS,
  bottleQuestForLetter,
  recipeById,
  type BottleQuestStatus,
  type NpcVisitPlan,
} from '../config/v09Config';
import {
  BASE_DECOR_IDS,
  DECOR_ANCHORS,
  FISH_IDS,
  defaultDecorData,
  defaultFishingData,
  isDecorId,
  isFishId,
  type DecorId,
  type DecorSaveData,
  type FishId,
  type FishingSaveData,
} from '../config/v08Config';
import type { NPCId } from '../npc/NPCTypes';
import {
  FINALE_UNLOCK_STAMPS,
  ONBOARDING_STEP_IDS,
  SAVE_VERSION_V10,
  isOnboardingStepId,
  type OnboardingStepId,
} from '../config/v10Config';
import {
  HOMESTEAD_BADGES,
  HOMESTEAD_CHAPTERS,
  SAVE_VERSION_V11,
  SOIL_RULES,
  clampVitality,
  companionLevelForXp,
  defaultCompanionData,
  defaultHomesteadProgressData,
  defaultHomesteadStats,
  homesteadLevelForXp,
  isCompanionPathId,
  type CompanionSaveData,
  type HomesteadProgressSaveData,
  type HomesteadStats,
} from '../config/v14Config';
import {
  SAVE_KEY_V12,
  SAVE_VERSION_V12,
  defaultDungeonData,
  hasDungeonProgress,
  sanitizeDungeonData,
  type DungeonSaveData,
} from '../config/v15Config';

/**
 * v1.5 local persistence (schema v12). v0.2 ~ v1.4 keys are migrated
 * automatically and kept in place so an older build can still be opened
 * without losing the journey.
 */
export interface SaveDataV06 {
  version: 6;
  activatedBeacons: string[];
  collectedShards: number[];
  completedDeliveries: string[];
  activeDeliveryId: string | null;
  bellRungForQuest2: boolean;
  unlockedPaints: string[];
  currentPaintId: string;
  challengeBestTimes: Record<string, number>;
  unlockedPostcards: string[];
  sonarHornUnlocked: boolean;

  // v0.3 settings
  quality: QualityLevel;
  musicEnabled: boolean;
  musicVolume: number;
  sfxVolume: number;
  weatherAuto: boolean;

  // v0.4 world map
  visitedLandmarks: string[];

  // v0.5 onboarding + 100 % ceremony
  seenHints: string[];
  hundredPercentCelebrated: boolean;

  // v0.6 painterly art
  paperGrain: number;
  metNpcs: string[];
}

export interface SaveDataV07 extends Omit<SaveDataV06, 'version'> {
  version: 7;
  farm: FarmSaveData;
}

export interface SaveDataV08 extends Omit<SaveDataV07, 'version'> {
  version: 8;
  fishing: FishingSaveData;
  decor: DecorSaveData;
}

export interface SaveV9Fishing extends FishingSaveData {
  castCount: number;
}

export interface SaveV9Decor extends DecorSaveData {
  unlockedIds: DecorId[];
}

export interface CookingSaveData {
  dishes: Record<string, number>;
  unlockedRecipes: string[];
}

export interface BuffSaveData {
  activeRecipeId: string | null;
  expiresOnDay: number;
}

export interface HomesteadSaveData {
  lastVisitDay: number;
  visitedNpcId: string | null;
  visitGiftClaimed: boolean;
  plan: NpcVisitPlan | null;
}

export interface BottleQuestSaveData {
  status: Record<string, BottleQuestStatus>;
  stamps: string[];
  completedDay: Record<string, number>;
}

export interface MarketOrderSaveData {
  id: string;
  recipeId: string;
  basePrice: number;
  marketMultiplier: number;
  fulfilled: boolean;
}

export interface MarketSaveData {
  day: number;
  orders: MarketOrderSaveData[];
}

export interface SaveDataV09
  extends Omit<SaveDataV08, 'version' | 'fishing' | 'decor'> {
  version: 9;
  fishing: SaveV9Fishing;
  decor: SaveV9Decor;
  cooking: CookingSaveData;
  buff: BuffSaveData;
  homestead: HomesteadSaveData;
  bottleQuests: BottleQuestSaveData;
  market: MarketSaveData;
}

export interface OnboardingSaveData {
  completed: boolean;
  skipped: boolean;
  stepsDone: OnboardingStepId[];
  rewardClaimed: boolean;
}

export interface FinaleSaveData {
  unlocked: boolean;
  watchedCount: number;
}

export interface SaveDataV10 extends Omit<SaveDataV09, 'version'> {
  version: 10;
  onboarding: OnboardingSaveData;
  finale: FinaleSaveData;
}

/**
 * v1.4「风土灵芽 · 庄园物语」存档：schema 11。
 * 只新增 companion / homesteadProgress 两块；其余 v10 字段原样保留。
 */
export interface SaveDataV11 extends Omit<SaveDataV10, 'version'> {
  version: 11;
  companion: CompanionSaveData;
  homesteadProgress: HomesteadProgressSaveData;
}

/**
 * v1.5「潮汐回声 · 沉眠回廊」存档：schema 12。
 * 只新增 dungeon 一块；v11 的 companion / homesteadProgress 等字段原样保留。
 */
export interface SaveDataV12 extends Omit<SaveDataV11, 'version'> {
  version: 12;
  dungeon: DungeonSaveData;
}

export interface SaveImportResult {
  ok: boolean;
  message: string;
  data?: SaveDataV12;
}

interface LegacySave {
  version?: number;
  activatedBeacons?: unknown;
  collectedShards?: unknown;
  completedDeliveries?: unknown;
  activeDeliveryId?: unknown;
  bellRungForQuest2?: unknown;
  unlockedPaints?: unknown;
  currentPaintId?: unknown;
  challengeBestTimes?: unknown;
  unlockedPostcards?: unknown;
  sonarHornUnlocked?: unknown;
  visitedLandmarks?: unknown;
  seenHints?: unknown;
  hundredPercentCelebrated?: unknown;
  quality?: QualityLevel;
  musicEnabled?: boolean;
  musicVolume?: number;
  sfxVolume?: number;
  weatherAuto?: boolean;
  paperGrain?: number;
  metNpcs?: unknown;
  farm?: unknown;
  fishing?: unknown;
  decor?: unknown;
  cooking?: unknown;
  buff?: unknown;
  homestead?: unknown;
  bottleQuests?: unknown;
  market?: unknown;
  onboarding?: unknown;
  finale?: unknown;
  companion?: unknown;
  homesteadProgress?: unknown;
  dungeon?: unknown;
}

const STORAGE_KEY = SAVE_KEY_V12;
const LEGACY_V11_KEY = 'windisle_drift_save_v11';
const LEGACY_V10_KEY = 'windisle_drift_save_v10';
const LEGACY_V09_KEY = 'windisle_drift_save_v09';
const LEGACY_V08_KEY = 'windisle_drift_save_v08';
const LEGACY_V07_KEY = 'windisle_drift_save_v07';
const LEGACY_V06_KEY = 'windisle_drift_save_v06';
const LEGACY_V05_KEY = 'windisle_drift_save_v05';
const LEGACY_V04_KEY = 'windisle_drift_save_v04';
const LEGACY_V03_KEY = 'windisle_drift_save_v03';
const LEGACY_V02_KEY = 'windisle_drift_save_v02';
const KNOWN_NPC_IDS: ReadonlySet<string> = new Set(NPC_RESIDENTS.map((resident) => resident.id));
/** v1.3: derive resident ids from the single catalogue so town newcomers migrate in. */
const KNOWN_NPC_ID_LIST: NPCId[] = NPC_RESIDENTS.map((resident) => resident.id);
const KNOWN_WEATHERS = new Set(['CLEAR', 'SUNSHOWER', 'MISTY', 'AURORA']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unique<T>(list: T[]): T[] {
  return [...new Set(list)];
}

function clamp01(value: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : fallback;
}

/**
 * v1.0 first-boot quality auto-detection. Headless Node always falls back to
 * medium so SaveManager construction stays deterministic in Vitest.
 */
function defaultQuality(): QualityLevel {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'medium';
  const coarse =
    (window.matchMedia?.('(pointer: coarse)').matches ?? false) ||
    (navigator.maxTouchPoints ?? 0) > 1;
  const cores = navigator.hardwareConcurrency ?? 4;
  if (coarse || cores <= 4) return 'low';
  if (cores >= 8) return 'high';
  return 'medium';
}

function emptyNumberMap(): Record<string, number> {
  return {};
}

function defaultUpgrades(): FarmUpgrades {
  return {
    expanded24: false,
    sprinklerCount: 0,
    scarecrow: false,
    artisanTable: false,
  };
}

function defaultPlot(index: number): FarmPlotState {
  const layout = FARM_PLOTS[index];
  return {
    index,
    unlocked: layout ? layout.initial : index < INITIAL_PLOT_INDICES.length,
    tilled: false,
    watered: false,
    cropId: null,
    growthDays: 0,
    mature: false,
    golden: false,
    vitality: SOIL_RULES.defaultVitality,
    lastCropId: null,
    careDays: 0,
  };
}

export function defaultFarmData(): FarmSaveData {
  return {
    day: 1,
    tomorrowWeather: 'CLEAR',
    coins: 150,
    plots: FARM_PLOTS.map((plot) => ({
      ...defaultPlot(plot.index),
      unlocked: plot.initial,
    })),
    seeds: { turnip: 4 },
    crops: emptyNumberMap(),
    artisan: emptyNumberMap(),
    shippingBin: emptyNumberMap(),
    artisanQueue: [],
    upgrades: defaultUpgrades(),
    npcHearts: Object.fromEntries(KNOWN_NPC_ID_LIST.map((id) => [id, 0])),
    dailyOrders: [],
    discoveredCrops: [],
    npcGiftsClaimed: [],
  };
}

export function defaultFishingV9Data(): SaveV9Fishing {
  return { ...defaultFishingData(), castCount: 0 };
}

export function defaultDecorV9Data(): SaveV9Decor {
  return { ...defaultDecorData(), unlockedIds: [...BASE_DECOR_IDS] };
}

export function defaultCookingData(): CookingSaveData {
  return { dishes: {}, unlockedRecipes: [] };
}

export function defaultBuffData(): BuffSaveData {
  return { activeRecipeId: null, expiresOnDay: 0 };
}

export function defaultHomesteadData(): HomesteadSaveData {
  return { lastVisitDay: 0, visitedNpcId: null, visitGiftClaimed: false, plan: null };
}

export function defaultBottleQuestData(): BottleQuestSaveData {
  const status: Record<string, BottleQuestStatus> = {};
  for (const quest of BOTTLE_QUESTS) status[quest.bottleId] = 'unread';
  return { status, stamps: [], completedDay: {} };
}

export function defaultMarketData(): MarketSaveData {
  return { day: 0, orders: [] };
}

export function defaultOnboardingData(
  completed = false,
  rewardClaimed = false,
): OnboardingSaveData {
  return {
    completed,
    skipped: false,
    stepsDone: [],
    rewardClaimed,
  };
}

export function defaultFinaleData(): FinaleSaveData {
  return { unlocked: false, watchedCount: 0 };
}

export function defaultSaveData(): SaveDataV12 {
  return {
    version: SAVE_VERSION_V12,
    activatedBeacons: [],
    collectedShards: [],
    completedDeliveries: [],
    activeDeliveryId: null,
    bellRungForQuest2: false,
    unlockedPaints: ['classic'],
    currentPaintId: 'classic',
    challengeBestTimes: {},
    unlockedPostcards: [],
    sonarHornUnlocked: false,
    quality: defaultQuality(),
    musicEnabled: true,
    musicVolume: 0.55,
    sfxVolume: 0.72,
    weatherAuto: true,
    visitedLandmarks: [...DEFAULT_UNLOCKED_LANDMARKS],
    seenHints: [],
    hundredPercentCelebrated: false,
    paperGrain: 0.06,
    metNpcs: [],
    farm: defaultFarmData(),
    fishing: defaultFishingV9Data(),
    decor: defaultDecorV9Data(),
    cooking: defaultCookingData(),
    buff: defaultBuffData(),
    homestead: defaultHomesteadData(),
    bottleQuests: defaultBottleQuestData(),
    market: defaultMarketData(),
    onboarding: defaultOnboardingData(),
    finale: defaultFinaleData(),
    companion: defaultCompanionData(1),
    homesteadProgress: defaultHomesteadProgressData(),
    dungeon: defaultDungeonData(),
  };
}

function sanitizeNumberMap(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
      out[key] = Math.floor(count);
    }
  }
  return out;
}

function sanitizeFarm(raw: unknown): FarmSaveData {
  const base = defaultFarmData();
  if (!isRecord(raw)) return base;

  const upgradesRaw = isRecord(raw.upgrades) ? raw.upgrades : {};
  const upgrades: FarmUpgrades = {
    expanded24: upgradesRaw.expanded24 === true,
    sprinklerCount: Math.min(2, Math.max(0, Number(upgradesRaw.sprinklerCount) || 0)),
    scarecrow: upgradesRaw.scarecrow === true,
    artisanTable: upgradesRaw.artisanTable === true,
  };

  const plotsRaw = Array.isArray(raw.plots) ? raw.plots : [];
  const plots: FarmPlotState[] = FARM_PLOTS.map((layout, index) => {
    const incoming = plotsRaw[index];
    const p = isRecord(incoming) ? incoming : {};
    const cropId =
      typeof p.cropId === 'string' && isCropId(p.cropId) ? (p.cropId as CropId) : null;
    const growthDays =
      typeof p.growthDays === 'number' && Number.isFinite(p.growthDays)
        ? Math.max(0, Math.floor(p.growthDays))
        : 0;
    const vitality = clampVitality(
      typeof p.vitality === 'number' && Number.isFinite(p.vitality)
        ? p.vitality
        : SOIL_RULES.defaultVitality,
    );
    const lastCropId =
      typeof p.lastCropId === 'string' && isCropId(p.lastCropId) ? (p.lastCropId as CropId) : null;
    const careDays =
      typeof p.careDays === 'number' && Number.isFinite(p.careDays)
        ? Math.min(99, Math.max(0, Math.floor(p.careDays)))
        : 0;
    return {
      index,
      unlocked: upgrades.expanded24 || layout.initial || p.unlocked === true,
      tilled: cropId !== null || p.tilled === true,
      watered: p.watered === true,
      cropId,
      growthDays,
      mature: cropId !== null && (p.mature === true || growthDays >= CROPS[cropId].matureDays),
      golden: p.golden === true,
      vitality,
      lastCropId,
      careDays,
    };
  });
  if (upgrades.expanded24) {
    for (const plot of plots) plot.unlocked = true;
  }

  const seedsRaw = sanitizeNumberMap(raw.seeds);
  const seeds: Record<string, number> = {};
  for (const cropId of CROP_IDS) {
    if (seedsRaw[cropId] !== undefined) seeds[cropId] = seedsRaw[cropId];
  }

  const cropsRaw = sanitizeNumberMap(raw.crops);
  const crops: Record<string, number> = {};
  for (const cropId of CROP_IDS) {
    if (cropsRaw[cropId] !== undefined) crops[cropId] = cropsRaw[cropId];
  }

  const artisanRaw = sanitizeNumberMap(raw.artisan);
  const artisan: Record<string, number> = {};
  for (const id of Object.keys(ARTISAN) as ArtisanId[]) {
    if (artisanRaw[id] !== undefined) artisan[id] = artisanRaw[id];
  }

  const shippingRaw = sanitizeNumberMap(raw.shippingBin);
  const shippingBin: Record<string, number> = {};
  for (const [id, count] of Object.entries(shippingRaw)) {
    if (isFarmItemId(id)) shippingBin[id] = count;
  }

  const queue = Array.isArray(raw.artisanQueue)
    ? raw.artisanQueue
        .filter(
          (item): item is { inputId: string; outputId: string } =>
            isRecord(item) &&
            typeof item.inputId === 'string' &&
            typeof item.outputId === 'string' &&
            isCropId(item.inputId) &&
            isArtisanId(item.outputId) &&
            ARTISAN[item.outputId as ArtisanId].input === item.inputId,
        )
        .slice(0, 6)
        .map((item) => ({ ...item }))
    : [];

  const heartsRaw = isRecord(raw.npcHearts) ? raw.npcHearts : {};
  const npcHearts: Record<string, number> = {};
  for (const id of KNOWN_NPC_ID_LIST) {
    const value = Number(heartsRaw[id]);
    npcHearts[id] = Number.isFinite(value) ? Math.min(5, Math.max(0, Math.floor(value))) : 0;
  }

  const orders = Array.isArray(raw.dailyOrders)
    ? raw.dailyOrders
        .filter((order): order is DailyOrder => {
          if (!isRecord(order)) return false;
          return (
            typeof order.id === 'string' &&
            typeof order.npcId === 'string' &&
            KNOWN_NPC_IDS.has(order.npcId) &&
            typeof order.itemId === 'string' &&
            isFarmItemId(order.itemId) &&
            typeof order.quantity === 'number' &&
            typeof order.rewardCoins === 'number'
          );
        })
        .slice(0, 4)
        .map((order) => ({
          id: order.id,
          npcId: order.npcId,
          itemId: order.itemId,
          quantity: Math.max(1, Math.min(3, Math.floor(order.quantity))),
          rewardCoins: Math.max(1, Math.floor(order.rewardCoins)),
          accepted: order.accepted === true,
          completed: order.completed === true,
        }))
    : [];

  const discoveredCrops = Array.isArray(raw.discoveredCrops)
    ? unique(raw.discoveredCrops.filter((id): id is CropId => typeof id === 'string' && isCropId(id)))
    : [];

  const gifts = Array.isArray(raw.npcGiftsClaimed)
    ? unique(
        raw.npcGiftsClaimed.filter(
          (id): id is NPCId => typeof id === 'string' && KNOWN_NPC_IDS.has(id),
        ),
      )
    : [];

  return {
    day:
      typeof raw.day === 'number' && Number.isFinite(raw.day)
        ? Math.max(1, Math.floor(raw.day))
        : 1,
    tomorrowWeather:
      typeof raw.tomorrowWeather === 'string' && KNOWN_WEATHERS.has(raw.tomorrowWeather)
        ? (raw.tomorrowWeather as FarmSaveData['tomorrowWeather'])
        : 'CLEAR',
    coins:
      typeof raw.coins === 'number' && Number.isFinite(raw.coins)
        ? Math.max(0, Math.floor(raw.coins))
        : 150,
    plots,
    seeds,
    crops,
    artisan,
    shippingBin,
    artisanQueue: queue,
    upgrades,
    npcHearts,
    dailyOrders: orders,
    discoveredCrops,
    npcGiftsClaimed: gifts,
  };
}

function sanitizeFishing(raw: unknown): SaveV9Fishing {
  const base = defaultFishingV9Data();
  if (!isRecord(raw)) return base;
  const caught = Array.isArray(raw.caughtSpecies)
    ? unique(
        raw.caughtSpecies.filter(
          (id): id is FishId => typeof id === 'string' && isFishId(id),
        ),
      )
    : [];
  const readBottles = Array.isArray(raw.readBottles)
    ? unique(
        raw.readBottles.filter(
          (index): index is number =>
            Number.isInteger(index) && index >= 0 && index < 5,
        ),
      ).sort((a, b) => a - b)
    : [];
  const inventoryRaw = sanitizeNumberMap(raw.fishInventory);
  const fishInventory: Record<string, number> = {};
  for (const id of FISH_IDS) {
    if (inventoryRaw[id] !== undefined) fishInventory[id] = inventoryRaw[id];
  }
  const totalCaught =
    typeof raw.totalCaught === 'number' && Number.isFinite(raw.totalCaught)
      ? Math.max(caught.length, Math.floor(raw.totalCaught))
      : caught.length;
  const castCount =
    typeof raw.castCount === 'number' && Number.isFinite(raw.castCount)
      ? Math.max(0, Math.floor(raw.castCount))
      : totalCaught;
  return {
    caughtSpecies: caught,
    totalCaught,
    castCount,
    readBottles,
    fishInventory,
  };
}

function sanitizeDecor(raw: unknown): SaveV9Decor {
  const base = defaultDecorV9Data();
  if (!isRecord(raw)) return base;
  const ownedRaw = sanitizeNumberMap(raw.ownedCounts);
  const ownedCounts: Record<string, number> = {};
  for (const id of Object.keys(ownedRaw)) {
    if (isDecorId(id)) ownedCounts[id] = ownedRaw[id];
  }
  const slotsRaw = Array.isArray(raw.placedSlots) ? raw.placedSlots : [];
  const placedSlots: (DecorId | null)[] = DECOR_ANCHORS.map((_, index) => {
    const value = slotsRaw[index];
    return typeof value === 'string' && isDecorId(value) ? value : null;
  });
  const unlockedRaw = Array.isArray(raw.unlockedIds)
    ? raw.unlockedIds.filter((id): id is DecorId => typeof id === 'string' && isDecorId(id))
    : [];
  const unlockedIds = new Set<DecorId>([...BASE_DECOR_IDS, ...unlockedRaw]);
  // Repair: any owned / placed quest decor is implicitly unlocked.
  for (const id of Object.keys(ownedCounts)) if (isDecorId(id)) unlockedIds.add(id);
  for (const id of placedSlots) if (id) unlockedIds.add(id);
  return { ownedCounts, placedSlots, unlockedIds: [...unlockedIds] };
}

function sanitizeCooking(raw: unknown): CookingSaveData {
  const base = defaultCookingData();
  if (!isRecord(raw)) return base;
  const dishesRaw = sanitizeNumberMap(raw.dishes);
  const dishes: Record<string, number> = {};
  const unlocked = new Set<string>();
  for (const recipeId of RECIPE_IDS) {
    if (dishesRaw[recipeId] !== undefined) {
      dishes[recipeId] = dishesRaw[recipeId];
      unlocked.add(recipeId);
    }
  }
  if (Array.isArray(raw.unlockedRecipes)) {
    for (const id of raw.unlockedRecipes) {
      if (typeof id === 'string' && recipeById(id)) unlocked.add(id);
    }
  }
  return { dishes, unlockedRecipes: [...unlocked] };
}

function sanitizeBuff(raw: unknown): BuffSaveData {
  const base = defaultBuffData();
  if (!isRecord(raw)) return base;
  const recipeId =
    typeof raw.activeRecipeId === 'string' && recipeById(raw.activeRecipeId)
      ? raw.activeRecipeId
      : null;
  const expires =
    typeof raw.expiresOnDay === 'number' && Number.isFinite(raw.expiresOnDay)
      ? Math.max(0, Math.floor(raw.expiresOnDay))
      : 0;
  if (!recipeId) return base;
  return { activeRecipeId: recipeId, expiresOnDay: expires };
}

function sanitizeHomestead(raw: unknown): HomesteadSaveData {
  const base = defaultHomesteadData();
  if (!isRecord(raw)) return base;
  const lastVisitDay =
    typeof raw.lastVisitDay === 'number' && Number.isFinite(raw.lastVisitDay)
      ? Math.max(0, Math.floor(raw.lastVisitDay))
      : 0;
  const visitedNpcId =
    typeof raw.visitedNpcId === 'string' && KNOWN_NPC_IDS.has(raw.visitedNpcId)
      ? raw.visitedNpcId
      : null;
  const visitGiftClaimed = raw.visitGiftClaimed === true;
  let plan: NpcVisitPlan | null = null;
  if (isRecord(raw.plan)) {
    const p = raw.plan;
    if (
      typeof p.npcId === 'string' &&
      KNOWN_NPC_IDS.has(p.npcId) &&
      typeof p.targetAnchorId === 'string' &&
      typeof p.themeId === 'string' &&
      typeof p.dialogueKey === 'string' &&
      typeof p.dialogue === 'string' &&
      typeof p.giftItem === 'string' &&
      typeof p.giftLabel === 'string' &&
      typeof p.day === 'number' &&
      Number.isFinite(p.day) &&
      typeof p.targetX === 'number' &&
      Number.isFinite(p.targetX) &&
      typeof p.targetZ === 'number' &&
      Number.isFinite(p.targetZ) &&
      typeof p.targetHeading === 'number' &&
      Number.isFinite(p.targetHeading)
    ) {
      plan = {
        npcId: p.npcId as NPCId,
        targetAnchorId: p.targetAnchorId,
        targetX: p.targetX,
        targetZ: p.targetZ,
        targetHeading: p.targetHeading,
        themeId: p.themeId,
        dialogueKey: p.dialogueKey,
        dialogue: p.dialogue,
        giftItem: p.giftItem,
        giftLabel: p.giftLabel,
        day: Math.max(1, Math.floor(p.day)),
      };
    }
  }
  return { lastVisitDay, visitedNpcId, visitGiftClaimed, plan };
}

function sanitizeBottleQuests(raw: unknown, fishing: SaveV9Fishing): BottleQuestSaveData {
  const base = defaultBottleQuestData();
  if (!isRecord(raw)) {
    // v0.8 read bottles become active clues, not completed stamps.
    for (const index of fishing.readBottles) {
      const quest = bottleQuestForLetter(index);
      if (quest) base.status[quest.bottleId] = 'active';
    }
    return base;
  }
  const status: Record<string, BottleQuestStatus> = {};
  const rawStatus = isRecord(raw.status) ? raw.status : {};
  for (const quest of BOTTLE_QUESTS) {
    const value = rawStatus[quest.bottleId];
    status[quest.bottleId] =
      value === 'active' || value === 'completed' ? value : 'unread';
  }
  // v0.8 readBottles always activate the matching clue.
  for (const index of fishing.readBottles) {
    const quest = bottleQuestForLetter(index);
    if (quest && status[quest.bottleId] === 'unread') status[quest.bottleId] = 'active';
  }
  const stamps: string[] = [];
  const validStamps = new Set(BOTTLE_QUESTS.map((quest) => quest.stampName));
  const completedDay: Record<string, number> = {};
  const rawDays = isRecord(raw.completedDay) ? raw.completedDay : {};
  for (const quest of BOTTLE_QUESTS) {
    if (status[quest.bottleId] !== 'completed') continue;
    stamps.push(quest.stampName);
    const day = Number(rawDays[quest.bottleId]);
    completedDay[quest.bottleId] = Number.isFinite(day) && day > 0 ? Math.floor(day) : 1;
  }
  // Preserve legacy stamp names that still map to a configured bottle.
  if (Array.isArray(raw.stamps)) {
    for (const name of raw.stamps) {
      if (typeof name === 'string' && validStamps.has(name) && !stamps.includes(name)) {
        stamps.push(name);
      }
    }
  }
  return { status, stamps: unique(stamps), completedDay };
}

function sanitizeMarket(raw: unknown): MarketSaveData {
  const base = defaultMarketData();
  if (!isRecord(raw)) return base;
  const day =
    typeof raw.day === 'number' && Number.isFinite(raw.day)
      ? Math.max(0, Math.floor(raw.day))
      : 0;
  const orders = Array.isArray(raw.orders)
    ? raw.orders
        .filter((order): order is Record<string, unknown> => {
          if (!isRecord(order)) return false;
          return (
            typeof order.id === 'string' &&
            typeof order.recipeId === 'string' &&
            recipeById(order.recipeId) !== null &&
            typeof order.basePrice === 'number' &&
            typeof order.marketMultiplier === 'number'
          );
        })
        .slice(0, 2)
        .map((order) => ({
          id: order.id as string,
          recipeId: order.recipeId as string,
          basePrice: Math.max(0, Math.floor(order.basePrice as number)),
          marketMultiplier: Math.max(1, Number(order.marketMultiplier)),
          fulfilled: order.fulfilled === true,
        }))
    : [];
  return { day, orders };
}

function sanitizeOnboarding(
  raw: unknown,
  isReturningPlayer: boolean,
  hasStoredBlock: boolean,
  legacy: boolean,
): OnboardingSaveData {
  if (legacy) {
    // Old v02~v09 saves never force a returning traveller through the new tour.
    return defaultOnboardingData(isReturningPlayer, isReturningPlayer);
  }
  if (!hasStoredBlock || !isRecord(raw)) return defaultOnboardingData();
  const stepsDone: OnboardingStepId[] = [];
  if (Array.isArray(raw.stepsDone)) {
    for (const value of raw.stepsDone) {
      if (typeof value === 'string' && isOnboardingStepId(value) && !stepsDone.includes(value)) {
        stepsDone.push(value);
      }
    }
  }
  const completed =
    raw.completed === true || ONBOARDING_STEP_IDS.every((id) => stepsDone.includes(id));
  return {
    completed,
    skipped: raw.skipped === true,
    stepsDone,
    rewardClaimed: raw.rewardClaimed === true,
  };
}

function sanitizeFinale(raw: unknown, stamps: string[]): FinaleSaveData {
  const base = defaultFinaleData();
  if (isRecord(raw)) {
    base.watchedCount =
      typeof raw.watchedCount === 'number' && Number.isFinite(raw.watchedCount)
        ? Math.max(0, Math.floor(raw.watchedCount))
        : 0;
    base.unlocked = raw.unlocked === true;
  }
  if (stamps.length >= FINALE_UNLOCK_STAMPS) base.unlocked = true;
  return base;
}

function finiteInt(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.floor(value)))
    : fallback;
}

function computeLegacyHomesteadScore(farm: FarmSaveData, parsed: LegacySave): number {
  const hearts = Object.values(farm.npcHearts).reduce(
    (sum, value) => sum + (Number.isFinite(value) ? value : 0),
    0,
  );
  const upgrades =
    (farm.upgrades.expanded24 ? 1 : 0) +
    (farm.upgrades.sprinklerCount > 0 ? 1 : 0) +
    (farm.upgrades.scarecrow ? 1 : 0) +
    (farm.upgrades.artisanTable ? 1 : 0);
  const fishingBonus =
    isRecord(parsed.fishing) &&
    typeof parsed.fishing.totalCaught === 'number' &&
    parsed.fishing.totalCaught > 0
      ? 20
      : 0;
  let stampCount = 0;
  if (isRecord(parsed.bottleQuests) && Array.isArray(parsed.bottleQuests.stamps)) {
    const valid = new Set(BOTTLE_QUESTS.map((quest) => quest.stampName));
    const names = parsed.bottleQuests.stamps.filter(
      (name): name is string => typeof name === 'string' && valid.has(name),
    );
    stampCount = unique(names).length;
  }
  return Math.max(
    0,
    (farm.day - 1) * 6 +
      farm.discoveredCrops.length * 25 +
      hearts * 12 +
      upgrades * 20 +
      fishingBonus +
      stampCount * 20,
  );
}

function sanitizeHomesteadStats(raw: unknown): HomesteadStats {
  const stats = defaultHomesteadStats();
  if (!isRecord(raw)) return stats;
  for (const key of Object.keys(stats) as (keyof HomesteadStats)[]) {
    stats[key] = finiteInt(raw[key], stats[key], 0, 999_999);
  }
  return stats;
}

function sanitizeCompanionSave(
  raw: unknown,
  farm: FarmSaveData,
  legacy: boolean,
  legacyScore: number,
): CompanionSaveData {
  const seededXp = legacy ? Math.min(260, Math.max(0, Math.floor(legacyScore * 0.6))) : 0;
  const fallback = defaultCompanionData(
    farm.day,
    seededXp,
    legacy ? farm.day : 0,
  );
  if (!isRecord(raw)) return fallback;
  const xp = finiteInt(raw.xp, fallback.xp, 0, 780);
  const level = companionLevelForXp(xp);
  const dailyRaw = isRecord(raw.daily) ? raw.daily : {};
  const daily = {
    day: finiteInt(dailyRaw.day, farm.day, 1, 999_999),
    pet: dailyRaw.pet === true,
    play: dailyRaw.play === true,
    feed: dailyRaw.feed === true,
  };
  return {
    xp,
    mood: finiteInt(raw.mood, 72, 0, 100),
    satiety: finiteInt(raw.satiety, 72, 0, 100),
    path: level >= 3 && isCompanionPathId(raw.path) ? raw.path : null,
    daily,
    lastInteractDay: finiteInt(raw.lastInteractDay, fallback.lastInteractDay, 0, 999_999),
  };
}

function sanitizeHomesteadProgressSave(
  raw: unknown,
  companionXp: number,
  legacy: boolean,
  legacyScore: number,
): HomesteadProgressSaveData {
  const base = defaultHomesteadProgressData();
  if (!isRecord(raw)) {
    base.xp = legacy ? Math.min(560, Math.max(0, Math.floor(legacyScore))) : 0;
    base.stats.homesteadLevel = homesteadLevelForXp(base.xp);
    base.stats.companionLevel = companionLevelForXp(companionXp);
    base.stats.chaptersCompleted = 0;
    return base;
  }
  const xp = finiteInt(raw.xp, base.xp, 0, 999_999);
  const currentLevel = homesteadLevelForXp(xp);
  const rawChapterSet = new Set(
    Array.isArray(raw.chaptersCompleted)
      ? raw.chaptersCompleted.filter((id): id is string => typeof id === 'string')
      : [],
  );
  const chaptersCompleted: string[] = [];
  for (const chapter of HOMESTEAD_CHAPTERS) {
    if (!rawChapterSet.has(chapter.id)) break;
    chaptersCompleted.push(chapter.id);
  }
  const rawBadgeSet = new Set(
    Array.isArray(raw.badges)
      ? raw.badges.filter((id): id is string => typeof id === 'string')
      : [],
  );
  const badges = HOMESTEAD_BADGES.filter((badge) => rawBadgeSet.has(badge.id)).map(
    (badge) => badge.id,
  );
  const claimedSet = new Set(
    Array.isArray(raw.claimedLevels)
      ? raw.claimedLevels.filter(
          (level): level is number =>
            typeof level === 'number' &&
            Number.isInteger(level) &&
            level >= 2 &&
            level <= currentLevel,
        )
      : [],
  );
  const claimedLevels = [...claimedSet].sort((a, b) => a - b);
  const stats = sanitizeHomesteadStats(raw.stats);
  stats.homesteadLevel = currentLevel;
  stats.companionLevel = companionLevelForXp(companionXp);
  stats.chaptersCompleted = chaptersCompleted.length;
  return { xp, chaptersCompleted, badges, claimedLevels, stats };
}

/**
 * Structural guard for imported JSON. It rejects wrong versions, negative
 * currency and malformed arrays *before* any in-memory data is touched.
 */
export function validateImportedSaveShape(parsed: unknown): string | null {
  if (!isRecord(parsed)) return '存档必须是一个 JSON 对象';
  const version = parsed.version;
  if (
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 2 ||
    version > SAVE_VERSION_V12
  ) {
    return '无法识别的存档版本';
  }
  if (parsed.farm !== undefined) {
    if (!isRecord(parsed.farm)) return '农场存档结构损坏';
    if (parsed.farm.coins !== undefined) {
      const coins = parsed.farm.coins;
      if (typeof coins !== 'number' || !Number.isFinite(coins) || coins < 0) {
        return '金币数值非法';
      }
    }
    if (parsed.farm.day !== undefined) {
      const day = parsed.farm.day;
      if (typeof day !== 'number' || !Number.isFinite(day) || day < 1) {
        return '游玩天数非法';
      }
    }
    if (parsed.farm.plots !== undefined && !Array.isArray(parsed.farm.plots)) {
      return '农田地块结构损坏';
    }
  }
  if (parsed.fishing !== undefined) {
    if (!isRecord(parsed.fishing)) return '渔获存档结构损坏';
    const total = parsed.fishing.totalCaught;
    if (total !== undefined && (typeof total !== 'number' || !Number.isFinite(total) || total < 0)) {
      return '渔获总数非法';
    }
    if (parsed.fishing.caughtSpecies !== undefined && !Array.isArray(parsed.fishing.caughtSpecies)) {
      return '鱼类图鉴结构损坏';
    }
    if (parsed.fishing.readBottles !== undefined && !Array.isArray(parsed.fishing.readBottles)) {
      return '漂流瓶记录结构损坏';
    }
  }
  if (parsed.decor !== undefined) {
    if (!isRecord(parsed.decor)) return '庭院摆件存档结构损坏';
    if (parsed.decor.placedSlots !== undefined && !Array.isArray(parsed.decor.placedSlots)) {
      return '摆件槽位结构损坏';
    }
  }
  if (parsed.bottleQuests !== undefined) {
    if (!isRecord(parsed.bottleQuests)) return '漂流瓶任务结构损坏';
    if (parsed.bottleQuests.stamps !== undefined && !Array.isArray(parsed.bottleQuests.stamps)) {
      return '纪念邮票结构损坏';
    }
  }
  if (parsed.onboarding !== undefined && !isRecord(parsed.onboarding)) {
    return '新手引导结构损坏';
  }
  if (parsed.finale !== undefined && !isRecord(parsed.finale)) {
    return '终章巡礼结构损坏';
  }
  if (parsed.companion !== undefined) {
    if (!isRecord(parsed.companion)) return '灵芽伙伴存档结构损坏';
    if (parsed.companion.daily !== undefined && !isRecord(parsed.companion.daily)) {
      return '灵芽伙伴每日照料结构损坏';
    }
    for (const key of ['xp', 'mood', 'satiety', 'lastInteractDay'] as const) {
      const value = parsed.companion[key];
      if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
        return '灵芽伙伴数值非法';
      }
    }
  }
  if (parsed.homesteadProgress !== undefined) {
    if (!isRecord(parsed.homesteadProgress)) return '庄园成长存档结构损坏';
    const progress = parsed.homesteadProgress;
    if (
      progress.xp !== undefined &&
      (typeof progress.xp !== 'number' || !Number.isFinite(progress.xp) || progress.xp < 0)
    ) {
      return '庄园经验数值非法';
    }
    for (const key of ['chaptersCompleted', 'badges', 'claimedLevels'] as const) {
      if (progress[key] !== undefined && !Array.isArray(progress[key])) {
        return '庄园成长记录结构损坏';
      }
    }
    if (progress.stats !== undefined && !isRecord(progress.stats)) {
      return '庄园统计结构损坏';
    }
  }
  if (parsed.dungeon !== undefined) {
    if (!isRecord(parsed.dungeon)) return '沉眠回廊存档结构损坏';
    const dungeon = parsed.dungeon;
    if (dungeon.introSeen !== undefined && typeof dungeon.introSeen !== 'boolean') {
      return '回廊初见记录结构损坏';
    }
    for (const key of ['runsStarted', 'sand'] as const) {
      const value = dungeon[key];
      if (
        value !== undefined &&
        (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
      ) {
        return '回廊数值非法';
      }
    }
    if (dungeon.relics !== undefined && !Array.isArray(dungeon.relics)) {
      return '回廊遗珍收藏结构损坏';
    }
    if (dungeon.lore !== undefined && !Array.isArray(dungeon.lore)) {
      return '回廊回声收藏结构损坏';
    }
    if (dungeon.upgrades !== undefined && !isRecord(dungeon.upgrades)) {
      return '回廊星图结构损坏';
    }
    if (dungeon.stats !== undefined && !isRecord(dungeon.stats)) {
      return '回廊统计结构损坏';
    }
    if (
      dungeon.activeRun !== undefined &&
      dungeon.activeRun !== null &&
      !isRecord(dungeon.activeRun)
    ) {
      return '回廊远征存档结构损坏';
    }
  }
  return null;
}

/**
 * Throttled localStorage writer + in-memory progress contract. Every gameplay
 * system writes through this class so a refresh always restores a consistent
 * snapshot. v0.2 ~ v1.4 data is migrated losslessly into v1.5 (schema v12).
 */
export class SaveManager {
  readonly data: SaveDataV12;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;

  constructor() {
    this.data = this.read();
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => this.flush());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.flush();
      });
    }
  }

  /** Pure-ish migration used by the JSON importer and unit tests. */
  static migrateImportedSave(parsed: unknown): SaveDataV12 | null {
    if (!isRecord(parsed)) return null;
    const probe = Object.create(SaveManager.prototype) as SaveManager;
    const base = defaultSaveData();
    try {
      const legacy = parsed as LegacySave;
      return probe.applySettings(legacy, probe.normalize(legacy, base), base);
    } catch {
      return null;
    }
  }

  private normalize(parsed: LegacySave, base: SaveDataV12): SaveDataV12 {
    const fishing = sanitizeFishing(parsed.fishing);
    const farm = sanitizeFarm(parsed.farm);
    const isReturningPlayer =
      (farm.day ?? 1) > 1 ||
      (fishing.totalCaught ?? 0) > 0 ||
      farm.plots.some((plot) => plot.cropId !== null) ||
      (isRecord(parsed.farm) && Array.isArray(parsed.farm.plots) && parsed.farm.plots.length > 0);
    // v1.0 的 onboarding 自动完成阈值仍为 schema 10；不要改成 v11。
    const legacy = (parsed.version ?? 0) < SAVE_VERSION_V10;
    const isLegacyV11 = (parsed.version ?? 0) < SAVE_VERSION_V11;
    const legacyScore = isLegacyV11 ? computeLegacyHomesteadScore(farm, parsed) : 0;
    const companion = sanitizeCompanionSave(parsed.companion, farm, isLegacyV11, legacyScore);
    const homesteadProgress = sanitizeHomesteadProgressSave(
      parsed.homesteadProgress,
      companion.xp,
      isLegacyV11,
      legacyScore,
    );
    const bottleQuests = sanitizeBottleQuests(parsed.bottleQuests, fishing);
    return {
      ...base,
      version: SAVE_VERSION_V12,
      activatedBeacons: unique(
        Array.isArray(parsed.activatedBeacons) ? parsed.activatedBeacons.map(String) : [],
      ),
      collectedShards: unique(
        Array.isArray(parsed.collectedShards)
          ? (parsed.collectedShards as unknown[]).filter((n): n is number => Number.isInteger(n))
          : [],
      ),
      completedDeliveries: unique(
        Array.isArray(parsed.completedDeliveries) ? (parsed.completedDeliveries as string[]) : [],
      ),
      activeDeliveryId: typeof parsed.activeDeliveryId === 'string' ? parsed.activeDeliveryId : null,
      bellRungForQuest2: parsed.bellRungForQuest2 === true,
      unlockedPaints: unique([
        'classic',
        ...(Array.isArray(parsed.unlockedPaints) ? (parsed.unlockedPaints as string[]) : []),
      ]),
      currentPaintId: typeof parsed.currentPaintId === 'string' ? parsed.currentPaintId : 'classic',
      challengeBestTimes:
        parsed.challengeBestTimes && typeof parsed.challengeBestTimes === 'object'
          ? (parsed.challengeBestTimes as Record<string, number>)
          : {},
      unlockedPostcards: unique(
        Array.isArray(parsed.unlockedPostcards) ? (parsed.unlockedPostcards as string[]) : [],
      ),
      sonarHornUnlocked: parsed.sonarHornUnlocked === true,
      visitedLandmarks: unique([
        ...DEFAULT_UNLOCKED_LANDMARKS,
        ...(Array.isArray(parsed.visitedLandmarks) ? (parsed.visitedLandmarks as string[]) : []),
      ]),
      seenHints: unique(
        Array.isArray(parsed.seenHints) ? (parsed.seenHints as string[]) : [],
      ),
      hundredPercentCelebrated: parsed.hundredPercentCelebrated === true,
      paperGrain:
        typeof parsed.paperGrain === 'number' && Number.isFinite(parsed.paperGrain)
          ? Math.min(0.18, Math.max(0, parsed.paperGrain))
          : base.paperGrain,
      metNpcs: unique(
        (Array.isArray(parsed.metNpcs) ? (parsed.metNpcs as unknown[]).map(String) : []).filter(
          (id) => KNOWN_NPC_IDS.has(id),
        ),
      ),
      farm,
      fishing,
      decor: sanitizeDecor(parsed.decor),
      cooking: sanitizeCooking(parsed.cooking),
      buff: sanitizeBuff(parsed.buff),
      homestead: sanitizeHomestead(parsed.homestead),
      bottleQuests,
      market: sanitizeMarket(parsed.market),
      onboarding: sanitizeOnboarding(
        parsed.onboarding,
        isReturningPlayer,
        isRecord(parsed.onboarding),
        legacy,
      ),
      finale: sanitizeFinale(parsed.finale, bottleQuests.stamps),
      companion,
      homesteadProgress,
      dungeon: sanitizeDungeonData(parsed.dungeon),
    };
  }

  private applySettings(
    parsed: LegacySave,
    target: SaveDataV12,
    base: SaveDataV12,
  ): SaveDataV12 {
    target.quality =
      parsed.quality === 'low' || parsed.quality === 'medium' || parsed.quality === 'high'
        ? parsed.quality
        : base.quality;
    target.musicEnabled = parsed.musicEnabled !== false;
    target.musicVolume = clamp01(parsed.musicVolume ?? base.musicVolume, base.musicVolume);
    target.sfxVolume = clamp01(parsed.sfxVolume ?? base.sfxVolume, base.sfxVolume);
    target.weatherAuto = parsed.weatherAuto !== false;
    return target;
  }

  private readJson(key: string): unknown {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as unknown) : null;
    } catch {
      return null;
    }
  }

  private read(): SaveDataV12 {
    const base = defaultSaveData();
    const current = this.readJson(STORAGE_KEY);
    if (isRecord(current) && current.version === SAVE_VERSION_V12) {
      try {
        const normalized = this.applySettings(
          current as LegacySave,
          this.normalize(current as LegacySave, base),
          base,
        );
        // Repair malformed / out-of-range fields so the next boot is clean too.
        this.persist(normalized);
        return normalized;
      } catch (error) {
        console.warn('[Windisle Drift] v1.5 save is malformed, checking legacy keys', error);
      }
    }

    const legacyKeys: { key: string; version: number; label: string }[] = [
      { key: LEGACY_V11_KEY, version: 11, label: 'v1.4' },
      { key: LEGACY_V10_KEY, version: 10, label: 'v1.3' },
      { key: LEGACY_V09_KEY, version: 9, label: 'v0.9' },
      { key: LEGACY_V08_KEY, version: 8, label: 'v0.8' },
      { key: LEGACY_V07_KEY, version: 7, label: 'v0.7' },
      { key: LEGACY_V06_KEY, version: 6, label: 'v0.6' },
      { key: LEGACY_V05_KEY, version: 5, label: 'v0.5' },
      { key: LEGACY_V04_KEY, version: 4, label: 'v0.4' },
      { key: LEGACY_V03_KEY, version: 3, label: 'v0.3' },
      { key: LEGACY_V02_KEY, version: 2, label: 'v0.2' },
    ];
    for (const entry of legacyKeys) {
      const legacy = this.readJson(entry.key);
      if (!isRecord(legacy) || legacy.version !== entry.version) continue;
      try {
        const migrated = this.applySettings(
          legacy as LegacySave,
          this.normalize(legacy as LegacySave, base),
          base,
        );
        this.persist(migrated);
        console.info(
          `[Windisle Drift] ${entry.label} save migrated to v1.5 (dungeon added)`,
        );
        return migrated;
      } catch (error) {
        console.warn(`[Windisle Drift] ${entry.label} save is malformed, skipping`, error);
      }
    }
    return base;
  }

  private persist(data: SaveDataV12): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // private browsing: keep in memory
    }
  }

  private schedule(): void {
    this.dirty = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 240);
  }

  /** Public write-through used by the farm / economy / fishing / decor systems. */
  touch(): void {
    this.schedule();
  }

  flush(): void {
    if (!this.dirty) return;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.dirty = false;
    this.persist(this.data);
  }

  /** Pretty JSON backup, safe to write to a downloaded .json file. */
  exportSaveJson(): string {
    return JSON.stringify(this.data, null, 2);
  }

  /**
   * Validate + migrate an external JSON backup. Nothing in memory is mutated
   * until parsing and structural validation have both succeeded.
   */
  importSaveJson(rawText: string): SaveImportResult {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText) as unknown;
    } catch {
      return { ok: false, message: '存档 JSON 解析失败 · 当前进度未改变' };
    }
    const invalid = validateImportedSaveShape(parsed);
    if (invalid) return { ok: false, message: `${invalid} · 当前进度未改变` };
    const migrated = SaveManager.migrateImportedSave(parsed);
    if (!migrated) {
      return { ok: false, message: '存档迁移失败 · 当前进度未改变' };
    }
    Object.assign(this.data, migrated);
    this.dirty = true;
    this.flush();
    return { ok: true, message: '存档已恢复 · 风屿继续向前', data: migrated };
  }

  get hasProgress(): boolean {
    return (
      this.data.activatedBeacons.length > 0 ||
      this.data.collectedShards.length > 0 ||
      this.data.completedDeliveries.length > 0 ||
      this.data.unlockedPostcards.length > 0 ||
      this.data.metNpcs.length > 0 ||
      Object.keys(this.data.challengeBestTimes).length > 0 ||
      this.data.visitedLandmarks.length > DEFAULT_UNLOCKED_LANDMARKS.length ||
      this.data.farm.day > 1 ||
      this.data.farm.coins !== 150 ||
      this.data.farm.plots.some((plot) => plot.cropId !== null) ||
      this.data.fishing.totalCaught > 0 ||
      Object.keys(this.data.decor.ownedCounts).length > 0 ||
      Object.keys(this.data.cooking.dishes).length > 0 ||
      this.data.bottleQuests.stamps.length > 0 ||
      this.data.homestead.lastVisitDay > 0 ||
      this.data.companion.xp > 0 ||
      this.data.homesteadProgress.xp > 0 ||
      this.data.homesteadProgress.chaptersCompleted.length > 0 ||
      this.data.homesteadProgress.badges.length > 0 ||
      hasDungeonProgress(this.data.dungeon)
    );
  }

  markBeacon(id: number): void {
    const key = String(id);
    if (this.data.activatedBeacons.includes(key)) return;
    this.data.activatedBeacons = [...this.data.activatedBeacons, key];
    this.schedule();
  }

  markShard(id: number): void {
    if (this.data.collectedShards.includes(id)) return;
    this.data.collectedShards = [...this.data.collectedShards, id];
    this.schedule();
  }

  markLandmark(id: string): boolean {
    if (this.data.visitedLandmarks.includes(id)) return false;
    this.data.visitedLandmarks = [...this.data.visitedLandmarks, id];
    this.schedule();
    return true;
  }

  isLandmarkVisited(id: string): boolean {
    return this.data.visitedLandmarks.includes(id);
  }

  setActiveDelivery(id: string | null): void {
    this.data.activeDeliveryId = id;
    this.schedule();
  }

  completeDelivery(id: string): void {
    if (!this.data.completedDeliveries.includes(id)) {
      this.data.completedDeliveries = [...this.data.completedDeliveries, id];
    }
    if (this.data.activeDeliveryId === id) this.data.activeDeliveryId = null;
    this.schedule();
  }

  setBellRung(value: boolean): void {
    this.data.bellRungForQuest2 = value;
    this.schedule();
  }

  unlockPaint(id: string): void {
    if (this.data.unlockedPaints.includes(id)) return;
    this.data.unlockedPaints = [...this.data.unlockedPaints, id];
    this.schedule();
  }

  setCurrentPaint(id: string): void {
    this.data.currentPaintId = id;
    this.schedule();
  }

  recordChallengeTime(id: string, seconds: number): boolean {
    const previous = this.data.challengeBestTimes[id];
    const isBest = previous === undefined || seconds < previous;
    if (isBest) {
      this.data.challengeBestTimes = { ...this.data.challengeBestTimes, [id]: seconds };
      this.schedule();
    }
    return isBest;
  }

  unlockPostcard(id: string): void {
    if (this.data.unlockedPostcards.includes(id)) return;
    this.data.unlockedPostcards = [...this.data.unlockedPostcards, id];
    this.schedule();
  }

  unlockSonar(): void {
    if (this.data.sonarHornUnlocked) return;
    this.data.sonarHornUnlocked = true;
    this.schedule();
  }

  // ---- v0.3 settings -----------------------------------------------------

  setQuality(quality: QualityLevel): void {
    if (this.data.quality === quality) return;
    this.data.quality = quality;
    this.schedule();
  }

  setMusicEnabled(enabled: boolean): void {
    this.data.musicEnabled = enabled;
    this.schedule();
  }

  setMusicVolume(volume: number): void {
    this.data.musicVolume = clamp01(volume, 0.55);
    this.schedule();
  }

  setSfxVolume(volume: number): void {
    this.data.sfxVolume = clamp01(volume, 0.72);
    this.schedule();
  }

  setWeatherAuto(enabled: boolean): void {
    this.data.weatherAuto = enabled;
    this.schedule();
  }

  // ---- v0.6 painterly art ------------------------------------------------

  setPaperGrain(value: number): void {
    if (!Number.isFinite(value)) return;
    const next = Math.min(0.18, Math.max(0, value));
    if (this.data.paperGrain === next) return;
    this.data.paperGrain = next;
    this.schedule();
  }

  markNpcMet(id: string): boolean {
    if (!KNOWN_NPC_IDS.has(id)) return false;
    if (this.data.metNpcs.includes(id)) return false;
    this.data.metNpcs = [...this.data.metNpcs, id];
    this.schedule();
    return true;
  }

  hasMetNpc(id: string): boolean {
    return this.data.metNpcs.includes(id);
  }

  // ---- v0.5 onboarding + ceremony ---------------------------------------

  hasSeenHint(id: string): boolean {
    return this.data.seenHints.includes(id);
  }

  markHintSeen(id: string): void {
    if (this.data.seenHints.includes(id)) return;
    this.data.seenHints = [...this.data.seenHints, id];
    this.schedule();
  }

  markHundredPercentCelebrated(): void {
    if (this.data.hundredPercentCelebrated) return;
    this.data.hundredPercentCelebrated = true;
    this.schedule();
  }

  // ---- v1.0 onboarding + finale -----------------------------------------

  isOnboardingStepDone(id: OnboardingStepId): boolean {
    return this.data.onboarding.stepsDone.includes(id);
  }

  markOnboardingStep(id: OnboardingStepId): boolean {
    if (this.data.onboarding.completed) return false;
    if (this.data.onboarding.stepsDone.includes(id)) return false;
    this.data.onboarding.stepsDone = [...this.data.onboarding.stepsDone, id];
    if (ONBOARDING_STEP_IDS.every((step) => this.data.onboarding.stepsDone.includes(step))) {
      this.data.onboarding.completed = true;
    }
    this.schedule();
    return true;
  }

  skipOnboarding(): void {
    if (this.data.onboarding.completed) return;
    this.data.onboarding.skipped = true;
    this.data.onboarding.completed = true;
    this.schedule();
  }

  claimOnboardingReward(): boolean {
    if (this.data.onboarding.rewardClaimed) return false;
    if (this.data.onboarding.stepsDone.length < ONBOARDING_STEP_IDS.length) return false;
    this.data.onboarding.rewardClaimed = true;
    this.data.onboarding.completed = true;
    this.schedule();
    return true;
  }

  syncFinaleUnlock(): void {
    if (
      this.data.bottleQuests.stamps.length >= FINALE_UNLOCK_STAMPS &&
      !this.data.finale.unlocked
    ) {
      this.data.finale.unlocked = true;
      this.schedule();
    }
  }

  recordFinaleWatched(): void {
    this.data.finale.watchedCount += 1;
    this.data.finale.unlocked = true;
    this.schedule();
  }

  /** Title-screen "start over": clear journey progress, keep quality/audio. */
  resetJourney(): void {
    const quality = this.data.quality;
    const musicEnabled = this.data.musicEnabled;
    const musicVolume = this.data.musicVolume;
    const sfxVolume = this.data.sfxVolume;
    const weatherAuto = this.data.weatherAuto;
    const paperGrain = this.data.paperGrain;
    Object.assign(this.data, defaultSaveData(), {
      quality,
      musicEnabled,
      musicVolume,
      sfxVolume,
      weatherAuto,
      paperGrain,
    });
    this.dirty = true;
    this.flush();
  }

  reset(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.dirty = false;
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LEGACY_V11_KEY);
      localStorage.removeItem(LEGACY_V10_KEY);
      localStorage.removeItem(LEGACY_V09_KEY);
      localStorage.removeItem(LEGACY_V08_KEY);
      localStorage.removeItem(LEGACY_V07_KEY);
      localStorage.removeItem(LEGACY_V06_KEY);
      localStorage.removeItem(LEGACY_V05_KEY);
      localStorage.removeItem(LEGACY_V04_KEY);
      localStorage.removeItem(LEGACY_V03_KEY);
      localStorage.removeItem(LEGACY_V02_KEY);
    } catch {
      // ignore
    }
  }
}
