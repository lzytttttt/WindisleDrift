# Windisle Drift v1.5「潮汐回声 · 沉眠回廊」交付报告

> **基准版本**：v1.4.0（159 条 Vitest / 19 个测试文件，schema v11）  
> **交付版本**：v1.5.0（241 条 Vitest / 22 个测试文件，schema v12）  
> **交付日期**：2026-12-20  
> **存档 schema**：v12（`windisle_drift_save_v12`）  
> **核心范围**：无战斗三层回廊、灯焰迷雾探索、十类石室、六种回声祝福、守门记忆试炼、六遗珍 / 九回声 / 五条星图（296 星潮砂）、独立 3D 回廊与入口地标、`K` 回廊手记、15 种程序化音效、完整活动远征续玩、v02–v11 全链无损迁移

---

## 1. 交付概览

v1.5 按先于编码完成的 [`doc/`](./README.md) 产品文档包实施：在风屿的林雾溪谷北侧草坡落成古代观潮所「沉眠回廊」入口，新增**无战斗、无倒计时**的 7×7 种子回廊探索循环——有限灯焰、逐格揭开的 3D 等距场景与手绘迷雾图、十类石室、三选一临时祝福、只考记性的守门回声试炼、可带回岸上的星潮砂与永久成长。玩家可在任意时刻收灯归航保全收益，刷新页面也能从祭坛待选或试炼进度中原样恢复。

v1.4 的全部种田、小穗、庄园物语、9 位居民、小镇、垂钓、烹饪、庭院与旧存档进度均保留；本报告中的实测全部来自最终工作树。

### 交付规模

| 类别 | 内容 |
| :--- | :--- |
| 新增纯数据/生成/清洗 | `src/config/v15Config.ts`（约 1544 行：三层配置、六遗珍、九回声、六祝福、五轨道 12 级星图、头衔、确定性地牢生成、符文/祝福选项、公式、`sanitizeDungeonData`） |
| 新增纯逻辑 | `src/gameplay/DungeonSystem.ts`（约 993 行状态机；只依赖 SaveManager / EventBus / v15Config） |
| 新增世界/渲染 | `src/world/DungeonEntranceBuilder.ts`（约 1450 行，入口地标）、`src/world/DungeonRenderer.ts`（约 2703 行，独立场景 3D 回廊） |
| 新增 UI/协调 | `DungeonExploreUI.ts`（约 1959 行）、`DungeonJournalUI.ts`（约 1174 行）、`src/coordinators/DungeonActions.ts`（约 1259 行）、`src/styles-dungeon.css`（约 5759 行） |
| 修改核心 | `SaveManager`、`SavePortability`、`EventBus`、`Engine`、`InputManager`、`DebugApi`、`App`、`GameplayCoordinator`、`UICoordinator`、`WorldCoordinator`、`TerrainSampler`、`GrassSystem`、`FlowerSeaSystem`、`HudOverlay`、`WorldMapUI`、`TitleOverlay`、`TravelJournalUI`、`SoundscapeEngine`、`MusicGenerator`、`v04Config`、`types`、`utils`、`main.ts`、`index.html`、`package.json`/lock、`README.md`、`scripts/build.mjs` 注释 |
| 测试 | 22 个文件 / **241** 条（新增 `v15Config` 20、`dungeonSystem` 40、`dungeonLayout` 6；存档/可携带性/架构测试扩充；旧 159 条语义保持） |
| 文档/截图 | `doc/` 下 10 份中文文档 + 24 张实机截图（17 张桌面、7 张移动端） |
| 浏览器验收 | 两套 Playwright 生产版 QA 共 **52 项断言全部通过**，0 控制台 error、0 pageerror；仅既有 4 条 Three.js 警告 |

---

## 2. 功能交付清单

### 2.1 世界入口、区域与地图

- [x] 入口落点 `(-50,-6)`（林雾溪谷北侧草坡、自动巡游线旁 7.9m），不改 `TerrainSampler.getHeight` / 高度图；实测 5m 高差 0.20m、坡度 0.66°。
- [x] `DungeonEntranceBuilder`：苔石台基/石裙、月牙尖拱门楼、程序化青蓝旋涡光门、旋转潮环、卷浪石雕、两翼石柱潮纹、暖金石灯、潮池水镜 + 2 圈涟漪、5 块贴地潮纹石板、24 颗上浮光点；程序化 CanvasTexture 铭牌「沉眠回廊 / TIDAL ECHOES」；无外链、无新增 PointLight；三组 `ColoredMeshBuilder` 静态合并。
- [x] 入口碰撞 8 个圆形（门楼后墙 1.7m、双柱 0.65m、双翼 1.0m、两石灯 0.32m、矮石墩 0.42m），前庭落点 `(-50,-2.2)` 与交互点净空；前庭外草/花由 `isInsideCloisterPaved` 排除。
- [x] 新 `RegionId: 'TIDAL_CLOISTER'`（沉眠回廊）及诗意文案；`TerrainSampler.getRegion` 在入口 14m 内返回它，溪谷快速旅行点仍为 `MISTY_CREEK`。
- [x] 新快速旅行点 `tidal_cloister`（前庭落点、`unlockRadius 28`、初始未解锁）；世界地图自动生成按钮/墨点/锁定与区域反查；`WorldMapUI` 补 `沉眠回廊` 映射。
- [x] 世界低速靠近入口显示 `F · 进入沉眠回廊 · 潮汐台地` 提示（.dgn-world-prompt）；高速 / 非 LAND / 离远隐藏；`GameplayCoordinator.tryInteract()` 在农庄设施之后、钟楼/NPC 之前接入 F 交互，入廊前自动停巡游 / 收篝火。

### 2.2 探索核心（`DungeonSystem` + `v15Config`）

- [x] 三层（汐音前厅 / 根须书库 / 星井深处），7×7 共 49 格；确定性种子 = 显式种子或 `deriveDungeonRunSeed(day, runsStarted+1)`；修复了 wayfinder Lv.1 对阶梯（生成时 `resolved=true`）不标图的测试发现问题。
- [x] 生成：随机 DFS 生成树 + 16% 编织环路 + 死胡同补边 + BFS 阶梯距离（≤8/9/10，保证初始 12 灯焰可达）；每层守门 1、祭坛 1/2/2、萤苔 2、宝箱基础 3/4/4、遗珍槽 ≤2、回声碑 ≤3；遗珍不足 2 件的空槽改额外宝箱，回声收齐不补；全部种子测试通过。
- [x] 迷雾：首次进入未访问石室 −1 灯焰并发现；已访问回访免费；灯焰 0 不能进未知但可沿旧路返回 / 上阶梯（若已到）/ 随时收灯；被 scout 或 ping 的格按文档隐藏 3D 道具与地图通道（修复 QA 暴露的迷雾通道泄露）。
- [x] 十类石室：起点、空室（潮汐慷慨首次 +1 砂）、宝箱（3/5/7 + 回声之钥 + 回声鉴赏）、萤苔（+3，灯芯每层首采 +2）、回声碑（首次 +2 砂、九段收藏）、祭坛、遗珍（六件永久被动）、守门回声、阶梯、星井之心。
- [x] 六祝福：余烬之心、寻珍直觉、潮汐慷慨、归潮之心、回声鉴赏、灯行者；祭坛三选一、不重复、只在本趟；`Esc` 暂不选择后可回原祭坛重开同组（boons 未变时种子确定性一致）；无可用祝福自动 +3 砂；全部祝福效果逐项单测。
- [x] 守门试炼：3/4/4 枚符文，星井之心 5 枚；序列由种子+楼层+格号确定，无连续三个相同；记忆播放 UI（420ms/枚 + 160ms 间隔），错误扣 1 灯焰（最低 0）归零进度并自动重播，不结束远征；重看 / 暂离无消耗；`keeper_bell` / `echo_bounty` 加成；星井之心通关自动结算 `runsCleared`。
- [x] 翻层：仅从 stairs 且无 trial/pending；单程；恢复 `2 + 潮息护符等级 + (归潮之心?2:0)`；保留灯焰/祝福/遗珍/回声，重置每层首采标志；翻层 `prepareFloor` 处理潮路罗盘（Lv.1 阶梯 / Lv.2 加祭坛与守卫）、听潮直觉（1/2 格）、根须罗盘（最近宝箱与萤苔）。
- [x] 返航 `extract()`：`floor(run.sand × multiplier + 1e-9)`；`multiplier = 1 + 0.10×星砂锦囊 + (遗珍星砂锦囊?0.15:0)`；入账、`stats`、`runsCompleted/runsCleared/bestFloor` 更新；清空 activeRun，重复 extract 返回 null 且不改余额。
- [x] 星图：五轨道 12 级，价格 `10/24/48`、`10/24/48`、`16/36`、`12/28`、`12/28`，总价 **296**；校验顺序（合法 id → 未满级 → 无活动远征 → 余额足够）；失败无副作用；测试可从 0 逐级点到满级且共扣 296。
- [x] 永久数据仅含白名单 ID、数值夹紧、固定键重建；`sanitizeDungeonData` 对负数 / NaN / 小数 / 越界 / 未知键 / 重复 / 原型污染键 / 非法链接 / 不一致 visits / 坏试炼 / 坏祭坛等分别清洗；损坏 activeRun 只丢弃该趟并保留银行进度。
- [x] `hasDungeonProgress` 纳入标题 `hasProgress`。

### 2.3 界面与输入（Explore / Journal / Actions / CSS）

- [x] 入场准备层：提灯资源摘要、三条规则、守灯人字条、键位提示、主按钮「点灯入廊」/「继续远征」、次按钮手记、先不进去；已有活动远征时可从入场层直接收灯归航。
- [x] 探索层：顶栏（楼层、灯焰 progressbar、本趟星潮砂、已获祝福条、手记、收灯归航）、左侧 7×7 手绘迷雾图（已探明 / visited / ping / 当前 / 通道线 / 可点击相邻格 / 移动端折叠）、右侧当前石室 / 祭坛三选一 / 试炼卡 / 阶梯卡 / 星井之心卡、底栏四向方向垫与风语 `role=status` 行。
- [x] 事件发现卡（宝箱 / 萤苔 / 回声 / 遗珍）、返航确认卡、结算卡（标题、入账、基数、倍率、倍率明细、探明石室、新遗珍/回声、探索度/头衔、余额、按钮）；结算后仍可进手记并购买星图。
- [x] 回廊手记 `K`：总览（头衔 / 探索度 / 此刻 / 足迹 9 项 / 收藏进度 / 下一步 / 字条）、遗珍（已得 / 未得 6 卡）、回声（9 残页，已得可展开全文、`aria-expanded`）、星图（5 轨道、节点、当前 / 下一级、余额不足差额、远征中禁用、满级）；四页签 `role=tablist/tab/tabpanel`，roving tabindex + ←→/Home/End，鼠标和键盘均可切换。
- [x] HUD 常驻 `.hud-dungeon-btn`（无远征：星潮砂/遗珍/回声，点击打开手记；有远征：楼层/灯焰，点击继续远征）；世界 HUD、`.onboarding-pill`、`.onboarding-hint` 与 `.touch-ui` 在回廊层/手记打开时隐藏（`HudOverlay.setDungeonMode` + `body.dgn-active`），避免再出现首次 QA 截图里世界 HUD 与新手提示透出的遮挡。
- [x] 全键位：世界 `F` / `K`；入场 `F/Enter/Space`、`K`、`Esc`；探索 `WASD/方向键`（长按 0.32s 后每 0.18s 连走）、`1/2/3`（祭坛/符印）、`R` 重看、`Esc` 暂离/暂不选/返航确认、`F/Enter` 收事件/下阶梯/再听星井之心；手记 `K/Esc`。`DungeonActions.handleInput` 独占路由，其他世界热键不穿透。
- [x] 新增标准手柄 D-pad → Arrow 按键映射，使手柄可逐格移动 / 操作页签；键盘、鼠标与触屏可完成完整流程。
- [x] 无障碍：原生按钮、`aria-label`、`aria-live`、`role=alertdialog/dialog`、焦点恢复到 `data-focus-key` / 面板、地图未知格不泄露通道方向、`prefers-reduced-motion` 全套、触控目标 ≥44px；390×844 无横向溢出。
- [x] 新样式独立 `src/styles-dungeon.css`（UTF-8）；未修改 GBK `styles.css`；无外链资源；`main.ts` 引入。

### 2.4 3D 回廊、镜头与声音

- [x] `DungeonRenderer` 独立 `Scene` + `PerspectiveCamera(40°)`；经 `Engine.renderExternal` 复用主 Composer（HDR / Bloom / Output / ColorGrade）渲染；不改世界场景本身。
- [x] 7×7 石室 4 组 `InstancedMesh`（地板 / 潮纹环 / 闭边墙 / 已探明迷雾）；仅新发现/揭示动画期间上传 `instanceMatrix`，稳态停止；已访问格点亮。3D 中 `discovered=true` 只显示平台/迷雾，`visited=true` 才显示具体道具；`ping` 不影响 3D。
- [x] 三层主题布景：汐音前厅（半淹拱券、扫掠灯塔光束、水波 shader、涟漪、青/金浮尘）、根须书库（粗根、书页光片、摆动细根、金尘/绿孢、暖灯）、星井深处（110 星点、倾斜星轨、星晶簇、星井光环与垂直光柱、星青/紫浮尘）；低画质降低粒子与额外装饰。
- [x] 每格道具：起点灯塔、空室主题装饰、宝箱（resolved 开盖）、萤苔（resolved 变暗）、回声碑（resolved 亮环）、祭坛（浮石与 pending 暖光）、六种遗珍造型 + 空台、守门回声（符柱按 trial.progress 亮起、resolved 全亮）、阶梯拱门光阶、星井之心高台五芒环与五符柱。
- [x] 提灯小旅人：兜帽/斗篷/脸/围巾/挎包/提灯杆/灯芯 + 1 盏 PointLight；0.26s 弧线跳格 + 落地回弹，待机呼吸与提灯轻摆；相机 50° 俯角、平滑跟随、按宽高比自动拉远并上移目标；重置/切层重建楼层并释放旧资源。
- [x] `SoundscapeEngine` 订阅 `dungeon:sfx`，覆盖 15 种 kind：enter / step / treasure / moss / lore / relic / altar / trial_start / trial_hit / trial_miss / trial_win / floor / extract / clear / upgrade；未解锁 / 静音安全静默；短音节点成对 start/stop 并断开，无永久新增节点；新音型峰值不超过既有风铃量级。
- [x] `MusicGenerator` 新增 `dungeon?: boolean`；回廊内 64 BPM、-5 半音、音乐盒 + 高 pad 混合，跳过市场日/庆典变奏；旧世界 context 的音序、BPM、状态和 RNG 消耗逐条模拟一致（由音频实现者验证）。

### 2.5 存档 v12 与迁移

- [x] `SaveDataV12 extends Omit<SaveDataV11,'version'> { version:12; dungeon:DungeonSaveData }`；`SaveImportResult.data`、`SaveManager.data` 等改 V12；`SaveDataV11` 类型保留历史语义。
- [x] 新键 `windisle_drift_save_v12`；`STORAGE_KEY = SAVE_KEY_V12`；`LEGACY_V11_KEY='windisle_drift_save_v11'` 加入旧键读取最前与 `reset()` 清理；保留 v10…v02。
- [x] v11 → v12 及 v02–v10 → v12 无损迁移；保留 `legacy = (parsed.version??0) < SAVE_VERSION_V10` 与 `isLegacyV11 = ... < SAVE_VERSION_V11` 阈值，v12 不会重复发小穗/庄园旧档礼；旧档无 dungeon 时给默认空块。
- [x] `validateImportedSaveShape` 上限 12，新增 dungeon 粗结构门；`migrateImportedSave` / `persist` / `normalize` / `applySettings` 改 V12；`hasProgress` 接 `hasDungeonProgress`；`resetJourney()` 重置 dungeon 并保留设置。
- [x] 活动远征完整快照：三层 × 49 格、通道位掩码、发现/访问/解决、遗珍/回声 id、当前格/灯焰/上限、祝福、步数、首采标志、待选祭坛与选项顺序、试炼序列/进度/失败次数、已发现遗珍/回声、种子、`bestFloorAtStart`、`explorationAtStart`。
- [x] `SavePortability.ts` 改 V12，文件名 `windisle-drift-v1.5-YYYYMMDD.json`；导入导出往返无损。

### 2.6 调试与验收接口（`__windisle`）

- [x] `teleportDungeonDebug()`、`openDungeonDebug()`、`enterDungeonDebug(seed?)`
- [x] `dungeonDebug()`（模式、楼层、格、灯焰、祝福、试炼、待选祭坛、链接、tiles、pings、钱包、收藏、星图、统计、summary、eventOpen、event、confirmOpen、版本等）
- [x] `dungeonMoveDebug(dir)`、`dungeonBoonDebug(boonId)`、`dungeonRuneDebug(rune)`、`dungeonDescendDebug()`、`dungeonSkipAltarDebug()`、`dungeonSkipTrialDebug()`、`dungeonEnterHeartTrialDebug()`、`dungeonExtractDebug()`、`dungeonCloseSummaryDebug()`
- [x] `dungeonBuyUpgradeDebug(id)`、`dungeonJournalDebug(open, tab?)`、`dungeonGrantDebug({sand,relics,lore,upgrades})`（仅 QA 展示态布置，不触发奖励/事件）。

---

## 3. 质量门禁结果

以下为最终工作树（2026-12-20）实际执行：

```text
> npm run typecheck
tsc --noEmit
（exit 0，无错误输出）

> npm run test -- --reporter=dot
Test Files  22 passed (22)
Tests       241 passed (241)
Duration    ~454 ms

> npm run build
vite v7.3.8 building client production...
✓ 166 modules transformed.
dist/index.html                     3.07 kB │ gzip:   1.38 kB
dist/assets/index-ENjGgD3B.css    264.51 kB │ gzip:  49.88 kB
dist/assets/vendor-gui-BjijGF_O.js 31.14 kB │ gzip:   8.63 kB
dist/assets/vendor-three-*.js     599.40 kB │ gzip: 150.36 kB
dist/assets/index-DdMr3S-s.js   1,206.47 kB │ gzip: 384.55 kB
✓ built in 1.39s
（exit 0；仅一条非阻断的 chunk >900 kB 体积提示）
```

### 3.1 测试构成

| 文件 | 条数 | 说明 |
| :--- | ---: | :--- |
| `tests/v15Config.test.ts`（新） | 20 | 配置完整性、星图公式与总价 296、头衔边界、入口判定、6 种子 × 3 层生成保底、符文/祝福确定性、清洗与原型污染、`hasDungeonProgress` |
| `tests/dungeonSystem.test.ts`（新） | 40 | 开局 / 灯焰 / 移动 / 迷雾、十类石室与全部遗珍/祝福效果、祭坛跳过与重开、守门正确/错误/加成/星井之心、翻层恢复与准备、返航结算、星图全部校验与点满、存档续玩与确定性 |
| `tests/dungeonLayout.test.ts`（新） | 6 | 入口地形高差/坡度、区域归属、快速旅行点、与小镇/农庄/巡游线/溪谷净空、到达点与碰撞净空、入口交互判定 |
| 既有 19 个测试文件（扩充） | 175 | 原 159 条旧行为语义保持；存档/可携带性扩 v12 全链与活动 run roundtrip、架构红线更新与新 v1.5 检查、城镇/元数据当前值更新 |
| **合计** | **241** | **22 个文件** |

> 旧测试只更新“当前版本 12 / 当前键 v12 / 当前文件名 v1.5 / 当前包版本 1.5.0 / v1.5 迁移日志”等显式元数据断言；v2/v7/v8/v9/v10/v11 历史夹具原样保留。

### 3.2 架构红线复核

- `src/config/v15Config.ts` 与 `src/gameplay/DungeonSystem.ts` 无 `three` / `window.` / `document.` / `Math.random(`；`DungeonSystem` 加入 `PURE_SYSTEMS`。
- 新逻辑/配置/协调/UI 文件无 `any`（架构测试扫描）。
- `UICoordinator.ts` **649 行**（`split(/\r?\n/).length`），≤650；通过压缩 `isWorldFrozen` / `isDrivingLocked` 与接入行预算达成，未改变营地等既有行为。
- `DungeonEntranceBuilder` 与 `DungeonRenderer` 均提供 `dispose(): void` 与 `disposed` 幂等守卫；入口无 PointLight，室内仅 1 盏提灯 PointLight；独立场景无新增后处理 Pass。
- 新 CSS 无 `url(http…)` / 外链 `@import`，含 `prefers-reduced-motion`；新 UI 无 three、无 window/document 级 keydown/click 监听；新文件未引用外链。
- 未修改 `styles.css`；仅在 `main.ts` 追加 `styles-dungeon.css` 导入。
- 未将回廊纳入/改动既有 100% 探索度或终章解锁条件。

---

## 4. 真实浏览器验收

### 4.1 环境与方法

- 环境：Windows，Node v22.23.2；全局 `@playwright/cli` 捆绑的 Playwright 1.62.0-alpha 驱动 Chromium（`chromium-1255` / `chrome-win64`）；无头，SwiftShader 软件 WebGL。
- 测试目标：**生产构建**（`npm run build` → `npm run preview -- --host 127.0.0.1 --port 4173`），避免开发服务器热更新干扰；桌面视口 1440×900，移动 390×844（`isMobile:true, hasTouch:true`）。
- 脚本：`.qa/qa-flow.mjs`（主流程 24 项断言）、`.qa/qa-extra.mjs`（续玩 / 移动端 / v11 真浏览器迁移 28 项断言）、`.qa/qa-metrics-rich.mjs`（丰富手记截图 + Draw Call 采样）；脚本为 QA 临时工具，交付时清理。
- 截图：`doc/screenshots/` 共 24 张（桌面 17 + 移动 7），由上述生产版脚本生成；`animations: 'disabled'` + 等待稳态。

### 4.2 主流程 QA：24 / 24 通过（0 console error / 0 pageerror）

| 组 | 验证点 | 结果 |
| :--- | :--- | :---: |
| 真实入口 | 标题「启航」→ Debug 传送到前庭 → `.dgn-world-prompt.show` 出现 → 实际按 `F` → 入场层 → 点击「点灯入廊」→ 第 1 层、12/12 灯焰、起点 45、`.dgn-root.open[data-view=exploring]` | 通过 |
| 真实键盘探索 | 用物理按键走到宝箱（4 步）、回声碑（1 新格）、遗珍（3 步）；灯焰 12→8（宝箱）、→7（回声）、→6（遗珍，含海螺 +2 后的 6/14）；每格触发事件卡并用 `F` 关闭；获得回声「倒悬的海图」、遗珍「汐音海螺」（灯焰上限 12→14 并回复 +2） | 通过 |
| 手记 | 探索中按 `K` 打开；鼠标点击四页签分别切换（总览 / 回声 / 遗珍 / 星图）；`K` 关闭回到探索；布局/焦点无异常 | 通过 |
| 祭坛 | 用键盘前往祭坛（途中另一只宝箱让本趟星潮砂 5→8）；祭坛选择第一项「潮汐慷慨」；随后走上阶梯，本趟 base=8；`Esc` 跳过并回原祭坛的完整交互由领域测试与 UI 子任务独立断言覆盖 | 通过 |
| 返航 | 走上阶梯；`Esc` 打开返航确认卡；点击确认「收灯归航」；结算 `base 8 × 1.0 = 8`；`reason=extracted`；结算→手记→`K` 回结算→「回到风屿」回世界；HUD inline display 恢复 | 通过 |
| QA 布置 | `dungeonGrantDebug` 六遗珍 + 五轨道满级 + 350 砂：探索度 19（18 收藏 + 1 已有回声），头衔守灯人；`enterDungeonDebug(12345)` 以 20/20 灯焰（18 星图+2 海螺）开局；潮路罗盘+听潮直觉产生 5 个 ping、2 个已探明未访问格 | 通过 |
| 满配第 1 层 | 依次到宝箱、萤苔、宝箱、祭坛（选「潮汐慷慨」）、守门回声；守门序列 `star,moon,star`：先故意按错，10→9 灯焰、failures+1、progress=0；随后按真实 1/2/3 解出；阶梯恢复后到第 2 层 13/20 | 通过 |
| 第 2 层 | 宝箱→祭坛（选「灯行者」）→潮路罗盘已标出的阶梯；途中经过回声碑/宝箱事件卡；下到第 3 层 8/20 | 通过 |
| 第 3 层 + 星井之心 | 经过宝箱/萤苔补充，到星井之心 `5/20`；最终 5 符文序列 `wave,moon,wave,moon,star`，先按错一次 5→4、failures+1；再全部按对 → 自动通关结算：`reason=cleared`、`base 73 × 1.45 = floor 105.85 = 105`；结算→手记→关闭→回世界 | 通过 |
| 控制台 | 0 条 error、0 条 pageerror；仅 4 条既有 Three.js 警告（3 次 `toNonIndexed` 已非索引 + 1 次 `KHR_parallel_shader_compile` 不支持）；无新增 warning | 通过 |

> 主流程的祭坛三选一选的是列表第 1 项；`Esc` 暂不选择并重进同组、无可用祝福自动 +3 砂、不可用按钮禁用等由 `tests/dungeonSystem.test.ts` 的确定性领域测试与 UI 子任务独立 DOM 验收覆盖。

### 4.3 续玩 / 移动端 / v11 真浏览器迁移 QA：28 / 28 通过

| 组 | 实际验证 | 结果 |
| :--- | :--- | :---: |
| 断点续玩 · 普通 | 满配种子 `20261220`，走到最近祭坛触发待选；刷新页面（reload）→ 标题点「继续航行」→ 自动恢复为 exploring；`seed/floor/playerTile/lantern` 与刷新前一致 | 通过 |
| 断点续玩 · 祭坛 | 刷新后 `pendingAltarTile=25`、`altarOptions=[keen_sense,sand_grace,tide_grace]` 顺序一致；页面有 3 个 `choose-boon` 按钮；点击 `keen_sense` 后仅应用一次，`boons=['keen_sense']` | 通过 |
| 断点续玩 · 试炼 | 走到守门回声，等待输入阶段后提交第 1 枚符文（progress=1，序列 `moon,star,moon`）；刷新并继续 → 试炼仍在同格、同序列、progress=1；等待重播后继续用物理 `Digit2/3/2` 解出，试炼消失 | 通过 |
| 移动端 · 入口/探索 | 390×844：入场面板 x=11,y=28,w=368,h=812；探索无横向溢出（document/body overflow 0）；有 4 个可点相邻移动按钮；真实触控点击后 `playerTile 45→44` | 通过 |
| 移动端 · 手记 | 四页签点击；总览/星图面板 x=8,y=10,w=374,h=824 完全在视口内；无横向溢出；手记内 `.dgn-j-close` 可关闭回探索 | 通过 |
| 移动端 · 星图购买 | `dungeonGrantDebug({sand:60})` 后打开星图，有 5 个可点购买按钮；点击「长明灯芯」→ 等级 0→1、砂 60→50；反馈条显示「✓ 星图点亮 · 长明灯芯 Lv.1 · 开局灯焰上限 +2」 | 通过 |
| v11 真浏览器迁移 | 预置 `windisle_drift_save_v11`（version 11、day 12、coins 987、turnip seeds 9、dewberry 作物、sweetfish 图鉴、7 条钓鱼、2 封瓶信、companion xp 120 dew 路径、homestead xp 420 / chapter_1 / first_sprout / claimedLevels[2,3]、onboarding 完成）→ 加载后 title 显示「继续航行」且 `v02Debug.save.version=12`；coins=987、day=12、turnip=9、sweetfish 保留、companionXp=120、homesteadXp=420、chapter_1 保留、onboarding 完成保留；dungeon 默认（sand 0、activeRun null）；v12 键写入、v11 旧键保留 | 通过 |
| 控制台 | 桌面续玩、移动端、迁移三段全程 0 error / 0 pageerror | 通过 |

> 真实浏览器 v11 迁移第一次运行的自制夹具用了不存在的章节/徽章 id（`first_hearth`/`first_green`），清洗器正确丢弃后 HomesteadProgressSystem 自动补发第一章奖励（coins+120、xp+120），因此 QA 断言失败；改为有效的 `chapter_1` / `first_sprout` 后全部通过。此为 QA 夹具问题，不是迁移缺陷。

### 4.4 性能采样（生产版，SwiftShader，1440×900）

| 项目 | 实测 |
| :--- | :--- |
| 世界入口（含世界场景整体） | 启航后前庭画面可正常渲染；入口新增合并网格/门环/光点/铭牌/水镜约 10 draw calls（低画质 8），无新增 PointLight |
| 回廊第 1 层 · 开局（仅起点） | **43 draw calls**，约 **54,897 triangles**（`v02Debug.worldInfo`，经 Composer 后处理链） |
| 回廊第 1 层 · 探明 24 格 | 峰值 **89 draw calls**，约 **59,757 triangles**；仍在 ≤90 目标内 |
| 满探 49 格（静态场景遍历，非浏览器） | 约 118 draw calls / 56.5k triangles（第 2 层 112、第 3 层含星点更多）；为已知上限偏差，见 §6 |
| 静态实例上传 | 仅发现新格时写 `instanceMatrix`（0.42s reveal 结束后停止）；稳态不逐帧上传（实现者单测验证 `instanceMatrix.version` 不变） |
| 动画/其它 | 稳态仅更新玩家、提灯、门环、浮尘等少量 transform/材质；不每帧 `new THREE.*`；单层切换重建并 dispose 旧层 |
| 存档快照 | 三层 × 49 格 + 元数据 JSON 约几十 KB 量级；读取/导入清洗一次，行动时仅 `save.touch()` 节流写盘 |

### 4.5 交付截图（24 张）

桌面 1440×900：

| 文件 | 内容 |
| :--- | :--- |
| [`v1.5-01-entrance.png`](./screenshots/v1.5-01-entrance.png) | 世界入口：潮汐台地「沉眠回廊」拱门、光门、石灯与海鸥号；前庭 F 提示 |
| [`v1.5-02-entry.png`](./screenshots/v1.5-02-entry.png) | 入场准备层：本次提灯、守灯人的字条、点灯入廊 |
| [`v1.5-03-exploring.png`](./screenshots/v1.5-03-exploring.png) | 第 1 层探索：已探明 9 格、遗珍「汐音海螺」、灯焰 6/14 |
| [`v1.5-04-event-treasure.png`](./screenshots/v1.5-04-event-treasure.png) | 发现事件卡：打开潮纹宝箱 + 星潮砂 |
| [`v1.5-05-event-relic.png`](./screenshots/v1.5-05-event-relic.png) | 发现事件卡：寻回遗珍「汐音海螺」并立即 +2 灯焰 |
| [`v1.5-06-altar.png`](./screenshots/v1.5-06-altar.png) | 回声祭坛三选一 |
| [`v1.5-07-trial-guardian.png`](./screenshots/v1.5-07-trial-guardian.png) | 守门回声试炼（3 符文输入阶段；左侧地图标图/探索状态） |
| [`v1.5-08-trial-heart.png`](./screenshots/v1.5-08-trial-heart.png) | 星井之心 5 符文终局试炼 + 星井光柱 |
| [`v1.5-09-stairs.png`](./screenshots/v1.5-09-stairs.png) | 潮汐阶梯单程卡（灯焰恢复 +4）与已获祝福 |
| [`v1.5-10-floor2.png`](./screenshots/v1.5-10-floor2.png) | 第 2 层根须书库（绿金主题、进场 13/20） |
| [`v1.5-11-floor3.png`](./screenshots/v1.5-11-floor3.png) | 第 3 层星井深处（靛紫星点主题、进场 8/20） |
| [`v1.5-12-summary.png`](./screenshots/v1.5-12-summary.png) | 通关结算：base 73 ×1.45 = +105，探索度 20/27，余额 455 |
| [`v1.5-13-journal-overview.png`](./screenshots/v1.5-13-journal-overview.png) | 回廊手记总览（真实通关后统计：48 步、2 趟、1 通关、8 宝箱、2 守卫等） |
| [`v1.5-14-journal-relics.png`](./screenshots/v1.5-14-journal-relics.png) | 遗珍页（5/6 已得、1 未得；QA 布置展示态） |
| [`v1.5-15-journal-lore.png`](./screenshots/v1.5-15-journal-lore.png) | 回声页（7/9，第一段展开全文；QA 布置展示态） |
| [`v1.5-16-journal-starmap.png`](./screenshots/v1.5-16-journal-starmap.png) | 星图页（10/12、满级/未满足/还差 4 砂等状态；QA 布置展示态） |
| [`v1.5-17-world-after-run.png`](./screenshots/v1.5-17-world-after-run.png) | 结算回到世界：车辆仍在入口前庭，HUD 恢复 |

移动端 390×844：

| 文件 | 内容 |
| :--- | :--- |
| [`v1.5-mobile-00-entrance.png`](./screenshots/v1.5-mobile-00-entrance.png) | 移动端入口前庭 |
| [`v1.5-mobile-01-entry.png`](./screenshots/v1.5-mobile-01-entry.png) | 移动端入场准备层 |
| [`v1.5-mobile-02-exploring.png`](./screenshots/v1.5-mobile-02-exploring.png) | 移动端探索：紧凑顶栏、可折叠地图、右侧方向垫、底部抽屉 |
| [`v1.5-mobile-03-journal-overview.png`](./screenshots/v1.5-mobile-03-journal-overview.png) | 移动端手记总览 |
| [`v1.5-mobile-04-journal-starmap.png`](./screenshots/v1.5-mobile-04-journal-starmap.png) | 移动端星图页 |
| [`v1.5-mobile-05-journal-relics.png`](./screenshots/v1.5-mobile-05-journal-relics.png) | 移动端遗珍页 |
| [`v1.5-mobile-06-summary.png`](./screenshots/v1.5-mobile-06-summary.png) | 移动端远征结算 |

> 展示态说明：`v1.5-14/15/16` 使用 `dungeonGrantDebug` 布置中后期收藏/等级以便在一张图中呈现多种状态；`v1.5-13/12/17` 来自真实完整通关流程的统计与数值。所有截图无 `_qa` 临时文件。

---

## 5. 与设计文档的一致性

### 5.1 按文档落地的关键数值

- 灯焰基础 12；首次进未访问格 −1，回访 0；萤苔 +3；翻层 +2；基础宝箱 3/5/7；回声 +2；守门 4/6/8；星井之心 16；祭坛无可用 +3；寻珍直觉无目标 +2；所有恢复/奖励夹紧。
- 遗珍 6、回声 9、祝福 6、星图 5 轨道 12 级；最终价格 10/24/48、10/24/48、16/36、12/28、12/28，总价 **296**；返航倍率 `1 + 0.10×星图星砂锦囊等级 + 0.15×遗珍星砂锦囊`；头衔阈值 `[0,4,10,17,23,27]`、探索度满分 27。
- 入口坐标 `(-50,-6)` / 前庭 `(-50,-2.2)` / 交互点 `(-50,-3.4)` 半径 3.4m / 区域半径 14m / 快速旅行解锁半径 28，与 `v15Config.ts`、布局测试与实机截图一致。

### 5.2 实施期间作出的调整（已同步回文档/代码）

| 调整 | 原因 | 同步位置 |
| :--- | :--- | :--- |
| 星图最终定价定为总价 296（10/24/48、16/36、12/28 等） | 使标准模型约 5 趟毕业，落在 4–6 趟目标 | `v15Config.ts`、`doc/03`、`doc/06`、`doc/07`、README |
| 生成器：遗珍槽无未拥有遗珍时改为额外宝箱；回声槽无未收集时保持空室 | 中后期不重复发收藏、仍给奖励 | `v15Config.ts`、`doc/02`、`doc/07` |
| 活动远征快照额外保存 `bestFloorAtStart` / `explorationAtStart` | 结算卡需显示“刷新最深层”与“探索度变化”；仍为纯数据、可清洗 | `v15Config.ts` 类型与 `sanitizeDungeonRun`；`DungeonSystem`；文档字段清单外增量 |
| 3D 可见性：`discovered` 只显示平台/迷雾；`visited` 才显示道具；`ping` 不出现在 3D | 与地图 `?` 语义一致、避免剧透 | `doc/02` 已修订、`DungeonRenderer` |
| 未知地图格不渲染通道边，aria-label 写「通道未知」 | 首轮实机发现全图通道线泄露迷雾，已修复并重新截图 | `DungeonExploreUI.ts`、`doc/05` 语义 |
| 回廊层/手记打开时隐藏 `.hud`、`.onboarding-pill`、`.onboarding-hint`、`.touch-ui` | 首轮实机发现世界 HUD 与新手提示透出遮挡方向垫和卡面，已修复并重跑 QA | `HudOverlay.setDungeonMode`、`DungeonActions.refreshHud`、`styles-dungeon.css` `body.dgn-active` |
| 入口增加 2 盏石灯、1 个矮石墩的碰撞圆 | 防止车辆穿过门口小景，到达点与交互点仍有净空 | `DungeonEntranceBuilder`、`tests/dungeonLayout.test.ts`；`doc/04` 记录补充 |
| 标准手柄 D-pad 映射 ArrowUp/Down/Left/Right | 让手柄也可逐格移动与操作页签（原有手柄只映射 E/F/G 等） | `InputManager.ts` 一行映射；无旧行为影响 |
| `trial_hit` 音效按 wave→moon→star 循环轮转，而非严格对应当前按下的符文 | `dungeon:sfx` 载荷仅带 kind；战役与试炼判定完全由 `DungeonSystem` 负责，音色仅作节奏反馈 | 见 §6 已知限制；若后续需要精确音高可扩事件载荷的 `runeIndex` |
| 回廊手记 `J`/`G` 不加页签，另设 `K` | 保护既有手账职责与 `UICoordinator` 行预算 | 全篇一致 |

### 5.3 文档包位置

- 对用户承诺的完整产品文档包位于仓库根 **`doc/`**（单数）：[README](./README.md)、`01`–`08` 八份文档与本报告、`screenshots/` 24 张截图。
- 历史 v0.1–v1.4 文档仍在 `docs/`，未改动。
- 根 [`README.md`](../README.md) 已更新 v1.5 标题、顶部摘要、快速开始存档键 `windisle_drift_save_v12`/K 键、完整 v1.5 章节与测试计数。

---

## 6. 已知限制与后续建议

1. **满探 49 格的 Draw Call 上限**：常规探索（24 格）实测峰值 89，符合 ≤90 设计目标；若单层 49 格全部访问/已发现道具全部可见，静态估算约 112–118 draw calls（第三层星点多时更高）。因现有地图设计单趟通常不探完 49 格，本次保留该余量；后续若希望严格全探 ≤90，可合并空室静态装饰、减少每格独立道具 Mesh 数或提高低画质背景合并。
2. **手柄移动**：D-pad 已可按格移动；左摇杆在回廊内不映射网格方向，且 D-pad 长按不会触发连走（一次一按）——键盘与触屏支持长按连走。若后续要完整手柄体验，可在 `InputManager` 增加 held 状态映射与 dungeon 专用连走轮询。
3. **音效 `trial_hit` 音高轮转**：不是对应实际符文；对玩法无任何影响，RePlay/胜负完全由确定性逻辑决定。
4. **QA 布置截图**：`v1.5-14/15/16` 的收藏/星图级别用 `dungeonGrantDebug` 布置，所以总览足迹未在这些截图展示；真实通关截图 `v1.5-13` 展示实际统计。`dungeonGrantDebug` 仅通过 `__windisle` Debug 接口暴露，不在正常 UI 中出现。
5. **回廊内 `N`/`M` 键不响应**：为了不穿透世界热键，探索层吞掉这些键；玩家可在进入前/回廊手记打开前后（手记外）或世界中调整音乐与静音；`SoundscapeEngine` 音效仍受全局静音/音量控制。这是有意取舍，已写入 doc/05。
6. **无日结/每日刷新**：回廊没有每日任务或限时，星图点满后星潮砂只作展示累积；这是符合“无打卡”定位的设计选择，不是遗漏。
7. **内容规模**：三层、9 段回声与 6 件遗珍是本次范围；更多层/更多祝福可作为后续版本扩展。生成器与祝福表已按数据驱动，便于增加内容而不改 UI 逻辑（但需同步测试与文档）。
8. **未做浏览器端完整旧版存档导入 UI 测试**：v11 localStorage 自动迁移、导入流水线、文件名校验与 v2–v11 迁移由 241 条测试与一次真浏览器 v11 localStorage 迁移验证；标题「导入存档」文件选择器的拖拽/系统文件交互未额外自动化（沿用 v1.0 UI 原逻辑未变）。
9. **`DungeonRunner` 光效依赖后处理链**：回廊经 `Engine.renderExternal` 使用 Composer；若未来某平台不支持，可回退 `DungeonRenderer.render(renderer)` 直接渲染（已提供），会失去 Bloom/ColorGrade，不影响可玩性。

---

## 7. 关键交付文件

- 文档：[`doc/README.md`](./README.md)、[`doc/01` 设计总纲](./01_设计总纲.md)、[`02` 玩法](./02_回廊探索玩法.md)、[`03` 成长](./03_回响成长_遗珍星图与图鉴.md)、[`04` 内容](./04_内容图鉴与叙事.md)、[`05` 体验](./05_体验设计_界面_反馈与无障碍.md)、[`06` 技术](./06_技术设计_架构_数据与存档.md)、[`07` 数值](./07_数值平衡_成长节奏与经济.md)、[`08` 路线与验收](./08_实施路线与验收清单.md)
- 新代码：`src/config/v15Config.ts`、`src/gameplay/DungeonSystem.ts`、`src/world/DungeonEntranceBuilder.ts`、`src/world/DungeonRenderer.ts`、`src/ui/DungeonExploreUI.ts`、`src/ui/DungeonJournalUI.ts`、`src/coordinators/DungeonActions.ts`、`src/styles-dungeon.css`
- 新测试：`tests/v15Config.test.ts`、`tests/dungeonSystem.test.ts`、`tests/dungeonLayout.test.ts`
- 截图：[`doc/screenshots/`](./screenshots/)

---

## 8. 交付结论

v1.5 已按先冻结的完整产品文档包完成实现，并在最终工作树通过 `npm run typecheck`、`npm run test`（241/241，22 文件）与 `npm run build` 三条门禁；真实浏览器（1440×900 / 390×844）两套 QA 共 52 项断言全部通过，保存了 24 张交付截图。核心目标——让风屿拥有可反复探索、有取舍但无失败惩罚、有长期成长与完整续玩保障的地下城区域——已交付。
