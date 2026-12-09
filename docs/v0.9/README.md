# 《风屿晴航》(Windisle Drift) v0.9 Vibe Coding 文档包

> **版本主题**：互联共生 · 烟火风屿（Deepen & Interconnect）  
> **基准版本**：`v0.8.0`（commit `093d5a2`）  
> **核心目标**：在不盲目横向堆砌孤立面板的前提下，先清零 v0.8 遗留的 4 项代码与 Shader 隐患，再把「探索航行、拍照手账、种田工坊、溪流钓鱼、庭院装扮、星风市集日、漂流瓶」彻底打通成互相喂养的正反馈网。

## 文档包目录

| 文件 | 内容说明 |
| :--- | :--- |
| `AGENTS_v0.9.md` | 放入仓库根目录（或追加至现有 `AGENTS.md`）的 AI 编码铁律与架构约束 |
| `docs/01_v0.8_Bugfixes_and_Shader_Polish.md` | v0.8 审阅发现的 4 项 Bug 与图形性能修复详案（含精确修改点与回归测试） |
| `docs/02_Cooking_Campfire_and_Market_Synergy.md` | 支柱 1：渔获 × 工坊 × 篝火料理 × 星风市集特单大串联设计 |
| `docs/03_Fishing_Feel_and_Underwater_Feedback.md` | 支柱 2：分鱼种张力曲线、挣扎脉冲、水下鱼影与浮漂反馈升级 |
| `docs/04_Functional_Homestead_Decor_and_NPC_Visits.md` | 支柱 3：庭院装扮功能化增益（天气播报/夜光/稀鱼率）与 NPC 串门互动 |
| `docs/05_Drift_Bottle_Treasure_Chain.md` | 支柱 4：5 封漂流瓶跨玩法轻叙事寻宝链与隐藏奖励 |
| `docs/06_v0.9_Architecture_and_SaveV9.md` | 新增模块架构、`v09Config.ts` 类型定义、EventBus 协议与 `SaveV9` 无损迁移规范 |
| `docs/07_v0.9_Vibe_Coding_Roadmap_Prompts.md` | 6 阶段可直接复制给 Claude Code / Cursor / Codex 执行的 Vibe Coding 提示词 |
| `docs/08_v0.9_Acceptance_and_QA.md` | 自动化 CI 门禁、存档兼容、视觉与手感验收清单 |

## 推荐执行顺序（6 个小步提交）

1. **P9.1 — 隐患清零与 Shader 优化**：修掉 `FishingSystem.ts` 脱钩种子死循环、`CropRenderer.ts` 向日葵朝向与法线假设、`terrainBiomeShader.ts` 无条件双采样，跑通现有 21 条 Vitest。
2. **P9.2 — 钓鱼手感分层与水下反馈**：上线分鱼种张力/挣扎脉冲、鱼影轮廓与张力变色浮漂。
3. **P9.3 — 料理、篝火微 Buff 与市集海鲜特单**：打通「农作物 + 渔获 → 料理 → 篝火 Buff / 星风市集高价特单」。
4. **P9.4 — 功能性家园装扮与 NPC 串门**：让石灯笼、风向标、水母石盆、野餐角拥有世界规则增益与次日 NPC 造访。
5. **P9.5 — 漂流瓶 5 封轻叙事寻宝链**：串起拍照、装扮、航行、钓鱼与篝火，解锁隐藏摆件与手账邮票。
6. **P9.6 — SaveV9 迁移、Vitest 扩容与 CI 回归**：补齐 40+ 纯 Node 单元测试，确保 `npm run typecheck && npm run test && npm run build` 全绿上线。

## 每次提交前的强制门禁

```bash
npm run typecheck
npm run test
npm run build
```
