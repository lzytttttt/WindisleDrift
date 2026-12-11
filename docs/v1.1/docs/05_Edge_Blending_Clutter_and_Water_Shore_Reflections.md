# 05 — 杠杆 5：墙根微植被破边与水面海岸柔和倒影

## 1. 中近景破边融合：`src/world/EdgeClutterBuilder.ts`

### 痛点分析
v1.0 已经实现了农庄台地压平与所有地标的零悬空裙座，但在 3–15m 的步行视角下，小红屋石基、龙猫车站台基、水井石壁、工坊桌腿和农庄围栏立柱与平整草地之间仍然是一条笔直的“几何交线”，容易显出程序化建模感。

### 零负担解法（最多 2 个 `InstancedMesh`，总 DrawCall `<= 2`）
新建 `src/world/EdgeClutterBuilder.ts`，在场景初始化时沿重点建筑与围栏根部自动生成两类微型自然过渡件（全部使用确定性种子伪随机，零每帧 CPU 更新）：

1. **墙根野草/小灌木簇（`InstancedMesh` #1，约 110 实例）**：
   - 几何体：3 片交叉低模叶片簇（或球面法线扁球灌木，`applySphericalNormals`），接入 `patchGhibliToonMaterial()` + 顶点底部 AO。
   - 自动散布环带：
     - 小红屋四周外沿（避开门前正中 `1.8m` 通道）：18 簇
     - 龙猫车站台基外沿（避开正面登台口）：16 簇
     - 农庄围栏立柱底部（避开西侧大门缺口）：36 簇
     - 水井、工坊、出货箱底座外缘：18 簇
     - 山顶观景亭石裙外缘：22 簇
2. **墙根碎苔石与小花点缀（`InstancedMesh` #2，约 75 实例）**：
   - 几何体：低模七面扁卵石 + 局部顶点色（暖灰/苔绿/零星小白花与金黄野花，通过 `instanceColor` 区分）。
   - 严格使用 `terrain.getHeight(x, z) - 0.03` 半埋地表，与草簇成对错落分布。
3. **生命周期**：必须实现幂等 `dispose()`（释放 2 个几何体、材质并 `removeFromParent()`），纳入 `tests/architecture.test.ts` 检查。

---

## 2. 水面海岸柔和倒影色带（`src/shaders/waterShader.ts`）

### 痛点分析
`waterShader.ts` 已经有了水深过渡、菲涅耳天空反射、Blinn-Phong 太阳高光和浅水焦散，但在靠近主岛悬崖、龙猫车站海岸线和星潮孤岛边缘时，水面缺少“倒映岸边绿丘/暖崖色”的柔和色带，岸水交界略显干脆。

### 零额外 RenderPass 的近似倒影方案（12 行 GLSL）
直接复用 `waterShader.ts` 里已经传入的地形高度图 `uHeightMap`（无需昂贵的 `PlanarReflection`）：
- 在浅水到中浅水带（例如 `depth ∈ [0.15, 5.5]`），沿视角水平方向向岸侧微偏移采样一次 `uHeightMap` 估算近岸地形隆起高度 `shoreRise`。
- 当 `shoreRise > 0.2` 时，按菲涅耳权重和柔和波纹扰动（`sin(vWorldPos.x * 1.8 + uTime * 2.1)`）向水面混合一层柔和的**近岸生态倒影色**（草甸暖绿/崖壁暖褐，随 `uDaylightFactor` 适配昼夜明暗）。

```glsl
// 近似海岸倒影色带（仅在浅至中浅水区生效，零额外 Pass）
float shoreBand = smoothstep(5.5, 0.35, waterDepth) * smoothstep(0.05, 0.45, waterDepth);
vec2 reflSampleUV = clamp(vHeightUv + normalize(viewDir.xz) * 0.012, 0.0, 1.0);
float nearLandH = sampleTerrainHeightFromMap(reflSampleUV);
float landPresence = smoothstep(0.2, 4.5, nearLandH);
float rippleFade = 0.65 + 0.35 * sin(vWorldPos.x * 2.4 + vWorldPos.z * 1.9 + uTime * 2.2);

vec3 shoreReflColor = mix(vec3(0.24, 0.44, 0.32), vec3(0.42, 0.36, 0.28), smoothstep(2.5, 8.0, nearLandH));
shoreReflColor *= mix(0.25, 1.0, uDaylightFactor);
waterCol = mix(waterCol, shoreReflColor, shoreBand * landPresence * fresnel * rippleFade * 0.42);
```

- **视觉收益**：驾船贴近星潮孤岛或站在南岸铁轨钓点俯瞰浅海时，水面会泛出随波轻轻晃动的岛影绿意，画面质感立刻逼近手绘动画。
