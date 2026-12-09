# 《风屿晴航》(Windisle Drift) — v0.8 工程加固 × 悠闲垂钓 × 家园装扮文档包

> 基于对 `https://github.com/lzytttttt/WindisleDrift`（提交 `2db3c7f`, `v0.7.0`）的深度源码审阅而定制的 **v0.8「底层加固 + 自动化测试 + 溪海垂钓与市集装扮」** 迭代文档包。

---

## 一、为什么 v0.8 要“先加固、再联动”？

v0.7 一次性跑通了完整的星露谷式农庄经济，但也留下了几处必须趁早清理的工程隐患：
1. **修掉已定位的 P0/P1 隐患**：修复 `FarmSystem.ts` 中翻土事件 `y` 坐标写错成 `centerZ`、跨天天气状态语义耦合、`EconomySystem.ts` 硬编码洒水器上限、`terrainBiomeShader.ts` 非统一分支内隐式 Mipmap 导数闪烁，以及 `CropRenderer.ts`/`FarmBuilder.ts` 的热循环 GC 与无条件同步。
2. **给 906 行的 `UICoordinator.ts` 瘦身**：把混合在里面的 3D 射线拾取与 `farmHighlight` 网格抽离为独立的 `FarmInteractionController.ts`，防止 UI 层再次演变成第二个“上帝类”。
3. **接入 Vitest 无头自动化测试**：你的 `SaveManager`、`FarmSystem`、`EconomySystem` 已经具备极好的纯数据边界，花 15 分钟建立自动化单测后，未来每次扩充都能放手重构、CI 自动兜底。
4. **两条高度契合吉卜力氛围的联动新玩法**：
   - **溪谷与海湾悠闲垂钓（联动波叔、浅海与小艇）**：在溪谷木桥、孤岛码头或直接停船在海面上甩竿！钓起 6 种特色鱼鲜与藏着岛屿往事的**漂流瓶**。
   - **农庄自由装扮 & 每 5 天一度的「晴风市集日」**：用晴风币装饰农庄周边（花架、石灯笼、彩旗、野餐垫），并在每逢第 5/10/15 天迎来全岛欢庆、订单 2 倍收益的市集日！

---

## 二、文档包目录结构与推进节奏（V8.1 → V8.6）

```text
windisle-drift-v0.8-vibe-pack/
├── README.md                                        # 本文件：v0.8 迭代总览与推进节奏
├── AGENTS_v0.8.md                                   # v0.8 工程守则（重构隔离、Vitest 规范与零 GC 要求）
└── docs/
    ├── 01_v0.7_Code_Review_Fixes_and_Refactor.md    # 精准修复 v0.7 Bug、Shader 导数隐患与拆解 UICoordinator
    ├── 02_Vitest_Headless_Testing_Suite.md          # Vitest 配置与 SaveManager / Farm / Economy 核心单测规范
    ├── 03_Cozy_Fishing_Minigame_Design.md           # 岸边/小艇垂钓交互、零挫败节奏玩法与 6 种鱼鲜/漂流瓶
    ├── 04_Homestead_Decor_and_Market_Day.md         # 农庄锚点装扮系统 + 每 5 天一次的「晴风市集日」庆典
    ├── 05_v0.8_Architecture_and_SaveV8.md           # 新增模块、EventBus 扩展与 SaveDataV08 无损迁移契约
    ├── 06_v0.8_Vibe_Coding_Roadmap_Prompts.md       # V8.1 → V8.6 六阶段可直接复制提示词库
    └── 07_v0.8_Acceptance_and_QA.md                 # 单测通过率、Draw Call 红线与全量回归清单
```

| 阶段 | 核心目标 | 建议耗时 |
| :--- | :--- | :--- |
| **V8.1** | 修复 v0.7 审阅缺陷（`FarmSystem`、`EconomySystem`、`terrainBiomeShader`、`CropRenderer` 零 GC） | 20 分钟 |
| **V8.2** | 纯重构：从 `UICoordinator.ts` 抽离 3D 拾取与高亮至 `FarmInteractionController.ts` | 15 分钟 |
| **V8.3** | 接入 `Vitest` 并落地 `SaveManager`、`FarmSystem`、`EconomySystem` 核心单测（接入 GitHub CI） | 20 分钟 |
| **V8.4** | 「溪海垂钓」系统（岸边/小艇甩竿、零焦虑上钩反馈、6 种鱼鲜与漂流瓶故事） | 25 分钟 |
| **V8.5** | 「农庄装扮」自由放置 + 每 5 天「晴风市集日」（2x 订单、彩旗氛围与市集折扣） | 25 分钟 |
| **V8.6** | `SaveDataV08` 存档迁移、手账图鉴扩充、CI 自动单测与全面验收体检 | 15 分钟 |
