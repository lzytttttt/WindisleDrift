import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  catenaryPoints,
  gableRoofPanel,
  latheFromProfile,
  ringPoints,
  roundedBoxGeometry,
} from '../src/utils/modelCraft';

describe('v1.2 modelCraft helpers', () => {
  it('places gabled roof slabs as an A-frame for both slopes', () => {
    const span = 4;
    const rise = 1.5;
    const overhang = 0.5;
    const thickness = 0.16;
    const right = gableRoofPanel(span, rise, overhang, thickness, 1);
    const left = gableRoofPanel(span, rise, overhang, thickness, -1);

    // Both eaves must sit below the ridge, and side -1 must mirror side +1.
    expect(right.ridgeY).toBeCloseTo(rise, 6);
    expect(right.eaveY).toBeLessThan(0);
    expect(left.eaveY).toBeCloseTo(right.eaveY, 6);
    expect(right.angle).toBeGreaterThan(0);
    expect(left.angle).toBeCloseTo(-right.angle, 6);
    expect(right.centerZ).toBeGreaterThan(0);
    expect(left.centerZ).toBeLessThan(0);
    expect(right.slopeLength).toBeCloseTo(left.slopeLength, 6);
    expect(right.slopeLength).toBeGreaterThan(overhang + span / 2);

    // Regression for the inverted Windmill cottage / snow hut roofs: applying
    // each slab's rotation.x to its local ±Z ends must put the ridge end above
    // the eave end on both sides of the roof.
    const halfL = right.slopeLength / 2;
    const yAtLocalZ = (p: ReturnType<typeof gableRoofPanel>, localZ: number): number =>
      p.centerY - Math.sin(p.angle) * localZ;
    // side +1: ridge is the -Z (local) end, eave is +Z.
    expect(yAtLocalZ(right, -halfL)).toBeGreaterThan(yAtLocalZ(right, halfL));
    // side -1: ridge is the +Z (local) end, eave is -Z.
    expect(yAtLocalZ(left, halfL)).toBeGreaterThan(yAtLocalZ(left, -halfL));
    // Both ridge ends meet at the same height.
    expect(yAtLocalZ(right, -halfL)).toBeCloseTo(yAtLocalZ(left, halfL), 6);

    // Thickness nudges the slab center outward along the roof normal.
    const thin = gableRoofPanel(span, rise, overhang, 0.1, 1);
    expect(right.centerY).toBeGreaterThan(thin.centerY);
  });

  it('samples a catenary-like rope with exact anchors and a mid-span sag', () => {
    const a = { x: 0, y: 3, z: 0 };
    const b = { x: 10, y: 2, z: -4 };
    const pts = catenaryPoints(a, b, 0.8, 8);
    expect(pts).toHaveLength(9);
    expect(pts[0]).toEqual(a);
    expect(pts[8].x).toBeCloseTo(b.x, 6);
    expect(pts[8].y).toBeCloseTo(b.y, 6);
    expect(pts[8].z).toBeCloseTo(b.z, 6);
    const mid = pts[4];
    expect(mid.x).toBeCloseTo(5, 6);
    expect(mid.y).toBeCloseTo(2.5 - 0.8, 6);
    expect(mid.z).toBeCloseTo(-2, 6);
    // every point is at or below the straight chord
    for (let i = 1; i < 8; i++) {
      const t = i / 8;
      const chordY = a.y + (b.y - a.y) * t;
      expect(pts[i].y).toBeLessThan(chordY);
    }
  });

  it('distributes ring points evenly on a circle', () => {
    const pts = ringPoints(8, 2, Math.PI / 8);
    expect(pts).toHaveLength(8);
    for (const p of pts) {
      expect(Math.hypot(p.x, p.z)).toBeCloseTo(2, 6);
    }
    expect(pts[0].angle).toBeCloseTo(Math.PI / 8, 8);
    expect(pts[4].x).toBeCloseTo(-pts[0].x, 6);
    expect(pts[4].z).toBeCloseTo(-pts[0].z, 6);
  });

  it('builds rounded boxes that respect requested outer dimensions', () => {
    const geo = roundedBoxGeometry(2, 1, 0.6, 0.1, 2);
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    expect(box.max.x - box.min.x).toBeCloseTo(2, 4);
    expect(box.max.y - box.min.y).toBeCloseTo(1, 4);
    expect(box.max.z - box.min.z).toBeCloseTo(0.6, 4);
    expect(geo.getAttribute('position').count).toBeGreaterThan(24);
    // Extreme bevel radii are clamped instead of producing NaN geometry.
    const clamped = roundedBoxGeometry(0.2, 0.2, 0.2, 99, 1);
    const pos = clamped.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
    }
  });

  it('lathes a compact profile with the expected height', () => {
    const geo = latheFromProfile(
      [
        [0.6, 0],
        [0.5, 0.5],
        [0.2, 1.2],
      ],
      12,
    );
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    expect(box.min.y).toBeCloseTo(0, 5);
    expect(box.max.y).toBeCloseTo(1.2, 5);
    expect(box.max.x - box.min.x).toBeGreaterThan(1.15);
    expect(box.max.x - box.min.x).toBeLessThan(1.25);
  });
});
