import { beforeEach, describe, expect, it } from 'vitest';
import {
  SAVE_V02_KEY,
  SAVE_V07_KEY,
  SAVE_V08_KEY,
  SAVE_V09_KEY,
  SAVE_V10_KEY,
  installMemoryStorage,
} from './testUtils';
import { SaveManager } from '../src/utils/SaveManager';

describe('SaveManager v1.0', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('creates a fresh v10 journey with 150 coins, 16 plots and all v0.9/v1.0 blocks', () => {
    const save = new SaveManager();
    expect(save.data.version).toBe(10);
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
    expect(save.data.version).toBe(10);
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
    expect(storage.getItem(SAVE_V10_KEY)).toBeTruthy();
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
    expect(save.data.version).toBe(10);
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
    expect(storage.getItem(SAVE_V10_KEY)).toBeTruthy();
  });

  it('survives broken JSON and clamps dirty v0.8 fields instead of throwing', () => {
    const storage = installMemoryStorage();
    storage.setItem(SAVE_V08_KEY, '{ definitely not json');
    const broken = new SaveManager();
    expect(broken.data.version).toBe(10);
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
    expect(save.data.version).toBe(10);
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
    expect(storage.getItem(SAVE_V10_KEY)).toBeTruthy();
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
    expect(save.data.version).toBe(10);
    expect(save.data.farm.day).toBe(21);
    expect(save.data.farm.coins).toBe(2048);
    expect(save.data.fishing.totalCaught).toBe(33);
    expect(save.data.fishing.castCount).toBe(51);
    expect(save.data.decor.ownedCounts.stone_lantern).toBe(3);
    expect(save.data.cooking.dishes.starlight_fish_soup).toBe(2);
    expect(save.data.bottleQuests.stamps).toHaveLength(5);
    expect(save.data.onboarding.completed).toBe(true);
    expect(save.data.finale.unlocked).toBe(true);
    expect(storage.getItem(SAVE_V10_KEY)).toBeTruthy();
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
});
