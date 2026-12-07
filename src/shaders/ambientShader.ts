/** Soft, screen-size-clamped snowflakes. */
export const snowVertexShader = /* glsl */ `
uniform float uTime;
attribute float aPhase;
varying float vFade;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(-mv.z, 1.0);
  // clamp the sprite size so flakes cannot balloon across the screen
  gl_PointSize = clamp(420.0 / dist, 1.0, 7.0);
  float twinkle = 0.65 + 0.35 * sin(uTime * 1.7 + aPhase * 6.283);
  vFade = smoothstep(1.8, 6.0, dist) * twinkle;
  gl_Position = projectionMatrix * mv;
}
`;

export const snowFragmentShader = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
uniform sampler2D uMap;
varying float vFade;

void main() {
  vec4 tex = texture2D(uMap, gl_PointCoord);
  if (tex.a < 0.01) discard;
  gl_FragColor = vec4(uColor, tex.a * uOpacity * vFade);
}
`;
