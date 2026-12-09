import { beforeEach, describe, expect, it } from 'vitest';
import {
  SAVE_V02_KEY,
  SAVE_V07_KEY,
  SAVE_V08_KEY,
  installMemoryStorage,
} from './testUtils';
import { SaveManager } from '../src/utils/SaveManager';

describe('SaveManager v0.8', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('creates a fresh v8 journey with 150 coins, 16 plots and 4 turnip seeds', () => {
    const save = new SaveManager();
    expect(save.data.version).toBe(8);
    expect(save.data.farm.coins).toBe(150);
    expect(save.data.farm.seeds.turnip).toBe(4);
    expect(save.data.farm.plots.filter((plot) => plot.unlocked)).toHaveLength(16);
    expect(save.data.fishing.totalCaught).toBe(0);
    expect(save.data.fishing.readBottles).toEqual([]);
    expect(save.data.decor.placedSlots).toHaveLength(8);
    expect(save.data.decor.placedSlots.every((slot) => slot === null)).toBe(true);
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
    expect(save.data.version).toBe(8);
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
    expect(storage.getItem(SAVE_V08_KEY)).toBeTruthy();
  });

  it('migrates a v0.7 farm save and fills fishing/decor defaults', () => {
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
    expect(save.data.version).toBe(8);
    expect(save.data.farm.day).toBe(7);
    expect(save.data.farm.coins).toBe(640);
    expect(save.data.farm.tomorrowWeather).toBe('MISTY');
    expect(save.data.farm.upgrades.sprinklerCount).toBe(2);
    expect(save.data.farm.npcHearts.nami).toBe(4);
    expect(save.data.farm.plots.every((plot) => plot.unlocked)).toBe(true);
    expect(save.data.fishing.totalCaught).toBe(0);
    expect(save.data.decor.placedSlots).toHaveLength(8);
  });

  it('survives broken JSON and clamps dirty fields instead of throwing', () => {
    const storage = installMemoryStorage();
    storage.setItem(SAVE_V08_KEY, '{ definitely not json');
    const broken = new SaveManager();
    expect(broken.data.version).toBe(8);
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
    expect(dirty.data.fishing.readBottles).toEqual([0]);
    expect(dirty.data.fishing.fishInventory).toEqual({ sweetfish: 2 });
    expect(dirty.data.decor.ownedCounts).toEqual({ stone_lantern: 2 });
    expect(dirty.data.decor.placedSlots[0]).toBe('stone_lantern');
    expect(dirty.data.decor.placedSlots[1]).toBeNull();
    expect(dirty.data.decor.placedSlots).toHaveLength(8);
  });
});
