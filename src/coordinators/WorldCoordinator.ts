import * as THREE from 'three';
import { DEBUG_TUNING } from '../config/worldConfig';
import type { QualityLevel, VehicleState } from '../core/types';
import type { AppContext } from './AppContext';
import { TerrainSampler } from '../world/TerrainSampler';
import { WaterSampler } from '../world/WaterSampler';
import { TerrainMeshBuilder } from '../world/TerrainMeshBuilder';
import { OceanAndCreekSystem } from '../world/OceanAndCreekSystem';
import { SkyAndWeather } from '../world/SkyAndWeather';
import { WeatherSystem, type WeatherFrame } from '../world/WeatherSystem';
import { ThermalSystem } from '../world/ThermalSystem';
import { SkyIslandBuilder } from '../world/SkyIslandBuilder';
import { LandmarksBuilder } from '../world/LandmarksBuilder';
import { SceneDetailsBuilder } from '../world/SceneDetailsBuilder';
import { TownBuilder } from '../world/TownBuilder';
import { DungeonEntranceBuilder } from '../world/DungeonEntranceBuilder';
import { GrassSystem } from '../world/GrassSystem';
import { FlowerSeaSystem } from '../world/FlowerSeaSystem';
import { BeaconSystem } from '../world/BeaconSystem';
import { AmbientLife } from '../world/AmbientLife';
import { SnowTrackSystem } from '../world/SnowTrackSystem';
import { WildlifeVFX } from '../world/WildlifeVFX';
import { SeaTramSystem } from '../world/SeaTramSystem';
import { CompanionAnimals } from '../world/CompanionAnimals';
import { ContactShadowSystem } from '../world/ContactShadowSystem';
import { ShadowCasterSystem } from '../world/ShadowCasterSystem';
import { GodRaySystem } from '../world/GodRaySystem';
import { FarmBuilder } from '../world/FarmBuilder';
import { CropRenderer } from '../world/CropRenderer';
import { DecorBuilder } from '../world/DecorBuilder';
import { EdgeClutterBuilder } from '../world/EdgeClutterBuilder';
import { FarmInteractionController } from '../world/FarmInteractionController';
import type { FarmSystem } from '../gameplay/FarmSystem';
import type { DecorSystem } from '../gameplay/DecorSystem';
import { TextureLibrary, type LoadedArtTextures } from '../utils/TextureLibrary';
import type { AmphibiousPhysics } from '../vehicle/AmphibiousPhysics';
import type { GullVehicleModel } from '../vehicle/GullVehicleModel';
import type { VehicleVFX } from '../vehicle/VehicleVFX';
import type { NPCSystem } from '../npc/NPCSystem';

/**
 * Owns the living world: terrain, ocean, sky, weather, grass, flowers,
 * landmarks, trade, tram, thermals, sky island and ambient creatures.
 * Construction is split into awaitable stages for the v0.4 boot pipeline.
 */
export class WorldCoordinator {
  terrain!: TerrainSampler;
  water = new WaterSampler();
  sky!: SkyAndWeather;
  terrainMesh!: TerrainMeshBuilder;
  ocean!: OceanAndCreekSystem;
  weatherSystem!: WeatherSystem;
  thermals!: ThermalSystem;
  skyIsland!: SkyIslandBuilder;
  landmarks!: LandmarksBuilder;
  sceneDetails!: SceneDetailsBuilder;
  town!: TownBuilder;
  dungeonEntrance!: DungeonEntranceBuilder;
  grass!: GrassSystem;
  flowers!: FlowerSeaSystem;
  beacons!: BeaconSystem;
  ambient!: AmbientLife;
  snowTracks!: SnowTrackSystem;
  wildlife!: WildlifeVFX;
  tram!: SeaTramSystem;
  companions!: CompanionAnimals;
  contactShadows!: ContactShadowSystem;
  shadowCasters!: ShadowCasterSystem;
  godRays!: GodRaySystem;
  farmBuilder!: FarmBuilder;
  cropRenderer!: CropRenderer;
  decorBuilder!: DecorBuilder;
  edgeClutter!: EdgeClutterBuilder;
  farmInteraction!: FarmInteractionController;
  /** v0.7 shared painted textures; neutral fallbacks until the async load lands. */
  artTextures: LoadedArtTextures = TextureLibrary.textures;
  /** Set to 12 while the campfire time-lapse capsule is active. */
  timeFlowScale = 1;

  private ctx: AppContext;
  private farmSystem: FarmSystem | null = null;
  private decorSystem: DecorSystem | null = null;

  constructor(ctx: AppContext) {
    this.ctx = ctx;
  }

  /** v0.6: hand the four shared WebP maps to terrain and architecture. */
  setArtTextures(textures: LoadedArtTextures | null | undefined): void {
    if (textures) this.artTextures = textures;
  }

  /** Stage 1: the single analytic terrain truth + sky and ocean. */
  async buildBase(onProgress: (t: number) => void): Promise<void> {
    const { engine } = this.ctx;
    this.terrain = await TerrainSampler.create(engine.renderer, (t) => onProgress(t * 0.9));
    this.sky = new SkyAndWeather(engine.scene);
    this.terrainMesh = new TerrainMeshBuilder(engine.scene, this.terrain, this.artTextures);
    this.ocean = new OceanAndCreekSystem(engine.scene, this.terrain, this.water);
    onProgress(1);
  }

  /** Stage 2: weather, four thermals and the floating sky island. */
  buildSkyWorld(physics: AmphibiousPhysics): void {
    const { engine, events, save } = this.ctx;
    this.weatherSystem = new WeatherSystem(engine.scene, this.terrain, events);
    this.weatherSystem.autoCycle = save.data.weatherAuto;
    this.thermals = new ThermalSystem(engine.scene, this.terrain, this.water);
    this.skyIsland = new SkyIslandBuilder(engine.scene, events);
    physics.setFlightPlatforms([this.skyIsland.platform]);
    physics.setThermalColumns(this.thermals.columns);
  }

  /** Stage 3: the built world — landmarks, story props and the sea tram. */
  buildArchitecture(physics: AmphibiousPhysics): void {
    const { engine, events } = this.ctx;
    this.landmarks = new LandmarksBuilder(
      engine.scene,
      this.terrain,
      this.water,
      physics,
      this.artTextures,
    );
    this.sceneDetails = new SceneDetailsBuilder(
      engine.scene,
      this.terrain,
      this.water,
      physics,
      events,
      this.artTextures,
    );
    this.town = new TownBuilder(engine.scene, this.terrain, physics);
    this.dungeonEntrance = new DungeonEntranceBuilder(engine.scene, this.terrain, physics);
    this.tram = new SeaTramSystem(engine.scene, events, physics);
    this.godRays = new GodRaySystem(engine.scene, this.terrain);
  }

  /** Stage 4: grass, flower sea, chimes and ambient life. */
  buildNature(vfx: VehicleVFX): void {
    const { engine, events, save } = this.ctx;
    this.grass = new GrassSystem(engine.scene, this.terrain);
    this.flowers = new FlowerSeaSystem(engine.scene, this.terrain);
    this.wildlife = new WildlifeVFX(engine.scene, this.terrain, this.water, vfx);
    this.beacons = new BeaconSystem(engine.scene, this.terrain, this.water, events, vfx);
    this.ambient = new AmbientLife(engine.scene, this.terrain, this.landmarks);
    this.snowTracks = new SnowTrackSystem(engine.scene, this.terrain);
    this.companions = new CompanionAnimals(engine.scene, this.terrain, events);
    this.beacons.restore(save.data.activatedBeacons.map((id) => Number(id)));
  }

  /** Stage 3b (v0.7): the sunny Windisle homestead beside the red cottage. */
  buildFarm(physics: AmphibiousPhysics, farm: FarmSystem, decor: DecorSystem): void {
    this.farmSystem = farm;
    this.decorSystem = decor;
    this.farmBuilder = new FarmBuilder(
      this.ctx.engine.scene,
      this.terrain,
      physics,
      this.artTextures,
      farm,
    );
    this.cropRenderer = new CropRenderer(this.ctx.engine.scene, this.terrain, farm);
    this.decorBuilder = new DecorBuilder(
      this.ctx.engine.scene,
      this.terrain,
      this.artTextures,
      decor,
    );
    this.edgeClutter = new EdgeClutterBuilder(this.ctx.engine.scene, this.terrain);
    this.farmInteraction = new FarmInteractionController(
      this.ctx.engine.scene,
      this.ctx.engine.camera,
      this.ctx.engine.canvasElement,
      this.terrain,
      farm,
    );
  }

  createContactShadows(): void {
    this.contactShadows = new ContactShadowSystem(
      this.ctx.engine.scene,
      this.terrain,
      this.water,
      this.skyIsland,
    );
    this.contactShadows.setStaticProviders(this.companions);
  }

  createShadowCasters(vehicle: GullVehicleModel, npcs: NPCSystem): void {
    const { engine } = this.ctx;
    this.shadowCasters = new ShadowCasterSystem(
      engine.scene,
      this.terrain,
      this.water,
      this.skyIsland,
      this.tram,
    );
    this.shadowCasters.attachVehicle(vehicle.root);
    this.shadowCasters.attachNpcs(npcs);
    this.contactShadows.setStaticProviders(npcs, this.companions);
    this.prepareShadowReceivers();
  }

  private prepareShadowReceivers(): void {
    this.ctx.engine.scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mat = obj.material;
      if (
        mat instanceof THREE.MeshToonMaterial ||
        mat instanceof THREE.MeshPhongMaterial ||
        mat instanceof THREE.MeshLambertMaterial
      ) {
        obj.receiveShadow = true;
      }
    });
  }

  applyShadowQuality(quality: QualityLevel): void {
    const low = quality === 'low';
    this.ctx.engine.setShadowMap(!low);
    this.sky.applyShadowQuality(quality);
    this.shadowCasters?.setEnabled(!low);
    // Low keeps every gameplay system but hides purely cosmetic ambience.
    this.ambient.group.visible = !low;
    this.wildlife.group.visible = !low;
    this.snowTracks.mesh.visible = !low;
    this.sceneDetails.setLowDetail(low);
    this.beacons.setLowDetail(low);
    this.thermals.setLowDetail(low);
    this.tram.setLowDetail(low);
    this.godRays.setLowDetail(low);
    this.farmBuilder?.setLowDetail(low);
    this.cropRenderer?.setLowDetail(low);
    this.dungeonEntrance?.setLowDetail(low);
  }

  /** First frame atmosphere upload before the title screen paints. */
  prime(state: VehicleState): void {
    const frame = this.weatherSystem.update(0, 0, state);
    this.sky.setWeatherModifiers(
      frame.fogScale,
      frame.sunScale,
      frame.lampBoost,
      frame.rainIntensity,
    );
    this.sky.update(0, 0);
    this.terrainMesh.updateAtmosphere(this.sky.atmosphere, 0);
    this.ocean.update(0, 0, this.sky.atmosphere);
    this.godRays.update(0, 0, this.sky.atmosphere);
    this.contactShadows.update(state, 0);
  }

  update(dt: number, time: number, state: VehicleState): WeatherFrame {
    const frame = this.weatherSystem.update(dt, time, state);
    this.sky.setWeatherModifiers(
      frame.fogScale,
      frame.sunScale,
      frame.lampBoost,
      frame.rainIntensity,
    );
    this.sky.update(dt * DEBUG_TUNING.timeFlow * this.timeFlowScale, time);
    const atm = this.sky.atmosphere;
    this.terrainMesh.updateAtmosphere(atm, time);
    this.ocean.update(dt, time, atm);
    this.ocean.setRainIntensity(frame.rainIntensity);

    this.grass.update(dt, time, state, atm);
    this.flowers.update(dt, time, state, atm);
    this.landmarks.update(dt, time, atm);
    this.godRays.update(dt, time, atm);
    this.sceneDetails.update(dt, time, atm, state);
    this.town.update(dt, time, atm);
    this.dungeonEntrance.update(dt, time, atm);
    this.beacons.update(dt, time, state.position.x, state.position.z, atm);
    this.ambient.update(dt, time, atm);
    this.snowTracks.update(dt, state);
    this.wildlife.update(dt, time, state.position.x, state.position.z);
    this.skyIsland.update(dt, time, atm);
    this.thermals.update(dt, time);
    this.tram.update(dt, time, state, atm);
    this.companions.update(dt, time, state);
    if (this.farmSystem) {
      this.farmBuilder.update(dt, time, atm, this.farmSystem);
      this.cropRenderer.update(dt, time, atm, this.farmSystem);
      this.decorBuilder.update(dt, time, atm, this.decorSystem!, state.position);
      this.farmInteraction.update(dt, this.farmSystem);
    }

    this.contactShadows.update(state, time);
    this.sky.updateShadowFocus(state.position.x, state.position.y, state.position.z);
    this.shadowCasters.update(state, this.tram.getShadowPoses());
    this.syncSunShadowUniforms();
    return frame;
  }

  /**
   * Feed the sun shadow matrix + map to the grass and flower-sea shaders.
   * Only High quality enables the 1-tap compare; the map is created lazily by
   * the first shadow pass, so the fallback white texture keeps frame one safe.
   */
  private syncSunShadowUniforms(): void {
    const shadow = this.sky.sunLight.shadow;
    const receive = this.sky.isShadowEnabled ? 1 : 0;
    const texture = shadow.map?.texture;
    for (const system of [this.grass, this.flowers]) {
      const u = system.uniforms;
      u.uSunShadowMatrix.value = shadow.matrix;
      if (texture) u.uSunShadowMap.value = texture;
      u.uReceiveShadow.value = receive;
    }
  }

  get shadowQualityActive(): boolean {
    return this.shadowCasters?.isEnabled ?? false;
  }
}
