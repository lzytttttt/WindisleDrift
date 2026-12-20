import type { NPCId } from '../npc/NPCTypes';
import type { WeatherType } from '../core/types';
import {
  DECOR_IDS,
  DECOR_ITEMS,
  FISH_SPECIES,
  isDecorId,
  isFishId,
  type DecorId,
  type FishId,
} from './v08Config';

/** v0.7 「晴风小农庄」：作物、商店、订单、农田网格与农庄坐标的单一配置源。 */

export type CropId =
  | 'turnip'
  | 'dewberry'
  | 'frost_mint'
  | 'glow_melon'
  | 'sunflower'
  | 'sky_lotus';

export const CROP_IDS: CropId[] = [
  'turnip',
  'dewberry',
  'frost_mint',
  'glow_melon',
  'sunflower',
  'sky_lotus',
];

export type ArtisanId = 'berry_jam' | 'mint_tea' | 'melon_nectar';

export interface CropDef {
  id: CropId;
  name: string;
  seedPrice: number;
  sellPrice: number;
  matureDays: number;
  /** Star berry bushes keep producing: days from harvest to the next ripe fruit. */
  regrowDays?: number;
  seedColor: number;
  leafColor: number;
  accentColor: number;
  description: string;
  trait: string;
  artisanOutput?: ArtisanId;
}

export const CROPS: Record<CropId, CropDef> = {
  turnip: {
    id: 'turnip',
    name: '晴风小萝卜',
    seedPrice: 15,
    sellPrice: 38,
    matureDays: 1,
    seedColor: 0xf6e8bb,
    leafColor: 0x5c9e4c,
    accentColor: 0xfff8ec,
    description: '白胖圆润的小萝卜，缨子在风里轻轻摇。',
    trait: '新手快速回本 · 第 2 天清晨就能收获',
  },
  dewberry: {
    id: 'dewberry',
    name: '星露草莓',
    seedPrice: 40,
    sellPrice: 45,
    matureDays: 2,
    regrowDays: 2,
    seedColor: 0xd8505a,
    leafColor: 0x4d8f48,
    accentColor: 0xe8454f,
    description: '挂满朱红草莓的小灌木，小葵最喜欢。',
    trait: '成熟后每 2 天可重复采摘，永不枯萎',
    artisanOutput: 'berry_jam',
  },
  frost_mint: {
    id: 'frost_mint',
    name: '霜雪薄荷',
    seedPrice: 35,
    sellPrice: 85,
    matureDays: 2,
    seedColor: 0xa8e9df,
    leafColor: 0x78c9bc,
    accentColor: 0xd9fffb,
    description: '晶莹淡青的薄荷叶，碰一下指尖都带着凉意。',
    trait: '太阳雨或山雾天气生长额外 +1 天',
    artisanOutput: 'mint_tea',
  },
  glow_melon: {
    id: 'glow_melon',
    name: '萤火瓜',
    seedPrice: 60,
    sellPrice: 155,
    matureDays: 3,
    seedColor: 0xffc45c,
    leafColor: 0x5d9a54,
    accentColor: 0xffdf8a,
    description: '圆滚滚的暖金色小灯笼瓜，夜里会温柔发光。',
    trait: '金昏与星夜散发暖光，可加工萤火蜜露',
    artisanOutput: 'melon_nectar',
  },
  sunflower: {
    id: 'sunflower',
    name: '海风向日葵',
    seedPrice: 55,
    sellPrice: 145,
    matureDays: 3,
    seedColor: 0xffd45a,
    leafColor: 0x61994a,
    accentColor: 0xffc83d,
    description: '高挑明黄的大花盘，会一整天追随太阳。',
    trait: '花盘实时朝向太阳，NPC 订单回报高',
  },
  sky_lotus: {
    id: 'sky_lotus',
    name: '天空星铃花',
    seedPrice: 120,
    sellPrice: 340,
    matureDays: 4,
    seedColor: 0xbfe8ff,
    leafColor: 0x8fd7c8,
    accentColor: 0xfff0aa,
    description: '淡青金透明的莲瓣，风一过就响起极轻的风铃。',
    trait: '稀有终局作物 · 成熟后微风自带五声音阶风铃',
  },
};

export interface ArtisanDef {
  id: ArtisanId;
  name: string;
  input: CropId;
  sellPrice: number;
  description: string;
}

export const ARTISAN: Record<ArtisanId, ArtisanDef> = {
  berry_jam: {
    id: 'berry_jam',
    name: '星露草莓酱',
    input: 'dewberry',
    sellPrice: 110,
    description: '把星露草莓慢慢熬成一小罐夏天。',
  },
  mint_tea: {
    id: 'mint_tea',
    name: '暖雪薄荷茶',
    input: 'frost_mint',
    sellPrice: 190,
    description: '雪山薄荷与蜂蜜的暖香，白羽会喜欢。',
  },
  melon_nectar: {
    id: 'melon_nectar',
    name: '萤火蜜露',
    input: 'glow_melon',
    sellPrice: 320,
    description: '装着萤火瓜暖光的金色蜜露，灯叔最爱的夜灯。',
  },
};

export type FarmItemId = CropId | ArtisanId | FishId;

export interface CropShopEntry {
  kind: 'seed';
  cropId: CropId;
  id: string;
  name: string;
  price: number;
  description: string;
  /** Rare seeds appear after 50 % exploration or a sky-island visit. */
  needsSkyDiscovery?: boolean;
}

export interface UpgradeShopEntry {
  kind: 'upgrade';
  id: 'sprinkler' | 'scarecrow' | 'artisan_table' | 'expand24' | 'paint_sunflower' | 'paint_sakura';
  name: string;
  price: number;
  description: string;
  limit?: number;
}

export interface DecorShopEntry {
  kind: 'decor';
  decorId: DecorId;
  id: string;
  name: string;
  price: number;
  description: string;
  needsMoonJelly?: boolean;
  unlockOnly?: boolean;
}

export type ShopEntry = CropShopEntry | UpgradeShopEntry | DecorShopEntry;

export const FARM_SHOP_ENTRIES: ShopEntry[] = [
  ...CROP_IDS.map((cropId): CropShopEntry => {
    const crop = CROPS[cropId];
    return {
      kind: 'seed',
      cropId,
      id: `seed_${cropId}`,
      name: `${crop.name}种子`,
      price: crop.seedPrice,
      description: crop.description,
      needsSkyDiscovery: cropId === 'sky_lotus',
    };
  }),
  {
    kind: 'upgrade',
    id: 'sprinkler',
    name: '自动旋转木质洒水器',
    price: 220,
    description: '每天清晨旋转喷水，自动浇灌周围 3×3 田块。',
    limit: 2,
  },
  {
    kind: 'upgrade',
    id: 'scarecrow',
    name: '芜菁头稻草人',
    price: 180,
    description: '可爱地站在农庄中央，成熟作物有 25% 机会触发金星大丰收。',
    limit: 1,
  },
  {
    kind: 'upgrade',
    id: 'artisan_table',
    name: '花果酱与暖茶手工坊',
    price: 320,
    description: '投入 1 份作物，次日清晨变成高價手工特产。',
    limit: 1,
  },
  {
    kind: 'upgrade',
    id: 'expand24',
    name: '东侧梯田扩建',
    price: 450,
    description: '解锁东侧 2×4 共 8 块新田，并点亮一排暖光农庄串灯。',
    limit: 1,
  },
  {
    kind: 'upgrade',
    id: 'paint_sunflower',
    name: '田园限定涂装「向日葵田园号」',
    price: 380,
    description: '暖鹅黄 + 森林绿格纹，车尾挂一只小草编篮。',
  },
  {
    kind: 'upgrade',
    id: 'paint_sakura',
    name: '田园限定涂装「星露樱草号」',
    price: 520,
    description: '淡樱粉 + 奶油白梦幻涂装，行驶时零星飘落小花瓣。',
  },
  ...DECOR_IDS.map((decorId): DecorShopEntry => {
    const decor = DECOR_ITEMS[decorId];
    return {
      kind: 'decor',
      decorId,
      id: `decor_${decorId}`,
      name: decor.name,
      price: decor.price,
      description: decor.description,
      needsMoonJelly: decor.needsMoonJelly,
      unlockOnly: decor.unlockOnly,
    };
  }),
];

export const PAINT_SKIN_IDS = {
  paint_sunflower: 'sunflower_field',
  paint_sakura: 'sakura_primrose',
} as const;

// ---------------------------------------------------------------- layout ---
export const FARM_LAYOUT = {
  /** v1.0 黄金三角：农田微东移 0.5m，给西侧操作带留出宽敞通道。 */
  centerX: 31.5,
  centerZ: 10,
  cols: 6,
  rows: 4,
  pitch: 2.55,
  plotSize: 2.2,
  initialCols: 4,
  entrance: { x: 22.45, z: 10.0 },
  well: { x: 22.2, z: 5.2 },
  shippingBin: { x: 22.2, z: 13.8 },
  farmSign: { x: 22.2, z: 7.8 },
  restSign: { x: 17.8, z: 1.4 },
  scarecrow: { x: 31.5, z: 4.1 },
  artisanTable: { x: 19.6, z: 6.6 },
  sprinklers: [
    { x: 0, z: 0 },
    { x: 0, z: 0 },
  ],
  entranceRadius: 6.2,
  interactRadius: 3.4,
  cameraHeight: 17.2,
  cameraDistance: 19.4,
  cameraPitchDeg: 42,
} as const;

export const GRID_ORIGIN_X = FARM_LAYOUT.centerX - ((FARM_LAYOUT.cols - 1) * FARM_LAYOUT.pitch) / 2;
export const GRID_ORIGIN_Z = FARM_LAYOUT.centerZ - ((FARM_LAYOUT.rows - 1) * FARM_LAYOUT.pitch) / 2;

export interface PlotLayout {
  index: number;
  col: number;
  row: number;
  x: number;
  z: number;
  initial: boolean;
}

export const FARM_PLOTS: PlotLayout[] = Array.from({ length: FARM_LAYOUT.cols * FARM_LAYOUT.rows }, (_, index) => {
  const col = index % FARM_LAYOUT.cols;
  const row = Math.floor(index / FARM_LAYOUT.cols);
  return {
    index,
    col,
    row,
    x: GRID_ORIGIN_X + col * FARM_LAYOUT.pitch,
    z: GRID_ORIGIN_Z + row * FARM_LAYOUT.pitch,
    initial: col < FARM_LAYOUT.initialCols,
  };
});

export const INITIAL_PLOT_INDICES = FARM_PLOTS.filter((plot) => plot.initial).map((plot) => plot.index);
export const EXTENSION_PLOT_INDICES = FARM_PLOTS.filter((plot) => !plot.initial).map((plot) => plot.index);

export const FARM_BOUNDS = {
  minX: GRID_ORIGIN_X - 2.7,
  maxX: GRID_ORIGIN_X + (FARM_LAYOUT.cols - 1) * FARM_LAYOUT.pitch + 2.7,
  minZ: GRID_ORIGIN_Z - 2.7,
  maxZ: GRID_ORIGIN_Z + (FARM_LAYOUT.rows - 1) * FARM_LAYOUT.pitch + 2.7,
} as const;

export function isInsideFarm(x: number, z: number, margin = 0): boolean {
  return (
    x > FARM_BOUNDS.minX - margin &&
    x < FARM_BOUNDS.maxX + margin &&
    z > FARM_BOUNDS.minZ - margin &&
    z < FARM_BOUNDS.maxZ + margin
  );
}

export const FARM_SPRINKLER_ANCHORS = [
  { x: GRID_ORIGIN_X + FARM_LAYOUT.pitch * 1.5, z: GRID_ORIGIN_Z + FARM_LAYOUT.pitch * 1.5 },
  { x: GRID_ORIGIN_X + FARM_LAYOUT.pitch * 3.5, z: GRID_ORIGIN_Z + FARM_LAYOUT.pitch * 1.5 },
] as const;

export const SPRINKLER_RADIUS = 3.9;
export const SPRINKLER_COVERAGE = 8;

export function plotCenter(index: number): { x: number; z: number; col: number; row: number } {
  const plot = FARM_PLOTS[index] ?? FARM_PLOTS[0];
  return { x: plot.x, z: plot.z, col: plot.col, row: plot.row };
}

export function plotIndexAt(x: number, z: number, maxDistance = 2.2): number {
  let best = -1;
  let bestDist = maxDistance;
  for (const plot of FARM_PLOTS) {
    const d = Math.hypot(plot.x - x, plot.z - z);
    if (d < bestDist) {
      best = plot.index;
      bestDist = d;
    }
  }
  return best;
}

// ------------------------------------------------------------------- NPC ---
export interface NpcFarmProfile {
  npcId: NPCId;
  name: string;
  favourites: FarmItemId[];
  greeting: string;
  giftLine: string;
}

export const NPC_FARM_PROFILES: Record<NPCId, NpcFarmProfile> = {
  okusu: {
    npcId: 'okusu',
    name: '大樟伯',
    favourites: ['glow_melon', 'turnip'],
    greeting: '古樟的叶影里，好像飘来一点瓜果的甜香。',
    giftLine: '你送来两颗天空星铃花种子。古樟说，等花开时记得回来听风。',
  },
  aoi: {
    npcId: 'aoi',
    name: '小葵',
    favourites: ['dewberry', 'sunflower', 'jade_shrimp'],
    greeting: '你要看看花海边的种子和小工坊吗？',
    giftLine: '我们是挚友啦！全店种子都给你打八折，别客气。',
  },
  nami: {
    npcId: 'nami',
    name: '波叔',
    favourites: ['turnip', 'berry_jam', 'sweetfish'],
    greeting: '田里的水声，比溪谷的鱼漂还让人安心。',
    giftLine: '溪谷引水竹渠修通啦，每天清晨会替你浇上几块田。',
  },
  shiro: {
    npcId: 'shiro',
    name: '白羽',
    favourites: ['frost_mint', 'mint_tea', 'pearl_shell'],
    greeting: '雪顶的风向变了，明天大概会是好天气。',
    giftLine: '我在农庄立起了黄铜天气风向标，随时能看明日天气预报。',
  },
  tomo: {
    npcId: 'tomo',
    name: '灯叔',
    favourites: ['sunflower', 'melon_nectar', 'star_tuna', 'moon_jelly'],
    greeting: '灯塔的灯油里，好像也掺了一点花香。',
    giftLine: '海鸥号装上了彩虹洒水喷雾。路过农庄按 E 鸣笛，就能浇湿一片田。',
  },
  // ---- v1.3 Windisle Town residents --------------------------------------
  mugi: {
    npcId: 'mugi',
    name: '麦穗',
    favourites: ['dewberry', 'berry_jam', 'sunflower'],
    greeting: '刚出炉的面包香里，好像混进了你车上的果香。',
    giftLine: '我们是挚友啦！送你 2 颗星露草莓种子，回去种一小片甜津津的夏天吧。',
  },
  guyu: {
    npcId: 'guyu',
    name: '谷雨',
    favourites: ['frost_mint', 'mint_tea', 'turnip'],
    greeting: '钟楼刚敲过整点，你车顶的篮子里装着什么好东西？',
    giftLine: '谢谢你常来听钟声。这 2 颗霜雪薄荷种子，是钟楼窗台上晒过太阳的。',
  },
  qinghe: {
    npcId: 'qinghe',
    name: '青禾',
    favourites: ['sunflower', 'sky_lotus', 'dewberry'],
    greeting: '书页里的干花，好像和你带来的花是同一个季节的。',
    giftLine: '这 2 颗海风向日葵种子送给你，等花开时，记得载一车阳光来书店。',
  },
  doudou: {
    npcId: 'doudou',
    name: '豆豆',
    favourites: ['turnip', 'glow_melon', 'sweetfish'],
    greeting: '哇，是海鸥号！车顶的农产篮是要送到小镇哪一户呀？',
    giftLine: '你是我最好的大朋友！这 1 颗萤火瓜种子是我攒下来的，送给你！',
  },
};

export function itemName(id: FarmItemId): string {
  if (id in CROPS) return CROPS[id as CropId].name;
  if (isFishId(id)) return FISH_SPECIES[id].name;
  const artisan = ARTISAN[id as ArtisanId];
  return artisan?.name ?? id;
}

export function itemSellPrice(id: FarmItemId): number {
  if (id in CROPS) return CROPS[id as CropId].sellPrice;
  if (isFishId(id)) return FISH_SPECIES[id].sellPrice;
  return ARTISAN[id as ArtisanId]?.sellPrice ?? 0;
}

export function isCropId(id: string): id is CropId {
  return id in CROPS;
}

export function isArtisanId(id: string): id is ArtisanId {
  return id in ARTISAN;
}

export function isFarmItemId(id: string): id is FarmItemId {
  return isCropId(id) || isArtisanId(id) || isFishId(id);
}

export function isDecorItemId(id: string): id is DecorId {
  return isDecorId(id);
}

// --------------------------------------------------------------- save types -
export interface FarmPlotState {
  index: number;
  unlocked: boolean;
  tilled: boolean;
  watered: boolean;
  cropId: CropId | null;
  growthDays: number;
  mature: boolean;
  golden: boolean;
  /** v1.4 风土：收获消耗、休耕恢复的 20–100 活力。 */
  vitality: number;
  /** 上一季收获的作物，用于判断轮作；休耕不会清空。 */
  lastCropId: CropId | null;
  /** 本季「浇水后真正生长过夜」的夜晚数，用于计算细心照料分。 */
  careDays: number;
}

export interface DailyOrder {
  id: string;
  npcId: NPCId;
  itemId: FarmItemId;
  quantity: number;
  rewardCoins: number;
  accepted: boolean;
  completed: boolean;
}

export interface FarmUpgrades {
  expanded24: boolean;
  sprinklerCount: number;
  scarecrow: boolean;
  artisanTable: boolean;
}

export interface FarmSaveData {
  day: number;
  tomorrowWeather: WeatherType;
  coins: number;
  plots: FarmPlotState[];
  seeds: Record<string, number>;
  crops: Record<string, number>;
  artisan: Record<string, number>;
  shippingBin: Record<string, number>;
  artisanQueue: { inputId: string; outputId: string }[];
  upgrades: FarmUpgrades;
  npcHearts: Record<string, number>;
  dailyOrders: DailyOrder[];
  discoveredCrops: CropId[];
  /** One-shot 3-heart keepsakes. Derived rewards (canal/vane/spray) read the hearts. */
  npcGiftsClaimed: string[];
}

export interface DailySummaryLine {
  itemId: FarmItemId;
  quantity: number;
  coins: number;
}

export interface ArtisanSummaryLine {
  inputId: FarmItemId;
  outputId: ArtisanId;
  quantity: number;
  /** v1.4：小匠星额外产出的份数（无额外产出时省略）。 */
  bonus?: number;
}

export interface DailySummaryData {
  day: number;
  shippingLines: DailySummaryLine[];
  shippingTotal: number;
  artisanLines: ArtisanSummaryLine[];
  todayWeather: WeatherType;
  tomorrowWeather: WeatherType;
  matureCount: number;
  coinsAfter: number;
  source: 'sleep' | 'natural';
  /** v1.4：本日清晨通过休耕 / 自然恢复的田块数。 */
  soilRecovered?: number;
  /** v1.4：由 GameplayCoordinator 追加的灵芽 / 风土记事。 */
  homesteadNotes?: string[];
}

export const FORECAST_WEIGHTS: { weather: WeatherType; weight: number }[] = [
  { weather: 'CLEAR', weight: 55 },
  { weather: 'SUNSHOWER', weight: 25 },
  { weather: 'MISTY', weight: 12 },
  { weather: 'AURORA', weight: 8 },
];

export const FARM_COLORS = {
  grass: 0x7eb65d,
  grassLocked: 0x8dbd6d,
  tilled: 0x7a5137,
  tilledDry: 0x8a5c3d,
  watered: 0x4f3324,
  golden: 0xffd66b,
  wood: 0xb8875a,
  woodDark: 0x8b5d38,
  stone: 0xc8c5b8,
  stoneDark: 0xa6a397,
  cream: 0xfff2d9,
  red: 0xd9534f,
  roof: 0xb64a3e,
  leaf: 0x5c9e4c,
  brass: 0xd9a74a,
} as const;
