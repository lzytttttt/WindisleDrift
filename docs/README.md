# 《风屿晴航》(Windisle Drift) — Vibe Coding 文档包 (v2.0)

> 一款基于 **Three.js + TypeScript + Vite** 的吉卜力风格梦幻小型开放世界探索作品。驾驶圆润复古的「海鸥号」两栖漫游车，在**一片自然过渡的连绵海滨大陆（林间龙猫风车站、漫山花海、溪谷遗迹、白雪云顶山）**与**一座离岸孤岛（星潮孤岛）**之间自由水陆漫游。

---

## 一、文档包目录结构

将本目录直接放入你的新项目根目录（或作为 AI 编程工具的工作区上下文），即可开始分阶段 Vibe Coding：

```text
windisle-drift-vibe-pack/
├── README.md                                 # 本文件：使用指南与快速上手流程
├── AGENTS.md                                 # AI 编程总规则（可直接复用为 CLAUDE.md / .cursorrules）
└── docs/
    ├── 01_PRD_and_World_Design.md            # 产品愿景、连续大陆生态过渡、龙猫车站/雪山/花海与唯一孤岛
    ├── 02_Art_Direction_and_Shaders.md       # 吉卜力美术转译、生态权重融合着色器、雪地/花海/草浪/海面 GLSL
    ├── 03_Amphibious_Vehicle_Spec.md         # 「海鸥号」两栖载具建模层级、水陆三态物理与雪地/花海地表反馈
    ├── 04_Technical_Architecture.md          # 目录架构、BiomeWeights 数据契约、连续大陆+溪谷+单岛地形算法
    ├── 05_Audio_and_Atmosphere.md            # 零外部素材的 Web Audio 分区动态声景与飞雪/花瓣/萤火虫生态
    ├── 06_Vibe_Coding_Roadmap_and_Prompts.md # M0→M7 八阶段开发路线图 + 可直接复制的 AI 提示词
    └── 07_Acceptance_and_Performance.md      # 验收清单、性能预算（Draw Call / FPS）与边界防护
```

---

## 二、如何使用本套文档进行 Vibe Coding

### 1. 准备工作区
1. 新建空文件夹 `windisle-drift/`，将本压缩包内的 `AGENTS.md` 与 `docs/` 解压到项目根目录。
2. 如果你使用 **Cursor**，可将 `AGENTS.md` 复制一份为 `.cursorrules`（或在 Cursor Rules 中引用）。
3. 如果你使用 **Claude Code / Gemini CLI / Windsurf**，直接将 `AGENTS.md` 保留在根目录（或复制为 `CLAUDE.md`），AI 会自动读取架构约束。

### 2. 推荐开发节奏（严格按里程碑推进）
不要一次性让 AI“把整个游戏写完”，那样极易导致 Shader 报错、物理穿模和画面失控。请打开 `docs/06_Vibe_Coding_Roadmap_and_Prompts.md`，按 **M0 → M7** 逐个里程碑推进：

| 阶段 | 核心目标 | 建议耗时 |
| :--- | :--- | :--- |
| **M0** | Vite + Three.js 工程脚手架、基础渲染管线与调试面板 | 5 分钟 |
| **M1** | 连续大陆（雪山→草坡→花海→溪谷）+ 唯一星潮孤岛地形、海面与天空 | 15 分钟 |
| **M2** | 「海鸥号」程序化模型 + 陆地/雪坡弹簧悬挂驾驶手感与跟随相机 | 20 分钟 |
| **M3** | 水陆无缝切换、四点浮力物理、螺旋桨变形与跨海尾迹浪花 | 20 分钟 |
| **M4** | 吉卜力着色器（三段卡通光照、交互草浪、1.2万簇彩色花海、蓬松云朵） | 25 分钟 |
| **M5** | 经典场景地标（龙猫风林间车站与古樟树、雪山针叶林与观雪亭、花海风车、孤岛灯塔） | 25 分钟 |
| **M6** | 12 座风铃信标探索系统、Web Audio 分区声景与四时段昼夜切换 | 20 分钟 |
| **M7** | 极简 UI、拍照模式、性能调优与最终打磨 | 15 分钟 |

### 3. 核心设计哲学：零外部依赖，开箱即跑
本方案采用 **100% 程序化几何体 + 自定义 GLSL Shader + Web Audio 合成音频** 的路线：
- 不会因为外部 `.glb` 模型链接失效、贴图跨域（CORS）或版权问题卡住 Vibe Coding 流程。
- 所有视觉与物理参数集中在 `src/config/` 与 `lil-gui` 调试面板中，边运行边实时调色、调草风、调雪线与浮力。
- 架构上预留了 `AssetLoader` 替换插槽，后期如需导入 Blender 自制 `.glb` 载具或精细建筑，可无缝替换。
