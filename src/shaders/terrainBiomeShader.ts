import { CLOUD_SHADOW_GLSL, GHIBLI_ATMOSPHERIC_FOG_GLSL } from './sharedArtUniforms';

/**
 * Continuous biome-blended terrain: beach, meadow, flower-sea ground,
 * creek silt, country roads, rock and sunlit snow with cool blue shadows.
 * Hand-written three-band toon lighting + watercolour fog.
 */
export const terrainVertexShader = /* glsl */ `
attribute vec4 aBiome0;
attribute vec2 aBiome1;

varying vec4 vBiome0;
varying vec2 vBiome1;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying float vViewDepth;

#include <common>
#include <shadowmap_pars_vertex>

void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vec3 transformedNormal = normalMatrix * normal;
  vec4 mvPosition = viewMatrix * worldPosition;
  vWorldPos = worldPosition.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vBiome0 = aBiome0;
  vBiome1 = aBiome1;
  vViewDepth = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #include <shadowmap_vertex>
}
`;

export const terrainFragmentShader = /* glsl */ `
precision highp float;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHemiSky;
uniform vec3 uShadowTint;
uniform vec3 uSnowLit;
uniform vec3 uSnowShadow;
uniform vec3 uGrassBase;
uniform vec3 uGrassTip;
uniform vec3 uFlowerGround;
uniform vec3 uSandColor;
uniform vec3 uSandWet;
uniform vec3 uRoadColor;
uniform vec3 uRockColor;
uniform vec3 uRockSnow;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uSunIntensity;
uniform float uHemiIntensity;
uniform float uTime;
uniform float uCloudTime;
uniform vec2 uWindDir;
uniform float uCloudShadowStrength;
uniform float uHeightFogDensity;
uniform float uHeightFogBaseY;
uniform float uHeightFogFalloff;
uniform vec3 uSunScatterColor;
uniform float uSunScatterStrength;

uniform sampler2D uGrassTex;
uniform sampler2D uCliffTex;
uniform sampler2D uPaperTex;

varying vec4 vBiome0;
varying vec2 vBiome1;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying float vViewDepth;

const vec3 GRASS_TEX_LINEAR_MEAN = vec3(0.1986, 0.3496, 0.0931);
const float CLIFF_SCALE = 0.09;

#include <common>
#include <packing>
#include <shadowmap_pars_fragment>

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

${CLOUD_SHADOW_GLSL}
${GHIBLI_ATMOSPHERIC_FOG_GLSL}

void main() {
  vec3 N = normalize(vNormalW);
  float y = vWorldPos.y;
  float edgeA = vnoise(vWorldPos.xz * 0.09);
  float edgeB = vnoise(vWorldPos.xz * 0.42 + 7.1);
  float edge = edgeA * 0.65 + edgeB * 0.35;

  float sandW = clamp(vBiome0.x, 0.0, 1.0);
  float meadowW = clamp(vBiome0.y, 0.0, 1.0);
  float flowerW = clamp(vBiome0.z, 0.0, 1.0);
  float snowW = clamp(vBiome0.w + (edge - 0.5) * 0.10, 0.0, 1.0);
  float valleyW = clamp(vBiome1.x, 0.0, 1.0);
  float roadW = clamp(vBiome1.y, 0.0, 1.0);

  // --- ground albedo -------------------------------------------------------
  float patchNoise = vnoise(vWorldPos.xz * 0.018);
  vec3 grass = mix(uGrassBase, uGrassTip, clamp(patchNoise * 0.62 + edge * 0.38, 0.0, 1.0));
  grass *= 0.78 + edgeB * 0.14;
  vec3 flowerGround = mix(grass, uFlowerGround, 0.48 + edgeA * 0.16);
  vec3 ground = mix(grass, flowerGround, smoothstep(0.18, 0.78, flowerW));
  ground = mix(ground, ground * vec3(0.82, 0.92, 0.86), valleyW * 0.35);

  // v0.6 painted meadow strokes: two scales at different offsets hide tiling
  // while the 30% modulation keeps the original four-time-of-day palette alive.
  vec2 grassUvA = vWorldPos.xz * 0.065;
  vec2 grassUvB = vWorldPos.xz * 0.023 + vec2(0.37, 0.71);
  vec3 grassSample = mix(
    texture2D(uGrassTex, grassUvA).rgb,
    texture2D(uGrassTex, grassUvB).rgb,
    0.42
  );
  vec3 grassMod = mix(
    vec3(1.0),
    // v0.7: the painted WebP is sampled in linear space, so normalise against
    // the linear equivalent of the sRGB meadow average. This removes the
    // 15 %–22 % darkening while keeping the watercolour brush strokes.
    grassSample / max(GRASS_TEX_LINEAR_MEAN, vec3(0.01)),
    0.30
  );
  grassMod = clamp(grassMod, vec3(0.84), vec3(1.18));
  float grassMask = clamp(meadowW + flowerW * 0.8, 0.0, 1.0) * (1.0 - snowW);
  ground *= mix(vec3(1.0), grassMod, grassMask);

  vec3 sand = mix(uSandWet, uSandColor, smoothstep(-0.2, 1.7, y));
  sand *= 0.94 + edgeB * 0.11;
  ground = mix(ground, sand, sandW);

  // the warm dirt track, edged with a subtle lighter fringe
  vec3 road = uRoadColor * (0.92 + edgeB * 0.13);
  float roadEdge = smoothstep(0.25, 0.9, roadW);
  ground = mix(ground, ground * vec3(0.94, 0.92, 0.86), roadEdge * 0.5);

  // snow is blended as a distinct ground layer
  vec3 snowGround = mix(uSnowShadow, uSnowLit, 0.72);
  ground = mix(ground, snowGround, smoothstep(0.08, 0.82, snowW));

  // the trodden road remains legible through the snow line
  vec3 roadThroughSnow = mix(road, snowGround, clamp(snowW * 0.3, 0.0, 0.35));
  ground = mix(ground, roadThroughSnow, clamp(roadW * 0.94, 0.0, 1.0));

  // v0.6 cold-press paper fibre on the big bright sand / snow fields
  vec3 paperSample = texture2D(uPaperTex, vWorldPos.xz * 0.12).rgb;
  float paperLuma = dot(paperSample, vec3(0.299, 0.587, 0.114));
  float paperMask = clamp(sandW + snowW * 0.9, 0.0, 1.0);
  ground *= mix(1.0, 0.90 + paperLuma * 0.20, paperMask * 0.08);

  // --- rock on steep faces -------------------------------------------------
  float rockW = (1.0 - smoothstep(0.56, 0.79, N.y)) * (1.0 - snowW * 0.45);
  vec3 rock = mix(uRockColor, uRockSnow, smoothstep(0.08, 0.28, snowW));
  rock *= 0.88 + edgeB * 0.18;
  // v0.7 bandwidth win: flat meadow / beach / snow pixels skip the three
  // triplanar cliff taps entirely. Warp coherence keeps the branch cheap.
  // v0.8: derivatives are computed unconditionally and every tap uses
  // textureGrad(), eliminating the 1 px mip seam at rockW ≈ 0.01.
  vec2 uvYZ = vWorldPos.yz * CLIFF_SCALE;
  vec2 uvXZ = vWorldPos.xz * CLIFF_SCALE;
  vec2 uvXY = vWorldPos.xy * CLIFF_SCALE;
  vec2 dxYZ = dFdx(uvYZ); vec2 dyYZ = dFdy(uvYZ);
  vec2 dxXZ = dFdx(uvXZ); vec2 dyXZ = dFdy(uvXZ);
  vec2 dxXY = dFdx(uvXY); vec2 dyXY = dFdy(uvXY);
  vec3 cliffSample = rock;
  if (rockW > 0.01) {
    vec3 blendW = pow(abs(N), vec3(4.0));
    blendW /= (blendW.x + blendW.y + blendW.z + 0.0001);
    cliffSample =
      textureGrad(uCliffTex, uvYZ, dxYZ, dyYZ).rgb * blendW.x +
      textureGrad(uCliffTex, uvXZ, dxXZ, dyXZ).rgb * blendW.y +
      textureGrad(uCliffTex, uvXY, dxXY, dyXY).rgb * blendW.z;
    // Warm/cool the cliff with the sun so dusk and aurora never look muddy.
    cliffSample *= mix(vec3(1.0), uSunColor, 0.25);
  }
  rock = mix(rock, cliffSample, 0.55);
  ground = mix(ground, rock, rockW * 0.88);

  // wet sand / silt at the waterline
  float wet = (1.0 - smoothstep(0.0, 1.35, y)) * (1.0 - snowW) * (1.0 - rockW);
  ground = mix(ground, ground * vec3(0.80, 0.88, 0.86), wet * 0.30);

  // hand-painted saturation lift and gentle slope occlusion
  float luma = dot(ground, vec3(0.299, 0.587, 0.114));
  ground = mix(vec3(luma), ground, 1.16);
  float slopeAo = smoothstep(0.58, 0.94, N.y);
  ground *= mix(0.78, 1.0, slopeAo);
  ground *= 0.92;

  // --- three-band toon light ----------------------------------------------
  vec3 L = normalize(uSunDir);
  float ndl = dot(N, L);
  float b1 = smoothstep(-0.14, 0.06, ndl);
  float b2 = smoothstep(0.08, 0.32, ndl);
  float b3 = smoothstep(0.34, 0.72, ndl);
  float band = b1 * 0.46 + b2 * 0.32 + b3 * 0.22;
  float sunPower = clamp(uSunIntensity * 0.31, 0.0, 1.08);
  float snowMask = smoothstep(0.18, 0.9, snowW);

  vec3 shadow = ground * mix(vec3(1.0), uShadowTint, 0.70);
  vec3 lit = mix(shadow, ground * uSunColor, band * sunPower);
  // cool, never-black ambient sky bounce
  lit += ground * uHemiSky * (0.055 + 0.055 * N.y) * clamp(uHemiIntensity, 0.0, 1.8);
  lit += ground * 0.032;

  // Snow has its own luminous cool ramp. It is mixed in *before* the real
  // sun shadow so tree / roof / tram shadows on the white cap stay visible.
  vec3 snowShadowCol = uSnowShadow * (0.88 + edgeA * 0.06);
  vec3 snowLitCol = uSnowLit * uSunColor;
  float snowBand = clamp(0.12 + band * 0.78 * sunPower, 0.0, 1.0);
  vec3 snowCol = mix(snowShadowCol, snowLitCol, snowBand);
  snowCol += uSnowLit * uHemiSky * 0.10;
  snowCol *= mix(0.64, 1.0, smoothstep(0.52, 0.92, N.y));
  snowCol *= 0.95 + edgeA * 0.08;
  vec3 color = mix(lit, snowCol, snowMask);

  // V4.2 / V5.1 real sun shadow (High quality only): applied once to the
  // complete lighting term, restoring crisp shadows across the snowfield.
  float sunShadow = 1.0;
  #if NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow sunShadowInfo = directionalLightShadows[0];
    sunShadow = getShadow(
      directionalShadowMap[0],
      sunShadowInfo.shadowMapSize,
      sunShadowInfo.shadowIntensity,
      sunShadowInfo.shadowBias,
      sunShadowInfo.shadowRadius,
      vDirectionalShadowCoord[0]
    );
  #endif
  vec3 shadeMul = vec3(0.66, 0.74, 0.88);
  vec3 shadowed = color * shadeMul;
  // Snow shadows lean towards clear glacier blue instead of muddy grey.
  shadowed = mix(shadowed, uSnowShadow * (0.84 + edgeA * 0.08), snowMask * 0.55);
  color = mix(shadowed, color, sunShadow);

  // ice-crystal sparkle only on sun-facing, unshadowed snow
  float sparkleSeed = hash21(floor(vWorldPos.xz * 19.0) + floor(vWorldPos.y * 13.0));
  float sparkle = step(0.9965, sparkleSeed) * smoothstep(0.45, 0.9, N.y) * snowMask;
  sparkle *= smoothstep(0.2, 0.6, ndl) * smoothstep(0.5, 0.9, sunShadow);
  sparkle *= 0.55 + 0.45 * sin(uTime * 3.7 + sparkleSeed * 25.0);
  color += vec3(1.0, 0.97, 0.9) * sparkle * 1.1;

  // gentle rim in the direction of the horizon
  vec3 V = normalize(cameraPosition - vWorldPos);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.10;
  color += uHemiSky * rim;

  // --- v1.1 drifting cloud shade ------------------------------------------
  float cloudShade = sampleCloudShadow(vWorldPos.xz) * uCloudShadowStrength;
  color = mix(
    color,
    color * mix(vec3(0.45, 0.55, 0.75), uShadowTint, 0.5),
    cloudShade
  );

  // --- watercolour valley fog + sun scatter -------------------------------
  color = applyGhibliAtmosphericFog(
    color,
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

  gl_FragColor = vec4(color, 1.0);
}
`;
