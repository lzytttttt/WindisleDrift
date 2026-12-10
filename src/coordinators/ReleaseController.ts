import type { VehicleState } from '../core/types';
import type { AppContext } from './AppContext';
import type { WorldCoordinator } from './WorldCoordinator';
import type { GameplayCoordinator } from './GameplayCoordinator';
import type { CameraRig } from '../core/CameraRig';
import type { HudOverlay } from '../ui/HudOverlay';
import { OnboardingSystem } from '../gameplay/OnboardingSystem';
import { OnboardingPill } from '../ui/OnboardingPill';
import { FinaleOverlay } from '../ui/FinaleOverlay';
import { FinaleTourController } from './FinaleTourController';

export interface ReleaseDeps {
  ctx: AppContext;
  world: WorldCoordinator;
  gameplay: GameplayCoordinator;
  cameraRig: CameraRig;
  hud: HudOverlay;
}

/**
 * v1.0 release ceremony controller: owns the 3-step onboarding state machine,
 * its restrained pill, the JSON-backed finale overlay and the sunset tour.
 * Keeping it out of UICoordinator preserves the 650-line architecture budget.
 */
export class ReleaseController {
  readonly onboarding: OnboardingSystem;
  readonly pill: OnboardingPill;
  readonly finaleOverlay: FinaleOverlay;
  readonly finaleTour: FinaleTourController;

  constructor(deps: ReleaseDeps) {
    const { ctx, world, gameplay, cameraRig, hud } = deps;
    this.onboarding = new OnboardingSystem(ctx.save, ctx.events, gameplay.economy);
    this.pill = new OnboardingPill(this.onboarding, () => {
      this.onboarding.skip();
      hud.showHint('风屿初行已跳过 · 海风会继续替你指路', 3.2);
    });
    this.finaleOverlay = new FinaleOverlay(ctx.save, () => this.finaleTour.stop(false));
    this.finaleTour = new FinaleTourController({
      camera: ctx.engine.camera,
      cameraRig,
      sky: world.sky,
      events: ctx.events,
      save: ctx.save,
      overlay: this.finaleOverlay,
      getState: () => gameplay.physics.state,
      onCinematicChange: (active) => hud.setCinematicHidden(active),
    });
    ctx.events.on('onboarding:completed', ({ rewardGold }) => {
      hud.showHint(`风屿初行完成 · +${rewardGold} G 启航旅费 · 手账已记下这一小步`, 5.2);
    });
  }

  beginJourney(): void {
    this.onboarding.beginJourney();
  }

  update(dt: number, state: VehicleState): void {
    this.onboarding.update(dt, state);
    this.finaleTour.update(dt);
  }

  startFinale(): boolean {
    return this.finaleTour.start();
  }

  get isFinaleActive(): boolean {
    return this.finaleTour.isActive;
  }

  get isFinaleUnlocked(): boolean {
    return this.finaleTour.isUnlocked;
  }

  handleEscape(): boolean {
    if (!this.finaleTour.isActive) return false;
    this.finaleTour.stop(false);
    return true;
  }

  dispose(): void {
    this.pill.dispose();
    this.finaleOverlay.dispose();
    this.finaleTour.dispose();
  }
}
