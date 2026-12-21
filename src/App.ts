import * as THREE from 'three';
import type { WeatherType } from './core/types';
import { Engine } from './core/Engine';
import { EventBus } from './core/EventBus';
import { GameLoop } from './core/GameLoop';
import { InputManager } from './core/InputManager';
import { SoundscapeEngine } from './audio/SoundscapeEngine';
import { MusicGenerator } from './audio/MusicGenerator';
import { SaveManager } from './utils/SaveManager';
import { TextureLibrary } from './utils/TextureLibrary';
import { yieldFrame, reportBootProgress } from './utils/async';
import { WorldCoordinator } from './coordinators/WorldCoordinator';
import { GameplayCoordinator } from './coordinators/GameplayCoordinator';
import { UICoordinator } from './coordinators/UICoordinator';
import type { AppContext } from './coordinators/AppContext';
import { DebugApi, installDebugSurface } from './core/DebugApi';
import { bindContextLoss } from './core/contextLoss';
import { TitleCamera } from './ui/TitleCamera';
import { EMPTY_WEATHER_FRAME, type WeatherFrame } from './world/WeatherSystem';
import { EMPTY_INPUT } from './core/types';

/**
 * v0.4 entry point: lifecycle, staged async boot and the three coordinators.
 * All world / gameplay / UI construction lives in src/coordinators/.
 */
export class App {
  private readonly ctx: AppContext;
  private world!: WorldCoordinator;
  private gameplay!: GameplayCoordinator;
  private ui!: UICoordinator;
  private loop!: GameLoop;
  private weatherFrame: WeatherFrame = EMPTY_WEATHER_FRAME;
  private titleMode = true;
  private titleCamera: TitleCamera;
  private time = 0;
  private elapsed = 0;
  private contextLost = false;
  private viewOverride: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;

  // Debug surface installed at runtime; keeps window.__windisle acceptance hooks.
  declare debugSurface: string;
  declare worldInfo: { drawCalls: number; triangles: number; position: string; timeOfDay: string };
  declare v02Debug: Record<string, unknown>;
  declare titleOpen: boolean;
  declare surfaceAtRover: () => string;
  declare teleport: (x: number, z: number) => void;
  declare viewFrom: (x: number, y: number, z: number, tx: number, ty: number, tz: number) => void;
  declare clearViewOverride: () => void;
  declare simulateDrive: (seconds: number, throttle: number, steer: number, boost?: boolean) => void;
  declare simulateToward: (tx: number, tz: number, seconds: number, boost?: boolean) => { distance: number; secondsUsed: number };
  declare teleportSkyIsland: () => void;
  declare setWeatherDebug: (weather: WeatherType) => void;
  declare startGlidingDebug: () => void;

  private constructor(canvas: HTMLCanvasElement) {
    const engine = new Engine(canvas);
    const input = new InputManager(canvas);
    const save = new SaveManager();
    const events = new EventBus();
    const audio = new SoundscapeEngine(events);
    const music = new MusicGenerator(events);
    music.setVolume(save.data.musicVolume);
    music.setEnabled(save.data.musicEnabled);
    audio.setSfxVolume(save.data.sfxVolume);
    this.ctx = { engine, input, save, events, audio, music };
    this.titleCamera = new TitleCamera(engine.camera);
    input.onInteraction(() => this.unlockAudio());
  }

  static async create(canvas: HTMLCanvasElement): Promise<App> {
    const app = new App(canvas);
    await app.init();
    return app;
  }

  private async init(): Promise<void> {
    const bootStart = performance.now();
    const { ctx } = this;
    reportBootProgress(6, '正在铺开风屿的晨雾…');
    this.world = new WorldCoordinator(ctx);
    await yieldFrame();
    reportBootProgress(9, '展开手绘草地、岩壁与冷压纸纹理…');
    try {
      this.world.setArtTextures(await TextureLibrary.load(ctx.engine.renderer));
    } catch (error) {
      // Textures are cosmetic: the world must still boot on the neutral fallbacks.
      console.warn('[Windisle Drift] painted textures unavailable, using fallbacks', error);
    }
    reportBootProgress(12, '勾勒晴风列岛与雪山轮廓…');
    await this.world.buildBase((t) => reportBootProgress(12 + t * 14, '勾勒晴风列岛与雪山轮廓…'));

    this.gameplay = new GameplayCoordinator(ctx, this.world);
    reportBootProgress(32, '唤醒风、潮汐与海鸥号的车轮…');
    await yieldFrame();
    this.world.buildSkyWorld(this.gameplay.physics);
    reportBootProgress(44, '播撒草浪、野花与云朵…');
    await yieldFrame();
    this.world.buildArchitecture(this.gameplay.physics);
    reportBootProgress(60, '建造林间车站、浅海铁轨与天空浮石…');
    await yieldFrame();
    this.world.buildNature(this.gameplay.vfx);
    reportBootProgress(72, '让风铃、蝴蝶与小白羊住进草坡…');
    await yieldFrame();
    this.gameplay.buildWorld();
    reportBootProgress(84, '唤醒五位岛屿居民与海鸥号…');
    await yieldFrame();

    this.ui = new UICoordinator(ctx, this.world, this.gameplay, this.gameplay.cameraRig, {
      onStartJourney: () => this.startJourney(),
      onRestartJourney: () => {
        ctx.save.resetJourney();
        window.location.reload();
      },
    });
    reportBootProgress(91, '把旅行手账与手绘海图摊在膝上…');
    await this.ui.prebuild();
    this.world.prime(this.gameplay.physics.state);
    bindContextLoss(
      ctx.engine.canvasElement,
      () => {
        this.contextLost = true;
        ctx.events.emit('hint', { text: '海雾暂时遮住了视线… 正在等待画面恢复', duration: 6 });
      },
      () => {
        this.contextLost = false;
        ctx.engine.resize();
        ctx.events.emit('hint', { text: '画面恢复了，风继续吹', duration: 3.5 });
      },
    );
    this.setupLoop();
    reportBootProgress(97, '点亮夏日晴空…');
    await ctx.engine.renderer.compileAsync(ctx.engine.scene, ctx.engine.camera);
    reportBootProgress(100, '风起了。');
    const bootMs = performance.now() - bootStart;
    installDebugSurface(
      this,
      new DebugApi({
        ctx,
        engine: ctx.engine,
        terrain: this.world.terrain,
        cameraRig: this.gameplay.cameraRig,
        world: this.world,
        gameplay: this.gameplay,
        ui: this.ui,
        getWeatherFrame: () => ({ ...this.weatherFrame }),
        setViewOverride: (view) => {
          this.viewOverride = view;
        },
      }),
    );
    (window as unknown as { __bootMs: number }).__bootMs = bootMs;
    console.info(
      `[boot] v1.5.0 world ready in ${(bootMs / 1000).toFixed(2)}s · quality ${ctx.save.data.quality}`,
    );
  }

  start(): void {
    this.loop.start();
  }

  private setupLoop(): void {
    this.loop = new GameLoop(
      (dt) => {
        if (this.titleMode || this.contextLost || this.ui.isWorldFrozen) return;
        const state = this.gameplay.physics.state;
        const manual = this.ctx.input.getDriveInput();
        if (
          this.gameplay.autopilot.active &&
          !this.ui.isDrivingLocked &&
          this.ctx.input.hasManualDriveInput()
        ) {
          this.gameplay.stopAutopilot(true);
        }
        const input = this.ui.isDrivingLocked
          ? EMPTY_INPUT
          : this.gameplay.autopilot.active
            ? this.gameplay.autopilot.getInput(dt, state)
            : manual;
        this.gameplay.physics.update(dt, input, this.time);
      },
      (dt, _elapsed, alpha) => this.renderFrame(dt, alpha),
    );
  }

  private unlockAudio(): void {
    const { audio, music, save } = this.ctx;
    audio.unlock();
    if (audio.context && audio.destination) {
      music.unlock(audio.context, audio.destination);
      music.setVolume(save.data.musicVolume);
      music.setEnabled(save.data.musicEnabled);
    }
  }

  private startJourney(): void {
    this.unlockAudio();
    const fromPos = this.ctx.engine.camera.position.clone();
    const fromLook = this.titleCamera.look.clone();
    this.titleMode = false;
    this.ui.beginJourney();
    this.gameplay.cameraRig.beginIntro(fromPos, fromLook);
    this.ctx.events.emit('hint', {
      text: '风起了 · 跟着海风的方向出发吧 · 靠近海岸可以直冲入海',
      duration: 5.0,
    });
  }

  private renderFrame(dt: number, alpha = 1): void {
    this.elapsed += dt;
    this.time += dt;
    this.ctx.input.pollGamepad();
    this.ui.handleActions();
    const exploringDungeon = this.ui.isDungeonRendered;
    const state = this.gameplay.physics.state;
    // v1.3: all per-frame visuals consume the interpolated fixed-step snapshot.
    const renderState = this.gameplay.physics.getRenderState(alpha);
    const orbit = this.ctx.input.consumeOrbit();
    const wheel = this.ctx.input.consumeWheel();
    if (this.titleMode) {
      this.titleCamera.update(dt);
    } else if (this.viewOverride) {
      this.ctx.engine.camera.position.copy(this.viewOverride.pos);
      this.ctx.engine.camera.lookAt(this.viewOverride.target);
    } else {
      this.gameplay.cameraRig.update(dt, renderState, orbit.dx, orbit.dy, wheel, this.elapsed);
    }

    const envDt = this.ui.isPhotoMode ? dt * 0.32 : dt;
    const worldDt = exploringDungeon ? 0 : envDt;
    const gameplayDt = exploringDungeon ? dt : envDt;
    this.weatherFrame = this.world.update(worldDt, this.elapsed, renderState);
    const atm = this.world.sky.atmosphere;
    this.ctx.audio.setWeatherAmbience(this.weatherFrame.rainIntensity, this.weatherFrame.aurora);
    this.gameplay.update(gameplayDt, this.elapsed, atm.lampStrength, renderState);
    this.ctx.audio.update(dt, state);
    this.ctx.music.update(dt, {
      region: state.currentRegion,
      timeOfDay: this.world.sky.timeOfDay,
      weather: this.world.weatherSystem.weather,
      gliding: state.mode === 'GLIDING',
      dialogueOpen: this.ui.dialogue.isOpen,
      celebration: this.gameplay.isCelebrating,
      marketDay: this.gameplay.decor.isMarketDay,
      dungeon: exploringDungeon,
    });
    this.ui.update(dt);
    if (this.ui.isDungeonRendered) {
      this.ctx.engine.renderExternal(this.gameplay.dungeonRenderer.scene, this.gameplay.dungeonRenderer.camera);
    } else {
      this.ctx.engine.render();
    }
    this.ctx.input.endFrame();
  }

}
