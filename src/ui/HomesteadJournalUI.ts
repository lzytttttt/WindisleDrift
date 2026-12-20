/**
 * v1.4 · 独立「庄园手札」UI 表现层。
 *
 * 边界：
 * - 只负责展示与本地视图状态（当前页签 / 投喂托盘开合 / 反馈文案 / Toast 队列）。
 * - 不读取、不写入存档；所有状态变更通过 `actions` 回调交给 `HomesteadActions`。
 * - 不注册 window / document 级键位监听：`J` 与 `Escape` 由 `UICoordinator` 统一处理。
 * - ViewModel 为扁平展示数据：由 `HomesteadActions` 组装后通过 `getView()` 提供，
 *   这里只做防御性格式化 / 转义，不推导任何玩法数值。
 */
import {
  COMPANION_MAX_LEVEL,
  COMPANION_NAME,
  SOIL_GRADE_META,
  SOIL_RULES,
  companionCareXp,
  companionMoodLabel,
  companionMoodTier,
  companionStageByLevel,
  companionXpForQuality,
  isCompanionPathId,
  qualityXpMultiplier,
  type CompanionAction,
  type CompanionMoodTier,
  type CompanionPathId,
  type CompanionStageId,
  type HarvestQuality,
} from '../config/v14Config';
import type { CropId, FarmItemId } from '../config/v07FarmConfig';
import { assetUrl } from '../utils/TextureLibrary';

// ------------------------------------------------------------------ types ---

export type HomesteadTab = 'overview' | 'companion' | 'soil' | 'story';

export interface HomesteadJournalActionOutcome {
  ok: boolean;
  message: string;
}

export interface HomesteadJournalActions {
  onPet(): HomesteadJournalActionOutcome;
  onPlay(): HomesteadJournalActionOutcome;
  onFeed(itemId: FarmItemId): HomesteadJournalActionOutcome;
  onChoosePath(path: CompanionPathId): HomesteadJournalActionOutcome;
  onClose(): void;
}

export interface HomesteadJournalOptions {
  getView: () => HomesteadJournalView;
  actions: HomesteadJournalActions;
  onTabChange?: (tab: HomesteadTab) => void;
}

/** 页眉摘要：日期 / 晴风币 / 庄园等级与称号 / 小穗等级、阶段与心情。 */
export interface HomesteadHeaderView {
  day: number;
  coins: number;
  estateLevel: number;
  estateTitle: string;
  companionName: string;
  companionLevel: number;
  companionStageLabel: string;
  companionMoodLabel: string;
}

/**
 * 通用等级进度条视图。
 * xpInLevel = 当前等级内已获经验；xpNeeded = 距下一级还差多少经验；
 * spanXp 缺省时按 xpInLevel + xpNeeded 计算；progress01 为 0..1。
 */
export interface HomesteadLevelProgressView {
  level: number;
  maxLevel?: number;
  xpInLevel: number;
  xpNeeded: number;
  spanXp?: number;
  progress01: number;
  isMax: boolean;
  nextLevel?: number | null;
}

/** 总览「庄园名片」等级进度：比通用条多累计经验、称号与升级奖励文本。 */
export interface HomesteadLevelSummaryView extends HomesteadLevelProgressView {
  title: string;
  xp: number;
  nextLevel: number | null;
  nextTitle: string;
  /** 例：「升级可得：200 晴风币 · 海风向日葵种子 ×1 · 休耕恢复 +1」。 */
  nextRewardText: string;
  /** 满级时展示，缺省用「{title} · 已满级」。 */
  maxLevelNote?: string;
}

export interface HomesteadStatItemView {
  key?: string;
  label: string;
  value: number | string;
  icon?: string;
}

export interface HomesteadGoalView {
  id: string;
  label: string;
  current: number;
  target: number;
  done: boolean;
  /** 0..100。 */
  percent: number;
}

export interface HomesteadDailyTaskView {
  id: string;
  label: string;
  done: boolean;
  hint?: string;
}

export interface HomesteadBadgeView {
  id: string;
  name: string;
  icon: string;
  /** 已获得时的纪念语 / 徽章描述。 */
  description: string;
  earned: boolean;
  /** 尚未获得时的条件说明（无需自带「条件：」前缀）。 */
  condition: string;
}

export interface HomesteadTodayCompanionView {
  name: string;
  level: number;
  stageLabel: string;
  stageLine: string;
  /** 相对路径 `assets/spirit/*.svg` 或已由 assetUrl 解析的地址。 */
  portraitUrl: string;
  mood: number;
  moodLabel: string;
  moodTier?: CompanionMoodTier;
  satiety: number;
  satietyLabel?: string;
  /** 可选：今日短句，缺省展示 stageLine。 */
  greeting?: string;
}

export interface HomesteadNextChapterView {
  id: string;
  index: number;
  kicker?: string;
  title: string;
  goals: HomesteadGoalView[];
  rewardText?: string;
}

export interface HomesteadOverviewView {
  level: HomesteadLevelSummaryView;
  today: HomesteadTodayCompanionView;
  daily: HomesteadDailyTaskView[];
  stats: HomesteadStatItemView[];
  /** 没有未完成章节时为 null。 */
  nextChapter: HomesteadNextChapterView | null;
  badges: HomesteadBadgeView[];
}

export interface HomesteadCareOptionView {
  action: CompanionAction;
  label: string;
  icon: string;
  /** 按钮上的经验展示文案，如「+8」。 */
  xpText: string;
  xp?: number;
  done: boolean;
  /** 是否在投喂按钮上显示托盘箭头（未完成时才显示）。 */
  showFeedArrow: boolean;
  /** 悬停提示（通常是 COMPANION_CARE_ACTIONS[].hint）。 */
  hint?: string;
  /** 可选效果摘要，如「+10 心情 · +2 庄园经验」。 */
  effectsText?: string;
}

export type HomesteadFoodKind = 'crop' | 'artisan' | 'fish';

export interface HomesteadFoodView {
  itemId: FarmItemId;
  name: string;
  count: number;
  favorite: boolean;
  icon: string;
  kind: HomesteadFoodKind;
  /** 可选的分类显示名：「作物 / 手工 / 渔获」。 */
  kindLabel?: string;
}

export type HomesteadSkillState = 'active' | 'next' | 'locked';

export interface HomesteadPathSkillView {
  level: number;
  name: string;
  text: string;
  state: HomesteadSkillState;
}

export interface HomesteadPathCardView {
  id: CompanionPathId;
  name: string;
  icon: string;
  /** 主题色（CSS 十六进制色值），用于描边 / 徽标。 */
  accent: string;
  /** 柔和底色（CSS 十六进制色值）。 */
  soft: string;
  tagline: string;
  selected: boolean;
  /** 当前等级尚不可选择（如 Lv.1–2）。 */
  locked: boolean;
  skills: HomesteadPathSkillView[];
  cheerNote: string;
  /** 按钮文案，如「已选 · 当前方向」「选择这条路」「抽叶后可选（Lv.3）」。 */
  buttonLabel: string;
}

export interface HomesteadCompanionView {
  name: string;
  level: number;
  maxLevel?: number;
  stageId?: CompanionStageId;
  stageLabel: string;
  stageKicker?: string;
  stageLine: string;
  portraitUrl: string;
  levelProgress: HomesteadLevelProgressView;
  mood: number;
  moodLabel: string;
  moodTier: CompanionMoodTier;
  satiety: number;
  satietyLabel?: string;
  pathId: CompanionPathId | null;
  pathName: string;
  canChoosePath: boolean;
  /** 可选：Lv.3+ 且尚未选路时的引导文案。 */
  pathPrompt?: string;
  /** 固定三项（pet / play / feed）。 */
  care: HomesteadCareOptionView[];
  /** 库存 >0 的可投喂物；偏好食物由 builder 排前，UI 也会稳定置前。 */
  foods: HomesteadFoodView[];
  paths: HomesteadPathCardView[];
  /** 晨露使 / 拾穗者 / 小匠星的此刻加成摘要。 */
  autoWaterText: string;
  harvestBonusText: string;
  artisanBonusText: string;
  /** 小穗「晨风相伴」收获庄园经验加成，百分数数值（10 表示 +10%）。 */
  harvestXpBonusPct: number;
}

export type HomesteadSoilState = 'locked' | 'rich' | 'balanced' | 'tired';

export interface HomesteadSoilSummaryView {
  average: number;
  rich: number;
  tired: number;
  rotations: number;
}

export interface HomesteadSoilTileView {
  /** 0 基田块索引。 */
  index: number;
  /** 显示序号，如「01」。 */
  numberLabel: string;
  locked: boolean;
  cropId: CropId | null;
  /** 作物名 /「休耕」/「未开垦」/「草地」。 */
  cropName: string;
  /** 生长状态文案，如「已种 · 已浇水」「已翻耕 · 休耕中」「东侧梯田扩建后开放」。 */
  statusLabel: string;
  vitality: number;
  /** 0..100。 */
  vitalityPct: number;
  /** 空田/锁定田可为 null。 */
  score: number | null;
  /** 预计品级文案，如「预计银辉」「必得金穗」。 */
  gradeLabel: string;
  state: HomesteadSoilState;
  golden: boolean;
  tileHint: string;
  lastCropName: string;
  careDays: number;
}

export interface HomesteadSoilView {
  summary: HomesteadSoilSummaryView;
  /** 24 个风土格（只读）。 */
  tiles: HomesteadSoilTileView[];
}

export type HomesteadChapterState = 'completed' | 'current' | 'upcoming';

export interface HomesteadChapterView {
  id: string;
  /** 1 基章节序号（1→第一章，5→第五章）。 */
  index: number;
  kicker: string;
  title: string;
  quote: string;
  state: HomesteadChapterState;
  goals: HomesteadGoalView[];
  /** 金币 / 经验等奖励摘要，如「120 晴风币 · 120 经验」。 */
  rewardText: string;
  /** 种子奖励文字胶囊，如「星露草莓种子 ×1」。 */
  seedLabels: string[];
  /** 可选：第五章徽章奖励胶囊；缺省时第五章显示「徽章：物语完篇」。 */
  badgeLabel?: string;
}

export interface HomesteadStoryView {
  chapters: HomesteadChapterView[];
  badges: HomesteadBadgeView[];
}

export interface HomesteadJournalView {
  header: HomesteadHeaderView;
  overview: HomesteadOverviewView;
  companion: HomesteadCompanionView;
  soil: HomesteadSoilView;
  story: HomesteadStoryView;
}

export type HomesteadToastKind = 'level' | 'chapter' | 'badge' | 'spirit' | 'path';

// ---------------------------------------------------------------- helpers ---

const TAB_IDS: readonly HomesteadTab[] = ['overview', 'companion', 'soil', 'story'];

const TOAST_LIMIT = 4;
const TOAST_DURATION_MS = 4200;
const TOAST_LEAVE_MS = 280;

const TOAST_ICONS: Record<HomesteadToastKind, string> = {
  level: '🎉',
  chapter: '📜',
  badge: '🏅',
  spirit: '🌱',
  path: '🧭',
};

const CHAPTER_NUMERALS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

interface ItemVisual {
  icon: string;
  kind: HomesteadFoodKind;
  kindLabel: string;
}

/** 本地静态图标表：作物 / 手工品 / 渔获，仅作展示兜底。 */
const ITEM_VISUALS: Record<FarmItemId, ItemVisual> = {
  turnip: { icon: '🥕', kind: 'crop', kindLabel: '作物' },
  dewberry: { icon: '🍓', kind: 'crop', kindLabel: '作物' },
  frost_mint: { icon: '🌿', kind: 'crop', kindLabel: '作物' },
  glow_melon: { icon: '🍈', kind: 'crop', kindLabel: '作物' },
  sunflower: { icon: '🌻', kind: 'crop', kindLabel: '作物' },
  sky_lotus: { icon: '🌼', kind: 'crop', kindLabel: '作物' },
  berry_jam: { icon: '🫙', kind: 'artisan', kindLabel: '手工' },
  mint_tea: { icon: '🍵', kind: 'artisan', kindLabel: '手工' },
  melon_nectar: { icon: '🍯', kind: 'artisan', kindLabel: '手工' },
  sweetfish: { icon: '🐟', kind: 'fish', kindLabel: '渔获' },
  jade_shrimp: { icon: '🦐', kind: 'fish', kindLabel: '渔获' },
  moon_jelly: { icon: '🪼', kind: 'fish', kindLabel: '渔获' },
  star_tuna: { icon: '🐠', kind: 'fish', kindLabel: '渔获' },
  pearl_shell: { icon: '🐚', kind: 'fish', kindLabel: '渔获' },
  frost_plume: { icon: '🐟', kind: 'fish', kindLabel: '渔获' },
  lore_bottle: { icon: '🍾', kind: 'fish', kindLabel: '渔获' },
};

function isHomesteadTab(value: unknown): value is HomesteadTab {
  return value === 'overview' || value === 'companion' || value === 'soil' || value === 'story';
}

function isToastKind(value: unknown): value is HomesteadToastKind {
  return value === 'level' || value === 'chapter' || value === 'badge' || value === 'spirit' || value === 'path';
}

function isMoodTier(value: unknown): value is CompanionMoodTier {
  return value === 'cheerful' || value === 'calm' || value === 'droopy';
}

function isSkillState(value: unknown): value is HomesteadSkillState {
  return value === 'active' || value === 'next' || value === 'locked';
}

function isFoodKind(value: unknown): value is HomesteadFoodKind {
  return value === 'crop' || value === 'artisan' || value === 'fish';
}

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
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function safeInt(value: unknown, fallback = 0): number {
  const parsed = finiteNumber(value);
  return parsed === null ? fallback : Math.trunc(parsed);
}

function clampPercent01(value: unknown): number {
  const parsed = finiteNumber(value);
  if (parsed === null) return 0;
  return Math.min(100, Math.max(0, parsed * 100));
}

function clampPercent100(value: unknown): number {
  const parsed = finiteNumber(value);
  if (parsed === null) return 0;
  return Math.min(100, Math.max(0, Math.round(parsed)));
}

function barWidth(pct: number): string {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
  return `${Math.round(clamped * 100) / 100}%`;
}

function safeColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(value.trim())
    ? value.trim()
    : fallback;
}

function formatPercentNumber(value: unknown, fallback: number): string {
  const parsed = finiteNumber(value);
  if (parsed === null) return String(fallback);
  const rounded = Math.round(Math.min(999, Math.max(0, parsed)) * 10) / 10;
  return String(rounded);
}

function chapterNumeral(index: number): string {
  if (Number.isInteger(index) && index >= 0 && index < CHAPTER_NUMERALS.length) {
    return CHAPTER_NUMERALS[index] ?? String(index);
  }
  return String(index);
}

function satietyLabelFor(value: number): string {
  if (value >= 70) return '满足';
  if (value >= 35) return '安稳';
  return '有点饿';
}

/**
 * 立绘 URL：以 `assets/` 开头的相对路径交给 assetUrl()；
 * 已带部署 base（`./assets/...` 或 `/assets/...`）的原样使用；拒绝外链。
 */
function resolvePortraitUrl(url: unknown): string {
  const raw = typeof url === 'string' ? url.trim() : '';
  if (!raw) return assetUrl('assets/spirit/sprout.svg');
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) {
    if (raw.startsWith('data:image/')) return raw;
    return assetUrl('assets/spirit/sprout.svg');
  }
  if (raw.startsWith('assets/')) return assetUrl(raw);
  return raw;
}

function cropGlyph(cropId: CropId | null): string {
  if (!cropId) return '🌾';
  return ITEM_VISUALS[cropId]?.icon ?? '🌱';
}

function foodItemMeta(itemId: FarmItemId): ItemVisual | undefined {
  return ITEM_VISUALS[itemId];
}

function goalPercentValue(goal: HomesteadGoalView): number {
  const rawPercent = finiteNumber(goal?.percent);
  const current = finiteNumber(goal?.current);
  const target = finiteNumber(goal?.target);
  let pct: number;
  if (rawPercent !== null) pct = rawPercent;
  else if (current !== null && target !== null && target > 0) pct = (current / target) * 100;
  else pct = 0;
  pct = Math.min(100, Math.max(0, pct));
  if (goal?.done) pct = 100;
  return Math.round(pct * 10) / 10;
}

// ------------------------------------------------------------------- class ---

interface ToastEntry {
  kind: HomesteadToastKind;
  title: string;
  detail: string;
}

interface ActiveToast {
  el: HTMLElement;
  entry: ToastEntry;
  leaveTimer: number;
  removeTimer: number;
}

export class HomesteadJournalUI {
  readonly root: HTMLElement;

  private readonly options: HomesteadJournalOptions;
  private readonly panelEl: HTMLElement;
  private readonly headEl: HTMLElement;
  private readonly tabsEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly feedbackEl: HTMLElement;
  private readonly toastStackEl: HTMLElement;

  private tab: HomesteadTab = 'overview';
  private openState = false;
  private trayOpen = false;
  private feedback: { ok: boolean; message: string } | null = null;
  private refreshErrorShown = false;
  private lastView: HomesteadJournalView | null = null;

  private toastQueue: ToastEntry[] = [];
  private activeToasts: ActiveToast[] = [];

  constructor(options: HomesteadJournalOptions) {
    this.options = options;
    this.root = document.createElement('div');
    this.root.className = 'homestead-root';
    this.root.innerHTML = `
      <div class="homestead-backdrop" aria-hidden="true"></div>
      <section class="homestead-panel" role="dialog" aria-modal="true" aria-labelledby="homestead-title" tabindex="-1">
        <header class="homestead-head"></header>
        <nav class="homestead-tabs" role="tablist" aria-label="庄园手札页签">
          <button type="button" role="tab" id="homestead-tab-overview" data-htab="overview" aria-controls="homestead-tabpanel" aria-selected="true" tabindex="0">总览</button>
          <button type="button" role="tab" id="homestead-tab-companion" data-htab="companion" aria-controls="homestead-tabpanel" aria-selected="false" tabindex="-1">小穗</button>
          <button type="button" role="tab" id="homestead-tab-soil" data-htab="soil" aria-controls="homestead-tabpanel" aria-selected="false" tabindex="-1">风土</button>
          <button type="button" role="tab" id="homestead-tab-story" data-htab="story" aria-controls="homestead-tabpanel" aria-selected="false" tabindex="-1">物语</button>
        </nav>
        <div class="homestead-feedback" role="status" aria-live="polite" aria-atomic="true" hidden></div>
        <div class="homestead-body" id="homestead-tabpanel" role="tabpanel" aria-labelledby="homestead-tab-overview" tabindex="-1"></div>
        <footer class="homestead-foot">
          <span class="homestead-foot-hint"><kbd>J</kbd> 收起手札 · 慢慢来，庄园会记得你的每一步</span>
          <button type="button" class="homestead-foot-close">关闭</button>
        </footer>
      </section>
      <div class="homestead-toast-stack" role="region" aria-label="庄园手札提示" aria-live="polite" aria-relevant="additions"></div>
    `;

    this.panelEl = this.root.querySelector('.homestead-panel') as HTMLElement;
    this.headEl = this.root.querySelector('.homestead-head') as HTMLElement;
    this.tabsEl = this.root.querySelector('.homestead-tabs') as HTMLElement;
    this.bodyEl = this.root.querySelector('.homestead-body') as HTMLElement;
    this.feedbackEl = this.root.querySelector('.homestead-feedback') as HTMLElement;
    this.toastStackEl = this.root.querySelector('.homestead-toast-stack') as HTMLElement;

    // 背景点击 → 交给协调器关闭；panel 与 backdrop 是兄弟节点，panel 内点击不会触发 backdrop 监听。
    this.root.querySelector('.homestead-backdrop')?.addEventListener('click', () => this.requestClose());
    // 面板内交互全部走事件委托；关闭按钮 / 页签 / 照料 / 托盘 / 路径 / 跳页都由此分发。
    this.panelEl.addEventListener('click', (event) => this.handlePanelClick(event));
    this.tabsEl.addEventListener('keydown', (event) => this.handleTabKeydown(event));

    // 首次打开前也先放一份带标题与关闭按钮的静态页眉，避免关闭态 DOM 缺件。
    this.headEl.innerHTML = this.buildHeaderHtml(undefined);
    const mount = document.getElementById('ui-root') ?? document.body;
    mount.appendChild(this.root);
    this.syncTabs();
  }

  get isOpen(): boolean {
    return this.openState;
  }

  get activeTab(): HomesteadTab {
    return this.tab;
  }

  /** 打开手札；不传 tab 则保持上次页签（首次为 overview）。 */
  open(tab?: HomesteadTab): void {
    if (isHomesteadTab(tab)) this.tab = tab;
    this.openState = true;
    this.trayOpen = false;
    this.feedback = null;
    this.refreshErrorShown = false;
    this.updateFeedbackDom();

    const rendered = this.renderView('top');
    this.syncTabs();
    if (!rendered) this.showViewError();

    this.root.classList.add('open');
    this.focusPanel();
    this.emitTabChange();
  }

  /**
   * 只负责视觉关闭；由协调器（UICoordinator / HomesteadActions）调用。
   * 不调用 actions.onClose，避免递归；页面数据保留，下次 open / refresh 重绘。
   */
  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.trayOpen = false;
    this.root.classList.remove('open');
  }

  /** 打开状态下重新读取 getView() 并重绘当前页签；失败时保留旧页面并在反馈区提示。 */
  refresh(): void {
    if (!this.openState) return;
    const rendered = this.renderView('keep');
    if (!rendered) {
      this.setFeedback({ ok: false, message: '手札暂时没能翻到最新一页，稍后再试一次吧。' });
      this.refreshErrorShown = true;
      if (!this.bodyEl.firstElementChild) this.showViewError();
      return;
    }
    // 上一次刷新失败留下的提示，在成功刷新后自动收起；不干扰正常动作反馈。
    if (this.refreshErrorShown) {
      this.refreshErrorShown = false;
      if (this.feedback && !this.feedback.ok) {
        this.feedback = null;
        this.updateFeedbackDom();
      }
    }
  }

  /**
   * 右上角堆叠 Toast：不依赖 `.open`，最多同屏 4 条，其余排队；
   * 每条 4.2 秒后淡出并由 DOM 移除，空出位置后自动补位。
   */
  showToast(kind: 'level' | 'chapter' | 'badge' | 'spirit' | 'path', title: string, detail: string): void {
    const safeKind: HomesteadToastKind = isToastKind(kind) ? kind : 'spirit';
    this.toastQueue.push({
      kind: safeKind,
      title: safeText(title, '庄园手札'),
      detail: safeText(detail, ''),
    });
    this.pumpToasts();
  }

  // ------------------------------------------------------------ interaction ---

  private requestClose(): void {
    try {
      this.options.actions.onClose();
    } catch (error) {
      console.warn('[HomesteadJournalUI] onClose failed', error);
    }
  }

  private emitTabChange(): void {
    try {
      this.options.onTabChange?.(this.tab);
    } catch (error) {
      console.warn('[HomesteadJournalUI] onTabChange failed', error);
    }
  }

  private focusPanel(): void {
    try {
      this.panelEl.focus({ preventScroll: true });
    } catch {
      this.panelEl.focus();
    }
  }

  private handleTabKeydown(event: KeyboardEvent): void {
    const origin = event.target as HTMLElement | null;
    if (!origin || typeof origin.closest !== 'function') return;
    const button = origin.closest<HTMLElement>('[data-htab]');
    if (!button) return;
    const index = TAB_IDS.indexOf(this.tab);
    const current = index >= 0 ? index : 0;
    let next: HomesteadTab | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = TAB_IDS[(current + 1) % TAB_IDS.length] ?? null;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = TAB_IDS[(current - 1 + TAB_IDS.length) % TAB_IDS.length] ?? null;
    } else if (event.key === 'Home') {
      next = TAB_IDS[0] ?? null;
    } else if (event.key === 'End') {
      next = TAB_IDS[TAB_IDS.length - 1] ?? null;
    }
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    this.switchTab(next, true);
  }

  private handlePanelClick(event: MouseEvent): void {
    const origin = event.target as HTMLElement | null;
    if (!origin || typeof origin.closest !== 'function') return;

    // 关闭按钮：交给协调器（其 onClose 内部会调用 UI.close()）。
    const closeBtn = origin.closest<HTMLElement>('.homestead-close, .homestead-foot-close');
    if (closeBtn) {
      this.requestClose();
      return;
    }

    // 页签点击。
    const tabBtn = origin.closest<HTMLElement>('[data-htab]');
    if (tabBtn) {
      const tab = tabBtn.dataset.htab;
      if (isHomesteadTab(tab)) this.switchTab(tab, false);
      return;
    }

    // 总览内的跨页按钮 / 徽章条 / 章节跳转。
    const gotoBtn = origin.closest<HTMLElement>('[data-goto-tab]');
    if (gotoBtn) {
      const tab = gotoBtn.dataset.gotoTab;
      if (isHomesteadTab(tab)) this.switchTab(tab, true);
      return;
    }

    // 照料按钮：轻抚 / 玩耍 / 投喂（投喂只切换托盘）。
    const careBtn = origin.closest<HTMLButtonElement>('button[data-care]');
    if (careBtn) {
      if (careBtn.disabled) return;
      this.handleCareClick(careBtn.dataset.care);
      return;
    }

    // 托盘里的食物。
    const foodBtn = origin.closest<HTMLButtonElement>('button[data-feed]');
    if (foodBtn) {
      if (foodBtn.disabled) return;
      this.handleFeedClick(foodBtn.dataset.feed);
      return;
    }

    // 路径卡：整卡可点，实际控件是内部的 <button data-path-action>。
    const pathCard = origin.closest<HTMLElement>('.homestead-path-card[data-path]');
    if (pathCard) {
      const control = pathCard.querySelector<HTMLButtonElement>('button[data-path-action]');
      if (control?.disabled) return;
      const pathId = pathCard.dataset.path;
      if (isCompanionPathId(pathId)) this.handlePathClick(pathId);
    }
  }

  private switchTab(tab: HomesteadTab, focusTab: boolean): void {
    if (!isHomesteadTab(tab)) return;
    const changed = tab !== this.tab;
    this.tab = tab;
    this.trayOpen = false;
    if (changed) {
      this.feedback = null;
      this.refreshErrorShown = false;
    }
    this.updateFeedbackDom();

    const rendered = this.renderView('top');
    this.syncTabs();
    if (!rendered) {
      this.bodyEl.scrollTop = 0;
      if (!this.bodyEl.firstElementChild) this.showViewError();
    }
    if (focusTab) this.focusTabButton(tab);
    if (changed) this.emitTabChange();
  }

  private focusTabButton(tab: HomesteadTab): void {
    const button = this.tabsEl.querySelector<HTMLButtonElement>(`button[data-htab="${tab}"]`);
    try {
      button?.focus({ preventScroll: true });
    } catch {
      button?.focus();
    }
  }

  private isCareDone(action: CompanionAction): boolean {
    const companion = this.lastView?.companion;
    if (!companion || !Array.isArray(companion.care)) return false;
    return companion.care.some((entry) => entry.action === action && entry.done);
  }

  private handleCareClick(action: string | undefined): void {
    if (action === 'feed') {
      if (this.isCareDone('feed')) return;
      this.trayOpen = !this.trayOpen;
      this.syncTrayDom();
      return;
    }
    if (action !== 'pet' && action !== 'play') return;
    if (this.isCareDone(action)) return;

    const focusKey = this.activeFocusKey();
    const outcome = this.runAction(() =>
      action === 'pet' ? this.options.actions.onPet() : this.options.actions.onPlay(),
    );
    this.setFeedback(outcome);
    this.refresh();
    this.restoreFocus(focusKey, false);
  }

  private handleFeedClick(rawItemId: string | undefined): void {
    if (typeof rawItemId !== 'string' || rawItemId.length === 0) return;
    const itemId = rawItemId as FarmItemId;
    const focusKey = this.activeFocusKey();
    const outcome = this.runAction(() => this.options.actions.onFeed(itemId));
    this.setFeedback(outcome);
    if (outcome.ok) this.trayOpen = false;
    this.refresh();
    this.restoreFocus(focusKey, outcome.ok);
  }

  private handlePathClick(pathId: CompanionPathId): void {
    const companion = this.lastView?.companion;
    const card = companion?.paths?.find((entry) => entry.id === pathId);
    if (companion && card && (card.selected || card.locked || !companion.canChoosePath)) return;
    if (companion && !card) return;

    const focusKey = this.activeFocusKey();
    const outcome = this.runAction(() => this.options.actions.onChoosePath(pathId));
    this.setFeedback(outcome);
    this.refresh();
    this.restoreFocus(focusKey, false);
  }

  private runAction(run: () => HomesteadJournalActionOutcome): HomesteadJournalActionOutcome {
    try {
      const result = run();
      if (!result || typeof result !== 'object') {
        return { ok: false, message: '这一步没能完成，请再试一次。' };
      }
      return {
        ok: Boolean(result.ok),
        message: typeof result.message === 'string' ? result.message : '',
      };
    } catch (error) {
      console.warn('[HomesteadJournalUI] action failed', error);
      return { ok: false, message: '这一步没能完成，请稍后再试。' };
    }
  }

  private setFeedback(outcome: HomesteadJournalActionOutcome): void {
    const fallback = outcome.ok ? '做好啦。' : '这一步没能完成，请再试一次。';
    this.refreshErrorShown = false;
    this.feedback = {
      ok: Boolean(outcome.ok),
      message: safeText(outcome.message, fallback),
    };
    this.updateFeedbackDom();
  }

  private updateFeedbackDom(): void {
    const feedback = this.feedback;
    this.feedbackEl.hidden = !feedback;
    this.feedbackEl.classList.toggle('is-ok', Boolean(feedback?.ok));
    this.feedbackEl.classList.toggle('is-error', Boolean(feedback && !feedback.ok));
    if (!feedback) {
      this.feedbackEl.textContent = '';
      return;
    }
    const glyph = feedback.ok ? '✓' : '✕';
    this.feedbackEl.textContent = `${glyph} ${feedback.message}`;
  }

  /** 托盘开合只更新局部 DOM，不重绘整个页签（保持投喂按钮焦点与滚动位置）。 */
  private syncTrayDom(): void {
    const feedDone = this.isCareDone('feed');
    const open = Boolean(this.trayOpen && this.tab === 'companion' && !feedDone);
    this.trayOpen = open;
    const tray = this.bodyEl.querySelector<HTMLElement>('.homestead-food-tray');
    if (tray) tray.hidden = !open;
    const feedBtn = this.bodyEl.querySelector<HTMLButtonElement>('.homestead-care-btn[data-care="feed"]');
    if (feedBtn) feedBtn.setAttribute('aria-expanded', String(open));
  }

  private activeFocusKey(): string {
    const active = document.activeElement as HTMLElement | null;
    if (!active || !this.panelEl.contains(active)) return '';
    return typeof active.dataset?.focusKey === 'string' ? active.dataset.focusKey : '';
  }

  private restoreFocus(key: string, preferFeedToggle: boolean): void {
    if (key && !preferFeedToggle) {
      const safeKey = key.replace(/["\\\]]/g, '\\$&');
      const target = this.bodyEl.querySelector<HTMLElement>(`[data-focus-key="${safeKey}"]`);
      if (target && !(target instanceof HTMLButtonElement && target.disabled)) {
        try {
          target.focus({ preventScroll: true });
        } catch {
          target.focus();
        }
        return;
      }
    }
    if (preferFeedToggle) {
      const feed = this.bodyEl.querySelector<HTMLButtonElement>('.homestead-care-btn[data-care="feed"]:not(:disabled)');
      if (feed) {
        try {
          feed.focus({ preventScroll: true });
          return;
        } catch {
          /* fall through to body focus */
        }
      }
    }
    try {
      this.bodyEl.focus({ preventScroll: true });
    } catch {
      this.bodyEl.focus();
    }
  }

  // ---------------------------------------------------------------- toasts ---

  private pumpToasts(): void {
    while (this.activeToasts.length < TOAST_LIMIT && this.toastQueue.length > 0) {
      const entry = this.toastQueue.shift();
      if (entry) this.mountToast(entry);
    }
    this.syncToastRootState();
  }

  private mountToast(entry: ToastEntry): void {
    const el = document.createElement('div');
    el.className = 'homestead-toast';
    el.dataset.kind = entry.kind;

    const icon = document.createElement('span');
    icon.className = 'homestead-toast-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = TOAST_ICONS[entry.kind];

    const copy = document.createElement('div');
    copy.className = 'homestead-toast-copy';

    const title = document.createElement('b');
    title.className = 'homestead-toast-title';
    title.textContent = entry.title;
    copy.appendChild(title);

    if (entry.detail) {
      const detail = document.createElement('span');
      detail.className = 'homestead-toast-detail';
      detail.textContent = entry.detail;
      copy.appendChild(detail);
    }

    const progress = document.createElement('i');
    progress.className = 'homestead-toast-progress';
    progress.setAttribute('aria-hidden', 'true');

    el.append(icon, copy, progress);
    this.toastStackEl.appendChild(el);

    const record: ActiveToast = { el, entry, leaveTimer: 0, removeTimer: 0 };
    record.leaveTimer = window.setTimeout(() => {
      el.classList.add('is-leaving');
      record.removeTimer = window.setTimeout(() => {
        el.remove();
        const index = this.activeToasts.indexOf(record);
        if (index >= 0) this.activeToasts.splice(index, 1);
        this.pumpToasts();
      }, TOAST_LEAVE_MS);
    }, TOAST_DURATION_MS);
    this.activeToasts.push(record);
  }

  /**
   * 根节点默认隐藏；有 Toast 时用 `.has-toast` 让根节点（连同其中的 fixed toast stack）
   * 在关闭状态下也能显示，而 backdrop / panel 仍由 `.open` 单独控制可见性。
   */
  private syncToastRootState(): void {
    this.root.classList.toggle('has-toast', this.activeToasts.length > 0 || this.toastQueue.length > 0);
  }

  // ---------------------------------------------------------------- render ---

  private syncTabs(): void {
    const buttons = this.tabsEl.querySelectorAll<HTMLButtonElement>('button[data-htab]');
    buttons.forEach((button) => {
      const selected = button.dataset.htab === this.tab;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
      button.classList.toggle('active', selected);
    });
  }

  private renderView(mode: 'keep' | 'top'): boolean {
    let view: HomesteadJournalView;
    try {
      view = this.options.getView();
    } catch (error) {
      console.warn('[HomesteadJournalUI] getView failed', error);
      return false;
    }
    if (!view || typeof view !== 'object') {
      console.warn('[HomesteadJournalUI] getView returned an invalid view');
      return false;
    }

    const previousScroll = this.bodyEl.scrollTop;
    let headerHtml: string;
    let bodyHtml: string;
    try {
      headerHtml = this.buildHeaderHtml(view.header);
      bodyHtml = this.buildTabHtml(view);
    } catch (error) {
      console.warn('[HomesteadJournalUI] render failed', error);
      return false;
    }

    this.lastView = view;
    const feedDone = Array.isArray(view.companion?.care)
      && view.companion.care.some((entry) => entry.action === 'feed' && entry.done);
    this.trayOpen = Boolean(this.trayOpen && this.tab === 'companion' && !feedDone);

    this.headEl.innerHTML = headerHtml;
    this.bodyEl.innerHTML = bodyHtml;
    this.bodyEl.className = `homestead-body homestead-tab-${this.tab}`;
    if (mode === 'top') this.bodyEl.classList.add('homestead-enter');
    this.bodyEl.setAttribute('aria-labelledby', `homestead-tab-${this.tab}`);
    this.syncTabs();
    this.bindPortraitFallbacks();
    this.bodyEl.scrollTop = mode === 'top' ? 0 : previousScroll;
    return true;
  }

  private showViewError(): void {
    if (!this.headEl.firstElementChild) {
      this.headEl.innerHTML = this.buildHeaderHtml(undefined);
    }
    this.bodyEl.className = 'homestead-body homestead-tab-empty';
    this.bodyEl.setAttribute('aria-labelledby', `homestead-tab-${this.tab}`);
    this.bodyEl.innerHTML = `
      <div class="homestead-empty-state" role="alert">
        <span class="empty-icon" aria-hidden="true">🍂</span>
        <b>手札这一页暂时翻不开</b>
        <p>风把纸页吹乱了，稍后再打开看看。</p>
      </div>
    `;
    this.syncTabs();
    this.setFeedback({ ok: false, message: '手札暂时没能读到最新记录，请稍后再试。' });
  }

  private bindPortraitFallbacks(): void {
    const images = this.bodyEl.querySelectorAll<HTMLImageElement>('img.homestead-portrait');
    images.forEach((img) => {
      const wrap = img.closest<HTMLElement>('.today-portrait-wrap, .companion-portrait-stage');
      if (!wrap) return;
      if (img.complete && img.naturalWidth === 0) wrap.classList.add('portrait-missing');
      img.addEventListener('error', () => wrap.classList.add('portrait-missing'), { once: true });
    });
  }

  private buildTabHtml(view: HomesteadJournalView): string {
    switch (this.tab) {
      case 'companion':
        return this.buildCompanionHtml(view.companion);
      case 'soil':
        return this.buildSoilHtml(view.soil);
      case 'story':
        return this.buildStoryHtml(view.story);
      case 'overview':
      default:
        return this.buildOverviewHtml(view.overview);
    }
  }

  // -------------------------------------------------------------- 页眉 / 总览 ---

  private buildHeaderHtml(h: HomesteadHeaderView | undefined): string {
    const header = h ?? ({} as Partial<HomesteadHeaderView>);
    const name = safeText(header.companionName, COMPANION_NAME);
    const stage = safeText(header.companionStageLabel, '萌芽');
    const mood = safeText(header.companionMoodLabel, '');
    const companionLevel = Math.max(1, safeInt(header.companionLevel, 1));
    const estateLevel = Math.max(1, safeInt(header.estateLevel, 1));
    const estateTitle = safeText(header.estateTitle, '新芽邻人');
    const day = Math.max(1, safeInt(header.day, 1));
    const coins = safeInt(header.coins, 0);
    const spiritMeta = [`${name} Lv.${companionLevel}`, stage, mood].filter(Boolean).join(' · ');

    return `
      <div class="homestead-title-block">
        <span class="homestead-kicker">WINDISLE HOMESTEAD CHRONICLE</span>
        <h2 id="homestead-title">庄园手札</h2>
        <p class="homestead-subtitle">风土灵芽 · 庄园物语</p>
      </div>
      <div class="homestead-chips" aria-label="庄园摘要">
        <span class="homestead-chip homestead-chip-estate" title="庄园等级与称号">✦ Lv.${estateLevel} · ${escapeHtml(estateTitle)}</span>
        <span class="homestead-chip homestead-chip-coins" title="晴风币">🍃 <b>${coins}</b> 晴风币</span>
        <span class="homestead-chip homestead-chip-day">第 <b>${day}</b> 天</span>
      </div>
      <div class="homestead-head-status">
        <span class="homestead-chip homestead-chip-spirit">🌱 ${escapeHtml(spiritMeta)}</span>
        <span class="homestead-chip homestead-chip-estate-lv">🏡 庄园 Lv.${estateLevel}</span>
      </div>
      <button type="button" class="homestead-close" aria-label="关闭庄园手札" title="关闭庄园手札（Esc / J）">×</button>
    `;
  }

  private buildOverviewHtml(o: HomesteadOverviewView): string {
    if (!o) throw new Error('overview view missing');
    return `
      <div class="overview-main">
        ${this.buildEstateCard(o.level)}
        ${this.buildDailyCard(o.daily)}
        ${this.buildStatsCard(o.stats)}
        ${this.buildNextChapterCard(o.nextChapter)}
        ${this.buildBadgeStripCard(o.badges)}
      </div>
      <aside class="overview-aside">
        ${this.buildTodayCard(o.today)}
      </aside>
    `;
  }

  private buildEstateCard(level: HomesteadLevelSummaryView | undefined): string {
    if (!level) throw new Error('overview.level missing');
    const lvl = Math.max(1, safeInt(level.level, 1));
    const isMax = Boolean(level.isMax) || level.nextLevel === null;
    const nextLevel = typeof level.nextLevel === 'number' ? level.nextLevel : isMax ? null : lvl + 1;
    const title = safeText(level.title, '新芽邻人');
    const nextTitle = safeText(level.nextTitle, '');
    const xpInLevel = Math.max(0, safeInt(level.xpInLevel, 0));
    const xpNeeded = Math.max(0, safeInt(level.xpNeeded, 0));
    const xpTotal = Math.max(0, safeInt(level.xp, xpInLevel));
    const spanFallback = Math.max(1, xpInLevel + xpNeeded);
    const spanXp = finiteNumber(level.spanXp);
    const span = spanXp !== null && spanXp > 0 ? Math.trunc(spanXp) : spanFallback;
    const pct = isMax ? 100 : clampPercent01(level.progress01);
    const maxNote = safeText(level.maxLevelNote, `${title} · 已满级`);
    const rewardText = safeText(level.nextRewardText, '');
    const nextLine = isMax
      ? `<p class="estate-next is-max"><span aria-hidden="true">🎖</span> ${escapeHtml(maxNote)}</p>`
      : `<p class="estate-next">距 Lv.${nextLevel ?? lvl + 1}${nextTitle ? `「${escapeHtml(nextTitle)}」` : ''}还差 <b>${xpNeeded}</b> XP</p>`;

    return `
      <section class="homestead-card homestead-estate-card" aria-label="庄园名片">
        <div class="estate-headline">
          <span class="estate-level-badge" title="庄园等级">Lv.<b>${lvl}</b></span>
          <div class="estate-heading">
            <h3 class="estate-title">${escapeHtml(title)}</h3>
            <p class="estate-sub">晴风农庄 · 慢慢来的日子</p>
          </div>
        </div>
        <div class="estate-meter">
          <div class="meter-head">
            <span>庄园经验</span>
            <span class="meter-head-value">${isMax ? `已满级 · 累计 ${xpTotal} XP` : `<b>${xpInLevel}</b> / ${span} XP <small>累计 ${xpTotal}</small>`}</span>
          </div>
          <div class="meter-track xp" role="progressbar" aria-label="庄园等级经验" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${barWidth(pct)}"></i></div>
        </div>
        ${nextLine}
        ${rewardText ? `<p class="estate-reward"><span aria-hidden="true">🎁</span> ${escapeHtml(rewardText)}</p>` : ''}
      </section>
    `;
  }

  private buildDailyCard(dailyInput: HomesteadDailyTaskView[] | undefined): string {
    const daily = Array.isArray(dailyInput) ? dailyInput : [];
    const doneCount = daily.filter((item) => item && item.done).length;
    const items = daily
      .map((item) => {
        if (!item) return '';
        const done = Boolean(item.done);
        const label = safeText(item.label, '');
        const hint = safeText(item.hint, '');
        return `
          <li class="daily-item ${done ? 'done' : ''}">
            <span class="daily-mark" aria-hidden="true">${done ? '✓' : '○'}</span>
            <span class="daily-copy">
              <span class="daily-label">${escapeHtml(label)}<span class="homestead-sr">${done ? '（已完成）' : '（待完成）'}</span></span>
              ${hint ? `<small class="daily-hint">${escapeHtml(hint)}</small>` : ''}
            </span>
          </li>
        `;
      })
      .join('');

    return `
      <section class="homestead-card homestead-daily" aria-label="今天可以做的小事">
        <div class="card-head">
          <h3>今天可以做的小事</h3>
          <span class="card-count">${doneCount} / ${daily.length}</span>
        </div>
        ${items ? `<ul class="daily-list">${items}</ul>` : '<p class="homestead-empty-line">今天没有特别的待办，慢慢逛逛庄园吧。</p>'}
      </section>
    `;
  }

  private buildStatsCard(statsInput: HomesteadStatItemView[] | undefined): string {
    const stats = Array.isArray(statsInput) ? statsInput : [];
    const cells = stats
      .map((stat) => {
        if (!stat) return '';
        const label = safeText(stat.label, '');
        const icon = safeText(stat.icon, '');
        const numeric = finiteNumber(stat.value);
        const valueText = numeric !== null ? String(Math.round(numeric)) : escapeHtml(stat.value ?? '');
        return `
          <div class="stat-cell" title="${escapeHtml(`${label} ${valueText}`.trim())}">
            <span class="stat-label">${icon ? `<span class="stat-icon" aria-hidden="true">${escapeHtml(icon)}</span> ` : ''}${escapeHtml(label)}</span>
            <b class="stat-value">${valueText}</b>
          </div>
        `;
      })
      .join('');
    return `
      <section class="homestead-card homestead-stats" aria-label="农庄足迹">
        <div class="card-head">
          <h3>农庄足迹</h3>
          <span class="card-count">一点一滴，都算数</span>
        </div>
        ${cells ? `<div class="stat-grid">${cells}</div>` : '<p class="homestead-empty-line">足迹还是一张白纸，去田里写下第一笔吧。</p>'}
      </section>
    `;
  }

  private buildNextChapterCard(chapter: HomesteadNextChapterView | null | undefined): string {
    let content: string;
    if (!chapter) {
      content = '<p class="next-all-done"><span aria-hidden="true">🌾</span> 五章物语都已经写完啦。回物语页翻翻那些被认真收好的日子吧。</p>';
    } else {
      const index = safeInt(chapter.index, 1);
      const kicker = safeText(chapter.kicker, '');
      const title = safeText(chapter.title, '');
      const goals = Array.isArray(chapter.goals) ? chapter.goals : [];
      const rewardText = safeText(chapter.rewardText, '');
      content = `
        <div class="next-chapter-head">
          ${kicker ? `<span class="next-kicker">${escapeHtml(kicker)}</span>` : ''}
          <b class="next-chapter-title">${index > 0 ? `第${chapterNumeral(index)}章 · ` : ''}${escapeHtml(title)}</b>
        </div>
        ${goals.length ? `<ul class="goal-list next-goals">${goals.map((goal) => this.buildGoalRow(goal)).join('')}</ul>` : ''}
        ${rewardText ? `<p class="next-reward"><span aria-hidden="true">🎁</span> ${escapeHtml(rewardText)}</p>` : ''}
      `;
    }
    return `
      <section class="homestead-card homestead-next" aria-label="下一章">
        <div class="card-head">
          <h3>下一章</h3>
          <button type="button" class="link-btn" data-goto-tab="story" data-focus-key="goto-story">翻到物语 →</button>
        </div>
        ${content}
      </section>
    `;
  }

  private buildBadgeStripCard(badgesInput: HomesteadBadgeView[] | undefined): string {
    const badges = Array.isArray(badgesInput) ? badgesInput.slice(0, 11) : [];
    const earned = badges.filter((badge) => badge && badge.earned).length;
    const dots = badges
      .map((badge) => {
        if (!badge) return '';
        const name = safeText(badge.name, '徽章');
        const icon = safeText(badge.icon, '✦');
        const description = safeText(badge.description, '');
        const condition = safeText(badge.condition, '');
        const isEarned = Boolean(badge.earned);
        const tip = isEarned
          ? `${name} · 已获得${description ? ` —— ${description}` : ''}`
          : `${name} · 尚未获得${condition ? ` —— 条件：${condition}` : ''}`;
        return `<button type="button" class="homestead-badge-dot ${isEarned ? 'earned' : 'locked'}" data-goto-tab="story" title="${escapeHtml(tip)}" aria-label="${escapeHtml(`查看徽章：${name}，${isEarned ? '已获得' : '尚未获得'}，去物语页`)}"><span class="badge-dot-icon" aria-hidden="true">${isEarned ? escapeHtml(icon) : '○'}</span></button>`;
      })
      .join('');

    return `
      <section class="homestead-card homestead-badge-strip-card" aria-label="风土徽章">
        <div class="card-head">
          <h3>风土徽章</h3>
          <span class="card-count">已得 ${earned} / ${badges.length} · <button type="button" class="link-btn" data-goto-tab="story">点击去物语 →</button></span>
        </div>
        ${dots ? `<div class="homestead-badge-strip">${dots}</div>` : '<p class="homestead-empty-line">徽章墙还空着，第一枚会在认真生活的那天亮起来。</p>'}
      </section>
    `;
  }

  private buildTodayCard(today: HomesteadTodayCompanionView | undefined): string {
    if (!today) throw new Error('overview.today missing');
    const name = safeText(today.name, COMPANION_NAME);
    const level = Math.max(1, safeInt(today.level, 1));
    const stageLabel = safeText(today.stageLabel, '萌芽');
    const stageLine = safeText(today.stageLine, '');
    const quote = safeText(today.greeting, safeText(today.stageLine, '今天也一起慢慢走。'));
    const portraitUrl = resolvePortraitUrl(today.portraitUrl);
    const mood = clampPercent100(today.mood);
    const moodLabel = safeText(today.moodLabel, companionMoodLabel(mood));
    const tier: CompanionMoodTier = isMoodTier(today.moodTier) ? today.moodTier : companionMoodTier(mood);
    const satiety = clampPercent100(today.satiety);
    const satietyLabel = safeText(today.satietyLabel, satietyLabelFor(satiety));
    const alt = `${name} · ${stageLabel}阶段立绘`;

    return `
      <section class="homestead-card homestead-today-card" aria-label="今天的小穗">
        <div class="card-head">
          <h3>今天的小穗</h3>
          <span class="stage-tag">${escapeHtml(stageLabel)}</span>
        </div>
        <div class="today-portrait-wrap">
          <span class="portrait-fallback" aria-hidden="true">🌱</span>
          <img class="homestead-portrait today-portrait" src="${escapeHtml(portraitUrl)}" alt="${escapeHtml(alt)}" decoding="async" draggable="false" />
        </div>
        <div class="today-name-row">
          <b class="today-name">${escapeHtml(name)}</b>
          <span class="today-meta">Lv.${level} · ${escapeHtml(stageLabel)}</span>
        </div>
        <div class="today-meters">
          <div class="meter-line">
            <span class="meter-label">心情</span>
            <div class="meter-track mood tier-${tier}" role="progressbar" aria-label="小穗心情" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${mood}"><i style="width:${barWidth(mood)}"></i></div>
            <span class="meter-state">${escapeHtml(moodLabel)}</span>
          </div>
          <div class="meter-line">
            <span class="meter-label">饱食</span>
            <div class="meter-track satiety" role="progressbar" aria-label="小穗饱食" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${satiety}"><i style="width:${barWidth(satiety)}"></i></div>
            <span class="meter-state">${escapeHtml(satietyLabel)}</span>
          </div>
        </div>
        <blockquote class="today-quote">「${escapeHtml(quote || stageLine)}」</blockquote>
        <button type="button" class="homestead-primary-btn homestead-goto-companion" data-goto-tab="companion" data-focus-key="goto-companion">去陪小穗</button>
      </section>
    `;
  }

  // ------------------------------------------------------------------ 小穗 ---

  private buildCompanionHtml(c: HomesteadCompanionView): string {
    if (!c) throw new Error('companion view missing');
    const level = Math.max(1, safeInt(c.level, 1));
    const maxLevel = Math.max(level, safeInt(c.maxLevel, COMPANION_MAX_LEVEL));
    const fallbackStage = companionStageByLevel(level);
    const stageId: CompanionStageId = c.stageId ?? fallbackStage.id;
    const stageLabel = safeText(c.stageLabel, fallbackStage.label);
    const stageKicker = safeText(c.stageKicker, fallbackStage.kicker);
    const stageLine = safeText(c.stageLine, fallbackStage.line);
    const name = safeText(c.name, COMPANION_NAME);
    const portraitUrl = resolvePortraitUrl(safeText(c.portraitUrl, fallbackStage.portrait));
    const alt = `${name} · ${stageLabel}阶段立绘`;

    const mood = clampPercent100(c.mood);
    const moodLabel = safeText(c.moodLabel, companionMoodLabel(mood));
    const moodTier: CompanionMoodTier = isMoodTier(c.moodTier) ? c.moodTier : companionMoodTier(mood);
    const satiety = clampPercent100(c.satiety);
    const satietyLabel = safeText(c.satietyLabel, satietyLabelFor(satiety));
    const satietyTone = satiety >= 70 ? 'high' : satiety >= 35 ? 'mid' : 'low';

    const lp = c.levelProgress;
    const xpInLevel = Math.max(0, safeInt(lp?.xpInLevel, 0));
    const xpNeeded = Math.max(0, safeInt(lp?.xpNeeded, 0));
    const spanRaw = finiteNumber(lp?.spanXp);
    const span = spanRaw !== null && spanRaw > 0 ? Math.trunc(spanRaw) : Math.max(1, xpInLevel + xpNeeded);
    const isMax = Boolean(lp?.isMax);
    const xpPct = isMax ? 100 : clampPercent01(lp?.progress01);
    const nextLevel = typeof lp?.nextLevel === 'number' ? lp.nextLevel : isMax ? null : level + 1;
    const xpNote = isMax || nextLevel === null
      ? '已绽放到最盛 · 花冠'
      : `距 Lv.${nextLevel} 还差 ${xpNeeded} 经验`;

    const pathId: CompanionPathId | null = isCompanionPathId(c.pathId) ? c.pathId : null;
    const pathName = safeText(c.pathName, pathId ? '已选成长方向' : '尚未选择方向');
    const canChoosePath = Boolean(c.canChoosePath);

    const care = Array.isArray(c.care) ? c.care : [];
    const careDone = care.filter((entry) => entry && entry.done).length;
    const feedDone = care.some((entry) => entry && entry.action === 'feed' && entry.done);
    const trayOpen = Boolean(this.trayOpen && !feedDone);

    const foods = (Array.isArray(c.foods) ? c.foods : [])
      .filter((food) => food && safeInt(food.count, 0) > 0 && typeof food.itemId === 'string')
      .slice()
      .sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)));

    const paths = Array.isArray(c.paths) ? c.paths : [];
    const pathPromptHtml = canChoosePath && !pathId
      ? `<p class="homestead-path-hint"><span aria-hidden="true">🌿</span> ${escapeHtml(safeText(c.pathPrompt, '小穗已经抽出第一片风铃叶。选一条此刻最想同行的成长方向吧，之后也可以随时更换。'))}</p>`
      : '';

    const bonusPct = formatPercentNumber(c.harvestXpBonusPct, 10);

    return `
      <div class="companion-top">
        <section class="homestead-card companion-portrait-panel" aria-label="小穗的近况">
          <div class="companion-portrait-stage stage-${stageId}">
            <span class="portrait-fallback" aria-hidden="true">🌱</span>
            <img class="homestead-portrait companion-portrait" src="${escapeHtml(portraitUrl)}" alt="${escapeHtml(alt)}" decoding="async" draggable="false" />
          </div>
          <div class="companion-identity">
            <div class="companion-name-row">
              <h3 class="companion-name">${escapeHtml(name)}</h3>
              <span class="companion-lv" title="小穗等级上限 Lv.${maxLevel}">Lv.${level} · ${escapeHtml(stageLabel)}</span>
            </div>
            <p class="companion-kicker">${escapeHtml(stageKicker)}</p>
            <p class="companion-path-line">成长方向：<b class="path-name ${pathId ? 'has-path' : 'no-path'}">${escapeHtml(pathName)}</b></p>
            <div class="meter-block">
              <div class="meter-line">
                <span class="meter-label">心情</span>
                <div class="meter-track mood tier-${moodTier}" role="progressbar" aria-label="小穗心情" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${mood}"><i style="width:${barWidth(mood)}"></i></div>
                <span class="meter-value">${mood}<small>${escapeHtml(moodLabel)}</small></span>
              </div>
              <div class="meter-line">
                <span class="meter-label">饱食</span>
                <div class="meter-track satiety tone-${satietyTone}" role="progressbar" aria-label="小穗饱食" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${satiety}"><i style="width:${barWidth(satiety)}"></i></div>
                <span class="meter-value">${satiety}<small>${escapeHtml(satietyLabel)}</small></span>
              </div>
            </div>
            <blockquote class="stage-line">「${escapeHtml(stageLine)}」</blockquote>
            <div class="companion-xp">
              <div class="meter-head">
                <span>成长经验</span>
                <span class="meter-head-value">${isMax || nextLevel === null ? '已满级 · 花冠' : `<b>${xpInLevel}</b> / ${span} XP`}</span>
              </div>
              <div class="meter-track xp" role="progressbar" aria-label="小穗成长经验" aria-valuemin="0" aria-valuemax="${isMax || nextLevel === null ? 1 : span}" aria-valuenow="${isMax || nextLevel === null ? 1 : Math.min(xpInLevel, span)}"><i style="width:${barWidth(xpPct)}"></i></div>
              <p class="xp-note ${isMax || nextLevel === null ? 'is-max' : ''}">${escapeHtml(xpNote)}</p>
            </div>
          </div>
        </section>

        <section class="homestead-card companion-care-panel" aria-label="照料小穗">
          <div class="card-head">
            <h3>今天陪陪小穗</h3>
            <span class="card-count">今日照料 ${careDone} / ${care.length}</span>
          </div>
          <div class="care-buttons">${care.map((entry) => this.buildCareButton(entry, trayOpen)).join('')}</div>
          <div class="care-checklist" aria-label="今日照料清单">
            ${care.map((entry) => this.buildCareChip(entry)).join('')}
          </div>
          <div class="homestead-food-tray" id="homestead-food-tray" ${trayOpen ? '' : 'hidden'}>
            ${foods.length === 0
              ? '<p class="tray-empty">背包里还没有可投喂的农产，先去收获一些吧。</p>'
              : `<div class="tray-head"><b>挑一份农产喂给小穗</b><small>最爱的小穗经验 +${companionCareXp('feed', true)}</small></div>
                 <div class="tray-list">${foods.map((food) => this.buildFoodButton(food)).join('')}</div>`}
          </div>
        </section>
      </div>

      <section class="companion-bonuses" aria-label="此刻的陪伴加成">
        <div class="bonus-card dew">
          <span class="bonus-ico" aria-hidden="true">💧</span>
          <div><b>晨露使 · 清晨浇水</b><p>${escapeHtml(safeText(c.autoWaterText, '尚未选择晨露使方向'))}</p></div>
        </div>
        <div class="bonus-card harvest">
          <span class="bonus-ico" aria-hidden="true">🌾</span>
          <div><b>拾穗者 · 收获惊喜</b><p>${escapeHtml(safeText(c.harvestBonusText, '尚未选择拾穗者方向'))}</p></div>
        </div>
        <div class="bonus-card artisan">
          <span class="bonus-ico" aria-hidden="true">✨</span>
          <div><b>小匠星 · 手工加护</b><p>${escapeHtml(safeText(c.artisanBonusText, '尚未选择小匠星方向'))}</p></div>
        </div>
        <div class="bonus-card bond">
          <span class="bonus-ico" aria-hidden="true">🍃</span>
          <div><b>晨风相伴</b><p>收获获得的庄园经验 <strong>+${escapeHtml(bonusPct)}%</strong></p></div>
        </div>
      </section>

      <section class="companion-paths" aria-label="成长方向">
        <div class="section-head">
          <h3>成长方向</h3>
          <small>Lv.3 起可自由切换 · 选一条此刻最想同行的路</small>
        </div>
        ${pathPromptHtml}
        ${paths.length ? `<div class="path-grid">${paths.map((path) => this.buildPathCard(path, canChoosePath)).join('')}</div>` : '<p class="homestead-empty-line">成长方向还在晨雾里，等小穗抽叶后就能看清了。</p>'}
      </section>
    `;
  }

  private buildCareButton(item: HomesteadCareOptionView, trayOpen: boolean): string {
    if (!item) return '';
    const action: CompanionAction | null =
      item.action === 'pet' || item.action === 'play' || item.action === 'feed' ? item.action : null;
    if (!action) return '';
    const done = Boolean(item.done);
    const defaultIcon = action === 'pet' ? '🤚' : action === 'play' ? '🎈' : '🍓';
    const defaultLabel = action === 'pet' ? '轻抚' : action === 'play' ? '玩耍' : '投喂';
    const defaultXp = action === 'pet' ? '+8' : action === 'play' ? '+14' : '+18';
    const icon = safeText(item.icon, defaultIcon);
    const label = safeText(item.label, defaultLabel);
    const xpText = safeText(item.xpText, defaultXp);
    const isFeed = action === 'feed';
    const showArrow = isFeed && Boolean(item.showFeedArrow) && !done;
    const expanded = isFeed && trayOpen && !done;
    const tooltip = safeText(item.hint, safeText(item.effectsText, ''));
    const feedAttrs = isFeed ? ` aria-expanded="${expanded}" aria-controls="homestead-food-tray"` : '';
    const ariaLabel = done
      ? `${label} · 今日已完成`
      : `${label}，小穗经验 ${xpText}${tooltip ? `。${tooltip}` : ''}`;

    return `
      <button type="button" class="homestead-care-btn ${done ? 'done' : ''}" data-care="${action}" data-focus-key="care-${action}"${done ? ' disabled' : ''}${feedAttrs}${tooltip ? ` title="${escapeHtml(tooltip)}"` : ''} aria-label="${escapeHtml(ariaLabel)}">
        <span class="care-icon" aria-hidden="true">${done ? '✓' : escapeHtml(icon)}</span>
        <span class="care-copy">
          <span class="care-label">${escapeHtml(label)}</span>
          <span class="care-sub">${done ? '今日已完成 ✓' : escapeHtml(xpText)}</span>
        </span>
        ${showArrow ? '<span class="care-feed-arrow" aria-hidden="true">▾</span>' : ''}
      </button>
    `;
  }

  private buildCareChip(item: HomesteadCareOptionView): string {
    if (!item || (item.action !== 'pet' && item.action !== 'play' && item.action !== 'feed')) return '';
    const done = Boolean(item.done);
    const label = safeText(item.label, item.action === 'pet' ? '轻抚' : item.action === 'play' ? '玩耍' : '投喂');
    const icon = safeText(item.icon, item.action === 'pet' ? '🤚' : item.action === 'play' ? '🎈' : '🍓');
    return `<span class="check-chip ${done ? 'done' : ''}"><span aria-hidden="true">${done ? '✓' : escapeHtml(icon)}</span>${escapeHtml(label)}<span class="homestead-sr">${done ? '已完成' : '待完成'}</span></span>`;
  }

  private buildFoodButton(food: HomesteadFoodView): string {
    const meta = foodItemMeta(food.itemId);
    const icon = safeText(food.icon, meta?.icon ?? '🍓');
    const kind: HomesteadFoodKind = isFoodKind(food.kind) ? food.kind : (meta?.kind ?? 'crop');
    const kindLabel = safeText(food.kindLabel, kind === 'artisan' ? '手工' : kind === 'fish' ? '渔获' : '作物');
    const count = Math.max(0, safeInt(food.count, 0));
    const name = safeText(food.name, String(food.itemId));
    const favorite = Boolean(food.favorite);
    const tip = `投喂 ${name}（持有 ×${count}）${favorite ? ' · 小穗最爱，额外 +8 小穗经验' : ''}`;

    return `
      <button type="button" class="homestead-food ${favorite ? 'favorite' : ''}" data-feed="${escapeHtml(food.itemId)}" data-focus-key="feed-${escapeHtml(food.itemId)}" title="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}">
        <span class="food-icon" aria-hidden="true">${escapeHtml(icon)}</span>
        <span class="food-main">
          <span class="food-name">${escapeHtml(name)}${favorite ? ' <span class="food-fav">★ 最爱</span>' : ''}</span>
          <span class="food-meta">${escapeHtml(kindLabel)} · 持有 ×${count}</span>
        </span>
        <span class="food-action" aria-hidden="true">投喂</span>
      </button>
    `;
  }

  private buildPathCard(path: HomesteadPathCardView, canChoosePath: boolean): string {
    if (!path || !isCompanionPathId(path.id)) return '';
    const accent = safeColor(path.accent, '#6fa8b8');
    const soft = safeColor(path.soft, '#e3f2f5');
    const selected = Boolean(path.selected);
    const locked = Boolean(path.locked) || !canChoosePath;
    const disabled = selected || locked;
    const label = safeText(
      path.buttonLabel,
      selected ? '已选 · 当前方向' : locked ? '抽叶后可选（Lv.3）' : '选择这条路',
    );
    const name = safeText(path.name, '成长方向');
    const icon = safeText(path.icon, '✦');
    const tagline = safeText(path.tagline, '');
    const cheer = safeText(path.cheerNote, '');
    const skills = Array.isArray(path.skills) ? path.skills : [];
    const stateClass = selected ? 'selected' : locked ? 'locked' : 'available';
    const stateText = selected ? '（当前方向）' : locked ? '（尚未解锁）' : '';
    const skillsHtml = skills
      .map((skill) => {
        if (!skill) return '';
        const state: HomesteadSkillState = isSkillState(skill.state) ? skill.state : 'locked';
        const stateLabel = state === 'active' ? (selected ? '生效中' : '已解锁') : state === 'next' ? '下一级' : '未解锁';
        return `
          <li class="path-skill state-${state}">
            <span class="skill-level">Lv.${Math.max(1, safeInt(skill.level, 1))}</span>
            <span class="skill-copy">
              <b class="skill-name">${escapeHtml(safeText(skill.name, ''))}</b>
              <span class="skill-text">${escapeHtml(safeText(skill.text, ''))}</span>
            </span>
            <span class="skill-state">${stateLabel}</span>
          </li>
        `;
      })
      .join('');

    return `
      <article class="homestead-path-card ${stateClass}" data-path="${escapeHtml(path.id)}" style="--path-accent:${accent};--path-soft:${soft};" aria-label="${escapeHtml(`${name}${stateText}`)}">
        <header class="path-head">
          <span class="path-icon" aria-hidden="true">${escapeHtml(icon)}</span>
          <div class="path-title">
            <div class="path-name-row">
              <h4>${escapeHtml(name)}</h4>
              ${selected ? '<span class="path-current">当前方向</span>' : ''}
            </div>
            <p class="path-tagline">${escapeHtml(tagline)}</p>
          </div>
        </header>
        ${skillsHtml ? `<ul class="path-skills">${skillsHtml}</ul>` : ''}
        ${cheer ? `<p class="path-cheer"><span aria-hidden="true">✦</span> ${escapeHtml(cheer)}</p>` : ''}
        <button type="button" class="homestead-path-btn" data-path-action="${escapeHtml(path.id)}" data-focus-key="path-${escapeHtml(path.id)}" aria-pressed="${selected}"${disabled ? ' disabled' : ''}>${escapeHtml(label)}</button>
      </article>
    `;
  }

  // ------------------------------------------------------------------ 风土 ---

  private buildSoilHtml(s: HomesteadSoilView): string {
    if (!s) throw new Error('soil view missing');
    const summary = s.summary ?? ({ average: 0, rich: 0, tired: 0, rotations: 0 } as HomesteadSoilSummaryView);
    const tiles = Array.isArray(s.tiles) ? s.tiles : [];
    const average = finiteNumber(summary.average);
    const avgText = average === null ? '—' : String(Math.round(average));
    const rich = Math.max(0, safeInt(summary.rich, 0));
    const tired = Math.max(0, safeInt(summary.tired, 0));
    const rotations = Math.max(0, safeInt(summary.rotations, 0));

    const silverPct = Math.round(SOIL_RULES.silverCoinRate * 100);
    const goldPct = Math.round(SOIL_RULES.goldCoinRate * 100);
    const gradeOrder: HarvestQuality[] = ['normal', 'silver', 'gold'];
    const gradeRows = gradeOrder
      .map((grade) => {
        const meta = SOIL_GRADE_META[grade];
        const threshold =
          grade === 'normal'
            ? `评分 &lt; ${SOIL_RULES.silverScore}`
            : grade === 'silver'
              ? `评分 ≥ ${SOIL_RULES.silverScore}`
              : `评分 ≥ ${SOIL_RULES.goldScore} 或 稻草人祝福`;
        const bonusText = grade === 'normal' ? '无品级赏金' : `品级赏金 +${grade === 'silver' ? silverPct : goldPct}%`;
        const quantity = grade === 'gold' ? 2 : 1;
        return `
          <div class="grade-row ${grade}">
            <span class="grade-label"><span aria-hidden="true">${meta.icon}</span> ${escapeHtml(meta.label)}<small>${threshold}</small></span>
            <span class="grade-facts">
              <span>果实 ×${quantity}</span>
              <span>${bonusText}</span>
              <span>庄园经验 ×${qualityXpMultiplier(grade).toFixed(1)}</span>
              <span>小穗经验 +${companionXpForQuality(grade)}</span>
            </span>
          </div>
        `;
      })
      .join('');

    const careNights = Math.round(SOIL_RULES.maxCareScore / SOIL_RULES.careScorePerDay);
    const tilesHtml = tiles.length
      ? `<div class="soil-grid" role="list" aria-label="24 块风土田格">${tiles.map((tile, position) => this.buildSoilTile(tile, position)).join('')}</div>`
      : '<p class="homestead-empty-line">还没有读取到田块的风土记录，先去农庄看看吧。</p>';

    return `
      <div class="soil-summary" aria-label="风土摘要">
        <div class="soil-summary-card avg"><span>平均活力</span><b>${avgText}</b><small>24 块田的平均风土</small></div>
        <div class="soil-summary-card rich"><span>丰沃田</span><b>${rich}</b><small>块 · 活力 ≥ 88</small></div>
        <div class="soil-summary-card tired"><span>疲惫田</span><b>${tired}</b><small>块 · 活力 &lt; 60</small></div>
        <div class="soil-summary-card rot"><span>累计轮作</span><b>${rotations}</b><small>次换种收获</small></div>
      </div>

      <div class="soil-formula" role="note" aria-label="风土评分公式">
        <span class="soil-formula-main">🧮 风土评分 = 活力 + 换种 ${SOIL_RULES.rotationScoreBonus} + 细心照料（每夜 +${SOIL_RULES.careScorePerDay}，最多 +${SOIL_RULES.maxCareScore}）</span>
        <span class="soil-formula-thresholds">
          <span class="tier-pill gold">🌟 金穗 ≥ ${SOIL_RULES.goldScore}</span>
          <span class="tier-pill silver">✨ 银辉 ≥ ${SOIL_RULES.silverScore}</span>
          <span class="tier-pill straw">🌾 稻草人直接金穗</span>
        </span>
      </div>

      ${tilesHtml}

      <div class="soil-notes">
        <section class="homestead-card soil-tips" aria-label="三件小事">
          <h3><span aria-hidden="true">🌿</span> 三件小事，让土地慢慢呼吸</h3>
          <ul>
            <li>
              <span class="tip-num" aria-hidden="true">1</span>
              <p><b>换一种作物</b>：轮作评分 +${SOIL_RULES.rotationScoreBonus}；轮作收获后活力回补 +${SOIL_RULES.rotationVitalityGain}。</p>
            </li>
            <li>
              <span class="tip-num" aria-hidden="true">2</span>
              <p><b>让空田歇一歇</b>：已翻耕空田每天清晨 +${SOIL_RULES.restRecovery} 活力，未翻耕空田 +${SOIL_RULES.untilledRecovery}；庄园 Lv.5 / Lv.8 各再 +1。</p>
            </li>
            <li>
              <span class="tip-num" aria-hidden="true">3</span>
              <p><b>按时浇水</b>：作物浇水后真正生长过夜，每夜照料分 +${SOIL_RULES.careScorePerDay}（最多 +${SOIL_RULES.maxCareScore}，${careNights} 夜即满）。</p>
            </li>
          </ul>
        </section>
        <section class="homestead-card soil-grades" aria-label="为什么是金穗">
          <h3><span aria-hidden="true">🌾</span> 为什么是金穗？</h3>
          <div class="grade-table">${gradeRows}</div>
          <p class="grade-note">手札只做风土预览；实际播种、浇水与收获仍在农艺模式里完成。</p>
        </section>
      </div>
    `;
  }

  private buildSoilTile(tile: HomesteadSoilTileView, position: number): string {
    if (!tile) return '';
    const rawState = tile.state;
    const state: HomesteadSoilState = tile.locked
      ? 'locked'
      : rawState === 'rich' || rawState === 'balanced' || rawState === 'tired' || rawState === 'locked'
        ? rawState
        : 'balanced';
    const locked = state === 'locked' || Boolean(tile.locked);
    const cropId: CropId | null = tile.cropId ?? null;
    const hasCrop = !locked && cropId !== null;
    const vitality = clampPercent100(tile.vitality);
    const pct = clampPercent100(finiteNumber(tile.vitalityPct) ?? vitality);
    const numberLabel = safeText(tile.numberLabel, String(position + 1).padStart(2, '0'));
    const cropName = safeText(tile.cropName, locked ? '未开垦' : hasCrop ? '作物' : '休耕');
    const statusLabel = safeText(
      tile.statusLabel,
      locked ? '东侧梯田扩建后开放' : hasCrop ? '正在生长' : '已翻耕 · 休耕中',
    );
    const scoreRaw = finiteNumber(tile.score);
    const score = scoreRaw === null ? null : Math.round(scoreRaw);
    const gradeLabel = safeText(tile.gradeLabel, '');
    const golden = Boolean(tile.golden);
    const lastCropName = safeText(tile.lastCropName, '');
    const careDays = Math.max(0, safeInt(tile.careDays, 0));
    const stateWord = state === 'rich' ? '丰沃' : state === 'balanced' ? '平衡' : state === 'tired' ? '疲惫' : '未解锁';
    const glyph = locked ? '🔒' : hasCrop ? cropGlyph(cropId) : cropName.includes('草') ? '🌿' : '🌾';

    const emptyGradeNote = gradeLabel && gradeLabel !== '—' && gradeLabel !== '-' ? gradeLabel : '休耕养地中 · 暂不评分';
    const gradeText = hasCrop
      ? `评分 ${score ?? '—'} · ${gradeLabel || `预计${fallbackGradeLabel(score)}`}`
      : emptyGradeNote;

    const fallbackHint = locked
      ? `第 ${numberLabel} 号田 · ${cropName} · ${statusLabel}`
      : hasCrop
        ? `第 ${numberLabel} 号田 · ${cropName} · ${statusLabel} · 活力 ${vitality}${score !== null ? ` · 评分 ${score}` : ''}${gradeLabel ? ` · ${gradeLabel}` : ''}${golden ? ' · 稻草人祝福，必得金穗' : ''}`
        : `第 ${numberLabel} 号田 · ${cropName} · ${statusLabel} · 活力 ${vitality}`;
    const hint = safeText(tile.tileHint, fallbackHint);
    const footParts: string[] = [];
    if (lastCropName) footParts.push(`<span>上一季：${escapeHtml(lastCropName)}</span>`);
    if (careDays > 0) footParts.push(`<span>照料 ${careDays} 夜</span>`);

    return `
      <article class="soil-tile state-${state} ${hasCrop ? 'has-crop' : 'is-empty'} ${golden ? 'is-golden' : ''}" data-index="${safeInt(tile.index, position)}" style="--vitality:${barWidth(pct)};" title="${escapeHtml(hint)}" aria-label="${escapeHtml(hint)}">
        <div class="soil-tile-top">
          <span class="soil-index">${escapeHtml(numberLabel)}</span>
          <span class="soil-state-word">${stateWord}</span>
        </div>
        <div class="soil-crop-line">
          <span class="soil-crop-icon" aria-hidden="true">${glyph}</span>
          <b class="soil-crop-name">${escapeHtml(cropName)}</b>
        </div>
        ${locked
          ? `<p class="soil-lock-note">${escapeHtml(statusLabel)}</p>`
          : `<p class="soil-status">${escapeHtml(statusLabel)}</p>
             <div class="soil-vitality">
               <div class="soil-vitality-head"><span>活力</span><b>${vitality}</b></div>
               <div class="soil-vitality-track" role="progressbar" aria-label="第 ${escapeHtml(numberLabel)} 号田活力" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${vitality}"><i></i></div>
             </div>
             <p class="soil-grade-line">${escapeHtml(gradeText)}</p>
             ${golden ? '<p class="soil-golden-line"><span aria-hidden="true">🌟</span> 稻草人祝福 · 必得金穗</p>' : ''}
             ${footParts.length ? `<div class="soil-foot">${footParts.join('')}</div>` : ''}`}
      </article>
    `;
  }

  // ------------------------------------------------------------------ 物语 ---

  private buildStoryHtml(story: HomesteadStoryView): string {
    if (!story) throw new Error('story view missing');
    const chapters = Array.isArray(story.chapters) ? story.chapters : [];
    const badges = Array.isArray(story.badges) ? story.badges : [];
    const earned = badges.filter((badge) => badge && badge.earned).length;
    const chaptersHtml = chapters.length
      ? chapters.map((chapter) => this.buildChapterCard(chapter)).join('')
      : '<p class="homestead-empty-line">物语还没写下第一行，去田里收获第一份作物吧。</p>';
    const badgesHtml = badges.length
      ? badges.map((badge) => this.buildBadgeCard(badge)).join('')
      : '<p class="homestead-empty-line">徽章墙还空着，第一枚会在认真生活的那天亮起来。</p>';

    return `
      <section class="chapter-list" aria-label="庄园物语章节">
        ${chaptersHtml}
      </section>
      <section class="badge-wall-section" aria-label="风土徽章墙">
        <div class="section-head badge-wall-head">
          <h3><span aria-hidden="true">🏅</span> 风土徽章</h3>
          <span class="badge-wall-count"><b>${earned}</b> / ${badges.length}</span>
        </div>
        <p class="badge-wall-sub">徽章会随庄园的日子自动颁发；这里是它们安静落座的地方。</p>
        <div class="badge-grid">${badgesHtml}</div>
      </section>
    `;
  }

  private buildChapterCard(ch: HomesteadChapterView): string {
    if (!ch) return '';
    const state: HomesteadChapterState =
      ch.state === 'completed' || ch.state === 'current' || ch.state === 'upcoming' ? ch.state : 'upcoming';
    const statusLabel = state === 'completed' ? '已完成' : state === 'current' ? '正在书写' : '待续';
    const statusGlyph = state === 'completed' ? '✓' : state === 'current' ? '✎' : '…';
    const index = safeInt(ch.index, 0);
    const numLabel = index > 0 ? `第${chapterNumeral(index)}章` : '';
    const title = safeText(ch.title, '');
    const kicker = safeText(ch.kicker, '');
    const quote = safeText(ch.quote, '');
    const goals = Array.isArray(ch.goals) ? ch.goals : [];
    const seedLabels = (Array.isArray(ch.seedLabels) ? ch.seedLabels : []).filter(
      (label): label is string => typeof label === 'string' && label.trim().length > 0,
    );
    const rewardText = safeText(ch.rewardText, '');
    const badgeLabel = safeText(ch.badgeLabel, index === 5 ? '徽章：物语完篇' : '');
    const rewardPills = [
      rewardText ? `<span class="reward-main"><span aria-hidden="true">🎁</span> ${escapeHtml(rewardText)}</span>` : '',
      ...seedLabels.map((label) => `<span class="reward-pill seed"><span aria-hidden="true">🌱</span> ${escapeHtml(label)}</span>`),
      badgeLabel ? `<span class="reward-pill badge"><span aria-hidden="true">🏅</span> ${escapeHtml(badgeLabel)}</span>` : '',
    ].filter(Boolean).join('');
    const ariaLabel = [numLabel, title, statusLabel].filter(Boolean).join(' · ');

    return `
      <article class="chapter-card state-${state}" data-chapter="${escapeHtml(safeText(ch.id, ''))}" aria-label="${escapeHtml(ariaLabel)}">
        <header class="chapter-head">
          <div class="chapter-heading">
            ${kicker ? `<span class="chapter-kicker">${escapeHtml(kicker)}</span>` : ''}
            <h3 class="chapter-title">${numLabel ? `<span class="chapter-index">${escapeHtml(numLabel)}</span> · ` : ''}${escapeHtml(title)}</h3>
          </div>
          <span class="chapter-status"><span class="chapter-status-glyph" aria-hidden="true">${statusGlyph}</span>${statusLabel}</span>
          ${rewardPills ? `<div class="chapter-reward" aria-label="章节奖励">${rewardPills}</div>` : ''}
        </header>
        ${quote ? `<blockquote class="chapter-quote">「${escapeHtml(quote)}」</blockquote>` : ''}
        ${goals.length ? `<ul class="chapter-goals">${goals.map((goal) => this.buildGoalRow(goal)).join('')}</ul>` : ''}
      </article>
    `;
  }

  private buildBadgeCard(b: HomesteadBadgeView): string {
    if (!b) return '';
    const earned = Boolean(b.earned);
    const name = safeText(b.name, '徽章');
    const icon = safeText(b.icon, '✦');
    const description = safeText(b.description, '');
    const condition = safeText(b.condition, '');
    const detail = earned
      ? description || '这段庄园日子，已被好好收进徽章里。'
      : `条件：${condition || '继续认真过好庄园的每一天'}`;
    const tip = earned
      ? `${name} · 已获得${description ? ` —— ${description}` : ''}`
      : `${name} · 尚未获得${condition ? ` —— 条件：${condition}` : ''}`;

    return `
      <article class="badge-card ${earned ? 'earned' : 'locked'}" data-badge="${escapeHtml(safeText(b.id, ''))}" title="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}">
        <span class="badge-icon" aria-hidden="true">${escapeHtml(icon)}</span>
        <div class="badge-copy">
          <div class="badge-title-row">
            <h4>${escapeHtml(name)}</h4>
            <span class="badge-seal">${earned ? '已获得' : '尚未获得'}</span>
          </div>
          <p class="badge-detail">${escapeHtml(detail)}</p>
        </div>
      </article>
    `;
  }

  private buildGoalRow(goal: HomesteadGoalView): string {
    if (!goal) return '';
    const label = safeText(goal.label, '目标');
    const done = Boolean(goal.done);
    const target = Math.max(1, Math.round(finiteNumber(goal.target) ?? 0));
    const currentRaw = finiteNumber(goal.current);
    const current = Math.max(0, Math.round(currentRaw ?? 0));
    const pct = goalPercentValue(goal);
    const ariaNow = Math.min(current, target);

    return `
      <li class="goal-row ${done ? 'done' : ''}">
        <div class="goal-top">
          <span class="goal-label">${done ? '<span class="goal-check" aria-hidden="true">✓</span> ' : ''}${escapeHtml(label)}<span class="homestead-sr">${done ? '，已达标' : ''}</span></span>
          <span class="goal-count"><b>${current}</b> / ${target}</span>
        </div>
        <div class="goal-track" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${ariaNow}"><i style="width:${barWidth(pct)}"></i></div>
      </li>
    `;
  }
}

/** 预计品级文案兜底（仅当 builder 未给出 gradeLabel 时使用）。 */
function fallbackGradeLabel(score: number | null): string {
  if (score === null) return '普通';
  if (score >= SOIL_RULES.goldScore) return '金穗';
  if (score >= SOIL_RULES.silverScore) return '银辉';
  return '普通';
}
