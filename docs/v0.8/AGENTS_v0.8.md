# AGENTS_v0.8.md — 《风屿晴航》v0.8 工程加固与玩法扩展守则

> 本规范面向 `WindisleDrift` v0.7.0 仓库的 v0.8 迭代。AI 编程助手在执行 V8.1–V8.6 时必须严格遵守以下纪律。

---

## 1. 重构与修复严格分步（禁止混改）

1. **V8.1 修 Bug、V8.2 拆文件、V8.3 写测试，三步严格隔离**：
   - 在 V8.2 抽离 `FarmInteractionController.ts` 时，**严禁顺手修改交互逻辑或添加新功能**，保证 `UICoordinator.ts` 瘦身至 `< 650` 行且不再持有任何 `THREE.Raycaster` / `THREE.Mesh`。
2. **纯数据逻辑与 WebGL 解耦铁律**：
   - `FarmSystem.ts`、`EconomySystem.ts`、`SaveManager.ts` 以及新增的 `FishingSystem.ts` 的核心状态演算**禁止直接 `import` 浏览器 DOM 或 `WebGLRenderer`**（`THREE.Vector3` 等纯数学类型可按需使用或传纯坐标），确保全部在 Node.js 环境下被 `Vitest` 秒级无头运行！

---

## 2. 图形与性能红线（守住 60 FPS）

1. **零每帧 GC 分配**：
   - `CropRenderer.ts`、`FarmBuilder.ts`、`FishingSystem.ts` 的 `update()` 严禁每帧 `new THREE.Matrix4()`、`new THREE.Quaternion()`、`new THREE.Vector3()`。
   - 农田与作物视觉同步必须通过 `FarmSystem.revision`（整数递增脏标记）触发，无变化时不重新上传 GPU `instanceMatrix`。
2. **GLSL 导数安全**：
   - 修改 `terrainBiomeShader.ts` 时，任何处于条件分支（`if (rockW > 0.01)`）内的纹理采样，必须在分支外部预计算 `dFdx`/`dFdy` 并使用 `textureGrad()`，彻底消除斜坡边缘 1px 闪烁接缝。
3. **Draw Calls 预算**：
   - 钓鱼浮漂、鱼跃粒子与装扮摆件复用 `ColoredMeshBuilder` / `InstancedMesh`，High 档全图 Draw Calls 保持 `<= 195`，1080p 核显稳定 `60 FPS`。

---

## 3. 按键与存档兼容性

- **零新增复杂按键**：钓鱼与装扮均复用 **`F`**（上下文互动键：靠近水边木栈道/小艇静止时浮现 `[F] 抛竿垂钓`；在农庄模式内通过底部切换按钮进入「装扮布置」），不增加玩家记忆负担。
- **存档向下兼容**：`SaveDataV07` → `SaveDataV08` 必须保留全部旧版字段并自动补全 `fishing` 与 `decor` 默认值。
