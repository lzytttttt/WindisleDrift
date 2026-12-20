import { beforeEach, describe, expect, it } from 'vitest';
import {
  HOMESTEAD_BADGES,
  HOMESTEAD_CHAPTERS,
  HOMESTEAD_LEVELS,
  defaultHomesteadStats,
  homesteadLevelForXp,
  homesteadLevelProgress,
} from '../src/config/v14Config';
import { HomesteadProgressSystem } from '../src/gameplay/HomesteadProgressSystem';
import { installMemoryStorage, createRig, createV14Rig } from './testUtils';
import type { EventBus } from '../src/core/EventBus';

function chapterIds(): string[] {
  return HOMESTEAD_CHAPTERS.map((chapter) => chapter.id);
}

describe('v1.4 庄园等级、五章物语与徽章', () => {
  beforeEach(() => installMemoryStorage());

  it('等级阈值 0/120/300/560/900/1320/1820/2420/3140/4000 与进度条', () => {
    expect(HOMESTEAD_LEVELS.map((entry) => entry.xp)).toEqual([
      0, 120, 300, 560, 900, 1320, 1820, 2420, 3140, 4000,
    ]);
    for (const [xp, level] of [
      [0, 1], [119, 1], [120, 2], [299, 2], [300, 3], [559, 3], [560, 4],
      [900, 5], [1319, 5], [1320, 6], [2420, 8], [3999, 9], [4000, 10], [9999, 10],
    ] as const) {
      expect(homesteadLevelForXp(xp), String(xp)).toBe(level);
    }
    const p = homesteadLevelProgress(180);
    expect(p).toMatchObject({ level: 2, currentLevelXp: 120, nextLevelXp: 300, xpInLevel: 60, xpNeeded: 120, isMax: false });
    expect(p.progress01).toBeCloseTo(60 / 180, 8);
    expect(homesteadLevelProgress(4000)).toMatchObject({ level: 10, isMax: true, progress01: 1, nextLevelXp: null });
  });

  it('Lv.2 升级奖励只发一次：+80 币与 1 颗草莓种子，重复 sync 不重复', () => {
    const rig = createV14Rig();
    const levelups: number[] = [];
    rig.events.on('homestead:levelup', ({ level }) => levelups.push(level));
    rig.homesteadProgress.addXp(119, 'test');
    expect(rig.homesteadProgress.level).toBe(1);
    expect(rig.save.data.farm.coins).toBe(150);

    rig.homesteadProgress.addXp(1, 'test');
    expect(rig.homesteadProgress.level).toBe(2);
    expect(rig.homesteadProgress.levelTitle).toBe('晨露园丁');
    expect(rig.save.data.farm.coins).toBe(230);
    expect(rig.save.data.farm.seeds.dewberry).toBe(1);
    expect(rig.save.data.homesteadProgress.claimedLevels).toEqual([2]);
    expect(levelups).toEqual([2]);

    rig.homesteadProgress.sync();
    rig.homesteadProgress.addXp(0, 'ignored');
    rig.homesteadProgress.addXp(-50, 'ignored');
    expect(rig.save.data.farm.coins).toBe(230);
    expect(rig.save.data.farm.seeds.dewberry).toBe(1);
    expect(levelups).toEqual([2]);
  });

  it('一次 addXp(4000) 补齐 Lv.2–10 的九份奖励与被动，不重不漏', () => {
    const rig = createV14Rig();
    const levelups: number[] = [];
    rig.events.on('homestead:levelup', ({ level }) => levelups.push(level));
    rig.homesteadProgress.addXp(4000, 'test');
    expect(rig.homesteadProgress.level).toBe(10);
    expect(rig.homesteadProgress.levelTitle).toBe('晴风庄园主');
    expect(rig.save.data.farm.coins).toBe(150 + 2260);
    expect(rig.save.data.farm.seeds.dewberry).toBe(1);
    expect(rig.save.data.farm.seeds.frost_mint).toBe(1);
    expect(rig.save.data.farm.seeds.glow_melon).toBe(2);
    expect(rig.save.data.farm.seeds.sunflower).toBe(3);
    expect(rig.save.data.farm.seeds.sky_lotus).toBe(3);
    expect(rig.save.data.farm.seeds.turnip).toBe(4);
    expect(rig.save.data.homesteadProgress.claimedLevels).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(levelups).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(rig.homesteadProgress.restRecoveryBonus).toBe(2);
    expect(rig.homesteadProgress.harvestXpBonus).toBe(0.1);
    expect(rig.save.data.homesteadProgress.badges).toContain('land_keeper');
    expect(rig.save.data.homesteadProgress.badges).toContain('legend_homestead');
    expect(rig.save.data.homesteadProgress.chaptersCompleted).toEqual([]);

    rig.homesteadProgress.sync();
    expect(rig.save.data.farm.coins).toBe(150 + 2260);
    expect(levelups).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('旧档式「有经验未领奖」首次同步补发 Lv.2–4，之后重新构造不重复', () => {
    const rig = createRig();
    rig.save.data.homesteadProgress.xp = 560;
    rig.save.data.homesteadProgress.claimedLevels = [];
    const levelups: number[] = [];
    rig.events.on('homestead:levelup', ({ level }) => levelups.push(level));
    const progress = new HomesteadProgressSystem(rig.save, rig.events, rig.economy);
    expect(progress.level).toBe(4);
    expect(rig.save.data.farm.coins).toBe(150 + 80 + 120 + 160);
    expect(rig.save.data.farm.seeds.dewberry).toBe(1);
    expect(rig.save.data.farm.seeds.frost_mint).toBe(1);
    expect(rig.save.data.farm.seeds.glow_melon).toBe(1);
    expect(rig.save.data.homesteadProgress.claimedLevels).toEqual([2, 3, 4]);
    expect(levelups).toEqual([2, 3, 4]);

    const second = new HomesteadProgressSystem(rig.save, rig.events, rig.economy);
    second.sync();
    expect(rig.save.data.farm.coins).toBe(150 + 360);
    expect(levelups).toEqual([2, 3, 4]);
  });

  it('章节只依序完成；达标后续章节在同一轮 sync 继续完成并颁出物语完篇', () => {
    const rig = createV14Rig();
    const progress = rig.homesteadProgress;
    rig.companion.addXp(780, 'test');
    // 提前满足第二章 / 第三章 / 第四、五章需要的各项统计（缺第一章目标）。
    progress.stats.rotations = 12;
    progress.stats.fineHarvests = 10;
    progress.stats.goldHarvests = 10;
    progress.stats.artisanCrafted = 4;
    progress.stats.companionFeeds = 3;
    progress.stats.ordersCompleted = 10;
    progress.stats.homesteadLevel = 10;
    progress.stats.companionLevel = 10;
    progress.stats.companionInteractions = 10;
    progress.stats.companionPathsChosen = 1;
    progress.sync();
    expect(progress.chapterCompleted('chapter_1')).toBe(false);
    expect(progress.chapterCompleted('chapter_2')).toBe(false);
    expect(rig.save.data.homesteadProgress.chaptersCompleted).toEqual([]);

    // 第一章目标达成；同时把 xp 拉到 Lv.8 的门槛。
    rig.save.data.homesteadProgress.xp = 3000;
    progress.stats.harvests = 12;
    progress.stats.ordersCompleted = 10;
    progress.stats.companionInteractions = 10;
    const chapterEvents: string[] = [];
    rig.events.on('homestead:chapter-completed', ({ chapterId }) => chapterEvents.push(chapterId));
    progress.sync();
    expect(rig.save.data.homesteadProgress.chaptersCompleted).toEqual(chapterIds());
    expect(chapterEvents.slice(-5)).toEqual(chapterIds());
    expect(progress.badgeEarned('story_complete')).toBe(true);
    expect(progress.stats.chaptersCompleted).toBe(5);
    expect(progress.stats.homesteadLevel).toBe(10);
    expect(progress.stats.companionLevel).toBe(10);
    expect([...rig.save.data.homesteadProgress.badges].sort()).toEqual(
      HOMESTEAD_BADGES.filter((badge) => rig.save.data.homesteadProgress.badges.includes(badge.id))
        .map((badge) => badge.id)
        .sort(),
    );
    const xpAfter = progress.xp;
    progress.sync();
    expect(progress.xp).toBe(xpAfter);
  });

  it('徽章只发一次；统计快照自动跟随小穗等级与章节数', () => {
    const rig = createV14Rig();
    const progress = rig.homesteadProgress;
    const badges: string[] = [];
    rig.events.on('homestead:badge-earned', ({ badgeId }) => badges.push(badgeId));
    progress.stats.harvests = 1;
    progress.sync();
    progress.sync();
    expect(badges).toEqual(['first_sprout']);
    expect(progress.stats.homesteadLevel).toBe(1);

    rig.companion.addXp(75, 'test');
    expect(progress.stats.companionLevel).toBe(3);
    expect(progress.badgeEarned('land_keeper')).toBe(false);
  });

  it('经验来源：订单 +24、手工每份 +10、照料 +2/+3/+5；非整数向下取整', () => {
    const rig = createV14Rig();
    const progress = rig.homesteadProgress;
    rig.events.emit('farm:order-completed', {
      orderId: 'o1', npcId: 'aoi', itemId: 'turnip', coins: 57, hearts: 1,
    });
    rig.events.emit('farm:artisan-settled', { lines: [], totalQuantity: 3, bonusQuantity: 0 });
    expect(progress.xp).toBe(54);
    expect(progress.stats.ordersCompleted).toBe(1);
    expect(progress.stats.artisanCrafted).toBe(3);

    rig.economy.addItem('turnip', 1);
    rig.companion.pet();
    rig.companion.play();
    rig.companion.feed('turnip');
    expect(progress.xp).toBe(54 + 2 + 3 + 5);
    expect(progress.stats.companionInteractions).toBe(3);
    expect(progress.stats.companionFeeds).toBe(1);

    progress.addXp(2.9, 'test');
    expect(progress.xp).toBe(66);
    progress.addXp(Number.NaN, 'test');
    expect(progress.xp).toBe(66);
  });

  it('五章十五目标与十一徽章的配置完整', () => {
    expect(HOMESTEAD_CHAPTERS).toHaveLength(5);
    expect(HOMESTEAD_CHAPTERS.every((chapter) => chapter.goals.length === 3)).toBe(true);
    expect(HOMESTEAD_CHAPTERS.flatMap((chapter) => chapter.goals)).toHaveLength(15);
    expect(HOMESTEAD_BADGES).toHaveLength(11);
    expect(new Set(HOMESTEAD_BADGES.map((badge) => badge.id)).size).toBe(11);
    const fresh = defaultHomesteadStats();
    expect(fresh).toMatchObject({ homesteadLevel: 1, companionLevel: 1, chaptersCompleted: 0 });
  });
});

// 让 EventBus 类型导入参与类型检查（防止无意删掉依赖接口）。
export type _ProgressEvents = EventBus;
