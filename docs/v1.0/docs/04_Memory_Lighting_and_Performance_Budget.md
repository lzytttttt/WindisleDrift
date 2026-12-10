# 04 — 显存清理、光照预算与全模块 `dispose()` 规范

## 1. 现状性能隐患（`src/world/DecorBuilder.ts` 实测）

审阅 `src/world/DecorBuilder.ts`（484 行）发现 3 个在 1.0 正式版（尤其是移动端和集成显卡）上必须收口的问题：
1. **6 倍冗余预建**：8 个锚点 × 6 种摆件 = **48 套完整 3D 网格**在开局一次性全部构建并常驻显存，哪怕玩家 1 个摆件都没放。
2. **点光源超标**：每个 `stone_lantern` 独立创建一个 `THREE.PointLight`，8 个锚点共预创建 **8 盏动态点光源**；若玩家摆满石灯笼，Three.js 片元着色器会为每像素循环计算 8 次点光衰减，低配设备极易掉帧。
3. **资源零释放**：`DecorBuilder` 未实现 `dispose()`，所有共享与独立创建的 `Material`、`BufferGeometry` 在场景重建或测试清理时全部泄漏。

---

## 2. `DecorBuilder.ts` 1.0 重构方案

### A. 按需实例化（Lazy Slot Materialization）
- 开局初始化时**只创建 8 个空的锚点 `THREE.Group`**（以及星风市集摊位），不预建 48 套摆件模型。
- 维护 `slotModels: Array<{ decorId: DecorId; group: THREE.Group; disposables: Array<THREE.BufferGeometry | THREE.Material> } | null>`。
- 在 `sync(placedMap)` 时：
  - 若某槽位 `decorId` 未变 → 零操作直接跳过；
  - 若槽位被清空或更换 → 先销毁旧模型的专属几何/材质并 `remove`；
  - 若槽位放置新摆件 → 仅构建这 1 个摆件并挂载到对应锚点组。
- **收益**：常规游玩时显存中仅存在 2–8 个摆件模型，而非 48 个，启动耗时与内存占用同步下降。

### B. 石灯笼 `PointLight` 3 盏动态池（Light Pooling）
- 在 `DecorBuilder` 顶层只创建 **固定 3 盏** `THREE.PointLight(0xffb45e, 0, 9.5, 2)` 组成 `lanternLightPool`。
- 其余（第 4 盏起）石灯笼仍然保留暖色自发光灯芯（`glowMat`）与一枚面向相机的轻量化暖光晕 `Sprite` / `MeshBasicMaterial`（`AdditiveBlending`），视觉上同样温暖通透。
- 每帧（或每 `0.25s` 节流一次）在夜间（`night > 0.1`）将所有已放置石灯笼按**与相机/主角的水平距离**升序排序：
  - 前 3 个最近的石灯笼绑定池内 3 盏 `PointLight` 并平滑插值强度；
  - 超出前 3 的石灯笼不占点光源槽位，仅亮起自发光光晕。
- **收益**：无论玩家摆多少盏石灯笼，片元着色器动态点光总数永远封顶在 `3`，帧率稳如泰山。

### C. 萤火虫按需创建
- 仅当玩家真正放置了 `jelly_pond` 时，才为该槽位创建 8 只萤火虫（且共用同一份共享 `SphereGeometry(0.045, 6, 6)` 和共享材质），不再预建 64 个常驻网格。

---

## 3. 全世界构建器 `dispose()` 统一契约

为以下所有 3D Builder/Renderer 补齐（或核查）幂等 `dispose(): void` 方法，并在 `tests/architecture.test.ts` 中新增静态文本断言（确保所有 `src/world/*Builder.ts` 与 `*Renderer.ts` 文件均导出/声明 `dispose(`）：

| 文件 | 必须释放的资源清单 |
| :--- | :--- |
| `src/world/DecorBuilder.ts` | 共享 `woodMat`/`stoneMat`/`colorMat`/`glowMat`/`gradient`、已实例化槽位专属几何与材质、市集摊位与彩旗几何、3 盏 `PointLight`、萤火虫共享几何 |
| `src/world/FarmBuilder.ts` | 合并后的静态木/石/色几何与材质、动态 `binLid`、稻草人、碎石小径 `InstancedMesh`、水花粒子几何与材质、牌面 `CanvasTexture` |
| `src/world/LandmarksBuilder.ts` | 地标合并几何、站牌 `CanvasTexture`、发光窗几何、松树 `InstancedMesh`、车站 `PointLight` |
| `src/world/CropRenderer.ts` | 合并作物 `InstancedMesh` 的 `BufferGeometry` 与自定义 `ShaderMaterial` |
| `src/world/FishingRodRenderer.ts` | 鱼竿、鱼线、浮漂、水下鱼影与水花粒子几何/材质 |

### 通用释放工具（`src/utils/disposeObject3D.ts`）
提供一个极简安全工具 `disposeObject3D(root: THREE.Object3D)`，递归遍历子节点收集不重复的 `geometry`、`material` 与 `material.map`（跳过标记了 `userData.sharedResource = true` 的共享材质，共享资源在类末尾统一 `dispose()`），避免重复释放或遗漏。
