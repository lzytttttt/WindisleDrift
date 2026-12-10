import { POSTCARDS } from '../config/v02Config';
import { FINALE_TOUR_CONFIG } from '../config/v10Config';
import type { SaveManager } from '../utils/SaveManager';
import { makePostcardStampDataUrl } from '../utils/ProceduralSignTexture';

const POETIC_FALLBACKS = [
  '风把第一缕晨光，轻轻放在龙猫车站的旧木梁上。',
  '云顶的雪没有声音，却记得每一位抬头看它的人。',
  '小红屋的灯还亮着，农庄的作物在风里慢慢长大。',
  '海把最后一枚金币收进口袋，明天依旧会还给你。',
];

/**
 * Cinematic overlay for the 30 s Windisle Sunset Tour: four timed panels,
 * the player's own stamped postcards, and a restrained 1.0 thank-you card.
 */
export class FinaleOverlay {
  readonly root: HTMLElement;
  private panels: HTMLElement[];
  private statsEl: HTMLElement;
  private stripEl: HTMLElement;
  private closingEl: HTMLElement;
  private save: SaveManager;
  private onExit: () => void;
  private openState = false;

  constructor(save: SaveManager, onExit: () => void) {
    this.save = save;
    this.onExit = onExit;
    this.root = document.createElement('div');
    this.root.className = 'finale-root';
    this.root.innerHTML = `
      <div class="finale-vignette"></div>
      <div class="finale-panel finale-panel-left">
        <span class="finale-kicker">WINDISLE DRIFT · 1.0 FINALE</span>
        <h2>${FINALE_TOUR_CONFIG.title}</h2>
        <p class="finale-stats"></p>
      </div>
      <div class="finale-panel finale-panel-right">
        <span class="finale-kicker">YOUR POSTCARDS</span>
        <div class="finale-postcard-strip"></div>
      </div>
      <div class="finale-panel finale-panel-center">
        <span class="finale-kicker">CHAPTER ONE COMPLETE</span>
        <h2>${FINALE_TOUR_CONFIG.closing}</h2>
        <p class="finale-thanks">谢谢你替风屿点亮每一盏灯。潮水会记得你的航线。</p>
        <button type="button" class="finale-return">返回小岛</button>
      </div>
      <button type="button" class="finale-exit" aria-label="返回小岛">返回小岛 · ESC</button>
    `;
    document.getElementById('ui-root')?.appendChild(this.root);
    this.panels = Array.from(this.root.querySelectorAll('.finale-panel'));
    this.statsEl = this.root.querySelector('.finale-stats') as HTMLElement;
    this.stripEl = this.root.querySelector('.finale-postcard-strip') as HTMLElement;
    this.closingEl = this.root.querySelector('.finale-panel-center') as HTMLElement;
    (this.root.querySelector('.finale-return') as HTMLButtonElement).addEventListener('click', () =>
      this.onExit(),
    );
    (this.root.querySelector('.finale-exit') as HTMLButtonElement).addEventListener('click', () =>
      this.onExit(),
    );
    this.renderStats();
    this.renderPostcards();
  }

  private renderStats(): void {
    const data = this.save.data;
    const explored = data.visitedLandmarks.length;
    this.statsEl.textContent =
      `第 ${data.farm.day} 天 · 晴风币 ${data.farm.coins} · 渔获 ${data.fishing.totalCaught} 尾 · ` +
      `漂流瓶邮票 ${data.bottleQuests.stamps.length} / 5 · 航海图 ${explored} 处`;
  }

  private renderPostcards(): void {
    const unlocked = dataCards(this.save);
    this.stripEl.innerHTML = unlocked.length
      ? unlocked
          .map(
            (card, index) => `
              <figure class="finale-postcard">
                <img src="${makePostcardStampDataUrl(card.title)}" alt="${card.title} 印章" />
                <figcaption><b>《${card.title}》</b><span>${card.subtitle}</span></figcaption>
                <em>${POETIC_FALLBACKS[index % POETIC_FALLBACKS.length]}</em>
              </figure>
            `,
          )
          .join('')
      : POETIC_FALLBACKS.map(
          (line) => `<p class="finale-poetic">${line}</p>`,
        ).join('');
  }

  show(): void {
    if (this.openState) return;
    this.openState = true;
    this.renderStats();
    this.renderPostcards();
    this.root.classList.add('open');
    this.setProgress(0);
  }

  hide(): void {
    this.openState = false;
    this.root.classList.remove('open');
    this.root.classList.remove('phase-0', 'phase-1', 'phase-2', 'phase-3');
  }

  get isOpen(): boolean {
    return this.openState;
  }

  /** t in [0, 1] drives the four timed panels. */
  setProgress(t: number): void {
    const clamped = Math.min(1, Math.max(0, t));
    const durations = FINALE_TOUR_CONFIG.phaseSeconds;
    const total = durations.reduce((sum, value) => sum + value, 0);
    let elapsed = clamped * total;
    let phase = 0;
    for (let i = 0; i < durations.length; i++) {
      if (elapsed < durations[i]) {
        phase = i;
        break;
      }
      elapsed -= durations[i];
      phase = Math.min(i + 1, durations.length - 1);
    }
    for (let i = 0; i < this.panels.length; i++) {
      const panel = this.panels[i];
      const active =
        i === 0 ? phase === 0 : i === 1 ? phase === 1 : i === 2 ? phase === 3 : false;
      panel.classList.toggle('active', active);
    }
    this.closingEl.classList.toggle('active', phase === 3 && clamped > 0.78);
    this.root.classList.toggle('dusk', clamped > 0.82);
  }

  dispose(): void {
    this.root.remove();
  }
}

function dataCards(save: SaveManager) {
  return POSTCARDS.filter((card) => save.data.unlockedPostcards.includes(card.id));
}
