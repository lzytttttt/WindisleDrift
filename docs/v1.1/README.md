# 《风屿晴航》(Windisle Drift) v1.1「吉卜力美术大升级」Vibe Coding 文档包

> **版本主题**：光影绘本 · 空气层次 · 破边融合（Ghibli Technical Art Upgrade）  
> **基准版本**：`v1.0.0`（commit `bb1a6bd`，81 条 Vitest，HalfFloat MSAA + ACES + UnrealBloom）  
> **核心策略**：不推翻重做 3D 模型，用 **5 项高性价比技术美术（TA）杠杆**（冷暖 Toon 暗部与逆光边、地面移动云影 + 树冠球面法线、Medium 档阴影 + 高度雾/太阳散射、单 Pass 吉卜力色彩分级、墙根微植被破边 + 海岸柔和倒影），把画面从“清爽独立 3D”提升到“宫崎骏绘本电影感”。

## 文档包目录

| 文件 | 内容说明 |
| :--- | :--- |
| `AGENTS_v1.1.md` | v1.1 技术美术与性能预算铁律（DrawCall、Shader 偏导、画质分档与 `dispose()` 红线） |
| `docs/01_Ghibli_Toon_Shader_and_Vertex_AO.md` | 杠杆 1：`onBeforeCompile` 冷暖阴影偏色 + 逆光 Rim Light + 烘焙式顶点底部 AO |
| `docs/02_Cloud_Shadows_and_Spherical_Foliage.md` | 杠杆 2：地形/草海同步移动云影 GLSL + 树冠球面法线重定向工具 |
| `docs/03_Medium_Shadows_Height_Fog_and_Aerial_Perspective.md` | 杠杆 3：`Medium` 档 `1024×1024` 轻量阴影 + 山谷高度雾与太阳逆光散射 |
| `docs/04_Painterly_Color_Grading_PostPass.md` | 杠杆 4：30 行片元级吉卜力色彩分级 `ShaderPass`（Lift/Gamma/Gain + 柔和暗角） |
| `docs/05_Edge_Blending_Clutter_and_Water_Shore_Reflections.md` | 杠杆 5：单 DrawCall 墙根微植被/碎苔石破边 + 水面海岸柔和倒影色带 |
| `docs/06_v1.1_Vibe_Coding_Roadmap_Prompts_and_QA.md` | `P11.1` → `P11.5` 五阶段可直接复制的提示词、帧率预算与四时段视觉验收表 |

## 推荐执行顺序（5 次小步提交）

1. **P11.1 — 吉卜力 Toon 材质升级与顶点底部 AO**：全局接入冷暖阴影偏色、逆光边与建筑/道具底部压暗。
2. **P11.2 — 移动云影与树冠球面法线**：地形与草海同步流动云影，松树/树冠抹平多边形棱角。
3. **P11.3 — Medium 档阴影与高度大气雾**：让默认画质拥有实时投影，升级山谷晨雾与太阳散射晕。
4. **P11.4 — 绘本色彩分级后处理**：在 `UnrealBloomPass` 与 `OutputPass` 间插入极轻 `ColorGradePass`。
5. **P11.5 — 墙根微植被破边、海岸倒影与 v1.1.0 收口**：把建筑“种”进草地，补齐单测与 `dispose()`，发版 `v1.1.0`。

## 每次提交前的强制门禁

```bash
npm run typecheck
npm run test
npm run build
```
