import type { EventBus } from '../core/EventBus';
import type { RegionId, TimeOfDay, WeatherType } from '../core/types';
import { clamp, damp } from '../core/utils';

export interface MusicContext {
  region: RegionId;
  timeOfDay: TimeOfDay;
  weather: WeatherType;
  gliding: boolean;
  dialogueOpen: boolean;
  celebration: boolean;
  marketDay: boolean;
  /** v1.5: inside the Slumbering Cloister (64 BPM, music box + pad, -5 st). */
  dungeon?: boolean;
}

const CHORDS_MIDI: number[][] = [
  [53, 57, 60, 64], // Fmaj7
  [55, 59, 62, 64], // G6
  [52, 55, 59, 62], // Em7
  [57, 60, 64, 67, 71], // Am9
  [50, 53, 57, 60], // Dm7
  [55, 60, 62, 65], // G7sus4
  [48, 52, 55, 59, 62], // Cmaj9
];

const MELODY_MIDI = [65, 67, 69, 72, 74, 77, 79, 81, 84];

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * 100 % procedural Ghibli-inspired piano / music-box score.
 *
 * F major / D minor colour chords at 76 BPM, sparse pentatonic notes with
 * deliberate 4–8 second rests, a warm electric-piano voice, stereo ping-pong
 * delay, adaptive music-box timbre and a soft string pad while gliding.
 */
export class MusicGenerator {
  private events: EventBus;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private enabledGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private dry: GainNode | null = null;
  private delaySend: GainNode | null = null;
  private unlocked = false;
  private userEnabled = true;
  private volume = 0.55;
  private duckTimer = 0;
  private hidden = false;
  private nextBarTime = 0;
  private barIndex = 0;
  private barsInPhrase = 0;
  private musicBoxBlend = 0;
  private padLevel = 0;
  private dungeonMode = false;
  private time = 0;
  private rngSeed = 9157;

  constructor(events: EventBus) {
    this.events = events;
    const duckEvents: (keyof import('../core/EventBus').GameEvents)[] = [
      'npc:dialogueStart',
      'bell:rung',
      'sky-chime:rung',
      'beacon-collected',
      'beacons-complete',
      'shard:collected',
      'postcard:unlocked',
      'challenge:finished',
    ];
    for (const event of duckEvents) {
      this.events.on(event as never, (() => this.duck()) as never);
    }
    document.addEventListener('visibilitychange', () => {
      this.hidden = document.visibilityState === 'hidden';
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      this.enabledGain?.gain.setTargetAtTime(
        this.hidden || !this.userEnabled ? 0 : 1,
        now,
        0.18,
      );
      if (!this.hidden) this.nextBarTime = Math.max(this.nextBarTime, now + 0.35);
    });
  }

  unlock(ctx: AudioContext, destination: AudioNode): void {
    if (this.unlocked) {
      void ctx.resume();
      return;
    }
    this.unlocked = true;
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.volume * 0.46;
    this.enabledGain = ctx.createGain();
    this.enabledGain.gain.value = this.userEnabled ? 1 : 0;
    this.duckGain = ctx.createGain();
    this.duckGain.gain.value = 1;
    this.out.connect(this.enabledGain);
    this.enabledGain.connect(this.duckGain);
    this.duckGain.connect(destination);

    this.dry = ctx.createGain();
    this.dry.gain.value = 0.86;
    this.dry.connect(this.duckGain);

    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 0.7;
    const warm = ctx.createBiquadFilter();
    warm.type = 'lowpass';
    warm.frequency.value = 1200;
    this.delaySend.connect(warm);

    const delayL = ctx.createDelay(1.2);
    const delayR = ctx.createDelay(1.2);
    delayL.delayTime.value = 0.28;
    delayR.delayTime.value = 0.42;
    const feedbackL = ctx.createGain();
    const feedbackR = ctx.createGain();
    feedbackL.gain.value = 0.28;
    feedbackR.gain.value = 0.28;
    const panL = ctx.createStereoPanner();
    const panR = ctx.createStereoPanner();
    panL.pan.value = -0.65;
    panR.pan.value = 0.65;
    const wet = ctx.createGain();
    wet.gain.value = 0.42;
    warm.connect(delayL);
    delayL.connect(panL);
    panL.connect(wet);
    delayL.connect(feedbackL);
    feedbackL.connect(delayR);
    delayR.connect(feedbackR);
    feedbackR.connect(delayL);
    delayR.connect(panR);
    panR.connect(wet);
    wet.connect(this.duckGain);

    this.nextBarTime = ctx.currentTime + 0.45;
    this.barIndex = 0;
    this.barsInPhrase = 0;
  }

  setEnabled(enabled: boolean): void {
    this.userEnabled = enabled;
    if (!this.ctx || !this.enabledGain) return;
    this.enabledGain.gain.setTargetAtTime(
      enabled && !this.hidden ? 1 : 0,
      this.ctx.currentTime,
      0.22,
    );
    if (enabled) this.nextBarTime = Math.max(this.nextBarTime, this.ctx.currentTime + 0.4);
  }

  get enabled(): boolean {
    return this.userEnabled;
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    if (this.ctx && this.out) {
      this.out.gain.setTargetAtTime(this.volume * 0.46, this.ctx.currentTime, 0.25);
    }
  }

  get currentVolume(): number {
    return this.volume;
  }

  /** -6 dB duck used by dialogue, bells and chimes. */
  duck(): void {
    this.duckTimer = Math.max(this.duckTimer, 2.2);
  }

  update(dt: number, context: MusicContext): void {
    if (!this.ctx || !this.unlocked) return;
    this.time += dt;
    this.duckTimer = Math.max(0, this.duckTimer - dt);
    const now = this.ctx.currentTime;
    this.duckGain?.gain.setTargetAtTime(this.duckTimer > 0 ? 0.5 : 1, now, 0.28);

    const snowy =
      context.region === 'SNOW_MOUNTAIN' ||
      context.region === 'SKY_ISLAND' ||
      context.weather === 'AURORA' ||
      context.timeOfDay === 'NIGHT';
    this.dungeonMode = context.dungeon === true;
    this.musicBoxBlend = damp(this.musicBoxBlend, this.dungeonMode || snowy ? 1 : 0, 0.45, dt);
    this.padLevel = damp(
      this.padLevel,
      this.dungeonMode || context.gliding || context.celebration ? 1 : 0,
      1.5,
      dt,
    );

    if (!this.userEnabled || this.hidden) return;
    if (this.nextBarTime < now) this.nextBarTime = now + 0.2;

    const bpm = this.dungeonMode
      ? 64
      : context.marketDay
        ? 92
        : context.weather === 'SUNSHOWER'
          ? 70
          : 76;
    const beat = 60 / bpm;
    const barLength = beat * 4;
    let guard = 0;
    while (this.nextBarTime < now + 0.7 && guard++ < 4) {
      const when = this.nextBarTime;
      const rest = this.scheduleBar(when, beat, context);
      this.nextBarTime = when + barLength + rest;
    }
  }

  private scheduleBar(when: number, beat: number, context: MusicContext): number {
    if (this.barsInPhrase >= 8) {
      this.barsInPhrase = 0;
      this.barIndex++;
      // Long, intentional breathing room so the sea and birds return.
      return 4 + this.rng() * 4;
    }
    const chord = CHORDS_MIDI[this.barIndex % CHORDS_MIDI.length];
    const box = this.musicBoxBlend > 0.55;
    const chordRoot = chord[0] - 12;

    // Gentle low root.
    this.playNote(this.noteFrequency(chordRoot), when, box ? 0.022 : 0.045, box, 0.9);
    // Sparse accompaniment, two soft chord tones.
    const accompBeats = this.rng() > 0.5 ? [0, 2] : [1.5, 3];
    for (const beatPos of accompBeats) {
      const note = chord[1 + Math.floor(this.rng() * (chord.length - 1))] + (box ? 12 : 0);
      this.playNote(this.noteFrequency(note), when + beatPos * beat, box ? 0.03 : 0.052, box, 0.8);
    }

    // 2–5 sparse melody notes, never on every beat.
    const count = 2 + Math.floor(this.rng() * 4);
    const used = new Set<number>();
    for (let i = 0; i < count; i++) {
      let slot = Math.floor(this.rng() * 8);
      while (used.has(slot) && used.size < 8) slot = (slot + 1) % 8;
      used.add(slot);
      const bias = this.rng();
      let midi: number;
      if (bias < 0.56) {
        const chordTone = chord[Math.floor(this.rng() * chord.length)] + (box ? 24 : 12);
        midi = chordTone;
      } else {
        midi = MELODY_MIDI[Math.floor(this.rng() * MELODY_MIDI.length)] + (box ? 12 : 0);
      }
      const velocity = (box ? 0.03 : 0.05) * (0.7 + this.rng() * 0.65);
      this.playNote(
        this.noteFrequency(midi),
        when + (slot * beat) / 2 + (this.rng() - 0.5) * 0.035,
        velocity,
        box,
        1,
      );
    }

    if (this.padLevel > 0.08) {
      const celebrationLift = context.celebration && !this.dungeonMode ? 1.6 : 1;
      this.playPad(
        chord,
        when,
        this.padLevel * (context.dialogueOpen ? 0.04 : 0.075) * celebrationLift,
      );
    }
    if (!this.dungeonMode) {
      if (context.celebration) {
        // Warm finale variation: a music-box sparkle above the chord, once per bar.
        const sparkle = chord[chord.length - 1] + 24;
        this.playNote(this.noteFrequency(sparkle), when + beat * 0.5, 0.035, true, 1.2);
        this.playNote(this.noteFrequency(sparkle + 7), when + beat * 2.5, 0.026, true, 1);
      }
      if (context.marketDay) {
        // Sunny market-day accordion/music-box lilt: two bright grace notes.
        const bright = chord[1] + 24;
        this.playNote(this.noteFrequency(bright), when + beat * 0.25, 0.024, true, 1.1);
        this.playNote(this.noteFrequency(bright + 4), when + beat * 1.75, 0.022, true, 1.1);
        this.playNote(this.noteFrequency(chord[0] + 12), when + beat * 3.1, 0.03, false, 0.8);
      }
    }

    this.barsInPhrase++;
    if (this.rng() > 0.62) this.barIndex++;
    return 0;
  }

  /**
   * v1.5: the dungeon score is transposed down a fourth (-5 semitones), keeping
   * the old world's pitch path byte-for-byte identical when dungeonMode is off.
   */
  private noteFrequency(midi: number): number {
    return midiToFreq(this.dungeonMode ? midi - 5 : midi);
  }

  private playNote(freq: number, when: number, velocity: number, box: boolean, echo: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.dry || !this.delaySend) return;
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = box ? 3400 : 1400;
    filter.Q.value = 0.4;

    const oscA = ctx.createOscillator();
    oscA.type = 'sine';
    oscA.frequency.value = freq;
    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = freq * (box ? 3.01 : 2.0);
    const harmonic = ctx.createGain();
    harmonic.gain.value = box ? 0.12 : 0.18;

    const attack = box ? 0.008 : 0.015;
    const release = box ? 3.2 + Math.random() * 1.2 : 1.8 + Math.random() * 0.9;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, velocity), when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + release);

    oscA.connect(gain);
    oscB.connect(harmonic);
    harmonic.connect(gain);
    gain.connect(filter);
    filter.connect(this.dry);
    if (echo > 0) {
      const send = ctx.createGain();
      send.gain.value = echo;
      filter.connect(send);
      send.connect(this.delaySend);
    }
    oscA.start(when);
    oscB.start(when);
    oscA.stop(when + release + 0.05);
    oscB.stop(when + release + 0.05);
  }

  private playPad(chord: number[], when: number, level: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.duckGain) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 820;
    filter.Q.value = 0.5;
    const gain = ctx.createGain();
    const entry = Math.max(0.0001, level);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(entry, when + 1.15);
    gain.gain.linearRampToValueAtTime(0.0001, when + 4.6);
    filter.connect(gain);
    gain.connect(this.duckGain);

    for (let i = 0; i < Math.min(3, chord.length); i++) {
      const midi = chord[i] - 12;
      for (const detune of [-6, 6]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = this.noteFrequency(midi);
        osc.detune.value = detune;
        osc.connect(filter);
        osc.start(when);
        osc.stop(when + 4.8);
      }
    }
  }

  // Deterministic local PRNG so the melodic character stays recognisably calm.
  private rng(): number {
    this.rngSeed = (this.rngSeed * 1664525 + 1013904223) >>> 0;
    return this.rngSeed / 4294967296;
  }

  dispose(): void {
    this.ctx = null;
    this.unlocked = false;
  }
}
