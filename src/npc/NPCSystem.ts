import * as THREE from 'three';
import { NPC_DEFS } from '../config/v02Config';
import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import { clamp, damp } from '../core/utils';
import { createNPCVisual } from './NPCModels';
import type { BubbleEntry, NPCMood, NPCRuntime } from './NPCTypes';
import type { TerrainSampler } from '../world/TerrainSampler';

const EMOTE_ICON: Record<NPCMood, string> = {
  happy: '✨',
  wave: '🎵',
  surprise: '❗',
  think: '…',
  love: '❤️',
  splash: '💦',
};

const HORN_EMOTES: Record<string, NPCMood[]> = {
  okusu: ['wave', 'happy'],
  aoi: ['wave', 'love'],
  nami: ['happy', 'splash'],
  shiro: ['surprise', 'happy'],
  tomo: ['love', 'wave'],
  mugi: ['wave', 'happy'],
  guyu: ['happy', 'surprise'],
  qinghe: ['wave', 'love'],
  doudou: ['surprise', 'wave'],
};

/**
 * Distance-aware NPC presence: breathing, smooth look-at, horn reactions,
 * floating speech bubbles and dialogue hand-off to DialogueUI.
 */
export class NPCSystem {
  readonly group = new THREE.Group();
  private events: EventBus;
  private terrain: TerrainSampler;
  private npcs: NPCRuntime[] = [];
  private visits = new Map<string, { x: number; z: number; heading: number }>();
  private activeDialogue: NPCRuntime | null = null;
  private catMeowCooldown = 0;
  private celebrateTimer = 0;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private talkBubble: BubbleEntry = { id: '', x: 0, y: 0, z: 0, text: 'F · 交谈', kind: 'talk' };

  constructor(scene: THREE.Scene, terrain: TerrainSampler, events: EventBus) {
    this.events = events;
    this.terrain = terrain;
    for (const def of NPC_DEFS) {
      const visual = createNPCVisual(def.id);
      const ground = terrain.getHeight(def.x, def.z);
      visual.root.position.set(def.x, ground, def.z);
      visual.root.rotation.y = def.rotationY;
      visual.root.name = `NPC_${def.id}`;
      this.group.add(visual.root);
      this.npcs.push({
        id: def.id,
        name: def.name,
        subtitle: def.subtitle,
        position: new THREE.Vector3(def.x, ground, def.z),
        baseRotationY: def.rotationY,
        root: visual.root,
        headPivot: visual.headPivot,
        armPivot: visual.armPivot,
        catTail: visual.catTail,
        catGroup: visual.catGroup,
        bodyPivot: visual.bodyPivot,
        interactRadius: def.interactRadius,
        hornReactRadius: def.hornReactRadius,
        emoteTimer: 0,
        currentEmote: null,
        breathePhase: this.npcs.length * 1.37 + 0.4,
        hornCooldown: 0,
        lookYaw: 0,
      });
    }
    scene.add(this.group);
  }

  update(dt: number, time: number, state: VehicleState): void {
    this.catMeowCooldown = Math.max(0, this.catMeowCooldown - dt);
    this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);
    for (const npc of this.npcs) {
      npc.hornCooldown = Math.max(0, npc.hornCooldown - dt);
      npc.emoteTimer = Math.max(0, npc.emoteTimer - dt);
      if (this.celebrateTimer > 0) {
        npc.currentEmote = 'wave';
        npc.emoteTimer = 1.8 - ((time + npc.breathePhase) % 1.8);
      }
      const dx = state.position.x - npc.position.x;
      const dz = state.position.z - npc.position.z;
      const dist = Math.hypot(dx, dz);
      npc.root.visible = dist < 95;
      if (!npc.root.visible) continue;

      // natural breathing
      npc.root.scale.y = 1 + Math.sin(time * 2.2 + npc.breathePhase) * 0.012;
      npc.bodyPivot.rotation.z = Math.sin(time * 1.1 + npc.breathePhase) * 0.012;

      // smooth head look-at within 12 m
      let targetYaw = 0;
      if (dist < 12) {
        const worldAngle = Math.atan2(dx, dz);
        let local = worldAngle - npc.baseRotationY;
        while (local > Math.PI) local -= Math.PI * 2;
        while (local < -Math.PI) local += Math.PI * 2;
        targetYaw = clamp(local, -0.95, 0.95);
        const bodyTurn = clamp(local * 0.22, -0.28, 0.28);
        npc.root.rotation.y = damp(npc.root.rotation.y, npc.baseRotationY + bodyTurn, 3.4, dt);
      } else {
        npc.root.rotation.y = damp(npc.root.rotation.y, npc.baseRotationY, 2.4, dt);
      }
      npc.lookYaw = damp(npc.lookYaw, targetYaw, 6.0, dt);
      npc.headPivot.rotation.y = npc.lookYaw;
      npc.headPivot.rotation.x = clamp(-0.1 + Math.sin(time * 1.4 + npc.breathePhase) * 0.02, -0.2, 0.1);

      // horn feedback bounce + arm wave
      if (npc.emoteTimer > 0) {
        const t = 1.8 - npc.emoteTimer;
        const bounce = Math.max(0, Math.sin(t * 12)) * 0.16;
        npc.root.position.y = npc.position.y + bounce;
        npc.armPivot.rotation.z = Math.sin(t * 14) * 0.62;
        npc.headPivot.rotation.z = Math.sin(t * 10) * 0.08;
      } else {
        npc.root.position.y = damp(npc.root.position.y, npc.position.y, 12, dt);
        npc.armPivot.rotation.z = damp(npc.armPivot.rotation.z, 0, 6, dt);
        npc.headPivot.rotation.z = damp(npc.headPivot.rotation.z, 0, 6, dt);
      }

      if (npc.catTail) {
        const speed = npc.emoteTimer > 0 ? 9 : 2.4;
        npc.catTail.rotation.y = Math.sin(time * speed + 1.4) * (npc.emoteTimer > 0 ? 0.75 : 0.38);
      }

      if (npc.catGroup) {
        // 小柑 pads over to the Gull's wheels when it slows down near the lighthouse.
        let catX = 0;
        let catZ = 0;
        if (dist < 10 && Math.abs(state.speed) < 3.2) {
          const localAngle = Math.atan2(dx, dz) - npc.baseRotationY;
          const reach = clamp(dist - 1.4, 0, 2.4);
          catX = Math.sin(localAngle) * reach;
          catZ = Math.cos(localAngle) * reach;
        }
        npc.catGroup.position.x = damp(npc.catGroup.position.x, catX, 2.2, dt);
        npc.catGroup.position.z = damp(npc.catGroup.position.z, catZ, 2.2, dt);
        npc.catGroup.rotation.z = Math.sin(time * 5.4) * 0.02 * (Math.abs(catX) + Math.abs(catZ));
      }

      if (
        npc.id === 'tomo' &&
        dist < 6.5 &&
        Math.abs(state.speed) < 4.5 &&
        this.catMeowCooldown <= 0
      ) {
        this.catMeowCooldown = 22;
        this.events.emit('npc:catMeow', { npcId: 'tomo' });
      }
    }
  }

  /** v0.9: gently walk an existing resident over to a homestead picnic corner. */
  setVisit(npcId: string, x: number, z: number, heading: number): void {
    const npc = this.npcs.find((entry) => entry.id === npcId);
    if (!npc) return;
    if (!this.visits.has(npcId)) {
      this.visits.set(npcId, {
        x: npc.position.x,
        z: npc.position.z,
        heading: npc.baseRotationY,
      });
    }
    const ground = this.terrain.getHeight(x, z);
    npc.position.set(x, ground, z);
    npc.root.position.set(x, ground, z);
    npc.baseRotationY = heading;
    npc.root.rotation.y = heading;
  }

  /** Return a visiting resident to their original island post. */
  clearVisit(npcId: string): void {
    const npc = this.npcs.find((entry) => entry.id === npcId);
    const base = this.visits.get(npcId);
    if (!npc || !base) return;
    const ground = this.terrain.getHeight(base.x, base.z);
    npc.position.set(base.x, ground, base.z);
    npc.root.position.set(base.x, ground, base.z);
    npc.baseRotationY = base.heading;
    npc.root.rotation.y = base.heading;
    this.visits.delete(npcId);
  }

  clearAllVisits(): void {
    for (const npcId of [...this.visits.keys()]) this.clearVisit(npcId);
  }

  isVisiting(npcId: string): boolean {
    return this.visits.has(npcId);
  }

  /** Nearby NPCs react to the brass horn, even while the player drives past. */
  hornReact(px: number, pz: number): void {
    for (const npc of this.npcs) {
      const d = Math.hypot(npc.position.x - px, npc.position.z - pz);
      if (d > npc.hornReactRadius || npc.hornCooldown > 0) continue;
      const moods = HORN_EMOTES[npc.id] ?? ['happy'];
      const mood = moods[Math.floor(Math.random() * moods.length)];
      npc.currentEmote = mood;
      npc.emoteTimer = 1.8;
      npc.hornCooldown = 2.2;
      this.events.emit('npc:hornReact', { npcId: npc.id, emote: mood });
      if (npc.id === 'tomo') this.events.emit('npc:catMeow', { npcId: 'tomo' });
    }
  }

  /** V5.4 finale: every resident waves and bounces for the celebration. */
  celebrate(seconds: number): void {
    this.celebrateTimer = Math.max(this.celebrateTimer, seconds);
  }

  nearestInteractable(px: number, pz: number): NPCRuntime | null {
    let best: NPCRuntime | null = null;
    let bestDist = Infinity;
    for (const npc of this.npcs) {
      const d = Math.hypot(npc.position.x - px, npc.position.z - pz);
      if (d < npc.interactRadius && d < bestDist) {
        best = npc;
        bestDist = d;
      }
    }
    return best;
  }

  nearestBubble(px: number, pz: number): BubbleEntry | null {
    const npc = this.nearestInteractable(px, pz);
    if (!npc) return null;
    this.talkBubble.id = npc.id;
    this.talkBubble.x = npc.root.position.x;
    this.talkBubble.y = npc.root.position.y + npc.headPivot.position.y + 0.72;
    this.talkBubble.z = npc.root.position.z;
    this.talkBubble.text = 'F · 交谈';
    this.talkBubble.kind = 'talk';
    return this.talkBubble;
  }

  /** World-space bubbles for the DOM projection layer. */
  collectBubbles(out: BubbleEntry[]): void {
    out.length = 0;
    for (const npc of this.npcs) {
      if (npc.emoteTimer > 0 && npc.currentEmote) {
        out.push({
          id: `${npc.id}_emote`,
          x: npc.root.position.x,
          y: npc.root.position.y + npc.headPivot.position.y + 1.15,
          z: npc.root.position.z,
          text: EMOTE_ICON[npc.currentEmote],
          kind: 'emote',
        });
      }
    }
  }

  startDialogue(npc: NPCRuntime): void {
    this.activeDialogue = npc;
    const pos = npc.position.clone();
    this.events.emit('npc:dialogueStart', { npcId: npc.id, npcName: npc.name, npcPos: pos });
  }

  endDialogue(): NPCRuntime | null {
    const npc = this.activeDialogue;
    if (!npc) return null;
    this.activeDialogue = null;
    this.events.emit('npc:dialogueEnd', { npcId: npc.id });
    return npc;
  }

  get activeNpc(): NPCRuntime | null {
    return this.activeDialogue;
  }

  get all(): readonly NPCRuntime[] {
    return this.npcs;
  }

  /** Grounded anchors used by the v0.4 contact-shadow layer. */
  getShadowSpots(): { x: number; z: number; y: number }[] {
    return this.npcs.map((npc) => ({
      x: npc.position.x,
      z: npc.position.z,
      y: npc.position.y,
    }));
  }

  /** Debug / acceptance helper: returns the grounded NPC positions. */
  getDebugSnapshot(): { id: string; x: number; y: number; z: number }[] {
    return this.npcs.map((npc) => ({
      id: npc.id,
      x: Number(npc.position.x.toFixed(2)),
      y: Number(npc.position.y.toFixed(2)),
      z: Number(npc.position.z.toFixed(2)),
    }));
  }

  getWorldHeadPosition(id: string, out: THREE.Vector3): THREE.Vector3 | null {
    const npc = this.npcs.find((n) => n.id === id);
    if (!npc) return null;
    npc.headPivot.updateWorldMatrix(true, false);
    npc.headPivot.getWorldPosition(this.tmp);
    this.tmp2.set(0, 0.65, 0);
    out.copy(this.tmp).add(this.tmp2);
    return out;
  }
}
