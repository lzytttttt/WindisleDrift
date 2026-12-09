# 04 — 支柱 3：功能性家园装扮与 NPC 串门互动

## 设计目标
让庭院摆件从“好看的静态模型”进化为**会改变世界规则的温柔装置**，并让岛上的 NPC 真正对玩家布置的庭院产生反应，把单机经营做出“有人情味的小岛社区感”。

---

## 1. 庭院摆件功能增益总表（写入 `src/config/v09Config.ts`）

> 增益全部采用「柔和、可感知、不破坏平衡」的被动规则，同类摆件取最高值不无限叠加。

| 摆件 ID / 类别 | 视觉/世界表现 | 被动功能增益（`HomesteadSynergySystem` 计算） |
| :--- | :--- | :--- |
| `stone_lantern`（石灯笼） | 黄昏至黎明自动点亮暖黄点光源（`PointLight` 或自发光光晕） | 扩大庭院夜间视野与暖光氛围；置于庭院西侧且遇雨时满足漂流瓶第 2 封线索 |
| `mini_weather_vane`（迷你风向标） | 顶部小风帆随当前风向缓缓转动 | 靠近按 `E` 或打开手账时，**精准播报明日天气**，并在次日为雨天时提示“适合溪流钓稀有鱼” |
| `jellyfish_basin`（水母石盆） | 夜间在水盆上方生成 6–10 只缓飘萤火虫粒子 | 附近溪流垂钓点稀有鱼权重 `+15%` |
| `flower_arch`（木质花架） | 随季节/晴雨微摆花藤 | 星风市集日全订单小费倍率 `+10%` |
| `picnic_mat`（海风野餐垫） | 铺设在庭院草地，搭配茶壶/篮子 | 与「木质花架」或「石灯笼」同时摆放时，激活主题标签 **`seabreeze_picnic`（海风野餐角）**，触发 NPC 次日串门 |
| `drift_windchime`（漂流风铃，寻宝解锁） | 清风吹过发出轻脆五声音阶风铃声 | 每日清晨首次经过庭院时，随机为 2 块已种植农田自动浇水 |

---

## 2. `HomesteadSynergySystem.ts`（纯逻辑，零 Three.js/DOM）

- **职责**：读取 `DecorSystem` 当前已摆放的摆件列表，实时计算激活的功能增益与主题套装标签。
- **核心接口**：
  ```ts
  export interface HomesteadSynergyState {
    hasNightLantern: boolean;
    hasWestRainLantern: boolean; // 结合当前天气判断
    canForecastWeather: boolean;
    rareFishBonus: number;       // 0 或 0.15
    marketTipMultiplier: number; // 1.0 或 1.10
    autoWaterCount: number;      // 0 或 2
    activeThemes: string[];      // 例如 ['seabreeze_picnic']
  }
  ```
- **事件联动**：每当 `decor:placed` 或 `decor:removed` 触发时重新计算并广播 `homestead:synergy_updated`。

---

## 3. NPC 次日串门互动机制

### 触发规则
1. 每日清晨（`processNewDay`）检查 `HomesteadSynergySystem.getState().activeThemes`。
2. 若存在至少 1 个激活主题（如 `seabreeze_picnic`），且当天不是雨暴天气，则按日期轮换选出 1 位岛上 NPC（复用现有 NPC 配置，不凭空捏造陌生角色）生成一条 `NpcVisitPlan`：
   - `npcId`：造访 NPC ID
   - `targetAnchorId`：目标庭院摆件锚点
   - `themeId`：触发主题
   - `dialogueKey`：带上下文的评语（例如称赞海风野餐角的花香、聊起今天适合出海或钓鱼）
   - `giftItem`：首次对话赠送的小礼物（1 颗随机稀有种子，或 1 份工坊香料，每日限领 1 次）

### 表现与边界控制
- **寻路极简稳健**：无需引入复杂的 NavMesh 寻路——清晨入场时直接把该 NPC 的目标坐标设为庭院摆件旁的安全站立点（带轻微朝向与呼吸/坐姿动画），玩家走近按 `E` 触发专属串门对话与收礼；到傍晚 `18:00` 后 NPC 自动回到原本岗位。
- **零重复打扰**：同一天内完成收礼后，再次对话只播放温馨日常短句，不重复发奖励。
