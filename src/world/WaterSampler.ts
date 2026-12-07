import { CREEK, DEBUG_TUNING, WORLD } from '../config/worldConfig';
import { distanceToPolyline, samplePolylineValue } from '../core/utils';

/**
 * Deterministic wave field shared by buoyancy physics and the water shaders.
 * All three components use the same frequencies / phases as `waterShader.ts`.
 */
export class WaterSampler {
  getWaveHeight(x: number, z: number, time: number): number {
    const amp = 0.14 * DEBUG_TUNING.waveHeight;
    const w1 = Math.sin(x * 0.085 + z * 0.038 + time * 0.85);
    const w2 = Math.sin(-x * 0.046 + z * 0.11 + time * 1.24 + 1.7);
    const w3 = Math.sin(x * 0.17 - z * 0.14 + time * 1.9 + 3.1);
    return (w1 * 0.55 + w2 * 0.32 + w3 * 0.18) * amp * 2.2;
  }

  getOceanSurface(x: number, z: number, time: number): number {
    return WORLD.waterLevel + this.getWaveHeight(x, z, time);
  }

  /** Water surface of the creek at (x,z), or null when outside its ribbon. */
  getCreekSurface(x: number, z: number, time: number): number | null {
    const hit = distanceToPolyline(x, z, CREEK);
    if (hit.distance > 20) return null;
    const halfWidth = samplePolylineValue(CREEK, hit, 'width', 4);
    if (hit.distance > halfWidth * 1.55 + 1.5) return null;
    const y = samplePolylineValue(CREEK, hit, 'y', 0);
    const edgeDrop = Math.pow(hit.distance / (halfWidth * 1.55 + 0.001), 2) * 0.04;
    return y + Math.sin(time * 2.1 + hit.progress * 38) * 0.02 - edgeDrop;
  }

  /** Highest local water surface (sea, or the creek when it is above sea level). */
  getSurface(x: number, z: number, time: number): number {
    const ocean = this.getOceanSurface(x, z, time);
    const creek = this.getCreekSurface(x, z, time);
    return creek !== null && creek > ocean ? creek : ocean;
  }

  /** Positive means the ground is submerged. */
  getDepth(x: number, z: number, terrainY: number, time: number): number {
    return this.getSurface(x, z, time) - terrainY;
  }

  /** Four-point surface average, used for buoyancy and visual bobbing. */
  getSurfaceAverage(
    x: number,
    z: number,
    time: number,
    halfLength: number,
    halfWidth: number,
  ): { avg: number; pitch: number; roll: number } {
    const fl = this.getSurface(x - halfWidth, z + halfLength, time);
    const fr = this.getSurface(x + halfWidth, z + halfLength, time);
    const bl = this.getSurface(x - halfWidth, z - halfLength, time);
    const br = this.getSurface(x + halfWidth, z - halfLength, time);
    return {
      avg: (fl + fr + bl + br) * 0.25,
      pitch: (fl + fr - bl - br) * 0.5,
      roll: (fl - fr + bl - br) * 0.5,
    };
  }
}
