import {
  ARTISAN,
  CROPS,
  itemName,
  type DailySummaryData,
  type DailySummaryLine,
  type ArtisanSummaryLine,
} from '../config/v07FarmConfig';
import { WEATHER_LABEL } from '../core/utils';

export interface DailySummaryActions {
  onConfirm: () => void;
}

/**
 * 星露谷式「清晨晴风账本」：暖米纸卡片、金币滚动、天气与成熟提醒。
 * Opens behind a 0.8 s good-night fade so the day transition feels like a
 * breath instead of a menu pop.
 */
export class DailySummaryUI {
  readonly root: HTMLElement;
  private card: HTMLElement;
  private body: HTMLElement;
  private totalEl: HTMLElement;
  private confirmBtn: HTMLButtonElement;
  private actions: DailySummaryActions;
  private openState = false;
  private revealTimer: number | null = null;
  private countTimer: number | null = null;

  constructor(actions: DailySummaryActions) {
    this.actions = actions;
    this.root = document.createElement('div');
    this.root.className = 'daily-summary-root';
    this.root.innerHTML = `
      <div class="sleep-fade"></div>
      <section class="daily-summary-card">
        <div class="daily-summary-paper">
          <span class="daily-kicker">WINDISLE MORNING LEDGER</span>
          <h2 class="daily-title">第 1 天 · 清晨晴风账本</h2>
          <p class="daily-sub">晚风把农庄轻轻吹了一夜，露水正从叶尖落下来。</p>
          <div class="daily-shipping-total">
            <span>昨日出货箱结算</span>
            <b>🍃 <em class="daily-total">0</em> 晴风币</b>
          </div>
          <div class="daily-body"></div>
          <footer class="daily-footer">
            <button type="button" class="daily-confirm">推门迎接清晨</button>
            <small>点击后回到温暖的晨曦，作物又长高了一些。</small>
          </footer>
        </div>
      </section>
    `;
    this.card = this.root.querySelector('.daily-summary-card') as HTMLElement;
    this.body = this.root.querySelector('.daily-body') as HTMLElement;
    this.totalEl = this.root.querySelector('.daily-total') as HTMLElement;
    this.confirmBtn = this.root.querySelector('.daily-confirm') as HTMLButtonElement;
    this.confirmBtn.addEventListener('click', () => this.confirm());
    document.getElementById('ui-root')?.appendChild(this.root);
  }

  get isOpen(): boolean {
    return this.openState;
  }

  open(data: DailySummaryData): void {
    this.openState = true;
    this.root.classList.add('open');
    this.card.classList.remove('revealed', 'closing');
    this.root.querySelector('.sleep-fade')?.classList.add('active');
    (this.root.querySelector('.daily-title') as HTMLElement).textContent =
      `第 ${data.day} 天 · 清晨晴风账本`;
    this.renderBody(data);
    this.animateTotal(data.shippingTotal);
    if (this.revealTimer !== null) window.clearTimeout(this.revealTimer);
    this.revealTimer = window.setTimeout(() => {
      this.root.querySelector('.sleep-fade')?.classList.remove('active');
      this.card.classList.add('revealed');
      this.confirmBtn.focus({ preventScroll: true });
    }, 800);
  }

  hide(): void {
    this.openState = false;
    this.root.classList.remove('open');
    this.card.classList.remove('revealed', 'closing');
    this.root.querySelector('.sleep-fade')?.classList.remove('active');
    if (this.revealTimer !== null) window.clearTimeout(this.revealTimer);
    if (this.countTimer !== null) window.clearInterval(this.countTimer);
  }

  private confirm(): void {
    if (!this.openState) return;
    this.card.classList.add('closing');
    window.setTimeout(() => {
      this.hide();
      this.actions.onConfirm();
    }, 260);
  }

  /** Keyboard shortcut for the "push the door open" button. */
  confirmNow(): void {
    this.confirm();
  }

  private renderBody(data: DailySummaryData): void {
    const shipping = this.shippingRows(data.shippingLines);
    const artisan = this.artisanRows(data.artisanLines);
    const matureText =
      data.matureCount > 0
        ? `农庄成熟提醒：有 <b>${data.matureCount}</b> 株作物可以收获啦！`
        : '农庄成熟提醒：今天的果实还在安静晒太阳。';
    const marketDay = data.day % 5 === 0;
    const homesteadNotes = (data.homesteadNotes ?? [])
      .map((note) => `<li>${note}</li>`)
      .join('');
    this.body.innerHTML = `
      ${marketDay ? '<div class="daily-market"><b>🎪 晴风市集日</b><span>今日 NPC 订单报酬 2.0× · 小葵种子与庭院摆件 85 折 · 车站草坡挂起节日彩旗</span></div>' : ''}
      <div class="daily-columns">
        <section>
          <h4>出货箱明细</h4>
          ${shipping}
        </section>
        <section>
          <h4>手工坊完成</h4>
          ${artisan}
        </section>
      </div>
      <div class="daily-weather-row">
        <div class="daily-weather today">
          <span>今日天气</span><b>${WEATHER_LABEL[data.todayWeather]}</b>
        </div>
        <div class="daily-weather tomorrow">
          <span>明日预报</span><b>${WEATHER_LABEL[data.tomorrowWeather]}</b>
        </div>
        <div class="daily-mature">${matureText}</div>
      </div>
      ${homesteadNotes ? `<div class="daily-homestead-notes"><h4>庄园记事</h4><ul>${homesteadNotes}</ul></div>` : ''}
      <p class="daily-coins-after">小钱包里现在有 <b>🍃 ${data.coinsAfter}</b> 晴风币。</p>
    `;
  }

  private shippingRows(lines: DailySummaryLine[]): string {
    if (lines.length === 0) return '<p class="daily-empty">昨天没有投入出货箱的农产，木箱安静地晒了一天太阳。</p>';
    return `<ul>${lines
      .map(
        (line) =>
          `<li><span>${itemName(line.itemId)}</span><em>×${line.quantity}</em><b>+${line.coins} 币</b></li>`,
      )
      .join('')}</ul>`;
  }

  private artisanRows(lines: ArtisanSummaryLine[]): string {
    if (lines.length === 0) return '<p class="daily-empty">手工坊今天没有排队的作物。</p>';
    return `<ul>${lines
      .map((line) => {
        const input = line.inputId in CROPS ? CROPS[line.inputId as keyof typeof CROPS].name : line.inputId;
        return `<li><span>${input} → ${ARTISAN[line.outputId].name}</span><em>×${line.quantity}</em><b>已入背包</b></li>`;
      })
      .join('')}</ul>`;
  }

  private animateTotal(target: number): void {
    if (this.countTimer !== null) window.clearInterval(this.countTimer);
    const start = performance.now();
    const duration = 900;
    const tick = (): void => {
      const t = Math.min(1, (performance.now() - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      this.totalEl.textContent = String(Math.round(target * eased));
      if (t >= 1) {
        if (this.countTimer !== null) window.clearInterval(this.countTimer);
        this.totalEl.textContent = String(target);
      }
    };
    tick();
    this.countTimer = window.setInterval(tick, 40);
  }
}
