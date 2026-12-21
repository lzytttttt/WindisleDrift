import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import { clamp } from '../core/utils';
import { DUNGEON_RUNES, type DungeonSfxKind } from '../config/v15Config';

interface Layer {
  gain: GainNode;
  filter: BiquadFilterNode;
  base: number;
}

/** Equal-tempered frequencies used by the v1.5 Slumbering Cloister cues. */
const DUNGEON_HZ = {
  A2: 110.0,
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  G3: 196.0,
  A3: 220.0,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  G4: 392.0,
  A4: 440.0,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
  A5: 880.0,
  B5: 987.77,
  C6: 1046.5,
  E6: 1318.51,
} as const;

/**
 * 100 % procedural Web Audio soundscape. No audio files, no network.
 * Layered filtered noise beds crossfade by biome and altitude, while a small
 * synthesised engine, propeller wash, horn and pentatonic furin complete the
 * diegetic mix.
 */
export class SoundscapeEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muteGate: GainNode | null = null;
  private muted = false;
  private unlocked = false;
  private sfxVolume = 0.72;
  private waves!: Layer;
  private forest!: Layer;
  private creek!: Layer;
  private highWind!: Layer;
  private propeller!: Layer;
  private crunch!: Layer;
  private drift!: Layer;
  private rainLayer!: Layer;
  private gliderWind!: Layer;
  private campfireLayer!: Layer;
  private shimmerGain: GainNode | null = null;
  private rainAmount = 0;
  private auroraAmount = 0;
  private campfireActive = false;
  private crackleTimer = 0;
  private crackleRng = 0x9e3779b9;
  private engineOscA!: OscillatorNode;
  private engineOscB!: OscillatorNode;
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private noiseBuffer: AudioBuffer | null = null;
  private updateTimer = 0;
  private lastMode: VehicleState['mode'] = 'LAND';
  // `dungeon:sfx` only carries `kind`, so successful trial hits rotate through
  // the three DUNGEON_RUNES toneHz pitches (wave -> moon -> star).
  private dungeonRuneStep = 0;

  constructor(events: EventBus) {
    events.on('horn', () => this.playHorn());
    events.on('beacon-collected', ({ id }) => this.playChime(id));
    events.on('beacons-complete', () => this.playFinale());
    events.on('splash', ({ strength }) => this.playSplash(strength));
    events.on('vehicle-mode', ({ mode }) => {
      if (mode === 'WATER_FLOAT' && this.lastMode !== 'WATER_FLOAT') {
        this.playSplash(0.6);
      }
      this.lastMode = mode;
    });
    events.on('vehicle:miniTurbo', () => this.playMiniTurbo());
    events.on('vehicle:impactShake', ({ strength }) => this.playThump(strength));
    events.on('npc:hornReact', ({ npcId, emote }) => this.playNpcBubble(npcId, emote));
    events.on('npc:catMeow', () => this.playCatMeow());
    events.on('bell:rung', () => this.playBellToll());
    events.on('challenge:ringPassed', ({ ringIndex }) => this.playRingChime(ringIndex));
    events.on('challenge:finished', () => this.playChallengeFinish());
    events.on('shard:collected', ({ totalCollected }) => this.playShardChime(totalCollected));
    events.on('postcard:unlocked', () => this.playPostcardStamp());
    events.on('paint:changed', () => this.playPaintSwitch());
    events.on('delivery:completed', () => this.playDeliveryFanfare());
    events.on('tram:bell', ({ near }) => {
      if (near) this.playTramBell();
    });
    events.on('tram:whistle', () => this.playTramWhistle());
    events.on('vehicle:glider', ({ open }) => this.playGlider(open));
    events.on('sky-chime:rung', () => this.playSkyChime());
    events.on('farm:till', () => this.playFarmTill());
    events.on('farm:water', () => this.playFarmWater());
    events.on('farm:harvest', () => this.playFarmHarvest());
    events.on('farm:ship', () => this.playFarmShip());
    events.on('farm:coin', ({ amount }) => this.playFarmCoin(amount));
    events.on('farm:chime', ({ kind }) => {
      if (kind === 'moon') this.playSleepChime();
      else if (kind === 'morning') this.playMorningBirds();
      else if (kind === 'lotus') this.playLotusChime();
      else if (kind === 'spirit') this.playSpiritChime();
      else if (kind === 'levelup') this.playLevelFanfare();
      else if (kind === 'chapter') this.playChapterChime();
      else this.playShopChime();
    });
    events.on('farm:gift', () => this.playFarmGift());
    events.on('fishing:cast', () => this.playFishingCast());
    events.on('fishing:bite', () => this.playFishingBite());
    events.on('fishing:hooked', () => this.playFishingBite());
    events.on('fishing:caught', () => this.playFishingCaught());
    events.on('fishing:escaped', () => this.playFishingEscape());
    events.on('fishing:burst_warning', () => this.playFishingBurstWarning());
    events.on('decor:placed', () => this.playDecorChime());
    events.on('market:dayStarted', () => this.playMarketFanfare());
    events.on('cooking:crafted', () => this.playCookingChime());
    events.on('buff:changed', ({ activeBuff }) => {
      if (activeBuff) this.playCookingChime();
    });
    events.on('bottle:quest_completed', () => this.playBottleStamp());
    events.on('market:special_order_fulfilled', () => this.playFarmCoin(180));
    events.on('homestead:visit_gift', () => this.playDecorChime());
    events.on('town:bell', () => this.playTownBell());
    events.on('dungeon:sfx', ({ kind }) => this.playDungeonSfx(kind));
  }

  get isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (this.unlocked) {
      void this.ctx?.resume();
      return;
    }
    this.unlocked = true;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    this.muteGate = ctx.createGain();
    this.muteGate.gain.value = this.muted ? 0 : 1;
    this.muteGate.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0.62 * this.sfxVolume;
    this.master.connect(this.muteGate);
    this.noiseBuffer = this.makeNoise(ctx, 3);
    this.waves = this.makeLayer(ctx, 'lowpass', 420, 0.7, 0.38);
    this.forest = this.makeLayer(ctx, 'bandpass', 950, 0.9, 0.22);
    this.creek = this.makeLayer(ctx, 'bandpass', 2300, 1.4, 0.2);
    this.highWind = this.makeLayer(ctx, 'bandpass', 780, 2.2, 0.2);
    this.propeller = this.makeLayer(ctx, 'bandpass', 340, 1.6, 0.0);
    this.crunch = this.makeLayer(ctx, 'highpass', 1200, 0.6, 0.0);
    this.drift = this.makeLayer(ctx, 'bandpass', 1800, 0.9, 0.0);
    this.rainLayer = this.makeLayer(ctx, 'highpass', 2600, 0.6, 0.16);
    this.gliderWind = this.makeLayer(ctx, 'bandpass', 1150, 1.8, 0.0);
    this.campfireLayer = this.makeLayer(ctx, 'lowpass', 520, 0.8, 0.0);
    this.makeLfo(ctx, 0.11, 0.09, this.waves.gain.gain);
    this.makeLfo(ctx, 0.07, 0.06, this.forest.gain.gain);
    this.makeLfo(ctx, 0.19, 0.05, this.creek.gain.gain);
    this.makeLfo(ctx, 0.045, 0.11, this.highWind.gain.gain);
    this.makeEngine(ctx);
    this.makeShimmer(ctx);
    void ctx.resume();
  }

  private makeShimmer(ctx: AudioContext): void {
    this.shimmerGain = ctx.createGain();
    this.shimmerGain.gain.value = 0;
    this.shimmerGain.connect(this.master!);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1600;
    filter.Q.value = 0.6;
    for (const [freq, detune] of [[523.25, -4], [659.25, 5], [783.99, -3]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const gain = ctx.createGain();
      gain.gain.value = 0.18;
      osc.connect(gain);
      gain.connect(filter);
      osc.start();
    }
    filter.connect(this.shimmerGain);
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  get destination(): AudioNode | null {
    return this.muteGate;
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  setWeatherAmbience(rain: number, aurora: number): void {
    this.rainAmount = rain;
    this.auroraAmount = aurora;
  }

  /** B-key camp ambience: warm low bed + randomised firewood crackles. */
  setCampfire(active: boolean): void {
    this.campfireActive = active;
    this.crackleTimer = active ? 0.2 : 0;
  }

  setSfxVolume(volume: number): void {
    this.sfxVolume = clamp(volume, 0, 1);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(0.62 * this.sfxVolume, this.ctx.currentTime, 0.25);
    }
  }

  get currentSfxVolume(): number {
    return this.sfxVolume;
  }

  private makeNoise(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.16;
    }
    return buffer;
  }

  private makeLayer(
    ctx: AudioContext,
    type: BiquadFilterType,
    frequency: number,
    q: number,
    base: number,
  ): Layer {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master!);
    src.start(0, Math.random() * 2);
    return { gain, filter, base };
  }

  private makeLfo(ctx: AudioContext, rate: number, depth: number, target: AudioParam): void {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = depth;
    osc.connect(gain);
    gain.connect(target);
    osc.start();
  }

  private makeEngine(ctx: AudioContext): void {
    this.engineOscA = ctx.createOscillator();
    this.engineOscB = ctx.createOscillator();
    this.engineOscA.type = 'sawtooth';
    this.engineOscB.type = 'triangle';
    this.engineOscA.frequency.value = 46;
    this.engineOscB.frequency.value = 69;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 260;
    this.engineFilter.Q.value = 1.2;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOscA.connect(this.engineFilter);
    this.engineOscB.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master!);
    this.engineOscA.start();
    this.engineOscB.start();
  }

  update(dt: number, state: VehicleState): void {
    if (!this.ctx || !this.waves) return;
    this.updateTimer += dt;
    if (this.updateTimer < 0.1) return;
    this.updateTimer = 0;
    const t = this.ctx.currentTime;
    const biome = state.surfaceBiome;
    const altitude = state.position.y;
    const speed = Math.abs(state.speed);

    const waterAmount = state.mode === 'WATER_FLOAT' ? 1 : state.mode === 'SHALLOW_WADE' ? 0.65 : clamp(biome.sand * 0.6 + biome.valley * 0.4, 0, 1);
    const forestAmount = clamp(biome.meadow * 0.8 + biome.flowerSea * 0.6 + biome.valley * 0.3, 0, 1);
    const creekAmount = biome.valley;
    const windAmount = clamp((altitude - 15) / 26, 0, 1);
    this.setGain(this.waves.gain, this.waves.base * waterAmount, t);
    this.setGain(this.forest.gain, this.forest.base * forestAmount * (1 - windAmount * 0.7), t);
    this.setGain(this.creek.gain, this.creek.base * creekAmount, t);
    this.setGain(this.highWind.gain, this.highWind.base * (0.23 + windAmount * 0.95), t);

    const engineOn = state.mode === 'LAND' || state.mode === 'SHALLOW_WADE';
    const engineVol = engineOn ? clamp(0.018 + speed / 24 * 0.07, 0, 0.095) : 0.004;
    if (this.engineGain) this.setGain(this.engineGain, this.muted ? 0 : engineVol, t);
    if (this.engineOscA && this.engineOscB) {
      const baseFreq = 42 + speed * 2.4 + (state.mode === 'WATER_FLOAT' ? 14 : 0);
      this.engineOscA.frequency.setTargetAtTime(baseFreq, t, 0.15);
      this.engineOscB.frequency.setTargetAtTime(baseFreq * 1.502, t, 0.15);
    }
    if (this.engineFilter) {
      this.engineFilter.frequency.setTargetAtTime(220 + speed * 26, t, 0.2);
    }
    if (this.propeller) {
      const propAmount = state.mode === 'WATER_FLOAT' ? clamp(0.08 + speed / 22 * 0.25, 0, 0.34) : state.mode === 'SHALLOW_WADE' ? 0.03 : 0;
      this.setGain(this.propeller.gain, propAmount, t);
      this.propeller.filter.frequency.setTargetAtTime(300 + speed * 22, t, 0.2);
    }
    if (this.crunch) {
      const crunchAmount = biome.snow > 0.5 && speed > 1 ? clamp(speed / 20 * 0.16, 0, 0.16) : 0;
      this.setGain(this.crunch.gain, crunchAmount, t);
    }
    if (this.drift) {
      const driftAmount = state.drifting
        ? clamp(0.028 + speed / 20 * 0.13, 0, 0.16)
        : state.miniTurbo > 0
          ? 0.08
          : 0;
      this.setGain(this.drift.gain, driftAmount, t);
      this.drift.filter.frequency.setTargetAtTime(1500 + speed * 48, t, 0.18);
    }
    if (this.rainLayer) {
      this.setGain(this.rainLayer.gain, this.rainAmount * 0.15, t);
    }
    if (this.gliderWind) {
      const glide = state.mode === 'GLIDING' ? clamp(0.05 + speed / 24 * 0.16, 0, 0.21) : 0;
      this.setGain(this.gliderWind.gain, glide, t);
      this.gliderWind.filter.frequency.setTargetAtTime(900 + speed * 26, t, 0.3);
    }
    if (this.shimmerGain) {
      this.setGain(this.shimmerGain, this.auroraAmount * 0.035, t);
    }
    if (this.campfireLayer) {
      this.setGain(this.campfireLayer.gain, this.campfireActive ? 0.11 : 0, t);
    }
    if (this.campfireActive) {
      this.crackleTimer -= this.updateTimer || 0.1;
      if (this.crackleTimer <= 0) {
        this.crackleRng = (this.crackleRng * 1664525 + 1013904223) >>> 0;
        const r = this.crackleRng / 4294967296;
        this.crackleTimer = 0.05 + r * 0.28;
        if (r > 0.18) this.playCampfireCrackle(0.4 + r * 0.75);
      }
    }
  }

  private playCampfireCrackle(strength: number): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 900 + Math.random() * 1800;
    const gain = ctx.createGain();
    const vol = Math.min(0.035, 0.006 + strength * 0.028);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055 + Math.random() * 0.06);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t, Math.random() * 2, 0.16);
  }

  private setGain(param: GainNode, value: number, time: number): void {
    param.gain.setTargetAtTime(Math.max(0, value), time, 0.38);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muteGate && this.ctx) {
      this.muteGate.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.15);
    }
    return this.muted;
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.toggleMute();
  }

  playHorn(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const freqs = [349.23, 440.0];
    const delay = ctx.createDelay(1.2);
    delay.delayTime.value = 0.19;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.24;
    const wet = ctx.createGain();
    wet.gain.value = 0.24;
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(this.master);
    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.10, t + 0.08);
      gain.gain.setValueAtTime(0.10, t + 0.65);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      osc.connect(gain);
      gain.connect(this.master);
      gain.connect(delay);
      osc.start(t);
      osc.stop(t + 1.5);
    }
  }

  playChime(index: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const root = pentatonic[index % pentatonic.length];
    const notes = [root, root * 1.25, root * 1.5];
    notes.forEach((freq, i) => {
      this.bell(freq, ctx.currentTime + i * 0.11, 0.16);
    });
  }

  private bell(freq: number, when: number, volume: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.value = freq * 2.01;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(volume, when + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 1.6);
    const gain2 = ctx.createGain();
    gain2.gain.value = 0.35;
    osc.connect(gain);
    osc2.connect(gain2);
    gain2.connect(gain);
    gain.connect(this.master);
    osc.start(when);
    osc2.start(when);
    osc.stop(when + 1.7);
    osc2.stop(when + 1.7);
  }

  playFinale(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.08;
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 880.0, 783.99];
    notes.forEach((freq, i) => this.bell(freq, t + i * 0.28, 0.12));
    const pad = ctx.createOscillator();
    pad.type = 'sine';
    pad.frequency.value = 261.63;
    const pad2 = ctx.createOscillator();
    pad2.type = 'sine';
    pad2.frequency.value = 392.0;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.045, t + 1.1);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 7.5);
    pad.connect(gain);
    pad2.connect(gain);
    gain.connect(this.master!);
    pad.start(t);
    pad2.start(t);
    pad.stop(t + 7.8);
    pad2.stop(t + 7.8);
  }

  playSplash(strength: number): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1500, t);
    filter.frequency.exponentialRampToValueAtTime(420, t + 0.55);
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    const vol = clamp(0.1 * strength, 0.03, 0.22);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t);
    src.stop(t + 0.9);
  }

  playDialogueBlip(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const base = 740 + Math.random() * 220;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 0.82, t + 0.045);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.018, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  private playMiniTurbo(): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.exponentialRampToValueAtTime(3400, t + 0.22);
    filter.frequency.exponentialRampToValueAtTime(1200, t + 0.8);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.14, t + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.82);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t);
    src.stop(t + 0.9);
  }

  private playThump(strength: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.22);
    const gain = ctx.createGain();
    const vol = clamp(strength * 0.55, 0.02, 0.08);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.3);
  }

  private playNpcBubble(npcId: string, emote: string): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const base = npcId === 'okusu' ? 392 : npcId === 'nami' ? 293.66 : npcId === 'shiro' ? 523.25 : 440;
    const scale =
      emote === 'love'
        ? [1, 1.25, 1.5]
        : emote === 'splash'
          ? [1, 1.122, 1.335]
          : [1, 1.189, 1.498];
    scale.forEach((ratio, i) => this.bell(base * ratio, ctx.currentTime + i * 0.09, 0.055));
  }

  private playCatMeow(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, t);
    osc.frequency.linearRampToValueAtTime(980, t + 0.16);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.45);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1200;
    filter.Q.value = 1.6;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.05, t + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.55);
  }

  private playBellToll(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const partials = [196.0, 392.0, 587.33, 784.0];
    partials.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      const vol = 0.085 / (i + 1);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 5.2 - i * 0.7);
      osc.connect(gain);
      gain.connect(this.master!);
      osc.start(t);
      osc.stop(t + 5.5);
    });
  }

  private playRingChime(index: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const freq = 523.25 * Math.pow(2, (index % 12) / 12);
    this.bell(freq, ctx.currentTime, 0.1);
    this.bell(freq * 1.5, ctx.currentTime + 0.06, 0.055);
  }

  private playShardChime(index: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const notes = [783.99, 880.0, 1046.5];
    const base = notes[index % notes.length];
    this.bell(base, ctx.currentTime, 0.08);
    this.bell(base * 1.335, ctx.currentTime + 0.09, 0.045);
  }

  private playChallengeFinish(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const notes = [659.25, 783.99, 987.77, 1318.5];
    notes.forEach((freq, i) => this.bell(freq, ctx.currentTime + i * 0.1, 0.075));
  }

  private playPostcardStamp(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, t);
    osc.frequency.exponentialRampToValueAtTime(80, t + 0.12);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.22);
    this.bell(1046.5, t + 0.1, 0.06);
  }

  private playPaintSwitch(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    [523.25, 659.25, 783.99].forEach((freq, i) => this.bell(freq, ctx.currentTime + i * 0.06, 0.055));
  }

  private playDeliveryFanfare(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    notes.forEach((freq, i) => this.bell(freq, ctx.currentTime + 0.1 + i * 0.16, 0.07));
  }

  private playTramBell(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.02;
    this.bell(987.77, t, 0.035);
    this.bell(1174.66, t + 0.22, 0.03);
  }

  private playTramWhistle(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.02;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1150;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.055, t + 0.08);
    gain.gain.setValueAtTime(0.055, t + 0.34);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);
    filter.connect(gain);
    gain.connect(this.master);
    for (const freq of [196.0, 246.94]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.linearRampToValueAtTime(freq * 0.94, t + 0.5);
      const wobble = ctx.createOscillator();
      wobble.type = 'sine';
      wobble.frequency.value = 5.2;
      const wobbleGain = ctx.createGain();
      wobbleGain.gain.value = 3.2;
      wobble.connect(wobbleGain);
      wobbleGain.connect(osc.frequency);
      osc.connect(filter);
      osc.start(t);
      wobble.start(t);
      osc.stop(t + 1.0);
      wobble.stop(t + 1.0);
    }
  }

  private playGlider(open: boolean): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.1;
    if (open) {
      filter.frequency.setValueAtTime(380, t);
      filter.frequency.exponentialRampToValueAtTime(1500, t + 0.28);
      filter.frequency.exponentialRampToValueAtTime(680, t + 0.75);
    } else {
      filter.frequency.setValueAtTime(1100, t);
      filter.frequency.exponentialRampToValueAtTime(420, t + 0.45);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(open ? 0.12 : 0.08, t + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t);
    src.stop(t + 0.85);
  }

  /** v1.3: warm three-note clock tower chime for Windisle Town. */
  private playTownBell(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.02;
    const notes = [392.0, 493.88, 587.33];
    notes.forEach((freq, i) => {
      const when = t + i * 0.62;
      this.bell(freq, when, 0.075);
      this.bell(freq * 2, when + 0.04, 0.026);
    });
  }

  private playSkyChime(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const notes = [1046.5, 1318.5, 1567.98, 2093.0];
    notes.forEach((freq, i) => this.bell(freq, ctx.currentTime + i * 0.18, 0.06));
  }

  // ---- v1.4 homestead chimes (reuse the shared bell voice) ---------------

  /** Soft high windbell when Xiao Sui is cared for or chooses a growth path. */
  private playSpiritChime(): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + 0.01;
    const notes = [1318.51, 1567.98, 1975.53];
    notes.forEach((freq, i) => this.bell(freq, t + i * 0.09, 0.05 + i * 0.004));
  }

  /** Rising four-note fanfare with a final airy octave bell for level ups. */
  private playLevelFanfare(): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + 0.02;
    const notes = [783.99, 987.77, 1174.66, 1567.98];
    notes.forEach((freq, i) => this.bell(freq, t + i * 0.12, 0.066 + i * 0.005));
    this.bell(notes[notes.length - 1] * 2, t + notes.length * 0.12 + 0.02, 0.06);
  }

  /** Warm five-note pentatonic phrase for completed homestead chapters. */
  private playChapterChime(): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + 0.03;
    const notes = [587.33, 739.99, 880.0, 987.77, 1174.66];
    notes.forEach((freq, i) => this.bell(freq, t + i * 0.18, 0.072 - i * 0.003));
  }

  // ---- v0.7 farm micro-sounds -------------------------------------------

  private playFarmTill(): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.exponentialRampToValueAtTime(260, t + 0.18);
    filter.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.08, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t, Math.random() * 2, 0.24);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(64, t + 0.12);
    const thump = ctx.createGain();
    thump.gain.setValueAtTime(0.045, t);
    thump.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(thump);
    thump.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  private playFarmWater(): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1600, t);
    filter.frequency.exponentialRampToValueAtTime(3800, t + 0.22);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.045, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t, Math.random() * 2, 0.48);
    for (let i = 0; i < 4; i++) {
      const drop = ctx.createOscillator();
      drop.type = 'sine';
      const start = t + 0.05 + i * 0.09;
      drop.frequency.setValueAtTime(900 + i * 90, start);
      drop.frequency.exponentialRampToValueAtTime(420 + i * 40, start + 0.1);
      const dropGain = ctx.createGain();
      dropGain.gain.setValueAtTime(0.0001, start);
      dropGain.gain.exponentialRampToValueAtTime(0.02, start + 0.01);
      dropGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      drop.connect(dropGain);
      dropGain.connect(this.master);
      drop.start(start);
      drop.stop(start + 0.14);
    }
  }

  private playFarmHarvest(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const notes = [659.25, 783.99, 987.77, 1318.5];
    notes.forEach((freq, i) => this.bell(freq, ctx.currentTime + i * 0.055, 0.065));
  }

  private playFarmShip(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.16);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.24);
    this.bell(1046.5, t + 0.08, 0.045);
  }

  private playFarmCoin(amount: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const base = amount > 150 ? 1046.5 : 880.0;
    this.bell(base, ctx.currentTime, 0.035);
    this.bell(base * 1.25, ctx.currentTime + 0.05, 0.025);
  }

  private playShopChime(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    [523.25, 659.25, 783.99].forEach((freq, i) => this.bell(freq, ctx.currentTime + i * 0.07, 0.05));
  }

  private playFarmGift(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const notes = [783.99, 1046.5, 1318.5, 1567.98];
    notes.forEach((freq, i) => this.bell(freq, ctx.currentTime + 0.12 + i * 0.12, 0.055));
  }

  private playSleepChime(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [523.25, 392.0, 329.63].forEach((freq, i) => this.bell(freq, t + i * 0.42, 0.04));
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 130.81;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.028, t + 1.2);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + 3.3);
  }

  /** Morning birds after the player pushes the door open. */
  private playMorningBirds(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (let i = 0; i < 5; i++) {
      const start = t + i * 0.17;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const base = 2200 + (i % 3) * 280;
      osc.frequency.setValueAtTime(base, start);
      osc.frequency.linearRampToValueAtTime(base * 1.22, start + 0.06);
      osc.frequency.exponentialRampToValueAtTime(base * 0.9, start + 0.16);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.018, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(start);
      osc.stop(start + 0.22);
    }
    [523.25, 659.25, 783.99].forEach((freq, i) => this.bell(freq, t + 0.2 + i * 0.14, 0.04));
  }

  private playLotusChime(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const notes = [1046.5, 1174.66, 1318.5, 1567.98, 1760.0];
    notes.forEach((freq, i) => this.bell(freq, ctx.currentTime + i * 0.24, 0.028));
  }

  private playFishingCast(): void {
    if (!this.ctx || !this.master) return;
    this.playSplash(0.55);
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.24);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.03, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.34);
  }

  private playFishingBite(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.01;
    this.bell(1318.5, t, 0.1);
    this.bell(1760.0, t + 0.09, 0.07);
    this.playSplash(0.32);
  }

  private playFishingCaught(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const notes = [659.25, 783.99, 987.77, 1318.5, 1567.98];
    notes.forEach((freq, i) => this.bell(freq, ctx.currentTime + 0.05 + i * 0.12, 0.075));
  }

  private playFishingEscape(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, t);
    osc.frequency.exponentialRampToValueAtTime(196, t + 0.36);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.035, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.5);
  }

  /** v0.9 low splash + soft warning pulse before a fish bursts away. */
  private playFishingBurstWarning(): void {
    if (!this.ctx || !this.master) return;
    this.playSplash(0.24);
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.02;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(196, t);
    osc.frequency.linearRampToValueAtTime(146.8, t + 0.3);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.024, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.36);
  }

  private playCookingChime(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    [523.25, 659.25, 880].forEach((freq, i) =>
      this.bell(freq, ctx.currentTime + i * 0.09, 0.045),
    );
  }

  private playBottleStamp(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    [783.99, 1046.5, 1318.5, 1567.98].forEach((freq, i) =>
      this.bell(freq, ctx.currentTime + 0.05 + i * 0.13, 0.06),
    );
  }

  private playDecorChime(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    [783.99, 987.77, 1174.66].forEach((freq, i) =>
      this.bell(freq, ctx.currentTime + i * 0.08, 0.05),
    );
  }

  private playMarketFanfare(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1046.5, 1318.5];
    notes.forEach((freq, i) => this.bell(freq, ctx.currentTime + 0.08 + i * 0.15, 0.065));
  }

  // ---- v1.5 Slumbering Cloister cues --------------------------------------

  /**
   * Single subscriber for `dungeon:sfx`. Silent until unlock() has built the
   * graph; the mute gate and master gain still apply to every cue below.
   */
  private playDungeonSfx(kind: DungeonSfxKind): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + 0.02;

    switch (kind) {
      case 'enter': {
        // Low tide swell + rising A4-E5 windbells.
        this.tone(DUNGEON_HZ.A2, t, 0.022, 2.6, { attack: 0.35, hold: 0.7 });
        this.tone(DUNGEON_HZ.E3, t + 0.05, 0.016, 2.5, { attack: 0.45, hold: 0.6 });
        this.noisePuff(t, 0.024, 1.4, 'lowpass', 480, 260);
        this.bell(DUNGEON_HZ.A4, t + 0.16, 0.05);
        this.bell(DUNGEON_HZ.E5, t + 0.42, 0.055);
        this.dungeonRuneStep = 0;
        return;
      }
      case 'step': {
        // Very light stone landing + one short overtone.
        this.tone(DUNGEON_HZ.E3, t, 0.03, 0.12, { attack: 0.006, glideTo: 98 });
        this.noisePuff(t, 0.015, 0.075, 'lowpass', 620, 240);
        this.tone(DUNGEON_HZ.G5, t + 0.035, 0.016, 0.2, { attack: 0.01 });
        return;
      }
      case 'treasure': {
        // C5-E5-G5-B5 music-box arpeggio + golden-sand shimmer.
        const notes = [DUNGEON_HZ.C5, DUNGEON_HZ.E5, DUNGEON_HZ.G5, DUNGEON_HZ.B5];
        notes.forEach((freq, i) => this.bell(freq, t + i * 0.095, 0.04 + i * 0.0015));
        this.noisePuff(t + 0.27, 0.012, 0.34, 'highpass', 5200, 7000);
        this.noisePuff(t + 0.41, 0.008, 0.24, 'highpass', 6200, 7600);
        this.tone(DUNGEON_HZ.C6, t + 0.36, 0.008, 0.3, { attack: 0.01 });
        return;
      }
      case 'moss': {
        // Soft green F5-A5 with a short leafy breath.
        this.bell(DUNGEON_HZ.F5, t, 0.048);
        this.bell(DUNGEON_HZ.A5, t + 0.16, 0.05);
        this.noisePuff(t + 0.03, 0.015, 0.55, 'bandpass', 1200, 2100);
        return;
      }
      case 'lore': {
        // One distant D4 bell with a low body and airy tail.
        this.bell(DUNGEON_HZ.D4, t, 0.06);
        this.tone(DUNGEON_HZ.D3, t, 0.02, 2.0, { attack: 0.25, hold: 0.35 });
        this.noisePuff(t + 0.08, 0.02, 1.3, 'bandpass', 900, 1600);
        return;
      }
      case 'relic': {
        // Five rising windbells over a low A/E pad.
        const notes = [DUNGEON_HZ.A4, DUNGEON_HZ.C5, DUNGEON_HZ.E5, DUNGEON_HZ.G5, DUNGEON_HZ.A5];
        notes.forEach((freq, i) => this.bell(freq, t + i * 0.11, 0.033 + i * 0.00125));
        this.tone(DUNGEON_HZ.A2, t, 0.012, 2.7, { attack: 0.35, hold: 0.7 });
        this.tone(DUNGEON_HZ.E3, t + 0.05, 0.008, 2.5, { attack: 0.45, hold: 0.6 });
        return;
      }
      case 'altar': {
        // D5-E5-G5 pentatonic rise with a warm triangle body.
        [DUNGEON_HZ.D5, DUNGEON_HZ.E5, DUNGEON_HZ.G5].forEach((freq, i) =>
          this.bell(freq, t + i * 0.12, 0.043 + i * 0.002),
        );
        this.tone(DUNGEON_HZ.D4, t, 0.016, 2.2, { type: 'triangle', attack: 0.25, hold: 0.5 });
        this.tone(DUNGEON_HZ.A4, t + 0.04, 0.009, 2.0, { attack: 0.25, hold: 0.4 });
        return;
      }
      case 'trial_start': {
        // Three smooth low bells: A3 -> C4 -> E4, over a quiet A2 bed.
        [DUNGEON_HZ.A3, DUNGEON_HZ.C4, DUNGEON_HZ.E4].forEach((freq, i) =>
          this.bell(freq, t + i * 0.26, 0.052 + i * 0.002),
        );
        this.tone(DUNGEON_HZ.A2, t, 0.02, 2.3, { attack: 0.3, hold: 0.5 });
        this.dungeonRuneStep = 0;
        return;
      }
      case 'trial_hit': {
        const rune = DUNGEON_RUNES[this.dungeonRuneStep % DUNGEON_RUNES.length];
        this.dungeonRuneStep = (this.dungeonRuneStep + 1) % DUNGEON_RUNES.length;
        this.tone(rune.toneHz, t, 0.055, 0.42, { attack: 0.01 });
        this.tone(rune.toneHz * 2.01, t, 0.02, 0.3, { attack: 0.01 });
        this.bell(rune.toneHz, t, 0.022);
        return;
      }
      case 'trial_miss': {
        // Two soft descending tones; deliberately no noise burst.
        this.tone(DUNGEON_HZ.E5, t, 0.05, 0.62, { attack: 0.02 });
        this.tone(DUNGEON_HZ.C5, t + 0.17, 0.046, 0.74, { attack: 0.02 });
        this.tone(DUNGEON_HZ.A3, t, 0.018, 1.2, { attack: 0.25 });
        this.dungeonRuneStep = 0;
        return;
      }
      case 'trial_win': {
        // C5-D5-E5-G5-C6 music-box phrase with a soft C4 cushion.
        const notes = [DUNGEON_HZ.C5, DUNGEON_HZ.D5, DUNGEON_HZ.E5, DUNGEON_HZ.G5, DUNGEON_HZ.C6];
        notes.forEach((freq, i) => this.bell(freq, t + i * 0.105, 0.038 + i * 0.0008));
        this.tone(DUNGEON_HZ.C4, t, 0.01, 2.0, { attack: 0.2, hold: 0.45 });
        this.dungeonRuneStep = 0;
        return;
      }
      case 'floor': {
        // Three descending stone landings, then a rising tide glissando.
        this.tone(DUNGEON_HZ.G3, t, 0.028, 0.12, { attack: 0.006, glideTo: DUNGEON_HZ.D3 });
        this.noisePuff(t, 0.013, 0.085, 'lowpass', 620, 230);
        this.tone(DUNGEON_HZ.E3, t + 0.12, 0.026, 0.12, { attack: 0.006, glideTo: 123.47 });
        this.noisePuff(t + 0.12, 0.013, 0.085, 'lowpass', 550, 230);
        this.tone(DUNGEON_HZ.C3, t + 0.24, 0.026, 0.13, { attack: 0.006, glideTo: 98 });
        this.noisePuff(t + 0.24, 0.013, 0.085, 'lowpass', 480, 230);
        this.tone(DUNGEON_HZ.C4, t + 0.32, 0.038, 0.9, { attack: 0.16, glideTo: DUNGEON_HZ.C5 });
        this.tone(DUNGEON_HZ.G4, t + 0.4, 0.026, 0.85, { attack: 0.18, glideTo: DUNGEON_HZ.G5 });
        this.noisePuff(t + 0.32, 0.024, 0.95, 'bandpass', 700, 2200);
        return;
      }
      case 'extract': {
        // Four descending, fading windbells + a satisfied C/G low tone.
        const notes = [DUNGEON_HZ.A5, DUNGEON_HZ.G5, DUNGEON_HZ.E5, DUNGEON_HZ.C5];
        notes.forEach((freq, i) => this.bell(freq, t + i * 0.15, 0.048 - i * 0.0045));
        this.tone(DUNGEON_HZ.C3, t + 0.2, 0.034, 2.2, { attack: 0.3, hold: 0.65 });
        this.tone(DUNGEON_HZ.G3, t + 0.24, 0.018, 2.0, { attack: 0.3, hold: 0.55 });
        return;
      }
      case 'clear': {
        // The fullest cue: seven rising notes, a long low pad and a fading echo.
        const rise = [
          DUNGEON_HZ.C5,
          DUNGEON_HZ.D5,
          DUNGEON_HZ.E5,
          DUNGEON_HZ.G5,
          DUNGEON_HZ.A5,
          DUNGEON_HZ.C6,
          DUNGEON_HZ.E6,
        ];
        rise.forEach((freq, i) => this.bell(freq, t + i * 0.12, 0.03 + i * 0.0009));
        this.tone(DUNGEON_HZ.C3, t, 0.012, 4.2, { attack: 0.5, hold: 1.5 });
        this.tone(DUNGEON_HZ.G3, t + 0.05, 0.008, 4.0, { attack: 0.5, hold: 1.4 });
        this.tone(DUNGEON_HZ.E4, t + 0.1, 0.005, 3.8, { attack: 0.5, hold: 1.3 });
        [DUNGEON_HZ.E6, DUNGEON_HZ.C6, DUNGEON_HZ.G5, DUNGEON_HZ.E5].forEach((freq, i) =>
          this.bell(freq, t + 1.0 + i * 0.23, 0.014 - i * 0.0025),
        );
        this.noisePuff(t + 0.15, 0.01, 2.2, 'lowpass', 650, 1500);
        this.dungeonRuneStep = 0;
        return;
      }
      case 'upgrade': {
        // E5-A5 "wick lights" + a short, high E6 confirmation.
        this.bell(DUNGEON_HZ.E5, t, 0.046);
        this.bell(DUNGEON_HZ.A5, t + 0.1, 0.05);
        this.tone(DUNGEON_HZ.E6, t + 0.2, 0.03, 0.3, { attack: 0.008 });
        this.noisePuff(t, 0.012, 0.1, 'highpass', 3200, 5200);
        return;
      }
    }
  }

  /** Short fire-and-forget oscillator envelope; the node stops by itself. */
  private tone(
    freq: number,
    when: number,
    volume: number,
    duration: number,
    options: { type?: OscillatorType; attack?: number; glideTo?: number; hold?: number } = {},
  ): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = options.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, when);
    if (options.glideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.glideTo), when + duration);
    }
    const gain = ctx.createGain();
    const level = Math.max(0.0002, volume);
    const attack = Math.max(0.004, Math.min(options.attack ?? 0.015, duration * 0.45));
    const peakAt = when + attack;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(level, peakAt);
    const hold = options.hold ?? 0;
    if (hold > 0.01) {
      const holdUntil = Math.min(peakAt + hold, when + duration - 0.04);
      if (holdUntil > peakAt) gain.gain.setValueAtTime(level, holdUntil);
    }
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(when);
    osc.stop(when + duration + 0.04);
  }

  /** Short filtered-noise breath using the shared 3 s noise buffer. */
  private noisePuff(
    when: number,
    volume: number,
    duration: number,
    filterType: BiquadFilterType,
    freqFrom: number,
    freqTo: number = freqFrom,
  ): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(freqFrom, when);
    if (freqTo !== freqFrom) {
      filter.frequency.exponentialRampToValueAtTime(freqTo, when + duration);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, volume),
      when + Math.min(0.03, duration * 0.3),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    src.start(when, Math.random() * 1.2, duration + 0.04);
  }
}
