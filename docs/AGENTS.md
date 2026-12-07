# AGENTS.md — 《风屿晴航》(Windisle Drift) AI 编程行为规范

> 本文件面向所有参与本项目的 AI 编程助手（Cursor / Claude Code / Windsurf / Gemini CLI）。在生成或修改任何代码前，请严格遵守以下约束。

---

## 1. 项目定位与最高原则

- **项目目标**：使用 `Three.js` + `TypeScript` + `Vite` 构建一个吉卜力风格的梦幻小型开放世界，采用**一片自然过渡的连续海滨大陆 + 仅一座离岸孤岛**的地理结构，融合**龙猫风林间车站、漫山花海、溪谷浅滩、白雪云顶山与星潮孤岛灯塔**，主打自由水陆漫游与治愈氛围。
- **地理铁律**：**绝不可将大陆拆成一堆零散孤岛**。除南侧海域唯一的「星潮孤岛」外，其余 4 个核心区域（晴风车站草坡、风吹花海、林雾溪谷、白雪云顶山）必须位于同一块连续陆地上，通过海拔渐变、生态权重插值、乡间小路与自然溪流无缝衔接。
- **开箱即用原则**：默认**禁止依赖外部网络图片、HDRI、音频或 `.glb` URL**。所有地形、载具、建筑、植被、云朵与音效必须通过代码程序化生成（或使用内置 Canvas 生成的程序化纹理）。

---

## 2. 技术栈与依赖白名单

- **构建工具**：Vite 5+ / TypeScript 5+（开启 `strict: true`）
- **核心渲染**：`three` + `@types/three`
- **允许的轻量工具库**：
  - `lil-gui`（实时调参面板，按 `~` 键开关）
  - `simplex-noise`（或自写确定性 2D Simplex/Value Noise，确保每次刷新世界一致）
- **禁止引入**：
  - 禁止引入重量级物理引擎（如 Ammo.js / Rapier / Cannon-es），本项目地形由解析函数 `TerrainSampler.getHeight(x, z)` 精确求值，必须使用轻量级自定义四点采样物理，确保陆地/雪坡/浅滩/海面过渡丝滑可控。
  - 禁止引入 React / Vue 等前端框架（除非用户明确要求），HUD 与拍照模式使用轻量原生 HTML/CSS Overlay 实现。

---

## 3. 代码架构与模块化铁律

1. **双重单一真相源（`TerrainSampler` + `BiomeSampler`）**：
   - 地形网格生成、载具四轮高度采样、水体岸边泡沫着色器、建筑与植被摆放，全部必须调用同一个确定性高度函数 `TerrainSampler.getHeight(x, z)`。
   - 地表着色（沙滩/草地/花海/溪谷泥沙/岩石/积雪）、植被分布（草叶/花簇/针叶树）、载具轮胎粒子（扬尘/花瓣/雪雾）和环境音效混音，全部必须调用同一个连续平滑的生态权重函数 `TerrainSampler.getBiomeWeights(x, z, y)`，严禁出现“颜色是雪地但长满热带花”的割裂穿帮。
2. **固定步长物理 + 变步长渲染**：
   - 物理更新必须在 `FIXED_DT = 1 / 60` 的累加器中执行，单帧 `dt` 必须 `Math.min(rawDt, 0.05)` 钳制。
3. **Shader 编写规范**：
   - 所有自定义 GLSL 着色器必须独立存放在 `src/shaders/` 目录下。
   - 严禁在 `requestAnimationFrame` 中每帧 `new THREE.Vector3()`、`new THREE.Color()` 或 `new THREE.Matrix4()`；临时计算对象必须预分配并复用。
4. **内存与性能红线**：
   - 重复对象（草叶、花海花簇、针叶树、礁石、雪花、花瓣、海鸥、萤火虫）**必须使用 `THREE.InstancedMesh` 或 `THREE.Points`**。
   - 场景总 Draw Calls 严格控制在 **120 以内**（理想值 `< 85`）。
   - `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))`。

---

## 4. 每次修改后的自检清单

在完成每个里程碑或功能修改后，AI 必须确认：
1. `npm run build`（或 `tsc --noEmit`）零类型错误、零编译警告。
2. 浏览器控制台无 WebGL Shader 编译错误。
3. 从林间车站出发，可以全程不落水直接开车经过花海、涉过浅溪、盘山开上雪山观景台；也可以从南岸沙滩丝滑冲入大海，航行至唯一的「星潮孤岛」。
4. 窗口 Resize 后画面比例与后处理缓冲区同步更新。

---

## 5. 文档查阅索引

- 连续大陆布局、龙猫车站/雪山/花海与唯一孤岛设计 → `docs/01_PRD_and_World_Design.md`
- 吉卜力色板、生态权重融合着色器、雪地与花海 Shader → `docs/02_Art_Direction_and_Shaders.md`
- 「海鸥号」建模结构、水陆三态物理与雪地/花海地表反馈 → `docs/03_Amphibious_Vehicle_Spec.md`
- 目录结构、接口定义与连续大陆+溪谷+单岛地形算法 → `docs/04_Technical_Architecture.md`
- Web Audio 分区动态声景与飞雪/花瓣/海鸥生态 → `docs/05_Audio_and_Atmosphere.md`
- 分阶段任务与可直接复制的提示词 → `docs/06_Vibe_Coding_Roadmap_and_Prompts.md`
- 验收标准与性能预算 → `docs/07_Acceptance_and_Performance.md`
