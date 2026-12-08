import * as THREE from 'three';

let fallback: THREE.DataTexture | null = null;

/** 1×1 white shadow depth used until the first High-quality shadow pass runs. */
export function sunShadowFallbackTexture(): THREE.DataTexture {
  if (!fallback) {
    fallback = new THREE.DataTexture(
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    fallback.minFilter = THREE.NearestFilter;
    fallback.magFilter = THREE.NearestFilter;
    fallback.generateMipmaps = false;
    fallback.needsUpdate = true;
  }
  return fallback;
}

/** Uniform block shared by the grass and flower-sea 1-tap shadow receivers. */
export function createSunShadowUniforms(): Record<string, THREE.IUniform> {
  return {
    uSunShadowMap: { value: sunShadowFallbackTexture() },
    uSunShadowMatrix: { value: new THREE.Matrix4() },
    uReceiveShadow: { value: 0 },
  };
}
