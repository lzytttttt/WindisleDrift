# 《风屿晴航》(Windisle Drift) — v0.3 代码审阅报告 & v0.4 迭代文档包

> 基于对 `https://github.com/lzytttttt/WindisleDrift`（提交 `fd212b7`, `v0.3.0`）的真实源码审阅而定制的 **v0.4「匠心打磨与终极沉浸」** 升级文档包。

---

## 一、v0.3 成品高度评价与核心发现

审阅你的 v0.3 仓库后可以看到，当前工程底子非常扎实：
- **架构清晰克制**：纯 `three ^0.187.0` + `lil-gui ^0.20.0` 零外部资产架构、`TerrainSampler` 与 `WaterSampler` 保持 CPU/GPU 单一真相源、地标通过 `mergeGeometries` 积极合批、`GameLoop` 固定步长钳制规范。
- **内容完成度惊人**：从连续大陆、水陆空三栖滑翔翼、四态天气、浅海小电车、5 位 NPC 委托链到 Web Audio 生成式配乐与本地存档，已经具备独立作品的完整骨架。

但在迈向公开分享与长期维护之前，源码审阅发现了 **6 处高价值工程瓶颈**（详见 `docs/01_v0.3_Code_Review_and_Tech_Debt.md`），解决它们后再叠加 3 项高治愈度的新体验，将让作品质感直接跃升一个量级：

1. **画质硬伤修复**：`Engine.ts` 的 `EffectComposer` 未启用 WebGL2 MSAA 离屏采样，导致 `antialias: true` 被绕过、电线杆与翼尖出现锯齿；同时 `shadowMap.enabled = false` 导致滑翔降落浮空岛时缺乏空间高度参考（新增**跟随软阴影 + 高度感知接触影**）。
2. **移动端兼容性排雷**：`TerrainSampler.ts` 的 `FloatType + LinearFilter` 高度场纹理在部分手机 GPU/Safari 上存在不支持风险，需升级为 `HalfFloatType` / 自动降级检测。
3. **架构解耦与流畅启动**：`src/App.ts` 已膨胀至 `931` 行，且在构造函数内同步构建全图几何体造成低端设备首屏冻结；需拆分为三大轻量协调器、引入 `SpatialGrid` 碰撞网格、改为分帧异步启动 + 进度条，并在 `vite.config.ts` 中拆分 Three.js Chunk。
4. **v0.4 终极治愈新玩法**：
   - **程序化手绘水彩世界地图 + 一键快速传送（`Tab`）**
   - **「篝火露营与休憩模式」（`B`）**——随时在花海、雪山极光下或孤岛沙滩停驻扎营、烤火听琴、变身治愈桌面壁纸
   - **明信片胶片滤镜导出 + 风景自动巡游模式（`U`）**

---

## 二、文档包目录结构

建议新建分支 `git checkout -b feat/v0.4`，将本目录放入仓库的 `docs/v0.4/` 中：

```text
windisle-drift-v0.4-vibe-pack/
├── README.md                                      # 本文件：审阅总结、v0.4 愿景与执行顺序
├── AGENTS_v0.4.md                                 # v0.4 重构守则、WebGL2 兼容铁律与性能底线
└── docs/
    ├── 01_v0.3_Code_Review_and_Tech_Debt.md       # 基于真实源码的 6 项深度审阅问题与精准改造方案
    ├── 02_Visual_Polish_MSAA_Shadows_Shaders.md   # EffectComposer MSAA、跟随阴影/接触影与 HalfFloat 兼容方案
    ├── 03_Architecture_Refactor_and_Async_Boot.md # 拆分 931 行 App.ts、SpatialGrid、分帧异步启动与 Vite 分包
    ├── 04_v0.4_New_Features_Map_Campfire_Photo.md # 水彩手绘地图与传送、篝火露营、明信片胶片滤镜与自动巡游
    ├── 05_v0.4_Vibe_Coding_Roadmap_Prompts.md     # V4.1 → V4.6 六阶段增量路线图与可直接复制提示词
    └── 06_v0.4_Acceptance_and_Production_QA.md    # 跨端兼容（Safari/移动端）、性能验收与 1.0 预发布体检
```

---

## 三、推荐推进节奏（V4.1 → V4.6）

> **先修地基与画质，再拆架构，最后加新体验**，确保每一步都可独立运行、零回归：

| 阶段 | 核心目标 | 建议耗时 |
| :--- | :--- | :--- |
| **V4.1** | `Engine.ts` MSAA 抗锯齿修复 + `HalfFloat` 高度场兼容排雷 + `renderer.info` 统计守卫 | 15 分钟 |
| **V4.2** | 高度感知动态接触影（全档位）+ 高画质跟随太阳软阴影（大幅提升滑翔与建筑立体感） | 20 分钟 |
| **V4.3** | 拆分 931 行 `App.ts` + 静态障碍物 `SpatialGrid` + 分帧异步启动进度条 + Vite 分包 | 25 分钟 |
| **V4.4** | 程序化手绘水彩世界地图（`Tab`）+ 解锁地标一键快速传送 + 实时电车/玩家图标 | 20 分钟 |
| **V4.5** | 「篝火露营休憩模式」（`B`）+ 篝火音频/小动物围聚 + 「风景自动巡游模式」（`U`） | 20 分钟 |
| **V4.6** | 拍照模式 4 款吉卜力胶片滤镜 + 一键带邮戳明信片导出 + 跨端生产体检 | 15 分钟 |
