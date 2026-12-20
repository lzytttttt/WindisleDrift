import type { CropId, FarmItemId } from '../config/v07FarmConfig';
import type { DecorId } from '../config/v08Config';
import { WEATHER_LABEL } from '../core/utils';
import type { WeatherType } from '../core/types';
import type { FarmTool } from '../gameplay/FarmSystem';

export interface FarmHudActions {
  onSelectTool: (tool: FarmTool) => void;
  onToggleMode: (mode: 'farm' | 'decor') => void;
  onSelectDecor: (decorId: DecorId | null) => void;
  onSelectSeed: (cropId: CropId) => void;
  onOpenShop: () => void;
  onOpenShipping: () => void;
  onCloseShipping: () => void;
  onShip: (itemId: FarmItemId) => void;
  onShipAll: () => void;
  onCraft: (cropId: CropId) => void;
  onSleep: () => void;
  onExit: () => void;
  onOpenJournal: () => void;
  onOpenHomestead: () => void;
}

export interface FarmHudViewState {
  day: number;
  coins: number;
  forecast: WeatherType;
  forecastKnown: boolean;
  marketDay: boolean;
  mature: number;
  orderCount: number;
  seeds: { cropId: CropId; name: string; count: number }[];
  inventory: { itemId: FarmItemId; name: string; count: number; sellPrice: number }[];
  artisanInputs: { itemId: CropId; name: string; count: number; outputName: string }[];
  selectedSeed: CropId;
  selectedTool: FarmTool;
  smartMode: boolean;
  scarecrow: boolean;
  artisanTable: boolean;
  expanded24: boolean;
  sprinklerCount: number;
  subMode: 'farm' | 'decor';
  selectedDecor: DecorId | null;
  decorItems: { decorId: DecorId; name: string; count: number; placed: number }[];
  estateLevel: number;
  estateTitle: string;
  companionLevel: number;
  companionMoodLabel: string;
}

const TOOL_LABELS: Record<FarmTool, { icon: string; name: string; key: string }> = {
  smart: { icon: '✨', name: '智能照料', key: '0' },
  hoe: { icon: '⛏', name: '锄头', key: '1' },
  seed: { icon: '🌱', name: '种子袋', key: '2' },
  can: { icon: '💧', name: '洒水壶', key: '3' },
  basket: { icon: '🧺', name: '收获篮', key: '4' },
};

/**
 * v0.7 farm-mode HUD: warm wooden 4-slot toolbar, seed selector, day/coin
 * status and a small shipping / artisan drawer. Everything is one delegated
 * DOM tree so re-rendering never leaks listeners.
 */
export class FarmHudUI {
  readonly root: HTMLElement;
  private toolbar: HTMLElement;
  private seedRow: HTMLElement;
  private status: HTMLElement;
  private hint: HTMLElement;
  private drawer: HTMLElement;
  private actions: FarmHudActions;
  private view: FarmHudViewState | null = null;
  private openState = false;
  private shippingOpen = false;
  private hintTimer = 0;

  constructor(actions: FarmHudActions) {
    this.actions = actions;
    this.root = document.createElement('div');
    this.root.className = 'farm-hud';
    this.root.innerHTML = `
      <div class="farm-status"></div>
      <div class="farm-seed-row"></div>
      <div class="farm-toolbar">
        <div class="farm-mode-group">
          <button type="button" class="farm-mode active" data-mode="farm">🌱 耕作</button>
          <button type="button" class="farm-mode" data-mode="decor">🏡 装扮</button>
        </div>
        <div class="farm-tool-group"></div>
        <div class="farm-aux-group">
          <button type="button" class="farm-aux" data-action="shop"><span>🌻</span><b>小葵商店</b></button>
          <button type="button" class="farm-aux" data-action="shipping"><span>📦</span><b>出货 / 加工</b></button>
          <button type="button" class="farm-aux" data-action="sleep"><span>🌙</span><b>睡到清晨</b></button>
          <button type="button" class="farm-aux" data-action="journal"><span>📖</span><b>农庄账本</b></button>
          <button type="button" class="farm-aux farm-aux-homestead" data-action="homestead"><span>📔</span><b>庄园手札</b><kbd>J</kbd></button>
          <button type="button" class="farm-aux farm-leave" data-action="exit"><span>↩</span><b>离开</b><kbd>Esc</kbd></button>
        </div>
      </div>
      <div class="farm-hint"></div>
      <div class="farm-drawer">
        <header><b>复古出货木箱 & 花果酱手工坊</b><button type="button" data-action="close-drawer">×</button></header>
        <div class="farm-drawer-body"></div>
      </div>
    `;
    this.status = this.root.querySelector('.farm-status') as HTMLElement;
    this.seedRow = this.root.querySelector('.farm-seed-row') as HTMLElement;
    this.toolbar = this.root.querySelector('.farm-tool-group') as HTMLElement;
    this.hint = this.root.querySelector('.farm-hint') as HTMLElement;
    this.drawer = this.root.querySelector('.farm-drawer') as HTMLElement;

    this.root.addEventListener('click', (event) => this.onClick(event));
    document.getElementById('ui-root')?.appendChild(this.root);
  }

  private onClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    const modeButton = target.closest('button[data-mode]') as HTMLButtonElement | null;
    if (modeButton) {
      this.actions.onToggleMode(modeButton.dataset.mode as 'farm' | 'decor');
      return;
    }
    const toolButton = target.closest('button[data-tool]') as HTMLButtonElement | null;
    if (toolButton) {
      this.actions.onSelectTool(toolButton.dataset.tool as FarmTool);
      return;
    }
    const decorButton = target.closest('button[data-decor]') as HTMLButtonElement | null;
    if (decorButton) {
      const id = decorButton.dataset.decor;
      this.actions.onSelectDecor(id ? (id as DecorId) : null);
      return;
    }
    const seedButton = target.closest('button[data-seed]') as HTMLButtonElement | null;
    if (seedButton) {
      this.actions.onSelectSeed(seedButton.dataset.seed as CropId);
      return;
    }
    const shipButton = target.closest('button[data-ship]') as HTMLButtonElement | null;
    if (shipButton) {
      this.actions.onShip(shipButton.dataset.ship as FarmItemId);
      return;
    }
    const craftButton = target.closest('button[data-craft]') as HTMLButtonElement | null;
    if (craftButton) {
      this.actions.onCraft(craftButton.dataset.craft as CropId);
      return;
    }
    const actionButton = target.closest('button[data-action]') as HTMLButtonElement | null;
    if (!actionButton) return;
    switch (actionButton.dataset.action) {
      case 'shop':
        this.actions.onOpenShop();
        break;
      case 'shipping':
        this.shippingOpen = true;
        this.drawer.classList.add('open');
        this.actions.onOpenShipping();
        break;
      case 'close-drawer':
        this.closeShipping();
        break;
      case 'ship-all':
        this.actions.onShipAll();
        break;
      case 'sleep':
        this.actions.onSleep();
        break;
      case 'journal':
        this.actions.onOpenJournal();
        break;
      case 'homestead':
        this.actions.onOpenHomestead();
        break;
      case 'exit':
        this.actions.onExit();
        break;
      default:
        break;
    }
  }

  setOpen(open: boolean): void {
    this.openState = open;
    this.root.classList.toggle('open', open);
    if (!open) this.closeShipping();
  }

  get isOpen(): boolean {
    return this.openState;
  }

  get isShippingOpen(): boolean {
    return this.shippingOpen;
  }

  setView(view: FarmHudViewState): void {
    this.view = view;
    this.render();
  }

  showHint(text: string, duration = 3): void {
    this.hint.textContent = text;
    this.hint.classList.add('show');
    this.hintTimer = duration;
  }

  update(dt: number): void {
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.hint.classList.remove('show');
    }
  }

  openShipping(): void {
    this.shippingOpen = true;
    this.drawer.classList.add('open');
    this.render();
  }

  closeShipping(): void {
    this.shippingOpen = false;
    this.drawer.classList.remove('open');
    this.actions.onCloseShipping();
  }

  private render(): void {
    const view = this.view;
    if (!view) return;
    this.root.classList.toggle('decor', view.subMode === 'decor');
    const forecast = view.forecastKnown ? WEATHER_LABEL[view.forecast] : '明日天气 · 未观测';
    this.status.innerHTML = `
      <span class="farm-day">第 ${view.day} 天</span>
      <span class="farm-forecast">${forecast}</span>
      <span class="farm-coins">🍃 <b>${view.coins}</b></span>
      ${view.marketDay ? '<span class="farm-market-chip">🎪 晴风市集日 · 订单 2× · 85 折</span>' : ''}
      <span class="farm-order-chip">农产订单 <b>${view.orderCount}</b></span>
      <span class="farm-mature-chip ${view.mature > 0 ? 'ready' : ''}">成熟 <b>${view.mature}</b></span>
      <button type="button" class="farm-companion-chip" data-action="homestead" title="打开庄园手札 · 看看小穗和风土">🌱 小穗 Lv.${view.companionLevel} · ${view.companionMoodLabel} · 庄园 Lv.${view.estateLevel}</button>
      <span class="farm-upgrade-chip">洒水器 ${view.sprinklerCount}/2 · ${view.scarecrow ? '稻草人 ✓' : '稻草人 —'} · ${view.expanded24 ? '24 田' : '16 田'}</span>
    `;
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('button[data-mode]')) {
      button.classList.toggle('active', button.dataset.mode === view.subMode);
    }

    this.toolbar.innerHTML = (Object.keys(TOOL_LABELS) as FarmTool[])
      .map((tool) => {
        const def = TOOL_LABELS[tool];
        const active = tool === view.selectedTool ? 'active' : '';
        return `<button type="button" class="farm-tool ${active}" data-tool="${tool}" title="${def.name}">
          <kbd>${def.key}</kbd><span>${def.icon}</span><b>${def.name}</b>
        </button>`;
      })
      .join('');

    if (view.subMode === 'decor') {
      const selected = view.selectedDecor;
      const clear = `<button type="button" class="farm-seed decor-clear ${selected === null ? 'active' : ''}" data-decor=""><span>🧹 收回</span><b>点击锚点</b></button>`;
      this.seedRow.innerHTML =
        clear +
        view.decorItems
          .map((item) => {
            const active = item.decorId === selected ? 'active' : '';
            const empty = item.count - item.placed <= 0 ? 'empty' : '';
            return `<button type="button" class="farm-seed decor-seed ${active} ${empty}" data-decor="${item.decorId}">
              <span>${item.name}</span><b>拥有 ${item.count} · 已摆 ${item.placed}</b>
            </button>`;
          })
          .join('');
    } else {
      this.seedRow.innerHTML = view.seeds
        .map((seed) => {
          const active = seed.cropId === view.selectedSeed ? 'active' : '';
          const empty = seed.count <= 0 ? 'empty' : '';
          return `<button type="button" class="farm-seed ${active} ${empty}" data-seed="${seed.cropId}">
            <span>${seed.name}</span><b>×${seed.count}</b>
          </button>`;
        })
        .join('');
    }

    if (this.shippingOpen) this.renderDrawer(view);
  }

  private renderDrawer(view: FarmHudViewState): void {
    const body = this.drawer.querySelector('.farm-drawer-body') as HTMLElement;
    const inventory = view.inventory.length
      ? view.inventory
          .map(
            (item) => `
            <div class="farm-inv-row">
              <span>${item.name}</span><b>×${item.count}</b><em>${item.sellPrice} 币/份</em>
              <button type="button" data-ship="${item.itemId}">投入出货箱</button>
            </div>`,
          )
          .join('')
      : '<p class="farm-drawer-empty">背包里还没有可以出货的作物，先点击田块照料一下吧。</p>';
    const craft = view.artisanInputs.length
      ? view.artisanInputs
          .map(
            (item) => `
            <div class="farm-inv-row craft">
              <span>${item.name}</span><b>×${item.count}</b><em>→ ${item.outputName}</em>
              <button type="button" data-craft="${item.itemId}">放上手工坊</button>
            </div>`,
          )
          .join('')
      : `<p class="farm-drawer-empty">${view.artisanTable ? '收获草莓、薄荷或萤火瓜后，就能在这里加工。' : '买下花果酱与暖茶手工坊后，这里会亮起暖黄的灯。'}</p>`;
    body.innerHTML = `
      <div class="farm-drawer-hint">出货箱里的东西会在次日清晨统一结算晴风币；手工坊加工也在明早完成。</div>
      <div class="farm-drawer-list">${inventory}</div>
      <div class="farm-drawer-actions"><button type="button" data-action="ship-all">全部投入出货箱</button></div>
      <h4>花果酱与暖茶手工坊</h4>
      <div class="farm-drawer-list">${craft}</div>
    `;
  }
}
