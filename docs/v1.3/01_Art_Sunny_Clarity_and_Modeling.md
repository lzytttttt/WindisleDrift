# 01 · 晴昼去灰白与建模升级（Art & Modeling）

## 1. 问题定位：为什么晴天仍略灰白

对 v1.2 渲染链逐段排查后，晴天发灰发白来自五个叠加因素：

| 来源 | v1.2 现状 | 影响 |
| :--- | :--- | :--- |
| ACES 色调映射 | 高亮压缩会把高饱和绿/蓝推向低饱和亮部 | 草地、海面在正午偏粉白 |
| 高度雾 + 场景雾 | `NOON.heightFogDensity=0.0095`、`fogColor=0xc5ebff`、`fogDensity=0.00185` | 中景被淡蓝白色雾冲淡 |
| 色彩分级 | 只有全局 `uSaturation` 与 `uContrast`，暗部 lift 在全时段固定偏蓝 | 低饱和区域（远山、建筑白墙、云）无法单独提纯 |
| Bloom | `0.17 / 0.93` 仍会让大面积亮云与雪面泛白 | 天空高光外溢成白雾 |
| 纸纹与默认亮度 | 纸纹以 `multiply` 叠在画面上，雪/云/白墙本已接近 1.0 | 进一步压缩亮部层次 |

## 2. v1.3 方案

### 2.1 晴昼色板重调（`src/config/palettes.ts`）

仅调整 `NOON`，保留晨曦、金昏、星夜原有氛围：

- 天顶更通透的蔚蓝 `0x1c7be0`，地平线 `0xa6e2ff`；
- 雾色从近白 `0xc5ebff` 调为更有天空蓝倾向的 `0xa9ddff`，基础雾密度 `0.00185 → 0.00135`；
- 草地基色 `0x358246 → 0x2f7f3e`，草尖 `0xa9e052 → 0xa9e34c`，海水浅色 `0x39d6c4 → 0x27dcc8`、深水 `0x1973b8 → 0x136dbb`；
- 太阳强度 `3.0 → 3.08`，半球光 `1.55 → 1.46`，降低“整屏泛白”的环境光占比；
- 雪面 `snowShadow` 保持清透冰蓝 `0x7aa6e0`，避免雪顶被染灰。

### 2.2 时段美术参数（`src/config/v11ArtConfig.ts`）

`ArtPalette` 扩展两项纯数据字段：`contrast`、`vibrance`（并同步进 `AtmosphereState` 与 `SkyAndWeather` 插值）：

| 参数 | DAWN | NOON | GOLDEN | NIGHT |
| :--- | :---: | :---: | :---: | :---: |
| heightFogDensity | 0.0115 | **0.0062** | 0.0125 | 0.0105 |
| heightFogBaseY | 3.5 | **1.7** | 3.8 | 3.0 |
| heightFogFalloff | 0.075 | **0.095** | 0.08 | 0.078 |
| saturation | 1.22 | **1.28** | 1.25 | 1.2 |
| contrast | 1.07 | **1.10** | 1.08 | 1.06 |
| vibrance | 0.14 | **0.22** | 0.16 | 0.08 |
| vignetteStrength | 0.30 | 0.26 | 0.34 | 0.36 |

### 2.3 色彩分级 Pass（`src/shaders/colorGradePass.ts`）

保留原有 `uShadowLift/uHighlightGain/uSaturation/uVignetteStrength/uContrast` 默认值与共享 uniform 结构，新增 `uVibrance`：

```glsl
// 2.5) 自然饱和度：只提纯低饱和像素，高饱和与近白高光自动衰减
float maxC = max(col.r, max(col.g, col.b));
float minC = min(col.r, min(col.g, col.b));
float chroma = maxC > 0.0001 ? (maxC - minC) / maxC : 0.0;
float vibMask = (1.0 - smoothstep(0.42, 0.88, chroma)) * (1.0 - smoothstep(0.88, 1.0, luma));
col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.0 + uVibrance * vibMask);
```

- `uContrast` 改为由时段参数驱动（`SkyAndWeather` 每帧写入），不再固定 1.07；
- 高光仍然受 `smoothstep(0.86, 1.35, luma)` 饱和保护，避免白墙与雪面过曝；
- 保持 sRGB 空间执行（位于 `OutputPass` 之后）。

### 2.4 Bloom 与纸纹

- Bloom 默认强度 `0.17 → 0.13`，阈值 `0.93 → 0.96`，`DEBUG_TUNING.bloomStrength = 0.13`；太阳圆盘与灯笼仍保留柔和光晕，天空大面积亮部不再泛白。
- 新存档默认纸纹 `0.09 → 0.06`（旧存档保留玩家设置），上限仍为 0.18；水彩纸纹覆盖层改为更轻的对比度，不再压缩晴昼亮部层次。

### 2.5 建模工艺扩展

- 复用 `modelCraft.ts` 的 `gableRoofPanel`、`roundedBoxGeometry`、`latheFromProfile`、`ringPoints`、`catenaryPoints`。
- 新增 `TownBuilder.ts` 统一负责晴风小镇的全部建筑与广场细节，按顶点色合批：静态主体 1 个网格、夜间暖光 1 个网格、招牌图集 1 个网格、钟楼指针 2 个小网格（小镇进入视锥时才产生 DrawCall）。
- 新增 `makeTownSignAtlasTexture()`（`ProceduralSignTexture.ts`）：单张 `1024×1024` Canvas 图集收录「钟楼镇公所」「麦穗面包房」「风铃书店」「海风茶屋」「晴风小镇」拱门牌与钟面刻度，所有招牌合并为 1 个 DrawCall。
- 小镇建筑全部落于共享台地，墙基向下延伸 0.6m，杜绝坡地悬空。

## 3. 验收标准

- 晴昼 12:00 时，站前草地、花海、海面与小镇白墙肉眼可见比 v1.2 更饱和通透；`uVibrance` 生效但白色雪顶不过曝；
- 现有 v1.1 Toon 阴影、冷蓝暗部、云影、高度雾等 red line 常量与测试保持通过；
- `TownBuilder` 具备幂等 `dispose()`，无外部资源引用；
- 小镇在 Medium/High 档正常显示，低画质下仅隐藏纯装饰粒子（小镇属核心玩法区域，始终显示）。
