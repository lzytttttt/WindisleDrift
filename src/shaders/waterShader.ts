import { GHIBLI_ATMOSPHERIC_FOG_GLSL } from './sharedArtUniforms';

/**
 * Stylised layered ocean: depth tint from the baked heightmap, hand-painted
 * shoreline foam, sun glints, wave crests and watercolour fog.
 * The wave formula is byte-for-byte identical to WaterSampler.getWaveHeight.
 */
export const oceanVertexShader = /* glsl */ `
uniform float uTime;
uniform float uWaveAmp;

varying vec3 vWorldPos;
varying float vFogDepth;
varying float vWave;

float oceanWave(vec2 p, float t) {
  float w1 = sin(p.x * 0.085 + p.y * 0.038 + t * 0.85);
  float w2 = sin(-p.x * 0.046 + p.y * 0.11 + t * 1.24 + 1.7);
  float w3 = sin(p.x * 0.17 - p.y * 0.14 + t * 1.9 + 3.1);
  return (w1 * 0.55 + w2 * 0.32 + w3 * 0.18) * uWaveAmp * 2.2;
}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float wave = oceanWave(wp.xz, uTime);
  wp.y += wave;
  vWave = wave;
  vWorldPos = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const oceanFragmentShader = /* glsl */ `
precision highp float;

uniform sampler2D uHeightMap;
uniform float uWorldRadius;
uniform vec3 uWaterShallow;
uniform vec3 uWaterDeep;
uniform vec3 uFogColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform float uFogDensity;
uniform float uSunIntensity;
uniform float uTime;
uniform float uRainIntensity;
uniform float uDaylightFactor;
uniform float uHeightFogDensity;
uniform float uHeightFogBaseY;
uniform float uHeightFogFalloff;
uniform vec3 uSunScatterColor;
uniform float uSunScatterStrength;

varying vec3 vWorldPos;
varying float vFogDepth;
varying float vWave;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

${GHIBLI_ATMOSPHERIC_FOG_GLSL}

void main() {
  vec2 uv = (vWorldPos.xz + uWorldRadius) / (uWorldRadius * 2.0);
  float terrainY = texture2D(uHeightMap, uv).r;
  float depth = max(0.0, -terrainY + vWave * 0.35);

  vec3 N = normalize(vec3(
    sin(vWorldPos.x * 0.19 + uTime * 1.3) * 0.05,
    1.0,
    cos(vWorldPos.z * 0.17 - uTime * 1.1) * 0.05
  ));
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);

  float deepMix = smoothstep(0.6, 8.5, depth);
  vec3 water = mix(uWaterShallow, uWaterDeep, deepMix);
  water = mix(water, uWaterDeep * 0.72, smoothstep(10.0, 34.0, depth) * 0.5);

  // sky reflection at grazing angles
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.5);
  water = mix(water, uSkyColor, fres * 0.48);
  water += uSkyColor * pow(1.0 - max(dot(N, V), 0.0), 6.0) * 0.16;

  // v1.1.1 near-shore eco reflection, blended right after the sky reflection
  // and before all shore foam. One heightmap tap, zero extra RenderPass.
  float ecoShoreBand = smoothstep(5.5, 0.35, depth) * smoothstep(0.05, 0.45, depth);
  vec2 viewFlat = normalize(V.xz + vec2(0.0001, 0.0));
  vec2 reflSampleUV = clamp(uv + viewFlat * 0.012, 0.0, 1.0);
  float nearLandH = texture2D(uHeightMap, reflSampleUV).r;
  float landPresence = smoothstep(0.2, 4.5, nearLandH);
  float rippleFade = 0.65 + 0.35 * sin(vWorldPos.x * 2.4 + vWorldPos.z * 1.9 + uTime * 2.2);
  vec3 shoreReflColor = mix(vec3(0.24, 0.44, 0.32), vec3(0.42, 0.36, 0.28), smoothstep(2.5, 8.0, nearLandH));
  shoreReflColor *= mix(0.25, 1.0, uDaylightFactor);
  water = mix(
    water,
    shoreReflColor,
    ecoShoreBand * landPresence * mix(0.45, 1.0, fres) * rippleFade * 0.65
  );

  // sun sparkle
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 160.0);
  water += uSunColor * spec * 0.45 * clamp(uSunIntensity * 0.4, 0.2, 1.2);

  // v0.5 shallow-water caustic web: two counter-scrolling sine lattices,
  // zero texture fetch, only visible over the turquoise shallows.
  vec2 cUv1 = vWorldPos.xz * 0.45 + vec2(uTime * 0.18, uTime * 0.12);
  vec2 cUv2 = vWorldPos.xz * 0.52 - vec2(uTime * 0.14, -uTime * 0.16);
  float c1 = sin(cUv1.x + sin(cUv1.y * 1.3));
  float c2 = sin(cUv2.y + sin(cUv2.x * 1.2));
  float caustic = smoothstep(0.62, 0.95, abs(c1 * c2));
  float shallowMask = smoothstep(0.05, 0.4, depth) * (1.0 - smoothstep(1.2, 2.6, depth));
  water += uSunColor * caustic * shallowMask * 0.24 * uDaylightFactor;

  // layered hand-painted foam, only along the shore
  float n = vnoise(vWorldPos.xz * 0.6 + uTime * 0.12);
  float n2 = vnoise(vWorldPos.xz * 1.7 - uTime * 0.2);
  float shoreBand = 1.0 - smoothstep(0.15, 2.1, depth);
  float foamLine = smoothstep(0.35, 0.72, n * 0.6 + n2 * 0.55 - (depth * 0.30));
  float foam = shoreBand * foamLine;
  foam += (1.0 - smoothstep(0.0, 0.35, depth)) * 0.38;
  foam = clamp(foam, 0.0, 1.0);
  water = mix(water, vec3(0.97, 0.99, 1.0) * (0.85 + uSunColor * 0.2), foam);

  // slow foam glints across open water (kept very subtle and organic)
  float crest = smoothstep(0.9, 1.0, sin(vWorldPos.x * 0.16 + vWorldPos.z * 0.1 + uTime * 1.1) * 0.5 + 0.5);
  crest *= smoothstep(2.0, 6.0, depth) * 0.025;
  water += uSunColor * crest;

  // v0.3 sun-shower ripples: two staggered rings per small grid cell
  if (uRainIntensity > 0.01) {
    float cellSize = 1.9;
    vec2 cellId = floor(vWorldPos.xz / cellSize);
    vec2 cellUv = fract(vWorldPos.xz / cellSize) - 0.5;
    float h1 = hash21(cellId);
    float h2 = hash21(cellId + 17.3);
    float phase1 = fract(uTime * 0.72 + h1);
    float phase2 = fract(uTime * 0.72 + h2 + 0.5);
    float d = length(cellUv);
    float ring1 = smoothstep(0.055, 0.0, abs(d - phase1 * 0.46)) * (1.0 - phase1);
    float ring2 = smoothstep(0.04, 0.0, abs(d - phase2 * 0.4)) * (1.0 - phase2) * 0.7;
    float glint = (ring1 + ring2) * smoothstep(0.4, 1.2, depth);
    water += vec3(0.88, 0.97, 1.0) * glint * uRainIntensity * 0.24;
  }

  // shore-edge darkening to give the water body weight
  water *= 0.92 + deepMix * 0.08;

  water = applyGhibliAtmosphericFog(
    water,
    vWorldPos,
    cameraPosition,
    uFogColor,
    uFogDensity,
    uHeightFogDensity,
    uHeightFogFalloff,
    uHeightFogBaseY,
    uSunDir,
    uSunScatterColor,
    uSunScatterStrength
  );

  gl_FragColor = vec4(water, 1.0);
}
`;

/** Fast-flowing mossy creek ribbon with scrolling UV foam. */
export const creekVertexShader = /* glsl */ `
uniform float uTime;
attribute float aAlpha;
varying vec3 vWorldPos;
varying vec2 vUv;
varying float vFogDepth;
varying float vAlpha;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vUv = uv;
  vAlpha = aAlpha;
  vec4 mv = viewMatrix * wp;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const creekFragmentShader = /* glsl */ `
precision highp float;

uniform vec3 uWaterShallow;
uniform vec3 uWaterDeep;
uniform vec3 uFogColor;
uniform vec3 uSunColor;
uniform float uFogDensity;
uniform float uTime;

varying vec3 vWorldPos;
varying vec2 vUv;
varying float vFogDepth;
varying float vAlpha;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec2 flow = vec2(vUv.x * 3.0, vUv.y * 30.0 - uTime * 2.4);
  float n = vnoise(flow);
  float n2 = vnoise(flow * 2.1 + 4.3);
  float ripple = sin(vUv.y * 90.0 - uTime * 4.0 + n * 5.0) * 0.5 + 0.5;

  vec3 col = mix(uWaterShallow, uWaterDeep, smoothstep(0.0, 0.9, vUv.x) * 0.22);
  col += uSunColor * (n * 0.10 + ripple * 0.05);
  float foam = smoothstep(0.79, 0.96, n * 0.7 + n2 * 0.5) * (0.35 + ripple * 0.25);
  foam = max(foam, smoothstep(0.95, 1.0, ripple) * 0.18);
  col = mix(col, vec3(0.84, 0.96, 0.93), foam * 0.55);

  float fogF = 1.0 - exp(-pow(vFogDepth * uFogDensity, 2.0));
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(col, vAlpha * 0.9);
}
`;
