import { CLOUD_SHADOW_GLSL, GHIBLI_ATMOSPHERIC_FOG_GLSL } from './sharedArtUniforms';

/**
 * 25k instanced wind-swept grass blades. The vertex shader rolls a travelling
 * wave field across the world and parts blades around the amphibious rover.
 */
export const grassVertexShader = /* glsl */ `
uniform float uTime;
uniform float uWindStrength;
uniform float uVehicleActive;
uniform vec3 uVehiclePos;
uniform mat4 uSunShadowMatrix;

attribute float aPhase;

varying vec3 vWorldPos;
varying vec3 vTint;
varying float vH;
varying float vRootTint;
varying float vFogDepth;
varying vec4 vShadowCoord;

void main() {
  vec3 p = position;
  vec4 inst = instanceMatrix * vec4(p, 1.0);
  vec3 world = (modelMatrix * inst).xyz;
  float h = clamp(p.y, 0.0, 1.0);
  vec2 base = world.xz;

  float w1 = sin(uTime * 1.65 + base.x * 0.12 + base.y * 0.095 + aPhase * 6.2831);
  float w2 = sin(uTime * 0.63 - base.x * 0.032 + base.y * 0.051 + aPhase * 3.17);
  vec2 wind = vec2(w1 * 0.68 + w2 * 0.52, w2 * 0.36 + w1 * 0.18);
  wind *= uWindStrength * 0.30 * h * h;

  float dist = distance(base, uVehiclePos.xz);
  float push = (1.0 - smoothstep(0.55, 3.4, dist)) * uVehicleActive;
  vec2 dir = normalize(base - uVehiclePos.xz + vec2(0.001, 0.0));
  wind += dir * push * 0.78 * h * h;

  world.xz += wind;
  world.y -= push * 0.13 * h * h;

  vWorldPos = world;
  vH = h;
  vTint = vec3(1.0);
  // v0.7: low-frequency hand-painted tint shared with the meadow shader keeps
  // blade roots visually rooted in the watercolour ground.
  float paintWave =
    sin(base.x * 0.115 + base.y * 0.09) * 0.55 +
    sin(base.x * 0.041 - base.y * 0.052 + 2.3) * 0.45;
  vRootTint = 1.0 + paintWave * 0.06;
  vShadowCoord = uSunShadowMatrix * vec4(world, 1.0);
  #ifdef USE_INSTANCING_COLOR
    vTint = instanceColor;
  #endif

  vec4 mv = viewMatrix * vec4(world, 1.0);
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const grassFragmentShader = /* glsl */ `
precision highp float;

uniform vec3 uGrassBase;
uniform vec3 uGrassTip;
uniform vec3 uSunColor;
uniform vec3 uShadowTint;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform sampler2D uSunShadowMap;
uniform float uReceiveShadow;
uniform vec3 uSunDir;
uniform float uCloudTime;
uniform vec2 uWindDir;
uniform float uCloudShadowStrength;
uniform float uHeightFogDensity;
uniform float uHeightFogBaseY;
uniform float uHeightFogFalloff;
uniform vec3 uSunScatterColor;
uniform float uSunScatterStrength;

varying vec3 vWorldPos;
varying vec3 vTint;
varying float vH;
varying float vRootTint;
varying float vFogDepth;
varying vec4 vShadowCoord;

${CLOUD_SHADOW_GLSL}
${GHIBLI_ATMOSPHERIC_FOG_GLSL}

void main() {
  vec3 col = mix(uGrassBase, uGrassTip, smoothstep(0.03, 0.96, vH));
  col *= vTint;
  // darker root, luminous tip
  col *= mix(0.58, 1.0, smoothstep(0.0, 0.72, vH));
  // ±6 % warm-green root modulation, strongest at the soil line.
  vec3 rootTint = vec3(vRootTint, vRootTint * 1.015, vRootTint * 0.985);
  col *= mix(vec3(1.0), rootTint, 1.0 - smoothstep(0.0, 0.55, vH));
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, 1.10) * 0.94;

  // warm sunlit tips and a cool shadow at the root
  col = mix(col * mix(vec3(1.0), uShadowTint, 0.38), col * uSunColor, 0.16 + vH * 0.32);
  float sheen = sin(vWorldPos.x * 2.1 + vWorldPos.z * 1.7 + uTime * 1.2) * 0.5 + 0.5;
  col += uGrassTip * vH * sheen * 0.04;

  // v0.5 High-quality 1-tap sun shadow: one sample per blade, no PCF loop.
  float shadowFactor = 1.0;
  if (uReceiveShadow > 0.5 && vShadowCoord.w > 0.0) {
    vec3 proj = vShadowCoord.xyz / vShadowCoord.w;
    if (proj.x > 0.01 && proj.x < 0.99 && proj.y > 0.01 && proj.y < 0.99 && proj.z < 1.0) {
      float mapDepth = texture2D(uSunShadowMap, proj.xy).r;
      shadowFactor = (proj.z - 0.0025 > mapDepth) ? 0.58 : 1.0;
    }
  }
  col = mix(col * uShadowTint * 1.35, col, shadowFactor);

  // v1.1: same world-XZ cloud shadow field as the terrain beneath the blades.
  float cloudShade = sampleCloudShadow(vWorldPos.xz) * uCloudShadowStrength;
  col = mix(col, col * mix(vec3(0.45, 0.55, 0.75), uShadowTint, 0.5), cloudShade);

  col = applyGhibliAtmosphericFog(
    col,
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
  gl_FragColor = vec4(col, 1.0);
}
`;

/**
 * 12k billboarded flower clusters. Petals are drawn procedurally in the
 * fragment shader, so each cluster costs only two triangles.
 */
export const flowerVertexShader = /* glsl */ `
uniform float uTime;
uniform float uWindStrength;
uniform float uVehicleActive;
uniform vec3 uVehiclePos;
uniform mat4 uSunShadowMatrix;

attribute float aPhase;

varying vec2 vUv;
varying vec3 vTint;
varying vec3 vWorldPos;
varying float vH;
varying float vFogDepth;
varying vec4 vShadowCoord;

void main() {
  float scale = length(instanceMatrix[1].xyz);
  vec3 center = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 toCam = cameraPosition - center;
  toCam.y = 0.0;
  vec3 camDir = normalize(toCam + vec3(0.0001, 0.0, 0.0));
  vec3 right = vec3(camDir.z, 0.0, -camDir.x);

  float h = clamp(position.y, 0.0, 1.0);
  vec3 world = center + right * (position.x * scale) + vec3(0.0, position.y * scale, 0.0);
  vec2 base = center.xz;

  float w1 = sin(uTime * 1.7 + base.x * 0.13 + base.y * 0.1 + aPhase * 6.2831);
  float w2 = sin(uTime * 0.61 - base.x * 0.035 + base.y * 0.06 + aPhase * 3.11);
  vec2 wind = vec2(w1 * 0.7 + w2 * 0.5, w2 * 0.4 + w1 * 0.15);
  wind *= uWindStrength * 0.24 * h * h;

  float dist = distance(base, uVehiclePos.xz);
  float push = (1.0 - smoothstep(0.6, 3.2, dist)) * uVehicleActive;
  vec2 dir = normalize(base - uVehiclePos.xz + vec2(0.001, 0.0));
  wind += dir * push * 0.62 * h * h;
  world.xz += wind;
  world.y -= push * 0.08 * h * h;

  vUv = uv;
  vH = h;
  vTint = vec3(1.0);
  vWorldPos = world;
  vShadowCoord = uSunShadowMatrix * vec4(world, 1.0);
  #ifdef USE_INSTANCING_COLOR
    vTint = instanceColor;
  #endif

  vec4 mv = viewMatrix * vec4(world, 1.0);
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const flowerFragmentShader = /* glsl */ `
precision highp float;

uniform vec3 uStemColor;
uniform vec3 uSunColor;
uniform vec3 uShadowTint;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform sampler2D uSunShadowMap;
uniform float uReceiveShadow;
uniform float uCloudTime;
uniform vec2 uWindDir;
uniform float uCloudShadowStrength;

varying vec2 vUv;
varying vec3 vTint;
varying vec3 vWorldPos;
varying float vH;
varying float vFogDepth;
varying vec4 vShadowCoord;

${CLOUD_SHADOW_GLSL}

float blossom(vec2 p, vec2 c, float radius, out float core) {
  vec2 d = p - c;
  float len = length(d);
  float a = atan(d.y, d.x);
  float edge = radius * (0.82 + 0.18 * cos(a * 5.0 + 0.4));
  float shape = smoothstep(edge + 0.012, edge - 0.012, len);
  core = smoothstep(radius * 0.42, radius * 0.28, len);
  return shape;
}

void main() {
  vec2 p = vUv;
  vec3 col = vec3(0.0);
  float mask = 0.0;
  float core = 0.0;
  float c1 = 0.0;
  float c2 = 0.0;
  float c3 = 0.0;

  // three blossoms per cluster, smaller ones toward the top
  float b1 = blossom(p, vec2(0.27, 0.54), 0.155, c1);
  float b2 = blossom(p, vec2(0.71, 0.63), 0.135, c2);
  float b3 = blossom(p, vec2(0.50, 0.84), 0.150, c3);
  float petals = max(max(b1, b2), b3);

  // slim stems
  float stem = smoothstep(0.022, 0.008, abs(p.x - 0.5 + (p.y - 0.5) * 0.06)) * smoothstep(0.92, 0.72, p.y);
  float leaf1 = smoothstep(0.075, 0.045, length((p - vec2(0.40, 0.26)) * vec2(1.0, 2.1)));
  float leaf2 = smoothstep(0.070, 0.040, length((p - vec2(0.61, 0.36)) * vec2(1.0, 2.2)));

  if (petals > 0.45) {
    col = vTint;
    float coreGlow = max(max(c1, c2), c3);
    col = mix(col, vec3(1.0, 0.91, 0.48) * (0.8 + vTint * 0.2), coreGlow * 0.85);
    col += vTint * 0.10;
    mask = 1.0;
  } else if (stem > 0.45 || leaf1 > 0.45 || leaf2 > 0.45) {
    col = uStemColor;
    mask = 1.0;
  }

  if (mask < 0.4) discard;

  // gentle toon shading + fog
  float shade = 0.72 + vH * 0.3;
  col *= mix(1.0, shade, 0.82);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, 1.12);
  col = mix(col, col * uSunColor, 0.1 + vH * 0.14);
  col += uSunColor * 0.018 * vH;

  // v0.5 High-quality 1-tap sun shadow (same cold tint as the meadow).
  float shadowFactor = 1.0;
  if (uReceiveShadow > 0.5 && vShadowCoord.w > 0.0) {
    vec3 proj = vShadowCoord.xyz / vShadowCoord.w;
    if (proj.x > 0.01 && proj.x < 0.99 && proj.y > 0.01 && proj.y < 0.99 && proj.z < 1.0) {
      float mapDepth = texture2D(uSunShadowMap, proj.xy).r;
      shadowFactor = (proj.z - 0.0025 > mapDepth) ? 0.58 : 1.0;
    }
  }
  col = mix(col * uShadowTint * 1.35, col, shadowFactor);

  // v1.1 cloud shade matches the terrain and grass word-for-word.
  float cloudShade = sampleCloudShadow(vWorldPos.xz) * uCloudShadowStrength;
  col = mix(col, col * mix(vec3(0.45, 0.55, 0.75), uShadowTint, 0.5), cloudShade);

  float fogF = 1.0 - exp(-pow(vFogDepth * uFogDensity, 2.0));
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;
