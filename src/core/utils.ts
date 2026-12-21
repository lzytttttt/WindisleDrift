import type { BiomeWeights, RegionId, TimeOfDay, VehicleMode, VehicleState, WeatherType } from './types';

export const WATER_LEVEL = 0;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function invLerp(a: number, b: number, v: number): number {
  return clamp((v - a) / (b - a), 0, 1);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Frame-rate independent exponential damping. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function moveTowards(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

export function smoothMin(a: number, b: number, k: number): number {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return lerp(b, a, h) - k * h * (1 - h);
}

export function smoothMax(a: number, b: number, k: number): number {
  return -smoothMin(-a, -b, k);
}

export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Deterministic mulberry32 PRNG. */
export function createRng(seed = 1337): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface PolylineHit {
  distance: number;
  /** cumulative normalized progress along the polyline */
  progress: number;
  closestX: number;
  closestZ: number;
  segment: number;
  segmentT: number;
}

/** Distance from a point to a polyline, with progress information. */
export function distanceToPolyline(x: number, z: number, pts: readonly { x: number; z: number }[]): PolylineHit {
  let best = Infinity;
  let bestSeg = 0;
  let bestT = 0;
  let bestX = pts[0]?.x ?? x;
  let bestZ = pts[0]?.z ?? z;
  let total = 0;
  const lengths: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 0.0001;
    lengths.push(len);
    total += len;
  }
  let travelled = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 0.0001;
    let t = ((x - a.x) * dx + (z - a.z) * dz) / len2;
    t = clamp(t, 0, 1);
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 < best) {
      best = d2;
      bestSeg = i;
      bestT = t;
      bestX = px;
      bestZ = pz;
    }
    travelled += lengths[i];
  }
  const totalLen = total || 1;
  const progress =
    (lengths.slice(0, bestSeg).reduce((s, v) => s + v, 0) + lengths[bestSeg] * bestT) / totalLen;
  return {
    distance: Math.sqrt(best),
    progress: Number.isFinite(progress) ? progress : 0,
    closestX: bestX,
    closestZ: bestZ,
    segment: bestSeg,
    segmentT: bestT,
  };
}

/** Interpolate an optional per-point value along a polyline by its progress. */
export function samplePolylineValue(
  pts: readonly { x: number; z: number; y?: number; width?: number }[],
  hit: PolylineHit,
  key: 'y' | 'width',
  fallback: number,
): number {
  const a = pts[hit.segment];
  const b = pts[hit.segment + 1];
  if (!a || !b) return fallback;
  const av = a[key] ?? fallback;
  const bv = b[key] ?? fallback;
  return lerp(av, bv, hit.segmentT);
}

export const MODE_LABEL: Record<VehicleMode, string> = {
  LAND: '陆地',
  SHALLOW_WADE: '涉水',
  WATER_FLOAT: '航行',
  GLIDING: '滑翔',
};

export const WEATHER_LABEL: Record<WeatherType, string> = {
  CLEAR: '晴朗微风',
  SUNSHOWER: '太阳雨',
  MISTY: '山间柔雾',
  AURORA: '星夜极光',
};

export const TIME_LABEL: Record<TimeOfDay, string> = {
  DAWN: '晨曦',
  NOON: '晴昼',
  GOLDEN: '金昏',
  NIGHT: '星夜',
};

export const REGION_LABEL: Record<RegionId, string> = {
  BUS_STOP_MEADOW: '晴风车站',
  FLOWER_SEA: '风吹花海',
  MISTY_CREEK: '林雾溪谷',
  SNOW_MOUNTAIN: '白雪云顶山',
  STARLIGHT_ISLE: '星潮孤岛',
  SKY_ISLAND: '天空浮石秘境',
  WINDISLE_TOWN: '晴风小镇',
  TIDAL_CLOISTER: '沉眠回廊',
  OPEN_SEA: '远海',
};

export const REGION_POETIC: Record<RegionId, string> = {
  BUS_STOP_MEADOW: '风把草叶翻成一片温柔的绿浪',
  FLOWER_SEA: '漫山的花，正朝着同一阵风点头',
  MISTY_CREEK: '雪山的融水，把石头洗成了翡翠',
  SNOW_MOUNTAIN: '云在脚下，风里带着干净的凉意',
  STARLIGHT_ISLE: '灯塔把潮声，一圈一圈推向远方',
  SKY_ISLAND: '浮石停在云上，整片大陆都成了脚下的花园',
  WINDISLE_TOWN: '钟楼敲响时，面包香和海风一起拐过街角',
  TIDAL_CLOISTER: '潮水退去时，沉眠的石门为提灯的人睁开一线光',
  OPEN_SEA: '海面很宽，慢一点也没有关系',
};

export type { BiomeWeights, RegionId, TimeOfDay, VehicleMode, VehicleState, WeatherType };
