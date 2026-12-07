# 04 — 技术架构、数据契约与连续大陆地形生成 (v2.0)

## 1. 推荐项目目录结构

```text
windisle-drift/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── AGENTS.md
├── docs/                          # 本套设计文档
└── src/
    ├── main.ts                    # 入口：初始化 App、绑定 DOM 与首次交互解锁音频
    ├── config/
    │   ├── worldConfig.ts         # 连续大陆地形参数、乡间土路/溪流样条点、唯一孤岛与12座信标坐标
    │   ├── vehicleConfig.ts       # 两栖与雪地物理参数（速度、阻尼、浮力、转向、弹簧系数）
    │   └── palettes.ts            # 四时段（Dawn/Noon/Golden/Night）精确 Hex 色板（含雪山亮暗色）
    ├── core/
    │   ├── Engine.ts              # Renderer、Scene、Camera、EffectComposer 与 Resize 管理
    │   ├── GameLoop.ts            # 固定步长(1/60s)物理累加器 + 变步长渲染循环
    │   ├── InputManager.ts        # 键盘、鼠标拖拽与触屏状态聚合
    │   ├── EventBus.ts            # 轻量类型安全事件总线（解耦物理、音效、粒子与 UI）
    │   └── CameraRig.ts           # 弹簧跟随相机、多视角切换与自由拍照相机
    ├── world/
    │   ├── TerrainSampler.ts      # 连续大陆+溪谷+唯一孤岛高度场、BiomeWeights 与 Heightmap 烘培
    │   ├── WaterSampler.ts        # 确定性 3 波叠加海浪公式（供物理浮力与 Shader 共享）
    │   ├── TerrainMeshBuilder.ts  # 高精度连续地形网格（含生态权重顶点属性）+ 静态碰撞表
    │   ├── OceanAndCreekSystem.ts # 风格化海面网格 + 林雾溪谷倾斜溪流水带
    │   ├── SkyAndWeather.ts       # 渐变天空球、太阳/月亮轨道、蓬松积云群与四时段插值
    │   ├── GrassSystem.ts         # 25,000 株生态感知 InstancedMesh 风吹交互草地
    │   ├── FlowerSeaSystem.ts     # 12,000 簇漫山花海 InstancedMesh（分色带+载具压弯）
    │   ├── LandmarksBuilder.ts    # 龙猫风林间车站、古樟树、花海风车、雪山针叶林与观雪亭、孤岛灯塔
    │   ├── BeaconSystem.ts        # 12 座风铃信标渲染、共鸣判定与收集进度管理
    │   └── AmbientLife.ts         # 盘旋海鸥、花海飘瓣、雪山飞雪、烟囱炊烟与夜晚萤火虫
    ├── vehicle/
    │   ├── GullVehicleModel.ts    # 「海鸥号」程序化 Three.js Group 组装与变形动画驱动
    │   ├── AmphibiousPhysics.ts   # 水陆三态状态机、雪地轻漂移、四点浮力与边界软海流
    │   └── VehicleVFX.ts          # 尘土/花瓣/雪雾/水花环/V形尾迹与鸣笛声波环
    ├── shaders/
    │   ├── terrainBiomeShader.ts  # 连续生态权重融合（沙滩/土路/草地/花海/岩石/雪山）+ 三段卡通光照
    │   ├── waterShader.ts         # 风格化分层海面、溪流滚动与岸边泡沫 Shader
    │   ├── grassShader.ts         # 风浪涌动 + 载具压弯交互草地 Shader
    │   ├── flowerShader.ts        # 分色带彩色花海 + 同频风浪与载具分开 Shader
    │   ├── skyShader.ts           # 渐变天空、太阳光晕与繁星 Shader
    │   └── cloudShader.ts         # 蓬松积云背光柔化 Shader
    ├── audio/
    │   └── SoundscapeEngine.ts    # 100% Web Audio API 分区动态声景、载具音效与五声音阶风铃
    └── ui/
        ├── HudOverlay.ts          # 极简罗盘、区域名淡入提示、形态/速度计与按键说明
        ├── PhotoModeUI.ts         # 拍照模式控制条、宽屏遮幅与 PNG 截图导出
        └── DebugPanel.ts          # lil-gui 开发者实时调参面板（~ 键切换）
```

---

## 2. 核心 TypeScript 数据契约（Interfaces）

```typescript
export type VehicleMode = 'LAND' | 'SHALLOW_WADE' | 'WATER_FLOAT';
export type TimeOfDay = 'DAWN' | 'NOON' | 'GOLDEN' | 'NIGHT';
export type RegionId = 'BUS_STOP_MEADOW' | 'FLOWER_SEA' | 'MISTY_CREEK' | 'SNOW_MOUNTAIN' | 'STARLIGHT_ISLE' | 'OPEN_SEA';

export interface BiomeWeights {
  sand: number;       // 沙滩与溪岸 [0..1]
  meadow: number;     // 晴风草坡与林间 [0..1]
  flowerSea: number;  // 东侧漫山花海 [0..1]
  valley: number;     // 西侧溪谷苔藓湿岸 [0..1]
  snow: number;       // 北侧高海拔积雪 [0..1]
  road: number;       // 乡间土路权重 [0..1]
}

export interface VehicleState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  heading: number;
  speed: number;
  steerAngle: number;
  mode: VehicleMode;
  amphibiousMorph: number; // 0 = 陆地, 1 = 水上
  pitch: number;
  roll: number;
  isBoosting: boolean;
  waterDepth: number;
  currentRegion: RegionId;
  surfaceBiome: BiomeWeights;
}
```

---

## 3. 连续大陆 + 唯一孤岛地形生成算法（TerrainSampler）

采用**单一连续解析高度场 + 样条雕刻**，彻底避免零散孤岛割裂感：

1. **海底基底**：`baseY = -7.5`
2. **主体连续半岛大陆（Mainland Envelope）**：
   - 使用一个覆盖北半部的大尺度平滑椭圆/多叶混合包络（中心约 `(0, -35)`，东西宽约 `320m`，南北深约 `240m`），使南岸在 `z ≈ 55~75m` 处形成优雅弯曲的金色海湾沙滩，确保前 4 大区域全部长在同一块连续陆地上。
3. **大陆内部地貌平滑叠加**：
   - **中央林间车站平缓谷地** `(0, 10)`：在平滑包络上柔化出一块开阔起伏的绿坡平台（`y ≈ 5~11m`），方便安放参天古樟树、龙猫风车站与小红屋。
   - **东侧风吹花海丘陵** `(95, -5)`：叠加两座舒缓起伏的圆润花丘（`y ≈ 6~18m`），南坡一路平缓延伸至海湾沙滩。
   - **北侧白雪云顶山** `(-10, -115)`：在半岛北部叠加雄伟的高斯山脊主峰（主峰高 `46m`）与次峰（`36m`），并沿预设的**盘山缓坡曲线（Switchback Path）**对山体高度做平滑走廊插值，确保玩家可以从林间车站一路开车盘旋直达山顶观雪台（坡度全程 `< 22°`）！
   - **西侧林雾溪谷雕刻** `(-95, 15)`：定义一条从雪山西麓 `(-55, -80)` 蜿蜒流向西南入海口 `(-95, 55)` 的二次贝塞尔河道样条。沿河道距离 `d < 14m` 平滑下切河床，使入海口处自然低于海平面形成 `y = -1.2m` 的浅水翡翠泻湖，上游则形成清澈山涧。
4. **唯一离岸孤岛——星潮孤岛（Starlight Isle）**：
   - 仅在南侧海峡对面 `(25, 165)` 处独立叠加一座半径 `46m`、最高 `16m` 的月牙环湾岛屿，与大陆南岸隔着约 `95m` 宽的深海海峡（海峡海底 `y ≈ -6.5m`），并在岛南/北两侧留出缓坡登陆沙滩与可驾船穿行的天然石拱水道。
5. **连续生态权重函数 `getBiomeWeights(x, z, y)`**：
   - 依据坐标空间柔和衰减（东侧 `flowerSea`、西侧溪谷 `valley`）+ 海拔平滑过渡（`y ∈ [20, 27]` 叠加噪声自然过渡到 `snow`、`y < 1.5` 过渡到 `sand`）+ 乡间土路样条距离，归一化输出 `BiomeWeights`。同一套函数同时驱动地形着色、草地/花海/针叶树生成、载具雪地漂移物理与分区环境音。
