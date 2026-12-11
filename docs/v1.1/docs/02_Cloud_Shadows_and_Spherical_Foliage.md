# 02 — 杠杆 2：地形/草海同步移动云影与树冠球面法线

这两项改动总代码量不到 80 行，却是开放世界游戏里公认“最显高级”的视觉魔法。

---

## 1. 地形与草海同步移动云影（Cloud Shadows）

### 设计原理
- 天上已有实例化积云，但地面光照始终是均匀一片。
- 在 `terrainBiomeShader.ts` 和 `grassShader.ts` 中使用**完全相同的世界坐标 XZ 投影公式**计算一层缓慢漂移的柔和云影，确保地面草皮与立起的草叶上的云影 100% 同步移动，绝不穿帮。

### 精确 GLSL 片段（同时注入 `terrainBiomeShader.ts` 与 `grassShader.ts`）

```glsl
// 需绑定 SHARED_ART_UNIFORMS 的 uCloudTime, uWindDir, uCloudShadowStrength, uShadowTint
float hash21Cloud(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoiseCloud(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21Cloud(i + vec2(0.0, 0.0)), hash21Cloud(i + vec2(1.0, 0.0)), u.x),
    mix(hash21Cloud(i + vec2(0.0, 1.0)), hash21Cloud(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

/**
 * 返回云影遮蔽因子：0.0 = 阳光直射，1.0 = 柔和云影覆盖
 */
float sampleCloudShadow(vec2 worldXZ) {
  vec2 drift = uWindDir * (uCloudTime * 0.012);
  vec2 uv = worldXZ * 0.011 + drift;
  float n1 = valueNoiseCloud(uv);
  float n2 = valueNoiseCloud(uv * 2.15 - drift * 0.45);
  float cloud = n1 * 0.68 + n2 * 0.32;
  return smoothstep(0.54, 0.80, cloud);
}
```

### 应用方式（片元着色器光照合成后、雾效混合前）
```glsl
float cShadow = sampleCloudShadow(vWorldPos.xz) * uCloudShadowStrength;
// 云影不是单纯变黑，而是向冷蓝紫 uShadowTint 柔和偏色
col = mix(col, col * mix(vec3(0.76), uShadowTint * 1.15, 0.55), cShadow);
```

### 昼夜与天气联动（`SkyAndWeather.ts`）
- **晴天清晨/正午/黄昏**：`uCloudShadowStrength = 0.22`（明暗交错的波光草海，极具宫崎骏《起风了》质感）。
- **夜晚**：`uCloudShadowStrength = 0.0`（月夜不投射多余云影）。
- **雨天**：`uCloudShadowStrength = 0.06`（阴雨天整体柔和，避免重复压暗）。

---

## 2. 树冠球面法线重定向（`src/utils/sphericalNormals.ts`）

### 为什么低模树冠看起来“棱角分明”？
低多边形 `ConeGeometry` 或 `IcosahedronGeometry` 拼出的松树和阔叶树，每个三角面的法线都硬生生指向平面外侧，在 `MeshToonMaterial` 4 阶色带下会被切出僵硬的几何块面。

### 精确解决方案（《塞尔达：旷野之息》同款）
将树冠几何体每个顶点的法线，重写为从树冠视觉中心（略低于几何中心，使顶部更亮、底部自然过渡到暗部）向外辐射的单位向量，并与原法线按 `blend = 0.85` 混合：

```ts
import * as THREE from 'three';

/**
 * 将树冠网格的顶点法线重定向为从中心向外辐射的柔和球面法线，
 * 消除低多边形硬切面，呈现吉卜力蓬松云朵树冠质感。
 */
export function applySphericalNormals(
  geometry: THREE.BufferGeometry,
  centerOffsetY = -0.15,
  blend = 0.85,
): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const pos = geometry.getAttribute('position');
  if (!box || !pos) return geometry;

  if (!geometry.getAttribute('normal')) {
    geometry.computeVertexNormals();
  }
  const normal = geometry.getAttribute('normal');

  const center = new THREE.Vector3();
  box.getCenter(center);
  center.y += (box.max.y - box.min.y) * centerOffsetY;

  const radial = new THREE.Vector3();
  const orig = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    radial.set(
      pos.getX(i) - center.x,
      pos.getY(i) - center.y,
      pos.getZ(i) - center.z,
    );
    if (radial.lengthSq() < 1e-6) radial.set(0, 1, 0);
    else radial.normalize();

    orig.set(normal.getX(i), normal.getY(i), normal.getZ(i));
    orig.lerp(radial, blend).normalize();
    normal.setXYZ(i, orig.x, orig.y, orig.z);
  }
  normal.needsUpdate = true;
  return geometry;
}
```

### 接入点
- `LandmarksBuilder.ts` 中 `buildPines()` 的松树冠（调用 `applySphericalNormals(canopyGeo, -0.22, 0.82)`，保留一丝松枝层次又足够柔和）。
- `SceneDetailsBuilder.ts` / `FlowerSeaSystem.ts` 中所有阔叶树、灌木球与花丛簇几何体（`blend = 0.9`）。
- 零额外 DrawCall、零运行时 GPU 开销（仅构建时执行一次），且在 `tests/artUtils.test.ts` 中用纯 Node 断言所有重写后的法线为单位向量且顶部法线 `ny > 0.7`。
