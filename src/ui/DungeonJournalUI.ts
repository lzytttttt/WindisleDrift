/**
 * v1.5 · 回廊手记 UI 表现层（`.dgn-journal-root`）。
 *
 * 边界：
 * - 纯表现层：不 import three、不读写存档、不注册 window/document 级键盘或点击监听。
 * - 数据由 `DungeonActions` 组装成 `DungeonJournalView`，经 `getView()` 提供；
 *   购买星图经 `actions.onBuyUpgrade(id)`，关闭经 `actions.onClose()`。
 * - 本地状态：当前页签（记住上次）、回声展开集合、反馈条文案。
 * - 键盘：仅在页签容器内处理 ArrowLeft/Right/Home/End（roving tabindex，preventDefault + stopPropagation）；
 *   `K` / `Esc` 由 `DungeonActions.handleInput` 统一路由。
 */
import {
  DUNGEON_FLOORS,
  DUNGEON_KEYS_HELP,
  DUNGEON_LORE_SAND,
  DUNGEON_LORES,
  DUNGEON_RANKS,
  DUNGEON_RELICS,
  DUNGEON_RULES,
  DUNGEON_TOTAL_PROGRESS,
  DUNGEON_UPGRADES,
  DUNGEON_UPGRADE_TOTAL_LEVELS,
  dungeonFloorDef,
  dungeonLoreDef,
  dungeonRelicDef,
  dungeonUpgradeDef,
  isDungeonLoreId,
  isDungeonRelicId,
  isDungeonUpgradeId,
  type DungeonFloorIndex,
  type DungeonLoreId,
  type DungeonRelicId,
  type DungeonUpgradeId,
} from '../config/v15Config';

// ------------------------------------------------------------- view models ---

export type DungeonJournalTab = 'overview' | 'relics' | 'lore' | 'starmap';

export interface DungeonJournalHeaderView {
  rankTitle: string;
  sand: number;
  explorationCount: number;
  totalProgress: number;
  /** 已点亮星图等级合计。 */
  starLevels: number;
  starTotal: number;
  relicCount: number;
  relicTotal: number;
  loreCount: number;
  loreTotal: number;
  inRun: boolean;
}

export interface DungeonJournalStatView {
  key?: string;
  label: string;
  value: number | string;
  icon?: string;
  hint?: string;
}

export interface DungeonJournalCollectionView {
  id: 'relics' | 'lore' | 'starmap';
  label: string;
  icon?: string;
  current: number;
  total: number;
  /** 快速跳转页签；缺省按 id 推导。 */
  tab?: DungeonJournalTab;
  hint?: string;
}

export interface DungeonJournalActiveRunView {
  floorIndex: DungeonFloorIndex;
  floorName: string;
  lantern: number;
  lanternMax: number;
  /** 本趟已拾、尚未入账的星潮砂。 */
  runSand: number;
  title?: string;
  hint?: string;
}

export interface DungeonJournalOverviewView {
  rank: string;
  explorationCount: number;
  totalProgress: number;
  /** 0..100。 */
  pct: number;
  nextRankText: string;
  /** 回廊足迹数据格（通常 8–9 项）。 */
  stats: DungeonJournalStatView[];
  /** 收藏进度（遗珍 / 回声 / 星图），可带跳转按钮。 */
  collections: DungeonJournalCollectionView[];
  activeRun: DungeonJournalActiveRunView | null;
  /** 「下一件值得期待的事」引导语。 */
  nextStep: string;
  rules?: string[];
  keys?: { keys: string; label: string }[];
  rankMin?: number;
}

export interface DungeonJournalRelicItemView {
  id: DungeonRelicId;
  name: string;
  icon: string;
  floor: DungeonFloorIndex;
  floorLabel: string;
  earned: boolean;
  effect: string;
  lore: string;
  effectShort?: string;
}

export interface DungeonJournalRelicsTabView {
  items: DungeonJournalRelicItemView[];
  count: number;
  total: number;
  intro?: string;
}

export interface DungeonJournalLoreItemView {
  id: DungeonLoreId;
  floor: DungeonFloorIndex;
  floorLabel: string;
  title: string;
  icon: string;
  body: string;
  earned: boolean;
  whisper?: string;
  order?: number;
}

export interface DungeonJournalLoreTabView {
  items: DungeonJournalLoreItemView[];
  count: number;
  total: number;
  completeText?: string;
}

export interface DungeonJournalUpgradeView {
  id: DungeonUpgradeId;
  name: string;
  icon: string;
  level: number;
  maxLevel: number;
  levelEffects: string[];
  costs: number[];
  /** 当前效果摘要（如「每级开局灯焰上限 +2 · 已生效 +4」）。 */
  currentText: string;
  nextCost: number | null;
  /** 下一级效果摘要。 */
  nextText: string;
  canBuy: boolean;
  /** 例：「点亮 · 8 砂」「已点亮 · 满级」「收灯归航后可点亮」。 */
  buttonLabel: string;
  /** 例：「星潮砂不足（差 5）」「远征中不可用」「已点亮」。 */
  status: string;
  /** 主题色（#rrggbb）。 */
  accent: string;
  description?: string;
}

export interface DungeonJournalStarmapView {
  sand: number;
  levels: number;
  totalLevels: number;
  inRun: boolean;
  tracks: DungeonJournalUpgradeView[];
  hint?: string;
  completeText?: string;
}

export interface DungeonJournalView {
  header: DungeonJournalHeaderView;
  overview: DungeonJournalOverviewView;
  relics: DungeonJournalRelicsTabView;
  lore: DungeonJournalLoreTabView;
  starmap: DungeonJournalStarmapView;
}

export interface DungeonJournalActionOutcome {
  ok: boolean;
  message: string;
}

/**
 * 手记回调契约。
 * - `onBuyUpgrade(id)`：可直接返回 `{ok, message}`（UI 自动 `showFeedback` + `refresh`），
 *   也可返回 void 并在内部自行调用 `journal.showFeedback(msg, ok)` / `journal.refresh()`。
 * - `onClose()`：由 lead 关闭手记（协调器负责恢复焦点）；`journal.close()` 只做视觉关闭、不会回调。
 */
export interface DungeonJournalActions {
  onBuyUpgrade(id: DungeonUpgradeId): DungeonJournalActionOutcome | void;
  onClose(): void;
}

export interface DungeonJournalOptions {
  getView: () => DungeonJournalView;
  actions: DungeonJournalActions;
  onTabChange?: (tab: DungeonJournalTab) => void;
}

// ---------------------------------------------------------------- constants ---

const JOURNAL_TABS: readonly { id: DungeonJournalTab; label: string; icon: string }[] = [
  { id: 'overview', label: '总览', icon: '✦' },
  { id: 'relics', label: '遗珍', icon: '◆' },
  { id: 'lore', label: '回声', icon: '▤' },
  { id: 'starmap', label: '星图', icon: '✧' },
];

const TAB_IDS: readonly DungeonJournalTab[] = JOURNAL_TABS.map((t) => t.id);

const FALLBACK_STATS: readonly DungeonJournalStatView[] = [
  { key: 'steps', label: '累计踏足', value: 0, icon: '👣' },
  { key: 'runsCompleted', label: '完成远征', value: 0, icon: '🧭' },
  { key: 'runsCleared', label: '通关次数', value: 0, icon: '🌟' },
  { key: 'bestFloor', label: '最深抵达', value: 0, icon: '🗼' },
  { key: 'treasures', label: '开启宝箱', value: 0, icon: '🎁' },
  { key: 'guardians', label: '通过守卫', value: 0, icon: '🌀' },
  { key: 'altars', label: '祭坛祝福', value: 0, icon: '🔮' },
  { key: 'moss', label: '采集萤苔', value: 0, icon: '🍄' },
  { key: 'sandEarned', label: '累计星潮砂', value: 0, icon: '✦' },
];

// ---------------------------------------------------------------- helpers ---

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeText(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const raw = finiteNumber(value);
  const n = raw === null ? fallback : Math.trunc(raw);
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : fallback));
}

function safeColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(value.trim()) ? value.trim() : fallback;
}

function isJournalTab(value: unknown): value is DungeonJournalTab {
  return typeof value === 'string' && (TAB_IDS as readonly string[]).includes(value);
}

function percentOf(current: number, total: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((current / total) * 1000) / 10));
}

function progressWidth(pct: number): string {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
  return `${Math.round(clamped * 100) / 100}%`;
}

function statValueText(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value));
  if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  return '—';
}

function defaultRankTitle(): string {
  return DUNGEON_RANKS[0]?.title ?? '潮声初闻';
}

function floorLabelOf(floorIndex: number): string {
  const def = dungeonFloorDef(floorIndex);
  return `第 ${def.index} 层 · ${def.name}`;
}

function createFallbackView(): DungeonJournalView {
  const relicTotal = DUNGEON_RELICS.length;
  const loreTotal = DUNGEON_LORES.length;
  const starTotal = DUNGEON_UPGRADE_TOTAL_LEVELS;
  return {
    header: {
      rankTitle: defaultRankTitle(),
      sand: 0,
      explorationCount: 0,
      totalProgress: DUNGEON_TOTAL_PROGRESS,
      starLevels: 0,
      starTotal,
      relicCount: 0,
      relicTotal,
      loreCount: 0,
      loreTotal,
      inRun: false,
    },
    overview: {
      rank: defaultRankTitle(),
      explorationCount: 0,
      totalProgress: DUNGEON_TOTAL_PROGRESS,
      pct: 0,
      nextRankText: '',
      stats: [],
      collections: [],
      activeRun: null,
      nextStep: '',
    },
    relics: { items: [], count: 0, total: relicTotal },
    lore: { items: [], count: 0, total: loreTotal },
    starmap: { sand: 0, levels: 0, totalLevels: starTotal, inRun: false, tracks: [] },
  };
}

interface JournalFocusSnapshot {
  focusKey: string | null;
  action: string | null;
  id: string | null;
}

// --------------------------------------------------------------------- class ---

export class DungeonJournalUI {
  readonly root: HTMLElement;

  private readonly options: DungeonJournalOptions;
  private readonly panelEl: HTMLElement;
  private readonly headMetaEl: HTMLElement;
  private readonly tabsEl: HTMLElement;
  private readonly feedbackEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly tabButtons: HTMLButtonElement[] = [];

  private tab: DungeonJournalTab = 'overview';
  private openState = false;
  private feedback: { message: string; ok: boolean } | null = null;
  private expandedLore = new Set<DungeonLoreId>();
  private lastView: DungeonJournalView | null = null;

  constructor(options: DungeonJournalOptions) {
    this.options = options;

    this.root = document.createElement('div');
    this.root.className = 'dgn-journal-root';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.innerHTML = [
      '<div class="dgn-j-backdrop" aria-hidden="true"></div>',
      '<section class="dgn-j-panel" role="dialog" aria-modal="true" aria-labelledby="dgn-j-title" tabindex="-1">',
      '  <header class="dgn-j-head">',
      '    <div class="dgn-j-brand">',
      '      <span class="dgn-j-emblem" aria-hidden="true">✦</span>',
      '      <div class="dgn-j-brand-copy">',
      '        <p class="dgn-j-kicker">TIDAL ECHOES · 潮汐回声</p>',
      '        <h1 class="dgn-j-title" id="dgn-j-title">回廊手记</h1>',
      '      </div>',
      '    </div>',
      '    <div class="dgn-j-head-meta" id="dgn-j-head-meta"></div>',
      '    <button type="button" class="dgn-j-close" data-dgn-action="close-journal" data-focus-key="journal-close" aria-label="关闭回廊手记"><span aria-hidden="true">×</span></button>',
      '  </header>',
      '  <nav class="dgn-j-tabs" role="tablist" aria-label="回廊手记页签">',
      ...JOURNAL_TABS.map(
        (t, i) =>
          `    <button type="button" role="tab" class="dgn-j-tab${i === 0 ? ' is-active' : ''}" id="dgn-j-tab-${t.id}" data-dgn-tab="${t.id}" aria-controls="dgn-j-tabpanel" aria-selected="${i === 0 ? 'true' : 'false'}" tabindex="${i === 0 ? '0' : '-1'}"><span class="dgn-j-tab-icon" aria-hidden="true">${t.icon}</span><span class="dgn-j-tab-label">${t.label}</span></button>`,
      ),
      '  </nav>',
      '  <div class="dgn-j-feedback" id="dgn-j-feedback" role="status" aria-live="polite" aria-atomic="true" hidden></div>',
      '  <div class="dgn-j-body" id="dgn-j-tabpanel" role="tabpanel" aria-labelledby="dgn-j-tab-overview" tabindex="0"></div>',
      '  <footer class="dgn-j-foot">',
      '    <span class="dgn-j-foot-hint"><kbd>Esc</kbd> / <kbd>K</kbd> 收起手记 · 星图升级在收灯归航后生效</span>',
      '    <button type="button" class="dgn-j-foot-close" data-dgn-action="close-journal" data-focus-key="journal-foot-close">收起手记 <kbd>Esc</kbd></button>',
      '  </footer>',
      '</section>',
    ].join('\n');

    this.panelEl = this.root.querySelector('.dgn-j-panel') as HTMLElement;
    this.headMetaEl = this.root.querySelector('.dgn-j-head-meta') as HTMLElement;
    this.tabsEl = this.root.querySelector('.dgn-j-tabs') as HTMLElement;
    this.feedbackEl = this.root.querySelector('.dgn-j-feedback') as HTMLElement;
    this.bodyEl = this.root.querySelector('.dgn-j-body') as HTMLElement;
    this.tabButtons.push(...Array.from(this.tabsEl.querySelectorAll<HTMLButtonElement>('[data-dgn-tab]')));

    this.root.querySelector('.dgn-j-backdrop')?.addEventListener('click', this.requestCloseBound);
    this.panelEl.addEventListener('click', this.onPanelClick);
    this.tabsEl.addEventListener('keydown', this.onTabsKeydown);

    const mount = document.getElementById('ui-root') ?? document.body;
    mount.appendChild(this.root);
  }

  // ------------------------------------------------------------- public API ---

  get isOpen(): boolean {
    return this.openState;
  }

  get activeTab(): DungeonJournalTab {
    return this.tab;
  }

  getFeedback(): { message: string; ok: boolean } | null {
    return this.feedback ? { ...this.feedback } : null;
  }

  /** 打开手记；不传 tab 则沿用上次页签（首次为 overview）。 */
  open(tab?: DungeonJournalTab): void {
    if (isJournalTab(tab)) this.tab = tab;
    const view = this.readView();
    if (!view && !this.lastView) this.lastView = createFallbackView();
    this.openState = true;
    this.feedback = null;
    this.root.classList.add('open');
    this.root.setAttribute('aria-hidden', 'false');
    this.renderAll('open');
    this.focusTabButton(this.tab);
  }

  /** 只做视觉关闭（协调器/`onClose` 负责恢复焦点）；不回调 actions.onClose，避免递归。 */
  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.feedback = null;
    this.syncFeedbackDom();
    this.root.classList.remove('open');
    this.root.setAttribute('aria-hidden', 'true');
  }

  /** 打开状态下重新读取 `getView()` 并重绘；保留当前页签、展开的回声、滚动位置与焦点。 */
  refresh(): void {
    if (!this.openState) return;
    const view = this.readView();
    if (!view) return;
    this.renderAll('refresh');
  }

  /** 在 `role="status"` 反馈条展示一条消息（购买结果等）。 */
  setFeedback(message: string, ok = true): void {
    const text = typeof message === 'string' ? message.trim() : '';
    if (!text) {
      this.clearFeedback();
      return;
    }
    this.feedback = { message: text, ok: ok !== false };
    this.syncFeedbackDom();
  }

  /** `setFeedback` 的别名，匹配 lead 的调用命名。 */
  showFeedback(message: string, ok = true): void {
    this.setFeedback(message, ok);
  }

  clearFeedback(): void {
    if (!this.feedback) return;
    this.feedback = null;
    this.syncFeedbackDom();
  }

  dispose(): void {
    this.openState = false;
    this.root.querySelector('.dgn-j-backdrop')?.removeEventListener('click', this.requestCloseBound);
    this.panelEl.removeEventListener('click', this.onPanelClick);
    this.tabsEl.removeEventListener('keydown', this.onTabsKeydown);
    this.root.remove();
  }

  // ----------------------------------------------------------- interaction ---

  private readonly requestCloseBound = (): void => this.requestClose();

  private requestClose(): void {
    try {
      this.options.actions.onClose();
    } catch (error) {
      console.warn('[DungeonJournalUI] onClose failed', error);
    }
  }

  private emitTabChange(tab: DungeonJournalTab): void {
    try {
      this.options.onTabChange?.(tab);
    } catch (error) {
      console.warn('[DungeonJournalUI] onTabChange failed', error);
    }
  }

  private readonly onPanelClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const tabBtn = target.closest<HTMLElement>('[data-dgn-tab]');
    if (tabBtn && this.tabsEl.contains(tabBtn)) {
      const nextTab = tabBtn.dataset.dgnTab;
      if (isJournalTab(nextTab)) this.switchTab(nextTab, false);
      return;
    }

    const gotoBtn = target.closest<HTMLElement>('[data-goto-tab]');
    if (gotoBtn && this.panelEl.contains(gotoBtn)) {
      const nextTab = gotoBtn.dataset.gotoTab;
      if (isJournalTab(nextTab)) this.switchTab(nextTab, true);
      return;
    }

    const el = target.closest<HTMLElement>('[data-dgn-action]');
    if (!el || !this.panelEl.contains(el)) return;
    if (el instanceof HTMLButtonElement && el.disabled) return;
    const action = el.dataset.dgnAction;
    if (action === 'close-journal') {
      this.requestClose();
      return;
    }
    if (action === 'toggle-lore') {
      const id = el.dataset.id;
      if (isDungeonLoreId(id)) this.toggleLore(id);
      return;
    }
    if (action === 'buy-upgrade') {
      const id = el.dataset.id;
      if (isDungeonUpgradeId(id)) this.buyUpgrade(id);
      return;
    }
  };

  private readonly onTabsKeydown = (event: KeyboardEvent): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const button = target.closest<HTMLElement>('[data-dgn-tab]');
    if (!button || !this.tabsEl.contains(button)) return;
    const current = JOURNAL_TABS.findIndex((t) => t.id === this.tab);
    const index = current < 0 ? 0 : current;
    let next: DungeonJournalTab | null = null;
    if (event.key === 'ArrowRight') {
      next = JOURNAL_TABS[(index + 1) % JOURNAL_TABS.length]?.id ?? null;
    } else if (event.key === 'ArrowLeft') {
      next = JOURNAL_TABS[(index - 1 + JOURNAL_TABS.length) % JOURNAL_TABS.length]?.id ?? null;
    } else if (event.key === 'Home') {
      next = JOURNAL_TABS[0]?.id ?? null;
    } else if (event.key === 'End') {
      next = JOURNAL_TABS[JOURNAL_TABS.length - 1]?.id ?? null;
    }
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    this.switchTab(next, true);
  };

  private switchTab(tab: DungeonJournalTab, focusTab: boolean): void {
    if (!isJournalTab(tab)) return;
    const changed = tab !== this.tab;
    this.tab = tab;
    if (changed) {
      this.feedback = null;
      this.syncFeedbackDom();
    }
    this.syncTabs();
    this.bodyEl.innerHTML = this.buildBodyHtml(this.lastView);
    this.bodyEl.setAttribute('aria-labelledby', `dgn-j-tab-${tab}`);
    this.bodyEl.scrollTop = 0;
    if (focusTab) this.focusTabButton(tab);
    if (changed) this.emitTabChange(tab);
  }

  private toggleLore(id: DungeonLoreId): void {
    if (!this.isLoreEarned(id)) return;
    if (this.expandedLore.has(id)) this.expandedLore.delete(id);
    else this.expandedLore.add(id);
    this.renderAll('refresh');
  }

  private isLoreEarned(id: DungeonLoreId): boolean {
    const items = this.lastView?.lore?.items;
    if (!Array.isArray(items)) return false;
    const item = items.find((entry) => entry && entry.id === id);
    return item?.earned === true;
  }

  private buyUpgrade(id: DungeonUpgradeId): void {
    const snapshot = this.captureFocus();
    let outcome: DungeonJournalActionOutcome | void | undefined;
    try {
      outcome = this.options.actions.onBuyUpgrade(id);
    } catch (error) {
      console.warn('[DungeonJournalUI] onBuyUpgrade failed', error);
      this.setFeedback('这一步没能完成，请再试一次。', false);
      this.renderAll('refresh');
      this.restoreFocus(snapshot);
      return;
    }
    if (outcome && typeof outcome === 'object') {
      const ok = outcome.ok === true;
      const message = typeof outcome.message === 'string' ? outcome.message.trim() : '';
      if (message) this.setFeedback(message, ok);
      else this.setFeedback(ok ? '星图点亮了，下一趟远征会更亮一些。' : '星图没能点亮，稍后再试一次吧。', ok);
    }
    // 回调内 lead 可能已自行 refresh；这里重读最新 ViewModel，保证等级/余额/按钮状态同步。
    const view = this.readView();
    if (view) this.renderAll('refresh');
    else this.syncFeedbackDom();
    this.restoreFocus(snapshot);
  }

  // ------------------------------------------------------------- rendering ---

  private readView(): DungeonJournalView | null {
    try {
      const view = this.options.getView();
      if (view && typeof view === 'object') {
        this.lastView = view;
        return view;
      }
      return null;
    } catch (error) {
      console.warn('[DungeonJournalUI] getView failed', error);
      return null;
    }
  }

  private renderAll(policy: 'open' | 'refresh'): void {
    const view = this.lastView;
    const previousScroll = this.bodyEl.scrollTop;
    const snapshot = policy === 'refresh' ? this.captureFocus() : null;
    this.headMetaEl.innerHTML = this.buildHeaderHtml(view?.header);
    this.syncTabs();
    this.syncFeedbackDom();
    this.bodyEl.innerHTML = this.buildBodyHtml(view);
    this.bodyEl.setAttribute('aria-labelledby', `dgn-j-tab-${this.tab}`);
    this.bodyEl.scrollTop = policy === 'open' ? 0 : previousScroll;
    if (policy === 'refresh' && snapshot) this.restoreFocus(snapshot);
  }

  private syncTabs(): void {
    for (const button of this.tabButtons) {
      const selected = button.dataset.dgnTab === this.tab;
      button.setAttribute('aria-selected', selected ? 'true' : 'false');
      button.tabIndex = selected ? 0 : -1;
      button.classList.toggle('is-active', selected);
    }
  }

  private syncFeedbackDom(): void {
    const el = this.feedbackEl;
    if (!this.feedback) {
      el.hidden = true;
      el.classList.remove('is-ok', 'is-warn');
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.classList.toggle('is-ok', this.feedback.ok);
    el.classList.toggle('is-warn', !this.feedback.ok);
    el.innerHTML = `<span class="dgn-j-feedback-icon" aria-hidden="true">${this.feedback.ok ? '✓' : '!'}</span><span class="dgn-j-feedback-text">${escapeHtml(this.feedback.message)}</span>`;
  }

  private focusTabButton(tab: DungeonJournalTab): void {
    const button = this.tabsEl.querySelector<HTMLButtonElement>(`[data-dgn-tab="${tab}"]`);
    this.focusEl(button);
  }

  private focusEl(el: HTMLElement | null | undefined): void {
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      try {
        el.focus();
      } catch {
        /* ignore */
      }
    }
  }

  private captureFocus(): JournalFocusSnapshot | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !this.bodyEl.contains(active)) return null;
    return {
      focusKey: active.dataset.focusKey ?? null,
      action: active.dataset.dgnAction ?? null,
      id: active.dataset.id ?? null,
    };
  }

  private restoreFocus(snapshot: JournalFocusSnapshot | null): void {
    if (!snapshot) return;
    let target: HTMLElement | null = null;
    if (snapshot.focusKey) {
      target =
        Array.from(this.bodyEl.querySelectorAll<HTMLElement>('[data-focus-key]')).find(
          (node) => node.dataset.focusKey === snapshot.focusKey,
        ) ?? null;
    }
    if (!target && snapshot.action) {
      target =
        Array.from(this.bodyEl.querySelectorAll<HTMLElement>('[data-dgn-action]')).find((node) => {
          if (node.dataset.dgnAction !== snapshot.action) return false;
          if (snapshot.id !== null && node.dataset.id !== snapshot.id) return false;
          return true;
        }) ?? null;
    }
    if (target && !(target instanceof HTMLButtonElement && target.disabled)) {
      this.focusEl(target);
      return;
    }
    // 原元素被重建且不可聚焦（如购买后按钮禁用）→ 回退到正文面板，避免焦点丢失到 body。
    this.focusEl(this.bodyEl);
  }

  // --------------------------------------------------------------- sections ---

  private buildHeaderHtml(raw?: DungeonJournalHeaderView): string {
    const h = raw && typeof raw === 'object' ? raw : null;
    const rankTitle = safeText(h?.rankTitle, defaultRankTitle());
    const sand = clampInt(h?.sand, 0, 0, 999_999_999);
    const explorationCount = clampInt(h?.explorationCount, 0, 0, 9999);
    const totalProgress = clampInt(h?.totalProgress, DUNGEON_TOTAL_PROGRESS, 1, 9999);
    const inRun = h?.inRun === true;
    return [
      `<span class="dgn-j-chip dgn-j-chip-rank" title="回廊头衔"><span aria-hidden="true">✦</span><span class="dgn-j-chip-label">头衔</span> <b>${escapeHtml(rankTitle)}</b></span>`,
      `<span class="dgn-j-chip dgn-j-chip-progress" title="回廊探索度"><span class="dgn-j-chip-label">探索度</span> <b>${explorationCount}</b> / ${totalProgress}</span>`,
      `<span class="dgn-j-chip dgn-j-chip-sand" title="星潮砂余额"><span aria-hidden="true">✦</span> 星潮砂 <b>${sand}</b></span>`,
      inRun
        ? '<span class="dgn-j-chip dgn-j-chip-run"><span class="dgn-pulse-dot" aria-hidden="true"></span>远征中</span>'
        : '',
    ].join('');
  }

  private buildBodyHtml(view: DungeonJournalView | null): string {
    if (this.tab === 'relics') return this.buildRelicsHtml(view?.relics);
    if (this.tab === 'lore') return this.buildLoreHtml(view?.lore);
    if (this.tab === 'starmap') return this.buildStarmapHtml(view?.starmap);
    return this.buildOverviewHtml(view);
  }

  private buildOverviewHtml(view: DungeonJournalView | null): string {
    const header = view?.header && typeof view.header === 'object' ? view.header : null;
    const raw = view?.overview && typeof view.overview === 'object' ? view.overview : null;
    const rankTitle = safeText(header?.rankTitle, defaultRankTitle());
    const headerRelicCount = clampInt(header?.relicCount, 0, 0, 999);
    const headerRelicTotal = clampInt(header?.relicTotal, DUNGEON_RELICS.length, 1, 999);
    const headerLoreCount = clampInt(header?.loreCount, 0, 0, 999);
    const headerLoreTotal = clampInt(header?.loreTotal, DUNGEON_LORES.length, 1, 999);
    const headerStarLevels = clampInt(header?.starLevels, 0, 0, 999);
    const headerStarTotal = clampInt(header?.starTotal, DUNGEON_UPGRADE_TOTAL_LEVELS, 1, 999);

    const rank = safeText(raw?.rank, rankTitle);
    const totalProgress = clampInt(raw?.totalProgress, DUNGEON_TOTAL_PROGRESS, 1, 9999);
    const explorationCount = clampInt(raw?.explorationCount, clampInt(header?.explorationCount, 0, 0, totalProgress), 0, totalProgress);
    const computedPct = percentOf(explorationCount, totalProgress);
    const pct = clampInt(raw?.pct, computedPct, 0, 100);
    let nextRankText = safeText(raw?.nextRankText, '');
    if (!nextRankText) {
      const nextRank = DUNGEON_RANKS.find((r) => r.min > explorationCount);
      nextRankText = nextRank
        ? `再收集 ${nextRank.min - explorationCount} 格探索度，成为「${nextRank.title}」。`
        : '回廊的故事已被你完整读完 · 潮声会一直记得你。';
    }
    const nextStep = safeText(raw?.nextStep, '在回廊里多走几步，潮声会带你去下一间还没被照亮的石室。')
      .replace(/^下一件值得期待的事\s*[：:]\s*/, '');

    const rawStats = Array.isArray(raw?.stats) ? raw.stats : [];
    const statSource: DungeonJournalStatView[] = rawStats.length > 0 ? rawStats : [...FALLBACK_STATS];
    const statsHtml = statSource
      .filter((s) => s && typeof s === 'object')
      .map((s) => {
        const value = statValueText(s.value);
        const label = safeText(s.label, '记录');
        const icon = safeText(s.icon, '·');
        const hint = safeText(s.hint, '');
        return `<li class="dgn-j-stat" title="${escapeHtml(hint || `${label} ${value}`)}"><span class="dgn-j-stat-icon" aria-hidden="true">${escapeHtml(icon)}</span><span class="dgn-j-stat-body"><b class="dgn-j-stat-value">${escapeHtml(value)}</b><span class="dgn-j-stat-label">${escapeHtml(label)}</span></span></li>`;
      })
      .join('');

    const rawCollections = Array.isArray(raw?.collections) ? raw.collections : [];
    const collections: DungeonJournalCollectionView[] =
      rawCollections.length > 0
        ? rawCollections.filter((c) => c && typeof c === 'object')
        : [
            { id: 'relics', label: '遗珍', icon: '◆', current: headerRelicCount, total: headerRelicTotal, tab: 'relics' },
            { id: 'lore', label: '回声', icon: '▤', current: headerLoreCount, total: headerLoreTotal, tab: 'lore' },
            { id: 'starmap', label: '星图', icon: '✧', current: headerStarLevels, total: headerStarTotal, tab: 'starmap' },
          ];
    const collectionsHtml = collections
      .map((c) => {
        const id = c.id === 'lore' || c.id === 'starmap' ? c.id : 'relics';
        const fallbackLabel = id === 'lore' ? '回声' : id === 'starmap' ? '星图' : '遗珍';
        const fallbackIcon = id === 'lore' ? '▤' : id === 'starmap' ? '✧' : '◆';
        const current = clampInt(c.current, 0, 0, 999);
        const total = clampInt(c.total, Math.max(current, 1), 1, 999);
        const label = safeText(c.label, fallbackLabel);
        const icon = safeText(c.icon, fallbackIcon);
        const targetTab: DungeonJournalTab = c.tab && isJournalTab(c.tab) ? c.tab : id;
        const width = progressWidth(percentOf(current, total));
        const hint = safeText(c.hint, '');
        return `<li class="dgn-j-coll">
            <div class="dgn-j-coll-head">
              <span class="dgn-j-coll-name"><span class="dgn-j-coll-icon" aria-hidden="true">${escapeHtml(icon)}</span>${escapeHtml(label)} <b>${current}</b> / ${total}</span>
              <button type="button" class="dgn-j-jump" data-goto-tab="${targetTab}" data-focus-key="goto-${targetTab}" aria-label="前往${escapeHtml(label)}页签">查看 <span aria-hidden="true">›</span></button>
            </div>
            <div class="dgn-progress dgn-j-progress" role="progressbar" aria-label="${escapeHtml(label)}收藏进度" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${current}"><i style="width:${width}"></i></div>
            ${hint ? `<p class="dgn-j-coll-hint">${escapeHtml(hint)}</p>` : ''}
          </li>`;
      })
      .join('');

    let runHtml = '';
    const runRaw = raw?.activeRun;
    if (runRaw && typeof runRaw === 'object') {
      const floorIndex = clampInt(runRaw.floorIndex, 1, 1, 3) as DungeonFloorIndex;
      const floorName = safeText(runRaw.floorName, dungeonFloorDef(floorIndex).name);
      const lanternMax = clampInt(runRaw.lanternMax, 1, 1, 999);
      const lantern = clampInt(runRaw.lantern, 0, 0, lanternMax);
      const runSand = clampInt(runRaw.runSand, 0, 0, 999_999_999);
      const title = safeText(runRaw.title, '远征进行中');
      const hint = safeText(
        runRaw.hint,
        '回到回廊继续这段远征吧——手记不会替你传送，路要自己走回石门前。',
      );
      runHtml = `<div class="dgn-j-run is-active" role="group" aria-label="进行中的远征">
          <div class="dgn-j-run-head"><span class="dgn-pulse-dot" aria-hidden="true"></span><b>${escapeHtml(title)}</b><span class="dgn-j-run-floor">第 ${floorIndex} 层 · ${escapeHtml(floorName)}</span></div>
          <div class="dgn-j-run-chips">
            <span class="dgn-j-mini-chip"><span aria-hidden="true">🔥</span> 灯焰 <b>${lantern}</b> / ${lanternMax}</span>
            <span class="dgn-j-mini-chip"><span aria-hidden="true">✦</span> 已拾星潮砂 <b>${runSand}</b></span>
          </div>
          <p class="dgn-j-run-hint">${escapeHtml(hint)}</p>
        </div>`;
    } else {
      runHtml = `<div class="dgn-j-run is-idle" role="group" aria-label="此刻的回廊">
          <div class="dgn-j-run-head"><span class="dgn-j-run-dot" aria-hidden="true">◌</span><b>潮水正适合出发</b></div>
          <p class="dgn-j-run-hint">入口在<strong>林雾溪谷北侧 · 潮汐台地</strong>：走到石门前，靠近后按 <kbd>F</kbd> 进入沉眠回廊。</p>
        </div>`;
    }

    const sourceRules = Array.isArray(raw?.rules) ? raw.rules : [];
    const rules = sourceRules.filter((r): r is string => typeof r === 'string' && r.trim().length > 0).map((r) => r.trim());
    const finalRules = rules.length > 0 ? rules : [...DUNGEON_RULES];
    const keys = Array.isArray(raw?.keys) && raw.keys.length > 0 ? raw.keys : DUNGEON_KEYS_HELP;
    const rulesHtml = finalRules
      .map(
        (rule, index) =>
          `<li><span class="dgn-j-rule-num" aria-hidden="true">${index + 1}</span><span>${escapeHtml(rule)}</span></li>`,
      )
      .join('');
    const keysHtml = keys
      .filter((k) => k && typeof k.keys === 'string' && typeof k.label === 'string')
      .map((k) => `<li><kbd>${escapeHtml(k.keys)}</kbd><span>${escapeHtml(k.label)}</span></li>`)
      .join('');

    return `<div class="dgn-j-overview">
        <section class="dgn-j-card dgn-j-rank-card" aria-labelledby="dgn-j-rank-title">
          <p class="dgn-j-card-kicker">回廊头衔</p>
          <div class="dgn-j-rank-top">
            <h2 class="dgn-j-rank-title" id="dgn-j-rank-title">${escapeHtml(rank)}</h2>
            <span class="dgn-j-rank-count"><b>${explorationCount}</b> / ${totalProgress}</span>
          </div>
          <div class="dgn-progress dgn-j-progress dgn-j-rank-bar" role="progressbar" aria-label="回廊探索度" aria-valuemin="0" aria-valuemax="${totalProgress}" aria-valuenow="${explorationCount}" aria-valuetext="回廊探索度 ${explorationCount} / ${totalProgress}，${pct}%"><i style="width:${pct}%"></i></div>
          <p class="dgn-j-rank-next"><span class="dgn-j-rank-pct">探索度 ${pct}%</span><span class="dgn-j-rank-sep" aria-hidden="true">·</span>${escapeHtml(nextRankText)}</p>
        </section>
        <section class="dgn-j-card dgn-j-now-card" aria-labelledby="dgn-j-now-title">
          <h2 class="dgn-j-card-title" id="dgn-j-now-title">此刻</h2>
          ${runHtml}
          <div class="dgn-j-next">
            <span class="dgn-j-next-icon" aria-hidden="true">🧭</span>
            <div class="dgn-j-next-copy"><b>下一件值得期待的事</b><p>${escapeHtml(nextStep)}</p></div>
          </div>
        </section>
        <section class="dgn-j-card dgn-j-collections-card" aria-labelledby="dgn-j-collections-title">
          <h2 class="dgn-j-card-title" id="dgn-j-collections-title">收藏进度</h2>
          <ul class="dgn-j-collections">${collectionsHtml}</ul>
        </section>
        <section class="dgn-j-card dgn-j-stats-card" aria-labelledby="dgn-j-stats-title">
          <h2 class="dgn-j-card-title" id="dgn-j-stats-title">回廊足迹</h2>
          <ul class="dgn-j-stats" aria-label="回廊足迹统计">${statsHtml}</ul>
        </section>
        <section class="dgn-j-card dgn-j-notes-card" aria-labelledby="dgn-j-notes-title">
          <h2 class="dgn-j-card-title" id="dgn-j-notes-title">守灯人的字条</h2>
          <ol class="dgn-j-rules">${rulesHtml}</ol>
          <ul class="dgn-j-keys" aria-label="键位小抄">${keysHtml}</ul>
        </section>
      </div>`;
  }

  private buildRelicsHtml(raw?: DungeonJournalRelicsTabView): string {
    const configOrder = new Map<string, number>();
    DUNGEON_RELICS.forEach((r, i) => configOrder.set(r.id, i));

    interface NormalizedRelic {
      id: DungeonRelicId;
      name: string;
      icon: string;
      floor: DungeonFloorIndex;
      floorLabel: string;
      earned: boolean;
      effect: string;
      lore: string;
      effectShort: string;
    }
    const items: NormalizedRelic[] = [];
    const seen = new Set<string>();
    const rawItems = Array.isArray(raw?.items) ? raw.items : [];
    if (rawItems.length > 0) {
      for (const entry of rawItems) {
        if (!entry || !isDungeonRelicId(entry.id) || seen.has(entry.id)) continue;
        seen.add(entry.id);
        const def = dungeonRelicDef(entry.id);
        const floor = clampInt(entry.floor, def.floor, 1, 3) as DungeonFloorIndex;
        items.push({
          id: entry.id,
          name: safeText(entry.name, def.name),
          icon: safeText(entry.icon, def.icon),
          floor,
          floorLabel: safeText(entry.floorLabel, floorLabelOf(floor)),
          earned: entry.earned === true,
          effect: safeText(entry.effect, def.effect),
          lore: safeText(entry.lore, def.lore),
          effectShort: safeText(entry.effectShort, def.effectShort),
        });
      }
    }
    if (items.length === 0) {
      for (const def of DUNGEON_RELICS) {
        items.push({
          id: def.id,
          name: def.name,
          icon: def.icon,
          floor: def.floor,
          floorLabel: floorLabelOf(def.floor),
          earned: false,
          effect: def.effect,
          lore: def.lore,
          effectShort: def.effectShort,
        });
      }
    }
    items.sort(
      (a, b) => a.floor - b.floor || (configOrder.get(a.id) ?? 0) - (configOrder.get(b.id) ?? 0),
    );
    const earnedComputed = items.filter((i) => i.earned).length;
    const count = clampInt(raw?.count, earnedComputed, 0, 999);
    const total = clampInt(raw?.total, Math.max(items.length, DUNGEON_RELICS.length), 1, 999);
    const intro = safeText(raw?.intro, '六件遗珍散落在三层回廊中，代价只有继续向前的好奇。');

    const cardsHtml = items
      .map((item) => {
        if (item.earned) {
          return `<article class="dgn-j-relic-card is-earned" data-relic-id="${item.id}" aria-label="${escapeHtml(`已获得遗珍：${item.name}，${item.floorLabel}`)}">
              <header class="dgn-j-relic-head">
                <span class="dgn-j-relic-icon" aria-hidden="true">${escapeHtml(item.icon)}</span>
                <div class="dgn-j-relic-heading">
                  <span class="dgn-j-floor-tag">${escapeHtml(item.floorLabel)}</span>
                  <h3 class="dgn-j-relic-name">${escapeHtml(item.name)}</h3>
                </div>
                <span class="dgn-j-state-tag is-earned">已收藏</span>
              </header>
              <p class="dgn-j-relic-effect"><span class="dgn-j-effect-label">永久效果</span>${escapeHtml(item.effect)}</p>
              <p class="dgn-j-relic-short">${escapeHtml(item.effectShort)}</p>
              <p class="dgn-j-relic-lore">「${escapeHtml(item.lore)}」</p>
            </article>`;
        }
        return `<article class="dgn-j-relic-card is-locked" data-relic-id="${item.id}" aria-label="${escapeHtml(`尚未寻回的遗珍，位于${item.floorLabel}`)}">
            <header class="dgn-j-relic-head">
              <span class="dgn-j-relic-icon is-silhouette" aria-hidden="true">?</span>
              <div class="dgn-j-relic-heading">
                <span class="dgn-j-floor-tag">${escapeHtml(item.floorLabel)}</span>
                <h3 class="dgn-j-relic-name">???</h3>
              </div>
              <span class="dgn-j-state-tag is-locked">未寻回</span>
            </header>
            <p class="dgn-j-relic-locked-text">在哪里？去那一层的深处找找。</p>
            <p class="dgn-j-relic-lore is-muted">潮水把它藏得很好，等一个愿意多走几步的人。</p>
          </article>`;
      })
      .join('');

    return `<section class="dgn-j-section dgn-j-relics" aria-labelledby="dgn-j-relics-title">
        <header class="dgn-j-section-head">
          <div class="dgn-j-section-copy">
            <h2 class="dgn-j-section-title" id="dgn-j-relics-title">遗珍收藏</h2>
            <p class="dgn-j-section-sub">${escapeHtml(intro)}</p>
          </div>
          <span class="dgn-j-count-pill">已找到 <b>${count}</b> / ${total}</span>
        </header>
        <div class="dgn-progress dgn-j-progress dgn-j-section-bar" role="progressbar" aria-label="遗珍收藏进度" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${Math.min(count, total)}"><i style="width:${progressWidth(percentOf(count, total))}"></i></div>
        <div class="dgn-j-relic-grid">${cardsHtml}</div>
      </section>`;
  }

  private buildLoreHtml(raw?: DungeonJournalLoreTabView): string {
    interface NormalizedLore {
      id: DungeonLoreId;
      floor: DungeonFloorIndex;
      floorLabel: string;
      title: string;
      icon: string;
      body: string;
      whisper: string;
      earned: boolean;
      order: number;
    }
    const items: NormalizedLore[] = [];
    const seen = new Set<string>();
    const rawItems = Array.isArray(raw?.items) ? raw.items : [];
    if (rawItems.length > 0) {
      for (const entry of rawItems) {
        if (!entry || !isDungeonLoreId(entry.id) || seen.has(entry.id)) continue;
        seen.add(entry.id);
        const def = dungeonLoreDef(entry.id);
        const floor = clampInt(entry.floor, def.floor, 1, 3) as DungeonFloorIndex;
        const earned = entry.earned === true;
        items.push({
          id: entry.id,
          floor,
          floorLabel: safeText(entry.floorLabel, `第 ${floor} 层`),
          title: earned ? safeText(entry.title, def.title) : '未听清的回声',
          icon: earned ? safeText(entry.icon, def.icon) : '◌',
          body: earned ? safeText(entry.body, def.body) : '',
          whisper: earned ? safeText(entry.whisper, def.whisper) : '',
          earned,
          order: clampInt(entry.order, def.order, 0, 999),
        });
      }
    }
    if (items.length === 0) {
      for (const def of DUNGEON_LORES) {
        items.push({
          id: def.id,
          floor: def.floor,
          floorLabel: `第 ${def.floor} 层`,
          title: '未听清的回声',
          icon: '◌',
          body: '',
          whisper: '',
          earned: false,
          order: def.order,
        });
      }
    }
    items.sort((a, b) => a.floor - b.floor || a.order - b.order);
    const earnedComputed = items.filter((i) => i.earned).length;
    const count = clampInt(raw?.count, earnedComputed, 0, 999);
    const total = clampInt(raw?.total, Math.max(items.length, DUNGEON_LORES.length), 1, 999);
    const complete = count >= total && total > 0;
    const completeText = safeText(raw?.completeText, '九段回声已连成完整的故事。');
    const layout = percentOf(count, total);

    const groupsHtml = [1, 2, 3]
      .map((floorNum) => {
        const floor = floorNum as DungeonFloorIndex;
        const floorItems = items.filter((i) => i.floor === floor);
        if (floorItems.length === 0) return '';
        const floorDef = DUNGEON_FLOORS.find((f) => f.index === floor) ?? dungeonFloorDef(floor);
        const earnedInFloor = floorItems.filter((i) => i.earned).length;
        const cards = floorItems
          .map((item) => {
            if (item.earned) {
              const expanded = this.expandedLore.has(item.id);
              const bodyId = `dgn-j-lore-body-${item.id}`;
              const bodyHtml = expanded
                ? `<blockquote class="dgn-j-lore-body" id="${bodyId}"><p class="dgn-j-lore-whisper">「${escapeHtml(item.whisper)}」</p><p class="dgn-j-lore-text">${escapeHtml(item.body)}</p></blockquote>`
                : '';
              return `<article class="dgn-j-lore-item is-earned${expanded ? ' is-open' : ''}">
                  <button type="button" class="dgn-j-lore-card" data-dgn-action="toggle-lore" data-id="${item.id}" data-focus-key="lore-${item.id}" aria-expanded="${expanded ? 'true' : 'false'}" aria-controls="${bodyId}">
                    <span class="dgn-j-lore-icon" aria-hidden="true">${escapeHtml(item.icon)}</span>
                    <span class="dgn-j-lore-heading">
                      <span class="dgn-j-lore-title">${escapeHtml(item.title)}</span>
                      <span class="dgn-j-lore-meta">${escapeHtml(item.floorLabel)} · <span class="dgn-j-lore-reward">收录 +${DUNGEON_LORE_SAND} 星潮砂</span></span>
                    </span>
                    <span class="dgn-j-lore-toggle" aria-hidden="true">${expanded ? '收起 ▴' : '展开全文 ▾'}</span>
                  </button>
                  ${bodyHtml}
                </article>`;
            }
            return `<article class="dgn-j-lore-item is-locked" aria-label="${escapeHtml(`未听清的回声，位于${item.floorLabel}`)}">
                <div class="dgn-j-lore-card is-locked">
                  <span class="dgn-j-lore-icon is-silhouette" aria-hidden="true">◌</span>
                  <span class="dgn-j-lore-heading">
                    <span class="dgn-j-lore-title">未听清的回声</span>
                    <span class="dgn-j-lore-meta">${escapeHtml(item.floorLabel)} · 去这一层找找回声石碑</span>
                  </span>
                  <span class="dgn-j-lore-lock" aria-hidden="true">◌</span>
                </div>
              </article>`;
          })
          .join('');
        return `<section class="dgn-j-lore-group" aria-labelledby="dgn-j-lore-floor-${floor}">
            <h3 class="dgn-j-lore-floor" id="dgn-j-lore-floor-${floor}"><span class="dgn-j-floor-index">第 ${floor} 层</span> · ${escapeHtml(floorDef.name)}<small>已听清 ${earnedInFloor} / ${floorItems.length}</small></h3>
            <div class="dgn-j-lore-grid">${cards}</div>
          </section>`;
      })
      .join('');

    return `<section class="dgn-j-section dgn-j-lore" aria-labelledby="dgn-j-lore-title">
        <header class="dgn-j-section-head">
          <div class="dgn-j-section-copy">
            <h2 class="dgn-j-section-title" id="dgn-j-lore-title">回声残页</h2>
            <p class="dgn-j-section-sub">石碑上的字被潮水记下，又被根须翻给愿意停下来的人。已听清的回声可以随时展开重读。</p>
          </div>
          <span class="dgn-j-count-pill">已收集 <b>${count}</b> / ${total}</span>
        </header>
        <div class="dgn-progress dgn-j-progress dgn-j-section-bar" role="progressbar" aria-label="回声收集进度" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${Math.min(count, total)}"><i style="width:${layout}%"></i></div>
        ${complete ? `<p class="dgn-j-complete"><span aria-hidden="true">✦</span> ${escapeHtml(completeText)}</p>` : ''}
        <div class="dgn-j-lore-groups">${groupsHtml}</div>
      </section>`;
  }

  private buildStarmapHtml(raw?: DungeonJournalStarmapView): string {
    interface NormalizedTrack {
      id: DungeonUpgradeId;
      name: string;
      icon: string;
      level: number;
      maxLevel: number;
      levelEffects: string[];
      costs: number[];
      currentText: string;
      nextCost: number | null;
      nextText: string;
      canBuy: boolean;
      buttonLabel: string;
      status: string;
      accent: string;
    }
    const tracks: NormalizedTrack[] = [];
    const seen = new Set<string>();
    const rawTracks = Array.isArray(raw?.tracks) ? raw.tracks : [];
    const sourceTracks: DungeonJournalUpgradeView[] =
      rawTracks.length > 0
        ? rawTracks
        : DUNGEON_UPGRADES.map((def) => ({
            id: def.id,
            name: def.name,
            icon: def.icon,
            level: 0,
            maxLevel: def.maxLevel,
            levelEffects: [...def.levelEffects],
            costs: [...def.costs],
            currentText: '',
            nextCost: def.costs[0] ?? null,
            nextText: def.levelEffects[0] ?? '',
            canBuy: false,
            buttonLabel: '点亮 · ' + (def.costs[0] ?? 0) + ' 砂',
            status: '星潮砂不足',
            accent: def.accent,
          }));
    for (const entry of sourceTracks) {
      if (!entry || !isDungeonUpgradeId(entry.id) || seen.has(entry.id)) continue;
      seen.add(entry.id);
      const def = dungeonUpgradeDef(entry.id);
      const maxLevel = clampInt(entry.maxLevel, def.maxLevel, 1, 99);
      const level = clampInt(entry.level, 0, 0, maxLevel);
      const levelEffectsRaw = Array.isArray(entry.levelEffects) ? entry.levelEffects : [];
      const levelEffects: string[] = [];
      for (let i = 0; i < maxLevel; i++) {
        const text = levelEffectsRaw[i];
        levelEffects.push(safeText(text, def.levelEffects[i] ?? ''));
      }
      const costsRaw = Array.isArray(entry.costs) ? entry.costs : [];
      const costs: number[] = [];
      for (let i = 0; i < maxLevel; i++) {
        const cost = finiteNumber(costsRaw[i]);
        costs.push(cost === null ? (def.costs[i] ?? 0) : Math.max(0, Math.trunc(cost)));
      }
      const nextCostRaw = entry.nextCost;
      const nextCost =
        level >= maxLevel
          ? null
          : typeof nextCostRaw === 'number' && Number.isFinite(nextCostRaw)
            ? Math.max(0, Math.trunc(nextCostRaw))
            : (costs[level] ?? null);
      const currentText = safeText(
        entry.currentText,
        level <= 0
          ? `尚未点亮 · ${def.description}`
          : `当前 Lv.${level}：${levelEffects[level - 1] ?? def.description}`,
      );
      const nextText = safeText(
        entry.nextText,
        level >= maxLevel ? '已点亮至最高级' : (levelEffects[level] ?? ''),
      ).replace(/^下一级\s*[：:]\s*/, '');
      const canBuy = entry.canBuy === true && level < maxLevel;
      let buttonLabel = safeText(entry.buttonLabel, '');
      if (!buttonLabel) {
        if (level >= maxLevel) buttonLabel = '已点亮';
        else buttonLabel = `点亮 · ${nextCost ?? 0} 砂`;
      }
      const status = safeText(entry.status, level >= maxLevel ? '已点亮 · 满级' : '');
      tracks.push({
        id: entry.id,
        name: safeText(entry.name, def.name),
        icon: safeText(entry.icon, def.icon),
        level,
        maxLevel,
        levelEffects,
        costs,
        currentText,
        nextCost,
        nextText,
        canBuy,
        buttonLabel,
        status,
        accent: safeColor(entry.accent, def.accent),
      });
    }

    const sand = clampInt(raw?.sand, 0, 0, 999_999_999);
    const inRun = raw?.inRun === true;
    const computedLevels = tracks.reduce((sum, t) => sum + t.level, 0);
    const totalLevels = clampInt(raw?.totalLevels, DUNGEON_UPGRADE_TOTAL_LEVELS, 1, 999);
    const levels = clampInt(raw?.levels, computedLevels, 0, 9999);
    const allMaxed = tracks.length > 0 ? tracks.every((t) => t.level >= t.maxLevel) : levels >= totalLevels;
    const allDone = allMaxed || levels >= totalLevels;
    const completeText = safeText(raw?.completeText, '星图已尽数点亮 · 愿每一次入廊都有新的光。');
    const hint = safeText(raw?.hint, '');
    const runNotice = escapeHtml(hint || '远征进行中 · 星图会在你收灯归航后生效');

    const tracksHtml = tracks
      .map((track) => {
        const maxed = track.level >= track.maxLevel;
        const nodesHtml = Array.from({ length: track.maxLevel }, (_, i) => {
          const stateClass = i < track.level ? 'is-lit' : i === track.level ? 'is-next' : 'is-future';
          const stateLabel = i < track.level ? '已点亮' : i === track.level ? '下一级' : '尚未点亮';
          return `<li class="dgn-j-node ${stateClass}">
              <span class="dgn-j-node-dot" aria-hidden="true">${i < track.level ? '✦' : i + 1}</span>
              <span class="dgn-j-node-body"><span class="dgn-j-node-name">Lv.${i + 1}<span class="dgn-j-sr">（${stateLabel}）</span></span><span class="dgn-j-node-text">${escapeHtml(track.levelEffects[i] ?? '')}</span></span>
            </li>`;
        }).join('');
        const showPrice = !maxed && track.nextCost !== null;
        const stateTag = maxed ? '已满级' : track.canBuy ? '可点亮' : '未满足';
        const stateClass = maxed ? 'is-max' : track.canBuy ? 'is-ready' : 'is-locked';
        return `<article class="dgn-j-track${maxed ? ' is-maxed' : ''}${track.canBuy ? ' can-buy' : ''}" data-upgrade-id="${track.id}" style="--dgn-track-accent:${track.accent};" aria-labelledby="dgn-j-track-name-${track.id}">
            <header class="dgn-j-track-head">
              <span class="dgn-j-track-icon" aria-hidden="true">${escapeHtml(track.icon)}</span>
              <div class="dgn-j-track-title-wrap">
                <h3 class="dgn-j-track-name" id="dgn-j-track-name-${track.id}">${escapeHtml(track.name)}</h3>
                <span class="dgn-j-track-level">Lv.<b>${track.level}</b> / ${track.maxLevel}</span>
              </div>
              <span class="dgn-j-track-state ${stateClass}">${stateTag}</span>
            </header>
            <p class="dgn-j-track-current">${escapeHtml(track.currentText)}</p>
            <ol class="dgn-j-track-nodes" aria-label="${escapeHtml(track.name)}各级效果">${nodesHtml}</ol>
            ${!maxed && track.nextText ? `<p class="dgn-j-track-next"><span class="dgn-j-effect-label">下一级</span>${escapeHtml(track.nextText)}</p>` : ''}
            <div class="dgn-j-track-foot">
              <div class="dgn-j-track-status">
                ${track.status ? `<span class="dgn-j-track-status-text">${escapeHtml(track.status)}</span>` : ''}
                ${showPrice ? `<span class="dgn-j-track-cost"><span aria-hidden="true">✦</span> ${track.nextCost} 星潮砂</span>` : ''}
              </div>
              <button type="button" class="dgn-j-buy-btn" data-dgn-action="buy-upgrade" data-id="${track.id}" data-focus-key="buy-${track.id}"${track.canBuy ? '' : ' disabled'} aria-label="${escapeHtml(`${track.name}：${track.buttonLabel}${track.status ? `，${track.status}` : ''}`)}">${escapeHtml(track.buttonLabel)}</button>
            </div>
          </article>`;
      })
      .join('');

    return `<section class="dgn-j-section dgn-j-starmap" aria-labelledby="dgn-j-starmap-title">
        <header class="dgn-j-section-head">
          <div class="dgn-j-section-copy">
            <h2 class="dgn-j-section-title" id="dgn-j-starmap-title">星图</h2>
            <p class="dgn-j-section-sub">用返航带回的星潮砂，点亮下一趟远征的起点。每一条轨道都永久生效。</p>
          </div>
          <span class="dgn-j-count-pill">已点亮 <b>${levels}</b> / ${totalLevels}</span>
        </header>
        <div class="dgn-j-star-summary">
          <span class="dgn-j-star-balance"><span aria-hidden="true">✦</span> 星潮砂余额 <b>${sand}</b></span>
          ${inRun ? `<p class="dgn-j-star-note is-run"><span class="dgn-pulse-dot" aria-hidden="true"></span>${runNotice}</p>` : ''}
          ${allDone ? `<p class="dgn-j-complete"><span aria-hidden="true">✦</span> ${escapeHtml(completeText)}</p>` : !inRun && hint ? `<p class="dgn-j-star-note">${escapeHtml(hint)}</p>` : ''}
        </div>
        <div class="dgn-j-tracks">${tracksHtml}</div>
      </section>`;
  }
}
