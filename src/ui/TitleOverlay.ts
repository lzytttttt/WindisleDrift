import type { SaveManager } from '../utils/SaveManager';

export interface TitleOverlayCallbacks {
  onStart: () => void;
  onRestart: () => void;
}

/**
 * v1.0 live-3D title plate. No black loading veil: the real morning island is
 * already orbiting behind it. Clicking 启航 fades the plate in 350 ms while App
 * runs the 1.4 s cubic push-in to the chase camera.
 */
export class TitleOverlay {
  readonly root: HTMLElement;
  private save: SaveManager;
  private startBtn: HTMLButtonElement;
  private importBtn: HTMLButtonElement;
  private restartBtn: HTMLButtonElement | null;
  private fileInput: HTMLInputElement;
  private errorEl: HTMLElement;
  private openState = true;
  private restartArmed = false;
  private restartTimer: number | null = null;

  constructor(save: SaveManager, callbacks: TitleOverlayCallbacks) {
    this.save = save;
    const hasSave = save.hasProgress;
    this.root = document.createElement('div');
    this.root.className = 'title-root title-v1';
    this.root.innerHTML = `
      <div class="title-vignette"></div>
      <div class="title-horizon"></div>
      <div class="title-center">
        <span class="title-kicker">WINDISLE DRIFT · GHIBLI ART BOOK</span>
        <span class="title-version">v1.4 · Terroir &amp; Windbell Sprout</span>
        <h1>风屿晴航</h1>
        <p class="title-sub">风把土地与陪伴，写成了一部慢慢打开的庄园物语</p>
        <button type="button" class="title-start">${hasSave ? '继续航行' : '启航'}</button>
        <button type="button" class="title-import">导入存档</button>
        ${hasSave ? '<button type="button" class="title-restart">重新开始旅程</button>' : ''}
        <p class="title-error" role="status"></p>
      </div>
      <div class="title-foot">
        <span>风土轮作 · 灵芽小穗 · 五章庄园物语 · 旧档无损同行</span>
        <span class="title-keys">WASD 驾驶 / J 庄园手札 / G 旅行手账 / Tab 地图</span>
      </div>
      <input class="title-file" type="file" accept=".json,application/json" hidden />
    `;
    document.getElementById('ui-root')?.appendChild(this.root);
    this.startBtn = this.root.querySelector('.title-start') as HTMLButtonElement;
    this.importBtn = this.root.querySelector('.title-import') as HTMLButtonElement;
    this.restartBtn = this.root.querySelector('.title-restart') as HTMLButtonElement | null;
    this.fileInput = this.root.querySelector('.title-file') as HTMLInputElement;
    this.errorEl = this.root.querySelector('.title-error') as HTMLElement;

    this.startBtn.addEventListener('click', () => {
      if (!this.openState) return;
      this.hide();
      callbacks.onStart();
    });
    this.importBtn.addEventListener('click', () => this.fileInput.click());
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      if (!file) return;
      void this.importFile(file);
    });
    if (this.restartBtn) {
      this.restartBtn.addEventListener('click', () => {
        if (!this.restartArmed) {
          this.restartArmed = true;
          this.restartBtn!.textContent = '再点一次 · 清空旅程进度';
          this.restartBtn!.classList.add('armed');
          if (this.restartTimer !== null) window.clearTimeout(this.restartTimer);
          this.restartTimer = window.setTimeout(() => {
            this.restartArmed = false;
            this.restartBtn!.textContent = '重新开始旅程';
            this.restartBtn!.classList.remove('armed');
          }, 3600);
          return;
        }
        callbacks.onRestart();
      });
    }
  }

  private async importFile(file: File): Promise<void> {
    try {
      const text = await file.text();
      const result = this.save.importSaveJson(text);
      if (!result.ok) {
        this.errorEl.textContent = result.message;
        this.errorEl.classList.add('show');
        return;
      }
      this.importBtn.textContent = '存档已恢复 · 正在回到风屿…';
      window.setTimeout(() => window.location.reload(), 450);
    } catch {
      this.errorEl.textContent = '读取存档失败 · 当前进度未改变';
      this.errorEl.classList.add('show');
    }
  }

  get isOpen(): boolean {
    return this.openState;
  }

  hide(): void {
    if (!this.openState) return;
    this.openState = false;
    this.root.classList.add('dismissed');
    window.setTimeout(() => this.root.classList.add('gone'), 760);
  }
}
