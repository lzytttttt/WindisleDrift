# Windisle Drift v1.1 Art Upgrade — 技术美术与工程铁律 (`AGENTS_v1.1.md`)

本文件约束 v1.1 视觉升级期间的所有 Shader、材质、后处理与场景细节改造，确保**画质大跃升但帧率不掉队、工程不退化**。

## 1. 性能与渲染预算红线

1. **后处理 Pass 严格限额**：`EffectComposer` 只允许新增 **1 个**极轻片元 `ShaderPass`（`ColorGradePass`），严禁引入昂贵的 `SSAOPass`、`SSRPass`、`PlanarReflection` 或全屏 `OutlinePass`。
2. **DrawCall 增量红线**：墙根微植被与碎苔石（`EdgeClutterBuilder`）必须使用最多 **1–2 个 `InstancedMesh`**，总新增 DrawCall `<= 2`。
3. **画质分档清晰可控**：
   - `Low`：关闭 `ShadowMap`、关闭 `ColorGradePass` 暗角外开销（或直通）、保留顶点 AO 与球面法线（零运行时成本）。
   - `Medium`（桌面默认）：开启 `1024×1024` 跟随阴影（半径 `50m`）、开启全部 Shader 增强与 `ColorGradePass`。
   - `High`：开启 `2048×2048` 跟随阴影（半径 `72m`）、开启全部特效。
4. **Shader 控制流安全**：任何新增的贴图采样若位于 `if (...)` 分支内，必须先在分支外计算 `dFdx`/`dFdy` 并使用 `textureGrad`。

## 2. 材质与光照统一红线

1. **共享 Uniform 对象（零每帧材质遍历）**：`uShadowTint`、`uRimColor`、`uRimStrength`、`uSunDir`、`uCloudTime`、`uWindDir`、`uFogHeightFalloff`、`uSunScatterColor` 必须挂载在统一的共享 Uniforms 容器（如 `src/shaders/sharedArtUniforms.ts`）上；`SkyAndWeather.ts` 每帧只更新这一份对象，所有挂载该引用的 `ShaderMaterial` 和 `onBeforeCompile` Toon 材质自动同步，绝不在 `update()` 中遍历整个场景树。
2. **自定义 `customProgramCacheKey`**：凡对 `MeshToonMaterial` 使用 `onBeforeCompile` 注入代码，必须显式设置稳定的 `material.customProgramCacheKey = () => 'ghibli-toon-v11'`，防止 Three.js 重复编译大量冗余着色器程序导致首帧卡顿。
3. **强制 `dispose()`**：新增 `EdgeClutterBuilder` 与 `ColorGradePass` 必须实现幂等 `dispose()`，并在 `tests/architecture.test.ts` 中纳入检查。

## 3. 既定架构红线（继承自 v1.0）

- `src/gameplay/` 下严禁导入 `three` 或 DOM。
- `src/coordinators/UICoordinator.ts` 保持 `<= 650` 行（当前 648 行，v1.1 尽量零修改该文件）。
- 零外部不可控 URL 资源；所有纯函数几何工具（`bakeBottomVertexAO`、`applySphericalNormals`）须配纯 Node Vitest 单元测试。

```bash
npm run typecheck && npm run test && npm run build
```
