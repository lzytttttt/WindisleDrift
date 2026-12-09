import { beforeEach, describe, expect, it } from 'vitest';
import { createRig, installMemoryStorage } from './testUtils';
import { BottleQuestSystem } from '../src/gameplay/BottleQuestSystem';
import { KEEPER_LETTER } from '../src/config/v09Config';
import type { TimeOfDay, WeatherType } from '../src/core/types';

function makeQuest(rig: ReturnType<typeof createRig>) {
  let time: TimeOfDay = 'NOON';
  let weather: WeatherType = 'CLEAR';
  let camping = false;
  const bottles = new BottleQuestSystem(rig.save, rig.events, rig.economy, {
    timeOfDay: () => time,
    weather: () => weather,
    isCampfireActive: () => camping,
  });
  return {
    bottles,
    setTime: (value: TimeOfDay) => {
      time = value;
    },
    setWeather: (value: WeatherType) => {
      weather = value;
    },
    setCamping: (value: boolean) => {
      camping = value;
    },
  };
}

describe('v0.9 BottleQuestSystem', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('activates a clue only after its letter has been read', () => {
    const rig = createRig();
    const { bottles, setTime } = makeQuest(rig);
    setTime('GOLDEN');
    rig.events.emit('photo:captured', { landmarkId: 'station', timeOfDay: 'GOLDEN', x: 0, z: 0 });
    expect(bottles.isCompleted('bottle_01')).toBe(false);
    bottles.activateBottle(0);
    expect(bottles.getStatus('bottle_01')).toBe('active');
    rig.events.emit('photo:captured', { landmarkId: 'station', timeOfDay: 'GOLDEN', x: 0, z: 0 });
    expect(bottles.isCompleted('bottle_01')).toBe(true);
    expect(bottles.stamps).toContain('橘色站台');
    expect(rig.economy.coins).toBe(150 + 80);
  });

  it('is idempotent and cannot double-award a completed clue', () => {
    const rig = createRig();
    const { bottles } = makeQuest(rig);
    bottles.activateBottle(0);
    rig.events.emit('photo:captured', { landmarkId: 'station', timeOfDay: 'GOLDEN', x: 0, z: 0 });
    const coins = rig.economy.coins;
    let completions = 0;
    rig.events.on('bottle:quest_completed', () => completions++);
    rig.events.emit('photo:captured', { landmarkId: 'station', timeOfDay: 'GOLDEN', x: 0, z: 0 });
    expect(bottles.isCompleted('bottle_01')).toBe(true);
    expect(rig.economy.coins).toBe(coins);
    expect(completions).toBe(0);
  });

  it('completes clues out of order: campfire dish unlocks the drift windchime', () => {
    const rig = createRig();
    const { bottles, setTime, setCamping } = makeQuest(rig);
    bottles.activateBottle(3);
    setTime('NIGHT');
    setCamping(true);
    rig.events.emit('buff:changed', {
      activeBuff: {
        recipeId: 'smoked_creek_fish',
        label: '稳竿手感',
        modifiers: { fishingSafeZoneBonus: 0.15 },
        appliedDay: 1,
        expiresOnDay: 2,
        source: 'campfire',
      },
    });
    expect(bottles.isCompleted('bottle_04')).toBe(true);
    expect(rig.save.data.decor.unlockedIds).toContain('drift_windchime');
    expect(rig.save.data.decor.ownedCounts.drift_windchime).toBe(1);
  });

  it('requires dusk/night camping before the campfire clue can complete', () => {
    const rig = createRig();
    const { bottles, setTime, setCamping } = makeQuest(rig);
    bottles.activateBottle(3);
    setTime('NOON');
    setCamping(true);
    rig.events.emit('buff:changed', {
      activeBuff: {
        recipeId: 'smoked_creek_fish',
        label: '稳竿手感',
        modifiers: {},
        appliedDay: 1,
        expiresOnDay: 2,
        source: 'campfire',
      },
    });
    expect(bottles.isCompleted('bottle_04')).toBe(false);
  });

  it('completes the rainy west lantern clue and unlocks the soup recipe', () => {
    const rig = createRig();
    const { bottles, setWeather } = makeQuest(rig);
    bottles.activateBottle(1);
    rig.save.data.decor.ownedCounts.stone_lantern = 1;
    expect(rig.decor.place(0, 'stone_lantern').ok).toBe(true);
    setWeather('SUNSHOWER');
    rig.events.emit('weather-changed', { weather: 'SUNSHOWER', name: '太阳雨' });
    expect(bottles.isCompleted('bottle_02')).toBe(true);
    expect(rig.save.data.cooking.unlockedRecipes).toContain('starlight_fish_soup');
  });

  it('completes the snow-buoy clue and unlocks the hidden frost plume pool', () => {
    const rig = createRig();
    const { bottles } = makeQuest(rig);
    bottles.activateBottle(2);
    expect(bottles.hiddenFishUnlocked).toBe(true);
    rig.events.emit('fishing:caught', {
      fishId: 'star_tuna',
      lengthCm: 88,
      isBottle: false,
      zone: 'ocean',
      x: -10,
      z: -172,
    });
    expect(bottles.isCompleted('bottle_03')).toBe(true);
    expect(bottles.getStatus('bottle_03')).toBe('completed');
  });

  it('does not complete the snow clue outside the buoy zone', () => {
    const rig = createRig();
    const { bottles } = makeQuest(rig);
    bottles.activateBottle(2);
    rig.events.emit('fishing:caught', {
      fishId: 'star_tuna',
      lengthCm: 88,
      isBottle: false,
      zone: 'ocean',
      x: 120,
      z: 120,
    });
    expect(bottles.isCompleted('bottle_03')).toBe(false);
  });

  it('unlocks the keeper letter only after all five stamps', () => {
    const rig = createRig();
    const { bottles, setTime, setCamping, setWeather } = makeQuest(rig);
    expect(bottles.keeperLetterUnlocked).toBe(false);
    bottles.activateBottle(0);
    rig.events.emit('photo:captured', { landmarkId: 'station', timeOfDay: 'GOLDEN', x: 0, z: 0 });
    bottles.activateBottle(1);
    rig.save.data.decor.ownedCounts.stone_lantern = 1;
    rig.decor.place(0, 'stone_lantern');
    setWeather('SUNSHOWER');
    rig.events.emit('weather-changed', { weather: 'SUNSHOWER', name: '太阳雨' });
    bottles.activateBottle(2);
    rig.events.emit('fishing:caught', {
      fishId: 'star_tuna',
      lengthCm: 88,
      isBottle: false,
      zone: 'ocean',
      x: -10,
      z: -172,
    });
    bottles.activateBottle(3);
    setTime('GOLDEN');
    setCamping(true);
    rig.events.emit('buff:changed', {
      activeBuff: {
        recipeId: 'smoked_creek_fish',
        label: '稳竿手感',
        modifiers: {},
        appliedDay: 2,
        expiresOnDay: 3,
        source: 'campfire',
      },
    });
    bottles.activateBottle(4);
    rig.events.emit('market:special_order_fulfilled', {
      orderId: 'mkt_10_0_smoked_creek_fish',
      recipeId: 'smoked_creek_fish',
      rewardGold: 84,
    });
    expect(bottles.completedCount).toBe(5);
    expect(bottles.stamps).toHaveLength(5);
    expect(bottles.keeperLetterUnlocked).toBe(true);
    expect(bottles.keeperLetter.title).toBe(KEEPER_LETTER.title);
  });

  it('maps already-read v0.8 bottles to active clues on construction', () => {
    const rig = createRig();
    rig.save.data.fishing.readBottles.push(2);
    const { bottles } = makeQuest(rig);
    expect(bottles.getStatus('bottle_03')).toBe('active');
    expect(rig.save.data.bottleQuests.status.bottle_03).toBe('active');
  });
});
