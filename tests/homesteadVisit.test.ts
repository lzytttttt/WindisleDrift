import { beforeEach, describe, expect, it } from 'vitest';
import { createRig, installMemoryStorage } from './testUtils';
import { HomesteadSynergySystem } from '../src/gameplay/HomesteadSynergySystem';
import type { DecorId } from '../src/config/v08Config';

function place(rig: ReturnType<typeof createRig>, slot: number, decorId: DecorId): void {
  rig.save.data.decor.ownedCounts[decorId] = (rig.save.data.decor.ownedCounts[decorId] ?? 0) + 1;
  if (!rig.save.data.decor.unlockedIds.includes(decorId)) {
    rig.save.data.decor.unlockedIds.push(decorId);
  }
  const result = rig.decor.place(slot, decorId);
  expect(result.ok).toBe(true);
}

describe('v0.9 HomesteadSynergySystem + NPC visits', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('computes lantern, wind vane, jelly pond and flower arch rules', () => {
    const rig = createRig();
    const homestead = new HomesteadSynergySystem(rig.save, rig.events, rig.decor, () => 'CLEAR');
    expect(homestead.getState().rareFishBonus).toBe(0);
    place(rig, 0, 'stone_lantern');
    place(rig, 1, 'mini_windmill');
    place(rig, 2, 'jelly_pond');
    place(rig, 3, 'flower_arch');
    const state = homestead.getState();
    expect(state.hasNightLantern).toBe(true);
    expect(state.canForecastWeather).toBe(true);
    expect(state.rareFishBonus).toBeCloseTo(0.15);
    expect(state.marketTipMultiplier).toBeCloseTo(1.1);
  });

  it('only marks the west rain lantern when raining and the anchor is west', () => {
    const rig = createRig();
    const homestead = new HomesteadSynergySystem(rig.save, rig.events, rig.decor, () => 'CLEAR');
    place(rig, 0, 'stone_lantern');
    expect(homestead.getState().hasWestRainLantern).toBe(false);
    homestead.setWeather('SUNSHOWER');
    expect(homestead.getState().hasWestRainLantern).toBe(true);
    // south_east is the east side, so its lantern must not satisfy the clue.
    rig.decor.remove(0);
    place(rig, 3, 'stone_lantern');
    homestead.setWeather('SUNSHOWER');
    expect(homestead.getState().hasWestRainLantern).toBe(false);
  });

  it('activates the seabreeze picnic theme and schedules one visitor', () => {
    const rig = createRig();
    const homestead = new HomesteadSynergySystem(rig.save, rig.events, rig.decor, () => 'CLEAR');
    place(rig, 0, 'picnic_blanket');
    place(rig, 1, 'flower_arch');
    expect(homestead.getState().activeThemes).toContain('seabreeze_picnic');
    let scheduled: string | null = null;
    rig.events.on('npc:visit_scheduled', (plan) => {
      scheduled = plan?.npcId ?? null;
    });
    const plan = homestead.scheduleVisit(5, 'CLEAR', () => 0.2);
    expect(plan).not.toBeNull();
    expect(plan?.day).toBe(5);
    expect(plan?.themeId).toBe('seabreeze_picnic');
    expect(plan?.giftItem).toContain(':');
    expect(scheduled).toBe(plan?.npcId);
    expect(homestead.hasVisitToday(5)).toBe(true);
  });

  it('gives the visit gift only once per day', () => {
    const rig = createRig();
    const homestead = new HomesteadSynergySystem(rig.save, rig.events, rig.decor, () => 'CLEAR');
    place(rig, 0, 'picnic_blanket');
    place(rig, 1, 'stone_lantern');
    homestead.scheduleVisit(3, 'CLEAR', () => 0.9);
    const claimed = homestead.claimGift(3);
    expect(claimed).not.toBeNull();
    expect(rig.save.data.homestead.visitGiftClaimed).toBe(true);
    expect(rig.save.data.homestead.visitedNpcId).toBe(claimed?.npcId);
    expect(homestead.claimGift(3)).toBeNull();
    homestead.scheduleVisit(4, 'CLEAR', () => 0.9);
    expect(rig.save.data.homestead.visitGiftClaimed).toBe(false);
    expect(homestead.claimGift(4)).not.toBeNull();
  });

  it('does not schedule a visitor without an active theme', () => {
    const rig = createRig();
    const homestead = new HomesteadSynergySystem(rig.save, rig.events, rig.decor, () => 'CLEAR');
    place(rig, 0, 'stone_lantern');
    const plan = homestead.scheduleVisit(2, 'CLEAR');
    expect(plan).toBeNull();
    expect(rig.save.data.homestead.plan).toBeNull();
  });

  it('reports drift windchime auto-water and waters exactly two planted plots', () => {
    const rig = createRig();
    const homestead = new HomesteadSynergySystem(rig.save, rig.events, rig.decor, () => 'CLEAR');
    place(rig, 4, 'drift_windchime');
    expect(homestead.getState().autoWaterCount).toBe(2);
    for (const index of [0, 1, 2]) {
      expect(rig.farm.till(index).ok).toBe(true);
      expect(rig.farm.plant(index, 'turnip').ok).toBe(true);
    }
    const watered = rig.farm.waterFromWindchime(2, 3);
    expect(watered).toBe(2);
    expect(rig.farm.plots.filter((plot) => plot.cropId && plot.watered)).toHaveLength(2);
  });
});
