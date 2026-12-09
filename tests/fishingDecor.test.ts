import { beforeEach, describe, expect, it } from 'vitest';
import { createRig, installMemoryStorage } from './testUtils';
import { DecorSystem } from '../src/gameplay/DecorSystem';
import { FishingSystem } from '../src/gameplay/FishingSystem';
import { createVehicleState } from '../src/core/types';

describe('v0.8 DecorSystem + FishingSystem', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('places, removes and tracks the 8 decor anchors', () => {
    const { save, events } = createRig();
    const decor = new DecorSystem(save, events);
    expect(decor.available('stone_lantern')).toBe(0);
    expect(decor.place(0, 'stone_lantern').ok).toBe(false);
    save.data.decor.ownedCounts.stone_lantern = 1;
    const placed = decor.place(0, 'stone_lantern');
    expect(placed.ok).toBe(true);
    expect(decor.placedAt(0)).toBe('stone_lantern');
    expect(decor.available('stone_lantern')).toBe(0);
    expect(decor.remove(0).ok).toBe(true);
    expect(decor.placedAt(0)).toBeNull();
    expect(decor.available('stone_lantern')).toBe(1);
  });

  it('announces the market day once and reports the 2x / 85% modifiers', () => {
    const { save, events } = createRig();
    const decor = new DecorSystem(save, events);
    let announcements = 0;
    events.on('market:dayStarted', () => announcements++);
    save.data.farm.day = 5;
    decor.update();
    decor.update();
    expect(announcements).toBe(1);
    expect(decor.isMarketDay).toBe(true);
    expect(decor.orderMultiplier).toBe(2);
    expect(decor.shopDiscount).toBe(0.85);
  });

  it('casts from the creek shore and advances to the bite window', () => {
    const { save, events, economy } = createRig();
    const fishing = new FishingSystem(save, events, economy);
    const state = createVehicleState(-80, 2, 13);
    state.speed = 0;
    expect(fishing.contextFor(state)?.spot?.id).toBe('creek_arch');
    const begin = fishing.beginCast(
      state,
      'CLEAR',
      'NOON',
      { waterSurface: () => 1.55, depthAt: () => 0.3 },
      0,
    );
    expect(begin?.zone).toBe('creek');
    expect(fishing.phase).toBe('casting');
    fishing.update(0.9);
    expect(fishing.phase).toBe('waiting');
    fishing.waitTimer = 0.01;
    fishing.update(0.02);
    expect(fishing.phase).toBe('bite');
    expect(fishing.primary()).toBe(true);
    expect(fishing.phase).toBe('reeling');
  });

  it('persists a caught fish in the v0.8 fishing ledger and inventory', () => {
    const { save, events, economy } = createRig();
    const fishing = new FishingSystem(save, events, economy);
    let caught = 0;
    events.on('fishing:caught', () => caught++);
    const result = fishing.forceCatch('island');
    expect(caught).toBe(1);
    expect(save.data.fishing.totalCaught).toBe(1);
    expect(save.data.fishing.caughtSpecies).toContain(result.fishId);
    expect(save.data.fishing.fishInventory[result.fishId]).toBe(1);
  });
});
