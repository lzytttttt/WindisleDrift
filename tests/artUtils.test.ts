import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bakeBottomVertexAO, bakeGeometryBottomAO } from '../src/utils/bakeVertexAO';
import { applySphericalNormals } from '../src/utils/sphericalNormals';
import { patchGhibliToonMaterial } from '../src/shaders/ghibliToonPatch';

function vertexColor(geometry: THREE.BufferGeometry, index: number): number {
  const color = geometry.getAttribute('color') as THREE.BufferAttribute;
  return (color.getX(index) + color.getY(index) + color.getZ(index)) / 3;
}

describe('v1.1 bakeBottomVertexAO', () => {
  it('darkens only the bottom band and keeps values inside [1 - darkFactor, 1]', () => {
    const geometry = new THREE.BoxGeometry(1, 2, 1);
    bakeBottomVertexAO(geometry, -1, 1, 0.22);
    const position = geometry.getAttribute('position');
    const color = geometry.getAttribute('color');
    expect(color).toBeTruthy();

    let min = Infinity;
    let max = -Infinity;
    let bottom = Infinity;
    let top = -Infinity;
    for (let i = 0; i < position.count; i++) {
      const value = vertexColor(geometry, i);
      min = Math.min(min, value);
      max = Math.max(max, value);
      if (position.getY(i) <= -0.999) bottom = Math.min(bottom, value);
      if (position.getY(i) >= 0.999) top = Math.max(top, value);
    }
    expect(min).toBeGreaterThanOrEqual(0.78 - 1e-5);
    expect(max).toBeLessThanOrEqual(1 + 1e-5);
    expect(bottom).toBeCloseTo(0.78, 5);
    expect(top).toBeCloseTo(1, 5);
  });

  it('creates a white colour attribute and bakes the geometry bounding box', () => {
    const geometry = new THREE.CylinderGeometry(0.4, 0.5, 1.2, 8);
    expect(geometry.getAttribute('color')).toBeUndefined();
    bakeGeometryBottomAO(geometry, 0.45, 0.2);
    expect(geometry.getAttribute('color')).toBeTruthy();
    expect(vertexColor(geometry, 0)).toBeLessThanOrEqual(1);
  });
});

describe('v1.1 ghibli toon patch', () => {
  it('uses one stable program cache key and stores rim scale', () => {
    const material = new THREE.MeshToonMaterial({ color: 0xffffff });
    patchGhibliToonMaterial(material, { rimScale: 1.25 });
    expect(material.customProgramCacheKey()).toBe('ghibli-toon-v11');
    expect(material.userData.ghibliToonV11.rimScale).toBe(1.25);
    patchGhibliToonMaterial(material, { rimScale: 0.75 });
    expect(material.userData.ghibliToonV11.rimScale).toBe(0.75);
  });
});

describe('v1.1 applySphericalNormals', () => {
  it('normalises every normal and makes the top face upward', () => {
    const geometry = new THREE.IcosahedronGeometry(1, 2);
    applySphericalNormals(geometry, -0.22, 0.82);
    const normal = geometry.getAttribute('normal');
    const position = geometry.getAttribute('position');
    let topY = -Infinity;
    let topNy = -Infinity;
    for (let i = 0; i < normal.count; i++) {
      const length = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
      expect(length).toBeCloseTo(1, 5);
      if (position.getY(i) > topY) {
        topY = position.getY(i);
        topNy = normal.getY(i);
      }
    }
    expect(topNy).toBeGreaterThan(0.7);
  });
});
