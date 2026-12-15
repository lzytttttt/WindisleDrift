import type { NPCId } from '../npc/NPCTypes';
import type { TimeOfDay, WeatherType } from '../core/types';
import type { DecorId, FishId } from './v08Config';

/**
 * v0.9 「互联共生 · 烟火风屿」的单一配置源。
 * 只包含纯数据与纯函数，不导入 three / DOM，保证 Node Vitest 可安全加载。
 */

// --------------------------------------------------------------- cooking ----
export type CookingStation = 'campfire' | 'workshop';

export type BuffModifierKey =
  | 'fishingSafeZoneBonus'
  | 'sailingSpeedBonus'
  | 'rareFishWeightBonus'
  | 'walkInteractBonus'
  | 'extraSeedDropChance';

export interface RecipeIngredient {
  /** 首选食材 ID，必须对齐农场 / v08 渔获真实键值。 */
  itemId: string;
  count: number;
  /** 可替换的同类食材（例如「任意基础作物」）。 */
  alternatives?: string[];
}

export interface CookingRecipeConfig {
  id: string;
  name: string;
  stations: CookingStation[];
  ingredients: RecipeIngredient[];
  basePrice: number;
  marketMultiplier: number;
  buff: {
    label: string;
    modifiers: Partial<Record<BuffModifierKey, number>>;
  };
  description: string;
  /** 鱼类料理：篝火进食可推进漂流瓶第 4 封。 */
  isFishDish: boolean;
}

export const COOKING_RECIPES: CookingRecipeConfig[] = [
  {
    id: 'smoked_creek_fish',
    name: '熏制溪鱼',
    stations: ['campfire', 'workshop'],
    ingredients: [
      { itemId: 'sweetfish', count: 1 },
      { itemId: 'turnip', count: 1, alternatives: ['turnip', 'dewberry', 'frost_mint'] },
    ],
    basePrice: 48,
    marketMultiplier: 1.6,
    buff: { label: '稳竿手感 · 钓鱼安全区 +15%', modifiers: { fishingSafeZoneBonus: 0.15 } },
    description: '溪谷银香鱼在篝火上方慢慢熏成琥珀色，配一颗刚洗干净的晴风小萝卜。',
    isFishDish: true,
  },
  {
    id: 'herb_grilled_carp',
    name: '香草烤金鳞',
    stations: ['workshop'],
    ingredients: [
      { itemId: 'star_tuna', count: 1 },
      { itemId: 'frost_mint', count: 1 },
    ],
    basePrice: 76,
    marketMultiplier: 1.7,
    buff: { label: '顺风航行 · 帆船巡航速度 +12%', modifiers: { sailingSpeedBonus: 0.12 } },
    description: '蓝鳍鱼排裹上霜雪薄荷，烤盘边缘冒着带海盐味的金色小泡。',
    isFishDish: true,
  },
  {
    id: 'starlight_fish_soup',
    name: '星露鱼汤',
    stations: ['campfire', 'workshop'],
    ingredients: [
      { itemId: 'moon_jelly', count: 1 },
      { itemId: 'glow_melon', count: 1 },
    ],
    basePrice: 125,
    marketMultiplier: 1.8,
    buff: { label: '夜钓灵感 · 稀有鱼与漂流瓶权重 +25%', modifiers: { rareFishWeightBonus: 0.25 } },
    description: '月光水母与萤火瓜在陶锅里化成一小片暖金色的夜。',
    isFishDish: true,
  },
  {
    id: 'dried_shell_skewer',
    name: '风干溪贝串',
    stations: ['campfire', 'workshop'],
    ingredients: [{ itemId: 'sweetfish', count: 2, alternatives: ['sweetfish', 'jade_shrimp'] }],
    basePrice: 58,
    marketMultiplier: 1.5,
    buff: { label: '轻快步履 · 徒步与浇水交互半径 +15%', modifiers: { walkInteractBonus: 0.15 } },
    description: '两根细木签串起风干的小鱼，海风一吹就有淡淡的咸香。',
    isFishDish: true,
  },
  {
    id: 'sunny_berry_fillet',
    name: '晴空浆果煎鱼',
    stations: ['workshop'],
    ingredients: [
      { itemId: 'jade_shrimp', count: 1, alternatives: ['jade_shrimp', 'sweetfish'] },
      { itemId: 'dewberry', count: 1 },
    ],
    basePrice: 95,
    marketMultiplier: 1.75,
    buff: { label: '丰收祝福 · 次日收获额外种子概率 +20%', modifiers: { extraSeedDropChance: 0.2 } },
    description: '星露草莓的酸甜压住了河虾的鲜，锅底留下好看的粉金色。',
    isFishDish: true,
  },
  {
    id: 'snowpeak_hotpot',
    name: '雪山暖锅',
    stations: ['campfire', 'workshop'],
    ingredients: [
      { itemId: 'pearl_shell', count: 1, alternatives: ['pearl_shell', 'star_tuna', 'moon_jelly'] },
      { itemId: 'glow_melon', count: 2, alternatives: ['glow_melon', 'sunflower', 'sky_lotus'] },
    ],
    basePrice: 160,
    marketMultiplier: 1.9,
    buff: {
      label: '全能暖意 · 航行 +10% 且钓鱼安全区 +12%',
      modifiers: { sailingSpeedBonus: 0.1, fishingSafeZoneBonus: 0.12 },
    },
    description: '雪顶观雪台的铜锅里咕嘟作响，整座山都像被一盏暖灯照着。',
    isFishDish: true,
  },
];

export const RECIPE_IDS = COOKING_RECIPES.map((recipe) => recipe.id);

export function recipeById(id: string): CookingRecipeConfig | null {
  return COOKING_RECIPES.find((recipe) => recipe.id === id) ?? null;
}

export function recipesForStation(station: CookingStation): CookingRecipeConfig[] {
  return COOKING_RECIPES.filter((recipe) => recipe.stations.includes(station));
}

export function isCookingStation(value: string): value is CookingStation {
  return value === 'campfire' || value === 'workshop';
}

export interface ActiveBuff {
  recipeId: string;
  label: string;
  modifiers: Partial<Record<BuffModifierKey, number>>;
  appliedDay: number;
  expiresOnDay: number;
  source: CookingStation;
}

// ---------------------------------------------------------------- fishing ----
export type FishShadowTier = 'small' | 'medium' | 'large' | 'bottle';

export interface FishFeelConfig {
  speciesId: string;
  shadowTier: FishShadowTier;
  reelRate: number;
  decayRate: number;
  safeZoneWidth: number;
  burstIntervalSec: number | null;
  burstDurationSec: number;
  burstForce: number;
  burstAt60Percent?: boolean;
}

export const FISH_FEEL: Record<string, FishFeelConfig> = {
  sweetfish: {
    speciesId: 'sweetfish',
    shadowTier: 'small',
    reelRate: 0.62,
    decayRate: 0.7,
    safeZoneWidth: 0.36,
    burstIntervalSec: null,
    burstDurationSec: 0,
    burstForce: 0,
  },
  jade_shrimp: {
    speciesId: 'jade_shrimp',
    shadowTier: 'small',
    reelRate: 0.74,
    decayRate: 0.66,
    safeZoneWidth: 0.32,
    burstIntervalSec: 2.6,
    burstDurationSec: 0.45,
    burstForce: 0.22,
  },
  moon_jelly: {
    speciesId: 'moon_jelly',
    shadowTier: 'medium',
    reelRate: 0.86,
    decayRate: 0.62,
    safeZoneWidth: 0.28,
    burstIntervalSec: 2.1,
    burstDurationSec: 0.65,
    burstForce: 0.35,
  },
  star_tuna: {
    speciesId: 'star_tuna',
    shadowTier: 'large',
    reelRate: 0.98,
    decayRate: 0.58,
    safeZoneWidth: 0.24,
    burstIntervalSec: 1.8,
    burstDurationSec: 0.85,
    burstForce: 0.48,
  },
  pearl_shell: {
    speciesId: 'pearl_shell',
    shadowTier: 'large',
    reelRate: 1.08,
    decayRate: 0.55,
    safeZoneWidth: 0.22,
    burstIntervalSec: 1.5,
    burstDurationSec: 1.05,
    burstForce: 0.58,
    burstAt60Percent: true,
  },
  frost_plume: {
    speciesId: 'frost_plume',
    shadowTier: 'large',
    reelRate: 1.02,
    decayRate: 0.56,
    safeZoneWidth: 0.24,
    burstIntervalSec: 1.6,
    burstDurationSec: 0.95,
    burstForce: 0.52,
    burstAt60Percent: true,
  },
  lore_bottle: {
    speciesId: 'lore_bottle',
    shadowTier: 'bottle',
    reelRate: 0.5,
    decayRate: 0.5,
    safeZoneWidth: 0.42,
    burstIntervalSec: null,
    burstDurationSec: 0,
    burstForce: 0,
  },
};

export const DEFAULT_FISH_FEEL: FishFeelConfig = {
  speciesId: 'sweetfish',
  shadowTier: 'small',
  reelRate: 0.78,
  decayRate: 0.78,
  safeZoneWidth: 0.34,
  burstIntervalSec: null,
  burstDurationSec: 0,
  burstForce: 0,
};

export function fishFeelFor(speciesId: string): FishFeelConfig {
  return FISH_FEEL[speciesId] ?? DEFAULT_FISH_FEEL;
}

/** 稀有鱼：受「夜钓灵感」Buff 与水母石盆增益影响。 */
export const RARE_FISH_IDS: ReadonlySet<string> = new Set([
  'moon_jelly',
  'star_tuna',
  'pearl_shell',
  'frost_plume',
]);

export const BURST_WARNING_SECONDS = 0.35;

/** 雪山近海浮标区：漂流瓶第 3 封与隐藏鱼「霜羽游鱼」的判定圆。 */
export const SNOW_BUOY_ZONE = {
  name: '雪山近海浮标区',
  x: -10,
  z: -172,
  radius: 42,
} as const;

export function isInsideSnowBuoyZone(x: number, z: number): boolean {
  return Math.hypot(x - SNOW_BUOY_ZONE.x, z - SNOW_BUOY_ZONE.z) <= SNOW_BUOY_ZONE.radius;
}

// --------------------------------------------------------------- homestead ---
export interface HomesteadSynergyState {
  hasNightLantern: boolean;
  hasWestRainLantern: boolean;
  canForecastWeather: boolean;
  rareFishBonus: number;
  marketTipMultiplier: number;
  autoWaterCount: number;
  activeThemes: string[];
}

export interface HomesteadThemeConfig {
  id: string;
  name: string;
  /** 主题核心摆件。 */
  anchorDecor: DecorId;
  /** 与核心摆件搭配的任意一件即可激活。 */
  partners: DecorId[];
  dialogue: string;
}

export const HOMESTEAD_THEMES: HomesteadThemeConfig[] = [
  {
    id: 'seabreeze_picnic',
    name: '海风野餐角',
    anchorDecor: 'picnic_blanket',
    partners: ['flower_arch', 'stone_lantern'],
    dialogue: '野餐垫铺在草地上，茶壶还温着，海风把花架上的花瓣吹到了杯沿。',
  },
];

/** 西侧锚点：雨夜石灯笼线索使用。 */
export const WEST_DECOR_ANCHOR_IDS: ReadonlySet<string> = new Set([
  'north_west',
  'south_west',
  'well_side',
  'gate_path',
]);

export const HOMESTEAD_SYNERGY = {
  rareFishBonusJellyPond: 0.15,
  marketTipFlowerArch: 1.1,
  windchimeAutoWater: 2,
} as const;

// ------------------------------------------------------------------ visits ---
export interface NpcVisitPlan {
  npcId: NPCId;
  targetAnchorId: string;
  targetX: number;
  targetZ: number;
  targetHeading: number;
  themeId: string;
  dialogueKey: string;
  dialogue: string;
  giftItem: string;
  giftLabel: string;
  day: number;
}

export const VISIT_GIFT_POOL: { item: string; label: string }[] = [
  { item: 'seed:sky_lotus', label: '1 颗天空星铃花种子' },
  { item: 'seed:glow_melon', label: '1 颗萤火瓜种子' },
  { item: 'crop:frost_mint', label: '1 份工坊香料 · 霜雪薄荷' },
];

export const NPC_VISIT_LINES: Record<NPCId, string> = {
  okusu: '古樟说，今天风里的味道像一场慢下来的野餐。',
  aoi: '我在花架边闻到了草莓与海盐，忍不住就走过来了。',
  nami: '这个角落很适合摆一张小凳，钓完鱼回来坐坐。',
  shiro: '风向标转得很稳，明天也许是个适合出海的好天气。',
  tomo: '灯塔望过来时，这里像一小盏留在草地上的灯。',
  mugi: '我带了刚烤好的小圆面包，配你农庄的果酱刚刚好。',
  guyu: '把钟楼的节奏放慢一点，坐在这里听风也很准点。',
  qinghe: '这块野餐垫像一页摊开的绘本，风一吹就翻到最甜的那页。',
  doudou: '哇，这就是你的农庄吗？我要在信里把这里画下来！',
};

// ------------------------------------------------------------- bottle quests -
export type BottleQuestStatus = 'unread' | 'active' | 'completed';

export type BottleQuestCondition =
  | 'station_dusk_photo'
  | 'rain_west_lantern'
  | 'snow_buoy_catch'
  | 'campfire_fish_dish'
  | 'market_special_order';

export interface BottleQuestConfig {
  bottleId: string;
  /** 对应 v08 的 0 ~ 4 封信件索引。 */
  letterIndex: number;
  title: string;
  poeticHint: string;
  stampName: string;
  condition: BottleQuestCondition;
  rewardGold?: number;
  unlockDecorId?: DecorId;
  unlockFishId?: FishId;
  unlockRecipeId?: string;
  keeperLine: string;
}

export const BOTTLE_QUESTS: BottleQuestConfig[] = [
  {
    bottleId: 'bottle_01',
    letterIndex: 0,
    title: '落日把车站的影子拉得很长',
    poeticHint: '黄昏时分，去龙猫车站留下一张橘色的照片。',
    stampName: '橘色站台',
    condition: 'station_dusk_photo',
    rewardGold: 80,
    keeperLine: '原来你也看见了那班没有时刻表的列车。',
  },
  {
    bottleId: 'bottle_02',
    letterIndex: 1,
    title: '雨夜听风，西边点一盏石灯',
    poeticHint: '下雨时，让庭院西侧的石灯笼替归航的船亮着。',
    stampName: '雨夜归灯',
    condition: 'rain_west_lantern',
    unlockRecipeId: 'starlight_fish_soup',
    keeperLine: '灯亮着，海就不会把人送错方向。',
  },
  {
    bottleId: 'bottle_03',
    letterIndex: 2,
    title: '雪山脚下的浮标在冰水里发光',
    poeticHint: '驶向雪山近海浮标，在浮标旁钓起一尾鱼。',
    stampName: '霜羽浮标',
    condition: 'snow_buoy_catch',
    unlockFishId: 'frost_plume',
    keeperLine: '那只发光的旧朋友，终于又有人陪它说话了。',
  },
  {
    bottleId: 'bottle_04',
    letterIndex: 3,
    title: '天擦黑时，在海边煮一锅热汤',
    poeticHint: '黄昏或夜晚，在篝火旁享用一份热腾腾的鱼类料理。',
    stampName: '篝火暖汤',
    condition: 'campfire_fish_dish',
    unlockDecorId: 'drift_windchime',
    keeperLine: '汤滚起来的时候，风真的没那么凉了。',
  },
  {
    bottleId: 'bottle_05',
    letterIndex: 4,
    title: '星风市集最热闹的那天',
    poeticHint: '在星风市集日，把一份海鲜特单端给岛民。',
    stampName: '风屿晴航',
    condition: 'market_special_order',
    rewardGold: 260,
    keeperLine: '海与田的味道都端上桌了，这座岛就真的活过来了。',
  },
];

export const BOTTLE_QUEST_IDS = BOTTLE_QUESTS.map((quest) => quest.bottleId);

export function bottleQuestById(id: string): BottleQuestConfig | null {
  return BOTTLE_QUESTS.find((quest) => quest.bottleId === id) ?? null;
}

export function bottleQuestForLetter(index: number): BottleQuestConfig | null {
  return BOTTLE_QUESTS.find((quest) => quest.letterIndex === index) ?? null;
}

export interface BottleQuestReward {
  gold?: number;
  decorId?: DecorId;
  fishId?: FishId;
  recipeId?: string;
  stampName: string;
}

export const KEEPER_LETTER = {
  title: '上一位守岛人的回信',
  body:
    '谢谢你替我把风屿的灯一盏盏点亮。车站的黄昏、雨夜的石头灯、雪山下的旧浮标、篝火边的热汤、还有市集上飘得很远的海鲜香—— ' +
    '它们本来只是我一个人的记忆，如今变成了你也会记得的日常。风屿交给你，我很放心。下次涨潮时，也许我会坐在某只漂流瓶里回来看看。',
} as const;

// ---------------------------------------------------------------- characters -
export const V09_TIME_LABELS: Record<TimeOfDay, string> = {
  DAWN: '晨曦',
  NOON: '晴昼',
  GOLDEN: '金昏',
  NIGHT: '星夜',
};

/** 判定「雨天」的天气集合：现有天气栈里的太阳雨承担雨夜语义。 */
export const RAIN_WEATHERS: ReadonlySet<WeatherType> = new Set<WeatherType>(['SUNSHOWER']);
