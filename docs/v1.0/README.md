# 《风屿晴航》(Windisle Drift) v1.0 正式版 Vibe Coding 文档包

> **版本主题**：零穿模 · 顺手经营 · 完整仪式感（Gold Master 1.0）  
> **基准版本**：`v0.9.0`（commit `1662974`，54 条 Vitest，632 行 `UICoordinator.ts`）  
> **核心目标**：以正式发行标准完成 3D 建模贴地与穿模清零、农庄黄金三角动线重组、显存/光照预算治理，以及 1.0 专属的实时 3D 标题开场、3 步无字引导、存档 JSON 导入导出和日落巡礼终章。

## 文档包目录

| 文件 | 内容说明 |
| :--- | :--- |
| `AGENTS_v1.0.md` | 1.0 正式版 AI 编码铁律（含几何贴地红线、光源预算、`dispose()` 规范与架构守卫） |
| `docs/01_Terrain_Plateau_and_Grounding_Spec.md` | 农庄与小红屋平滑台地压平数学公式、坡度过渡与纯 Node 地形平坦度单测 |
| `docs/02_3D_Modeling_Bugfixes_Surgical_Spec.md` | 6 处实锤 3D 建模/穿模/悬空 Bug 的逐项几何级精确修复方案 |
| `docs/03_Homestead_Layout_and_Golden_Triangle.md` | 农庄经营设施与 8 处庭院锚点的新旧坐标对照表、黄金三角动线与程序化小径 |
| `docs/04_Memory_Lighting_and_Performance_Budget.md` | `DecorBuilder` 按需构建/几何池、石灯笼 `PointLight` 池化上限与全模块 `dispose()` |
| `docs/05_Release_1.0_Onboarding_SaveIO_and_Finale.md` | 实时 3D 首屏推进、3 步轻引导、存档 JSON 导入导出、画质自适配与日落巡礼终章 |
| `docs/06_v1.0_Architecture_SaveV10_and_Tests.md` | `v10Config.ts` 类型、`SaveV10` 无损迁移、JSON 校验器与 70+ Vitest 扩容规划 |
| `docs/07_v1.0_Vibe_Coding_Roadmap_Prompts.md` | `P10.1` → `P10.7` 七阶段可直接复制执行的 Vibe Coding 提示词 |
| `docs/08_v1.0_Release_Acceptance_and_QA.md` | 1.0 Gold Master 全量自动化与实机视角验收清单（含打 Tag 发布步骤） |

## 推荐执行节奏（7 次小步提交）

1. **P10.1 — 农庄台地压平与地形守卫**：在 `TerrainSampler.ts` 中加入农庄/小红屋平滑台地压平，写好平坦度单测。
2. **P10.2 — 6 处 3D 建模与贴地 Bug 清零**：修复水井屋顶、出货箱双盖/悬空、围栏/休憩牌、彩旗杆/风车叶片、观景亭/小红屋裙座、车站阴影与溪流石。
3. **P10.3 — 经营黄金三角与庭院锚点重组**：迁移工坊至西侧操作带、外扩 8 处摆件锚点避开围栏与田块、铺设碎石/木板小径并同步 `WEST_DECOR_ANCHOR_IDS`。
4. **P10.4 — 显存清理与光源池化**：重构 `DecorBuilder.ts` 按需构建 + 3 盏 `PointLight` 池 + 补全 3D Builder `dispose()`。
5. **P10.5 — 实时 3D 首屏、3 步轻引导与存档 JSON 备份**：上线无黑屏开场运镜、首玩 3 步轻提示、手账 JSON 导出/导入与画质自动侦测。
6. **P10.6 — 1.0 日落巡礼与明信片致谢终章**：实现 30 秒环岛样条运镜、玩家相册轮播与致谢名单。
7. **P10.7 — SaveV10 收口、70+ Vitest 与 `v1.0.0` 发版**：升级版本号至 `1.0.0`，全量门禁通过后推送 GitHub Release。

## 每次提交前的强制门禁

```bash
npm run typecheck
npm run test
npm run build
```
