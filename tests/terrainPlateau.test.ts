import { describe, expect, it } from 'vitest';
import { TerrainSampler } from '../src/world/TerrainSampler';
import { DECOR_ANCHORS } from '../src/config/v08Config';
import { FARM_PLOTS, GRID_ORIGIN_X, GRID_ORIGIN_Z } from '../src/config/v07FarmConfig';
import { HOMESTEAD_PLATEAU } from '../src/config/v10Config';
import { LANDMARKS } from '../src/config/worldConfig';

const terrain = TerrainSampler.createHeadless();

describe('v1.0 homestead plateau grounding', () => {
  it('flattens all 24 farm plots to a < 0.02 m height range', () => {
    const heights = FARM_PLOTS.map((plot) => terrain.getHeight(plot.x, plot.z));
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.02);
  });

  it('keeps the red cottage four corners within < 0.05 m', () => {
    const { x, z } = LANDMARKS.cottage;
    const halfW = 2.6;
    const halfD = 2.1;
    const heights = [
      terrain.getHeight(x - halfW, z - halfD),
      terrain.getHeight(x + halfW, z - halfD),
      terrain.getHeight(x - halfW, z + halfD),
      terrain.getHeight(x + halfW, z + halfD),
    ];
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.05);
  });

  it('also flattens the documented cottage-front footprint (19.2 ± 2.6, -0.15 ± 2.1)', () => {
    const x = 19.2;
    const z = -0.15;
    const heights = [
      terrain.getHeight(x - 2.6, z - 2.1),
      terrain.getHeight(x + 2.6, z - 2.1),
      terrain.getHeight(x - 2.6, z + 2.1),
      terrain.getHeight(x + 2.6, z + 2.1),
    ];
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.05);
  });

  it('keeps every décor anchor on a gentle shelf (normal.y >= 0.98)', () => {
    for (const anchor of DECOR_ANCHORS) {
      const normal = terrain.getNormal(anchor.x, anchor.z);
      expect(normal.y, anchor.id).toBeGreaterThanOrEqual(0.98);
    }
  });

  it('blends the plateau rim without 1 m height cliffs', () => {
    const outerNorm =
      1 +
      HOMESTEAD_PLATEAU.blendWidth /
        Math.min(HOMESTEAD_PLATEAU.innerRx, HOMESTEAD_PLATEAU.innerRz);
    // Walk a 1 m grid over the entire elliptical transition annulus.
    for (let x = 8; x <= 50; x += 1) {
      for (let z = -12; z <= 30; z += 1) {
        const dx = (x - HOMESTEAD_PLATEAU.centerX) / HOMESTEAD_PLATEAU.innerRx;
        const dz = (z - HOMESTEAD_PLATEAU.centerZ) / HOMESTEAD_PLATEAU.innerRz;
        const d = Math.hypot(dx, dz);
        if (d < 0.9 || d > outerNorm + 0.15) continue;
        const h = terrain.getHeight(x, z);
        expect(Math.abs(terrain.getHeight(x + 1, z) - h), `x=${x},z=${z}`).toBeLessThan(0.45);
        expect(Math.abs(terrain.getHeight(x, z + 1) - h), `x=${x},z=${z}`).toBeLessThan(0.45);
      }
    }
  });

  it('still resolves the farm grid origin from the v1.0 golden-triangle centre', () => {
    expect(GRID_ORIGIN_X).toBeCloseTo(25.125, 3);
    expect(GRID_ORIGIN_Z).toBeCloseTo(6.175, 3);
  });
});
