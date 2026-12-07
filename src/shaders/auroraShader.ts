/** Two-layer flowing aurora curtains with emerald base and lavender crown. */
export const auroraVertexShader = /* glsl */ `
attribute float aPhase;
varying vec2 vUv;
varying float vPhase;
void main() {
  vUv = uv;
  vPhase = aPhase;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const auroraFragmentShader = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uStrength;
varying vec2 vUv;
varying float vPhase;

void main() {
  float t = uTime * 0.23 + vPhase;
  float waveA = sin(vUv.x * 13.0 + t * 1.3 + sin(vUv.x * 5.0 + t * 0.7) * 2.2);
  float waveB = sin(vUv.x * 31.0 - t * 0.85 + 1.7);
  float curtain = smoothstep(-0.35, 0.65, waveA * 0.7 + waveB * 0.3);

  float vertical = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.58, vUv.y);
  float streak = 0.55 + 0.45 * sin(vUv.x * 74.0 + t * 2.2);
  float veil = smoothstep(0.0, 0.55, vUv.y) * (1.0 - vUv.y * 0.35);
  float edgeFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);

  vec3 emerald = vec3(0.24, 0.95, 0.76);
  vec3 violet = vec3(0.62, 0.47, 1.0);
  vec3 color = mix(emerald, violet, smoothstep(0.05, 0.92, vUv.y));
  color += vec3(0.10, 0.20, 0.15) * streak;

  float alpha = curtain * vertical * (0.18 + streak * 0.2) * uStrength;
  alpha *= veil * edgeFade;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(color, alpha);
}
`;
