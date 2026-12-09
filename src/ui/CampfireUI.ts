export interface CampfireActions {
  onToggleTimeLapse: () => void;
  onCycleWeather: () => void;
  onSleepToMorning: () => void;
  onCook: () => void;
  onClose: () => void;
}

/**
 * V5.3 campfire capsule: three tiny frosted buttons that preserve the "stay
 * here and watch the world breathe" promise. No new keyboard shortcuts.
 */
export class CampfireUI {
  readonly root: HTMLElement;
  private timeLapseButton: HTMLButtonElement;
  private timeLapseValue: HTMLElement;
  private actions: CampfireActions;
  private open = false;

  constructor(actions: CampfireActions) {
    this.actions = actions;
    this.root = document.createElement('div');
    this.root.className = 'campfire-ui';
    this.root.innerHTML = `
      <div class="campfire-capsule" role="group" aria-label="篝火休憩">
        <button type="button" class="campfire-btn" data-action="timelapse">
          <span class="cf-icon">⏩</span>
          <b>延时看日落 / 极光</b>
          <em>12×</em>
        </button>
        <button type="button" class="campfire-btn" data-action="weather">
          <span class="cf-icon">🌦</span>
          <b>切换天气</b>
        </button>
        <button type="button" class="campfire-btn" data-action="cook">
          <span class="cf-icon">🍲</span>
          <b>篝火料理</b>
          <kbd>E</kbd>
        </button>
        <button type="button" class="campfire-btn" data-action="sleep">
          <span class="cf-icon">🌙</span>
          <b>守火待旦</b>
          <em>跳至清晨</em>
        </button>
        <button type="button" class="campfire-btn" data-action="close">
          <span class="cf-icon">🚗</span>
          <b>收营启程</b>
          <kbd>B</kbd>
        </button>
      </div>
    `;

    const timeLapse = this.root.querySelector('button[data-action="timelapse"]') as HTMLButtonElement;
    this.timeLapseButton = timeLapse;
    this.timeLapseValue = this.root.querySelector('em') as HTMLElement;
    timeLapse.addEventListener('click', () => this.actions.onToggleTimeLapse());
    (this.root.querySelector('button[data-action="weather"]') as HTMLButtonElement).addEventListener(
      'click',
      () => this.actions.onCycleWeather(),
    );
    (this.root.querySelector('button[data-action="cook"]') as HTMLButtonElement).addEventListener(
      'click',
      () => this.actions.onCook(),
    );
    (this.root.querySelector('button[data-action="sleep"]') as HTMLButtonElement).addEventListener(
      'click',
      () => this.actions.onSleepToMorning(),
    );
    (this.root.querySelector('button[data-action="close"]') as HTMLButtonElement).addEventListener(
      'click',
      () => this.actions.onClose(),
    );

    document.getElementById('ui-root')?.appendChild(this.root);
  }

  setOpen(active: boolean): void {
    this.open = active;
    this.root.classList.toggle('open', active);
    if (!active) this.setTimeLapse(false);
  }

  get isOpen(): boolean {
    return this.open;
  }

  setTimeLapse(active: boolean): void {
    this.timeLapseButton.classList.toggle('active', active);
    this.timeLapseValue.textContent = active ? '12× 开' : '12×';
  }
}
