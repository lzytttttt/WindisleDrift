/**
 * Photo mode chrome: 2.35:1 cinemascope bars, focal length readout, PNG
 * export and a quiet exit. Physics pauses while the world keeps breathing.
 */
export class PhotoModeUI {
  readonly root: HTMLElement;
  private fovLabel: HTMLElement;
  private cinema = false;
  private active = false;
  private screenshotHandler: (() => void) | null = null;
  private exitHandler: (() => void) | null = null;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'photo-root';
    this.root.innerHTML = `
      <div class="cinema-bar top"></div>
      <div class="photo-topline">
        <span class="photo-tag">拍照模式</span>
        <span class="photo-fov">FOV <b>50</b>°</span>
        <span class="photo-tip">拖拽环绕 · 滚轮焦距</span>
      </div>
      <div class="photo-bar">
        <button type="button" class="photo-btn" data-action="cinema">2.35 : 1 遮幅</button>
        <button type="button" class="photo-btn primary" data-action="shot">导出 PNG</button>
        <button type="button" class="photo-btn" data-action="exit">退出 P</button>
      </div>
      <div class="cinema-bar bottom"></div>
      <div class="photo-flash"></div>
    `;
    this.fovLabel = this.root.querySelector('.photo-fov b') as HTMLElement;
    const cinemaBtn = this.root.querySelector('[data-action="cinema"]') as HTMLButtonElement;
    const shotBtn = this.root.querySelector('[data-action="shot"]') as HTMLButtonElement;
    const exitBtn = this.root.querySelector('[data-action="exit"]') as HTMLButtonElement;

    cinemaBtn.addEventListener('click', () => {
      this.cinema = !this.cinema;
      this.root.classList.toggle('cinema', this.cinema);
      cinemaBtn.classList.toggle('on', this.cinema);
    });
    shotBtn.addEventListener('click', () => {
      const flash = this.root.querySelector('.photo-flash') as HTMLElement;
      flash.classList.remove('flash');
      void flash.offsetWidth;
      flash.classList.add('flash');
      this.screenshotHandler?.();
    });
    exitBtn.addEventListener('click', () => this.exitHandler?.());
    document.getElementById('ui-root')?.appendChild(this.root);
  }

  onScreenshot(handler: () => void): void {
    this.screenshotHandler = handler;
  }

  onExit(handler: () => void): void {
    this.exitHandler = handler;
  }

  setActive(active: boolean): void {
    this.active = active;
    this.root.classList.toggle('open', active);
    if (!active) {
      this.root.classList.remove('cinema');
      this.cinema = false;
      const btn = this.root.querySelector('[data-action="cinema"]') as HTMLButtonElement;
      btn.classList.remove('on');
    }
  }

  get isOpen(): boolean {
    return this.active;
  }

  setFov(fov: number): void {
    this.fovLabel.textContent = String(Math.round(fov));
  }

  get cinemaEnabled(): boolean {
    return this.cinema;
  }
}
