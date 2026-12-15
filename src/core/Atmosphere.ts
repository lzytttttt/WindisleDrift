import type * as THREE from 'three';
import type { TimeOfDay } from './types';

/** Interpolated atmosphere shared by every shader, light and system. */
export interface AtmosphereState {
  time: TimeOfDay;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  skyZenith: THREE.Color;
  skyHorizon: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  fogColor: THREE.Color;
  waterShallow: THREE.Color;
  waterDeep: THREE.Color;
  grassBase: THREE.Color;
  grassTip: THREE.Color;
  snowLit: THREE.Color;
  snowShadow: THREE.Color;
  shadowTint: THREE.Color;
  cloudLit: THREE.Color;
  cloudShadow: THREE.Color;
  sunIntensity: number;
  hemiIntensity: number;
  fogDensity: number;
  starStrength: number;
  lampStrength: number;
  /** v1.1 shared art palette, interpolated with the four day phases. */
  artShadowTint: THREE.Color;
  artRimColor: THREE.Color;
  artSunScatterColor: THREE.Color;
  artShadowLift: THREE.Color;
  artHighlightGain: THREE.Color;
  rimStrength: number;
  sunScatterStrength: number;
  heightFogFalloff: number;
  heightFogBaseY: number;
  heightFogDensity: number;
  saturation: number;
  contrast: number;
  vibrance: number;
  vignetteStrength: number;
}
