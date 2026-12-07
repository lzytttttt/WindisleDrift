/** Painterly gradient sky with sun/moon disc, horizon glow and night stars. */
export const skyVertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const skyFragmentShader = /* glsl */ `
precision highp float;

uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uStarStrength;
uniform float uTime;
uniform float uNight;

varying vec3 vDir;

float hash31(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -1.0, 1.0);

  float up = pow(clamp(h, 0.0, 1.0), 0.43);
  vec3 col = mix(uHorizon, uZenith, up);
  col = mix(col, uFogColor, exp(-max(h, 0.0) * 22.0) * 0.38);

  // warm horizon band
  col += uHorizon * 0.10 * exp(-abs(h) * 14.0);

  // sun / moon disc + wide glow
  vec3 L = normalize(uSunDir);
  float sd = max(dot(d, L), 0.0);
  float disc = smoothstep(0.99952, 0.99992, sd);
  col += uSunColor * (disc * (2.4 - uNight * 0.5) + pow(sd, 9.0) * 0.14 + pow(sd, 260.0) * 0.55);

  // stars in the upper hemisphere during twilight / night
  if (uStarStrength > 0.01 && h > 0.02) {
    vec3 sp = d * 110.0;
    vec3 cell = floor(sp);
    vec3 local = fract(sp) - 0.5;
    float s = hash31(cell);
    float s2 = hash31(cell + 7.3);
    float twinkle = 0.55 + 0.45 * sin(uTime * 1.7 + s2 * 31.0);
    float point = smoothstep(0.34, 0.06, length(local));
    float star = step(0.9952, s) * twinkle * point;
    float mask = smoothstep(0.02, 0.32, h);
    col += mix(vec3(0.8, 0.9, 1.0), vec3(1.0, 0.9, 0.75), s2) * star * uStarStrength * mask * 3.1;
  }

  // below the horizon: soft atmospheric haze
  col = mix(col, uFogColor * 0.82, smoothstep(0.0, -0.14, h));

  gl_FragColor = vec4(col, 1.0);
}
`;

/** Puffy Ghibli cumulus shaded with warm sun tops and cool lavender shadows. */
export const cloudVertexShader = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocalPos;

void main() {
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vLocalPos = position;
  vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const cloudFragmentShader = /* glsl */ `
precision highp float;

uniform vec3 uSunDir;
uniform vec3 uCloudLit;
uniform vec3 uCloudShadow;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;

varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocalPos;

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
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uSunDir);
  float ndl = dot(N, L);
  float light = smoothstep(-0.35, 0.55, ndl);
  float top = smoothstep(-0.15, 0.85, N.y);

  vec3 col = mix(uCloudShadow, uCloudLit, light * 0.72 + top * 0.28);
  col = mix(col, uSunColor, light * 0.16);

  // soft grainy brush texture
  float grain = vnoise(vWorldPos.xz * 0.045 + vWorldPos.y * 0.03 + uTime * 0.004);
  col *= 0.95 + grain * 0.10;

  // luminous rim toward the sun
  float rim = pow(1.0 - abs(dot(N, normalize(cameraPosition - vWorldPos))), 2.0);
  col += uSunColor * rim * 0.10 * light;

  vec4 mv = viewMatrix * vec4(vWorldPos, 1.0);
  float fogF = 1.0 - exp(-pow(-mv.z * uFogDensity * 0.65, 2.0));
  col = mix(col, uFogColor, clamp(fogF, 0.0, 0.65));

  gl_FragColor = vec4(col, 1.0);
}
`;
