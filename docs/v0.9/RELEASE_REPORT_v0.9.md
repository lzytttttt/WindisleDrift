# 《风屿晴航》v0.9 发布报告（互联共生 · 烟火风屿）

> 基准版本：`v0.8.0`  
> 发布版本：`v0.9.0`  
> 存档键：`windisle_drift_save_v09`

## 1. 交付范围

| 阶段 | 内容 | 状态 |
| :--- | :--- | :---: |
| P9.1 | `FishingSystem.castCount` 跑鱼种子修复、向日葵世界朝向守卫、地形草地双采样带宽优化 | ✅ |
| P9.2 | 分鱼种 `FishFeelConfig`、0.35s 挣扎预警、60% 传说冲刺、水下四类鱼影、浮漂张力变色与脉冲徽标 | ✅ |
| P9.3 | 6 道料理、`CookingSystem` / `BuffSystem`、篝火微 Buff、星风市集海鲜特单、`CookingUI` / `CampfireActions` / HUD Buff 徽标 | ✅ |
| P9.4 | 功能性庭院摆件（石灯笼夜光、风向标预报、水母盆稀鱼、花架小费、风铃浇水）、海风野餐角主题、NPC 次日串门与每日限领礼物 | ✅ |
| P9.5 | 5 封漂流瓶跨玩法寻宝链、乱序完成、幂等发奖、隐藏鱼「霜羽游鱼」、隐藏摆件「漂流风铃」、5/5 守岛人回信 | ✅ |
| P9.6 | `SaveV9` 无损迁移、54 条纯 Node Vitest、CI 门禁、版本号与文档收口 | ✅ |

## 2. 架构与红线核对

- `src/gameplay/` 新增系统（`CookingSystem`、`BuffSystem`、`HomesteadSynergySystem`、`MarketSpecialOrderSystem`、`BottleQuestSystem`、`FishingSystem`、`FarmSystem`、`DecorSystem`）零 `three` / `window` / `document` 导入。
- `src/coordinators/UICoordinator.ts` 当前 **586 行**（≤ 650）。
- 新增面板全部拆分为独立模块：`src/ui/CookingUI.ts`、`src/coordinators/CampfireActions.ts`、`TravelJournalUI` 漂流瓶分页。
- 随机玩法均支持确定性推导或注入式 RNG：钓鱼、市集特单、NPC 串门回礼、风铃浇水。
- 零外链资源；料理、鱼影、风铃、萤火虫、石灯笼暖光全部程序化绘制。

## 3. 自动化门禁

```text
npm run typecheck  ✅ 0 errors
npm run test       ✅ 8 files / 54 tests passed
npm run build      ✅ 128 modules transformed, dist built
```

## 4. 存档迁移

- `windisle_drift_save_v08` → `windisle_drift_save_v09` 自动迁移。
- 完整保留金币、农田、背包、已钓图鉴、摆件位置、`readBottles`、画质与音画设置。
- `readBottles` 自动映射为 `bottleQuests.status.* = 'active'`，无需重新钓一遍。
- 新增 `fishing.castCount`、`cooking`、`buff`、`homestead`、`bottleQuests`、`market`、`decor.unlockedIds`。
- Node 环境无 `localStorage` 时安全降级为内存数据。

## 5. 实机走查建议

1. 用太阳雨 + 西侧石灯笼验证漂流瓶第 2 封；用黄昏车站拍照验证第 1 封。
2. 做一份熏制溪鱼 → 篝火享用 → HUD 出现「稳竿手感」→ 钓鱼安全区变宽 → 次日入睡清空。
3. 摆花架 + 野餐垫 → 次日清晨 NPC 串门 → 领取一次礼物 → 再次对话不重复发奖 → 星夜回岗。
4. 星风市集日交付海鲜特单，确认金币按「基础售价 × 特单倍率 × 花架小费」结算。
5. 完成第 3 封后前往雪山近海浮标区，确认鱼影与「霜羽游鱼」进入鱼池。
6. 完成第 4 封后确认「漂流风铃」解锁、可摆放，并在次日清晨自动浇 2 块田。
