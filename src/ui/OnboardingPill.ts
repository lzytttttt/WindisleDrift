import type { OnboardingSnapshot, OnboardingSystem } from '../gameplay/OnboardingSystem';

/**
 * Restrained top-left progress pill for the 3-step wordless onboarding.
 * It never blocks input, can be skipped with ×, and leaves permanently after
 * the golden completion shimmer.
 */
export class OnboardingPill {
  readonly root: HTMLElement;
  private textEl: HTMLElement;
  private progressEl: HTMLElement;
  private system: OnboardingSystem;
  private hideTimer: number | null = null;
  private unsubscribe: () => void;

  constructor(system: OnboardingSystem, onSkip: () => void) {
    this.system = system;
    this.root = document.createElement('div');
    this.root.className = 'onboarding-pill';
    this.root.innerHTML = `
      <span class="onboarding-pill-kicker">风屿初行</span>
      <span class="onboarding-pill-progress">0 / 3</span>
      <p class="onboarding-pill-text"></p>
      <button type="button" class="onboarding-pill-skip" aria-label="跳过新手引导">×</button>
    `;
    this.textEl = this.root.querySelector('.onboarding-pill-text') as HTMLElement;
    this.progressEl = this.root.querySelector('.onboarding-pill-progress') as HTMLElement;
    const skip = this.root.querySelector('.onboarding-pill-skip') as HTMLButtonElement;
    skip.addEventListener('click', () => onSkip());
    document.getElementById('ui-root')?.appendChild(this.root);
    this.unsubscribe = system.subscribe((snapshot) => this.render(snapshot));
  }

  private render(snapshot: OnboardingSnapshot): void {
    if (!snapshot.started) {
      this.root.classList.remove('show');
      this.root.classList.add('gone');
      return;
    }
    if (snapshot.completed) {
      this.progressEl.textContent = `${snapshot.total} / ${snapshot.total}`;
      // Returning v0.2~v0.9 travellers and skipped tours leave no trace at all.
      if (
        (snapshot.skipped && snapshot.stepsDone.length < snapshot.total) ||
        snapshot.stepsDone.length === 0
      ) {
        this.root.classList.remove('show');
        this.root.classList.add('gone');
        return;
      }
      this.root.classList.add('complete');
      this.textEl.textContent = snapshot.rewardClaimed
        ? '风屿初行完成 · +100 G 启航旅费'
        : '风屿初行完成';
      this.root.classList.add('show');
      if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);
      this.hideTimer = window.setTimeout(() => {
        this.root.classList.remove('show');
        this.root.classList.add('gone');
      }, 2800);
      return;
    }
    this.root.classList.add('show');
    this.root.classList.remove('gone', 'complete');
    const current = Math.min(snapshot.total, snapshot.progress + 1);
    this.progressEl.textContent = `${current} / ${snapshot.total}`;
    this.textEl.textContent = `风屿初行 ${current}/${snapshot.total} · ${
      this.shortLabel(snapshot.currentLabel)
    }`;
  }

  private shortLabel(label: string): string {
    const colon = label.indexOf('：');
    return colon >= 0 ? label.slice(0, colon) : label;
  }

  get isVisible(): boolean {
    return this.root.classList.contains('show') && !this.root.classList.contains('gone');
  }

  dispose(): void {
    this.unsubscribe();
    if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);
    this.root.remove();
    void this.system;
  }
}
