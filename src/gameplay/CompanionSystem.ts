import {
  COMPANION_CARE_ACTIONS,
  COMPANION_FAVORITES,
  COMPANION_LEVEL_XP,
  COMPANION_MAX_LEVEL,
  COMPANION_NAME,
  COMPANION_PATHS,
  companionArtisanBonus,
  companionAutoWaterCount,
  companionCareHomesteadXp,
  companionCareXp,
  companionHarvestBonus,
  companionLevelForXp,
  companionMoodLabel,
  companionPathDef,
  companionStageDef,
  companionStageForLevel,
  companionXpBonus,
  defaultDailyCompanion,
  isCompanionCheerful,
  isCompanionFavorite,
  isCompanionPathId,
  type CompanionAction,
  type CompanionPathId,
  type CompanionStageId,
} from '../config/v14Config';
import { itemName, type FarmItemId } from '../config/v07FarmConfig';
import type { EventBus } from '../core/EventBus';
import { clamp } from '../core/utils';
import type { SaveManager } from '../utils/SaveManager';
import type { EconomySystem } from './EconomySystem';

export interface CompanionActionResult {
  ok: boolean;
  action: CompanionAction | 'choosePath';
  message: string;
  xpGained?: number;
  homesteadXp?: number;
  levelUp?: boolean;
  stageUp?: boolean;
  favorite?: boolean;
}

export interface CompanionVisualState {
  stage: CompanionStageId;
  path: CompanionPathId | null;
  mood: number;
}

function unlockTextForLevel(level: number): string {
  if (level >= 10) return '花冠完全绽放 · 路径大师技能生效';
  if (level === 6) return '含苞阶段 · 路径进阶技能解锁';
  if (level === 3) return '抽叶阶段 · 可自由选择成长方向';
  return `晨风相伴加成提升至 ${Math.round(companionXpBonus(level) * 100)}%`;
}

/**
 * 风铃灵芽「小穗」：纯逻辑的养成状态机。
 * 状态全部落在 SaveManager.data.companion；不依赖 three / DOM。
 * 小穗的技能不主动执行浇水/收获，而是向协调器暴露只读数值回调，
 * 由 FarmSystem / EconomySystem 在各自原有时序里调用，保证可测试与确定性。
 */
export class CompanionSystem {
  readonly name = COMPANION_NAME;
  private save: SaveManager;
  private events: EventBus;
  private economy: EconomySystem;

  constructor(save: SaveManager, events: EventBus, economy: EconomySystem) {
    this.save = save;
    this.events = events;
    this.economy = economy;
    this.events.on('farm:harvested', ({ companionXp }) => {
      if (companionXp > 0) this.addXp(companionXp, 'harvest');
    });
    this.events.on('farm:day', ({ day }) => this.onNewDay(day));
  }

  private get state() {
    return this.save.data.companion;
  }

  get xp(): number {
    return this.state.xp;
  }

  get level(): number {
    return companionLevelForXp(this.state.xp);
  }

  get stage(): CompanionStageId {
    return companionStageForLevel(this.level);
  }

  get mood(): number {
    return this.state.mood;
  }

  get satiety(): number {
    return this.state.satiety;
  }

  get moodLabel(): string {
    return companionMoodLabel(this.state.mood);
  }

  get isCheerful(): boolean {
    return isCompanionCheerful(this.state.mood);
  }

  get path(): CompanionPathId | null {
    return this.level >= 3 ? this.state.path : null;
  }

  get pathName(): string {
    return companionPathDef(this.path)?.name ?? '尚未选择方向';
  }

  get canChoosePath(): boolean {
    return this.level >= 3;
  }

  visualState(): CompanionVisualState {
    return { stage: this.stage, path: this.path, mood: this.state.mood };
  }

  // ---- care actions -------------------------------------------------------

  private ensureToday(): number {
    const day = Math.max(1, Math.floor(this.save.data.farm.day));
    if (this.state.daily.day !== day) this.state.daily = defaultDailyCompanion(day);
    return day;
  }

  private markInteracted(day: number): void {
    this.state.lastInteractDay = day;
  }

  pet(): CompanionActionResult {
    const day = this.ensureToday();
    if (this.state.daily.pet) {
      return { ok: false, action: 'pet', message: '小穗今天已经享受过轻抚啦，明天再来摸摸它吧。' };
    }
    this.state.daily.pet = true;
    this.markInteracted(day);
    this.state.mood = clamp(this.state.mood + 10, 0, 100);
    const xpGained = companionCareXp('pet');
    const before = this.level;
    this.addXp(xpGained, 'care');
    const message = '小穗眯起眼睛，把脑袋往你的掌心蹭了蹭。';
    const homesteadXp = companionCareHomesteadXp('pet');
    this.emitCare('pet', message, xpGained, false, homesteadXp);
    return {
      ok: true,
      action: 'pet',
      message: `${message} 小穗经验 +${xpGained} · 心情 +10`,
      xpGained,
      homesteadXp,
      levelUp: this.level > before,
    };
  }

  play(): CompanionActionResult {
    const day = this.ensureToday();
    if (this.state.daily.play) {
      return { ok: false, action: 'play', message: '小穗今天已经玩得很尽兴啦，它正抱着叶子打盹呢。' };
    }
    this.state.daily.play = true;
    this.markInteracted(day);
    this.state.mood = clamp(this.state.mood + 12, 0, 100);
    const xpGained = companionCareXp('play');
    const before = this.level;
    this.addXp(xpGained, 'care');
    const message = '小穗追着风里的叶子转了三圈，叶子铃铃地响。';
    const homesteadXp = companionCareHomesteadXp('play');
    this.emitCare('play', message, xpGained, false, homesteadXp);
    return {
      ok: true,
      action: 'play',
      message: `${message} 小穗经验 +${xpGained} · 心情 +12`,
      xpGained,
      homesteadXp,
      levelUp: this.level > before,
    };
  }

  feed(itemId: FarmItemId): CompanionActionResult {
    const day = this.ensureToday();
    if (this.state.daily.feed) {
      return { ok: false, action: 'feed', message: '小穗今天已经吃得饱饱的啦，明天再给它带好吃的吧。' };
    }
    if (!this.economy.removeItem(itemId, 1)) {
      return { ok: false, action: 'feed', message: '背包里还没有可投喂的农产，先去收获一些吧。' };
    }
    const favorite = isCompanionFavorite(itemId);
    this.state.daily.feed = true;
    this.markInteracted(day);
    this.state.mood = clamp(this.state.mood + 10, 0, 100);
    this.state.satiety = clamp(this.state.satiety + 35, 0, 100);
    const xpGained = companionCareXp('feed', favorite);
    const before = this.level;
    this.addXp(xpGained, 'care');
    const name = itemName(itemId);
    const message = favorite
      ? `是小穗最喜欢的${name}！它开心得原地转了一圈。`
      : `小穗接过${name}，小口小口地吃完了。`;
    const homesteadXp = companionCareHomesteadXp('feed');
    this.emitCare('feed', message, xpGained, favorite, homesteadXp, itemId);
    return {
      ok: true,
      action: 'feed',
      message: `${message} 小穗经验 +${xpGained} · 心情 +10 · 饱食 +35${favorite ? ' · 最爱加成 +8' : ''}`,
      xpGained,
      homesteadXp,
      levelUp: this.level > before,
      favorite,
    };
  }

  private emitCare(
    action: CompanionAction,
    message: string,
    xp: number,
    favorite: boolean,
    homesteadXp: number,
    itemId?: FarmItemId,
  ): void {
    this.save.touch();
    this.events.emit('companion:care', {
      action,
      message,
      xp,
      mood: this.state.mood,
      satiety: this.state.satiety,
      favorite,
      itemId,
      homesteadXp,
    });
  }

  // ---- path ---------------------------------------------------------------

  choosePath(path: CompanionPathId): CompanionActionResult {
    if (!isCompanionPathId(path)) {
      return { ok: false, action: 'choosePath', message: '这条成长方向还很陌生，先看看三张路径卡吧。' };
    }
    const def = companionPathDef(path);
    if (!def) return { ok: false, action: 'choosePath', message: '这条成长方向还很陌生。' };
    const level = this.level;
    if (level < 3) {
      return {
        ok: false,
        action: 'choosePath',
        message: '小穗还在萌芽期，Lv.3 抽叶后才能选择成长方向。',
      };
    }
    const previous = this.state.path;
    if (previous === path) {
      return { ok: false, action: 'choosePath', message: `小穗已经走在「${def.name}」的路上了。` };
    }
    this.state.path = path;
    const firstTime = this.save.data.homesteadProgress.stats.companionPathsChosen < 1;
    this.save.touch();
    this.events.emit('companion:path-chosen', { path, previous, firstTime });
    const firstSkill = def.skills[0];
    return {
      ok: true,
      action: 'choosePath',
      message: firstTime
        ? `成长方向 · ${def.name}：${firstSkill.text}`
        : `小穗换上了「${def.name}」的方向：${firstSkill.text}`,
    };
  }

  // ---- progression --------------------------------------------------------

  /** 累计经验、推导等级/阶段并依次发出事件；达到上限后不再增加。 */
  addXp(amount: number, source: string): void {
    const delta = Number.isFinite(amount) ? Math.floor(amount) : 0;
    if (delta <= 0) return;
    const beforeXp = this.state.xp;
    const beforeLevel = companionLevelForXp(beforeXp);
    const beforeStage = companionStageForLevel(beforeLevel);
    const nextXp = Math.min(COMPANION_LEVEL_XP[COMPANION_LEVEL_XP.length - 1], beforeXp + delta);
    const applied = nextXp - beforeXp;
    if (applied <= 0) return;
    this.state.xp = nextXp;
    const afterLevel = companionLevelForXp(nextXp);
    const afterStage = companionStageForLevel(afterLevel);
    this.save.touch();
    this.events.emit('companion:xp', {
      xp: nextXp,
      delta: applied,
      level: afterLevel,
      source,
    });
    for (let level = beforeLevel + 1; level <= afterLevel; level++) {
      const stage = companionStageForLevel(level);
      this.events.emit('companion:levelup', {
        level,
        stage,
        title: companionStageDef(stage).label,
        unlockText: unlockTextForLevel(level),
      });
    }
    if (afterStage !== beforeStage) {
      this.events.emit('companion:evolved', {
        from: beforeStage,
        to: afterStage,
        level: afterLevel,
        title: companionStageDef(afterStage).label,
      });
    }
  }

  /**
   * 跨天：每个清晨饱食 −20；前一天没有互动则心情 −8；饱食 <30 再 −6；
   * 否则若饱食 ≥50 且有互动，心情 +3。最多结算 14 个清晨，防止怪物旧档卡顿。
   */
  onNewDay(newDay: number): void {
    const state = this.state;
    const today = Math.max(1, Math.floor(Number.isFinite(newDay) ? newDay : 1));
    if (today <= state.daily.day) return;
    const from = state.daily.day;
    const steps = Math.min(Math.max(0, today - from), 14);
    let mood = state.mood;
    let satiety = state.satiety;
    for (let offset = 0; offset < steps; offset++) {
      const day = from + offset + 1;
      satiety = Math.max(0, satiety - 20);
      if (state.lastInteractDay < day - 1) mood = Math.max(0, mood - 8);
      if (satiety < 30) mood = Math.max(0, mood - 6);
      else if (satiety >= 50 && state.lastInteractDay >= day - 1) mood = Math.min(100, mood + 3);
    }
    state.mood = clamp(Math.round(mood), 0, 100);
    state.satiety = clamp(Math.round(satiety), 0, 100);
    state.daily = defaultDailyCompanion(today);
    this.save.touch();
  }

  // ---- skill queries (read-only for coordinators / FarmSystem / Economy) ---

  /** 通用「晨风相伴」：收获庄园经验 +10%～+28%。 */
  harvestXpBonus(): number {
    return companionXpBonus(this.level);
  }

  autoWaterCount(): number {
    if (this.path !== 'dew') return 0;
    return companionAutoWaterCount(this.level, this.mood);
  }

  harvestBonusChance(): number {
    return companionHarvestBonus(this.level, this.mood, this.path === 'harvest').chance;
  }

  harvestBonusExtra(): number {
    return companionHarvestBonus(this.level, this.mood, this.path === 'harvest').extra;
  }

  harvestBonusRefundsSeed(): boolean {
    return companionHarvestBonus(this.level, this.mood, this.path === 'harvest').refundsSeed;
  }

  artisanBonusChance(): number {
    return companionArtisanBonus(this.level, this.mood, this.path === 'artisan').chance;
  }

  artisanBonusExtra(): number {
    return companionArtisanBonus(this.level, this.mood, this.path === 'artisan').extra;
  }

  /** 给 UI 用的路径技能摘要；当前生效与下一级解锁。 */
  pathSummary(path: CompanionPathId): { currentSkill: string; nextSkill: string } {
    const def = COMPANION_PATHS.find((entry) => entry.id === path);
    const level = this.level;
    if (!def) return { currentSkill: '', nextSkill: '' };
    const unlocked = def.skills.filter((skill) => level >= skill.level);
    const next = def.skills.find((skill) => level < skill.level);
    const current = unlocked.length > 0 ? `Lv.${unlocked[unlocked.length - 1].level} ${unlocked[unlocked.length - 1].name}` : '尚未解锁';
    const nextText = next ? `Lv.${next.level} ${next.name}` : '已达最高阶';
    return { currentSkill: current, nextSkill: nextText };
  }
}

export { COMPANION_CARE_ACTIONS, COMPANION_FAVORITES, COMPANION_MAX_LEVEL, companionMoodLabel };
