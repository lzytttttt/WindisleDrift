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

/**
 * v0.9 local persistence. v0.2 ~ v0.8 keys are migrated automatically and kept
 * in place so an older build can still be opened without losing the journey.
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
}

const STORAGE_KEY = 'windisle_drift_save_v09';
const LEGACY_V08_KEY = 'windisle_drift_save_v08';
const LEGACY_V07_KEY = 'windisle_drift_save_v07';
const LEGACY_V06_KEY = 'windisle_drift_save_v06';
const LEGACY_V05_KEY = 'windisle_drift_save_v05';
const LEGACY_V04_KEY = 'windisle_drift_save_v04';
const LEGACY_V03_KEY = 'windisle_drift_save_v03';
const LEGACY_V02_KEY = 'windisle_drift_save_v02';
const KNOWN_NPC_IDS: ReadonlySet<string> = new Set(NPC_RESIDENTS.map((resident) => resident.id));
const KNOWN_NPC_ID_LIST: NPCId[] = ['okusu', 'aoi', 'nami', 'shiro', 'tomo'];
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

function defaultQuality(): QualityLevel {
  if (typeof window === 'undefined') return 'high';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  if (!coarse) return 'high';
  return Math.min(window.innerWidth, window.innerHeight) < 820 ? 'low' : 'medium';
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

export function defaultSaveData(): SaveDataV09 {
  return {
    version: 9,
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
    paperGrain: 0.09,
    metNpcs: [],
    farm: defaultFarmData(),
    fishing: defaultFishingV9Data(),
    decor: defaultDecorV9Data(),
    cooking: defaultCookingData(),
    buff: defaultBuffData(),
    homestead: defaultHomesteadData(),
    bottleQuests: defaultBottleQuestData(),
    market: defaultMarketData(),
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
    return {
      index,
      unlocked: upgrades.expanded24 || layout.initial || p.unlocked === true,
      tilled: cropId !== null || p.tilled === true,
      watered: p.watered === true,
      cropId,
      growthDays,
      mature: cropId !== null && (p.mature === true || growthDays >= CROPS[cropId].matureDays),
      golden: p.golden === true,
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

/**
 * Throttled localStorage writer + in-memory progress contract. Every gameplay
 * system writes through this class so a refresh always restores a consistent
 * snapshot. v0.2 ~ v0.7 data is migrated losslessly into v0.8.
 */
export class SaveManager {
  readonly data: SaveDataV09;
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

  private normalize(parsed: LegacySave, base: SaveDataV09): SaveDataV09 {
    const fishing = sanitizeFishing(parsed.fishing);
    return {
      ...base,
      version: 9,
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
      farm: sanitizeFarm(parsed.farm),
      fishing,
      decor: sanitizeDecor(parsed.decor),
      cooking: sanitizeCooking(parsed.cooking),
      buff: sanitizeBuff(parsed.buff),
      homestead: sanitizeHomestead(parsed.homestead),
      bottleQuests: sanitizeBottleQuests(parsed.bottleQuests, fishing),
      market: sanitizeMarket(parsed.market),
    };
  }

  private applySettings(
    parsed: LegacySave,
    target: SaveDataV09,
    base: SaveDataV09,
  ): SaveDataV09 {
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

  private read(): SaveDataV09 {
    const base = defaultSaveData();
    const current = this.readJson(STORAGE_KEY);
    if (isRecord(current) && current.version === 9) {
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
        console.warn('[Windisle Drift] v0.9 save is malformed, checking legacy keys', error);
      }
    }

    const legacyKeys: { key: string; version: number; label: string }[] = [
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
          `[Windisle Drift] ${entry.label} save migrated to v0.9 (cooking + buffs + bottle quests added)`,
        );
        return migrated;
      } catch (error) {
        console.warn(`[Windisle Drift] ${entry.label} save is malformed, skipping`, error);
      }
    }
    return base;
  }

  private persist(data: SaveDataV09): void {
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
      this.data.homestead.lastVisitDay > 0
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
