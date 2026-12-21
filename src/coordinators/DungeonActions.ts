/**
 * v1.5「沉眠回廊」协调器：把 DungeonSystem 的只读状态组装为 UI ViewModel，
 * 承接界面动作、独占探索按键路由、维护世界入口提示与 HUD 入口。
 *
 * 边界：
 * - 不 import three；不生成 3D；全部 3D 由 DungeonRenderer / DungeonEntranceBuilder 负责。
 * - 不直接读写 localStorage；所有玩法改变都经 DungeonSystem 并触发 save.touch()。
 * - 键盘统一经 InputManager（handleInput / update 入参），不注册 window/document 全局监听。
 */
import {
  DUNGEON_DIRECTIONS,
  DUNGEON_KEYS_HELP,
  DUNGEON_LORES,
  DUNGEON_RANKS,
  DUNGEON_RELICS,
  DUNGEON_RUNE_IDS,
  DUNGEON_RULES,
  DUNGEON_TITLE,
  DUNGEON_TILE_META,
  DUNGEON_TOTAL_PROGRESS,
  DUNGEON_TRIAL_FAIL_LINES,
  DUNGEON_UPGRADES,
  DUNGEON_UPGRADE_TOTAL_LEVELS,
  DUNGEON_SUBTITLE,
  dungeonBoonDef,
  dungeonFloorDef,
  dungeonLoreDef,
  dungeonRelicDef,
  dungeonUpgradeLevel,
  emptyFlavorFor,
  getDungeonDescendRestore,
  getDungeonExplorationCount,
  getDungeonMaxLantern,
  getDungeonRank,
  getDungeonSandMultiplier,
  getDungeonUpgradeLevelSum,
  getDungeonNeighbor,
  nextDungeonUpgradeCost,
  type DungeonActionResult,
  type DungeonBoonId,
  type DungeonDirection,
  type DungeonDiscoveryEvent,
  type DungeonMoveResult,
  type DungeonRuneId,
  type DungeonRuneResult,
  type DungeonRunState,
  type DungeonRunSummary,
  type DungeonSaveData,
  type DungeonTileState,
  type DungeonUpgradeId,
} from '../config/v15Config';
import type { EventBus } from '../core/EventBus';
import type { InputManager } from '../core/InputManager';
import type { DungeonSystem } from '../gameplay/DungeonSystem';
import type { HudOverlay } from '../ui/HudOverlay';
import {
  DungeonExploreUI,
  dungeonLinksFromBits,
  type AltarView,
  type BoonChipView,
  type CurrentRoomView,
  type DungeonExploreActions,
  type DungeonExploreView,
  type EntryView,
  type ExploreMoveView,
  type ExploreTileView,
  type ExploringView,
  type StairsView,
  type SummaryRewardItemView,
  type SummaryView,
  type TrialView,
} from '../ui/DungeonExploreUI';
import {
  DungeonJournalUI,
  type DungeonJournalActionOutcome,
  type DungeonJournalOverviewView,
  type DungeonJournalTab,
  type DungeonJournalUpgradeView,
  type DungeonJournalView,
} from '../ui/DungeonJournalUI';
import type { SaveManager } from '../utils/SaveManager';

export interface DungeonActionsDeps {
  save: SaveManager;
  events: EventBus;
  hud: HudOverlay;
  dungeon: DungeonSystem;
}

type ActionsMode = 'closed' | 'entry' | 'exploring' | 'summary';

interface TrialFeedbackState {
  tileId: number;
  failures: number;
  message: string;
}

const DIR_KEY_CODES: Record<DungeonDirection, readonly string[]> = {
  north: ['KeyW', 'ArrowUp'],
  east: ['KeyD', 'ArrowRight'],
  south: ['KeyS', 'ArrowDown'],
  west: ['KeyA', 'ArrowLeft'],
};

const RUNE_KEY_CODES: Record<DungeonRuneId, readonly string[]> = {
  wave: ['Digit1', 'Numpad1'],
  moon: ['Digit2', 'Numpad2'],
  star: ['Digit3', 'Numpad3'],
};

const BOON_KEY_CODES: readonly (readonly string[])[] = [
  ['Digit1', 'Numpad1'],
  ['Digit2', 'Numpad2'],
  ['Digit3', 'Numpad3'],
];

function consumeAny(input: InputManager, codes: readonly string[]): boolean {
  for (const code of codes) {
    if (input.consume(code)) return true;
  }
  return false;
}

function isDirectionDown(input: InputManager, dir: DungeonDirection): boolean {
  return DIR_KEY_CODES[dir].some((code) => input.isDown(code));
}

function rankTitleForCount(count: number): string {
  let title = DUNGEON_RANKS[0].title;
  for (const rank of DUNGEON_RANKS) {
    if (count >= rank.min) title = rank.title;
  }
  return title;
}

export class DungeonActions {
  readonly explore: DungeonExploreUI;
  readonly journal: DungeonJournalUI;

  private readonly deps: DungeonActionsDeps;
  private readonly dungeon: DungeonSystem;
  private readonly promptEl: HTMLElement;
  private mode: ActionsMode = 'closed';
  private lastSummary: DungeonRunSummary | null = null;
  private lastMessage: string | null = null;
  private trialFeedback: TrialFeedbackState | null = null;
  private previousFocus: HTMLElement | null = null;
  private promptShown = false;

  // Held-direction repeat (single press is handled directly in handleInput).
  private holdDir: DungeonDirection | null = null;
  private holdElapsed = 0;
  private holdNextAt = 0.32;

  constructor(deps: DungeonActionsDeps) {
    this.deps = deps;
    this.dungeon = deps.dungeon;

    this.explore = new DungeonExploreUI({
      getView: () => this.buildExploreView(),
      actions: this.createExploreActions(),
    });
    this.journal = new DungeonJournalUI({
      getView: () => this.buildJournalView(),
      actions: {
        onBuyUpgrade: (id) => this.buyUpgrade(id),
        onClose: () => this.closeJournal(),
      },
    });

    this.promptEl = document.createElement('div');
    this.promptEl.className = 'dgn-world-prompt';
    this.promptEl.setAttribute('aria-hidden', 'true');
    this.promptEl.innerHTML = '<kbd>F</kbd><span>进入沉眠回廊 · 潮汐台地</span>';
    (document.getElementById('ui-root') ?? document.body).appendChild(this.promptEl);

    deps.hud.onDungeonRequest(() => this.handleHudRequest());
    this.refreshHud();
  }

  // -------------------------------------------------------------- getters ---

  get isOpen(): boolean {
    return this.mode !== 'closed' || this.journal.isOpen;
  }

  get isActive(): boolean {
    return this.isOpen;
  }

  get isExploring(): boolean {
    return this.mode === 'exploring';
  }

  get modeName(): ActionsMode | 'journal' {
    if (this.journal.isOpen) return 'journal';
    return this.mode;
  }

  get holdDirection(): DungeonDirection | null {
    return this.holdDir;
  }

  get currentSummary(): DungeonRunSummary | null {
    return this.lastSummary;
  }

  // --------------------------------------------------------------- entry ---

  /** 世界中靠近入口按 F 时由 GameplayCoordinator 调用。 */
  openEntry(): void {
    if (this.mode === 'exploring') return;
    this.previousFocus = this.captureFocus();
    this.holdDir = null;
    this.lastMessage = null;
    this.trialFeedback = null;
    this.mode = 'entry';
    this.explore.setMode('entry');
    this.refreshHud();
  }

  closeEntry(): void {
    if (this.mode !== 'entry') return;
    this.mode = 'closed';
    this.holdDir = null;
    this.lastMessage = null;
    this.explore.close();
    this.restoreFocusAfterClose();
    this.refreshHud();
  }

  /** 入场主按钮：无活动远征则开始新局，有则直接恢复。 */
  beginOrResume(): void {
    if (this.mode !== 'entry' && this.mode !== 'closed' && this.mode !== 'exploring') return;
    if (this.dungeon.activeRun) {
      this.resumeRun();
      return;
    }
    const result = this.dungeon.beginRun();
    if (!result.ok) {
      this.deps.hud.showHint(result.message, 3.6);
      return;
    }
    this.dungeon.markIntroSeen();
    this.mode = 'exploring';
    this.lastMessage = result.message;
    this.trialFeedback = null;
    this.holdDir = null;
    this.explore.setMode('exploring');
    this.refreshHud();
  }

  /** 读档后或 HUD 点击「继续远征」时恢复探索视图。 */
  resumeRun(): void {
    if (!this.dungeon.activeRun) return;
    const wasExploring = this.mode === 'exploring';
    this.mode = 'exploring';
    this.holdDir = null;
    this.lastMessage = null;
    this.trialFeedback = null;
    this.explore.setMode('exploring');
    this.refreshHud();
    if (!wasExploring) this.deps.events.emit('dungeon:sfx', { kind: 'enter' });
  }

  /** 标题关闭后调用：若存档有活动远征则直接恢复探索。 */
  beginJourney(): void {
    if (this.dungeon.activeRun && this.mode === 'closed') this.resumeRun();
    this.refreshHud();
  }

  /** HUD 回廊按钮：有活动远征则继续，否则打开回廊手记。 */
  private handleHudRequest(): void {
    if (this.journal.isOpen) return;
    if (this.dungeon.activeRun) {
      this.resumeRun();
      return;
    }
    this.openJournal('overview');
  }

  // ------------------------------------------------------------- movement ---

  private stopHold(): void {
    this.holdDir = null;
    this.holdElapsed = 0;
    this.holdNextAt = 0.32;
  }

  private canContinueHold(): boolean {
    if (this.mode !== 'exploring' || this.journal.isOpen || this.explore.hasModalOpen()) return false;
    const run = this.dungeon.activeRun;
    return run !== null && run.trial === null && run.pendingAltarTile === null;
  }

  /** 探索中执行一次方向移动；键盘、方向垫、地图与长按连走都走这里。 */
  moveDirection(dir: DungeonDirection): DungeonMoveResult | null {
    if (this.mode !== 'exploring' || this.explore.hasModalOpen()) return null;
    const beforeTrial = this.dungeon.activeRun?.trial?.tileId ?? null;
    const result = this.dungeon.move(dir);
    if (!result.ok) {
      this.setLastMessage(result.message);
      return result;
    }
    this.lastMessage = result.message;
    if (beforeTrial !== (this.dungeon.activeRun?.trial?.tileId ?? null)) this.trialFeedback = null;
    const run = this.dungeon.activeRun;
    this.explore.refresh();
    if (result.fresh && result.event && run) this.showDiscoveryIfAppropriate(result.event, run);
    this.refreshHud();
    if (!this.canContinueHold()) this.stopHold();
    return result;
  }

  private showDiscoveryIfAppropriate(event: DungeonDiscoveryEvent, run: DungeonRunState): void {
    const kind = event.kind;
    const isReward =
      kind === 'treasure' || kind === 'moss' || kind === 'lore' || kind === 'relic';
    const isExhaustedAltar = kind === 'altar' && run.pendingAltarTile === null;
    if (isReward || isExhaustedAltar) this.explore.showDiscovery(event);
  }

  // ---------------------------------------------------------------- altar ---

  chooseBoon(boonId: DungeonBoonId): DungeonActionResult | null {
    if (this.mode !== 'exploring') return null;
    const result = this.dungeon.chooseBoon(boonId);
    this.lastMessage = result.message;
    this.explore.refresh();
    this.refreshHud();
    return result;
  }

  skipAltar(): DungeonActionResult | null {
    if (this.mode !== 'exploring') return null;
    const result = this.dungeon.skipAltar();
    this.lastMessage = result.message;
    this.explore.refresh();
    this.refreshHud();
    return result;
  }

  // --------------------------------------------------------------- trial ---

  submitRune(rune: DungeonRuneId): DungeonRuneResult | null {
    if (this.mode !== 'exploring') return null;
    const before = this.dungeon.activeRun?.trial;
    const beforeFailures = before?.failures ?? 0;
    const tileId = before?.tileId ?? -1;
    const result = this.dungeon.submitRune(rune);
    if (!result.ok) {
      this.setLastMessage(result.message);
      return result;
    }
    this.lastMessage = result.message;
    if (result.correct === false) {
      this.trialFeedback = { tileId, failures: beforeFailures + 1, message: result.message };
    } else {
      this.trialFeedback = null;
    }
    if (result.finished && result.summary) {
      this.finishToSummary(result.summary);
      return result;
    }
    this.explore.refresh();
    this.refreshHud();
    return result;
  }

  skipTrial(): DungeonActionResult | null {
    if (this.mode !== 'exploring') return null;
    const result = this.dungeon.skipTrial();
    this.lastMessage = result.message;
    this.trialFeedback = null;
    this.explore.refresh();
    this.refreshHud();
    return result;
  }

  enterHeartTrial(): DungeonActionResult | null {
    if (this.mode !== 'exploring') return null;
    const result = this.dungeon.retryCurrentTrial();
    this.lastMessage = result.message;
    this.trialFeedback = null;
    this.explore.refresh();
    this.refreshHud();
    return result;
  }

  // ------------------------------------------------------------- stairs ---

  descend(): DungeonActionResult | null {
    if (this.mode !== 'exploring') return null;
    const result = this.dungeon.descend();
    if (!result.ok) {
      this.setLastMessage(result.message);
      return result;
    }
    this.lastMessage = result.message;
    this.trialFeedback = null;
    this.stopHold();
    this.explore.refresh();
    this.refreshHud();
    return result;
  }

  // ------------------------------------------------------------ summary ---

  private finishToSummary(summary: DungeonRunSummary): void {
    this.lastSummary = summary;
    this.trialFeedback = null;
    this.lastMessage = null;
    this.stopHold();
    this.mode = 'summary';
    if (this.explore.isExtractConfirmOpen) this.explore.closeExtractConfirm();
    this.explore.setMode('summary');
    this.refreshHud();
  }

  confirmExtract(): DungeonRunSummary | null {
    if (!this.dungeon.activeRun) return null;
    if (this.journal.isOpen) this.journal.close();
    const summary = this.dungeon.extract();
    if (!summary) return null;
    if (this.explore.isEventOpen) this.explore.closeEvent();
    this.finishToSummary(summary);
    return summary;
  }

  closeSummaryToWorld(): void {
    if (this.mode !== 'summary') return;
    this.mode = 'closed';
    this.lastSummary = null;
    this.lastMessage = null;
    this.trialFeedback = null;
    this.holdDir = null;
    this.explore.close();
    this.restoreFocusAfterClose();
    this.refreshHud();
  }

  // ------------------------------------------------------------- journal ---

  openJournal(tab?: DungeonJournalTab): void {
    if (this.mode === 'closed' && !this.journal.isOpen) this.previousFocus = this.captureFocus();
    this.journal.open(tab);
    this.refreshHud();
  }

  closeJournal(): void {
    if (!this.journal.isOpen) return;
    this.journal.close();
    if (this.explore.isOpen) this.explore.refresh();
    this.refreshHud();
    if (this.mode === 'closed') {
      this.restoreFocusAfterClose();
    } else {
      try {
        this.explore.root.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
  }

  // -------------------------------------------------------------- starmap ---

  buyUpgrade(id: DungeonUpgradeId): DungeonJournalActionOutcome {
    const result = this.dungeon.buyUpgrade(id);
    this.lastMessage = result.message;
    this.refreshHud();
    return { ok: result.ok, message: result.message };
  }

  // --------------------------------------------------------------- input ---

  private captureFocus(): HTMLElement | null {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    return active instanceof HTMLElement ? active : null;
  }

  private restoreFocusAfterClose(): void {
    const previous = this.previousFocus;
    this.previousFocus = null;
    const canRestore =
      previous &&
      previous.isConnected &&
      !this.explore.root.contains(previous) &&
      !this.journal.root.contains(previous);
    if (canRestore) {
      try {
        previous.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
      return;
    }
    const fallback =
      document.querySelector<HTMLElement>('.hud-dungeon-btn') ??
      document.querySelector<HTMLElement>('.hud-homestead-btn');
    try {
      fallback?.focus({ preventScroll: true });
    } catch {
      /* ignore */
    }
  }

  /**
   * 探索/入场/结算/手记打开期间的独占键盘路由。UICoordinator 只有在
   * this.isActive 时调用它，并在之后直接 return，避免任何热键穿透。
   */
  handleInput(input: InputManager): void {
    if (this.journal.isOpen) {
      if (input.consume('KeyK') || input.consume('Escape')) this.closeJournal();
      return;
    }

    if (this.mode === 'entry') {
      if (input.consume('Escape')) {
        this.closeEntry();
        return;
      }
      if (input.consume('KeyK')) {
        this.openJournal('overview');
        return;
      }
      if (consumeAny(input, ['KeyF', 'Enter', 'Space'])) this.beginOrResume();
      return;
    }

    if (this.mode === 'summary') {
      if (input.consume('KeyK')) {
        this.openJournal('overview');
        return;
      }
      if (consumeAny(input, ['KeyF', 'Enter', 'Space', 'Escape'])) this.closeSummaryToWorld();
      return;
    }

    if (this.mode !== 'exploring') return;

    if (this.explore.isEventOpen) {
      if (consumeAny(input, ['KeyF', 'Enter', 'Space', 'Escape'])) this.explore.closeEvent();
      return;
    }
    if (this.explore.isExtractConfirmOpen) {
      if (consumeAny(input, ['KeyF', 'Enter'])) {
        this.confirmExtract();
        return;
      }
      if (input.consume('Escape')) this.explore.closeExtractConfirm();
      return;
    }

    const run = this.dungeon.activeRun;
    if (!run) {
      this.mode = 'closed';
      this.explore.close();
      this.refreshHud();
      return;
    }

    if (run.trial) {
      if (input.consume('KeyR')) {
        this.explore.replayTrial();
        return;
      }
      if (input.consume('Escape')) {
        this.skipTrial();
        return;
      }
      if (this.explore.trialPhase === 'input') {
        for (const rune of DUNGEON_RUNE_IDS) {
          if (consumeAny(input, RUNE_KEY_CODES[rune])) {
            this.submitRune(rune);
            return;
          }
        }
      }
      return;
    }

    if (run.pendingAltarTile !== null) {
      if (input.consume('Escape')) {
        this.skipAltar();
        return;
      }
      for (let i = 0; i < BOON_KEY_CODES.length; i++) {
        if (consumeAny(input, BOON_KEY_CODES[i])) {
          const boonId = run.altarOptions[i];
          if (boonId) this.chooseBoon(boonId);
          return;
        }
      }
      return;
    }

    for (const dir of DUNGEON_DIRECTIONS) {
      if (consumeAny(input, DIR_KEY_CODES[dir])) {
        this.holdDir = dir;
        this.holdElapsed = 0;
        this.holdNextAt = 0.32;
        const result = this.moveDirection(dir);
        if (!result || !result.ok || !this.canContinueHold()) this.stopHold();
        return;
      }
    }

    if (input.consume('KeyK')) {
      this.stopHold();
      this.openJournal();
      return;
    }
    if (input.consume('Escape')) {
      this.stopHold();
      this.explore.openExtractConfirm();
      return;
    }

    const tile = this.dungeon.currentTile;
    if (tile?.type === 'stairs' && consumeAny(input, ['KeyF', 'Enter'])) {
      this.stopHold();
      this.descend();
      return;
    }
    if (tile?.type === 'heart' && !tile.resolved && consumeAny(input, ['KeyF', 'Enter'])) {
      this.stopHold();
      this.enterHeartTrial();
      return;
    }
  }

  /**
   * 每帧调用（由 UICoordinator.update 传入当前 input 与外部状态）。
   * - 处理按住方向键的连走；
   * - 控制世界入口 F 提示的显隐。
   */
  update(
    dt: number,
    input: InputManager,
    titleOpen: boolean,
    worldFrozen: boolean,
    nearEntrance: boolean,
  ): void {
    const showPrompt = !titleOpen && !worldFrozen && !this.isActive && nearEntrance;
    if (showPrompt !== this.promptShown) {
      this.promptShown = showPrompt;
      this.promptEl.classList.toggle('show', showPrompt);
      this.promptEl.setAttribute('aria-hidden', showPrompt ? 'false' : 'true');
    }

    if (this.holdDir) {
      if (!this.canContinueHold() || !isDirectionDown(input, this.holdDir)) {
        this.stopHold();
        return;
      }
      this.holdElapsed += Math.max(0, dt);
      if (this.holdElapsed + 1e-6 < this.holdNextAt) return;
      const dir = this.holdDir;
      const check = this.dungeon.canMove(dir);
      if (!check.ok) {
        this.stopHold();
        return;
      }
      this.holdNextAt += 0.18;
      const result = this.moveDirection(dir);
      if (!result || !result.ok || !this.canContinueHold()) this.stopHold();
    }
  }

  // ------------------------------------------------------------- viewmodel ---

  private createExploreActions(): DungeonExploreActions {
    return {
      onEntryPrimary: () => this.beginOrResume(),
      onEntryClose: () => this.closeEntry(),
      onOpenJournal: () => this.openJournal('overview'),
      onSummaryJournal: () => this.openJournal('overview'),
      onSummaryClose: () => this.closeSummaryToWorld(),
      onMove: (dir) => {
        this.moveDirection(dir);
      },
      onChooseBoon: (boonId) => {
        this.chooseBoon(boonId);
      },
      onSkipAltar: () => {
        this.skipAltar();
      },
      onSubmitRune: (rune) => {
        this.submitRune(rune);
      },
      onSkipTrial: () => {
        this.skipTrial();
      },
      onDescend: () => {
        this.descend();
      },
      onConfirmExtract: () => {
        this.confirmExtract();
      },
      onAskExtract: () => {
        this.explore.openExtractConfirm();
      },
      onEnterHeartTrial: () => {
        this.enterHeartTrial();
      },
      onEventClosed: () => {
        if (this.mode === 'exploring') this.explore.refresh();
        this.refreshHud();
      },
    };
  }

  private setLastMessage(message: string): void {
    this.lastMessage = message;
    if (this.explore.isOpen) this.explore.refresh();
    this.refreshHud();
  }

  private refreshHud(): void {
    const data = this.dungeon.data;
    const run = this.dungeon.activeRun;
    document.body.classList.toggle('dgn-active', this.isActive);
    this.deps.hud.setDungeonMode(this.isActive);
    this.deps.hud.setDungeonStatus(
      data.sand,
      data.relics.length,
      data.lore.length,
      run
        ? {
            floorIndex: run.floorIndex,
            lantern: run.lantern,
            lanternMax: run.lanternMax,
          }
        : null,
    );
  }

  private buildExploreView(): DungeonExploreView {
    if (this.mode === 'entry') {
      return { mode: 'entry', entry: this.buildEntryView() };
    }
    if (this.mode === 'exploring') {
      const exploring = this.buildExploringView();
      if (exploring) return { mode: 'exploring', exploring };
      return { mode: 'entry', entry: this.buildEntryView() };
    }
    if (this.mode === 'summary') {
      return { mode: 'summary', summary: this.lastSummary ? this.buildSummaryView(this.lastSummary) : null };
    }
    return { mode: 'entry', entry: this.buildEntryView() };
  }

  private buildEntryView(): EntryView {
    const data = this.dungeon.data;
    const run = this.dungeon.activeRun;
    const rank = getDungeonRank(data);
    return {
      lanternMax: getDungeonMaxLantern(data),
      sand: data.sand,
      relicCount: data.relics.length,
      relicTotal: DUNGEON_RELICS.length,
      loreCount: data.lore.length,
      loreTotal: DUNGEON_LORES.length,
      starLevels: getDungeonUpgradeLevelSum(data),
      starTotal: DUNGEON_UPGRADE_TOTAL_LEVELS,
      rules: [...DUNGEON_RULES],
      hasActiveRun: run !== null,
      activeRun: run
        ? {
            floorIndex: run.floorIndex,
            floorName: dungeonFloorDef(run.floorIndex).name,
            lantern: run.lantern,
            lanternMax: run.lanternMax,
            sand: run.sand,
          }
        : undefined,
      introSeen: data.introSeen,
      rankTitle: rank.title,
      title: DUNGEON_TITLE,
      subtitle: DUNGEON_SUBTITLE,
      keys: [...DUNGEON_KEYS_HELP],
    };
  }

  private buildExploringView(): ExploringView | null {
    const data = this.dungeon.data;
    const run = this.dungeon.activeRun;
    const floor = this.dungeon.currentFloor;
    if (!run || !floor) return null;
    const def = dungeonFloorDef(run.floorIndex);
    const currentId = run.playerTile;
    const currentTile = floor.tiles[currentId];

    const moves = {} as Record<DungeonDirection, ExploreMoveView>;
    for (const dir of DUNGEON_DIRECTIONS) {
      const check = this.dungeon.canMove(dir);
      const targetTileId = getDungeonNeighbor(currentId, dir);
      const targetTile = targetTileId !== null ? floor.tiles[targetTileId] : null;
      moves[dir] = {
        enabled: check.ok,
        reason: check.ok ? undefined : check.reason,
        targetTileId: targetTileId ?? undefined,
        cost: check.ok ? check.cost ?? 0 : targetTile ? (targetTile.visited ? 0 : 1) : 0,
      };
    }

    const tiles: ExploreTileView[] = floor.tiles.map((tile, id) => {
      const ping = floor.pings.find((entry) => entry.tileId === id && !tile.visited);
      const coords = { row: Math.floor(id / 7), col: id % 7 };
      const view: ExploreTileView = {
        id,
        type: tile.type,
        visited: tile.visited,
        discovered: tile.discovered,
        resolved: tile.resolved,
        pingType: ping ? ping.type : null,
        pingSource: ping ? ping.source : null,
        isCurrent: id === currentId,
        links: dungeonLinksFromBits(floor.links[id]),
        linkBits: floor.links[id],
        row: coords.row,
        col: coords.col,
      };
      for (const dir of DUNGEON_DIRECTIONS) {
        if (moves[dir].targetTileId === id) {
          view.moveDir = dir;
          view.moveEnabled = moves[dir].enabled;
          view.moveReason = moves[dir].reason;
          view.moveCost = moves[dir].cost;
          break;
        }
      }
      return view;
    });

    const current = this.buildCurrentRoomView(run, currentId, currentTile);

    let altar: AltarView | null = null;
    if (run.pendingAltarTile !== null && run.altarOptions.length > 0) {
      altar = {
        title: '回声祭坛 · 选一份只属于这趟的祝福',
        subtitle: '三选一 · 仅本趟生效 · 之后不会再遇到同一个',
        hint: '1 / 2 / 3 选择 · Esc 暂不选择',
        options: run.altarOptions.map((id) => {
          const boon = dungeonBoonDef(id);
          return {
            id: boon.id,
            name: boon.name,
            icon: boon.icon,
            tag: boon.tag,
            copy: boon.copy,
            effectSummary: boon.effectSummary,
          };
        }),
      };
    }

    let trial: TrialView | null = null;
    if (run.trial) {
      const isFinal = run.trial.isFinal;
      const fb =
        this.trialFeedback &&
        this.trialFeedback.tileId === run.trial.tileId &&
        this.trialFeedback.failures === run.trial.failures
          ? this.trialFeedback.message
          : run.trial.failures > 0
            ? DUNGEON_TRIAL_FAIL_LINES[(run.trial.failures - 1) % DUNGEON_TRIAL_FAIL_LINES.length]
            : undefined;
      trial = {
        tileId: run.trial.tileId,
        isFinal,
        title: isFinal ? '星井之心 · 最后一串回声' : '守门回声 · 记住符文的次序',
        label: '已记住',
        sequence: [...run.trial.sequence],
        progress: run.trial.progress,
        length: run.trial.sequence.length,
        failures: run.trial.failures,
        feedback: fb,
      };
    }

    let stairs: StairsView | null = null;
    if (!trial && run.pendingAltarTile === null) {
      if (currentTile.type === 'stairs' && run.floorIndex < 3) {
        const nextDef = dungeonFloorDef(run.floorIndex + 1);
        stairs = {
          type: 'stairs',
          floorIndex: run.floorIndex,
          nextFloorName: nextDef.name,
          restore: getDungeonDescendRestore(data, run.boons),
          canDescend: true,
          title: '潮汐阶梯 · 单程',
          body: '下面还有一层。石阶会托住你的灯焰。',
        };
      } else if (currentTile.type === 'heart' && !currentTile.resolved) {
        const heartName = def.heartName ?? '星井之心';
        stairs = {
          type: 'heart',
          floorIndex: run.floorIndex,
          nextFloorName: heartName,
          restore: 0,
          canDescend: true,
          title: '星井之心 · 最后一串回声',
          body: '井底的回声还在等你。静下心，再听一遍五枚星的低语。',
        };
      }
    }

    const boons: BoonChipView[] = run.boons.map((id) => {
      const boon = dungeonBoonDef(id);
      return { id, name: boon.name, icon: boon.icon, effectSummary: boon.effectSummary };
    });

    const multiplier = getDungeonSandMultiplier(data);
    return {
      floorIndex: run.floorIndex,
      floorName: def.name,
      floorSubtitle: def.subtitle,
      lantern: run.lantern,
      lanternMax: run.lanternMax,
      runSand: run.sand,
      boons,
      visitedCount: floor.tiles.filter((tile) => tile.visited).length,
      totalCells: floor.tiles.length,
      tiles,
      current,
      altar,
      trial,
      stairs,
      moves,
      windLine: this.lastMessage ?? current.statusLine,
      relicsFound: run.foundRelics.length,
      loreFound: run.foundLore.length,
      multiplier,
      multiplierText: `×${multiplier.toFixed(2)}`,
      multiplierNote: this.buildMultiplierNote(data),
    };
  }

  private buildCurrentRoomView(
    run: DungeonRunState,
    tileId: number,
    tile: DungeonTileState,
  ): CurrentRoomView {
    const def = dungeonFloorDef(run.floorIndex);
    const meta = DUNGEON_TILE_META[tile.type];
    let name = meta.label;
    let line = meta.summary;
    let statusLine = '尚未解决';
    let rewardLine: string | undefined;

    if (tile.type === 'start') {
      name = meta.label;
      line = meta.summary;
      statusLine = '起点 · 灯还亮着';
    } else if (tile.type === 'empty') {
      line = emptyFlavorFor(run.seed, run.floorIndex, tileId);
      statusLine = tile.resolved ? '已造访 · 空室' : '回声空室';
    } else if (tile.type === 'treasure') {
      if (tile.resolved) {
        line = '铜扣已经松开过，箱里只剩下一点暖光。';
        statusLine = '已打开 · 宝箱空空的，铜扣还暖';
        rewardLine = '奖励已收下 · 星潮砂已计入本趟';
      } else {
        line = meta.summary;
        statusLine = '尚未开启';
      }
    } else if (tile.type === 'moss') {
      if (tile.resolved) {
        line = '萤苔的微光已经收进灯里，石缝还留着一点柔光。';
        statusLine = '已采集 · 微光留在叶尖';
        rewardLine = '奖励已收下 · 灯焰已回复';
      } else {
        line = meta.summary;
        statusLine = '尚未采集';
      }
    } else if (tile.type === 'lore') {
      const lore = tile.loreId ? dungeonLoreDef(tile.loreId) : null;
      if (tile.resolved && lore) {
        name = `回声石碑 · ${lore.title}`;
        line = lore.whisper;
        statusLine = `已收录 · 手记里多了「${lore.title}」`;
        rewardLine = '星潮砂 +2 · 回声已收录';
      } else {
        line = meta.summary;
        statusLine = '尚未读取';
      }
    } else if (tile.type === 'relic') {
      const relic = tile.relicId ? dungeonRelicDef(tile.relicId) : null;
      if (tile.resolved && relic) {
        name = `遗珍展台 · ${relic.name}`;
        line = relic.lore;
        statusLine = `已寻回 · ${relic.name}`;
        rewardLine = '永久生效 · 已收入手记';
      } else {
        line = meta.summary;
        statusLine = '尚有遗珍在等待';
      }
    } else if (tile.type === 'altar') {
      if (tile.resolved) {
        name = '回声祭坛';
        line = '祭坛上的浮石已经安静下来。';
        statusLine = '祝福已收下 · 祭坛安静了';
      } else if (run.pendingAltarTile === tileId) {
        name = '回声祭坛';
        line = meta.summary;
        statusLine = '三枚浮石正在等你选择';
      } else {
        line = meta.summary;
        statusLine = '尚未选择祝福';
      }
    } else if (tile.type === 'guardian') {
      name = def.guardianName;
      if (tile.resolved) {
        line = '守门回声安静地亮着，它已经记住了你。';
        statusLine = '已通过 · 回声已记住你';
      } else if (run.trial?.tileId === tileId) {
        line = def.guardianIntro;
        statusLine = '试炼中 · 记住符文的次序';
      } else {
        line = def.guardianIntro;
        statusLine = '尚未通过 · 踏回此格可再试';
      }
    } else if (tile.type === 'heart') {
      name = def.heartName ?? meta.label;
      if (tile.resolved) {
        line = '星井之心安静地亮着，它已经记住了你。';
        statusLine = '星井之心已点亮';
      } else if (run.trial?.tileId === tileId) {
        line = def.heartIntro ?? meta.summary;
        statusLine = '终局试炼 · 五枚星的回声';
      } else {
        line = def.heartIntro ?? meta.summary;
        statusLine = '尚未通过 · 可再听一遍';
      }
    } else if (tile.type === 'stairs') {
      name = meta.label;
      line = meta.summary;
      statusLine = run.floorIndex < 3 ? '潮汐阶梯 · 可步入下一层' : '潮汐阶梯';
    }

    return {
      type: tile.type,
      name,
      icon: meta.icon,
      glyph: meta.glyph,
      line,
      statusLine,
      rewardLine,
    };
  }

  private buildMultiplierNote(data: DungeonSaveData): string {
    const parts: string[] = [];
    const satchelLevel = dungeonUpgradeLevel(data, 'satchel');
    if (satchelLevel > 0) parts.push(`星图「星砂锦囊」 +${satchelLevel * 10}%`);
    if (data.relics.includes('star_pouch')) parts.push('遗珍「星砂锦囊」 +15%');
    return parts.length > 0 ? parts.join(' · ') : '尚无返航加成 · 星图与遗珍可提高倍率';
  }

  private buildSummaryView(summary: DungeonRunSummary): SummaryView {
    const data = this.dungeon.data;
    const rankView = getDungeonRank(data);
    const rankNextText = rankView.nextTitle
      ? `距「${rankView.nextTitle}」还差 ${Math.max(0, (rankView.nextMin ?? DUNGEON_TOTAL_PROGRESS) - summary.explorationCount)} 格探索度`
      : '回廊探索度已圆满 · 所有遗珍、回声与星图都已点亮';
    const relicItems: SummaryRewardItemView[] = summary.newRelics.map((id) => {
      const def = dungeonRelicDef(id);
      return { id, name: def.name, icon: def.icon };
    });
    const loreItems: SummaryRewardItemView[] = summary.newLore.map((id) => {
      const def = dungeonLoreDef(id);
      return { id, name: def.title, icon: def.icon };
    });
    const cleared = summary.reason === 'cleared';
    return {
      title: cleared ? '星井之心 · 潮声记住了你' : '带着回声归航',
      kicker: 'TIDAL ECHOES · 远征结算',
      subtitle: cleared ? '第一层到星井，灯一直亮着。' : '潮水把你轻轻送回岸上。',
      reason: summary.reason,
      cleared: summary.cleared,
      floorIndex: summary.floorIndex,
      floorName: summary.floorName,
      chambersVisited: summary.chambersVisited,
      baseSand: summary.baseSand,
      multiplier: summary.multiplier,
      finalSand: summary.finalSand,
      sandTotal: summary.sandTotal,
      newRelics: relicItems,
      newLore: loreItems,
      explorationCount: summary.explorationCount,
      totalProgress: DUNGEON_TOTAL_PROGRESS,
      rank: summary.rank,
      rankNextText,
      newBestFloor: summary.newBestFloor,
      runId: summary.runId,
      day: summary.day,
      sandBefore: Math.max(0, summary.sandTotal - summary.finalSand),
      explorationBefore: summary.explorationBefore,
      multiplierText: `×${summary.multiplier.toFixed(2)}`,
      bonusText: this.buildMultiplierNote(data),
      rankBefore: rankTitleForCount(summary.explorationBefore),
    };
  }

  // ------------------------------------------------------------ journal VM ---

  private buildJournalView(): DungeonJournalView {
    const data = this.dungeon.data;
    const run = this.dungeon.activeRun;
    const rank = getDungeonRank(data);
    const explorationCount = getDungeonExplorationCount(data);
    const levels = getDungeonUpgradeLevelSum(data);
    const pct = DUNGEON_TOTAL_PROGRESS > 0 ? Math.round((explorationCount / DUNGEON_TOTAL_PROGRESS) * 100) : 0;
    const nextRankText = rank.nextTitle
      ? `距「${rank.nextTitle}」还差 ${Math.max(0, (rank.nextMin ?? DUNGEON_TOTAL_PROGRESS) - explorationCount)} 格探索度`
      : '回廊探索度已圆满 · 所有遗珍、回声与星图都已点亮';
    const inRun = run !== null && this.mode !== 'summary';

    const stats = data.stats;
    const overview: DungeonJournalOverviewView = {
      rank: rank.title,
      explorationCount,
      totalProgress: DUNGEON_TOTAL_PROGRESS,
      pct,
      nextRankText,
      rankMin: rank.min,
      stats: [
        { key: 'steps', label: '累计踏足', value: stats.steps, icon: '👣' },
        { key: 'runsCompleted', label: '完成远征', value: stats.runsCompleted, icon: '🧭' },
        { key: 'runsCleared', label: '通关次数', value: stats.runsCleared, icon: '🌟' },
        { key: 'bestFloor', label: '最深抵达', value: `${stats.bestFloor} / 3`, icon: '🗼' },
        { key: 'treasures', label: '开启宝箱', value: stats.treasures, icon: '🎁' },
        { key: 'guardians', label: '通过守卫', value: stats.guardians, icon: '🌀' },
        { key: 'altars', label: '祭坛祝福', value: stats.altars, icon: '🔮' },
        { key: 'moss', label: '采集萤苔', value: stats.moss, icon: '🍄' },
        { key: 'sandEarned', label: '累计星潮砂', value: stats.sandEarned, icon: '✦' },
      ],
      collections: [
        {
          id: 'relics',
          label: '遗珍',
          icon: '◆',
          current: data.relics.length,
          total: DUNGEON_RELICS.length,
          tab: 'relics',
          hint: '六件遗珍散落在三层回廊中。',
        },
        {
          id: 'lore',
          label: '回声',
          icon: '▤',
          current: data.lore.length,
          total: DUNGEON_LORES.length,
          tab: 'lore',
          hint: '九段回声连成古代观潮所的故事。',
        },
        {
          id: 'starmap',
          label: '星图',
          icon: '✧',
          current: levels,
          total: DUNGEON_UPGRADE_TOTAL_LEVELS,
          tab: 'starmap',
          hint: '用星潮砂点亮五条潮路。',
        },
      ],
      activeRun:
        inRun && run
          ? {
              floorIndex: run.floorIndex,
              floorName: dungeonFloorDef(run.floorIndex).name,
              lantern: run.lantern,
              lanternMax: run.lanternMax,
              runSand: run.sand,
              title: '远征进行中',
              hint: '回到入口或在 HUD 点按「远征中」即可继续；收灯归航后才可点亮星图。',
            }
          : null,
      nextStep: this.journalNextStep(data, explorationCount, levels, run),
      rules: [...DUNGEON_RULES],
      keys: [...DUNGEON_KEYS_HELP],
    };

    const relics = {
      items: DUNGEON_RELICS.map((def) => ({
        id: def.id,
        name: def.name,
        icon: def.icon,
        floor: def.floor,
        floorLabel: `第 ${def.floor} 层 · ${dungeonFloorDef(def.floor).name}`,
        earned: data.relics.includes(def.id),
        effect: def.effect,
        lore: def.lore,
        effectShort: def.effectShort,
      })),
      count: data.relics.length,
      total: DUNGEON_RELICS.length,
      intro: '六件遗珍散落在三层回廊中。找到它们，下一趟的光会不一样。',
    };

    const lore = {
      items: DUNGEON_LORES.map((def) => {
        const earned = data.lore.includes(def.id);
        return {
          id: def.id,
          floor: def.floor,
          floorLabel: `第 ${def.floor} 层 · ${dungeonFloorDef(def.floor).name}`,
          title: def.title,
          icon: def.icon,
          body: earned ? def.body : '',
          earned,
          whisper: earned ? def.whisper : undefined,
          order: def.order,
        };
      }),
      count: data.lore.length,
      total: DUNGEON_LORES.length,
      completeText:
        data.lore.length >= DUNGEON_LORES.length
          ? '九段回声已连成完整的故事。潮水会记得每一位提灯的人。'
          : undefined,
    };

    const tracks: DungeonJournalUpgradeView[] = DUNGEON_UPGRADES.map((def) => {
      const level = dungeonUpgradeLevel(data, def.id);
      const maxed = level >= def.maxLevel;
      const nextCost = nextDungeonUpgradeCost(data, def.id);
      const gap = nextCost !== null ? Math.max(0, nextCost - data.sand) : 0;
      let canBuy = false;
      let buttonLabel: string;
      let status: string;
      if (maxed) {
        buttonLabel = '已点亮 · 满级';
        status = '已点亮';
      } else if (inRun) {
        buttonLabel = '收灯归航后可点亮';
        status = '远征中不可用';
      } else if (gap > 0) {
        buttonLabel = `星潮砂不足（差 ${gap}）`;
        status = `还差 ${gap} 砂`;
      } else {
        canBuy = true;
        buttonLabel = `点亮 · ${nextCost} 砂`;
        status = '可点亮';
      }
      const currentText =
        level > 0
          ? `已生效：${def.levelEffects[level - 1] ?? def.description}`
          : '尚未点亮 · 用星潮砂换取长久的潮路';
      const nextText =
        nextCost !== null && level < def.maxLevel
          ? `下一级：${def.levelEffects[level] ?? def.description}`
          : '已满级';
      return {
        id: def.id,
        name: def.name,
        icon: def.icon,
        level,
        maxLevel: def.maxLevel,
        levelEffects: [...def.levelEffects],
        costs: [...def.costs],
        currentText,
        nextCost,
        nextText,
        canBuy,
        buttonLabel,
        status,
        accent: def.accent,
        description: def.description,
      };
    });

    return {
      header: {
        rankTitle: rank.title,
        sand: data.sand,
        explorationCount,
        totalProgress: DUNGEON_TOTAL_PROGRESS,
        starLevels: levels,
        starTotal: DUNGEON_UPGRADE_TOTAL_LEVELS,
        relicCount: data.relics.length,
        relicTotal: DUNGEON_RELICS.length,
        loreCount: data.lore.length,
        loreTotal: DUNGEON_LORES.length,
        inRun,
      },
      overview,
      relics,
      lore,
      starmap: {
        sand: data.sand,
        levels,
        totalLevels: DUNGEON_UPGRADE_TOTAL_LEVELS,
        inRun,
        tracks,
        hint: inRun ? '远征进行中 · 星图会在你收灯归航后生效' : '星潮砂来自回廊远征；返航后即可点亮星图。',
        completeText:
          levels >= DUNGEON_UPGRADE_TOTAL_LEVELS
            ? '星图已尽数点亮 · 愿每一次入廊都有新的光。'
            : undefined,
      },
    };
  }

  private journalNextStep(
    data: DungeonSaveData,
    explorationCount: number,
    levels: number,
    run: DungeonRunState | null,
  ): string {
    if (run) {
      return `远征进行中 · 第 ${run.floorIndex} 层。点按 HUD「远征中」或回到入口继续；收灯归航后星图才可点亮。`;
    }
    const missingRelic = DUNGEON_RELICS.find((def) => !data.relics.includes(def.id));
    if (missingRelic) {
      return `下一件值得期待的事：「${missingRelic.name}」还在第 ${missingRelic.floor} 层等你。${missingRelic.effectShort}。`;
    }
    if (data.lore.length < DUNGEON_LORES.length) {
      return `六件遗珍都已寻回。九段回声还差 ${DUNGEON_LORES.length - data.lore.length} 段，去三层石碑间慢慢听吧。`;
    }
    if (levels < DUNGEON_UPGRADE_TOTAL_LEVELS) {
      return `遗珍与回声都已齐全。打开「星图」，用星潮砂点亮尚未点亮的潮路，向 100% 探索度走去。`;
    }
    if (explorationCount >= DUNGEON_TOTAL_PROGRESS) {
      return '回廊探索度已圆满 · 潮声会记得每一位提灯的人。';
    }
    return '潮水正适合出发 · 林雾溪谷北侧的沉眠回廊在等你。';
  }

  // --------------------------------------------------------- debug helpers ---

  /** 仅由 DebugApi 的布置型验收辅助调用：刷新 HUD 与已打开的回廊界面。 */
  syncAfterDebug(): void {
    this.refreshHud();
    if (this.explore.isOpen) this.explore.refresh();
    if (this.journal.isOpen) this.journal.refresh();
  }

  /** 仅由 DebugApi 调用：直接开始一趟带种子的远征并打开探索界面。 */
  debugEnter(seed?: number): string {
    if (this.journal.isOpen) this.journal.close();
    if (this.dungeon.activeRun) {
      this.resumeRun();
      return 'exploring';
    }
    const result = this.dungeon.beginRun(seed);
    if (!result.ok) return `blocked: ${result.message}`;
    this.dungeon.markIntroSeen();
    this.mode = 'exploring';
    this.lastMessage = result.message;
    this.trialFeedback = null;
    this.holdDir = null;
    this.explore.setMode('exploring');
    this.refreshHud();
    return 'exploring';
  }
}
