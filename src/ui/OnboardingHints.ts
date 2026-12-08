import type { VehicleState } from '../core/types';
import type { SaveManager } from '../utils/SaveManager';

interface HintCopy {
  id: string;
  keyboard: string;
  touch: string;
}

const WELCOME: HintCopy = {
  id: 'welcome',
  keyboard: '按 WASD 漫游晴风大陆；靠近古樟树下的大樟伯，按 F 交谈或按 E 鸣笛',
  touch: '拖动左下摇杆漫游晴风大陆；靠近大樟伯时轻点「交谈」或「汽笛」',
};

const WATER: HintCopy = {
  id: 'water',
  keyboard: '放心冲入大海吧，海鸥号会自动收轮化作小艇航行',
  touch: '放心冲向大海吧，海鸥号会自动收轮化作小艇航行',
};

const DRIFT: HintCopy = {
  id: 'drift',
  keyboard: '过弯时按住 Space 可拉出优雅漂移，松手触发顺风小加速',
  touch: '高速过弯时按住「跃浪」可拉出优雅漂移，松手触发顺风小加速',
};

const GLIDE: HintCopy = {
  id: 'glide',
  keyboard: '从雪山或高崖跃出后按住 Space，即可展开复古帆布滑翔翼',
  touch: '从雪山或高崖跃出后按住「展翼」，即可展开复古帆布滑翔翼',
};

const TRAM: HintCopy = {
  id: 'tram',
  keyboard: '对浅海小电车按 E 鸣笛，听听它的回应吧',
  touch: '对浅海小电车轻点「汽笛」，听听它的回应吧',
};

const CAMP: HintCopy = {
  id: 'camp',
  keyboard: '在美景处停稳后按 B 生起篝火；P 拍明信片，Tab 打开水彩地图',
  touch: '在美景处停稳，生一堆篝火吧；打开手账还能看看晴风探索度',
};

/**
 * V5.4 six one-shot poetic onboarding hints. They never block input, fade
 * away after 4.5 s and are recorded in SaveManager so a returning traveller is
 * never interrupted twice.
 */
export class OnboardingHints {
  readonly root: HTMLElement;
  private save: SaveManager;
  private touch: boolean;
  private started = false;
  private elapsed = 0;
  private visibleTimer = 0;
  private parkedTime = 0;
  private visible = false;
  private textEl: HTMLElement;

  constructor(save: SaveManager) {
    this.save = save;
    this.touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    this.root = document.createElement('div');
    this.root.className = 'onboarding-hint';
    this.root.innerHTML = `
      <span class="onboarding-kicker">晴风小贴士</span>
      <p class="onboarding-text"></p>
    `;
    this.textEl = this.root.querySelector('.onboarding-text') as HTMLElement;
    document.getElementById('ui-root')?.appendChild(this.root);
  }

  beginJourney(): void {
    this.started = true;
    this.elapsed = 0;
    this.parkedTime = 0;
    this.visibleTimer = 0;
  }

  update(dt: number, state: VehicleState, tramDistance: number, camping: boolean): void {
    if (!this.started) return;
    this.elapsed += dt;

    if (this.visibleTimer > 0) {
      this.visibleTimer -= dt;
      if (this.visibleTimer <= 0) this.hide();
      return;
    }
    if (this.visible) return;

    if (this.elapsed > 2.5 && this.offer(WELCOME)) return;
    if ((state.mode === 'WATER_FLOAT' || state.waterDepth > 0.55) && this.offer(WATER)) return;
    if (state.mode !== 'GLIDING' && Math.abs(state.speed) > 12 && this.offer(DRIFT)) return;
    if (state.mode === 'GLIDING' && this.offer(GLIDE)) return;
    if (tramDistance > 0 && tramDistance < 35 && this.offer(TRAM)) return;

    if (state.mode === 'LAND' && Math.abs(state.speed) < 0.4 && !camping) {
      this.parkedTime += dt;
      if (this.parkedTime > 5 && this.elapsed > 8 && this.offer(CAMP)) return;
    } else {
      this.parkedTime = 0;
    }
  }

  private offer(copy: HintCopy): boolean {
    if (this.save.hasSeenHint(copy.id)) return false;
    this.show(this.touch ? copy.touch : copy.keyboard);
    this.save.markHintSeen(copy.id);
    return true;
  }

  private show(text: string): void {
    this.textEl.textContent = text;
    this.root.classList.add('show');
    this.visible = true;
    this.visibleTimer = 4.5;
  }

  private hide(): void {
    this.root.classList.remove('show');
    this.visible = false;
    this.visibleTimer = 0;
  }

  get debugSnapshot(): Record<string, unknown> {
    return {
      started: this.started,
      elapsed: Number(this.elapsed.toFixed(2)),
      visible: this.visible,
      timer: Number(this.visibleTimer.toFixed(2)),
      seen: [...this.save.data.seenHints],
    };
  }
}
