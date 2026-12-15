import type { BeaconDef } from '../core/types';

export interface RoutePoint {
  x: number;
  z: number;
  y?: number;
  width?: number;
}

export interface RegionDef {
  id:
    | 'BUS_STOP_MEADOW'
    | 'FLOWER_SEA'
    | 'MISTY_CREEK'
    | 'SNOW_MOUNTAIN'
    | 'STARLIGHT_ISLE'
    | 'WINDISLE_TOWN'
    | 'OPEN_SEA';
  name: string;
  centerX: number;
  centerZ: number;
  radius: number;
}

export const WORLD = {
  radius: 260,
  waterLevel: 0,
  seaFloor: -7.5,
  segments: 168,
  heightmapSize: 512,
  mainland: {
    centerX: 0,
    centerZ: -55,
    radiusX: 158,
    radiusZ: 112,
  },
  island: {
    centerX: 25,
    centerZ: 168,
    radius: 44,
    peakHeight: 15.5,
  },
  mountainPeak: { x: -10, z: -115, height: 46 },
  spawn: { x: 0, z: 24, heading: Math.PI },
  boundaryRadius: 230,
} as const;

/**
 * The drivable switchback corridor that lets the Gull-01 climb from the
 * station meadow to the 46 m cloud peak. `y` is the target road surface;
 * the terrain sampler blends the mountain into this profile inside a 4 m
 * carriageway so the whole ascent stays comfortably under 22°.
 */
export const MOUNTAIN_ROAD: RoutePoint[] = [
  { x: 0, z: 8, y: 6.35 },
  { x: -16, z: -16, y: 8.4 },
  { x: 2, z: -34, y: 11.0 },
  { x: 30, z: -48, y: 14.1 },
  { x: 42, z: -66, y: 17.6 },
  { x: 16, z: -78, y: 21.0 },
  { x: -16, z: -82, y: 24.4 },
  { x: -40, z: -96, y: 28.3 },
  { x: -20, z: -108, y: 34.0 },
  { x: 8, z: -112, y: 37.0 },
  { x: 26, z: -126, y: 40.0 },
  { x: 4, z: -136, y: 42.5 },
  { x: -9, z: -128, y: 44.0 },
];

export const SOUTH_ROAD: RoutePoint[] = [
  { x: 0, z: 8 },
  { x: 4, z: 24 },
  { x: 2, z: 40 },
  { x: 6, z: 54 },
  { x: 11, z: 66 },
];

export const EAST_ROAD: RoutePoint[] = [
  { x: 0, z: 8 },
  { x: 24, z: 4 },
  { x: 52, z: 0 },
  { x: 78, z: -4 },
  { x: 96, z: -6 },
  { x: 110, z: 8 },
  { x: 118, z: 26 },
  { x: 124, z: 44 },
];

export const WEST_ROAD: RoutePoint[] = [
  { x: 0, z: 8 },
  { x: -20, z: 12 },
  { x: -42, z: 15 },
  { x: -58, z: 11 },
  { x: -68, z: 4 },
];

/** v1.3 town spur: leaves the west lane and climbs gently to the town gate. */
export const TOWN_ROAD: RoutePoint[] = [
  { x: -42, z: 15 },
  { x: -40.2, z: 19 },
  { x: -38.2, z: 23.2 },
  { x: -36.6, z: 28.3 },
];

/** Visual + biome roads. */
export const ROADS: { points: RoutePoint[]; width: number }[] = [
  { points: SOUTH_ROAD, width: 2.2 },
  { points: EAST_ROAD, width: 2.2 },
  { points: WEST_ROAD, width: 1.8 },
  { points: MOUNTAIN_ROAD, width: 3.4 },
  { points: TOWN_ROAD, width: 2.4 },
];

/**
 * Snowmelt creek, descending from the mountain's western shoulder into an
 * emerald tidal lagoon. `y` is the visible water surface, `width` the water
 * ribbon half-width.
 */
export const CREEK: RoutePoint[] = [
  { x: -62, z: -90, y: 13.2, width: 2.2 },
  { x: -52, z: -64, y: 10.2, width: 3.0 },
  { x: -54, z: -38, y: 7.3, width: 3.8 },
  { x: -64, z: -14, y: 4.5, width: 5.0 },
  { x: -76, z: 8, y: 2.0, width: 7.0 },
  { x: -86, z: 28, y: 0.4, width: 8.0 },
  { x: -94, z: 48, y: -0.8, width: 10.0 },
  { x: -101, z: 68, y: -1.8, width: 12.0 },
];

export const REGIONS: RegionDef[] = [
  { id: 'BUS_STOP_MEADOW', name: '林间车站与晴风草坡', centerX: 0, centerZ: 8, radius: 52 },
  { id: 'FLOWER_SEA', name: '风吹花海坡', centerX: 100, centerZ: -2, radius: 64 },
  { id: 'MISTY_CREEK', name: '林雾溪谷与遗迹浅滩', centerX: -76, centerZ: 14, radius: 52 },
  { id: 'SNOW_MOUNTAIN', name: '白雪云顶山', centerX: -12, centerZ: -108, radius: 70 },
  { id: 'STARLIGHT_ISLE', name: '星潮孤岛', centerX: 25, centerZ: 168, radius: 72 },
  { id: 'WINDISLE_TOWN', name: '晴风小镇', centerX: -37, centerZ: 35.5, radius: 30 },
  { id: 'OPEN_SEA', name: '远海', centerX: 0, centerZ: 0, radius: 260 },
];

export const LANDMARKS = {
  station: { x: 3, z: 5 },
  camphor: { x: -8, z: 6 },
  cottage: { x: 16, z: -3 },
  windmill: { x: 108, z: -8 },
  creekArch: { x: -82, z: 12 },
  creekBridge: { x: -68, z: 4 },
  pavilion: { x: -19, z: -126 },
  lighthouse: { x: 18, z: 188 },
  seaArch: { x: 52, z: 150 },
  pier: { x: 46, z: 160 },
  summit: { x: -9, z: -128 },
} as const;

export const BEACONS: BeaconDef[] = [
  { id: 0, name: '古樟风铃', x: 5, z: 14, region: 'BUS_STOP_MEADOW', water: false },
  { id: 1, name: '晴湾沙丘', x: 4, z: 55, region: 'BUS_STOP_MEADOW', water: false },
  { id: 2, name: '风车花丘', x: 104, z: -2, region: 'FLOWER_SEA', water: false },
  { id: 3, name: '花海悬崖', x: 127, z: 30, region: 'FLOWER_SEA', water: false },
  { id: 4, name: '溪谷石拱', x: -80, z: 12, region: 'MISTY_CREEK', water: true },
  { id: 5, name: '上游碧潭', x: -54, z: -42, region: 'MISTY_CREEK', water: true },
  { id: 6, name: '松林拐角', x: 29, z: -47, region: 'SNOW_MOUNTAIN', water: false },
  { id: 7, name: '半山雪坡', x: -20, z: -108, region: 'SNOW_MOUNTAIN', water: false },
  { id: 8, name: '云顶展望', x: -9, z: -130, region: 'SNOW_MOUNTAIN', water: false },
  { id: 9, name: '海峡浮标', x: 50, z: 104, region: 'OPEN_SEA', water: true },
  { id: 10, name: '海蚀拱门', x: 52, z: 151, region: 'STARLIGHT_ISLE', water: true },
  { id: 11, name: '灯塔高台', x: 18, z: 182, region: 'STARLIGHT_ISLE', water: false },
];

/** Fallback / reset spots spread across the world; R picks the nearest. */
export const RESET_SPOTS: { x: number; z: number }[] = [
  { x: 0, z: 24 },
  { x: 4, z: 45 },
  { x: 78, z: -4 },
  { x: 112, z: 22 },
  { x: -60, z: 10 },
  { x: -16, z: -16 },
  { x: 16, z: -78 },
  { x: -9, z: -128 },
  { x: 10, z: 190 },
  { x: -36.6, z: 27.9 },
];

export const DEBUG_TUNING = {
  grassWind: 1.0,
  flowerWind: 1.0,
  waveHeight: 1.0,
  exposure: 0.95,
  bloomStrength: 0.13,
  cameraDistance: 8.8,
  timeFlow: 1.0,
};
