# Windisle Drift v1.0 Gold Master — AI Coding Agent 铁律 (`AGENTS_v1.0.md`)

本文件是 1.0 正式版冲刺阶段的最高工程约束。任何提交若违反以下红线，均不得合入 `main`。

## 1. 架构与解耦红线（由 `tests/architecture.test.ts` 强制守护）

1. **逻辑层零渲染/DOM 依赖**：`src/gameplay/` 下所有模块（含新增 `OnboardingSystem.ts`、`SavePortability.ts`）严禁导入 `three`、`window`、`document` 或任何 `src/ui/`、`src/world/` 模块。
2. **`UICoordinator.ts` 行数红线**：`src/coordinators/UICoordinator.ts` 必须严格保持 **≤ 650 行**（当前 632 行）。首屏标题、3 步引导、存档 JSON 导入导出、日落巡礼覆盖层必须独立拆分到 `src/ui/` 与 `src/coordinators/` 下的专职文件。
3. **零外部不可控资源**：严禁引用任何外链图片、字体、音频或 CDN URL。100% 程序化（Three.js / GLSL / WebAudio）或仓库本地 `public/assets/` 静态资源。

## 2. 3D 建模、贴地与资源生命周期红线

1. **禁止大跨度建筑“薄底悬空”**：任何跨度 `> 2.5m` 的建筑/地标（小红屋、龙猫车站、山顶观景亭、市集摊位）必须具备向下延展 `0.6m~1.2m` 的石砌/木质“裙座地基”，或在 `TerrainSampler.ts` 中处于压平台地内。
2. **禁止水平横梁无视坡度**：跨越两点以上的围栏、挂绳或桥梁横梁，必须按起终点真实高度差计算俯仰角（`Math.atan2(dy, horizontalLen)`），禁止用单点高度 `rx = rz = 0` 硬摆。
3. **禁止动静双模型重叠**：凡有开合/旋转动画的构件（出货箱盖、风车叶轮、门扇），静态合并网格中严禁再生成一份同位置的静态副本，避免 Z-fighting。
4. **强制实现 `dispose()`**：`DecorBuilder`、`FarmBuilder`、`LandmarksBuilder`、`CropRenderer`、`FishingRodRenderer` 及新增 `FinaleTourController` 必须提供完整的 `dispose()` 方法，释放其创建的全部 `BufferGeometry`、`Material`、`Texture` 并从父节点移除。
5. **动态点光源预算**：庭院摆件（如石灯笼）的 `THREE.PointLight` 全局池上限为 **3 盏**（按距离相机最近的已点亮灯笼动态绑定），其余灯笼使用暖色自发光玻璃芯 + 加法混合光晕面片，禁止为每个锚点常驻创建独立点光源。

## 3. 存档迁移与备份红线

1. **存档键升级**：v1.0 使用 `windisle_drift_save_v10`，同时保持 `v02 → ... → v09 → v10` 全链路无损自动迁移。
2. **老玩家体验保护**：从 `v09` 及更早存档迁移至 `v10` 时，若玩家已有游玩天数 `> 1` 或已收集任意作物/渔获，**自动将 `onboarding.completed` 置为 `true`**，绝不强制老玩家重看新手引导。
3. **JSON 导入防御性校验**：导入外部 JSON 存档时必须做严格结构校验与版本迁移；任何解析失败或非法字段必须回滚并保持当前内存存档毫发无损，不得白屏或清空玩家进度。

## 4. 发版门禁

```bash
npm run typecheck
npm run test      # 目标 >= 70 条纯 Node 用例全绿
npm run build     # 零错误、零新增 any
```
