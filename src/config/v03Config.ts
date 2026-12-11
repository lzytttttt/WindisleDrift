import type { QualityLevel, WeatherType } from '../core/types';

export interface WeatherDef {
  id: WeatherType;
  name: string;
  english: string;
  icon: string;
  hint: string;
}

export const WEATHER_ORDER: WeatherType[] = ['CLEAR', 'SUNSHOWER', 'MISTY', 'AURORA'];

export const WEATHER_DEFS: Record<WeatherType, WeatherDef> = {
  CLEAR: {
    id: 'CLEAR',
    name: '晴朗微风',
    english: 'CLEAR',
    icon: '☀',
    hint: '云影慢慢移过草坡，风里是青草与海盐的味道',
  },
  SUNSHOWER: {
    id: 'SUNSHOWER',
    name: '狐狸嫁女太阳雨',
    english: 'SUNSHOWER',
    icon: '☂',
    hint: '金色阳光里落下银白细雨，一道彩虹桥正跨过海峡',
  },
  MISTY: {
    id: 'MISTY',
    name: '山间柔雾',
    english: 'MISTY',
    icon: '☁',
    hint: '水彩薄雾漫过溪谷，车站的暖灯提前亮了起来',
  },
  AURORA: {
    id: 'AURORA',
    name: '星夜极光',
    english: 'AURORA',
    icon: '✧',
    hint: '雪山高空摇曳着青紫极光，偶尔有金色流星划过',
  },
};

export interface ThermalDef {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
  height: number;
}

/** Four hand-placed updrafts that make the sky island reachable. */
export const THERMAL_DEFS: ThermalDef[] = [
  { id: 'flower_cliff', name: '花海悬崖暖流', x: 124, z: 38, radius: 10, height: 48 },
  { id: 'waterfall', name: '瀑布水雾暖流', x: -58, z: -80, radius: 10, height: 48 },
  { id: 'snow_slope', name: '雪山南坡暖流', x: 8, z: -76, radius: 10, height: 48 },
  { id: 'strait', name: '海峡中央暖流', x: 44, z: 100, radius: 10, height: 48 },
];

export interface ThermalColumn extends ThermalDef {
  baseY: number;
  topY: number;
}

export interface FlightPlatform {
  x: number;
  z: number;
  radius: number;
  getTopY: () => number;
}

/** Floating sky-stone gazebo, a love letter to Laputa. */
export const SKY_ISLAND = {
  x: 10,
  y: 34,
  z: 95,
  radius: 17.5,
  lawnRadius: 14.6,
  bobAmplitude: 0.4,
  bobSpeed: 0.52,
} as const;

export interface QualityPreset {
  id: QualityLevel;
  name: string;
  description: string;
  pixelRatio: number;
  grass: number;
  flowers: number;
  bloom: boolean;
  shadowMapSize: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: {
    id: 'low',
    name: '流畅',
    description: '手机浏览器 · 关阴影/分级 · 8k 草 / 4k 花',
    pixelRatio: 1.25,
    grass: 8000,
    flowers: 4000,
    bloom: false,
    shadowMapSize: 1024,
  },
  medium: {
    id: 'medium',
    name: '均衡',
    description: '轻薄本 / 平板 · 1024 柔影 + 绘本分级 · 16k 草',
    pixelRatio: 1.5,
    grass: 16000,
    flowers: 8000,
    bloom: true,
    shadowMapSize: 1024,
  },
  high: {
    id: 'high',
    name: '电影',
    description: '桌面核显 / 独显 · 25k 草 / 12k 花 · Bloom',
    pixelRatio: 2.0,
    grass: 25000,
    flowers: 12000,
    bloom: true,
    shadowMapSize: 2048,
  },
};

export function defaultQuality(): QualityLevel {
  if (typeof window === 'undefined') return 'high';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const small = Math.min(window.innerWidth, window.innerHeight) < 820;
  if (coarse) return small ? 'low' : 'medium';
  return 'high';
}

export const SKY_ISLAND_POSTCARD_ID = 'sky_promise';
