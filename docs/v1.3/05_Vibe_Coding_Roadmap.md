# 05 · v1.3 实施路线（P13.1 → P13.5）

> 每个阶段结束前均执行 `npm run typecheck` → `npm run test` → `npm run build`。

## P13.1 · 配置地基与文档

- 新增 `src/config/v13Config.ts`（`DRIVE_FEEL`、`TOWN_SQUARE`、`TOWN_LAYOUT`、`TOWN_RESIDENT_SPOTS`、`isInsideTownPaved` 单一纯数据源）。
- 扩展 `RegionId`、`REGION_LABEL/POETIC`、`ROADS`、`FAST_TRAVEL_SPOTS`。
- 扩展 `TerrainSampler` 小镇圆角台地与区域判定；确认农庄台地回归测试全部通过。

## P13.2 · 晴昼去灰白与美术参数

- 重调 `palettes.ts` 的 `NOON`、`v11ArtConfig.ts` 时段参数，新增 `contrast/vibrance`。
- `ColorGradePass` 增加 `uVibrance` 并保留旧共享 uniform；`SkyAndWeather` 同步写入 `uContrast/uVibrance`。
- 调整 Bloom 默认值与纸纹默认值；`DEBUG_TUNING.bloomStrength = 0.13`。

## P13.3 · 抖动治理与操作手感

- 新增 `src/vehicle/vehicleInterpolation.ts` 纯插值模块；`GameLoop` 暴露 `alpha`；`AmphibiousPhysics` 保存快照并提供 `getRenderState(alpha)`。
- `App.renderFrame` / `GameplayCoordinator.update` / `WorldCoordinator.update` 使用渲染态驱动视觉。
- `SkyAndWeather` 阴影焦点改为光空间纹素对齐。
- 重调 `vehicleConfig.ts` 与 `AmphibiousPhysics`（转向斜坡、高速限幅、油门渐进、跳跃缓冲、漂移、滑翔落地、姿态平滑）。
- `GullVehicleModel` 与 `CameraRig` 去高频抖动、平滑航向/速度；`InputManager` 手柄曲线优化。

## P13.4 · 晴风小镇与四位新居民

- 新增 `TownBuilder.ts` + `ProceduralSignTexture.makeTownSignAtlasTexture()`；接入 `WorldCoordinator`、`ShadowCasterSystem`、`GameplayCoordinator`、`SoundscapeEngine`。
- 扩展 `NPCId`、`NPC_DEFS`、`NPC_RESIDENTS`、`portraitUrl`，新增 4 个 SVG 立绘文件、4 个 NPC 程序化模型、对话数据、农场档案、串门台词。
- 扩展 `SaveManager` 的居民列表来源与无损迁移；`EconomySystem` 订单池与 3 心回礼扩展至 9 位居民。
- 更新 `WorldMapUI` 小镇标记与区域映射、`TravelJournalUI` 人物志计数与文案、标题/加载页版本。

## P13.5 · 测试、文档与交付

- 新增 `tests/vehicleFeel.test.ts`（8 条）、`tests/town.test.ts`（12 条），更新 `tests/architecture.test.ts`（追加 6 条 v1.3 红线，共 121 条 / 16 文件）。
- 更新 `README.md`、`index.html`、`package.json` 版本至 `1.3.0`，补齐 `docs/v1.3/RELEASE_REPORT_v1.3.md` 与两张实机截图。
- 运行三条门禁命令并记录结果；使用本地 dev server + Chromium 完成小镇、夜景、NPC 对话/立绘、人物志、地图、钟楼与驾驶冒烟检查。
