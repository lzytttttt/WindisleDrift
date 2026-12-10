# 02 — 6 处实锤 3D 建模与贴地 Bug 精确修复详案

本清单全部基于 v0.9 仓库实测源码定位，每一处都给出了精确的几何原因、新坐标/姿态参数与验证方法。

---

## Bug 1：水井屋顶变成“竖直圆盘”并捅穿横梁（`src/world/FarmBuilder.ts`）

### 现状问题
- 井顶 `CylinderGeometry(0.62, 0.68, 0.12, 8)` 设置了 `rx = Math.PI / 2` 置于 `wellGround + 2.45`。
- 旋转 90° 后圆柱变成了沿 Z 轴厚 `0.12m`、XY 平面直径 `1.36m` 的**竖直大圆饼**，下半部延伸到 `wellGround + 1.77`，直接穿透 `wellGround + 2.15` 的横梁。

### 精确修复
移除错误旋转的圆柱体，改为吉卜力风格的**双坡人字瓦顶**（挂在水井局部原点 `(well.x, wellGround, well.z)` 下）：
- **屋脊高度**：`y = 2.68`（高于 `2.15` 横梁 `0.53m`，预留摇把与悬桶空间）。
- **左/右双坡瓦板**（2 块 `BoxGeometry(1.55, 0.09, 0.88)`）：
  - 左坡：中心 `(0, 2.48, -0.36)`，`rotation.x = -0.52`（约 `-30°`）
  - 右坡：中心 `(0, 2.48, +0.36)`，`rotation.x = +0.52`（约 `+30°`）
- **屋脊压瓦**：1 条 `BoxGeometry(1.62, 0.11, 0.16)` 置于 `(0, 2.69, 0)`，遮住两块坡板顶部接缝。
- **三角山墙填充（可选加分）**：在 `x = ±0.66, y = 2.42` 放两块小木三角形或横向撑梁，视觉更扎实。

---

## Bug 2：出货箱“底面悬空 7.5cm + 双盖重叠 Z-fighting”（`src/world/FarmBuilder.ts`）

### 现状问题
1. 箱体 `BoxGeometry(1.6, 0.95, 1.15)` 中心在 `binGround + 0.55`，底面落在 `binGround + 0.075` 悬空。
2. 静态 `wood` 合并数组里加了一块倾斜盖板（`y = binGround + 1.05, rx = 0.08`），同时又建了动态 `this.binLid`（`y = binGround + 1.12`），闭合时两个盖板互相穿插闪烁。

### 精确修复
1. **彻底删除**静态 `wood` 合并数组中那块多余的箱盖 `BoxGeometry(1.75, 0.12, 1.28)`。
2. 为出货箱补上 **4 根木质底脚**（`BoxGeometry(0.14, 0.12, 0.14)` 置于 `(±0.68, binGround + 0.06, ±0.46)`），底面稳稳贴合 `binGround`（并可向下多伸 `0.03m` 防微坡露缝）。
3. 将动态 `this.binLid` 挂在后沿铰链枢轴组 `binLidPivot`（位置 `(bin.x, binGround + 1.03, bin.z - 0.56)`）下，箱盖网格相对枢轴偏移 `(0, 0.055, +0.56)`：
   - 闭合角 `rotation.x = 0`（严丝合缝盖在箱体顶面 `binGround + 1.025` 上，零重叠）；
   - 开启角 `rotation.x = -0.95`（向后自然掀开，绝不穿插箱背板）。

---

## Bug 3：围栏横梁无视坡度 & 休憩标牌 `restSign` 穿入横梁（`src/world/FarmBuilder.ts`）

### 现状问题
1. 围栏无门侧整条长横梁 `rx = rz = 0`；西侧大门缺口两侧短横梁直接共用起点 `groundA` 高度。
2. `restSign` 横梁 `rotation.y = 0`，牌面却设了 `rotation.y = Math.PI / 2 - 0.45` 且仅偏移 `0.06m`，牌面斜着切入横梁内部。

### 精确修复
1. **围栏逐段贴坡**：抽一个辅助方法 `addFenceRailSegment(x0, z0, x1, z1, yOffset)`：
   - 分别采样 `y0 = terrain.getHeight(x0, z0) + yOffset` 与 `y1 = terrain.getHeight(x1, z1) + yOffset`；
   - 计算 `dx = x1 - x0`, `dz = z1 - z0`, `dy = y1 - y0`，水平距离 `horiz = Math.hypot(dx, dz)`，真实长度 `len = Math.hypot(horiz, dy)`；
   - 中点置于 `((x0+x1)/2, (y0+y1)/2, (z0+z1)/2)`，使用 `lookAt` 或 `yaw = Math.atan2(dx, dz)` + `pitch = -Math.atan2(dy, horiz)` 对齐。
   - 大门缺口两侧同样对左右两段分别调用该方法，不再共用 `groundA`。
2. **`restSign` 统一父组**：创建 `restSignGroup` 置于 `(restSign.x, groundY, restSign.z)` 并统一设置朝向 `restSignGroup.rotation.y = targetYaw`；立柱、横梁和牌面全部作为子对象沿同一局部轴摆放（牌面挂在横梁正下方 `y = 1.65, z = 0`，前后各留 `0.02m` 吊环间距），随风摆动仅绕局部 `X` 轴轻晃 `±0.03 rad`，彻底杜绝穿模。

---

## Bug 4：彩旗杆悬空脱离 & 迷你风车叶片切穿立柱（`src/world/DecorBuilder.ts`）

### 现状问题
1. `bunting_pole` 木杆在 `x = 0`，彩旗三角面却在 `x = -0.8 ~ -2.7`，既无副杆也无绳索，完全漂浮在空中。
2. `mini_windmill` 立柱中心 `(0, 0.93, 0)`，叶轮 `spinner` 中心在 `(0, 1.78, 0)`，叶片未向 `+Z` 偏移出柱体半径，旋转时直接切穿木柱。

### 精确修复
1. **`bunting_pole` 双杆 + 垂链绳索**：
   - 主杆置于 `(-1.1, 0, 0)`，副杆置于 `(+1.1, 0, 0)`（总宽 `2.2m`，紧凑且中心对称，不易戳出锚点范围）。
   - 用 8 段细圆柱或 `TubeGeometry`（`QuadraticBezierCurve3` 从 `(-1.1, 2.05, 0)` 经 `(0, 1.68, 0)` 到 `(+1.1, 2.05, 0)`）生成自然下垂的麻绳。
   - 5–6 面彩旗三角面严格采样贝塞尔曲线 `curve.getPoint(t)` 作为顶边中心，零悬空。
2. **`mini_windmill` 轴套前移**：
   - 在 `(0, 1.78, +0.10)` 增加一根横向木轴套 `CylinderGeometry(0.06, 0.06, 0.24, 8)`（`rx = Math.PI / 2`）。
   - 将叶轮 `spinner` 移至 `(0, 1.78, +0.20)`，使旋转平面与木柱表面保持至少 `0.10m` 净空；同时在 `-Z` 侧 `(0, 1.78, -0.22)` 补一片小木尾翼，外观更精致。

---

## Bug 5：山顶观景亭 & 小红屋地基埋深不足（`src/world/LandmarksBuilder.ts`）

### 现状问题
- `buildPavilion` 直径 `7.2m` 的圆柱石台底面仅在 `y - 0.025`，雪山坡地上边缘必悬空。
- `buildCottage` `5.2m × 4.2m` 石砌地基底面仅在 `y - 0.175`。

### 精确修复
- 使用 `terrain.getFootprintMinHeight(x, z, halfW, halfD)` 拿到建筑脚印最低点 `minH`。
- **山顶观景亭**：将石台底座改为从 `minH - 0.4` 向上延展至 `y + 0.52`（高度 `topY - (minH - 0.4)`，中心 `y = (topY + minH - 0.4) * 0.5`），形成稳重的山体承重石裙。
- **小红屋**：即使已纳入农庄台地压平，仍将石砌地基向下加厚至 `y - 0.65`（地上露出高度不变），双保险零漏底。

---

## Bug 6：龙猫车站阴影被台基吞没 & 溪流石退化到 `y = 0`（`src/world/LandmarksBuilder.ts`）

### 现状问题
1. `buildStation` 接触阴影圆盘画在 `y + 0.035`，完全被 `y - 0.30 ~ y + 0.20` 的石砌台基盖在肚子里。
2. `buildCreekLandmarks` 溪流漂浮石使用 `(river.y ?? 0)`，当路径点无 `.y` 属性时掉到海平面 `0`。

### 精确修复
1. **龙猫车站阴影**：将接触阴影圆盘外扩至台基外沿地表（半径从 `4.6` 调整为覆盖石台外围柔和投影，高度改为 `y - 0.02` 且仅在石台外缘可见，或使用贴合地面法线的暗色矩形晕影），同时确保石台底面用 `getFootprintMinHeight` 稳稳埋入地表。
2. **溪流石贴地**：将 `(river.y ?? 0)` 全部替换为 `this.terrain.getHeight(rx, rz) - 0.08`（微微嵌入河床/岸边 `8cm`，呈现出自然半埋溪石感）。
