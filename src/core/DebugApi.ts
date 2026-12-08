import * as THREE from 'three';
import { DELIVERY_QUESTS, POSTCARDS } from '../config/v02Config';
import { SKY_ISLAND } from '../config/v03Config';
import { WEATHER_DEFS } from '../config/v03Config';
import { VEHICLE } from '../config/vehicleConfig';
import type { TimeOfDay, WeatherType } from '../core/types';
import type { Engine } from '../core/Engine';
import type { CameraRig } from '../core/CameraRig';
import type { TerrainSampler } from '../world/TerrainSampler';
import type { WorldCoordinator } from '../coordinators/WorldCoordinator';
import type { GameplayCoordinator } from '../coordinators/GameplayCoordinator';
import type { UICoordinator } from '../coordinators/UICoordinator';
import type { AppContext } from '../coordinators/AppContext';

interface DebugDeps {
  ctx: AppContext;
  engine: Engine;
  terrain: TerrainSampler;
  cameraRig: CameraRig;
  world: WorldCoordinator;
  gameplay: GameplayCoordinator;
  ui: UICoordinator;
  getWeatherFrame: () => Record<string, number>;
  setViewOverride: (view: { pos: THREE.Vector3; target: THREE.Vector3 } | null) => void;
}

/**
 * Console / acceptance probe preserved from v0.1–v0.3. It is installed onto the
 * App instance so `window.__windisle.teleport(...)` keeps working, while the
 * 220-line App entry stays clean.
 */
export class DebugApi {
  private deps: DebugDeps;
  private time = 12;

  constructor(deps: DebugDeps) {
    this.deps = deps;
  }

  surfaceAtRover = (): string => this.deps.gameplay.surfaceDebug;

  teleport = (x: number, z: number): void => {
    const h = this.deps.terrain.getHeight(x, z);
    this.deps.gameplay.physics.teleport(x, h + VEHICLE.rideHeight, z);
    this.deps.cameraRig.snap(this.deps.gameplay.physics.state);
  };

  viewFrom = (x: number, y: number, z: number, tx: number, ty: number, tz: number): void => {
    this.deps.setViewOverride({
      pos: new THREE.Vector3(x, y, z),
      target: new THREE.Vector3(tx, ty, tz),
    });
  };

  clearViewOverride = (): void => this.deps.setViewOverride(null);

  simulateDrive = (seconds: number, throttle: number, steer: number, boost = false): void => {
    const steps = Math.max(1, Math.round(seconds * 60));
    for (let i = 0; i < steps; i++) {
      this.time += 1 / 60;
      this.deps.gameplay.physics.update(1 / 60, { throttle, steer, boost, jump: false }, this.time);
    }
    this.deps.cameraRig.snap(this.deps.gameplay.physics.state);
    this.deps.gameplay.refreshRegion();
  };

  simulateToward = (
    tx: number,
    tz: number,
    seconds: number,
    boost = false,
  ): { distance: number; secondsUsed: number } => {
    const steps = Math.max(1, Math.round(seconds * 60));
    let used = 0;
    for (let i = 0; i < steps; i++) {
      const s = this.deps.gameplay.physics.state;
      const dist = Math.hypot(tx - s.position.x, tz - s.position.z);
      if (dist < 5) break;
      const desired = Math.atan2(tx - s.position.x, tz - s.position.z);
      let delta = desired - s.heading;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      const steer = Math.max(-1, Math.min(1, -delta * 2.2));
      const throttle = Math.max(0.18, Math.min(1, dist / 26 + 0.15));
      this.time += 1 / 60;
      this.deps.gameplay.physics.update(1 / 60, { throttle, steer, boost, jump: false }, this.time);
      used += 1 / 60;
    }
    this.deps.cameraRig.snap(this.deps.gameplay.physics.state);
    this.deps.gameplay.refreshRegion();
    return {
      distance: Math.hypot(tx - this.deps.gameplay.physics.state.position.x, tz - this.deps.gameplay.physics.state.position.z),
      secondsUsed: used,
    };
  };

  teleportSkyIsland = (): void => {
    const h = this.deps.world.skyIsland.topY;
    this.deps.gameplay.physics.teleport(SKY_ISLAND.x, h + VEHICLE.rideHeight, SKY_ISLAND.z, 'LAND');
    this.deps.cameraRig.snap(this.deps.gameplay.physics.state);
  };

  setWeatherDebug = (weather: WeatherType): void => {
    this.deps.world.weatherSystem.setWeather(weather);
  };

  setTimeDebug = (time: TimeOfDay): void => {
    this.deps.world.sky.setTime(time);
  };

  /** Acceptance helper: jump the 2.5 s palette transition to its endpoint. */
  setTimeInstantDebug = (time: TimeOfDay): void => {
    this.deps.world.sky.setTime(time);
    this.deps.world.sky.update(4, 0);
  };

  setShadowDebug = (enabled: boolean): void => {
    this.deps.ctx.engine.setShadowMap(enabled);
    this.deps.world.sky.setShadowEnabled(enabled);
    this.deps.world.shadowCasters.setEnabled(enabled);
  };

  shadowMapStatsDebug = (): Record<string, number> => {
    const shadow = this.deps.world.sky.sunLight.shadow;
    if (!shadow.map) return { hasMap: 0 };
    const width = shadow.map.width;
    const height = shadow.map.height;
    const buffer = new Uint8Array(width * height * 4);
    this.deps.ctx.engine.renderer.readRenderTargetPixels(
      shadow.map as unknown as THREE.WebGLRenderTarget,
      0,
      0,
      width,
      height,
      buffer,
    );
    let min = 255;
    let max = 0;
    let sum = 0;
    let dark = 0;
    const count = width * height;
    for (let i = 0; i < count; i++) {
      const v = buffer[i * 4];
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
      if (v < 250) dark++;
    }
    return { hasMap: 1, width, height, min, max, mean: sum / count, darkRatio: dark / count };
  };

  startGlidingDebug = (): void => {
    const s = this.deps.gameplay.physics.state;
    s.mode = 'GLIDING';
    s.position.y += 12;
    s.gliderMorph = 1;
    this.deps.cameraRig.snap(s);
  };

  toggleCampfireDebug = (): string => this.deps.gameplay.toggleCampfire();

  tryInteractDebug = (): string => {
    this.deps.gameplay.tryInteract();
    return this.deps.ui.dialogue.isOpen ? 'opened' : 'none';
  };

  toggleAutopilotDebug = (): boolean => this.deps.gameplay.toggleAutopilot();

  cycleAutopilotRouteDebug = (): string => this.deps.gameplay.cycleAutopilotRoute();

  startCelebrationDebug = (): void => this.deps.gameplay.startHundredPercentCelebration();

  get debugSurface(): string {
    return this.deps.gameplay.surfaceDebug;
  }

  get worldInfo(): { drawCalls: number; triangles: number; position: string; timeOfDay: TimeOfDay } {
    const s = this.deps.gameplay.physics.state;
    return {
      drawCalls: this.deps.engine.drawCalls,
      triangles: this.deps.engine.triangles,
      position: `${s.position.x.toFixed(1)}, ${s.position.z.toFixed(1)}`,
      timeOfDay: this.deps.world.sky.timeOfDay,
    };
  }

  get v02Debug(): Record<string, unknown> {
    const { gameplay, world } = this.deps;
    const s = gameplay.physics.state;
    return {
      save: this.deps.ctx.save.data,
      player: gameplay.playerDebug,
      shards: { collected: gameplay.shards.totalCollected, total: gameplay.shards.total },
      delivery: {
        active: gameplay.delivery.activeQuest?.title ?? null,
        completed: this.deps.ctx.save.data.completedDeliveries.length,
        total: DELIVERY_QUESTS.length,
      },
      challenges: gameplay.challenges.getDebugSnapshot(),
      postcards: gameplay.postcards.getDebugSnapshot(),
      npcs: gameplay.npcs.getDebugSnapshot(),
      quests: DELIVERY_QUESTS.map((q) => q.id),
      bellRung: this.deps.ctx.save.data.bellRungForQuest2,
      weather: {
        current: world.weatherSystem.weather,
        name: WEATHER_DEFS[world.weatherSystem.weather].name,
        frame: this.deps.getWeatherFrame(),
        auto: world.weatherSystem.autoCycle,
      },
      skyIsland: world.skyIsland.getDebugSnapshot(),
      tram: world.tram.getDebugSnapshot(),
      companions: world.companions.getDebugSnapshot(),
      quality: this.deps.ctx.save.data.quality,
      music: { enabled: this.deps.ctx.music.enabled, volume: this.deps.ctx.music.currentVolume },
      postcardsTotal: POSTCARDS.length,
      campfire: gameplay.isCamping,
      autopilot: gameplay.autopilot.active,
      autopilotRoute: gameplay.autopilot.routeName,
      autopilotDebug: gameplay.autopilot.getDebugSnapshot(),
      exploration: gameplay.exploration,
      celebration: gameplay.celebration.getDebugSnapshot(),
      onboarding: this.deps.ui.onboarding.debugSnapshot,
      campfireTimelapse: this.deps.world.timeFlowScale > 1,
      shadows: {
        quality: this.deps.ctx.save.data.quality,
        enabled: world.shadowQualityActive,
        sunCast: world.sky.sunLight.castShadow,
        map: Boolean(world.sky.sunLight.shadow.map),
        castersVisible: world.shadowCasters.group.visible,
      },
      map: this.deps.ui.worldMap.isOpen,
      position: `${s.position.x.toFixed(1)}, ${s.position.z.toFixed(1)}`,
    };
  }

  get titleOpen(): boolean {
    return this.deps.ui.title.isOpen;
  }
}

/** Attach the probe onto the live App instance without bloating App.ts. */
export function installDebugSurface(target: object, api: DebugApi): void {
  Object.defineProperties(target, {
    debugSurface: { get: () => api.debugSurface, configurable: true },
    worldInfo: { get: () => api.worldInfo, configurable: true },
    v02Debug: { get: () => api.v02Debug, configurable: true },
    titleOpen: { get: () => api.titleOpen, configurable: true },
    surfaceAtRover: { value: api.surfaceAtRover, configurable: true },
    teleport: { value: api.teleport, configurable: true },
    viewFrom: { value: api.viewFrom, configurable: true },
    clearViewOverride: { value: api.clearViewOverride, configurable: true },
    simulateDrive: { value: api.simulateDrive, configurable: true },
    simulateToward: { value: api.simulateToward, configurable: true },
    teleportSkyIsland: { value: api.teleportSkyIsland, configurable: true },
    setWeatherDebug: { value: api.setWeatherDebug, configurable: true },
    setTimeDebug: { value: api.setTimeDebug, configurable: true },
    setTimeInstantDebug: { value: api.setTimeInstantDebug, configurable: true },
    setShadowDebug: { value: api.setShadowDebug, configurable: true },
    shadowMapStatsDebug: { value: api.shadowMapStatsDebug, configurable: true },
    startGlidingDebug: { value: api.startGlidingDebug, configurable: true },
    toggleCampfireDebug: { value: api.toggleCampfireDebug, configurable: true },
    tryInteractDebug: { value: api.tryInteractDebug, configurable: true },
    toggleAutopilotDebug: { value: api.toggleAutopilotDebug, configurable: true },
    cycleAutopilotRouteDebug: { value: api.cycleAutopilotRouteDebug, configurable: true },
    startCelebrationDebug: { value: api.startCelebrationDebug, configurable: true },
  });
}
