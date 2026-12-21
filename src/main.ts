import './styles.css';
import './styles-artbook.css';
import './styles-homestead.css';
import './styles-homestead-hud.css';
import './styles-dungeon.css';
import { App } from './App';
import { reportBootProgress } from './utils/async';
import { assetUrl } from './utils/TextureLibrary';

// Paint the v0.7 key art behind the loading plate before the world bakes.
// The URL is made absolute because relative URLs inside CSS custom properties
// resolve against the stylesheet, not the document (breaking GitHub Pages subpaths).
document.getElementById('loading-screen')?.style.setProperty(
  '--key-art',
  `url("${new URL(assetUrl('assets/promo/windisle_key_art.webp'), document.baseURI).href}")`,
);

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;

async function boot(): Promise<void> {
  if (!canvas) return;
  try {
    const app = await App.create(canvas);
    (window as unknown as { __windisle: App; __bootMs: number }).__windisle = app;
    app.start();
  } catch (error) {
    console.error('[Windisle Drift] failed to start', error);
    reportBootProgress(0, '海风迷路了… 请刷新页面再试一次');
  }
}

// Let the warm loading plate paint before the procedural world bakes.
requestAnimationFrame(() => requestAnimationFrame(() => void boot()));
