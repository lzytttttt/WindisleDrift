import { FARM_SHOP_ENTRIES, PAINT_SKIN_IDS, type ShopEntry } from '../config/v07FarmConfig';
import type { EconomySystem } from '../gameplay/EconomySystem';

export interface ShopUIActions {
  onClose: () => void;
  onToast: (message: string) => void;
}

/**
 * 小葵的「晴风种子与农庄工坊铺」绘本抽屉。
 * Seeds, sprinklers, scarecrow, workshop, terrace expansion and the two
 * pastoral paint jobs all share one calm shopfront.
 */
export class ShopUI {
  readonly root: HTMLElement;
  private body: HTMLElement;
  private coinsEl: HTMLElement;
  private economy: EconomySystem;
  private actions: ShopUIActions;
  private openState = false;
  private tab: 'seeds' | 'workshop' | 'decor' | 'paints' = 'seeds';

  constructor(economy: EconomySystem, actions: ShopUIActions) {
    this.economy = economy;
    this.actions = actions;
    this.root = document.createElement('div');
    this.root.className = 'farm-shop';
    this.root.innerHTML = `
      <div class="farm-shop-backdrop"></div>
      <section class="farm-shop-panel">
        <header>
          <div>
            <span class="farm-shop-kicker">AOI'S SEED & HOMESTEAD</span>
            <h2>晴风种子与农庄工坊铺</h2>
            <p>小葵把种子袋摆得整整齐齐，风车里飘出蜂蜜和青草的味道。</p>
          </div>
          <div class="farm-shop-wallet">🍃 <b class="shop-coins">0</b><small>晴风币</small></div>
          <button type="button" class="farm-shop-close" aria-label="关闭商店">×</button>
        </header>
        <nav class="farm-shop-tabs">
          <button type="button" data-tab="seeds" class="active">种子与幼苗</button>
          <button type="button" data-tab="workshop">农庄工坊</button>
          <button type="button" data-tab="decor">庭院摆件</button>
          <button type="button" data-tab="paints">田园涂装</button>
        </nav>
        <div class="farm-shop-body"></div>
        <footer>
          <span class="farm-shop-discount"></span>
          <span>天空星铃花种子会在探索度达到 50% 或登上天空浮石后上架。</span>
        </footer>
      </section>
    `;
    this.body = this.root.querySelector('.farm-shop-body') as HTMLElement;
    this.coinsEl = this.root.querySelector('.shop-coins') as HTMLElement;
    this.root.querySelector('.farm-shop-backdrop')?.addEventListener('click', () => this.close());
    (this.root.querySelector('.farm-shop-close') as HTMLButtonElement).addEventListener('click', () =>
      this.close(),
    );
    this.root.querySelector('.farm-shop-tabs')?.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest('button[data-tab]') as HTMLButtonElement | null;
      if (!button) return;
      this.tab = (button.dataset.tab as typeof this.tab) ?? 'seeds';
      for (const tabButton of this.root.querySelectorAll('.farm-shop-tabs button')) {
        tabButton.classList.toggle('active', tabButton === button);
      }
      this.render();
    });
    this.body.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest('button[data-buy]') as HTMLButtonElement | null;
      if (!button) return;
      const result = this.economy.buy(button.dataset.buy ?? '');
      this.actions.onToast(result.message);
      if (result.ok) this.render();
    });
    document.getElementById('ui-root')?.appendChild(this.root);
  }

  setOpen(open: boolean): void {
    this.openState = open;
    this.root.classList.toggle('open', open);
    if (open) this.render();
  }

  open(): void {
    this.setOpen(true);
  }

  close(): void {
    if (!this.openState) return;
    this.setOpen(false);
    this.actions.onClose();
  }

  get isOpen(): boolean {
    return this.openState;
  }

  private render(): void {
    this.coinsEl.textContent = String(this.economy.coins);
    const discount = this.economy.isMarketDay
      ? '🎪 晴风市集日 · 种子与庭院摆件 85 折 · NPC 订单 2×'
      : this.economy.hasFriendDiscount
        ? '挚友优惠 · 种子 8 折'
        : '小葵说，慢慢挑就好。';
    (this.root.querySelector('.farm-shop-discount') as HTMLElement).textContent = discount;
    const entries = FARM_SHOP_ENTRIES.filter(
      (entry) =>
        this.tabFor(entry) === this.tab &&
        !(entry.kind === 'decor' && entry.unlockOnly),
    );
    this.body.innerHTML = `<div class="farm-shop-grid">${entries
      .map((entry) => this.renderEntry(entry))
      .join('')}</div>`;
  }

  private tabFor(entry: ShopEntry): 'seeds' | 'workshop' | 'decor' | 'paints' {
    if (entry.kind === 'seed') return 'seeds';
    if (entry.kind === 'decor') return 'decor';
    if (entry.id === 'paint_sunflower' || entry.id === 'paint_sakura') return 'paints';
    return 'workshop';
  }

  private renderEntry(entry: ShopEntry): string {
    const visible = this.economy.isShopItemVisible(entry);
    const price = this.economy.shopPrice(entry);
    const remaining = this.economy.shopLimitRemaining(entry);
    const check = this.economy.canBuy(entry);
    const disabled = !visible || remaining <= 0 || !check.ok;
    const paintId =
      entry.kind === 'upgrade' && entry.id in PAINT_SKIN_IDS
        ? PAINT_SKIN_IDS[entry.id as keyof typeof PAINT_SKIN_IDS]
        : null;
    const owned = paintId ? this.economy.isPaintOwned(paintId) : false;
    const icon = entry.kind === 'seed' ? '🌱' : entry.id.startsWith('paint_') ? '🎨' : '🏡';
    const limitText =
      entry.kind === 'decor'
        ? '可购买多件'
        : entry.kind === 'upgrade' && entry.limit !== undefined
          ? remaining <= 0
            ? '已拥有'
            : `限购 ${entry.limit}`
          : '无限量';
    const status = !visible
      ? entry.kind === 'decor'
        ? '钓到浅海月光水母后上架'
        : '探索度 50% 后上架'
      : owned
        ? '已拥有'
        : remaining <= 0
          ? '已拥有'
          : check.ok
            ? ''
            : check.message;
    return `
      <article class="farm-shop-card ${disabled ? 'locked' : ''}">
        <div class="farm-shop-icon">${icon}</div>
        <div class="farm-shop-info">
          <h4>${entry.name}</h4>
          <p>${entry.description}</p>
          <small>${limitText}${status ? ` · ${status}` : ''}</small>
        </div>
        <div class="farm-shop-buy">
          <span>${price} 币</span>
          <button type="button" data-buy="${entry.id}" ${disabled ? 'disabled' : ''}>
            ${owned || remaining <= 0 ? '已拥有' : !visible ? '未上架' : check.ok ? '买下' : '晴风币不足'}
          </button>
        </div>
      </article>
    `;
  }
}
