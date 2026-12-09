import {
  MARKET,
  defaultFishingData,
} from '../config/v08Config';
import type { CookingStation } from '../config/v09Config';
import type { EventBus } from '../core/EventBus';
import type { BuffSystem } from '../gameplay/BuffSystem';
import type { CookingSystem } from '../gameplay/CookingSystem';
import type { EconomySystem } from '../gameplay/EconomySystem';
import type { MarketSpecialOrderSystem } from '../gameplay/MarketSpecialOrderSystem';
import type { SaveManager } from '../utils/SaveManager';
import type { HudOverlay } from './HudOverlay';

export interface CookingUIDeps {
  cooking: CookingSystem;
  buff: BuffSystem;
  market: MarketSpecialOrderSystem;
  save: SaveManager;
  events: EventBus;
  economy: EconomySystem;
  hud: HudOverlay;
}

/**
 * v0.9 轻量料理面板：篝火只展示能熏烤 / 趁热享用的料理，
 * 工坊灶台展示完整 6 道食谱；市集日额外显示 2 道海鲜特单。
 */
export class CookingUI {
  readonly root: HTMLElement;
  private deps: CookingUIDeps;
  private body: HTMLElement;
  private titleEl: HTMLElement;
  private subtitleEl: HTMLElement;
  private station: CookingStation = 'campfire';
  private openState = false;

  constructor(deps: CookingUIDeps) {
    this.deps = deps;
    this.root = document.createElement('div');
    this.root.className = 'cooking-root';
    this.root.innerHTML = `
      <div class="cooking-backdrop"></div>
      <section class="cooking-panel">
        <header>
          <div>
            <span class="cooking-kicker">CAMPFIRE & WORKSHOP KITCHEN</span>
            <h2>风屿料理手账</h2>
            <p class="cooking-subtitle"></p>
          </div>
          <div class="cooking-wallet">🍃 <b>0</b><small>晴风币</small></div>
          <button type="button" class="cooking-close" aria-label="关闭料理面板">×</button>
        </header>
        <div class="cooking-buff-line"></div>
        <div class="cooking-body"></div>
        <footer><span>食材来自晴风农庄与溪海渔获 · 每道菜都可出售或在篝火旁享用</span></footer>
      </section>
    `;
    this.body = this.root.querySelector('.cooking-body') as HTMLElement;
    this.titleEl = this.root.querySelector('h2') as HTMLElement;
    this.subtitleEl = this.root.querySelector('.cooking-subtitle') as HTMLElement;
    this.root.querySelector('.cooking-backdrop')?.addEventListener('click', () => this.close());
    (this.root.querySelector('.cooking-close') as HTMLButtonElement).addEventListener('click', () =>
      this.close(),
    );
    this.body.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const craft = target.closest('button[data-craft]') as HTMLButtonElement | null;
      if (craft) {
        this.craft(craft.dataset.craft ?? '');
        return;
      }
      const eat = target.closest('button[data-eat]') as HTMLButtonElement | null;
      if (eat) {
        this.eat(eat.dataset.eat ?? '');
        return;
      }
      const sell = target.closest('button[data-sell]') as HTMLButtonElement | null;
      if (sell) {
        this.sell(sell.dataset.sell ?? '');
        return;
      }
      const order = target.closest('button[data-order]') as HTMLButtonElement | null;
      if (order) {
        this.fulfill(order.dataset.order ?? '');
      }
    });
    for (const event of [
      'cooking:crafted',
      'buff:changed',
      'market:special_order_fulfilled',
      'market:dayStarted',
      'farm:coins',
      'farm:day',
      'bottle:quest_completed',
    ] as const) {
      deps.events.on(event, () => {
        if (this.openState) this.render();
      });
    }
    document.getElementById('ui-root')?.appendChild(this.root);
  }

  get isOpen(): boolean {
    return this.openState;
  }

  open(station: CookingStation): void {
    this.station = station;
    this.openState = true;
    this.render();
    this.root.classList.add('open');
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.root.classList.remove('open');
  }

  private craft(recipeId: string): void {
    const result = this.deps.cooking.craft(recipeId, this.station);
    this.deps.hud.showHint(result.message, result.ok ? 3.6 : 2.8);
    if (result.ok) this.render();
  }

  private eat(recipeId: string): void {
    const day = this.deps.save.data.farm.day;
    const buff = this.deps.buff.applyDishBuff(recipeId, day, 'campfire');
    if (!buff) {
      this.deps.hud.showHint('背包里还没有这份热腾腾的料理', 3);
      return;
    }
    this.deps.hud.showHint(`趁热享用 · ${buff.label} · 持续到下一次入睡`, 4.8);
    this.render();
  }

  private fulfill(orderId: string): void {
    const result = this.deps.market.fulfill(orderId);
    this.deps.hud.showHint(result.message, result.ok ? 4.4 : 3);
    if (result.ok) this.render();
  }

  private sell(recipeId: string): void {
    const recipe = this.deps.cooking.getRecipe(recipeId);
    if (!recipe) return;
    if (!this.deps.cooking.consumeDish(recipeId)) {
      this.deps.hud.showHint('料理篮里没有这份熟食了', 2.8);
      return;
    }
    this.deps.economy.earnCoins(recipe.basePrice);
    this.deps.hud.showHint(
      `把「${recipe.name}」卖给小葵 · +${recipe.basePrice} 晴风币 · 市集特单能卖得更贵`,
      4.2,
    );
    this.render();
  }

  private render(): void {
    const { cooking, buff, market, save } = this.deps;
    const day = save.data.farm.day;
    const fishing = save.data.fishing ?? defaultFishingData();
    const isCampfire = this.station === 'campfire';
    this.titleEl.textContent = isCampfire ? '篝火边的小锅' : '工坊熏烤架';
    this.subtitleEl.textContent = isCampfire
      ? '把刚钓上来的溪鱼和农庄香草放进锅里，听火星轻轻爆开。'
      : '六道风屿料理的完整食谱：熏、烤、煎、煮，慢慢来。';
    (this.root.querySelector('.cooking-wallet b') as HTMLElement).textContent = String(
      save.data.farm.coins,
    );
    const active = buff.activeBuff;
    const buffLine = this.root.querySelector('.cooking-buff-line') as HTMLElement;
    buffLine.innerHTML = active
      ? `🍲 当前 Buff · <b>${active.label}</b> <small>剩 ${active.expiresOnDay - day} 天</small>`
      : '🍃 目前没有生效的料理 Buff · 在篝火旁享用一份热食吧';
    buffLine.classList.toggle('on', Boolean(active));

    const recipes = cooking
      .recipesFor(isCampfire ? 'campfire' : 'workshop')
      .map((recipe) => {
        const statuses = cooking.ingredientStatus(recipe);
        const canCraft = cooking.canCraft(recipe.id, this.station);
        const dishes = cooking.getDishCount(recipe.id);
        const ingredients = statuses
          .map(
            (entry) =>
              `<li class="${entry.enough ? 'ok' : ''}">${entry.label}</li>`,
          )
          .join('');
        return `
          <article class="cooking-card ${canCraft ? '' : 'locked'}">
            <div class="cooking-card-head">
              <h4>${recipe.name}</h4>
              <span class="cooking-price">${recipe.basePrice} G<small>市集 ×${recipe.marketMultiplier}</small></span>
            </div>
            <p>${recipe.description}</p>
            <ul class="cooking-ingredients">${ingredients}</ul>
            <div class="cooking-buff-tag">${recipe.buff.label}</div>
            <div class="cooking-card-actions">
              <button type="button" data-craft="${recipe.id}" ${canCraft ? '' : 'disabled'}>
                ${canCraft ? '制作一份' : '食材不足'}
              </button>
              ${
                isCampfire
                  ? `<button type="button" class="eat" data-eat="${recipe.id}" ${dishes > 0 ? '' : 'disabled'}>趁热享用 · 持有 ${dishes}</button>`
                  : `<span class="cooking-stock">熟食 ×${dishes}</span>`
              }
              <button type="button" class="sell" data-sell="${recipe.id}" ${dishes > 0 ? '' : 'disabled'}>
                卖出 ${recipe.basePrice}G
              </button>
            </div>
          </article>
        `;
      })
      .join('');

    const orders = market.getOrders(day);
    const orderSection =
      market.isMarketDay && orders.length > 0
        ? `<section class="cooking-market">
            <h3>🎪 星风市集 · 海鲜特单 <small>第 ${day} 天 · 每 ${MARKET.interval} 天刷新</small></h3>
            <div class="cooking-order-grid">
              ${orders
                .map((order) => {
                  const dishes = cooking.getDishCount(order.recipeId);
                  return `
                    <article class="cooking-order ${order.fulfilled ? 'done' : ''}">
                      <div>
                        <b>${order.recipeName}</b>
                        <small>基础 ${order.basePrice} × ${order.marketMultiplier}${order.tipMultiplier > 1 ? ` × ${order.tipMultiplier.toFixed(2)} 花架小费` : ''}</small>
                      </div>
                      <span class="cooking-order-reward">${order.rewardGold} G</span>
                      <button type="button" data-order="${order.id}" ${order.fulfilled || dishes <= 0 ? 'disabled' : ''}>
                        ${order.fulfilled ? '已交付' : dishes > 0 ? `交付 · 持有 ${dishes}` : '先做一份'}
                      </button>
                    </article>
                  `;
                })
                .join('')}
            </div>
          </section>`
        : '';
    const dishesLine = Object.entries(cooking.dishes)
      .filter(([, count]) => count > 0)
      .map(([id, count]) => {
        const recipe = cooking.getRecipe(id);
        return `<li><span>${recipe?.name ?? id}</span><b>×${count}</b>${
          isCampfire
            ? `<button type="button" class="eat" data-eat="${id}">趁热享用</button>`
            : ''
        }</li>`;
      })
      .join('');
    this.body.innerHTML = `
      <div class="cooking-grid">${recipes}</div>
      ${orderSection}
      <section class="cooking-pantry">
        <h3>料理篮 <small>渔获 ${fishing.totalCaught} 尾</small></h3>
        <ul>${dishesLine || '<li class="empty">料理篮还空着，先去溪谷或海面甩一竿吧。</li>'}</ul>
      </section>
    `;
  }
}
