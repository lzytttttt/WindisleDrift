import { beforeEach, describe, expect, it } from 'vitest';
import { createVehicleState } from '../src/core/types';
import { OnboardingSystem } from '../src/gameplay/OnboardingSystem';
import { SAVE_V09_KEY, createRig, installMemoryStorage } from './testUtils';

describe('v1.0 three-step onboarding', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('completes three out-of-order milestones and pays the 100 G stipend once', () => {
    const rig = createRig();
    const onboarding = new OnboardingSystem(rig.save, rig.events, rig.economy);
    expect(rig.economy.coins).toBe(150);

    expect(onboarding.completeStep('first_harvest')).toBe(true);
    expect(onboarding.completeStep('first_bottle_or_fish')).toBe(true);
    expect(onboarding.snapshot.completed).toBe(false);
    expect(onboarding.completeStep('sail_or_glide')).toBe(true);

    expect(rig.save.data.onboarding.completed).toBe(true);
    expect(rig.save.data.onboarding.rewardClaimed).toBe(true);
    expect(rig.economy.coins).toBe(250);

    expect(onboarding.completeStep('sail_or_glide')).toBe(false);
    expect(onboarding.completeStep('first_harvest')).toBe(false);
    expect(rig.economy.coins).toBe(250);
  });

  it('is idempotent when the same harvest / catch event fires repeatedly', () => {
    const rig = createRig();
    const onboarding = new OnboardingSystem(rig.save, rig.events, rig.economy);
    for (let i = 0; i < 5; i++) {
      rig.events.emit('farm:plot', { index: 0, action: 'harvest', cropId: 'turnip' });
      rig.events.emit('fishing:caught', {
        fishId: 'sweetfish',
        lengthCm: 24,
        isBottle: false,
      });
    }
    expect(rig.save.data.onboarding.stepsDone).toEqual([
      'first_harvest',
      'first_bottle_or_fish',
    ]);
    expect(rig.save.data.onboarding.rewardClaimed).toBe(false);
    expect(rig.economy.coins).toBe(150);
  });

  it('lets the player skip permanently without paying the stipend', () => {
    const rig = createRig();
    const onboarding = new OnboardingSystem(rig.save, rig.events, rig.economy);
    onboarding.skip();
    expect(rig.save.data.onboarding.completed).toBe(true);
    expect(rig.save.data.onboarding.skipped).toBe(true);
    expect(rig.save.data.onboarding.rewardClaimed).toBe(false);
    expect(rig.economy.coins).toBe(150);
    expect(onboarding.completeStep('sail_or_glide')).toBe(false);
  });

  it('accumulates 25 m of genuine water/glider travel for step one', () => {
    const rig = createRig();
    const onboarding = new OnboardingSystem(rig.save, rig.events, rig.economy);
    onboarding.beginJourney();
    const state = createVehicleState(0, 0, 0);
    state.mode = 'WATER_FLOAT';
    onboarding.update(0.1, state);
    for (let i = 1; i <= 20; i++) {
      state.position.x = i;
      onboarding.update(0.1, state);
    }
    expect(rig.save.isOnboardingStepDone('sail_or_glide')).toBe(false);
    for (let i = 21; i <= 30; i++) {
      state.position.x = i;
      onboarding.update(0.1, state);
    }
    expect(rig.save.isOnboardingStepDone('sail_or_glide')).toBe(true);
  });

  it('auto-completes for a returning v0.9 traveller and never shows the pill', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V09_KEY,
      JSON.stringify({
        version: 9,
        farm: { day: 9, coins: 640 },
        fishing: { totalCaught: 4, caughtSpecies: ['sweetfish'] },
      }),
    );
    const rig = createRig();
    const onboarding = new OnboardingSystem(rig.save, rig.events, rig.economy);
    expect(onboarding.snapshot.completed).toBe(true);
    expect(onboarding.snapshot.skipped).toBe(false);
    expect(onboarding.snapshot.rewardClaimed).toBe(true);
    expect(onboarding.snapshot.stepsDone).toEqual([]);
  });

  it('only accumulates distance while actually sailing or gliding', () => {
    const rig = createRig();
    const onboarding = new OnboardingSystem(rig.save, rig.events, rig.economy);
    onboarding.beginJourney();
    const state = createVehicleState(0, 0, 0);
    state.mode = 'LAND';
    for (let i = 0; i < 40; i++) {
      state.position.z = i;
      onboarding.update(0.1, state);
    }
    expect(rig.save.isOnboardingStepDone('sail_or_glide')).toBe(false);
  });
});
