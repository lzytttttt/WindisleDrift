import type { NPCId } from '../npc/NPCTypes';

/** v0.6 art-system constants and the five-resident storybook catalogue. */
export const V06_ART = {
  defaultPaperGrain: 0.06,
  maxPaperGrain: 0.18,
  portraitSize: 512,
  keyArt: 'assets/promo/windisle_key_art.webp',
  ogImage: 'assets/promo/og-image.jpg',
} as const;

export interface ResidentCard {
  id: NPCId;
  name: string;
  role: string;
  region: string;
  visitHint: string;
  blurb: string;
  questId?: string;
  questTitle: string;
}

export const NPC_RESIDENTS: ResidentCard[] = [
  {
    id: 'okusu',
    name: '大樟伯',
    role: '林间车站守望灵',
    region: '晴风林口 · 古樟树下',
    visitHint: '去林间车站的古樟树下拜访',
    blurb: '古樟的叶子会替整座岛说话，他听得懂每一阵风带来的消息。',
    questId: 'sea_reply',
    questTitle: '跨海回信',
  },
  {
    id: 'aoi',
    name: '小葵',
    role: '花海磨坊姑娘',
    region: '风吹花海 · 风车磨坊',
    visitHint: '去花海风车旁拜访',
    blurb: '花篮里装着整个夏天，也装着寄往雪山的一点点心意。',
    questId: 'flower_mail',
    questTitle: '盛夏花信',
  },
  {
    id: 'nami',
    name: '波叔',
    role: '溪谷垂钓老翁',
    region: '雾溪谷 · 石拱桥边',
    visitHint: '去溪谷石拱桥边拜访',
    blurb: '浮漂一动，整条溪谷都会安静下来。他知道浅海铁轨尽头的老站牌。',
    questTitle: '溪谷潮声',
  },
  {
    id: 'shiro',
    name: '白羽',
    role: '雪山观测员',
    region: '白雪云顶 · 观雪台',
    visitHint: '去雪山云顶的观雪台拜访',
    blurb: '盘山道上的红白木桩都是他一根根立起来的，雪夜里替车灯指路。',
    questId: 'snow_bell',
    questTitle: '雪顶钟声',
  },
  {
    id: 'tomo',
    name: '灯叔',
    role: '灯塔守塔人',
    region: '星潮孤岛 · 红白灯塔',
    visitHint: '去星潮孤岛的灯塔拜访',
    blurb: '灯塔亮了很久，如今多了橘猫小柑，还有偶尔循着光路过的旅人。',
    questId: 'sea_reply',
    questTitle: '跨海回信',
  },
  // ---- v1.3 Windisle Town residents --------------------------------------
  {
    id: 'mugi',
    name: '麦穗',
    role: '小镇面包师',
    region: '晴风小镇 · 麦穗面包房',
    visitHint: '去晴风小镇的面包房前拜访',
    blurb: '天还没亮，面包房的烟囱就先醒了。她总说，刚出炉的面包要配着海风吃才最香。',
    questTitle: '麦香晨钟',
  },
  {
    id: 'guyu',
    name: '谷雨',
    role: '钟楼修缮匠',
    region: '晴风小镇 · 钟楼镇公所',
    visitHint: '去晴风小镇的钟楼广场拜访',
    blurb: '小镇钟楼的每一枚齿轮都由他亲手校准。钟声一响，广场上的鸽子都会慢半拍。',
    questTitle: '钟楼时光',
  },
  {
    id: 'qinghe',
    name: '青禾',
    role: '风铃书店主理人',
    region: '晴风小镇 · 风铃书店',
    visitHint: '去晴风小镇的风铃书店拜访',
    blurb: '书店门口总晾着新摘的干花，书页里夹着风屿旧地图与写给远方的明信片。',
    questTitle: '书页花信',
  },
  {
    id: 'doudou',
    name: '豆豆',
    role: '小镇邮差学徒',
    region: '晴风小镇 · 喷泉广场',
    visitHint: '去晴风小镇的喷泉广场拜访',
    blurb: '背着几乎比自己还大的信袋，他记得岛上每位居民的门牌，也记得每一封没寄出的问候。',
    questTitle: '小小邮差',
  },
];

/** New v1.3 residents ship hand-drawn local SVG portraits; legacy five keep WebP. */
const PORTRAIT_SVG_IDS: ReadonlySet<string> = new Set(['mugi', 'guyu', 'qinghe', 'doudou']);

export function portraitUrl(id: NPCId): string {
  const base = import.meta.env.BASE_URL || './';
  const prefix = base.endsWith('/') ? base : `${base}/`;
  const ext = PORTRAIT_SVG_IDS.has(id) ? 'svg' : 'webp';
  return `${prefix}assets/portraits/${encodeURIComponent(id)}.${ext}`;
}
