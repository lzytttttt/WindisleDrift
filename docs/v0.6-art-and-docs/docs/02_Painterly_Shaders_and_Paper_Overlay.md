# 02 — 手绘水粉着色器融合与全屏水彩纸纹规范

> **技术美术核心秘诀**：直接把写实或重彩贴图贴在 3D 模型上往往会破坏吉卜力的清新通透感；正确的做法是**以原有生态色板为主导，把 Nano Banana 3 生成的手绘纹理作为“笔触明暗与微色差调制层”柔和融入**。

---

## 1. 地形着色器升级（`src/shaders/terrainBiomeShader.ts`）

向现有 `terrainBiomeShader.ts` 注入 3 个贴图 Uniform：
- `uniform sampler2D uGrassTex;`（`painted_grass_meadow.webp`）
- `uniform sampler2D uCliffTex;`（`painted_cliff_rock.webp`）
- `uniform sampler2D uPaperTex;`（`watercolor_paper_grain.webp`）

### 1.1 双尺度草地笔触去重复（Anti-Tiling）
单纯按 `vWorldPos.xz * 0.08` 平铺在大片草坡上俯瞰时容易看出重复方格。采用**双尺度不同角度混合采样**彻底消除重复感：
```glsl
vec2 uvA = vWorldPos.xz * 0.065;
vec2 uvB = vWorldPos.xz * 0.023 + vec2(0.37, 0.71);
vec3 grassSample = mix(
  texture2D(uGrassTex, uvA).rgb,
  texture2D(uGrassTex, uvB).rgb,
  0.42
);
// 仅用 28% 权重叠加手绘笔触与微色差，保留原本调好的四时段吉卜力色彩！
vec3 grassMod = mix(vec3(1.0), grassSample / max(vec3(0.48, 0.62, 0.34), vec3(0.01)), 0.32);
meadowBase *= clamp(grassMod, 0.78, 1.24);
```

### 1.2 陡坡岩壁三平面/侧向防拉伸映射（Triplanar Cliff）
陡峭山壁（`vWorldNormal.y < 0.72`）如果用 `xz` 采样会严重纵向拉丝；改用基于世界法线的轻量 **Triplanar Blending**：
```glsl
vec3 blendW = abs(vWorldNormal);
blendW = pow(blendW, vec3(4.0));
blendW /= (blendW.x + blendW.y + blendW.z + 0.0001);
float cliffScale = 0.09;
vec3 cliffSample =
    texture2D(uCliffTex, vWorldPos.yz * cliffScale).rgb * blendW.x +
    texture2D(uCliffTex, vWorldPos.xz * cliffScale).rgb * blendW.y +
    texture2D(uCliffTex, vWorldPos.xy * cliffScale).rgb * blendW.z;
rockBase = mix(rockBase, cliffSample, 0.55);
```
> 效果：雪山陡壁、溪谷两岸与星潮孤岛海蚀崖立刻呈现男鹿和雄风格的手绘暖灰石块与缝隙青苔！

### 1.3 雪地与沙滩的微画纸颗粒
在沙滩与雪地基色上叠加 `8%` 权重的 `uPaperTex` 采样（`vWorldPos.xz * 0.12`），让大片高光雪坡与沙滩近看时带有细腻水彩纸纤维肌理，而远看依然纯净耀眼。

---

## 2. 木质与石质地标材质升级（`LandmarksBuilder.ts` & `SceneDetailsBuilder.ts`）

- 为木质核心建筑（龙猫风林间车站木棚、风车磨坊木壁、滨海木栈道、溪谷木桥、暖炉雪屋与浅海铁轨枕木）的材质赋予 `map: textures.paintedWood`，并将材质底色微调为柔和暖白 `#F5E9D6` 避免颜色叠暗。
- 为遗迹石拱门、星潮孤岛海蚀石拱与石灯笼赋予 `map: textures.paintedCliff`，让近景拍照时的石质纹理质感暴涨。
- 注意：`ColoredMeshBuilder.ts` 如使用顶点色合并，可将需要木纹/石纹的材质按独立材质键分组合批，预计仅增加 `2~3` 个 Draw Calls！

---

## 3. 全屏水彩冷压纸纹叠层（最省性能的“吉卜力电影滤镜”）

无需额外 WebGL 后处理 Pass，直接用一层极轻量的全屏 CSS 覆层（`pointer-events: none; z-index: 5;`）贴合在 Canvas 上方：
```css
.watercolor-paper-overlay {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 5;
  background-image: url('./assets/textures/watercolor_paper_grain.webp');
  background-size: 512px 512px;
  background-repeat: repeat;
  mix-blend-mode: multiply;
  opacity: 0.09; /* 微妙的画纸温暖质感，不发脏、不降帧率 */
}
```
- 在 `TravelJournalUI.ts` 的「设置」标签页中提供一个 **「手绘水彩纸纹」开关与强度滑块**（`0% ~ 18%`，默认 `9%`），并在明信片导出（`PostcardExporter.ts`）中也可选叠加一层淡淡的水彩纸纹，导出成品宛如实体印刷明信片！
