# 02 — 画质跃迁：EffectComposer MSAA、动态接触影与移动端兼容修复

## 1. 修复 `EffectComposer` 绕过硬件抗锯齿（画质提升立竿见影）

当前 `src/core/Engine.ts` 直接 `new EffectComposer(renderer)` 时，Three.js 默认创建的内部 `WebGLRenderTarget` 的 `samples` 为 `0`，导致画布的 `antialias: true` 在走后处理管线时完全失效。

### 改造方案
在 `Engine.ts` 中显式构造支持 WebGL2 多重采样的 `WebGLRenderTarget`：

```typescript
const isWebGL2 = renderer.capabilities.isWebGL2;
const msaaSamples = isWebGL2 && quality !== 'low' ? 4 : 0;

const renderTarget = new THREE.WebGLRenderTarget(width, height, {
  type: THREE.HalfFloatType, // 同时保留 HDR 动态范围供 UnrealBloomPass 提取高光！
  samples: msaaSamples,
});
this.composer = new EffectComposer(renderer, renderTarget);
```
- **额外红利**：配合 `THREE.HalfFloatType`，`UnrealBloomPass` 能够更精准地捕捉超过 `1.0` 的太阳高光、车灯、星屑与极光，且画面边缘丝般顺滑！
- **画质切换联动**：当用户在旅行手账中切换 `low / medium / high` 时，动态更新 `renderTarget.samples` 并 `dispose()` 旧缓冲区，或直接重建轻量 `renderTarget`。
- **`renderer.info` 统计守卫**：在 `Engine.ts` 的 `render()` 入口处固定调用 `this.renderer.info.reset()`，确保 `DebugPanel` 读取到的永远是单帧精确的 Draw Calls 与三角面数。

---

## 2. 高度场纹理移动端 WebGL 兼容修复（`TerrainSampler.ts`）

将当前可能触发移动端兼容性问题的 `FloatType + LinearFilter` 改为安全方案：
1. 使用 `THREE.HalfFloatType` + `Uint16Array`，遍历高度数据时调用 Three.js 内置的 `THREE.DataUtils.toHalfFloat(h)` 写入；
2. 同时在初始化时检测 `gl.getExtension('OES_texture_half_float_linear')`（WebGL2 原生核心支持绝大多数设备）：
   - 支持则保持 `THREE.LinearFilter`；
   - 极端老旧设备不支持时自动降级为 `THREE.NearestFilter`（并在 `waterShader.ts` 中加轻量 4-tap 双线性采样或平滑过渡），确保 100% 跨平台不黑屏。

---

## 3. 立体感飞跃：高度感知接触影 + 局部跟随软阴影

### 3.1 全档位常驻：高度感知动态接触影（`src/world/ContactShadowSystem.ts`）
零阴影贴图开销（仅 1 个共享径向渐变 Canvas 纹理），解决“物体漂浮感”并大幅优化**滑翔翼降落天空浮石**的空间判断：
- **载具动态投影**：在载具正下方地表（`TerrainSampler.getHeight` 或 `SkyIsland` 顶面）贴合放置一片柔和冷蓝紫阴影圆片（`#3A5683`）：
  - 当载具在地面：`scale = 1.0`, `opacity = 0.42`；
  - 当载具滑翔升空（`altitude ∈ [0, 35m]`）：随高度增加，投影圆片平滑放大至 `2.2x`、透明度柔和衰减至 `0.10`！玩家滑翔飞过浮空岛或花海时，一眼就能看清自己正下方的精确落点！
- **NPC 与小羊脚底投影**：为 5 位 NPC 与 6 只小白羊脚底各附带一枚静态柔和椭圆接触影，人物立刻“稳稳踩在草地上”。

### 3.2 `high` 画质专属：局部跟随柔和太阳阴影（Shadow Camera Follow）
仅在 `quality === 'high'` 时开启 `renderer.shadowMap.enabled = true`（`THREE.PCFSoftShadowMap`）：
- 主太阳光 `shadow.mapSize` 设为 `2048 × 2048`，正交视锥仅覆盖载具周围 `±72m`（每帧以 `1.0m` 步进对齐 Texel 网格跟随载具移动，消除阴影边缘游泳抖动！）。
- **严格白名单投射**：仅对 `GullVehicleModel`、核心地标建筑（龙猫车站、古樟树、风车、小红屋、鸟居、灯塔、浮空岛、小电车）和 `NPCModels` 开启 `castShadow = true`；**25,000 株草叶与 12,000 簇花海保持 `castShadow = false`**，确保帧率损耗 `< 4 FPS`！
- 配合 `shadow.bias = -0.0005`、`shadow.normalBias = 0.04` 消除自阴影条纹，且保持吉卜力通透冷蓝环境光，阴影绝不发黑。
