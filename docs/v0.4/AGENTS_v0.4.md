# AGENTS_v0.4.md — 《风屿晴航》v0.4 架构打磨与增量规范

> 面向 `WindisleDrift` v0.3.0 仓库的深度优化与 v0.4 功能迭代。所有 AI 助手在执行 V4.1–V4.6 前请严格遵守以下规则。

---

## 1. 重构安全铁律（针对 `App.ts` 拆分）

1. **纯搬迁不改行为**：执行 V4.3 拆分 `src/App.ts`（931 行）时，严禁同时夹带新功能开发。必须先完成纯结构拆分、通过 `npm run build` 并人工跑通全部 v0.3 功能，再进入 V4.4 新特性开发。
2. **保留全局调试钩子**：继续保留 `window.__windisle` 与 `window.__bootMs` 挂载点，方便浏览器控制台实时诊断启动耗时与场景状态。
3. **单一真相源不动摇**：新增的「手绘水彩地图」必须直接从 `TerrainSampler.getHeight(x, z)` 和 `getBiomeWeights()` 离线绘制到 Canvas，严禁手写假地图图片导致地标错位。

---

## 2. WebGL2 兼容性与渲染质量守则

1. **离屏后处理 MSAA**：使用 `EffectComposer` 时，必须在 WebGL2 下为其显式传入带 `samples` 的 `WebGLRenderTarget`（High/Medium 档 `samples: 4`，Low 档 `samples: 0`），并在 Resize 时同步调整 RenderTarget 尺寸。
2. **浮点纹理降级保护**：创建 `DataTexture` 时，检测 `renderer.capabilities.isWebGL2` 与 `OES_texture_float_linear` 支持情况；优先采用 `THREE.HalfFloatType`（或自动回退至 `NearestFilter` / 16-bit 编码），杜绝移动端水面黑屏。
3. **Draw Call 与阴影开销预算**：
   - High 档开启紧跟载具的局部跟随阴影（`±75m`，仅投射核心建筑、载具与 NPC，**严禁让 25,000 株草地与 12,000 簇花海开启 `castShadow`**！）。
   - 全场景 Draw Calls 仍须控制在 **`<= 175`**（Low 档 `< 110`）。

---

## 3. 新增快捷键映射（零冲突校验）

在完全保留 v0.1–v0.3 所有快捷键的基础上，v0.4 仅新增 3 个直观快捷键：
- **`Tab`**：打开/关闭「手绘水彩世界地图」（点击已解锁地标一键快速传送）。
- **`B`**：在平坦陆地/雪地停驻时，展开/收起「篝火露营休憩模式」。
- **`U`**：开启/关闭「风景自动巡游模式」（自动沿主路与海湾柔和巡航观光）。
- 既有按键保持不变：`WASD`、`Shift`、`Space`、`E`、`F`、`G`、`T`、`Y`、`N`、`C`、`P`、`H`、`M`、`R`、`~`。
