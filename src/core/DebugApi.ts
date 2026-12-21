import * as THREE from 'three';
import { DELIVERY_QUESTS, POSTCARDS } from '../config/v02Config';
import { SKY_ISLAND } from '../config/v03Config';
import { WEATHER_DEFS } from '../config/v03Config';
import { VEHICLE } from '../config/vehicleConfig';
import { FARM_LAYOUT } from '../config/v07FarmConfig';
import type { FarmItemId } from '../config/v07FarmConfig';
import { FISHING_SPOTS, type DecorId, type FishingZone } from '../config/v08Config';
import type { CompanionPathId } from '../config/v14Config';
import {
  CLOISTER_LAYOUT,
  DUNGEON_TOTAL_PROGRESS,
  DUNGEON_UPGRADE_IDS,
  dungeonFloorDef,
  dungeonUpgradeDef,
  getDungeonExplorationCount,
  getDungeonMaxLantern,
  getDungeonRank,
  getDungeonSandMultiplier,
  isDungeonBoonId,
  isDungeonLoreId,
  isDungeonRelicId,
  isDungeonRuneId,
  isDungeonUpgradeId,
  type DungeonDirection,
  type DungeonLoreId,
  type DungeonRelicId,
  type DungeonUpgradeId,
} from '../config/v15Config';
import type { HomesteadTab } from '../ui/HomesteadJournalUI';
import type { DungeonJournalTab } from '../ui/DungeonJournalUI';
import type { NPCId } from '../npc/NPCTypes';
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

  /** Terrain elevation probe used by visual acceptance captures. */
  heightAtDebug = (x: number, z: number): number => this.deps.terrain.getHeight(x, z);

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

  // ---- v0.7 farm acceptance helpers ------------------------------------
  teleportFarmDebug = (): string => {
    const x = FARM_LAYOUT.entrance.x + 1.4;
    const z = FARM_LAYOUT.entrance.z;
    const h = this.deps.terrain.getHeight(x, z);
    this.deps.gameplay.physics.teleport(x, h + VEHICLE.rideHeight, z, 'LAND');
    this.deps.cameraRig.snap(this.deps.gameplay.physics.state);
    return 'farm';
  };

  enterFarmModeDebug = (): string => {
    this.teleportFarmDebug();
    return this.deps.ui.enterFarmMode(true) ? 'farm-mode' : 'blocked';
  };

  exitFarmModeDebug = (): string => {
    this.deps.ui.exitFarmMode();
    return 'driving';
  };

  farmSleepDebug = (): string => {
    this.deps.ui.requestFarmSleep();
    return 'summary';
  };

  farmShopDebug = (entryId: string): string => {
    const result = this.deps.gameplay.economy.buy(entryId);
    return `${result.ok ? 'ok' : 'fail'}: ${result.message}`;
  };

  farmWaterAllDebug = (): number => {
    return this.deps.gameplay.farm.applyWeatherWatering('SUNSHOWER');
  };

  farmHarvestDebug = (): string => {
    const farm = this.deps.gameplay.farm;
    let harvested = 0;
    for (const plot of farm.plots) {
      if (plot.unlocked && plot.mature) {
        const result = farm.harvest(plot.index);
        if (result.ok) harvested++;
      }
    }
    return `harvested:${harvested}`;
  };

  farmCoinsDebug = (coins: number): number => {
    const economy = this.deps.gameplay.economy;
    const delta = Math.max(0, Math.floor(coins)) - economy.coins;
    if (delta > 0) economy.earnCoins(delta);
    return economy.coins;
  };

  farmPlotActionDebug = (index: number, tool?: string): string => {
    const farm = this.deps.gameplay.farm;
    const result = farm.applyTool(
      index,
      (tool as Parameters<typeof farm.applyTool>[1]) ?? farm.selectedTool,
    );
    return `${result.ok ? 'ok' : 'fail'}: ${result.message}`;
  };

  farmSetSeedDebug = (cropId: string): string => {
    this.deps.gameplay.farm.setSelectedSeed(cropId as Parameters<typeof this.deps.gameplay.farm.setSelectedSeed>[0]);
    this.deps.ui.refreshFarmHudDebug();
    return cropId;
  };

  farmPlantDebug = (index: number, cropId: string): string => {
    const farm = this.deps.gameplay.farm;
    farm.setSelectedSeed(cropId as Parameters<typeof farm.setSelectedSeed>[0]);
    const out: string[] = [];
    if (!farm.plot(index)?.tilled) out.push(farm.till(index).message);
    out.push(farm.plant(index).message);
    out.push(farm.water(index).message);
    this.deps.ui.refreshFarmHudDebug();
    return out.join(' | ');
  };

  farmAdvanceDayDebug = (weather: WeatherType = 'CLEAR', days = 1): string => {
    this.deps.gameplay.advanceDayForDebug(weather, days);
    const last = this.deps.gameplay.farm.day;
    this.deps.ui.refreshFarmHudDebug();
    return `day:${last}`;
  };

  farmOpenShopDebug = (): string => {
    this.deps.ui.openShop();
    return 'shop';
  };

  farmRefreshHudDebug = (): string => {
    this.deps.ui.refreshFarmHudDebug();
    return 'refreshed';
  };

  farmOrderAcceptDebug = (orderId?: string): string => {
    const economy = this.deps.gameplay.economy;
    const result = orderId ? economy.acceptOrder(orderId) : economy.acceptFirstOrder();
    this.deps.gameplay.syncFarmCargo();
    return `${result.ok ? 'ok' : 'fail'}: ${result.message}`;
  };

  farmHeartsDebug = (npcId: NPCId, hearts: number): Record<string, unknown> => {
    const economy = this.deps.gameplay.economy;
    economy.farm.npcHearts[npcId] = Math.max(0, Math.min(5, Math.floor(hearts)));
    economy.grantHeartGift(npcId);
    this.deps.ctx.save.touch();
    return {
      hearts: economy.heartsFor(npcId),
      discount: economy.hasFriendDiscount,
      vane: economy.hasWeatherVane,
      canal: economy.hasCreekCanal,
      spray: economy.hasRainbowSpray,
      seeds: { ...economy.farm.seeds },
    };
  };

  get farmMode(): boolean {
    return this.deps.ui.farmHud.isOpen;
  }

  // ---- v1.4 terroir / companion / chronicle acceptance helpers -----------
  homesteadDebug = (): Record<string, unknown> => {
    const { gameplay, ui, ctx } = this.deps;
    const save = ctx.save;
    const progress = gameplay.homesteadProgress;
    const companion = gameplay.companion;
    const plots = gameplay.farm.plots.filter((plot) => plot.unlocked);
    const average = plots.length > 0
      ? Math.round(plots.reduce((sum, plot) => sum + plot.vitality, 0) / plots.length)
      : 0;
    return {
      level: progress.level,
      title: progress.levelTitle,
      xp: progress.xp,
      nextLevelXp: progress.nextLevel ? progress.nextLevel.xp : null,
      companion: {
        level: companion.level,
        stage: companion.stage,
        path: companion.path,
        mood: companion.mood,
        moodLabel: companion.moodLabel,
        satiety: companion.satiety,
        xp: companion.xp,
        autoWater: companion.autoWaterCount(),
      },
      chapters: [...save.data.homesteadProgress.chaptersCompleted],
      badges: [...save.data.homesteadProgress.badges],
      stats: { ...progress.stats },
      soil: {
        average,
        rich: plots.filter((plot) => plot.vitality >= 88).length,
        tired: plots.filter((plot) => plot.vitality < 60).length,
      },
      uiOpen: ui.homesteadActions.isOpen,
      activeTab: ui.homesteadActions.activeTab,
    };
  };

  openHomesteadDebug = (tab: HomesteadTab = 'overview'): string => {
    this.deps.ui.homesteadActions.open(tab);
    return this.deps.ui.homesteadActions.isOpen ? `opened:${this.deps.ui.homesteadActions.activeTab}` : 'blocked';
  };

  closeHomesteadDebug = (): string => {
    this.deps.ui.homesteadActions.close();
    return 'closed';
  };

  companionCareDebug = (action: 'pet' | 'play' | 'feed', itemId?: FarmItemId): string => {
    const companion = this.deps.gameplay.companion;
    const result =
      action === 'pet'
        ? companion.pet()
        : action === 'play'
          ? companion.play()
          : companion.feed(itemId ?? 'turnip');
    this.deps.ui.refreshFarmHudDebug();
    return `${result.ok ? 'ok' : 'fail'}: ${result.message}`;
  };

  companionPathDebug = (path: CompanionPathId): string => {
    const result = this.deps.gameplay.companion.choosePath(path);
    this.deps.ui.refreshFarmHudDebug();
    return `${result.ok ? 'ok' : 'fail'}: ${result.message}`;
  };

  homesteadAddXpDebug = (amount: number, companionXp = 0): string => {
    const { gameplay, ui } = this.deps;
    gameplay.homesteadProgress.addXp(amount, 'debug');
    if (companionXp > 0) gameplay.companion.addXp(companionXp, 'debug');
    ui.refreshFarmHudDebug();
    return `homestead:${gameplay.homesteadProgress.level} companion:${gameplay.companion.level}`;
  };

  // ---- v1.5 Tidal Echoes / Slumbering Cloister acceptance helpers ----------
  teleportDungeonDebug = (): string => {
    const x = CLOISTER_LAYOUT.arrivalX;
    const z = CLOISTER_LAYOUT.arrivalZ;
    const h = this.deps.terrain.getHeight(x, z);
    this.deps.gameplay.physics.teleport(x, h + VEHICLE.rideHeight, z, 'LAND');
    this.deps.cameraRig.snap(this.deps.gameplay.physics.state);
    return 'dungeon-entrance';
  };

  openDungeonDebug = (): string => {
    this.deps.ui.openDungeonEntry();
    return this.deps.gameplay.dungeon.activeRun ? 'resume' : 'entry';
  };

  enterDungeonDebug = (seed?: number): string => this.deps.ui.dungeonActions.debugEnter(seed);

  dungeonDebug = (): Record<string, unknown> => {
    const { gameplay, ui, ctx } = this.deps;
    const actions = ui.dungeonActions;
    const dungeon = gameplay.dungeon;
    const data = dungeon.data;
    const run = dungeon.activeRun;
    const floor = dungeon.currentFloor;
    return {
      inRun: run !== null,
      mode: actions.modeName,
      exploreOpen: actions.explore.isOpen,
      journalOpen: actions.journal.isOpen,
      activeTab: actions.journal.activeTab,
      floorIndex: run?.floorIndex ?? null,
      floorName: run ? dungeonFloorDef(run.floorIndex).name : null,
      playerTile: run?.playerTile ?? -1,
      lantern: run?.lantern ?? 0,
      lanternMax: run?.lanternMax ?? 0,
      sand: run?.sand ?? 0,
      boons: run ? [...run.boons] : [],
      trial: run?.trial
        ? {
            tileId: run.trial.tileId,
            isFinal: run.trial.isFinal,
            sequence: [...run.trial.sequence],
            progress: run.trial.progress,
            failures: run.trial.failures,
          }
        : null,
      trialPhase: actions.explore.trialPhase,
      sequence: run?.trial ? [...run.trial.sequence] : [],
      progress: run?.trial?.progress ?? 0,
      pendingAltar: run?.pendingAltarTile ?? null,
      altarOptions: run ? [...run.altarOptions] : [],
      links: floor ? [...floor.links] : [],
      tiles: floor
        ? floor.tiles.map((tile, index) => ({
            id: index,
            type: tile.type,
            visited: tile.visited,
            discovered: tile.discovered,
            resolved: tile.resolved,
            relicId: tile.relicId ?? null,
            loreId: tile.loreId ?? null,
          }))
        : [],
      pings: floor ? floor.pings.map((ping) => ({ ...ping })) : [],
      sandWallet: data.sand,
      relics: [...data.relics],
      lore: [...data.lore],
      upgrades: { ...data.upgrades },
      stats: { ...data.stats },
      runsStarted: data.runsStarted,
      explorationCount: getDungeonExplorationCount(data),
      totalProgress: DUNGEON_TOTAL_PROGRESS,
      rank: getDungeonRank(data).title,
      maxLantern: getDungeonMaxLantern(data),
      sandMultiplier: getDungeonSandMultiplier(data),
      runId: run?.id ?? null,
      seed: run?.seed ?? null,
      summary: actions.currentSummary,
      eventOpen: actions.explore.isEventOpen,
      event: actions.explore.getEvent(),
      confirmOpen: actions.explore.isExtractConfirmOpen,
      saveVersion: ctx.save.data.version,
    };
  };

  dungeonMoveDebug = (dir: DungeonDirection): Record<string, unknown> => {
    const result = this.deps.ui.dungeonActions.moveDirection(dir);
    if (!result) return { ok: false, moved: false, message: 'not-exploring' };
    return {
      ok: result.ok,
      moved: result.moved,
      message: result.message,
      fresh: result.fresh ?? false,
      cost: result.cost ?? 0,
      targetTileId: result.targetTileId ?? null,
      event: result.event ?? null,
      reasonCode: result.reasonCode ?? null,
    };
  };

  dungeonBoonDebug = (boonId: string): Record<string, unknown> => {
    if (!isDungeonBoonId(boonId)) return { ok: false, message: 'unknown-boon' };
    const result = this.deps.ui.dungeonActions.chooseBoon(boonId) as { ok: boolean; message: string } | null;
    return result ? { ok: result.ok, message: result.message } : { ok: false, message: 'not-exploring' };
  };

  dungeonRuneDebug = (rune: string): Record<string, unknown> => {
    if (!isDungeonRuneId(rune)) return { ok: false, message: 'unknown-rune' };
    const result = this.deps.ui.dungeonActions.submitRune(rune);
    if (!result) return { ok: false, message: 'not-exploring' };
    return {
      ok: result.ok,
      message: result.message,
      correct: result.correct ?? false,
      solved: result.solved ?? false,
      finished: result.finished ?? false,
      progress: result.progress ?? 0,
      length: result.length ?? 0,
      lantern: result.lantern ?? 0,
      summary: result.summary ?? null,
    };
  };

  dungeonDescendDebug = (): Record<string, unknown> => {
    const result = this.deps.ui.dungeonActions.descend();
    return result ? { ok: result.ok, message: result.message } : { ok: false, message: 'not-exploring' };
  };

  dungeonSkipAltarDebug = (): Record<string, unknown> => {
    const result = this.deps.ui.dungeonActions.skipAltar();
    return result ? { ok: result.ok, message: result.message } : { ok: false, message: 'not-exploring' };
  };

  dungeonSkipTrialDebug = (): Record<string, unknown> => {
    const result = this.deps.ui.dungeonActions.skipTrial();
    return result ? { ok: result.ok, message: result.message } : { ok: false, message: 'not-exploring' };
  };

  dungeonEnterHeartTrialDebug = (): Record<string, unknown> => {
    const result = this.deps.ui.dungeonActions.enterHeartTrial();
    return result ? { ok: result.ok, message: result.message } : { ok: false, message: 'not-exploring' };
  };

  dungeonExtractDebug = (): Record<string, unknown> => {
    const summary = this.deps.ui.dungeonActions.confirmExtract();
    return summary ? { ok: true, ...summary } : { ok: false, message: 'no-active-run' };
  };

  dungeonCloseSummaryDebug = (): string => {
    this.deps.ui.dungeonActions.closeSummaryToWorld();
    return this.deps.ui.dungeonActions.modeName;
  };

  dungeonBuyUpgradeDebug = (id: string): Record<string, unknown> => {
    if (!isDungeonUpgradeId(id)) return { ok: false, message: 'unknown-upgrade' };
    const result = this.deps.ui.dungeonActions.buyUpgrade(id);
    return { ok: result.ok, message: result.message };
  };

  dungeonJournalDebug = (open: boolean, tab?: DungeonJournalTab): string => {
    if (open) this.deps.ui.dungeonActions.openJournal(tab);
    else this.deps.ui.dungeonActions.closeJournal();
    return this.deps.ui.dungeonActions.journal.isOpen ? 'open' : 'closed';
  };

  /** QA 展示态布置：仅调整已入账收藏与余额，不触发奖励/事件/进度。 */
  dungeonGrantDebug = (patch: {
    sand?: number;
    relics?: DungeonRelicId[];
    lore?: DungeonLoreId[];
    upgrades?: Partial<Record<DungeonUpgradeId, number>>;
  }): Record<string, unknown> => {
    const data = this.deps.gameplay.dungeon.data;
    if (typeof patch.sand === 'number' && Number.isFinite(patch.sand)) {
      data.sand = Math.max(0, Math.min(99_999_999, Math.floor(patch.sand)));
    }
    if (Array.isArray(patch.relics)) {
      for (const id of patch.relics) {
        if (isDungeonRelicId(id) && !data.relics.includes(id)) data.relics.push(id);
      }
    }
    if (Array.isArray(patch.lore)) {
      for (const id of patch.lore) {
        if (isDungeonLoreId(id) && !data.lore.includes(id)) data.lore.push(id);
      }
    }
    if (patch.upgrades && typeof patch.upgrades === 'object') {
      for (const id of DUNGEON_UPGRADE_IDS) {
        const value = patch.upgrades[id];
        if (typeof value === 'number' && Number.isFinite(value)) {
          data.upgrades[id] = Math.max(0, Math.min(dungeonUpgradeDef(id).maxLevel, Math.floor(value)));
        }
      }
    }
    this.deps.ctx.save.touch();
    this.deps.ui.dungeonActions.syncAfterDebug();
    return {
      sand: data.sand,
      relics: [...data.relics],
      lore: [...data.lore],
      upgrades: { ...data.upgrades },
      explorationCount: getDungeonExplorationCount(data),
      rank: getDungeonRank(data).title,
    };
  };

  // ---- v0.8 fishing + decor + market acceptance helpers ----------------
  fishingTeleportDebug = (spotId = 'creek_arch'): string => {
    const spot = FISHING_SPOTS.find((entry) => entry.id === spotId) ?? FISHING_SPOTS[0];
    const x = spot.x;
    const z = spot.z;
    const h = this.deps.terrain.getHeight(x, z);
    this.deps.gameplay.physics.teleport(x, h + VEHICLE.rideHeight, z, 'LAND');
    this.deps.cameraRig.snap(this.deps.gameplay.physics.state);
    return spot.id;
  };

  fishingCastDebug = (): string => {
    const started = this.deps.gameplay.startFishing();
    return started ? this.deps.gameplay.fishing.phase : 'blocked';
  };

  fishingCatchDebug = (zone: FishingZone = 'creek'): string => {
    const result = this.deps.gameplay.fishing.forceCatch(zone);
    return `${result.fishId}:${result.lengthCm}cm`;
  };

  fishingDismissDebug = (): string => {
    this.deps.gameplay.finishFishing();
    return 'idle';
  };

  decorBuyDebug = (decorId: DecorId): string => {
    const result = this.deps.gameplay.economy.buy(`decor_${decorId}`);
    return `${result.ok ? 'ok' : 'fail'}: ${result.message}`;
  };

  decorPlaceDebug = (slotIndex: number, decorId: DecorId): string => {
    const result = this.deps.gameplay.decor.place(slotIndex, decorId);
    this.deps.ui.refreshFarmHudDebug();
    return `${result.ok ? 'ok' : 'fail'}: ${result.message}`;
  };

  decorRemoveDebug = (slotIndex: number): string => {
    const result = this.deps.gameplay.decor.remove(slotIndex);
    this.deps.ui.refreshFarmHudDebug();
    return `${result.ok ? 'ok' : 'fail'}: ${result.message}`;
  };

  marketDayDebug = (): string => {
    this.deps.gameplay.decor.announceMarketDay();
    return this.deps.gameplay.decor.isMarketDay ? 'market' : 'not-market';
  };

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
      farm: {
        mode: this.deps.ui.farmHud.isOpen,
        day: gameplay.farm.day,
        coins: gameplay.economy.coins,
        tomorrowWeather: gameplay.farm.tomorrowWeather,
        mature: gameplay.farm.matureCount,
        planted: gameplay.farm.plantedCount,
        unlocked: gameplay.farm.unlockedCount,
        seeds: gameplay.farm.farm.seeds,
        crops: gameplay.farm.farm.crops,
        artisan: gameplay.farm.farm.artisan,
        shippingBin: gameplay.farm.farm.shippingBin,
        artisanQueue: gameplay.farm.farm.artisanQueue,
        upgrades: gameplay.farm.farm.upgrades,
        hearts: gameplay.farm.farm.npcHearts,
        orders: gameplay.farm.farm.dailyOrders,
        discoveredCrops: gameplay.farm.farm.discoveredCrops,
        activeOrder: gameplay.economy.activeOrder,
        hasFarmCargo: gameplay.delivery.hasFarmCargo,
        forecastKnown: gameplay.economy.knowsForecast,
        hasRainbowSpray: gameplay.economy.hasRainbowSpray,
        hasCreekCanal: gameplay.economy.hasCreekCanal,
        hasWeatherVane: gameplay.economy.hasWeatherVane,
        discount: gameplay.economy.hasFriendDiscount,
        shopOpen: this.deps.ui.shop.isOpen,
        summaryOpen: this.deps.ui.dailySummary.isOpen,
      },
      fishing: {
        phase: gameplay.fishing.phase,
        totalCaught: gameplay.fishing.caughtCount,
        discovered: gameplay.fishing.discoveredCount,
        caughtSpecies: this.deps.ctx.save.data.fishing.caughtSpecies,
        readBottles: this.deps.ctx.save.data.fishing.readBottles,
        fishInventory: this.deps.ctx.save.data.fishing.fishInventory,
        lastResult: gameplay.fishing.lastResult,
      },
      decor: {
        marketDay: gameplay.decor.isMarketDay,
        revision: gameplay.decor.revision,
        ownedCounts: this.deps.ctx.save.data.decor.ownedCounts,
        placedSlots: this.deps.ctx.save.data.decor.placedSlots,
      },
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
    heightAtDebug: { value: api.heightAtDebug, configurable: true },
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
    teleportFarmDebug: { value: api.teleportFarmDebug, configurable: true },
    enterFarmModeDebug: { value: api.enterFarmModeDebug, configurable: true },
    exitFarmModeDebug: { value: api.exitFarmModeDebug, configurable: true },
    farmSleepDebug: { value: api.farmSleepDebug, configurable: true },
    farmShopDebug: { value: api.farmShopDebug, configurable: true },
    farmWaterAllDebug: { value: api.farmWaterAllDebug, configurable: true },
    farmHarvestDebug: { value: api.farmHarvestDebug, configurable: true },
    farmCoinsDebug: { value: api.farmCoinsDebug, configurable: true },
    farmPlotActionDebug: { value: api.farmPlotActionDebug, configurable: true },
    farmSetSeedDebug: { value: api.farmSetSeedDebug, configurable: true },
    farmPlantDebug: { value: api.farmPlantDebug, configurable: true },
    farmAdvanceDayDebug: { value: api.farmAdvanceDayDebug, configurable: true },
    farmOpenShopDebug: { value: api.farmOpenShopDebug, configurable: true },
    farmRefreshHudDebug: { value: api.farmRefreshHudDebug, configurable: true },
    farmOrderAcceptDebug: { value: api.farmOrderAcceptDebug, configurable: true },
    farmHeartsDebug: { value: api.farmHeartsDebug, configurable: true },
    fishingTeleportDebug: { value: api.fishingTeleportDebug, configurable: true },
    fishingCastDebug: { value: api.fishingCastDebug, configurable: true },
    fishingCatchDebug: { value: api.fishingCatchDebug, configurable: true },
    fishingDismissDebug: { value: api.fishingDismissDebug, configurable: true },
    decorBuyDebug: { value: api.decorBuyDebug, configurable: true },
    decorPlaceDebug: { value: api.decorPlaceDebug, configurable: true },
    decorRemoveDebug: { value: api.decorRemoveDebug, configurable: true },
    marketDayDebug: { value: api.marketDayDebug, configurable: true },
    farmMode: { get: () => api.farmMode, configurable: true },
    homesteadDebug: { value: api.homesteadDebug, configurable: true },
    openHomesteadDebug: { value: api.openHomesteadDebug, configurable: true },
    closeHomesteadDebug: { value: api.closeHomesteadDebug, configurable: true },
    companionCareDebug: { value: api.companionCareDebug, configurable: true },
    companionPathDebug: { value: api.companionPathDebug, configurable: true },
    homesteadAddXpDebug: { value: api.homesteadAddXpDebug, configurable: true },
    teleportDungeonDebug: { value: api.teleportDungeonDebug, configurable: true },
    openDungeonDebug: { value: api.openDungeonDebug, configurable: true },
    enterDungeonDebug: { value: api.enterDungeonDebug, configurable: true },
    dungeonDebug: { value: api.dungeonDebug, configurable: true },
    dungeonMoveDebug: { value: api.dungeonMoveDebug, configurable: true },
    dungeonBoonDebug: { value: api.dungeonBoonDebug, configurable: true },
    dungeonRuneDebug: { value: api.dungeonRuneDebug, configurable: true },
    dungeonDescendDebug: { value: api.dungeonDescendDebug, configurable: true },
    dungeonSkipAltarDebug: { value: api.dungeonSkipAltarDebug, configurable: true },
    dungeonSkipTrialDebug: { value: api.dungeonSkipTrialDebug, configurable: true },
    dungeonEnterHeartTrialDebug: { value: api.dungeonEnterHeartTrialDebug, configurable: true },
    dungeonExtractDebug: { value: api.dungeonExtractDebug, configurable: true },
    dungeonCloseSummaryDebug: { value: api.dungeonCloseSummaryDebug, configurable: true },
    dungeonBuyUpgradeDebug: { value: api.dungeonBuyUpgradeDebug, configurable: true },
    dungeonJournalDebug: { value: api.dungeonJournalDebug, configurable: true },
    dungeonGrantDebug: { value: api.dungeonGrantDebug, configurable: true },
  });
}
