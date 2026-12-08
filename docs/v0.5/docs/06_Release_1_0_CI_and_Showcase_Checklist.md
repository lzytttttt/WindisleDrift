# 06 — v0.5 验收清单、GitHub Pages 自动部署与 1.0 开源展示规范

## 1. GitHub Actions 自动部署模板（`.github/workflows/deploy.yml`）

```yaml
name: Deploy Windisle Drift to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npm run typecheck
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist

  deploy:
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

> 推送后在 GitHub 仓库 `Settings → Pages → Build and deployment` 中选择 **GitHub Actions**，约 1 分钟即可通过 `https://lzytttttt.github.io/WindisleDrift/` 公开访问。

---

## 2. v0.5 大师级打磨验收清单

### 2.1 图形与着色器统一性
- [ ] **雪山实时阴影回归**：白雪云顶山上的覆雪针叶松、木屋、鸟居与「海鸥号」在雪地上投射出清透的冷蓝阴影，阳光面仍保留细微晶莹闪烁。
- [ ] **草地与花海阴影融合**：High 档下古樟树下与风车阴影内的草叶和野花自然压暗偏冷蓝，彻底告别“阴影里的发光草”。
- [ ] **浅海焦散与柔光束**：浅海铁轨与溪谷浅滩可见温柔闪烁的水底焦散光网；晴日古樟树洒下柔光柱，夜晚孤岛灯塔光锥柔和羽化。

### 2.2 沉浸感、巡游与新手体验
- [ ] **活态篝火**：按 `B` 扎营后海浪、云朵、浅海电车、飘雪、萤火虫照常流动；开启 `12x` 延时可丝滑观赏日落与极光；附近小羊/橘猫会凑近陪伴。
- [ ] **智能巡游**：`ScenicAutopilot` 在大陆环线与跨海登岛线均稳定行驶，遇障自动绕行/脱困，且无每帧 GC 抖动。
- [ ] **前 60 秒引导**：清空存档以新玩家视角体验 1 分钟，6 条情境微提示时机恰当、文案温柔且不遮挡视线。

### 2.3 工程与发布健康度
- [ ] Ubuntu Linux CI（GitHub Actions）下 `npm run typecheck && npm run build` 一次性绿灯通过（零大小写报错）。
- [ ] High 档 Draw Calls `<= 175`、1080p 核显 `>= 60 FPS`；Low 档移动端流畅不黑屏。
- [ ] 用拍照模式 `P` 导出 3~4 张最惊艳的带邮戳明信片（如黄昏龙猫车站、浅海小电车、太阳雨彩虹桥、雪山极光滑翔）放入仓库 `docs/screenshots/` 并在根 `README.md` 顶部展示，开源质感瞬间拉满！
