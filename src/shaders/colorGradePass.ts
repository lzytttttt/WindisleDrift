import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/**
 * Shared v1.1 colour-grade uniforms. SkyAndWeather mutates these once per
 * frame; the composed ShaderPass mounts the exact same objects.
 */
export const COLOR_GRADE_UNIFORMS = {
  uShadowLift: { value: new THREE.Color(0x07131e) },
  uHighlightGain: { value: new THREE.Color(0xfffcf5) },
  uSaturation: { value: 1.09 },
  uVignetteStrength: { value: 0.14 },
};

export interface ColorGradeSettings {
  shadowLift: THREE.Color;
  highlightGain: THREE.Color;
  saturation: number;
  vignetteStrength: number;
}

export const ColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    ...COLOR_GRADE_UNIFORMS,
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 uShadowLift;
    uniform vec3 uHighlightGain;
    uniform float uSaturation;
    uniform float uVignetteStrength;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      // 1) Gentle lift / gain: cool the shadows, warm the highlights.
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col += uShadowLift * (1.0 - smoothstep(0.0, 0.45, luma));
      col *= mix(vec3(1.0), uHighlightGain, smoothstep(0.35, 1.0, luma));

      // 2) Watercolour saturation with highlight protection.
      vec3 gray = vec3(dot(col, vec3(0.2126, 0.7152, 0.0722)));
      float satWeight = mix(uSaturation, 1.0, smoothstep(0.85, 1.4, luma));
      col = mix(gray, col, satWeight);

      // 3) Soft storybook vignette, never a black frame.
      vec2 centered = vUv - 0.5;
      float vig = 1.0 - dot(centered, centered) * uVignetteStrength * 2.2;
      col *= clamp(vig, 0.78, 1.0);

      gl_FragColor = vec4(max(col, 0.0), tex.a);
    }
  `,
};

export function createColorGradePass(): ShaderPass {
  const pass = new ShaderPass(ColorGradeShader);
  // ShaderPass clones its uniforms; re-mount the shared references so the
  // SkyAndWeather palette interpolation reaches the live pass.
  pass.uniforms.uShadowLift = COLOR_GRADE_UNIFORMS.uShadowLift;
  pass.uniforms.uHighlightGain = COLOR_GRADE_UNIFORMS.uHighlightGain;
  pass.uniforms.uSaturation = COLOR_GRADE_UNIFORMS.uSaturation;
  pass.uniforms.uVignetteStrength = COLOR_GRADE_UNIFORMS.uVignetteStrength;
  return pass;
}
