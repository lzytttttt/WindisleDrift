import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/**
 * ColorGradePass runs *after* OutputPass, so its uniforms live in display
 * (sRGB) space. NoColorSpace keeps the 0x0d1c2e-style authoring values raw
 * instead of converting them to nearly invisible linear numbers.
 */
export function makeColorGradeColor(hex: number): THREE.Color {
  return new THREE.Color().setHex(hex, THREE.NoColorSpace);
}

/**
 * Shared v1.1 colour-grade uniforms. SkyAndWeather mutates these once per
 * frame; the composed ShaderPass mounts the exact same objects.
 */
export const COLOR_GRADE_UNIFORMS = {
  uShadowLift: { value: makeColorGradeColor(0x0e1d30) },
  uHighlightGain: { value: makeColorGradeColor(0xfffcf5) },
  uSaturation: { value: 1.14 },
  uVignetteStrength: { value: 0.28 },
  uContrast: { value: 1.07 },
  uVibrance: { value: 0.16 },
};

export interface ColorGradeSettings {
  shadowLift: THREE.Color;
  highlightGain: THREE.Color;
  saturation: number;
  vignetteStrength: number;
  contrast?: number;
  vibrance?: number;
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
    uniform float uContrast;
    uniform float uVibrance;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      // 1) Gentle lift / gain: cool the shadows, warm the highlights.
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col += uShadowLift * (1.0 - smoothstep(0.0, 0.4, luma)) * 0.72;
      col *= mix(vec3(1.0), uHighlightGain, smoothstep(0.32, 1.0, luma));

      // 2) Storybook contrast: a soft S-pivot keeps noon greens crisp instead
      // of washing into pastel grey.
      col = (col - 0.46) * uContrast + 0.46;

      // 2.5) v1.3 vibrance: purify muted mid-tones while protecting saturated
      // and near-white highlights (the main cure for the greyish sunny noon).
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float chroma = maxC > 0.0001 ? (maxC - minC) / maxC : 0.0;
      float vibMask =
        (1.0 - smoothstep(0.42, 0.88, chroma)) * (1.0 - smoothstep(0.88, 1.0, luma));
      vec3 vibGray = vec3(dot(col, vec3(0.2126, 0.7152, 0.0722)));
      col = mix(vibGray, col, 1.0 + uVibrance * vibMask);

      // 3) Watercolour saturation with highlight protection.
      vec3 gray = vec3(dot(col, vec3(0.2126, 0.7152, 0.0722)));
      float satWeight = mix(uSaturation, 1.0, smoothstep(0.86, 1.35, luma));
      col = mix(gray, col, satWeight);

      // 4) Soft storybook vignette, never a black frame.
      vec2 centered = vUv - 0.5;
      float vig = 1.0 - dot(centered, centered) * uVignetteStrength * 2.2;
      col *= clamp(vig, 0.8, 1.0);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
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
  pass.uniforms.uContrast = COLOR_GRADE_UNIFORMS.uContrast;
  pass.uniforms.uVibrance = COLOR_GRADE_UNIFORMS.uVibrance;
  return pass;
}
