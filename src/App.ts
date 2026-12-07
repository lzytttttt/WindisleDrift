import * as THREE from 'three';
import { DEBUG_TUNING } from './config/worldConfig';
import { DELIVERY_QUESTS } from './config/v02Config';
import { SoundscapeEngine } from './audio/SoundscapeEngine';
import { Engine } from './core/Engine';
import { EventBus } from './core/EventBus';
import { GameLoop } from './core/GameLoop';
import { InputManager } from './core/InputManager';
import { CameraRig } from './core/CameraRig';
import { EMPTY_INPUT } from './core/types';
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
import { SceneDetailsBuilder } from './world/SceneDetailsBuilder';
import { SnowTrackSystem } from './world/SnowTrackSystem';
import { WildlifeVFX } from './world/WildlifeVFX';
import { NPCSystem } from './npc/NPCSystem';
import { buildDialogue } from './npc/NPCDialogueData';
import type { BubbleEntry, DialogueContext, NPCRuntime } from './npc/NPCTypes';
import { AmphibiousPhysics } from './vehicle/AmphibiousPhysics';
import { GullVehicleModel } from './vehicle/GullVehicleModel';
import { VehicleVFX } from './vehicle/VehicleVFX';
import { PaintSystem } from './gameplay/PaintSystem';
import { DeliverySystem } from './gameplay/DeliverySystem';
import { RingChallengeSystem } from './gameplay/RingChallengeSystem';
import { StarShardSystem } from './gameplay/StarShardSystem';
import { PostcardSystem } from './gameplay/PostcardSystem';
import { HudOverlay } from './ui/HudOverlay';
import { PhotoModeUI } from './ui/PhotoModeUI';
import { DebugPanel } from './ui/DebugPanel';
import { DialogueUI } from './ui/DialogueUI';
import { TravelJournalUI } from './ui/TravelJournalUI';
import { SaveManager } from './utils/SaveManager';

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
  private sceneDetails: SceneDetailsBuilder;
  private snowTracks: SnowTrackSystem;
  private wildlife: WildlifeVFX;
  private npcs: NPCSystem;
  private paint: PaintSystem;
  private delivery: DeliverySystem;
  private challenges: RingChallengeSystem;
  private shards: StarShardSystem;
  private postcards: PostcardSystem;
  private dialogue: DialogueUI;
  private journal: TravelJournalUI;
  private save: SaveManager;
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
  private bubbles: BubbleEntry[] = [];
  private tmpVehiclePos = new THREE.Vector3();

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
    this.save = new SaveManager();

    this.landmarks = new LandmarksBuilder(this.engine.scene, this.terrain, this.water, this.physics);
    this.sceneDetails = new SceneDetailsBuilder(
      this.engine.scene,
      this.terrain,
      this.water,
      this.physics,
      this.events,
    );
    this.grass = new GrassSystem(this.engine.scene, this.terrain);
    this.flowers = new FlowerSeaSystem(this.engine.scene, this.terrain);
    const tScatter = performance.now();
    this.beacons = new BeaconSystem(this.engine.scene, this.terrain, this.water, this.events, this.vfx);
    this.beacons.restore(this.save.data.activatedBeacons.map((id) => Number(id)));
    this.ambient = new AmbientLife(this.engine.scene, this.terrain, this.landmarks);
    this.snowTracks = new SnowTrackSystem(this.engine.scene, this.terrain);
    this.wildlife = new WildlifeVFX(this.engine.scene, this.terrain, this.water, this.vfx);

    this.paint = new PaintSystem(this.vehicle, this.events, this.save);
    this.delivery = new DeliverySystem(this.vehicle, this.vfx, this.events, this.save);
    this.shards = new StarShardSystem(this.engine.scene, this.terrain, this.water, this.events, this.save, this.vfx);
    this.challenges = new RingChallengeSystem(this.engine.scene, this.terrain, this.water, this.events, this.save);
    this.postcards = new PostcardSystem(this.events, this.save, this.terrain, this.water);
    this.npcs = new NPCSystem(this.engine.scene, this.terrain, this.events);
    this.applyShardMilestones(this.shards.totalCollected);
    this.sceneDetails.setMailboxLetter(this.save.data.activeDeliveryId === 'sea_reply');

    this.cameraRig = new CameraRig(this.engine.camera, this.terrain, this.water, () => undefined);
    this.cameraRig.snap(this.physics.state);

    this.dialogue = new DialogueUI();
    this.dialogue.setTypeSound(() => this.audio.playDialogueBlip());
    this.dialogue.setCloseHandler(() => this.finishDialogue());
    this.journal = new TravelJournalUI(
      this.events,
      this.save,
      this.delivery,
      this.paint,
      this.shards,
      this.challenges,
      this.postcards,
    );
    this.hud = new HudOverlay(this.events);
    this.hud.setBeaconProgress(this.beacons.progress, this.beacons.total);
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
        if (this.photoMode || this.contextLost || this.journal.isOpen) return;
        const input = this.dialogue.isOpen ? EMPTY_INPUT : this.input.getDriveInput();
        this.physics.update(dt, input, this.time);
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
    this.events.emit('hint', { text: 'W A S D 驾驶 · 按 F 与朋友交谈 · 按 G 翻开旅行手账', duration: 6.5 });
  }

  private applyShardMilestones(total: number): void {
    if (total >= 10) this.physics.setBoostCapacity(130);
    if (total >= 20) this.physics.setDriftThreshold(0.9);
    this.vfx.setStarTrailUnlocked(total >= 30);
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
    this.events.on('beacon-collected', ({ id }) => this.save.markBeacon(id));
    this.events.on('vehicle:impactShake', ({ strength }) => this.cameraRig.addShake(strength));
    this.events.on('npc:dialogueStart', ({ npcPos }) => {
      this.physics.setDialogueBrake(true);
      this.tmpVehiclePos.set(
        this.physics.state.position.x,
        this.physics.state.position.y,
        this.physics.state.position.z,
      );
      this.cameraRig.enterDialogueMode(npcPos, this.tmpVehiclePos);
    });
    this.events.on('npc:dialogueEnd', () => {
      this.physics.setDialogueBrake(false);
      this.cameraRig.exitDialogueMode();
    });
    this.events.on('bell:rung', () => {
      this.ambient.accelerateSnow(5);
      if (this.save.data.activeDeliveryId === 'snow_bell') {
        this.save.setBellRung(true);
        this.hud.showHint('铜钟悠远 · 雪顶的祝福已经顺风出发', 4.2);
      }
    });
    this.events.on('shard:collected', ({ totalCollected }) => {
      this.applyShardMilestones(totalCollected);
      this.physics.refillBoost(18);
    });
    this.events.on('challenge:ringPassed', () => this.physics.refillBoost(35));
    this.events.on('delivery:accepted', () => {
      this.sceneDetails.setMailboxLetter(this.save.data.activeDeliveryId === 'sea_reply');
    });
    this.events.on('delivery:completed', () => {
      this.sceneDetails.setMailboxLetter(this.save.data.activeDeliveryId === 'sea_reply');
    });
    this.events.on('postcard:unlocked', () => {
      // TravelJournalUI owns the stamp toast; nothing else to do here.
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

  private updateBubbles(): void {
    if (this.dialogue.isOpen || this.journal.isOpen || this.photoMode) {
      this.dialogue.updateBubbles(this.engine.camera, []);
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
    this.dialogue.updateBubbles(this.engine.camera, this.bubbles);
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
    if (active && (this.dialogue.isOpen || this.journal.isOpen)) return;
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
    this.tmpVehiclePos.set(
      this.physics.state.position.x,
      this.physics.state.position.y,
      this.physics.state.position.z,
    );
    this.postcards.capture(this.engine.camera, this.tmpVehiclePos);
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
    if (this.dialogue.isOpen) {
      if (
        this.input.consume('KeyF') ||
        this.input.consume('Enter') ||
        this.input.consume('Space')
      ) {
        this.dialogue.advance();
      }
      return;
    }
    if (this.journal.isOpen) {
      if (this.input.consume('KeyG')) this.journal.close();
      return;
    }
    if (this.photoMode) {
      if (this.input.consume('KeyP')) this.setPhotoMode(false);
      if (this.input.consume('KeyH')) this.hud.toggleHidden();
      if (this.input.consume('KeyM')) {
        const muted = this.audio.toggleMute();
        this.hud.showHint(muted ? '已静音 · 海风暂时停在画面里' : '声音回来了', 2.0);
        this.events.emit('mute-changed', { muted });
      }
      if (this.input.consume('KeyT')) this.sky.nextTime();
      if (this.input.consume('Backquote')) this.debug.toggle();
      return;
    }
    if (this.input.consume('KeyE')) {
      const s = this.physics.state;
      this.events.emit('horn', { x: s.position.x, z: s.position.z });
      this.vfx.horn(s.position.x, s.position.z);
      this.beacons.hornResonate(s.position.x, s.position.z);
      this.npcs.hornReact(s.position.x, s.position.z);
      this.trySonarHorn();
    }
    if (this.input.consume('KeyF')) this.tryInteract();
    if (this.input.consume('KeyG')) this.journal.toggle();
    if (this.input.consume('KeyT')) {
      this.sky.nextTime();
    }
    if (this.input.consume('KeyC')) {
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
    if (this.input.consume('KeyR')) {
      this.physics.resetToNearest();
      this.cameraRig.snap(this.physics.state);
    }
    if (this.input.consume('Backquote')) {
      this.debug.toggle();
    }
  }

  private trySonarHorn(): void {
    if (!this.save.data.sonarHornUnlocked) return;
    const s = this.physics.state;
    const shard = this.shards.nearestUncollected(s.position.x, s.position.z);
    const beacon = this.beacons.nearestUncollected(s.position.x, s.position.z);
    let target: { x: number; z: number; label: string; distance: number } | null = null;
    if (shard && (!beacon || shard.distance <= beacon.distance)) target = shard;
    else if (beacon) target = { x: beacon.x, z: beacon.z, label: beacon.name, distance: beacon.distance };
    if (!target) return;
    this.vfx.sonar(s.position.x, s.position.y + 1.3, s.position.z, target.x, target.z);
    this.events.emit('sonar:pulse', {
      targetX: target.x,
      targetZ: target.z,
      label: target.label,
    });
    this.hud.showHint(`声呐鸣笛 · 柔光指向最近的「${target.label}」`, 3.0);
  }

  private tryInteract(): void {
    const s = this.physics.state;
    const bell = this.sceneDetails.bellPosition;
    const bellDist = Math.hypot(bell.x - s.position.x, bell.z - s.position.z);
    if (bellDist < 3.4) {
      this.sceneDetails.ringBell();
      return;
    }
    const mail = this.sceneDetails.mailboxPosition;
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
    this.hud.showHint('风里暂时没有可交谈的人 · 去花海、溪谷或云顶看看', 2.8);
  }

  private tryMailbox(): void {
    if (this.delivery.isActive('sea_reply')) {
      this.delivery.complete('sea_reply');
      this.sceneDetails.setMailboxLetter(false);
      return;
    }
    if (this.delivery.isCompleted('sea_reply')) {
      this.hud.showHint('红色邮筒里只剩下一点海风的味道', 2.8);
      return;
    }
    if (this.save.data.activeDeliveryId) {
      this.hud.showHint('邮筒静静地等着属于它的那封信', 2.8);
      return;
    }
    this.hud.showHint('红色邮筒 · 风之邮差的收发点', 2.8);
  }

  private openDialogue(npc: NPCRuntime): void {
    const context: DialogueContext = {
      activeDeliveryId: this.save.data.activeDeliveryId,
      completedDeliveries: [...this.save.data.completedDeliveries],
      bellRungForQuest2: this.save.data.bellRungForQuest2,
      shardCount: this.shards.totalCollected,
      postcardCount: this.postcards.unlockedCount,
    };
    const pages = buildDialogue(npc.id, context);
    this.npcs.startDialogue(npc);
    this.dialogue.open(npc.name, npc.subtitle, pages, (action, payload) =>
      this.handleDialogueAction(action, payload),
    );
  }

  private finishDialogue(): void {
    this.npcs.endDialogue();
    this.sceneDetails.setMailboxLetter(this.save.data.activeDeliveryId === 'sea_reply');
  }

  private handleDialogueAction(action: string | undefined, payload: string | undefined): void {
    switch (action) {
      case 'ACCEPT_DELIVERY':
        if (payload && !this.delivery.accept(payload)) {
          this.hud.showHint('这段委托暂时无法接取', 2.4);
        }
        break;
      case 'COMPLETE_DELIVERY':
        if (payload) this.completeDelivery(payload);
        break;
      case 'CYCLE_TIME':
        this.sky.nextTime();
        break;
      case 'RING_BELL':
        this.sceneDetails.ringBell();
        break;
      case 'START_CHALLENGE':
        if (payload) this.hud.showHint('去起点花环处穿过它，就能开始这段风景挑战', 3.2);
        break;
      default:
        break;
    }
    this.sceneDetails.setMailboxLetter(this.save.data.activeDeliveryId === 'sea_reply');
  }

  private completeDelivery(questId: string): void {
    if (questId === 'snow_bell' && !this.save.data.bellRungForQuest2) {
      this.hud.showHint('先按 F 敲响山顶的铜钟，再把祝福送去灯塔', 3.4);
      return;
    }
    if (!this.delivery.complete(questId)) {
      this.hud.showHint('这份委托还没有送到正确的收件人手里', 2.6);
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
    this.sceneDetails.update(envDt, this.elapsed, atm, this.physics.state);
    this.beacons.update(envDt, this.elapsed, this.physics.state.position.x, this.physics.state.position.z, atm);
    this.ambient.update(envDt, this.elapsed, atm);
    this.snowTracks.update(envDt, this.physics.state);
    this.wildlife.update(
      envDt,
      this.elapsed,
      this.physics.state.position.x,
      this.physics.state.position.z,
    );
    this.npcs.update(envDt, this.elapsed, this.physics.state);
    this.shards.update(envDt, this.elapsed, this.physics.state);
    this.challenges.update(
      this.photoMode || this.journal.isOpen || this.dialogue.isOpen ? 0 : envDt,
      this.physics.state,
    );
    this.delivery.update(envDt, this.physics.state, this.elapsed);
    this.dialogue.update(dt);
    this.vehicle.update(dt, this.physics.state, atm.lampStrength, this.physics.state.isBoosting);
    this.vfx.update(envDt, this.physics.state, this.elapsed);
    this.audio.update(dt, this.physics.state);
    this.updateBubbles();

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

  get v02Debug(): Record<string, unknown> {
    const s = this.physics.state;
    return {
      save: this.save.data,
      player: {
        x: Number(s.position.x.toFixed(1)),
        y: Number(s.position.y.toFixed(2)),
        z: Number(s.position.z.toFixed(1)),
        mode: s.mode,
        speed: Number(s.speed.toFixed(2)),
        boost: Number(s.boost.toFixed(1)),
        capacity: s.boostCapacity,
        drifting: s.drifting,
        miniTurbo: Number(s.miniTurbo.toFixed(2)),
      },
      shards: { collected: this.shards.totalCollected, total: this.shards.total },
      delivery: {
        active: this.delivery.activeQuest?.title ?? null,
        completed: this.save.data.completedDeliveries.length,
        total: DELIVERY_QUESTS.length,
      },
      challenges: this.challenges.getDebugSnapshot(),
      postcards: this.postcards.getDebugSnapshot(),
      npcs: this.npcs.getDebugSnapshot(),
      quests: DELIVERY_QUESTS.map((q) => q.id),
      bellRung: this.save.data.bellRungForQuest2,
    };
  }
}

