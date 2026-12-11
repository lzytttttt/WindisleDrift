# 03 — 杠杆 3：Medium 档轻量阴影与山谷高度雾 / 太阳散射

## 1. 让默认桌面画质拥有实时投影（`Engine.ts` + `SkyAndWeather.ts`）

### 现状问题
在 `src/core/Engine.ts` 中，仅 `High` 画质会开启 `renderer.shadowMap.enabled = true`，而大多数用户首次打开游戏时默认命中的 `Medium` 画质完全没有建筑与树木投影，画面立刻显得“飘”。

### v1.1 三档阴影矩阵

| 画质档位 | `shadowMap.enabled` | `shadow.mapSize` | 正交阴影视锥半宽 | `shadow.radius` | `shadow.normalBias` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Low** | `false` | — | — | — | — |
| **Medium** | **`true`** | **`1024 × 1024`** | **`52 m`**（聚焦主角周边） | `2.4` | `0.045` |
| **High** | `true` | `2048 × 2048` | `72 m` | `3.2` | `0.04` |

### 关键实现细节
- 在 `SkyAndWeather.ts` 新增 `applyShadowQuality(quality: 'low' | 'medium' | 'high')`：
  - 切换 `Medium` ↔ `High` 时更新 `sunLight.shadow.mapSize.set(size, size)`、重建 `sunLight.shadow.map?.dispose(); sunLight.shadow.map = null;` 并更新正交相机 `left/right/top/bottom` 与 `updateProjectionMatrix()`。
  - `updateShadowFocus` 的步长对齐保持 `1 m`（High）或 `1.5 m`（Medium），避免低分辨率阴影边缘闪烁（shadow swimming）。

---

## 2. 从单一距离雾升级为“山谷高度雾 + 太阳方向散射”

### 现状问题
`scene.fog = new THREE.FogExp2(...)` 只按相机距离均匀混合雾色，导致：
1. 远方高耸的云顶雪山与低洼溪谷被同一层灰蓝雾糊平，失去“山峰破雾而出”的壮阔感；
2. 面向太阳方向缺少温暖的逆光空气散射晕（Aerial Perspective），黄昏和清晨氛围不够浓郁。

### 精确 GLSL 共享大气雾公式

在 `terrainBiomeShader.ts`、`grassShader.ts`、`waterShader.ts`（以及可选的 `ghibliToonPatch.ts` 雾块覆盖）中统一使用以下公式替代纯指数雾：

```glsl
vec3 applyGhibliAtmosphericFog(
  vec3 color,
  vec3 worldPos,
  vec3 camPos,
  vec3 fogColor,
  float baseDensity,
  float heightFalloff,
  float heightBaseY,
  vec3 sunDir,
  vec3 sunScatterColor,
  float sunScatterStrength
) {
  vec3 viewVec = worldPos - camPos;
  float dist = length(viewVec);
  vec3 viewDir = viewVec / max(dist, 0.0001);

  // 1) 基础距离雾
  float distFog = 1.0 - exp(-pow(dist * baseDensity, 1.35));

  // 2) 高度衰减：海拔越高雾越薄，雪山峰顶保持清透，山谷/溪流保留柔雾
  float heightFactor = exp(-max(worldPos.y - heightBaseY, 0.0) * heightFalloff);
  float heightFog = (1.0 - exp(-dist * baseDensity * 1.45)) * heightFactor * 0.55;

  float totalFog = clamp(max(distFog, heightFog), 0.0, 0.96);

  // 3) 太阳方向大气散射（逆光暖金空气感）
  float sunAlign = max(dot(viewDir, normalize(sunDir)), 0.0);
  float scatter = pow(sunAlign, 6.0) * sunScatterStrength;
  vec3 finalFogColor = mix(fogColor, sunScatterColor, clamp(scatter, 0.0, 0.72));

  return mix(color, finalFogColor, totalFog);
}
```

### 推荐参数（按 4 阶段昼夜平滑插值）
- `heightBaseY = 2.0`（海平面与溪谷附近最柔润）
- `heightFalloff`：清晨 `0.042`（晨雾较浓）、正午 `0.065`（通透）、黄昏 `0.048`（金色薄雾）、夜晚 `0.055`。
- 视觉效果：站在农庄或龙猫车站望向云顶雪山时，山脚溪谷有一层轻柔微雾托底，而雪山主峰与观景亭清晰锐利地耸立在蓝天/暮色里，空间纵深感瞬间翻倍。
