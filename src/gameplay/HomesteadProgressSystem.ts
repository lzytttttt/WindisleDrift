import {
  HOMESTEAD_BADGES,
  HOMESTEAD_CHAPTERS,
  HOMESTEAD_XP,
  companionLevelForXp,
  homesteadLevelDef,
  homesteadLevelForXp,
  homesteadLevelProgress,
  type HomesteadBadgeDef,
  type HomesteadChapterDef,
  type HomesteadLevelDef,
  type HomesteadStats,
  type LevelProgress,
} from '../config/v14Config';
import { CROPS, type CropId } from '../config/v07FarmConfig';
import type { EventBus } from '../core/EventBus';
import type { SaveManager } from '../utils/SaveManager';
import type { EconomySystem } from './EconomySystem';

interface LevelRewardSeed {
  cropId: CropId;
  count: number;
}

function seedList(seeds: { cropId: CropId; count: number }[]): LevelRewardSeed[] {
  return seeds.map((seed) => ({ cropId: seed.cropId, count: seed.count }));
}

function seedText(seeds: { cropId: CropId; count: number }[]): string {
  if (seeds.length === 0) return '';
  return seeds
    .map((seed) => `${CROPS[seed.cropId].name}种子 ×${seed.count}`)
    .join(' · ');
}

function rewardText(coins: number, xp: number, seeds: { cropId: CropId; count: number }[]): string {
  const parts: string[] = [];
  if (coins > 0) parts.push(`+${coins} 晴风币`);
  if (xp > 0) parts.push(`+${xp} 经验`);
  const seedsPart = seedText(seeds);
  if (seedsPart) parts.push(seedsPart);
  return parts.join(' · ');
}

/**
 * 庄园成长与成就：经验→等级奖励、五章物语、十一枚风土徽章。
 * 纯逻辑，无 three / DOM；所有奖励以持久化列表保证「一次且仅一次」。
 */
export class HomesteadProgressSystem {
  private save: SaveManager;
  private events: EventBus;
  private economy: EconomySystem;
  private processing = false;
  private pendingSync = false;

  constructor(save: SaveManager, events: EventBus, economy: EconomySystem) {
    this.save = save;
    this.events = events;
    this.economy = economy;

    this.events.on('farm:harvested', ({ quality, rotated, homesteadXp }) => {
      const stats = this.stats;
      stats.harvests += 1;
      if (quality === 'silver' || quality === 'gold') stats.fineHarvests += 1;
      if (quality === 'gold') stats.goldHarvests += 1;
      if (rotated) stats.rotations += 1;
      this.save.touch();
      if (homesteadXp > 0) this.addXp(homesteadXp, 'harvest');
      else this.sync();
    });
    this.events.on('farm:order-completed', () => {
      this.stats.ordersCompleted += 1;
      this.save.touch();
      this.addXp(HOMESTEAD_XP.order, 'order');
    });
    this.events.on('farm:artisan-settled', ({ totalQuantity }) => {
      if (totalQuantity <= 0) return;
      this.stats.artisanCrafted += totalQuantity;
      this.save.touch();
      this.addXp(totalQuantity * HOMESTEAD_XP.artisanPerUnit, 'artisan');
    });
    this.events.on('companion:care', ({ action, homesteadXp }) => {
      this.stats.companionInteractions += 1;
      if (action === 'feed') this.stats.companionFeeds += 1;
      this.save.touch();
      const xp = homesteadXp > 0 ? homesteadXp : HOMESTEAD_XP.care[action];
      if (xp > 0) this.addXp(xp, 'care');
      else this.sync();
    });
    this.events.on('companion:levelup', () => this.sync());
    this.events.on('companion:path-chosen', ({ firstTime }) => {
      if (firstTime) {
        this.stats.companionPathsChosen = 1;
        this.save.touch();
      }
      this.sync();
    });
    this.events.on('farm:day', () => this.sync());

    // 立刻补发旧档启程礼已到达等级的奖励（幂等）。
    this.sync();
  }

  private get state() {
    return this.save.data.homesteadProgress;
  }

  get xp(): number {
    return this.state.xp;
  }

  get level(): number {
    return homesteadLevelForXp(this.state.xp);
  }

  get levelTitle(): string {
    return homesteadLevelDef(this.level).title;
  }

  get levelDef(): HomesteadLevelDef {
    return homesteadLevelDef(this.level);
  }

  get nextLevel(): HomesteadLevelDef | null {
    return this.level >= 10 ? null : homesteadLevelDef(this.level + 1);
  }

  get levelProgress(): LevelProgress {
    return homesteadLevelProgress(this.state.xp);
  }

  get stats(): HomesteadStats {
    return this.state.stats;
  }

  get restRecoveryBonus(): number {
    return this.levelDef.restBonus;
  }

  get harvestXpBonus(): number {
    return this.levelDef.harvestXpBonus;
  }

  get chapters(): HomesteadChapterDef[] {
    return HOMESTEAD_CHAPTERS;
  }

  /** 第一个尚未完成的章节（即「正在书写」的章节），全部完成返回 null。 */
  get currentChapter(): HomesteadChapterDef | null {
    return HOMESTEAD_CHAPTERS.find((chapter) => !this.state.chaptersCompleted.includes(chapter.id)) ?? null;
  }

  chapterCompleted(chapterId: string): boolean {
    return this.state.chaptersCompleted.includes(chapterId);
  }

  badgeEarned(badgeId: string): boolean {
    return this.state.badges.includes(badgeId);
  }

  chapterGoalCurrent(stat: keyof HomesteadStats): number {
    return Math.max(0, Math.floor(this.stats[stat] ?? 0));
  }

  /** 只读快照（QA / DebugApi 使用）。 */
  snapshot(): {
    xp: number;
    level: number;
    title: string;
    stats: HomesteadStats;
    chaptersCompleted: string[];
    badges: string[];
  } {
    return {
      xp: this.xp,
      level: this.level,
      title: this.levelTitle,
      stats: { ...this.stats },
      chaptersCompleted: [...this.state.chaptersCompleted],
      badges: [...this.state.badges],
    };
  }

  // ---- xp ---------------------------------------------------------------

  addXp(amount: number, source: string): void {
    const delta = Number.isFinite(amount) ? Math.floor(amount) : 0;
    if (delta <= 0) return;
    this.creditXp(delta, source);
    if (this.processing) {
      this.pendingSync = true;
      return;
    }
    this.sync();
  }

  private creditXp(delta: number, source: string): number {
    if (delta <= 0) return 0;
    const state = this.state;
    const next = Math.min(999_999, state.xp + delta);
    const applied = next - state.xp;
    if (applied <= 0) return 0;
    state.xp = next;
    const level = homesteadLevelForXp(next);
    this.save.touch();
    this.events.emit('homestead:xp', { xp: next, delta: applied, level, source });
    return applied;
  }

  private refreshSnapshot(): boolean {
    const state = this.state;
    const stats = state.stats;
    const companionLevel = companionLevelForXp(this.save.data.companion.xp);
    const homesteadLevel = homesteadLevelForXp(state.xp);
    const chaptersCompleted = state.chaptersCompleted.length;
    let changed = false;
    if (stats.companionLevel !== companionLevel) {
      stats.companionLevel = companionLevel;
      changed = true;
    }
    if (stats.homesteadLevel !== homesteadLevel) {
      stats.homesteadLevel = homesteadLevel;
      changed = true;
    }
    if (stats.chaptersCompleted !== chaptersCompleted) {
      stats.chaptersCompleted = chaptersCompleted;
      changed = true;
    }
    return changed;
  }

  private chapterGoalsMet(chapter: HomesteadChapterDef): boolean {
    return chapter.goals.every((goal) => this.stats[goal.stat] >= goal.target);
  }

  /**
   * 幂等同步：更新派生快照 → 补发未领取的升级奖励 → 颁发新徽章 → 依序完成章节。
   * 通过 processing 防重入与最多 32 轮迭代，保证一次 addXp(4000) 能补齐所有奖励。
   */
  sync(): void {
    if (this.processing) {
      this.pendingSync = true;
      return;
    }
    this.processing = true;
    try {
      let guard = 0;
      do {
        guard += 1;
        this.pendingSync = false;
        let changed = this.refreshSnapshot();

        // 1) 等级奖励：只补发未在 claimedLevels 中的等级。
        const currentLevel = this.level;
        for (let level = 2; level <= currentLevel; level++) {
          if (this.state.claimedLevels.includes(level)) continue;
          const def = homesteadLevelDef(level);
          this.state.claimedLevels.push(level);
          this.state.claimedLevels.sort((a, b) => a - b);
          if (def.coins > 0) this.economy.earnCoins(def.coins);
          for (const seed of def.seeds) this.economy.addSeed(seed.cropId, seed.count);
          this.save.touch();
          this.events.emit('homestead:levelup', {
            level,
            title: def.title,
            coins: def.coins,
            seeds: seedList(def.seeds),
            text: [`Lv.${level} ${def.title}`, rewardText(def.coins, 0, def.seeds), def.passive ?? '']
              .filter((part) => part.length > 0)
              .join(' · '),
          });
          changed = true;
        }

        // 2) 徽章：按定义顺序颁发所有已达到阈值的未获得徽章。
        for (const badge of HOMESTEAD_BADGES) {
          if (this.state.badges.includes(badge.id)) continue;
          if (this.stats[badge.stat] < badge.threshold) continue;
          this.state.badges.push(badge.id);
          this.save.touch();
          this.events.emit('homestead:badge-earned', {
            badgeId: badge.id,
            name: badge.name,
            description: badge.description,
          });
          changed = true;
        }

        // 3) 章节：只允许依序完成第一张未完成章节；若后续章节已达标，下一轮继续。
        const nextChapter = this.currentChapter;
        if (nextChapter && this.chapterGoalsMet(nextChapter)) {
          this.state.chaptersCompleted.push(nextChapter.id);
          const reward = nextChapter.reward;
          if (reward.coins > 0) this.economy.earnCoins(reward.coins);
          for (const seed of reward.seeds) this.economy.addSeed(seed.cropId, seed.count);
          this.creditXp(reward.xp, 'chapter');
          this.save.touch();
          this.events.emit('homestead:chapter-completed', {
            chapterId: nextChapter.id,
            title: `第${nextChapter.index}章 · ${nextChapter.title}`,
            coins: reward.coins,
            xp: reward.xp,
            seeds: seedList(reward.seeds),
            text: rewardText(reward.coins, reward.xp, reward.seeds),
          });
          changed = true;
        }

        const snapshotChanged = this.refreshSnapshot();
        if (snapshotChanged) changed = true;

        if (!changed && !this.pendingSync) {
          if (snapshotChanged) {
            this.save.touch();
          }
          break;
        }
      } while (guard < 32);
      this.refreshSnapshot();
      this.save.touch();
    } finally {
      this.processing = false;
      this.pendingSync = false;
    }
  }

  /** 给 UI 用的下一个未获徽章列表等。 */
  unearnedBadges(): HomesteadBadgeDef[] {
    return HOMESTEAD_BADGES.filter((badge) => !this.state.badges.includes(badge.id));
  }
}
