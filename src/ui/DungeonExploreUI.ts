/**
 * v1.5 · 沉眠回廊探索 UI 表现层（`.dgn-root`）。
 *
 * 边界：
 * - 纯表现层：不 import three、不读写存档、不注册 window/document 级键盘或点击监听。
 * - 所有玩法数据由 `DungeonActions` 组装成 `DungeonExploreView`，通过 `getView()` 提供；
 *   按钮/方向垫/地图/符印的意图只经 `DungeonExploreActions` 回调交还协调器。
 * - 只保留本地 UI 状态：地图折叠、收起的阶梯卡、发现事件卡、返航确认、试炼序列播放阶段。
 * - 每次 `refresh()` 重新读取 `getView()` 并重建主内容，但独立的事件卡/返航确认弹层节点留在
 *   主内容之外，不会被重建清掉。
 *
 * 键位（由 `DungeonActions.handleInput` 统一路由，本文件不监听全局键盘）：
 * - 1/2/3 符印：仅当 `explore.trialPhase === 'input'` 时调用 `actions.onSubmitRune(rune)`；
 * - R 重看回声：可调用 `explore.replayTrial()`（或 `actions.onReplayTrial`）；
 * - Esc：事件卡 → `closeEvent()`；确认卡 → `closeExtractConfirm()`；探索常规 → `openExtractConfirm()`。
 */
import {
  DUNGEON_BASE_LANTERN,
  DUNGEON_BASE_LANTERN_LABEL,
  DUNGEON_CELL_COUNT,
  DUNGEON_DIRECTIONS,
  DUNGEON_GRID_SIZE,
  DUNGEON_KEYS_HELP,
  DUNGEON_RANKS,
  DUNGEON_RULES,
  DUNGEON_RUNES,
  DUNGEON_START_TILE,
  DUNGEON_SUBTITLE,
  DUNGEON_TILE_META,
  DUNGEON_TITLE,
  DUNGEON_TOTAL_PROGRESS,
  DUNGEON_TRIAL_FAIL_LINES,
  DIRECTION_BITS,
  dungeonBoonDef,
  dungeonFloorDef,
  dungeonLoreDef,
  dungeonRelicDef,
  dungeonRuneDef,
  getDungeonNeighbor,
  isDungeonBoonId,
  isDungeonDirection,
  isDungeonLoreId,
  isDungeonRelicId,
  isDungeonRuneId,
  isDungeonTileType,
  tileCoords,
  type DungeonBoonId,
  type DungeonDirection,
  type DungeonDiscoveryEvent,
  type DungeonFloorIndex,
  type DungeonLoreId,
  type DungeonRelicId,
  type DungeonRuneId,
  type DungeonTileType,
} from '../config/v15Config';

// ------------------------------------------------------------- view models ---

export type DungeonExploreMode = 'entry' | 'exploring' | 'summary';

export type DungeonTrialPhase = 'idle' | 'playing' | 'input';

/** 四向通道（北/东/南/西），由 `dungeonLinksFromBits(links[tileId])` 可从配置位掩码转换。 */
export interface DungeonTileLinks {
  north: boolean;
  east: boolean;
  south: boolean;
  west: boolean;
}

/** 入口层「当前远征」摘要。 */
export interface EntryActiveRunView {
  floorIndex: DungeonFloorIndex;
  floorName: string;
  lantern: number;
  lanternMax: number;
  /** 本趟已拾起、尚未入账的星潮砂。 */
  sand: number;
}

/** 入场准备层（`data-view="entry"`）。 */
export interface EntryView {
  lanternMax: number;
  sand: number;
  relicCount: number;
  relicTotal: number;
  loreCount: number;
  loreTotal: number;
  /** 已点亮星图等级合计。 */
  starLevels: number;
  starTotal: number;
  /** 三条规则文案（缺省用 DUNGEON_RULES）。 */
  rules: string[];
  hasActiveRun: boolean;
  activeRun?: EntryActiveRunView;
  introSeen: boolean;
  rankTitle?: string;
  title?: string;
  subtitle?: string;
  keys?: { keys: string; label: string }[];
}

/** 已获祝福条上的一个胶囊。 */
export interface BoonChipView {
  id: DungeonBoonId;
  name?: string;
  icon?: string;
  effectSummary?: string;
}

/** 地图单格 / 方向垫共用的移动信息。 */
export interface ExploreMoveView {
  enabled: boolean;
  /** 不可用时的原因（如「灯焰已尽，只能走回已探明的石室」）。 */
  reason?: string;
  /** 目标格 id（缺省按当前格 + 方向推导）。 */
  targetTileId?: number;
  /** 踏入该格消耗的灯焰（已访问格为 0，未访问格为 1）。 */
  cost?: number;
}

export interface ExploreTileView {
  id: number;
  type: DungeonTileType;
  visited: boolean;
  discovered: boolean;
  resolved?: boolean;
  /** 标图（根须罗盘/寻珍直觉/潮路罗盘）目标类型；只在未访问格展示。 */
  pingType?: DungeonTileType | null;
  pingSource?: string | null;
  isCurrent?: boolean;
  links: DungeonTileLinks;
  /** 可选：若只提供位掩码，可放到这里（`links` 仍必填）。 */
  linkBits?: number;
  row?: number;
  col?: number;
  moveDir?: DungeonDirection | null;
  moveEnabled?: boolean;
  moveReason?: string;
  moveCost?: number;
}

export interface CurrentRoomView {
  type: DungeonTileType;
  name: string;
  icon: string;
  glyph: string;
  /** 石室风味描述。 */
  line: string;
  /** 状态行，如「已造访 · 回声已收下」。 */
  statusLine: string;
  /** 可选奖励摘要，如「星潮砂 +5 · 已打开」。 */
  rewardLine?: string;
}

export interface AltarOptionView {
  id: DungeonBoonId;
  name: string;
  icon: string;
  tag: string;
  copy: string;
  effectSummary: string;
}

export interface AltarView {
  options: AltarOptionView[];
  /** 键位/操作提示，如「1 / 2 / 3 选择 · Esc 暂不选择」。 */
  hint: string;
  title?: string;
  subtitle?: string;
}

export interface TrialView {
  tileId: number;
  isFinal: boolean;
  /** 卡片标题；缺省「守门回声 · 记住符文的次序」/「星井之心 · 最后一串回声」。 */
  title?: string;
  /** 进度行前缀；缺省「已记住」。 */
  label?: string;
  sequence: DungeonRuneId[];
  progress: number;
  length?: number;
  failures: number;
  /** 上次失败反馈（lead 传入；UI 也会在失败时回退到 DUNGEON_TRIAL_FAIL_LINES）。 */
  feedback?: string;
}

export interface StairsView {
  type: 'stairs' | 'heart';
  floorIndex: DungeonFloorIndex;
  nextFloorName: string;
  /** 步入下一层恢复的灯焰值。 */
  restore: number;
  /** stairs：是否可步入下一层；heart：是否可进入/重听星井之心试炼。 */
  canDescend: boolean;
  body: string;
  /** 可选：覆盖默认标题。 */
  title?: string;
  /** 可选：不可用原因。 */
  reason?: string;
}

export interface SummaryRewardItemView {
  id: string;
  name?: string;
  icon?: string;
}

export interface SummaryView {
  /** 缺省：通关「星井之心 · 潮声记住了你」/ 返航「带着回声归航」。 */
  title?: string;
  /** 缺省「TIDAL ECHOES · 远征结算」。 */
  kicker?: string;
  /** 通关副句，缺省「第一层到星井，灯一直亮着。」 */
  subtitle?: string;
  reason: 'extracted' | 'cleared';
  cleared: boolean;
  floorIndex: DungeonFloorIndex;
  floorName: string;
  chambersVisited: number;
  baseSand: number;
  multiplier: number;
  finalSand: number;
  /** 结算后的星潮砂余额。 */
  sandTotal: number;
  newRelics: SummaryRewardItemView[];
  newLore: SummaryRewardItemView[];
  explorationCount: number;
  /** 探索度上限（27）。 */
  totalProgress: number;
  rank: string;
  rankNextText: string;
  newBestFloor: boolean;
  runId?: number;
  day?: number;
  sandBefore?: number;
  explorationBefore?: number;
  multiplierText?: string;
  bonusText?: string;
  rankBefore?: string;
  bestFloorBefore?: number;
}

export interface ExploringView {
  floorIndex: DungeonFloorIndex;
  floorName: string;
  floorSubtitle: string;
  lantern: number;
  lanternMax: number;
  runSand: number;
  boons: BoonChipView[];
  visitedCount: number;
  totalCells: number;
  tiles: ExploreTileView[];
  current: CurrentRoomView;
  altar: AltarView | null;
  trial: TrialView | null;
  stairs: StairsView | null;
  /** 四向移动信息（地图相邻格与方向垫共用；禁用原因写进 `reason`）。 */
  moves: Record<DungeonDirection, ExploreMoveView>;
  /** 风语行（role=status）文本；缺省用 `current.statusLine`。 */
  windLine?: string;
  /** 本趟已找到的遗珍/回声数量（返航确认用；缺省 0）。 */
  relicsFound?: number;
  loreFound?: number;
  /** 返航倍率（返航确认用；缺省 1）。 */
  multiplier?: number;
  multiplierText?: string;
  multiplierNote?: string;
}

export interface DungeonExploreView {
  mode: DungeonExploreMode;
  entry?: EntryView;
  exploring?: ExploringView;
  summary?: SummaryView | null;
}

/**
 * 探索层回调契约。必填项由 lead 的 `DungeonActions` 实现；可选项缺省时 UI 走本地兜底：
 * - `onAskExtract` 缺省：探索中本地 `openExtractConfirm()`；入口层回退 `onConfirmExtract()`。
 * - `onStayHere` 缺省：本地收起当前格的阶梯卡（离开该格或刷新后按视图重新出现）。
 * - `onReplayTrial` 缺省：仅本地重播并清空临时失败反馈。
 * - `onEnterHeartTrial` 缺省：星井之心卡不显示「静心听它」按钮（进入该格自动开始试炼）。
 * - `onEventClosed` 在事件卡关闭后触发（含按钮/F/Esc 经 `closeEvent()` 的路径）。
 */
export interface DungeonExploreActions {
  onEntryPrimary(): void;
  onEntryClose(): void;
  onOpenJournal(): void;
  onSummaryJournal(): void;
  onSummaryClose(): void;
  onMove(dir: DungeonDirection): void;
  onChooseBoon(boonId: DungeonBoonId): void;
  onSkipAltar(): void;
  onSubmitRune(rune: DungeonRuneId): void;
  onSkipTrial(): void;
  onDescend(): void;
  onConfirmExtract(): void;
  onAskExtract?: () => void;
  onStayHere?: () => void;
  onReplayTrial?: () => void;
  onEnterHeartTrial?: () => void;
  onEventClosed?: () => void;
}

export interface DungeonExploreOptions {
  getView: () => DungeonExploreView;
  actions: DungeonExploreActions;
}

/** 方向展示元数据（供 UI 与测试共用，不参与玩法数值）。 */
export interface DungeonDirectionMeta {
  label: string;
  /** 如「向北」。 */
  fullLabel: string;
  arrow: string;
  /** 方向垫键位。 */
  key: string;
}

export const DUNGEON_DIRECTION_META: Record<DungeonDirection, DungeonDirectionMeta> = {
  north: { label: '北', fullLabel: '向北', arrow: '↑', key: 'W' },
  east: { label: '东', fullLabel: '向东', arrow: '→', key: 'D' },
  south: { label: '南', fullLabel: '向南', arrow: '↓', key: 'S' },
  west: { label: '西', fullLabel: '向西', arrow: '←', key: 'A' },
};

/** 把 `links[tileId]` 位掩码（北 1、东 2、南 4、西 8）转成 `DungeonTileLinks`。 */
export function dungeonLinksFromBits(bits: number): DungeonTileLinks {
  const safe = typeof bits === 'number' && Number.isFinite(bits) ? Math.trunc(bits) : 0;
  return {
    north: (safe & DIRECTION_BITS.north) !== 0,
    east: (safe & DIRECTION_BITS.east) !== 0,
    south: (safe & DIRECTION_BITS.south) !== 0,
    west: (safe & DIRECTION_BITS.west) !== 0,
  };
}

// ---------------------------------------------------------------- helpers ---

const DIR_SHORT: Record<DungeonDirection, string> = { north: 'n', east: 'e', south: 's', west: 'w' };

const TRIAL_STEP_MS = 420;
const TRIAL_GAP_MS = 160;

type ExploreEventKind = DungeonDiscoveryEvent['kind'];

const EVENT_KIND_META: Record<ExploreEventKind, { label: string; icon: string }> = {
  treasure: { label: '潮纹宝箱', icon: '🎁' },
  moss: { label: '微光萤苔', icon: '🍄' },
  lore: { label: '回声石碑', icon: '📜' },
  relic: { label: '遗珍展台', icon: '💎' },
  empty: { label: '回声空室', icon: '◌' },
  altar: { label: '回声祭坛', icon: '🔮' },
  guardian: { label: '守门回声', icon: '🌀' },
  heart: { label: '星井之心', icon: '🌟' },
  stairs: { label: '潮汐阶梯', icon: '🪜' },
  start: { label: '潮声入口', icon: '🕯️' },
};

const EVENT_KINDS: readonly ExploreEventKind[] = [
  'treasure',
  'moss',
  'lore',
  'relic',
  'empty',
  'altar',
  'guardian',
  'heart',
  'stairs',
  'start',
];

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

function isExploreMode(value: unknown): value is DungeonExploreMode {
  return value === 'entry' || value === 'exploring' || value === 'summary';
}

function isExploreEventKind(value: unknown): value is ExploreEventKind {
  return typeof value === 'string' && (EVENT_KINDS as readonly string[]).includes(value);
}

function formatPlain(value: unknown, fallback = 0): string {
  const raw = finiteNumber(value);
  const n = raw === null ? fallback : Math.trunc(raw);
  return String(n);
}

function formatMultiplier(value: unknown, fallback = 1): string {
  const raw = finiteNumber(value);
  const m = raw === null ? fallback : raw;
  return `×${(Math.round(m * 100) / 100).toFixed(2)}`;
}

function directionLabel(dir: DungeonDirection): string {
  return DUNGEON_DIRECTION_META[dir].label;
}

function openDirLabels(links: DungeonTileLinks): string {
  const names: string[] = [];
  for (const dir of DUNGEON_DIRECTIONS) {
    if (links[dir]) names.push(directionLabel(dir));
  }
  return names.length > 0 ? names.join('、') : '无';
}

function normalizeLinks(tile: ExploreTileView | null | undefined): DungeonTileLinks {
  if (!tile || typeof tile !== 'object') {
    return { north: false, east: false, south: false, west: false };
  }
  const links = tile.links;
  if (links && typeof links === 'object') {
    return {
      north: links.north === true,
      east: links.east === true,
      south: links.south === true,
      west: links.west === true,
    };
  }
  return dungeonLinksFromBits(typeof tile.linkBits === 'number' ? tile.linkBits : 0);
}

interface MoveInfo {
  enabled: boolean;
  reason: string;
  targetTileId: number | null;
  cost: number;
}

interface RewardItem {
  id: string;
  name: string;
  icon: string;
}

function normalizeRewardItems(list: unknown, kind: 'relic' | 'lore'): RewardItem[] {
  const out: RewardItem[] = [];
  if (!Array.isArray(list)) return out;
  const seen = new Set<string>();
  for (const raw of list) {
    let id = '';
    let name = '';
    let icon = '';
    if (typeof raw === 'string') {
      id = raw;
    } else if (raw && typeof raw === 'object') {
      const rec = raw as { id?: unknown; name?: unknown; icon?: unknown };
      id = typeof rec.id === 'string' ? rec.id : '';
      name = typeof rec.name === 'string' ? rec.name : '';
      icon = typeof rec.icon === 'string' ? rec.icon : '';
    }
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (kind === 'relic' && isDungeonRelicId(id)) {
      const def = dungeonRelicDef(id);
      name = name.trim() || def.name;
      icon = icon.trim() || def.icon;
    } else if (kind === 'lore' && isDungeonLoreId(id)) {
      const def = dungeonLoreDef(id);
      name = name.trim() || def.title;
      icon = icon.trim() || def.icon;
    }
    out.push({ id, name: name.trim() || id, icon: icon.trim() || (kind === 'relic' ? '💎' : '📜') });
  }
  return out;
}

// ------------------------------------------------------------------- type helpers ---

interface ExploreMapContext {
  tileById: Map<number, ExploreTileView>;
  currentId: number;
  moves: Record<DungeonDirection, MoveInfo>;
  lantern: number;
  visitedCount: number;
  totalCells: number;
  scoutedCount: number;
}

interface FocusSnapshot {
  inMain: boolean;
  focusKey: string | null;
  action: string | null;
  id: string | null;
  dir: string | null;
  rune: string | null;
  wasPanel: boolean;
}

interface EventPayload {
  kind: ExploreEventKind;
  tileId: number;
  type: DungeonTileType;
  title: string;
  line: string;
  sandGained: number;
  lanternGained: number;
  relicId: DungeonRelicId | null;
  loreId: DungeonLoreId | null;
  fresh: boolean;
}

// --------------------------------------------------------------------- class ---

export class DungeonExploreUI {
  readonly root: HTMLElement;

  private readonly options: DungeonExploreOptions;
  private readonly mainEl: HTMLElement;
  private readonly eventLayerEl: HTMLElement;
  private readonly eventCardEl: HTMLElement;
  private readonly confirmLayerEl: HTMLElement;
  private readonly confirmCardEl: HTMLElement;

  private openState = false;
  private view: DungeonExploreView | null = null;
  private lastRenderedMode: DungeonExploreMode = 'entry';

  private mapCollapsed = false;
  private dismissedStairsTile: number | null = null;

  private eventPayload: EventPayload | null = null;
  private eventOpen = false;
  private confirmOpen = false;
  private focusBeforeEvent: HTMLElement | null = null;
  private focusBeforeConfirm: HTMLElement | null = null;

  // Trial playback state (local only).
  private trialKey: string | null = null;
  private trialSeq: DungeonRuneId[] = [];
  private trialProgress = 0;
  private trialFailures = 0;
  private trialFeedback = '';
  private trialPhaseValue: DungeonTrialPhase = 'idle';
  private trialPlaybackIndex = -1;
  private trialTimers: number[] = [];
  private trialDismissedFeedbackFor: number | null = null;

  constructor(options: DungeonExploreOptions) {
    this.options = options;

    this.root = document.createElement('div');
    this.root.className = 'dgn-root';
    this.root.dataset.view = 'entry';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'dgn-title');
    this.root.setAttribute('aria-label', DUNGEON_TITLE);
    this.root.setAttribute('aria-hidden', 'true');
    this.root.tabIndex = -1;
    this.root.innerHTML = [
      '<div class="dgn-main"></div>',
      '<div class="dgn-event-layer" aria-hidden="true">',
      '  <div class="dgn-modal-scrim" aria-hidden="true"></div>',
      '  <section class="dgn-event-card" role="alertdialog" aria-modal="true" aria-labelledby="dgn-event-title" aria-describedby="dgn-event-line" tabindex="-1"></section>',
      '</div>',
      '<div class="dgn-confirm-layer" aria-hidden="true">',
      '  <div class="dgn-modal-scrim" aria-hidden="true"></div>',
      '  <section class="dgn-confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="dgn-confirm-title" aria-describedby="dgn-confirm-note" tabindex="-1">',
      '    <p class="dgn-kicker">TIDAL ECHOES · 收灯归航</p>',
      '    <h2 class="dgn-confirm-title" id="dgn-confirm-title">收灯归航？</h2>',
      '    <ul class="dgn-confirm-list">',
      '      <li><span>本趟带回</span><b data-confirm="haul"></b></li>',
      '      <li><span>返航倍率</span><b data-confirm="mult"></b></li>',
      '      <li><span>预计入账</span><b data-confirm="final"></b></li>',
      '    </ul>',
      '    <p class="dgn-confirm-note" id="dgn-confirm-note">收灯后，本趟已获得的全部收益都会保留；未探索的石室会随潮水退去。</p>',
      '    <div class="dgn-confirm-actions">',
      '      <button type="button" class="dgn-btn dgn-btn-ghost" data-dgn-action="close-extract-confirm" data-focus-key="confirm-cancel">继续探索</button>',
      '      <button type="button" class="dgn-btn dgn-btn-gold" data-dgn-action="confirm-extract" data-focus-key="confirm-ok">收灯归航</button>',
      '    </div>',
      '  </section>',
      '</div>',
    ].join('\n');

    this.mainEl = this.root.querySelector('.dgn-main') as HTMLElement;
    this.eventLayerEl = this.root.querySelector('.dgn-event-layer') as HTMLElement;
    this.eventCardEl = this.root.querySelector('.dgn-event-card') as HTMLElement;
    this.confirmLayerEl = this.root.querySelector('.dgn-confirm-layer') as HTMLElement;
    this.confirmCardEl = this.root.querySelector('.dgn-confirm-card') as HTMLElement;

    this.root.addEventListener('click', this.onRootClick);

    const mount = document.getElementById('ui-root') ?? document.body;
    mount.appendChild(this.root);
  }

  // ------------------------------------------------------------- public API ---

  get isOpen(): boolean {
    return this.openState;
  }

  get mode(): DungeonExploreMode {
    return this.lastRenderedMode;
  }

  /** 当前试炼播放阶段：`playing` 时 `DungeonActions` 应忽略 1/2/3；`input` 才提交符印。 */
  get trialPhase(): DungeonTrialPhase {
    return this.trialPhaseValue;
  }

  get isTrialInputReady(): boolean {
    return this.trialPhaseValue === 'input';
  }

  get isEventOpen(): boolean {
    return this.eventOpen;
  }

  get isExtractConfirmOpen(): boolean {
    return this.confirmOpen;
  }

  /** 事件卡或返航确认任一打开时为 true。 */
  hasModalOpen(): boolean {
    return this.eventOpen || this.confirmOpen;
  }

  /** 打开探索层；可显式传入一帧视图（缺省读取 `getView()`）。 */
  open(view?: DungeonExploreView): void {
    const next = view && typeof view === 'object' ? view : this.readView();
    if (!next) return;
    this.openState = true;
    this.root.classList.add('open');
    this.root.setAttribute('aria-hidden', 'false');
    this.renderView(next, 'open');
  }

  /**
   * 强制切换展示模式并打开（数据仍取自 `getView()`）。
   * 常规刷新直接用 `refresh()` 即可；此方法供 `DungeonActions` 在模式切换后立即同步 `data-view`。
   */
  setMode(mode: DungeonExploreMode): void {
    if (!isExploreMode(mode)) return;
    const base = this.readView();
    if (!base) return;
    const sameMode = this.openState && this.lastRenderedMode === mode;
    this.openState = true;
    this.root.classList.add('open');
    this.root.setAttribute('aria-hidden', 'false');
    this.renderView({ ...base, mode }, sameMode ? 'refresh' : 'open');
  }

  /** 重读 `getView()` 并重建主内容（保留事件卡/确认弹层、本地地图折叠与试炼播放状态）。 */
  refresh(): void {
    if (!this.openState) return;
    const next = this.readView();
    if (!next) return;
    this.renderView(next, 'refresh');
  }

  /** 仅做视觉关闭并停止本地计时器；不调用任何 actions，避免与协调器递归。 */
  close(): void {
    if (!this.openState && !this.root.classList.contains('open')) return;
    this.openState = false;
    if (this.eventOpen) this.hideEvent(false);
    if (this.confirmOpen) this.hideExtractConfirm(true);
    this.stopTrial();
    this.dismissedStairsTile = null;
    this.mapCollapsed = false;
    this.root.classList.remove('open');
    this.root.setAttribute('aria-hidden', 'true');
  }

  /** 显示发现事件卡（纸本奖励卡）；不改变玩法状态。 */
  showDiscovery(event: DungeonDiscoveryEvent): void {
    if (!event || typeof event !== 'object') return;
    if (!this.eventOpen) {
      const active = document.activeElement;
      this.focusBeforeEvent = active instanceof HTMLElement && this.root.contains(active) ? active : null;
    }
    const payload = this.normalizeEvent(event);
    this.eventPayload = payload;
    this.eventOpen = true;
    this.eventCardEl.innerHTML = this.buildEventCardHtml(payload);
    this.eventLayerEl.classList.add('open');
    this.eventLayerEl.setAttribute('aria-hidden', 'false');
    const btn = this.eventCardEl.querySelector<HTMLButtonElement>('.dgn-event-close');
    this.focusEl(btn ?? this.eventCardEl);
  }

  /** 关闭事件卡并恢复焦点；随后通知 `actions.onEventClosed?.()`。 */
  closeEvent(): void {
    if (!this.eventOpen) return;
    this.hideEvent(true);
    this.invoke(() => this.options.actions.onEventClosed?.(), 'onEventClosed');
  }

  getEvent(): DungeonDiscoveryEvent | null {
    if (!this.eventOpen || !this.eventPayload) return null;
    const p = this.eventPayload;
    const out: DungeonDiscoveryEvent = {
      kind: p.kind,
      tileId: p.tileId,
      type: p.type,
      title: p.title,
      line: p.line,
      sandGained: p.sandGained,
      lanternGained: p.lanternGained,
      fresh: p.fresh,
    };
    if (p.relicId) out.relicId = p.relicId;
    if (p.loreId) out.loreId = p.loreId;
    return out;
  }

  /** 打开返航确认弹层（Esc/收灯归航触发）。 */
  openExtractConfirm(): void {
    if (!this.openState) return;
    if (this.confirmOpen) return;
    const active = document.activeElement;
    this.focusBeforeConfirm = active instanceof HTMLElement && this.root.contains(active) ? active : null;
    this.confirmOpen = true;
    this.syncConfirmDom();
    this.confirmLayerEl.classList.add('open');
    this.confirmLayerEl.setAttribute('aria-hidden', 'false');
    const cancelBtn = this.confirmLayerEl.querySelector<HTMLButtonElement>('[data-dgn-action="close-extract-confirm"]');
    this.focusEl(cancelBtn ?? this.confirmCardEl);
  }

  /** 关闭返航确认弹层并恢复焦点（不触发结算）。 */
  closeExtractConfirm(): void {
    this.hideExtractConfirm(false);
  }

  /** 重播试炼序列并清空临时失败反馈（不消耗资源、不改玩法状态）。 */
  replayTrial(): void {
    if (this.trialPhaseValue === 'idle' || this.trialSeq.length < 2) return;
    this.trialDismissedFeedbackFor = this.trialFailures;
    this.invoke(() => this.options.actions.onReplayTrial?.(), 'onReplayTrial');
    this.beginTrialPlayback();
  }

  /** 清理计时器、监听与根节点。 */
  dispose(): void {
    this.stopTrial();
    this.eventOpen = false;
    this.confirmOpen = false;
    this.openState = false;
    this.eventPayload = null;
    this.root.removeEventListener('click', this.onRootClick);
    this.root.remove();
  }

  // ----------------------------------------------------------- event routing ---

  private readonly onRootClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const el = target.closest<HTMLElement>('[data-dgn-action]');
    if (!el || !this.root.contains(el)) return;
    if (el instanceof HTMLButtonElement && el.disabled) return;
    const action = el.dataset.dgnAction ?? '';

    switch (action) {
      case 'entry-primary':
        this.invoke(() => this.options.actions.onEntryPrimary(), 'onEntryPrimary');
        break;
      case 'close-entry':
        this.invoke(() => this.options.actions.onEntryClose(), 'onEntryClose');
        break;
      case 'open-journal':
        this.invoke(() => this.options.actions.onOpenJournal(), 'onOpenJournal');
        break;
      case 'summary-journal':
        this.invoke(() => this.options.actions.onSummaryJournal(), 'onSummaryJournal');
        break;
      case 'summary-close':
        this.invoke(() => this.options.actions.onSummaryClose(), 'onSummaryClose');
        break;
      case 'move': {
        const dir = el.dataset.dir;
        if (isDungeonDirection(dir)) {
          this.invoke(() => this.options.actions.onMove(dir), 'onMove');
        }
        break;
      }
      case 'toggle-map':
        this.toggleMap();
        break;
      case 'choose-boon': {
        const id = el.dataset.id;
        if (isDungeonBoonId(id)) {
          this.invoke(() => this.options.actions.onChooseBoon(id), 'onChooseBoon');
        }
        break;
      }
      case 'skip-altar':
        this.invoke(() => this.options.actions.onSkipAltar(), 'onSkipAltar');
        break;
      case 'submit-rune': {
        if (this.trialPhaseValue !== 'input') break;
        const rune = el.dataset.rune;
        if (isDungeonRuneId(rune)) {
          this.invoke(() => this.options.actions.onSubmitRune(rune), 'onSubmitRune');
        }
        break;
      }
      case 'replay-trial':
        this.replayTrial();
        break;
      case 'skip-trial':
        this.invoke(() => this.options.actions.onSkipTrial(), 'onSkipTrial');
        break;
      case 'descend':
        this.invoke(() => this.options.actions.onDescend(), 'onDescend');
        break;
      case 'stay-here':
        this.handleStayHere();
        break;
      case 'enter-heart-trial':
        this.invoke(() => this.options.actions.onEnterHeartTrial?.(), 'onEnterHeartTrial');
        break;
      case 'ask-extract':
        this.handleAskExtract();
        break;
      case 'close-extract-confirm':
        this.closeExtractConfirm();
        break;
      case 'confirm-extract':
        this.hideExtractConfirm(false);
        this.invoke(() => this.options.actions.onConfirmExtract(), 'onConfirmExtract');
        break;
      case 'close-event':
        this.closeEvent();
        break;
      default:
        break;
    }
  };

  private handleAskExtract(): void {
    if (typeof this.options.actions.onAskExtract === 'function') {
      this.invoke(() => this.options.actions.onAskExtract?.(), 'onAskExtract');
      return;
    }
    if (this.lastRenderedMode === 'exploring') {
      this.openExtractConfirm();
      return;
    }
    this.invoke(() => this.options.actions.onConfirmExtract(), 'onConfirmExtract');
  }

  private handleStayHere(): void {
    const ex = this.view?.mode === 'exploring' ? this.view.exploring : undefined;
    if (!ex) return;
    const currentTile = Array.isArray(ex.tiles) ? ex.tiles.find((t) => t && t.isCurrent === true) : undefined;
    const tileId = currentTile && Number.isFinite(currentTile.id) ? Math.trunc(currentTile.id) : null;
    this.dismissedStairsTile = tileId ?? DUNGEON_START_TILE;
    this.invoke(() => this.options.actions.onStayHere?.(), 'onStayHere');
    this.refresh();
    this.restoreFocusAfterStairsDismiss();
  }

  private restoreFocusAfterStairsDismiss(): void {
    if (!this.openState) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.root.contains(active)) return;
    this.focusModePanel(this.lastRenderedMode);
  }

  private toggleMap(): void {
    this.mapCollapsed = !this.mapCollapsed;
    const panel = this.mainEl.querySelector<HTMLElement>('.dgn-map-panel');
    const btn = this.mainEl.querySelector<HTMLButtonElement>('[data-dgn-action="toggle-map"]');
    if (panel) panel.classList.toggle('is-collapsed', this.mapCollapsed);
    if (btn) {
      btn.setAttribute('aria-expanded', this.mapCollapsed ? 'false' : 'true');
      btn.setAttribute('aria-label', this.mapCollapsed ? '展开回廊地图' : '收起回廊地图');
      const textEl = btn.querySelector<HTMLElement>('.dgn-map-toggle-text');
      if (textEl) textEl.textContent = this.mapCollapsed ? '展开地图' : '收起地图';
    }
  }

  private invoke(run: (() => void) | undefined, label: string): void {
    if (typeof run !== 'function') return;
    try {
      run();
    } catch (error) {
      console.warn(`[DungeonExploreUI] ${label} failed`, error);
    }
  }

  // ------------------------------------------------------------ view plumbing ---

  private readView(): DungeonExploreView | null {
    try {
      const view = this.options.getView();
      return view && typeof view === 'object' ? view : null;
    } catch (error) {
      console.warn('[DungeonExploreUI] getView failed', error);
      return null;
    }
  }

  private renderView(view: DungeonExploreView, policy: 'open' | 'refresh'): void {
    const mode: DungeonExploreMode = isExploreMode(view.mode) ? view.mode : 'entry';
    const prevMode = this.lastRenderedMode;
    const snapshot = policy === 'refresh' ? this.captureFocus() : null;

    this.view = view;
    this.lastRenderedMode = mode;
    this.root.dataset.view = mode;

    if (mode === 'exploring') this.mainEl.innerHTML = this.buildExploringHtml(view.exploring);
    else if (mode === 'summary') this.mainEl.innerHTML = this.buildSummaryHtml(view.summary ?? null);
    else this.mainEl.innerHTML = this.buildEntryHtml(view.entry);

    let closedModal = false;
    if (mode !== 'exploring') {
      if (this.eventOpen) {
        this.hideEvent(false);
        closedModal = true;
      }
      if (this.confirmOpen) {
        this.hideExtractConfirm(true);
        closedModal = true;
      }
    }

    if (mode === 'exploring') this.syncTrialFromView(view.exploring);
    else this.stopTrial();

    if (policy === 'open') {
      if (mode === 'exploring') {
        if (prevMode !== 'exploring' || !this.isFocusInsideRoot()) this.focusEl(this.root);
      } else {
        this.focusModePanel(mode);
      }
    } else if (closedModal) {
      this.focusModePanel(mode);
    } else if (snapshot) {
      this.restoreFocus(snapshot, mode);
    }
  }

  private isFocusInsideRoot(): boolean {
    const active = document.activeElement;
    return active instanceof HTMLElement && this.root.contains(active);
  }

  private captureFocus(): FocusSnapshot | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !this.root.contains(active)) return null;
    const isPanel =
      active === this.root ||
      active.classList.contains('dgn-entry-card') ||
      active.classList.contains('dgn-summary-card');
    if (!this.mainEl.contains(active) && !isPanel) return null;
    return {
      inMain: this.mainEl.contains(active),
      focusKey: active.dataset.focusKey ?? null,
      action: active.dataset.dgnAction ?? null,
      id: active.dataset.id ?? null,
      dir: active.dataset.dir ?? null,
      rune: active.dataset.rune ?? null,
      wasPanel: isPanel,
    };
  }

  private restoreFocus(snapshot: FocusSnapshot, mode: DungeonExploreMode): void {
    let target: HTMLElement | null = null;
    if (snapshot.focusKey) {
      target = Array.from(this.mainEl.querySelectorAll<HTMLElement>('[data-focus-key]')).find(
        (node) => node.dataset.focusKey === snapshot.focusKey,
      ) ?? null;
    }
    if (!target && snapshot.action) {
      target = Array.from(this.mainEl.querySelectorAll<HTMLElement>('[data-dgn-action]')).find((node) => {
        if (node.dataset.dgnAction !== snapshot.action) return false;
        if (snapshot.id !== null && node.dataset.id !== snapshot.id) return false;
        if (snapshot.dir !== null && node.dataset.dir !== snapshot.dir) return false;
        if (snapshot.rune !== null && node.dataset.rune !== snapshot.rune) return false;
        return true;
      }) ?? null;
    }
    if (target && !(target instanceof HTMLButtonElement && target.disabled)) {
      this.focusEl(target);
      return;
    }
    this.focusModePanel(mode);
  }

  private focusModePanel(mode: DungeonExploreMode): void {
    if (mode === 'entry') {
      this.focusEl(this.mainEl.querySelector<HTMLElement>('.dgn-entry-card') ?? this.root);
    } else if (mode === 'summary') {
      this.focusEl(this.mainEl.querySelector<HTMLElement>('.dgn-summary-card') ?? this.root);
    } else {
      this.focusEl(this.root);
    }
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

  // ------------------------------------------------------------ entry view ---

  private buildEntryHtml(raw?: EntryView): string {
    const entry = raw && typeof raw === 'object' ? raw : null;
    const lanternMax = clampInt(entry?.lanternMax, DUNGEON_BASE_LANTERN, 1, 999);
    const sand = clampInt(entry?.sand, 0, 0, 999_999_999);
    const relicTotal = clampInt(entry?.relicTotal, 6, 0, 999);
    const relicCount = clampInt(entry?.relicCount, 0, 0, relicTotal);
    const loreTotal = clampInt(entry?.loreTotal, 9, 0, 999);
    const loreCount = clampInt(entry?.loreCount, 0, 0, loreTotal);
    const starTotal = clampInt(entry?.starTotal, 12, 0, 999);
    const starLevels = clampInt(entry?.starLevels, 0, 0, starTotal);
    const hasActiveRun = entry?.hasActiveRun === true;
    const runRaw = entry?.activeRun;
    const run =
      runRaw && typeof runRaw === 'object'
        ? {
            floorIndex: clampInt(runRaw.floorIndex, 1, 1, 3),
            floorName: safeText(runRaw.floorName, dungeonFloorDef(clampInt(runRaw.floorIndex, 1, 1, 3)).name),
            lantern: clampInt(runRaw.lantern, 0, 0, 999),
            lanternMax: clampInt(runRaw.lanternMax, lanternMax, 1, 999),
            sand: clampInt(runRaw.sand, 0, 0, 999_999_999),
          }
        : null;
    const title = safeText(entry?.title, DUNGEON_TITLE);
    const subtitle = safeText(entry?.subtitle, DUNGEON_SUBTITLE);
    const introSeen = entry?.introSeen === true;
    const rankTitle = safeText(entry?.rankTitle, '');
    const sourceRules = Array.isArray(entry?.rules) ? entry.rules : [];
    const rules = sourceRules.filter((r): r is string => typeof r === 'string' && r.trim().length > 0).map((r) => r.trim());
    const finalRules = rules.length > 0 ? rules : [...DUNGEON_RULES];
    const sourceKeys = Array.isArray(entry?.keys) && entry.keys.length > 0 ? entry.keys : DUNGEON_KEYS_HELP;
    const keys = sourceKeys
      .filter((k) => k && typeof k.keys === 'string' && typeof k.label === 'string')
      .map((k) => ({ keys: k.keys, label: k.label }));

    const kitTitle = hasActiveRun ? '本次远征' : '本次提灯';
    const runBlock =
      hasActiveRun && run
        ? `<div class="dgn-entry-run" role="group" aria-label="进行中的远征">
            <p class="dgn-entry-run-head"><span class="dgn-pulse-dot" aria-hidden="true"></span><b>远征进行中</b><span>第 ${run.floorIndex} 层 · ${escapeHtml(run.floorName)}</span></p>
            <p class="dgn-entry-run-stats"><span>灯焰 <b>${run.lantern}</b> / ${run.lanternMax}</span><span class="dgn-entry-run-sep" aria-hidden="true">·</span><span>已拾星潮砂 <b>${run.sand}</b></span></p>
            <p class="dgn-entry-run-note">潮汐还记得你未结束的远征 · 继续向前，或收灯归航让收益全部入账。</p>
          </div>`
        : '';

    const kitRows: { icon: string; label: string; value: string }[] = [
      { icon: '🔥', label: '灯焰上限', value: `<b>${lanternMax}</b>` },
      { icon: '✦', label: '星潮砂余额', value: `<b>${sand}</b>` },
      { icon: '◆', label: '已收藏遗珍', value: `<b>${relicCount}</b> / ${relicTotal}` },
      { icon: '▤', label: '已听清回声', value: `<b>${loreCount}</b> / ${loreTotal}` },
      { icon: '✧', label: '星图点亮', value: `<b>${starLevels}</b> / ${starTotal}` },
    ];
    const kitHtml = kitRows
      .map(
        (row) =>
          `<div class="dgn-kit-row"><dt><span class="dgn-kit-icon" aria-hidden="true">${row.icon}</span>${escapeHtml(row.label)}</dt><dd>${row.value}</dd></div>`,
      )
      .join('');

    const rulesHtml = finalRules
      .map(
        (rule, index) =>
          `<li><span class="dgn-rule-num" aria-hidden="true">${index + 1}</span><span class="dgn-rule-text">${escapeHtml(rule)}</span></li>`,
      )
      .join('');
    const keysHtml = keys
      .map((k) => `<li><kbd>${escapeHtml(k.keys)}</kbd><span>${escapeHtml(k.label)}</span></li>`)
      .join('');

    const primaryMain = hasActiveRun ? '继续远征' : '点灯入廊';
    const primarySub =
      hasActiveRun && run
        ? `第 ${run.floorIndex} 层 · 灯焰 ${run.lantern} / ${run.lanternMax}`
        : '从第 1 层起点出发 · 自动保存';
    const footText = hasActiveRun
      ? '回到回廊继续这段远征，或收灯归航让星潮砂入账。'
      : introSeen
        ? '潮声还记得你。灯一点，路就会亮起来。'
        : '首次入廊：将自动保存第 1 层起点。';

    return `<div class="dgn-entry">
  <div class="dgn-entry-scrim" aria-hidden="true"></div>
  <section class="dgn-panel dgn-entry-card" tabindex="-1" aria-labelledby="dgn-title">
    <header class="dgn-entry-head">
      <div class="dgn-entry-brand">
        <span class="dgn-emblem" aria-hidden="true">🕯️</span>
        <div class="dgn-entry-brand-copy">
          <p class="dgn-kicker">TIDAL ECHOES · 潮汐台地</p>
          <h1 class="dgn-entry-title" id="dgn-title">${escapeHtml(title)}</h1>
          <p class="dgn-entry-sub">${escapeHtml(subtitle)}</p>
        </div>
      </div>
      <button type="button" class="dgn-entry-close" data-dgn-action="close-entry" data-focus-key="close-entry" aria-label="先不进去，关闭入场准备"><span aria-hidden="true">×</span> 先不进去</button>
    </header>
    <div class="dgn-entry-grid">
      <section class="dgn-paper-block dgn-entry-kit" aria-labelledby="dgn-kit-title">
        <h2 class="dgn-paper-title" id="dgn-kit-title">${kitTitle}</h2>
        ${runBlock}
        <dl class="dgn-kit-list">${kitHtml}</dl>
        ${rankTitle ? `<p class="dgn-entry-rank"><span class="dgn-kicker">当前头衔</span><b>${escapeHtml(rankTitle)}</b></p>` : ''}
      </section>
      <section class="dgn-paper-block dgn-entry-notes" aria-labelledby="dgn-notes-title">
        <h2 class="dgn-paper-title" id="dgn-notes-title">守灯人的字条</h2>
        <ol class="dgn-rules">${rulesHtml}</ol>
        <ul class="dgn-keys" aria-label="键位小抄">${keysHtml}</ul>
      </section>
    </div>
    <div class="dgn-entry-actions">
      <button type="button" class="dgn-btn dgn-btn-primary dgn-entry-primary" data-dgn-action="entry-primary" data-focus-key="entry-primary">
        <span class="dgn-btn-main">${primaryMain}</span>
        <span class="dgn-btn-sub">${escapeHtml(primarySub)}</span>
      </button>
      <button type="button" class="dgn-btn dgn-btn-paper dgn-entry-journal" data-dgn-action="open-journal" data-focus-key="open-journal-entry"><span aria-hidden="true">📖</span> 翻翻回廊手记 <kbd>K</kbd></button>
      ${hasActiveRun ? '<button type="button" class="dgn-btn dgn-btn-ghost dgn-entry-extract" data-dgn-action="ask-extract" data-focus-key="ask-extract-entry" aria-label="收灯归航，收益全部保留"><span aria-hidden="true">🕯️</span> 收灯归航 <small>收益全部保留</small></button>' : ''}
    </div>
    <p class="dgn-entry-foot">${escapeHtml(footText)}</p>
  </section>
</div>`;
  }

  // --------------------------------------------------------- exploring view ---

  private buildExploringHtml(raw?: ExploringView): string {
    const ex: Partial<ExploringView> = raw && typeof raw === 'object' ? raw : {};
    const floorIndex = clampInt(ex.floorIndex, 1, 1, 3) as DungeonFloorIndex;
    const floorDef = dungeonFloorDef(floorIndex);
    const floorName = safeText(ex.floorName, floorDef.name);
    const floorSubtitle = safeText(ex.floorSubtitle, floorDef.subtitle);
    const lanternMax = clampInt(ex.lanternMax, DUNGEON_BASE_LANTERN, 1, 999);
    const lantern = clampInt(ex.lantern, lanternMax, 0, lanternMax);
    const runSand = clampInt(ex.runSand, 0, 0, 999_999_999);
    const lanternPct = Math.round((lantern / Math.max(1, lanternMax)) * 1000) / 10;
    const rawTiles = Array.isArray(ex.tiles) ? ex.tiles : [];
    const tileById = new Map<number, ExploreTileView>();
    for (const tile of rawTiles) {
      if (tile && Number.isInteger(tile.id) && tile.id >= 0 && tile.id < DUNGEON_CELL_COUNT) {
        tileById.set(tile.id, tile);
      }
    }
    const currentTile = rawTiles.find((t) => t && t.isCurrent === true) ?? null;
    let currentId = -1;
    if (currentTile && Number.isInteger(currentTile.id)) currentId = currentTile.id;
    else if (tileById.get(DUNGEON_START_TILE)?.visited === true) currentId = DUNGEON_START_TILE;

    const visitedComputed = rawTiles.filter((t) => t && t.visited === true).length;
    const visitedCount = clampInt(ex.visitedCount, visitedComputed, 0, 999);
    const totalCells = clampInt(ex.totalCells, DUNGEON_CELL_COUNT, 1, 999);
    const scoutedCount = rawTiles.filter((t) => t && t.visited !== true && t.discovered === true).length;

    const trial = ex.trial && typeof ex.trial === 'object' ? ex.trial : null;
    const altar = !trial && ex.altar && typeof ex.altar === 'object' ? ex.altar : null;
    const stairsRaw = ex.stairs && typeof ex.stairs === 'object' ? ex.stairs : null;
    if (this.dismissedStairsTile !== null && this.dismissedStairsTile !== currentId) {
      this.dismissedStairsTile = null;
    }
    const stairsDismissed =
      stairsRaw !== null && this.dismissedStairsTile !== null && this.dismissedStairsTile === currentId;
    const stairs = !trial && !altar && stairsRaw && !stairsDismissed ? stairsRaw : null;
    const lockReason = trial ? '先完成试炼，或按 Esc 暂离后再移动' : altar ? '先选择祝福，或按 Esc 暂不选择' : null;

    const rawMoves = ex.moves && typeof ex.moves === 'object' ? ex.moves : null;
    const moves = {} as Record<DungeonDirection, MoveInfo>;
    const currentLinks = normalizeLinks(currentId >= 0 ? tileById.get(currentId) : null);
    for (const dir of DUNGEON_DIRECTIONS) {
      const m = rawMoves ? rawMoves[dir] : undefined;
      const neighbor = currentId >= 0 ? getDungeonNeighbor(currentId, dir) : null;
      let targetId: number | null = neighbor;
      if (m && typeof m.targetTileId === 'number' && Number.isInteger(m.targetTileId)) targetId = m.targetTileId;
      const targetTile = targetId !== null ? tileById.get(targetId) : undefined;
      const targetVisited = targetTile?.visited === true;
      let enabled = m ? m.enabled === true : false;
      let reason = m && typeof m.reason === 'string' ? m.reason.trim() : '';
      if (!rawMoves) {
        if (neighbor !== null && currentLinks[dir]) {
          enabled = targetVisited || lantern > 0;
          if (!enabled) reason = '灯焰已尽，只能走回已探明的石室';
        } else {
          enabled = false;
          reason = '岩壁阻挡，没有通道';
        }
      }
      let cost = 0;
      if (m && typeof m.cost === 'number' && Number.isFinite(m.cost)) cost = Math.max(0, Math.round(m.cost));
      else cost = targetVisited ? 0 : 1;
      if (lockReason) {
        enabled = false;
        reason = lockReason;
      } else if (!enabled && !reason) {
        reason = targetVisited ? '此刻无法通行' : '灯焰已尽，只能走回已探明的石室';
      }
      moves[dir] = { enabled, reason, targetTileId: targetId, cost };
    }

    const mapCtx: ExploreMapContext = {
      tileById,
      currentId,
      moves,
      lantern,
      visitedCount,
      totalCells,
      scoutedCount,
    };

    const boons = Array.isArray(ex.boons) ? ex.boons.filter((b) => b && isDungeonBoonId(b.id)) : [];
    const boonChips = boons
      .map((b) => {
        const def = dungeonBoonDef(b.id);
        const name = safeText(b.name, def.name);
        const icon = safeText(b.icon, def.icon);
        const effect = safeText(b.effectSummary, def.effectSummary);
        return `<li class="dgn-boon-chip" title="${escapeHtml(`${name}：${effect}`)}" aria-label="${escapeHtml(`已获祝福：${name}。${effect}`)}"><span class="dgn-boon-chip-icon" aria-hidden="true">${escapeHtml(icon)}</span><span class="dgn-boon-chip-name">${escapeHtml(name)}</span></li>`;
      })
      .join('');
    const boonsHtml =
      boons.length > 0
        ? `<span class="dgn-boons-label">已获祝福</span><ul class="dgn-boon-list">${boonChips}</ul>`
        : '<span class="dgn-boons-empty">祭坛会给你这趟的祝福 · 此刻尚无祝福</span>';

    const lanternEmpty = lantern <= 0;
    const topHtml = `<header class="dgn-top" aria-label="探索状态">
      <div class="dgn-top-row">
        <div class="dgn-brand">
          <span class="dgn-brand-icon" aria-hidden="true">🕯️</span>
          <div class="dgn-brand-copy">
            <span class="dgn-brand-title">${DUNGEON_TITLE}</span>
            <span class="dgn-brand-floor">第 ${floorIndex} 层 · ${escapeHtml(floorName)}</span>
          </div>
        </div>
        <div class="dgn-lantern${lanternEmpty ? ' is-empty' : ''}" role="progressbar" aria-label="灯焰" aria-valuemin="0" aria-valuemax="${lanternMax}" aria-valuenow="${lantern}" aria-valuetext="灯焰 ${lantern} / ${lanternMax}${lanternEmpty ? '，已尽' : ''}">
          <span class="dgn-lantern-label"><span aria-hidden="true">🔥</span> ${DUNGEON_BASE_LANTERN_LABEL}</span>
          <span class="dgn-lantern-track" aria-hidden="true"><i style="width:${lanternPct}%"></i></span>
          <span class="dgn-lantern-value"><b>${lantern}</b> / ${lanternMax}</span>
          ${lanternEmpty ? '<span class="dgn-lantern-note">已尽 · 只能走回已探明处</span>' : ''}
        </div>
        <div class="dgn-sand-pill" title="本趟已拾起、返航时结算的星潮砂" aria-label="本趟星潮砂 ${runSand}">
          <span class="dgn-sand-icon" aria-hidden="true">✦</span>
          <span class="dgn-sand-label">本趟星潮砂</span>
          <b class="dgn-sand-value">${runSand}</b>
        </div>
        <div class="dgn-top-actions">
          <button type="button" class="dgn-btn dgn-btn-glass dgn-journal-btn" data-dgn-action="open-journal" data-focus-key="open-journal" aria-label="打开回廊手记，快捷键 K"><span aria-hidden="true">📖</span><span class="dgn-btn-text">手记</span> <kbd>K</kbd></button>
          <button type="button" class="dgn-btn dgn-btn-gold dgn-extract-btn" data-dgn-action="ask-extract" data-focus-key="ask-extract" aria-label="收灯归航，结算本趟收益"><span aria-hidden="true">🕯️</span><span class="dgn-btn-text">收灯归航</span></button>
        </div>
      </div>
      <div class="dgn-boons${boons.length > 0 ? '' : ' is-empty'}" role="group" aria-label="已获祝福">${boonsHtml}</div>
    </header>`;

    const mapHtml = this.buildMapPanel(mapCtx, floorIndex);
    const sideHtml = this.buildSidePanel(ex, currentTile, trial, altar, stairs, floorIndex, floorSubtitle, lantern);
    const dockHtml = this.buildDock(moves, ex, lantern);

    return `<div class="dgn-explore${trial || altar || stairs ? ' has-context' : ''}" data-floor="${floorIndex}">
  ${topHtml}
  <div class="dgn-explore-body">
    ${mapHtml}
    ${sideHtml}
    ${dockHtml}
    <p class="dgn-corner-hint"><kbd>WASD</kbd> / <kbd>方向键</kbd> 移动 · <kbd>K</kbd> 回廊手记 · <kbd>Esc</kbd> 收灯 / 暂离</p>
  </div>
</div>`;
  }

  private buildMapPanel(ctx: ExploreMapContext, floorIndex: DungeonFloorIndex): string {
    const { tileById, currentId, moves, lantern, visitedCount, totalCells, scoutedCount } = ctx;
    const cells: string[] = [];

    for (let id = 0; id < DUNGEON_CELL_COUNT; id++) {
      const tile = tileById.get(id);
      const coords = tileCoords(id);
      const row = tile && typeof tile.row === 'number' && Number.isFinite(tile.row) ? Math.trunc(tile.row) : coords.y;
      const col = tile && typeof tile.col === 'number' && Number.isFinite(tile.col) ? Math.trunc(tile.col) : coords.x;
      const type: DungeonTileType = tile && isDungeonTileType(tile.type) ? tile.type : 'empty';
      const meta = DUNGEON_TILE_META[type];
      const visited = tile?.visited === true;
      const discovered = visited || tile?.discovered === true;
      const pingType = !visited && tile && isDungeonTileType(tile.pingType) ? tile.pingType : null;
      const pingMeta = pingType ? DUNGEON_TILE_META[pingType] : null;
      const links = normalizeLinks(tile);
      const isCurrent = id === currentId;

      let glyph = '';
      let stateClass = 'is-fog is-unknown';
      if (visited) {
        glyph = meta.glyph;
        stateClass = 'is-visited';
      } else if (pingMeta) {
        glyph = pingMeta.glyph;
        stateClass = 'is-known is-pinged';
      } else if (discovered) {
        glyph = '?';
        stateClass = 'is-known is-scouted';
      }

      // 只有当前格相邻且确有通道的格才是可交互按钮。
      let moveDir: DungeonDirection | null = null;
      if (currentId >= 0 && currentId !== id) {
        const curTile = tileById.get(currentId);
        const curLinks = normalizeLinks(curTile);
        for (const dir of DUNGEON_DIRECTIONS) {
          if (curLinks[dir] && getDungeonNeighbor(currentId, dir) === id) {
            moveDir = dir;
            break;
          }
        }
        if (!moveDir && !curTile) {
          for (const dir of DUNGEON_DIRECTIONS) {
            if (moves[dir].targetTileId === id) {
              moveDir = dir;
              break;
            }
          }
        }
      }
      let moveEnabled = false;
      let moveReason = '';
      let moveCost = 0;
      if (moveDir) {
        const info = moves[moveDir];
        moveEnabled = info.enabled;
        moveReason = info.reason;
        moveCost = info.cost;
      }

      const edgeTokens = (dir: DungeonDirection): string => {
        const open = links[dir];
        const short = DIR_SHORT[dir];
        return `<i class="dgn-edge dgn-edge-${dir} ${short}${open ? ' is-open open' : ' is-closed'}" data-edge="${short}" data-open="${open ? 'true' : 'false'}" aria-hidden="true"></i>`;
      };
      // 迷雾防泄露：只有已访问、已探明轮廓或已被罗盘标图的格子才渲染四边通道线；
      // 完全未知的格子不渲染任何 edges，aria-label 也只写「通道未知」。
      const edgesRevealed = visited || discovered || pingMeta !== null;
      const edges = edgesRevealed ? DUNGEON_DIRECTIONS.map(edgeTokens).join('') : '';
      const visibilityLabel = visited
        ? `已访问的${meta.label}`
        : pingMeta
          ? `罗盘标图：${pingMeta.label}，尚未探明`
          : discovered
            ? '已探明轮廓、尚未踏入的石室'
            : '未探明的迷雾石室';
      const posLabel = `第 ${row + 1} 行第 ${col + 1} 列`;

      let content = `<span class="dgn-cell-glyph" aria-hidden="true">${escapeHtml(glyph)}</span>`;
      if (pingMeta) content += '<span class="dgn-ping-corner" aria-hidden="true">✦</span>';
      if (isCurrent) content += '<span class="dgn-current-pip" aria-hidden="true"></span>';

      if (moveDir) {
        const dirMeta = DUNGEON_DIRECTION_META[moveDir];
        const label = moveEnabled
          ? moveCost > 0
            ? `向${dirMeta.fullLabel}移动，踏入未访问石室，消耗 ${moveCost} 灯焰`
            : `向${dirMeta.fullLabel}移动，${visited ? `走回${meta.label}` : '走进已探明石室'}，不消耗灯焰`
          : `无法向${dirMeta.fullLabel}移动：${moveReason || '此刻不可通行'}`;
        const titleText = `${posLabel} · ${label}`;
        const cls = `dgn-cell dgn-cell-btn ${stateClass} is-adjacent ${moveEnabled ? 'can-move' : 'is-move-locked'}${isCurrent ? ' is-current' : ''}${type === 'start' && visited ? ' is-start' : ''}${moveDir === 'north' ? ' is-reach-north' : moveDir === 'east' ? ' is-reach-east' : moveDir === 'south' ? ' is-reach-south' : ' is-reach-west'}`;
        cells.push(
          `<button type="button" class="${cls}" data-dgn-action="move" data-dir="${moveDir}" data-tile-id="${id}" data-focus-key="tile-${id}" aria-label="${escapeHtml(label)}" title="${escapeHtml(titleText)}"${moveEnabled ? '' : ' disabled'}>${content}${edges}</button>`,
        );
      } else {
        const cls = `dgn-cell ${stateClass}${isCurrent ? ' is-current' : ''}${type === 'start' && visited ? ' is-start' : ''}`;
        const channelLabel = edgesRevealed ? `通道：${openDirLabels(links)}` : '通道未知';
        const aria = `${posLabel}，${isCurrent ? '当前位置：' : ''}${visibilityLabel}，${channelLabel}`;
        cells.push(
          `<span class="${cls}" role="img" data-tile-id="${id}" data-row="${row}" data-col="${col}"${isCurrent ? ' aria-current="location"' : ''} aria-label="${escapeHtml(aria)}" title="${escapeHtml(aria)}">${content}${edges}</span>`,
        );
      }
    }

    const legendItems: DungeonTileType[] = [
      'treasure',
      'moss',
      'lore',
      'altar',
      'relic',
      'guardian',
      'stairs',
      'heart',
      'empty',
      'start',
    ];
    const legendHtml = legendItems
      .map((t) => {
        const meta = DUNGEON_TILE_META[t];
        return `<li><span class="dgn-legend-glyph" aria-hidden="true">${escapeHtml(meta.glyph)}</span>${escapeHtml(meta.label)}</li>`;
      })
      .join('');

    const hintText =
      lantern <= 0
        ? '灯焰已尽 · 可走回已探明格或收灯归航'
        : '点击相邻格子，或使用方向键移动 · 进入 ? 会消耗 1 灯焰';
    const titleText = safeText(DUNGEON_TITLE, '回廊地图');

    return `<section class="dgn-panel-glass dgn-map-panel${this.mapCollapsed ? ' is-collapsed' : ''}" aria-labelledby="dgn-map-title">
      <header class="dgn-map-head">
        <div class="dgn-map-head-copy">
          <h2 class="dgn-map-title" id="dgn-map-title">回廊图</h2>
          <span class="dgn-map-sub">${DUNGEON_GRID_SIZE} × ${DUNGEON_GRID_SIZE} · 第 ${floorIndex} 层</span>
        </div>
        <div class="dgn-map-head-right">
          <span class="dgn-map-count" title="${escapeHtml(titleText)} 已访问 ${visitedCount} 格，共 ${totalCells} 格">已探明 <b>${visitedCount}</b> / ${totalCells}</span>
          <button type="button" class="dgn-map-toggle" data-dgn-action="toggle-map" data-focus-key="toggle-map" aria-expanded="${this.mapCollapsed ? 'false' : 'true'}" aria-controls="dgn-map-grid" aria-label="${this.mapCollapsed ? '展开回廊地图' : '收起回廊地图'}"><span class="dgn-map-toggle-text">${this.mapCollapsed ? '展开地图' : '收起地图'}</span><span class="dgn-map-toggle-arrow" aria-hidden="true">${this.mapCollapsed ? '▸' : '▾'}</span></button>
        </div>
      </header>
      <div class="dgn-map-body">
        ${scoutedCount > 0 ? `<p class="dgn-map-scouted">迷雾中已辨轮廓 <b>${scoutedCount}</b> 间 · 尚未踏入</p>` : ''}
        <div class="dgn-map-grid" id="dgn-map-grid" role="group" aria-label="回廊地图，${DUNGEON_GRID_SIZE}×${DUNGEON_GRID_SIZE}">${cells.join('')}</div>
        <ul class="dgn-map-legend" aria-label="图例">${legendHtml}</ul>
        <p class="dgn-map-hint">${escapeHtml(hintText)}</p>
      </div>
    </section>`;
  }

  private buildSidePanel(
    ex: Partial<ExploringView>,
    currentTile: ExploreTileView | null,
    trial: TrialView | null,
    altar: AltarView | null,
    stairs: StairsView | null,
    floorIndex: DungeonFloorIndex,
    floorSubtitle: string,
    lantern: number,
  ): string {
    const fallbackType: DungeonTileType =
      currentTile && isDungeonTileType(currentTile.type) ? currentTile.type : 'start';
    const curRaw = ex.current && typeof ex.current === 'object' ? ex.current : null;
    const curType: DungeonTileType = curRaw && isDungeonTileType(curRaw.type) ? curRaw.type : fallbackType;
    const meta = DUNGEON_TILE_META[curType];
    const current: CurrentRoomView = {
      type: curType,
      name: safeText(curRaw?.name, meta.label),
      icon: safeText(curRaw?.icon, meta.icon),
      glyph: safeText(curRaw?.glyph, meta.glyph),
      line: safeText(curRaw?.line, meta.summary),
      statusLine: safeText(curRaw?.statusLine, ''),
      rewardLine: safeText(curRaw?.rewardLine, ''),
    };
    const roomHtml = `<section class="dgn-card dgn-room-card" aria-labelledby="dgn-room-title">
        <div class="dgn-room-head">
          <span class="dgn-room-icon" aria-hidden="true">${escapeHtml(current.icon)}</span>
          <div class="dgn-room-heading">
            <p class="dgn-kicker">当前石室 · 第 ${floorIndex} 层</p>
            <h2 class="dgn-card-title" id="dgn-room-title">${escapeHtml(current.name)}</h2>
          </div>
          <span class="dgn-room-glyph" aria-hidden="true">${escapeHtml(current.glyph)}</span>
        </div>
        <p class="dgn-room-line">${escapeHtml(current.line)}</p>
        <p class="dgn-room-floor-sub">${escapeHtml(floorSubtitle)}</p>
        ${current.statusLine ? `<p class="dgn-room-status"><span class="dgn-status-dot" aria-hidden="true"></span>${escapeHtml(current.statusLine)}</p>` : ''}
        ${current.rewardLine ? `<p class="dgn-room-reward"><span aria-hidden="true">✦</span> ${escapeHtml(current.rewardLine)}</p>` : ''}
        <p class="dgn-room-keys"><kbd>WASD</kbd> / <kbd>方向键</kbd> / 点击相邻格移动 · 灯焰 ${lantern}</p>
      </section>`;

    const trialHtml = trial ? this.buildTrialCard(trial) : '';
    const altarHtml = altar ? this.buildAltarCard(altar) : '';
    const stairsHtml = stairs ? this.buildStairsCard(stairs) : '';
    const hasContext = Boolean(trial || altar || stairs);
    const hasOverlay = Boolean(trial || altar);

    return `<aside class="dgn-side${hasContext ? ' has-context' : ''}${hasOverlay ? ' has-overlay' : ''}" aria-label="当前石室与回声">
      ${roomHtml}
      ${trialHtml}
      ${altarHtml}
      ${stairsHtml}
    </aside>`;
  }

  private buildAltarCard(altar: AltarView): string {
    const rawOpts = Array.isArray(altar.options) ? altar.options : [];
    const options = rawOpts
      .filter((o) => o && isDungeonBoonId(o.id))
      .slice(0, 3)
      .map((o) => {
        const def = dungeonBoonDef(o.id);
        return {
          id: o.id,
          name: safeText(o.name, def.name),
          icon: safeText(o.icon, def.icon),
          tag: safeText(o.tag, def.tag),
          copy: safeText(o.copy, def.copy),
          effectSummary: safeText(o.effectSummary, def.effectSummary),
        };
      });
    const optsHtml = options
      .map((o, i) => {
        const aria = `选项 ${i + 1}：${o.name}，${o.tag}。${o.copy} 效果：${o.effectSummary}`;
        return `<button type="button" class="dgn-boon-option" data-dgn-action="choose-boon" data-id="${o.id}" data-focus-key="boon-${o.id}" aria-label="${escapeHtml(aria)}">
            <span class="dgn-boon-index" aria-hidden="true">${i + 1}</span>
            <span class="dgn-boon-icon" aria-hidden="true">${escapeHtml(o.icon)}</span>
            <span class="dgn-boon-copy">
              <span class="dgn-boon-top"><b class="dgn-boon-name">${escapeHtml(o.name)}</b><span class="dgn-boon-tag">${escapeHtml(o.tag)}</span></span>
              <span class="dgn-boon-text">${escapeHtml(o.copy)}</span>
              <span class="dgn-boon-effect"><span class="dgn-boon-effect-label">本趟效果</span>${escapeHtml(o.effectSummary)}</span>
            </span>
          </button>`;
      })
      .join('');
    const title = safeText(altar.title, '回声祭坛 · 选一份只属于这趟的祝福');
    const subtitle = safeText(altar.subtitle, '三选一 · 仅本趟生效 · 之后再访也不会再遇到同一份');
    const hint = safeText(altar.hint, '1 / 2 / 3 选择 · Esc 暂不选择');
    return `<section class="dgn-card dgn-altar-card" aria-labelledby="dgn-altar-title">
        <header class="dgn-card-head">
          <p class="dgn-kicker">祭坛赠礼 · 三选一</p>
          <h2 class="dgn-card-title" id="dgn-altar-title">${escapeHtml(title)}</h2>
          <p class="dgn-card-sub">${escapeHtml(subtitle)}</p>
          <p class="dgn-keyhint"><span aria-hidden="true">⌨</span> ${escapeHtml(hint)}</p>
        </header>
        <div class="dgn-boon-options" role="group" aria-label="祭坛祝福三选一">${optsHtml}</div>
        <button type="button" class="dgn-text-btn dgn-skip-altar" data-dgn-action="skip-altar" data-focus-key="skip-altar">暂不选择 · 稍后再来 <kbd>Esc</kbd></button>
      </section>`;
  }

  private buildTrialCard(trial: TrialView): string {
    const seq = (Array.isArray(trial.sequence) ? trial.sequence : []).filter((r): r is DungeonRuneId =>
      isDungeonRuneId(r),
    );
    const len = seq.length > 0 ? seq.length : clampInt(trial.length, 0, 0, 8);
    const progress = clampInt(trial.progress, 0, 0, Math.max(0, len));
    const isFinal = trial.isFinal === true;
    const fallbackTitle = isFinal ? '星井之心 · 最后一串回声' : '守门回声 · 记住符文的次序';
    const title = safeText(trial.title, fallbackTitle);
    const label = safeText(trial.label, '已记住');
    const dots = Array.from({ length: Math.max(0, len) }, () => '<span class="dgn-pip" aria-hidden="true"></span>').join('');
    const slots = Array.from(
      { length: Math.max(0, len) },
      (_, i) => `<span class="dgn-seq-slot" data-slot="${i}"><b class="dgn-slot-glyph" aria-hidden="true"></b></span>`,
    ).join('');
    const runes = DUNGEON_RUNES.map(
      (r) =>
        `<button type="button" class="dgn-rune dgn-rune-${r.id}" data-dgn-action="submit-rune" data-rune="${r.id}" data-focus-key="rune-${r.id}" aria-label="${escapeHtml(`${r.name}，数字 ${r.index + 1}`)}" title="${escapeHtml(`${r.name} · 按 ${r.index + 1} 或点击`)}" disabled><span class="dgn-rune-glyph" aria-hidden="true">${escapeHtml(r.glyph)}</span><span class="dgn-rune-name">${escapeHtml(r.name)}</span><kbd>${r.index + 1}</kbd></button>`,
    ).join('');
    const legend = DUNGEON_RUNES.map(
      (r) => `<span class="dgn-rune-legend-item"><b style="color:${escapeHtml(r.color)}" aria-hidden="true">${escapeHtml(r.glyph)}</b>${escapeHtml(r.name)}</span>`,
    ).join('<span class="dgn-legend-sep" aria-hidden="true">·</span>');
    const kicker = isFinal ? '终局试炼 · 五枚星的回声' : '回声试炼 · 只听一遍，再复述给我';
    const sub = isFinal
      ? '井底的回声会亮五枚 · 听清它们连成的那条线。'
      : '别急着按 · 先看一遍符文亮起的次序，再按 1 / 2 / 3 或点击符印。';

    return `<section class="dgn-card dgn-trial-card" data-phase="playing" data-trial-tile="${clampInt(trial.tileId, 0, 0, 999)}" aria-labelledby="dgn-trial-title">
        <header class="dgn-card-head">
          <p class="dgn-kicker">${kicker}</p>
          <h2 class="dgn-card-title" id="dgn-trial-title">${escapeHtml(title)}</h2>
          <p class="dgn-card-sub">${escapeHtml(sub)}</p>
          <p class="dgn-trial-legend" aria-hidden="true">${legend}</p>
        </header>
        <div class="dgn-trial-stage">
          <div class="dgn-seq" role="img" aria-label="回响序列，共 ${len} 枚符文">${slots}</div>
          <div class="dgn-trial-progress">
            <span class="dgn-trial-progress-text"><span class="dgn-trial-label">${escapeHtml(label)}</span> <b class="dgn-trial-progress-num">${progress}</b> / ${len} 枚</span>
            <span class="dgn-trial-pips" aria-hidden="true">${dots}</span>
          </div>
          <p class="dgn-trial-feedback" role="status" aria-live="polite" aria-atomic="true" hidden></p>
          <p class="dgn-trial-status" role="status" aria-live="polite" aria-atomic="true">先看一遍回声…</p>
        </div>
        <div class="dgn-runes" role="group" aria-label="符印输入：潮纹、月环、星芒">${runes}</div>
        <div class="dgn-trial-actions">
          <button type="button" class="dgn-btn dgn-btn-ghost dgn-replay-btn" data-dgn-action="replay-trial" data-focus-key="replay-trial"><span aria-hidden="true">↻</span> 重看回声 <kbd>R</kbd></button>
          <button type="button" class="dgn-text-btn dgn-skip-trial" data-dgn-action="skip-trial" data-focus-key="skip-trial">暂离试炼 · 不消耗 <kbd>Esc</kbd></button>
        </div>
      </section>`;
  }

  private buildStairsCard(stairs: StairsView): string {
    const stairsType: 'stairs' | 'heart' = stairs.type === 'heart' ? 'heart' : 'stairs';
    const floorIndex = clampInt(stairs.floorIndex, 1, 1, 3);
    const restore = clampInt(stairs.restore, 0, 0, 99);
    const nextName = safeText(stairs.nextFloorName, '下一层');
    const canProceed = stairs.canDescend !== false;
    const reason = safeText(stairs.reason, '');
    const body = safeText(
      stairs.body,
      stairsType === 'heart'
        ? '井底盛着一小片夜空。五枚符文，是它留给提灯人的最后一句话。'
        : '下面还有一层。石阶会托住你的灯焰，但每层只能向下，不能回头。',
    );

    if (stairsType === 'heart') {
      const title = safeText(stairs.title, '星井之心 · 最后一串回声');
      const handler = this.options.actions.onEnterHeartTrial;
      const canEnter = canProceed && typeof handler === 'function';
      const actionBtn = canEnter
        ? `<button type="button" class="dgn-btn dgn-btn-primary dgn-enter-heart-btn" data-dgn-action="enter-heart-trial" data-focus-key="enter-heart-trial"><span class="dgn-btn-main">静心听它</span><span class="dgn-btn-sub">进入星井之心试炼 · 五枚符文</span></button>`
        : '';
      const note = canEnter
        ? ''
        : `<p class="dgn-stairs-note">${escapeHtml(reason || '在井沿静立片刻，或收灯归航。踏入井心自会听见它的回声。')}</p>`;
      return `<section class="dgn-card dgn-stairs-card dgn-heart-card" aria-labelledby="dgn-stairs-title">
          <header class="dgn-card-head">
            <p class="dgn-kicker">第 ${floorIndex} 层 · 星井之心</p>
            <h2 class="dgn-card-title" id="dgn-stairs-title">${escapeHtml(title)}</h2>
          </header>
          <p class="dgn-stairs-body">${escapeHtml(body)}</p>
          ${note}
          <div class="dgn-stairs-actions">
            ${actionBtn}
            <button type="button" class="dgn-btn dgn-btn-ghost dgn-stairs-extract" data-dgn-action="ask-extract" data-focus-key="stairs-extract-ask"><span aria-hidden="true">🕯️</span> 收灯归航</button>
          </div>
          <p class="dgn-stairs-foot">星光在井下等你 · ${canEnter ? '静心听它，或先收灯归航' : '静候提灯人'}</p>
        </section>`;
    }

    const title = safeText(stairs.title, '潮汐阶梯 · 单程');
    return `<section class="dgn-card dgn-stairs-card" aria-labelledby="dgn-stairs-title">
        <header class="dgn-card-head">
          <p class="dgn-kicker">第 ${floorIndex} 层 · 潮汐阶梯</p>
          <h2 class="dgn-card-title" id="dgn-stairs-title">${escapeHtml(title)}</h2>
        </header>
        <p class="dgn-stairs-body">${escapeHtml(body)}</p>
        <div class="dgn-stairs-next">
          <span class="dgn-stairs-next-label">下一层</span>
          <b class="dgn-stairs-next-name">第 ${Math.min(3, floorIndex + 1)} 层 · ${escapeHtml(nextName)}</b>
          <span class="dgn-stairs-restore"><span aria-hidden="true">🔥</span> 灯焰恢复 <b>+${restore}</b></span>
        </div>
        <div class="dgn-stairs-actions">
          <button type="button" class="dgn-btn dgn-btn-primary dgn-descend-btn" data-dgn-action="descend" data-focus-key="descend"${canProceed ? '' : ' disabled'} aria-label="${escapeHtml(`步入下一层，前往第 ${Math.min(3, floorIndex + 1)} 层 ${nextName}，灯焰 +${restore}${canProceed ? '' : `（${reason || '此刻不可用'}）`}`)}">
            <span class="dgn-btn-main">步入下一层 · 灯焰 +${restore}</span>
            <span class="dgn-btn-sub">单程 · 前往 ${escapeHtml(nextName)}</span>
          </button>
          <div class="dgn-stairs-sub-actions">
            <button type="button" class="dgn-btn dgn-btn-ghost" data-dgn-action="stay-here" data-focus-key="stay-here">留在本层看看</button>
            <button type="button" class="dgn-btn dgn-btn-ghost" data-dgn-action="ask-extract" data-focus-key="stairs-extract-ask"><span aria-hidden="true">🕯️</span> 收灯归航</button>
          </div>
        </div>
        ${!canProceed && reason ? `<p class="dgn-stairs-note">${escapeHtml(reason)}</p>` : ''}
      </section>`;
  }

  private buildDock(moves: Record<DungeonDirection, MoveInfo>, ex: Partial<ExploringView>, lantern: number): string {
    const dpadOrder: DungeonDirection[] = ['north', 'west', 'south', 'east'];
    const buttons = dpadOrder
      .map((dir) => {
        const meta = DUNGEON_DIRECTION_META[dir];
        const info = moves[dir];
        const enabled = info.enabled;
        const label = enabled
          ? `向${meta.fullLabel}移动，${info.cost > 0 ? `消耗 ${info.cost} 灯焰` : '不消耗灯焰'}`
          : `无法向${meta.fullLabel}移动：${info.reason || '此刻不可通行'}`;
        return `<button type="button" class="dgn-dir dgn-dir-${dir}${enabled ? '' : ' is-disabled'}" data-dgn-action="move" data-dir="${dir}" data-focus-key="move-${dir}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"${enabled ? '' : ' disabled'}>
            <span class="dgn-dir-arrow" aria-hidden="true">${meta.arrow}</span>
            <span class="dgn-dir-name">${meta.label}</span>
            <kbd>${meta.key}</kbd>
            ${enabled && info.cost > 0 ? `<span class="dgn-dir-cost" aria-hidden="true">−${info.cost}</span>` : ''}
          </button>`;
      })
      .join('');

    const curStatus = ex.current && typeof ex.current.statusLine === 'string' ? ex.current.statusLine.trim() : '';
    const defaultWind =
      lantern <= 0
        ? '灯焰已尽 · 可走回已探明格，或收灯归航。'
        : curStatus || '潮声很轻 · 选一个方向走走吧。';
    const wind = safeText(ex.windLine, defaultWind);

    return `<div class="dgn-dock">
        <p class="dgn-wind" role="status" aria-live="polite" aria-atomic="true"><span class="dgn-wind-icon" aria-hidden="true">🍃</span><span class="dgn-wind-text">${escapeHtml(wind)}</span></p>
        <div class="dgn-dpad" role="group" aria-label="移动方向垫">${buttons}</div>
      </div>`;
  }

  // ----------------------------------------------------------- summary view ---

  private buildSummaryHtml(raw: SummaryView | null): string {
    const s = raw && typeof raw === 'object' ? raw : null;
    const cleared = s?.cleared === true || s?.reason === 'cleared';
    const floorIndex = clampInt(s?.floorIndex, 1, 1, 3) as DungeonFloorIndex;
    const floorName = safeText(s?.floorName, dungeonFloorDef(floorIndex).name);
    const title = safeText(s?.title, cleared ? '星井之心 · 潮声记住了你' : '带着回声归航');
    const kicker = safeText(s?.kicker, 'TIDAL ECHOES · 远征结算');
    const subtitle = safeText(s?.subtitle, cleared ? '第一层到星井，灯一直亮着。' : '');
    const chambersVisited = clampInt(s?.chambersVisited, 0, 0, 999_999);
    const baseSand = clampInt(s?.baseSand, 0, 0, 999_999_999);
    const finalSand = clampInt(s?.finalSand, 0, 0, 999_999_999);
    const multiplierRaw = finiteNumber(s?.multiplier);
    const multiplier = multiplierRaw === null ? 1 : multiplierRaw;
    const multiplierText = safeText(s?.multiplierText, formatMultiplier(multiplier));
    const sandTotal = clampInt(s?.sandTotal, 0, 0, 999_999_999);
    const sandBeforeRaw = finiteNumber(s?.sandBefore);
    const totalProgress = clampInt(s?.totalProgress, DUNGEON_TOTAL_PROGRESS, 1, 999);
    const explorationCount = clampInt(s?.explorationCount, 0, 0, totalProgress);
    const explorationPct = Math.min(100, Math.max(0, Math.round((explorationCount / Math.max(1, totalProgress)) * 100)));
    const rank = safeText(s?.rank, '潮声初闻');
    const newBestFloor = s?.newBestFloor === true;
    const newRelics = normalizeRewardItems(s?.newRelics, 'relic');
    const newLore = normalizeRewardItems(s?.newLore, 'lore');

    let rankNextText = safeText(s?.rankNextText, '');
    if (!rankNextText) {
      const next = DUNGEON_RANKS.find((r) => r.min > explorationCount);
      rankNextText = next
        ? `再收集 ${next.min - explorationCount} 格探索度，成为「${next.title}」。`
        : '回廊的故事已被你完整读完 · 潮声会一直记得你。';
    }
    let bonusText = safeText(s?.bonusText, '');
    if (!bonusText) {
      if (multiplier > 1.0001) {
        const pct = Math.round((multiplier - 1) * 100);
        bonusText = `星图与遗珍加成 +${pct}%`;
      } else {
        bonusText = '尚未点亮加成 · 点亮星图「星砂锦囊」可提高倍率';
      }
    }
    const sandBefore = sandBeforeRaw === null ? null : Math.max(0, Math.trunc(sandBeforeRaw));

    const relicChips = newRelics
      .map(
        (r) =>
          `<li class="dgn-find-chip is-relic"><span class="dgn-find-icon" aria-hidden="true">${escapeHtml(r.icon)}</span><span class="dgn-find-name">${escapeHtml(r.name)}</span><span class="dgn-find-tag">遗珍</span></li>`,
      )
      .join('');
    const loreChips = newLore
      .map(
        (l) =>
          `<li class="dgn-find-chip is-lore"><span class="dgn-find-icon" aria-hidden="true">${escapeHtml(l.icon)}</span><span class="dgn-find-name">${escapeHtml(l.name)}</span><span class="dgn-find-tag">回声</span></li>`,
      )
      .join('');

    const reasonLine = cleared
      ? '星井之心已通过 · 星潮砂按倍率全部入账'
      : '主动收灯归航 · 已拾收益全部入账';
    const dayPart = safeText(s?.day !== undefined ? `第 ${formatPlain(s.day, 1)} 天` : '', '');
    const runPart = safeText(s?.runId !== undefined ? `远征 #${formatPlain(s.runId, 1)}` : '', '');
    const metaLine = [dayPart, runPart, reasonLine].filter((p) => p.length > 0).join(' · ');

    return `<div class="dgn-summary${cleared ? ' is-cleared' : ''}">
      <div class="dgn-summary-scrim" aria-hidden="true"></div>
      <section class="dgn-panel dgn-summary-card" tabindex="-1" aria-labelledby="dgn-title">
        <header class="dgn-summary-head">
          <p class="dgn-kicker">${escapeHtml(kicker)}</p>
          <h1 class="dgn-summary-title" id="dgn-title">${escapeHtml(title)}</h1>
          ${subtitle ? `<p class="dgn-summary-sub">${escapeHtml(subtitle)}</p>` : ''}
          <p class="dgn-summary-meta">${escapeHtml(metaLine)}</p>
        </header>
        <div class="dgn-summary-hero">
          <div class="dgn-summary-gain">
            <span class="dgn-summary-gain-label">本次入账</span>
            <span class="dgn-summary-gain-value"><span class="dgn-plus" aria-hidden="true">+</span><b>${finalSand}</b><small>星潮砂</small></span>
          </div>
          ${newBestFloor ? `<span class="dgn-summary-badge"><span aria-hidden="true">✦</span> 刷新最深纪录 · 第 ${floorIndex} 层</span>` : ''}
        </div>
        <dl class="dgn-summary-breakdown">
          <div><dt>本趟拾起</dt><dd>${baseSand} 星潮砂</dd></div>
          <div><dt>返航倍率</dt><dd>${escapeHtml(multiplierText)}</dd></div>
          <div class="is-wide"><dt>倍率明细</dt><dd>${escapeHtml(bonusText)}</dd></div>
          <div><dt>探明石室</dt><dd>${chambersVisited} 间</dd></div>
          <div><dt>抵达楼层</dt><dd>第 ${floorIndex} 层 · ${escapeHtml(floorName)}</dd></div>
        </dl>
        <div class="dgn-summary-finds">
          <section class="dgn-summary-group" aria-labelledby="dgn-find-relics">
            <h2 class="dgn-summary-group-title" id="dgn-find-relics">新发现的遗珍 <span class="dgn-count">${newRelics.length}</span></h2>
            ${newRelics.length > 0 ? `<ul class="dgn-find-list">${relicChips}</ul>` : '<p class="dgn-find-empty">这次没有新的遗珍，但潮声记住了你。</p>'}
          </section>
          <section class="dgn-summary-group" aria-labelledby="dgn-find-lore">
            <h2 class="dgn-summary-group-title" id="dgn-find-lore">新听清的回声 <span class="dgn-count">${newLore.length}</span></h2>
            ${newLore.length > 0 ? `<ul class="dgn-find-list">${loreChips}</ul>` : '<p class="dgn-find-empty">这次没有新的回声，根须替你把旧篇章又翻了一遍。</p>'}
          </section>
        </div>
        <div class="dgn-summary-progress">
          <div class="dgn-summary-rank">
            <span class="dgn-summary-rank-label">回廊头衔</span>
            <b class="dgn-summary-rank-title">${escapeHtml(rank)}</b>
          </div>
          <div class="dgn-summary-explore">
            <div class="dgn-summary-explore-head"><span>回廊探索度</span><b>${explorationCount} / ${totalProgress} · ${explorationPct}%</b></div>
            <div class="dgn-progress dgn-summary-bar" role="progressbar" aria-label="回廊探索度" aria-valuemin="0" aria-valuemax="${totalProgress}" aria-valuenow="${explorationCount}"><i style="width:${explorationPct}%"></i></div>
            <p class="dgn-summary-next">${escapeHtml(rankNextText)}</p>
          </div>
          <div class="dgn-summary-balance"><span>星潮砂余额</span><b><span aria-hidden="true">✦</span> ${sandTotal}</b>${sandBefore !== null && finalSand > 0 ? `<small>（本趟 +${finalSand}）</small>` : ''}</div>
        </div>
        <div class="dgn-summary-actions">
          <button type="button" class="dgn-btn dgn-btn-primary dgn-summary-journal-btn" data-dgn-action="summary-journal" data-focus-key="summary-journal"><span class="dgn-btn-main">把回声收进手记</span><span class="dgn-btn-sub">翻开回廊手记 · 收藏、回声与星图</span></button>
          <button type="button" class="dgn-btn dgn-btn-paper dgn-summary-close-btn" data-dgn-action="summary-close" data-focus-key="summary-close">回到风屿 <kbd>F</kbd></button>
        </div>
        <p class="dgn-summary-foot">本趟远征已结算 · 灯焰与祝福已归潮，带回的遗珍与回声会一直留在手记里。</p>
      </section>
    </div>`;
  }

  // -------------------------------------------------------------- event card ---

  private normalizeEvent(raw: DungeonDiscoveryEvent): EventPayload {
    const source = raw as unknown as Record<string, unknown>;
    const kind: ExploreEventKind = isExploreEventKind(source.kind) ? source.kind : 'empty';
    const tileType: DungeonTileType = isDungeonTileType(source.type) ? source.type : 'empty';
    const meta = DUNGEON_TILE_META[tileType];
    const kindMeta = EVENT_KIND_META[kind];
    const relicId = isDungeonRelicId(source.relicId) ? source.relicId : null;
    const loreId = isDungeonLoreId(source.loreId) ? source.loreId : null;
    return {
      kind,
      tileId: clampInt(source.tileId, 0, 0, 999),
      type: tileType,
      title: safeText(source.title, `发现了${kindMeta.label}`),
      line: safeText(source.line, meta.summary),
      sandGained: clampInt(source.sandGained, 0, -9999, 999_999),
      lanternGained: clampInt(source.lanternGained, 0, -9999, 9999),
      relicId,
      loreId,
      fresh: source.fresh !== false,
    };
  }

  private buildEventCardHtml(payload: EventPayload): string {
    const kindMeta = EVENT_KIND_META[payload.kind];
    let icon = kindMeta.icon;
    let pillList = '';
    if (payload.relicId) {
      const relic = dungeonRelicDef(payload.relicId);
      icon = relic.icon;
      pillList += `<li class="dgn-reward-pill is-relic"><span class="dgn-reward-pill-icon" aria-hidden="true">${escapeHtml(relic.icon)}</span><span><b>新遗珍</b> · ${escapeHtml(relic.name)}</span></li>`;
    }
    if (payload.loreId) {
      const lore = dungeonLoreDef(payload.loreId);
      if (!payload.relicId) icon = lore.icon;
      pillList += `<li class="dgn-reward-pill is-lore"><span class="dgn-reward-pill-icon" aria-hidden="true">${escapeHtml(lore.icon)}</span><span><b>新回声</b> · ${escapeHtml(lore.title)}</span></li>`;
    }
    if (payload.sandGained > 0) {
      pillList += `<li class="dgn-reward-pill is-sand"><span class="dgn-reward-pill-icon" aria-hidden="true">✦</span><span>星潮砂 <b>+${payload.sandGained}</b></span></li>`;
    }
    if (payload.lanternGained > 0) {
      pillList += `<li class="dgn-reward-pill is-lantern"><span class="dgn-reward-pill-icon" aria-hidden="true">🔥</span><span>灯焰 <b>+${payload.lanternGained}</b></span></li>`;
    } else if (payload.lanternGained < 0) {
      pillList += `<li class="dgn-reward-pill is-lantern is-minus"><span class="dgn-reward-pill-icon" aria-hidden="true">🔥</span><span>灯焰 <b>−${Math.abs(payload.lanternGained)}</b></span></li>`;
    }
    if (!pillList) {
      pillList = payload.fresh
        ? '<li class="dgn-reward-pill is-muted"><span class="dgn-reward-pill-icon" aria-hidden="true">◌</span><span>潮声已经把这一刻记下</span></li>'
        : '<li class="dgn-reward-pill is-muted"><span class="dgn-reward-pill-icon" aria-hidden="true">◌</span><span>回声已安静地留在这里</span></li>';
    }
    const kicker = payload.fresh ? `发现 · ${kindMeta.label}` : `回访 · ${kindMeta.label}`;

    return `<p class="dgn-kicker dgn-event-kicker">${escapeHtml(kicker)}</p>
      <div class="dgn-event-emblem" aria-hidden="true"><span class="dgn-event-emblem-icon">${escapeHtml(icon)}</span></div>
      <h2 class="dgn-event-title" id="dgn-event-title">${escapeHtml(payload.title)}</h2>
      <p class="dgn-event-line" id="dgn-event-line">${escapeHtml(payload.line)}</p>
      <ul class="dgn-event-rewards" aria-label="本次收获">${pillList}</ul>
      <button type="button" class="dgn-btn dgn-btn-gold dgn-event-close" data-dgn-action="close-event" data-focus-key="close-event"><span class="dgn-btn-main">收好</span><kbd>F</kbd></button>
      <p class="dgn-event-foot">收好回声，继续向前。</p>`;
  }

  private hideEvent(restoreFocus: boolean): void {
    if (!this.eventOpen) return;
    this.eventOpen = false;
    this.eventLayerEl.classList.remove('open');
    this.eventLayerEl.setAttribute('aria-hidden', 'true');
    const previous = this.focusBeforeEvent;
    this.focusBeforeEvent = null;
    this.eventPayload = null;
    if (restoreFocus) {
      if (previous && previous.isConnected && this.root.contains(previous) && !this.isDisabledEl(previous)) {
        this.focusEl(previous);
      } else if (this.openState) {
        this.focusModePanel(this.lastRenderedMode);
      }
    }
  }

  private isDisabledEl(el: HTMLElement): boolean {
    return el instanceof HTMLButtonElement && el.disabled;
  }

  private syncConfirmDom(): void {
    const view = this.view;
    const ex = this.lastRenderedMode === 'exploring' && view?.exploring ? view.exploring : null;
    let haulLine = '0 星潮砂';
    let multLine = '×1.00';
    let finalLine = '约 0 星潮砂';
    if (ex) {
      const sand = clampInt(ex.runSand, 0, 0, 999_999_999);
      const relics = clampInt(ex.relicsFound, 0, 0, 999);
      const lore = clampInt(ex.loreFound, 0, 0, 999);
      const multRaw = finiteNumber(ex.multiplier);
      const multiplier = multRaw === null ? 1 : multRaw;
      const multText = safeText(ex.multiplierText, formatMultiplier(multiplier));
      const note = safeText(ex.multiplierNote, '');
      const estimate = Math.max(0, Math.floor(sand * multiplier + 1e-9));
      haulLine = `${sand} 星潮砂 · 遗珍 ${relics} 件 · 回声 ${lore} 段`;
      multLine = note ? `${multText}（${note}）` : multText;
      finalLine = `约 ${estimate} 星潮砂`;
    } else if (this.lastRenderedMode === 'entry' && view?.entry?.hasActiveRun && view.entry.activeRun) {
      // 入口层的「收灯归航」：只知道本趟已拾星潮砂与所在楼层，倍率以结算时为准。
      const run = view.entry.activeRun;
      const sand = clampInt(run.sand, 0, 0, 999_999_999);
      const floorIndex = clampInt(run.floorIndex, 1, 1, 3);
      const floorName = safeText(run.floorName, dungeonFloorDef(floorIndex).name);
      haulLine = `${sand} 星潮砂 · 第 ${floorIndex} 层「${floorName}」的收益全部保留`;
      multLine = '按收灯时的星图与遗珍结算';
      finalLine = '全部入账，不会丢失';
    }
    const haulEl = this.confirmLayerEl.querySelector<HTMLElement>('[data-confirm="haul"]');
    const multEl = this.confirmLayerEl.querySelector<HTMLElement>('[data-confirm="mult"]');
    const finalEl = this.confirmLayerEl.querySelector<HTMLElement>('[data-confirm="final"]');
    if (haulEl) haulEl.textContent = haulLine;
    if (multEl) multEl.textContent = multLine;
    if (finalEl) finalEl.textContent = finalLine;
  }

  private hideExtractConfirm(skipRestore: boolean): void {
    if (!this.confirmOpen) return;
    this.confirmOpen = false;
    this.confirmLayerEl.classList.remove('open');
    this.confirmLayerEl.setAttribute('aria-hidden', 'true');
    const previous = this.focusBeforeConfirm;
    this.focusBeforeConfirm = null;
    if (skipRestore) return;
    if (previous && previous.isConnected && this.root.contains(previous) && !this.isDisabledEl(previous)) {
      this.focusEl(previous);
    } else if (this.openState) {
      this.focusModePanel(this.lastRenderedMode);
    }
  }

  // -------------------------------------------------------- trial playback ---

  private syncTrialFromView(ex: Partial<ExploringView> | undefined): void {
    const raw = ex && ex.trial && typeof ex.trial === 'object' ? ex.trial : null;
    if (!raw || !Array.isArray(raw.sequence)) {
      this.stopTrial();
      return;
    }
    const seq = raw.sequence.filter((r): r is DungeonRuneId => isDungeonRuneId(r));
    if (seq.length < 2) {
      this.stopTrial();
      return;
    }
    const len = seq.length;
    const progress = clampInt(raw.progress, 0, 0, len);
    const failures = clampInt(raw.failures, 0, 0, 99999);
    const key = `${clampInt(raw.tileId, 0, 0, 999)}:${raw.isFinal === true ? 'final' : 'guardian'}:${seq.join('-')}`;
    const isNew = this.trialKey !== key;
    const failedMore = !isNew && failures > this.trialFailures;
    const resetProgress = !isNew && progress === 0 && this.trialProgress > 0;
    this.trialSeq = seq;
    this.trialFailures = failures;
    this.trialProgress = progress;
    this.trialFeedback = safeText(raw.feedback, '');

    if (isNew) {
      this.trialKey = key;
      this.trialDismissedFeedbackFor = null;
      this.beginTrialPlayback();
    } else if (failedMore || resetProgress) {
      if (failedMore) this.trialDismissedFeedbackFor = null;
      this.beginTrialPlayback();
    } else {
      this.syncTrialDom();
    }
  }

  private stopTrial(): void {
    this.clearTrialTimers();
    this.trialKey = null;
    this.trialSeq = [];
    this.trialProgress = 0;
    this.trialFailures = 0;
    this.trialFeedback = '';
    this.trialPhaseValue = 'idle';
    this.trialPlaybackIndex = -1;
    this.trialDismissedFeedbackFor = null;
  }

  private clearTrialTimers(): void {
    for (const id of this.trialTimers) window.clearTimeout(id);
    this.trialTimers = [];
  }

  private beginTrialPlayback(): void {
    this.clearTrialTimers();
    const seq = this.trialSeq;
    if (seq.length < 2) {
      this.stopTrial();
      return;
    }
    this.trialPhaseValue = 'playing';
    this.trialPlaybackIndex = -1;
    this.syncTrialDom();
    seq.forEach((_, i) => {
      const start = i * (TRIAL_STEP_MS + TRIAL_GAP_MS);
      this.trialTimers.push(
        window.setTimeout(() => {
          this.trialPlaybackIndex = i;
          this.syncTrialDom();
        }, start),
      );
      this.trialTimers.push(
        window.setTimeout(() => {
          if (this.trialPlaybackIndex === i) {
            this.trialPlaybackIndex = -1;
            this.syncTrialDom();
          }
        }, start + TRIAL_STEP_MS),
      );
    });
    this.trialTimers.push(
      window.setTimeout(() => {
        this.trialTimers = [];
        this.trialPlaybackIndex = -1;
        this.trialPhaseValue = 'input';
        this.syncTrialDom();
      }, seq.length * (TRIAL_STEP_MS + TRIAL_GAP_MS)),
    );
  }

  private resolveTrialFeedback(): string {
    if (this.trialDismissedFeedbackFor !== null && this.trialDismissedFeedbackFor === this.trialFailures) {
      return '';
    }
    if (this.trialFeedback.length > 0) return this.trialFeedback;
    if (this.trialFailures > 0 && DUNGEON_TRIAL_FAIL_LINES.length > 0) {
      const idx = (this.trialFailures - 1) % DUNGEON_TRIAL_FAIL_LINES.length;
      return DUNGEON_TRIAL_FAIL_LINES[idx] ?? '';
    }
    return '';
  }

  private trialStatusText(): string {
    const len = this.trialSeq.length;
    if (this.trialPhaseValue === 'playing') {
      if (this.trialPlaybackIndex >= 0 && this.trialPlaybackIndex < len) {
        const rune = this.trialSeq[this.trialPlaybackIndex];
        const def = rune ? dungeonRuneDef(rune) : null;
        return `先看一遍回声 · 第 ${this.trialPlaybackIndex + 1} / ${len} 枚${def ? `：${def.name}` : ''}`;
      }
      return '先看一遍回声…';
    }
    if (this.trialPhaseValue === 'input') {
      if (this.trialProgress > 0) {
        return `轮到你了 · 已记住 ${this.trialProgress} / ${len} 枚 · 按 1 / 2 / 3 或点击符印`;
      }
      return '轮到你了 · 按 1 / 2 / 3 或点击符印';
    }
    return '';
  }

  private syncTrialDom(): void {
    const card = this.mainEl.querySelector<HTMLElement>('.dgn-trial-card');
    if (!card) return;
    const seq = this.trialSeq;
    const playing = this.trialPhaseValue === 'playing';
    const inputReady = this.trialPhaseValue === 'input';
    card.dataset.phase = this.trialPhaseValue;

    const activeRune: DungeonRuneId | null =
      playing && this.trialPlaybackIndex >= 0 && this.trialPlaybackIndex < seq.length
        ? (seq[this.trialPlaybackIndex] ?? null)
        : null;

    const slots = Array.from(card.querySelectorAll<HTMLElement>('.dgn-seq-slot'));
    slots.forEach((slot, i) => {
      const glyphEl = slot.querySelector<HTMLElement>('.dgn-slot-glyph');
      let rune: DungeonRuneId | null = null;
      let isLit = false;
      let isDone = false;
      if (playing && this.trialPlaybackIndex === i && seq[i]) {
        rune = seq[i] ?? null;
        isLit = true;
      } else if (!playing && inputReady && i < this.trialProgress && seq[i]) {
        rune = seq[i] ?? null;
        isDone = true;
      }
      slot.classList.toggle('is-lit', isLit);
      slot.classList.toggle('is-done', isDone);
      slot.classList.toggle('is-empty', rune === null);
      if (rune) {
        const def = dungeonRuneDef(rune);
        slot.dataset.rune = rune;
        if (glyphEl) glyphEl.textContent = def.glyph;
      } else {
        delete slot.dataset.rune;
        if (glyphEl) glyphEl.textContent = '';
      }
    });

    card.querySelectorAll<HTMLButtonElement>('.dgn-rune').forEach((btn) => {
      const active = activeRune !== null && btn.dataset.rune === activeRune;
      btn.classList.toggle('is-active', active);
      btn.disabled = !inputReady;
    });

    const feedbackEl = card.querySelector<HTMLElement>('.dgn-trial-feedback');
    const feedbackText = this.resolveTrialFeedback();
    if (feedbackEl) {
      feedbackEl.textContent = feedbackText;
      feedbackEl.hidden = feedbackText.length === 0;
    }
    const statusEl = card.querySelector<HTMLElement>('.dgn-trial-status');
    if (statusEl) statusEl.textContent = this.trialStatusText();
    const numEl = card.querySelector<HTMLElement>('.dgn-trial-progress-num');
    if (numEl) numEl.textContent = String(this.trialProgress);
    card.querySelectorAll<HTMLElement>('.dgn-trial-pips .dgn-pip').forEach((pip, i) => {
      pip.classList.toggle('is-done', i < this.trialProgress);
    });
  }
}
