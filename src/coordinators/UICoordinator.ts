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

  private ctx: AppContext;
  private world: WorldCoordinator;
  private gameplay: GameplayCoordinator;
  private cameraRig: CameraRig;
  private beaconTimer = 0;
  private firstFrame = true;
  private campfireTimeLapse = false;
  private settings: JournalSettingsAdapter;
  private paperOverlay: HTMLElement | null;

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
      onClose: () => gameplay.closeCampfire(),
    });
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

    this.applyQuality(ctx.save.data.quality, false);
  }

  /** Stage 6: draw the watercolour chart while the loading plate is visible. */
  async prebuild(): Promise<void> {
    await this.worldMap.prebuild();
  }

  get isWorldFrozen(): boolean {
    return this.photo.isOpen || this.journal.isOpen || this.worldMap.isOpen;
  }

  /** Menus freeze the world; dialogue / campfire only lock the driving input. */
  get isDrivingLocked(): boolean {
    return this.isWorldFrozen || this.dialogue.isOpen || this.gameplay.isCamping;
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

    if (this.dialogue.isOpen) {
      if (input.consume('KeyF') || input.consume('Enter') || input.consume('Space')) {
        this.dialogue.advance();
      }
      return;
    }
    if (this.journal.isOpen) {
      if (input.consume('KeyG')) this.journal.close();
      return;
    }
    if (this.worldMap.isOpen) {
      if (input.consume('Tab')) this.toggleMap();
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
