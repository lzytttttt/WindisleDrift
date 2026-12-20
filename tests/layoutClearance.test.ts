import { describe, expect, it } from 'vitest';
import {
  FARM_LAYOUT,
  FARM_PLOTS,
} from '../src/config/v07FarmConfig';
import { DECOR_ANCHORS } from '../src/config/v08Config';
import { WEST_DECOR_ANCHOR_IDS } from '../src/config/v09Config';
import { FARM_BOUNDS } from '../src/config/v07FarmConfig';
import { SPIRIT_HOME } from '../src/config/v14Config';
import { HOMESTEAD_PLATEAU } from '../src/config/v10Config';

const half = FARM_LAYOUT.plotSize / 2;
const farmMinX = Math.min(...FARM_PLOTS.map((plot) => plot.x)) - half;
const farmMaxX = Math.max(...FARM_PLOTS.map((plot) => plot.x)) + half;
const farmMinZ = Math.min(...FARM_PLOTS.map((plot) => plot.z)) - half;
const farmMaxZ = Math.max(...FARM_PLOTS.map((plot) => plot.z)) + half;

function distanceToFarm(x: number, z: number): number {
  const dx = Math.max(farmMinX - x, 0, x - farmMaxX);
  const dz = Math.max(farmMinZ - z, 0, z - farmMaxZ);
  return Math.hypot(dx, dz);
}

describe('v1.0 golden-triangle layout clearance', () => {
  it('keeps all eight anchors at least 2.0 m clear of the crop beds', () => {
    for (const anchor of DECOR_ANCHORS) {
      expect(distanceToFarm(anchor.x, anchor.z), anchor.id).toBeGreaterThanOrEqual(2.0);
    }
  });

  it('keeps every pair of anchors at least 3.0 m apart', () => {
    let min = Infinity;
    for (let i = 0; i < DECOR_ANCHORS.length; i++) {
      for (let j = i + 1; j < DECOR_ANCHORS.length; j++) {
        const a = DECOR_ANCHORS[i];
        const b = DECOR_ANCHORS[j];
        min = Math.min(min, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
    expect(min).toBeGreaterThanOrEqual(3.0);
  });

  it('puts the artisan workshop within a 6.5 m walk of the farm gate', () => {
    const distance = Math.hypot(
      FARM_LAYOUT.artisanTable.x - FARM_LAYOUT.entrance.x,
      FARM_LAYOUT.artisanTable.z - FARM_LAYOUT.entrance.z,
    );
    expect(distance).toBeLessThan(6.5);
    expect(FARM_LAYOUT.artisanTable.x).toBeLessThan(FARM_LAYOUT.centerX);
  });

  it('keeps all four WEST_DECOR_ANCHOR_IDS on the western approach', () => {
    for (const id of WEST_DECOR_ANCHOR_IDS) {
      const anchor = DECOR_ANCHORS.find((entry) => entry.id === id);
      expect(anchor, id).toBeTruthy();
      expect(anchor!.x, id).toBeLessThanOrEqual(22.4);
    }
    expect(WEST_DECOR_ANCHOR_IDS.size).toBe(4);
  });

  it('keeps the well / shipping bin / artisan table out of the fenced field', () => {
    for (const point of [FARM_LAYOUT.well, FARM_LAYOUT.shippingBin, FARM_LAYOUT.artisanTable]) {
      const outside =
        point.x < FARM_BOUNDS.minX ||
        point.x > FARM_BOUNDS.maxX ||
        point.z < FARM_BOUNDS.minZ ||
        point.z > FARM_BOUNDS.maxZ;
      expect(outside).toBe(true);
    }
  });

  it('keeps the Windbell Sprout flowerbed clear of beds, fences, decor anchors and inside the plateau', () => {
    expect(distanceToFarm(SPIRIT_HOME.x, SPIRIT_HOME.z)).toBeGreaterThanOrEqual(2.0);
    const originX = FARM_LAYOUT.centerX - ((FARM_LAYOUT.cols - 1) * FARM_LAYOUT.pitch) / 2;
    const originZ = FARM_LAYOUT.centerZ - ((FARM_LAYOUT.rows - 1) * FARM_LAYOUT.pitch) / 2;
    const fenceMinX = originX - 2.2;
    const fenceMaxX = originX + (FARM_LAYOUT.cols - 1) * FARM_LAYOUT.pitch + 2.2;
    const fenceMinZ = originZ - 2.2;
    const fenceMaxZ = originZ + (FARM_LAYOUT.rows - 1) * FARM_LAYOUT.pitch + 2.2;
    const outsideFence =
      SPIRIT_HOME.x < fenceMinX ||
      SPIRIT_HOME.x > fenceMaxX ||
      SPIRIT_HOME.z < fenceMinZ ||
      SPIRIT_HOME.z > fenceMaxZ;
    expect(outsideFence).toBe(true);
    const fenceDistance = Math.hypot(
      Math.max(fenceMinX - SPIRIT_HOME.x, 0, SPIRIT_HOME.x - fenceMaxX),
      Math.max(fenceMinZ - SPIRIT_HOME.z, 0, SPIRIT_HOME.z - fenceMaxZ),
    );
    expect(fenceDistance).toBeGreaterThanOrEqual(1.5);
    for (const anchor of DECOR_ANCHORS) {
      expect(
        Math.hypot(anchor.x - SPIRIT_HOME.x, anchor.z - SPIRIT_HOME.z),
        anchor.id,
      ).toBeGreaterThanOrEqual(3.0);
    }
    const nx = (SPIRIT_HOME.x - HOMESTEAD_PLATEAU.centerX) / HOMESTEAD_PLATEAU.innerRx;
    const nz = (SPIRIT_HOME.z - HOMESTEAD_PLATEAU.centerZ) / HOMESTEAD_PLATEAU.innerRz;
    expect(nx * nx + nz * nz).toBeLessThan(1);
  });
});
