import * as THREE from 'three';
import { DEBUG_TUNING } from '../config/worldConfig';
import { WEATHER_DEFS } from '../config/v03Config';
import { QUALITY_PRESETS } from '../config/v03Config';
import type { QualityLevel, TimeOfDay, WeatherType } from '../core/types';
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
import { TitleScreen } from '../ui/TitleScreen';
import { TouchControlsUI } from '../ui/TouchControlsUI';
import { WorldMapUI } from '../ui/WorldMapUI';
import { CampfireUI } from '../ui/CampfireUI';
import { OnboardingHints } from '../ui/OnboardingHints';
import { FarmHudUI, type FarmHudViewState } from '../ui/FarmHudUI';
import { ShopUI } from '../ui/ShopUI';
import { DailySummaryUI } from '../ui/DailySummaryUI';
import { FARM_LAYOUT } from '../config/v07FarmConfig';
import type { FarmTool } from '../gameplay/FarmSystem';
import { exportPostcard } from '../utils/PostcardExporter';
import { TextureLibrary, assetUrl } from '../utils/TextureLibrary';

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
  readonly title: TitleScreen;
  readonly touch: TouchControlsUI;
  readonly photo: PhotoModeUI;
  readonly debug: DebugPanel;
  readonly worldMap: WorldMapUI;
  readonly campfireUI: CampfireUI;
  readonly onboarding: OnboardingHints;
  readonly farmHud: FarmHudUI;
  readonly shop: ShopUI;
  readonly dailySummary: DailySummaryUI;

  private ctx: AppContext;
  private world: WorldCoordinator;
  private gameplay: GameplayCoordinator;
  private cameraRig: CameraRig;
  private beaconTimer = 0;
  private firstFrame = true;
  private campfireTimeLapse = false;
  private settings: JournalSettingsAdapter;
  private paperOverlay: HTMLElement | null;
  private farmMode = false;
  private selectedPlot = 0;
  private farmHighlight!: THREE.Mesh;
  private farmGroundY = 0;
  private farmHighlightPulse = 0;
  private farmRaycaster = new THREE.Raycaster();
  private farmPointer = new THREE.Vector2();
  private farmPlane = new THREE.Plane();
  private farmPlaneHit = new THREE.Vector3();
  private lastFarmRevision = -1;
  private lastFarmCoins = -1;
  private lastFarmDay = -1;
  private pointerBound = false;
  private forecastKnownFromSleep = false;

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

    this.settings = {
      getQuality: () => ctx.save.data.quality,
      setQuality: (quality: QualityLevel) => this.applyQuality(quality),
      getMusicEnabled: () => ctx.music.enabled,
      setMusicEnabled: (enabled: boolean) => this.toggleMusic(enabled),
      getMusicVolume: () => ctx.music.currentVolume,
      setMusicVolume: (volume: number) => {
        ctx.music.setVolume(volume);
        ctx.save.setMusicVolume(volume);
      },
      getSfxVolume: () => ctx.audio.currentSfxVolume,
      setSfxVolume: (volume: number) => {
        ctx.audio.setSfxVolume(volume);
        ctx.save.setSfxVolume(volume);
      },
      isMuted: () => ctx.audio.isMuted,
      setMuted: (muted: boolean) => {
        ctx.audio.setMuted(muted);
        ctx.events.emit('mute-changed', { muted });
      },
      getWeather: () => world.weatherSystem.weather,
      setWeather: (weather: WeatherType) => world.weatherSystem.setWeather(weather),
      getTime: () => world.sky.timeOfDay,
      setTime: (time: TimeOfDay) => world.sky.setTime(time),
      getWeatherAuto: () => world.weatherSystem.autoCycle,
      setWeatherAuto: (enabled: boolean) => {
        world.weatherSystem.autoCycle = enabled;
        ctx.save.setWeatherAuto(enabled);
      },
      getPaperGrain: () => ctx.save.data.paperGrain,
      setPaperGrain: (value: number) => {
        ctx.save.setPaperGrain(value);
        this.applyPaperGrain(value);
      },
      onReplayCelebration: () => this.gameplay.startHundredPercentCelebration(),
    };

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
    );
    this.hud = new HudOverlay(ctx.events);
    this.hud.setBeaconProgress(world.beacons.progress, world.beacons.total);
    this.hud.setTitleMode(true);
    this.hud.onMapRequest(() => this.toggleMap());
    this.touch = new TouchControlsUI(ctx.input);
    this.photo = new PhotoModeUI();
    this.photo.onScreenshot(() => this.takeScreenshot());
    this.photo.onPostcard(() => this.exportPostcard());
    this.photo.onExit(() => this.setPhotoMode(false));
    this.photo.onFilterChange((filter) => this.applyPhotoFilter(filter));
    this.debug = new DebugPanel(ctx.engine, world.sky, {
      setTime: (time) => world.sky.setTime(time),
      togglePhoto: () => this.setPhotoMode(!this.photo.isOpen),
    });
    this.worldMap = new WorldMapUI(world.terrain, ctx.save, (id) => {
      this.gameplay.teleportToLandmark(id);
    });
    this.title = new TitleScreen(ctx.save, callbacks.onStartJourney, callbacks.onRestartJourney);
    gameplay.bindUI(this);
    this.campfireUI = new CampfireUI({
      onToggleTimeLapse: () => this.toggleCampfireTimeLapse(),
      onCycleWeather: () => world.weatherSystem.next(),
      onSleepToMorning: () => {
        if (this.gameplay.isCamping) this.gameplay.closeCampfire('守火待旦 · 农庄的灯还亮着');
        this.requestFarmSleep();
      },
      onClose: () => gameplay.closeCampfire(),
    });
    this.farmHud = new FarmHudUI({
      onSelectTool: (tool) => this.selectFarmTool(tool),
      onSelectSeed: (cropId) => {
        this.gameplay.farm.setSelectedSeed(cropId);
        this.refreshFarmHud();
        this.farmHud.showHint(`种子袋 · 已选中「${gameplay.farm.seedEntries().find((s) => s.cropId === cropId)?.name ?? cropId}」`, 2.2);
      },
      onOpenShop: () => this.openShop(),
      onOpenShipping: () => this.refreshFarmHud(),
      onCloseShipping: () => undefined,
      onShip: (itemId) => {
        const result = gameplay.economy.shipItem(itemId);
        this.world.farmBuilder.triggerShippingBin();
        this.farmHud.showHint(result.message, 3.2);
        this.refreshFarmHud();
      },
      onShipAll: () => {
        const moved = gameplay.economy.shipAll();
        this.world.farmBuilder.triggerShippingBin();
        this.farmHud.showHint(
          moved > 0 ? `全部 ${moved} 份农产都放进了出货木箱` : '背包里还没有可以出货的农产',
          3.4,
        );
        this.refreshFarmHud();
      },
      onCraft: (cropId) => {
        const result = gameplay.economy.queueArtisan(cropId);
        this.farmHud.showHint(result.message, 4);
        this.refreshFarmHud();
      },
      onSleep: () => this.requestFarmSleep(),
      onExit: () => this.exitFarmMode(),
      onOpenJournal: () => {
        this.journal.openTab('farm');
      },
    });
    this.shop = new ShopUI(gameplay.economy, {
      onClose: () => {
        this.ctx.events.emit('farm:shop-open', { open: false });
        this.refreshFarmHud();
      },
      onToast: (message) => {
        if (this.farmMode) this.farmHud.showHint(message, 3.6);
        else this.hud.showHint(message, 3.6);
        this.refreshFarmHud();
      },
    });
    this.dailySummary = new DailySummaryUI({
      onConfirm: () => this.confirmFarmMorning(),
    });
    this.createFarmHighlight();
    this.bindFarmPointer();
    this.onboarding = new OnboardingHints(ctx.save);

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

    const refreshFarm = (): void => {
      if (this.farmMode) this.refreshFarmHud();
      this.refreshHudFarmPill();
    };
    ctx.events.on('farm:plot', refreshFarm);
    ctx.events.on('farm:coins', refreshFarm);
    ctx.events.on('farm:day', refreshFarm);
    ctx.events.on('farm:shop-purchased', refreshFarm);
    ctx.events.on('farm:order-accepted', refreshFarm);
    ctx.events.on('farm:order-completed', refreshFarm);
    ctx.events.on('farm:hearts', refreshFarm);
    ctx.events.on('farm:shop-open', ({ open }) => {
      if (!open && this.farmMode) this.refreshFarmHud();
    });

    this.applyQuality(ctx.save.data.quality, false);
    this.refreshHudFarmPill();
  }

  /** Stage 6: draw the watercolour chart while the loading plate is visible. */
  async prebuild(): Promise<void> {
    await this.worldMap.prebuild();
  }

  get isWorldFrozen(): boolean {
    return (
      this.photo.isOpen ||
      this.journal.isOpen ||
      this.worldMap.isOpen ||
      this.shop.isOpen ||
      this.dailySummary.isOpen
    );
  }

  /** Menus freeze the world; dialogue / campfire / farm mode only lock driving. */
  get isDrivingLocked(): boolean {
    return this.isWorldFrozen || this.dialogue.isOpen || this.gameplay.isCamping || this.farmMode;
  }

  get isWorldPaused(): boolean {
    return this.isWorldFrozen;
  }

  get isPhotoMode(): boolean {
    return this.photo.isOpen;
  }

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
    const safe = Number.isFinite(value) ? value : 0.09;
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
    if (active && (this.dialogue.isOpen || this.journal.isOpen || this.worldMap.isOpen)) return;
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

  // ---- v0.7 farm mode ---------------------------------------------------

  private createFarmHighlight(): void {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(255, 214, 128, 0.98)';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.roundRect(12, 12, 232, 232, 20);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(120, 72, 42, 0.92)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.roundRect(30, 30, 196, 196, 12);
    ctx.stroke();
    ctx.fillStyle = '#ffd66b';
    for (const [x, y] of [
      [12, 12],
      [244, 12],
      [12, 244],
      [244, 244],
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(2.7, 2.7);
    geo.rotateX(-Math.PI / 2);
    this.farmHighlight = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.farmHighlight.name = 'FarmPlotHighlight';
    this.farmHighlight.visible = false;
    this.farmHighlight.renderOrder = 6;
    this.ctx.engine.scene.add(this.farmHighlight);
    this.farmGroundY = this.world.terrain.getHeight(FARM_LAYOUT.centerX, FARM_LAYOUT.centerZ);
    this.farmPlane.setFromNormalAndCoplanarPoint(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(FARM_LAYOUT.centerX, this.farmGroundY, FARM_LAYOUT.centerZ),
    );
  }

  private bindFarmPointer(): void {
    if (this.pointerBound) return;
    this.pointerBound = true;
    const canvas = this.ctx.engine.canvasElement;
    canvas.addEventListener('pointermove', (event) => {
      if (!this.farmMode || this.isWorldFrozen || this.dailySummary.isOpen) return;
      const plot = this.pickPlotFromPointer(event.clientX, event.clientY);
      if (plot >= 0 && plot !== this.selectedPlot) {
        this.selectedPlot = plot;
        this.updateFarmHighlight();
      }
    });
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.farmMode || this.isWorldFrozen || this.dailySummary.isOpen) return;
      const plot = this.pickPlotFromPointer(event.clientX, event.clientY);
      if (plot < 0) return;
      this.selectedPlot = plot;
      this.updateFarmHighlight();
      this.applyFarmPlotAction(plot);
    });
  }

  private pickPlotFromPointer(clientX: number, clientY: number): number {
    const canvas = this.ctx.engine.canvasElement;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return -1;
    this.farmPointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.farmRaycaster.setFromCamera(this.farmPointer, this.ctx.engine.camera);
    const hit = this.farmRaycaster.ray.intersectPlane(this.farmPlane, this.farmPlaneHit);
    if (!hit) return -1;
    return this.gameplay.farm.nearestPlot(hit.x, hit.z, 2.3);
  }

  private updateFarmHighlight(): void {
    const index = this.selectedPlot;
    const plot = this.gameplay.farm.plot(index);
    if (!plot) {
      this.farmHighlight.visible = false;
      return;
    }
    const center = this.gameplay.farm.plotWorld(index);
    const y = this.world.terrain.getHeight(center.x, center.z) + 0.1;
    this.farmHighlight.position.set(center.x, y, center.z);
    this.farmHighlight.visible = this.farmMode;
    this.farmHighlightPulse = 0;
  }

  private pickInitialPlot(): number {
    const farm = this.gameplay.farm;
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

  enterFarmMode(force = false): boolean {
    if (this.farmMode) return true;
    if (
      this.title.isOpen ||
      this.photo.isOpen ||
      this.journal.isOpen ||
      this.worldMap.isOpen ||
      this.dialogue.isOpen ||
      this.shop.isOpen ||
      this.dailySummary.isOpen
    ) {
      return false;
    }
    const check = this.gameplay.farm.canEnterFarm(this.gameplay.physics.state);
    if (!force && !check.ok) {
      this.hud.showHint(check.reason, 3.4);
      return false;
    }
    if (this.gameplay.isCamping) this.gameplay.closeCampfire('篝火收起 · 去照料晴风农庄');
    this.gameplay.stopAutopilot(false);
    this.farmMode = true;
    this.gameplay.physics.setDialogueBrake(true);
    this.cameraRig.enterFarmMode(this.world.farmBuilder.focus);
    this.hud.root.classList.add('farm');
    this.farmHud.setOpen(true);
    this.farmHud.closeShipping();
    this.selectedPlot = this.pickInitialPlot();
    this.farmHighlight.visible = true;
    this.updateFarmHighlight();
    this.refreshFarmHud();
    this.ctx.events.emit('farm:mode', { active: true });
    this.farmHud.showHint(
      '✨ 智能照料模式 · 点击田块或按 Space 自动翻土 / 播种 / 浇水 / 收获',
      5,
    );
    return true;
  }

  exitFarmMode(): void {
    if (!this.farmMode) return;
    this.farmMode = false;
    this.gameplay.physics.setDialogueBrake(false);
    this.cameraRig.exitFarmMode();
    this.farmHud.setOpen(false);
    this.farmHighlight.visible = false;
    this.hud.root.classList.remove('farm');
    this.ctx.events.emit('farm:mode', { active: false });
    this.hud.showHint('回到驾驶视角 · 海鸥号重新启程', 3);
  }

  openFarmShipping(): void {
    if (this.dailySummary.isOpen) return;
    if (!this.farmMode && !this.enterFarmMode(true)) return;
    this.farmHud.openShipping();
    this.refreshFarmHud();
  }

  private selectFarmTool(tool: FarmTool): void {
    this.gameplay.farm.setSelectedTool(tool);
    this.refreshFarmHud();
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
    this.farmHud.showHint(text, 3.2);
  }

  private applyFarmPlotAction(index: number): void {
    const farm = this.gameplay.farm;
    const result = farm.applyTool(index, farm.selectedTool);
    this.farmHud.showHint(result.message, result.ok ? 3 : 2.6);
    this.refreshFarmHud();
  }

  private moveFarmSelection(dx: number, dy: number): void {
    const cols = FARM_LAYOUT.cols;
    const currentCol = this.selectedPlot % cols;
    const currentRow = Math.floor(this.selectedPlot / cols);
    const nextCol = Math.max(0, Math.min(cols - 1, currentCol + dx));
    const nextRow = Math.max(0, Math.min(FARM_LAYOUT.rows - 1, currentRow + dy));
    const next = nextRow * cols + nextCol;
    if (next === this.selectedPlot) return;
    this.selectedPlot = next;
    this.updateFarmHighlight();
  }

  requestFarmSleep(): void {
    if (this.dailySummary.isOpen) return;
    if (this.shop.isOpen) this.shop.close();
    this.gameplay.stopAutopilot(false);
    if (this.farmMode) {
      this.farmHud.setOpen(false);
      this.farmHighlight.visible = false;
    }
    this.ctx.events.emit('farm:chime', { kind: 'moon' });
    const summary = this.gameplay.sleepToMorning();
    this.forecastKnownFromSleep = true;
    this.dailySummary.open(summary);
    this.refreshHudFarmPill();
  }

  private confirmFarmMorning(): void {
    this.gameplay.confirmMorning();
    if (this.farmMode) this.exitFarmMode();
    this.refreshHudFarmPill();
    this.refreshFarmHud();
  }

  openShop(): void {
    if (this.dailySummary.isOpen) return;
    if (!this.shop.isOpen) {
      this.farmHud.closeShipping();
      this.shop.open();
      this.ctx.events.emit('farm:shop-open', { open: true });
    }
  }

  private refreshFarmHud(): void {
    const farm = this.gameplay.farm;
    const economy = this.gameplay.economy;    const view: FarmHudViewState = {
      day: farm.day,
      coins: farm.coins,
      forecast: farm.tomorrowWeather,
      forecastKnown: economy.knowsForecast || this.forecastKnownFromSleep,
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
    };
    this.farmHud.setView(view);
    this.refreshHudFarmPill();
    this.lastFarmRevision = farm.revision;
    this.lastFarmCoins = farm.coins;
    this.lastFarmDay = farm.day;
  }

  private refreshHudFarmPill(): void {
    const farm = this.gameplay.farm;
    const economy = this.gameplay.economy;
    const forecast =
      economy.knowsForecast || this.forecastKnownFromSleep
        ? WEATHER_LABEL[farm.tomorrowWeather]
        : '';
    this.hud.setFarmStatus(farm.day, farm.coins, forecast);
  }

  refreshFarmHudDebug(): void {
    this.refreshFarmHud();
  }

  beginJourney(): void {
    this.hud.setTitleMode(false);
    this.onboarding.beginJourney();
  }

  private toggleMap(): void {
    if (this.title.isOpen || this.photo.isOpen || this.journal.isOpen || this.dialogue.isOpen) return;
    this.worldMap.toggle();
    this.ctx.events.emit('worldmap:toggle', { open: this.worldMap.isOpen });
    this.hud.setMapOpen(this.worldMap.isOpen);
  }

  private takeScreenshot(): void {
    this.ctx.engine.render();
    const s = this.gameplay.physics.state;
    const pos = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
    this.gameplay.postcards.capture(this.ctx.engine.camera, pos);
    try {
      const dataUrl = this.ctx.engine.canvasElement.toDataURL('image/png');
      this.download(dataUrl, 'windisle-drift');
      this.hud.showHint('画面已定格 · 风会记得这一刻', 2.4);
    } catch (error) {
      console.warn('[Windisle Drift] screenshot failed', error);
      this.hud.showHint('这一刻没能留下，请再试一次', 2.4);
    }
  }

  private exportPostcard(): void {
    try {
      this.ctx.engine.render();
      const s = this.gameplay.physics.state;
      const dataUrl = exportPostcard({
        source: this.ctx.engine.canvasElement,
        filter: this.photo.currentFilter,
        region: REGION_LABEL[s.currentRegion],
        regionPoetic: REGION_POETIC[s.currentRegion],
        weather: WEATHER_DEFS[this.world.weatherSystem.weather].name,
        time: TIME_LABEL[this.world.sky.timeOfDay],
        paperGrain: this.ctx.save.data.paperGrain,
        paperImage: TextureLibrary.paperImage,
      });
      if (!dataUrl) {
        this.hud.showHint('明信片暂时没有印出来，请再试一次', 2.4);
        return;
      }
      this.download(dataUrl, 'windisle-postcard');
      this.hud.showHint('纪念明信片已导出 · 带着朱红邮戳寄给夏天', 3.2);
    } catch (error) {
      console.warn('[Windisle Drift] postcard export failed', error);
      this.hud.showHint('明信片暂时没有印出来，请再试一次', 2.4);
    }
  }

  private download(dataUrl: string, prefix: string): void {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${prefix}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  handleActions(): void {
    if (this.title.isOpen) return;
    const input = this.ctx.input;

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
      if (input.consume('KeyH')) this.hud.toggleHidden();
      if (input.consume('KeyM')) this.toggleMute();
      if (input.consume('Backquote')) this.debug.toggle();
      return;
    }

    if (this.farmMode) {
      if (input.consume('Escape')) {
        this.exitFarmMode();
        return;
      }
      if (input.consume('KeyG')) {
        this.journal.openTab('farm');
        return;
      }
      if (input.consume('Digit0')) this.selectFarmTool('smart');
      if (input.consume('Digit1')) this.selectFarmTool('hoe');
      if (input.consume('Digit2')) this.selectFarmTool('seed');
      if (input.consume('Digit3')) this.selectFarmTool('can');
      if (input.consume('Digit4')) this.selectFarmTool('basket');
      if (input.consume('KeyW') || input.consume('ArrowUp')) this.moveFarmSelection(0, -1);
      if (input.consume('KeyS') || input.consume('ArrowDown')) this.moveFarmSelection(0, 1);
      if (input.consume('KeyA') || input.consume('ArrowLeft')) this.moveFarmSelection(-1, 0);
      if (input.consume('KeyD') || input.consume('ArrowRight')) this.moveFarmSelection(1, 0);
      if (input.consume('Space') || input.consume('KeyF')) this.applyFarmPlotAction(this.selectedPlot);
      if (input.consume('KeyT')) this.world.sky.nextTime();
      if (input.consume('KeyY')) this.world.weatherSystem.next();
      if (input.consume('KeyN')) this.toggleMusic(!this.ctx.music.enabled);
      if (input.consume('KeyM')) this.toggleMute();
      if (input.consume('Backquote')) this.debug.toggle();
      return;
    }

    if (input.consume('KeyE')) this.gameplay.handleHorn();
    if (input.consume('KeyF')) this.gameplay.tryInteract();
    if (input.consume('KeyG')) this.journal.toggle();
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
    if (this.farmMode) {
      const farm = this.gameplay.farm;
      if (
        farm.revision !== this.lastFarmRevision ||
        farm.coins !== this.lastFarmCoins ||
        farm.day !== this.lastFarmDay
      ) {
        this.refreshFarmHud();
      }
      this.farmHighlightPulse += dt;
      const pulse = 1 + Math.sin(this.farmHighlightPulse * 2.6) * 0.018;
      this.farmHighlight.scale.set(pulse, 1, pulse);
      (this.farmHighlight.material as THREE.MeshBasicMaterial).opacity =
        0.82 + Math.sin(this.farmHighlightPulse * 2.6) * 0.12;
    }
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
