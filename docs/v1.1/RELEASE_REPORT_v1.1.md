# Windisle Drift v1.1.x — 吉卜力美术大升级交付报告

> **版本主题**：光影绘本 · 空气层次 · 破边融合  
> **基准版本**：v1.0.0（81 条 Vitest）  
> **最终版本**：`1.1.1`（热修，90 条 Vitest，13 个测试文件）

## 1. 五项技术美术杠杆落地情况

| 杠杆 | 交付内容 | 关键文件 |
| :--- | :--- | :--- |
| **L1 冷暖 Toon + 顶点 AO** | 共享美术 Uniforms、`onBeforeCompile` 冷暖暗部与受阳面 Rim Light、稳定程序缓存键、建筑/道具底部烘焙 AO | `src/shaders/sharedArtUniforms.ts`、`ghibliToonPatch.ts`、`src/utils/bakeVertexAO.ts` |
| **L2 云影 + 球面法线** | 地形/草海/花海共用同一 `sampleCloudShadow` 世界 XZ 公式；松树、香樟、灌木球改用径向球面法线 | `terrainBiomeShader.ts`、`grassShader.ts`、`sphericalNormals.ts` |
| **L3 Medium 阴影 + 高度雾** | Medium `1024² / ±52 m / radius 2.4 / 1.5 m` 对齐，High `2048² / ±72 m`；地形/草海/海面统一山谷高度雾与太阳散射 | `Engine.ts`、`SkyAndWeather.ts`、`WorldCoordinator.ts` |
| **L4 绘本色彩分级** | `RenderPass → Bloom → ColorGradePass → OutputPass`，Lift/Gain、高光保护提饱和、柔和暗角；Low 自动关闭 | `src/shaders/colorGradePass.ts`、`Engine.ts` |
| **L5 破边与海岸倒影** | 2 个 `InstancedMesh`（110 草簇 + 75 苔石/小花）沿建筑与围栏根部散布；海面新增单次高度图采样的近岸倒影色带 | `src/world/EdgeClutterBuilder.ts`、`waterShader.ts` |

## 2. 四时段验收

| 时段 | 结果 |
| :--- | :--- |
| **清晨 DAWN** | 溪谷柔雾、峰顶清透；暗部呈淡薰衣草蓝，云影强度 `0.2024` |
| **正午 NOON** | Medium 阴影 `1024×1024` 生效；松树/香樟冠圆润蓬松；云影强度 `0.22` |
| **黄昏 GOLDEN** | 太阳方向暖金散射，Rim `0.44`，全画面暖橘但不灰 |
| **星夜 NIGHT** | 地面云影归零；暗部深靛蓝，ColorGrade 暗角 `0.24` |

## 3. 质量门禁

```bash
npm run typecheck   # 通过
npm run test        # 13 files / 90 tests 通过
npm run build       # 通过
```

- `UICoordinator.ts` 保持 648 行（<= 650 红线）。
- `src/gameplay/` 未新增 `three` / `window` / `document` 依赖。
- 无外部 CDN / 字体 / 图片资源；视觉全部程序化或本地 WebP。
- `EdgeClutterBuilder` 与 `ColorGradePass` 均实现幂等 `dispose()`，并纳入架构测试。

## 4. 运行时观察（浏览器实测）

| 画质 | 阴影 | ColorGrade | 阴影贴图 | DrawCalls 采样 |
| :--- | :---: | :---: | :---: | :---: |
| Low | 关闭 | 关闭 | — | 120 |
| Medium | 开启 | 开启 | 1024² | 168 |
| High | 开启 | 开启 | 2048² | 168 |

在桌面 Chromium 内实测约 165 FPS（2000 ms `requestAnimationFrame` 采样），三角形约 21.9 万，Medium 采样约 168 DrawCalls。

## 5. 兼容性

- 存档键继续使用 `windisle_drift_save_v10`，v0.2 → v1.0 整套迁移链保持不变。
- v1.1 只升级视觉与材质，不修改农场、钓鱼、料理、漂流瓶、终章等玩法状态。
- 所有新增 Shader 使用共享 Uniform 引用，`SkyAndWeather` 每帧只更新一份对象，无场景树遍历。

## 6. v1.1.1 显著度热修

- **ColorGradePass 移到 OutputPass 之后**：在 sRGB 成片空间做 Lift/Gain、1.14–1.20 饱和与 0.28–0.36 暗角；`uShadowLift` 使用 sRGB 原始值 `0x0d1c2e` / `0x1c142c` 等。
- **云影一眼可见**：阈值 `smoothstep(0.40, 0.70, cloud)`，晴天强度 `0.60`，漂移 `0.022`，混合色 `mix(vec3(0.45,0.55,0.75), uShadowTint, 0.5)`。
- **Toon 暗部/Rim**：暗部改为 `color * uShadowTint * 0.82`，权重 `0.62`；Rim 菲涅耳指数 `2.2`，四时段强度 `0.56–0.72`。
- **高度雾**：`heightFog` 乘数 `0.68`，`uHeightFogBaseY` 清晨/黄昏 `6.0`、正午 `3.0`；密度 `0.028` / `0.016`，由四阶段调色板插值。
- **海岸倒影**：权重改为 `mix(0.45, 1.0, fres)`，总系数 `0.65`，并前移到天空反射之后、岸边泡沫之前。
