# 03 — 架构重构：拆分 931 行 `App.ts`、空间网格与分帧异步启动

## 1. 将 `src/App.ts` 拆分为三大轻量协调器

目前 `src/App.ts`（931 行）承担了所有子系统的构建、逐帧调度与事件桥接。建议在 `src/coordinators/` 下拆分为 3 个职责单一的模块，让 `App.ts` 回归 `< 220` 行的清爽入口：

```text
src/
├── App.ts                              # (< 220行) 负责生命周期、异步启动流程与三大协调器串联
└── coordinators/
    ├── WorldCoordinator.ts             # 管理地形、海面、天空、天气、草/花、地标、细节、电车、暖气流、浮空岛、小动物
    ├── GameplayCoordinator.ts          # 管理载具物理/模型/VFX、NPC、风铃信标、运货委托、涂装、星屑、光环挑战、明信片与存档
    └── UICoordinator.ts                # 管理 TitleScreen、HudOverlay、DialogueUI、TravelJournalUI、PhotoModeUI、TouchControls、WorldMapUI、DebugPanel
```

- **依赖注入原则**：三大协调器通过构造函数接收共享的 `{ engine, eventBus, terrain, water, input, saveManager }` 上下文对象（`AppContext`），彻底消除循环引用。

---

## 2. 静态障碍物空间哈希网格（`src/utils/SpatialGrid.ts`）

替代 `AmphibiousPhysics.ts` 中对静态圆柱障碍物的全量数组遍历：
- 将 `520m × 520m` 世界划分为 `16m × 16m` 的二维网格桶（`Map<number, Obstacle[]>`，键由 `(cx << 16) | (cz & 0xffff)` 编码，零字符串分配）。
- 初始化时将所有建筑、古樟树、电线杆、石柱注册进对应网格；
- 每帧碰撞检测仅查询载具所在格及周围 8 邻格（`3×3` 共 9 格），无论未来场景物件增加到 500 还是 2,000 个，单帧碰撞检测耗时恒定 $O(1)$、零 GC！

---

## 3. 分帧异步启动流水线 + 吉卜力加载进度条

解决 `new App()` 同步阻塞主线程数秒的问题：
1. 在 `index.html` 中将加载画面升级为极简暖米色水彩风格，包含一条细长进度条与诗意文案提示。
2. 将初始化拆分为 5 个可 `await yieldFrame()`（`new Promise(r => requestAnimationFrame(r))`）的清晰步骤：
   - `15%`：*「勾勒晴风列岛与雪山轮廓…」*（`TerrainSampler` + `TerrainMeshBuilder` + `OceanAndCreekSystem`）
   - `40%`：*「播撒草浪、野花与云朵…」*（`GrassSystem` + `FlowerSeaSystem` + `SkyAndWeather`）
   - `65%`：*「建造林间车站、浅海铁轨与天空浮石…」*（`LandmarksBuilder` + `SceneDetailsBuilder` + `SkyIslandBuilder` + `SeaTramSystem`）
   - `85%`：*「唤醒五位岛屿居民与海鸥号…」*（`Vehicle` + `NPCSystem` + `Gameplay` + `Audio`）
   - `100%`：*「点亮夏日晴空…」*（调用 `await renderer.compileAsync(scene, camera)` 预编译全部 Shader，消除进入游戏后的首次卡顿！）
3. 保持 `window.__bootMs` 记录完整加载耗时，加载完成瞬间丝滑淡出进入 `TitleScreen` 3D 巡航画面。

---

## 4. `vite.config.ts` 生产分包优化

在 `vite.config.ts` 中新增 `manualChunks`，将体积庞大的 `three` 独立拆包缓存，后续每次你更新玩法/UI 代码，玩家无需重新下载 600KB+ 的 Three.js 核心库：

```typescript
build: {
  target: 'es2022',
  chunkSizeWarningLimit: 900,
  rollupOptions: {
    output: {
      manualChunks: {
        'vendor-three': ['three'],
        'vendor-gui': ['lil-gui'],
      },
    },
  },
}
```
