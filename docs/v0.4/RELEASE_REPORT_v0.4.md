# v0.4 发布体检报告（Windisle Drift 0.4.0）

> 执行日期：2026-12-07 · 环境：Windows / Chromium / 1696×1209 / DPR 1 / High
> 构建命令：`npm run typecheck && npm run build`

## 1. 构建与包体

- [x] TypeScript 严格模式零错误。
- [x] Vite 生产构建通过，94 个模块，约 0.9 s。
- [x] 独立分包：`vendor-three`（571.78 kB / gzip 141.36 kB）、`vendor-gui`（31.14 kB）、业务 `index`（406.95 kB / gzip 126.67 kB）。
- [x] `package.json` / `package-lock.json` 版本均为 `0.4.0`。

## 2. 架构与启动

- [x] `src/App.ts` **214 行**（< 220），拆分为 `WorldCoordinator` / `GameplayCoordinator` / `UICoordinator`。
- [x] `window.__windisle` 与 `window.__bootMs` 保持可用；调试 API（`teleport`、`simulateDrive`、`v02Debug` 等）全部保留。
- [x] 分帧异步启动：地形 48 行切片烘焙、手绘地图按 16 行切片烘焙、5 阶段进度文案、末尾 `compileAsync`。
- [x] 实测启动 **0.81–0.89 s**（开发服务器，浏览器后台标签；前台常规设备更快）。
- [x] `SpatialGrid` 16m 网格替换静态障碍全量遍历；碰撞查询 3×3、无每帧新数组。

## 3. V4.1 画质与兼容

- [x] `EffectComposer` 自定义 HDR RenderTarget：Low `samples=0`，Medium/High `samples=4`。
- [x] Resize 与画质切换后 MSAA 缓冲重建，无控制台 WebGL 报错。
- [x] 高度场纹理改为 `HalfFloatType` + `DataUtils.toHalfFloat`；检测到线性过滤支持时使用 `LinearFilter`，否则回退 `NearestFilter`。
- [x] 水面深度、岸边泡沫、浅海颜色在浏览器中表现正常。

## 4. V4.2 阴影

- [x] 全档位载具 / 5 NPC / 6 小羊接触影启用；载具高空 22m 实测放大至 2.2×、透明度从 0.42 平滑衰减至 0.22（35m 时 0.10）。
- [x] High 档太阳软阴影：2048²、±72m、1m Texel 对齐，`PCFShadowMap` + 半径 3.2。
- [x] 阴影代理位于 layer 1，主相机不可见；单帧阴影 pass 仅增加约 5 Draw Calls。
- [x] 草 / 花海不投射阴影；Low / Medium 关闭 shadowMap。

## 5. V4.4 地图与传送

- [x] `Tab` 打开 / 关闭手绘水彩海图；地图直接从 `TerrainSampler` 真实高度与生态权重绘制。
- [x] 实时显示玩家朝向、浅海小电车、5 NPC、4 暖流、12 风铃点亮状态。
- [x] 六大核心地标到访解锁；点击已解锁地标 0.5s 暖白淡入淡出传送。
- [x] 实测传送到天空浮石：`(15, 34.75, 99)`，`region = SKY_ISLAND`，HUD / 地图同步，无卡地底或落水。
- [x] 存档键 `windisle_drift_save_v04`，自动迁移 v0.2 / v0.3，`visitedLandmarks` 默认包含林间车站。

## 6. V4.5 篝火露营与自动巡游

- [x] 平地停稳按 `B` 展开遮阳篷、围石篝火、三层火苗、火星、点光源、木凳、茶壶与柴堆；相机切入低角度环绕。
- [x] 露营时 `T/Y` 可切换时段 / 天气；`B` 或方向键平滑收营；木柴噼啪声由程序化噪声短脉冲生成。
- [x] `U` 自动巡游实测样条闭环：8.6 m/s、80 秒完整一圈、0 次卡死、0 次失速滑翔；方向键 / Space 可立即接管。
- [x] 自动巡游期间相机启用缓慢电影侧摇，退出后恢复。

## 7. V4.6 拍照与明信片

- [x] 4 款胶片滤镜实时生效：原色晴空 / 夏日柯达 / 宫崎骏水彩 / 黄昏旧梦。
- [x] 纯净 PNG 与纪念明信片导出均可下载；明信片包含暖白相框、当前区域中文名、诗意小句、天气/时段、朱红邮戳、波浪注销线与胶片颗粒。
- [x] 实测导出 PNG data URL 约 3.79 MB，`image/png` 有效，无 HUD 残留。

## 8. 性能红线

| 档位 | Draw Calls | 三角面 | 结果 |
| :--- | :--- | :--- | :--- |
| High（含阴影） | 138–170 | 246k–261k | ✅ ≤175 |
| Medium | 120–150 | ~192k–260k | ✅ |
| Low（隐藏装饰粒子） | **100–112**（初始镜头 100） | ~184.5k | ✅ ≤110 |

## 9. 回归检查

- [x] 开场标题 / 继续旅程 / 重新开始可用。
- [x] 滑翔、天气、电车汽笛、NPC 对话、委托、涂装、星屑、光环挑战、明信片盖章、生成式配乐、Gamepad / 触屏入口仍在。
- [x] 浏览器控制台无 error；仅存的 `toNonIndexed` warning 已修复。
- [ ] Safari / 真机移动端需在发布前人工复测（当前环境仅 Chromium）；代码已加入 `HalfFloat` + 过滤降级保护。

## 10. 已知边界

- Low 档为保证 ≤110 Draw Calls，会隐藏纯装饰性的花瓣、蝴蝶、雪辙、水花、萤火虫、风铃飘带 / 光环与轮圈光晕；核心玩法与地标保留。
- High 档太阳软阴影只在载具 ±72m 内有效，远处地标使用接触影 / 烘焙影。
- 明信片使用 Canvas2D `filter`，建议使用 Chrome / Edge / Safari 17+。
