import { CHALLENGES, DELIVERY_QUESTS, PAINTS, POSTCARDS } from '../config/v02Config';
import { QUALITY_PRESETS, WEATHER_DEFS, WEATHER_ORDER } from '../config/v03Config';
import { NPC_RESIDENTS, portraitUrl, V06_ART } from '../config/v06Config';
import {
  CROPS,
  CROP_IDS,
  NPC_FARM_PROFILES,
  itemName,
  type ArtisanId,
} from '../config/v07FarmConfig';
import {
  BOTTLE_LETTERS,
  DECOR_IDS,
  DECOR_ITEMS,
  FISH_IDS,
  FISH_SPECIES,
  MARKET,
} from '../config/v08Config';
import { KEEPER_LETTER } from '../config/v09Config';
import { makePostcardStampDataUrl } from '../utils/ProceduralSignTexture';
import { TIME_ORDER } from '../config/palettes';
import type { EventBus } from '../core/EventBus';
import type { QualityLevel, TimeOfDay, WeatherType } from '../core/types';
import { TIME_LABEL, WEATHER_LABEL } from '../core/utils';
import type { SaveManager } from '../utils/SaveManager';
import type { BottleQuestSystem } from '../gameplay/BottleQuestSystem';
import type { DeliverySystem } from '../gameplay/DeliverySystem';
import type { EconomySystem } from '../gameplay/EconomySystem';
import type { FarmSystem } from '../gameplay/FarmSystem';
import type { PaintSystem } from '../gameplay/PaintSystem';
import type { PostcardSystem } from '../gameplay/PostcardSystem';
import type { RingChallengeSystem } from '../gameplay/RingChallengeSystem';
import type { StarShardSystem } from '../gameplay/StarShardSystem';
import { getExplorationSummary } from '../gameplay/exploration';

type Tab = 'quest' | 'farm' | 'bottles' | 'paint' | 'postcards' | 'challenges' | 'settings';

export interface JournalSettingsAdapter {
  getQuality(): QualityLevel;
  setQuality(quality: QualityLevel): void;
  getMusicEnabled(): boolean;
  setMusicEnabled(enabled: boolean): void;
  getMusicVolume(): number;
  setMusicVolume(volume: number): void;
  getSfxVolume(): number;
  setSfxVolume(volume: number): void;
  isMuted(): boolean;
  setMuted(muted: boolean): void;
  getWeather(): WeatherType;
  setWeather(weather: WeatherType): void;
  getTime(): TimeOfDay;
  setTime(time: TimeOfDay): void;
  getWeatherAuto(): boolean;
  setWeatherAuto(enabled: boolean): void;
  getPaperGrain(): number;
  setPaperGrain(value: number): void;
  onReplayCelebration?: () => void;
  isFinaleUnlocked?: () => boolean;
  onStartFinale?: () => void;
  exportSave?: () => { fileName: string; text: string };
  importSaveText?: (rawText: string) => { ok: boolean; message: string };
  resetSave?: () => void;
}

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
  private explorePercent: HTMLElement;
  private exploreCount: HTMLElement;
  private exploreBar: HTMLElement;
  private replayBtn: HTMLButtonElement;
  private save: SaveManager;
  private delivery: DeliverySystem;
  private paint: PaintSystem;
  private shards: StarShardSystem;
  private challenges: RingChallengeSystem;
  private postcards: PostcardSystem;
  private farm: FarmSystem;
  private economy: EconomySystem;
  private bottles: BottleQuestSystem | null;
  private settings: JournalSettingsAdapter;
  private tab: Tab = 'quest';
  private openState = false;
  private resetArmed = false;
  private resetTimer: number | null = null;
  private settingsResetArmed = false;
  private settingsResetTimer: number | null = null;
  private saveStatus = '';
  private saveStatusError = false;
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
    farm: FarmSystem,
    economy: EconomySystem,
    settings: JournalSettingsAdapter,
    bottles?: BottleQuestSystem,
  ) {
    this.events = events;
    this.save = save;
    this.delivery = delivery;
    this.paint = paint;
    this.shards = shards;
    this.challenges = challenges;
    this.postcards = postcards;
    this.farm = farm;
    this.economy = economy;
    this.settings = settings;
    this.bottles = bottles ?? null;

    this.root = document.createElement('div');
    this.root.className = 'journal-root';
    this.root.innerHTML = `
      <div class="journal-backdrop"></div>
      <section class="journal-panel">
        <header class="journal-head">
          <div class="journal-title-block">
            <span class="journal-kicker">TRAVEL JOURNAL</span>
            <h2>旅行手账</h2>
            <p class="journal-sub">风屿晴航 · v1.3 晴空小镇 × 顺滑巡航 × 九位居民</p>
          </div>
          <div class="journal-meta">
            <span class="journal-chip">✦ <b class="shard-count">0</b> / 30 星屑</span>
            <span class="journal-chip">✦ <b class="beacon-count">0</b> / 12 风铃</span>
            <span class="journal-chip">✉ <b class="postcard-count">0</b> / ${POSTCARDS.length} 明信片</span>
            <span class="journal-chip farm-chip">🍃 <b class="journal-coins">150</b> 晴风币</span>
            <span class="journal-chip farm-chip">第 <b class="journal-day">1</b> 天</span>
          </div>
          <div class="journal-exploration">
            <div class="explore-copy">
              <span>晴风探索度</span>
              <b class="explore-percent">0%</b>
              <small class="explore-count">0 / 55</small>
            </div>
            <div class="explore-bar"><i></i></div>
            <button type="button" class="replay-celebration" hidden>✦ 重放星雨庆典</button>
          </div>
          <button type="button" class="journal-close" aria-label="关闭手账">×</button>
        </header>
        <nav class="journal-tabs">
          <button type="button" data-tab="quest" class="active">当前委托</button>
          <button type="button" data-tab="farm">农庄账本</button>
          <button type="button" data-tab="bottles">漂流瓶</button>
          <button type="button" data-tab="paint">载具涂装</button>
          <button type="button" data-tab="postcards">明信片</button>
          <button type="button" data-tab="challenges">挑战记录</button>
          <button type="button" data-tab="settings">设置</button>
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
    this.explorePercent = this.root.querySelector('.explore-percent') as HTMLElement;
    this.exploreCount = this.root.querySelector('.explore-count') as HTMLElement;
    this.exploreBar = this.root.querySelector('.explore-bar i') as HTMLElement;
    this.replayBtn = this.root.querySelector('.replay-celebration') as HTMLButtonElement;
    this.replayBtn.addEventListener('click', () => {
      this.close();
      this.settings.onReplayCelebration?.();
    });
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
    this.events.on('bottle:quest_completed', ({ bottleId, stampName }) => {
      const stamp = makePostcardStampDataUrl(stampName);
      this.showStamp(stampName, stamp, '漂流瓶纪念邮票');
      if (this.openState) this.render();
      void bottleId;
    });
    this.events.on('delivery:completed', () => this.openState && this.render());
    this.events.on('delivery:accepted', () => this.openState && this.render());
    this.events.on('beacon-collected', () => this.openState && this.render());
    this.events.on('paint:changed', () => this.openState && this.render());
    this.events.on('shard:collected', () => this.openState && this.render());
    this.events.on('challenge:finished', () => this.openState && this.render());
    this.events.on('npc:met', () => this.openState && this.render());
    this.events.on('weather-changed', () => this.openState && this.tab === 'settings' && this.render());
    this.events.on('time-changed', () => this.openState && this.tab === 'settings' && this.render());
    this.events.on('quality-changed', () => this.openState && this.tab === 'settings' && this.render());
    this.events.on('music-changed', () => this.openState && this.tab === 'settings' && this.render());
    const farmRefresh = (): void => {
      if (this.openState && (this.tab === 'farm' || this.tab === 'quest' || this.tab === 'bottles'))
        this.render();
    };
    this.events.on('farm:plot', farmRefresh);
    this.events.on('farm:coins', farmRefresh);
    this.events.on('farm:day', farmRefresh);
    this.events.on('farm:hearts', farmRefresh);
    this.events.on('farm:order-accepted', farmRefresh);
    this.events.on('farm:order-completed', farmRefresh);
    this.events.on('farm:shop-purchased', farmRefresh);
    this.events.on('fishing:caught', farmRefresh);
    this.events.on('decor:placed', farmRefresh);
    this.events.on('decor:purchased', farmRefresh);
    this.events.on('market:dayStarted', farmRefresh);
    this.events.on('bottle:quest_completed', farmRefresh);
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

  openTab(tab: Tab): void {
    this.tab = tab;
    const button = this.tabsEl.querySelector(`button[data-tab="${tab}"]`);
    for (const tabButton of this.tabsEl.querySelectorAll('button')) {
      tabButton.classList.toggle('active', tabButton === button);
    }
    if (!this.openState) this.open();
    else this.render();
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
    (this.root.querySelector('.journal-coins') as HTMLElement).textContent = String(this.economy.coins);
    (this.root.querySelector('.journal-day') as HTMLElement).textContent = String(this.farm.day);
    const exploration = getExplorationSummary(this.save);
    this.explorePercent.textContent = `${exploration.percent}%`;
    this.exploreCount.textContent = `${exploration.collected} / ${exploration.total}`;
    this.exploreBar.style.width = `${exploration.percent}%`;
    this.replayBtn.hidden = !exploration.complete;
    if (this.tab === 'quest') this.renderQuest();
    else if (this.tab === 'farm') this.renderFarm();
    else if (this.tab === 'bottles') this.renderBottles();
    else if (this.tab === 'paint') this.renderPaint();
    else if (this.tab === 'postcards') this.renderPostcards();
    else if (this.tab === 'challenges') this.renderChallenges();
    else this.renderSettings();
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
    const residents = NPC_RESIDENTS.map((resident) => {
      const met = this.save.hasMetNpc(resident.id);
      const done = resident.questId ? this.delivery.isCompleted(resident.questId) : false;
      const active = resident.questId ? this.delivery.isActive(resident.questId) : false;
      const hearts = this.economy.heartsFor(resident.id);
      const heartsText = `${'❤️'.repeat(hearts)}${'♡'.repeat(5 - hearts)}`;
      const status = !met
        ? resident.visitHint
        : !resident.questId
          ? `已结识 · ${resident.questTitle}`
          : done
            ? `委托已完成 · ${resident.questTitle}`
            : active
              ? `委托进行中 · ${resident.questTitle}`
              : `已结识 · ${resident.questTitle}`;
      return `
        <article class="resident-card ${met ? 'met' : 'unmet'}">
          <div class="resident-portrait">
            <img src="${portraitUrl(resident.id)}" alt="${met ? `${resident.name} 水彩绘本立绘` : '尚未结识的岛屿居民'}" loading="lazy" decoding="async" />
            <span class="resident-stamp">${met ? '已结识' : '???'}</span>
          </div>
          <div class="resident-info">
            <span class="resident-region">${met ? resident.region : '??? · 等待一次相遇'}</span>
            <h4>${met ? resident.name : '???'}<small>${met ? resident.role : resident.visitHint}</small></h4>
            <p>${met ? resident.blurb : '在风屿的某个角落，还有一位居民在等风带来你的问候。'}</p>
            <div class="resident-farm-row">
              <span class="resident-hearts" title="亲密度">${heartsText}</span>
              <small>${status}</small>
            </div>
          </div>
        </article>
      `;
    }).join('');
    const finaleUnlocked = this.settings.isFinaleUnlocked?.() ?? false;
    this.bodyEl.innerHTML = `
      ${
        finaleUnlocked
          ? `<section class="journal-block finale-unlock">
              <div>
                <span class="keeper-kicker">GHIBLI ART BOOK · 1.1 FINALE</span>
                <h3>风屿日落巡礼</h3>
                <p>五枚漂流瓶纪念邮票已经集齐。随时可以再看一次 30 秒的环岛日落，与自己的明信片和庭院重逢。</p>
              </div>
              <button type="button" class="finale-open" data-finale>开启风屿日落巡礼</button>
            </section>`
          : ''
      }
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
      <section class="journal-block residents-block">
        <div class="residents-head">
          <h3>岛屿居民 · 晴风人物志</h3>
          <span class="residents-count">${Math.min(this.save.data.metNpcs.length, NPC_RESIDENTS.length)} / ${NPC_RESIDENTS.length} 位已结识</span>
        </div>
        <p class="journal-note">五位老居民与晴风小镇的四位新居民都住在这座岛上。按 F 交谈后，绘本立绘会在这里永久点亮。</p>
        <div class="resident-grid">${residents}</div>
      </section>
    `;
    for (const img of this.bodyEl.querySelectorAll<HTMLImageElement>('.resident-portrait img')) {
      img.addEventListener(
        'error',
        () => img.closest('.resident-card')?.classList.add('portrait-missing'),
        { once: true },
      );
    }
    this.bodyEl.querySelector<HTMLButtonElement>('button[data-finale]')?.addEventListener('click', () => {
      this.close();
      this.settings.onStartFinale?.();
    });
  }

  private renderFarm(): void {
    const farm = this.farm;
    const economy = this.economy;
    const cropCards = CROP_IDS.map((cropId) => {
      const crop = CROPS[cropId];
      const discovered = farm.farm.discoveredCrops.includes(cropId);
      const color = `#${crop.accentColor.toString(16).padStart(6, '0')}`;
      const leaf = `#${crop.leafColor.toString(16).padStart(6, '0')}`;
      return `
        <article class="farm-crop-card ${discovered ? 'discovered' : 'unknown'}">
          <div class="farm-crop-icon" style="--crop-accent:${color};--crop-leaf:${leaf}">
            <i></i><b></b>
          </div>
          <div class="farm-crop-info">
            <h4>${crop.name}<small>${crop.matureDays} 天成熟${crop.regrowDays ? ` · ${crop.regrowDays} 天复采` : ''}</small></h4>
            <p>${discovered ? crop.trait : '尚未收获过，等第一颗种子在晴风农庄发芽。'}</p>
            <em>售价 ${crop.sellPrice} 币</em>
          </div>
        </article>
      `;
    }).join('');

    const orderRows = economy.todaysOrders
      .map((order) => {
        const profile = NPC_FARM_PROFILES[order.npcId];
        const status = order.completed ? '已送达' : order.accepted ? '已装车 · 去送货' : '等待接取';
        const canAccept = !order.accepted && !order.completed && !economy.activeOrder;
        return `
          <li class="farm-order-row ${order.completed ? 'done' : order.accepted ? 'active' : ''}">
            <span class="farm-order-npc">${profile.name}</span>
            <div class="farm-order-main">
              <b>${itemName(order.itemId)} × ${order.quantity}</b>
              <small>${status} · 报酬 ${order.rewardCoins} 晴风币 · ❤️ +1</small>
            </div>
            ${
              canAccept
                ? `<button type="button" class="farm-order-accept" data-order="${order.id}">接取订单</button>`
                : `<em>${status}</em>`
            }
          </li>
        `;
      })
      .join('') || '<li class="journal-empty">今天还没有农产订单，明天清晨再来看看。</li>';

    const seedRows = CROP_IDS.map((cropId) => {
      const count = farm.farm.seeds[cropId] ?? 0;
      return `<li><span>${CROPS[cropId].name}种子</span><b>×${count}</b></li>`;
    }).join('');
    const cropRows = CROP_IDS.map((cropId) => {
      const count = farm.farm.crops[cropId] ?? 0;
      return `<li><span>${CROPS[cropId].name}</span><b>×${count}</b><em>${CROPS[cropId].sellPrice} 币</em></li>`;
    }).join('');
    const artisanIds = Object.keys(this.farm.farm.artisan);
    const artisanRows = artisanIds.length
      ? artisanIds
          .map((id) => `<li><span>${itemName(id as ArtisanId)}</span><b>×${this.farm.farm.artisan[id]}</b></li>`)
          .join('')
      : '<li class="journal-empty">手工坊还在等第一份草莓、薄荷或萤火瓜。</li>';
    const upgrades = farm.farm.upgrades;
    const hearts = (Object.keys(NPC_FARM_PROFILES) as (keyof typeof NPC_FARM_PROFILES)[])
      .map((npcId) => {
        const heartCount = economy.heartsFor(npcId);
        return `<li><span>${NPC_FARM_PROFILES[npcId].name}</span><em>${'❤️'.repeat(heartCount)}${'♡'.repeat(5 - heartCount)}</em></li>`;
      })
      .join('');
    const forecast = economy.knowsForecast
      ? WEATHER_LABEL[farm.tomorrowWeather]
      : '去雪山问白羽，或建起黄铜风向标';
    const artisanQueue = farm.farm.artisanQueue.length;
    const fishing = this.save.data.fishing;
    const marketDay = farm.day % MARKET.interval === 0;
    const fishCards = FISH_IDS.map((fishId) => {
      const fish = FISH_SPECIES[fishId];
      const questUnlocked =
        fishId === 'frost_plume' && (this.bottles?.hiddenFishUnlocked ?? false);
      const discovered = fishing.caughtSpecies.includes(fishId) || questUnlocked;
      const count = fishing.fishInventory[fishId] ?? 0;
      const icon =
        fishId === 'moon_jelly'
          ? '🪼'
          : fishId === 'jade_shrimp'
            ? '🦐'
            : fishId === 'pearl_shell'
              ? '🐚'
              : fishId === 'lore_bottle'
                ? '🍾'
                : fishId === 'frost_plume'
                  ? '🪶'
                  : '🐟';
      return `
        <article class="farm-crop-card fish-card ${discovered ? 'discovered' : 'unknown'}">
          <div class="fish-icon">${discovered ? icon : '?'}</div>
          <div class="farm-crop-info">
            <h4>${discovered ? fish.name : '未钓到的水域传说'}<small>${fishId === 'lore_bottle' ? '漂流瓶' : `${fish.lengthMinCm}–${fish.lengthMaxCm} cm`}</small></h4>
            <p>${discovered ? fish.trait : '去溪谷、浅海栈道、孤岛码头或开船出海试试运气。'}</p>
            <em>${discovered ? `${questUnlocked && !fishing.caughtSpecies.includes(fishId) ? '已解锁鱼池 · 去雪山近海浮标区 · ' : ''}售价 ${fish.sellPrice} 币 · 持有 ×${count}` : '图鉴尚未点亮'}</em>
          </div>
        </article>
      `;
    }).join('');
    const bottles = BOTTLE_LETTERS.map((letter) => {
      const read = fishing.readBottles.includes(letter.index);
      return `
        <article class="bottle-letter ${read ? 'read' : 'unread'}">
          <header><b>${read ? letter.title : `第 ${letter.index + 1} 封 · 尚未读到`}</b><small>${read ? letter.from : '钓起旧时代漂流瓶后解锁'}</small></header>
          <p>${read ? letter.body : '海风把信纸卷得很紧，等待下一次浮漂沉入水面的瞬间。'}</p>
        </article>
      `;
    }).join('');
    const decorRows = DECOR_IDS.map((decorId) => {
      const owned = this.save.data.decor.ownedCounts[decorId] ?? 0;
      let placed = 0;
      for (const slot of this.save.data.decor.placedSlots) if (slot === decorId) placed++;
      const item = DECOR_ITEMS[decorId];
      return `<li class="${owned > 0 ? 'on' : ''}"><span>${item.name}</span><b>拥有 ${owned} · 已摆 ${placed}</b><em>${item.price} 币</em></li>`;
    }).join('');
    const placedDecor = this.save.data.decor.placedSlots.filter(Boolean).length;

    this.bodyEl.innerHTML = `
      <section class="journal-block farm-overview">
        <div class="farm-overview-head">
          <div>
            <h3>晴风小农庄 · 第 ${farm.day} 天</h3>
            <p class="journal-note">农庄账本会记录每一次翻土、浇水、收获和送往居民的农产篮。</p>
          </div>
          <div class="farm-stat-row">
            <span>🍃 <b>${economy.coins}</b> 晴风币</span>
            <span>🌱 成熟 <b>${farm.matureCount}</b> 株</span>
            <span>🌦 明日 <b>${forecast}</b></span>
            <span>🎣 渔获 <b>${fishing.totalCaught}</b> 尾</span>
            <span>🏡 摆件 <b>${placedDecor}</b> / 8</span>
            ${marketDay ? '<span class="on">🎪 晴风市集日 · 订单 2× · 85 折</span>' : ''}
            <span>📦 手工坊排队 <b>${artisanQueue}</b></span>
          </div>
        </div>
        <div class="farm-upgrade-strip">
          <span class="${upgrades.sprinklerCount > 0 ? 'on' : ''}">💧 洒水器 ${upgrades.sprinklerCount}/2</span>
          <span class="${upgrades.scarecrow ? 'on' : ''}">🎃 ${upgrades.scarecrow ? '芜菁稻草人已立起' : '还没有稻草人'}</span>
          <span class="${upgrades.artisanTable ? 'on' : ''}">🫙 ${upgrades.artisanTable ? '花果酱手工坊已开张' : '还没有手工坊'}</span>
          <span class="${upgrades.expanded24 ? 'on' : ''}">🌾 ${upgrades.expanded24 ? '24 块梯田全部解锁' : '16 / 24 块梯田'}</span>
        </div>
      </section>
      <div class="journal-grid farm-grid">
        <section class="journal-block">
          <h3>今日农产订单</h3>
          <p class="journal-note">每天清晨刷新 2 笔订单。接取后农产篮会真实挂上「海鸥号」车顶，开车送到对应居民手中。</p>
          <ul class="farm-order-list">${orderRows}</ul>
        </section>
        <section class="journal-block">
          <h3>背包与亲密度</h3>
          <div class="farm-inventory-columns">
            <div><h4>种子袋</h4><ul class="farm-inv-list">${seedRows}</ul></div>
            <div><h4>收获作物</h4><ul class="farm-inv-list">${cropRows}</ul></div>
            <div><h4>手工特产</h4><ul class="farm-inv-list">${artisanRows}</ul></div>
          </div>
          <h4 class="farm-hearts-title">居民亲密度</h4>
          <ul class="farm-hearts-list">${hearts}</ul>
        </section>
      </div>
      <section class="journal-block farm-collection">
        <h3>晴风作物图鉴</h3>
        <p class="journal-note">收获一次作物即可永久点亮图鉴。天空星铃花种子需要探索度 50% 或登上天空浮石后才会在小葵商店上架。</p>
        <div class="farm-crop-grid">${cropCards}</div>
      </section>
      <section class="journal-block farm-collection">
        <h3>溪海渔获图鉴 · 漂流瓶信集</h3>
        <p class="journal-note">在溪谷石拱、南岸浅海铁轨、星潮孤岛码头或停船海面按 F 抛竿。金昏与星夜才有月光水母，太阳雨会提高翡翠河虾的咬钩率。</p>
        <div class="farm-crop-grid">${fishCards}</div>
        <div class="bottle-letter-list">${bottles}</div>
      </section>
      <section class="journal-block">
        <h3>庭院摆件一览</h3>
        <p class="journal-note">农艺模式下切换「🏡 装扮」，8 处锚点会浮起柔光木环。摆件可自由放置与收回，刷新页面后位置仍会保留。</p>
        <ul class="farm-inv-list decor-list">${decorRows}</ul>
      </section>
    `;

    for (const button of this.bodyEl.querySelectorAll<HTMLButtonElement>('button[data-order]')) {
      button.addEventListener('click', () => {
        const result = economy.acceptOrder(button.dataset.order ?? '');
        this.events.emit('hint', { text: result.message, duration: 4 });
        if (result.ok) this.render();
      });
    }
  }

  private renderBottles(): void {
    if (!this.bottles) {
      this.bodyEl.innerHTML = '<p class="journal-empty">漂流瓶手账还在海风里晾干。</p>';
      return;
    }
    const snapshots = this.bottles.snapshot();
    const stampRow = snapshots
      .map(
        (entry, index) => `
          <div class="bottle-stamp ${entry.stamp ? 'lit' : ''}" title="${entry.stamp ? entry.config.stampName : '尚未盖章'}">
            <span>${entry.stamp ? '✦' : index + 1}</span>
            <b>${entry.stamp ? entry.config.stampName : '？？？'}</b>
          </div>
        `,
      )
      .join('');
    const cards = snapshots
      .map((entry) => {
        const read = entry.status !== 'unread';
        const letter = BOTTLE_LETTERS.find((item) => item.index === entry.config.letterIndex);
        const stateText =
          entry.status === 'completed'
            ? `已盖章 · 第 ${entry.completedDay ?? 1} 天`
            : entry.status === 'active'
              ? '线索已激活 · 等待完成'
              : '尚未读到这封信';
        return `
          <article class="bottle-quest-card ${entry.status}">
            <div class="bottle-quest-head">
              <span class="bottle-quest-index">${entry.config.letterIndex + 1}</span>
              <div>
                <h4>${read ? entry.config.title : '海风卷紧了信纸'}</h4>
                <small>${stateText}</small>
              </div>
              ${entry.stamp ? `<span class="bottle-quest-stamp">${entry.config.stampName}</span>` : ''}
            </div>
            <p class="bottle-quest-hint">${read ? entry.config.poeticHint : '钓起对应的旧时代漂流瓶，线索会在这里慢慢显影。'}</p>
            ${
              read && letter
                ? `<details class="bottle-letter-body"><summary>展开信纸 · ${letter.title}</summary><p>${letter.body}</p></details>`
                : ''
            }
            ${
              entry.status === 'completed'
                ? `<div class="bottle-keeper-line">“${entry.config.keeperLine}”</div>`
                : ''
            }
          </article>
        `;
      })
      .join('');
    const keeper =
      this.bottles.keeperLetterUnlocked
        ? `<section class="journal-block keeper-letter">
            <span class="keeper-kicker">A LETTER FROM THE PREVIOUS KEEPER</span>
            <h3>${KEEPER_LETTER.title}</h3>
            <p>${KEEPER_LETTER.body}</p>
            <small>5 / 5 枚纪念邮票 · 风屿晴航完整收束</small>
          </section>`
        : `<div class="journal-note">集齐 5 枚纪念邮票后，手账首页会解锁「上一位守岛人的回信」。</div>`;
    this.bodyEl.innerHTML = `
      <section class="journal-block bottle-chain-head">
        <div class="bottle-chain-title">
          <h3>漂流瓶 · 守岛人的五段回响</h3>
          <span>${this.bottles.completedCount} / ${snapshots.length} 已盖章</span>
        </div>
        <p class="journal-note">线索不靠箭头：读信、看天气、摆好庭院、出海钓鱼、在篝火边做饭，风会把该遇见的事带到你面前。五封可以任意顺序完成。</p>
        <div class="bottle-stamp-row">${stampRow}</div>
      </section>
      <div class="bottle-quest-list">${cards}</div>
      ${keeper}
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

  private renderSettings(): void {
    const quality = this.settings.getQuality();
    const qualityButtons = (Object.keys(QUALITY_PRESETS) as QualityLevel[])
      .map((id) => {
        const preset = QUALITY_PRESETS[id];
        return `<button type="button" class="quality-btn ${quality === id ? 'active' : ''}" data-quality="${id}"><b>${preset.name}</b><small>${preset.description}</small></button>`;
      })
      .join('');
    const weatherButtons = WEATHER_ORDER.map((weather) => {
      const def = WEATHER_DEFS[weather];
      return `<button type="button" class="weather-btn ${this.settings.getWeather() === weather ? 'active' : ''}" data-weather="${weather}"><span>${def.icon}</span>${def.name}</button>`;
    }).join('');
    const timeButtons = TIME_ORDER.map((time) => {
      return `<button type="button" class="time-btn ${this.settings.getTime() === time ? 'active' : ''}" data-time="${time}">${TIME_LABEL[time]}</button>`;
    }).join('');
    const musicPct = Math.round(this.settings.getMusicVolume() * 100);
    const sfxPct = Math.round(this.settings.getSfxVolume() * 100);
    const paperPct = Math.round(this.settings.getPaperGrain() * 100);
    const paperMaxPct = Math.round(V06_ART.maxPaperGrain * 100);

    this.bodyEl.innerHTML = `
      <div class="settings-grid">
        <section class="journal-block settings-wide">
          <h3>画质预设</h3>
          <div class="quality-row">${qualityButtons}</div>
          <div class="journal-note">实时调节 pixelRatio、草地 / 花海实例数与 Bloom，无需刷新。桌面默认电影，触屏设备默认流畅或均衡。</div>
        </section>
        <section class="journal-block">
          <h3>手绘水彩纸纹</h3>
          <label class="settings-slider"><span>纸纹强度 <b class="paper-value">${paperPct}%</b></span><input type="range" min="0" max="${paperMaxPct}" step="1" value="${paperPct}" data-effect="paper" /></label>
          <div class="settings-button-row">
            <button type="button" class="settings-toggle ${paperPct > 0 ? 'active' : ''}" data-toggle="paper">${paperPct > 0 ? '手绘水彩纸纹 · 开' : '手绘水彩纸纹 · 关'}</button>
          </div>
          <div class="journal-note">全屏冷压水彩纸纹默认 9%，0% 即关闭；导出明信片时也会同步叠上一层淡雅纸肌理。</div>
        </section>
        <section class="journal-block">
          <h3>声音</h3>
          <label class="settings-slider"><span>背景音乐 <b class="music-value">${musicPct}%</b></span><input type="range" min="0" max="100" value="${musicPct}" data-audio="music" /></label>
          <label class="settings-slider"><span>环境音效 <b class="sfx-value">${sfxPct}%</b></span><input type="range" min="0" max="100" value="${sfxPct}" data-audio="sfx" /></label>
          <div class="settings-button-row">
            <button type="button" class="settings-toggle ${this.settings.getMusicEnabled() ? 'active' : ''}" data-toggle="music">${this.settings.getMusicEnabled() ? '背景音乐 · 开' : '背景音乐 · 关'}</button>
            <button type="button" class="settings-toggle ${this.settings.isMuted() ? 'active' : ''}" data-toggle="mute">${this.settings.isMuted() ? '全局静音 · 是' : '全局静音 · 否'}</button>
          </div>
          <div class="journal-note">N 键可单独开关生成式配乐，保留海浪、风声与鸟鸣。</div>
        </section>
        <section class="journal-block">
          <h3>天空实验室</h3>
          <div class="weather-row">${weatherButtons}</div>
          <div class="time-row">${timeButtons}</div>
          <button type="button" class="settings-toggle weather-auto ${this.settings.getWeatherAuto() ? 'active' : ''}" data-toggle="autoweather">${this.settings.getWeatherAuto() ? '自动天气流转 · 开' : '自动天气流转 · 关'}</button>
          <div class="journal-note">随时组合你喜欢的「太阳雨 + 金昏」或「极光 + 星夜」。Y / T 也可快捷切换；自动天气每 3~5 分钟轻柔流转。</div>
        </section>
        <section class="journal-block settings-wide save-io">
          <h3>存档备份与恢复</h3>
          <p class="journal-note">导出一份带 v1.0 迁移信息的 JSON 手账，换设备或清理浏览器前都能随时找回整座风屿。</p>
          <div class="settings-button-row">
            <button type="button" class="settings-toggle" data-save-export>导出存档（JSON）</button>
            <button type="button" class="settings-toggle" data-save-import>导入存档（JSON）</button>
            <button type="button" class="settings-toggle danger ${this.settingsResetArmed ? 'armed' : ''}" data-save-reset>${this.settingsResetArmed ? '确认清空全部风屿记录？' : '重置存档'}</button>
          </div>
          <input type="file" accept=".json,application/json" data-save-file hidden />
          <div class="journal-note save-io-status ${this.saveStatusError ? 'error' : ''}">${this.saveStatus}</div>
        </section>
      </div>
    `;

    for (const button of this.bodyEl.querySelectorAll('button[data-quality]')) {
      button.addEventListener('click', () => {
        this.settings.setQuality((button as HTMLButtonElement).dataset.quality as QualityLevel);
        this.render();
      });
    }
    for (const button of this.bodyEl.querySelectorAll('button[data-weather]')) {
      button.addEventListener('click', () => {
        this.settings.setWeather((button as HTMLButtonElement).dataset.weather as WeatherType);
        this.render();
      });
    }
    for (const button of this.bodyEl.querySelectorAll('button[data-time]')) {
      button.addEventListener('click', () => {
        this.settings.setTime((button as HTMLButtonElement).dataset.time as TimeOfDay);
        this.render();
      });
    }
    const musicToggle = this.bodyEl.querySelector('button[data-toggle="music"]') as HTMLButtonElement | null;
    musicToggle?.addEventListener('click', () => {
      this.settings.setMusicEnabled(!this.settings.getMusicEnabled());
      this.render();
    });
    const muteToggle = this.bodyEl.querySelector('button[data-toggle="mute"]') as HTMLButtonElement | null;
    muteToggle?.addEventListener('click', () => {
      this.settings.setMuted(!this.settings.isMuted());
      this.render();
    });
    const autoWeatherToggle = this.bodyEl.querySelector(
      'button[data-toggle="autoweather"]',
    ) as HTMLButtonElement | null;
    autoWeatherToggle?.addEventListener('click', () => {
      this.settings.setWeatherAuto(!this.settings.getWeatherAuto());
      this.render();
    });
    const paperToggle = this.bodyEl.querySelector('button[data-toggle="paper"]') as HTMLButtonElement | null;
    paperToggle?.addEventListener('click', () => {
      this.settings.setPaperGrain(this.settings.getPaperGrain() > 0 ? 0 : V06_ART.defaultPaperGrain);
      this.render();
    });
    const paperSlider = this.bodyEl.querySelector('input[data-effect="paper"]') as HTMLInputElement | null;
    paperSlider?.addEventListener('input', () => {
      const value = Number(paperSlider.value) / 100;
      this.settings.setPaperGrain(value);
      const valueEl = this.bodyEl.querySelector('.paper-value') as HTMLElement | null;
      if (valueEl) valueEl.textContent = `${paperSlider.value}%`;
      const toggle = this.bodyEl.querySelector('button[data-toggle="paper"]') as HTMLButtonElement | null;
      if (toggle) {
        toggle.classList.toggle('active', value > 0);
        toggle.textContent = value > 0 ? '手绘水彩纸纹 · 开' : '手绘水彩纸纹 · 关';
      }
    });
    const musicSlider = this.bodyEl.querySelector('input[data-audio="music"]') as HTMLInputElement | null;
    musicSlider?.addEventListener('input', () => {
      this.settings.setMusicVolume(Number(musicSlider.value) / 100);
      const valueEl = this.bodyEl.querySelector('.music-value') as HTMLElement | null;
      if (valueEl) valueEl.textContent = `${musicSlider.value}%`;
    });
    const sfxSlider = this.bodyEl.querySelector('input[data-audio="sfx"]') as HTMLInputElement | null;
    sfxSlider?.addEventListener('input', () => {
      this.settings.setSfxVolume(Number(sfxSlider.value) / 100);
      const valueEl = this.bodyEl.querySelector('.sfx-value') as HTMLElement | null;
      if (valueEl) valueEl.textContent = `${sfxSlider.value}%`;
    });

    const statusEl = this.bodyEl.querySelector('.save-io-status') as HTMLElement | null;
    const setStatus = (text: string, error = false): void => {
      this.saveStatus = text;
      this.saveStatusError = error;
      if (!statusEl) return;
      statusEl.textContent = text;
      statusEl.classList.toggle('error', error);
    };
    const exportBtn = this.bodyEl.querySelector('button[data-save-export]') as HTMLButtonElement | null;
    exportBtn?.addEventListener('click', () => {
      const backup = this.settings.exportSave?.();
      if (!backup) {
        setStatus('导出接口尚未准备好', true);
        return;
      }
      const blob = new Blob([backup.text], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = backup.fileName;
      anchor.click();
      URL.revokeObjectURL(url);
      setStatus(`已导出 ${backup.fileName}`);
    });
    const fileInput = this.bodyEl.querySelector('input[data-save-file]') as HTMLInputElement | null;
    const importBtn = this.bodyEl.querySelector('button[data-save-import]') as HTMLButtonElement | null;
    importBtn?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      file
        .text()
        .then((text) => {
          const result = this.settings.importSaveText?.(text);
          if (!result) {
            setStatus('导入接口尚未准备好', true);
            return;
          }
          if (!result.ok) {
            setStatus(result.message, true);
            return;
          }
          setStatus('存档已恢复 · 正在回到风屿…');
          window.setTimeout(() => window.location.reload(), 520);
        })
        .catch(() => setStatus('读取存档失败 · 当前进度未改变', true));
    });
    const resetBtn = this.bodyEl.querySelector('button[data-save-reset]') as HTMLButtonElement | null;
    resetBtn?.addEventListener('click', () => {
      if (!this.settingsResetArmed) {
        this.settingsResetArmed = true;
        resetBtn.textContent = '确认清空全部风屿记录？';
        resetBtn.classList.add('armed');
        setStatus('再次点击才会清空存档 · 这一步不可撤销', true);
        if (this.settingsResetTimer !== null) window.clearTimeout(this.settingsResetTimer);
        this.settingsResetTimer = window.setTimeout(() => {
          this.settingsResetArmed = false;
          resetBtn.textContent = '重置存档';
          resetBtn.classList.remove('armed');
          setStatus('');
        }, 3600);
        return;
      }
      this.settings.resetSave?.();
      window.location.reload();
    });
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
