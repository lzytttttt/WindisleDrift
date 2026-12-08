import type { Engine } from '../core/Engine';
import type { EventBus } from '../core/EventBus';
import type { InputManager } from '../core/InputManager';
import type { SoundscapeEngine } from '../audio/SoundscapeEngine';
import type { MusicGenerator } from '../audio/MusicGenerator';
import type { SaveManager } from '../utils/SaveManager';

/** Shared, cycle-free dependency bag passed to every coordinator. */
export interface AppContext {
  engine: Engine;
  input: InputManager;
  events: EventBus;
  save: SaveManager;
  audio: SoundscapeEngine;
  music: MusicGenerator;
}
