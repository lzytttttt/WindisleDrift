# 01 — 农庄与小红屋平滑台地压平规范（`TerrainSampler.ts`）

## 1. 根因诊断
审阅 `src/world/TerrainSampler.ts`（271 行）后确认：`getHeight(x, z)` 目前仅对盘山公路 `MOUNTAIN_ROAD` 做了压平（`road.distance < 13`）。而小红屋、农田 `6×4` 网格、水井、出货箱、工坊和 8 个庭院摆件锚点所在的矩形区域 `x ∈ [16, 42], z ∈ [-3, 19]` 仍叠加了连续丘陵噪声 `fbm2`，导致：
- 农田东西两端存在明显高差，围栏横梁悬空/入地；
- 小红屋 `5.2m × 4.2m` 地基边缘高差可能超出 `0.175m` 埋深；
- 摆件统一抬高 `+0.02m` 后在斜坡上出现“一侧悬空、一侧埋土”。

---

## 2. 平滑台地数学模型

在 `src/config/worldConfig.ts`（或 `src/config/v10Config.ts`）新增常量 `HOMESTEAD_PLATEAU`：

```ts
export const HOMESTEAD_PLATEAU = {
  /** 覆盖小红屋 (19.2, -0.15) 到农庄东缘 (40.5, 17.5) 的椭圆中心 */
  centerX: 28.5,
  centerZ: 8.5,
  /** 椭圆半轴：X 向 15.5m 覆盖 [13, 44]，Z 向 12.5m 覆盖 [-4, 21] */
  innerRx: 14.5,
  innerRz: 11.5,
  /** 过渡带宽度（与自然丘陵平滑融合，避免出现生硬台阶） */
  blendWidth: 10.5,
} as const;
```

### 在 `TerrainSampler.ts` 中的计算步骤
1. 在构造 `TerrainSampler` 时，先用**不含台地压平**的基础高度函数计算一次中心点 `(centerX, centerZ)` 的自然标高，缓存为 `this.homesteadBaseY`（这样不会破坏现有世界整体海拔、海平面或盘山公路衔接）。
2. 在 `getHeight(x, z)` 计算完自然丘陵、花丘、雪山、溪谷与道路插值后（或紧接在道路压平之前，优先于丘陵噪声）：
   ```ts
   const dx = (x - HOMESTEAD_PLATEAU.centerX) / HOMESTEAD_PLATEAU.innerRx;
   const dz = (z - HOMESTEAD_PLATEAU.centerZ) / HOMESTEAD_PLATEAU.innerRz;
   const ellipDist = Math.hypot(dx, dz); // <= 1.0 表示完全在台地内
   const outerNorm = 1 + HOMESTEAD_PLATEAU.blendWidth / Math.min(HOMESTEAD_PLATEAU.innerRx, HOMESTEAD_PLATEAU.innerRz);
   if (ellipDist < outerNorm) {
     // 1.0 在椭圆内部，平滑衰减至 0.0
     const flatWeight = 1 - smoothstep(1.0, outerNorm, ellipDist);
     h = h + (this.homesteadBaseY - h) * flatWeight;
   }
   ```
3. **边界冲突检查**：
   - 西侧最近溪流钓点 `creek_arch` 在 `(-80, 13)`，距离台地外缘 `> 70m`，零冲突。
   - 南侧浅海铁轨钓点 `south_rail` 在 `(43, 54)`，距离台地外缘 `> 20m`，零冲突。
   - 龙猫车站与盘山公路若部分靠近台地北/西缘，务必保证 `MOUNTAIN_ROAD` 的道路平滑权重在台地压平**之后**或通过加权混合，避免在道路边缘产生折痕。

---

## 3. 通用贴地辅助函数（供所有 Builder 复用）

在 `src/world/TerrainSampler.ts` 导出两个轻量工具方法，彻底杜绝单点估算：

1. **`getFootprintMinHeight(x: number, z: number, halfW: number, halfD: number): number`**
   - 采样中心点 + 4 个角点 `(x ± halfW, z ± halfD)`，返回 5 点中的**最低地形高度**。
   - 适用于无台地压平的野外建筑（山顶观景亭、龙猫车站、市集摊位）：将地基裙座底面延展至 `minH - 0.35`，即可在数学上 100% 保证零悬空。
2. **`getNormal(x, z)` 验证**：
   - 台地内部任意点法线应满足 `normal.y >= 0.998`，确保阴影圆盘、野餐垫和农田地块完全贴合地面。

---

## 4. 纯 Node 自动化回归测试（`tests/terrainPlateau.test.ts`）

在 `tests/` 中新增纯 Node 单元测试：
- 断言农田 24 块地块中心点的 `max(h) - min(h) < 0.02`。
- 断言小红屋 4 个角点 `(19.2 ± 2.6, -0.15 ± 2.1)` 的高度极差 `< 0.05`。
- 断言 8 个重组后的 `DECOR_ANCHORS` 中心点均位于平缓台地或平滑过渡区内，坡度 `normal.y >= 0.98`。
- 断言台地过渡带外缘（`ellipDist ∈ [1.0, outerNorm]`）不存在高度突变（相邻 `1m` 采样差 `< 0.45m`）。
