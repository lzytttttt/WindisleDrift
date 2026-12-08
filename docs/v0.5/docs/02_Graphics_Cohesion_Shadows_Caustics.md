# 02 — 画面质感飞跃：阴影统一、浅海焦散光网与吉卜力柔光束

> **图形目标**：解决 v0.4 的两处着色器断层后，再加入“成本极低、但截图一眼封神”的两项风格化光影点睛——**浅海焦散光网**与**林间/灯塔柔光束**。

---

## 1. 修复 `terrainBiomeShader.ts` 的雪地阴影顺序

重构片元着色器的核心光照流水线为清晰的 4 步：
1. **先算群系基础色（Albedo）**：按 `biome0/biome1` 与坡度完成沙滩、土路、草地、花海底、岩石与积雪的平滑混合，得到 `baseAlbedo` 与 `snowMask`。
2. **计算太阳直射因子**：`float sunVis = mix(1.0, sunShadow, uShadowEnabled);`，将 `NdotL` 结合 `sunVis` 输入三段卡通阶梯 `band1` / `band2`。
3. **冷暖分离染色**：
   - 非雪地阴影色使用 `uShadowTint`；
   - 雪地阴影色使用清透的冰蓝色 `uSnowShadow`（如晴昼 `#7CA8DE`、晨曦 `#8EA6D6`）；
   - 按 `snowMask` 混合阴影色，确保雪地上的树影、屋影和车影清澈如水彩！
4. **最后叠加雪面冰晶闪烁**：仅在受光面（`sunVis > 0.5 && NdotL > 0.2`）叠加高频 `hash21` 微光闪烁，让阴影里的雪柔和安静、阳光下的雪晶莹剔透。

---

## 2. 草地与花海 1-Tap 实时阴影接收（`grassShader.ts` / `flowerShader.ts`）

消除“暗地亮草”的最优雅低开销方案：
- **传入 Uniforms**（由 `WorldCoordinator` 每帧从主太阳光同步）：
  - `uniform sampler2D uSunShadowMap;`（绑定 `sunLight.shadow.map.texture`）
  - `uniform mat4 uSunShadowMatrix;`（绑定 `sunLight.shadow.matrix`）
  - `uniform float uReceiveShadow;`（High 档为 `1.0`，Medium/Low 档为 `0.0`）
- **顶点着色器**（仅对每株草/花根部或中点算 1 次矩阵乘法，极省 GPU）：
  ```glsl
  vShadowCoord = uSunShadowMatrix * vec4(worldPos, 1.0);
  ```
- **片元着色器**（1-tap 无循环快速采样 + 边界保护）：
  ```glsl
  float shadowFactor = 1.0;
  if (uReceiveShadow > 0.5) {
    vec3 proj = vShadowCoord.xyz / vShadowCoord.w;
    if (proj.x > 0.01 && proj.x < 0.99 && proj.y > 0.01 && proj.y < 0.99 && proj.z < 1.0) {
      float mapDepth = texture2D(uSunShadowMap, proj.xy).r;
      shadowFactor = (proj.z - 0.0025 > mapDepth) ? 0.58 : 1.0;
    }
  }
  col = mix(col * uShadowTint * 1.35, col, shadowFactor);
  ```
- **立竿见影的效果**：古樟树冠、大风车叶片和山丘的阴影将丝滑地落在 2.5 万株草叶与 1.2 万簇野花上，并随风摇曳，画面瞬间浑然一体！

---

## 3. 浅海风格化焦散光网（升级 `waterShader.ts`）

让浅海铁轨、林雾溪谷三角洲和星潮孤岛内湾呈现《悬崖上的金鱼姬》般清澈闪亮的水底光纹：
- 利用片元中已有的精确水深 `depth`：仅在浅水区（`depth > 0.05 && depth < 2.6`）启用。
- 用双层反向缓慢滚动的正弦干涉网格（零纹理采样、仅 6 行 GLSL）：
  ```glsl
  vec2 cUv1 = vWorldPos.xz * 0.45 + vec2(uTime * 0.18, uTime * 0.12);
  vec2 cUv2 = vWorldPos.xz * 0.52 - vec2(uTime * 0.14, -uTime * 0.16);
  float c1 = sin(cUv1.x + sin(cUv1.y * 1.3));
  float c2 = sin(cUv2.y + sin(cUv2.x * 1.2));
  float caustic = smoothstep(0.62, 0.95, abs(c1 * c2));
  float shallowMask = smoothstep(0.05, 0.4, depth) * (1.0 - smoothstep(1.2, 2.6, depth));
  waterColor += uSunColor * caustic * shallowMask * 0.24 * uDaylightFactor;
  ```
- 再叠加一层柔和的**天空色菲涅尔反射**（掠射角微微映出 `uSkyHorizon`），远看海面通透度飙升！

---

## 4. 柔和丁达尔光束（`src/world/GodRaySystem.ts`）

极低开销（仅 4~6 个透明渐变锥片，1 Draw Call 合并），营造令人屏息的空气光感：
- **林间古樟树光柱**：在晴昼/晨曦/金昏时，3 束沿太阳方向的极淡暖白斜光束从参天古樟树冠缝隙洒向龙猫车站草地（随时间微微呼吸明暗，夜晚自动淡隐）。
- **孤岛灯塔旋转光锥**：在金昏/星夜时，星潮孤岛灯塔顶部的旋转光柱改用边缘柔和羽化的 `AdditiveBlending` 体积感锥体着色器，横扫夜海时极富电影诗意。
