import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportSaveJson,
  saveFileName,
  validateAndMigrateImportedSave,
} from '../src/gameplay/SavePortability';
import { SaveManager } from '../src/utils/SaveManager';
import { installMemoryStorage } from './testUtils';

describe('v1.0 save JSON portability', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('exports a pretty JSON backup that imports back losslessly', () => {
    const save = new SaveManager();
    save.data.farm.day = 13;
    save.data.farm.coins = 1234;
    save.data.fishing.totalCaught = 9;
    const text = exportSaveJson(save.data);
    expect(text).toContain('\n  "version": 11');
    const result = validateAndMigrateImportedSave(text);
    expect(result.ok).toBe(true);
    expect(result.data?.version).toBe(11);
    expect(result.data?.farm.day).toBe(13);
    expect(result.data?.farm.coins).toBe(1234);
    expect(result.data?.fishing.totalCaught).toBe(9);
  });

  it('accepts a v0.8 backup and migrates it to v11 defaults', () => {
    const raw = JSON.stringify({
      version: 8,
      farm: { day: 6, coins: 512, tomorrowWeather: 'MISTY' },
      fishing: { caughtSpecies: ['sweetfish'], totalCaught: 2, readBottles: [1] },
      decor: { ownedCounts: { stone_lantern: 1 }, placedSlots: ['stone_lantern'] },
      quality: 'medium',
    });
    const result = validateAndMigrateImportedSave(raw);
    expect(result.ok).toBe(true);
    expect(result.data?.version).toBe(11);
    expect(result.data?.farm.day).toBe(6);
    expect(result.data?.farm.coins).toBe(512);
    expect(result.data?.fishing.totalCaught).toBe(2);
    expect(result.data?.bottleQuests.status.bottle_02).toBe('active');
    expect(result.data?.onboarding.completed).toBe(true);
    expect(result.data?.finale.unlocked).toBe(false);
  });

  it('migrates a v0.9 backup and unlocks the finale after five stamps', () => {
    const raw = JSON.stringify({
      version: 9,
      farm: { day: 14, coins: 940 },
      bottleQuests: {
        status: {
          bottle_01: 'completed',
          bottle_02: 'completed',
          bottle_03: 'completed',
          bottle_04: 'completed',
          bottle_05: 'completed',
        },
        stamps: ['橘色站台', '雨夜归灯', '霜羽浮标', '篝火暖汤', '风屿晴航'],
      },
      cooking: { dishes: { smoked_creek_fish: 1 }, unlockedRecipes: ['smoked_creek_fish'] },
    });
    const result = validateAndMigrateImportedSave(raw);
    expect(result.ok).toBe(true);
    expect(result.data?.farm.day).toBe(14);
    expect(result.data?.cooking.dishes.smoked_creek_fish).toBe(1);
    expect(result.data?.finale.unlocked).toBe(true);
    expect(result.data?.onboarding.completed).toBe(true);
  });

  it('rejects corrupt JSON and leaves the live save untouched', () => {
    const save = new SaveManager();
    save.data.farm.coins = 321;
    save.flush();
    const before = save.exportSaveJson();
    const result = save.importSaveJson('{ this is not json');
    expect(result.ok).toBe(false);
    expect(save.exportSaveJson()).toBe(before);
    expect(save.data.farm.coins).toBe(321);
  });

  it('rejects negative coins, wrong field types and unknown versions', () => {
    const negative = validateAndMigrateImportedSave(
      JSON.stringify({ version: 9, farm: { day: 2, coins: -1 } }),
    );
    expect(negative.ok).toBe(false);
    expect(negative.message).toContain('金币');

    const stringCoins = validateAndMigrateImportedSave(
      JSON.stringify({ version: 9, farm: { day: 2, coins: 'many' } }),
    );
    expect(stringCoins.ok).toBe(false);

    const badVersion = validateAndMigrateImportedSave(JSON.stringify({ version: 99 }));
    expect(badVersion.ok).toBe(false);
    expect(badVersion.message).toContain('版本');
  });

  it('generates the documented dated backup filename', () => {
    const name = saveFileName(new Date(2026, 11, 10));
    expect(name).toBe('windisle-drift-v1.4-20261210.json');
  });

  it('round-trips v11 companion and homesteadProgress blocks through export / import', () => {
    const save = new SaveManager();
    save.data.companion.xp = 200;
    save.data.companion.mood = 88;
    save.data.companion.satiety = 64;
    save.data.companion.path = 'dew';
    save.data.companion.daily = { day: 3, pet: true, play: false, feed: true };
    save.data.companion.lastInteractDay = 3;
    save.data.homesteadProgress.xp = 560;
    save.data.homesteadProgress.chaptersCompleted = ['chapter_1'];
    save.data.homesteadProgress.badges = ['first_sprout', 'path_walker'];
    save.data.homesteadProgress.claimedLevels = [2, 3, 4];
    save.data.homesteadProgress.stats.harvests = 9;
    const text = exportSaveJson(save.data);
    const result = validateAndMigrateImportedSave(text);
    expect(result.ok).toBe(true);
    expect(result.data?.version).toBe(11);
    expect(result.data?.companion).toEqual({
      xp: 200,
      mood: 88,
      satiety: 64,
      path: 'dew',
      daily: { day: 3, pet: true, play: false, feed: true },
      lastInteractDay: 3,
    });
    expect(result.data?.homesteadProgress.xp).toBe(560);
    expect(result.data?.homesteadProgress.claimedLevels).toEqual([2, 3, 4]);
    expect(result.data?.homesteadProgress.stats.harvests).toBe(9);
  });

  it('migrates a v1.0–1.3 backup to v11 without losing onboarding or old blocks, and grants the seed', () => {
    const raw = JSON.stringify({
      version: 10,
      activatedBeacons: ['0'],
      farm: {
        day: 9,
        coins: 777,
        discoveredCrops: ['turnip', 'dewberry'],
        upgrades: { scarecrow: true },
        npcHearts: { aoi: 2, nami: 1 },
        plots: [{ index: 0, cropId: 'turnip', growthDays: 1, mature: true, golden: true }],
      },
      onboarding: { completed: false, skipped: false, stepsDone: [], rewardClaimed: false },
    });
    const result = validateAndMigrateImportedSave(raw);
    expect(result.ok).toBe(true);
    expect(result.data?.version).toBe(11);
    expect(result.data?.farm.coins).toBe(777);
    expect(result.data?.farm.plots[0]).toMatchObject({ cropId: 'turnip', mature: true, golden: true, vitality: 78 });
    expect(result.data?.onboarding).toEqual({
      completed: false,
      skipped: false,
      stepsDone: [],
      rewardClaimed: false,
    });
    // 48 + 50 + 36 + 20 = 154 → companion 92；homestead 154
    expect(result.data?.homesteadProgress.xp).toBe(154);
    expect(result.data?.companion.xp).toBe(92);
    expect(result.data?.homesteadProgress.claimedLevels).toEqual([]);
  });

  it('rejects structurally broken v11 companion blocks before touching a live save', () => {
    const save = new SaveManager();
    save.data.farm.coins = 444;
    save.flush();
    const before = save.exportSaveJson();
    const bad = save.importSaveJson(
      JSON.stringify({ version: 11, companion: { xp: -10, daily: 'never' } }),
    );
    expect(bad.ok).toBe(false);
    expect(bad.message).toContain('灵芽');
    expect(save.exportSaveJson()).toBe(before);
    const badProgress = save.importSaveJson(
      JSON.stringify({ version: 11, homesteadProgress: { xp: 10, chaptersCompleted: 'all' } }),
    );
    expect(badProgress.ok).toBe(false);
    expect(save.data.farm.coins).toBe(444);
  });
});
