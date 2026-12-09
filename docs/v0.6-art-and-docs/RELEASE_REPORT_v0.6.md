# v0.6 Release Report — 吉卜力手绘美术升级

> 实现日期：2026-12-09 · 版本：`0.6.0` · 对应制作人文档：`docs/v0.6-art-and-docs/`

## 一、完成范围

### V6.1 手绘贴图管线与地形融合
- 新增 `src/utils/TextureLibrary.ts`：单例并行加载 4 张 1024² WebP，统一 `SRGBColorSpace`、`RepeatWrapping`、Mipmap 与 `anisotropy = min(4, max)`；单张失败或 3 秒超时自动回退到按贴图均值调色的 1×1 `DataTexture`。
- `App.ts` 在分帧启动 9% 进度处预加载贴图并注入 `WorldCoordinator`，不阻塞首屏标题与生产构建。
- `terrainBiomeShader.ts` 新增 `uGrassTex` / `uCliffTex` / `uPaperTex`：
  - 草地 / 花海：双尺度（0.065 + 0.023）不同偏移采样，30% 笔触调制，`clamp(0.78, 1.24)` 保留四时段色板。
  - 陡坡岩壁：世界法线四阶 Triplanar 采样 `painted_cliff_rock`，55% 融合，消除纵向拉伸。
  - 沙滩 / 雪地：8% 冷压纸纹亮度调制，远看纯净、近看有纸纤维。

### V6.2 木质 / 石质地标与全屏纸纹
- `LandmarksBuilder`：`wood` / `woodDark` / `plank` 接入 `paintedWood`，`stone` / `stoneDark` 接入 `paintedCliff`，使用暖白至浅驼色 tint 防止叠暗；古樟与松树改用独立 `bark` 材质，保留树木原本的手绘树干。
- `SceneDetailsBuilder`：新增木纹 / 石纹独立合批（`SceneDetailsPaintedWood` / `SceneDetailsPaintedStone`），覆盖栅栏、电线杆、浅海铁轨枕木、雪屋、水车与石灯笼；仅增加约 2 个 Draw Calls。
- `index.html` / `styles.css`：新增 `.watercolor-paper-overlay` 全屏冷压纸纹，`mix-blend-mode: multiply`、`pointer-events: none`、z-index 5，默认 9%。
- `SaveManager` v6：新增 `paperGrain`（0–0.18）与 `metNpcs`，v0.2~v0.5 存档无损迁移。
- `TravelJournalUI`「设置 → 手绘水彩纸纹」：开关 + 0%~18% 实时滑块，即时写档；`PostcardExporter` 使用同一张纸纹图绘制正片叠底，导出实体印刷质感明信片。

### V6.3 绘本立绘、居民图鉴与海图头像
- `DialogueUI`：暖米纸对话框左侧嵌入 108×108（移动端 76×76）圆角水彩相框，立绘向上探出 16px；按 `npcId` 读取 `./assets/portraits/{id}.webp`，加载失败自动收起相框。
- `emote: happy | wave | surprise` 触发 0.35s `portraitBounce` 弹性微跳；所有 5 位 NPC 立绘均实测 512×512 正常加载。
- `TravelJournalUI` 新增「岛屿居民 · 晴风人物志」：未结识灰阶剪影 + 所在区域提示，交谈后永久点亮并显示角色简介与委托进度；`npc:met` 事件实时刷新。
- `WorldMapUI`：悬停居民标记弹出 62px 圆形水彩头像预览，未结识时显示灰阶剪影与 `???`。

### V6.4 门面与发布
- `index.html`：加载页以 1920×1080 全景原画柔和模糊背景 + 暖米纸渐层呈现，标题 / 进度条 / 版本文字保持可读；淡出后无缝衔接实时 3D 巡航标题。
- `<head>` 补齐 Open Graph / Twitter `summary_large_image`、1200×630 `og-image.jpg` 与站点 URL。
- 根 `README.md` 顶部换用主视觉原画，新增 v0.6 四大特性、目录与存档键说明。
- `package.json` / `package-lock.json` 升级 `0.6.0`；手账与加载页版本号同步 v0.6。

### 健壮性加固
- 存档读取改为逐键安全解析：任意一份 v0.2~v0.6 JSON 损坏都只跳过该键，不再阻断后续迁移；合法 v0.6 存档读取后会立即回写规范化结果，自动修复越界纸纹、重复 / 未知居民、非法数组。
- `metNpcs` 按 `NPC_RESIDENTS` 白名单过滤；`paperGrain` 始终限制在 0–0.18 且拒绝 NaN。
- 贴图管线增加单张 3 秒超时、加载器异常捕获、管线级兜底与失败重试保护；即使整个贴图阶段失败，`App` 仍会带着中性纹理继续启动。
- 立绘加载增加请求令牌，快速切换 NPC 时旧图片的 onload / onerror 不会覆盖新角色状态；立绘 / 居民卡片 / 海图头像 404 时均收起为占位构图，不出现破图。
- 明信片纸纹叠层对 `CanvasPattern.setTransform` / `DOMMatrix` 做能力检测，并在导出链路外层捕获异常，失败时只提示重试，不影响拍照与游戏循环。
- 关闭手绘海图时同步清理居民头像预览，避免悬浮层残留。

## 二、验证结果

| 项目 | 结果 |
| :--- | :--- |
| `npm run typecheck` | 通过，0 错误 |
| `npm run build` | 通过，Vite 生产构建约 0.94s，无资源解析警告 |
| 生产预览 `vite preview` | 通过，11 份资产全部 200，无 console error |
| GitHub Pages 子路径模拟 `/WindisleDrift/` | 通过，贴图 / 立绘 / 主视觉全部按 `./assets/...` 正确加载 |
| 浏览器启动 | `window.__bootMs ≈ 841ms`，无 console error |
| High 档 Draw Calls | 实测 147–148，低于 v0.6 红线 180 |
| 静态资源体积 | `public/assets/` 11 份合计 2,053,197 bytes ≈ 1.958 MB，低于 2.0 MB |
| v0.5 → v0.6 存档迁移 | 通过：风铃 / 星屑 / 委托 / 涂装 / 画质 / 音量 / 地标 / 引导记录完整保留，纸纹默认 9% |
| 损坏存档修复 | 通过：v0.6 键写入 `null` 时仍能继续迁移 v0.5；非法纸纹 2.0 自动修复为 0.18，未知居民 / 重复 ID / 非法数组全部清理并回写 |
| 立绘 404 降级 | 通过：临时移除 `okusu.webp` 后对话框自动收起相框、恢复 30px 正文内边距，无破图 |
| 单张贴图 404 降级 | 通过：暂时移除 `painted_grass_meadow.webp` 后仍可启动，仅输出 warning，无白屏与 Shader 报错 |
| 全屏纸纹滑块 | 0% 完全关闭、18% 上限、9% 默认均实时生效并写入存档 |
| 5 位 NPC 立绘 | 大樟伯 / 小葵 / 波叔 / 白羽 / 灯叔立绘全部正常加载，情绪微跳触发 |
| 居民图鉴 | 未结识灰阶剪影；与 NPC 交谈后 `metNpcs` 写入、卡片点亮、计数变为 `1 / 5` |
| 海图头像预览 | 悬停居民标记正确显示圆形立绘、姓名与身份 |
| 明信片导出 | 1800×2000 PNG 正常导出，整张卡片带淡雅纸纹与朱红邮戳 |

## 三、已知边界
- 木质 / 石质贴图使用模型自身 UV，按面平铺一次；超长构件依靠纹理自身笔触隐藏重复，不做世界坐标三平面映射。
- NPC 立绘走 DOM `<img>`，不占 WebGL 显存；首次打开对话框会有一次浏览器缓存加载。
- 全屏纸纹为 CSS `mix-blend-mode` 叠层，极低端 GPU 上的混合开销可忽略，但若浏览器不支持混合模式会退化为轻微半透明叠层。
- 纸纹图同时被 CSS 叠层、地形着色器与明信片导出复用，三者共享同一份浏览器缓存。
