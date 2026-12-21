import * as THREE from 'three';
import { DELIVERY_QUESTS } from '../config/v02Config';
import { FAST_TRAVEL_SPOTS } from '../config/v04Config';
import { VEHICLE } from '../config/vehicleConfig';
import { DEBUG_TUNING } from '../config/worldConfig';
import { FARM_LAYOUT, NPC_FARM_PROFILES, type CropId, type DailySummaryData } from '../config/v07FarmConfig';
import { DECOR_IDS, DECOR_ITEMS } from '../config/v08Config';
import { REGION_LABEL, REGION_POETIC, WEATHER_LABEL } from '../core/utils';
import type { VehicleState, WeatherType } from '../core/types';
import type { AppContext } from './AppContext';
import type { WorldCoordinator } from './WorldCoordinator';
import type { UICoordinator } from './UICoordinator';
import { AmphibiousPhysics } from '../vehicle/AmphibiousPhysics';
import { GullVehicleModel } from '../vehicle/GullVehicleModel';
import { VehicleVFX } from '../vehicle/VehicleVFX';
import { ScenicAutopilot } from '../vehicle/ScenicAutopilot';
import { CameraRig } from '../core/CameraRig';
import { NPCSystem } from '../npc/NPCSystem';
import { buildDialogue } from '../npc/NPCDialogueData';
import type { BubbleEntry, DialogueContext, DialoguePage, NPCRuntime } from '../npc/NPCTypes';
import { PaintSystem } from '../gameplay/PaintSystem';
import { DeliverySystem } from '../gameplay/DeliverySystem';
import { RingChallengeSystem } from '../gameplay/RingChallengeSystem';
import { StarShardSystem } from '../gameplay/StarShardSystem';
import { PostcardSystem } from '../gameplay/PostcardSystem';
import { CampfireSystem } from '../gameplay/CampfireSystem';
import { CompanionSystem } from '../gameplay/CompanionSystem';
import { HomesteadProgressSystem } from '../gameplay/HomesteadProgressSystem';
import { EconomySystem } from '../gameplay/EconomySystem';
import { FarmSystem } from '../gameplay/FarmSystem';
import { DecorSystem } from '../gameplay/DecorSystem';
import { FishingSystem, type FishingWaterProbe } from '../gameplay/FishingSystem';
import { CookingSystem } from '../gameplay/CookingSystem';
import { BuffSystem } from '../gameplay/BuffSystem';
import { HomesteadSynergySystem } from '../gameplay/HomesteadSynergySystem';
import { MarketSpecialOrderSystem } from '../gameplay/MarketSpecialOrderSystem';
import { BottleQuestSystem } from '../gameplay/BottleQuestSystem';
import { recipeById, type ActiveBuff, type NpcVisitPlan } from '../config/v09Config';
import { FishingRodRenderer } from '../world/FishingRodRenderer';
import { SpiritCompanionRenderer } from '../world/SpiritCompanionRenderer';
import { getExplorationSummary, type ExplorationSummary } from '../gameplay/exploration';
import { CelebrationSystem } from '../world/CelebrationSystem';
import { DungeonSystem } from '../gameplay/DungeonSystem';
import { DungeonRenderer } from '../world/DungeonRenderer';

type CampfireResult = 'opened' | 'closed' | 'blocked';

/**
 * Owns the Gull, NPCs, quests, collectibles, camera rig, campfire and scenic
 * cruise. World construction is injected so this coordinator never builds
 * terrain or sky itself.
 */
export class GameplayCoordinator {
  readonly physics: AmphibiousPhysics;
  readonly vfx: VehicleVFX;
  readonly cameraRig: CameraRig;
  readonly autopilot = new ScenicAutopilot();
  readonly campfire: CampfireSystem;
  celebration!: CelebrationSystem;
  vehicle!: GullVehicleModel;
  paint!: PaintSystem;
  delivery!: DeliverySystem;
  shards!: StarShardSystem;
  challenges!: RingChallengeSystem;
  postcards!: PostcardSystem;
  npcs!: NPCSystem;
  economy!: EconomySystem;
  farm!: FarmSystem;
  decor!: DecorSystem;
  cooking!: CookingSystem;
  buff!: BuffSystem;
  homestead!: HomesteadSynergySystem;
  marketOrders!: MarketSpecialOrderSystem;
  bottles!: BottleQuestSystem;
  fishing!: FishingSystem;
  fishingRod!: FishingRodRenderer;
  companion!: CompanionSystem;
  homesteadProgress!: HomesteadProgressSystem;
  spiritCompanion!: SpiritCompanionRenderer;
  dungeon!: DungeonSystem;
  dungeonRenderer!: DungeonRenderer;

  private ctx: AppContext;
  private world: WorldCoordinator;
  private ui: UICoordinator | null = null;
  private lastRegion: string | null = null;
  private landmarkTimer = 0;
  private beaconCelebration = 0;
  private hundredPercentTimer = 0;
  private explorationTimer = 0;
  private explorationWasComplete = false;
  private lotusTimer = 12;
  private pendingMorningWeather: WeatherType | null = null;
  private time = 0;
  private bubbles: BubbleEntry[] = [];
  private tmpVehiclePos = new THREE.Vector3();
  private fishingProbe!: FishingWaterProbe;
  private visitVisualActive = false;
  private visitVisualNpcId: string | null = null;
  private tmpBiome = { sand: 0, meadow: 0, flowerSea: 0, valley: 0, snow: 0, road: 0 };

  constructor(ctx: AppContext, world: WorldCoordinator) {
    this.ctx = ctx;
    this.world = world;
    this.physics = new AmphibiousPhysics(world.terrain, world.water, ctx.events);
    this.autopilot.setObstacleProvider((x, z, out) => this.physics.queryObstacles(x, z, out));
    this.vfx = new VehicleVFX(world.terrain, world.water);
    ctx.engine.scene.add(this.vfx.group);
    this.cameraRig = new CameraRig(ctx.engine.camera, world.terrain, world.water, () => undefined);
    this.campfire = new CampfireSystem(ctx.engine.scene, world.terrain);
  }

  /** Stage 5: the Gull, five residents, quests and their feedback loops. */
  buildWorld(): void {
    const { engine, events, save } = this.ctx;
    this.vehicle = new GullVehicleModel();
    engine.scene.add(this.vehicle.root);
    this.paint = new PaintSystem(this.vehicle, events, save);
    this.economy = new EconomySystem(save, events, this.paint);
    this.dungeon = new DungeonSystem({ save, events });
    this.dungeonRenderer = new DungeonRenderer(() => this.dungeon.activeRun);
    this.farm = new FarmSystem(save, events, this.economy);
    this.companion = new CompanionSystem(save, events, this.economy);
    this.homesteadProgress = new HomesteadProgressSystem(save, events, this.economy);
    this.decor = new DecorSystem(save, events);
    this.cooking = new CookingSystem(save, events, this.economy);
    this.buff = new BuffSystem(save, events, this.cooking);
    this.homestead = new HomesteadSynergySystem(save, events, this.decor, () =>
      this.world.weatherSystem.weather,
    );
    this.marketOrders = new MarketSpecialOrderSystem(
      save,
      events,
      this.economy,
      this.cooking,
      this.homestead,
    );
    this.bottles = new BottleQuestSystem(save, events, this.economy, {
      timeOfDay: () => this.world.sky.timeOfDay,
      weather: () => this.world.weatherSystem.weather,
      isCampfireActive: () => this.campfire.isActive,
    });
    this.fishing = new FishingSystem(save, events, this.economy, {
      modifiers: {
        safeZoneBonus: () => this.buff.getModifier('fishingSafeZoneBonus'),
        rareWeightBonus: () =>
          this.buff.getModifier('rareFishWeightBonus') + this.homestead.getState().rareFishBonus,
        hiddenFishUnlocked: () => this.bottles.hiddenFishUnlocked,
      },
    });
    this.economy.setForecastProvider(() => this.homestead.canForecastWeather);
    this.farm.setModifiers({
      extraSeedDropChance: () => this.buff.getModifier('extraSeedDropChance'),
      interactRadiusBonus: () => this.buff.getModifier('walkInteractBonus'),
      harvestXpBonus: () => this.companion.harvestXpBonus() + this.homesteadProgress.harvestXpBonus,
      restRecoveryBonus: () => this.homesteadProgress.restRecoveryBonus,
      companionExtraCropChance: () => this.companion.harvestBonusChance(),
      companionExtraCropCount: () => this.companion.harvestBonusExtra(),
      companionSeedRefund: () => this.companion.harvestBonusRefundsSeed(),
    });
    this.economy.setArtisanBonusProvider(() => ({
      chance: this.companion.artisanBonusChance(),
      extra: this.companion.artisanBonusExtra(),
    }));
    // A stale meal buff that outlived its day is cleared before the first frame.
    this.buff.onNewDay(save.data.farm.day);
    this.fishingProbe = {
      waterSurface: (x, z, time) => this.world.water.getSurface(x, z, time),
      depthAt: (x, z, time) =>
        this.world.water.getDepth(x, z, this.world.terrain.getHeight(x, z), time),
    };
    this.farm.setWeather(this.world.weatherSystem.weather);
    this.world.buildFarm(this.physics, this.farm, this.decor);
    this.spiritCompanion = new SpiritCompanionRenderer(
      engine.scene,
      this.world.terrain,
      events,
      { getVisualState: () => this.companion.visualState() },
    );
    this.fishingRod = new FishingRodRenderer(engine.scene, this.world.water, events);
    this.delivery = new DeliverySystem(this.vehicle, this.vfx, events, save);
    this.shards = new StarShardSystem(engine.scene, this.world.terrain, this.world.water, events, save, this.vfx);
    this.challenges = new RingChallengeSystem(engine.scene, this.world.terrain, this.world.water, events, save);
    this.postcards = new PostcardSystem(events, save, this.world.terrain, this.world.water);
    this.npcs = new NPCSystem(engine.scene, this.world.terrain, events);
    this.celebration = new CelebrationSystem(engine.scene, this.world.terrain, events);
    this.explorationWasComplete = getExplorationSummary(save).complete;
    this.celebration.setUnlocked(this.explorationWasComplete);
    this.applyShardMilestones(this.shards.totalCollected);
    this.world.sceneDetails.setMailboxLetter(save.data.activeDeliveryId === 'sea_reply');
    this.syncFarmCargo();
    this.cameraRig.snap(this.physics.state);
    this.world.createContactShadows();
    this.world.createShadowCasters(this.vehicle, this.npcs);
    this.bindEvents();
    this.marketOrders.ensureForDay();
    this.homestead.refresh();
    this.restoreVisitForToday();
    this.applyBuffEffects(this.buff.activeBuff);
    this.emitRegion();
  }

  bindUI(ui: UICoordinator): void {
    this.ui = ui;
  }

  private applyShardMilestones(total: number): void {
    if (total >= 10) this.physics.setBoostCapacity(130);
    if (total >= 20) this.physics.setDriftThreshold(0.9);
    this.vfx.setStarTrailUnlocked(total >= 30);
  }

  private bindEvents(): void {
    const { events, engine } = this.ctx;
    events.on('splash', ({ strength }) => {
      const s = this.physics.state;
      const y = this.world.water.getSurface(s.position.x, s.position.z, this.time);
      this.vfx.burst(s.position.x, y + 0.2, s.position.z, strength, new THREE.Color(0xcdf6ff));
      this.vfx.splashRing(s.position.x, y, s.position.z, 0xe6fbff, 1.2, 0.6);
    });
    events.on('beacons-complete', () => {
      this.beaconCelebration = 20;
      engine.setBloom(0.52);
    });
    events.on('beacon-collected', ({ id }) => this.ctx.save.markBeacon(id));
    events.on('vehicle:impactShake', ({ strength }) => this.cameraRig.addShake(strength));
    events.on('npc:dialogueStart', ({ npcPos }) => {
      this.physics.setDialogueBrake(true);
      const s = this.physics.state;
      this.tmpVehiclePos.set(s.position.x, s.position.y, s.position.z);
      this.cameraRig.enterDialogueMode(npcPos, this.tmpVehiclePos);
    });
    events.on('npc:dialogueEnd', () => {
      this.physics.setDialogueBrake(false);
      this.cameraRig.exitDialogueMode();
    });
    events.on('bell:rung', () => {
      this.world.ambient.accelerateSnow(5);
      if (this.ctx.save.data.activeDeliveryId === 'snow_bell') {
        this.ctx.save.setBellRung(true);
        this.ui?.hud.showHint('铜钟悠远 · 雪顶的祝福已经顺风出发', 4.2);
      }
    });
    events.on('shard:collected', ({ totalCollected }) => {
      this.applyShardMilestones(totalCollected);
      this.physics.refillBoost(18);
    });
    events.on('challenge:ringPassed', () => this.physics.refillBoost(35));
    events.on('delivery:accepted', () => {
      this.world.sceneDetails.setMailboxLetter(this.ctx.save.data.activeDeliveryId === 'sea_reply');
    });
    events.on('delivery:completed', () => {
      this.world.sceneDetails.setMailboxLetter(this.ctx.save.data.activeDeliveryId === 'sea_reply');
    });

    // ---- v0.7 farm loop -------------------------------------------------
    events.on('weather-changed', ({ weather }) => {
      this.farm.setWeather(weather);
      this.homestead.setWeather(weather);
      if (weather === 'SUNSHOWER') {
        const count = this.farm.applyWeatherWatering(weather);
        if (count > 0) {
          this.ui?.hud.showHint(`狐狸太阳雨 · ${count} 块农田自动喝饱了水`, 4.2);
        }
      }
    });
    events.on('farm:shop-purchased', () => {
      this.farm.revision++;
      this.ctx.save.touch();
    });
    events.on('farm:order-accepted', () => this.syncFarmCargo());
    events.on('farm:order-completed', ({ coins, hearts, npcId }) => {
      const s = this.physics.state;
      this.vfx.goldenBurst(s.position.x, s.position.y + 1.3, s.position.z);
      this.vfx.splashRing(s.position.x, s.position.y + 0.12, s.position.z, 0xffe6a0, 1.5, 1.2);
      const name = NPC_FARM_PROFILES[npcId].name;
      this.ui?.hud.showHint(
        `农产订单完成 · ${name} 收下了心意 · +${coins} 晴风币 · ❤️ ${hearts} 星`,
        5.4,
      );
      this.syncFarmCargo();
    });
    events.on('farm:gift', ({ message }) => {
      this.ui?.hud.showHint(`❤️ 挚友回礼 · ${message}`, 6.5);
    });
    events.on('farm:harvested', ({ quality, extraQuantity, x, z }) => {
      const ground = this.world.terrain.getHeight(x, z);
      if (quality === 'gold' || extraQuantity > 0) {
        this.vfx.goldenBurst(x, ground + 1.15, z);
        this.vfx.splashRing(x, ground + 0.12, z, 0xffe6a0, 1.5, 1.15);
      } else if (quality === 'silver') {
        this.vfx.splashRing(x, ground + 0.1, z, 0xd7eef2, 1.05, 0.85);
      }
    });
    events.on('farm:day', () => {
      this.syncFarmCargo();
    });
    events.on('market:dayStarted', ({ day }) => {
      this.ui?.hud.showHint(
        `🎪 晴风市集日 · 第 ${day} 天 · NPC 订单报酬 2× · 种子与摆件 85 折`,
        7.2,
      );
      this.ctx.events.emit('farm:chime', { kind: 'shop' });
    });
    events.on('decor:placed', () => {
      this.farm.revision++;
      this.homestead.refresh();
      const state = this.homestead.getState();
      if (state.canForecastWeather) {
        this.ui?.hud.showHint(
          `迷你风向标 · 明日天气「${WEATHER_LABEL[this.farm.tomorrowWeather]}」`,
          4.2,
        );
      }
    });
    events.on('buff:changed', ({ activeBuff }) => {
      this.applyBuffEffects(activeBuff);
      if (activeBuff) {
        const s = this.physics.state;
        this.vfx.goldenBurst(s.position.x, s.position.y + 1.4, s.position.z);
        this.ui?.hud.showHint(`篝火料理 · ${activeBuff.label} · 持续到下一次入睡`, 4.6);
      }
    });
    events.on('cooking:crafted', ({ recipeId, firstTime }) => {
      const recipe = recipeById(recipeId);
      if (recipe && firstTime) {
        this.ui?.hud.showHint(`料理手账 · 第一次做成了「${recipe.name}」`, 3.8);
      }
    });
    events.on('homestead:visit_gift', ({ giftLabel, npcId }) => {
      const name = NPC_FARM_PROFILES[npcId].name;
      this.ui?.hud.showHint(`🏡 ${name} 的串门小礼物 · ${giftLabel}`, 5.2);
    });
    events.on('npc:visit_scheduled', (plan) => this.applyVisitPlan(plan));
    events.on('bottle:quest_completed', ({ stampName, totalStamps, rewards }) => {
      const unlock = rewards.recipeId
        ? ` · 解锁食谱「${recipeById(rewards.recipeId)?.name ?? rewards.recipeId}」`
        : rewards.decorId
          ? ` · 解锁隐藏摆件「${DECOR_ITEMS[rewards.decorId].name}」`
          : rewards.fishId
            ? ' · 隐藏鱼「霜羽游鱼」进入雪山近海鱼池'
            : '';
      this.ui?.hud.showHint(
        `🍾 漂流瓶线索完成 · 手账盖章「${stampName}」· ${totalStamps} / 5 枚纪念邮票${unlock}`,
        6.8,
      );
      const s = this.physics.state;
      this.vfx.goldenBurst(s.position.x, s.position.y + 1.2, s.position.z);
      this.ctx.events.emit('farm:chime', { kind: 'lotus' });
    });
    events.on('market:special_order_fulfilled', ({ rewardGold }) => {
      const s = this.physics.state;
      this.vfx.goldenBurst(s.position.x, s.position.y + 1.2, s.position.z);
      this.ui?.hud.showHint(`🎪 星风海鲜特单交付 · +${rewardGold} 晴风币`, 5.2);
    });
    events.on('fishing:escaped', () => {
      this.physics.setDialogueBrake(false);
      this.cameraRig.exitFishingMode();
      const message = this.fishing.escapeMessage || '鱼儿俏皮地摆尾游走了 · 随时可以再甩一竿';
      this.ui?.hud.showHint(message, 3.8);
    });
  }

  update(dt: number, time: number, atmLamp: number, visual: VehicleState = this.physics.state): void {
    this.time = time;
    const s = this.physics.state;
    this.npcs.update(dt, time, visual);
    this.shards.update(dt, time, s);
    const paused = this.ui?.isDrivingLocked ?? false;
    this.challenges.update(paused ? 0 : dt, s);
    this.delivery.update(dt, s, time);
    this.vehicle.update(dt, visual, atmLamp,
      visual.isBoosting);
    this.vfx.update(dt, visual, time);
    this.campfire.update(dt, time);
    this.celebration.update(dt, time);
    this.farm.update(dt);
    this.spiritCompanion.update(dt, time, this.ctx.save.data.quality === 'low');
    this.decor.update();
    this.fishing.update(dt);
    this.fishingRod.update(dt, time, visual, this.fishing);
    this.dungeonRenderer.update(dt, time, this.dungeon.activeRun !== null, this.ctx.save.data.quality === 'low');
    this.updateFarmCalendar();
    this.updateVisitVisuals();
    this.updateLotusChime(dt, s.position.x, s.position.z);
    this.updateBubbles();
    this.updateLandmarks(dt);
    this.updateExploration(dt);
    if (this.hundredPercentTimer > 0) {
      this.hundredPercentTimer -= dt;
      if (this.hundredPercentTimer <= 0) {
        this.ctx.engine.setBloom(DEBUG_TUNING.bloomStrength);
      }
    }
    if (this.beaconCelebration > 0) {
      this.beaconCelebration -= dt;
      if (this.beaconCelebration <= 0) this.ctx.engine.setBloom(DEBUG_TUNING.bloomStrength);
    }
    this.emitRegion();
  }

  private updateFarmCalendar(): void {
    if (this.ui?.dailySummary.isOpen) {
      // A sleeping summary owns the next dawn; discard any coincidental auto flag.
      this.world.sky.consumeNaturalDawn();
      return;
    }
    if (!this.world.sky.consumeNaturalDawn()) return;
    const summary = this.farm.processNewDay(this.world.weatherSystem.weather, 'natural');
    this.world.weatherSystem.setWeather(summary.todayWeather, false);
    this.farm.setWeather(summary.todayWeather);
    this.handleNewDay(summary.todayWeather, summary);
    this.syncFarmCargo();
    this.ui?.hud.showHint('新的一天开始了 · 农庄里的作物又长高了一些', 5.2);
  }

  private updateLotusChime(dt: number, x: number, z: number): void {
    this.lotusTimer -= dt;
    if (this.lotusTimer > 0) return;
    this.lotusTimer = 13 + Math.random() * 8;
    if (Math.hypot(x - FARM_LAYOUT.centerX, z - FARM_LAYOUT.centerZ) > 28) return;
    const hasLotus = this.farm.plots.some((plot) => plot.cropId === 'sky_lotus' && plot.mature);
    const hasWindchime = this.homestead.hasPlaced('drift_windchime');
    if (hasLotus || hasWindchime) this.ctx.events.emit('farm:chime', { kind: 'lotus' });
  }

  /** Used by the UI shop / journal to keep the roof basket truthful. */
  syncFarmCargo(): void {
    this.delivery?.setFarmCargo(this.economy?.ordersForActiveCargo ?? []);
  }

  /**
   * v0.9 new-day chain: buff expiry, daily specials, visit plan, windchime.
   * v1.4 adds 小穗晨露 (dew path auto-water) and the morning homestead notes.
   */
  private handleNewDay(weather: WeatherType, summary?: DailySummaryData): void {
    const day = this.farm.day;
    this.buff.onNewDay(day);
    this.homestead.setWeather(weather);
    this.homestead.scheduleVisit(day, weather);
    this.marketOrders.ensureForDay(day);
    this.applyBuffEffects(this.buff.activeBuff);
    const synergy = this.homestead.getState();
    if (synergy.autoWaterCount > 0) {
      const watered = this.farm.waterFromWindchime(synergy.autoWaterCount, day);
      if (watered > 0) {
        this.ui?.hud.showHint(
          `🎐 漂流风铃轻声响过 · 清晨替 ${watered} 块田浇好了水`,
          4.6,
        );
      }
    }
    const dewCount = this.companion.autoWaterCount();
    const companionWatered = dewCount > 0 ? this.farm.waterFromCompanion(dewCount, day) : 0;
    if (companionWatered > 0) {
      this.ui?.hud.showHint(
        `🌱 灵芽晨露 · 小穗替 ${companionWatered} 块田浇好了水`,
        4.6,
      );
    }
    if (summary) {
      summary.homesteadNotes ??= [];
      if ((summary.soilRecovered ?? 0) > 0) {
        summary.homesteadNotes.push(
          `风土记事 · ${summary.soilRecovered} 块休耕的田悄悄恢复了活力`,
        );
      }
      if (companionWatered > 0) {
        summary.homesteadNotes.push(`灵芽晨露 · 小穗替 ${companionWatered} 块田浇好了水`);
      }
      if (this.ctx.save.data.companion.satiety < 30) {
        summary.homesteadNotes.push('小穗有点饿了 · 去庄园手札喂它一份果实吧');
      }
    }
    if (synergy.canForecastWeather) {
      this.ui?.hud.showHint(
        `迷你风向标 · 今日「${WEATHER_LABEL[weather]}」 · 明日「${WEATHER_LABEL[this.farm.tomorrowWeather]}」`,
        4.8,
      );
    }
  }

  private applyBuffEffects(activeBuff: ActiveBuff | null): void {
    const sailing = activeBuff?.modifiers.sailingSpeedBonus ?? 0;
    const walking = activeBuff?.modifiers.walkInteractBonus ?? 0;
    this.physics.setSailingSpeedScale(1 + sailing);
    this.physics.setWalkSpeedScale(1 + walking);
  }

  private applyVisitPlan(plan: NpcVisitPlan | null): void {
    if (this.visitVisualNpcId && this.visitVisualNpcId !== plan?.npcId) {
      this.npcs.clearVisit(this.visitVisualNpcId);
      this.visitVisualActive = false;
      this.visitVisualNpcId = null;
    }
    if (!plan) {
      this.npcs.clearAllVisits();
      this.visitVisualActive = false;
      this.visitVisualNpcId = null;
      return;
    }
    if (plan.day !== this.farm.day) return;
    if (this.world.sky.timeOfDay === 'NIGHT') return;
    this.npcs.setVisit(plan.npcId, plan.targetX, plan.targetZ, plan.targetHeading);
    this.visitVisualActive = true;
    this.visitVisualNpcId = plan.npcId;
    const name = NPC_FARM_PROFILES[plan.npcId].name;
    this.ui?.hud.showHint(
      `🏡 ${name} 来庭院串门了 · ${plan.dialogue}`,
      6.2,
    );
  }

  private restoreVisitForToday(): void {
    const plan = this.ctx.save.data.homestead.plan;
    if (!plan || plan.day !== this.farm.day) {
      this.npcs.clearAllVisits();
      return;
    }
    this.applyVisitPlan(plan);
  }

  private updateVisitVisuals(): void {
    const plan = this.ctx.save.data.homestead.plan;
    const evening = this.world.sky.timeOfDay === 'NIGHT';
    if (!plan || plan.day !== this.farm.day || evening) {
      if (this.visitVisualActive && this.visitVisualNpcId) {
        this.npcs.clearVisit(this.visitVisualNpcId);
      }
      this.visitVisualActive = false;
      this.visitVisualNpcId = null;
      return;
    }
    if (!this.visitVisualActive || this.visitVisualNpcId !== plan.npcId) {
      this.applyVisitPlan(plan);
    }
  }

  claimVisitGift(npcId: NPCRuntime['id']): string {
    const plan = this.ctx.save.data.homestead.plan;
    if (!plan || plan.day !== this.farm.day || plan.npcId !== npcId) {
      return '今天的庭院里没有等待收礼的客人';
    }
    if (this.homestead.visitGiftClaimed) {
      return '礼物已经收过了 · 今天只聊聊海风吧';
    }
    const claimed = this.homestead.claimGift(this.farm.day);
    if (!claimed) return '这份小礼物已经放进木箱了';
    const [kind, rawId] = claimed.giftItem.split(':');
    if (kind === 'seed' && rawId) {
      this.economy.addSeed(rawId as CropId, 1);
    } else if (kind === 'crop' && rawId) {
      this.economy.addItem(rawId as CropId, 1);
    }
    return `${NPC_FARM_PROFILES[npcId].name} 送给你 ${claimed.giftLabel}`;
  }

  /** v0.9 photo hook: nearest landmark + current time for bottle clue 1. */
  recordPhotoCapture(): void {
    const s = this.physics.state;
    let nearest: { id: string; distance: number } | null = null;
    for (const spot of FAST_TRAVEL_SPOTS) {
      const distance = Math.hypot(spot.x - s.position.x, spot.z - s.position.z);
      if (!nearest || distance < nearest.distance) nearest = { id: spot.id, distance };
    }
    this.ctx.events.emit('photo:captured', {
      landmarkId: nearest && nearest.distance <= 58 ? nearest.id : '',
      timeOfDay: this.world.sky.timeOfDay,
      x: s.position.x,
      z: s.position.z,
    });
  }

  decorInventoryEntries(): {
    decorId: (typeof DECOR_IDS)[number];
    name: string;
    count: number;
    placed: number;
  }[] {
    return DECOR_IDS.map((decorId) => ({
      decorId,
      name: DECOR_ITEMS[decorId].name,
      count: this.decor.owns(decorId),
      placed: this.decor.placedCount(decorId),
    }));
  }

  sleepToMorning(): DailySummaryData {
    if (this.campfire.isActive) this.closeCampfire('守火待旦 · 农庄的灯还亮着');
    const summary = this.farm.processNewDay(this.world.weatherSystem.weather, 'sleep');
    this.pendingMorningWeather = summary.todayWeather;
    this.farm.setWeather(summary.todayWeather);
    this.handleNewDay(summary.todayWeather, summary);
    this.syncFarmCargo();
    return summary;
  }

  /** QA / DebugApi 的完整跨天流程：不清屏、不打开每日摘要，但会执行晨露与庄园清晨逻辑。 */
  advanceDayForDebug(weather: WeatherType, days = 1): DailySummaryData {
    let last: DailySummaryData | null = null;
    const count = Math.max(1, Math.floor(Number.isFinite(days) ? days : 1));
    for (let i = 0; i < count; i++) {
      const summary = this.farm.processNewDay(weather, 'natural');
      this.farm.setWeather(summary.todayWeather);
      this.handleNewDay(summary.todayWeather, summary);
      last = summary;
    }
    this.syncFarmCargo();
    if (!last) {
      return {
        day: this.farm.day,
        shippingLines: [],
        shippingTotal: 0,
        artisanLines: [],
        todayWeather: this.world.weatherSystem.weather,
        tomorrowWeather: this.farm.tomorrowWeather,
        matureCount: this.farm.matureCount,
        coinsAfter: this.farm.coins,
        source: 'natural',
      };
    }
    return last;
  }

  confirmMorning(): void {
    this.world.sky.setTime('DAWN');
    if (this.pendingMorningWeather) {
      this.world.weatherSystem.setWeather(this.pendingMorningWeather, false);
      this.farm.setWeather(this.pendingMorningWeather);
      this.pendingMorningWeather = null;
    }
    this.ctx.events.emit('farm:chime', { kind: 'morning' });
    this.ui?.hud.showHint('推门迎接清晨 · 鸟鸣落在农庄的露水上', 4.2);
  }

  private updateExploration(dt: number): void {
    this.explorationTimer -= dt;
    if (this.explorationTimer > 0) return;
    this.explorationTimer = 0.5;
    const summary = getExplorationSummary(this.ctx.save);
    this.celebration.setUnlocked(summary.complete);
    if (summary.complete && !this.explorationWasComplete) {
      this.explorationWasComplete = true;
      if (!this.ctx.save.data.hundredPercentCelebrated) {
        this.ctx.save.markHundredPercentCelebrated();
        this.startHundredPercentCelebration();
      }
    }
  }

  /** V5.4: golden star-rain finale at the camphor station, replayable from the journal. */
  startHundredPercentCelebration(): void {
    this.celebration.start();
    this.hundredPercentTimer = 18;
    this.ctx.engine.setBloom(0.5);
    this.world.sky.setTime('GOLDEN');
    this.npcs.celebrate(18);
    this.ctx.events.emit('celebration:started', { seconds: 18 });
    this.ui?.hud.showHint('晴风探索度 100% · 金色星雨为旅人落下，古樟风铃永久点亮', 8);
  }

  get isCelebrating(): boolean {
    return this.hundredPercentTimer > 0;
  }

  get exploration(): ExplorationSummary {
    return getExplorationSummary(this.ctx.save);
  }

  private updateBubbles(): void {
    if (!this.ui) return;
    const blocking = this.ui.isWorldPaused || this.campfire.isActive || this.ui.dialogue.isOpen;
    if (blocking) {
      this.ui.dialogue.updateBubbles(this.ctx.engine.camera, []);
      return;
    }
    this.bubbles.length = 0;
    this.npcs.collectBubbles(this.bubbles);
    const s = this.physics.state;
    const talk = this.npcs.nearestBubble(s.position.x, s.position.z);
    if (talk) {
      const hasEmote = this.bubbles.some((b) => b.kind === 'emote' && b.id.startsWith(`${talk.id}_`));
      if (!hasEmote) this.bubbles.push(talk);
    }
    this.ui.dialogue.updateBubbles(this.ctx.engine.camera, this.bubbles);
  }

  private updateLandmarks(dt: number): void {
    this.landmarkTimer -= dt;
    if (this.landmarkTimer > 0) return;
    this.landmarkTimer = 0.35;
    const s = this.physics.state;
    for (const spot of FAST_TRAVEL_SPOTS) {
      if (this.ctx.save.isLandmarkVisited(spot.id)) continue;
      const dist = Math.hypot(s.position.x - spot.x, s.position.z - spot.z);
      if (dist > spot.unlockRadius) continue;
      if (spot.skyIsland && s.position.y < 25) continue;
      if (this.ctx.save.markLandmark(spot.id)) {
        this.ctx.events.emit('landmark:unlocked', { id: spot.id, name: spot.name });
        this.ui?.hud.showHint(`航海图点亮 · 已标注「${spot.name}」，按 Tab 打开地图`, 4.2);
      }
    }
  }

  private emitRegion(): void {
    const region = this.physics.state.currentRegion;
    if (region === this.lastRegion) return;
    this.lastRegion = region;
    this.ctx.events.emit('region-changed', {
      region,
      name: REGION_LABEL[region],
      poetic: REGION_POETIC[region],
    });
  }

  /** v1.3: F-key at the Windisle Town clock tower rings the town bell. */
  ringTownBell(): void {
    const s = this.physics.state;
    this.world.town.ringBell();
    this.npcs.celebrate(2.6);
    this.ctx.events.emit('town:bell', { x: s.position.x, z: s.position.z });
    this.ctx.save.markLandmark('town');
    this.ui?.hud.showHint('晴风小镇 · 钟楼敲响整点的钟声，广场上的居民都笑着朝你挥手', 4.4);
  }

  handleHorn(): void {
    const s = this.physics.state;
    this.ctx.events.emit('horn', { x: s.position.x, z: s.position.z });
    this.vfx.horn(s.position.x, s.position.z);
    this.world.beacons.hornResonate(s.position.x, s.position.z);
    this.npcs.hornReact(s.position.x, s.position.z);
    this.world.companions.horn(s.position.x, s.position.z);
    this.world.tram.respondHorn(s.position.x, s.position.z);
    this.trySonarHorn();
    this.tryRainbowFarmSpray(s);
  }

  private tryRainbowFarmSpray(s: VehicleState): void {
    if (!this.economy.hasRainbowSpray) return;
    if (Math.abs(s.speed) > 16) return;
    if (!this.farm.isNearFarm(s.position.x, s.position.z, 26)) return;
    const watered = this.farm.waterAround(s.position.x, s.position.z, 8.5, 6);
    if (watered <= 0) return;
    this.vfx.splashRing(s.position.x, s.position.y + 0.2, s.position.z, 0x9fe8ff, 3.2, 1.4);
    this.ui?.hud.showHint(`彩虹洒水喷雾 · 海鸥号鸣笛浇湿了 ${watered} 块农田`, 4.4);
  }

  private trySonarHorn(): void {
    if (!this.ctx.save.data.sonarHornUnlocked) return;
    const s = this.physics.state;
    const shard = this.shards.nearestUncollected(s.position.x, s.position.z);
    const beacon = this.world.beacons.nearestUncollected(s.position.x, s.position.z);
    let target: { x: number; z: number; label: string; distance: number } | null = null;
    if (shard && (!beacon || shard.distance <= beacon.distance)) target = shard;
    else if (beacon) target = { x: beacon.x, z: beacon.z, label: beacon.name, distance: beacon.distance };
    if (!target) return;
    this.vfx.sonar(s.position.x, s.position.y + 1.3, s.position.z, target.x, target.z);
    this.ctx.events.emit('sonar:pulse', {
      targetX: target.x,
      targetZ: target.z,
      label: target.label,
    });
    this.ui?.hud.showHint(`声呐鸣笛 · 柔光指向最近的「${target.label}」`, 3.0);
  }

  tryInteract(): void {
    const s = this.physics.state;
    const slow = Math.abs(s.speed) < 3;
    const radiusBonus = this.farm.interactRadiusBonus;
    if (this.farm.isNearFarm(s.position.x, s.position.z) && slow) {
      if (this.farm.isNearRestSign(s.position.x, s.position.z, radiusBonus)) {
        this.ui?.requestFarmSleep();
        return;
      }
      if (this.farm.isNearShippingBin(s.position.x, s.position.z, radiusBonus)) {
        this.ui?.openFarmShipping();
        return;
      }
      if (this.farm.isNearWell(s.position.x, s.position.z, radiusBonus)) {
        this.ctx.events.emit('farm:water', {
          x: FARM_LAYOUT.well.x,
          y: 0,
          z: FARM_LAYOUT.well.z,
        });
        this.ui?.hud.showHint('青石水井 · 洒水壶已经蓄满清泉，随时可以去照料农田', 4);
        return;
      }
      if (
        Math.hypot(
          s.position.x - FARM_LAYOUT.artisanTable.x,
          s.position.z - FARM_LAYOUT.artisanTable.z,
        ) < 4.4 * (1 + radiusBonus)
      ) {
        this.ui?.openWorkshopCooking();
        return;
      }
      const entry = this.farm.canEnterFarm(s);
      if (entry.ok) {
        this.ui?.enterFarmMode();
        return;
      }
    }
    if (this.world.dungeonEntrance.isNearEntrance(s.position.x, s.position.z, s.position.y, s.speed, s.mode)) {
      if (this.autopilot.active) this.stopAutopilot(false);
      if (this.campfire.isActive) this.closeCampfire('营地收起 · 去听一听回廊的潮声');
      this.ui?.openDungeonEntry();
      return;
    }
    // v1.3: standing at the clock tower's front step rings the town bell
    // before nearby residents can claim the F prompt.
    if (this.world.town.isNearClock(s.position.x, s.position.z, s.position.y)) {
      this.ringTownBell();
      return;
    }
    const npc = this.npcs.nearestInteractable(s.position.x, s.position.z);
    if (npc) {
      this.openDialogue(npc);
      return;
    }
    const vane = this.homestead.anchorFor('mini_windmill');
    if (vane && Math.hypot(vane.x - s.position.x, vane.z - s.position.z) < 4.2) {
      this.ui?.hud.showHint(
        `迷你风向标 · 今日「${WEATHER_LABEL[this.world.weatherSystem.weather]}」 · 明日「${WEATHER_LABEL[this.farm.tomorrowWeather]}」`,
        4.6,
      );
      return;
    }
    if (this.fishing.promptFor(s)) {
      this.startFishing();
      return;
    }
    const chime = this.world.skyIsland.chimePosition;
    const chimeDist = Math.hypot(chime.x - s.position.x, chime.z - s.position.z);
    if (chimeDist < 4.2 && Math.abs(chime.y - s.position.y) < 5.5) {
      this.world.skyIsland.ringChime();
      this.ui?.hud.showHint('天空纪念风铃 · 整片风屿都在风里轻轻回响', 3.4);
      return;
    }
    const bell = this.world.sceneDetails.bellPosition;
    const bellDist = Math.hypot(bell.x - s.position.x, bell.z - s.position.z);
    if (bellDist < 3.4) {
      this.world.sceneDetails.ringBell();
      return;
    }
    const mail = this.world.sceneDetails.mailboxPosition;
    const mailDist = Math.hypot(mail.x - s.position.x, mail.z - s.position.z);
    if (mailDist < 4.6) {
      this.tryMailbox();
      return;
    }
    this.ui?.hud.showHint('风里暂时没有可交谈的人 · 去溪谷、浅海栈道或孤岛码头甩一竿吧', 3.2);
  }

  get fishingPrompt(): string | null {
    if (this.fishing.isActive || this.fishing.isOverlay || this.campfire.isActive) return null;
    if (this.autopilot.active) return null;
    if (this.nearestNpcName() !== '') return null;
    return this.fishing.promptFor(this.physics.state);
  }

  get isFishing(): boolean {
    return this.fishing.isActive || this.fishing.isOverlay;
  }

  startFishing(): boolean {
    const s = this.physics.state;
    if (this.fishing.isActive) return false;
    if (this.nearestNpcName() !== '') {
      this.ui?.hud.showHint('先和身边的人聊两句，再回来甩竿吧', 3);
      return false;
    }
    if (this.autopilot.active) this.stopAutopilot(false);
    if (this.campfire.isActive) this.closeCampfire('营地收起 · 去水边甩一竿');
    const context = this.fishing.beginCast(
      s,
      this.world.weatherSystem.weather,
      this.world.sky.timeOfDay,
      this.fishingProbe,
      this.time,
    );
    if (!context || !this.fishing.castPoint) return false;
    this.physics.setDialogueBrake(true);
    this.tmpVehiclePos.set(s.position.x, s.position.y, s.position.z);
    const cast = this.fishing.castPoint;
    const castPos = new THREE.Vector3(cast.x, cast.y, cast.z);
    this.cameraRig.enterFishingMode(this.tmpVehiclePos, castPos);
    this.ui?.hud.showHint(`抛竿 · ${context.targetName} · 静候红白浮漂`, 4.2);
    return true;
  }

  finishFishing(): void {
    if (this.fishing.isActive) this.fishing.cancel();
    this.fishing.dismissResult();
    this.physics.setDialogueBrake(false);
    this.cameraRig.exitFishingMode();
    this.ui?.hud.showHint('收竿 · 海风把鱼线轻轻吹回来了', 3);
  }

  /** v0.9 E-key convenience: the workshop smoking rack opens the full recipe panel. */
  tryOpenCookingAtWorkshop(): boolean {
    const s = this.physics.state;
    if (s.mode !== 'LAND' || Math.abs(s.speed) > 3) return false;
    const distance = Math.hypot(
      s.position.x - FARM_LAYOUT.artisanTable.x,
      s.position.z - FARM_LAYOUT.artisanTable.z,
    );
    if (distance > 4.4 * (1 + this.farm.interactRadiusBonus)) return false;
    this.ui?.openWorkshopCooking();
    return true;
  }

  private tryMailbox(): void {
    if (this.delivery.isActive('sea_reply')) {
      this.delivery.complete('sea_reply');
      this.world.sceneDetails.setMailboxLetter(false);
      return;
    }
    if (this.economy.activeOrder) {
      this.ui?.hud.showHint('车顶的农产篮已经装好了 · 去把心意送给居民吧', 3.6);
      return;
    }
    const pendingOrder = this.economy.todaysOrders.some((order) => !order.accepted && !order.completed);
    if (pendingOrder) {
      const result = this.economy.acceptFirstOrder();
      if (result.ok) {
        this.ui?.hud.showHint(`红色邮筒 · ${result.message}`, 5);
        this.syncFarmCargo();
        return;
      }
    }
    if (this.delivery.isCompleted('sea_reply')) {
      this.ui?.hud.showHint('红色邮筒里只剩下一点海风的味道', 2.8);
      return;
    }
    if (this.ctx.save.data.activeDeliveryId) {
      this.ui?.hud.showHint('邮筒静静地等着属于它的那封信', 2.8);
      return;
    }
    this.ui?.hud.showHint('红色邮筒 · 风之邮差与今日农产订单的收发点', 2.8);
  }

  private openDialogue(npc: NPCRuntime): void {
    if (!this.ui) return;
    const context: DialogueContext = {
      activeDeliveryId: this.ctx.save.data.activeDeliveryId,
      completedDeliveries: [...this.ctx.save.data.completedDeliveries],
      bellRungForQuest2: this.ctx.save.data.bellRungForQuest2,
      shardCount: this.shards.totalCollected,
      postcardCount: this.postcards.unlockedCount,
    };
    const pages = buildDialogue(npc.id, context);
    this.injectFarmDialogue(npc, pages);
    this.npcs.startDialogue(npc);
    if (this.ctx.save.markNpcMet(npc.id)) {
      this.ctx.events.emit('npc:met', { npcId: npc.id, npcName: npc.name });
    }
    this.ui.dialogue.open(
      npc.name,
      npc.subtitle,
      pages,
      (action, payload) => this.handleDialogueAction(action, payload),
      npc.id,
    );
  }

  private injectFarmDialogue(npc: NPCRuntime, pages: DialoguePage[]): void {
    const appendChoice = (
      choice: NonNullable<DialoguePage['choices']>[number],
      fallbackText: string,
      emote: DialoguePage['emote'] = 'happy',
    ): void => {
      const last = pages[pages.length - 1];
      if (last?.choices?.length) {
        last.choices = [...last.choices, choice];
        return;
      }
      pages.push({
        speaker: npc.name,
        text: fallbackText,
        emote,
        choices: [choice, { label: '挥手告别', action: 'CLOSE' }],
      });
    };

    const order = this.economy.orderForNpc(npc.id);
    if (order?.accepted && !order.completed) {
      const have = this.economy.countItem(order.itemId);
      if (have >= order.quantity) {
        appendChoice(
          {
            label: `交付农产订单 · ${this.economy.getItemName(order.itemId)} ×${order.quantity}`,
            action: 'DELIVER_FARM_ORDER',
            payload: npc.id,
          },
          `${NPC_FARM_PROFILES[npc.id].greeting} 这篮农产闻起来像刚晒过太阳。`,
          'love',
        );
      }
    }

    // v0.9: a themed homestead corner invites one resident over for tea.
    const plan = this.ctx.save.data.homestead.plan;
    const visiting =
      plan &&
      plan.day === this.farm.day &&
      plan.npcId === npc.id &&
      this.world.sky.timeOfDay !== 'NIGHT';
    if (visiting) {
      if (this.homestead.visitGiftClaimed) {
        pages.push({
          speaker: npc.name,
          text: `${plan.dialogue} 野餐垫上的茶还温着，今天已经收过你的回礼了。`,
          emote: 'happy',
        });
      } else {
        appendChoice(
          {
            label: `🏡 收下串门小礼物 · ${plan.giftLabel}`,
            action: 'CLAIM_VISIT_GIFT',
            payload: npc.id,
          },
          plan.dialogue,
          'love',
        );
      }
    }

    if (npc.id === 'aoi') {
      appendChoice(
        { label: '🌻 逛逛种子与农庄工坊', action: 'OPEN_FARM_SHOP' },
        '你要看看花海边的种子和小工坊吗？新到的天空星铃花种子，正躺在暖木抽屉里。',
        'happy',
      );
    }
  }

  private deliverFarmOrder(npcId: NPCRuntime['id']): void {
    const result = this.economy.deliverOrderForNpc(npcId);
    if (!result.ok) {
      this.ui?.hud.showHint(result.message, 4);
      return;
    }
    this.npcs.celebrate(2.4);
    this.ui?.hud.showHint(result.message, 5);
    this.syncFarmCargo();
  }

  finishDialogue(): void {
    this.npcs.endDialogue();
    this.world.sceneDetails.setMailboxLetter(this.ctx.save.data.activeDeliveryId === 'sea_reply');
  }

  private handleDialogueAction(action: string | undefined, payload: string | undefined): void {
    switch (action) {
      case 'ACCEPT_DELIVERY':
        if (payload && !this.delivery.accept(payload)) {
          this.ui?.hud.showHint('这段委托暂时无法接取', 2.4);
        }
        break;
      case 'COMPLETE_DELIVERY':
        if (payload) this.completeDelivery(payload);
        break;
      case 'CYCLE_TIME':
        this.world.sky.nextTime();
        break;
      case 'CYCLE_WEATHER':
        this.world.weatherSystem.next();
        break;
      case 'RING_BELL':
        this.world.sceneDetails.ringBell();
        break;
      case 'OPEN_FARM_SHOP':
        this.ui?.openShop();
        break;
      case 'DELIVER_FARM_ORDER':
        if (payload) this.deliverFarmOrder(payload as NPCRuntime['id']);
        break;
      case 'CLAIM_VISIT_GIFT':
        if (payload) {
          const message = this.claimVisitGift(payload as NPCRuntime['id']);
          this.ui?.hud.showHint(message, 5.2);
        }
        break;
      case 'SLEEP_TO_MORNING':
        this.ui?.requestFarmSleep();
        break;
      case 'START_CHALLENGE':
        if (payload) this.ui?.hud.showHint('去起点花环处穿过它，就能开始这段风景挑战', 3.2);
        break;
      default:
        break;
    }
    this.world.sceneDetails.setMailboxLetter(this.ctx.save.data.activeDeliveryId === 'sea_reply');
  }

  private completeDelivery(questId: string): void {
    if (questId === 'snow_bell' && !this.ctx.save.data.bellRungForQuest2) {
      this.ui?.hud.showHint('先按 F 敲响山顶的铜钟，再把祝福送去灯塔', 3.4);
      return;
    }
    if (!this.delivery.complete(questId)) {
      this.ui?.hud.showHint('这份委托还没有送到正确的收件人手里', 2.6);
    }
  }

  nearestNpcName(): string {
    const s = this.physics.state;
    const npc = this.npcs.nearestInteractable(s.position.x, s.position.z);
    return npc?.name ?? '';
  }

  toggleCampfire(): CampfireResult {
    if (this.campfire.isActive) {
      this.closeCampfire('收好营地 · 继续沿着风的方向出发');
      return 'closed';
    }
    const check = this.campfire.canOpen(this.physics.state);
    if (!check.ok) {
      this.ui?.hud.showHint(check.reason, 3.2);
      return 'blocked';
    }
    if (this.autopilot.active) this.stopAutopilot(false);
    this.campfire.open(this.physics.state);
    this.physics.setDialogueBrake(true);
    const s = this.physics.state;
    const focus = this.campfire.center
      .clone()
      .lerp(new THREE.Vector3(s.position.x, this.campfire.center.y, s.position.z), 0.38);
    this.world.companions.setCampfireSpot(this.campfire.center.x, this.campfire.center.z);
    this.cameraRig.enterCampfire(focus);
    this.ctx.audio.setCampfire(true);
    this.ctx.events.emit('campfire:toggle', { active: true });
    this.ui?.hud.showHint('篝火露营 · 世界仍在流动 · 点底部胶囊可 12× 延时看日落', 5.2);
    return 'opened';
  }

  closeCampfire(message = '篝火收好了 · 风继续吹'): void {
    if (!this.campfire.isActive) return;
    this.campfire.close();
    this.world.companions.clearCampfireSpot();
    this.physics.setDialogueBrake(false);
    this.cameraRig.exitCampfire();
    this.ctx.audio.setCampfire(false);
    this.ctx.events.emit('campfire:toggle', { active: false });
    this.ui?.hud.showHint(message, 3.2);
  }

  toggleAutopilot(): boolean {
    if (this.autopilot.active) {
      this.stopAutopilot(true);
      return false;
    }
    if (this.physics.state.mode === 'GLIDING') {
      this.ui?.hud.showHint('先收起滑翔翼落到地面，再交给风景巡游', 3);
      return false;
    }
    if (this.campfire.isActive) this.closeCampfire('营地收起 · 开始风景巡游');
    this.autopilot.start(this.physics.state);
    this.cameraRig.setScenic(true);
    this.ctx.events.emit('autopilot:toggle', { active: true });
    this.ctx.events.emit('autopilot:route', {
      route: this.autopilot.routeId,
      name: this.autopilot.routeName,
    });
    this.ui?.hud.showHint(
      `风景自动巡游 · ${this.autopilot.routeName} · 按 U 或方向键接管`,
      5,
    );
    return true;
  }

  cycleAutopilotRoute(): string {
    if (!this.autopilot.active) return this.autopilot.routeName;
    const name = this.autopilot.cycleRoute(this.physics.state);
    this.ctx.events.emit('autopilot:route', {
      route: this.autopilot.routeId,
      name,
    });
    this.ui?.hud.showHint(`巡游路线 · ${name} · 海鸥号正在重新对准风景`, 3.6);
    return name;
  }

  stopAutopilot(announce: boolean): void {
    if (!this.autopilot.active) return;
    this.autopilot.stop();
    this.cameraRig.setScenic(false);
    this.ctx.events.emit('autopilot:toggle', { active: false });
    if (announce) this.ui?.hud.showHint('方向盘回到你手里 · 风继续往前', 3);
  }

  teleportToLandmark(id: string): boolean {
    const spot = FAST_TRAVEL_SPOTS.find((s) => s.id === id);
    if (!spot || !this.ctx.save.isLandmarkVisited(id)) return false;
    this.stopAutopilot(false);
    if (this.campfire.isActive) this.closeCampfire('营地收起 · 随风启程');
    const y = spot.skyIsland
      ? this.world.skyIsland.topY + VEHICLE.rideHeight
      : this.world.terrain.getHeight(spot.x, spot.z) + VEHICLE.rideHeight;
    this.physics.teleport(spot.x, y, spot.z, 'LAND');
    this.physics.state.currentRegion = spot.region;
    this.lastRegion = null;
    this.cameraRig.snap(this.physics.state);
    this.emitRegion();
    this.ui?.hud.showHint(`随风抵达 · ${spot.name} · ${spot.subtitle}`, 3.6);
    return true;
  }

  refreshRegion(): void {
    this.emitRegion();
  }

  get isCamping(): boolean {
    return this.campfire.isActive;
  }

  get playerDebug(): Record<string, unknown> {
    const s = this.physics.state;
    return {
      x: Number(s.position.x.toFixed(1)),
      y: Number(s.position.y.toFixed(2)),
      z: Number(s.position.z.toFixed(1)),
      mode: s.mode,
      speed: Number(s.speed.toFixed(2)),
      boost: Number(s.boost.toFixed(1)),
      capacity: s.boostCapacity,
      drifting: s.drifting,
      miniTurbo: Number(s.miniTurbo.toFixed(2)),
      altitude: Number(s.altitude.toFixed(2)),
      gliderMorph: Number(s.gliderMorph.toFixed(2)),
      gliderBank: Number(s.gliderBank.toFixed(2)),
      thermalLift: s.thermalLift,
      region: s.currentRegion,
    };
  }

  get surfaceDebug(): string {
    const s = this.physics.state;
    this.world.terrain.getBiomeWeights(
      s.position.x,
      s.position.z,
      s.position.y - 0.86,
      this.tmpBiome,
    );
    return JSON.stringify(this.tmpBiome);
  }

  get questIds(): string[] {
    return DELIVERY_QUESTS.map((q) => q.id);
  }
}
