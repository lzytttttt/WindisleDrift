import './styles.css';
import { App } from './App';
import { reportBootProgress } from './utils/async';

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
