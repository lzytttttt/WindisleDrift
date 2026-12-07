import './styles.css';
import { App } from './App';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const loadingSub = document.querySelector('.loading-sub') as HTMLElement | null;

function boot(): void {
  if (!canvas) return;
  try {
    const start = performance.now();
    const app = new App(canvas);
    (window as unknown as { __windisle: App; __bootMs: number }).__windisle = app;
    (window as unknown as { __windisle: App; __bootMs: number }).__bootMs = performance.now() - start;
    console.info(`[Windisle Drift] world ready in ${((performance.now() - start) / 1000).toFixed(2)} s`);
    app.start();
  } catch (error) {
    console.error('[Windisle Drift] failed to start', error);
    if (loadingSub) {
      loadingSub.textContent = '海风迷路了… 请刷新页面再试一次';
    }
  }
}

// Let the loading art paint before the procedural world bakes.
requestAnimationFrame(() => requestAnimationFrame(boot));
