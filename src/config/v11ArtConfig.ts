import type { TimeOfDay } from '../core/types';

/**
 * v1.1 Ghibli technical-art palette, interpolated by SkyAndWeather alongside
 * the existing four-phase environment palette. v1.3 adds per-phase contrast
 * and vibrance so晴朗正午 can stay vivid without pushing dawn / dusk / night.
 */
export interface ArtPalette {
  shadowTint: number;
  rimColor: number;
  rimStrength: number;
  sunScatterColor: number;
  sunScatterStrength: number;
  heightFogFalloff: number;
  heightFogBaseY: number;
  heightFogDensity: number;
  shadowLift: number;
  highlightGain: number;
  saturation: number;
  contrast: number;
  vibrance: number;
  vignetteStrength: number;
}

export const ART_PALETTES: Record<TimeOfDay, ArtPalette> = {
  DAWN: {
    shadowTint: 0x7286c2,
    rimColor: 0xffd3a6,
    rimStrength: 0.6,
    sunScatterColor: 0xffccaa,
    sunScatterStrength: 0.4,
    heightFogFalloff: 0.075,
    heightFogBaseY: 3.5,
    heightFogDensity: 0.0115,
    shadowLift: 0x08182a,
    highlightGain: 0xfff1df,
    saturation: 1.22,
    contrast: 1.07,
    vibrance: 0.14,
    vignetteStrength: 0.3,
  },
  NOON: {
    shadowTint: 0x5a8cc9,
    rimColor: 0xfff5dc,
    rimStrength: 0.52,
    sunScatterColor: 0xfff0c8,
    sunScatterStrength: 0.14,
    heightFogFalloff: 0.095,
    heightFogBaseY: 1.7,
    heightFogDensity: 0.0062,
    shadowLift: 0x071522,
    highlightGain: 0xfffbf2,
    saturation: 1.28,
    contrast: 1.1,
    vibrance: 0.22,
    vignetteStrength: 0.26,
  },
  GOLDEN: {
    shadowTint: 0x6a538e,
    rimColor: 0xffaa4f,
    rimStrength: 0.68,
    sunScatterColor: 0xffa94f,
    sunScatterStrength: 0.5,
    heightFogFalloff: 0.08,
    heightFogBaseY: 3.8,
    heightFogDensity: 0.0125,
    shadowLift: 0x140f26,
    highlightGain: 0xffe8c8,
    saturation: 1.25,
    contrast: 1.08,
    vibrance: 0.16,
    vignetteStrength: 0.34,
  },
  NIGHT: {
    shadowTint: 0x1c2d55,
    rimColor: 0x9bc8ff,
    rimStrength: 0.55,
    sunScatterColor: 0x9bc8ff,
    sunScatterStrength: 0.1,
    heightFogFalloff: 0.078,
    heightFogBaseY: 3.0,
    heightFogDensity: 0.0105,
    shadowLift: 0x071126,
    highlightGain: 0xe4efff,
    saturation: 1.2,
    contrast: 1.06,
    vibrance: 0.08,
    vignetteStrength: 0.36,
  },
};
