# Windisle Drift v1.4「风土灵芽 · 庄园物语」交付报告

> **基准版本**：v1.3.0（121 条 Vitest / 16 个测试文件）  
> **交付版本**：v1.4.0（159 条 Vitest / 19 个测试文件）  
> **交付日期**：2026-12-20  
> **存档 schema**：v11（`windisle_drift_save_v11`）  
> **核心范围**：风土 / 轮作 / 品级、小穗养成、庄园等级 / 五章物语 / 徽章、庄园手札、3D 小穗、存档 v11 无损迁移

---

## 1. 交付概览

v1.4 按 [`doc/`](./README.md) 中冻结的产品文档包完成实施：种田从「翻土 → 播种 → 浇水 → 收获」升级为带**土地记忆**的风土循环；新增会成长、会回应、会帮忙的灵芽伙伴**小穗**；以**庄园 Lv.1–10、五章物语、十一枚徽章**建立清晰的成就阶梯；所有内容通过独立**庄园手札**、HUD、3D 场景与每日清晨账本向玩家表达。既有海陆空漫游、九位居民、晴风小镇、垂钓、料理、庭院、市集与旧存档全部保留。

### 交付规模

| 类别 | 内容 |
| :--- | :--- |
| 新增纯逻辑 | `v14Config.ts`、`CompanionSystem.ts`、`HomesteadProgressSystem.ts` |
| 新增协调 / UI | `HomesteadActions.ts`、`HomesteadJournalUI.ts`、`styles-homestead.css`、`styles-homestead-hud.css` |
| 新增世界渲染 | `SpiritCompanionRenderer.ts`（程序化 3D 小穗） |
| 新增本地资源 | `public/assets/spirit/{sprout,leaf,bud,bloom}.svg`（共约 37 KB，纯矢量、无外链） |
| 修改核心 | `FarmSystem`、`EconomySystem`、`SaveManager`、`SavePortability`、`EventBus`、`GameplayCoordinator`、`UICoordinator`、`FarmModeController`、`FarmHudUI`、`HudOverlay`、`DailySummaryUI`、`TitleOverlay`、`TravelJournalUI`、`SoundscapeEngine`、`DebugApi`、`App`、`main.ts` |
| 构建辅助 | `scripts/build.mjs`（Windows esbuild 临时目录清理兼容包装；见 §8） |
| 测试 | 19 个文件 / 159 条用例（新增 3 个领域测试文件，扩充存档、可携带性、布局与架构测试） |
| 文档 | `doc/` 下 10 份中文文档（含本报告）与 9 张交付截图 |

### 与设计文档的一致性

- 风土阈值（银辉 66 / 金穗 92）、活力（默认 78、范围 20–100）、轮作 +10 / 回补 8、休耕 +6/+2、品级赏金 15% / 30%、经验倍率与所有数值均由 `v14Config.ts` 单一配置源驱动，与 02 / 07 文档一致。
- 小穗等级阈值 `[0,30,75,130,200,285,385,500,630,780]`、三路径技能、照料数值、偏好食物（星露草莓 / 草莓酱 / 萤火瓜）与 03 文档一致。
- 庄园十级奖励（合计 2260 币）、五章 15 目标（合计 1520 币 / 1400 经验）、11 枚徽章与 04 文档一致。
- 唯一对文档的实质修订：小穗 3D 花圃由「农庄南侧」迁至**农庄北侧** `(28.2, 2.4)`。原因：实机投影显示南侧落点位于 1440×900 农艺画面底部（y≈905）并被工具栏/种子行遮挡；北侧落点在农艺镜头中上部（投影约 x≈571, y≈310），能稳定看见小穗，同时仍满足田块 ≥2.0m、围栏 ≥1.5m、8 个庭院锚点 ≥3.0m、台地内四项净空约束。相关文档（01 / 03 / 05 / 08）与布局测试已同步更新。

---

## 2. 功能交付清单

### 2.1 风土与品级

- [x] 24 块田新增 `vitality / lastCropId / careDays`；旧档缺失时补 78 / null / 0。
- [x] `evaluateHarvestQuality` 纯函数统一驱动结算、风土页预计品级与测试；`golden` 覆盖。
- [x] 轮作 +10 评分与 +8 活力回补；空翻耕田 +6/天（Lv.5、Lv.8 各 +1），未翻耕空田 +2/天；夹紧 20–100。
- [x] 普通 / 银辉 / 金穗：数量、品级赏金（15% / 30%）、经验倍率（1.0 / 1.5 / 2.0）、小穗经验（4 / 5 / 6）。
- [x] 细心照料：每个浇水且真正生长的夜晚 +1 `careDays`；收获前每点 +3 评分，最多 +12。
- [x] 草莓复采每次独立评级、独立扣活力；`lastCropId` 随每次收获更新。
- [x] 新事件 `farm:harvested`、`farm:artisan-settled`；`farm:watered.source` 新增 `companion`。
- [x] `waterFromCompanion` 确定性洗牌，只浇剩余干田；`farm:chime` 新增 `spirit / levelup / chapter`。

### 2.2 小穗养成

- [x] 四阶段（萌芽 / 抽叶 / 含苞 / 花冠）立绘 + 3D 形态；Lv.1–10 累计经验推导；封顶 780。
- [x] 每日轻抚 / 玩耍 / 投喂各一次；偏好食物 +8 经验；空背包投喂失败且不消耗次数；同日重复点击幂等拒绝。
- [x] 心情 / 饱食日结（−20 饱食、无互动 −8 心情、饱食 <30 再 −6、满足条件 +3、最多 14 个清晨）；低心情只失去雀跃加成。
- [x] 三路径自由切换（Lv.3+）：晨露使 / 拾穗者 / 小匠星；首次选路触发 `firstTime` 与「心之所向」徽章。
- [x] 晨露使清晨自动浇水 2 / 4 / 6（+1 雀跃），由 `GameplayCoordinator.handleNewDay` 调用；每块田、每日只浇一次。
- [x] 拾穗者独立确定性 RNG；概率为 0 时不取随机数；额外数量 1 / 1 / 2 与种子返还。
- [x] 小匠星由 `EconomySystem.setArtisanBonusProvider` 注入，`settleArtisanQueue(day)` 确定性结算；`ArtisanSummaryLine.bonus` 记录额外份数。
- [x] `CompanionSystem` 纯 Node 可构造，无 three / window / document。

### 2.3 庄园成长

- [x] 庄园 Lv.1–10、10 个称号、9 级奖励（Lv.2–10）、Lv.5/Lv.8 休耕恢复、Lv.10 收获经验 +10%。
- [x] 五章物语、15 目标、自动完成与发奖；章节只依序完成，达标后续章节在同一轮 `sync()` 连续完成。
- [x] 11 枚徽章、永久统计（9 项累计 + 3 项派生快照）、`story_complete` 在第五章完成后的同步中颁发。
- [x] 所有发奖以 `claimedLevels` / `chaptersCompleted` / `badges` 持久化幂等；`sync()` 防重入、最多 32 轮，覆盖最坏 25 个可持久化项。
- [x] 事件：`homestead:xp / levelup / chapter-completed / badge-earned`、`companion:xp / levelup / evolved / care / path-chosen`。
- [x] 旧档「老友启程礼」：旧档分按文档公式计算，庄园经验上限 560、小穗经验上限 260；不伪造新系统统计。

### 2.4 庄园手札与 HUD

- [x] 独立 `HomesteadJournalUI`（约 1874 行）+ `HomesteadActions`（约 745 行）；**不向旅行手账添加第八页签**，`G` / `J` 职责分离。
- [x] 四页签：总览 / 小穗 / 风土 / 物语；全部数据来自实时系统，经 `buildView()` 扁平 ViewModel 呈现。
- [x] 总览：庄园名片、下一奖励、今日小事（4 条）、农庄足迹（7 项）、下一章、徽章条、今天的小穗。
- [x] 小穗：阶段立绘、等级/经验、心情/饱食、三项照料、投喂托盘（库存 >0、偏好置前）、三路径卡（锁定 / 可选 / 当前三态）、加成摘要；Lv.10 正确显示「已满级 · 花冠」；非当前路径已解锁技能显示「已解锁」而非「生效中」。
- [x] 风土：平均活力 / 丰沃 / 疲惫 / 轮作统计、公式条、24 格风土格（锁定 / 丰沃 / 平衡 / 疲惫 / 稻草人祝福）、底部小抄。
- [x] 物语：五章 15 目标状态（已完成 / 正在书写 / 待续）、奖励胶囊、11 徽章墙。
- [x] HUD：漫游左侧 `.hud-homestead-btn`（小穗等级/心情 + 庄园等级/称号）、农艺 `.farm-companion-chip` 与工具栏「庄园手札」；`J` 在漫游 / 农艺 / 营地打开，`Esc` / `J` 关闭；打开时 `isWorldFrozen` 冻结世界、农艺交互被 `isBlocked` 拦截；关闭后恢复原状态。
- [x] 每日清晨账本新增「庄园记事」（休耕恢复 / 灵芽晨露 / 小穗饿了）。
- [x] Toast 独立于手札开合：同屏最多 4 条、排队、4.2 秒自动移除；升级 / 成章 / 徽章 / 进化 / 路径事件接入。
- [x] 可访问性：页签 roving tabindex + 方向键/Home/End、进度条 ARIA、原生按钮、`prefers-reduced-motion`、本地 SVG alt；移动端 390×844 无横向溢出。
- [x] `UICoordinator.ts` 最终 **650 行（split 计数）**，保持 ≤650 红线；既有农场刷新订阅迁入 `FarmModeController`。

### 2.5 3D 小穗、音效与视觉

- [x] `SpiritCompanionRenderer`：程序化苔石花圃 + 茎 / 身体 / 脸 / 叶 / 8 片花瓣 InstancedMesh / 花心 / 光环 / Points 光点 / 24 粒 InstancedMesh 粒子池；共享材质/几何；无外部模型/贴图。
- [x] 阶段 morph（成长 0–3）、路径配色缓动、雀跃亮度、待机呼吸/摇摆、事件驱动跳跃/旋转/粒子；低画质隐藏装饰粒子/光点/光环。
- [x] 事件响应：`companion:care`、`farm:harvested`（金穗/银辉/额外数量）、`companion:levelup/evolved`（0.25s 共享冷却）、`companion:path-chosen`。
- [x] 资源预算：渲染对象数 10–15（萌芽 10、抽叶 13、含苞 14、花冠空闲 14 / 粒子峰值 15、低画质 12）；零点光源、零后处理 Pass、零外部资源；静止期间不更新粒子矩阵。
- [x] `dispose()` / `private disposed` 幂等；取消事件订阅并释放共享几何/材质（Set 去重）。
- [x] WebAudio 新音型：`spirit`（E6/G6/B6 轻铃）、`levelup`（G5/B5/D6/G6 + 高八度）、`chapter`（D5/F#5/A5/B5/D6），均用既有 `bell()`，无音频文件；未解锁音频时安全静默。
- [x] 收获粒子：金穗/额外数量触发金色爆发 + 光环；银辉触发浅色光环；不替换既有 `farm:harvest` 四音铃。

### 2.6 存档 v11 与迁移

- [x] 新键 `windisle_drift_save_v11`，`version: 11`；旧键 v10…v02 保留读取。
- [x] `companion`、`homesteadProgress` 新块；`FarmPlotState` 新字段；`sanitize` 全字段夹紧 / 白名单 / 前缀校验 / 等级与阶段推导。
- [x] v10 → v11 无损；`onboarding` 的 legacy 判定保持 `< SAVE_VERSION_V10`，v1.0–1.3 存档不误重置；旧档启程礼。
- [x] 当前 v11 档缺失新块不发放启程礼；v10 损坏时回退旧键；`reset()` 清除 v11 与全部旧键；`resetJourney()` 用新默认数据覆盖并 flush。
- [x] 导入 / 导出：`SavePortability` 类型升级、文件名 `windisle-drift-v1.4-YYYYMMDD.json`；`validateImportedSaveShape` 校验新块；v11 往返无损；损坏导入不改活存档。
- [x] `hasProgress` 包含新进度；`SaveManager` 在 Node 无 `localStorage` 环境安全。

### 2.7 Debug / 验收接口

新增于 `__windisle`（`DebugApi`）：

- `homesteadDebug()`：庄园等级 / 称号 / 经验 / 下一级、小穗等级/阶段/路径/心情/饱食/自动浇水数、章节、徽章、统计、风土摘要、手札开合与页签。
- `openHomesteadDebug(tab?)` / `closeHomesteadDebug()`
- `companionCareDebug(action, itemId?)` / `companionPathDebug(path)`
- `homesteadAddXpDebug(amount, companionXp?)`
- `farmAdvanceDayDebug` 改走 `GameplayCoordinator.advanceDayForDebug`，包含灵芽晨露与每日清晨逻辑。

---

## 3. 质量门禁结果

以下均在最终工作树（2026-12-20）实际执行：

```text
> npm run typecheck
tsc --noEmit
（exit 0，零输出错误）

> npm run test
Test Files  19 passed (19)
Tests       159 passed (159)
Duration    ~0.46s

> npm run build
vite v7.3.8 building client production...
✓ 158 modules transformed.
dist/index.html                     3.05 kB │ gzip:   1.36 kB
dist/assets/index-*.css           166.90 kB │ gzip:  32.52 kB
dist/assets/vendor-gui-*.js        31.14 kB │ gzip:   8.63 kB
dist/assets/vendor-three-*.js     597.90 kB │ gzip: 150.05 kB
dist/assets/index-*.js            962.05 kB │ gzip: 306.49 kB
✓ built in 1.25s
（exit 0；仅有一条非阻断的 chunk >900 kB 体积提示）
```

### 3.1 测试构成

| 文件 | 说明 |
| :--- | :--- |
| 原有 16 个测试文件（更新版本 / 键期望并新增用例） | 农场、经济、钓鱼/摆件、料理/Buff、串门、瓶章、存档、可携带性、引导、布局、台地、美术工具、建模工具、车辆手感、建筑红线、小镇/居民 |
| `tests/v14Config.test.ts`（新） | 风土阈值、评分公式、赏金/经验、灵芽技能表、萝卜首收银辉、草莓轮作/连作、休耕恢复、稻草人金穗、拾穗者注入、晨露浇水 |
| `tests/companion.test.ts`（新） | 每日照料幂等、偏好投喂、空背包、选路门槛与切换、Lv.10 三路径、跨天衰减、小匠星确定性、未选路径中性 |
| `tests/homesteadProgress.test.ts`（新） | 等级边界、奖励幂等、一次满级、旧档补发、章节依序、徽章幂等、经验来源、配置完整性 |
| `tests/saveManager.test.ts`（扩充） | v11 新档、v10→v11 无损 + 启程礼、onboarding 保留、脏 v11 清理、低于 Lv.3 去路径、重置清除所有键 |
| `tests/savePortability.test.ts`（扩充） | v11 往返、v10 导入迁移、非法 companion / progress 结构拒绝 |
| `tests/layoutClearance.test.ts`（扩充） | 北侧小穗花圃：距田 ≥2m、距围栏 ≥1.5m、距 8 锚点 ≥3m、台地内 |
| `tests/architecture.test.ts`（扩充） | 新纯逻辑文件无 three/DOM、新 Renderer dispose/disposed、新 UI 无 three/外链、无 `any`、存档键/重置/引导阈值、3D 小穗无点光源、`UICoordinator` ≤650、1.4.0 元数据 |

> 旧 121 条行为断言的语义保留；只对版本号（10→11）、存储键（v10→v11）、文件名与架构元数据期望做了显式更新。新增 38 条用例（121→159）。

### 3.2 架构红线复核

- `src/gameplay/` 的 `CompanionSystem` / `HomesteadProgressSystem` 列入 `PURE_SYSTEMS` 并测试通过（无 three / window / document）。
- `UICoordinator.ts` = 650 行（`split(/\r?\n/)` 计数），≤650。
- `SpiritCompanionRenderer.ts` 列入 `DISPOSABLE_BUILDERS`，有 `dispose(): void` 与 `private disposed`。
- 无新增 `any`（架构测试扫描 5 个新文件）；新 UI / CSS / SVG 无外链；无新增 PointLight/SpotLight；无新增后处理 Pass。
- 存档 v11 仍是 `SaveManager` 单一键权威；旧键字面量 v10 / v09 / v08 保留。

---

## 4. 浏览器实机验收

### 4.1 环境与方法

- 环境：Windows，Vite dev server `http://127.0.0.1:5173/`；Chromium（Playwright 1.62 alpha 驱动，无头，SwiftShader 软件 WebGL，1440×900；移动端 390×844、`isMobile`、`hasTouch`）。
- 功能脚本：真实点击 HUD / 页签 / 照料按钮 / 投喂托盘 / 路径卡 / 农艺按钮，并通过 `__windisle` Debug 接口读取系统状态；键盘 `Escape` / `J` 走真实 `page.keyboard.press`；另有 UI 子任务的 20 项 × 4 视口独立 Chrome CDP 验收作为交叉验证。
- 截图：最终展示图使用 `prefers-reduced-motion: reduce` 并在截图前等待双 rAF + 稳态，避免 SwiftShader 低帧率下 CSS 入场动画尚未推进造成的“空白帧”假象；普通动画模式在实机与 QA 中同样可用。

### 4.2 最终 QA 结果：33 / 33 通过

| 组 | 验证点 | 结果 |
| :--- | :--- | :--- |
| 打开 | HUD 按钮打开手札，默认总览；四页签存在；root `.open`；panel 存在 | 通过 |
| 小穗页 | 阶段立绘加载；三项照料按钮；Lv.1–2 三路径卡锁定 | 通过 |
| 照料 | 轻抚 +8 经验 / +10 心情；按钮禁用；玩耍 +14 / +12；反馈文案可见 | 通过 |
| 投喂 | 有库存时可用；托盘打开并列出偏好；草莓投喂 +26 经验、消耗 1 份、饱食 100、按钮禁用、反馈含「最喜欢」 | 通过 |
| 路径 | Debug 加经验到 Lv.3 抽叶；点「晨露使」→ `path=dew`、`autoWater=3`（雀跃 +1）；路径卡选中/按钮禁用正确 | 通过 |
| 风土页 | 24 格、8 格锁定、0 丰沃（新档）；公式与状态文案完整 | 通过 |
| 物语页 | 5 章、11 徽章、第一章 `state-current`，后续 `state-upcoming` | 通过 |
| 键盘 | `Escape` 关闭；`J` 打开并记住上次页签；`J` 关闭（需等待低帧率下的一帧输入处理） | 通过 |
| 农艺 | `enterFarmModeDebug` 成功；农艺 HUD 含伙伴胶囊 + `homestead` 辅助按钮；按钮打开总览；关闭后回到农艺模式 | 通过 |
| 过日 / 晨露 | 第 1 天种萝卜，`farmAdvanceDayDebug` 到第 2 天；`autoWater=3`；种植田被小穗浇湿；`careDays=1` | 通过 |
| 收获 | `farmHarvestDebug` → `harvested:1`；`harvests=1`、`fineHarvests=1`；徽章 `first_sprout` / `silver_touch`；经验增加 | 通过 |
| 展示态 | 加经验后庄园 Lv.3 / 小穗 Lv.6；手札重新打开总览；四页截图 | 通过 |
| 控制台 | 仅 4 条既有 Three.js 警告（3 次 `toNonIndexed` 已非索引 + `KHR_parallel_shader_compile` 不支持），**0 条 error / 0 条 pageerror** | 通过 |

最终 QA 原始日志位于收尾前的临时目录 `.qa/qa-latest.log`（交付时清理临时目录，本报告摘录结论）。功能运行期间无控制台报错。

### 4.3 移动端 390×844

- `documentElement.scrollWidth - innerWidth = 0`；`.homestead-body` 横向溢出 = 0。
- 手札面板：`x=8, y=34, w=374, h=776`（完全位于视口内）。
- 小穗照料按钮：3 枚，均约 103×89 px（≥44px 触控目标）。
- 移动端截图：`doc/screenshots/v1.4-09-journal-mobile.png`。

### 4.4 3D 小穗实机位置

- 最终落点 `SPIRIT_HOME = (28.2, 2.4)`，地面高度由 `terrain.getHeight` 取；农艺镜头稳态下投影约 `(571, 310)` @1440×900，位于田块北侧围栏外、农艺画面上方，未被底部工具栏/种子行遮挡。
- 实机截图 `v1.4-08-farm-spirit.png`：花冠阶段、晨露使蓝色花瓣的小穗站在北侧花圃，周围有田块与农舍；同时验证存档重载后 3D 小穗阶段与路径恢复正确。
- 发现并修复的实机问题：南侧初始落点在农艺稳态画面底部投影 y≈905（被工具栏遮挡）→ 迁至北侧并更新文档与布局测试。

### 4.5 交付截图

| 文件 | 内容 |
| :--- | :--- |
| [`v1.4-01-journal-overview.png`](./screenshots/v1.4-01-journal-overview.png) | 总览：Lv.7 云雀耕读者、320/600 XP、今日小事 2/4、小穗 Lv.10 花冠 |
| [`v1.4-02-journal-companion.png`](./screenshots/v1.4-02-journal-companion.png) | 小穗页：花冠立绘、心情 86 / 饱食 68、照料 2/3、已满级 · 花冠 |
| [`v1.4-03-journal-companion-paths.png`](./screenshots/v1.4-03-journal-companion-paths.png) | 小穗页下半：三路径技能与雀跃加成、当前方向与「已解锁 / 生效中」状态 |
| [`v1.4-04-journal-soil.png`](./screenshots/v1.4-04-journal-soil.png) | 风土页：平均活力 75、丰沃 5 / 疲惫 3、公式条、24 格预计品级 |
| [`v1.4-05-journal-soil-notes.png`](./screenshots/v1.4-05-journal-soil-notes.png) | 风土页下半：休耕格、恢复量、上一季作物与说明卡 |
| [`v1.4-06-journal-story.png`](./screenshots/v1.4-06-journal-story.png) | 物语页：前四章已完成、第五章正在书写与奖励 |
| [`v1.4-07-journal-badges.png`](./screenshots/v1.4-07-journal-badges.png) | 第五章目标 + 9/11 徽章墙（含未获得的晴风有名 / 物语完篇） |
| [`v1.4-08-farm-spirit.png`](./screenshots/v1.4-08-farm-spirit.png) | 农艺实景：小穗花圃（北侧）、花冠/晨露青、作物田、伙伴状态胶囊与手札按钮 |
| [`v1.4-09-journal-mobile.png`](./screenshots/v1.4-09-journal-mobile.png) | 390×844 移动端小穗页，无横向溢出 |

> 展示用存档状态（第 13 天、Lv.7、小穗 Lv.10、部分章节与徽章、田块/库存）由 QA 脚本写入并刷新重载，用来展示中后期界面密度；它同样验证了 v11 存档的持久化与重载恢复。新档真实流程（未注入）在 QA 前半段验证通过。

---

## 5. 节奏模拟（简化 QA 模型）

`doc/07` 的「标准玩家」节奏由简化模型估算（非长期实机样本）：每天按成长阶段收获 4→6→8→12 次，每日三次照料（偏好食物约占一半）、订单 0.5→1.5 份/天、工坊第 8 天起每天 2–4 份；章节与升级奖励按真实规则进入循环。

| 假设 | 庄园 Lv.10 | 小穗 Lv.10 | 第五章完成 |
| :--- | ---: | ---: | ---: |
| 基线（每日照料、稳定工坊） | 第 12 天 | 第 11 天 | 第 13 天 |
| 休闲（较少收获/订单/工坊、隔天照料） | 第 16 天 | 第 12 天 | 第 19 天 |
| 慢节奏（4–6 次收获、隔天照料、少工坊） | 第 19 天 | 第 18 天 | 第 23 天 |

结论：在多种合理玩法下，第五章与 Lv.10 落在约 **13–23 天**的区间，既不是两三天速通，也不要求一个月打卡；实际玩家会因作物选择、休耕与工坊使用而更慢。文档 04 / 07 已据此校准区间。

---

## 6. 兼容性与无损迁移证据

- 旧档夹具：v0.2、v0.7、v0.8、v0.9、v1.3（v10）全部读取到 v11 并通过断言：金币、天数、背包、手工品、图鉴、鱼获、摆件、亲密度、瓶章、buff、串门计划、新手引导、终章进度逐项保留。
- v10 完整夹具（day 12、金币 987、图鉴 3 种、亲密度和 9、4 项升级、钓鱼 17、瓶章 2 枚）→ 旧档分 389 → 庄园经验 389（Lv.3）、小穗经验 233（Lv.5）；`claimedLevels=[]` 等系统首次同步补发奖励；统计从 0 开始（不虚增新系统统计）。
- v10 onboarding 部分进度（`stepsDone=['sail_or_glide']`）迁移后保持原样（completed=false、rewardClaimed=false）。
- 重置：`reset()` 后 v11 与 v10…v02 全部键为空，重新构造回到第 1 天 150 币新档。
- 导入/导出：v11 往返保留小穗与庄园进度；v10 JSON 导入升级并保留 onboarding；非法 companion / homesteadProgress 结构被拒绝且不改内存。

---

## 7. 文档与资源清单

- 产品文档包入口：[`doc/README.md`](./README.md)（含 01 设计总纲、02 风土、03 小穗、04 庄园成长、05 体验设计、06 技术架构、07 数值平衡、08 路线与验收）。
- 本报告：`doc/RELEASE_REPORT_v1.4.md`。
- 根目录 [README.md](../README.md) 已更新 v1.4 顶部摘要、快速开始（v11 键、`J` 键、新测试计数）与 v1.4 章节。
- 版本：`package.json` / `package-lock.json` 1.4.0；`TitleOverlay` 标题版本 `v1.4 · Terroir & Windbell Sprout`；`index.html` meta 与 loading 版本更新。
- 文档包按用户要求在根目录 **`doc/`**（单数）下交付；历史版本文档仍保留在 `docs/`，未改动。

---

## 8. 已知限制与说明

1. **Windows 构建临时目录问题**：在本机直接运行 `vite build` 时，esbuild 0.28 在 `%TEMP%` 的转译输出文件清理阶段会偶发 `Access is denied`（文件锁/安全软件竞争；与代码无关）。v1.4 新增 `scripts/build.mjs`：只把 Vite 构建子进程的 `TEMP/TMP` 指向工作区 `.build-tmp`，构建结束即清理，并保留完整压缩与分包。`npm run build` 因此稳定通过；此包装对 Linux/macOS 同样可用。非阻断的体积提示（主 JS 962 KB > 900 KB 阈值）保留，未调整阈值掩盖提示；后续可考虑动态拆包。
2. **3D Draw Call 未用 GPU profiler 实测**：当前数字来自渲染器对象计数（10–15）与代码预算；如需发布级性能证据，可在真实 GPU 上用 Spector 或 WebGL 计数器复核。小穗不使用点光源、后处理或静态批量上传。
3. **节奏模型为估算**：第 5 节是简化模拟，不是 20+ 天长测记录；未进行真人玩家测试。数值区间已留出快/慢玩家余量。
4. **旧档不补记历史统计**：老玩家只获得折算经验与补发等级奖励，章节目标从 v1.4 行为开始累计；这是为避免瞬间完成多章、保留 1.4 体验的有意设计。
5. **3D 小穗位置与尺寸**：为保证农艺镜头可见，花圃设在北侧围栏外；初始萌芽体型较小（约 35–40px @1440×900），花冠阶段明显更大。未添加额外缩放/镜头控制。
6. **UI 文件规模**：`HomesteadJournalUI.ts` 约 1874 行，独立于 `UICoordinator`（650 行）；未进一步拆分渲染函数，但所有选择器收束于 `.homestead-root`，事件委托单点处理，无 window/document 级监听。
7. **本次非目标**：未加入新作物、温室、天气契合、邻作伴生、新 NPC 或新手工配方；这些不影响 1.4 的「风土 / 小穗 / 庄园成长」三主线的完整性。

---

## 9. 最终验收清单

- [x] 产品文档包先于实现完成（`doc/` 9 份设计 / 验收文档 + 本报告）。
- [x] 风土、轮作、休耕、品级、赏金与经验全部实现并测试（02 / 07）。
- [x] 小穗四阶段、三路径、每日照料、偏好投喂、技能与 3D/立绘实现并测试（03）。
- [x] 庄园十级、五章十五目标、十一徽章、幂等发奖与旧档启程礼（04）。
- [x] 独立庄园手札四页签、HUD 入口、`J` / `Esc`、每日清晨记事、Toast、音频与可访问性（05）。
- [x] 3D 小穗在农艺镜头可见、随阶段与路径变化、可释放（05 / 06）。
- [x] 存档 v11、全链无损迁移、导入导出、重置清理（06）。
- [x] `npm run typecheck` 通过；`npm run test` 19 文件 / 159 条通过；`npm run build` 通过。
- [x] 浏览器功能 QA 33/33 通过；移动端 390×844 无溢出；控制台 0 error。
- [x] README、版本元数据、截图与发布报告已更新。
- [x] 最终工作树审查：无 `.qa/` 临时脚本、无 `.build-tmp/`、无未预期临时文件；`docs/v0.1.zip` 为会话前既有未跟踪文件，保持不动。

---

**交付结论**：v1.4「风土灵芽 · 庄园物语」按文档包完整落地，核心种田循环、伙伴养成与长期成就三条主线形成闭环；旧存档无损、既有玩法回归通过；自动化门禁与浏览器实机验收均通过，可交付。
