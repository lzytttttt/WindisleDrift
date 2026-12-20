/**
 * v1.4「风土灵芽 · 庄园物语」的单一纯数据配置源。
 * 只包含常量、类型与纯函数；不依赖 three / DOM，可在 Node Vitest 中直接加载。
 */
import { CROPS, type CropId, type FarmItemId } from './v07FarmConfig';

/** v1.4 使用 v11 存档 schema（按存储结构递增，与产品版本 1.4.0 区分）。 */
export const SAVE_VERSION_V11 = 11;
export const SAVE_KEY_V11 = 'windisle_drift_save_v11';

/** 小穗的苔石花圃：农庄北侧篱笆外，处于农艺镜头上方且与田块 / 庭院锚点保持净空。 */
export const SPIRIT_HOME = { x: 28.2, z: 2.4 } as const;

// ------------------------------------------------------------------ soil ---

export type HarvestQuality = 'normal' | 'silver' | 'gold';

export const SOIL_RULES = {
  defaultVitality: 78,
  minVitality: 20,
  maxVitality: 100,
  rotationScoreBonus: 10,
  rotationVitalityGain: 8,
  careScorePerDay: 3,
  maxCareScore: 12,
  silverScore: 66,
  goldScore: 92,
  restRecovery: 6,
  untilledRecovery: 2,
  silverCoinRate: 0.15,
  goldCoinRate: 0.3,
} as const;

export const SOIL_COST: Record<CropId, number> = {
  turnip: 6,
  dewberry: 8,
  frost_mint: 9,
  glow_melon: 11,
  sunflower: 11,
  sky_lotus: 14,
};

export interface HarvestQualityEvaluation {
  grade: HarvestQuality;
  score: number;
  baseVitality: number;
  rotationBonus: number;
  careBonus: number;
  rotated: boolean;
  forcedGolden: boolean;
}

export interface SoilPlotLike {
  vitality?: number;
  lastCropId?: CropId | null;
  careDays?: number;
  golden?: boolean;
}

export function clampVitality(value: number): number {
  if (!Number.isFinite(value)) return SOIL_RULES.defaultVitality;
  return Math.min(
    SOIL_RULES.maxVitality,
    Math.max(SOIL_RULES.minVitality, Math.round(value)),
  );
}

/**
 * 风土评分的唯一实现：结算、风土页预计品级与测试都调用它。
 * 顺序：先固定「收获前」的活力 / 照料日 / 上一季作物，再由 golden 覆盖品级。
 */
export function evaluateHarvestQuality(
  plot: SoilPlotLike,
  cropId: CropId,
  goldenOverride?: boolean,
): HarvestQualityEvaluation {
  const baseVitality = clampVitality(plot.vitality ?? SOIL_RULES.defaultVitality);
  const rotated = plot.lastCropId !== null && plot.lastCropId !== undefined && plot.lastCropId !== cropId;
  const rotationBonus = rotated ? SOIL_RULES.rotationScoreBonus : 0;
  const careDays = Number.isFinite(plot.careDays) ? Math.max(0, Math.floor(plot.careDays ?? 0)) : 0;
  const careBonus = Math.min(SOIL_RULES.maxCareScore, careDays * SOIL_RULES.careScorePerDay);
  const score = baseVitality + rotationBonus + careBonus;
  const forcedGolden = goldenOverride ?? plot.golden === true;
  const grade: HarvestQuality = forcedGolden
    ? 'gold'
    : score >= SOIL_RULES.goldScore
      ? 'gold'
      : score >= SOIL_RULES.silverScore
        ? 'silver'
        : 'normal';
  return { grade, score, baseVitality, rotationBonus, careBonus, rotated, forcedGolden };
}

export function qualityCoinBonus(sellPrice: number, grade: HarvestQuality): number {
  const rate =
    grade === 'gold'
      ? SOIL_RULES.goldCoinRate
      : grade === 'silver'
        ? SOIL_RULES.silverCoinRate
        : 0;
  if (rate <= 0 || !Number.isFinite(sellPrice)) return 0;
  return Math.max(0, Math.round(sellPrice * rate));
}

export function qualityXpMultiplier(grade: HarvestQuality): number {
  return grade === 'gold' ? 2 : grade === 'silver' ? 1.5 : 1;
}

export function companionXpForQuality(grade: HarvestQuality): number {
  return grade === 'gold' ? 6 : grade === 'silver' ? 5 : 4;
}

/** 与 v07 既有成熟天数绑定的基础收获经验：8 + matureDays × 4。 */
export function qualityXpBase(cropId: CropId): number {
  return 8 + CROPS[cropId].matureDays * 4;
}

export const SOIL_GRADE_LABEL: Record<HarvestQuality, string> = {
  normal: '普通',
  silver: '银辉',
  gold: '金穗',
};

export const SOIL_GRADE_META: Record<
  HarvestQuality,
  { label: string; icon: string; color: string; note: string }
> = {
  normal: { label: '普通', icon: '🌱', color: '#8b7256', note: '朴实的一季，土地会记得你的照料。' },
  silver: { label: '银辉', icon: '✨', color: '#6c99a8', note: '稳定的好收成：赏金 +15%，庄园经验 ×1.5。' },
  gold: { label: '金穗', icon: '🌟', color: '#b5832f', note: '风土的满分回信：多 1 份果实，赏金 +30%，庄园经验 ×2。' },
};

// ------------------------------------------------------------- homestead ---

export interface HomesteadLevelSeedReward {
  cropId: CropId;
  count: number;
}

export interface HomesteadLevelDef {
  level: number;
  xp: number;
  title: string;
  coins: number;
  seeds: HomesteadLevelSeedReward[];
  /** 累计休耕恢复加成（空翻耕田 +6+restBonus/天）。 */
  restBonus: number;
  /** 收获庄园经验加成（Lv.10 名望）。 */
  harvestXpBonus: number;
  passive?: string;
}

export const HOMESTEAD_MAX_LEVEL = 10;

export const HOMESTEAD_LEVELS: HomesteadLevelDef[] = [
  { level: 1, xp: 0, title: '新芽邻人', coins: 0, seeds: [], restBonus: 0, harvestXpBonus: 0 },
  {
    level: 2, xp: 120, title: '晨露园丁', coins: 80,
    seeds: [{ cropId: 'dewberry', count: 1 }], restBonus: 0, harvestXpBonus: 0,
  },
  {
    level: 3, xp: 300, title: '风铃花匠', coins: 120,
    seeds: [{ cropId: 'frost_mint', count: 1 }], restBonus: 0, harvestXpBonus: 0,
  },
  {
    level: 4, xp: 560, title: '蜜蜂之友', coins: 160,
    seeds: [{ cropId: 'glow_melon', count: 1 }], restBonus: 0, harvestXpBonus: 0,
  },
  {
    level: 5, xp: 900, title: '风土守护人', coins: 200,
    seeds: [{ cropId: 'sunflower', count: 1 }], restBonus: 1, harvestXpBonus: 0,
    passive: '休耕恢复 +1',
  },
  {
    level: 6, xp: 1320, title: '月光酿酒师', coins: 240,
    seeds: [{ cropId: 'glow_melon', count: 1 }], restBonus: 1, harvestXpBonus: 0,
  },
  {
    level: 7, xp: 1820, title: '云雀耕读者', coins: 280,
    seeds: [{ cropId: 'sky_lotus', count: 1 }], restBonus: 1, harvestXpBonus: 0,
  },
  {
    level: 8, xp: 2420, title: '田园诗人', coins: 320,
    seeds: [{ cropId: 'sunflower', count: 2 }], restBonus: 2, harvestXpBonus: 0,
    passive: '休耕恢复 +1（累计 +2）',
  },
  {
    level: 9, xp: 3140, title: '岛屿名片', coins: 360,
    seeds: [{ cropId: 'sky_lotus', count: 2 }], restBonus: 2, harvestXpBonus: 0,
  },
  {
    level: 10, xp: 4000, title: '晴风庄园主', coins: 500,
    seeds: [], restBonus: 2, harvestXpBonus: 0.1,
    passive: '晴风名望：收获庄园经验 +10%',
  },
];

export function homesteadLevelForXp(xp: number): number {
  const safe = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  for (let i = HOMESTEAD_LEVELS.length - 1; i >= 0; i--) {
    if (safe >= HOMESTEAD_LEVELS[i].xp) return HOMESTEAD_LEVELS[i].level;
  }
  return 1;
}

export function homesteadLevelDef(level: number): HomesteadLevelDef {
  const index = Math.min(HOMESTEAD_LEVELS.length - 1, Math.max(0, Math.floor(level) - 1));
  return HOMESTEAD_LEVELS[index];
}

export function nextHomesteadLevel(xp: number): HomesteadLevelDef | null {
  const level = homesteadLevelForXp(xp);
  return level >= HOMESTEAD_MAX_LEVEL ? null : homesteadLevelDef(level + 1);
}

export interface LevelProgress {
  level: number;
  maxLevel: number;
  currentLevelXp: number;
  nextLevelXp: number | null;
  xpInLevel: number;
  xpNeeded: number;
  progress01: number;
  isMax: boolean;
}

export function homesteadLevelProgress(xp: number): LevelProgress {
  const safe = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  const current = homesteadLevelDef(homesteadLevelForXp(safe));
  const next = nextHomesteadLevel(safe);
  const span = next ? next.xp - current.xp : 0;
  const xpInLevel = Math.max(0, safe - current.xp);
  const xpNeeded = next ? Math.max(0, next.xp - safe) : 0;
  return {
    level: current.level,
    maxLevel: HOMESTEAD_MAX_LEVEL,
    currentLevelXp: current.xp,
    nextLevelXp: next ? next.xp : null,
    xpInLevel: next ? Math.min(span, xpInLevel) : 0,
    xpNeeded,
    progress01: next ? Math.min(1, span > 0 ? xpInLevel / span : 1) : 1,
    isMax: next === null,
  };
}

export interface HomesteadStats {
  harvests: number;
  fineHarvests: number;
  goldHarvests: number;
  rotations: number;
  ordersCompleted: number;
  artisanCrafted: number;
  companionInteractions: number;
  companionFeeds: number;
  companionPathsChosen: number;
  companionLevel: number;
  homesteadLevel: number;
  chaptersCompleted: number;
}

export type HomesteadStatKey = keyof HomesteadStats;

export function defaultHomesteadStats(): HomesteadStats {
  return {
    harvests: 0,
    fineHarvests: 0,
    goldHarvests: 0,
    rotations: 0,
    ordersCompleted: 0,
    artisanCrafted: 0,
    companionInteractions: 0,
    companionFeeds: 0,
    companionPathsChosen: 0,
    companionLevel: 1,
    homesteadLevel: 1,
    chaptersCompleted: 0,
  };
}

export interface HomesteadProgressSaveData {
  xp: number;
  chaptersCompleted: string[];
  badges: string[];
  claimedLevels: number[];
  stats: HomesteadStats;
}

export function defaultHomesteadProgressData(): HomesteadProgressSaveData {
  return {
    xp: 0,
    chaptersCompleted: [],
    badges: [],
    claimedLevels: [],
    stats: defaultHomesteadStats(),
  };
}

export const HOMESTEAD_XP = {
  order: 24,
  artisanPerUnit: 10,
  care: { pet: 2, play: 3, feed: 5 },
} as const;

export interface HomesteadGoalDef {
  id: string;
  label: string;
  stat: HomesteadStatKey;
  target: number;
}

export interface HomesteadChapterDef {
  id: string;
  index: number;
  title: string;
  kicker: string;
  quote: string;
  goals: HomesteadGoalDef[];
  reward: { coins: number; xp: number; seeds: HomesteadLevelSeedReward[] };
}

export const HOMESTEAD_CHAPTERS: HomesteadChapterDef[] = [
  {
    id: 'chapter_1',
    index: 1,
    title: '第一缕炊烟',
    kicker: 'CHAPTER I · FIRST SMOKE',
    quote: '灶火升起之前，先有一颗种子愿意相信你的手。',
    goals: [
      { id: 'c1_harvest', label: '收获作物', stat: 'harvests', target: 8 },
      { id: 'c1_orders', label: '完成农产订单', stat: 'ordersCompleted', target: 2 },
      { id: 'c1_care', label: '与小穗互动', stat: 'companionInteractions', target: 3 },
    ],
    reward: { coins: 120, xp: 120, seeds: [{ cropId: 'dewberry', count: 1 }] },
  },
  {
    id: 'chapter_2',
    index: 2,
    title: '会呼吸的田',
    kicker: 'CHAPTER II · LIVING SOIL',
    quote: '土不是沉默的。你换了一种作物，它就轻轻松了一口气。',
    goals: [
      { id: 'c2_rotation', label: '完成轮作收获', stat: 'rotations', target: 5 },
      { id: 'c2_fine', label: '收获银辉或以上', stat: 'fineHarvests', target: 5 },
      { id: 'c2_sprout', label: '小穗达到 Lv.3', stat: 'companionLevel', target: 3 },
    ],
    reward: { coins: 180, xp: 180, seeds: [{ cropId: 'frost_mint', count: 1 }] },
  },
  {
    id: 'chapter_3',
    index: 3,
    title: '小小匠心',
    kicker: 'CHAPTER III · LITTLE CRAFT',
    quote: '等待一夜的香气，总有人愿意为它多走一步。',
    goals: [
      { id: 'c3_artisan', label: '完成手工坊产物', stat: 'artisanCrafted', target: 4 },
      { id: 'c3_feeds', label: '投喂小穗', stat: 'companionFeeds', target: 3 },
      { id: 'c3_estate', label: '庄园达到 Lv.5', stat: 'homesteadLevel', target: 5 },
    ],
    reward: { coins: 260, xp: 260, seeds: [{ cropId: 'glow_melon', count: 1 }] },
  },
  {
    id: 'chapter_4',
    index: 4,
    title: '风土花信',
    kicker: 'CHAPTER IV · LETTERS OF TERROIR',
    quote: '你终于学会听土地说话：它累的时候，你不催；它准备好的时候，你刚好在场。',
    goals: [
      { id: 'c4_gold', label: '收获金穗', stat: 'goldHarvests', target: 3 },
      { id: 'c4_bloom', label: '小穗达到 Lv.6', stat: 'companionLevel', target: 6 },
      { id: 'c4_orders', label: '完成农产订单', stat: 'ordersCompleted', target: 10 },
    ],
    reward: { coins: 360, xp: 360, seeds: [{ cropId: 'sunflower', count: 2 }] },
  },
  {
    id: 'chapter_5',
    index: 5,
    title: '晴风庄园主',
    kicker: 'CHAPTER V · WINDISLE LAUREATE',
    quote: '风把请柬送到每一块田。大家说，那座农庄的主人是把日子种成了花的人。',
    goals: [
      { id: 'c5_estate', label: '庄园达到 Lv.8', stat: 'homesteadLevel', target: 8 },
      { id: 'c5_crown', label: '小穗成长至 Lv.10', stat: 'companionLevel', target: 10 },
      { id: 'c5_gold', label: '累计收获金穗', stat: 'goldHarvests', target: 10 },
    ],
    reward: { coins: 600, xp: 480, seeds: [{ cropId: 'sky_lotus', count: 2 }] },
  },
];

export interface HomesteadBadgeDef {
  id: string;
  name: string;
  icon: string;
  description: string;
  stat: HomesteadStatKey;
  threshold: number;
}

export const HOMESTEAD_BADGES: HomesteadBadgeDef[] = [
  {
    id: 'first_sprout', name: '初见绿意', icon: '🌱',
    description: '收获第一份作物。土地第一次认真回应了你的手。',
    stat: 'harvests', threshold: 1,
  },
  {
    id: 'rotation_initiate', name: '轮作初成', icon: '🔁',
    description: '第一次完成轮作收获。换一种作物，土就松了一口气。',
    stat: 'rotations', threshold: 1,
  },
  {
    id: 'silver_touch', name: '银辉拾光', icon: '✨',
    description: '第一次收获银辉或以上品级。细心开始有了形状。',
    stat: 'fineHarvests', threshold: 1,
  },
  {
    id: 'gold_legend', name: '金穗传说', icon: '🌾',
    description: '第一次收获金穗。那一季，是被土地认真回应过的。',
    stat: 'goldHarvests', threshold: 1,
  },
  {
    id: 'dew_friend', name: '晨露之约', icon: '🤝',
    description: '与小穗互动 10 次。陪伴已经悄悄成了日常。',
    stat: 'companionInteractions', threshold: 10,
  },
  {
    id: 'path_walker', name: '心之所向', icon: '🧭',
    description: '为小穗选定第一条成长方向。你们决定一起往哪走。',
    stat: 'companionPathsChosen', threshold: 1,
  },
  {
    id: 'artisan_soul', name: '巧手生香', icon: '🫙',
    description: '累计完成 4 份手工坊产物。等待一夜的香气有了名字。',
    stat: 'artisanCrafted', threshold: 4,
  },
  {
    id: 'land_keeper', name: '风土守护人', icon: '🛡️',
    description: '庄园达到 Lv.5。你开始听得懂每一块田的呼吸。',
    stat: 'homesteadLevel', threshold: 5,
  },
  {
    id: 'bloom_crown', name: '花冠绽放', icon: '🌸',
    description: '小穗成长至 Lv.10「花冠」。它把第一缕花香放在了你手心。',
    stat: 'companionLevel', threshold: 10,
  },
  {
    id: 'legend_homestead', name: '晴风有名', icon: '🏡',
    description: '庄园达到 Lv.10「晴风庄园主」。风把请柬送到了每一块田。',
    stat: 'homesteadLevel', threshold: 10,
  },
  {
    id: 'story_complete', name: '物语完篇', icon: '📖',
    description: '完成全部五章庄园物语。平常的日子，被你过成了一部物语。',
    stat: 'chaptersCompleted', threshold: 5,
  },
];

// -------------------------------------------------------------- companion ---

export type CompanionStageId = 'sprout' | 'leaf' | 'bud' | 'bloom';
export type CompanionPathId = 'dew' | 'harvest' | 'artisan';
export type CompanionAction = 'pet' | 'play' | 'feed';

export const COMPANION_NAME = '小穗';

export interface CompanionStageDef {
  id: CompanionStageId;
  label: string;
  levels: [number, number];
  kicker: string;
  line: string;
  portrait: string;
}

export const COMPANION_STAGES: CompanionStageDef[] = [
  {
    id: 'sprout', label: '萌芽', levels: [1, 2], kicker: 'SPROUT · 初醒',
    line: '一团被晨露洗亮的小芽，正把叶子当作耳朵听风。',
    portrait: 'assets/spirit/sprout.svg',
  },
  {
    id: 'leaf', label: '抽叶', levels: [3, 5], kicker: 'LEAF · 听风',
    line: '抽出了第一片风铃形的叶子，会跟着你的脚步轻轻摇晃。',
    portrait: 'assets/spirit/leaf.svg',
  },
  {
    id: 'bud', label: '含苞', levels: [6, 9], kicker: 'BUD · 藏风',
    line: '抱着一枚半开的花苞，里面藏着一小片会唱歌的风。',
    portrait: 'assets/spirit/bud.svg',
  },
  {
    id: 'bloom', label: '花冠', levels: [10, 10], kicker: 'BLOOM · 风铃花开',
    line: '花冠完全绽放，每一次走过田埂，都有细碎的铃声跟在身后。',
    portrait: 'assets/spirit/bloom.svg',
  },
];

export const COMPANION_LEVEL_XP = [0, 30, 75, 130, 200, 285, 385, 500, 630, 780] as const;
export const COMPANION_MAX_LEVEL = 10;

export function companionLevelForXp(xp: number): number {
  const safe = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  for (let i = COMPANION_LEVEL_XP.length - 1; i >= 0; i--) {
    if (safe >= COMPANION_LEVEL_XP[i]) return i + 1;
  }
  return 1;
}

export function companionStageForLevel(level: number): CompanionStageId {
  const safe = Math.min(COMPANION_MAX_LEVEL, Math.max(1, Math.floor(level)));
  if (safe >= 10) return 'bloom';
  if (safe >= 6) return 'bud';
  if (safe >= 3) return 'leaf';
  return 'sprout';
}

export function companionStageDef(stage: CompanionStageId): CompanionStageDef {
  return COMPANION_STAGES.find((entry) => entry.id === stage) ?? COMPANION_STAGES[0];
}

export function companionStageByLevel(level: number): CompanionStageDef {
  return companionStageDef(companionStageForLevel(level));
}

export function companionLevelProgress(xp: number): LevelProgress {
  const safe = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  const level = companionLevelForXp(safe);
  const currentXp = COMPANION_LEVEL_XP[level - 1];
  const nextXp = level < COMPANION_MAX_LEVEL ? COMPANION_LEVEL_XP[level] : null;
  const span = nextXp !== null ? nextXp - currentXp : 0;
  const xpInLevel = Math.max(0, safe - currentXp);
  return {
    level,
    maxLevel: COMPANION_MAX_LEVEL,
    currentLevelXp: currentXp,
    nextLevelXp: nextXp,
    xpInLevel: nextXp !== null ? Math.min(span, xpInLevel) : 0,
    xpNeeded: nextXp !== null ? Math.max(0, nextXp - safe) : 0,
    progress01: nextXp !== null ? Math.min(1, span > 0 ? xpInLevel / span : 1) : 1,
    isMax: nextXp === null,
  };
}

/** 通用「晨风相伴」：10% + 2% × (等级 − 1)，Lv.10 为 28%。 */
export function companionXpBonus(level: number): number {
  const safe = Math.min(COMPANION_MAX_LEVEL, Math.max(1, Math.floor(level)));
  return Math.round((0.1 + 0.02 * (safe - 1)) * 100) / 100;
}

export type CompanionMoodTier = 'cheerful' | 'calm' | 'droopy';

export function companionMoodTier(mood: number): CompanionMoodTier {
  if (mood >= 70) return 'cheerful';
  if (mood >= 35) return 'calm';
  return 'droopy';
}

export function companionMoodLabel(mood: number): string {
  const tier = companionMoodTier(mood);
  return tier === 'cheerful' ? '雀跃' : tier === 'calm' ? '安稳' : '蔫蔫';
}

export function isCompanionCheerful(mood: number): boolean {
  return mood >= 70;
}

export const COMPANION_FAVORITES: FarmItemId[] = ['dewberry', 'berry_jam', 'glow_melon'];

export function isCompanionFavorite(itemId: FarmItemId | string): boolean {
  return (COMPANION_FAVORITES as string[]).includes(itemId);
}

export interface CompanionCareDef {
  id: CompanionAction;
  label: string;
  icon: string;
  xp: number;
  mood: number;
  satiety: number;
  homesteadXp: number;
  favoriteBonusXp: number;
  hint: string;
}

export const COMPANION_CARE_ACTIONS: CompanionCareDef[] = [
  {
    id: 'pet', label: '轻抚', icon: '🤚', xp: 8, mood: 10, satiety: 0, homesteadXp: 2,
    favoriteBonusXp: 0, hint: '轻轻摸摸小穗的脑袋，让风也慢一点。',
  },
  {
    id: 'play', label: '玩耍', icon: '🎈', xp: 14, mood: 12, satiety: 0, homesteadXp: 3,
    favoriteBonusXp: 0, hint: '把一片落叶抛起来，小穗会追着它转圈圈。',
  },
  {
    id: 'feed', label: '投喂', icon: '🍓', xp: 18, mood: 10, satiety: 35, homesteadXp: 5,
    favoriteBonusXp: 8, hint: '挑一份农产投喂；星露草莓、草莓酱和萤火瓜是它的最爱。',
  },
];

export function companionCareXp(action: CompanionAction, favorite = false): number {
  const def = COMPANION_CARE_ACTIONS.find((entry) => entry.id === action);
  if (!def) return 0;
  return def.xp + (action === 'feed' && favorite ? def.favoriteBonusXp : 0);
}

export function companionCareHomesteadXp(action: CompanionAction): number {
  return HOMESTEAD_XP.care[action];
}

export interface CompanionHarvestBonus {
  chance: number;
  extra: number;
  refundsSeed: boolean;
}

/** 拾穗者；未选择该路径或 Lv.1–2 时全为 0，调用方不消耗随机数。 */
export function companionHarvestBonus(
  level: number,
  mood: number,
  hasHarvestPath: boolean,
): CompanionHarvestBonus {
  if (!hasHarvestPath || level < 3) return { chance: 0, extra: 0, refundsSeed: false };
  let chance = level >= 10 ? 0.3 : level >= 6 ? 0.2 : 0.1;
  if (isCompanionCheerful(mood)) chance += 0.05;
  chance = Math.min(0.35, Math.round(chance * 100) / 100);
  return {
    chance,
    extra: level >= 10 ? 2 : 1,
    refundsSeed: level >= 6,
  };
}

export interface CompanionArtisanBonus {
  chance: number;
  extra: number;
}

/** 小匠星；未选择该路径或 Lv.1–2 时全为 0。 */
export function companionArtisanBonus(
  level: number,
  mood: number,
  hasArtisanPath: boolean,
): CompanionArtisanBonus {
  if (!hasArtisanPath || level < 3) return { chance: 0, extra: 0 };
  let chance = level >= 10 ? 0.35 : level >= 6 ? 0.25 : 0.15;
  if (isCompanionCheerful(mood)) chance += 0.05;
  chance = Math.min(0.4, Math.round(chance * 100) / 100);
  return { chance, extra: level >= 10 ? 2 : 1 };
}

/** 晨露使清晨自动浇田数；未选择该路径或 Lv.1–2 时为 0。 */
export function companionAutoWaterCount(level: number, mood: number): number {
  if (level < 3) return 0;
  const base = level >= 10 ? 6 : level >= 6 ? 4 : 2;
  return base + (isCompanionCheerful(mood) ? 1 : 0);
}

export interface CompanionSkillDef {
  level: number;
  name: string;
  text: string;
}

export interface CompanionPathDef {
  id: CompanionPathId;
  name: string;
  tagline: string;
  icon: string;
  accent: string;
  soft: string;
  skills: CompanionSkillDef[];
  cheerNote: string;
}

export const COMPANION_PATHS: CompanionPathDef[] = [
  {
    id: 'dew', name: '晨露使', icon: '💧', accent: '#6fa8b8', soft: '#e3f2f5',
    tagline: '把清晨第一滴露水，送到最渴的田里。',
    skills: [
      { level: 3, name: '晨露初醒', text: '每天清晨自动浇灌 2 块干燥的已种植田。' },
      { level: 6, name: '听雨', text: '清晨自动浇灌上限提升至 4 块田。' },
      { level: 10, name: '甘露结界', text: '清晨自动浇灌上限提升至 6 块田。' },
    ],
    cheerNote: '雀跃时：清晨自动浇灌再 +1 块田。',
  },
  {
    id: 'harvest', name: '拾穗者', icon: '🌾', accent: '#b48437', soft: '#f8edd7',
    tagline: '把每一粒落下的金色，都轻轻接在掌心。',
    skills: [
      { level: 3, name: '拾穗', text: '收获时 10% 概率额外获得 1 份同种作物。' },
      { level: 6, name: '丰穗', text: '概率提升至 20%，触发时返还 1 颗同种种子。' },
      { level: 10, name: '满仓', text: '概率提升至 30%，触发时额外获得 2 份作物并返还种子。' },
    ],
    cheerNote: '雀跃时：额外收获概率 +5%（封顶 35%）。',
  },
  {
    id: 'artisan', name: '小匠星', icon: '✨', accent: '#b76a78', soft: '#fae6ea',
    tagline: '让寻常的果实，多出一份被认真对待的香气。',
    skills: [
      { level: 3, name: '巧手', text: '手工坊结算时 15% 概率额外产出 1 份手工品。' },
      { level: 6, name: '匠心', text: '额外产出概率提升至 25%。' },
      { level: 10, name: '名匠', text: '概率提升至 35%，触发时额外产出 2 份手工品。' },
    ],
    cheerNote: '雀跃时：额外产出概率 +5%（封顶 40%）。',
  },
];

export const COMPANION_PATH_IDS: CompanionPathId[] = ['dew', 'harvest', 'artisan'];

export function isCompanionPathId(value: unknown): value is CompanionPathId {
  return value === 'dew' || value === 'harvest' || value === 'artisan';
}

export function companionPathDef(path: CompanionPathId | null): CompanionPathDef | null {
  return path ? COMPANION_PATHS.find((entry) => entry.id === path) ?? null : null;
}

// -------------------------------------------------------------- save data ---

export interface CompanionSaveData {
  xp: number;
  mood: number;
  satiety: number;
  path: CompanionPathId | null;
  daily: { day: number; pet: boolean; play: boolean; feed: boolean };
  lastInteractDay: number;
}

export function defaultDailyCompanion(day = 1): CompanionSaveData['daily'] {
  return { day: Math.max(1, Math.floor(day)), pet: false, play: false, feed: false };
}

export function defaultCompanionData(day = 1, xp = 0, lastInteractDay = 0): CompanionSaveData {
  const safeDay = Math.max(1, Math.floor(Number.isFinite(day) ? day : 1));
  const safeXp = Math.min(COMPANION_LEVEL_XP[COMPANION_LEVEL_XP.length - 1], Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0)));
  return {
    xp: safeXp,
    mood: 72,
    satiety: 72,
    path: null,
    daily: defaultDailyCompanion(safeDay),
    lastInteractDay: Math.max(0, Math.floor(Number.isFinite(lastInteractDay) ? lastInteractDay : 0)),
  };
}
