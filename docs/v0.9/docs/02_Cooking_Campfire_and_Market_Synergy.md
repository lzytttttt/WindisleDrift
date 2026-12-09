# 02 — 支柱 1：渔获 × 工坊 × 篝火料理 × 星风市集大串联

## 设计目标
打破 v0.8 中「种田/工坊」与「溪流钓鱼」两条平行线的割裂感，建立清晰且治愈的跨天正反馈闭环：

> **白天种田收香草/浆果 → 黄昏溪流钓鱼 → 工坊熏烤架/篝火制作料理 → 两条出路：① 篝火旁享用获得次日微 Buff；② 留到星风市集日交付高溢价海鲜特单。**

---

## 1. 料理配方总表（写入 `src/config/v09Config.ts`）

> 食材全部复用 v0.7 现有农作物与 v0.8 现有 5 种鱼，零新增冗杂采集物；每道菜兼具「可售卖（含市集特单溢价）」与「篝火食用微 Buff」双用途。

| 配方 ID | 料理名称 | 所需食材（农作物 + 渔获） | 制作站点 | 基础售价 | 市集特单倍率 | 篝火食用微 Buff（持续至次日入睡） |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `smoked_creek_fish` | 熏制溪鱼 | 溪流银鱼 ×1 + 任意基础作物 ×1 | 篝火 / 工坊熏烤架 | 48 G | 1.6× | **稳竿手感**：钓鱼安全区宽度 `+15%` |
| `herb_grilled_carp` | 香草烤金鳞 | 金鳞鲤 ×1 + 薰衣草/迷迭香类香草 ×1 | 工坊熏烤架 | 76 G | 1.7× | **顺风航行**：帆船巡航速度 `+12%` |
| `starlight_fish_soup` | 星露鱼汤 | 星光鱼 ×1 + 暖阳番茄/根茎作物 ×1 | 篝火 / 工坊灶台 | 125 G | 1.8× | **夜钓灵感**：稀有鱼与漂流瓶权重 `+25%` |
| `dried_shell_skewer` | 风干溪贝串 | 任意普通鱼 ×2 | 篝火 / 工坊熏烤架 | 58 G | 1.5× | **轻快步履**：徒步移动与浇水交互半径 `+15%` |
| `sunny_berry_fillet` | 晴空浆果煎鱼 | 晴空鲷/中阶鱼 ×1 + 甜浆果 ×1 | 工坊灶台 | 95 G | 1.75× | **丰收祝福**：次日收获作物额外掉落种子概率 `+20%` |
| `snowpeak_hotpot` | 雪山暖锅 | 稀有鱼 ×1 + 高阶作物 ×2 | 篝火 / 工坊灶台 | 160 G | 1.9× | **全能暖意**：航行 `+10%` 且钓鱼安全区 `+12%` |

*(注：具体农作物 ID 与鱼种 ID 实现时直接对齐仓库 `src/config/farmConfig.ts` 与 `src/config/v08Config.ts` 中的真实键值，不硬造不存在的物品 ID。)*

---

## 2. 系统模块设计（纯逻辑，零 Three.js/DOM）

### `src/gameplay/CookingSystem.ts`
- **职责**：校验背包中农作物与渔获库存、扣减食材、产出料理至 `SaveV9.cooking.dishes`、记录首次解锁食谱（`unlockedRecipes`）。
- **核心方法**：
  - `canCraft(recipeId: string): boolean`
  - `craft(recipeId: string, station: 'campfire' | 'workshop'): CraftResult`
  - `getDishCount(recipeId: string): number`
  - `consumeDish(recipeId: string): boolean`（供 `BuffSystem` 或市集特单调用）
- **事件发射**：`EventBus.emit('cooking:crafted', { recipeId, station, firstTime })`

### `src/gameplay/BuffSystem.ts`
- **职责**：管理当前生效的篝火料理微 Buff（同一时间最多生效 **1 个** 主料理 Buff，后吃覆盖前吃并给出清晰提示，防止数值通胀）。
- **核心方法**：
  - `applyDishBuff(recipeId: string, currentDay: number): ActiveBuff`
  - `getActiveBuff(): ActiveBuff | null`
  - `getModifier(key: BuffModifierKey): number`（例如 `getModifier('fishingSafeZoneBonus')` 返回 `0.15`）
  - `onNewDay(newDay: number): void`（检查 `expiresOnDay <= newDay` 自动过期并清空）
- **事件发射**：`EventBus.emit('buff:changed', { activeBuff })`

---

## 3. 星风市集日海鲜特单联动

在现有市集日逻辑中扩展 **1–2 条「星风海鲜特单」**（仅在市集日刷新）：
- 每次市集日根据 `day` 与可注入 RNG，从玩家已解锁或当前渔获可制作的料理中挑出 2 道作为当日特单。
- 特单奖励：`基础售价 × 市集特单倍率`（金币）+ 若庭院摆有「野餐垫/花架」再叠加小费倍率（见文档 `04`）。
- 交付特单后触发 `EventBus.emit('market:special_order_fulfilled', { orderId, recipeId, rewardGold })`，同时可推进漂流瓶第 5 封任务进度（见文档 `05`）。

---

## 4. 世界交互与表现（极简、不喧宾夺主）

- **篝火交互**：玩家靠近海边或雪山篝火按 `E` 时，弹出轻量化「篝火料理」菜单（仅展示支持 `campfire` 站点的配方 + 背包已有熟食的「趁热享用」按钮）。
- **享用反馈**：点击享用后播放 1.5 秒温暖粒子（金色火星升腾）+ WebAudio 轻快锅铲/风铃音效，HUD 右上角出现一枚极简 Buff 图标（悬停显示效果与剩余天数）。
- **工坊熏烤架**：在现有工坊旁加一个低多边形木质熏烤架（`DecorBuilder` 或工坊场景内），靠近按 `E` 打开完整 6 道料理面板。
