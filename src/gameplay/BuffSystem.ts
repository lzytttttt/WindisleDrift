import {
  recipeById,
  type ActiveBuff,
  type BuffModifierKey,
  type CookingStation,
} from '../config/v09Config';
import type { EventBus } from '../core/EventBus';
import type { SaveManager } from '../utils/SaveManager';
import type { CookingSystem } from './CookingSystem';

/**
 * One warm meal buff at a time. A new dish replaces the previous one, and the
 * buff expires on the next dawn (the sleep that ends the current day).
 */
export class BuffSystem {
  private save: SaveManager;
  private events: EventBus;
  private cooking: CookingSystem;

  constructor(save: SaveManager, events: EventBus, cooking: CookingSystem) {
    this.save = save;
    this.events = events;
    this.cooking = cooking;
  }

  get activeBuff(): ActiveBuff | null {
    const recipeId = this.save.data.buff.activeRecipeId;
    if (!recipeId) return null;
    const recipe = recipeById(recipeId);
    if (!recipe) return null;
    const expiresOnDay = this.save.data.buff.expiresOnDay;
    return {
      recipeId,
      label: recipe.buff.label,
      modifiers: { ...recipe.buff.modifiers },
      appliedDay: Math.max(1, expiresOnDay - 1),
      expiresOnDay,
      source: 'campfire',
    };
  }

  applyDishBuff(
    recipeId: string,
    currentDay: number,
    source: CookingStation = 'campfire',
  ): ActiveBuff | null {
    const recipe = recipeById(recipeId);
    if (!recipe) return null;
    if (this.cooking.getDishCount(recipeId) <= 0) return null;
    if (!this.cooking.consumeDish(recipeId)) return null;
    this.save.data.buff.activeRecipeId = recipeId;
    this.save.data.buff.expiresOnDay = Math.max(1, Math.floor(currentDay)) + 1;
    this.save.touch();
    const activeBuff: ActiveBuff = {
      recipeId,
      label: recipe.buff.label,
      modifiers: { ...recipe.buff.modifiers },
      appliedDay: Math.max(1, Math.floor(currentDay)),
      expiresOnDay: this.save.data.buff.expiresOnDay,
      source,
    };
    this.events.emit('buff:changed', { activeBuff });
    this.events.emit('farm:chime', { kind: 'shop' });
    return activeBuff;
  }

  getModifier(key: BuffModifierKey): number {
    const buff = this.activeBuff;
    if (!buff) return 0;
    if (this.save.data.farm.day >= buff.expiresOnDay) return 0;
    return buff.modifiers[key] ?? 0;
  }

  onNewDay(newDay: number): void {
    const recipeId = this.save.data.buff.activeRecipeId;
    if (!recipeId) return;
    if (this.save.data.buff.expiresOnDay > newDay) return;
    this.save.data.buff.activeRecipeId = null;
    this.save.data.buff.expiresOnDay = 0;
    this.save.touch();
    this.events.emit('buff:changed', { activeBuff: null });
  }

  clear(): void {
    if (!this.save.data.buff.activeRecipeId) return;
    this.save.data.buff.activeRecipeId = null;
    this.save.data.buff.expiresOnDay = 0;
    this.save.touch();
    this.events.emit('buff:changed', { activeBuff: null });
  }

  daysRemaining(currentDay: number): number {
    if (!this.activeBuff) return 0;
    return Math.max(0, this.save.data.buff.expiresOnDay - currentDay);
  }
}
