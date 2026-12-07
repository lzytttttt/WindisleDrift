import { CHALLENGES, DELIVERY_QUESTS, PAINTS, POSTCARDS } from '../config/v02Config';
import type { EventBus } from '../core/EventBus';
import type { SaveManager } from '../utils/SaveManager';
import type { DeliverySystem } from '../gameplay/DeliverySystem';
import type { PaintSystem } from '../gameplay/PaintSystem';
import type { PostcardSystem } from '../gameplay/PostcardSystem';
import type { RingChallengeSystem } from '../gameplay/RingChallengeSystem';
import type { StarShardSystem } from '../gameplay/StarShardSystem';

type Tab = 'quest' | 'paint' | 'postcards' | 'challenges';

/**
 * G key travel journal: active delivery, paint swap, postcard album, challenge
 * records and a two-step save reset. Only one tab is visible at a time.
 */
export class TravelJournalUI {
  readonly root: HTMLElement;
  private bodyEl: HTMLElement;
  private tabsEl: HTMLElement;
  private resetBtn: HTMLButtonElement;
  private stampToast: HTMLElement;
  private save: SaveManager;
  private delivery: DeliverySystem;
  private paint: PaintSystem;
  private shards: StarShardSystem;
  private challenges: RingChallengeSystem;
  private postcards: PostcardSystem;
  private tab: Tab = 'quest';
  private openState = false;
  private resetArmed = false;
  private resetTimer: number | null = null;
  private stampTimer: number | null = null;
  private events: EventBus;

  constructor(
    events: EventBus,
    save: SaveManager,
    delivery: DeliverySystem,
    paint: PaintSystem,
    shards: StarShardSystem,
    challenges: RingChallengeSystem,
    postcards: PostcardSystem,
  ) {
    this.events = events;
    this.save = save;
    this.delivery = delivery;
    this.paint = paint;
    this.shards = shards;
    this.challenges = challenges;
    this.postcards = postcards;

    this.root = document.createElement('div');
    this.root.className = 'journal-root';
    this.root.innerHTML = `
      <div class="journal-backdrop"></div>
      <section class="journal-panel">
        <header class="journal-head">
          <div class="journal-title-block">
            <span class="journal-kicker">TRAVEL JOURNAL</span>
            <h2>旅行手账</h2>
            <p class="journal-sub">风屿晴航 · v0.2</p>
          </div>
          <div class="journal-meta">
            <span class="journal-chip">✦ <b class="shard-count">0</b> / 30 星屑</span>
            <span class="journal-chip">✦ <b class="beacon-count">0</b> / 12 风铃</span>
            <span class="journal-chip">✉ <b class="postcard-count">0</b> / 6 明信片</span>
          </div>
          <button type="button" class="journal-close" aria-label="关闭手账">×</button>
        </header>
        <nav class="journal-tabs">
          <button type="button" data-tab="quest" class="active">当前委托</button>
          <button type="button" data-tab="paint">载具涂装</button>
          <button type="button" data-tab="postcards">明信片</button>
          <button type="button" data-tab="challenges">挑战记录</button>
        </nav>
        <div class="journal-body"></div>
        <footer class="journal-foot">
          <span>按 G 收起手账 · 所有进度已自动保存</span>
          <button type="button" class="journal-reset">重置旅程存档</button>
        </footer>
      </section>
      <div class="stamp-toast">
        <img alt="" />
        <div><span class="stamp-toast-kicker">明信片已盖章</span><b></b></div>
      </div>
    `;
    this.bodyEl = this.root.querySelector('.journal-body') as HTMLElement;
    this.tabsEl = this.root.querySelector('.journal-tabs') as HTMLElement;
    this.resetBtn = this.root.querySelector('.journal-reset') as HTMLButtonElement;
    this.stampToast = this.root.querySelector('.stamp-toast') as HTMLElement;
    this.tabsEl.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest('button[data-tab]') as HTMLButtonElement | null;
      if (!button) return;
      this.tab = (button.dataset.tab as Tab) ?? 'quest';
      for (const tab of this.tabsEl.querySelectorAll('button')) tab.classList.toggle('active', tab === button);
      this.render();
    });
    (this.root.querySelector('.journal-close') as HTMLButtonElement).addEventListener('click', () => this.close());
    this.root.querySelector('.journal-backdrop')?.addEventListener('click', () => this.close());
    this.resetBtn.addEventListener('click', () => this.onReset());

    this.events.on('postcard:unlocked', ({ postcardId, title }) => {
      const card = POSTCARDS.find((c) => c.id === postcardId);
      this.showStamp(title, this.postcards.stampFor(postcardId), card?.subtitle ?? '');
      if (this.openState) this.render();
    });
    this.events.on('delivery:completed', () => this.openState && this.render());
    this.events.on('delivery:accepted', () => this.openState && this.render());
    this.events.on('paint:changed', () => this.openState && this.render());
    this.events.on('shard:collected', () => this.openState && this.render());
    this.events.on('challenge:finished', () => this.openState && this.render());
    const uiRoot = document.getElementById('ui-root');
    uiRoot?.appendChild(this.root);
    // The stamp toast must remain visible even when the journal is closed.
    uiRoot?.appendChild(this.stampToast);
  }

  toggle(): boolean {
    if (this.openState) this.close();
    else this.open();
    return this.openState;
  }

  open(): void {
    this.openState = true;
    this.resetArmed = false;
    this.resetBtn.textContent = '重置旅程存档';
    this.render();
    this.root.classList.add('open');
    this.events.emit('journal:toggle', { open: true });
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.root.classList.remove('open');
    this.events.emit('journal:toggle', { open: false });
  }

  get isOpen(): boolean {
    return this.openState;
  }

  private onReset(): void {
    if (!this.resetArmed) {
      this.resetArmed = true;
      this.resetBtn.textContent = '再点一次确认重置';
      if (this.resetTimer !== null) window.clearTimeout(this.resetTimer);
      this.resetTimer = window.setTimeout(() => {
        this.resetArmed = false;
        this.resetBtn.textContent = '重置旅程存档';
      }, 3200);
      return;
    }
    this.save.reset();
    window.location.reload();
  }

  private render(): void {
    (this.root.querySelector('.shard-count') as HTMLElement).textContent = String(this.shards.totalCollected);
    (this.root.querySelector('.beacon-count') as HTMLElement).textContent = String(this.save.data.activatedBeacons.length);
    (this.root.querySelector('.postcard-count') as HTMLElement).textContent = String(this.postcards.unlockedCount);
    if (this.tab === 'quest') this.renderQuest();
    else if (this.tab === 'paint') this.renderPaint();
    else if (this.tab === 'postcards') this.renderPostcards();
    else this.renderChallenges();
  }

  private renderQuest(): void {
    const active = this.delivery.activeQuest;
    const questRows = DELIVERY_QUESTS.map((quest) => {
      const completed = this.delivery.isCompleted(quest.id);
      const isActive = this.delivery.isActive(quest.id);
      const status = completed ? '已完成' : isActive ? '进行中' : '未接取';
      return `
        <li class="quest-row ${completed ? 'done' : ''} ${isActive ? 'active' : ''}">
          <span class="quest-dot">${completed ? '✓' : isActive ? '●' : '○'}</span>
          <div class="quest-main">
            <div class="quest-title">${quest.title}<small>${status}</small></div>
            <p>${quest.summary}</p>
          </div>
        </li>
      `;
    }).join('');
    const shardMilestones = [
      { count: 10, text: '顺风加速槽容量 +30%', done: this.shards.totalCollected >= 10 },
      { count: 20, text: '漂移蓄力缩短至 0.9 秒', done: this.shards.totalCollected >= 20 },
      { count: 30, text: '解锁星屑光尾', done: this.shards.totalCollected >= 30 },
    ];
    this.bodyEl.innerHTML = `
      <div class="journal-grid">
        <section class="journal-block">
          <h3>风之邮差</h3>
          ${
            active
              ? `<div class="active-delivery"><span>当前委托</span><b>${active.title}</b><p>${active.summary}</p><em>货物已挂在车顶行李架上</em></div>`
              : '<p class="journal-empty">目前没有进行中的委托。去花海找小葵，或沿着车站的红色邮筒看看。</p>'
          }
          <ul class="quest-list">${questRows}</ul>
        </section>
        <section class="journal-block">
          <h3>晴风星屑</h3>
          <div class="shard-progress-head"><b>${this.shards.totalCollected}</b><span>/ 30 枚</span></div>
          <div class="shard-bar"><i style="width:${(this.shards.totalCollected / 30) * 100}%"></i></div>
          <ul class="milestone-list">
            ${shardMilestones
              .map(
                (m) =>
                  `<li class="${m.done ? 'done' : ''}"><span>${m.done ? '✓' : '✦'}</span>${m.text}<em>${m.count} 枚</em></li>`,
              )
              .join('')}
          </ul>
          <div class="journal-note">星屑散落在乡间小路的弯道、浅海铁轨尽头、雪山捷径与海峡波峰上。</div>
        </section>
      </div>
    `;
  }

  private renderPaint(): void {
    const cards = PAINTS.map((paint) => {
      const unlocked = this.paint.isUnlocked(paint.id);
      const current = this.paint.currentPaint.id === paint.id;
      const body = `#${paint.body.toString(16).padStart(6, '0')}`;
      const accent = `#${paint.accent.toString(16).padStart(6, '0')}`;
      return `
        <article class="paint-card ${unlocked ? '' : 'locked'} ${current ? 'current' : ''}">
          <div class="paint-swatch" style="background:${body}"><i style="background:${accent}"></i></div>
          <div class="paint-info">
            <h4>${paint.name}${current ? '<span>使用中</span>' : ''}</h4>
            <p>${paint.description}</p>
            <small>${unlocked ? paint.unlockHint : `未解锁 · ${paint.unlockHint}`}</small>
          </div>
          <button type="button" class="paint-btn" data-paint="${paint.id}" ${!unlocked || current ? 'disabled' : ''}>
            ${current ? '当前涂装' : unlocked ? '换上' : '未解锁'}
          </button>
        </article>
      `;
    }).join('');
    this.bodyEl.innerHTML = `<div class="paint-list">${cards}</div>`;
    for (const button of this.bodyEl.querySelectorAll('button[data-paint]')) {
      button.addEventListener('click', () => {
        const id = (button as HTMLButtonElement).dataset.paint;
        if (id) this.paint.select(id);
      });
    }
  }

  private renderPostcards(): void {
    const cards = POSTCARDS.map((card) => {
      const unlocked = this.postcards.isUnlocked(card.id);
      if (!unlocked) {
        return `
          <article class="postcard-card locked">
            <div class="postcard-art"><span>✉</span></div>
            <div class="postcard-info"><h4>《${card.title}》</h4><small>尚未盖章 · ${card.subtitle}</small><p>${card.description}</p></div>
          </article>
        `;
      }
      return `
        <article class="postcard-card">
          <div class="postcard-art stamped"><img src="${this.postcards.stampFor(card.id)}" alt="${card.title} 印章" /><b>${card.subtitle}</b></div>
          <div class="postcard-info"><h4>《${card.title}》</h4><small>已盖章 · ${card.subtitle}</small><p>${card.description}</p></div>
        </article>
      `;
    }).join('');
    this.bodyEl.innerHTML = `
      <div class="postcard-note">在拍照模式（P）中对准地标按下快门，即可盖上朱红纪念邮戳。</div>
      <div class="postcard-grid">${cards}</div>
    `;
  }

  private renderChallenges(): void {
    const cards = CHALLENGES.map((challenge) => {
      const unlocked = this.challenges.isUnlocked(challenge.id);
      const best = this.save.data.challengeBestTimes[challenge.id];
      const color = `#${challenge.color.toString(16).padStart(6, '0')}`;
      return `
        <article class="challenge-card ${unlocked ? '' : 'locked'}">
          <div class="challenge-orb" style="border-color:${color};box-shadow:0 0 32px ${color}44"></div>
          <div class="challenge-info">
            <h4>${challenge.name}</h4>
            <p>${challenge.rings.length} 道光环 · ${unlocked ? '可随时从起点花环出发' : '完成对应风之邮差委托后解锁'}</p>
            <div class="challenge-time">${best === undefined ? '尚无纪录' : `个人最佳 <b>${best.toFixed(1)}</b> 秒`}</div>
          </div>
        </article>
      `;
    }).join('');
    this.bodyEl.innerHTML = `
      <div class="challenge-note">零压力挑战：驶离路线会自动取消，不扣任何奖励。穿过光环会补充 35% 顺风加速。</div>
      <div class="challenge-list">${cards}</div>
    `;
  }

  showStamp(title: string, dataUrl: string, subtitle: string): void {
    const img = this.stampToast.querySelector('img') as HTMLImageElement;
    const label = this.stampToast.querySelector('b') as HTMLElement;
    const sub = this.stampToast.querySelector('.stamp-toast-kicker') as HTMLElement;
    img.src = dataUrl;
    label.textContent = `《${title}》`;
    sub.textContent = subtitle ? `明信片已盖章 · ${subtitle}` : '明信片已盖章';
    this.stampToast.classList.remove('show');
    void this.stampToast.offsetWidth;
    this.stampToast.classList.add('show');
    if (this.stampTimer !== null) window.clearTimeout(this.stampTimer);
    this.stampTimer = window.setTimeout(() => this.stampToast.classList.remove('show'), 3600);
  }
}
