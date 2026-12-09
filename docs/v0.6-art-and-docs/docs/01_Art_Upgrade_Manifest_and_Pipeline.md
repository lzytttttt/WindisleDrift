# 01 — v0.6 美术资源清单与异步加载管线

## 1. 内置美术资源总表（位于 `public/assets/`）

本压缩包已为你预先生成并优化完毕以下 **11 份**吉卜力风格美术资产，可直接复制进仓库根目录 `public/` 使用：

| 相对路径 (`public/` 下) | 规格 | 格式 | 用途与接入模块 |
| :--- | :--- | :--- | :--- |
| `assets/textures/watercolor_paper_grain.webp` | `1024×1024` | WebP | 无缝冷压水彩纸纹：全屏 `3% ~ 6%` 柔叠 + 地形轻微画纸质感 |
| `assets/textures/painted_grass_meadow.webp` | `1024×1024` | WebP | 无缝男鹿和雄风草地水粉笔触：融进 `terrainBiomeShader.ts` 草坡/花海底 |
| `assets/textures/painted_cliff_rock.webp` | `1024×1024` | WebP | 无缝暖灰青苔岩壁笔触：融进陡坡岩壁、溪谷石拱与孤岛海蚀岩 |
| `assets/textures/painted_wood_planks.webp` | `1024×1024` | WebP | 无缝温润雪松原木板：用于龙猫车站木棚、木栈道、木桥、风车磨坊与浅海铁轨枕木 |
| `assets/portraits/okusu.webp` | `512×512` | WebP | **大樟伯**（车站守望灵）水彩绘本立绘 → `DialogueUI` / `TravelJournalUI` |
| `assets/portraits/aoi.webp` | `512×512` | WebP | **小葵**（花海磨坊姑娘）水彩绘本立绘 → `DialogueUI` / `TravelJournalUI` |
| `assets/portraits/nami.webp` | `512×512` | WebP | **波叔**（溪谷垂钓老翁）水彩绘本立绘 → `DialogueUI` / `TravelJournalUI` |
| `assets/portraits/shiro.webp` | `512×512` | WebP | **白羽**（雪山观测员）水彩绘本立绘 → `DialogueUI` / `TravelJournalUI` |
| `assets/portraits/tomo.webp` | `512×512` | WebP | **灯叔 & 橘猫小柑**水彩绘本立绘 → `DialogueUI` / `TravelJournalUI` |
| `assets/promo/windisle_key_art.webp` | `1920×1080` | WebP | 《风屿晴航》全景主视觉原画 → 加载页柔和背景 & GitHub `README.md` 头图 |
| `assets/promo/og-image.jpg` | `1200×630` | JPEG | 社交平台分享预览图（`og:image` / `twitter:image`，兼容所有平台抓取） |

---

## 2. 单例异步贴图管理器（`src/utils/TextureLibrary.ts`）

新建轻量模块 `TextureLibrary.ts`，在 `App.ts` 分帧启动的第 1 步（`10%` 进度）并行加载 4 张 3D 纹理（总计仅几百 KB，通常 `< 120ms` 完成）：

```typescript
export interface LoadedArtTextures {
  paperGrain: THREE.Texture;
  paintedGrass: THREE.Texture;
  paintedCliff: THREE.Texture;
  paintedWood: THREE.Texture;
}
```
- **统一配置**：
  - 使用 `import.meta.env.BASE_URL` 拼接路径（如 `${import.meta.env.BASE_URL}assets/textures/painted_grass_meadow.webp`）。
  - 自动配置 `RepeatWrapping`、`LinearMipmapLinearFilter`、`SRGBColorSpace` 与各向异性过滤 `anisotropy = Math.min(4, maxAniso)`。
  - 若单张加载失败，返回预生成的 `1×1` 中性灰白 `DataTexture` 兜底，保证游戏永远不会因静态资源异常而崩溃。
- **NPC 立绘按需预加载**：5 张 `512×512` 立绘由浏览器原生 `<img>` 标签加载（附带 `decoding="async"` 与圆角绘本相框样式），不占用 WebGL 显存！
