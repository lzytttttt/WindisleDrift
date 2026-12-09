import type { SaveManager } from '../utils/SaveManager';

/**
 * Minimal Ghibli title plate over the live 3D world. The camera cinematic is
 * owned by App; this class only handles the title copy and the two buttons.
 */
export class TitleScreen {
  readonly root: HTMLElement;
  private startBtn: HTMLButtonElement;
  private restartBtn: HTMLButtonElement;
  private openState = true;
  private restartArmed = false;
  private restartTimer: number | null = null;

  constructor(save: SaveManager, onStart: () => void, onRestart: () => void) {
    this.root = document.createElement('div');
    this.root.className = 'title-root';
    const hasSave = save.hasProgress;
    this.root.innerHTML = `
      <div class="title-vignette"></div>
      <div class="title-horizon"></div>
      <div class="title-center">
        <span class="title-kicker">WINDISLE DRIFT</span>
        <h1>风屿晴航</h1>
        <p class="title-sub">风把海与山，写成了一封慢慢打开的信</p>
        <button type="button" class="title-start">${hasSave ? '继续旅程' : '启程漫游'}</button>
        ${hasSave ? '<button type="button" class="title-restart">重新开始旅程</button>' : ''}
      </div>
      <div class="title-foot">
        <span>海陆空三栖漫游 · 手绘水粉 · 绘本居民 · 篝火露营 · 明信片</span>
        <span class="title-keys">WASD 驾驶 / Tab 地图 / B 露营 / U 巡游</span>
      </div>
    `;
    this.startBtn = this.root.querySelector('.title-start') as HTMLButtonElement;
    this.restartBtn = this.root.querySelector('.title-restart') as HTMLButtonElement | null ?? document.createElement('button');
    this.startBtn.addEventListener('click', () => {
      if (!this.openState) return;
      this.hide();
      onStart();
    });
    if (hasSave) {
      this.restartBtn.addEventListener('click', () => {
        if (!this.restartArmed) {
          this.restartArmed = true;
          this.restartBtn.textContent = '再点一次 · 清空旅程进度';
          this.restartBtn.classList.add('armed');
          if (this.restartTimer !== null) window.clearTimeout(this.restartTimer);
          this.restartTimer = window.setTimeout(() => {
            this.restartArmed = false;
            this.restartBtn.textContent = '重新开始旅程';
            this.restartBtn.classList.remove('armed');
          }, 3600);
          return;
        }
        onRestart();
      });
    }
    document.getElementById('ui-root')?.appendChild(this.root);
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
