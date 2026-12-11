import * as THREE from 'three';

/**
 * Redirects low-poly canopy normals radially from a visual centre slightly
 * below the bounding-box centre. The result is a soft, puffy Ghibli crown
 * instead of hard faceted triangles.
 */
export function applySphericalNormals(
  geometry: THREE.BufferGeometry,
  centerOffsetY = -0.15,
  blend = 0.85,
): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const position = geometry.getAttribute('position');
  if (!box || !position) return geometry;

  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;

  const center = new THREE.Vector3();
  box.getCenter(center);
  center.y += (box.max.y - box.min.y) * centerOffsetY;

  const radial = new THREE.Vector3();
  const original = new THREE.Vector3();
  const safeBlend = THREE.MathUtils.clamp(blend, 0, 1);
  for (let i = 0; i < position.count; i++) {
    radial.set(
      position.getX(i) - center.x,
      position.getY(i) - center.y,
      position.getZ(i) - center.z,
    );
    if (radial.lengthSq() < 1e-6) radial.set(0, 1, 0);
    else radial.normalize();

    original.set(normal.getX(i), normal.getY(i), normal.getZ(i));
    original.lerp(radial, safeBlend).normalize();
    normal.setXYZ(i, original.x, original.y, original.z);
  }
  normal.needsUpdate = true;
  return geometry;
}
