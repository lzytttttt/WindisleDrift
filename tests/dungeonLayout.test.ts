import { describe, expect, it } from 'vitest';
import { FAST_TRAVEL_SPOTS, DEFAULT_UNLOCKED_LANDMARKS, SCENIC_ROUTE } from '../src/config/v04Config';
import { FARM_BOUNDS } from '../src/config/v07FarmConfig';
import { TOWN_REGION_RADIUS, TOWN_SQUARE } from '../src/config/v13Config';
import {
  CLOISTER_LAYOUT,
  DUNGEON_ENTRANCE_ID,
  isInsideCloisterPaved,
  isNearCloisterInteraction,
} from '../src/config/v15Config';
import { distanceToPolyline } from '../src/core/utils';
import { TerrainSampler } from '../src/world/TerrainSampler';

const terrain = TerrainSampler.createHeadless();

/** Matches DungeonEntranceBuilder's static circular obstacles (arrival clearance). */
const ENTRANCE_COLLIDERS = [
  { x: -50, z: -6.8, r: 1.7 },
  { x: -52.1, z: -5.7, r: 0.65 },
  { x: -47.9, z: -5.7, r: 0.65 },
  { x: -53.1, z: -6.6, r: 1.0 },
  { x: -46.9, z: -6.6, r: 1.0 },
  { x: -52.75, z: -4.85, r: 0.32 },
  { x: -47.25, z: -4.85, r: 0.32 },
  { x: -48.0, z: -3.7, r: 0.42 },
];

describe('v1.5 Tidal Cloister entrance layout & region', () => {
  it('puts the entrance on the existing gentle creek-side slope without flattening terrain', () => {
    const h = terrain.getHeight(CLOISTER_LAYOUT.x, CLOISTER_LAYOUT.z);
    expect(h).toBeGreaterThan(5.5);
    expect(h).toBeLessThan(8.5);
    expect(terrain.getSlopeDegrees(CLOISTER_LAYOUT.x, CLOISTER_LAYOUT.z)).toBeLessThan(3);
    expect(terrain.getSlopeDegrees(CLOISTER_LAYOUT.arrivalX, CLOISTER_LAYOUT.arrivalZ)).toBeLessThan(3);
    let min = Infinity;
    let max = -Infinity;
    for (const dx of [-4, 0, 4]) {
      for (const dz of [-2.5, 0, 2.5]) {
        const hh = terrain.getHeight(CLOISTER_LAYOUT.x + dx, CLOISTER_LAYOUT.z + dz);
        min = Math.min(min, hh);
        max = Math.max(max, hh);
      }
    }
    expect(max - min).toBeLessThan(0.6);
  });

  it('returns TIDAL_CLOISTER around the gate while leaving the nearby creek waypoint as MISTY_CREEK', () => {
    const centerH = terrain.getHeight(CLOISTER_LAYOUT.x, CLOISTER_LAYOUT.z);
    expect(terrain.getRegion(CLOISTER_LAYOUT.x, CLOISTER_LAYOUT.z, centerH)).toBe('TIDAL_CLOISTER');
    const arrivalH = terrain.getHeight(CLOISTER_LAYOUT.arrivalX, CLOISTER_LAYOUT.arrivalZ);
    expect(terrain.getRegion(CLOISTER_LAYOUT.arrivalX, CLOISTER_LAYOUT.arrivalZ, arrivalH)).toBe(
      'TIDAL_CLOISTER',
    );
    const creek = terrain.getHeight(-63, 6);
    expect(terrain.getRegion(-63, 6, creek)).toBe('MISTY_CREEK');
    expect(Math.hypot(-63 - CLOISTER_LAYOUT.x, 6 - CLOISTER_LAYOUT.z)).toBeGreaterThan(
      CLOISTER_LAYOUT.regionRadius,
    );
  });

  it('registers tidal_cloister as a new, initially locked fast-travel landmark at the forecourt', () => {
    const spot = FAST_TRAVEL_SPOTS.find((entry) => entry.id === DUNGEON_ENTRANCE_ID);
    expect(spot).toBeTruthy();
    expect(spot!.x).toBe(CLOISTER_LAYOUT.arrivalX);
    expect(spot!.z).toBe(CLOISTER_LAYOUT.arrivalZ);
    expect(spot!.region).toBe('TIDAL_CLOISTER');
    expect(spot!.unlockRadius).toBe(28);
    expect(DEFAULT_UNLOCKED_LANDMARKS).not.toContain('tidal_cloister');
    expect(FAST_TRAVEL_SPOTS.length).toBe(8);
  });

  it('keeps clear of the town/farm and sits beside the scenic loop for natural discovery', () => {
    const townDist = Math.hypot(
      CLOISTER_LAYOUT.x - TOWN_SQUARE.centerX,
      CLOISTER_LAYOUT.z - TOWN_SQUARE.centerZ,
    );
    expect(townDist).toBeGreaterThan(TOWN_REGION_RADIUS + 10);
    const dx = Math.max(FARM_BOUNDS.minX - CLOISTER_LAYOUT.x, 0, CLOISTER_LAYOUT.x - FARM_BOUNDS.maxX);
    const dz = Math.max(FARM_BOUNDS.minZ - CLOISTER_LAYOUT.z, 0, CLOISTER_LAYOUT.z - FARM_BOUNDS.maxZ);
    expect(Math.hypot(dx, dz)).toBeGreaterThan(55);
    const scenicDistance = distanceToPolyline(CLOISTER_LAYOUT.x, CLOISTER_LAYOUT.z, SCENIC_ROUTE).distance;
    expect(scenicDistance).toBeGreaterThan(4);
    expect(scenicDistance).toBeLessThan(12);
  });

  it('leaves the arrival point and F interaction point clear of the entrance colliders', () => {
    for (const collider of ENTRANCE_COLLIDERS) {
      const arrivalDist = Math.hypot(
        CLOISTER_LAYOUT.arrivalX - collider.x,
        CLOISTER_LAYOUT.arrivalZ - collider.z,
      );
      expect(arrivalDist, `arrival vs ${collider.x},${collider.z}`).toBeGreaterThan(collider.r + 1.15);
      const interactDist = Math.hypot(
        CLOISTER_LAYOUT.interactionX - collider.x,
        CLOISTER_LAYOUT.interactionZ - collider.z,
      );
      expect(interactDist, `interaction vs ${collider.x},${collider.z}`).toBeGreaterThan(collider.r);
    }
    expect(
      Math.hypot(
        CLOISTER_LAYOUT.arrivalX - CLOISTER_LAYOUT.interactionX,
        CLOISTER_LAYOUT.arrivalZ - CLOISTER_LAYOUT.interactionZ,
      ),
    ).toBeLessThan(CLOISTER_LAYOUT.interactionRadius);
    expect(isInsideCloisterPaved(CLOISTER_LAYOUT.x, CLOISTER_LAYOUT.arrivalZ)).toBe(true);
  });

  it('requires LAND, low speed, and the entrance height band for F interaction', () => {
    const y = terrain.getHeight(CLOISTER_LAYOUT.arrivalX, CLOISTER_LAYOUT.arrivalZ) + CLOISTER_LAYOUT.vehicleRideHeight;
    expect(isNearCloisterInteraction(CLOISTER_LAYOUT.arrivalX, CLOISTER_LAYOUT.arrivalZ, y, 0.5, 'LAND')).toBe(true);
    expect(isNearCloisterInteraction(CLOISTER_LAYOUT.arrivalX, CLOISTER_LAYOUT.arrivalZ, y, 4, 'LAND')).toBe(false);
    expect(isNearCloisterInteraction(CLOISTER_LAYOUT.arrivalX, CLOISTER_LAYOUT.arrivalZ, y, 0.5, 'WATER_FLOAT')).toBe(false);
    expect(isNearCloisterInteraction(CLOISTER_LAYOUT.arrivalX + 10, CLOISTER_LAYOUT.arrivalZ, y, 0.5, 'LAND')).toBe(false);
    expect(isNearCloisterInteraction(CLOISTER_LAYOUT.arrivalX, CLOISTER_LAYOUT.arrivalZ, y + 10, 0.5, 'LAND')).toBe(false);
  });
});
