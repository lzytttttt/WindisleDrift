import { beforeEach, describe, expect, it } from 'vitest';
import { createRng } from '../src/core/utils';
import { installMemoryStorage, createV14Rig } from './testUtils';

describe('v1.4 风铃灵芽「小穗」养成', () => {
  beforeEach(() => installMemoryStorage());

  it('新档为 Lv.1 萌芽，每日轻抚 / 玩耍 / 投喂各一次并正确增加经验与状态', () => {
    const rig = createV14Rig();
    const companion = rig.companion;
    expect(companion.xp).toBe(0);
    expect(companion.level).toBe(1);
    expect(companion.stage).toBe('sprout');
    expect(companion.mood).toBe(72);
    expect(companion.satiety).toBe(72);
    expect(companion.path).toBeNull();
    expect(companion.moodLabel).toBe('雀跃');

    rig.economy.addItem('turnip', 1);
    const careEvents: string[] = [];
    rig.events.on('companion:care', ({ action }) => careEvents.push(action));

    expect(companion.pet().ok).toBe(true);
    expect(companion.xp).toBe(8);
    expect(companion.mood).toBe(82);
    expect(rig.save.data.companion.daily.pet).toBe(true);
    expect(rig.save.data.companion.lastInteractDay).toBe(1);
    const afterPet = companion.xp;
    expect(companion.pet().ok).toBe(false);
    expect(companion.xp).toBe(afterPet);

    expect(companion.play().ok).toBe(true);
    expect(companion.xp).toBe(22);
    expect(companion.mood).toBe(94);
    expect(companion.play().ok).toBe(false);

    const fed = companion.feed('turnip');
    expect(fed.ok).toBe(true);
    expect(fed.favorite).toBe(false);
    expect(companion.xp).toBe(40);
    expect(companion.level).toBe(2);
    expect(companion.mood).toBe(100);
    expect(companion.satiety).toBe(100);
    expect(rig.economy.countItem('turnip')).toBe(0);
    expect(companion.feed('turnip').ok).toBe(false);
    expect(careEvents).toEqual(['pet', 'play', 'feed']);
    expect(rig.save.data.homesteadProgress.stats.companionInteractions).toBe(3);
    expect(rig.save.data.homesteadProgress.stats.companionFeeds).toBe(1);
  });

  it('偏好食物（星露草莓等）额外 +8 经验，空背包投喂失败且不消耗每日次数', () => {
    const rig = createV14Rig();
    const empty = rig.companion.feed('dewberry');
    expect(empty.ok).toBe(false);
    expect(rig.save.data.companion.daily.feed).toBe(false);

    rig.economy.addItem('dewberry', 1);
    const result = rig.companion.feed('dewberry');
    expect(result.ok).toBe(true);
    expect(result).toMatchObject({ favorite: true, xpGained: 26, homesteadXp: 5 });
    expect(rig.companion.xp).toBe(26);
    expect(rig.companion.mood).toBe(82);
    expect(rig.companion.satiety).toBe(100);
    expect(result.message).toContain('最喜欢');
    expect(rig.economy.countItem('dewberry')).toBe(0);
  });

  it('Lv.3 前不可选路；到 Lv.3 后首次选路触发 firstTime 与徽章统计，切换不重复计数', () => {
    const rig = createV14Rig();
    const companion = rig.companion;
    expect(companion.choosePath('dew').ok).toBe(false);
    companion.addXp(74, 'test');
    expect(companion.level).toBe(2);
    expect(companion.choosePath('dew').ok).toBe(false);

    const pathEvents: { path: string; previous: string | null; firstTime: boolean }[] = [];
    rig.events.on('companion:path-chosen', (event) => pathEvents.push(event));
    companion.addXp(1, 'test');
    expect(companion.xp).toBe(75);
    expect(companion.level).toBe(3);
    expect(companion.stage).toBe('leaf');
    expect(companion.canChoosePath).toBe(true);

    expect(companion.choosePath('dew').ok).toBe(true);
    expect(companion.path).toBe('dew');
    expect(pathEvents[0]).toEqual({ path: 'dew', previous: null, firstTime: true });
    expect(rig.save.data.homesteadProgress.stats.companionPathsChosen).toBe(1);
    expect(rig.save.data.homesteadProgress.badges).toContain('path_walker');

    expect(companion.choosePath('dew').ok).toBe(false);
    expect(companion.choosePath('harvest').ok).toBe(true);
    expect(pathEvents[1]).toEqual({ path: 'harvest', previous: 'dew', firstTime: false });
    expect(rig.save.data.homesteadProgress.stats.companionPathsChosen).toBe(1);
  });

  it('Lv.10 花冠与三路径技能数值；低心情只失去雀跃加成', () => {
    const rig = createV14Rig();
    const companion = rig.companion;
    companion.addXp(780, 'test');
    expect(companion.xp).toBe(780);
    expect(companion.level).toBe(10);
    expect(companion.stage).toBe('bloom');
    expect(companion.harvestXpBonus()).toBe(0.28);

    companion.choosePath('dew');
    expect(companion.autoWaterCount()).toBe(7);
    companion.choosePath('harvest');
    expect(companion.harvestBonusChance()).toBe(0.35);
    expect(companion.harvestBonusExtra()).toBe(2);
    expect(companion.harvestBonusRefundsSeed()).toBe(true);
    companion.choosePath('artisan');
    expect(companion.artisanBonusChance()).toBe(0.4);
    expect(companion.artisanBonusExtra()).toBe(2);

    rig.save.data.companion.mood = 40;
    companion.choosePath('dew');
    expect(companion.autoWaterCount()).toBe(6);
    companion.choosePath('harvest');
    expect(companion.harvestBonusChance()).toBe(0.3);
    companion.choosePath('artisan');
    expect(companion.artisanBonusChance()).toBe(0.35);
    expect(companion.moodLabel).toBe('安稳');
  });

  it('跨天衰减公式：无互动 −8 心情；饱食 <30 再 −6；有互动且饱食充足时 +3', () => {
    const rig = createV14Rig();
    const companion = rig.companion;
    rig.farm.processNewDay('CLEAR', 'natural'); // day 2
    expect(companion.mood).toBe(64);
    expect(companion.satiety).toBe(52);
    rig.farm.processNewDay('CLEAR', 'natural'); // day 3
    expect(companion.mood).toBe(56);
    expect(companion.satiety).toBe(32);
    rig.farm.processNewDay('CLEAR', 'natural'); // day 4
    expect(companion.mood).toBe(42);
    expect(companion.satiety).toBe(12);
    rig.farm.processNewDay('CLEAR', 'natural'); // day 5
    expect(companion.mood).toBe(28);
    expect(companion.satiety).toBe(0);
    expect(companion.moodLabel).toBe('蔫蔫');
    expect(rig.save.data.companion.daily.day).toBe(5);

    const happy = createV14Rig();
    expect(happy.companion.pet().ok).toBe(true); // mood 82, lastInteractDay=1
    happy.farm.processNewDay('CLEAR', 'natural');
    expect(happy.companion.satiety).toBe(52);
    expect(happy.companion.mood).toBe(85);
    expect(happy.save.data.companion.daily).toMatchObject({
      day: 2,
      pet: false,
      play: false,
      feed: false,
    });

    // 直接跨 3 天逐日结算（cap 14 以内）。
    const skipped = createV14Rig();
    skipped.companion.onNewDay(4);
    // day2: 64/52, day3: 56/32, day4: 42/12
    expect(skipped.companion.mood).toBe(42);
    expect(skipped.companion.satiety).toBe(12);
  });

  it('小匠星：Lv.10 雀跃时每份排队作物 40% 概率额外 +2，结算与统计一致', () => {
    const rig = createV14Rig();
    rig.companion.addXp(780, 'test');
    rig.companion.choosePath('artisan');
    rig.save.data.farm.upgrades.artisanTable = true;
    rig.economy.addItem('dewberry', 4);
    for (let i = 0; i < 4; i++) {
      expect(rig.economy.queueArtisan('dewberry').ok).toBe(true);
    }
    let bonusQuantity = 0;
    let totalQuantity = 0;
    rig.events.on('farm:artisan-settled', (payload) => {
      bonusQuantity = payload.bonusQuantity;
      totalQuantity = payload.totalQuantity;
    });
    const expectedBonus = [0, 1, 2, 3].reduce((sum, index) => {
      const rng = createRng(2 * 8191 + index * 131 + 17);
      return sum + (rng() < 0.4 ? 2 : 0);
    }, 0);
    rig.farm.processNewDay('CLEAR', 'natural');
    expect(totalQuantity).toBe(4 + expectedBonus);
    expect(bonusQuantity).toBe(expectedBonus);
    expect(rig.economy.countItem('berry_jam')).toBe(4 + expectedBonus);
    expect(rig.save.data.homesteadProgress.stats.artisanCrafted).toBe(4 + expectedBonus);
    expect(rig.save.data.homesteadProgress.xp).toBeGreaterThanOrEqual((4 + expectedBonus) * 10);
  });

  it('没有选择小匠星时手工坊结算与旧版完全相同', () => {
    const rig = createV14Rig();
    rig.companion.addXp(780, 'test');
    rig.companion.choosePath('dew');
    rig.save.data.farm.upgrades.artisanTable = true;
    rig.economy.addItem('dewberry', 2);
    rig.economy.queueArtisan('dewberry');
    rig.economy.queueArtisan('dewberry');
    const lines = rig.economy.settleArtisanQueue(2);
    expect(lines).toEqual([{ inputId: 'dewberry', outputId: 'berry_jam', quantity: 2 }]);
    expect(rig.economy.countItem('berry_jam')).toBe(2);
  });
});
