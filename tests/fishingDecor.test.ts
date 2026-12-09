import { beforeEach, describe, expect, it } from 'vitest';
import { createRig, installMemoryStorage } from './testUtils';
import { DecorSystem } from '../src/gameplay/DecorSystem';
import { FishingSystem } from '../src/gameplay/FishingSystem';
import { createVehicleState } from '../src/core/types';
import { fishFeelFor } from '../src/config/v09Config';

function lcg(seed = 12345): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function startReel(fishing: FishingSystem, rng: () => number, x = -80, z = 13): void {
  const state = createVehicleState(x, 2, z);
  state.speed = 0;
  fishing.beginCast(state, 'CLEAR', 'NOON', { waterSurface: () => 1.55, depthAt: () => 0.3 }, 0);
  fishing.update(0.9);
  fishing.waitTimer = 0.01;
  fishing.update(0.02);
  fishing.primary();
  void rng;
}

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

  it('advances castCount on every cast so lost fish never lock the next catch', () => {
    const { save, events, economy } = createRig();
    const fishing = new FishingSystem(save, events, economy, { rng: lcg(7) });
    const state = createVehicleState(-80, 2, 13);
    state.speed = 0;
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      expect(
        fishing.beginCast(state, 'CLEAR', 'NOON', { waterSurface: () => 1.55, depthAt: () => 0.3 }, i),
      ).not.toBeNull();
      seen.add(String(fishing.pendingFishId));
      fishing.cancel();
      expect(save.data.fishing.castCount).toBe(i + 1);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('keeps injected RNG fully deterministic across two fishing systems', () => {
    const a = createRig();
    const b = createRig();
    const fishingA = new FishingSystem(a.save, a.events, a.economy, { rng: lcg(99) });
    const fishingB = new FishingSystem(b.save, b.events, b.economy, { rng: lcg(99) });
    const stateA = createVehicleState(-80, 2, 13);
    const stateB = createVehicleState(-80, 2, 13);
    stateA.speed = 0;
    stateB.speed = 0;
    expect(
      fishingA.beginCast(stateA, 'CLEAR', 'NOON', { waterSurface: () => 1.55, depthAt: () => 0.3 }, 0),
    ).not.toBeNull();
    expect(
      fishingB.beginCast(stateB, 'CLEAR', 'NOON', { waterSurface: () => 1.55, depthAt: () => 0.3 }, 0),
    ).not.toBeNull();
    expect(fishingA.pendingFishId).toBe(fishingB.pendingFishId);
    fishingA.phase = 'reeling';
    fishingB.phase = 'reeling';
    expect(fishingA.reelTension).toBe(fishingB.reelTension);
    expect(fishingA.safeZoneWidth).toBe(fishingB.safeZoneWidth);
  });

  it('uses per-species tension curves and emits a 0.35s burst warning', () => {
    expect(fishFeelFor('pearl_shell').reelRate).toBeGreaterThan(fishFeelFor('sweetfish').reelRate);
    expect(fishFeelFor('lore_bottle').safeZoneWidth).toBeGreaterThan(
      fishFeelFor('star_tuna').safeZoneWidth,
    );
    const { save, events, economy } = createRig();
    // 0.99 keeps failing the bottle roll and lands on the last creek species.
    const fishing = new FishingSystem(save, events, economy, { rng: () => 0.99 });
    const warnings: string[] = [];
    const bursts: string[] = [];
    events.on('fishing:burst_warning', ({ speciesId }) => warnings.push(speciesId));
    events.on('fishing:burst_start', ({ speciesId }) => bursts.push(speciesId));
    startReel(fishing, () => 0.99);
    expect(fishing.pendingFishId).toBe('jade_shrimp');
    fishing.reelTimer = 2.1;
    fishing.update(0.4);
    expect(warnings).toContain('jade_shrimp');
    expect(fishing.burstWarning).toBe(true);
    fishing.reelTimer = 2.55;
    fishing.update(0.1);
    expect(fishing.isBursting).toBe(true);
    expect(bursts).toContain('jade_shrimp');
  });

  it('widens the safe zone when the campfire fishing buff is injected', () => {
    const base = createRig();
    const buffed = createRig();
    const plain = new FishingSystem(base.save, base.events, base.economy, { rng: () => 0.99 });
    const boosted = new FishingSystem(buffed.save, buffed.events, buffed.economy, {
      rng: () => 0.99,
      modifiers: { safeZoneBonus: () => 0.15 },
    });
    startReel(plain, () => 0.99);
    startReel(boosted, () => 0.99);
    expect(boosted.safeZoneWidth).toBeGreaterThan(plain.safeZoneWidth);
  });

  it('adds the hidden frost plume only inside the snow buoy zone when unlocked', () => {
    const { save, events, economy } = createRig();
    const fishing = new FishingSystem(save, events, economy, {
      rng: () => 0.9,
      modifiers: { hiddenFishUnlocked: () => true, rareWeightBonus: () => 0 },
    });
    const state = createVehicleState(-10, 1, -172);
    state.speed = 0;
    state.mode = 'WATER_FLOAT';
    state.currentRegion = 'OPEN_SEA';
    const context = fishing.beginCast(
      state,
      'CLEAR',
      'NOON',
      { waterSurface: () => 0.4, depthAt: () => 3 },
      0,
    );
    expect(context?.zone).toBe('ocean');
    expect(fishing.pendingFishId).toBe('frost_plume');
  });
});
