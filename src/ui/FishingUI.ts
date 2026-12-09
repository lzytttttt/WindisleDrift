import { BOTTLE_LETTERS } from '../config/v08Config';
import type { FishingSystem } from '../gameplay/FishingSystem';

export interface FishingUIActions {
  onPrimary: () => void;
  onDismiss: () => void;
  onHold: (holding: boolean) => void;
}

/**
 * Cozy fishing overlay: soft contextual prompt, the golden "!" bite cue, a
 * one-line sea-breeze tension bar and a storybook catch card.
 */
export class FishingUI {
  readonly root: HTMLElement;
  private promptEl: HTMLElement;
  private panel: HTMLElement;
  private statusEl: HTMLElement;
  private zoneEl: HTMLElement;
  private biteEl: HTMLElement;
  private reelBar: HTMLElement;
  private reelFill: HTMLElement;
  private reelTension: HTMLElement;
  private reelSafe: HTMLElement;
  private burstBadge: HTMLElement;
  private resultCard: HTMLElement;
  private actions: FishingUIActions;
  private resultKey = '';
  private promptVisible = false;

  constructor(actions: FishingUIActions) {
    this.actions = actions;
    this.root = document.createElement('div');
    this.root.className = 'fishing-root';
    this.root.innerHTML = `
      <div class="fishing-prompt"><kbd>F</kbd><span>抛竿垂钓</span></div>
      <div class="fishing-panel">
        <div class="fishing-panel-kicker">SEA BREEZE FISHING</div>
        <div class="fishing-zone"></div>
        <div class="fishing-status">静候海风</div>
        <div class="fishing-bite">!</div>
        <div class="fishing-burst-badge">挣扎中 · 松手卸力</div>
        <div class="fishing-reel" aria-label="海风收线条">
          <div class="fishing-reel-safe"></div>
          <div class="fishing-reel-tension"></div>
          <div class="fishing-reel-progress"><i></i></div>
          <div class="fishing-reel-labels"><span>放线</span><span>淡青安全区</span><span>收线</span></div>
        </div>
        <div class="fishing-cancel"><kbd>Esc</kbd> 收竿</div>
      </div>
      <div class="fishing-result" role="dialog" aria-label="渔获图鉴">
        <div class="fishing-result-art"></div>
        <div class="fishing-result-body">
          <span class="fishing-result-kicker">CATCH OF THE DAY</span>
          <h3></h3>
          <div class="fishing-result-meta"></div>
          <p></p>
          <div class="fishing-letter"></div>
          <button type="button" class="fishing-result-close">收下这份海风</button>
        </div>
      </div>
    `;
    this.promptEl = this.root.querySelector('.fishing-prompt') as HTMLElement;
    this.panel = this.root.querySelector('.fishing-panel') as HTMLElement;
    this.statusEl = this.root.querySelector('.fishing-status') as HTMLElement;
    this.zoneEl = this.root.querySelector('.fishing-zone') as HTMLElement;
    this.biteEl = this.root.querySelector('.fishing-bite') as HTMLElement;
    this.reelBar = this.root.querySelector('.fishing-reel') as HTMLElement;
    this.reelFill = this.root.querySelector('.fishing-reel-progress i') as HTMLElement;
    this.reelTension = this.root.querySelector('.fishing-reel-tension') as HTMLElement;
    this.reelSafe = this.root.querySelector('.fishing-reel-safe') as HTMLElement;
    this.burstBadge = this.root.querySelector('.fishing-burst-badge') as HTMLElement;
    this.resultCard = this.root.querySelector('.fishing-result') as HTMLElement;

    this.panel.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      this.actions.onPrimary();
      this.actions.onHold(true);
    });
    this.resultCard.addEventListener('pointerdown', (event) => {
      if ((event.target as HTMLElement).closest('button')) return;
      event.preventDefault();
      this.actions.onPrimary();
    });
    (this.root.querySelector('.fishing-result-close') as HTMLButtonElement).addEventListener(
      'click',
      (event) => {
        event.stopPropagation();
        this.actions.onDismiss();
      },
    );
    window.addEventListener('pointerup', () => this.actions.onHold(false));
    window.addEventListener('pointercancel', () => this.actions.onHold(false));
    document.getElementById('ui-root')?.appendChild(this.root);
  }

  setPrompt(text: string | null): void {
    const visible = Boolean(text);
    if (visible === this.promptVisible && (!text || this.promptEl.querySelector('span')?.textContent === text)) {
      return;
    }
    this.promptVisible = visible;
    this.root.classList.toggle('prompting', visible);
    if (text) {
      const span = this.promptEl.querySelector('span');
      if (span) span.textContent = text.replace(/^\[F\]\s*/, '');
    }
  }

  update(fishing: FishingSystem): void {
    const phase = fishing.phase;
    const result = fishing.lastResult;
    const open = phase !== 'idle' || result !== null;
    this.root.classList.toggle('open', open);
    this.root.classList.toggle('prompting', this.promptVisible && !open);
    this.panel.classList.toggle('visible', phase !== 'idle' && phase !== 'result');
    this.root.classList.toggle('biting', phase === 'bite');
    this.root.classList.toggle('reeling', phase === 'reeling');
    this.resultCard.classList.toggle('visible', result !== null);

    if (phase === 'casting') {
      this.zoneEl.textContent = `正在抛竿 · ${fishing.spotName}`;
      this.statusEl.textContent = '红白浮漂划过一道弧线，轻轻落进水里';
    } else if (phase === 'waiting') {
      this.zoneEl.textContent = `${fishing.zoneLabel} · 浮漂随浪轻晃`;
      this.statusEl.textContent = '静候咬钩 · 海风正把水纹吹成细碎的银线';
    } else if (phase === 'bite') {
      this.zoneEl.textContent = `${fishing.zoneLabel} · 咬钩！`;
      this.statusEl.textContent = '按 Space / F 或点击水面，轻松收竿';
    } else if (phase === 'reeling') {
      this.zoneEl.textContent = `${fishing.zoneLabel} · 海风收线条`;
      this.statusEl.textContent = fishing.isBursting
        ? '🐟 鱼儿正在挣扎！松开收线键，让张力落回淡青区'
        : fishing.burstWarning
          ? '浮漂剧烈震颤 · 下一秒就要发力，准备好松手'
          : '按住 Space / F 或点击，让浮漂停在淡青安全区';
    } else if (phase === 'result') {
      this.zoneEl.textContent = `${fishing.zoneLabel} · 渔获`;
      this.statusEl.textContent = '把这份海风收进旅行手账';
    }
    this.biteEl.classList.toggle('show', phase === 'bite');
    this.reelBar.classList.toggle('show', phase === 'reeling');
    this.root.classList.toggle('bursting', phase === 'reeling' && fishing.isBursting);
    this.root.classList.toggle('burst-warning', phase === 'reeling' && fishing.burstWarning);
    this.burstBadge.classList.toggle('show', phase === 'reeling' && (fishing.isBursting || fishing.burstWarning));
    if (this.burstBadge.classList.contains('show')) {
      this.burstBadge.textContent = fishing.isBursting
        ? '挣扎中 · 松手卸力'
        : '要发力了 · 准备松手';
    }
    if (phase === 'reeling') {
      const tension = fishing.reelTension;
      const danger = fishing.isBursting || tension > fishing.safeZoneMax;
      const warning = !danger && tension > fishing.safeZoneMax - 0.15;
      const color = danger ? '#ef4444' : warning ? '#f59e0b' : '#f8fafc';
      this.root.style.setProperty('--tension-color', color);
      this.root.style.setProperty('--safe-left', `${(fishing.safeZoneMin * 100).toFixed(2)}%`);
      this.root.style.setProperty('--safe-width', `${(fishing.safeZoneWidth * 100).toFixed(2)}%`);
      this.reelSafe.style.left = `${(fishing.safeZoneMin * 100).toFixed(2)}%`;
      this.reelSafe.style.width = `${(fishing.safeZoneWidth * 100).toFixed(2)}%`;
      this.reelTension.style.setProperty('--tension', tension.toFixed(3));
      this.reelFill.style.width = `${Math.round(fishing.reelProgress * 100)}%`;
    }

    if (result) {
      const key = `${result.fishId}_${result.lengthCm}_${result.letterIndex ?? '-'}`;
      if (key !== this.resultKey) {
        this.resultKey = key;
        this.renderResult(fishing);
      }
    } else {
      this.resultKey = '';
    }
  }

  private renderResult(fishing: FishingSystem): void {
    const result = fishing.lastResult;
    if (!result) return;
    const title = this.resultCard.querySelector('h3') as HTMLElement;
    const meta = this.resultCard.querySelector('.fishing-result-meta') as HTMLElement;
    const desc = this.resultCard.querySelector('p') as HTMLElement;
    const letterEl = this.resultCard.querySelector('.fishing-letter') as HTMLElement;
    const art = this.resultCard.querySelector('.fishing-result-art') as HTMLElement;
    const letter =
      result.letterIndex !== null
        ? BOTTLE_LETTERS.find((entry) => entry.index === result.letterIndex) ?? null
        : null;
    title.textContent = result.name;
    meta.textContent = result.isBottle
      ? letter?.from ?? '旧时代的信'
      : `${result.lengthCm.toFixed(1)} cm · 晴风渔获`;
    if (result.isBottle) {
      desc.textContent = result.description;
      letterEl.style.display = 'block';
      letterEl.innerHTML = letter
        ? `<span>${letter.title}</span><p>${letter.body}</p>`
        : '';
      art.textContent = '🍾';
      art.classList.add('bottle');
    } else {
      desc.textContent = result.description;
      letterEl.style.display = 'none';
      art.textContent = result.fishId === 'moon_jelly' ? '🪼' : result.fishId === 'pearl_shell' ? '🐚' : '🐟';
      art.classList.remove('bottle');
    }
  }

  get isOpen(): boolean {
    return this.root.classList.contains('open');
  }
}
