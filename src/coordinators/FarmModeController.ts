import { DECOR_ITEMS, type DecorId } from '../config/v08Config';
import type { InputManager } from '../core/InputManager';
import { WEATHER_LABEL } from '../core/utils';
import type { CameraRig } from '../core/CameraRig';
import type { AppContext } from './AppContext';
import type { WorldCoordinator } from './WorldCoordinator';
import type { GameplayCoordinator } from './GameplayCoordinator';
import type { FarmTool } from '../gameplay/FarmSystem';
import type { HudOverlay } from '../ui/HudOverlay';
import type { FarmHudUI, FarmHudViewState } from '../ui/FarmHudUI';
import type { ShopUI } from '../ui/ShopUI';
import type { DailySummaryUI } from '../ui/DailySummaryUI';

interface FarmModeDeps {
  ctx: AppContext;
  world: WorldCoordinator;
  gameplay: GameplayCoordinator;
  cameraRig: CameraRig;
  hud: HudOverlay;
  farmHud: FarmHudUI;
  shop: ShopUI;
  dailySummary: DailySummaryUI;
  isBlocked: () => boolean;
  onOpenJournal: () => void;
  onOpenHomestead: () => void;
  onToggleMusic: () => void;
  onToggleMute: () => void;
  onToggleDebug: () => void;
}

/**
 * v0.8 farm-mode coordinator extracted from UICoordinator: owns the enter /
 * exit camera handshake, HUD refresh, WASD farm & decor selection, shipping,
 * sleep ledger and market-day pill. UICoordinator now only routes DOM intent.
 */
export class FarmModeController {
  private deps: FarmModeDeps;
  private openState = false;
  private subMode: 'farm' | 'decor' = 'farm';
  private selectedDecor: DecorId | null = null;
  private lastRevision = -1;
  private lastCoins = -1;
  private lastDay = -1;
  private forecastKnownFromSleep = false;

  constructor(deps: FarmModeDeps) {
    this.deps = deps;
    deps.world.farmInteraction.setCallbacks({
      canInteract: () =>
        this.openState &&
        !deps.dailySummary.isOpen &&
        !deps.gameplay.isFishing &&
        !deps.isBlocked(),
      onPlotSelected: (index) => this.applyPlot(index),
      onDecorSlotSelected: (index) => this.applyDecorSlot(index),
    });
    // v1.4: farm HUD refresh subscriptions live here rather than in UICoordinator.
    const refreshFarm = (): void => {
      if (this.openState) this.refresh();
      else this.refreshStatus();
    };
    for (const event of [
      'farm:plot',
      'farm:coins',
      'farm:day',
      'farm:shop-purchased',
      'farm:order-accepted',
      'farm:order-completed',
      'farm:hearts',
      'decor:placed',
      'decor:purchased',
      'market:dayStarted',
    ] as const) {
      deps.ctx.events.on(event, refreshFarm);
    }
  }

  get isOpen(): boolean {
    return this.openState;
  }

  get currentSubMode(): 'farm' | 'decor' {
    return this.subMode;
  }

  setSubMode(mode: 'farm' | 'decor'): void {
    this.subMode = mode;
    this.deps.world.farmInteraction.setMode(mode);
    this.refresh();
    this.deps.farmHud.showHint(
      mode === 'decor'
        ? '🏡 庭院装扮 · 点击浮起的锚点放置 / 收回摆件'
        : '🌱 耕作模式 · 点击田块或按 Space 智能照料',
      4.2,
    );
  }

  selectDecor(decorId: DecorId | null): void {
    this.selectedDecor = decorId;
    this.refresh();
    this.deps.farmHud.showHint(
      decorId
        ? `已选中「${DECOR_ITEMS[decorId].name}」· 点击庭院锚点摆下它`
        : '🧹 收回模式 · 点击已摆放的庭院锚点即可收回',
      3.2,
    );
  }

  enter(force = false): boolean {
    const { gameplay, world, cameraRig, hud, farmHud, dailySummary, shop } = this.deps;
    if (this.openState) return true;
    if (dailySummary.isOpen || shop.isOpen || this.deps.isBlocked()) {
      return false;
    }
    const check = gameplay.farm.canEnterFarm(gameplay.physics.state);
    if (!force && !check.ok) {
      hud.showHint(check.reason, 3.4);
      return false;
    }
    if (gameplay.isCamping) gameplay.closeCampfire('篝火收起 · 去照料晴风农庄');
    gameplay.stopAutopilot(false);
    this.openState = true;
    this.subMode = 'farm';
    this.selectedDecor = null;
    gameplay.physics.setDialogueBrake(true);
    cameraRig.enterFarmMode(world.farmBuilder.focus);
    hud.root.classList.add('farm');
    farmHud.setOpen(true);
    farmHud.closeShipping();
    const selected = this.pickInitialPlot();
    world.farmInteraction.setSelectedPlot(selected);
    world.farmInteraction.setActive(true, 'farm');
    this.refresh();
    this.deps.ctx.events.emit('farm:mode', { active: true });
    farmHud.showHint(
      '✨ 智能照料模式 · 点击田块或按 Space 自动翻土 / 播种 / 浇水 / 收获 · 底部可切换庭院装扮',
      5.5,
    );
    return true;
  }

  exit(): void {
    if (!this.openState) return;
    this.openState = false;
    const { gameplay, cameraRig, farmHud, hud, world, ctx } = this.deps;
    gameplay.physics.setDialogueBrake(false);
    cameraRig.exitFarmMode();
    farmHud.setOpen(false);
    world.farmInteraction.setActive(false);
    hud.root.classList.remove('farm');
    ctx.events.emit('farm:mode', { active: false });
    hud.showHint('回到驾驶视角 · 海鸥号重新启程', 3);
  }

  openShipping(): void {
    if (this.deps.dailySummary.isOpen) return;
    if (!this.openState && !this.enter(true)) return;
    this.deps.farmHud.openShipping();
    this.refresh();
  }

  selectTool(tool: FarmTool): void {
    this.deps.gameplay.farm.setSelectedTool(tool);
    this.refresh();
    const text =
      tool === 'smart'
        ? '✨ 智能照料 · 点击田块自动判断最需要的动作'
        : tool === 'hoe'
          ? '⛏ 锄头 · 点击草地翻开松软沃土'
          : tool === 'seed'
            ? '🌱 种子袋 · 点击已翻耕的田块播种'
            : tool === 'can'
              ? '💧 洒水壶 · 点击作物轻轻浇透'
              : '🧺 收获篮 · 点击成熟作物一键采摘';
    this.deps.farmHud.showHint(text, 3.2);
  }

  private applyPlot(index: number): void {
    const farm = this.deps.gameplay.farm;
    const result = farm.applyTool(index, farm.selectedTool);
    this.deps.farmHud.showHint(result.message, result.ok ? 3 : 2.6);
    this.refresh();
  }

  private applyDecorSlot(index: number): void {
    const decor = this.deps.gameplay.decor;
    const current = decor.placedAt(index);
    const result =
      this.selectedDecor && decor.available(this.selectedDecor) > 0
        ? decor.place(index, this.selectedDecor)
        : current
          ? decor.remove(index)
          : { ok: false, message: '先在下方挑一件摆件，再点击庭院锚点' };
    this.deps.farmHud.showHint(result.message, result.ok ? 3.4 : 2.8);
    this.refresh();
  }

  private pickInitialPlot(): number {
    const farm = this.deps.gameplay.farm;
    const mature = farm.plots.find((plot) => plot.unlocked && plot.cropId && plot.mature);
    if (mature) return mature.index;
    const needsWater = farm.plots.find(
      (plot) => plot.unlocked && plot.cropId && !plot.watered && !plot.mature,
    );
    if (needsWater) return needsWater.index;
    const planted = farm.plots.find((plot) => plot.unlocked && plot.cropId);
    if (planted) return planted.index;
    const tilled = farm.plots.find((plot) => plot.unlocked && plot.tilled);
    if (tilled) return tilled.index;
    return farm.plots.find((plot) => plot.unlocked)?.index ?? 0;
  }

  requestSleep(): void {
    const { gameplay, farmHud, dailySummary, shop, ctx } = this.deps;
    if (dailySummary.isOpen) return;
    if (shop.isOpen) shop.close();
    gameplay.stopAutopilot(false);
    if (this.openState) {
      farmHud.setOpen(false);
      this.deps.world.farmInteraction.setActive(false);
    }
    ctx.events.emit('farm:chime', { kind: 'moon' });
    const summary = gameplay.sleepToMorning();
    this.forecastKnownFromSleep = true;
    dailySummary.open(summary);
    this.refreshPill();
  }

  private confirmMorning(): void {
    this.deps.gameplay.confirmMorning();
    if (this.openState) this.exit();
    this.refreshPill();
    this.refresh();
  }

  openShop(): void {
    const { dailySummary, shop, farmHud, ctx } = this.deps;
    if (dailySummary.isOpen) return;
    if (!shop.isOpen) {
      farmHud.closeShipping();
      shop.open();
      ctx.events.emit('farm:shop-open', { open: true });
    }
  }

  refresh(): void {
    const { gameplay, farmHud } = this.deps;
    const farm = gameplay.farm;
    const economy = gameplay.economy;
    const decor = gameplay.decor;
    const view: FarmHudViewState = {
      day: farm.day,
      coins: farm.coins,
      forecast: farm.tomorrowWeather,
      forecastKnown: economy.knowsForecast || this.forecastKnownFromSleep,
      marketDay: decor.isMarketDay,
      mature: farm.matureCount,
      orderCount: economy.todaysOrders.filter((order) => !order.completed).length,
      seeds: farm.seedEntries(),
      inventory: farm.inventoryEntries(),
      artisanInputs: farm.artisanInputs(),
      selectedSeed: farm.selectedSeed,
      selectedTool: farm.selectedTool,
      smartMode: farm.smartMode,
      scarecrow: farm.farm.upgrades.scarecrow,
      artisanTable: farm.farm.upgrades.artisanTable,
      expanded24: farm.farm.upgrades.expanded24,
      sprinklerCount: farm.farm.upgrades.sprinklerCount,
      subMode: this.subMode,
      selectedDecor: this.selectedDecor,
      decorItems: gameplay.decorInventoryEntries(),
      estateLevel: gameplay.homesteadProgress.level,
      estateTitle: gameplay.homesteadProgress.levelTitle,
      companionLevel: gameplay.companion.level,
      companionMoodLabel: gameplay.companion.moodLabel,
    };
    farmHud.setView(view);
    this.refreshPill();
    this.lastRevision = farm.revision;
    this.lastCoins = farm.coins;
    this.lastDay = farm.day;
  }

  private refreshPill(): void {
    const { gameplay, hud } = this.deps;
    const farm = gameplay.farm;
    const economy = gameplay.economy;
    const forecast =
      economy.knowsForecast || this.forecastKnownFromSleep
        ? WEATHER_LABEL[farm.tomorrowWeather]
        : '';
    hud.setFarmStatus(farm.day, farm.coins, forecast, gameplay.decor.isMarketDay);
  }

  refreshStatus(): void {
    this.refreshPill();
  }

  update(): void {
    if (!this.openState) return;
    const farm = this.deps.gameplay.farm;
    if (farm.revision !== this.lastRevision || farm.coins !== this.lastCoins || farm.day !== this.lastDay) {
      this.refresh();
    }
  }

  /** Returns true when the farm HUD consumed this frame's keys. */
  handleInput(input: InputManager): boolean {
    if (!this.openState) return false;
    if (input.consume('Escape')) {
      this.exit();
      return true;
    }
    if (input.consume('KeyJ')) {
      this.deps.onOpenHomestead();
      return true;
    }
    if (input.consume('KeyG')) {
      this.deps.onOpenJournal();
      return true;
    }
    if (input.consume('Digit0')) this.selectTool('smart');
    if (input.consume('Digit1')) this.selectTool('hoe');
    if (input.consume('Digit2')) this.selectTool('seed');
    if (input.consume('Digit3')) this.selectTool('can');
    if (input.consume('Digit4')) this.selectTool('basket');
    if (input.consume('KeyW') || input.consume('ArrowUp')) this.moveSelection(0, -1);
    if (input.consume('KeyS') || input.consume('ArrowDown')) this.moveSelection(0, 1);
    if (input.consume('KeyA') || input.consume('ArrowLeft')) this.moveSelection(-1, 0);
    if (input.consume('KeyD') || input.consume('ArrowRight')) this.moveSelection(1, 0);
    if (input.consume('Space') || input.consume('KeyF')) {
      const interaction = this.deps.world.farmInteraction;
      if (this.subMode === 'decor') this.applyDecorSlot(interaction.selectedDecorSlot);
      else this.applyPlot(interaction.selectedPlot);
    }
    if (input.consume('KeyT')) this.deps.world.sky.nextTime();
    if (input.consume('KeyY')) this.deps.world.weatherSystem.next();
    if (input.consume('KeyN')) this.deps.onToggleMusic();
    if (input.consume('KeyM')) this.deps.onToggleMute();
    if (input.consume('Backquote')) this.deps.onToggleDebug();
    return true;
  }

  private moveSelection(dx: number, dy: number): void {
    if (this.subMode === 'decor') this.deps.world.farmInteraction.moveDecorSelection(dx, dy);
    else this.deps.world.farmInteraction.moveFarmSelection(dx, dy);
  }

  confirmNow(): void {
    this.confirmMorning();
  }

  get dailySummaryOpen(): boolean {
    return this.deps.dailySummary.isOpen;
  }
}
