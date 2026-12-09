import {
  COOKING_RECIPES,
  recipeById,
  type CookingRecipeConfig,
  type CookingStation,
  type RecipeIngredient,
} from '../config/v09Config';
import { isFarmItemId, itemName, type FarmItemId } from '../config/v07FarmConfig';
import type { EventBus } from '../core/EventBus';
import type { SaveManager } from '../utils/SaveManager';
import type { EconomySystem } from './EconomySystem';

export interface CraftResult {
  ok: boolean;
  message: string;
  recipeId?: string;
  firstTime?: boolean;
}

interface IngredientCheck {
  ok: boolean;
  message: string;
  consuming: Map<FarmItemId, number>;
}

function ingredientOptions(ingredient: RecipeIngredient): FarmItemId[] {
  const ids = [ingredient.itemId, ...(ingredient.alternatives ?? [])];
  return ids.filter((id): id is FarmItemId => isFarmItemId(id));
}

/**
 * v0.9 cooking ledger: validates fish + crop inventories, consumes ingredients,
 * stores cooked dishes and records the first-cooked recipe. Pure Node logic.
 */
export class CookingSystem {
  private save: SaveManager;
  private events: EventBus;
  private economy: EconomySystem;

  constructor(save: SaveManager, events: EventBus, economy: EconomySystem) {
    this.save = save;
    this.events = events;
    this.economy = economy;
  }

  get recipes(): readonly CookingRecipeConfig[] {
    return COOKING_RECIPES;
  }

  get dishes(): Record<string, number> {
    return this.save.data.cooking.dishes;
  }

  get unlockedRecipes(): string[] {
    return this.save.data.cooking.unlockedRecipes;
  }

  getRecipe(recipeId: string): CookingRecipeConfig | null {
    return recipeById(recipeId);
  }

  recipesFor(station: CookingStation): CookingRecipeConfig[] {
    return COOKING_RECIPES.filter((recipe) => recipe.stations.includes(station));
  }

  getDishCount(recipeId: string): number {
    return this.save.data.cooking.dishes[recipeId] ?? 0;
  }

  canCraft(recipeId: string, station?: CookingStation): boolean {
    return this.checkRecipe(recipeId, station).ok;
  }

  private checkRecipe(recipeId: string, station?: CookingStation): IngredientCheck {
    const recipe = recipeById(recipeId);
    if (!recipe) {
      return { ok: false, message: '这道料理还没有写进风屿的食谱本', consuming: new Map() };
    }
    if (station && !recipe.stations.includes(station)) {
      return {
        ok: false,
        message:
          station === 'campfire'
            ? `${recipe.name}需要工坊灶台的稳定火候`
            : `${recipe.name}更适合在篝火边慢慢熏`,
        consuming: new Map(),
      };
    }
    const consuming = new Map<FarmItemId, number>();
    const available = (itemId: FarmItemId): number =>
      this.economy.countItem(itemId) - (consuming.get(itemId) ?? 0);

    for (const ingredient of recipe.ingredients) {
      let remaining = ingredient.count;
      const options = ingredientOptions(ingredient);
      for (const itemId of options) {
        if (remaining <= 0) break;
        const take = Math.min(Math.max(0, available(itemId)), remaining);
        if (take <= 0) continue;
        consuming.set(itemId, (consuming.get(itemId) ?? 0) + take);
        remaining -= take;
      }
      if (remaining > 0) {
        const names = options.map((itemId) => itemName(itemId)).join(' / ');
        return {
          ok: false,
          message: `还差 ${remaining} 份「${names}」`,
          consuming: new Map(),
        };
      }
    }
    return { ok: true, message: '', consuming };
  }

  craft(recipeId: string, station: CookingStation = 'workshop'): CraftResult {
    const recipe = recipeById(recipeId);
    if (!recipe) return { ok: false, message: '这道料理还没有写进风屿的食谱本' };
    const check = this.checkRecipe(recipeId, station);
    if (!check.ok) return { ok: false, message: check.message, recipeId };

    for (const [itemId, count] of check.consuming) {
      this.economy.removeItem(itemId, count);
    }
    const firstTime = !this.save.data.cooking.unlockedRecipes.includes(recipeId);
    this.save.data.cooking.dishes[recipeId] =
      (this.save.data.cooking.dishes[recipeId] ?? 0) + 1;
    if (firstTime) this.save.data.cooking.unlockedRecipes.push(recipeId);
    this.save.touch();
    this.events.emit('cooking:crafted', { recipeId, station, firstTime });
    this.events.emit('farm:chime', { kind: 'shop' });
    return {
      ok: true,
      recipeId,
      firstTime,
      message: firstTime
        ? `第一次做成了「${recipe.name}」· 已记进料理手账`
        : `做成了「${recipe.name}」 · 共 ${this.getDishCount(recipeId)} 份`,
    };
  }

  consumeDish(recipeId: string): boolean {
    const count = this.getDishCount(recipeId);
    if (count <= 0) return false;
    if (count <= 1) delete this.save.data.cooking.dishes[recipeId];
    else this.save.data.cooking.dishes[recipeId] = count - 1;
    this.save.touch();
    return true;
  }

  /** Human readable ingredient line for the cooking panel. */
  ingredientLabel(ingredient: RecipeIngredient): string {
    const options = ingredientOptions(ingredient);
    const names = options.map((itemId) => itemName(itemId)).join(' / ');
    return `${names} × ${ingredient.count}`;
  }

  /** Remaining / required counts for a recipe card. */
  ingredientStatus(recipe: CookingRecipeConfig): { label: string; enough: boolean }[] {
    const consuming = new Map<FarmItemId, number>();
    return recipe.ingredients.map((ingredient) => {
      let remaining = ingredient.count;
      const options = ingredientOptions(ingredient);
      for (const itemId of options) {
        if (remaining <= 0) break;
        const have = this.economy.countItem(itemId) - (consuming.get(itemId) ?? 0);
        const take = Math.min(Math.max(0, have), remaining);
        if (take > 0) {
          consuming.set(itemId, (consuming.get(itemId) ?? 0) + take);
          remaining -= take;
        }
      }
      return { label: this.ingredientLabel(ingredient), enough: remaining <= 0 };
    });
  }
}
