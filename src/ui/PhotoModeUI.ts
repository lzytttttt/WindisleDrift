import { PHOTO_FILTERS, type PhotoFilterDef } from '../config/v04Config';

/**
 * Photo mode chrome: 2.35:1 cinemascope bars, focal length readout, four
 * Ghibli film looks, clean PNG export and a stamped postcard export.
 */
export class PhotoModeUI {
  readonly root: HTMLElement;
  private fovLabel: HTMLElement;
  private cinema = false;
  private active = false;
  private filter: PhotoFilterDef = PHOTO_FILTERS[0];
  private filterButtons = new Map<string, HTMLButtonElement>();
  private screenshotHandler: (() => void) | null = null;
  private postcardHandler: (() => void) | null = null;
  private exitHandler: (() => void) | null = null;
  private filterHandler: ((filter: PhotoFilterDef) => void) | null = null;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'photo-root';
    const filterButtons = PHOTO_FILTERS.map(
      (filter, index) =>
        `<button type="button" class="photo-filter ${index === 0 ? 'on' : ''}" data-filter="${filter.id}">${filter.name}</button>`,
    ).join('');
    this.root.innerHTML = `
      <div class="cinema-bar top"></div>
      <div class="photo-topline">
        <span class="photo-tag">拍照模式</span>
        <span class="photo-fov">FOV <b>50</b>°</span>
        <span class="photo-tip">拖拽环绕 · 滚轮焦距 · 选择胶片色调</span>
      </div>
      <div class="photo-filters">${filterButtons}</div>
      <div class="photo-vignette"></div>
      <div class="photo-bar">
        <button type="button" class="photo-btn" data-action="cinema">2.35 : 1 遮幅</button>
        <button type="button" class="photo-btn" data-action="shot">导出纯净 PNG</button>
        <button type="button" class="photo-btn primary" data-action="postcard">导出纪念明信片</button>
        <button type="button" class="photo-btn" data-action="exit">退出 P</button>
      </div>
      <div class="cinema-bar bottom"></div>
      <div class="photo-flash"></div>
    `;
    this.fovLabel = this.root.querySelector('.photo-fov b') as HTMLElement;
    const cinemaBtn = this.root.querySelector('[data-action="cinema"]') as HTMLButtonElement;
    const shotBtn = this.root.querySelector('[data-action="shot"]') as HTMLButtonElement;
    const postcardBtn = this.root.querySelector('[data-action="postcard"]') as HTMLButtonElement;
    const exitBtn = this.root.querySelector('[data-action="exit"]') as HTMLButtonElement;

    cinemaBtn.addEventListener('click', () => {
      this.cinema = !this.cinema;
      this.root.classList.toggle('cinema', this.cinema);
      cinemaBtn.classList.toggle('on', this.cinema);
    });
    shotBtn.addEventListener('click', () => {
      this.flash();
      this.screenshotHandler?.();
    });
    postcardBtn.addEventListener('click', () => {
      this.flash();
      this.postcardHandler?.();
    });
    exitBtn.addEventListener('click', () => this.exitHandler?.());
    for (const button of this.root.querySelectorAll('button[data-filter]')) {
      const el = button as HTMLButtonElement;
      this.filterButtons.set(el.dataset.filter ?? '', el);
      el.addEventListener('click', () => this.selectFilter(el.dataset.filter ?? 'clear'));
    }
    document.getElementById('ui-root')?.appendChild(this.root);
  }

  private flash(): void {
    const flash = this.root.querySelector('.photo-flash') as HTMLElement;
    flash.classList.remove('flash');
    void flash.offsetWidth;
    flash.classList.add('flash');
  }

  selectFilter(id: string): void {
    const filter = PHOTO_FILTERS.find((f) => f.id === id) ?? PHOTO_FILTERS[0];
    this.filter = filter;
    for (const [key, button] of this.filterButtons) button.classList.toggle('on', key === filter.id);
    const vignette = this.root.querySelector('.photo-vignette') as HTMLElement;
    vignette.style.background = `radial-gradient(ellipse at center, transparent 55%, rgba(36, 28, 22, ${filter.vignette}) 100%), ${filter.tint}`;
    this.filterHandler?.(filter);
  }

  onScreenshot(handler: () => void): void {
    this.screenshotHandler = handler;
  }

  onPostcard(handler: () => void): void {
    this.postcardHandler = handler;
  }

  onExit(handler: () => void): void {
    this.exitHandler = handler;
  }

  onFilterChange(handler: (filter: PhotoFilterDef) => void): void {
    this.filterHandler = handler;
  }

  setActive(active: boolean): void {
    this.active = active;
    this.root.classList.toggle('open', active);
    if (!active) {
      this.root.classList.remove('cinema');
      this.cinema = false;
      const btn = this.root.querySelector('[data-action="cinema"]') as HTMLButtonElement;
      btn.classList.remove('on');
      this.selectFilter('clear');
    }
  }

  get isOpen(): boolean {
    return this.active;
  }

  get currentFilter(): PhotoFilterDef {
    return this.filter;
  }

  setFov(fov: number): void {
    this.fovLabel.textContent = String(Math.round(fov));
  }

  get cinemaEnabled(): boolean {
    return this.cinema;
  }
}
