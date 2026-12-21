import { beforeEach, describe, expect, it } from 'vitest';
import {
  SAVE_V02_KEY,
  SAVE_V03_KEY,
  SAVE_V04_KEY,
  SAVE_V05_KEY,
  SAVE_V06_KEY,
  SAVE_V07_KEY,
  SAVE_V08_KEY,
  SAVE_V09_KEY,
  SAVE_V10_KEY,
  SAVE_V11_KEY,
  SAVE_V12_KEY,
  installMemoryStorage,
} from './testUtils';
import { SaveManager, type SaveDataV12 } from '../src/utils/SaveManager';
import { companionLevelForXp, homesteadLevelForXp } from '../src/config/v14Config';
import {
  DUNGEON_START_TILE,
  defaultDungeonData,
  deriveDungeonRunSeed,
  generateDungeonRun,
  sanitizeDungeonData,
  type DungeonRunState,
} from '../src/config/v15Config';

describe('SaveManager v1.0', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('creates a fresh v12 journey with 150 coins, 16 plots and all legacy blocks', () => {
    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    expect(save.data.farm.coins).toBe(150);
    expect(save.data.farm.seeds.turnip).toBe(4);
    expect(save.data.farm.plots.filter((plot) => plot.unlocked)).toHaveLength(16);
    expect(save.data.fishing.totalCaught).toBe(0);
    expect(save.data.fishing.castCount).toBe(0);
    expect(save.data.fishing.readBottles).toEqual([]);
    expect(save.data.decor.placedSlots).toHaveLength(8);
    expect(save.data.decor.placedSlots.every((slot) => slot === null)).toBe(true);
    expect(save.data.decor.unlockedIds).not.toContain('drift_windchime');
    expect(save.data.cooking.dishes).toEqual({});
    expect(save.data.buff.activeRecipeId).toBeNull();
    expect(save.data.homestead.plan).toBeNull();
    expect(Object.values(save.data.bottleQuests.status)).toEqual([
      'unread',
      'unread',
      'unread',
      'unread',
      'unread',
    ]);
    expect(save.data.market.orders).toEqual([]);
    expect(save.data.onboarding.completed).toBe(false);
    expect(save.data.onboarding.stepsDone).toEqual([]);
    expect(save.data.finale).toEqual({ unlocked: false, watchedCount: 0 });
  });

  it('migrates v0.2 beacons, shards, paints, postcards and met NPCs losslessly', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V02_KEY,
      JSON.stringify({
        version: 2,
        activatedBeacons: ['0', '4'],
        collectedShards: [1, 2, 7],
        completedDeliveries: ['sea_reply'],
        activeDeliveryId: 'snow_bell',
        bellRungForQuest2: true,
        unlockedPaints: ['classic', 'sunset'],
        currentPaintId: 'sunset',
        unlockedPostcards: ['windmill'],
        sonarHornUnlocked: true,
        metNpcs: ['aoi', 'nami'],
      }),
    );
    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    expect(save.data.activatedBeacons).toEqual(['0', '4']);
    expect(save.data.collectedShards).toEqual([1, 2, 7]);
    expect(save.data.completedDeliveries).toEqual(['sea_reply']);
    expect(save.data.activeDeliveryId).toBe('snow_bell');
    expect(save.data.bellRungForQuest2).toBe(true);
    expect(save.data.currentPaintId).toBe('sunset');
    expect(save.data.unlockedPostcards).toEqual(['windmill']);
    expect(save.data.sonarHornUnlocked).toBe(true);
    expect(save.data.metNpcs).toEqual(['aoi', 'nami']);
    expect(save.data.farm.plots).toHaveLength(24);
    expect(save.data.fishing.fishInventory).toEqual({});
    expect(save.data.decor.ownedCounts).toEqual({});
    expect(storage.getItem(SAVE_V12_KEY)).toBeTruthy();
  });

  it('migrates a v0.7 farm save and fills fishing/decor/cooking defaults', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V07_KEY,
      JSON.stringify({
        version: 7,
        activatedBeacons: ['3'],
        collectedShards: [9],
        unlockedPaints: ['classic'],
        currentPaintId: 'classic',
        metNpcs: ['shiro'],
        farm: {
          day: 7,
          coins: 640,
          tomorrowWeather: 'MISTY',
          seeds: { dewberry: 2 },
          crops: { turnip: 3 },
          upgrades: { expanded24: true, sprinklerCount: 2, scarecrow: true, artisanTable: true },
          npcHearts: { nami: 4 },
          discoveredCrops: ['turnip'],
        },
      }),
    );
    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    expect(save.data.farm.day).toBe(7);
    expect(save.data.farm.coins).toBe(640);
    expect(save.data.onboarding.completed).toBe(true);
    expect(save.data.onboarding.rewardClaimed).toBe(true);
    expect(save.data.farm.tomorrowWeather).toBe('MISTY');
    expect(save.data.farm.upgrades.sprinklerCount).toBe(2);
    expect(save.data.farm.npcHearts.nami).toBe(4);
    expect(save.data.farm.plots.every((plot) => plot.unlocked)).toBe(true);
    expect(save.data.fishing.totalCaught).toBe(0);
    expect(save.data.fishing.castCount).toBe(0);
    expect(save.data.decor.placedSlots).toHaveLength(8);
    expect(save.data.cooking.unlockedRecipes).toEqual([]);
    expect(storage.getItem(SAVE_V12_KEY)).toBeTruthy();
  });

  it('survives broken JSON and clamps dirty v0.8 fields instead of throwing', () => {
    const storage = installMemoryStorage();
    storage.setItem(SAVE_V08_KEY, '{ definitely not json');
    const broken = new SaveManager();
    expect(broken.data.version).toBe(12);
    expect(broken.data.farm.coins).toBe(150);

    storage.setItem(
      SAVE_V08_KEY,
      JSON.stringify({
        version: 8,
        farm: {
          day: -4,
          coins: -99,
          tomorrowWeather: 'SUNNY',
          plots: [{ index: 0, cropId: 'not_a_crop', growthDays: -7 }],
          upgrades: { sprinklerCount: 9 },
          npcHearts: { nami: 99 },
        },
        fishing: {
          caughtSpecies: ['sweetfish', 'not_a_fish'],
          totalCaught: -8,
          readBottles: [0, 9, -2],
          fishInventory: { sweetfish: 2, bad_fish: 99 },
        },
        decor: {
          ownedCounts: { stone_lantern: 2, bad_decor: 1 },
          placedSlots: ['stone_lantern', 'bad_decor', null],
        },
      }),
    );
    const dirty = new SaveManager();
    expect(dirty.data.farm.day).toBe(1);
    expect(dirty.data.farm.coins).toBe(0);
    expect(dirty.data.farm.tomorrowWeather).toBe('CLEAR');
    expect(dirty.data.farm.plots).toHaveLength(24);
    expect(dirty.data.farm.upgrades.sprinklerCount).toBe(2);
    expect(dirty.data.farm.npcHearts.nami).toBe(5);
    expect(dirty.data.fishing.caughtSpecies).toEqual(['sweetfish']);
    expect(dirty.data.fishing.totalCaught).toBe(1);
    expect(dirty.data.fishing.castCount).toBe(1);
    expect(dirty.data.fishing.readBottles).toEqual([0]);
    expect(dirty.data.fishing.fishInventory).toEqual({ sweetfish: 2 });
    expect(dirty.data.decor.ownedCounts).toEqual({ stone_lantern: 2 });
    expect(dirty.data.decor.placedSlots[0]).toBe('stone_lantern');
    expect(dirty.data.decor.placedSlots[1]).toBeNull();
    expect(dirty.data.decor.placedSlots).toHaveLength(8);
    expect(dirty.data.bottleQuests.status.bottle_01).toBe('active');
  });

  it('migrates a full v0.8 save losslessly and maps readBottles to active clues', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V08_KEY,
      JSON.stringify({
        version: 8,
        activatedBeacons: ['1'],
        collectedShards: [2, 4],
        farm: {
          day: 12,
          coins: 987,
          tomorrowWeather: 'SUNSHOWER',
          seeds: { turnip: 3 },
          crops: { dewberry: 4 },
          artisan: { berry_jam: 2 },
          shippingBin: { turnip: 1 },
          upgrades: { expanded24: true, sprinklerCount: 1, scarecrow: true, artisanTable: true },
          npcHearts: { aoi: 4, nami: 2 },
          discoveredCrops: ['turnip', 'dewberry'],
        },
        fishing: {
          caughtSpecies: ['sweetfish', 'moon_jelly'],
          totalCaught: 17,
          readBottles: [0, 3],
          fishInventory: { sweetfish: 5, moon_jelly: 1 },
        },
        decor: {
          ownedCounts: { stone_lantern: 2, drift_windchime: 1 },
          placedSlots: ['stone_lantern', null, null, 'stone_lantern'],
        },
        quality: 'medium',
        paperGrain: 0.12,
      }),
    );
    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    expect(save.data.farm.day).toBe(12);
    expect(save.data.farm.coins).toBe(987);
    expect(save.data.farm.artisan.berry_jam).toBe(2);
    expect(save.data.farm.npcHearts.aoi).toBe(4);
    expect(save.data.fishing.totalCaught).toBe(17);
    expect(save.data.fishing.castCount).toBe(17);
    expect(save.data.fishing.caughtSpecies).toEqual(['sweetfish', 'moon_jelly']);
    expect(save.data.fishing.fishInventory).toEqual({ sweetfish: 5, moon_jelly: 1 });
    expect(save.data.decor.ownedCounts.stone_lantern).toBe(2);
    expect(save.data.decor.placedSlots[0]).toBe('stone_lantern');
    expect(save.data.decor.unlockedIds).toContain('drift_windchime');
    expect(save.data.bottleQuests.status.bottle_01).toBe('active');
    expect(save.data.bottleQuests.status.bottle_04).toBe('active');
    expect(save.data.bottleQuests.status.bottle_02).toBe('unread');
    expect(save.data.quality).toBe('medium');
    expect(save.data.paperGrain).toBe(0.12);
    expect(storage.getItem(SAVE_V12_KEY)).toBeTruthy();
  });

  it('round-trips v0.9 cooking, buff, homestead, bottle and market blocks', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V09_KEY,
      JSON.stringify({
        version: 9,
        farm: { day: 10, coins: 432, tomorrowWeather: 'CLEAR' },
        cooking: {
          dishes: { smoked_creek_fish: 3, starlight_fish_soup: 1 },
          unlockedRecipes: ['smoked_creek_fish', 'starlight_fish_soup'],
        },
        buff: { activeRecipeId: 'smoked_creek_fish', expiresOnDay: 11 },
        homestead: {
          lastVisitDay: 9,
          visitedNpcId: 'aoi',
          visitGiftClaimed: true,
          plan: {
            npcId: 'aoi',
            targetAnchorId: 'north_west',
            targetX: 24,
            targetZ: 5,
            targetHeading: 1,
            themeId: 'seabreeze_picnic',
            dialogueKey: 'test',
            dialogue: 'test dialogue',
            giftItem: 'seed:sky_lotus',
            giftLabel: '1 颗天空星铃花种子',
            day: 10,
          },
        },
        bottleQuests: {
          status: {
            bottle_01: 'completed',
            bottle_02: 'active',
            bottle_03: 'unread',
            bottle_04: 'unread',
            bottle_05: 'unread',
          },
          stamps: ['橘色站台'],
          completedDay: { bottle_01: 6 },
        },
        market: {
          day: 10,
          orders: [
            {
              id: 'mkt_10_0_smoked_creek_fish',
              recipeId: 'smoked_creek_fish',
              basePrice: 48,
              marketMultiplier: 1.6,
              fulfilled: false,
            },
          ],
        },
      }),
    );
    const save = new SaveManager();
    expect(save.data.cooking.dishes.smoked_creek_fish).toBe(3);
    expect(save.data.buff.activeRecipeId).toBe('smoked_creek_fish');
    expect(save.data.buff.expiresOnDay).toBe(11);
    expect(save.data.homestead.visitedNpcId).toBe('aoi');
    expect(save.data.homestead.plan?.themeId).toBe('seabreeze_picnic');
    expect(save.data.bottleQuests.stamps).toEqual(['橘色站台']);
    expect(save.data.bottleQuests.completedDay.bottle_01).toBe(6);
    expect(save.data.market.orders).toHaveLength(1);
    expect(save.data.market.orders[0].recipeId).toBe('smoked_creek_fish');
    // A v0.9 save with day 10 is a returning traveller: no forced tutorial.
    expect(save.data.onboarding.completed).toBe(true);
    expect(save.data.onboarding.rewardClaimed).toBe(true);
    expect(save.data.onboarding.skipped).toBe(false);
  });

  it('migrates v0.9 to v10 losslessly and unlocks the finale at five stamps', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V09_KEY,
      JSON.stringify({
        version: 9,
        farm: { day: 21, coins: 2048, tomorrowWeather: 'AURORA' },
        fishing: { caughtSpecies: ['sweetfish', 'moon_jelly'], totalCaught: 33, castCount: 51 },
        decor: { ownedCounts: { stone_lantern: 3 }, placedSlots: [null, null, 'stone_lantern'] },
        cooking: { dishes: { starlight_fish_soup: 2 }, unlockedRecipes: ['starlight_fish_soup'] },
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
      }),
    );
    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    expect(save.data.farm.day).toBe(21);
    expect(save.data.farm.coins).toBe(2048);
    expect(save.data.fishing.totalCaught).toBe(33);
    expect(save.data.fishing.castCount).toBe(51);
    expect(save.data.decor.ownedCounts.stone_lantern).toBe(3);
    expect(save.data.cooking.dishes.starlight_fish_soup).toBe(2);
    expect(save.data.bottleQuests.stamps).toHaveLength(5);
    expect(save.data.onboarding.completed).toBe(true);
    expect(save.data.finale.unlocked).toBe(true);
    expect(storage.getItem(SAVE_V12_KEY)).toBeTruthy();
  });

  it('keeps fresh v10 onboarding progress across a reload', () => {
    const first = new SaveManager();
    expect(first.data.onboarding.completed).toBe(false);
    expect(first.markOnboardingStep('sail_or_glide')).toBe(true);
    first.flush();

    const reloaded = new SaveManager();
    expect(reloaded.data.onboarding.completed).toBe(false);
    expect(reloaded.data.onboarding.stepsDone).toEqual(['sail_or_glide']);
    expect(reloaded.data.onboarding.rewardClaimed).toBe(false);
  });

  it('rejects a corrupted import without mutating the current journey', () => {
    const save = new SaveManager();
    save.data.farm.coins = 777;
    save.flush();
    const before = JSON.stringify(save.data);

    const broken = save.importSaveJson('{ definitely not json');
    expect(broken.ok).toBe(false);
    expect(JSON.stringify(save.data)).toBe(before);

    const negative = save.importSaveJson(
      JSON.stringify({ version: 9, farm: { day: 4, coins: -20 } }),
    );
    expect(negative.ok).toBe(false);
    expect(negative.message).toContain('金币');
    expect(save.data.farm.coins).toBe(777);

    const wrongType = save.importSaveJson(
      JSON.stringify({ version: 9, farm: { day: 4, coins: '999' } }),
    );
    expect(wrongType.ok).toBe(false);
    expect(save.data.farm.coins).toBe(777);
  });

  it('creates a fresh v12 journey with companion, homesteadProgress and soil defaults', () => {
    const storage = installMemoryStorage();
    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    expect(save.data.companion).toMatchObject({
      xp: 0,
      mood: 72,
      satiety: 72,
      path: null,
      lastInteractDay: 0,
      daily: { day: 1, pet: false, play: false, feed: false },
    });
    expect(save.data.homesteadProgress).toMatchObject({
      xp: 0,
      chaptersCompleted: [],
      badges: [],
      claimedLevels: [],
    });
    expect(save.data.homesteadProgress.stats.homesteadLevel).toBe(1);
    expect(save.data.homesteadProgress.stats.companionLevel).toBe(1);
    for (const plot of save.data.farm.plots) {
      expect(plot.vitality).toBe(78);
      expect(plot.lastCropId).toBeNull();
      expect(plot.careDays).toBe(0);
    }
    save.touch();
    save.flush();
    expect(storage.getItem(SAVE_V12_KEY)).toBeTruthy();
    expect(storage.getItem(SAVE_V10_KEY)).toBeNull();
  });

  it('migrates a full v10 (v1.3) save losslessly and grants the scaled old-friend seed', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V10_KEY,
      JSON.stringify({
        version: 10,
        activatedBeacons: ['0', '2'],
        collectedShards: [1, 5],
        metNpcs: ['aoi', 'mugi'],
        unlockedPaints: ['classic', 'sunset'],
        currentPaintId: 'sunset',
        onboarding: { completed: true, skipped: false, stepsDone: [], rewardClaimed: true },
        farm: {
          day: 12,
          coins: 987,
          tomorrowWeather: 'SUNSHOWER',
          seeds: { dewberry: 3 },
          crops: { turnip: 4 },
          artisan: { berry_jam: 2 },
          shippingBin: { turnip: 1 },
          upgrades: { expanded24: true, sprinklerCount: 2, scarecrow: true, artisanTable: true },
          npcHearts: { aoi: 4, nami: 2, shiro: 3 },
          discoveredCrops: ['turnip', 'dewberry', 'sky_lotus'],
          plots: [
            { index: 0, unlocked: true, tilled: true, watered: true, cropId: 'dewberry', growthDays: 1, mature: false, golden: false },
          ],
        },
        fishing: {
          caughtSpecies: ['sweetfish', 'moon_jelly'],
          totalCaught: 17,
          readBottles: [0, 3],
          fishInventory: { sweetfish: 5, moon_jelly: 1 },
        },
        decor: {
          ownedCounts: { stone_lantern: 2, drift_windchime: 1 },
          placedSlots: ['stone_lantern', null, null, 'stone_lantern'],
        },
        cooking: { dishes: { smoked_creek_fish: 2 }, unlockedRecipes: ['smoked_creek_fish'] },
        bottleQuests: {
          status: {
            bottle_01: 'completed',
            bottle_02: 'completed',
            bottle_03: 'unread',
            bottle_04: 'unread',
            bottle_05: 'unread',
          },
          stamps: ['橘色站台', '雨夜归灯'],
          completedDay: { bottle_01: 3, bottle_02: 6 },
        },
        quality: 'high',
        paperGrain: 0.1,
      }),
    );
    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    expect(save.data.farm.day).toBe(12);
    expect(save.data.farm.coins).toBe(987);
    expect(save.data.farm.crops).toEqual({ turnip: 4 });
    expect(save.data.farm.artisan).toEqual({ berry_jam: 2 });
    expect(save.data.farm.npcHearts.aoi).toBe(4);
    expect(save.data.farm.npcHearts.mugi).toBe(0);
    expect(save.data.farm.upgrades.expanded24).toBe(true);
    expect(save.data.farm.plots[0]).toMatchObject({
      cropId: 'dewberry',
      growthDays: 1,
      mature: false,
      vitality: 78,
      lastCropId: null,
      careDays: 0,
    });
    expect(save.data.fishing.fishInventory).toEqual({ sweetfish: 5, moon_jelly: 1 });
    expect(save.data.decor.ownedCounts.stone_lantern).toBe(2);
    expect(save.data.bottleQuests.status.bottle_01).toBe('completed');
    expect(save.data.bottleQuests.stamps).toEqual(['橘色站台', '雨夜归灯']);
    expect(save.data.onboarding).toEqual({
      completed: true,
      skipped: false,
      stepsDone: [],
      rewardClaimed: true,
    });
    // 旧档分 = 66 + 75 + 108 + 80 + 20 + 40 = 389
    expect(save.data.homesteadProgress.xp).toBe(389);
    expect(save.data.homesteadProgress.claimedLevels).toEqual([]);
    expect(save.data.homesteadProgress.chaptersCompleted).toEqual([]);
    expect(save.data.homesteadProgress.badges).toEqual([]);
    expect(save.data.homesteadProgress.stats.homesteadLevel).toBe(3);
    expect(save.data.homesteadProgress.stats.companionLevel).toBe(5);
    expect(save.data.homesteadProgress.stats.harvests).toBe(0);
    expect(save.data.companion).toMatchObject({
      xp: 233,
      mood: 72,
      satiety: 72,
      path: null,
      lastInteractDay: 12,
      daily: { day: 12, pet: false, play: false, feed: false },
    });
    expect(save.data.quality).toBe('high');
    expect(save.data.paperGrain).toBe(0.1);
    expect(storage.getItem(SAVE_V12_KEY)).toBeTruthy();
    // 旧键保留，允许回退到 v1.3 构建。
    expect(storage.getItem(SAVE_V10_KEY)).toBeTruthy();
  });

  it('keeps v10 onboarding progress intact instead of treating v1.0–1.3 saves as pre-tutorial', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V10_KEY,
      JSON.stringify({
        version: 10,
        farm: { day: 5, coins: 320 },
        onboarding: {
          completed: false,
          skipped: false,
          stepsDone: ['sail_or_glide'],
          rewardClaimed: false,
        },
      }),
    );
    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    expect(save.data.onboarding).toEqual({
      completed: false,
      skipped: false,
      stepsDone: ['sail_or_glide'],
      rewardClaimed: false,
    });
    // 没有新字段的 v10 档按旧档分发启程礼：昨日 4 天 × 6 = 24；不会重置 onboarding。
    expect(save.data.homesteadProgress.xp).toBe(24);
    expect(save.data.companion.xp).toBe(14);
  });

  it('sanitises dirty v11 new blocks and drops unknown or non-prefix chapter / badge / level ids', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V11_KEY,
      JSON.stringify({
        version: 11,
        farm: {
          day: 9,
          coins: 500,
          plots: [
            { index: 0, cropId: 'turnip', growthDays: 1, mature: true, vitality: 999, lastCropId: 'not_a_crop', careDays: -4 },
            { index: 1, vitality: -99, lastCropId: 'dewberry', careDays: 1.9 },
          ],
        },
        companion: {
          xp: 9999,
          mood: 999,
          satiety: -20,
          path: 'harvest',
          daily: { day: 9, pet: true, play: 'yes', feed: 1 },
          lastInteractDay: -5,
        },
        homesteadProgress: {
          xp: -50,
          chaptersCompleted: ['chapter_2', 'chapter_3', 'unknown', 'chapter_2'],
          badges: ['gold_legend', 'unknown', 'gold_legend'],
          claimedLevels: [2, 3, 99, 1, 2],
          stats: { harvests: 8.9, fineHarvests: -3, goldHarvests: 'many', artisanCrafted: 150 },
        },
      }),
    );
    const save = new SaveManager();
    expect(save.data.farm.plots[0]).toMatchObject({
      vitality: 100,
      lastCropId: null,
      careDays: 0,
    });
    expect(save.data.farm.plots[1]).toMatchObject({
      vitality: 20,
      lastCropId: 'dewberry',
      careDays: 1,
    });
    expect(save.data.companion).toEqual({
      xp: 780,
      mood: 100,
      satiety: 0,
      path: 'harvest',
      daily: { day: 9, pet: true, play: false, feed: false },
      lastInteractDay: 0,
    });
    expect(save.data.homesteadProgress.xp).toBe(0);
    expect(save.data.homesteadProgress.claimedLevels).toEqual([]);
    expect(save.data.homesteadProgress.chaptersCompleted).toEqual([]);
    expect(save.data.homesteadProgress.badges).toEqual(['gold_legend']);
    expect(save.data.homesteadProgress.stats).toMatchObject({
      harvests: 8,
      fineHarvests: 0,
      goldHarvests: 0,
      artisanCrafted: 150,
      companionLevel: 10,
      homesteadLevel: 1,
      chaptersCompleted: 0,
    });
  });

  it('drops the path when sanitised companion xp is below level 3 and on missing v11 blocks gives no legacy bonus', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V11_KEY,
      JSON.stringify({
        version: 11,
        farm: { day: 20, coins: 3000, discoveredCrops: ['turnip', 'sky_lotus'] },
        companion: { xp: 10, mood: 72, satiety: 72, path: 'dew', daily: { day: 20 } },
      }),
    );
    const save = new SaveManager();
    expect(save.data.companion.path).toBeNull();
    expect(save.data.companion.xp).toBe(10);
    expect(save.data.homesteadProgress.xp).toBe(0);
    expect(save.data.homesteadProgress.claimedLevels).toEqual([]);
  });

  it('reset removes the current v12 key and every legacy key so the old journey cannot return', () => {
    const storage = installMemoryStorage();
    const legacyKeys: { key: string; version: number }[] = [
      { key: SAVE_V11_KEY, version: 11 },
      { key: SAVE_V10_KEY, version: 10 },
      { key: SAVE_V09_KEY, version: 9 },
      { key: SAVE_V08_KEY, version: 8 },
      { key: SAVE_V07_KEY, version: 7 },
      { key: SAVE_V06_KEY, version: 6 },
      { key: SAVE_V05_KEY, version: 5 },
      { key: SAVE_V04_KEY, version: 4 },
      { key: SAVE_V03_KEY, version: 3 },
      { key: SAVE_V02_KEY, version: 2 },
    ];
    for (const { key, version } of legacyKeys) {
      storage.setItem(key, JSON.stringify({ version, farm: { day: 9, coins: 900 } }));
    }
    storage.setItem(SAVE_V12_KEY, JSON.stringify({ version: 12, farm: { day: 9, coins: 900 } }));
    const save = new SaveManager();
    save.flush();
    const allKeys = [SAVE_V12_KEY, ...legacyKeys.map((entry) => entry.key)];
    for (const key of allKeys) {
      expect(storage.getItem(key), key).toBeTruthy();
    }
    save.reset();
    for (const key of allKeys) {
      expect(storage.getItem(key), key).toBeNull();
    }
    const reloaded = new SaveManager();
    expect(reloaded.data.farm.day).toBe(1);
    expect(reloaded.data.farm.coins).toBe(150);
  });
});

function makeValidDungeonRun(): DungeonRunState {
  const day = 7;
  const id = 1;
  const seed = deriveDungeonRunSeed(day, id);
  const raw: DungeonRunState = {
    id,
    seed,
    day,
    bestFloorAtStart: 0,
    explorationAtStart: 0,
    floorIndex: 1,
    floors: generateDungeonRun(seed, day, id, [], []),
    playerTile: DUNGEON_START_TILE,
    lantern: 12,
    lanternMax: 12,
    sand: 0,
    boons: [],
    strideCounter: 0,
    mossWickUsed: false,
    trial: null,
    pendingAltarTile: null,
    altarOptions: [],
    foundRelics: [],
    foundLore: [],
    visitedCount: 1,
  };
  // 用配置自身的深清洗规范一次，确保夹具与运行时读档后的形状完全一致。
  const canonical = sanitizeDungeonData({ ...defaultDungeonData(), activeRun: raw }).activeRun;
  if (!canonical) throw new Error('generated dungeon run fixture is not valid');
  return canonical;
}

describe('SaveManager v1.5 dungeon schema v12', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('creates a fresh v12 save with the default dungeon block and writes only on flush', () => {
    const storage = installMemoryStorage();
    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    expect(save.data.dungeon).toEqual(defaultDungeonData());
    expect(save.data.dungeon).toMatchObject({
      introSeen: false,
      runsStarted: 0,
      sand: 0,
      relics: [],
      lore: [],
      upgrades: { lantern: 0, satchel: 0, wayfinder: 0, tide_breath: 0, scout: 0 },
      stats: {
        steps: 0,
        runsCompleted: 0,
        runsCleared: 0,
        bestFloor: 0,
        treasures: 0,
        guardians: 0,
        altars: 0,
        moss: 0,
        sandEarned: 0,
      },
      activeRun: null,
    });
    // 新档只在首次 touch/flush 后落盘，不会凭空生成旧键。
    expect(storage.length).toBe(0);
    save.touch();
    save.flush();
    expect(storage.getItem(SAVE_V12_KEY)).toBeTruthy();
    expect(storage.getItem(SAVE_V11_KEY)).toBeNull();
    const written = JSON.parse(storage.getItem(SAVE_V12_KEY)!) as { version: number; dungeon: unknown };
    expect(written.version).toBe(12);
    expect(written.dungeon).toEqual(defaultDungeonData());
  });

  it('migrates a full v11 save to v12 losslessly without re-granting the old-friend gift', () => {
    const storage = installMemoryStorage();
    const fixture = JSON.parse(new SaveManager().exportSaveJson()) as Partial<SaveDataV12> & {
      version: number;
    };
    fixture.version = 11;
    delete fixture.dungeon;
    fixture.farm!.day = 18;
    fixture.farm!.coins = 2468;
    fixture.onboarding = {
      completed: false,
      skipped: false,
      stepsDone: ['sail_or_glide'],
      rewardClaimed: false,
    };
    fixture.companion = {
      xp: 200,
      mood: 88,
      satiety: 64,
      path: 'dew',
      daily: { day: 3, pet: true, play: false, feed: true },
      lastInteractDay: 3,
    };
    fixture.homesteadProgress = {
      xp: 560,
      chaptersCompleted: ['chapter_1'],
      badges: ['first_sprout'],
      claimedLevels: [2, 3, 4],
      stats: {
        ...fixture.homesteadProgress!.stats,
        harvests: 9,
        companionLevel: companionLevelForXp(200),
        homesteadLevel: homesteadLevelForXp(560),
        chaptersCompleted: 1,
      },
    };
    storage.setItem(SAVE_V11_KEY, JSON.stringify(fixture));

    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    expect(save.data.dungeon).toEqual(defaultDungeonData());
    // 除 version / dungeon 外，v11 的所有字段原样保留。
    expect(save.data).toEqual({ ...fixture, version: 12, dungeon: defaultDungeonData() });
    // v11→v12 不得按旧档再次发放小穗 / 庄园启程礼。
    expect(save.data.companion.xp).toBe(200);
    expect(save.data.homesteadProgress.xp).toBe(560);
    // onboarding 的部分进度保持原样，不被误判为旧档而重置。
    expect(save.data.onboarding).toEqual({
      completed: false,
      skipped: false,
      stepsDone: ['sail_or_glide'],
      rewardClaimed: false,
    });
    // 迁移结果写入当前 v12 键，同时保留 v11 旧键供回退。
    expect(JSON.parse(storage.getItem(SAVE_V12_KEY)!)).toEqual(save.data);
    expect(storage.getItem(SAVE_V11_KEY)).toBeTruthy();
  });

  it('sanitises a dirty v12 dungeon block on read and writes the repaired snapshot back', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V12_KEY,
      JSON.stringify({
        version: 12,
        farm: { day: 11, coins: 432 },
        dungeon: {
          introSeen: 'yes',
          runsStarted: -5,
          sand: -100,
          relics: ['tide_conch', 'not_a_relic', 'tide_conch', 42],
          lore: ['echo_bell', 'echo_bell', 'not_a_lore'],
          upgrades: { lantern: 99, satchel: -3, wayfinder: 1.9, tide_breath: 'two', scout: 2, bogus: 5 },
          stats: { steps: 8.7, runsCompleted: -1, runsCleared: 3, bestFloor: 99, treasures: 'many' },
          activeRun: { id: 'broken', floors: [] },
        },
      }),
    );
    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    expect(save.data.farm.coins).toBe(432);
    expect(save.data.dungeon).toEqual({
      introSeen: false,
      runsStarted: 0,
      sand: 0,
      relics: ['tide_conch'],
      lore: ['echo_bell'],
      upgrades: { lantern: 3, satchel: 0, wayfinder: 1, tide_breath: 0, scout: 2 },
      stats: {
        steps: 8,
        runsCompleted: 0,
        runsCleared: 3,
        bestFloor: 3,
        treasures: 0,
        guardians: 0,
        altars: 0,
        moss: 0,
        sandEarned: 0,
      },
      activeRun: null,
    });
    // read() 对当前档执行 persist(normalized)，脏数据修复后立刻回写。
    const written = JSON.parse(storage.getItem(SAVE_V12_KEY)!) as {
      version: number;
      dungeon: unknown;
    };
    expect(written.version).toBe(12);
    expect(written.dungeon).toEqual(save.data.dungeon);
  });

  it('reports hasProgress when only the dungeon block has progress', () => {
    const fresh = new SaveManager();
    expect(fresh.hasProgress).toBe(false);
    fresh.data.dungeon.sand = 5;
    expect(fresh.hasProgress).toBe(true);

    installMemoryStorage();
    const intro = new SaveManager();
    expect(intro.hasProgress).toBe(false);
    intro.data.dungeon.introSeen = true;
    expect(intro.hasProgress).toBe(true);

    installMemoryStorage();
    const active = new SaveManager();
    expect(active.hasProgress).toBe(false);
    active.data.dungeon.activeRun = makeValidDungeonRun();
    expect(active.hasProgress).toBe(true);
  });

  it('resetJourney clears dungeon progress while preserving settings', () => {
    const storage = installMemoryStorage();
    const save = new SaveManager();
    save.data.quality = 'high';
    save.data.musicEnabled = false;
    save.data.musicVolume = 0.3;
    save.data.sfxVolume = 0.4;
    save.data.weatherAuto = false;
    save.data.paperGrain = 0.12;
    save.data.farm.day = 9;
    save.data.dungeon = {
      ...defaultDungeonData(),
      introSeen: true,
      runsStarted: 3,
      sand: 88,
      relics: ['tide_conch'],
      lore: ['echo_bell'],
      upgrades: { lantern: 2, satchel: 1, wayfinder: 0, tide_breath: 0, scout: 0 },
      stats: { ...defaultDungeonData().stats, steps: 9, bestFloor: 2 },
      activeRun: makeValidDungeonRun(),
    };
    expect(save.hasProgress).toBe(true);

    save.resetJourney();
    expect(save.data.version).toBe(12);
    expect(save.data.dungeon).toEqual(defaultDungeonData());
    expect(save.data.farm.day).toBe(1);
    expect(save.hasProgress).toBe(false);
    expect(save.data.quality).toBe('high');
    expect(save.data.musicEnabled).toBe(false);
    expect(save.data.musicVolume).toBe(0.3);
    expect(save.data.sfxVolume).toBe(0.4);
    expect(save.data.weatherAuto).toBe(false);
    expect(save.data.paperGrain).toBe(0.12);
    const written = JSON.parse(storage.getItem(SAVE_V12_KEY)!) as { dungeon: unknown };
    expect(written.dungeon).toEqual(defaultDungeonData());
  });

  it('round-trips a valid v12 active dungeon run through export and import', () => {
    const save = new SaveManager();
    const run = makeValidDungeonRun();
    save.data.dungeon = {
      ...defaultDungeonData(),
      introSeen: true,
      runsStarted: 1,
      sand: 24,
      relics: ['tide_conch'],
      lore: ['echo_bell'],
      upgrades: { lantern: 1, satchel: 0, wayfinder: 0, tide_breath: 0, scout: 0 },
      stats: {
        steps: 12,
        runsCompleted: 0,
        runsCleared: 0,
        bestFloor: 1,
        treasures: 2,
        guardians: 1,
        altars: 0,
        moss: 1,
        sandEarned: 0,
      },
      activeRun: run,
    };
    const text = save.exportSaveJson();
    const parsed = JSON.parse(text) as { version: number; dungeon: unknown };
    expect(parsed.version).toBe(12);
    // 生成的 activeRun 必须能通过深清洗（否则会被静默丢弃）。
    expect(sanitizeDungeonData(parsed.dungeon).activeRun).toEqual(run);

    const target = new SaveManager();
    const result = target.importSaveJson(text);
    expect(result.ok).toBe(true);
    expect(result.data?.version).toBe(12);
    expect(target.data.version).toBe(12);
    expect(target.data.dungeon).toEqual(save.data.dungeon);
    expect(target.data.dungeon.activeRun).toEqual(run);
  });

  it('rejects structurally invalid dungeon imports and version 13 without touching the live save', () => {
    const save = new SaveManager();
    save.data.farm.coins = 555;
    save.data.dungeon.sand = 7;
    save.touch();
    save.flush();
    const before = save.exportSaveJson();

    const cases: { payload: Record<string, unknown>; message: string }[] = [
      { payload: { version: 12, dungeon: [] }, message: '回廊' },
      { payload: { version: 12, dungeon: 'broken' }, message: '回廊' },
      { payload: { version: 12, dungeon: { introSeen: 'yes' } }, message: '回廊' },
      { payload: { version: 12, dungeon: { runsStarted: -1 } }, message: '回廊' },
      { payload: { version: 12, dungeon: { sand: 'lots' } }, message: '回廊' },
      { payload: { version: 12, dungeon: { relics: {} } }, message: '回廊' },
      { payload: { version: 12, dungeon: { lore: 'all' } }, message: '回廊' },
      { payload: { version: 12, dungeon: { upgrades: [] } }, message: '回廊' },
      { payload: { version: 12, dungeon: { stats: [] } }, message: '回廊' },
      { payload: { version: 12, dungeon: { activeRun: 'run' } }, message: '回廊' },
      { payload: { version: 12, dungeon: { activeRun: 7 } }, message: '回廊' },
      { payload: { version: 13, dungeon: {} }, message: '版本' },
      { payload: { version: 13 }, message: '版本' },
    ];
    for (const { payload, message } of cases) {
      const result = save.importSaveJson(JSON.stringify(payload));
      expect(result.ok, JSON.stringify(payload)).toBe(false);
      expect(result.message, JSON.stringify(payload)).toContain(message);
      expect(save.exportSaveJson()).toBe(before);
    }
    expect(save.data.farm.coins).toBe(555);
    expect(save.data.dungeon.sand).toBe(7);
  });
});
