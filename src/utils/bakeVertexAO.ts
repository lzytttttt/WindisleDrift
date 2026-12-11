import * as THREE from 'three';

/**
 * Bakes a soft contact-shadow gradient into the bottom of a geometry's vertex
 * colours. Much cheaper than SSAO and completely noise-free.
 */
export function bakeBottomVertexAO(
  geometry: THREE.BufferGeometry,
  minY: number,
  heightSpan: number,
  darkFactor = 0.22,
): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  if (!position || heightSpan <= 0) return geometry;

  let color = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!color) {
    const array = new Float32Array(position.count * 3).fill(1);
    color = new THREE.BufferAttribute(array, 3);
    geometry.setAttribute('color', color);
  }

  for (let i = 0; i < position.count; i++) {
    const t = THREE.MathUtils.clamp((position.getY(i) - minY) / heightSpan, 0, 1);
    const smooth = t * t * (3 - 2 * t);
    const ao = 1 - darkFactor * (1 - smooth);
    color.setXYZ(i, color.getX(i) * ao, color.getY(i) * ao, color.getZ(i) * ao);
  }
  color.needsUpdate = true;
  return geometry;
}

/** Convenience wrapper: bake the lower band of a geometry's own bounding box. */
export function bakeGeometryBottomAO(
  geometry: THREE.BufferGeometry,
  heightSpan = 0.9,
  darkFactor = 0.22,
): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return geometry;
  const span = Math.min(heightSpan, Math.max(0.01, box.max.y - box.min.y));
  return bakeBottomVertexAO(geometry, box.min.y, span, darkFactor);
}
