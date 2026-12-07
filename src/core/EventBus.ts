import type { RegionId, TimeOfDay, VehicleMode } from './types';

export interface GameEvents {
  'region-changed': { region: RegionId; name: string; poetic: string };
  'beacon-collected': { id: number; name: string; count: number; total: number };
  'beacons-complete': { total: number };
  'hint': { text: string; duration: number };
  'splash': { strength: number };
  'horn': { x: number; z: number };
  'photo-mode': { active: boolean };
  'hud-hidden': { hidden: boolean };
  'time-changed': { time: TimeOfDay };
  'mute-changed': { muted: boolean };
  'vehicle-mode': { mode: VehicleMode };
  'debug-toggle': { open: boolean };
  'beacon-near': { active: boolean; name: string };
}

type Listener<T> = (payload: T) => void;

/** Tiny type-safe event bus decoupling physics, audio, particles and UI. */
export class EventBus {
  private listeners = new Map<keyof GameEvents, Set<Listener<never>>>();

  on<K extends keyof GameEvents>(event: K, listener: Listener<GameEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<never>);
    return () => {
      set?.delete(listener as Listener<never>);
    };
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      (listener as Listener<GameEvents[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
