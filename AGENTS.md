# Windisle Drift v0.9 — AI Coding Agent 铁律 (`AGENTS_v0.9.md`)

本文件约束 v0.9 迭代期间的所有代码生成与重构，任何阶段不得违反以下红线。

## 1. 架构红线（延续并强化 v0.8 优良实践）

1. **逻辑层零渲染/DOM 依赖**：`src/gameplay/` 下所有新旧系统（`FarmSystem`、`FishingSystem`、`DecorSystem`、`CookingSystem`、`BuffSystem`、`BottleQuestSystem`、`HomesteadSynergySystem`）**严禁** `import` `three`、`window`、`document` 或任何 UI/World 模块。一切通信只通过 `EventBus`、`SaveManager`、`EconomySystem` 和 `src/config/v09Config.ts` 纯数据配置完成。
2. **防止 `UICoordinator.ts` 反弹膨胀**：`src/coordinators/UICoordinator.ts` 行数必须控制在 **650 行以内**。任何新增交互面板（料理灶台、篝火进食、漂流瓶谜题进度、风向标预报）必须拆分为独立的 UI/Coordinator 模块（如 `src/ui/CookingUI.ts`、`src/coordinators/CampfireActions.ts`）。
3. **零外部不可控资源**：严禁引用任何外链图片、字体、音频或 CDN URL。视觉与音频继续坚持 100% 程序化（Three.js / GLSL / WebAudio）或仓库本地 `public/assets/` 静态资源。
4. **确定性与可测试性**：所有涉及随机数的玩法（钓鱼抽鱼、市集特单生成、NPC 串门台词/回礼）必须支持可选的注入式 RNG（`rng: () => number = Math.random`）或纯函数种子推导，保证 `vitest` 在纯 `node` 环境下 100% 确定性通过。

## 2. Shader 与渲染红线

1. **禁止非一致控制流内的隐式偏导**：在片元着色器中，只要在 `if (...)` 分支内采样贴图，必须先在分支外用 `dFdx` / `dFdy` 计算偏导，再在分支内调用 `textureGrad`。
2. **禁止每帧 CPU→GPU 批量上传静止实例矩阵**：像 `CropRenderer.ts`、`DecorBuilder.ts` 这类大批量实例，动画优先放在顶点着色器中以 `uTime` 驱动，仅在状态真正变化时标记 `instanceMatrix.needsUpdate = true`。
3. **向日葵/朝向类实例化几何体**：严禁在局部空间先旋转朝向再乘带随机 Y 旋转的 `instanceMatrix`；必须在世界空间旋转，或保证朝向类作物的实例矩阵无 Y 轴旋转。
4. **法线变换**：如对实例化植物引入非等比缩放（例如浇水 Q 弹挤压），必须使用逆转置或等比缩放，避免光照法线畸变。

## 3. 存档与迁移红线

1. **新存档键**：v0.9 升级为 `windisle_drift_save_v09`。
2. **无损向后兼容**：`SaveManager.ts` 必须支持从 `v08`（以及既有迁移链 `v02`–`v07`）自动无损升级到 `v09`，不得丢失玩家已有金币、农田进度、已钓图鉴、已摆放庭院摆件与已读漂流瓶记录（`readBottles`）。
3. **无头环境安全**：`SaveManager.ts` 及所有新系统在 `typeof window === 'undefined'` 的 Node 环境下必须可安全初始化和运行。

## 4. 交付与门禁红线

每个 Vibe Coding 阶段结束前，必须本地跑通以下三条命令且零报错、零新增 `any`：

```bash
npm run typecheck
npm run test
npm run build
```
