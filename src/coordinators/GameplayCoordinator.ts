import * as THREE from 'three';
import { DELIVERY_QUESTS } from '../config/v02Config';
import { FAST_TRAVEL_SPOTS } from '../config/v04Config';
import { VEHICLE } from '../config/vehicleConfig';
import { DEBUG_TUNING } from '../config/worldConfig';
import { REGION_LABEL, REGION_POETIC } from '../core/utils';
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
import type { BubbleEntry, DialogueContext, NPCRuntime } from '../npc/NPCTypes';
import { PaintSystem } from '../gameplay/PaintSystem';
import { DeliverySystem } from '../gameplay/DeliverySystem';
import { RingChallengeSystem } from '../gameplay/RingChallengeSystem';
import { StarShardSystem } from '../gameplay/StarShardSystem';
import { PostcardSystem } from '../gameplay/PostcardSystem';
import { CampfireSystem } from '../gameplay/CampfireSystem';
import { getExplorationSummary, type ExplorationSummary } from '../gameplay/exploration';
import { CelebrationSystem } from '../world/CelebrationSystem';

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

  private ctx: AppContext;
  private world: WorldCoordinator;
  private ui: UICoordinator | null = null;
  private lastRegion: string | null = null;
  private landmarkTimer = 0;
  private beaconCelebration = 0;
  private hundredPercentTimer = 0;
  private explorationTimer = 0;
  private explorationWasComplete = false;
  private time = 0;
  private bubbles: BubbleEntry[] = [];
  private tmpVehiclePos = new THREE.Vector3();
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
    this.cameraRig.snap(this.physics.state);
    this.world.createContactShadows();
    this.world.createShadowCasters(this.vehicle, this.npcs);
    this.bindEvents();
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
  }

  update(dt: number, time: number, atmLamp: number): void {
    this.time = time;
    const s = this.physics.state;
    this.npcs.update(dt, time, s);
    this.shards.update(dt, time, s);
    const paused = this.ui?.isDrivingLocked ?? false;
    this.challenges.update(paused ? 0 : dt, s);
    this.delivery.update(dt, s, time);
    this.vehicle.update(dt, s, atmLamp, s.isBoosting);
    this.vfx.update(dt, s, time);
    this.campfire.update(dt, time);
    this.celebration.update(dt, time);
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

  handleHorn(): void {
    const s = this.physics.state;
    this.ctx.events.emit('horn', { x: s.position.x, z: s.position.z });
    this.vfx.horn(s.position.x, s.position.z);
    this.world.beacons.hornResonate(s.position.x, s.position.z);
    this.npcs.hornReact(s.position.x, s.position.z);
    this.world.companions.horn(s.position.x, s.position.z);
    this.world.tram.respondHorn(s.position.x, s.position.z);
    this.trySonarHorn();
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
    const npc = this.npcs.nearestInteractable(s.position.x, s.position.z);
    if (npc) {
      this.openDialogue(npc);
      return;
    }
    this.ui?.hud.showHint('风里暂时没有可交谈的人 · 去花海、溪谷或云顶看看', 2.8);
  }

  private tryMailbox(): void {
    if (this.delivery.isActive('sea_reply')) {
      this.delivery.complete('sea_reply');
      this.world.sceneDetails.setMailboxLetter(false);
      return;
    }
    if (this.delivery.isCompleted('sea_reply')) {
      this.ui?.hud.showHint('红色邮筒里只剩下一点海风的味道', 2.8);
      return;
    }
    if (this.ctx.save.data.activeDeliveryId) {
      this.ui?.hud.showHint('邮筒静静地等着属于它的那封信', 2.8);
      return;
    }
    this.ui?.hud.showHint('红色邮筒 · 风之邮差的收发点', 2.8);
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
