import * as THREE from 'three';

type DisposableMaterial = THREE.Material & {
  map?: THREE.Texture | null;
  alphaMap?: THREE.Texture | null;
  emissiveMap?: THREE.Texture | null;
  gradientMap?: THREE.Texture | null;
};

function isShared(resource: { userData?: Record<string, unknown> } | null | undefined): boolean {
  return resource?.userData?.sharedResource === true;
}

/**
 * Recursively dispose every geometry, material and texture below root.
 * Resources flagged `userData.sharedResource = true` are intentionally skipped;
 * the owning system disposes those exactly once at its own dispose().
 */
export function disposeObject3D(root: THREE.Object3D, disposeMaps = true): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line)) {
      return;
    }
    const geometry = obj.geometry as THREE.BufferGeometry | undefined;
    if (geometry) geometries.add(geometry);
    const material = obj.material;
    if (Array.isArray(material)) {
      for (const entry of material) if (entry) materials.add(entry);
    } else if (material) {
      materials.add(material);
    }
  });

  for (const geometry of geometries) {
    if (!isShared(geometry)) geometry.dispose();
  }
  for (const material of materials) {
    if (isShared(material)) continue;
    if (disposeMaps) {
      const maps = material as DisposableMaterial;
      const textures = new Set<THREE.Texture>();
      if (maps.map) textures.add(maps.map);
      if (maps.alphaMap) textures.add(maps.alphaMap);
      if (maps.emissiveMap) textures.add(maps.emissiveMap);
      if (maps.gradientMap) textures.add(maps.gradientMap);
      for (const texture of textures) {
        if (!isShared(texture)) texture.dispose();
      }
    }
    material.dispose();
  }
}
