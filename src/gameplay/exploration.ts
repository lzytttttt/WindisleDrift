import { BEACONS } from '../config/worldConfig';
import { CHALLENGES, DELIVERY_QUESTS, POSTCARDS, SHARD_SPOTS } from '../config/v02Config';
import type { SaveManager } from '../utils/SaveManager';

export interface ExplorationCategory {
  id: string;
  label: string;
  count: number;
  total: number;
}

export interface ExplorationSummary {
  percent: number;
  collected: number;
  total: number;
  complete: boolean;
  categories: ExplorationCategory[];
}

const BEACON_TOTAL = BEACONS.length;
const SHARD_TOTAL = SHARD_SPOTS.length;
const DELIVERY_TOTAL = DELIVERY_QUESTS.length;
const POSTCARD_TOTAL = POSTCARDS.length;
const CHALLENGE_TOTAL = CHALLENGES.length;
const GRAND_TOTAL = BEACON_TOTAL + SHARD_TOTAL + DELIVERY_TOTAL + POSTCARD_TOTAL + CHALLENGE_TOTAL;

/**
 * Single source of truth for "晴风探索度". Every counter is read from the same
 * SaveManager snapshot the rest of the game writes to, so the journal badge,
 * the HUD toast and the 100 % ceremony can never disagree.
 */
export function getExplorationSummary(save: SaveManager): ExplorationSummary {
  const beaconCount = Math.min(BEACON_TOTAL, new Set(save.data.activatedBeacons).size);
  const shardCount = Math.min(SHARD_TOTAL, new Set(save.data.collectedShards).size);
  const deliveryCount = Math.min(DELIVERY_TOTAL, new Set(save.data.completedDeliveries).size);
  const postcardCount = Math.min(POSTCARD_TOTAL, new Set(save.data.unlockedPostcards).size);
  const challengeCount = CHALLENGES.reduce(
    (sum, challenge) => sum + (save.data.challengeBestTimes[challenge.id] !== undefined ? 1 : 0),
    0,
  );

  const categories: ExplorationCategory[] = [
    { id: 'beacons', label: '风铃信标', count: beaconCount, total: BEACON_TOTAL },
    { id: 'shards', label: '晴风星屑', count: shardCount, total: SHARD_TOTAL },
    { id: 'deliveries', label: '风之邮差', count: deliveryCount, total: DELIVERY_TOTAL },
    { id: 'postcards', label: '晴风明信片', count: postcardCount, total: POSTCARD_TOTAL },
    { id: 'challenges', label: '光环挑战', count: challengeCount, total: CHALLENGE_TOTAL },
  ];

  const collected = categories.reduce((sum, category) => sum + category.count, 0);
  const complete = collected >= GRAND_TOTAL;
  const percent = complete ? 100 : Math.floor((collected / GRAND_TOTAL) * 100);

  return { percent, collected, total: GRAND_TOTAL, complete, categories };
}
