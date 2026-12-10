/**
 * v1.0 Gold Master 的单一纯数据配置源。
 * 只包含常量与类型，不导入 three / DOM，Node Vitest 可安全加载。
 */

export const SAVE_VERSION_V10 = 10;

/** 农庄与小红屋共享的平滑椭圆台地（中心基准标高在 TerrainSampler 构造时缓存）。 */
export const HOMESTEAD_PLATEAU = {
  centerX: 28.5,
  centerZ: 8.5,
  /** 椭圆半轴：X 向 14.5m 覆盖 [14, 43]，Z 向 11.5m 覆盖 [-3, 20]。 */
  innerRx: 14.5,
  innerRz: 11.5,
  /** 过渡带宽度（米），与自然丘陵平滑融合。 */
  blendWidth: 10.5,
  /**
   * 小红屋前院独立压平垫层：真实地标位于 (16, -3)，垫层同时覆盖
   * 设计文档中的小屋前坪 (19.2, -0.15)，让 5.2 x 4.2 m 石基完全找平。
   */
  cottagePad: {
    centerX: 17.6,
    centerZ: -1.6,
    innerRx: 6.0,
    innerRz: 5.1,
    blendWidth: 4.5,
  },
} as const;

/** 庭院石灯笼点光源预算：无论摆多少盏，全局最多 3 盏动态光。 */
export const DECOR_LIGHT_BUDGET = {
  maxPointLights: 3,
  lightDistance: 9.5,
  lightDecay: 2,
  sortThrottleSec: 0.25,
} as const;

export const ONBOARDING_STEPS = [
  {
    id: 'sail_or_glide',
    label: '乘风出发：驾驶帆船或滑翔伞探索',
    shortLabel: '乘风出发',
  },
  {
    id: 'first_harvest',
    label: '照料田园：浇水并收获第一株作物',
    shortLabel: '照料田园',
  },
  {
    id: 'first_bottle_or_fish',
    label: '聆听海信：在溪流钓起渔获或漂流瓶',
    shortLabel: '聆听海信',
  },
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number]['id'];

export const ONBOARDING_STEP_IDS: OnboardingStepId[] = ONBOARDING_STEPS.map(
  (step) => step.id,
);

export function isOnboardingStepId(value: string): value is OnboardingStepId {
  return ONBOARDING_STEP_IDS.includes(value as OnboardingStepId);
}

export const ONBOARDING_REWARD_GOLD = 100;
/** 首次航行/滑翔累计移动距离达到该值，即完成「乘风出发」。 */
export const ONBOARDING_TRAVEL_DISTANCE = 25;

export const FINALE_TOUR_CONFIG = {
  durationSec: 30,
  sunElevationDeg: 7.5,
  /** 四段 CatmullRom 机位：车站花海 → 雪山观景亭 → 小红屋农庄 → 日落全景。 */
  waypoints: [
    { pos: [-14, 16, 46], lookAt: [2, 5, 18] },
    { pos: [65, 36, -65], lookAt: [0, 26, -90] },
    { pos: [12, 13, 24], lookAt: [26, 4, 8] },
    { pos: [-55, 24, 95], lookAt: [18, 6, 10] },
  ],
  phaseSeconds: [8, 8, 8, 6],
  title: '风屿日落巡礼',
  closing: 'Windisle Drift v1.0 · Thank you for drifting with the wind',
} as const;

export const FINALE_UNLOCK_STAMPS = 5;

export const V10_NAMED_COLORS = {
  titleGold: '#e8c16a',
  duskInk: '#241d2b',
  paperCream: '#fff6e2',
} as const;
