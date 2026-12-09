import type { NPCId } from '../npc/NPCTypes';

/** v0.6 art-system constants and the five-resident storybook catalogue. */
export const V06_ART = {
  defaultPaperGrain: 0.09,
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
];

export function portraitUrl(id: NPCId): string {
  const base = import.meta.env.BASE_URL || './';
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}assets/portraits/${encodeURIComponent(id)}.webp`;
}
