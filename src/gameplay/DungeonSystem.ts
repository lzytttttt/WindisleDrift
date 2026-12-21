/**
 * v1.5 沉眠回廊的核心领域状态机。
 *
 * 边界：
 * - 纯 Node 可运行；不 import three / window / document / 任何 UI / World 模块。
 * - 只依赖 SaveManager（通过 save.data.dungeon 读写 + touch）、EventBus 与 v15Config 纯函数。
 * - 所有随机都由 run.seed / floorIndex / tileId 确定性派生，绝不调用非确定性随机。
 * - 每次状态变化由调用者 save.touch() 节流写盘；活动远征完整存于 save.data.dungeon.activeRun。
 */
import {
  DUNGEON_ALTAR_FALLBACK_SAND,
  DUNGEON_CELL_COUNT,
  DUNGEON_HEART_SAND,
  DUNGEON_KEEN_FALLBACK_SAND,
  DUNGEON_LORE_SAND,
  DUNGEON_MAX_LANTERN_CAP,
  DUNGEON_MAX_RUNS,
  DUNGEON_MAX_SAND,
  DUNGEON_MAX_STAT,
  DUNGEON_MOSS_LANTERN,
  DUNGEON_MOSS_WICK_BONUS,
  DUNGEON_RUNE_IDS,
  DUNGEON_STRIDE_RESTORE,
  DUNGEON_STRIDE_STEP,
  DUNGEON_TRIAL_FAIL_COST,
  DUNGEON_TRIAL_FAIL_LINES,
  DUNGEON_TILE_META,
  altarBoonOptions,
  deriveDungeonRunSeed,
  dungeonBoonDef,
  dungeonFloorDef,
  dungeonLoreDef,
  dungeonRelicDef,
  dungeonRuneSequence,
  emptyFlavorFor,
  floodDistances,
  generateDungeonRun,
  getDungeonDescendRestore,
  getDungeonExplorationCount,
  getDungeonMaxLantern,
  getDungeonRank,
  getDungeonSandMultiplier,
  getDungeonUpgradeLevelSum,
  getDungeonNeighbor,
  hasDungeonProgress,
  isDungeonBoonId,
  isDungeonDirection,
  isDungeonUpgradeId,
  tileHasLink,
  type DungeonActionResult,
  type DungeonBoonId,
  type DungeonDirection,
  type DungeonDiscoveryEvent,
  type DungeonFloorDef,
  type DungeonFloorIndex,
  type DungeonFloorState,
  DUNGEON_LORE_IDS,
  DUNGEON_RELIC_IDS,
  type DungeonMoveResult,
  type DungeonPingSource,
  type DungeonRuneId,
  type DungeonRuneResult,
  type DungeonRunState,
  type DungeonRunSummary,
  type DungeonSaveData,
  type DungeonSfxKind,
  type DungeonTileState,
  type DungeonTileType,
  type DungeonTrialState,
  type DungeonUpgradeId,
  dungeonUpgradeDef,
  dungeonUpgradeLevel,
} from '../config/v15Config';
import type { EventBus } from '../core/EventBus';
import type { SaveManager } from '../utils/SaveManager';

export interface DungeonSystemDeps {
  save: SaveManager;
  events: EventBus;
}

interface MoveCheckOk {
  ok: true;
  targetTileId: number;
  fresh: boolean;
  cost: number;
}

interface MoveCheckFail {
  ok: false;
  reasonCode: 'no-run' | 'locked' | 'wall' | 'no-lantern';
  message: string;
}

type MoveCheck = MoveCheckOk | MoveCheckFail;

function isFloorIndex(value: number): value is DungeonFloorIndex {
  return value === 1 || value === 2 || value === 3;
}

function eventBase(
  tile: DungeonTileState,
  tileId: number,
  fresh: boolean,
  title: string,
  line: string,
  sandGained = 0,
  lanternGained = 0,
): DungeonDiscoveryEvent {
  return {
    kind:
      tile.type === 'heart'
        ? 'heart'
        : tile.type === 'guardian'
          ? 'guardian'
          : tile.type === 'stairs'
            ? 'stairs'
            : tile.type === 'altar'
              ? 'altar'
              : tile.type === 'start'
                ? 'start'
                : tile.type === 'empty'
                  ? 'empty'
                  : tile.type,
    tileId,
    type: tile.type,
    title,
    line,
    sandGained,
    lanternGained,
    fresh,
  };
}

export class DungeonSystem {
  private readonly save: SaveManager;
  private readonly events: EventBus;

  constructor(deps: DungeonSystemDeps) {
    this.save = deps.save;
    this.events = deps.events;
  }

  // --------------------------------------------------------------- getters ---

  get data(): DungeonSaveData {
    return this.save.data.dungeon;
  }

  get activeRun(): DungeonRunState | null {
    return this.data.activeRun;
  }

  get inRun(): boolean {
    return this.activeRun !== null;
  }

  get currentFloor(): DungeonFloorState | null {
    const run = this.activeRun;
    if (!run) return null;
    return run.floors[run.floorIndex - 1] ?? null;
  }

  get currentTileId(): number {
    return this.activeRun?.playerTile ?? -1;
  }

  get currentTile(): DungeonTileState | null {
    const run = this.activeRun;
    const floor = this.currentFloor;
    if (!run || !floor) return null;
    return floor.tiles[run.playerTile] ?? null;
  }

  private touch(): void {
    this.save.touch();
  }

  private emitSfx(kind: DungeonSfxKind): void {
    this.events.emit('dungeon:sfx', { kind });
  }

  // ---------------------------------------------------------- run lifecycle ---

  beginRun(seed?: number): DungeonActionResult & { lanternMax?: number; runId?: number } {
    const data = this.data;
    if (data.activeRun) {
      return {
        ok: false,
        message: '潮汐还记得你未结束的远征，请继续探索或先收灯归航。',
      };
    }
    const day = Math.max(1, Math.floor(Number.isFinite(this.save.data.farm.day) ? this.save.data.farm.day : 1));
    const nextId = Math.min(DUNGEON_MAX_RUNS, data.runsStarted + 1);
    if (nextId <= data.runsStarted) {
      return { ok: false, message: '潮声已经太满，暂时无法开启新的远征。' };
    }
    const runSeed =
      seed !== undefined && Number.isFinite(seed)
        ? seed >>> 0
        : deriveDungeonRunSeed(day, nextId);
    const relicPool = DUNGEON_RELIC_IDS.filter((id) => !data.relics.includes(id));
    const lorePool = DUNGEON_LORE_IDS.filter((id) => !data.lore.includes(id));
    const floors = generateDungeonRun(runSeed, day, nextId, relicPool, lorePool);
    const lanternMax = getDungeonMaxLantern(data);
    const explorationAtStart = getDungeonExplorationCount(data);
    const run: DungeonRunState = {
      id: nextId,
      seed: runSeed,
      day,
      bestFloorAtStart: data.stats.bestFloor,
      explorationAtStart,
      floorIndex: 1,
      floors,
      playerTile: floors[0].startTile,
      lantern: lanternMax,
      lanternMax,
      sand: 0,
      boons: [],
      strideCounter: 0,
      mossWickUsed: false,
      trial: null,
      pendingAltarTile: null,
      altarOptions: [],
      foundRelics: [],
      foundLore: [],
      visitedCount: 0,
    };
    data.runsStarted = nextId;
    data.activeRun = run;
    data.stats.bestFloor = Math.max(data.stats.bestFloor, 1);
    this.prepareFloor(run, floors[0]);
    this.touch();
    this.events.emit('dungeon:run-started', {
      day,
      id: nextId,
      seed: runSeed,
      lanternMax,
    });
    this.emitSfx('enter');
    return {
      ok: true,
      message: `点灯入廊 · 第 1 层 ${dungeonFloorDef(1).name}`,
      lanternMax,
      runId: nextId,
    };
  }

  // ----------------------------------------------------------------- movement ---

  private checkMove(run: DungeonRunState, direction: DungeonDirection): MoveCheck {
    if (!isDungeonDirection(direction)) {
      return { ok: false, reasonCode: 'wall', message: '石墙挡住了去路 · 换一个方向看看' };
    }
    if (run.trial) {
      return { ok: false, reasonCode: 'locked', message: '先完成或暂离回声试炼' };
    }
    if (run.pendingAltarTile !== null) {
      return { ok: false, reasonCode: 'locked', message: '先选一份祭坛的祝福，或按 Esc 暂不选择' };
    }
    const floor = run.floors[run.floorIndex - 1];
    if (!tileHasLink(floor.links, run.playerTile, direction)) {
      return { ok: false, reasonCode: 'wall', message: '石墙挡住了去路 · 换一个方向看看' };
    }
    const target = getDungeonNeighbor(run.playerTile, direction);
    if (target === null) {
      return { ok: false, reasonCode: 'wall', message: '石墙挡住了去路 · 换一个方向看看' };
    }
    const fresh = !floor.tiles[target].visited;
    const cost = fresh ? 1 : 0;
    if (fresh && run.lantern <= 0) {
      return {
        ok: false,
        reasonCode: 'no-lantern',
        message: '灯焰已尽 · 无法探入未知石室，可原路返回或收灯归航',
      };
    }
    return { ok: true, targetTileId: target, fresh, cost };
  }

  canMove(direction: DungeonDirection): {
    ok: boolean;
    reason?: string;
    targetTileId?: number;
    cost?: number;
  } {
    const run = this.activeRun;
    if (!run) return { ok: false, reason: '尚未点灯入廊' };
    const check = this.checkMove(run, direction);
    if (!check.ok) return { ok: false, reason: check.message };
    return { ok: true, targetTileId: check.targetTileId, cost: check.cost };
  }

  move(direction: DungeonDirection): DungeonMoveResult {
    const run = this.activeRun;
    if (!run) {
      return { ok: false, moved: false, message: '尚未点灯入廊', reasonCode: 'no-run' };
    }
    const check = this.checkMove(run, direction);
    if (!check.ok) {
      return {
        ok: false,
        moved: false,
        message: check.message,
        reasonCode: check.reasonCode,
      };
    }
    const floor = run.floors[run.floorIndex - 1];
    const tile = floor.tiles[check.targetTileId];
    const fresh = check.fresh;
    let strideGained = 0;
    if (fresh) {
      run.lantern = Math.max(0, run.lantern - 1);
      tile.discovered = true;
      tile.visited = true;
      run.visitedCount++;
      this.data.stats.steps = Math.min(DUNGEON_MAX_STAT, this.data.stats.steps + 1);
      if (run.boons.includes('lantern_stride')) {
        run.strideCounter++;
        if (run.strideCounter >= DUNGEON_STRIDE_STEP) {
          run.strideCounter -= DUNGEON_STRIDE_STEP;
          const before = run.lantern;
          run.lantern = Math.min(run.lanternMax, run.lantern + DUNGEON_STRIDE_RESTORE);
          strideGained = run.lantern - before;
        }
      }
    }
    run.playerTile = check.targetTileId;
    const event = this.resolveTile(run, floor, check.targetTileId, fresh);
    if (strideGained > 0) event.line += ` 灯行者 · 灯焰 +${strideGained}。`;
    this.touch();
    this.events.emit('dungeon:step', {
      floorIndex: run.floorIndex,
      tileId: check.targetTileId,
      type: tile.type,
      fresh,
      spent: fresh ? 1 : 0,
      lantern: run.lantern,
      message: event.line,
    });
    this.emitSfx('step');
    return {
      ok: true,
      moved: true,
      message: event.line,
      fresh,
      cost: fresh ? 1 : 0,
      targetTileId: check.targetTileId,
      event,
    };
  }

  private resolveTile(
    run: DungeonRunState,
    floor: DungeonFloorState,
    tileId: number,
    fresh: boolean,
  ): DungeonDiscoveryEvent {
    const tile = floor.tiles[tileId];
    const meta = DUNGEON_TILE_META[tile.type];
    const def = dungeonFloorDef(run.floorIndex);
    const data = this.data;

    switch (tile.type) {
      case 'start': {
        return eventBase(tile, tileId, fresh, meta.label, meta.summary);
      }
      case 'empty': {
        let gained = 0;
        let line = emptyFlavorFor(run.seed, run.floorIndex, tileId);
        if (!tile.resolved) {
          tile.resolved = true;
          if (run.boons.includes('sand_grace')) {
            gained = 1;
            run.sand = Math.min(DUNGEON_MAX_SAND, run.sand + 1);
            line += ' 潮汐慷慨 · 星潮砂 +1。';
          }
        }
        const event = eventBase(tile, tileId, fresh, meta.label, line, gained, 0);
        if (fresh) this.events.emit('dungeon:discovery', event);
        return event;
      }
      case 'treasure': {
        if (tile.resolved) {
          return eventBase(tile, tileId, fresh, meta.label, '宝箱已经空了，铜扣上还留着一点暖光。');
        }
        let gained = def.treasureSand;
        if (data.relics.includes('echo_key')) gained += 1;
        if (run.boons.includes('echo_bounty')) gained += 2;
        gained = Math.min(DUNGEON_MAX_SAND, gained);
        run.sand = Math.min(DUNGEON_MAX_SAND, run.sand + gained);
        data.stats.treasures = Math.min(DUNGEON_MAX_STAT, data.stats.treasures + 1);
        tile.resolved = true;
        this.removePing(floor, tileId);
        const event = eventBase(
          tile,
          tileId,
          fresh,
          '打开一只潮纹宝箱',
          `铜扣松开，里面躺着 ${gained} 粒星潮砂。`,
          gained,
          0,
        );
        if (fresh) this.events.emit('dungeon:discovery', event);
        this.emitSfx('treasure');
        return event;
      }
      case 'moss': {
        if (tile.resolved) {
          return eventBase(tile, tileId, fresh, meta.label, '萤苔已经采过了，石缝里还留着一点柔光。');
        }
        const before = run.lantern;
        run.lantern = Math.min(run.lanternMax, run.lantern + DUNGEON_MOSS_LANTERN);
        if (data.relics.includes('moss_wick') && !run.mossWickUsed) {
          run.mossWickUsed = true;
          run.lantern = Math.min(run.lanternMax, run.lantern + DUNGEON_MOSS_WICK_BONUS);
        }
        const gained = run.lantern - before;
        tile.resolved = true;
        data.stats.moss = Math.min(DUNGEON_MAX_STAT, data.stats.moss + 1);
        this.removePing(floor, tileId);
        const line =
          gained > 0
            ? `萤苔的微光沿着灯芯爬上来，灯焰 +${gained}。`
            : '灯焰已经满满当当，萤苔把柔光留在叶尖。';
        const event = eventBase(tile, tileId, fresh, '采下一簇微光萤苔', line, 0, gained);
        if (fresh) this.events.emit('dungeon:discovery', event);
        this.emitSfx('moss');
        return event;
      }
      case 'lore': {
        if (!tile.resolved && tile.loreId) {
          const lore = dungeonLoreDef(tile.loreId);
          if (!data.lore.includes(tile.loreId)) data.lore.push(tile.loreId);
          if (!run.foundLore.includes(tile.loreId)) run.foundLore.push(tile.loreId);
          tile.resolved = true;
          run.sand = Math.min(DUNGEON_MAX_SAND, run.sand + DUNGEON_LORE_SAND);
          this.removePing(floor, tileId);
          const event = eventBase(
            tile,
            tileId,
            fresh,
            `回声石碑 · ${lore.title}`,
            lore.whisper,
            DUNGEON_LORE_SAND,
            0,
          );
          event.loreId = tile.loreId;
          if (fresh) this.events.emit('dungeon:discovery', event);
          this.events.emit('dungeon:lore-found', { loreId: tile.loreId, title: lore.title });
          this.emitSfx('lore');
          return event;
        }
        return eventBase(tile, tileId, fresh, meta.label, '石碑安静地亮着，字迹已经被你收进手记。');
      }
      case 'relic': {
        if (!tile.resolved && tile.relicId) {
          const relic = dungeonRelicDef(tile.relicId);
          if (!data.relics.includes(tile.relicId)) data.relics.push(tile.relicId);
          if (!run.foundRelics.includes(tile.relicId)) run.foundRelics.push(tile.relicId);
          let lanternGained = 0;
          if (tile.relicId === 'tide_conch') {
            run.lanternMax = Math.min(DUNGEON_MAX_LANTERN_CAP, run.lanternMax + 2);
            const before = run.lantern;
            run.lantern = Math.min(run.lanternMax, run.lantern + 2);
            lanternGained = run.lantern - before;
          } else if (tile.relicId === 'root_compass') {
            this.pingCompass(floor, 'compass');
          }
          tile.resolved = true;
          this.removePing(floor, tileId);
          const event = eventBase(
            tile,
            tileId,
            fresh,
            `寻回遗珍 · ${relic.name}`,
            `${relic.effectShort}。${relic.lore}`,
            0,
            lanternGained,
          );
          event.relicId = tile.relicId;
          if (fresh) this.events.emit('dungeon:discovery', event);
          this.events.emit('dungeon:relic-found', { relicId: tile.relicId, name: relic.name });
          this.emitSfx('relic');
          return event;
        }
        return eventBase(tile, tileId, fresh, meta.label, '石台空了，遗珍的微光已经跟着你。');
      }
      case 'altar': {
        if (tile.resolved) {
          return eventBase(tile, tileId, fresh, meta.label, '祭坛上的浮石已经安静下来。');
        }
        if (run.pendingAltarTile === tileId) {
          return eventBase(tile, tileId, fresh, meta.label, '三枚浮石仍在等你选一份祝福。');
        }
        const options = altarBoonOptions(run.seed, run.floorIndex, tileId, run.boons);
        if (options.length === 0) {
          run.sand = Math.min(DUNGEON_MAX_SAND, run.sand + DUNGEON_ALTAR_FALLBACK_SAND);
          tile.resolved = true;
          data.stats.altars = Math.min(DUNGEON_MAX_STAT, data.stats.altars + 1);
          this.removePing(floor, tileId);
          const event = eventBase(
            tile,
            tileId,
            fresh,
            '回声祭坛 · 灯火已尽',
            `所有祝福都已被你带在身上，祭坛留下 ${DUNGEON_ALTAR_FALLBACK_SAND} 星潮砂。`,
            DUNGEON_ALTAR_FALLBACK_SAND,
            0,
          );
          if (fresh) this.events.emit('dungeon:discovery', event);
          this.emitSfx('altar');
          return event;
        }
        run.pendingAltarTile = tileId;
        run.altarOptions = options;
        this.events.emit('dungeon:altar-opened', { tileId, options });
        return eventBase(tile, tileId, fresh, meta.label, '三枚浮石缓缓旋转，等你选一份只属于这趟的祝福。');
      }
      case 'guardian':
      case 'heart': {
        const isFinal = tile.type === 'heart';
        if (tile.resolved) {
          return eventBase(
            tile,
            tileId,
            fresh,
            isFinal ? def.heartName ?? '星井之心' : def.guardianName,
            isFinal ? '星井之心安静地亮着，它已经记住了你。' : '守门回声安静地亮着，它已经记住了你。',
          );
        }
        const length = isFinal
          ? Math.max(2, def.heartSequenceLength || 5)
          : Math.max(2, def.guardianSequenceLength);
        const sequence = dungeonRuneSequence(run.seed, run.floorIndex, tileId, length);
        run.trial = {
          tileId,
          sequence,
          progress: 0,
          isFinal,
          failures: 0,
        };
        const title = isFinal ? def.heartName ?? '星井之心' : def.guardianName;
        const intro = isFinal ? def.heartIntro ?? meta.summary : def.guardianIntro;
        this.events.emit('dungeon:trial-started', { tileId, sequence, isFinal, intro, title });
        this.emitSfx('trial_start');
        return eventBase(tile, tileId, fresh, title, intro);
      }
      case 'stairs': {
        return eventBase(tile, tileId, fresh, meta.label, meta.summary);
      }
      default: {
        return eventBase(tile, tileId, fresh, meta.label, meta.summary);
      }
    }
  }

  // -------------------------------------------------------------- boon/altar ---

  chooseBoon(boonId: DungeonBoonId): DungeonActionResult {
    const run = this.activeRun;
    if (!run) return { ok: false, message: '尚未点灯入廊' };
    if (run.pendingAltarTile === null) return { ok: false, message: '这里没有等待选择的回声祭坛' };
    if (!isDungeonBoonId(boonId) || !run.altarOptions.includes(boonId) || run.boons.includes(boonId)) {
      return { ok: false, message: '这份祝福不在此刻的祭坛上' };
    }
    const data = this.data;
    const floor = run.floors[run.floorIndex - 1];
    const tileId = run.pendingAltarTile;
    const boon = dungeonBoonDef(boonId);
    let suffix = boon.effectSummary;

    if (boonId === 'ember_heart') {
      run.lanternMax = Math.min(DUNGEON_MAX_LANTERN_CAP, run.lanternMax + 2);
      run.lantern = Math.min(run.lanternMax, run.lantern + 2);
    } else if (boonId === 'keen_sense') {
      const found = this.pingKeenSense(floor);
      if (found === 0) {
        run.sand = Math.min(DUNGEON_MAX_SAND, run.sand + DUNGEON_KEEN_FALLBACK_SAND);
        suffix = `本层已无可标目标 · 星潮砂 +${DUNGEON_KEEN_FALLBACK_SAND}`;
      } else {
        suffix = '已标出本层最近的宝箱与萤苔';
      }
    } else if (boonId === 'lantern_stride') {
      run.strideCounter = 0;
    }

    run.boons.push(boonId);
    run.pendingAltarTile = null;
    run.altarOptions = [];
    const tile = floor.tiles[tileId];
    tile.resolved = true;
    data.stats.altars = Math.min(DUNGEON_MAX_STAT, data.stats.altars + 1);
    this.removePing(floor, tileId);
    this.touch();
    this.events.emit('dungeon:boon-chosen', {
      boonId,
      name: boon.name,
      tileId,
      effectSummary: suffix,
    });
    this.emitSfx('altar');
    return { ok: true, message: `回声祝福 · ${boon.name} · ${suffix}` };
  }

  skipAltar(): DungeonActionResult {
    const run = this.activeRun;
    if (!run) return { ok: false, message: '尚未点灯入廊' };
    if (run.pendingAltarTile === null) return { ok: false, message: '这里没有等待选择的祭坛' };
    const tileId = run.pendingAltarTile;
    run.pendingAltarTile = null;
    run.altarOptions = [];
    this.touch();
    this.events.emit('dungeon:altar-skipped', { tileId });
    return { ok: true, message: '暂不选择 · 祭坛会在这里等你回来' };
  }

  // ------------------------------------------------------------- guardian ---

  skipTrial(): DungeonActionResult {
    const run = this.activeRun;
    if (!run) return { ok: false, message: '尚未点灯入廊' };
    if (!run.trial) return { ok: false, message: '此刻没有正在进行的回声试炼' };
    const tileId = run.trial.tileId;
    run.trial = null;
    this.touch();
    this.events.emit('dungeon:trial-skipped', { tileId });
    return { ok: true, message: '暂离试炼 · 回声留在原处，随时可以回来' };
  }

  /** 重新开始当前石室尚未解决的守门/星井之心试炼（用于暂离后留在原地再听一遍）。 */
  retryCurrentTrial(): DungeonActionResult {
    const run = this.activeRun;
    if (!run) return { ok: false, message: '尚未点灯入廊' };
    if (run.trial) return { ok: false, message: '回声试炼已经在进行中' };
    if (run.pendingAltarTile !== null) return { ok: false, message: '先选完祭坛的祝福，或暂不选择' };
    const floor = run.floors[run.floorIndex - 1];
    const tile = floor.tiles[run.playerTile];
    if ((tile.type !== 'guardian' && tile.type !== 'heart') || tile.resolved) {
      return { ok: false, message: '这里没有等待回应的守门回声' };
    }
    const def = dungeonFloorDef(run.floorIndex);
    const isFinal = tile.type === 'heart';
    const length = isFinal
      ? Math.max(2, def.heartSequenceLength || 5)
      : Math.max(2, def.guardianSequenceLength);
    const sequence = dungeonRuneSequence(run.seed, run.floorIndex, run.playerTile, length);
    run.trial = { tileId: run.playerTile, sequence, progress: 0, isFinal, failures: 0 };
    const title = isFinal ? def.heartName ?? '星井之心' : def.guardianName;
    const intro = isFinal ? def.heartIntro ?? DUNGEON_TILE_META.heart.summary : def.guardianIntro;
    this.touch();
    this.events.emit('dungeon:trial-started', { tileId: run.playerTile, sequence, isFinal, intro, title });
    this.emitSfx('trial_start');
    return { ok: true, message: intro };
  }

  submitRune(rune: DungeonRuneId): DungeonRuneResult {
    const run = this.activeRun;
    if (!run) return { ok: false, message: '尚未点灯入廊' };
    const trial = run.trial;
    if (!trial) return { ok: false, message: '此刻没有正在进行的回声试炼' };
    if (!(DUNGEON_RUNE_IDS as readonly string[]).includes(rune)) {
      return { ok: false, message: '这不是回廊里的符文' };
    }
    const def = dungeonFloorDef(run.floorIndex);
    const length = trial.sequence.length;
    const expected = trial.sequence[trial.progress];
    if (rune === expected) {
      trial.progress++;
      const solved = trial.progress >= length;
      this.events.emit('dungeon:trial-progress', {
        tileId: trial.tileId,
        rune,
        correct: true,
        progress: trial.progress,
        length,
        lantern: run.lantern,
        failures: trial.failures,
      });
      if (!solved) {
        this.touch();
        this.emitSfx('trial_hit');
        return {
          ok: true,
          correct: true,
          solved: false,
          progress: trial.progress,
          length,
          lantern: run.lantern,
          message: `回声对上了 · ${trial.progress} / ${length}`,
        };
      }
      return this.solveTrial(run, trial, def);
    }

    // Wrong rune: lose at most 1 lantern (never below zero), reset progress, replay.
    trial.failures++;
    trial.progress = 0;
    const before = run.lantern;
    run.lantern = Math.max(0, run.lantern - DUNGEON_TRIAL_FAIL_COST);
    const lost = before - run.lantern;
    const template = DUNGEON_TRIAL_FAIL_LINES[(trial.failures - 1) % DUNGEON_TRIAL_FAIL_LINES.length];
    const line =
      lost > 0
        ? template.replace('灯焰 −1', `灯焰 −${lost}`)
        : '潮声晃了一下 · 灯焰已经见底，再听一遍吧。';
    this.touch();
    this.events.emit('dungeon:trial-progress', {
      tileId: trial.tileId,
      rune,
      correct: false,
      progress: trial.progress,
      length,
      lantern: run.lantern,
      failures: trial.failures,
    });
    this.emitSfx('trial_miss');
    return {
      ok: true,
      correct: false,
      solved: false,
      progress: trial.progress,
      length,
      lantern: run.lantern,
      message: line,
    };
  }

  private solveTrial(
    run: DungeonRunState,
    trial: DungeonTrialState,
    def: DungeonFloorDef,
  ): DungeonRuneResult {
    const data = this.data;
    const floor = run.floors[run.floorIndex - 1];
    const tile = floor.tiles[trial.tileId];
    const sequence = [...trial.sequence];
    const isFinal = trial.isFinal;
    tile.resolved = true;
    run.trial = null;

    let reward = isFinal ? DUNGEON_HEART_SAND : def.guardianSand;
    if (data.relics.includes('keeper_bell')) reward += 3;
    if (run.boons.includes('echo_bounty')) reward += 2;
    reward = Math.min(DUNGEON_MAX_SAND, reward);
    run.sand = Math.min(DUNGEON_MAX_SAND, run.sand + reward);
    data.stats.guardians = Math.min(DUNGEON_MAX_STAT, data.stats.guardians + 1);
    this.removePing(floor, trial.tileId);

    const title = isFinal ? def.heartName ?? '星井之心' : def.guardianName;
    const passLine = isFinal ? def.heartPass ?? '星井之心，记住你了。' : def.guardianPass;
    const message = `${passLine} 星潮砂 +${reward}。`;
    this.events.emit('dungeon:trial-solved', {
      tileId: trial.tileId,
      isFinal,
      sequence,
      sandGained: reward,
      message,
      title,
    });
    this.emitSfx('trial_win');

    if (isFinal) {
      const summary = this.completeRun('cleared');
      if (summary) {
        return {
          ok: true,
          correct: true,
          solved: true,
          finished: true,
          summary,
          progress: sequence.length,
          length: sequence.length,
          lantern: 0,
          message: `${title} · 潮声记住了你`,
        };
      }
    }

    this.touch();
    return {
      ok: true,
      correct: true,
      solved: true,
      finished: false,
      progress: sequence.length,
      length: sequence.length,
      lantern: run.lantern,
      message,
    };
  }

  // ------------------------------------------------------------------ stairs ---

  descend(): DungeonActionResult {
    const run = this.activeRun;
    if (!run) return { ok: false, message: '尚未点灯入廊' };
    if (run.trial) return { ok: false, message: '先完成或暂离当前的试炼' };
    if (run.pendingAltarTile !== null) return { ok: false, message: '先选完祭坛的祝福，或暂不选择' };
    const floor = run.floors[run.floorIndex - 1];
    const tile = floor.tiles[run.playerTile];
    if (tile.type !== 'stairs' || run.floorIndex >= 3) {
      return { ok: false, message: '只有站在潮汐阶梯上，才能步入下一层' };
    }
    const nextIndex = (run.floorIndex + 1) as DungeonFloorIndex;
    if (!isFloorIndex(nextIndex)) return { ok: false, message: '潮水在深处打了个旋，无法继续向下' };
    const nextDef = dungeonFloorDef(nextIndex);
    const nextFloor = run.floors[nextIndex - 1];
    const before = run.lantern;
    const potential = getDungeonDescendRestore(this.data, run.boons);
    run.lantern = Math.min(run.lanternMax, run.lantern + potential);
    const restored = run.lantern - before;
    run.floorIndex = nextIndex;
    run.playerTile = nextFloor.startTile;
    run.trial = null;
    run.pendingAltarTile = null;
    run.altarOptions = [];
    run.mossWickUsed = false;
    this.data.stats.bestFloor = Math.max(this.data.stats.bestFloor, nextIndex);
    this.prepareFloor(run, nextFloor);
    this.touch();
    this.events.emit('dungeon:floor-changed', {
      floorIndex: nextIndex,
      name: nextDef.name,
      lantern: run.lantern,
      lanternMax: run.lanternMax,
      restored,
    });
    this.emitSfx('floor');
    return {
      ok: true,
      message: `步入第 ${nextIndex} 层 · ${nextDef.name} · 灯焰 +${restored}`,
    };
  }

  // ------------------------------------------------------------------ floor prep ---

  private removePing(floor: DungeonFloorState, tileId: number): void {
    floor.pings = floor.pings.filter((ping) => ping.tileId !== tileId);
  }

  private addPing(
    floor: DungeonFloorState,
    tileId: number,
    type: DungeonTileType,
    source: DungeonPingSource,
  ): void {
    if (floor.pings.some((ping) => ping.tileId === tileId && ping.type === type)) return;
    floor.pings.push({ tileId, type, source });
  }

  private nearestOpenTile(floor: DungeonFloorState, type: DungeonTileType): number | null {
    const dist = floodDistances(floor, floor.startTile);
    let best = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
      const tile = floor.tiles[i];
      if (tile.type !== type || tile.resolved) continue;
      const d = dist[i];
      if (d < 0) continue;
      if (d < bestDist || (d === bestDist && (best < 0 || i < best))) {
        best = i;
        bestDist = d;
      }
    }
    return best >= 0 ? best : null;
  }

  /** 根须罗盘效果：标出从起点 BFS 最近的未开启宝箱与未采集萤苔。 */
  private pingCompass(floor: DungeonFloorState, source: DungeonPingSource): number {
    let found = 0;
    const treasure = this.nearestOpenTile(floor, 'treasure');
    if (treasure !== null) {
      this.addPing(floor, treasure, 'treasure', source);
      found++;
    }
    const moss = this.nearestOpenTile(floor, 'moss');
    if (moss !== null) {
      this.addPing(floor, moss, 'moss', source);
      found++;
    }
    return found;
  }

  private pingKeenSense(floor: DungeonFloorState): number {
    return this.pingCompass(floor, 'keen');
  }

  private prepareFloor(run: DungeonRunState, floor: DungeonFloorState): void {
    if (floor.prepared) return;
    const data = this.data;
    if (data.relics.includes('root_compass')) {
      this.pingCompass(floor, 'compass');
    }
    const wayfinder = dungeonUpgradeLevelSafe(data, 'wayfinder');
    if (wayfinder >= 1) {
      const stairTile = floor.tiles[floor.stairsTile];
      // 阶梯石室在生成时 resolved=true（它没有待领奖励），但仍需要被潮路罗盘标出。
      this.addPing(floor, floor.stairsTile, stairTile.type, 'wayfinder');
    }
    if (wayfinder >= 2) {
      for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
        const tile = floor.tiles[i];
        if (tile.resolved) continue;
        if (tile.type === 'altar' || tile.type === 'guardian') {
          this.addPing(floor, i, tile.type, 'wayfinder');
        }
      }
    }
    const scout = dungeonUpgradeLevelSafe(data, 'scout');
    if (scout > 0) {
      const dist = floodDistances(floor, floor.startTile);
      const candidates: number[] = [];
      for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
        const tile = floor.tiles[i];
        if (i === floor.startTile || tile.visited || tile.discovered || dist[i] < 0) continue;
        candidates.push(i);
      }
      candidates.sort((a, b) => dist[a] - dist[b] || a - b);
      for (const id of candidates.slice(0, scout)) {
        floor.tiles[id].discovered = true;
      }
    }
    floor.prepared = true;
    // Keep the reference to the run meaningful for future extensions.
    void run;
  }

  // ------------------------------------------------------------------ extract ---

  extract(): DungeonRunSummary | null {
    return this.completeRun('extracted');
  }

  private completeRun(reason: 'extracted' | 'cleared'): DungeonRunSummary | null {
    const run = this.activeRun;
    if (!run) return null;
    const data = this.data;
    const def = dungeonFloorDef(run.floorIndex);
    for (const relicId of run.foundRelics) {
      if (!data.relics.includes(relicId)) data.relics.push(relicId);
    }
    for (const loreId of run.foundLore) {
      if (!data.lore.includes(loreId)) data.lore.push(loreId);
    }
    const baseSand = Math.max(0, Math.min(DUNGEON_MAX_SAND, run.sand));
    const multiplier = getDungeonSandMultiplier(data);
    const finalSand = Math.max(0, Math.floor(baseSand * multiplier + 1e-9));
    const cleared = reason === 'cleared';

    data.sand = Math.min(DUNGEON_MAX_SAND, data.sand + finalSand);
    data.stats.sandEarned = Math.min(DUNGEON_MAX_STAT, data.stats.sandEarned + finalSand);
    data.stats.runsCompleted = Math.min(DUNGEON_MAX_STAT, data.stats.runsCompleted + 1);
    if (cleared) data.stats.runsCleared = Math.min(DUNGEON_MAX_STAT, data.stats.runsCleared + 1);
    data.stats.bestFloor = Math.max(data.stats.bestFloor, run.floorIndex);

    const explorationCount = getDungeonExplorationCount(data);
    const rank = getDungeonRank(data).title;
    const explorationBefore = Math.max(0, Math.min(explorationCount, run.explorationAtStart));
    const summary: DungeonRunSummary = {
      reason,
      runId: run.id,
      day: run.day,
      floorIndex: run.floorIndex,
      floorName: def.name,
      cleared,
      chambersVisited: run.visitedCount,
      baseSand,
      multiplier,
      finalSand,
      newRelics: [...run.foundRelics],
      newLore: [...run.foundLore],
      sandTotal: data.sand,
      explorationBefore,
      explorationCount,
      rank,
      newBestFloor: run.floorIndex > run.bestFloorAtStart,
    };
    data.activeRun = null;
    this.touch();
    this.events.emit('dungeon:run-ended', summary);
    this.emitSfx(cleared ? 'clear' : 'extract');
    return summary;
  }

  // ------------------------------------------------------------------ starmap ---

  buyUpgrade(id: DungeonUpgradeId): DungeonActionResult {
    if (!isDungeonUpgradeId(id)) return { ok: false, message: '星图上没有这条潮路' };
    const data = this.data;
    if (data.activeRun) {
      return { ok: false, message: '远征中无法改写星图 · 收灯归航后再点亮' };
    }
    const def = dungeonUpgradeDef(id);
    const level = dungeonUpgradeLevelSafe(data, id);
    if (level >= def.maxLevel) return { ok: false, message: `「${def.name}」已经全部点亮` };
    const cost = def.costs[level];
    if (data.sand < cost) {
      return { ok: false, message: `星潮砂不足 · 还需要 ${cost - data.sand} 星潮砂` };
    }
    data.sand -= cost;
    data.upgrades[id] = level + 1;
    const effectText = def.levelEffects[level] ?? def.description;
    this.touch();
    this.events.emit('dungeon:upgrade-bought', {
      upgradeId: id,
      level: level + 1,
      cost,
      sand: data.sand,
      name: def.name,
      effectText,
    });
    this.emitSfx('upgrade');
    return {
      ok: true,
      message: `星图点亮 · ${def.name} Lv.${level + 1} · ${effectText}`,
    };
  }

  markIntroSeen(): void {
    if (this.data.introSeen) return;
    this.data.introSeen = true;
    this.touch();
  }

  // ------------------------------------------------------------- pure summaries ---

  /** 供 UI / QA 只读的派生摘要；不修改存档。 */
  getDerivedSummary(): {
    explorationCount: number;
    rank: string;
    maxLantern: number;
    sandMultiplier: number;
    upgradeLevels: number;
    totalProgress: number;
    hasProgress: boolean;
  } {
    const data = this.data;
    return {
      explorationCount: getDungeonExplorationCount(data),
      rank: getDungeonRank(data).title,
      maxLantern: getDungeonMaxLantern(data),
      sandMultiplier: getDungeonSandMultiplier(data),
      upgradeLevels: getDungeonUpgradeLevelSum(data),
      totalProgress: getDungeonExplorationCount(data),
      hasProgress: hasDungeonProgress(data),
    };
  }
}

function dungeonUpgradeLevelSafe(data: DungeonSaveData, id: DungeonUpgradeId): number {
  return dungeonUpgradeLevel(data, id);
}
