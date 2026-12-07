# 06 — Vibe Coding 分阶段路线图与提示词库 (v2.0: M0 → M7)

> **使用方式**：在 Cursor / Claude Code / Windsurf 中，每次只执行**一个里程碑**。将对应阶段的「可直接复制提示词」发给 AI，运行验证通过后再进入下一阶段。

---

## M0：工程脚手架与基础渲染循环

- **目标**：搭建 Vite + TypeScript + Three.js 骨架，配置 ACES 色调映射、轻量 UnrealBloom、窗口自适应、`GameLoop` 与 `lil-gui` 面板。
- **验收**：看到晴空背景与测试方块，按 `~` 可开关调试面板，控制台零报错。

**可直接复制提示词：**
```text
请先阅读 AGENTS.md 和 docs/04_Technical_Architecture.md。
现在开始执行里程碑 M0：
1. 初始化 Vite + TypeScript + Three.js 项目（依赖仅包含 three、@types/three、lil-gui、simplex-noise）。
2. 建立 src/core/ 下的 Engine.ts、GameLoop.ts、InputManager.ts、EventBus.ts 和 src/ui/DebugPanel.ts。
3. 在 Engine.ts 中配置 ACESFilmicToneMapping、SRGBColorSpace、pixelRatio 上限 2，以及轻量 UnrealBloomPass（threshold 0.88, strength 0.28）。
4. 放一个临时测试几何体验证 60 FPS 渲染、窗口 Resize 自适应和 ~ 键切换 lil-gui 面板。
完成后请运行 tsc --noEmit 确保零类型错误。
```

---

## M1：连续大陆地形（雪山/花海/溪谷/草坡）、唯一星潮孤岛与海面

- **目标**：实现 `TerrainSampler`（含连续 `getBiomeWeights`），生成一整片自然过渡的连续海滨大陆 + 南侧唯一的星潮孤岛、风格化海面、溪流水带与天空穹顶。
- **验收**：用临时 OrbitControls 俯瞰全景：北侧有洁白冷蓝阴影的雪山与盘山缓坡、中部是草坡与乡间小路、东侧自然过渡到花海丘陵、西侧有蜿蜒入海的浅水溪谷；唯有南侧海峡对面是一座独立的星潮孤岛，沙滩与海面泡沫过渡自然。

**可直接复制提示词：**
```text
请阅读 docs/01_PRD_and_World_Design.md、docs/02_Art_Direction_and_Shaders.md 和 docs/04_Technical_Architecture.md。
现在开始执行里程碑 M1：
1. 在 src/config/worldConfig.ts 和 src/config/palettes.ts 中填入连续大陆与星潮孤岛配置、乡间土路/溪流样条点以及四时段色板（含雪山亮面与冷蓝雪影色，默认 NOON）。
2. 实现 src/world/TerrainSampler.ts：构建连续半岛大陆（中央草坡、东侧花海丘陵、北侧高 46m 的雪山及可驾驶盘山缓坡、西侧下切入海溪谷）+ 南侧唯一离岸岛「星潮孤岛」，实现连续平滑的 getBiomeWeights(x, z, y)，并烘培 512x512 Heightmap DataTexture。
3. 实现 src/world/TerrainMeshBuilder.ts 与 src/shaders/terrainBiomeShader.ts：用生态权重 + 噪声扰动实现沙滩、土路、草地、花海底色、岩石与阳光白雪（带冷蓝阴影和细微雪面闪烁）的无缝卡通渲染。
4. 实现 src/world/WaterSampler.ts、src/world/OceanAndCreekSystem.ts（海面深度渐变+岸边白沫+西侧溪流水带）与 src/world/SkyAndWeather.ts（渐变晴空球）。暂时保留 OrbitControls 便于俯瞰验收。
```

---

## M2：「海鸥号」程序化载具、陆地/雪坡手感与跟随相机

- **目标**：搭建「海鸥号」两栖车，实现陆地四点贴地物理、充足的雪山爬坡扭力、雪地趣味轻漂移与弹簧跟随相机。
- **验收**：载具出生在中央林间草坡，可以一路顺畅开上花海丘陵，也能沿盘山道一直开到 46m 高的雪山顶（在雪地上转弯有柔和可控的雪地滑行感），相机防穿地丝滑跟随。

**可直接复制提示词：**
```text
请阅读 docs/03_Amphibious_Vehicle_Spec.md。
现在开始执行里程碑 M2：
1. 在 src/vehicle/GullVehicleModel.ts 中按节点树程序化构建「海鸥号」两栖车（暖白圆润船体、朱砂红腰线、透明气泡座舱、黄铜尾桨、舵片、双圆车灯、四只可独立转向/收起的厚实车轮与车顶小旗）。
2. 在 src/vehicle/AmphibiousPhysics.ts 中实现 LAND 物理：四点轮位采样贴地姿态、充足的爬坡动力（保证能轻松沿盘山坡登上北侧雪山）、以及读取 TerrainSampler.getBiomeWeights 实现雪地（snow > 0.5）轻微降低侧向抓地力的趣味雪地漂移。
3. 实现 src/core/CameraRig.ts 弹簧跟随相机（C 键切 3 档视角、鼠标拖拽环绕、自动回正、防穿地），替换临时 OrbitControls，并在 DebugPanel 暴露驾驶调参。
```

---

## M3：水陆无缝切换、跨海浮力物理与生态地表特效

- **目标**：打通陆地/雪地 ↔ 溪谷涉水 ↔ 跨海航行的无缝切换，补齐尘土、花瓣、雪雾、入水浪花与 V 形尾迹粒子。
- **验收**：从南岸沙滩加速冲入海峡，水花四溅、车轮自动收起倾斜、尾桨旋转并一路劈波斩浪登上唯一的「星潮孤岛」；开进西侧溪谷溅起清澈水花；驶过花海扬起花瓣、驶上雪山喷出白雪雾。

**可直接复制提示词：**
```text
请阅读 docs/03_Amphibious_Vehicle_Spec.md 第 2、3 节。
现在开始执行里程碑 M3：
1. 在 AmphibiousPhysics.ts 中补全带滞回防抖的三态机（LAND / SHALLOW_WADE / WATER_FLOAT）、与 WaterSampler 对齐的四点波浪浮力物理、水面压弯倾斜，以及海域边界 r > 230m 的柔和「归航洋流」。
2. 在 GullVehicleModel.ts 中用 amphibiousMorph (0..1) 驱动入水收轮变形、舵片偏转与螺旋桨旋转。
3. 实现 src/vehicle/VehicleVFX.ts：根据脚下生态自动切换车尾粒子（土路尘土、草坡草屑、花海彩色花瓣、雪山洁白雪雾、浅滩水花环、入水爆散浪花、海面 V 形尾迹与按 E 鸣笛的扩散声波环）。
```

---

## M4：吉卜力灵魂——交互草浪、1.2 万簇漫山花海与蓬松积云

- **目标**：部署生态感知的 25,000 株交互草地、12,000 簇分色带彩色花海与高空吉卜力蓬松积云。
- **验收**：草坡与花海自然融为一体、向雪线处平滑稀疏过渡；大片鹅黄/天蓝/樱粉/奶白花海随风翻涌，开车穿行时草与花向两侧优雅分开并在身后回弹；帧率保持 60 FPS。

**可直接复制提示词：**
```text
请阅读 docs/02_Art_Direction_and_Shaders.md 第 3.2、3.3、3.5 节。
现在开始执行里程碑 M4：
1. 实现 src/world/GrassSystem.ts 与 src/shaders/grassShader.ts：根据 getBiomeWeights 生成 25,000 株风吹交互草叶（避开土路与水下，靠近雪线时高度自然变矮稀疏），支持 uVehiclePos 实时压弯。
2. 实现 src/world/FlowerSeaSystem.ts 与 src/shaders/flowerShader.ts：在东侧花海区域及过渡草坡生成 12,000 簇 InstancedMesh 彩色野花，用低频噪声聚合成鹅黄、矢车菊蓝、樱粉、奶油白的自然色带，与草地同频随风摆动并被载具实时分开。
3. 在 SkyAndWeather.ts 中实现 src/shaders/cloudShader.ts 蓬松积云群，并在 DebugPanel 加入草风、花海风幅与雪线微调项。
```

---

## M5：经典场景地标（龙猫风车站、雪山针叶林、花海风车、孤岛灯塔）与生态

- **目标**：建造全图灵魂地标与分区环境生物，并注册静态圆柱碰撞体。
- **验收**：出生点即见参天古樟树与木棚/红白站牌/暖灯组成的**龙猫风林间车站**与冒炊烟小红屋；东侧花海有旋转大风车；西侧溪谷有青苔石拱与木桥；北侧雪山沿途有覆雪针叶松与山顶观雪展望台（带高空飘雪）；南侧唯一孤岛有红白灯塔与海蚀石拱。

**可直接复制提示词：**
```text
请阅读 docs/01_PRD_and_World_Design.md 第 3 节、docs/02_Art_Direction_and_Shaders.md 第 3.5 节和 docs/05_Audio_and_Atmosphere.md 第 2 节。
现在开始执行里程碑 M5：
1. 实现 src/world/LandmarksBuilder.ts（树冠采用法线球化卡通着色，并把建筑/粗树干注册到静态圆柱碰撞表）：
   - 中央枢纽：参天古樟树 + 经典「龙猫风林间车站」（木质雨棚、红白圆牌站牌、木长椅、黄昏亮起的暖黄路灯）+ 冒炊烟红瓦小红屋。
   - 东侧花海：旋转白色大风车 + 滨海木栈道。
   - 西侧溪谷：青苔半沉石拱门、低矮木桥与微光浮石。
   - 北侧雪山：沿海拔渐变分布的覆雪针叶松林（InstancedMesh，顶面自动积雪）+ 山顶木质观雪风铃展望台。
   - 南侧星潮孤岛：红白条纹旋转海岸灯塔、可驾船穿行的天然海蚀石拱门与彩旗码头。
2. 实现 src/world/AmbientLife.ts：雪山区高空轻柔飘雪（y > 18m 淡入）、花海飘瓣、海湾盘旋白海鸥、小红屋圆润炊烟，以及夜晚古樟树下与花海苏醒的萤火虫。
```

---

## M6：12 座风铃信标探索、分区 Web Audio 声景与四时段昼夜切换

- **目标**：串联跨生态探索收集、四时段光影流转（含晨曦日照金山与黄昏车站暖灯）以及 100% Web Audio 分区声景。
- **验收**：12 座信标全部可达，靠近或按 `E` 鸣笛触发五声音阶和弦与光尘；按 `T` 切换四时段时，清晨雪山泛起日照粉金、黄昏车站路灯与孤岛灯塔自动亮起；开车从海滩→草坡→溪谷→雪山时，环境音自然过渡为海浪→林风→溪流→高山掠风。

**可直接复制提示词：**
```text
请阅读 docs/01_PRD_and_World_Design.md 第 4、5 节和 docs/05_Audio_and_Atmosphere.md 第 1 节。
现在开始执行里程碑 M6：
1. 实现 src/world/BeaconSystem.ts：在五大区域及海峡中放置 12 座风铃信标，支持靠近 10m 或 18m 内按 E 鸣笛共鸣，收集满 12 座触发全图星风庆典。
2. 在 SkyAndWeather.ts 中补全四时段 2.5s 平滑插值（支持自动循环与 T 键切换），金昏/星夜自动点亮载具大灯、林间车站暖黄路灯、小红屋暖窗、孤岛灯塔旋转光束与萤火虫。
3. 实现 src/audio/SoundscapeEngine.ts：100% Web Audio API 合成海浪、林间微风、溪流声、高山雪风、压雪声、载具马达/搅水/溅水、黄铜汽笛与五声音阶风铃，根据载具所在生态与海拔动态混音。
```

---

## M7：极简 HUD、拍照模式与最终打磨

- **目标**：完成极简克制的 HUD（含进入新区域时的诗意地名淡入提示）、自由机位拍照模式与全量性能/边界体检。
- **验收**：从龙猫车站出发驶入花海、攀登雪山、跨海登岛时顶部优雅浮现当前区域名；按 `P` 自由构图导出高清壁纸 PNG；全场景稳定 60 FPS。

**可直接复制提示词：**
```text
请阅读 docs/01_PRD_and_World_Design.md 第 6 节和 docs/07_Acceptance_and_Performance.md。
现在开始执行里程碑 M7：
1. 实现 src/ui/HudOverlay.ts：顶部极细罗盘带（含当前区域名优雅淡入，如「林间车站」「风吹花海」「白雪云顶山」「星潮孤岛」及最近信标光点）、左下角形态图标与速度计、右上角可折叠按键提示与信标计数，支持 H 键隐藏与归航洋流诗意提示。
2. 实现 src/ui/PhotoModeUI.ts：按 P 键进入拍照模式，解锁自由环绕相机、滚轮调 FOV、切换 2.35:1 电影遮幅与一键导出 PNG 截图。
3. 按 docs/07_Acceptance_and_Performance.md 做全面性能、连续过渡与边界检查，确保 Draw Calls <= 120 且所有区域无缝可达。
```
