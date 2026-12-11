import type { TimeOfDay } from '../core/types';

/**
 * v1.1 Ghibli technical-art palette, interpolated by SkyAndWeather alongside
 * the existing four-phase environment palette.
 */
export interface ArtPalette {
  shadowTint: number;
  rimColor: number;
  rimStrength: number;
  sunScatterColor: number;
  sunScatterStrength: number;
  heightFogFalloff: number;
  shadowLift: number;
  highlightGain: number;
  saturation: number;
  vignetteStrength: number;
}

export const ART_PALETTES: Record<TimeOfDay, ArtPalette> = {
  DAWN: {
    shadowTint: 0x7b8ec4,
    rimColor: 0xffd9b8,
    rimStrength: 0.34,
    sunScatterColor: 0xffd2b8,
    sunScatterStrength: 0.45,
    heightFogFalloff: 0.042,
    shadowLift: 0x0a1220,
    highlightGain: 0xfff4e6,
    saturation: 1.07,
    vignetteStrength: 0.16,
  },
  NOON: {
    shadowTint: 0x6792c2,
    rimColor: 0xfff9e8,
    rimStrength: 0.24,
    sunScatterColor: 0xfff3d6,
    sunScatterStrength: 0.22,
    heightFogFalloff: 0.065,
    shadowLift: 0x07131e,
    highlightGain: 0xfffcf5,
    saturation: 1.09,
    vignetteStrength: 0.14,
  },
  GOLDEN: {
    shadowTint: 0x6e5b8f,
    rimColor: 0xffb35c,
    rimStrength: 0.44,
    sunScatterColor: 0xffb35c,
    sunScatterStrength: 0.62,
    heightFogFalloff: 0.048,
    shadowLift: 0x120d1d,
    highlightGain: 0xffebd2,
    saturation: 1.12,
    vignetteStrength: 0.2,
  },
  NIGHT: {
    shadowTint: 0x1f3056,
    rimColor: 0x9ecbff,
    rimStrength: 0.3,
    sunScatterColor: 0x9ecbff,
    sunScatterStrength: 0.1,
    heightFogFalloff: 0.055,
    shadowLift: 0x060d1c,
    highlightGain: 0xe8f2ff,
    saturation: 1.04,
    vignetteStrength: 0.24,
  },
};
