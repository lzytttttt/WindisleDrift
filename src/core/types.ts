/** Core shared contracts for the whole world. */

export type VehicleMode = 'LAND' | 'SHALLOW_WADE' | 'WATER_FLOAT' | 'GLIDING';
export type TimeOfDay = 'DAWN' | 'NOON' | 'GOLDEN' | 'NIGHT';
export type WeatherType = 'CLEAR' | 'SUNSHOWER' | 'MISTY' | 'AURORA';
export type QualityLevel = 'low' | 'medium' | 'high';
export type RegionId =
  | 'BUS_STOP_MEADOW'
  | 'FLOWER_SEA'
  | 'MISTY_CREEK'
  | 'SNOW_MOUNTAIN'
  | 'STARLIGHT_ISLE'
  | 'SKY_ISLAND'
  | 'WINDISLE_TOWN'
  | 'TIDAL_CLOISTER'
  | 'OPEN_SEA';

export interface BiomeWeights {
  sand: number;
  meadow: number;
  flowerSea: number;
  valley: number;
  snow: number;
  road: number;
}

export interface DriveInput {
  throttle: number; // -1 .. 1
  steer: number; // -1 .. 1 (left negative)
  boost: boolean;
  jump: boolean;
}

export const EMPTY_INPUT: DriveInput = { throttle: 0, steer: 0, boost: false, jump: false };

export interface VehicleState {
  position: { x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
  heading: number;
  speed: number;
  steerAngle: number;
  mode: VehicleMode;
  amphibiousMorph: number;
  pitch: number;
  roll: number;
  isBoosting: boolean;
  waterDepth: number;
  currentRegion: RegionId;
  surfaceBiome: BiomeWeights;

  // ---- v0.2 vehicle feel ------------------------------------------------
  boost: number;
  boostCapacity: number;
  drifting: boolean;
  driftTime: number;
  driftCharge: number;
  miniTurbo: number;
  visualSlipYaw: number;
  longitudinalAccel: number;
  suspensionDip: number;
  beachAssist: number;

  // ---- v0.3 glider ------------------------------------------------------
  /** Height of the hull above the local terrain / water / sky island top. */
  altitude: number;
  gliderMorph: number;
  gliderBank: number;
  thermalLift: number;
}

export const ZERO_BIOME: BiomeWeights = {
  sand: 0,
  meadow: 0,
  flowerSea: 0,
  valley: 0,
  snow: 0,
  road: 0,
};

export function createVehicleState(x: number, y: number, z: number): VehicleState {
  return {
    position: { x, y, z },
    velocity: { x: 0, y: 0, z: 0 },
    heading: 0,
    speed: 0,
    steerAngle: 0,
    mode: 'LAND',
    amphibiousMorph: 0,
    pitch: 0,
    roll: 0,
    isBoosting: false,
    waterDepth: 0,
    currentRegion: 'BUS_STOP_MEADOW',
    surfaceBiome: { ...ZERO_BIOME },
    boost: 100,
    boostCapacity: 100,
    drifting: false,
    driftTime: 0,
    driftCharge: 0,
    miniTurbo: 0,
    visualSlipYaw: 0,
    longitudinalAccel: 0,
    suspensionDip: 0,
    beachAssist: 0,
    altitude: 0,
    gliderMorph: 0,
    gliderBank: 0,
    thermalLift: 0,
  };
}

export interface ObstacleCircle {
  x: number;
  z: number;
  radius: number;
}

export interface BeaconDef {
  id: number;
  name: string;
  x: number;
  z: number;
  region: RegionId;
  water: boolean;
}

export interface PaletteColors {
  skyZenith: number;
  skyHorizon: number;
  sunColor: number;
  hemiSky: number;
  hemiGround: number;
  fogColor: number;
  waterShallow: number;
  waterDeep: number;
  grassBase: number;
  grassTip: number;
  snowLit: number;
  snowShadow: number;
  shadowTint: number;
}

export interface TimePalette extends PaletteColors {
  sunIntensity: number;
  hemiIntensity: number;
  fogDensity: number;
  starStrength: number;
  lampStrength: number;
  sunDir: [number, number, number];
}
