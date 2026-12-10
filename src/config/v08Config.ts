import type { TimeOfDay, WeatherType } from '../core/types';

/** v0.8 「溪海垂钓 × 晴风市集」的单一配置源。 */

export type FishingZone = 'creek' | 'shallows' | 'ocean' | 'island';

export type FishId =
  | 'sweetfish'
  | 'jade_shrimp'
  | 'moon_jelly'
  | 'star_tuna'
  | 'pearl_shell'
  | 'frost_plume'
  | 'lore_bottle';

export interface FishDef {
  id: FishId;
  name: string;
  /** 每种水域的相对权重；0 表示不会在该水域出现。 */
  zoneWeights: Partial<Record<FishingZone, number>>;
  sellPrice: number;
  lengthMinCm: number;
  lengthMaxCm: number;
  description: string;
  trait: string;
  /** 可选出现时段。缺省表示全天。 */
  times?: TimeOfDay[];
  /** 特定天气提升权重（太阳雨等）。 */
  weatherBoost?: { weather: WeatherType; multiplier: number };
  /** 漂流瓶彩蛋，不参与普通鱼类权重。 */
  bottle?: boolean;
}

export const FISH_SPECIES: Record<FishId, FishDef> = {
  sweetfish: {
    id: 'sweetfish',
    name: '溪谷银香鱼',
    zoneWeights: { creek: 46, shallows: 4 },
    sellPrice: 42,
    lengthMinCm: 18,
    lengthMaxCm: 32,
    description: '通体泛着微青银光的小鱼，鳞片像被溪水磨亮的月牙。',
    trait: '林雾溪谷的常客，波叔最爱的下酒小鱼。',
  },
  jade_shrimp: {
    id: 'jade_shrimp',
    name: '翡翠河虾',
    zoneWeights: { creek: 24, shallows: 18, island: 6 },
    sellPrice: 50,
    lengthMinCm: 6,
    lengthMaxCm: 12,
    description: '晶莹淡绿的小河虾，钳子上还挂着一小片水草。',
    trait: '太阳雨天咬钩率翻倍，浅海与溪谷都能遇见。',
    weatherBoost: { weather: 'SUNSHOWER', multiplier: 2 },
  },
  moon_jelly: {
    id: 'moon_jelly',
    name: '浅海月光水母',
    zoneWeights: { shallows: 10, ocean: 6, island: 4 },
    sellPrice: 125,
    lengthMinCm: 12,
    lengthMaxCm: 26,
    description: '半透明淡蓝的小水母，在桶里发出极轻的月光。',
    trait: '仅在金昏或星夜的浅海出现，可解锁月光水母小石盆。',
    times: ['GOLDEN', 'NIGHT'],
  },
  star_tuna: {
    id: 'star_tuna',
    name: '星潮蓝鳍鱼',
    zoneWeights: { ocean: 30, shallows: 2 },
    sellPrice: 160,
    lengthMinCm: 60,
    lengthMaxCm: 118,
    description: '需要开船驶出海峡才能遇见的健硕海鱼，尾鳍闪着星蓝。',
    trait: '灯叔与橘猫小柑最爱的深海馈赠。',
  },
  pearl_shell: {
    id: 'pearl_shell',
    name: '晴风珍珠贝',
    zoneWeights: { island: 26 },
    sellPrice: 210,
    lengthMinCm: 8,
    lengthMaxCm: 16,
    description: '星潮孤岛内湾的稀有贝壳，壳缝里藏着柔和的珍珠光泽。',
    trait: '高价值收藏品，只在孤岛内湾的浅水出现。',
  },
  frost_plume: {
    id: 'frost_plume',
    name: '霜羽游鱼',
    zoneWeights: { ocean: 0 },
    sellPrice: 280,
    lengthMinCm: 72,
    lengthMaxCm: 126,
    description: '鳞片像霜一样薄而透明，尾鳍拖着一缕会发光的雪羽。',
    trait: '守岛人留下的隐藏鱼种，只在雪山近海浮标区出现。',
  },
  lore_bottle: {
    id: 'lore_bottle',
    name: '旧时代漂流瓶',
    zoneWeights: {},
    sellPrice: 30,
    lengthMinCm: 20,
    lengthMaxCm: 26,
    description: '一只被海风磨得温润的玻璃瓶，里面卷着旧时代的信。',
    trait: '全海域随机出现，共有 5 封岛屿往事信件。',
    bottle: true,
  },
};

export const FISH_IDS: FishId[] = [
  'sweetfish',
  'jade_shrimp',
  'moon_jelly',
  'star_tuna',
  'pearl_shell',
  'frost_plume',
  'lore_bottle',
];

export const FISHABLE_IDS: FishId[] = [
  'sweetfish',
  'jade_shrimp',
  'moon_jelly',
  'star_tuna',
  'pearl_shell',
];

export interface BottleLetter {
  index: number;
  title: string;
  from: string;
  body: string;
}

export const BOTTLE_LETTERS: BottleLetter[] = [
  {
    index: 0,
    title: '第一封信 · 龙猫车站的旧木梁',
    from: '一位无名的木匠',
    body: '我们把古樟下那根弯木梁立起来的时候，整座山谷都听见了风铃。火车还没通，可孩子们已经每天来站台等。若你读到这封信，替我再听一次列车进站前的三声风。',
  },
  {
    index: 1,
    title: '第二封信 · 浅海铁轨通向哪里',
    from: '浅海电车的首任司机',
    body: '退潮时，铁轨会浮出一半，像一条银色的鱼脊。有人问我它通向哪里，我说通向黄昏。其实它只通向下一座小站，但坐在最后一节车厢里，海会替你把路延长。',
  },
  {
    index: 2,
    title: '第三封信 · 天空浮石的传说',
    from: '白羽的观测手记',
    body: '浮石并非被风托起，而是被整座岛的呼吸托起。暖气流从海面升起，像一只看不见的手。若你在云顶听见极轻的铃声，别回头，那是天空在向旅人问好。',
  },
  {
    index: 3,
    title: '第四封信 · 灯塔与小柑',
    from: '灯叔的旧便笺',
    body: '小柑今天又爬上了灯塔的旋转梯，在最高一级台阶上晒太阳。它说海上的船都太小，只有灯亮起来，才像能给它们一个家。我把这句话记下来，留给你。',
  },
  {
    index: 4,
    title: '第五封信 · 篝火旁留给明天的你',
    from: '某个在风屿停留过的旅人',
    body: '如果你正坐在篝火旁读这封信，请替我把火再拨亮一点。风屿最珍贵的不是星屑，也不是晴风币，而是你愿意停下来，看一场日落慢慢沉进海里。明天也要慢慢走。',
  },
];

export const FISHING = {
  /** 浮漂入水到真正咬钩的等待区间（秒）。 */
  waitMin: 3.5,
  waitMax: 6.5,
  /** 咬钩后的宽松收竿窗口（秒）。 */
  biteWindow: 1.8,
  /** 收线小游戏最长时长与安全区。 */
  reelMaxTime: 3.4,
  reelSafeMin: 0.28,
  reelSafeMax: 0.82,
  reelFillRate: 0.62,
  reelDrainRate: 0.06,
  bottleChance: 0.055,
  /** 岸边 / 栈桥的抛竿触发半径。 */
  shoreRadius: 9.5,
  /** 站立 / 停船上竿的速度上限。 */
  maxCastSpeed: 1.2,
} as const;

export interface FishingSpot {
  id: string;
  name: string;
  zone: FishingZone;
  x: number;
  z: number;
  castX: number;
  castZ: number;
  radius: number;
}

export const FISHING_SPOTS: FishingSpot[] = [
  {
    id: 'creek_arch',
    name: '溪谷石拱',
    zone: 'creek',
    x: -80,
    z: 13,
    castX: -82,
    castZ: 17,
    radius: 9.5,
  },
  {
    id: 'creek_upstream',
    name: '上游碧潭',
    zone: 'creek',
    x: -55,
    z: -38,
    castX: -54,
    castZ: -42,
    radius: 9.5,
  },
  {
    id: 'south_rail',
    name: '南岸浅海铁轨',
    zone: 'shallows',
    x: 43,
    z: 54,
    castX: 47,
    castZ: 61,
    radius: 10,
  },
  {
    id: 'island_pier',
    name: '星潮孤岛码头',
    zone: 'island',
    x: 45,
    z: 160,
    castX: 49,
    castZ: 164,
    radius: 9.5,
  },
  {
    id: 'island_bay',
    name: '孤岛内湾',
    zone: 'island',
    x: 34,
    z: 157,
    castX: 31,
    castZ: 153,
    radius: 9,
  },
];

export type DecorId =
  | 'flower_arch'
  | 'stone_lantern'
  | 'bunting_pole'
  | 'picnic_blanket'
  | 'mini_windmill'
  | 'jelly_pond'
  | 'drift_windchime';

export interface DecorDef {
  id: DecorId;
  name: string;
  price: number;
  description: string;
  /** 需要先钓起浅海月光水母才会在商店上架。 */
  needsMoonJelly?: boolean;
  /** 只通过剧情 / 寻宝解锁，不在普通商店出售。 */
  unlockOnly?: boolean;
}

export const DECOR_ITEMS: Record<DecorId, DecorDef> = {
  flower_arch: {
    id: 'flower_arch',
    name: '木质攀藤花架',
    price: 140,
    description: '爬满绿藤与小粉花的拱形木架，蝴蝶会绕着它打转。',
  },
  stone_lantern: {
    id: 'stone_lantern',
    name: '青苔小石灯笼',
    price: 110,
    description: '黄昏与星夜自动亮起暖橙烛火，把农庄照得温柔无比。',
  },
  bunting_pole: {
    id: 'bunting_pole',
    name: '彩旗木柱',
    price: 90,
    description: '迎风轻晃的彩色三角小旗串，随风响起布料的轻响。',
  },
  picnic_blanket: {
    id: 'picnic_blanket',
    name: '野餐布与茶具组',
    price: 160,
    description: '格纹野餐垫、木托盘与一只小茶壶，停下车就想坐上去。',
  },
  mini_windmill: {
    id: 'mini_windmill',
    name: '迷你木风向标',
    price: 180,
    description: '随风持续旋转的铜鸡小风车，还会悄悄提示明日天气。',
  },
  jelly_pond: {
    id: 'jelly_pond',
    name: '月光水母小石盆',
    price: 240,
    description: '夜里石盆中浮游着一只发光小水母，像把月光养在家里。',
    needsMoonJelly: true,
  },
  drift_windchime: {
    id: 'drift_windchime',
    name: '漂流风铃',
    price: 0,
    description: '用旧漂流瓶与海边铜管做成的风铃，清晨会替旅人浇上两块田。',
    unlockOnly: true,
  },
};

export const DECOR_IDS: DecorId[] = [
  'flower_arch',
  'stone_lantern',
  'bunting_pole',
  'picnic_blanket',
  'mini_windmill',
  'jelly_pond',
  'drift_windchime',
];

/** 普通商店可出售的基础摆件（不含寻宝解锁件）。 */
export const BASE_DECOR_IDS: DecorId[] = DECOR_IDS.filter((id) => !DECOR_ITEMS[id].unlockOnly);

export interface DecorAnchor {
  id: string;
  label: string;
  x: number;
  z: number;
  rotationY: number;
}

/**
 * v1.0 黄金三角外扩锚点：距农田边缘 >= 2.0m、距围栏 >= 1.4m、互距 >= 3.2m。
 * WEST_DECOR_ANCHOR_IDS 依赖 north_west / south_west / well_side / gate_path
 * 始终位于农庄西侧，因此旧存档里的雨夜石灯笼无需重摆。
 */
export const DECOR_ANCHORS: DecorAnchor[] = [
  { id: 'north_west', label: '西北围栏外花坪', x: 21.8, z: 2.2, rotationY: 0.5 },
  { id: 'north_east', label: '东北围栏外花海角', x: 41.2, z: 2.4, rotationY: -0.5 },
  { id: 'south_west', label: '西南围栏外草坡', x: 22.4, z: 17.8, rotationY: 2.3 },
  { id: 'south_east', label: '东南围栏外海风角', x: 41.2, z: 17.6, rotationY: -2.3 },
  { id: 'well_side', label: '小屋与工坊间的开阔坪', x: 18.6, z: 3.2, rotationY: 0.9 },
  { id: 'shipping_side', label: '出货木箱西南外', x: 19.8, z: 15.8, rotationY: -1.0 },
  { id: 'cottage_front', label: '小红屋前院休闲区', x: 17.4, z: -0.6, rotationY: 1.2 },
  { id: 'gate_path', label: '农庄入口南侧迎宾位', x: 19.4, z: 11.8, rotationY: -0.6 },
];

export const MARKET = {
  interval: 5,
  orderMultiplier: 2,
  shopDiscount: 0.85,
  name: '晴风市集日',
} as const;

export function isFishId(id: string): id is FishId {
  return id in FISH_SPECIES;
}

export function isDecorId(id: string): id is DecorId {
  return id in DECOR_ITEMS;
}

export function fishingZoneLabel(zone: FishingZone): string {
  if (zone === 'creek') return '林雾溪谷';
  if (zone === 'shallows') return '南岸浅海';
  if (zone === 'island') return '星潮孤岛内湾';
  return '远海海峡';
}

export interface FishingSaveData {
  caughtSpecies: FishId[];
  totalCaught: number;
  readBottles: number[];
  fishInventory: Record<string, number>;
}

export interface DecorSaveData {
  ownedCounts: Record<string, number>;
  placedSlots: (DecorId | null)[];
}

export function defaultFishingData(): FishingSaveData {
  return {
    caughtSpecies: [],
    totalCaught: 0,
    readBottles: [],
    fishInventory: {},
  };
}

export function defaultDecorData(): DecorSaveData {
  return {
    ownedCounts: {},
    placedSlots: DECOR_ANCHORS.map(() => null),
  };
}
