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
    expect(text).toContain('\n  "version": 10');
    const result = validateAndMigrateImportedSave(text);
    expect(result.ok).toBe(true);
    expect(result.data?.version).toBe(10);
    expect(result.data?.farm.day).toBe(13);
    expect(result.data?.farm.coins).toBe(1234);
    expect(result.data?.fishing.totalCaught).toBe(9);
  });

  it('accepts a v0.8 backup and migrates it to v10 defaults', () => {
    const raw = JSON.stringify({
      version: 8,
      farm: { day: 6, coins: 512, tomorrowWeather: 'MISTY' },
      fishing: { caughtSpecies: ['sweetfish'], totalCaught: 2, readBottles: [1] },
      decor: { ownedCounts: { stone_lantern: 1 }, placedSlots: ['stone_lantern'] },
      quality: 'medium',
    });
    const result = validateAndMigrateImportedSave(raw);
    expect(result.ok).toBe(true);
    expect(result.data?.version).toBe(10);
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
    expect(name).toBe('windisle-drift-v1.0-20261210.json');
  });
});
