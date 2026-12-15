import type * as THREE from 'three';

export type NPCId =
  | 'okusu'
  | 'aoi'
  | 'nami'
  | 'shiro'
  | 'tomo'
  | 'mugi'
  | 'guyu'
  | 'qinghe'
  | 'doudou';

export type NPCMood = 'happy' | 'wave' | 'surprise' | 'think' | 'love' | 'splash';

export type DialogueAction =
  | 'ACCEPT_DELIVERY'
  | 'COMPLETE_DELIVERY'
  | 'START_CHALLENGE'
  | 'CYCLE_TIME'
  | 'CYCLE_WEATHER'
  | 'RING_BELL'
  | 'OPEN_FARM_SHOP'
  | 'DELIVER_FARM_ORDER'
  | 'CLAIM_VISIT_GIFT'
  | 'SLEEP_TO_MORNING'
  | 'CLOSE';

export interface DialogueChoice {
  label: string;
  action?: DialogueAction;
  payload?: string;
}

export interface DialoguePage {
  speaker: string;
  text: string;
  emote?: NPCMood;
  choices?: DialogueChoice[];
}

export interface DialogueContext {
  activeDeliveryId: string | null;
  completedDeliveries: string[];
  bellRungForQuest2: boolean;
  shardCount: number;
  postcardCount: number;
}

export interface NPCDefLike {
  id: NPCId;
  name: string;
}

export interface NPCRuntime {
  id: NPCId;
  name: string;
  subtitle: string;
  position: THREE.Vector3;
  baseRotationY: number;
  root: THREE.Group;
  headPivot: THREE.Group;
  armPivot: THREE.Group;
  catTail?: THREE.Group;
  catGroup?: THREE.Group;
  bodyPivot: THREE.Group;
  interactRadius: number;
  hornReactRadius: number;
  emoteTimer: number;
  currentEmote: NPCMood | null;
  breathePhase: number;
  hornCooldown: number;
  lookYaw: number;
}

export interface BubbleEntry {
  id: string;
  x: number;
  y: number;
  z: number;
  text: string;
  kind: 'talk' | 'emote';
}
