import { beforeEach, describe, expect, it } from 'vitest';
import { installMemoryStorage, createRig } from './testUtils';
import { FARM_SPRINKLER_ANCHORS, plotCenter } from '../src/config/v07FarmConfig';

describe('FarmSystem v0.8', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('runs till → plant → water → new day → harvest and blocks growth without water', () => {
    const { farm, economy } = createRig();
    expect(farm.till(0).ok).toBe(true);
    expect(farm.plant(0, 'turnip').ok).toBe(true);
    expect(farm.water(0).ok).toBe(true);
    const summary = farm.processNewDay('CLEAR', 'natural');
    expect(summary.day).toBe(2);
    expect(farm.plot(0)?.mature).toBe(true);
    expect(farm.harvest(0).ok).toBe(true);
    expect(economy.countItem('turnip')).toBe(1);

    expect(farm.till(1).ok).toBe(true);
    expect(farm.plant(1, 'turnip').ok).toBe(true);
    farm.processNewDay('CLEAR', 'natural');
    expect(farm.plot(1)?.growthDays).toBe(0);
    expect(farm.plot(1)?.mature).toBe(false);
  });

  it('lets star dewberry regrow instead of clearing the plot', () => {
    const { farm, economy } = createRig();
    economy.addSeed('dewberry', 1);
    farm.till(0);
    farm.plant(0, 'dewberry');
    farm.water(0);
    farm.processNewDay('CLEAR', 'natural');
    farm.water(0);
    farm.processNewDay('CLEAR', 'natural');
    expect(farm.plot(0)?.mature).toBe(true);
    expect(farm.harvest(0).ok).toBe(true);
    expect(farm.plot(0)?.cropId).toBe('dewberry');
    expect(farm.plot(0)?.growthDays).toBe(0);
    expect(farm.plot(0)?.mature).toBe(false);
    expect(economy.countItem('dewberry')).toBe(1);
  });

  it('gives frost mint +2 growth through a sunshower night', () => {
    const { farm, economy } = createRig();
    economy.addSeed('frost_mint', 1);
    farm.till(0);
    farm.plant(0, 'frost_mint');
    farm.water(0);
    farm.processNewDay('SUNSHOWER', 'natural');
    expect(farm.plot(0)?.growthDays).toBe(2);
    expect(farm.plot(0)?.mature).toBe(true);
  });

  it('auto-waters on a sunshower dawn, from a sprinkler and from the creek canal', () => {
    const sun = createRig();
    sun.farm.till(0);
    sun.farm.farm.tomorrowWeather = 'SUNSHOWER';
    sun.farm.processNewDay('CLEAR', 'natural');
    expect(sun.farm.plot(0)?.watered).toBe(true);

    const sprinkler = createRig();
    sprinkler.farm.farm.upgrades.sprinklerCount = 1;
    const anchor = FARM_SPRINKLER_ANCHORS[0];
    const plotIndex = sprinkler.farm.plots.reduce((best, plot) => {
      const center = plotCenter(plot.index);
      const dist = Math.hypot(center.x - anchor.x, center.z - anchor.z);
      const bestCenter = plotCenter(best);
      return dist < Math.hypot(bestCenter.x - anchor.x, bestCenter.z - anchor.z)
        ? plot.index
        : best;
    }, 0);
    sprinkler.farm.till(plotIndex);
    sprinkler.farm.processNewDay('CLEAR', 'natural');
    expect(sprinkler.farm.plot(plotIndex)?.watered).toBe(true);

    const canal = createRig();
    canal.economy.farm.npcHearts.nami = 3;
    canal.farm.till(0);
    canal.farm.processNewDay('CLEAR', 'natural');
    expect(canal.farm.plot(0)?.watered).toBe(true);
  });

  it('emits farm:till with y = 0 instead of the old centerZ typo', () => {
    const { farm, events } = createRig();
    let payload: { x: number; y: number; z: number } | null = null;
    events.on('farm:till', (value) => {
      payload = value;
    });
    farm.till(0);
    expect(payload).not.toBeNull();
    expect(payload!.y).toBe(0);
    expect(payload!.y).not.toBe(10);
  });

  it('emits grow for every crop that ripens, not only golden ones', () => {
    const { farm, events } = createRig();
    const grown: number[] = [];
    events.on('farm:plot', ({ action, index }) => {
      if (action === 'grow') grown.push(index);
    });
    farm.till(0);
    farm.plant(0, 'turnip');
    farm.water(0);
    farm.processNewDay('CLEAR', 'natural');
    expect(farm.plot(0)?.golden).toBe(false);
    expect(grown).toContain(0);
  });
});
