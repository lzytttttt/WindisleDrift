# AGENTS_v0.6.md — 《风屿晴航》v0.6 美术资源接入与着色器守则

> 本规范面向 v0.6 将 `public/assets/` 中的吉卜力手绘贴图与立绘接入 `WindisleDrift` 现有 v0.5 代码库。AI 助手在编写代码前须严格遵守以下准则。

---

## 1. 静态资源路径与 GitHub Pages 兼容铁律

1. **严禁使用绝对根路径 `/assets/...`**：
   - 本项目 `vite.config.ts` 使用 `base: './'` 并部署于 GitHub Pages 子路径 `/WindisleDrift/`。
   - 所有贴图与图片引用必须使用相对路径 **`./assets/...`**（或 `import.meta.env.BASE_URL + 'assets/...'`），确保本地 `vite` 与线上 GitHub Pages 100% 正常加载。
2. **零阻塞与优雅降级（Graceful Fallback）**：
   - `TextureLibrary.ts` 必须在分帧异步启动流程中加载贴图，并自带 `try/catch` 兜底：若某张贴图加载失败，自动回退到 1×1 白色默认纹理，绝不导致页面白屏或 Shader 报错。

---

## 2. Three.js 贴图色彩空间与性能红线

1. **正确的 `colorSpace` 配置**：
   - 所有彩色反照率贴图（`painted_grass_meadow.webp`、`painted_cliff_rock.webp`、`painted_wood_planks.webp`）加载后必须设置 `tex.colorSpace = THREE.SRGBColorSpace`。
   - 平铺贴图必须设置 `tex.wrapS = tex.wrapT = THREE.RepeatWrapping`、`tex.generateMipmaps = true`，并在 High/Medium 档设置 `tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())` 以消除远景斜视角糊边。
2. **严守“水彩克制感”，禁止把吉卜力做成脏旧写实**：
   - 地形与木质材质接入贴图时，**不要 100% 直接替换原本调好的明快吉卜力色板**，而是将贴图作为**笔触细节调制层（`22% ~ 38%` 融合权重）**叠加到原有生态色上，确保四时段昼夜（晨曦/晴昼/金昏/星夜）与冷蓝阴影依然通透干净！
3. **显存与 Draw Call 预算**：
   - 所有贴图均已压缩为轻量 WebP（总包体 `< 1.5MB`），`TextureLibrary` 单例全局共享纹理引用，严禁对不同物件重复 `TextureLoader.load()` 同一张图片。
   - 全场景 Draw Calls 与帧率红线与 v0.5 保持一致（High 档 `<= 175`, `>= 60 FPS`）。
