import { beforeEach, describe, expect, it } from 'vitest';
import {
  SOIL_RULES,
  companionArtisanBonus,
  companionAutoWaterCount,
  companionHarvestBonus,
  companionLevelForXp,
  companionStageForLevel,
  companionXpBonus,
  evaluateHarvestQuality,
  qualityCoinBonus,
  qualityXpBase,
} from '../src/config/v14Config';
import type { GameEvents } from '../src/core/EventBus';
import { installMemoryStorage, createV14Rig } from './testUtils';

describe('v1.4 风土纯函数与配置', () => {
  beforeEach(() => installMemoryStorage());

  it('以 66 / 92 与 golden 覆盖判定品级，并给出完整评分分项', () => {
    const base = { lastCropId: null, careDays: 0, golden: false };
    expect(evaluateHarvestQuality({ ...base, vitality: 65 }, 'turnip').grade).toBe('normal');
    expect(evaluateHarvestQuality({ ...base, vitality: 66 }, 'turnip').grade).toBe('silver');
    expect(evaluateHarvestQuality({ ...base, vitality: 91 }, 'turnip').grade).toBe('silver');
    expect(evaluateHarvestQuality({ ...base, vitality: 92 }, 'turnip').grade).toBe('gold');
    expect(evaluateHarvestQuality({ ...base, vitality: 20, golden: true }, 'turnip').grade).toBe('gold');

    const rotated = evaluateHarvestQuality(
      { vitality: 72, lastCropId: 'turnip', careDays: 2, golden: false },
      'dewberry',
    );
    expect(rotated).toMatchObject({
      score: 88,
      baseVitality: 72,
      rotationBonus: 10,
      careBonus: 6,
      rotated: true,
      grade: 'silver',
    });
    const same = evaluateHarvestQuality(
      { vitality: 72, lastCropId: 'dewberry', careDays: 9, golden: false },
      'dewberry',
    );
    expect(same.rotated).toBe(false);
    expect(same.careBonus).toBe(SOIL_RULES.maxCareScore);
    expect(same.score).toBe(84);
  });

  it('品级赏金、经验基础与灵芽技能表符合数值文档', () => {
    expect(qualityCoinBonus(38, 'normal')).toBe(0);
    expect(qualityCoinBonus(38, 'silver')).toBe(6);
    expect(qualityCoinBonus(38, 'gold')).toBe(11);
    expect(qualityCoinBonus(340, 'silver')).toBe(51);
    expect(qualityCoinBonus(340, 'gold')).toBe(102);
    expect(qualityXpBase('turnip')).toBe(12);
    expect(qualityXpBase('sky_lotus')).toBe(24);

    expect(companionXpBonus(1)).toBe(0.1);
    expect(companionXpBonus(10)).toBe(0.28);
    expect(companionLevelForXp(0)).toBe(1);
    expect(companionLevelForXp(30)).toBe(2);
    expect(companionLevelForXp(75)).toBe(3);
    expect(companionLevelForXp(285)).toBe(6);
    expect(companionLevelForXp(780)).toBe(10);
    expect(companionStageForLevel(1)).toBe('sprout');
    expect(companionStageForLevel(3)).toBe('leaf');
    expect(companionStageForLevel(6)).toBe('bud');
    expect(companionStageForLevel(10)).toBe('bloom');

    expect(companionAutoWaterCount(2, 100)).toBe(0);
    expect(companionAutoWaterCount(3, 69)).toBe(2);
    expect(companionAutoWaterCount(3, 70)).toBe(3);
    expect(companionAutoWaterCount(6, 50)).toBe(4);
    expect(companionAutoWaterCount(10, 70)).toBe(7);
    expect(companionHarvestBonus(2, 100, true)).toEqual({ chance: 0, extra: 0, refundsSeed: false });
    expect(companionHarvestBonus(3, 50, true)).toEqual({ chance: 0.1, extra: 1, refundsSeed: false });
    expect(companionHarvestBonus(6, 50, true)).toEqual({ chance: 0.2, extra: 1, refundsSeed: true });
    expect(companionHarvestBonus(10, 70, true)).toEqual({ chance: 0.35, extra: 2, refundsSeed: true });
    expect(companionHarvestBonus(10, 70, false).chance).toBe(0);
    expect(companionArtisanBonus(3, 50, true)).toEqual({ chance: 0.15, extra: 1 });
    expect(companionArtisanBonus(6, 70, true)).toEqual({ chance: 0.3, extra: 1 });
    expect(companionArtisanBonus(10, 70, true)).toEqual({ chance: 0.4, extra: 2 });
    expect(companionArtisanBonus(10, 70, false).chance).toBe(0);
  });
});

describe('v1.4 田块风土与收获结算', () => {
  beforeEach(() => installMemoryStorage());

  it('新田默认 78 / null / 0；第一茬萝卜为评分 81 的银辉', () => {
    const rig = createV14Rig();
    const plot = rig.farm.plot(0)!;
    expect(plot.vitality).toBe(78);
    expect(plot.lastCropId).toBeNull();
    expect(plot.careDays).toBe(0);

    let harvested: GameEvents['farm:harvested'] | null = null;
    rig.events.on('farm:harvested', (payload) => {
      harvested = payload;
    });

    expect(rig.farm.till(0).ok).toBe(true);
    expect(rig.farm.plant(0, 'turnip').ok).toBe(true);
    expect(rig.farm.water(0).ok).toBe(true);
    rig.farm.processNewDay('CLEAR', 'natural');
    expect(rig.farm.plot(0)?.careDays).toBe(1);
    const result = rig.farm.harvest(0);
    expect(result.ok).toBe(true);
    expect(result).toMatchObject({
      quality: 'silver',
      score: 81,
      quantity: 1,
      extraQuantity: 0,
      bonusCoins: 6,
      homesteadXp: 20,
      companionXp: 5,
      rotated: false,
    });
    expect(rig.economy.countItem('turnip')).toBe(1);
    expect(rig.save.data.farm.coins).toBe(156);
    expect(rig.save.data.farm.plots[0]).toMatchObject({
      vitality: 72,
      lastCropId: 'turnip',
      careDays: 0,
      golden: false,
    });
    expect(harvested).not.toBeNull();
    expect(harvested!).toMatchObject({
      index: 0,
      cropId: 'turnip',
      quality: 'silver',
      score: 81,
      quantity: 1,
      extraQuantity: 0,
      bonusCoins: 6,
      homesteadXp: 20,
      companionXp: 5,
      rotated: false,
    });
    // 小穗 5 经验（写作时尚未受 Homestead 的等级影响）；庄园 20 经验。
    expect(rig.companion.xp).toBe(5);
    expect(rig.homesteadProgress.xp).toBe(20);
    expect(rig.homesteadProgress.stats.harvests).toBe(1);
    expect(rig.homesteadProgress.stats.fineHarvests).toBe(1);
    expect(rig.homesteadProgress.stats.goldHarvests).toBe(0);
  });

  it('轮作接着种草莓：评分 88；两次连作复采后活力 64 / 56', () => {
    const rig = createV14Rig();
    rig.economy.addSeed('dewberry', 1);
    rig.farm.till(0);
    rig.farm.plant(0, 'turnip');
    rig.farm.water(0);
    rig.farm.processNewDay('CLEAR', 'natural');
    rig.farm.harvest(0);

    rig.farm.plant(0, 'dewberry');
    const growNight = (): void => {
      rig.farm.water(0);
      rig.farm.processNewDay('CLEAR', 'natural');
    };
    growNight();
    growNight();
    expect(rig.farm.plot(0)?.mature).toBe(true);
    const rotatedHarvest = rig.farm.harvest(0);
    expect(rotatedHarvest).toMatchObject({ quality: 'silver', score: 88, rotated: true, quantity: 1 });
    expect(rig.farm.plot(0)?.vitality).toBe(72);

    growNight();
    growNight();
    const repeat1 = rig.farm.harvest(0);
    expect(repeat1).toMatchObject({ quality: 'silver', score: 78, rotated: false });
    expect(rig.farm.plot(0)?.vitality).toBe(64);

    growNight();
    growNight();
    const repeat2 = rig.farm.harvest(0);
    expect(repeat2).toMatchObject({ quality: 'silver', score: 70, rotated: false });
    expect(rig.farm.plot(0)?.vitality).toBe(56);
  });

  it('不浇水的夜晚不增加 growthDays / careDays；空田休耕恢复可被等级加成', () => {
    const rig = createV14Rig();
    rig.farm.till(1);
    rig.farm.plant(0, 'turnip');
    const dry = rig.farm.processNewDay('CLEAR', 'natural');
    expect(rig.farm.plot(0)?.growthDays).toBe(0);
    expect(rig.farm.plot(0)?.careDays).toBe(0);
    // 所有已解锁空田：0 号未翻耕 +2、1 号已翻耕 +6；其余 14 块未翻耕 +2。
    expect(rig.farm.plot(0)?.vitality).toBe(80);
    expect(rig.farm.plot(1)?.vitality).toBe(84);
    expect(dry.soilRecovered).toBe(16);

    rig.farm.setModifiers({ restRecoveryBonus: () => 2 });
    const before = rig.farm.plot(1)!.vitality;
    rig.farm.processNewDay('CLEAR', 'natural');
    expect(rig.farm.plot(1)?.vitality).toBe(before + 8);

    const maxed = rig.farm.plot(2)!;
    maxed.vitality = 99;
    rig.farm.processNewDay('CLEAR', 'natural');
    expect(maxed.vitality).toBe(100);
  });

  it('稻草人 golden 强制金穗：20 活力也发 2 份与 30% 赏金', () => {
    const rig = createV14Rig();
    const plot = rig.farm.plot(0)!;
    plot.tilled = true;
    plot.cropId = 'turnip';
    plot.growthDays = 1;
    plot.mature = true;
    plot.golden = true;
    plot.vitality = 20;
    const result = rig.farm.harvest(0);
    expect(result).toMatchObject({
      quality: 'gold',
      score: 20,
      quantity: 2,
      bonusCoins: 11,
      homesteadXp: 26,
      companionXp: 6,
    });
    expect(rig.economy.countItem('turnip')).toBe(2);
    expect(rig.save.data.farm.coins).toBe(161);
    expect(plot.golden).toBe(false);
    expect(rig.homesteadProgress.stats.goldHarvests).toBe(1);
    expect(rig.homesteadProgress.stats.fineHarvests).toBe(1);
  });

  it('给拾穗者注入确定概率 1.0 时，额外 2 份并返还 1 颗种子，事件与返回值一致', () => {
    const rig = createV14Rig();
    rig.farm.setModifiers({
      companionExtraCropChance: () => 1,
      companionExtraCropCount: () => 2,
      companionSeedRefund: () => true,
    });
    let payload: { extraQuantity: number; companionSeed: boolean; quantity: number } | null = null;
    rig.events.on('farm:harvested', (value) => {
      payload = value;
    });
    rig.farm.till(0);
    rig.farm.plant(0, 'turnip');
    const seedsAfterPlant = rig.save.data.farm.seeds.turnip ?? 0;
    rig.farm.water(0);
    rig.farm.processNewDay('CLEAR', 'natural');
    const result = rig.farm.harvest(0);
    expect(result).toMatchObject({ quantity: 1, extraQuantity: 2, quality: 'silver' });
    expect(rig.economy.countItem('turnip')).toBe(3);
    expect(rig.save.data.farm.seeds.turnip).toBe(seedsAfterPlant + 1);
    expect(payload).not.toBeNull();
    expect(payload!).toMatchObject({ quantity: 1, extraQuantity: 2, companionSeed: true });
  });

  it('晨露使 waterFromCompanion 只浇已种植干田，确定性且 source=companion', () => {
    const rig = createV14Rig();
    for (const index of [0, 1, 2, 3]) {
      rig.farm.till(index);
      rig.farm.plant(index, 'turnip');
    }
    rig.farm.setModifiers({});
    const sources: string[] = [];
    rig.events.on('farm:watered', ({ source }) => sources.push(source));
    expect(rig.farm.waterFromCompanion(2, 3)).toBe(2);
    expect(rig.farm.plots.slice(0, 4).filter((plot) => plot.watered)).toHaveLength(2);
    expect(rig.farm.plots.slice(4).some((plot) => plot.watered)).toBe(false);
    expect(sources).toEqual(['companion']);
    expect(rig.farm.lastWateredSource).toBe('companion');
    expect(rig.farm.waterFromCompanion(2, 3)).toBe(2);
    expect(rig.farm.plots.slice(0, 4).every((plot) => plot.watered)).toBe(true);
    expect(rig.farm.waterFromCompanion(2, 3)).toBe(0);
    expect(sources).toEqual(['companion', 'companion']);
  });
});
