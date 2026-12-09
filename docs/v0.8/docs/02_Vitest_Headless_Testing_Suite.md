# 02 — Vitest 无头自动化单元测试体系 (V8.3)

> **工程价值**：随着游戏来到 v0.8（7 代存档迁移 + 农田成长 + 经济商店 + 钓鱼图鉴），纯靠人工打开浏览器点击回归已经太慢且容易漏测。引入 `Vitest` 后，每次改代码只需 `0.5 秒` 即可验证全部核心规则。

---

## 1. 工具链配置

- 安装开发依赖：`npm i -D vitest`（零运行时包体影响！）。
- `package.json` 新增脚本：
  - `"test": "vitest run"`
  - `"test:watch": "vitest"`
- 新建 `vitest.config.ts`（使用 `environment: 'node'`，配合轻量 `localStorage` 内存 Mock，无需启动慢速 JSDOM/浏览器）。
- 在 `.github/workflows/deploy.yml` 的 `build` Job 中，`npm run typecheck` 之后、`npm run build` 之前加入 `npm run test`，让 CI 自动把关每一次提交！

---

## 2. 核心测试用例清单（`tests/` 目录）

### 2.1 `tests/saveManager.test.ts`（存档迁移与防坏档守卫）
1. **全新开局默认值**：无任何 `localStorage` 数据时，生成 `version: 8`、默认 `150` 晴风币、`16` 块已解锁农田与 `4` 颗萝卜种子。
2. **v0.2 → v0.8 无损迁移**：注入仅含 v0.2/v0.6 字段的旧版 JSON，验证既有的信标、星屑、涂装、明信片、已结识 NPC 100% 保留，且新字段自动补全。
3. **畸形 JSON 与脏字段防御**：注入损坏 JSON 字符串、非法 `weather` 枚举、负数金币或越界 `plots` 数组，验证系统安全兜底不抛异常。

### 2.2 `tests/farmSystem.test.ts`（农田状态机与跨天规则）
1. **核心操作流**：验证 `till → plant → water → processNewDay → harvest` 全流程；验证未浇水时跨天**不会**推进 `growthDays`。
2. **特色作物规则**：
   - `dewberry`（星露草莓）收获后不清空地块，而是回到 `growthDays = 0, mature = false` 等待下轮结果；
   - `frost_mint`（霜雪薄荷）在昨日为 `SUNSHOWER` 或 `MISTY` 天气时成长 `+2` 天。
3. **自动浇水联动**：昨日出现 `SUNSHOWER`、或放置洒水器、或解锁引水竹渠时，新一天对应田块自动变为 `watered = true`。
4. **事件坐标校验**：监听 `farm:till`，断言发射的 `y` 坐标为合法地面高度（回归保护 V8.1 修复的 `centerZ` 笔误！）。

### 2.3 `tests/economySystem.test.ts`（经济账本、限购与订单）
1. **购买与余额校验**：余额不足时拒绝购买并保持金币不变；小葵 3 星好感后触发 `8 折` 种子优惠。
2. **商店限购**：连续购买洒水器超过 `v07FarmConfig` 定义的 `limit` 时被正确拦截。
3. **出货箱与手工坊**：投入出货箱与手工坊队列后调用 `processNewDay()`，断言晴风币精确增加且加工品按 `2.2x` 产出。
4. **NPC 订单与 3 星回礼**：提交匹配农产后获得 `1.5x` 报酬、`npcHearts + 1` 并触发 3 星专属解锁。
