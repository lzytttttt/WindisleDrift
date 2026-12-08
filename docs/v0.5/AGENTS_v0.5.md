# AGENTS_v0.5.md — 《风屿晴航》v0.5 大师级打磨 AI 编程守则

> v0.5 的核心关键词不是“堆功能”，而是 **「克制、统一、丝滑、可发布」**。AI 助手在执行 V5.1–V5.5 时须严格遵守以下纪律。

---

## 1. 拒绝功能膨胀，一切为“第一眼质感”服务

1. **不新增多余快捷键**：当前已有 15+ 快捷键，v0.5 **禁止再增加新的键盘按键**；所有新增交互（如篝火延时看日落、切换巡游路线）均通过极简上下文浮动按钮或现有按键完成。
2. **光照与阴影绝对统一**：
   - 修改 `terrainBiomeShader.ts`、`grassShader.ts`、`flowerShader.ts` 时，确保**地形、积雪、草叶、花海在进入同一片太阳阴影区时具有一致的冷蓝紫暗部色相（`uShadowTint` / `uSnowShadow`）**，彻底消灭“暗地亮草”和“雪地无影”。
3. **零每帧 GC 与零内存泄漏**：
   - `ScenicAutopilot.ts`、阴影跟随更新、焦散时间传递、情境提示判定严禁在热循环中 `new THREE.Vector3()` 或频繁创建 DOM 节点。

---

## 2. 跨平台与 Linux CI 严格规范

1. **文件名大小写 100% 严格匹配**：
   - GitHub Actions 运行在大小写敏感的 Ubuntu Linux 上。所有 `import` 路径必须与磁盘实际文件名逐字大小写一致（重点修复 `PostCardSystem.ts` vs `PostcardSystem`）。
   - 在本地使用 `git mv` 重命名大小写冲突文件，避免 Git 在 macOS/Windows 上忽略大小写变更。
2. **性能不退化红线**：
   - 草地/花海采样阴影采用**每顶点单次 1-tap 采样（仅 High 档开启，通过 `#ifdef USE_GRASS_SHADOW` 或 uniform 开关控制）**，绝不在草叶片元里做昂贵的 9-tap PCF！
   - High 档 Draw Calls 严格保持 `<= 175`，1080p 核显稳定 `60 FPS`。

---

## 3. 每阶段自检标准

1. `npm run typecheck && npm run build` 零错误、零警告。
2. 在浏览器验证 `window.__windisle` 启动正常，High/Medium/Low 三档画质切换无 WebGL 报错。
3. 篝火模式下海浪、云朵、浅海电车、飘雪与时间流逝均正常运转。
