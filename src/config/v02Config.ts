import type { NPCId } from '../npc/NPCTypes';
import { TOWN_RESIDENT_SPOTS } from './v13Config';

export interface Vec2 {
  x: number;
  z: number;
}

export interface NPCDef {
  id: NPCId;
  name: string;
  subtitle: string;
  x: number;
  z: number;
  rotationY: number;
  interactRadius: number;
  hornReactRadius: number;
}

export const NPC_DEFS: NPCDef[] = [
  {
    id: 'okusu',
    name: '大樟伯',
    subtitle: '林间车站守望灵',
    x: -4.9,
    z: 4.4,
    rotationY: 0.5,
    interactRadius: 8.5,
    hornReactRadius: 15,
  },
  {
    id: 'aoi',
    name: '小葵',
    subtitle: '花海磨坊姑娘',
    x: 104.2,
    z: -3.4,
    rotationY: -2.2,
    interactRadius: 8.5,
    hornReactRadius: 15,
  },
  {
    id: 'nami',
    name: '波叔',
    subtitle: '溪谷垂钓老翁',
    x: -69.4,
    z: 7.4,
    rotationY: 2.5,
    interactRadius: 8.5,
    hornReactRadius: 15,
  },
  {
    id: 'shiro',
    name: '白羽',
    subtitle: '雪山观测员',
    x: -16.6,
    z: -121.4,
    rotationY: -0.2,
    interactRadius: 8.5,
    hornReactRadius: 15,
  },
  {
    id: 'tomo',
    name: '灯叔',
    subtitle: '灯塔守塔人',
    x: 14.6,
    z: 181.2,
    rotationY: 3.05,
    interactRadius: 8.5,
    hornReactRadius: 15,
  },
  // ---- v1.3 Windisle Town residents --------------------------------------
  {
    id: 'mugi',
    name: '麦穗',
    subtitle: '小镇面包师',
    x: TOWN_RESIDENT_SPOTS.mugi.x,
    z: TOWN_RESIDENT_SPOTS.mugi.z,
    rotationY: TOWN_RESIDENT_SPOTS.mugi.rotationY,
    interactRadius: 6.0,
    hornReactRadius: 14,
  },
  {
    id: 'guyu',
    name: '谷雨',
    subtitle: '钟楼修缮匠',
    x: TOWN_RESIDENT_SPOTS.guyu.x,
    z: TOWN_RESIDENT_SPOTS.guyu.z,
    rotationY: TOWN_RESIDENT_SPOTS.guyu.rotationY,
    interactRadius: 6.0,
    hornReactRadius: 14,
  },
  {
    id: 'qinghe',
    name: '青禾',
    subtitle: '风铃书店主理人',
    x: TOWN_RESIDENT_SPOTS.qinghe.x,
    z: TOWN_RESIDENT_SPOTS.qinghe.z,
    rotationY: TOWN_RESIDENT_SPOTS.qinghe.rotationY,
    interactRadius: 6.0,
    hornReactRadius: 14,
  },
  {
    id: 'doudou',
    name: '豆豆',
    subtitle: '小镇邮差学徒',
    x: TOWN_RESIDENT_SPOTS.doudou.x,
    z: TOWN_RESIDENT_SPOTS.doudou.z,
    rotationY: TOWN_RESIDENT_SPOTS.doudou.rotationY,
    interactRadius: 5.8,
    hornReactRadius: 14,
  },
];

export const POWER_POLE_PATH: Vec2[] = [
  { x: 0, z: 8 },
  { x: 24, z: 4 },
  { x: 52, z: 0 },
  { x: 78, z: -4 },
  { x: 96, z: -6 },
  { x: 112, z: 8 },
  { x: 120, z: 26 },
  { x: 118, z: 42 },
  { x: 105, z: 50 },
  { x: 85, z: 52 },
  { x: 65, z: 52 },
  { x: 50, z: 50 },
];

export const STATION_TIMETABLE_POS = { x: 5.35, z: 6.82 };
export const MAILBOX_POS = { x: 9.4, z: 8.4 };
export const FLOWER_SIGNPOST_POS = { x: 95.4, z: -6.6 };
export const WINDMILL_HOUSE_POS = { x: 113.6, z: -13.2 };
export const SNOW_HUT_POS = { x: -38, z: -92 };
export const TORII_POS = { x: -13.2, z: -118.6 };
export const BELL_POS = { x: -19, z: -126 };
export const WATERFALL_POS = { x: -57.8, z: -81.5 };
export const WATERWHEEL_POS = { x: -78.8, z: 8.6 };

export const RAILWAY_POINTS: Vec2[] = [
  { x: 41, z: 51 },
  { x: 45, z: 60 },
  { x: 50, z: 72 },
  { x: 55, z: 87 },
  { x: 59, z: 102 },
  { x: 61, z: 115 },
  { x: 62, z: 124 },
];

export interface PaintConfig {
  id: string;
  name: string;
  body: number;
  accent: number;
  trim: number;
  flag: number;
  description: string;
  unlockHint: string;
}

export const PAINTS: PaintConfig[] = [
  {
    id: 'classic',
    name: '经典海鸥号',
    body: 0xfff6e5,
    accent: 0xe05a47,
    trim: 0xd9a74a,
    flag: 0xffd15c,
    description: '暖奶油白船身与朱砂腰线，像一封被海风吹暖的旧信。',
    unlockHint: '初始拥有',
  },
  {
    id: 'camphor',
    name: '樟叶森绿号',
    body: 0x5a8f69,
    accent: 0xb57c4a,
    trim: 0xd8c48a,
    flag: 0x8fbf73,
    description: '森林苔绿与暖橡木棕，车顶小旗像一片刚摘下的樟叶。',
    unlockHint: '完成委托「林间花信」',
  },
  {
    id: 'snow',
    name: '晴雪冰蓝号',
    body: 0xeaf6ff,
    accent: 0x4c95e0,
    trim: 0xd7e6ef,
    flag: 0xffc6d9,
    description: '冰晶奶白与天空钴蓝，开上云顶时像一小片会呼吸的雪。',
    unlockHint: '完成委托「雪顶钟声」',
  },
  {
    id: 'adriatic',
    name: '亚得里亚红',
    body: 0xc93b32,
    accent: 0xf7e3b5,
    trim: 0xecc35c,
    flag: 0x3f7fbf,
    description: '复古深绯红配奶油金条纹，带着红猪式的海风与旧飞行梦。',
    unlockHint: '完成委托「跨海回信」',
  },
  {
    id: 'sunflower_field',
    name: '向日葵田园号',
    body: 0xf7d47a,
    accent: 0x4f7f3e,
    trim: 0xfff2d0,
    flag: 0x8fbf73,
    description: '暖鹅黄船身与森林绿格纹，车尾挂着刚从农庄编好的小草篮。',
    unlockHint: '在晴风种子与农庄工坊铺购买',
  },
  {
    id: 'sakura_primrose',
    name: '星露樱草号',
    body: 0xffd9e4,
    accent: 0xfff4e2,
    trim: 0xd8909f,
    flag: 0xffc6d9,
    description: '淡樱粉与奶油白的梦幻涂装，行驶时会零星飘落小花瓣。',
    unlockHint: '在晴风种子与农庄工坊铺购买',
  },
];

export interface DeliveryQuest {
  id: string;
  title: string;
  from: NPCId;
  to: NPCId;
  cargo: 'flower_basket' | 'lantern' | 'mailbag';
  rewardPaint: string;
  summary: string;
}

export const DELIVERY_QUESTS: DeliveryQuest[] = [
  {
    id: 'flower_mail',
    title: '林间花信',
    from: 'aoi',
    to: 'shiro',
    cargo: 'flower_basket',
    rewardPaint: 'camphor',
    summary: '把小葵的盛夏野花篮送到白雪云顶，交给观测员白羽。',
  },
  {
    id: 'snow_bell',
    title: '雪顶钟声',
    from: 'shiro',
    to: 'tomo',
    cargo: 'lantern',
    rewardPaint: 'snow',
    summary: '带着暖灯笼敲响山顶铜钟，再把雪顶的祝福送到星潮灯塔。',
  },
  {
    id: 'sea_reply',
    title: '跨海回信',
    from: 'tomo',
    to: 'okusu',
    cargo: 'mailbag',
    rewardPaint: 'adriatic',
    summary: '把灯叔的红蜡封海风邮包送回林间车站的红色邮筒或大樟伯手中。',
  },
];

export interface ShardSpot extends Vec2 {
  water?: boolean;
  yOffset?: number;
}

export const SHARD_SPOTS: ShardSpot[] = [
  { x: 20, z: 12 },
  { x: -11, z: 2 },
  { x: 5, z: 34 },
  { x: 8, z: 52 },
  { x: 86, z: 10 },
  { x: 112, z: -14 },
  { x: 127, z: 30 },
  { x: 98, z: -16 },
  { x: 40, z: 50 },
  { x: 50, z: 72, water: true },
  { x: 61, z: 112, water: true },
  { x: -60, z: 12 },
  { x: -82, z: 18 },
  { x: -58, z: -80 },
  { x: -78, z: 10 },
  { x: -94, z: 55, water: true },
  { x: -50, z: 10 },
  { x: 4, z: -28 },
  { x: 30, z: -50 },
  { x: -24, z: -84 },
  { x: -42, z: -94 },
  { x: -10, z: -118 },
  { x: -22, z: -130 },
  { x: 52, z: 150, water: true },
  { x: 46, z: 158, water: true },
  { x: 30, z: 172 },
  { x: 22, z: 182 },
  { x: 8, z: 150, water: true },
  { x: 30, z: 110, water: true },
  { x: 36, z: 132, water: true },
];

export interface ChallengeRingDef extends Vec2 {
  water?: boolean;
  yOffset?: number;
  radius?: number;
}

export interface ChallengeDef {
  id: string;
  name: string;
  color: number;
  start: Vec2;
  startRotation: number;
  unlockedBy: string;
  rings: ChallengeRingDef[];
}

export const CHALLENGES: ChallengeDef[] = [
  {
    id: 'flower_drift',
    name: '花海速降漂移线',
    color: 0xff9fc4,
    start: { x: 108, z: -4 },
    startRotation: -0.2,
    unlockedBy: 'flower_mail',
    rings: [
      { x: 112, z: 4, yOffset: 2.2 },
      { x: 118, z: 14, yOffset: 2.4 },
      { x: 123, z: 26, yOffset: 2.4 },
      { x: 120, z: 38, yOffset: 2.2 },
      { x: 110, z: 47, yOffset: 2.4 },
      { x: 96, z: 52, yOffset: 2.8 },
      { x: 80, z: 54, yOffset: 2.8 },
      { x: 64, z: 53, yOffset: 2.6 },
      { x: 50, z: 49, yOffset: 2.4 },
    ],
  },
  {
    id: 'snow_rally',
    name: '雪山盘山拉力线',
    color: 0x9fd8ff,
    start: { x: 0, z: -6 },
    startRotation: Math.PI,
    unlockedBy: 'snow_bell',
    rings: [
      { x: -10, z: -12, yOffset: 2.0, radius: 3.0 },
      { x: -2, z: -24, yOffset: 2.2, radius: 3.0 },
      { x: 15, z: -34, yOffset: 2.2 },
      { x: 30, z: -48, yOffset: 2.3 },
      { x: 40, z: -64, yOffset: 2.3 },
      { x: 18, z: -76, yOffset: 2.3 },
      { x: -14, z: -82, yOffset: 2.3 },
      { x: -38, z: -94, yOffset: 2.4 },
      { x: -9, z: -124, yOffset: 2.4, radius: 3.2 },
    ],
  },
  {
    id: 'sea_arch',
    name: '海峡跃浪穿拱线',
    color: 0xffd98a,
    start: { x: 44, z: 54 },
    startRotation: Math.PI,
    unlockedBy: 'sea_reply',
    rings: [
      { x: 48, z: 70, water: true, yOffset: 2.5, radius: 3.0 },
      { x: 50, z: 88, water: true, yOffset: 2.5, radius: 3.0 },
      { x: 52, z: 106, water: true, yOffset: 2.5, radius: 3.0 },
      { x: 52, z: 124, water: true, yOffset: 2.5, radius: 3.0 },
      { x: 52, z: 142, water: true, yOffset: 2.2, radius: 3.6 },
      { x: 44, z: 156, water: true, yOffset: 2.5, radius: 3.0 },
      { x: 32, z: 168, water: true, yOffset: 2.8, radius: 3.0 },
      { x: 22, z: 176, water: true, yOffset: 2.6, radius: 3.0 },
      { x: 18, z: 184, water: true, yOffset: 2.4, radius: 3.2 },
    ],
  },
];

export interface PostcardTarget extends Vec2 {
  yOffset?: number;
  water?: boolean;
  vehicle?: boolean;
  /** Absolute world height, used by the floating sky island. */
  absoluteY?: number;
}

export interface PostcardDef {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  targets: PostcardTarget[];
  maxDistance: number;
}

export const POSTCARDS: PostcardDef[] = [
  {
    id: 'station_wait',
    title: '林间等车',
    subtitle: '龙猫风车站',
    description: '把站台、古樟与大樟伯一起装进黄昏。',
    maxDistance: 90,
    targets: [
      { x: 3, z: 5, yOffset: 2.2 },
      { x: -4.9, z: 4.4, yOffset: 1.6 },
    ],
  },
  {
    id: 'flower_wind',
    title: '风起花海',
    subtitle: '风车与花坡',
    description: '白色风车转过山丘，花海正朝同一阵风点头。',
    maxDistance: 130,
    targets: [
      { x: 108, z: -8, yOffset: 7.5 },
      { x: 98, z: 8, yOffset: 3.0 },
    ],
  },
  {
    id: 'snow_sunrise',
    title: '雪顶日照',
    subtitle: '鸟居与云顶',
    description: '在观雪台拍下朱红鸟居与远方的整片海。',
    maxDistance: 95,
    targets: [
      { x: -13.2, z: -118.6, yOffset: 3.2 },
      { x: -19, z: -126, yOffset: 2.4 },
      { x: 8, z: -90, yOffset: 5.0 },
    ],
  },
  {
    id: 'sea_train',
    title: '浅海列车',
    subtitle: '半淹铁轨',
    description: '铁轨没入浅海，海鸥号正涉水驶向星潮驿。',
    maxDistance: 110,
    targets: [
      { x: 55, z: 87, yOffset: 0.4, water: true },
      { vehicle: true, x: 0, z: 0, yOffset: 1.2 },
    ],
  },
  {
    id: 'creek_wheel',
    title: '溪谷水车',
    subtitle: '瀑布与石拱',
    description: '雪融水从岩壁跌落，木水车在雾里慢慢转。',
    maxDistance: 105,
    targets: [
      { x: -57.8, z: -81.5, yOffset: 5.0 },
      { x: -78.8, z: 8.6, yOffset: 2.0 },
      { x: -82, z: 12, yOffset: 3.0 },
    ],
  },
  {
    id: 'island_light',
    title: '星潮灯火',
    subtitle: '红白灯塔',
    description: '灯塔把潮声一圈一圈推向远方。',
    maxDistance: 140,
    targets: [
      { x: 18, z: 188, yOffset: 11.5 },
      { x: 52, z: 150, yOffset: 2.2, water: true },
    ],
  },
  {
    id: 'sky_promise',
    title: '天空之约',
    subtitle: '浮石秘境',
    description: '站在天空浮石的草坪上，把雪山、花海与脚下的星潮孤岛一起收进画框。',
    maxDistance: 300,
    targets: [
      { x: 10, z: 95, absoluteY: 37.4 },
      { x: -10, z: -115, absoluteY: 47.0 },
      { x: 18, z: 188, absoluteY: 12.0 },
      { x: 127, z: 30, absoluteY: 12.0 },
    ],
  },
];
