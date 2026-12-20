import {
  ARTISAN,
  CROPS,
  CROP_IDS,
  itemName,
  type ArtisanId,
  type CropId,
  type FarmItemId,
} from '../config/v07FarmConfig';
import { FISH_IDS, FISH_SPECIES } from '../config/v08Config';
import {
  COMPANION_CARE_ACTIONS,
  COMPANION_NAME,
  COMPANION_PATHS,
  HOMESTEAD_BADGES,
  HOMESTEAD_CHAPTERS,
  SOIL_GRADE_LABEL,
  SOIL_RULES,
  companionLevelProgress,
  companionMoodLabel,
  companionMoodTier,
  companionStageByLevel,
  companionStageDef,
  companionXpBonus,
  evaluateHarvestQuality,
  homesteadLevelProgress,
  isCompanionCheerful,
  isCompanionFavorite,
  type CompanionPathId,
  type HomesteadChapterDef,
  type HomesteadLevelDef,
  type HomesteadStatKey,
  type LevelProgress,
} from '../config/v14Config';
import type { EventBus } from '../core/EventBus';
import type { CompanionActionResult, CompanionSystem } from '../gameplay/CompanionSystem';
import type { EconomySystem } from '../gameplay/EconomySystem';
import type { FarmSystem } from '../gameplay/FarmSystem';
import type { HomesteadProgressSystem } from '../gameplay/HomesteadProgressSystem';
import type {
  HomesteadChapterView,
  HomesteadCompanionView,
  HomesteadFoodKind,
  HomesteadFoodView,
  HomesteadGoalView,
  HomesteadJournalActionOutcome,
  HomesteadJournalView,
  HomesteadPathCardView,
  HomesteadSoilTileView,
  HomesteadTab,
} from '../ui/HomesteadJournalUI';
import { HomesteadJournalUI } from '../ui/HomesteadJournalUI';
import type { HudOverlay } from '../ui/HudOverlay';
import type { SaveManager } from '../utils/SaveManager';

export interface HomesteadActionsDeps {
  save: SaveManager;
  events: EventBus;
  hud: HudOverlay;
  companion: CompanionSystem;
  homestead: HomesteadProgressSystem;
  farm: FarmSystem;
  economy: EconomySystem;
}

interface FoodVisual {
  icon: string;
  kind: HomesteadFoodKind;
  kindLabel: string;
}

const FOOD_VISUALS: Record<FarmItemId, FoodVisual> = {
  turnip: { icon: '🥕', kind: 'crop', kindLabel: '作物' },
  dewberry: { icon: '🍓', kind: 'crop', kindLabel: '作物' },
  frost_mint: { icon: '🌿', kind: 'crop', kindLabel: '作物' },
  glow_melon: { icon: '🍈', kind: 'crop', kindLabel: '作物' },
  sunflower: { icon: '🌻', kind: 'crop', kindLabel: '作物' },
  sky_lotus: { icon: '🌼', kind: 'crop', kindLabel: '作物' },
  berry_jam: { icon: '🫙', kind: 'artisan', kindLabel: '手工' },
  mint_tea: { icon: '🍵', kind: 'artisan', kindLabel: '手工' },
  melon_nectar: { icon: '🍯', kind: 'artisan', kindLabel: '手工' },
  sweetfish: { icon: '🐟', kind: 'fish', kindLabel: '渔获' },
  jade_shrimp: { icon: '🦐', kind: 'fish', kindLabel: '渔获' },
  moon_jelly: { icon: '🪼', kind: 'fish', kindLabel: '渔获' },
  star_tuna: { icon: '🐠', kind: 'fish', kindLabel: '渔获' },
  pearl_shell: { icon: '🐚', kind: 'fish', kindLabel: '渔获' },
  frost_plume: { icon: '❄️', kind: 'fish', kindLabel: '渔获' },
  lore_bottle: { icon: '🍾', kind: 'fish', kindLabel: '渔获' },
};

const STAT_LABELS: Record<HomesteadStatKey, string> = {
  harvests: '收获次数',
  fineHarvests: '银辉及以上次数',
  goldHarvests: '金穗次数',
  rotations: '轮作次数',
  ordersCompleted: '完成订单',
  artisanCrafted: '手工坊产物',
  companionInteractions: '小穗互动',
  companionFeeds: '投喂小穗',
  companionPathsChosen: '选定成长方向',
  companionLevel: '小穗等级',
  homesteadLevel: '庄园等级',
  chaptersCompleted: '完成章节',
};

const STAT_ICONS: Record<HomesteadStatKey, string> = {
  harvests: '🧺',
  fineHarvests: '✨',
  goldHarvests: '🌟',
  rotations: '🔁',
  ordersCompleted: '✉️',
  artisanCrafted: '🫙',
  companionInteractions: '🌱',
  companionFeeds: '🍓',
  companionPathsChosen: '🧭',
  companionLevel: '🌿',
  homesteadLevel: '🏡',
  chaptersCompleted: '📖',
};

function progressView(p: LevelProgress): {
  level: number;
  maxLevel: number;
  xpInLevel: number;
  xpNeeded: number;
  spanXp?: number;
  progress01: number;
  isMax: boolean;
  nextLevel: number | null;
} {
  return {
    level: p.level,
    maxLevel: p.maxLevel,
    xpInLevel: p.xpInLevel,
    xpNeeded: p.xpNeeded,
    spanXp: p.nextLevelXp !== null ? p.nextLevelXp - p.currentLevelXp : undefined,
    progress01: p.progress01,
    isMax: p.isMax,
    nextLevel: p.nextLevelXp !== null ? p.level + 1 : null,
  };
}

function rewardSentence(def: HomesteadLevelDef): string {
  const parts: string[] = [];
  if (def.coins > 0) parts.push(`${def.coins} 晴风币`);
  for (const seed of def.seeds) {
    parts.push(`${CROPS[seed.cropId].name}种子 ×${seed.count}`);
  }
  if (def.passive) parts.push(def.passive);
  return parts.length > 0 ? `升级可得：${parts.join(' · ')}` : '新的故事正在发芽';
}

function chapterRewardText(chapter: HomesteadChapterDef): string {
  const parts: string[] = [];
  if (chapter.reward.coins > 0) parts.push(`${chapter.reward.coins} 晴风币`);
  if (chapter.reward.xp > 0) parts.push(`${chapter.reward.xp} 经验`);
  return parts.join(' · ');
}

function seedLabelsFor(seeds: { cropId: CropId; count: number }[]): string[] {
  return seeds.map((seed) => `${CROPS[seed.cropId].name}种子 ×${seed.count}`);
}

function goalViews(chapter: HomesteadChapterDef, stats: { [key in HomesteadStatKey]: number }): HomesteadGoalView[] {
  return chapter.goals.map((goal) => {
    const current = Math.max(0, Math.floor(stats[goal.stat] ?? 0));
    const done = current >= goal.target;
    return {
      id: goal.id,
      label: goal.label,
      current,
      target: goal.target,
      done,
      percent: Math.min(100, Math.round((Math.min(current, goal.target) / Math.max(1, goal.target)) * 100)),
    };
  });
}

function satietyWord(satiety: number): string {
  if (satiety >= 60) return '饱足';
  if (satiety >= 30) return '安稳';
  return '有点饿';
}

function careEffectsText(action: 'pet' | 'play' | 'feed'): string {
  if (action === 'pet') return '+10 心情 · +2 庄园经验';
  if (action === 'play') return '+12 心情 · +3 庄园经验';
  return '+10 心情 · +35 饱食 · +5 庄园经验（最爱额外 +8 小穗经验）';
}

/**
 * v1.4 庄园手札的协调器：把 CompanionSystem / HomesteadProgressSystem 的状态
 * 组装为纯展示 ViewModel，承接 UI 动作，并负责 HUD 入口、Toast 与里程碑音效。
 * 不进行 three 操作；UICoordinator 只负责键盘/冻结接线。
 */
export class HomesteadActions {
  readonly journal: HomesteadJournalUI;
  private deps: HomesteadActionsDeps;
  private lastLevelChimeAt = 0;

  constructor(deps: HomesteadActionsDeps) {
    this.deps = deps;
    this.journal = new HomesteadJournalUI({
      getView: () => this.buildView(),
      actions: {
        onPet: () => this.care('pet'),
        onPlay: () => this.care('play'),
        onFeed: (itemId) => this.feed(itemId),
        onChoosePath: (path) => this.choosePath(path),
        onClose: () => this.close(),
      },
    });

    deps.hud.onHomesteadRequest(() => this.open('overview'));

    const refresh = (): void => {
      this.refreshHud();
      this.journal.refresh();
    };
    for (const event of [
      'farm:coins',
      'farm:day',
      'farm:order-completed',
      'farm:harvested',
      'farm:artisan-settled',
      'companion:xp',
      'companion:care',
      'companion:levelup',
      'companion:evolved',
      'companion:path-chosen',
      'homestead:xp',
      'homestead:levelup',
      'homestead:chapter-completed',
      'homestead:badge-earned',
    ] as const) {
      deps.events.on(event, refresh);
    }

    deps.events.on('companion:care', () => this.emitChime('spirit'));
    deps.events.on('companion:levelup', ({ level, title, unlockText }) => {
      this.journal.showToast('spirit', `小穗升级 · Lv.${level} ${title}`, unlockText);
      this.emitChime('levelup');
    });
    deps.events.on('companion:evolved', ({ to }) => {
      const stage = companionStageDef(to);
      this.journal.showToast('spirit', `小穗长大了 · ${stage.label}`, stage.line);
      this.emitChime('spirit');
    });
    deps.events.on('companion:path-chosen', ({ path, firstTime }) => {
      const def = COMPANION_PATHS.find((entry) => entry.id === path);
      if (!def) return;
      this.journal.showToast(
        'path',
        `成长方向 · ${def.name}`,
        firstTime
          ? `${def.tagline} 从今天起，它会把这件擅长的事悄悄做好。`
          : `小穗换上了「${def.name}」的方向：${def.skills[0].text}`,
      );
      this.emitChime('spirit');
    });
    deps.events.on('homestead:levelup', ({ level, title, coins, seeds, text }) => {
      const rewardParts: string[] = [];
      if (coins > 0) rewardParts.push(`+${coins} 晴风币`);
      for (const seed of seeds) rewardParts.push(`${CROPS[seed.cropId].name}种子 ×${seed.count}`);
      const detail = rewardParts.length > 0 ? rewardParts.join(' · ') : text;
      this.journal.showToast('level', `庄园升级 · Lv.${level} ${title}`, detail);
      this.emitChime('levelup');
    });
    deps.events.on('homestead:chapter-completed', ({ title, text }) => {
      this.journal.showToast('chapter', `物语新篇 · ${title}`, text);
      this.emitChime('chapter');
    });
    deps.events.on('homestead:badge-earned', ({ name, description }) => {
      this.journal.showToast('badge', `徽章入手 · ${name}`, description);
    });

    this.refreshHud();
  }

  get isOpen(): boolean {
    return this.journal.isOpen;
  }

  get activeTab(): HomesteadTab {
    return this.journal.activeTab;
  }

  open(tab?: HomesteadTab): void {
    this.journal.open(tab);
  }

  close(): void {
    this.journal.close();
  }

  private refreshHud(): void {
    this.deps.hud.setHomesteadStatus(
      this.deps.homestead.level,
      this.deps.homestead.levelTitle,
      this.deps.companion.level,
      this.deps.companion.moodLabel,
    );
  }

  private emitChime(kind: 'spirit' | 'levelup' | 'chapter'): void {
    if (kind === 'levelup') {
      const now = Date.now();
      if (now - this.lastLevelChimeAt < 260) return;
      this.lastLevelChimeAt = now;
    }
    this.deps.events.emit('farm:chime', { kind });
  }

  private toOutcome(result: CompanionActionResult): HomesteadJournalActionOutcome {
    return { ok: result.ok, message: result.message };
  }

  private care(action: 'pet' | 'play'): HomesteadJournalActionOutcome {
    const result = action === 'pet' ? this.deps.companion.pet() : this.deps.companion.play();
    this.journal.refresh();
    return this.toOutcome(result);
  }

  private feed(itemId: FarmItemId): HomesteadJournalActionOutcome {
    const result = this.deps.companion.feed(itemId);
    this.journal.refresh();
    return this.toOutcome(result);
  }

  private choosePath(path: CompanionPathId): HomesteadJournalActionOutcome {
    const result = this.deps.companion.choosePath(path);
    this.journal.refresh();
    return this.toOutcome(result);
  }

  // ---- ViewModel builder ---------------------------------------------------

  private buildView(): HomesteadJournalView {
    const { save, companion, homestead, farm, economy } = this.deps;
    const saveData = save.data;
    const level = homestead.level;
    const levelDef = homestead.levelDef;
    const levelProgress = homesteadLevelProgress(homestead.xp);
    const nextLevel = homestead.nextLevel;
    const compLevel = companion.level;
    const compStage = companion.stage;
    const stageDef = companionStageByLevel(compLevel);
    const compProgress = companionLevelProgress(companion.xp);
    const compMood = companion.mood;
    const compMoodLabel = companionMoodLabel(compMood);
    const stats = homestead.stats;
    const currentChapter = homestead.currentChapter;
    const badges = HOMESTEAD_BADGES.map((badge) => ({
      id: badge.id,
      name: badge.name,
      icon: badge.icon,
      description: badge.description,
      earned: homestead.badgeEarned(badge.id),
      condition: `${STAT_LABELS[badge.stat]} ≥ ${badge.threshold}`,
    }));

    const overview = {
      level: {
        ...progressView(levelProgress),
        title: levelDef.title,
        xp: homestead.xp,
        nextLevel: nextLevel ? nextLevel.level : null,
        nextTitle: nextLevel ? nextLevel.title : '已满级',
        nextRewardText: nextLevel ? rewardSentence(nextLevel) : '已满级 · 晴风庄园主',
        maxLevelNote: '你已把平常的日子，种成了一部庄园物语。',
      },
      today: {
        name: COMPANION_NAME,
        level: compLevel,
        stageLabel: stageDef.label,
        stageLine: stageDef.line,
        portraitUrl: stageDef.portrait,
        mood: compMood,
        moodLabel: compMoodLabel,
        moodTier: companionMoodTier(compMood),
        satiety: companion.satiety,
        satietyLabel: satietyWord(companion.satiety),
      },
      daily: this.buildDailyTasks(),
      stats: [
        { key: 'harvests', label: '收获', value: stats.harvests, icon: STAT_ICONS.harvests },
        { key: 'fineHarvests', label: '银辉+', value: stats.fineHarvests, icon: STAT_ICONS.fineHarvests },
        { key: 'goldHarvests', label: '金穗', value: stats.goldHarvests, icon: STAT_ICONS.goldHarvests },
        { key: 'rotations', label: '轮作', value: stats.rotations, icon: STAT_ICONS.rotations },
        { key: 'ordersCompleted', label: '订单', value: stats.ordersCompleted, icon: STAT_ICONS.ordersCompleted },
        { key: 'artisanCrafted', label: '手工', value: stats.artisanCrafted, icon: STAT_ICONS.artisanCrafted },
        { key: 'companionInteractions', label: '小穗互动', value: stats.companionInteractions, icon: STAT_ICONS.companionInteractions },
      ],
      nextChapter: currentChapter
        ? {
            id: currentChapter.id,
            index: currentChapter.index,
            kicker: currentChapter.kicker,
            title: currentChapter.title,
            goals: goalViews(currentChapter, stats),
            rewardText: chapterRewardText(currentChapter),
          }
        : null,
      badges,
    };

    const today = saveData.companion.daily.day === saveData.farm.day
      ? saveData.companion.daily
      : { pet: false, play: false, feed: false };
    const foods = this.buildFoods();
    const pathPrompts = companion.path
      ? undefined
      : companion.canChoosePath
        ? '小穗已经抽叶——为它选一条想走的路吧。'
        : '小穗还在萌芽。Lv.3 抽叶后，就能为它选择成长方向。';

    const paths: HomesteadPathCardView[] = COMPANION_PATHS.map((path) => {
      const selected = companion.path === path.id;
      let nextMarked = false;
      const skills = path.skills.map((skill) => {
        let state: 'active' | 'next' | 'locked';
        if (compLevel >= skill.level) {
          state = 'active';
        } else if (!nextMarked) {
          state = 'next';
          nextMarked = true;
        } else {
          state = 'locked';
        }
        return { level: skill.level, name: skill.name, text: skill.text, state };
      });
      return {
        id: path.id,
        name: path.name,
        icon: path.icon,
        accent: path.accent,
        soft: path.soft,
        tagline: path.tagline,
        selected,
        locked: !companion.canChoosePath,
        skills,
        cheerNote: path.cheerNote,
        buttonLabel: !companion.canChoosePath
          ? '抽叶后可选（Lv.3）'
          : selected
            ? '已选 · 当前方向'
            : '选择这条路',
      };
    });

    const companionView: HomesteadCompanionView = {
      name: COMPANION_NAME,
      level: compLevel,
      maxLevel: 10,
      stageId: compStage,
      stageLabel: stageDef.label,
      stageKicker: stageDef.kicker,
      stageLine: stageDef.line,
      portraitUrl: stageDef.portrait,
      levelProgress: progressView(compProgress),
      mood: compMood,
      moodLabel: compMoodLabel,
      moodTier: companionMoodTier(compMood),
      satiety: companion.satiety,
      satietyLabel: satietyWord(companion.satiety),
      pathId: companion.path,
      pathName: companion.pathName,
      canChoosePath: companion.canChoosePath,
      pathPrompt: pathPrompts,
      care: COMPANION_CARE_ACTIONS.map((def) => {
        const done = def.id === 'feed' ? today.feed : def.id === 'play' ? today.play : today.pet;
        return {
          action: def.id,
          label: def.label,
          icon: def.icon,
          xpText: `+${def.xp}`,
          xp: def.xp,
          done,
          showFeedArrow: def.id === 'feed' && !done,
          hint: def.hint,
          effectsText: careEffectsText(def.id),
        };
      }),
      foods,
      paths,
      autoWaterText: this.buildAutoWaterText(),
      harvestBonusText: this.buildHarvestBonusText(),
      artisanBonusText: this.buildArtisanBonusText(),
      harvestXpBonusPct: Math.round(companionXpBonus(compLevel) * 100),
    };

    // ---- soil ----
    const unlockedPlots = farm.plots.filter((plot) => plot.unlocked);
    const average = unlockedPlots.length > 0
      ? Math.round(unlockedPlots.reduce((sum, plot) => sum + plot.vitality, 0) / unlockedPlots.length)
      : 0;
    const tiles: HomesteadSoilTileView[] = farm.plots.map((plot) => {
      const numberLabel = String(plot.index + 1).padStart(2, '0');
      const state = !plot.unlocked
        ? 'locked'
        : plot.vitality >= 88
          ? 'rich'
          : plot.vitality >= 60
            ? 'balanced'
            : 'tired';
      const lastCropName = plot.lastCropId ? CROPS[plot.lastCropId].name : '无';
      const base = {
        index: plot.index,
        numberLabel,
        locked: !plot.unlocked,
        vitality: plot.vitality,
        vitalityPct: Math.max(0, Math.min(100, plot.vitality)),
        state: state as HomesteadSoilTileView['state'],
        golden: plot.golden,
        careDays: plot.careDays,
        lastCropName,
      };
      if (!plot.unlocked) {
        return {
          ...base,
          cropId: null,
          cropName: '未开垦',
          statusLabel: '东侧梯田扩建后开放',
          score: null,
          gradeLabel: '—',
          tileHint: '购买「东侧梯田扩建」后开放（小葵商店 · 250 晴风币）',
        };
      }
      if (!plot.cropId) {
        return {
          ...base,
          cropId: null,
          cropName: plot.tilled ? '休耕' : '草地',
          statusLabel: plot.tilled
            ? `已翻耕 · 休耕中（明晨 +${SOIL_RULES.restRecovery + homestead.restRecoveryBonus}）`
            : `未翻耕 · 自然恢复（明晨 +${SOIL_RULES.untilledRecovery}）`,
          score: null,
          gradeLabel: '—',
          tileHint: plot.tilled
            ? `空田休耕：每天清晨恢复 ${SOIL_RULES.restRecovery + homestead.restRecoveryBonus} 点活力；上一季：${lastCropName}`
            : `未翻耕的空田每天清晨恢复 ${SOIL_RULES.untilledRecovery} 点活力；上一季：${lastCropName}`,
        };
      }
      const crop = CROPS[plot.cropId];
      const evaluation = evaluateHarvestQuality(plot, plot.cropId, plot.golden);
      const statusLabel = plot.mature
        ? plot.golden
          ? '成熟 · 稻草人祝福'
          : '成熟 · 待收获'
        : plot.watered
          ? `生长中 · 已浇水（${plot.growthDays}/${crop.matureDays}）`
          : `生长中 · 待浇水（${plot.growthDays}/${crop.matureDays}）`;
      return {
        ...base,
        cropId: plot.cropId,
        cropName: crop.name,
        statusLabel,
        score: evaluation.score,
        gradeLabel: plot.golden ? '必得金穗' : `预计${SOIL_GRADE_LABEL[evaluation.grade]}`,
        tileHint: `评分 ${evaluation.score} = 活力 ${evaluation.baseVitality} + 轮作 ${evaluation.rotationBonus} + 照料 ${evaluation.careBonus}${plot.golden ? ' · 稻草人祝福：必得金穗' : ''}`,
      };
    });
    const soil = {
      summary: {
        average,
        rich: unlockedPlots.filter((plot) => plot.vitality >= 88).length,
        tired: unlockedPlots.filter((plot) => plot.vitality < 60).length,
        rotations: stats.rotations,
      },
      tiles,
    };

    // ---- story ----
    const currentChapterId = currentChapter?.id ?? null;
    const chapters: HomesteadChapterView[] = HOMESTEAD_CHAPTERS.map((chapter) => {
      const completed = homestead.chapterCompleted(chapter.id);
      return {
        id: chapter.id,
        index: chapter.index,
        kicker: chapter.kicker,
        title: chapter.title,
        quote: chapter.quote,
        state: completed ? 'completed' : chapter.id === currentChapterId ? 'current' : 'upcoming',
        goals: goalViews(chapter, stats),
        rewardText: chapterRewardText(chapter),
        seedLabels: seedLabelsFor(chapter.reward.seeds),
        badgeLabel: chapter.index === HOMESTEAD_CHAPTERS.length ? '徽章：物语完篇' : undefined,
      };
    });

    return {
      header: {
        day: saveData.farm.day,
        coins: economy.coins,
        estateLevel: level,
        estateTitle: levelDef.title,
        companionName: COMPANION_NAME,
        companionLevel: compLevel,
        companionStageLabel: stageDef.label,
        companionMoodLabel: compMoodLabel,
      },
      overview,
      companion: companionView,
      soil,
      story: { chapters, badges },
    };
  }

  private buildDailyTasks(): { id: string; label: string; done: boolean; hint?: string }[] {
    const { save, farm, companion } = this.deps;
    const daily = save.data.companion.daily.day === save.data.farm.day
      ? save.data.companion.daily
      : { pet: false, play: false, feed: false };
    const careCount = Number(daily.pet) + Number(daily.play) + Number(daily.feed);
    const orders = farm.farm.dailyOrders;
    const todayOrdersDone = orders.some((order) => order.completed);
    const pendingOrders = orders.filter((order) => !order.completed).length;

    const cropsWithRotation = farm.plots.filter(
      (plot) => plot.unlocked && plot.cropId !== null && plot.lastCropId !== null && plot.lastCropId !== plot.cropId,
    );
    const seedCropIds = (Object.keys(CROPS) as CropId[]).filter((cropId) => (farm.farm.seeds[cropId] ?? 0) > 0);
    const emptyTilled = farm.plots.filter((plot) => plot.unlocked && plot.tilled && !plot.cropId);
    const canRotateNow = emptyTilled.some((plot) =>
      seedCropIds.some((cropId) => cropId !== plot.lastCropId),
    );
    const restingPlots = emptyTilled.filter((plot) => plot.vitality < 88);

    return [
      {
        id: 'care',
        label: '照顾小穗 · 轻抚 / 玩耍 / 投喂',
        done: careCount >= 3,
        hint: careCount >= 3 ? '今天的三次照料都完成啦' : `今天已完成 ${careCount} / 3`,
      },
      {
        id: 'rotate',
        label: '换一种作物种下 · 轮作 +10 评分',
        done: cropsWithRotation.length > 0,
        hint: cropsWithRotation.length > 0
          ? `${cropsWithRotation.length} 块田正在轮作新一季`
          : canRotateNow
            ? '空田和不同种类的种子都准备好了'
            : `让下一次收获换一种作物吧（小穗 Lv.${companion.level}）`,
      },
      {
        id: 'rest',
        label: '让土地歇一歇 · 空田休耕',
        done: restingPlots.length === 0,
        hint: restingPlots.length > 0
          ? `${restingPlots.length} 块空田正在慢慢恢复活力`
          : '现在的空田都不算疲惫，风土很好',
      },
      {
        id: 'order',
        label: '完成今天的一笔农产订单',
        done: todayOrdersDone,
        hint: todayOrdersDone
          ? '今天的订单已经开张啦'
          : pendingOrders > 0
            ? `还有 ${pendingOrders} 份订单等待接取或交付`
            : '等清晨的邮差送来新的订单吧',
      },
    ];
  }

  private buildFoods(): HomesteadFoodView[] {
    const { save, economy } = this.deps;
    const foods: HomesteadFoodView[] = [];
    for (const cropId of CROP_IDS) {
      const count = economy.countItem(cropId);
      if (count <= 0) continue;
      foods.push(this.foodView(cropId, itemName(cropId), count));
    }
    for (const id of Object.keys(ARTISAN) as ArtisanId[]) {
      const count = economy.countItem(id);
      if (count <= 0) continue;
      foods.push(this.foodView(id, itemName(id), count));
    }
    for (const fishId of FISH_IDS) {
      if (FISH_SPECIES[fishId].bottle) continue;
      const count = save.data.fishing.fishInventory[fishId] ?? 0;
      if (count <= 0) continue;
      foods.push(this.foodView(fishId, FISH_SPECIES[fishId].name, count));
    }
    return foods.sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      if (a.kind !== b.kind) {
        const order: Record<HomesteadFoodKind, number> = { crop: 0, artisan: 1, fish: 2 };
        return order[a.kind] - order[b.kind];
      }
      return b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN');
    });
  }

  private foodView(itemId: FarmItemId, name: string, count: number): HomesteadFoodView {
    const visual = FOOD_VISUALS[itemId] ?? { icon: '🍃', kind: 'crop' as HomesteadFoodKind, kindLabel: '农产' };
    return {
      itemId,
      name,
      count,
      favorite: isCompanionFavorite(itemId),
      icon: visual.icon,
      kind: visual.kind,
      kindLabel: visual.kindLabel,
    };
  }

  private buildAutoWaterText(): string {
    const { companion } = this.deps;
    if (companion.path !== 'dew') {
      return companion.canChoosePath
        ? '选择晨露使后，清晨会自动照看干田。'
        : '抽叶并选择晨露使后，清晨会自动照看干田。';
    }
    const count = companion.autoWaterCount();
    return `清晨自动浇灌 ${count} 块干燥的已种植田${isCompanionCheerful(companion.mood) ? '（已含雀跃 +1）' : ''}。`;
  }

  private buildHarvestBonusText(): string {
    const { companion } = this.deps;
    if (companion.path !== 'harvest') {
      return companion.canChoosePath
        ? '选择拾穗者后，收获有概率多接住一份果实。'
        : '抽叶并选择拾穗者后，收获有概率多接住一份果实。';
    }
    const chance = Math.round(companion.harvestBonusChance() * 100);
    const extra = companion.harvestBonusExtra();
    const refund = companion.harvestBonusRefundsSeed() ? ' · 返还 1 颗种子' : '';
    return `当前：${chance}% 概率额外获得 ${extra} 份同种作物${refund}。`;
  }

  private buildArtisanBonusText(): string {
    const { companion } = this.deps;
    if (companion.path !== 'artisan') {
      return companion.canChoosePath
        ? '选择小匠星后，手工坊结算有概率多出一份香气。'
        : '抽叶并选择小匠星后，手工坊结算有概率多出一份香气。';
    }
    const chance = Math.round(companion.artisanBonusChance() * 100);
    const extra = companion.artisanBonusExtra();
    return `当前：${chance}% 概率额外产出 ${extra} 份同种手工品。`;
  }
}
