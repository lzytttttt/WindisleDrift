import {
  ONBOARDING_REWARD_GOLD,
  ONBOARDING_STEPS,
  ONBOARDING_STEP_IDS,
  ONBOARDING_TRAVEL_DISTANCE,
  type OnboardingStepId,
} from '../config/v10Config';
import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import type { SaveManager } from '../utils/SaveManager';
import type { EconomySystem } from './EconomySystem';

export interface OnboardingSnapshot {
  started: boolean;
  completed: boolean;
  skipped: boolean;
  rewardClaimed: boolean;
  stepsDone: OnboardingStepId[];
  progress: number;
  total: number;
  currentStepId: OnboardingStepId | null;
  currentLabel: string;
}

type Listener = (snapshot: OnboardingSnapshot) => void;

/**
 * Pure 3-step onboarding state machine (no three.js / DOM).
 *
 * Step 1 is distance-based and reads the real vehicle state; steps 2 and 3 are
 * event-driven. The 100 G travel stipend is idempotent and never paid twice.
 */
export class OnboardingSystem {
  private save: SaveManager;
  private events: EventBus;
  private economy: EconomySystem;
  private listeners = new Set<Listener>();
  private travelled = 0;
  private started = false;
  private lastX: number | null = null;
  private lastZ: number | null = null;

  constructor(save: SaveManager, events: EventBus, economy: EconomySystem) {
    this.save = save;
    this.events = events;
    this.economy = economy;
    this.save.syncFinaleUnlock();
    events.on('farm:plot', ({ action }) => {
      if (action === 'harvest') this.completeStep('first_harvest');
    });
    events.on('fishing:caught', () => this.completeStep('first_bottle_or_fish'));
    // Forward-compatible alias used by future bottle readers.
    events.on('bottle:quest_completed', () => this.completeStep('first_bottle_or_fish'));
  }

  get snapshot(): OnboardingSnapshot {
    const data = this.save.data.onboarding;
    const current = ONBOARDING_STEPS.find((step) => !data.stepsDone.includes(step.id));
    return {
      started: this.started,
      completed: data.completed,
      skipped: data.skipped,
      rewardClaimed: data.rewardClaimed,
      stepsDone: [...data.stepsDone],
      progress: data.stepsDone.length,
      total: ONBOARDING_STEP_IDS.length,
      currentStepId: current?.id ?? null,
      currentLabel: current?.label ?? '',
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const snapshot = this.snapshot;
    this.events.emit('onboarding:progress', {
      stepsDone: [...snapshot.stepsDone],
      completed: snapshot.completed,
      skipped: snapshot.skipped,
    });
    for (const listener of this.listeners) listener(snapshot);
  }

  /** Call when the player clicks 启航/继续航行. */
  beginJourney(): void {
    this.started = true;
    this.lastX = null;
    this.lastZ = null;
    this.travelled = 0;
    this.notify();
  }

  /**
   * Accumulate only genuine sail/glide displacement. Teleports and land travel
   * do not count, so the milestone always means "you really explored by wind".
   */
  update(_dt: number, state: VehicleState): void {
    const data = this.save.data.onboarding;
    if (data.completed || data.skipped) {
      this.lastX = null;
      this.lastZ = null;
      return;
    }
    const sailing = state.mode === 'WATER_FLOAT' || state.mode === 'GLIDING';
    if (!sailing) {
      this.lastX = null;
      this.lastZ = null;
      return;
    }
    if (this.lastX === null || this.lastZ === null) {
      this.lastX = state.position.x;
      this.lastZ = state.position.z;
      return;
    }
    const dx = state.position.x - this.lastX;
    const dz = state.position.z - this.lastZ;
    const distance = Math.hypot(dx, dz);
    this.lastX = state.position.x;
    this.lastZ = state.position.z;
    // Ignore a single-frame jump (teleport / region warp).
    if (distance > 0.001 && distance < 8) this.travelled += distance;
    if (this.travelled >= ONBOARDING_TRAVEL_DISTANCE) {
      this.completeStep('sail_or_glide');
    }
  }

  completeStep(id: OnboardingStepId): boolean {
    if (this.save.data.onboarding.completed) return false;
    if (!ONBOARDING_STEP_IDS.includes(id)) return false;
    if (!this.save.markOnboardingStep(id)) return false;
    const step = ONBOARDING_STEPS.find((entry) => entry.id === id);
    this.events.emit('onboarding:step', { id, label: step?.label ?? id });
    this.notify();
    if (ONBOARDING_STEP_IDS.every((entry) => this.save.data.onboarding.stepsDone.includes(entry))) {
      this.claimReward();
    }
    return true;
  }

  private claimReward(): void {
    if (!this.save.claimOnboardingReward()) return;
    this.economy.earnCoins(ONBOARDING_REWARD_GOLD);
    this.events.emit('onboarding:completed', { rewardGold: ONBOARDING_REWARD_GOLD });
    this.notify();
  }

  /** The × button: permanent dismissal, no stipend. */
  skip(): void {
    if (this.save.data.onboarding.completed) return;
    this.save.skipOnboarding();
    this.notify();
  }

  get completed(): boolean {
    return this.save.data.onboarding.completed;
  }
}
