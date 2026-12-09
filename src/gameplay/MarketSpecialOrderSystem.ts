import { COOKING_RECIPES, recipeById } from '../config/v09Config';
import { MARKET } from '../config/v08Config';
import { createRng } from '../core/utils';
import type { EventBus } from '../core/EventBus';
import type { SaveManager } from '../utils/SaveManager';
import type { CookingSystem } from './CookingSystem';
import type { EconomySystem } from './EconomySystem';
import type { HomesteadSynergySystem } from './HomesteadSynergySystem';

export interface MarketOrderView {
  id: string;
  recipeId: string;
  recipeName: string;
  basePrice: number;
  marketMultiplier: number;
  rewardGold: number;
  tipMultiplier: number;
  fulfilled: boolean;
}

export interface SpecialOrderResult {
  ok: boolean;
  message: string;
  rewardGold?: number;
}

/**
 * 星风市集日海鲜特单：每 5 天依据日期确定性刷新 2 道料理，
 * 交付后按「基础售价 × 特单倍率 × 花架小费倍率」结算。
 */
export class MarketSpecialOrderSystem {
  private save: SaveManager;
  private events: EventBus;
  private economy: EconomySystem;
  private cooking: CookingSystem;
  private homestead: HomesteadSynergySystem;

  constructor(
    save: SaveManager,
    events: EventBus,
    economy: EconomySystem,
    cooking: CookingSystem,
    homestead: HomesteadSynergySystem,
  ) {
    this.save = save;
    this.events = events;
    this.economy = economy;
    this.cooking = cooking;
    this.homestead = homestead;
  }

  get isMarketDay(): boolean {
    return this.save.data.farm.day % MARKET.interval === 0;
  }

  get day(): number {
    return this.save.data.farm.day;
  }

  private tipMultiplier(): number {
    return this.homestead.getState().marketTipMultiplier;
  }

  /** Idempotent: roll only when the saved day or market status is stale. */
  ensureForDay(day: number = this.day, rng?: () => number): void {
    const saved = this.save.data.market;
    const market = day % MARKET.interval === 0;
    const expected = market ? 2 : 0;
    if (saved.day === day && saved.orders.length === expected) return;
    saved.day = day;
    if (!market) {
      saved.orders = [];
      this.save.touch();
      return;
    }
    const source = rng ?? createRng(day * 104729 + 5171);
    // Prefer recipes the player has cooked before or can cook right now.
    const preferred = COOKING_RECIPES.filter(
      (recipe) =>
        this.cooking.unlockedRecipes.includes(recipe.id) ||
        this.cooking.canCraft(recipe.id),
    );
    const pool = preferred.length >= 2 ? [...preferred] : [...COOKING_RECIPES];
    const picked: typeof pool = [];
    for (let i = 0; i < 2 && pool.length > 0; i++) {
      const index = Math.floor(source() * pool.length);
      picked.push(pool.splice(index, 1)[0]);
    }
    saved.orders = picked.map((recipe, index) => ({
      id: `mkt_${day}_${index}_${recipe.id}`,
      recipeId: recipe.id,
      basePrice: recipe.basePrice,
      marketMultiplier: recipe.marketMultiplier,
      fulfilled: false,
    }));
    this.save.touch();
  }

  getOrders(day: number = this.day): MarketOrderView[] {
    this.ensureForDay(day);
    const tip = this.tipMultiplier();
    return this.save.data.market.orders.map((order) => {
      const recipe = recipeById(order.recipeId);
      return {
        id: order.id,
        recipeId: order.recipeId,
        recipeName: recipe?.name ?? order.recipeId,
        basePrice: order.basePrice,
        marketMultiplier: order.marketMultiplier,
        rewardGold: Math.round(order.basePrice * order.marketMultiplier * tip),
        tipMultiplier: tip,
        fulfilled: order.fulfilled,
      };
    });
  }

  fulfill(orderId: string): SpecialOrderResult {
    this.ensureForDay();
    if (!this.isMarketDay) {
      return { ok: false, message: '海鲜特单只在星风市集日出现' };
    }
    const order = this.save.data.market.orders.find((entry) => entry.id === orderId);
    if (!order) return { ok: false, message: '这份特单已经不在今天的市集木板上' };
    if (order.fulfilled) return { ok: false, message: '这份特单已经交付过了' };
    if (!this.cooking.consumeDish(order.recipeId)) {
      return { ok: false, message: `先做一份「${recipeById(order.recipeId)?.name ?? '料理'}」再来交付` };
    }
    const tip = this.tipMultiplier();
    const rewardGold = Math.round(order.basePrice * order.marketMultiplier * tip);
    order.fulfilled = true;
    this.economy.earnCoins(rewardGold);
    this.save.touch();
    this.events.emit('market:special_order_fulfilled', {
      orderId: order.id,
      recipeId: order.recipeId,
      rewardGold,
    });
    const tipLine =
      tip > 1 ? ` · 花架小费 ×${tip.toFixed(2)}` : '';
    return {
      ok: true,
      rewardGold,
      message: `海鲜特单交付 · ${recipeById(order.recipeId)?.name ?? order.recipeId} · +${rewardGold} 晴风币${tipLine}`,
    };
  }
}
