import type { ActiveBuff } from '../config/v09Config';
import type { EventBus } from '../core/EventBus';
import type { SaveManager } from '../utils/SaveManager';
import type { BuffSystem } from '../gameplay/BuffSystem';
import type { CookingSystem } from '../gameplay/CookingSystem';
import type { EconomySystem } from '../gameplay/EconomySystem';
import type { MarketSpecialOrderSystem } from '../gameplay/MarketSpecialOrderSystem';
import type { HudOverlay } from '../ui/HudOverlay';
import { CookingUI } from '../ui/CookingUI';

export interface CampfireActionDeps {
  save: SaveManager;
  events: EventBus;
  hud: HudOverlay;
  cooking: CookingSystem;
  buff: BuffSystem;
  economy: EconomySystem;
  market: MarketSpecialOrderSystem;
}

/**
 * v0.9 cooking orchestration kept out of UICoordinator: owns the CookingUI,
 * the campfire / workshop entry points and the HUD buff badge.
 */
export class CampfireActions {
  readonly cookingUI: CookingUI;
  private deps: CampfireActionDeps;

  constructor(deps: CampfireActionDeps) {
    this.deps = deps;
    this.cookingUI = new CookingUI({
      cooking: deps.cooking,
      buff: deps.buff,
      market: deps.market,
      save: deps.save,
      events: deps.events,
      economy: deps.economy,
      hud: deps.hud,
    });
    deps.events.on('buff:changed', ({ activeBuff }) => this.syncBadge(activeBuff));
    deps.events.on('farm:day', () => this.syncBadge(deps.buff.activeBuff));
    this.syncBadge(deps.buff.activeBuff);
  }

  get isOpen(): boolean {
    return this.cookingUI.isOpen;
  }

  openCampfireMenu(): void {
    this.cookingUI.open('campfire');
  }

  openWorkshopMenu(): void {
    this.cookingUI.open('workshop');
  }

  close(): void {
    this.cookingUI.close();
  }

  private syncBadge(activeBuff: ActiveBuff | null): void {
    if (!activeBuff) {
      this.deps.hud.setBuff(null);
      return;
    }
    const days = Math.max(1, activeBuff.expiresOnDay - this.deps.save.data.farm.day);
    this.deps.hud.setBuff(activeBuff.label.split(' · ')[0], `剩余 ${days} 天 · ${activeBuff.label}`);
  }
}
