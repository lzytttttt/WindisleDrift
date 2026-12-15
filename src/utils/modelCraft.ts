import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * v1.2 model craft helpers. Everything here is deterministic, geometry-only
 * and safe to import from builders or pure Node tests.
 */

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface RoofPanelPlacement {
  side: 1 | -1;
  /** Rotation around local X. Side +1 slopes down toward +Z, side -1 toward -Z. */
  angle: number;
  /** Midpoint of the sloping slab measured from the ridge/eave datum. */
  centerY: number;
  centerZ: number;
  /** Total slab length from ridge cap to eave fascia. */
  slopeLength: number;
  /** Eave elevation (negative = below the ridge datum). */
  eaveY: number;
  /** Vertical rise of the ridge above the eave datum. */
  ridgeY: number;
}

/**
 * Placement for one half of a gabled roof whose ridge runs along local X.
 * `span` is the wall depth (ridge at 0, eaves at ±span/2), `rise` the ridge
 * height above the eave datum, `overhang` how far the roof projects past the
 * walls. The returned angle signs guarantee the classic A-shape; the previous
 * Windmill house / snow hut slabs used opposing signs and formed a V-valley.
 */
export function gableRoofPanel(
  span: number,
  rise: number,
  overhang = 0.35,
  thickness = 0.14,
  side: 1 | -1 = 1,
): RoofPanelPlacement {
  const safeSpan = Math.max(0.05, span);
  const half = safeSpan / 2;
  const slope = rise / half;
  const eaveY = -overhang * slope;
  const outerHalf = half + overhang;
  const slopeLength = Math.hypot(outerHalf, rise - eaveY);
  const angleAbs = Math.atan2(rise - eaveY, outerHalf);
  const normalY = Math.cos(angleAbs) * thickness * 0.5;
  const normalZ = Math.sin(angleAbs) * thickness * 0.5;
  return {
    side,
    angle: side * angleAbs,
    centerY: (rise + eaveY) * 0.5 + normalY,
    centerZ: side * (outerHalf * 0.5 + normalZ),
    slopeLength,
    eaveY,
    ridgeY: rise,
  };
}

/**
 * Points along a sagging rope between two anchors. Uses a parabolic sag that
 * matches a Catmull/quadratic cord visually at a fraction of the triangle cost.
 */
export function catenaryPoints(
  from: Vec3Like,
  to: Vec3Like,
  sag: number,
  segments = 10,
): Vec3Like[] {
  const n = Math.max(1, Math.floor(segments));
  const points: Vec3Like[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    points.push({
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t - 4 * sag * t * (1 - t),
      z: from.z + (to.z - from.z) * t,
    });
  }
  return points;
}

/** Evenly spaced points on a horizontal circle (useful for railings, ropes, petals). */
export function ringPoints(
  count: number,
  radius: number,
  phase = 0,
): { x: number; z: number; angle: number }[] {
  const n = Math.max(1, Math.floor(count));
  const out: { x: number; z: number; angle: number }[] = [];
  for (let i = 0; i < n; i++) {
    const angle = phase + (i / n) * Math.PI * 2;
    out.push({ x: Math.cos(angle) * radius, z: Math.sin(angle) * radius, angle });
  }
  return out;
}

/** Rounded box with real bevels, used for hero props instead of sharp cubes. */
export function roundedBoxGeometry(
  width: number,
  height: number,
  depth: number,
  radius = 0.08,
  segments = 2,
): RoundedBoxGeometry {
  const safeRadius = Math.max(0.001, Math.min(radius, Math.min(width, height, depth) * 0.48));
  return new RoundedBoxGeometry(width, height, depth, Math.max(1, Math.floor(segments)), safeRadius);
}

/** Lathe from a compact `[radius, y]` profile. */
export function latheFromProfile(
  profile: readonly (readonly [number, number])[],
  segments = 24,
): THREE.LatheGeometry {
  const points = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  const geo = new THREE.LatheGeometry(points, segments);
  geo.computeVertexNormals();
  return geo;
}

/**
 * A soft sculpted "clump" (three overlapping lobes) used for foliage, clouds
 * and snow drifts. Returned as raw geometry list; callers may merge/tint.
 */
export function clumpGeometry(radius: number, detail = 1): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  return geo;
}

/** Fan of tapered petals around +Y, returned as merged-ready geometries. */
export function petalFanGeometry(
  count: number,
  length: number,
  width: number,
  openAngle: number,
  droop = 0.25,
): THREE.BufferGeometry[] {
  const petals: THREE.BufferGeometry[] = [];
  const n = Math.max(3, Math.floor(count));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const petal = new THREE.SphereGeometry(0.5, 6, 4);
    petal.scale(width, length, 0.12);
    petal.translate(0, length * 0.45, 0);
    petal.rotateX(openAngle + droop);
    petal.rotateY(a);
    petals.push(petal);
  }
  return petals;
}
