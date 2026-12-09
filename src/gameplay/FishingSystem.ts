import {
  BOTTLE_LETTERS,
  FISHABLE_IDS,
  FISHING,
  FISHING_SPOTS,
  FISH_SPECIES,
  defaultFishingData,
  fishingZoneLabel,
  type FishId,
  type FishingSpot,
  type FishingZone,
} from '../config/v08Config';
import {
  BURST_WARNING_SECONDS,
  DEFAULT_FISH_FEEL,
  RARE_FISH_IDS,
  fishFeelFor,
  isInsideSnowBuoyZone,
  type FishFeelConfig,
  type FishShadowTier,
} from '../config/v09Config';
import type { TimeOfDay, VehicleState, WeatherType } from '../core/types';
import type { EventBus } from '../core/EventBus';
import { createRng } from '../core/utils';
import type { SaveManager } from '../utils/SaveManager';
import type { EconomySystem } from './EconomySystem';

export type FishingPhase = 'idle' | 'casting' | 'waiting' | 'bite' | 'reeling' | 'result';

export interface FishingContext {
  zone: FishingZone;
  zoneName: string;
  spot: FishingSpot | null;
  targetName: string;
}

export interface FishingResult {
  fishId: FishId;
  name: string;
  lengthCm: number;
  isBottle: boolean;
  letterIndex: number | null;
  description: string;
}

export interface FishingWaterProbe {
  waterSurface(x: number, z: number, time: number): number;
  depthAt(x: number, z: number, time: number): number;
}

/** v0.9: buffs / homestead / bottle chain feed these gentle modifiers in. */
export interface FishingModifiers {
  safeZoneBonus(): number;
  rareWeightBonus(): number;
  hiddenFishUnlocked(): boolean;
}

export interface FishingOptions {
  rng?: () => number;
  modifiers?: Partial<FishingModifiers>;
}

const NO_MODIFIERS: FishingModifiers = {
  safeZoneBonus: () => 0,
  rareWeightBonus: () => 0,
  hiddenFishUnlocked: () => false,
};

const SAFE_CENTER = 0.55;

type FishCandidate = Omit<FishingResult, 'letterIndex'>;

/**
 * Cozy fishing state machine. 100 % Node-safe: no DOM / WebGL imports, only
 * save data, deterministic tables and pure coordinates. v0.9 adds per-species
 * tension curves, burst warnings and the castCount anti-stuck seed.
 */
export class FishingSystem {
  phase: FishingPhase = 'idle';
  castPoint: { x: number; y: number; z: number } | null = null;
  castZone: FishingZone = 'shallows';
  readonly result: { value: FishingResult | null } = { value: null };
  /** 0..1 line progress during the relaxed reeling minigame. */
  reelProgress = 0;
  /** 0..1 tension; hold in the pale-cyan safe band. */
  reelTension = 0.5;
  /** True while the player holds Space / F / pointer during reeling. */
  reelHolding = false;
  biteTimer = 0;
  castTimer = 0;
  waitTimer = 0;
  reelTimer = 0;
  spotName = '';
  isBursting = false;
  burstWarning = false;
  private burstAt = Infinity;
  private burstUntil = 0;
  private burstWarned = false;
  private didSixtyBurst = false;
  private pendingFish: FishCandidate | null = null;
  private pendingFeel: FishFeelConfig | null = null;
  private save: SaveManager;
  private events: EventBus;
  private economy: EconomySystem;
  private rng: (() => number) | null;
  private modifiers: FishingModifiers;
  private currentContext: FishingContext | null = null;
  private currentWeather: WeatherType = 'CLEAR';
  private currentTimeOfDay: TimeOfDay = 'NOON';
  private escapeReason = '';

  constructor(
    save: SaveManager,
    events: EventBus,
    economy: EconomySystem,
    options: FishingOptions = {},
  ) {
    this.save = save;
    this.events = events;
    this.economy = economy;
    this.rng = options.rng ?? null;
    this.modifiers = { ...NO_MODIFIERS, ...options.modifiers };
  }

  get fishing() {
    return this.save.data.fishing ?? defaultFishingData();
  }

  get isActive(): boolean {
    return (
      this.phase === 'casting' ||
      this.phase === 'waiting' ||
      this.phase === 'bite' ||
      this.phase === 'reeling'
    );
  }

  get isOverlay(): boolean {
    return this.phase === 'result';
  }

  get isSettled(): boolean {
    return this.phase === 'idle';
  }

  get lastResult(): FishingResult | null {
    return this.result.value;
  }

  get zoneLabel(): string {
    return fishingZoneLabel(this.castZone);
  }

  get currentFeel(): FishFeelConfig | null {
    return this.pendingFeel;
  }

  get currentFeelTier(): FishShadowTier | null {
    return this.pendingFeel?.shadowTier ?? null;
  }

  get pendingFishId(): FishId | null {
    return this.pendingFish?.fishId ?? null;
  }

  /** Safe band width expands with the "稳竿手感" campfire buff. */
  get safeZoneWidth(): number {
    const base = this.pendingFeel?.safeZoneWidth ?? DEFAULT_FISH_FEEL.safeZoneWidth;
    const bonus = Math.max(-0.5, this.modifiers.safeZoneBonus());
    return Math.min(0.82, Math.max(0.1, base * (1 + bonus)));
  }

  get safeZoneMin(): number {
    return Math.max(0, SAFE_CENTER - this.safeZoneWidth / 2);
  }

  get safeZoneMax(): number {
    return Math.min(1, SAFE_CENTER + this.safeZoneWidth / 2);
  }

  get castCount(): number {
    return this.save.data.fishing.castCount ?? 0;
  }

  private random(): number {
    return this.rng ? this.rng() : Math.random();
  }

  /** The contextual [F] prompt, or null when the Gull is not at a fishing spot. */
  contextFor(state: VehicleState): FishingContext | null {
    if (Math.abs(state.speed) > FISHING.maxCastSpeed || state.mode === 'GLIDING') return null;
    if (state.mode === 'WATER_FLOAT') {
      if (state.currentRegion === 'SKY_ISLAND') return null;
      const zone = this.boatZone(state);
      return {
        zone,
        zoneName: fishingZoneLabel(zone),
        spot: null,
        targetName: `${fishingZoneLabel(zone)} · 海面`,
      };
    }
    let best: FishingSpot | null = null;
    let bestDist = Infinity;
    for (const spot of FISHING_SPOTS) {
      const dist = Math.hypot(state.position.x - spot.x, state.position.z - spot.z);
      if (dist <= Math.min(spot.radius, FISHING.shoreRadius) && dist < bestDist) {
        best = spot;
        bestDist = dist;
      }
    }
    if (!best) return null;
    return {
      zone: best.zone,
      zoneName: fishingZoneLabel(best.zone),
      spot: best,
      targetName: best.name,
    };
  }

  promptFor(state: VehicleState): string | null {
    const context = this.contextFor(state);
    return context ? `[F] 抛竿垂钓 · ${context.targetName}` : null;
  }

  beginCast(
    state: VehicleState,
    weather: WeatherType,
    timeOfDay: TimeOfDay,
    probe: FishingWaterProbe,
    time: number,
  ): FishingContext | null {
    if (this.phase !== 'idle') return null;
    const context = this.contextFor(state);
    if (!context) return null;
    const point = this.resolveCastPoint(state, context, probe, time);
    if (!point) return null;
    this.currentContext = context;
    this.currentWeather = weather;
    this.currentTimeOfDay = timeOfDay;
    this.castPoint = point;
    this.castZone = context.zone;
    this.spotName = context.targetName;
    // v0.9 fix: every cast advances the deterministic seed, so a lost fish can
    // never lock the next cast onto the same species.
    this.save.data.fishing.castCount = this.castCount + 1;
    this.pendingFish = this.chooseFish();
    this.pendingFeel = fishFeelFor(this.pendingFish.fishId);
    this.phase = 'casting';
    this.castTimer = 0.85;
    this.waitTimer = 0;
    this.biteTimer = 0;
    this.reelProgress = 0;
    this.reelTension = 0.5;
    this.reelHolding = false;
    this.reelTimer = 0;
    this.result.value = null;
    this.escapeReason = '';
    this.resetBurst();
    this.save.touch();
    this.events.emit('fishing:cast', { x: point.x, y: point.y, z: point.z });
    return context;
  }

  private boatZone(state: VehicleState): FishingZone {
    if (state.currentRegion === 'MISTY_CREEK') return 'creek';
    if (state.currentRegion === 'STARLIGHT_ISLE') return 'island';
    if (state.currentRegion === 'OPEN_SEA') return 'ocean';
    return 'shallows';
  }

  private resolveCastPoint(
    state: VehicleState,
    context: FishingContext,
    probe: FishingWaterProbe,
    time: number,
  ): { x: number; y: number; z: number } | null {
    if (context.spot) {
      const x = context.spot.castX;
      const z = context.spot.castZ;
      return { x, y: probe.waterSurface(x, z, time), z };
    }
    const forwardX = Math.sin(state.heading);
    const forwardZ = Math.cos(state.heading);
    const candidates: [number, number][] = [
      [forwardX, forwardZ],
      [forwardZ, -forwardX],
      [-forwardZ, forwardX],
      [-forwardX, -forwardZ],
    ];
    for (const [dx, dz] of candidates) {
      const x = state.position.x + dx * 6.4;
      const z = state.position.z + dz * 6.4;
      if (probe.depthAt(x, z, time) > 0.45) {
        return { x, y: probe.waterSurface(x, z, time), z };
      }
    }
    return {
      x: state.position.x + forwardX * 5,
      y: probe.waterSurface(state.position.x + forwardX * 5, state.position.z + forwardZ * 5, time),
      z: state.position.z + forwardZ * 5,
    };
  }

  update(dt: number): void {
    if (this.phase === 'casting') {
      this.castTimer -= dt;
      if (this.castTimer <= 0) {
        this.phase = 'waiting';
        this.waitTimer = FISHING.waitMin + this.random() * (FISHING.waitMax - FISHING.waitMin);
      }
      return;
    }
    if (this.phase === 'waiting') {
      this.waitTimer -= dt;
      if (this.waitTimer <= 0) {
        this.phase = 'bite';
        this.biteTimer = FISHING.biteWindow;
        this.events.emit('fishing:bite', {
          waterZone: this.castZone,
          speciesId: this.pendingFish?.fishId,
          shadowTier: this.pendingFeel?.shadowTier,
        });
      }
      return;
    }
    if (this.phase === 'bite') {
      this.biteTimer -= dt;
      if (this.biteTimer <= 0) this.escape('鱼儿叼走了鱼饵，俏皮地摆尾游走了');
      return;
    }
    if (this.phase === 'reeling') {
      this.updateReeling(dt);
    }
  }

  /** Primary Space / F / pointer edge while waiting, biting or reeling. */
  primary(): boolean {
    if (this.phase === 'bite') {
      this.phase = 'reeling';
      this.reelTension = 0.5;
      this.reelProgress = 0.12;
      this.reelTimer = 0;
      this.reelHolding = false;
      this.resetBurst();
      this.events.emit('fishing:hooked', { waterZone: this.castZone });
      return true;
    }
    if (this.phase === 'reeling') {
      this.reelHolding = true;
      return true;
    }
    if (this.phase === 'result') {
      this.dismissResult();
      return true;
    }
    return false;
  }

  setHolding(holding: boolean): void {
    if (this.phase === 'reeling') this.reelHolding = holding;
  }

  private resetBurst(): void {
    this.isBursting = false;
    this.burstWarning = false;
    this.burstWarned = false;
    this.didSixtyBurst = false;
    this.burstUntil = 0;
    const feel = this.pendingFeel;
    this.burstAt =
      feel && feel.burstIntervalSec !== null ? feel.burstIntervalSec : Infinity;
  }

  private updateBurst(feel: FishFeelConfig): void {
    if (feel.burstIntervalSec === null) return;
    if (this.isBursting) {
      if (this.reelTimer < this.burstUntil) return;
      this.isBursting = false;
      this.burstWarning = false;
      this.events.emit('fishing:burst_end', { speciesId: feel.speciesId });
      this.burstAt = this.reelTimer + feel.burstIntervalSec;
      this.burstWarned = false;
      return;
    }
    if (feel.burstAt60Percent && !this.didSixtyBurst && this.reelProgress >= 0.6) {
      this.didSixtyBurst = true;
      const target = this.reelTimer + BURST_WARNING_SECONDS + 0.35;
      if (!Number.isFinite(this.burstAt) || target < this.burstAt) {
        this.burstAt = target;
        this.burstWarned = false;
      }
    }
    if (
      !this.burstWarned &&
      Number.isFinite(this.burstAt) &&
      this.reelTimer >= this.burstAt - BURST_WARNING_SECONDS
    ) {
      this.burstWarned = true;
      this.burstWarning = true;
      this.events.emit('fishing:burst_warning', {
        speciesId: feel.speciesId,
        durationSec: feel.burstDurationSec,
      });
    }
    if (Number.isFinite(this.burstAt) && this.reelTimer >= this.burstAt) {
      this.isBursting = true;
      this.burstWarning = false;
      this.burstUntil = this.reelTimer + feel.burstDurationSec;
      this.events.emit('fishing:burst_start', {
        speciesId: feel.speciesId,
        force: feel.burstForce,
      });
    }
  }

  private updateReeling(dt: number): void {
    this.reelTimer += dt;
    const feel = this.pendingFeel ?? DEFAULT_FISH_FEEL;
    this.updateBurst(feel);
    const direction = this.reelHolding ? 1 : -1;
    const rate = this.reelHolding ? feel.reelRate : feel.decayRate;
    this.reelTension = Math.min(1, Math.max(0, this.reelTension + direction * rate * dt));
    if (this.isBursting) {
      this.reelTension = Math.min(1, this.reelTension + feel.burstForce * dt);
    }
    const safe = this.reelTension >= this.safeZoneMin && this.reelTension <= this.safeZoneMax;
    if (safe) {
      this.reelProgress = Math.min(1, this.reelProgress + dt * FISHING.reelFillRate);
    } else {
      this.reelProgress = Math.max(0, this.reelProgress - dt * FISHING.reelDrainRate);
    }
    if (this.reelProgress >= 1) {
      this.completeCatch();
      return;
    }
    if (this.reelTimer >= FISHING.reelMaxTime) {
      this.escape('海风太轻，鱼儿在最后一刻溜回了水里');
    }
  }

  private completeCatch(): void {
    if (!this.pendingFish) {
      this.pendingFish = this.chooseFish();
      this.pendingFeel = fishFeelFor(this.pendingFish.fishId);
    }
    const fish = this.pendingFish;
    const fishing = this.save.data.fishing;
    if (!fishing.caughtSpecies.includes(fish.fishId)) fishing.caughtSpecies.push(fish.fishId);
    fishing.totalCaught++;
    let letterIndex: number | null = null;
    if (fish.isBottle) {
      letterIndex = this.pickBottleLetter();
      if (!fishing.readBottles.includes(letterIndex)) fishing.readBottles.push(letterIndex);
      fishing.readBottles.sort((a, b) => a - b);
    }
    this.economy.addItem(fish.fishId, 1);
    this.save.touch();
    const result: FishingResult = {
      ...fish,
      letterIndex,
    };
    this.result.value = result;
    this.phase = 'result';
    this.reelHolding = false;
    this.isBursting = false;
    this.burstWarning = false;
    this.events.emit('fishing:caught', {
      fishId: fish.fishId,
      lengthCm: fish.lengthCm,
      isBottle: fish.isBottle,
      letterIndex: letterIndex ?? undefined,
      zone: this.castZone,
      x: this.castPoint?.x,
      z: this.castPoint?.z,
    });
  }

  private chooseFish(): FishCandidate {
    const fishing = this.save.data.fishing;
    const weatherOffset =
      this.currentWeather === 'SUNSHOWER' ? 577
      : this.currentWeather === 'MISTY' ? 919
      : this.currentWeather === 'AURORA' ? 1361
      : 0;
    const seed =
      (fishing.totalCaught * 374761393 +
        Math.max(1, fishing.castCount) * 668265263 +
        this.save.data.farm.day * 7919 +
        weatherOffset) >>>
      0;
    const rng = this.rng ?? createRng(seed);
    const rareBonus = Math.max(-0.5, this.modifiers.rareWeightBonus());
    if (rng() < FISHING.bottleChance * (1 + rareBonus)) {
      const def = FISH_SPECIES.lore_bottle;
      return {
        fishId: 'lore_bottle',
        name: def.name,
        lengthCm: this.rollLength(def.lengthMinCm, def.lengthMaxCm, rng),
        isBottle: true,
        description: def.description,
      };
    }
    const weighted: { id: FishId; weight: number }[] = [];
    let total = 0;
    for (const id of FISHABLE_IDS) {
      const def = FISH_SPECIES[id];
      let weight = def.zoneWeights[this.castZone] ?? 0;
      if (weight <= 0) continue;
      if (def.times && !def.times.includes(this.currentTimeOfDay)) continue;
      if (def.weatherBoost && def.weatherBoost.weather === this.currentWeather) {
        weight *= def.weatherBoost.multiplier;
      }
      if (RARE_FISH_IDS.has(id)) weight *= 1 + rareBonus;
      weighted.push({ id, weight });
      total += weight;
    }
    // Hidden snow-buoy fish: only after bottle 03 is active / completed.
    if (
      this.modifiers.hiddenFishUnlocked() &&
      this.castZone === 'ocean' &&
      this.castPoint &&
      isInsideSnowBuoyZone(this.castPoint.x, this.castPoint.z)
    ) {
      const weight = 18 * (1 + rareBonus);
      weighted.push({ id: 'frost_plume', weight });
      total += weight;
    }
    if (weighted.length === 0 || total <= 0) {
      const fallback = FISH_SPECIES.sweetfish;
      return {
        fishId: 'sweetfish',
        name: fallback.name,
        lengthCm: this.rollLength(fallback.lengthMinCm, fallback.lengthMaxCm, rng),
        isBottle: false,
        description: fallback.description,
      };
    }
    let roll = rng() * total;
    for (const entry of weighted) {
      roll -= entry.weight;
      if (roll <= 0) {
        const def = FISH_SPECIES[entry.id];
        return {
          fishId: entry.id,
          name: def.name,
          lengthCm: this.rollLength(def.lengthMinCm, def.lengthMaxCm, rng),
          isBottle: false,
          description: def.description,
        };
      }
    }
    const def = FISH_SPECIES[weighted[weighted.length - 1].id];
    return {
      fishId: def.id,
      name: def.name,
      lengthCm: this.rollLength(def.lengthMinCm, def.lengthMaxCm, rng),
      isBottle: false,
      description: def.description,
    };
  }

  private rollLength(min: number, max: number, rng: () => number): number {
    return Math.round((min + rng() * (max - min)) * 10) / 10;
  }

  private pickBottleLetter(): number {
    const unread = BOTTLE_LETTERS.map((letter) => letter.index).filter(
      (index) => !this.save.data.fishing.readBottles.includes(index),
    );
    if (unread.length === 0) return Math.floor(this.random() * BOTTLE_LETTERS.length);
    return unread[Math.floor(this.random() * unread.length)];
  }

  private escape(reason: string): void {
    this.escapeReason = reason;
    this.phase = 'idle';
    this.reelHolding = false;
    this.castPoint = null;
    this.pendingFish = null;
    this.pendingFeel = null;
    this.isBursting = false;
    this.burstWarning = false;
    this.events.emit('fishing:escaped', undefined);
  }

  get escapeMessage(): string {
    return this.escapeReason;
  }

  cancel(): void {
    if (!this.isActive) return;
    this.escapeReason = '收竿 · 海风把鱼线吹回来了';
    this.phase = 'idle';
    this.castPoint = null;
    this.reelHolding = false;
    this.pendingFish = null;
    this.pendingFeel = null;
    this.isBursting = false;
    this.burstWarning = false;
    this.events.emit('fishing:escaped', undefined);
  }

  dismissResult(): void {
    if (this.phase !== 'result') return;
    this.phase = 'idle';
    this.result.value = null;
    this.castPoint = null;
    this.pendingFish = null;
    this.pendingFeel = null;
  }

  /** Acceptance helper: resolve one catch without waiting for the timers. */
  forceCatch(zone: FishingZone = 'creek'): FishingResult {
    this.castZone = zone;
    this.currentWeather = 'CLEAR';
    this.currentTimeOfDay = 'NOON';
    if (!this.pendingFish) {
      this.pendingFish = this.chooseFish();
      this.pendingFeel = fishFeelFor(this.pendingFish.fishId);
    }
    this.completeCatch();
    return this.result.value!;
  }

  get caughtCount(): number {
    return this.save.data.fishing.totalCaught;
  }

  get discoveredCount(): number {
    return this.save.data.fishing.caughtSpecies.length;
  }

  get currentContextSnapshot(): FishingContext | null {
    return this.currentContext;
  }
}
