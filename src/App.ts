import * as THREE from 'three';
import { DEBUG_TUNING } from './config/worldConfig';
import { SoundscapeEngine } from './audio/SoundscapeEngine';
import { Engine } from './core/Engine';
import { EventBus } from './core/EventBus';
import { GameLoop } from './core/GameLoop';
import { InputManager } from './core/InputManager';
import { CameraRig } from './core/CameraRig';
import type { RegionId, TimeOfDay } from './core/types';
import { REGION_LABEL, REGION_POETIC, TIME_LABEL } from './core/utils';
import { TerrainSampler } from './world/TerrainSampler';
import { TerrainMeshBuilder } from './world/TerrainMeshBuilder';
import { WaterSampler } from './world/WaterSampler';
import { OceanAndCreekSystem } from './world/OceanAndCreekSystem';
import { SkyAndWeather } from './world/SkyAndWeather';
import { GrassSystem } from './world/GrassSystem';
import { FlowerSeaSystem } from './world/FlowerSeaSystem';
import { LandmarksBuilder } from './world/LandmarksBuilder';
import { BeaconSystem } from './world/BeaconSystem';
import { AmbientLife } from './world/AmbientLife';
import { AmphibiousPhysics } from './vehicle/AmphibiousPhysics';
import { GullVehicleModel } from './vehicle/GullVehicleModel';
import { VehicleVFX } from './vehicle/VehicleVFX';
import { HudOverlay } from './ui/HudOverlay';
import { PhotoModeUI } from './ui/PhotoModeUI';
import { DebugPanel } from './ui/DebugPanel';

/**
 * Master application: builds the continuous world, wires input / physics /
 * shaders / audio / UI and drives the fixed-step game loop.
 */
export class App {
  private engine: Engine;
  private input: InputManager;
  private events = new EventBus();
  private audio: SoundscapeEngine;
  private terrain: TerrainSampler;
  private water: WaterSampler;
  private sky: SkyAndWeather;
  private terrainMesh: TerrainMeshBuilder;
  private ocean: OceanAndCreekSystem;
  private grass: GrassSystem;
  private flowers: FlowerSeaSystem;
  private landmarks: LandmarksBuilder;
  private beacons: BeaconSystem;
  private ambient: AmbientLife;
  private physics: AmphibiousPhysics;
  private vehicle: GullVehicleModel;
  private vfx: VehicleVFX;
  private cameraRig: CameraRig;
  private hud: HudOverlay;
  private photo: PhotoModeUI;
  private debug: DebugPanel;
  private loop: GameLoop;
  private time = 0;
  private elapsed = 0;
  private photoMode = false;
  private lastRegion: RegionId | null = null;
  private beaconTimer = 0;
  private celebration = 0;
  private firstFrame = true;
  private contextLost = false;
  private viewOverride: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private tmpBiome = { sand: 0, meadow: 0, flowerSea: 0, valley: 0, snow: 0, road: 0 };

  constructor(canvas: HTMLCanvasElement) {
    const bootStart = performance.now();
    this.engine = new Engine(canvas);
    this.input = new InputManager(canvas);
    this.audio = new SoundscapeEngine(this.events);
    this.input.onInteraction(() => this.audio.unlock());

    this.terrain = new TerrainSampler();
    const tTerrain = performance.now();
    this.water = new WaterSampler();
    this.sky = new SkyAndWeather(this.engine.scene);
    this.terrainMesh = new TerrainMeshBuilder(this.engine.scene, this.terrain);
    this.ocean = new OceanAndCreekSystem(this.engine.scene, this.terrain, this.water);
    const tMesh = performance.now();

    this.physics = new AmphibiousPhysics(this.terrain, this.water, this.events);
    this.vehicle = new GullVehicleModel();
    this.vfx = new VehicleVFX(this.terrain, this.water);
    this.engine.scene.add(this.vehicle.root);
    this.engine.scene.add(this.vfx.group);

    this.landmarks = new LandmarksBuilder(this.engine.scene, this.terrain, this.water, this.physics);
    this.grass = new GrassSystem(this.engine.scene, this.terrain);
    this.flowers = new FlowerSeaSystem(this.engine.scene, this.terrain);
    const tScatter = performance.now();
    this.beacons = new BeaconSystem(this.engine.scene, this.terrain, this.water, this.events, this.vfx);
    this.ambient = new AmbientLife(this.engine.scene, this.terrain, this.landmarks);

    this.cameraRig = new CameraRig(this.engine.camera, this.terrain, this.water, () => undefined);
    this.cameraRig.snap(this.physics.state);

    this.hud = new HudOverlay(this.events);
    this.photo = new PhotoModeUI();
    this.photo.onScreenshot(() => this.takeScreenshot());
    this.photo.onExit(() => this.setPhotoMode(false));
    this.debug = new DebugPanel(this.engine, this.sky, {
      setTime: (time) => this.sky.setTime(time),
      togglePhoto: () => this.setPhotoMode(!this.photoMode),
    });

    this.sky.onTimeChanged((time) => {
      this.events.emit('time-changed', { time });
      this.hud.showHint(`时段 · ${TIME_LABEL[time]}`, 2.0);
    });

    this.bindEvents();
    this.bindContextLoss(canvas);

    this.loop = new GameLoop(
      (dt) => {
        if (this.photoMode || this.contextLost) return;
        this.physics.update(dt, this.input.getDriveInput(), this.time);
      },
      (dt) => this.renderFrame(dt),
    );

    // initial atmosphere upload before the first frame
    this.updateEnvironment(1 / 60, true);
    this.emitRegion();
    const now = performance.now();
    console.info(
      `[boot] terrain ${Math.round(tTerrain - bootStart)}ms / mesh ${Math.round(tMesh - tTerrain)}ms / scatter ${Math.round(tScatter - tMesh)}ms / total ${Math.round(now - bootStart)}ms`,
    );
  }

  start(): void {
    this.loop.start();
    this.events.emit('hint', { text: 'W A S D 驾驶 · 沿着乡间小径去花海与雪山', duration: 5.5 });
  }

  private bindEvents(): void {
    this.events.on('splash', ({ strength }) => {
      const s = this.physics.state;
      const y = this.water.getSurface(s.position.x, s.position.z, this.time);
      this.vfx.burst(s.position.x, y + 0.2, s.position.z, strength, new THREE.Color(0xcdf6ff));
      this.vfx.splashRing(s.position.x, y, s.position.z, 0xe6fbff, 1.2, 0.6);
    });
    this.events.on('beacons-complete', () => {
      this.celebration = 20;
      this.engine.setBloom(0.52);
    });
  }

  private bindContextLoss(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.contextLost = true;
      this.events.emit('hint', { text: '海雾暂时遮住了视线… 正在等待画面恢复', duration: 6 });
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.engine.resize();
      this.events.emit('hint', { text: '画面恢复了，风继续吹', duration: 3.5 });
    });
  }

  private emitRegion(): void {
    const region = this.physics.state.currentRegion;
    if (region === this.lastRegion) return;
    this.lastRegion = region;
    this.events.emit('region-changed', {
      region,
      name: REGION_LABEL[region],
      poetic: REGION_POETIC[region],
    });
  }

  private setPhotoMode(active: boolean): void {
    if (this.photoMode === active) return;
    this.photoMode = active;
    this.cameraRig.setPhoto(active);
    this.photo.setActive(active);
    this.events.emit('photo-mode', { active });
    if (active) {
      this.hud.showHint('拍照模式 · 拖拽环绕 · 滚轮焦距', 3.0);
    }
  }

  private takeScreenshot(): void {
    this.engine.render();
    const canvas = this.engine.canvasElement;
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `windisle-drift-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      this.hud.showHint('画面已定格 · 风会记得这一刻', 2.4);
    } catch (error) {
      console.warn('[Windisle Drift] screenshot failed', error);
      this.hud.showHint('这一刻没能留下，请再试一次', 2.4);
    }
  }

  private handleActions(): void {
    if (this.input.consume('KeyE')) {
      const s = this.physics.state;
      this.events.emit('horn', { x: s.position.x, z: s.position.z });
      this.vfx.horn(s.position.x, s.position.z);
      this.beacons.hornResonate(s.position.x, s.position.z);
    }
    if (this.input.consume('KeyT')) {
      this.sky.nextTime();
    }
    if (this.input.consume('KeyC') && !this.photoMode) {
      const name = this.cameraRig.cycleMode();
      this.hud.showHint(`视角 · ${name}`, 1.8);
    }
    if (this.input.consume('KeyP')) {
      this.setPhotoMode(!this.photoMode);
    }
    if (this.input.consume('KeyH')) {
      this.hud.toggleHidden();
    }
    if (this.input.consume('KeyM')) {
      const muted = this.audio.toggleMute();
      this.hud.showHint(muted ? '已静音 · 海风暂时停在画面里' : '声音回来了', 2.0);
      this.events.emit('mute-changed', { muted });
    }
    if (this.input.consume('KeyR') && !this.photoMode) {
      this.physics.resetToNearest();
      this.cameraRig.snap(this.physics.state);
    }
    if (this.input.consume('Backquote')) {
      this.debug.toggle();
    }
  }

  private updateEnvironment(dt: number, immediate = false): void {
    this.sky.update(immediate ? 0 : dt * DEBUG_TUNING.timeFlow, this.elapsed);
    const atm = this.sky.atmosphere;
    this.terrainMesh.updateAtmosphere(atm, this.elapsed);
    this.ocean.update(dt, this.elapsed, atm);
  }

  private renderFrame(dt: number): void {
    this.elapsed += dt;
    this.time += dt;
    this.handleActions();

    const orbit = this.input.consumeOrbit();
    const wheel = this.input.consumeWheel();
    if (this.viewOverride) {
      this.engine.camera.position.copy(this.viewOverride.pos);
      this.engine.camera.lookAt(this.viewOverride.target);
    } else {
      this.cameraRig.update(dt, this.physics.state, orbit.dx, orbit.dy, wheel, this.elapsed);
    }

    const envDt = this.photoMode ? dt * 0.32 : dt;
    this.updateEnvironment(envDt);
    const atm = this.sky.atmosphere;

    this.grass.update(envDt, this.elapsed, this.physics.state, atm);
    this.flowers.update(envDt, this.elapsed, this.physics.state, atm);
    this.landmarks.update(envDt, this.elapsed, atm);
    this.beacons.update(envDt, this.elapsed, this.physics.state.position.x, this.physics.state.position.z, atm);
    this.ambient.update(envDt, this.elapsed, atm);
    this.vehicle.update(dt, this.physics.state, atm.lampStrength, this.physics.state.isBoosting);
    this.vfx.update(envDt, this.physics.state, this.elapsed);
    this.audio.update(dt, this.physics.state);

    this.emitRegion();
    this.beaconTimer -= dt;
    if (this.beaconTimer <= 0) {
      this.beaconTimer = 0.4;
      const target = this.beacons.nearestUncollected(this.physics.state.position.x, this.physics.state.position.z);
      if (target) this.hud.setBeaconTarget(target.x, target.z, target.name, target.distance);
      else this.hud.setBeaconTarget(0, 0, '', 0);
    }
    this.hud.update(dt, this.physics.state);

    if (this.photoMode) this.photo.setFov(this.cameraRig.currentFov);

    if (this.celebration > 0) {
      this.celebration -= dt;
      if (this.celebration <= 0) this.engine.setBloom(DEBUG_TUNING.bloomStrength);
    }

    this.debug.update(dt);
    this.engine.render();
    this.input.endFrame();

    if (this.firstFrame) {
      this.firstFrame = false;
      const loading = document.getElementById('loading-screen');
      if (loading) {
        loading.classList.add('hide');
        window.setTimeout(() => loading.remove(), 1000);
      }
    }
  }

  /** Debug/testing helper: sample the biome under the rover. */
  surfaceAtRover(): string {
    this.terrain.getBiomeWeights(
      this.physics.state.position.x,
      this.physics.state.position.z,
      this.physics.state.position.y - 0.86,
      this.tmpBiome,
    );
    return JSON.stringify(this.tmpBiome);
  }

  teleport(x: number, z: number): void {
    const h = this.terrain.getHeight(x, z);
    this.physics.state.position.x = x;
    this.physics.state.position.z = z;
    this.physics.state.position.y = h + 0.86;
    this.physics.state.velocity.x = 0;
    this.physics.state.velocity.z = 0;
    this.cameraRig.snap(this.physics.state);
  }

  /** Debug helper for wide acceptance screenshots. */
  viewFrom(x: number, y: number, z: number, tx: number, ty: number, tz: number): void {
    this.viewOverride = {
      pos: new THREE.Vector3(x, y, z),
      target: new THREE.Vector3(tx, ty, tz),
    };
  }

  /** Deterministic physics probe used by automated acceptance checks. */
  simulateDrive(seconds: number, throttle: number, steer: number, boost = false): void {
    const steps = Math.max(1, Math.round(seconds * 60));
    for (let i = 0; i < steps; i++) {
      this.time += 1 / 60;
      this.physics.update(1 / 60, { throttle, steer, boost, jump: false }, this.time);
    }
    this.cameraRig.snap(this.physics.state);
    this.emitRegion();
  }

  /** Drive toward a world point for a bounded amount of simulated time. */
  simulateToward(tx: number, tz: number, seconds: number, boost = false): { distance: number; secondsUsed: number } {
    const steps = Math.max(1, Math.round(seconds * 60));
    let used = 0;
    for (let i = 0; i < steps; i++) {
      const s = this.physics.state;
      const dist = Math.hypot(tx - s.position.x, tz - s.position.z);
      if (dist < 5) break;
      const desired = Math.atan2(tx - s.position.x, tz - s.position.z);
      let delta = desired - s.heading;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      const steer = Math.max(-1, Math.min(1, -delta * 2.2));
      const throttle = Math.max(0.18, Math.min(1, dist / 26 + 0.15));
      this.time += 1 / 60;
      this.physics.update(1 / 60, { throttle, steer, boost, jump: false }, this.time);
      used += 1 / 60;
    }
    this.cameraRig.snap(this.physics.state);
    this.emitRegion();
    return {
      distance: Math.hypot(tx - this.physics.state.position.x, tz - this.physics.state.position.z),
      secondsUsed: used,
    };
  }

  clearViewOverride(): void {
    this.viewOverride = null;
  }

  get debugSurface(): string {
    return this.surfaceAtRover();
  }

  get worldInfo(): { drawCalls: number; triangles: number; position: string; timeOfDay: TimeOfDay } {
    return {
      drawCalls: this.engine.drawCalls,
      triangles: this.engine.triangles,
      position: `${this.physics.state.position.x.toFixed(1)}, ${this.physics.state.position.z.toFixed(1)}`,
      timeOfDay: this.sky.timeOfDay,
    };
  }
}

