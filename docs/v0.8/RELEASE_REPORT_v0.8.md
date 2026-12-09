# Windisle Drift v0.8 Release Report

> 版本：`0.8.0` · 主题：底层加固、Vitest 防护网、溪海垂钓、庭院装扮与晴风市集日

## 1. 交付结果

| 里程碑 | 状态 | 关键产物 |
| :--- | :--- | :--- |
| V8.1 审阅缺陷根治 | ✅ | `FarmSystem` / `EconomySystem` / `terrainBiomeShader` / `CropRenderer` / `FarmBuilder` |
| V8.2 UI 3D 职责拆解 | ✅ | `src/world/FarmInteractionController.ts`；`UICoordinator.ts` 906 → 605 行，零 `Raycaster` / `Mesh` |
| V8.3 Vitest 无头测试 | ✅ | `vitest.config.ts` + 4 个测试文件，共 21 个用例；CI 已接入 |
| V8.4 溪海垂钓 | ✅ | `FishingSystem` / `FishingRodRenderer` / `FishingUI` / `v08Config` |
| V8.5 庭院装扮 + 市集日 | ✅ | `DecorSystem` / `DecorBuilder` / 8 锚点 / 6 摆件 / 2× 订单 / 85 折 |
| V8.6 存档迁移与手账 | ✅ | `SaveDataV08` / 手账渔获图鉴 / 漂流瓶信集 / 摆件一览 / package 0.8.0 |

## 2. 自动化体检

```text
npm run test       → 4 files / 21 tests passed (≈0.2 s)
npm run typecheck  → passed
npm run build      → passed
```

测试覆盖：

- 全新 v0.8 默认值（150 晴风币 / 16 田 / 4 萝卜种子 / 空钓鱼与装扮存档）
- v0.2 → v0.8 与 v0.7 → v0.8 无损迁移
- 损坏 JSON、非法天气、负数金币、越界田块与脏钓鱼/装扮字段兜底
- 翻土 → 播种 → 浇水 → 跨天 → 收获全流程；未浇水不成长
- 星露草莓复采、霜雪薄荷太阳雨 +2、太阳雨/洒水器/竹渠自动浇水
- `farm:till` 的 `y = 0` 回归断言、所有成熟作物 `grow` 事件
- 商店余额、挚友 8 折、市集 85 折、洒水器配置限购
- 出货箱/手工坊跨天结算、NPC 订单 1.5×、3 星回礼、市集 2× 订单
- 月光水母解锁水母石盆购买

## 3. 性能与画质

- 浏览器实测（High 档，市集日 + 1 件摆件 + 农庄同屏）：Draw Calls **168 / 195**。
- `CropRenderer` / `FarmBuilder` 稳态 0 临时矩阵分配；作物呼吸与向日葵追光改为顶点着色器。
- `terrainBiomeShader` 已使用 `textureGrad` 消除斜坡边缘接缝。
- 溪海垂钓与装扮仅增加少量 Draw Calls，仍在 1080p 核显 60 FPS 预算内。

## 4. 人工体验回归

- [x] 溪谷石拱、南岸浅海铁轨、孤岛码头与停船海面均可抛竿；NPC 优先交谈。
- [x] 浮漂入水、咬钩 `!`、宽松收线条与成功渔获卡片正常。
- [x] 5 种鱼鲜按水域/天气/时段权重产出，太阳雨提升翡翠河虾，月光水母仅金昏/星夜。
- [x] 漂流瓶可解锁 5 封信件并在旅行手账阅读。
- [x] 渔获可投入出货箱、交付 NPC 海产订单。
- [x] 「🌱 耕作 / 🏡 装扮」切换、8 锚点高亮、放置/收回与刷新保留。
- [x] 第 5/10/15 天市集日：彩旗帐篷、2× 订单、种子/摆件 85 折、轻快配乐。
- [x] v0.1–v0.7 探索、滑翔、天气、浅海电车、NPC 对话、地图、篝火、种田、明信片无退化。

## 5. 运行说明

```bash
npm install
npm run dev
npm run test
npm run typecheck
npm run build
```

存档键：`windisle_drift_save_v08`。旧版 `windisle_drift_save_v02 … v07` 会在首次启动时自动迁移并补全 `fishing` / `decor` 默认值。
