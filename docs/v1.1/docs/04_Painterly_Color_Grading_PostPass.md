# 04 — 杠杆 4：30 行片元级吉卜力色彩分级后处理（`ColorGradePass`）

## 1. 为什么要加这一刀？
目前 `src/core/Engine.ts` 的后处理链路是：
`RenderPass → UnrealBloomPass(0.22, 0.55, 0.9) → OutputPass`

`ACESFilmicToneMapping` 偏向写实电影高反差，对吉卜力风格的明快水彩绿、天蓝和暖黄有时会压得偏灰、暗部发闷。在 `UnrealBloomPass` 与 `OutputPass` 之间插入一个**极轻的单 Pass `ShaderPass`**（无多采样、无深度纹理、仅约 30 行片元算术），就能用几乎可忽略的 GPU 耗时把全画面发色调校成温柔的胶片绘本感。

---

## 2. 完整模块设计（`src/shaders/colorGradePass.ts`）

```ts
import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export interface ColorGradeSettings {
  shadowLift: THREE.Color;    // 暗部轻微冷青抬升，防死黑
  highlightGain: THREE.Color; // 高光温暖增益
  saturation: number;         // 轻微水彩饱和度（推荐 1.06 ~ 1.12）
  vignetteStrength: number;   // 柔和暗角（推荐 0.16 ~ 0.22）
}

export const ColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uShadowLift: { value: new THREE.Color(0x09131f) },
    uHighlightGain: { value: new THREE.Color(0xfffaf0) },
    uSaturation: { value: 1.08 },
    uVignetteStrength: { value: 0.18 },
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

      // 1) 柔和 Lift / Gain：暗部微抬冷青，高光微暖
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col += uShadowLift * (1.0 - smoothstep(0.0, 0.45, luma));
      col *= mix(vec3(1.0), uHighlightGain, smoothstep(0.35, 1.0, luma));

      // 2) 吉卜力水彩感轻微提饱和（保护超高光不溢出）
      vec3 gray = vec3(dot(col, vec3(0.2126, 0.7152, 0.0722)));
      float satWeight = mix(uSaturation, 1.0, smoothstep(0.85, 1.4, luma));
      col = mix(gray, col, satWeight);

      // 3) 极柔和胶片暗角（不黑边，只把视线自然聚向画面中央）
      vec2 centered = vUv - 0.5;
      float vig = 1.0 - dot(centered, centered) * uVignetteStrength * 2.2;
      col *= clamp(vig, 0.78, 1.0);

      gl_FragColor = vec4(max(col, 0.0), tex.a);
    }
  `,
};

export function createColorGradePass(): ShaderPass {
  return new ShaderPass(ColorGradeShader);
}
```

---

## 3. 四阶段昼夜色彩分级预设（由 `SkyAndWeather.ts` 平滑驱动）

| 时段 | `uShadowLift`（暗部微抬） | `uHighlightGain`（高光增益） | `uSaturation` | `uVignetteStrength` |
| :--- | :--- | :--- | :---: | :---: |
| **DAWN（清晨）** | `#0a1220` | `#fff4e6` | `1.07` | `0.16` |
| **NOON（正午）** | `#07131e` | `#fffcf5` | `1.09` | `0.14` |
| **GOLDEN（黄昏）** | `#120d1d` | `#ffebd2` | `1.12` | `0.20` |
| **NIGHT（星夜）** | `#060d1c` | `#e8f2ff` | `1.04` | `0.24` |

## 4. `Engine.ts` 接入与性能守卫
- 通道顺序：`RenderPass` → `UnrealBloomPass` → **`ColorGradePass`** → `OutputPass`。
- **Low 画质策略**：设置 `colorGradePass.enabled = quality !== 'low'`，确保低配设备零额外全屏采样。
- **释放**：在 `Engine.dispose()` 中调用 `this.colorGradePass.dispose()`。
