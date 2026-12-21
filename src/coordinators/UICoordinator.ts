import { DEBUG_TUNING } from '../config/worldConfig';
import { WEATHER_DEFS } from '../config/v03Config';
import { QUALITY_PRESETS } from '../config/v03Config';
import type { QualityLevel } from '../core/types';
import { REGION_LABEL, REGION_POETIC, TIME_LABEL, WEATHER_LABEL } from '../core/utils';
import type { AppContext } from './AppContext';
import type { WorldCoordinator } from './WorldCoordinator';
import type { GameplayCoordinator } from './GameplayCoordinator';
import type { CameraRig } from '../core/CameraRig';
import type { PhotoFilterDef } from '../config/v04Config';
import { HudOverlay } from '../ui/HudOverlay';
import { PhotoModeUI } from '../ui/PhotoModeUI';
import { DebugPanel } from '../ui/DebugPanel';
import { DialogueUI } from '../ui/DialogueUI';
import { TravelJournalUI, type JournalSettingsAdapter } from '../ui/TravelJournalUI';
import { TitleOverlay } from '../ui/TitleOverlay';
import { TouchControlsUI } from '../ui/TouchControlsUI';
import { WorldMapUI } from '../ui/WorldMapUI';
import { CampfireUI } from '../ui/CampfireUI';
import { OnboardingHints } from '../ui/OnboardingHints';
import { FarmHudUI } from '../ui/FarmHudUI';
import { ShopUI } from '../ui/ShopUI';
import { DailySummaryUI } from '../ui/DailySummaryUI';
import { FishingUI } from '../ui/FishingUI';
import { assetUrl } from '../utils/TextureLibrary';
import { FarmModeController } from './FarmModeController';
import { createJournalSettings } from './JournalSettings';
import { CaptureActions } from './CaptureActions';
import { CampfireActions } from './CampfireActions';
import { ReleaseController } from './ReleaseController';
import { HomesteadActions } from './HomesteadActions';
import { DungeonActions } from './DungeonActions';

interface UICallbacks {
  onStartJourney: () => void;
  onRestartJourney: () => void;
}

/**
 * Owns every DOM surface and the complete keyboard action map. Gameplay and
 * world systems are injected; this class only routes intent and presentation.
 */
export class UICoordinator {
  readonly dialogue: DialogueUI;
  readonly journal: TravelJournalUI;
  readonly hud: HudOverlay;
  readonly title: TitleOverlay;
  readonly touch: TouchControlsUI;
  readonly photo: PhotoModeUI;
  readonly debug: DebugPanel;
  readonly worldMap: WorldMapUI;
  readonly campfireUI: CampfireUI;
  readonly onboarding: OnboardingHints;
  readonly farmHud: FarmHudUI;
  readonly shop: ShopUI;
  readonly dailySummary: DailySummaryUI;
  readonly fishingUI: FishingUI;
  readonly homesteadActions: HomesteadActions;
  readonly dungeonActions: DungeonActions;
  private ctx: AppContext;
  private world: WorldCoordinator;
  private gameplay: GameplayCoordinator;
  private cameraRig: CameraRig;
  private beaconTimer = 0;
  private firstFrame = true;
  private campfireTimeLapse = false;
  private settings: JournalSettingsAdapter;
  private paperOverlay: HTMLElement | null;
  private farmController!: FarmModeController;
  private capture!: CaptureActions;
  private campfireActions!: CampfireActions;
  private release!: ReleaseController;

  constructor(
    ctx: AppContext,
    world: WorldCoordinator,
    gameplay: GameplayCoordinator,
    cameraRig: CameraRig,
    callbacks: UICallbacks,
  ) {
    this.ctx = ctx;
    this.world = world;
    this.gameplay = gameplay;
    this.cameraRig = cameraRig;

    this.dialogue = new DialogueUI();
    this.dialogue.setTypeSound(() => ctx.audio.playDialogueBlip());
    this.dialogue.setCloseHandler(() => gameplay.finishDialogue());

    this.settings = createJournalSettings(ctx, world, {
      applyQuality: (quality) => this.applyQuality(quality),
      toggleMusic: (enabled) => this.toggleMusic(enabled),
      applyPaperGrain: (value) => this.applyPaperGrain(value),
      startCelebration: () => this.gameplay.startHundredPercentCelebration(),
      startFinale: () => this.release.startFinale(),
      isFinaleUnlocked: () => this.release.isFinaleUnlocked,
    });

    this.paperOverlay = document.getElementById('paper-overlay');
    if (this.paperOverlay) {
      this.paperOverlay.style.backgroundImage =
        `url("${assetUrl('assets/textures/watercolor_paper_grain.webp')}")`;
    }
    this.applyPaperGrain(ctx.save.data.paperGrain);

    this.journal = new TravelJournalUI(
      ctx.events,
      ctx.save,
      gameplay.delivery,
      gameplay.paint,
      gameplay.shards,
      gameplay.challenges,
      gameplay.postcards,
      gameplay.farm,
      gameplay.economy,
      this.settings,
      gameplay.bottles,
    );
    this.hud = new HudOverlay(ctx.events);
    this.hud.setBeaconProgress(world.beacons.progress, world.beacons.total);
    this.hud.setTitleMode(true);
    this.hud.onMapRequest(() => this.toggleMap());
    this.homesteadActions = new HomesteadActions({
      save: ctx.save, events: ctx.events, hud: this.hud,
      companion: gameplay.companion, homestead: gameplay.homesteadProgress,
      farm: gameplay.farm, economy: gameplay.economy,
    });
    this.dungeonActions = new DungeonActions({ save: ctx.save, events: ctx.events, hud: this.hud, dungeon: gameplay.dungeon });
    this.touch = new TouchControlsUI(ctx.input);
    this.photo = new PhotoModeUI();
    this.photo.onScreenshot(() => this.capture.takeScreenshot());
    this.photo.onPostcard(() => this.capture.exportPostcard());
    this.photo.onExit(() => this.setPhotoMode(false));
    this.photo.onFilterChange((filter) => this.applyPhotoFilter(filter));
    this.debug = new DebugPanel(ctx.engine, world.sky, {
      setTime: (time) => world.sky.setTime(time),
      togglePhoto: () => this.setPhotoMode(!this.photo.isOpen),
    });
    this.worldMap = new WorldMapUI(world.terrain, ctx.save, (id) => {
      this.gameplay.teleportToLandmark(id);
    });
    this.title = new TitleOverlay(ctx.save, { onStart: callbacks.onStartJourney, onRestart: callbacks.onRestartJourney });
    gameplay.bindUI(this);
    this.campfireUI = new CampfireUI({
      onToggleTimeLapse: () => this.toggleCampfireTimeLapse(),
      onCycleWeather: () => world.weatherSystem.next(),
      onSleepToMorning: () => {
        if (this.gameplay.isCamping) this.gameplay.closeCampfire('守火待旦 · 农庄的灯还亮着');
        this.requestFarmSleep();
      },
      onCook: () => this.campfireActions.openCampfireMenu(),
      onClose: () => gameplay.closeCampfire(),
    });
    this.farmHud = new FarmHudUI({
      onSelectTool: (tool) => this.farmController.selectTool(tool),
      onToggleMode: (mode) => this.farmController.setSubMode(mode),
      onSelectDecor: (decorId) => this.farmController.selectDecor(decorId),
      onSelectSeed: (cropId) => {
        this.gameplay.farm.setSelectedSeed(cropId);
        this.farmController.refresh();
        this.farmHud.showHint(`种子袋 · 已选中「${gameplay.farm.seedEntries().find((s) => s.cropId === cropId)?.name ?? cropId}」`, 2.2);
      },
      onOpenShop: () => this.farmController.openShop(),
      onOpenShipping: () => this.farmController.refresh(),
      onCloseShipping: () => undefined,
      onShip: (itemId) => {
        const result = gameplay.economy.shipItem(itemId);
        this.world.farmBuilder.triggerShippingBin();
        this.farmHud.showHint(result.message, 3.2);
        this.farmController.refresh();
      },
      onShipAll: () => {
        const moved = gameplay.economy.shipAll();
        this.world.farmBuilder.triggerShippingBin();
        this.farmHud.showHint(
          moved > 0 ? `全部 ${moved} 份农产都放进了出货木箱` : '背包里还没有可以出货的农产',
          3.4,
        );
        this.farmController.refresh();
      },
      onCraft: (cropId) => {
        const result = gameplay.economy.queueArtisan(cropId);
        this.farmHud.showHint(result.message, 4);
        this.farmController.refresh();
      },
      onSleep: () => this.farmController.requestSleep(),
      onExit: () => this.farmController.exit(),
      onOpenJournal: () => {
        this.journal.openTab('farm');
      },
      onOpenHomestead: () => this.homesteadActions.open('overview'),
    });
    this.shop = new ShopUI(gameplay.economy, {
      onClose: () => {
        this.ctx.events.emit('farm:shop-open', { open: false });
        this.farmController.refresh();
      },
      onToast: (message) => {
        if (this.farmController.isOpen) this.farmHud.showHint(message, 3.6);
        else this.hud.showHint(message, 3.6);
        this.farmController.refresh();
      },
    });
    this.dailySummary = new DailySummaryUI({
      onConfirm: () => this.farmController.confirmNow(),
    });
    this.fishingUI = new FishingUI({
      onPrimary: () => this.handleFishingPrimary(),
      onDismiss: () => this.gameplay.finishFishing(),
      onHold: (holding) => this.gameplay.fishing.setHolding(holding),
    });
    this.campfireActions = new CampfireActions({
      save: ctx.save,
      events: ctx.events,
      hud: this.hud,
      cooking: gameplay.cooking,
      buff: gameplay.buff,
      economy: gameplay.economy,
      market: gameplay.marketOrders,
    });
    this.capture = new CaptureActions(
      ctx.engine,
      world,
      gameplay,
      this.photo,
      this.hud,
      ctx.save,
    );
    this.farmController = new FarmModeController({
      ctx,
      world,
      gameplay,
      cameraRig,
      hud: this.hud,
      farmHud: this.farmHud,
      shop: this.shop,
      dailySummary: this.dailySummary,
      isBlocked: () =>
        this.title.isOpen ||
        this.photo.isOpen ||
        this.journal.isOpen ||
        this.worldMap.isOpen ||
        this.homesteadActions.isOpen ||
        this.dungeonActions.isOpen ||
        this.dialogue.isOpen,
      onOpenJournal: () => this.journal.openTab('farm'),
      onOpenHomestead: () => this.homesteadActions.open('overview'),
      onToggleMusic: () => this.toggleMusic(!ctx.music.enabled),
      onToggleMute: () => this.toggleMute(),
      onToggleDebug: () => this.debug.toggle(),
    });
    this.onboarding = new OnboardingHints(ctx.save);
    this.release = new ReleaseController({ ctx, world, gameplay, cameraRig, hud: this.hud });

    ctx.events.on('campfire:toggle', ({ active }) => {
      this.campfireUI.setOpen(active);
      if (!active) this.setCampfireTimeLapse(false);
    });
    this.hud.onAutopilotRouteRequest(() => this.gameplay.cycleAutopilotRoute());

    world.sky.onTimeChanged((time) => {
      ctx.events.emit('time-changed', { time });
      if (!this.title.isOpen) this.hud.showHint(`时段 · ${TIME_LABEL[time]}`, 2.0);
    });
    ctx.events.on('weather-changed', ({ weather }) => {
      if (weather === 'AURORA' && world.sky.timeOfDay !== 'NIGHT') world.sky.setTime('NIGHT');
      if (!this.title.isOpen) this.hud.showHint(`天气 · ${WEATHER_LABEL[weather]}`, 2.4);
    });

    ctx.events.on('farm:shop-open', ({ open }) => {
      if (!open && this.farmController.isOpen) this.farmController.refresh();
    });

    this.applyQuality(ctx.save.data.quality, false);
    this.farmController.refreshStatus();
  }

  /** Stage 6: draw the watercolour chart while the loading plate is visible. */
  async prebuild(): Promise<void> {
    await this.worldMap.prebuild();
  }
  get isWorldFrozen(): boolean {
    return this.photo.isOpen || this.journal.isOpen || this.worldMap.isOpen || this.shop.isOpen ||
      this.dailySummary.isOpen || this.campfireActions.isOpen || this.homesteadActions.isOpen || this.dungeonActions.isOpen;
  }

  /** Menus freeze the world; dialogue / campfire / farm / fishing only lock driving. */
  get isDrivingLocked(): boolean {
    return this.isWorldFrozen || this.dialogue.isOpen || this.gameplay.isCamping || this.farmController?.isOpen ||
      this.gameplay.isFishing || (this.release?.isFinaleActive ?? false);
  }

  get isFinaleActive(): boolean {
    return this.release?.isFinaleActive ?? false;
  }

  get isWorldPaused(): boolean {
    return this.isWorldFrozen;
  }

  get isPhotoMode(): boolean {
    return this.photo.isOpen;
  }

  get isDungeonRendered(): boolean { return !this.title.isOpen && this.dungeonActions.isExploring; }

  applyQuality(quality: QualityLevel, announce = true): void {
    const preset = QUALITY_PRESETS[quality];
    this.ctx.engine.setPixelRatioCap(preset.pixelRatio);
    this.ctx.engine.setBloomEnabled(preset.bloom);
    this.ctx.engine.setBloom(DEBUG_TUNING.bloomStrength);
    this.ctx.engine.setQuality(quality);
    this.world.grass.setCount(preset.grass);
    this.world.flowers.setCount(preset.flowers);
    this.world.applyShadowQuality(quality);
    this.ctx.save.setQuality(quality);
    this.ctx.events.emit('quality-changed', { level: quality });
    if (announce) this.hud.showHint(`画质 · ${preset.name} · ${preset.description}`, 2.8);
  }

  /** v0.6: 0 % hides the paper completely, 18 % is the storybook maximum. */
  applyPaperGrain(value: number): void {
    const safe = Number.isFinite(value) ? value : 0.06;
    const strength = Math.min(0.18, Math.max(0, safe));
    this.paperOverlay?.style.setProperty('opacity', strength.toFixed(3));
    this.paperOverlay?.classList.toggle('off', strength <= 0.001);
  }

  private toggleMusic(enabled: boolean): void {
    this.ctx.music.setEnabled(enabled);
    this.ctx.save.setMusicEnabled(enabled);
    this.ctx.events.emit('music-changed', { enabled });
    if (!this.title.isOpen) {
      this.hud.showHint(enabled ? '生成式配乐 · 风又唱起来了' : '生成式配乐已关闭 · 只留下海浪与风', 2.6);
    }
  }

  setPhotoMode(active: boolean): void {
    if (this.photo.isOpen === active) return;
    if (active && (this.dialogue.isOpen || this.journal.isOpen || this.worldMap.isOpen || this.dungeonActions.isOpen)) return;
    if (active) {
      if (this.gameplay.isCamping) this.gameplay.closeCampfire('篝火收好 · 先把这一刻拍下来');
      this.gameplay.stopAutopilot(false);
    }
    this.photo.setActive(active);
    this.cameraRig.setPhoto(active);
    this.ctx.events.emit('photo-mode', { active });
    if (!active) this.applyPhotoFilter(this.photo.currentFilter);
    if (active) this.hud.showHint('拍照模式 · 拖拽环绕 · 滚轮焦距 · 选择胶片色调', 3.0);
  }

  private applyPhotoFilter(filter: PhotoFilterDef): void {
    const style = this.ctx.engine.canvasElement.style;
    style.filter = filter.css === 'none' ? '' : filter.css;
    if (!this.photo.isOpen) style.filter = '';
  }

  private toggleCampfireTimeLapse(): void {
    if (!this.gameplay.isCamping) return;
    this.setCampfireTimeLapse(!this.campfireTimeLapse);
  }

  private setCampfireTimeLapse(active: boolean): void {
    if (this.campfireTimeLapse === active) {
      this.world.timeFlowScale = active && this.gameplay.isCamping ? 12 : 1;
      this.campfireUI.setTimeLapse(active);
      return;
    }
    this.campfireTimeLapse = active;
    this.world.timeFlowScale = active && this.gameplay.isCamping ? 12 : 1;
    this.campfireUI.setTimeLapse(active);
    this.ctx.events.emit('campfire:timelapse', { active });
    if (active) {
      this.hud.showHint('延时观赏 · 12× 时间流速 · 静静看太阳沉海与极光流转', 4.2);
    } else if (this.gameplay.isCamping) {
      this.hud.showHint('回到真实时间流速 · 篝火与海浪继续慢慢呼吸', 3.2);
    }
  }

  // ---- v0.7 farm mode / v0.8 homestead decor ----------------------------

  private handleFishingPrimary(): void {
    const fishing = this.gameplay.fishing;
    const wasResult = fishing.isOverlay;
    fishing.primary();
    if (wasResult) this.gameplay.finishFishing();
  }

  enterFarmMode(force = false): boolean {
    return this.farmController.enter(force);
  }

  exitFarmMode(): void {
    this.farmController.exit();
  }

  openFarmShipping(): void {
    this.farmController.openShipping();
  }

  requestFarmSleep(): void {
    this.farmController.requestSleep();
  }

  openShop(): void {
    this.farmController.openShop();
  }

  openWorkshopCooking(): void {
    this.campfireActions.openWorkshopMenu();
  }

  openDungeonEntry(): void { this.dungeonActions.openEntry(); }

  refreshFarmHudDebug(): void {
    this.farmController.refresh();
  }

  beginJourney(): void {
    this.hud.setTitleMode(false);
    this.onboarding.beginJourney();
    this.release.beginJourney();
    this.dungeonActions.beginJourney();
  }

  private toggleMap(): void {
    if (this.title.isOpen || this.photo.isOpen || this.journal.isOpen || this.dialogue.isOpen || this.dungeonActions.isOpen) return;
    this.worldMap.toggle();
    this.ctx.events.emit('worldmap:toggle', { open: this.worldMap.isOpen });
    this.hud.setMapOpen(this.worldMap.isOpen);
  }

  handleActions(): void {
    if (this.title.isOpen) return;
    const input = this.ctx.input;
    if (this.release.isFinaleActive) {
      if (input.consume('Escape')) this.release.handleEscape();
      return;
    }
    if (this.dungeonActions.isActive) { this.dungeonActions.handleInput(input); return; }
    if (this.homesteadActions.isOpen) {
      if (input.consume('Escape') || input.consume('KeyJ')) this.homesteadActions.close();
      return;
    }

    if (this.campfireActions.isOpen) {
      if (input.consume('Escape') || input.consume('KeyE') || input.consume('KeyF')) {
        this.campfireActions.close();
      }
      return;
    }
    if (this.dailySummary.isOpen) {
      if (input.consume('KeyF') || input.consume('Enter') || input.consume('Space')) {
        this.dailySummary.confirmNow();
      }
      return;
    }
    if (this.shop.isOpen) {
      if (input.consume('Escape') || input.consume('KeyF')) this.shop.close();
      return;
    }
    if (this.dialogue.isOpen) {
      if (input.consume('KeyF') || input.consume('Enter') || input.consume('Space')) {
        this.dialogue.advance();
      }
      return;
    }
    if (this.journal.isOpen) {
      if (input.consume('KeyG') || input.consume('Escape')) this.journal.close();
      return;
    }
    if (this.worldMap.isOpen) {
      if (input.consume('Tab') || input.consume('Escape')) this.toggleMap();
      return;
    }
    if (this.photo.isOpen) {
      if (input.consume('KeyP')) this.setPhotoMode(false);
      if (input.consume('KeyH')) this.hud.toggleHidden();
      if (input.consume('KeyM')) this.toggleMute();
      if (input.consume('KeyT')) this.world.sky.nextTime();
      if (input.consume('KeyY')) this.world.weatherSystem.next();
      if (input.consume('KeyN')) this.toggleMusic(!this.ctx.music.enabled);
      if (input.consume('Backquote')) this.debug.toggle();
      return;
    }

    if (this.gameplay.isFishing) {
      const fishing = this.gameplay.fishing;
      if (input.consume('Escape')) {
        this.gameplay.finishFishing();
        return;
      }
      if (fishing.phase === 'bite') {
        if (input.consume('Space') || input.consume('KeyF') || input.consume('Enter')) {
          fishing.primary();
        }
        return;
      }
      if (fishing.phase === 'reeling') {
        fishing.setHolding(input.isDown('Space') || input.isDown('KeyF'));
        if (input.consume('Space') || input.consume('KeyF')) fishing.primary();
        return;
      }
      if (fishing.phase === 'result') {
        if (input.consume('Space') || input.consume('KeyF') || input.consume('Enter')) {
          this.gameplay.finishFishing();
        }
        return;
      }
      return;
    }

    if (this.gameplay.isCamping) {
      if (input.consume('KeyB')) {
        this.gameplay.closeCampfire();
        return;
      }
      if (
        input.isDown('KeyW') ||
        input.isDown('KeyA') ||
        input.isDown('KeyS') ||
        input.isDown('KeyD') ||
        input.isDown('ArrowUp') ||
        input.isDown('ArrowDown') ||
        input.isDown('ArrowLeft') ||
        input.isDown('ArrowRight')
      ) {
        this.gameplay.closeCampfire('营地收起 · 海鸥号重新启程');
        return;
      }
      if (input.consume('KeyT')) this.world.sky.nextTime();
      if (input.consume('KeyY')) this.world.weatherSystem.next();
      if (input.consume('KeyN')) this.toggleMusic(!this.ctx.music.enabled);
      if (input.consume('KeyP')) this.setPhotoMode(true);
      if (input.consume('KeyE')) this.campfireActions.openCampfireMenu();
      if (input.consume('KeyH')) this.hud.toggleHidden();
      if (input.consume('KeyJ')) { this.homesteadActions.open('overview'); return; }
      if (input.consume('KeyM')) this.toggleMute();
      if (input.consume('Backquote')) this.debug.toggle();
      return;
    }

    if (this.farmController.isOpen) {
      this.farmController.handleInput(input);
      return;
    }

    if (input.consume('KeyE')) {
      if (!this.gameplay.tryOpenCookingAtWorkshop()) this.gameplay.handleHorn();
    }
    if (input.consume('KeyF')) this.gameplay.tryInteract();
    if (input.consume('KeyG')) this.journal.toggle();
    if (input.consume('KeyJ')) this.homesteadActions.open();
    if (input.consume('KeyK')) this.dungeonActions.openJournal();
    if (input.consume('KeyT')) this.world.sky.nextTime();
    if (input.consume('KeyY')) this.world.weatherSystem.next();
    if (input.consume('KeyN')) this.toggleMusic(!this.ctx.music.enabled);
    if (input.consume('KeyC')) {
      const name = this.cameraRig.cycleMode();
      this.hud.showHint(`视角 · ${name}`, 1.8);
    }
    if (input.consume('KeyP')) this.setPhotoMode(true);
    if (input.consume('Tab')) this.toggleMap();
    if (input.consume('KeyB')) this.gameplay.toggleCampfire();
    if (input.consume('KeyU')) this.gameplay.toggleAutopilot();
    if (input.consume('KeyH')) this.hud.toggleHidden();
    if (input.consume('KeyM')) this.toggleMute();
    if (input.consume('KeyR')) {
      this.gameplay.stopAutopilot(false);
      if (this.gameplay.isCamping) this.gameplay.closeCampfire();
      this.gameplay.physics.resetToNearest();
      this.cameraRig.snap(this.gameplay.physics.state);
    }
    if (input.consume('Backquote')) this.debug.toggle();
  }

  private toggleMute(): void {
    const muted = this.ctx.audio.toggleMute();
    this.hud.showHint(muted ? '已静音 · 海风暂时停在画面里' : '声音回来了', 2.0);
    this.ctx.events.emit('mute-changed', { muted });
  }

  update(dt: number): void {
    if (this.firstFrame) {
      this.firstFrame = false;
      const loading = document.getElementById('loading-screen');
      if (loading) {
        loading.classList.add('hide');
        window.setTimeout(() => loading.remove(), 1100);
      }
    }
    const state = this.gameplay.physics.state;
    if (!this.title.isOpen) this.release.update(dt, state);
    this.hud.update(dt, state);
    if (
      !this.title.isOpen &&
      !this.isWorldFrozen &&
      !this.dialogue.isOpen
    ) {
      this.onboarding.update(
        dt,
        state,
        this.world.tram.distanceTo(state.position.x, state.position.z),
        this.gameplay.isCamping,
      );
    }
    if (!this.title.isOpen) {
      const npcName = this.gameplay.nearestNpcName();
      this.touch.update(state, npcName !== '', npcName);
    }
    this.dialogue.update(dt);
    this.farmHud.update(dt);
    this.fishingUI.update(this.gameplay.fishing);
    const fishingPrompt =
      !this.title.isOpen &&
      !this.isWorldFrozen &&
      !this.dialogue.isOpen &&
      !this.farmController.isOpen &&
      !this.gameplay.isFishing
        ? this.gameplay.fishingPrompt
        : null;
    this.fishingUI.setPrompt(fishingPrompt);
    this.farmController.update();
    this.dungeonActions.update(dt, this.ctx.input, this.title.isOpen, this.isWorldFrozen, this.world.dungeonEntrance.isNearEntrance(state.position.x, state.position.z, state.position.y, state.speed, state.mode));
    if (this.photo.isOpen) this.photo.setFov(this.cameraRig.currentFov);
    this.debug.update(dt);
    this.beaconTimer -= dt;
    if (this.beaconTimer <= 0) {
      this.beaconTimer = 0.4;
      const target = this.world.beacons.nearestUncollected(state.position.x, state.position.z);
      if (target) this.hud.setBeaconTarget(target.x, target.z, target.name, target.distance);
      else this.hud.setBeaconTarget(0, 0, '', 0);
    }
    if (this.worldMap.isOpen) {
      this.worldMap.setLive({
        x: state.position.x,
        z: state.position.z,
        heading: state.heading,
        tram: this.world.tram.getShadowPoses(),
        weather: WEATHER_DEFS[this.world.weatherSystem.weather].name,
        time: TIME_LABEL[this.world.sky.timeOfDay],
        region: REGION_LABEL[state.currentRegion],
        poetic: REGION_POETIC[state.currentRegion],
      });
      this.worldMap.update(dt);
    }
  }
}
