import type { RegionId } from '../core/types';

export interface FastTravelSpot {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  z: number;
  y?: number;
  region: RegionId;
  /** The floating island needs an absolute platform height at arrival. */
  skyIsland?: boolean;
  /** Discovered when the Gull passes within this distance. */
  unlockRadius: number;
}

/**
 * Six core landmarks used by the watercolour map and instant travel.
 * Arrival points sit on flat, open ground beside each landmark.
 */
export const FAST_TRAVEL_SPOTS: FastTravelSpot[] = [
  {
    id: 'station',
    name: '林间车站',
    subtitle: '晴风站 · 古樟与龙猫站台',
    x: 2,
    z: 10,
    region: 'BUS_STOP_MEADOW',
    unlockRadius: 34,
  },
  {
    id: 'windmill',
    name: '花海风车',
    subtitle: '风吹花海 · 白色风车',
    x: 104,
    z: 4,
    region: 'FLOWER_SEA',
    unlockRadius: 32,
  },
  {
    id: 'creek',
    name: '溪谷木桥',
    subtitle: '林雾溪谷 · 石拱与水车',
    x: -63,
    z: 6,
    region: 'MISTY_CREEK',
    unlockRadius: 30,
  },
  {
    id: 'summit',
    name: '白雪云顶',
    subtitle: '云顶展望 · 鸟居与铜钟',
    x: -13,
    z: -126,
    region: 'SNOW_MOUNTAIN',
    unlockRadius: 32,
  },
  {
    id: 'lighthouse',
    name: '星潮孤岛',
    subtitle: '灯塔高台 · 潮声与红白塔',
    x: 11,
    z: 187,
    region: 'STARLIGHT_ISLE',
    unlockRadius: 34,
  },
  {
    id: 'sky_island',
    name: '天空浮石',
    subtitle: '浮石秘境 · 草坪与纪念风铃',
    x: 15,
    z: 99,
    region: 'SKY_ISLAND',
    skyIsland: true,
    unlockRadius: 26,
  },
  {
    id: 'town',
    name: '晴风小镇',
    subtitle: '晴风小镇 · 钟楼、面包房与喷泉广场',
    x: -36.6,
    z: 27.9,
    region: 'WINDISLE_TOWN',
    unlockRadius: 34,
  },
  {
    id: 'tidal_cloister',
    name: '沉眠回廊',
    subtitle: '潮汐台地 · 退潮时显现的古代观潮所',
    x: -50,
    z: -2.2,
    region: 'TIDAL_CLOISTER',
    unlockRadius: 28,
  },
];

export const DEFAULT_UNLOCKED_LANDMARKS = ['station'];

export interface PhotoFilterDef {
  id: string;
  name: string;
  css: string;
  /** Warm tint laid over the live view and baked into the postcard. */
  tint: string;
  vignette: number;
  grain: number;
}

export const PHOTO_FILTERS: PhotoFilterDef[] = [
  {
    id: 'clear',
    name: '原色晴空',
    css: 'none',
    tint: 'rgba(0, 0, 0, 0)',
    vignette: 0.06,
    grain: 0,
  },
  {
    id: 'kodak',
    name: '夏日柯达',
    css: 'saturate(1.14) contrast(1.06) brightness(1.03) sepia(0.07)',
    tint: 'rgba(255, 186, 120, 0.06)',
    vignette: 0.22,
    grain: 0.035,
  },
  {
    id: 'watercolor',
    name: '宫崎骏水彩',
    css: 'saturate(0.94) contrast(0.95) brightness(1.07) hue-rotate(-4deg)',
    tint: 'rgba(150, 226, 218, 0.07)',
    vignette: 0.1,
    grain: 0.02,
  },
  {
    id: 'golden',
    name: '黄昏旧梦',
    css: 'sepia(0.2) saturate(1.08) contrast(0.98) brightness(1.02) hue-rotate(-8deg)',
    tint: 'rgba(255, 152, 108, 0.12)',
    vignette: 0.28,
    grain: 0.055,
  },
];

/** Closed scenic loop used by the U-key autopilot. */
export const SCENIC_ROUTE: { x: number; z: number }[] = [
  { x: 2, z: 16 },
  { x: 6, z: 38 },
  { x: 16, z: 52 },
  { x: 38, z: 56 },
  { x: 62, z: 52 },
  { x: 84, z: 34 },
  { x: 98, z: 10 },
  { x: 110, z: -2 },
  { x: 118, z: 18 },
  { x: 120, z: 36 },
  { x: 104, z: 50 },
  { x: 80, z: 56 },
  { x: 54, z: 58 },
  { x: 32, z: 56 },
  { x: 16, z: 44 },
  { x: 4, z: 30 },
  { x: -12, z: 22 },
  { x: -34, z: 24 },
  { x: -54, z: 20 },
  { x: -66, z: 8 },
  { x: -58, z: 0 },
  { x: -36, z: 6 },
  { x: -16, z: 12 },
];

/**
 * V5.3 route B: a water-land sightseeing loop from the station, down the south
 * beach, through the sea arch, around Starlight Isle lighthouse and back along
 * the flower-sea coast. The Gull switches to float mode automatically.
 */
export const ISLAND_SCENIC_ROUTE: { x: number; z: number }[] = [
  { x: 2, z: 14 },
  { x: 4, z: 30 },
  { x: 4, z: 46 },
  { x: 8, z: 60 },
  { x: 16, z: 76 },
  { x: 28, z: 94 },
  { x: 42, z: 114 },
  { x: 50, z: 132 },
  { x: 52, z: 150 },
  { x: 44, z: 162 },
  { x: 30, z: 170 },
  { x: 22, z: 180 },
  { x: 18, z: 188 },
  { x: 10, z: 186 },
  { x: 8, z: 176 },
  { x: 16, z: 166 },
  { x: 30, z: 158 },
  { x: 46, z: 148 },
  { x: 58, z: 136 },
  { x: 72, z: 124 },
  { x: 88, z: 110 },
  { x: 102, z: 92 },
  { x: 112, z: 70 },
  { x: 110, z: 48 },
  { x: 100, z: 30 },
  { x: 92, z: 16 },
  { x: 102, z: 4 },
  { x: 114, z: -2 },
  { x: 120, z: 20 },
  { x: 112, z: 42 },
  { x: 96, z: 56 },
  { x: 76, z: 60 },
  { x: 54, z: 58 },
  { x: 34, z: 52 },
  { x: 16, z: 42 },
  { x: 4, z: 28 },
];

export const SCENIC_ROUTE_LABELS = {
  mainland: '大陆风景环线',
  island: '跨海登岛水陆线',
} as const;

export type ScenicRouteId = keyof typeof SCENIC_ROUTE_LABELS;
