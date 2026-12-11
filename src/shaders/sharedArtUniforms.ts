import * as THREE from 'three';

/**
 * v1.1 single source of truth for the hand-painted art pass.
 *
 * Every shader / patched MeshToonMaterial mounts these exact uniform objects.
 * `SkyAndWeather.apply()` mutates them once per frame, so the whole world stays
 * in sync without traversing the scene graph or rebuilding materials.
 */
export const SHARED_ART_UNIFORMS = {
  uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
  uShadowTint: { value: new THREE.Color(0x6792c2) },
  uShadowTintStrength: { value: 0.34 },
  uRimColor: { value: new THREE.Color(0xfff1c9) },
  uRimStrength: { value: 0.28 },
  uCloudTime: { value: 0 },
  uWindDir: { value: new THREE.Vector2(0.82, 0.57) },
  uCloudShadowStrength: { value: 0.22 },
  uHeightFogDensity: { value: 0.018 },
  uHeightFogBaseY: { value: 2.0 },
  uHeightFogFalloff: { value: 0.065 },
  uSunScatterColor: { value: new THREE.Color(0xffd79e) },
  uSunScatterStrength: { value: 0.35 },
};

/** Shared cloud-shadow value-noise, identical in terrain and grass shaders. */
export const CLOUD_SHADOW_GLSL = /* glsl */ `
float cloudHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float cloudValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(cloudHash21(i + vec2(0.0, 0.0)), cloudHash21(i + vec2(1.0, 0.0)), u.x),
    mix(cloudHash21(i + vec2(0.0, 1.0)), cloudHash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

/** 0.0 = direct sun, 1.0 = soft drifting cloud shade. */
float sampleCloudShadow(vec2 worldXZ) {
  vec2 drift = uWindDir * (uCloudTime * 0.012);
  vec2 uv = worldXZ * 0.011 + drift;
  float n1 = cloudValueNoise(uv);
  float n2 = cloudValueNoise(uv * 2.15 - drift * 0.45);
  float cloud = n1 * 0.68 + n2 * 0.32;
  return smoothstep(0.54, 0.80, cloud);
}
`;

/**
 * Valley height fog + warm sun-direction aerial scattering.
 * Peaks stay crisp while the low creek beds keep a watercolour haze.
 */
export const GHIBLI_ATMOSPHERIC_FOG_GLSL = /* glsl */ `
vec3 applyGhibliAtmosphericFog(
  vec3 color,
  vec3 worldPos,
  vec3 camPos,
  vec3 fogColor,
  float baseDensity,
  float heightDensity,
  float heightFalloff,
  float heightBaseY,
  vec3 sunDir,
  vec3 sunScatterColor,
  float sunScatterStrength
) {
  vec3 viewVec = worldPos - camPos;
  float dist = length(viewVec);
  vec3 viewDir = viewVec / max(dist, 0.0001);

  float distFog = 1.0 - exp(-pow(dist * baseDensity, 1.35));
  float heightFactor = exp(-max(worldPos.y - heightBaseY, 0.0) * heightFalloff);
  // 0.22 keeps the haze a soft valley veil instead of a full-screen wash.
  float heightFog = (1.0 - exp(-dist * heightDensity * 1.45)) * heightFactor * 0.22;
  float totalFog = clamp(max(distFog, heightFog), 0.0, 0.96);

  float sunAlign = max(dot(viewDir, normalize(sunDir)), 0.0);
  float scatter = pow(sunAlign, 6.0) * sunScatterStrength;
  vec3 finalFogColor = mix(fogColor, sunScatterColor, clamp(scatter, 0.0, 0.72));

  return mix(color, finalFogColor, totalFog);
}
`;
