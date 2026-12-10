# 《风屿晴航》Windisle Drift v1.0.0 Gold Master 发布报告

> 发布日期：2026-12-10  
> 基线：v0.9.0（`1662974`）  
> 主题：零穿模 · 顺手经营 · 完整仪式感

## 1. 发版门禁

| 命令 | 结果 |
| :--- | :--- |
| `npm run typecheck` | 零报错 |
| `npm run test` | **81 条**纯 Node Vitest 用例全绿 |
| `npm run build` | 零错误，Vite 生产构建成功 |

新增 / 更新测试：

- `tests/terrainPlateau.test.ts`：24 块农田极差、真实小屋与文档前坪四角、锚点坡度、过渡带 1m 平滑。
- `tests/layoutClearance.test.ts`：8 锚点距农田 ≥ 2.0m、互距 ≥ 3.0m、工坊到入口 < 6.5m、WEST 锚点西侧、设施不侵入围栏。
- `tests/onboarding.test.ts`：乱序完成、事件幂等、跳过、25m 航行/滑翔距离、老存档自动完成、100G 只发一次。
- `tests/savePortability.test.ts`：JSON 往返、v08/v09 导入迁移、损坏 / 负数 / 类型错误防御、备份文件名。
- `tests/saveManager.test.ts`：v02/v07/v08/v09 → v10 无损迁移、老玩家免打扰、5 枚邮票解锁终章、v10 引导进度跨刷新保留、导入回滚。
- `tests/architecture.test.ts`：gameplay 零 Three/DOM、`UICoordinator <= 650`、5 个 3D Builder/Renderer + FinaleTourController 均含 `dispose()`、v10 存储键权威。

## 2. 完成内容

### 2.1 地形与建模

- 农庄 / 小红屋共享平滑椭圆台地，中心自然标高在 `TerrainSampler` 构造时缓存；过渡带加入 5 点低通，避免 1m 台阶。
- 新增 `getFootprintMinHeight()`，观景亭、小红屋、龙猫车站均以最低脚印点向下延展承重石裙。
- 水井双坡人字顶、出货箱单盖 + 四脚 + 后沿铰链、围栏逐段贴坡、休憩牌父组摆动、双杆彩旗垂链、风车轴套前移、车站接触影外移、溪流石半埋。

### 2.2 黄金三角布局

- 农田 `(31.5, 10.0)`；工坊 `(19.6, 6.6)`；水井 `(22.2, 5.2)`；出货箱 `(22.2, 13.8)`；门牌、休憩牌、稻草人同步微调。
- 8 个庭院锚点外扩到净空坐标，`WEST_DECOR_ANCHOR_IDS` 语义保持，旧存档无需重摆。
- 单个 `InstancedMesh` 的 28 块石板铺出 Y 字形小径。

### 2.3 显存与光照

- `DecorBuilder` 延迟实例化，常规游玩只为已摆放槽位建立模型。
- 石灯笼 PointLight 固定 3 盏动态池，按与「海鸥号」的距离节流排序；其余灯笼保留发光芯 + 加法光晕。
- 新增 `disposeObject3D()`；`FarmBuilder`、`DecorBuilder`、`LandmarksBuilder`、`CropRenderer`、`FishingRodRenderer`、`FinaleTourController` 均幂等释放。
- 萤火虫共享 `SphereGeometry / Material`，仅在放置月光水母小石盆时创建。

### 2.4 1.0 仪式感

- 实时 3D 标题首屏 `TitleOverlay`，v1.0 徽标、启航/继续航行、导入存档，0.35s 淡出 + 1.4s 推镜。
- `OnboardingSystem` + `OnboardingPill` 3 步无字引导，可跳过，100G 幂等奖励，老玩家自动完成。
- 手账设置页「存档备份与恢复」：导出格式化 JSON、导入严格校验 + v08/v09 迁移、二次确认重置；首次启动按设备自动选画质。
- 集齐 5 枚邮票解锁 `FinaleTourController` + `FinaleOverlay`：30 秒 CatmullRom 环岛日落、四段地标、明信片轮播与 1.0 致谢，ESC / 按钮无损中断。

### 2.5 存档

- `SaveDataV10 = SaveDataV09 + onboarding + finale`，存档键 `windisle_drift_save_v10`。
- v02 → … → v09 全链无损迁移；老玩家 `onboarding.completed/rewardClaimed = true`；5 枚邮票自动 `finale.unlocked = true`。
- JSON 导入失败绝不覆盖内存存档。

## 3. 架构指标

| 指标 | 结果 |
| :--- | :--- |
| `src/coordinators/UICoordinator.ts` | 648 行（≤ 650） |
| `src/gameplay/` Three/DOM 依赖 | 0 |
| 外部 CDN / 外链资源 | 0 |
| 纯 Node 测试 | 81 条 |
| 版本号 | `1.0.0` |

## 4. 发布命令

```bash
git status
npm run typecheck && npm run test && npm run build
git tag -a v1.0.0 -m "Windisle Drift v1.0.0 Gold Master"
git push origin main --tags
```
