import type * as THREE from 'three';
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

  // ---- v0.2 -----------------------------------------------------------
  'vehicle:driftStart': { isSnow: boolean };
  'vehicle:driftEnd': { charged: boolean };
  'vehicle:miniTurbo': { intensity: number };
  'vehicle:impactShake': { strength: number };
  'npc:hornReact': { npcId: string; emote: string };
  'npc:dialogueStart': { npcId: string; npcName: string; npcPos: THREE.Vector3 };
  'npc:dialogueEnd': { npcId: string };
  'npc:catMeow': { npcId: string };
  'delivery:accepted': { questId: string; cargoType: 'flower_basket' | 'lantern' | 'mailbag' };
  'delivery:completed': { questId: string; unlockedPaintId: string };
  'shard:collected': { shardId: number; totalCollected: number };
  'challenge:started': { challengeId: string; totalRings: number };
  'challenge:ringPassed': { challengeId: string; ringIndex: number; totalRings: number };
  'challenge:finished': { challengeId: string; timeSec: number; isNewBest: boolean };
  'challenge:cancelled': { challengeId: string };
  'postcard:unlocked': { postcardId: string; title: string };
  'bell:rung': { position: THREE.Vector3 };
  'paint:changed': { paintId: string; name: string };
  'sonar:pulse': { targetX: number; targetZ: number; label: string };
  'journal:toggle': { open: boolean };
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
