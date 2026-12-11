# 01 — 杠杆 1：吉卜力冷暖 Toon 着色与烘焙式顶点底部 AO

## 1. 视觉根因分析
目前 `LandmarksBuilder.ts`、`NPCModels.ts`、`GullVehicleModel.ts` 与 `DecorBuilder.ts` 均使用原生 `THREE.MeshToonMaterial` + 4 阶灰度 `gradientMap`。原生 Toon 存在两个明显“素模感”来源：
1. **暗部发灰死板**：阴影区只是把固有色线性变暗，缺少动画电影标志性的“阳光偏暖金、暗部泛冷蓝紫”的色相偏移。
2. **缺逆光与接缝压暗**：角色和建筑边缘没有逆光轮廓光（Rim Light），墙根、屋檐下缺少环境光遮蔽（AO），物体像浮在地面上的干净积木。

---

## 2. 共享美术 Uniforms 容器（`src/shaders/sharedArtUniforms.ts`）

创建全场景唯一共享 Uniform 引用，由 `SkyAndWeather.ts` 随四阶段昼夜调色板平滑插值更新：

```ts
import * as THREE from 'three';

export const SHARED_ART_UNIFORMS = {
  uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
  uShadowTint: { value: new THREE.Color(0x6d88b8) },      // 暗部冷偏色
  uShadowTintStrength: { value: 0.34 },                   // 暗部偏色混合权重
  uRimColor: { value: new THREE.Color(0xfff1c9) },        // 逆光边缘暖光
  uRimStrength: { value: 0.28 },                          // 边缘光强度
  uCloudTime: { value: 0 },                               // 云影滚动时间
  uWindDir: { value: new THREE.Vector2(0.82, 0.57) },     // 云影风向
  uCloudShadowStrength: { value: 0.22 },                  // 云影压暗深度
  uHeightFogDensity: { value: 0.018 },                    // 山谷高度雾密度
  uHeightFogBaseY: { value: 2.0 },                        // 高度雾基准海拔
  uSunScatterColor: { value: new THREE.Color(0xffd79e) }, // 太阳方向大气散射色
  uSunScatterStrength: { value: 0.35 },
};
```

### 四阶段昼夜推荐配色（写入 `SkyAndWeather.ts` 调色板插值）
| 时段 | `uShadowTint`（暗部偏色） | `uRimColor`（逆光边色） | `uRimStrength` | `uSunScatterStrength` |
| :--- | :--- | :--- | :---: | :---: |
| **DAWN（清晨）** | `#7b8ec4`（淡薰衣草蓝） | `#ffd9b8`（蜜桃晨光） | `0.34` | `0.45` |
| **NOON（正午）** | `#6792c2`（通透晴空蓝） | `#fff9e8`（柔白日光） | `0.24` | `0.22` |
| **GOLDEN（黄昏）** | `#6e5b8f`（暮色紫罗兰） | `#ffb35c`（暖橘金边） | `0.44` | `0.62` |
| **NIGHT（星夜）** | `#1f3056`（深靛蓝） | `#9ecbff`（清冷月光边） | `0.30` | `0.10` |

---

## 3. `MeshToonMaterial` 无侵入式补丁（`src/shaders/ghibliToonPatch.ts`）

封装 `patchGhibliToonMaterial(mat: THREE.MeshToonMaterial, options?: { rimScale?: number })`：
- 必须设置 `mat.customProgramCacheKey = () => 'ghibli-toon-v11'` 避免着色器重复编译。
- 在 `onBeforeCompile` 中注入：
  1. **顶点着色器**：传递世界坐标 `vWorldPosGhibli` 与世界法线 `vWorldNormalGhibli`。
  2. **片元着色器**（在 `#include <dithering_fragment>` 之前）：
     ```glsl
     vec3 gN = normalize(vWorldNormalGhibli);
     vec3 gV = normalize(cameraPosition - vWorldPosGhibli);
     float gNdotL = dot(gN, normalize(uSunDir));

     // 1) 冷暖暗部偏色：仅作用于背光面 (gNdotL < 0.15)
     float shadowMask = 1.0 - smoothstep(-0.18, 0.22, gNdotL);
     gl_FragColor.rgb = mix(
       gl_FragColor.rgb,
       gl_FragColor.rgb * uShadowTint * 1.45,
       shadowMask * uShadowTintStrength
     );

     // 2) 吉卜力逆光边缘光（Rim Light）：受阳面轮廓才亮，避免暗部发光
     float fresnel = pow(1.0 - max(dot(gN, gV), 0.0), 3.2);
     float sunWrap = smoothstep(-0.25, 0.55, gNdotL);
     gl_FragColor.rgb += uRimColor * fresnel * sunWrap * uRimStrength * uLocalRimScale;
     ```
- **接入范围**：在 `ColoredMeshBuilder.ts` 的 `makeToonVertexMaterial()`、`LandmarksBuilder.ts`、`FarmBuilder.ts`、`DecorBuilder.ts`、`NPCModels.ts` 和 `GullVehicleModel.ts` 的材质创建入口统一调用 `patchGhibliToonMaterial()`（主角与 NPC `rimScale: 1.25`，大型建筑 `rimScale: 0.75`）。

---

## 4. 烘焙式顶点底部 AO（`src/utils/bakeVertexAO.ts`）

比屏幕空间 SSAO 省 10 倍性能、且 100% 零噪点的动画风格压暗技巧：

```ts
import * as THREE from 'three';

/**
 * 按局部高度将几何体底部顶点色柔和压暗，模拟墙根/地基接触 AO。
 * 若几何体尚无 color 属性，自动初始化为全白 (1,1,1) 再乘系数。
 */
export function bakeBottomVertexAO(
  geometry: THREE.BufferGeometry,
  minY: number,
  heightSpan: number,
  darkFactor = 0.22,
): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position');
  if (!pos || heightSpan <= 0) return geometry;

  let color = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!color) {
    const arr = new Float32Array(pos.count * 3).fill(1);
    color = new THREE.BufferAttribute(arr, 3);
    geometry.setAttribute('color', color);
  }

  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - minY) / heightSpan, 0, 1);
    // smoothstep 柔和过渡，仅底部 0~heightSpan 区间受压暗
    const ao = 1 - darkFactor * (1 - t * t * (3 - 2 * t));
    color.setXYZ(i, color.getX(i) * ao, color.getY(i) * ao, color.getZ(i) * ao);
  }
  color.needsUpdate = true;
  return geometry;
}
```

- **推荐调用点**：小红屋墙体底部 `0.9m`（`darkFactor: 0.22`）、龙猫车站立柱与台基交界 `0.7m`（`0.20`）、水井石壁 `0.6m`（`0.24`）、山顶观景亭石柱 `0.8m`（`0.22`）、围栏立柱底部 `0.4m`（`0.18`）。
- **单测验证**：在 `tests/artUtils.test.ts` 中断言底部顶点亮度严格低于顶部顶点且范围落在 `[1 - darkFactor, 1]`。
