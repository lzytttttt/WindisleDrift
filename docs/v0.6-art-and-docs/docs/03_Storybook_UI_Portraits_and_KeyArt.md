# 03 — 绘本立绘 UI、居民图鉴与门面原画接入规范

## 1. 5 位 NPC 水彩绘本立绘接入（`src/ui/DialogueUI.ts`）

将 `public/assets/portraits/{okusu,aoi,nami,shiro,tomo}.webp` 接入现有绘本风对话框，瞬间赋予角色灵魂：
- **布局设计**：
  - 在暖米纸对话框左侧嵌入一个 `108×108px`（移动端 `76×76px`）的圆角水彩相框（`border: 3px solid #E5D4B3; box-shadow: 0 4px 12px rgba(60,45,30,0.16); border-radius: 14px;`），略微向上探出对话框顶边 `16px` 制造灵动的绘本层次感。
  - 根据当前对话的 `npcId` 自动映射路径：`${import.meta.env.BASE_URL}assets/portraits/${npcId}.webp`。
  - **情绪微动效**：当对话节点带有 `emote: 'happy' | 'wave' | 'surprise'` 时，立绘卡片触发一次轻快的 CSS 弹性缩放微跳（`@keyframes portraitBounce`，`0.35s`），极具任天堂/吉卜力文字冒险游戏的灵动感。

---

## 2. 旅行手账升级：「晴风居民与委托」绘本卡片（`TravelJournalUI.ts`）

- 在 `TravelJournalUI.ts` 的委托页或独立「岛屿居民」子区域中，以 5 张精美的圆角水彩立绘卡片展示 5 位 NPC：
  - **未曾交谈过**：立绘呈柔和半透明剪影/灰度，标题显示 `???（去林间车站/花海/溪谷/雪山/星潮孤岛拜访）`；
  - **已交谈/结识**：立绘完整点亮为明快水彩，并附带一句角色简介与当前委托进度，成为玩家探索全图的额外小惊喜！
- 在 `WorldMapUI.ts` 的手绘水彩大地图上，悬停任意 NPC 标记时也可弹出微型圆形头像预览。

---

## 3. 全景主视觉原画与社交分享封面（`index.html` & `README.md`）

1. **优雅的加载画面背景**：
   - 将 `public/assets/promo/windisle_key_art.webp` 作为 `index.html` 首屏加载遮罩的柔和模糊背景（叠加一层半透明暖米纸渐层，居中显示标题「风屿晴航」与分帧进度条），让玩家在等待 WebGL 编译的 0.5~1 秒里第一眼就被吉卜力画风俘获！
   - 加载完成并淡出至 3D 实时巡航 `TitleScreen` 时无缝衔接。
2. **Open Graph 社交分享卡片（`index.html` `<head>`）**：
   ```html
   <meta property="og:title" content="风屿晴航 · Windisle Drift" />
   <meta property="og:description" content="Three.js 吉卜力风格海陆空三栖梦幻开放世界：驾驶海鸥号漫游龙猫车站、花海、雪山与浅海铁轨。" />
   <meta property="og:image" content="https://lzytttttt.github.io/WindisleDrift/assets/promo/og-image.jpg" />
   <meta name="twitter:card" content="summary_large_image" />
   ```
3. **GitHub 仓库 `README.md` 门面升级**：
   - 在 `README.md` 最顶部嵌入 `![Windisle Drift Key Art](./public/assets/promo/windisle_key_art.webp)` 作为英雄主视觉头图，项目开源展示质感直接拉满！
