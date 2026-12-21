import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DUNGEON_ALTAR_FALLBACK_SAND,
  DUNGEON_BOON_IDS,
  DUNGEON_DIRECTIONS,
  DUNGEON_FLOORS,
  DUNGEON_KEEN_FALLBACK_SAND,
  DUNGEON_MOSS_LANTERN,
  DUNGEON_RELIC_IDS,
  DUNGEON_RUNE_IDS,
  DUNGEON_TOTAL_PROGRESS,
  DUNGEON_UPGRADE_TOTAL_COST,
  DUNGEON_UPGRADES,
  DIRECTION_OPPOSITE,
  altarBoonOptions,
  deriveDungeonRunSeed,
  dungeonRuneSequence,
  floodDistances,
  getDungeonDescendRestore,
  getDungeonExplorationCount,
  getDungeonMaxLantern,
  getDungeonSandMultiplier,
  getDungeonUpgradeLevelSum,
  getDungeonNeighbor,
  nextDungeonUpgradeCost,
  tileHasLink,
} from '../src/config/v15Config';
import type {
  DungeonBoonId,
  DungeonDirection,
  DungeonFloorState,
  DungeonMoveResult,
  DungeonRuneResult,
  DungeonRunState,
  DungeonSaveData,
  DungeonTileState,
  DungeonTileType,
  DungeonUpgradeId,
} from '../src/config/v15Config';
import { EventBus } from '../src/core/EventBus';
import type { GameEvents } from '../src/core/EventBus';
import { DungeonSystem } from '../src/gameplay/DungeonSystem';
import { SaveManager } from '../src/utils/SaveManager';
import { installMemoryStorage } from './testUtils';

interface DungeonRig {
  save: SaveManager;
  events: EventBus;
  dungeon: DungeonSystem;
}

const liveSaves: SaveManager[] = [];

function createDungeonRig(): DungeonRig {
  const save = new SaveManager();
  liveSaves.push(save);
  const events = new EventBus();
  return { save, events, dungeon: new DungeonSystem({ save, events }) };
}

beforeEach(() => {
  installMemoryStorage();
});

afterEach(() => {
  for (const save of liveSaves.splice(0)) save.flush();
});

// ------------------------------------------------------------------ helpers ---

function activeRun(dungeon: DungeonSystem): DungeonRunState {
  const run = dungeon.activeRun;
  if (!run) throw new Error('expected an active dungeon run');
  return run;
}

function currentFloor(dungeon: DungeonSystem): DungeonFloorState {
  const floor = dungeon.currentFloor;
  if (!floor) throw new Error('expected a dungeon floor');
  return floor;
}

function neighborOf(floor: DungeonFloorState, tileId: number, dir: DungeonDirection): number | null {
  return tileHasLink(floor.links, tileId, dir) ? getDungeonNeighbor(tileId, dir) : null;
}

/** BFS over floor.links 求方向路径；canPass 只约束中间格，目标格始终允许进入。 */
function bfsPath(
  floor: DungeonFloorState,
  from: number,
  isGoal: (tileId: number) => boolean,
  canPass: (tileId: number) => boolean = () => true,
): DungeonDirection[] | null {
  if (isGoal(from)) return [];
  const previous = new Map<number, { from: number; dir: DungeonDirection }>();
  const seen = new Set<number>([from]);
  const queue: number[] = [from];
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    for (const dir of DUNGEON_DIRECTIONS) {
      if (!tileHasLink(floor.links, current, dir)) continue;
      const next = getDungeonNeighbor(current, dir);
      if (next === null || seen.has(next)) continue;
      const goal = isGoal(next);
      if (!goal && !canPass(next)) continue;
      seen.add(next);
      previous.set(next, { from: current, dir });
      if (goal) {
        const path: DungeonDirection[] = [];
        let tile = next;
        while (previous.has(tile)) {
          const step = previous.get(tile)!;
          path.push(step.dir);
          tile = step.from;
        }
        return path.reverse();
      }
      queue.push(next);
    }
  }
  return null;
}

function findTile(
  floor: DungeonFloorState,
  type: DungeonTileType,
  predicate: (tile: DungeonTileState, tileId: number) => boolean = () => true,
): number {
  const tileId = floor.tiles.findIndex((tile, index) => tile.type === type && predicate(tile, index));
  if (tileId < 0) throw new Error(`no ${type} tile matched`);
  return tileId;
}

function teleportTo(dungeon: DungeonSystem, tileId: number): void {
  const run = activeRun(dungeon);
  const floor = currentFloor(dungeon);
  run.playerTile = tileId;
  if (floor.tiles[tileId].type !== 'start') {
    floor.tiles[tileId].discovered = true;
    floor.tiles[tileId].visited = true;
  }
}

function teleportToStart(dungeon: DungeonSystem): void {
  teleportTo(dungeon, currentFloor(dungeon).startTile);
}

/**
 * 把当前格某个开放方向的相邻格布置成指定的新石室（默认未访问、未解决）。
 * 仅用于精确命中事件分支；优先选择尚未访问的相邻格。
 */
function placeAdjacent(
  dungeon: DungeonSystem,
  type: DungeonTileType,
  extra: Partial<DungeonTileState> = {},
): { dir: DungeonDirection; tileId: number; tile: DungeonTileState } {
  const run = activeRun(dungeon);
  const floor = currentFloor(dungeon);
  const options: { dir: DungeonDirection; tileId: number }[] = [];
  for (const dir of DUNGEON_DIRECTIONS) {
    const tileId = neighborOf(floor, run.playerTile, dir);
    if (tileId === null || tileId === floor.startTile) continue;
    options.push({ dir, tileId });
  }
  const picked = options.find((option) => !floor.tiles[option.tileId].visited) ?? options[0];
  if (!picked) throw new Error('no non-start open neighbor available for test arrangement');
  const tile: DungeonTileState = { type, discovered: false, visited: false, resolved: false, ...extra };
  floor.tiles[picked.tileId] = tile;
  return { ...picked, tile };
}

function nearestOpenTile(floor: DungeonFloorState, type: DungeonTileType): number {
  const dist = floodDistances(floor, floor.startTile);
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let tileId = 0; tileId < floor.tiles.length; tileId++) {
    const tile = floor.tiles[tileId];
    if (tile.type !== type || tile.resolved) continue;
    const distance = dist[tileId];
    if (distance < 0) continue;
    if (distance < bestDistance || (distance === bestDistance && (best < 0 || tileId < best))) {
      best = tileId;
      bestDistance = distance;
    }
  }
  if (best < 0) throw new Error(`no open ${type} tile found`);
  return best;
}

function cloneSave(data: DungeonSaveData): DungeonSaveData {
  return JSON.parse(JSON.stringify(data)) as DungeonSaveData;
}

/** 从 floors[0] 的阶梯层逐级 descends 到第三层；mark 的阶梯格会先被标成 visited。 */
function descendToFloor3(dungeon: DungeonSystem): void {
  for (let step = 0; step < 2; step++) {
    const floor = currentFloor(dungeon);
    teleportTo(dungeon, floor.stairsTile);
    expect(dungeon.descend().ok).toBe(true);
  }
  expect(activeRun(dungeon).floorIndex).toBe(3);
}

// ---------------------------------------------------------------------- tests ---

describe('v1.5 回廊入廊与移动', () => {
  it('新档未入廊；beginRun(12345) 初始化 12/12 灯焰与第 1 层起点；再次 begin 被拒', () => {
    const { dungeon, save, events } = createDungeonRig();
    expect(dungeon.inRun).toBe(false);
    expect(dungeon.activeRun).toBeNull();
    expect(dungeon.currentFloor).toBeNull();
    expect(dungeon.currentTileId).toBe(-1);
    expect(dungeon.currentTile).toBeNull();
    expect(save.data.dungeon.runsStarted).toBe(0);

    const started: GameEvents['dungeon:run-started'][] = [];
    const sfx: GameEvents['dungeon:sfx'][] = [];
    events.on('dungeon:run-started', (payload) => started.push(payload));
    events.on('dungeon:sfx', (payload) => sfx.push(payload));

    const result = dungeon.beginRun(12345);
    expect(result).toMatchObject({ ok: true, runId: 1, lanternMax: 12 });
    expect(save.data.dungeon.runsStarted).toBe(1);
    const run = activeRun(dungeon);
    expect(run).toMatchObject({
      id: 1,
      seed: 12345,
      day: 1,
      floorIndex: 1,
      playerTile: 45,
      lantern: 12,
      lanternMax: 12,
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
    });
    expect(run.floors).toHaveLength(3);
    expect(run.floors[0].prepared).toBe(true);
    expect(run.floors[1].prepared).toBe(false);
    expect(run.floors[2].prepared).toBe(false);
    expect(run.floors[0].tiles[45]).toMatchObject({
      type: 'start',
      discovered: true,
      visited: true,
      resolved: true,
    });
    expect(dungeon.inRun).toBe(true);
    expect(dungeon.currentTileId).toBe(45);
    expect(dungeon.currentTile?.type).toBe('start');
    expect(save.data.dungeon.stats.bestFloor).toBe(1);
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({ id: 1, seed: 12345, day: 1, lanternMax: 12 });
    expect(sfx.map((entry) => entry.kind)).toEqual(['enter']);

    const activeRunRef = save.data.dungeon.activeRun;
    const again = dungeon.beginRun(999);
    expect(again.ok).toBe(false);
    expect(again.message.length).toBeGreaterThan(0);
    expect(save.data.dungeon.runsStarted).toBe(1);
    expect(save.data.dungeon.activeRun).toBe(activeRunRef);
    expect(activeRun(dungeon).seed).toBe(12345);
    expect(started).toHaveLength(1);
  });

  it('canMove / move 区分石墙与可走方向，非法方向与未入廊均被拒', () => {
    const { dungeon } = createDungeonRig();
    expect(dungeon.canMove('north')).toEqual({ ok: false, reason: '尚未点灯入廊' });
    expect(dungeon.move('north')).toMatchObject({ ok: false, moved: false, reasonCode: 'no-run' });

    expect(dungeon.beginRun(12345).ok).toBe(true);
    const floor = currentFloor(dungeon);
    const openDir = DUNGEON_DIRECTIONS.find((dir) => tileHasLink(floor.links, 45, dir))!;
    const wallDir = DUNGEON_DIRECTIONS.find((dir) => !tileHasLink(floor.links, 45, dir))!;
    const target = getDungeonNeighbor(45, openDir)!;
    expect(dungeon.canMove(openDir)).toMatchObject({ ok: true, targetTileId: target, cost: 1 });
    expect(dungeon.canMove(wallDir)).toMatchObject({ ok: false });
    expect(dungeon.canMove(wallDir).reason?.length).toBeGreaterThan(0);

    const before = JSON.stringify(dungeon.activeRun);
    const blocked = dungeon.move(wallDir);
    expect(blocked).toMatchObject({ ok: false, moved: false, reasonCode: 'wall' });
    expect(JSON.stringify(dungeon.activeRun)).toBe(before);
    const invalid = dungeon.move('diagonal' as DungeonDirection);
    expect(invalid).toMatchObject({ ok: false, moved: false, reasonCode: 'wall' });
    expect(JSON.stringify(dungeon.activeRun)).toBe(before);
  });

  it('沿 BFS 路径走到最近宝箱与萤苔：首访扣 1 灯焰、标记并结算，回程已访问格 0 消耗', () => {
    const { dungeon, save, events } = createDungeonRig();
    expect(dungeon.beginRun(12345).ok).toBe(true);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    const stepEvents: GameEvents['dungeon:step'][] = [];
    const discoveryEvents: GameEvents['dungeon:discovery'][] = [];
    events.on('dungeon:step', (payload) => stepEvents.push(payload));
    events.on('dungeon:discovery', (payload) => discoveryEvents.push(payload));

    const safePass = (tileId: number): boolean => {
      const type = floor.tiles[tileId].type;
      return type === 'empty' || type === 'start' || type === 'stairs';
    };
    const treasurePath = bfsPath(
      floor,
      run.playerTile,
      (tileId) => tileId !== run.playerTile && floor.tiles[tileId].type === 'treasure',
      safePass,
    );
    expect(treasurePath, 'seed 12345 的最近宝箱应可经空室到达').not.toBeNull();
    expect(treasurePath!.length).toBeGreaterThan(0);

    let freshSteps = 0;
    for (const dir of treasurePath!) {
      const fromTile = run.playerTile;
      const target = getDungeonNeighbor(fromTile, dir)!;
      const beforeLantern = run.lantern;
      const res: DungeonMoveResult = dungeon.move(dir);
      expect(res).toMatchObject({ ok: true, moved: true, fresh: true, cost: 1, targetTileId: target });
      freshSteps += 1;
      expect(run.playerTile).toBe(target);
      expect(run.lantern).toBe(beforeLantern - 1);
      expect(run.visitedCount).toBe(freshSteps);
      expect(save.data.dungeon.stats.steps).toBe(freshSteps);
      expect(floor.tiles[target]).toMatchObject({ discovered: true, visited: true });
      expect(res.event?.fresh).toBe(true);
    }
    const treasureTile = run.playerTile;
    expect(floor.tiles[treasureTile].type).toBe('treasure');
    expect(floor.tiles[treasureTile].resolved).toBe(true);
    expect(run.lantern).toBe(12 - treasurePath!.length);
    expect(run.sand).toBe(DUNGEON_FLOORS[0].treasureSand);
    expect(save.data.dungeon.stats.treasures).toBe(1);
    expect(save.data.dungeon.stats.steps).toBe(treasurePath!.length);
    expect(stepEvents).toHaveLength(treasurePath!.length);
    expect(stepEvents[stepEvents.length - 1]).toMatchObject({
      tileId: treasureTile,
      type: 'treasure',
      fresh: true,
      spent: 1,
      lantern: run.lantern,
    });
    expect(discoveryEvents.filter((entry) => entry.tileId === treasureTile)).toHaveLength(1);
    expect(discoveryEvents[discoveryEvents.length - 1]).toMatchObject({
      kind: 'treasure',
      tileId: treasureTile,
      sandGained: DUNGEON_FLOORS[0].treasureSand,
      fresh: true,
    });

    // 已访问路径回程：0 灯焰、0 新步数、0 新收集
    const backPath = bfsPath(floor, run.playerTile, (tileId) => tileId === floor.startTile)!;
    expect(backPath.length).toBeGreaterThan(0);
    for (const dir of backPath) {
      const beforeLantern = run.lantern;
      const res = dungeon.move(dir);
      expect(res).toMatchObject({ ok: true, moved: true, fresh: false, cost: 0 });
      expect(run.lantern).toBe(beforeLantern);
    }
    expect(run.playerTile).toBe(floor.startTile);
    expect(run.visitedCount).toBe(treasurePath!.length);
    expect(save.data.dungeon.stats.steps).toBe(treasurePath!.length);
    expect(run.sand).toBe(DUNGEON_FLOORS[0].treasureSand);

    // 从起点沿 BFS 再走到最近萤苔
    const mossPath = bfsPath(
      floor,
      floor.startTile,
      (tileId) => tileId !== floor.startTile && floor.tiles[tileId].type === 'moss',
      safePass,
    );
    expect(mossPath, 'seed 12345 的最近萤苔应可经空室到达').not.toBeNull();
    const beforeMossLantern = run.lantern;
    for (const dir of mossPath!) {
      expect(dungeon.move(dir)).toMatchObject({ ok: true, moved: true });
    }
    const mossTile = run.playerTile;
    expect(floor.tiles[mossTile].type).toBe('moss');
    expect(floor.tiles[mossTile].resolved).toBe(true);
    expect(run.lantern).toBe(
      Math.min(run.lanternMax, beforeMossLantern - mossPath!.length + DUNGEON_MOSS_LANTERN),
    );
    expect(save.data.dungeon.stats.moss).toBe(1);
    expect(run.sand).toBe(DUNGEON_FLOORS[0].treasureSand);
  });

  it('灯焰为 0 时不可进入未访问相邻格，但可走已访问格，失败不移动不扣灯', () => {
    const { dungeon, save } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    run.lantern = 0;
    const freshDir = DUNGEON_DIRECTIONS.find((dir) => {
      const tileId = neighborOf(floor, 45, dir);
      return tileId !== null && !floor.tiles[tileId].visited;
    })!;
    const targetTile = neighborOf(floor, 45, freshDir)!;
    const before = JSON.stringify(run);
    expect(dungeon.canMove(freshDir)).toMatchObject({ ok: false });
    expect(dungeon.canMove(freshDir).reason?.length).toBeGreaterThan(0);
    const result = dungeon.move(freshDir);
    expect(result).toMatchObject({ ok: false, moved: false, reasonCode: 'no-lantern' });
    expect(run.playerTile).toBe(45);
    expect(run.lantern).toBe(0);
    expect(run.visitedCount).toBe(0);
    expect(save.data.dungeon.stats.steps).toBe(0);
    expect(floor.tiles[targetTile]).toMatchObject({ visited: false, discovered: false });
    expect(JSON.stringify(run)).toBe(before);

    // 同一相邻格已访问：允许 0 消耗踏入
    floor.tiles[targetTile] = { type: 'empty', discovered: true, visited: true, resolved: true };
    const revisit = dungeon.move(freshDir);
    expect(revisit).toMatchObject({ ok: true, moved: true, fresh: false, cost: 0 });
    expect(run.lantern).toBe(0);
    expect(run.playerTile).toBe(targetTile);
    expect(save.data.dungeon.stats.steps).toBe(0);
  });

  it('灯焰为 1 时进入新格成功归零并结算；进入萤苔可回复至 3', () => {
    const { dungeon, save } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    run.lantern = 1;
    const first = placeAdjacent(dungeon, 'empty', { resolved: true });
    const firstMove = dungeon.move(first.dir);
    expect(firstMove).toMatchObject({ ok: true, moved: true, fresh: true, cost: 1 });
    expect(run.lantern).toBe(0);
    expect(first.tile).toMatchObject({ discovered: true, visited: true });
    expect(save.data.dungeon.stats.steps).toBe(1);

    teleportToStart(dungeon);
    run.lantern = 1;
    const moss = placeAdjacent(dungeon, 'moss');
    const mossMove = dungeon.move(moss.dir);
    expect(mossMove).toMatchObject({ ok: true, moved: true, fresh: true, cost: 1 });
    expect(run.lantern).toBe(DUNGEON_MOSS_LANTERN);
    expect(mossMove.event).toMatchObject({ kind: 'moss', lanternGained: DUNGEON_MOSS_LANTERN });
    expect(moss.tile.resolved).toBe(true);
    expect(save.data.dungeon.stats.moss).toBe(1);
  });

  it('宝箱首次给基础 3 砂并 resolved，重访不再发砂或重复事件', () => {
    const { dungeon, save, events } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    const discoveries: GameEvents['dungeon:discovery'][] = [];
    const sfxKinds: string[] = [];
    events.on('dungeon:discovery', (payload) => discoveries.push(payload));
    events.on('dungeon:sfx', ({ kind }) => sfxKinds.push(kind));

    const { dir, tileId } = placeAdjacent(dungeon, 'treasure');
    const first = dungeon.move(dir);
    expect(first.event).toMatchObject({
      kind: 'treasure',
      tileId,
      sandGained: 3,
      lanternGained: 0,
      fresh: true,
    });
    expect(first).toMatchObject({ ok: true, moved: true, fresh: true, cost: 1 });
    expect(run.sand).toBe(3);
    expect(save.data.dungeon.stats.treasures).toBe(1);
    expect(floor.tiles[tileId].resolved).toBe(true);

    expect(dungeon.move(DIRECTION_OPPOSITE[dir])).toMatchObject({ ok: true, fresh: false, cost: 0 });
    const revisit = dungeon.move(dir);
    expect(revisit).toMatchObject({ ok: true, moved: true, fresh: false, cost: 0 });
    expect(revisit.event?.sandGained).toBe(0);
    expect(revisit.event?.kind).toBe('treasure');
    expect(run.sand).toBe(3);
    expect(save.data.dungeon.stats.treasures).toBe(1);
    expect(discoveries.filter((entry) => entry.tileId === tileId)).toHaveLength(1);
    expect(sfxKinds.filter((kind) => kind === 'treasure')).toHaveLength(1);
    expect(sfxKinds).toEqual(expect.arrayContaining(['step', 'treasure']));
  });
});

describe('v1.5 回廊事件、遗珍与祝福', () => {
  it('萤苔首访回复 3 灯焰且不超过上限，重访不再回复', () => {
    const { dungeon, save } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    run.lantern = 9;
    const moss = placeAdjacent(dungeon, 'moss');
    const first = dungeon.move(moss.dir);
    expect(run.lantern).toBe(11); // 9 - 1 + 3
    expect(first.event).toMatchObject({ kind: 'moss', lanternGained: 3 });
    expect(moss.tile.resolved).toBe(true);
    expect(save.data.dungeon.stats.moss).toBe(1);

    dungeon.move(DIRECTION_OPPOSITE[moss.dir]);
    const revisit = dungeon.move(moss.dir);
    expect(revisit.ok).toBe(true);
    expect(revisit.event?.lanternGained).toBe(0);
    expect(run.lantern).toBe(11);
    expect(save.data.dungeon.stats.moss).toBe(1);

    // 灯焰近满时回复受上限约束
    teleportToStart(dungeon);
    run.lantern = run.lanternMax;
    const secondMoss = placeAdjacent(dungeon, 'moss');
    const capped = dungeon.move(secondMoss.dir);
    expect(capped).toMatchObject({ ok: true, fresh: true, cost: 1 });
    expect(run.lantern).toBe(run.lanternMax);
    expect(capped.event?.lanternGained).toBe(1); // 满 12 → 扣 1 到 11 → +3 只回到 12
    expect(secondMoss.tile.resolved).toBe(true);
  });

  it('萤苔灯芯：每层首次采苔额外 +2，次采不额外，翻层后重置', () => {
    const { dungeon, save } = createDungeonRig();
    save.data.dungeon.relics.push('moss_wick');
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    run.lantern = 8;
    const first = placeAdjacent(dungeon, 'moss');
    dungeon.move(first.dir);
    expect(run.lantern).toBe(12); // 8 - 1 + 3 + 2
    expect(run.mossWickUsed).toBe(true);
    expect(first.tile.resolved).toBe(true);

    teleportToStart(dungeon);
    run.lantern = 8;
    const second = placeAdjacent(dungeon, 'moss');
    dungeon.move(second.dir);
    expect(run.lantern).toBe(10); // 8 - 1 + 3，无额外 +2
    expect(run.mossWickUsed).toBe(true);

    teleportTo(dungeon, currentFloor(dungeon).stairsTile);
    expect(dungeon.descend().ok).toBe(true);
    expect(run.floorIndex).toBe(2);
    expect(run.mossWickUsed).toBe(false);

    run.lantern = 8;
    const third = placeAdjacent(dungeon, 'moss');
    dungeon.move(third.dir);
    expect(run.lantern).toBe(12); // 8 - 1 + 3 + 2
    expect(run.mossWickUsed).toBe(true);
  });

  it('回声碑首次收录 +2 砂并写入 lore，重访不重复', () => {
    const { dungeon, save, events } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    const loreFound: GameEvents['dungeon:lore-found'][] = [];
    events.on('dungeon:lore-found', (payload) => loreFound.push(payload));

    const { dir, tileId } = placeAdjacent(dungeon, 'lore', { loreId: 'echo_bell' });
    const first = dungeon.move(dir);
    expect(first.event).toMatchObject({ kind: 'lore', loreId: 'echo_bell', sandGained: 2 });
    expect(run.sand).toBe(2);
    expect(save.data.dungeon.lore).toEqual(['echo_bell']);
    expect(run.foundLore).toEqual(['echo_bell']);
    expect(floor.tiles[tileId].resolved).toBe(true);
    expect(loreFound).toEqual([{ loreId: 'echo_bell', title: '潮钟初鸣' }]);

    dungeon.move(DIRECTION_OPPOSITE[dir]);
    const again = dungeon.move(dir);
    expect(again.event?.sandGained).toBe(0);
    expect(run.sand).toBe(2);
    expect(save.data.dungeon.lore).toEqual(['echo_bell']);
    expect(run.foundLore).toEqual(['echo_bell']);
    expect(loreFound).toHaveLength(1);
  });

  it('汐音海螺获得时灯焰上限与当前 +2，重访不重复叠加', () => {
    const { dungeon, save } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    run.lantern = 5;
    const floor = currentFloor(dungeon);
    const { dir, tileId } = placeAdjacent(dungeon, 'relic', { relicId: 'tide_conch' });
    const first = dungeon.move(dir);
    expect(first.event).toMatchObject({
      kind: 'relic',
      relicId: 'tide_conch',
      lanternGained: 2,
      sandGained: 0,
    });
    expect(run.lanternMax).toBe(14);
    expect(run.lantern).toBe(6); // 5 - 1 + 2
    expect(save.data.dungeon.relics).toEqual(['tide_conch']);
    expect(run.foundRelics).toEqual(['tide_conch']);
    expect(floor.tiles[tileId].resolved).toBe(true);

    dungeon.move(DIRECTION_OPPOSITE[dir]);
    const again = dungeon.move(dir);
    expect(again.event?.lanternGained).toBe(0);
    expect(run.lanternMax).toBe(14);
    expect(run.lantern).toBe(6);
    expect(save.data.dungeon.relics).toEqual(['tide_conch']);
    expect(run.foundRelics).toEqual(['tide_conch']);
  });

  it('根须罗盘：每层准备时与局中获得后都标出最近的宝箱与萤苔', () => {
    // 开局已拥有：prepareFloor 在起点 BFS 最近目标上打 compass 标记
    const withCompass = createDungeonRig();
    withCompass.save.data.dungeon.relics.push('root_compass');
    withCompass.dungeon.beginRun(12345);
    const preparedFloor = currentFloor(withCompass.dungeon);
    const preparedPings = preparedFloor.pings.filter((ping) => ping.source === 'compass');
    expect(preparedPings).toHaveLength(2);
    expect(preparedPings).toEqual(
      expect.arrayContaining([
        { tileId: nearestOpenTile(preparedFloor, 'treasure'), type: 'treasure', source: 'compass' },
        { tileId: nearestOpenTile(preparedFloor, 'moss'), type: 'moss', source: 'compass' },
      ]),
    );

    // 局中拾取：立即为当前层补标
    installMemoryStorage();
    const picked = createDungeonRig();
    picked.dungeon.beginRun(12345);
    const run = activeRun(picked.dungeon);
    const floor = currentFloor(picked.dungeon);
    expect(floor.pings).toEqual([]);
    const { dir, tileId } = placeAdjacent(picked.dungeon, 'relic', { relicId: 'root_compass' });
    const res = picked.dungeon.move(dir);
    expect(res.event).toMatchObject({ kind: 'relic', relicId: 'root_compass' });
    expect(picked.save.data.dungeon.relics).toEqual(['root_compass']);
    expect(run.foundRelics).toEqual(['root_compass']);
    expect(floor.tiles[tileId].resolved).toBe(true);
    const gainedPings = floor.pings.filter((ping) => ping.source === 'compass');
    expect(gainedPings).toHaveLength(2);
    expect(gainedPings).toEqual(
      expect.arrayContaining([
        { tileId: nearestOpenTile(floor, 'treasure'), type: 'treasure', source: 'compass' },
        { tileId: nearestOpenTile(floor, 'moss'), type: 'moss', source: 'compass' },
      ]),
    );
  });

  it('回声之钥 +1 与回声鉴赏 +2 叠加到宝箱基础奖励', () => {
    const { dungeon, save } = createDungeonRig();
    save.data.dungeon.relics.push('echo_key');
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    run.boons.push('echo_bounty');
    const { dir } = placeAdjacent(dungeon, 'treasure');
    const res = dungeon.move(dir);
    expect(res.event).toMatchObject({ kind: 'treasure', sandGained: 6 }); // 3 + 1 + 2
    expect(run.sand).toBe(6);
    expect(save.data.dungeon.stats.treasures).toBe(1);
  });

  it('祭坛首次进入锁定移动，选项 3 个且不含已有；非法选择被拒，选择后生效', () => {
    const { dungeon, save, events } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    const opened: GameEvents['dungeon:altar-opened'][] = [];
    const chosen: GameEvents['dungeon:boon-chosen'][] = [];
    events.on('dungeon:altar-opened', (payload) => opened.push(payload));
    events.on('dungeon:boon-chosen', (payload) => chosen.push(payload));

    const { dir, tileId } = placeAdjacent(dungeon, 'altar');
    const enter = dungeon.move(dir);
    expect(enter).toMatchObject({ ok: true, moved: true, fresh: true, cost: 1 });
    expect(run.pendingAltarTile).toBe(tileId);
    const options = [...run.altarOptions];
    expect(options).toHaveLength(3);
    expect(new Set(options).size).toBe(3);
    for (const id of options) expect(DUNGEON_BOON_IDS).toContain(id);
    expect(run.altarOptions).toEqual(altarBoonOptions(run.seed, 1, tileId, []));
    expect(opened).toHaveLength(1);
    expect(opened[0]).toEqual({ tileId, options });

    const beforeLantern = run.lantern;
    const anyDir = DUNGEON_DIRECTIONS.find((candidate) => neighborOf(floor, tileId, candidate) !== null)!;
    expect(dungeon.canMove(anyDir)).toMatchObject({ ok: false });
    const locked = dungeon.move(anyDir);
    expect(locked).toMatchObject({ ok: false, moved: false, reasonCode: 'locked' });
    expect(run.playerTile).toBe(tileId);
    expect(run.lantern).toBe(beforeLantern);

    expect(dungeon.chooseBoon('nope' as DungeonBoonId).ok).toBe(false);
    const notOffered = DUNGEON_BOON_IDS.find((id) => !options.includes(id))!;
    expect(dungeon.chooseBoon(notOffered).ok).toBe(false);
    expect(run.pendingAltarTile).toBe(tileId);
    expect(run.boons).toEqual([]);
    expect(opened).toHaveLength(1);

    const pick = options[0];
    const picked = dungeon.chooseBoon(pick);
    expect(picked.ok).toBe(true);
    expect(run.boons).toEqual([pick]);
    expect(run.pendingAltarTile).toBeNull();
    expect(run.altarOptions).toEqual([]);
    expect(floor.tiles[tileId].resolved).toBe(true);
    expect(save.data.dungeon.stats.altars).toBe(1);
    expect(chosen).toHaveLength(1);
    expect(chosen[0]).toMatchObject({ boonId: pick, tileId });
    expect(opened).toHaveLength(1);
    expect(dungeon.canMove(anyDir).ok).toBe(true);
    expect(dungeon.chooseBoon(pick).ok).toBe(false);
  });

  it('skipAltar 后可移动；回到祭坛重开同一组选项', () => {
    const { dungeon, events } = createDungeonRig();
    let openedCount = 0;
    let skippedCount = 0;
    events.on('dungeon:altar-opened', () => openedCount++);
    events.on('dungeon:altar-skipped', () => skippedCount++);
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    const { dir, tileId } = placeAdjacent(dungeon, 'altar');
    dungeon.move(dir);
    const firstOptions = [...run.altarOptions];
    expect(firstOptions).toHaveLength(3);
    expect(openedCount).toBe(1);

    expect(dungeon.skipAltar().ok).toBe(true);
    expect(skippedCount).toBe(1);
    expect(run.pendingAltarTile).toBeNull();
    expect(run.altarOptions).toEqual([]);
    expect(floor.tiles[tileId].resolved).toBe(false);
    expect(dungeon.skipAltar().ok).toBe(false);
    expect(skippedCount).toBe(1);

    expect(dungeon.move(DIRECTION_OPPOSITE[dir])).toMatchObject({ ok: true, fresh: false, cost: 0 });
    const reopen = dungeon.move(dir);
    expect(reopen.ok).toBe(true);
    expect(run.pendingAltarTile).toBe(tileId);
    expect(run.altarOptions).toEqual(firstOptions);
    expect(openedCount).toBe(2);

    const pick = run.altarOptions[0];
    expect(dungeon.chooseBoon(pick).ok).toBe(true);
    expect(run.pendingAltarTile).toBeNull();
    expect(run.boons).toEqual([pick]);
    expect(floor.tiles[tileId].resolved).toBe(true);
    expect(dungeon.skipAltar().ok).toBe(false);
  });

  it('六祝福已全拥有时进入祭坛自动 +3 砂并 resolved', () => {
    const { dungeon, save, events } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    run.boons.push(...DUNGEON_BOON_IDS);
    let openedCount = 0;
    const discoveries: GameEvents['dungeon:discovery'][] = [];
    events.on('dungeon:altar-opened', () => openedCount++);
    events.on('dungeon:discovery', (payload) => discoveries.push(payload));

    const { dir, tileId } = placeAdjacent(dungeon, 'altar');
    const res = dungeon.move(dir);
    expect(run.pendingAltarTile).toBeNull();
    expect(run.altarOptions).toEqual([]);
    expect(run.sand).toBe(DUNGEON_ALTAR_FALLBACK_SAND);
    expect(res.event).toMatchObject({ kind: 'altar', sandGained: DUNGEON_ALTAR_FALLBACK_SAND });
    expect(floor.tiles[tileId].resolved).toBe(true);
    expect(save.data.dungeon.stats.altars).toBe(1);
    expect(openedCount).toBe(0);
    expect(discoveries.filter((entry) => entry.tileId === tileId)).toHaveLength(1);
    expect(dungeon.chooseBoon('ember_heart').ok).toBe(false);
  });

  it('余烬之心：灯焰上限 +2 并立即恢复 2 点', () => {
    const { dungeon } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const { dir } = placeAdjacent(dungeon, 'altar');
    dungeon.move(dir);
    run.altarOptions = ['ember_heart'];
    run.lantern = 8;
    expect(dungeon.chooseBoon('ember_heart').ok).toBe(true);
    expect(run.boons).toEqual(['ember_heart']);
    expect(run.lanternMax).toBe(14);
    expect(run.lantern).toBe(10);
    expect(currentFloor(dungeon).tiles[run.playerTile].resolved).toBe(true);
  });

  it('潮汐慷慨：获得后首次踏入空室 +1，重访不再加', () => {
    const { dungeon } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);

    // 获得祝福之前的空室不加砂
    const early = placeAdjacent(dungeon, 'empty');
    dungeon.move(early.dir);
    expect(run.sand).toBe(0);
    dungeon.move(DIRECTION_OPPOSITE[early.dir]);

    const altar = placeAdjacent(dungeon, 'altar');
    dungeon.move(altar.dir);
    run.altarOptions = ['sand_grace'];
    expect(dungeon.chooseBoon('sand_grace').ok).toBe(true);
    expect(run.boons).toEqual(['sand_grace']);

    expect(dungeon.move(DIRECTION_OPPOSITE[altar.dir])).toMatchObject({ ok: true, fresh: false, cost: 0 });
    const empty = placeAdjacent(dungeon, 'empty');
    const first = dungeon.move(empty.dir);
    expect(first).toMatchObject({ ok: true, fresh: true, cost: 1 });
    expect(first.event).toMatchObject({ kind: 'empty', sandGained: 1 });
    expect(run.sand).toBe(1);
    expect(floor.tiles[empty.tileId].resolved).toBe(true);

    dungeon.move(DIRECTION_OPPOSITE[empty.dir]);
    const revisit = dungeon.move(empty.dir);
    expect(revisit.event?.sandGained).toBe(0);
    expect(run.sand).toBe(1);
    expect(floor.tiles[empty.tileId].resolved).toBe(true);

    teleportToStart(dungeon);
    const empty2 = placeAdjacent(dungeon, 'empty');
    const second = dungeon.move(empty2.dir);
    expect(second.event?.sandGained).toBe(1);
    expect(run.sand).toBe(2);
  });

  it('灯行者：获得后每首次踏入 5 间石室恢复 1 灯焰，重访不计', () => {
    const { dungeon } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const { dir } = placeAdjacent(dungeon, 'altar');
    dungeon.move(dir); // 12 - 1 = 11
    run.altarOptions = ['lantern_stride'];
    expect(dungeon.chooseBoon('lantern_stride').ok).toBe(true);
    expect(run.strideCounter).toBe(0);

    for (let step = 1; step <= 4; step++) {
      teleportToStart(dungeon);
      const before = run.lantern;
      const { dir: stepDir } = placeAdjacent(dungeon, 'empty', { resolved: true });
      const res = dungeon.move(stepDir);
      expect(res).toMatchObject({ ok: true, moved: true, fresh: true, cost: 1 });
      expect(run.strideCounter).toBe(step);
      expect(run.lantern).toBe(before - 1);
    }

    teleportToStart(dungeon);
    const beforeFifth = run.lantern;
    const fifth = placeAdjacent(dungeon, 'empty', { resolved: true });
    const fifthMove = dungeon.move(fifth.dir);
    expect(fifthMove).toMatchObject({ ok: true, moved: true, fresh: true, cost: 1 });
    expect(run.strideCounter).toBe(0);
    expect(run.lantern).toBe(beforeFifth); // -1 +1
    expect(fifthMove.event?.line).toContain('灯行者');

    const back = dungeon.move(DIRECTION_OPPOSITE[fifth.dir]);
    expect(back).toMatchObject({ ok: true, fresh: false, cost: 0 });
    expect(run.strideCounter).toBe(0);
    expect(run.lantern).toBe(beforeFifth);
  });

  it('寻珍直觉：标出本层最近的宝箱与萤苔', () => {
    const { dungeon } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    const { dir } = placeAdjacent(dungeon, 'altar');
    dungeon.move(dir);
    run.altarOptions = ['keen_sense'];
    expect(dungeon.chooseBoon('keen_sense').ok).toBe(true);
    expect(run.sand).toBe(0);
    const keenPings = floor.pings.filter((ping) => ping.source === 'keen');
    expect(keenPings).toHaveLength(2);
    expect(keenPings).toEqual(
      expect.arrayContaining([
        { tileId: nearestOpenTile(floor, 'treasure'), type: 'treasure', source: 'keen' },
        { tileId: nearestOpenTile(floor, 'moss'), type: 'moss', source: 'keen' },
      ]),
    );
  });

  it('寻珍直觉：本层已无目标时改为 +2 星潮砂', () => {
    const { dungeon } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    for (const tile of floor.tiles) {
      if (tile.type === 'treasure' || tile.type === 'moss') tile.resolved = true;
    }
    const { dir } = placeAdjacent(dungeon, 'altar');
    dungeon.move(dir);
    run.altarOptions = ['keen_sense'];
    const res = dungeon.chooseBoon('keen_sense');
    expect(res.ok).toBe(true);
    expect(run.sand).toBe(DUNGEON_KEEN_FALLBACK_SAND);
    expect(res.message).toContain(`+${DUNGEON_KEEN_FALLBACK_SAND}`);
    expect(floor.pings.filter((ping) => ping.source === 'keen')).toHaveLength(0);
    expect(run.boons).toEqual(['keen_sense']);
  });
});

describe('v1.5 守门试炼与星井之心', () => {
  it('守门试炼：进入启动、正确进度、错误扣 1 并重置进度、完整通过发奖且不重复', () => {
    const { dungeon, save, events } = createDungeonRig();
    const started: GameEvents['dungeon:trial-started'][] = [];
    const progressEvents: GameEvents['dungeon:trial-progress'][] = [];
    const solvedEvents: GameEvents['dungeon:trial-solved'][] = [];
    events.on('dungeon:trial-started', (payload) => started.push(payload));
    events.on('dungeon:trial-progress', (payload) => progressEvents.push(payload));
    events.on('dungeon:trial-solved', (payload) => solvedEvents.push(payload));

    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    const { dir, tileId } = placeAdjacent(dungeon, 'guardian');
    const enter = dungeon.move(dir);
    expect(enter).toMatchObject({ ok: true, moved: true, fresh: true, cost: 1 });
    expect(run.trial).not.toBeNull();
    const trial = run.trial!;
    expect(trial.tileId).toBe(tileId);
    expect(trial.isFinal).toBe(false);
    expect(trial.progress).toBe(0);
    expect(trial.failures).toBe(0);
    expect(trial.sequence).toHaveLength(DUNGEON_FLOORS[0].guardianSequenceLength);
    expect(trial.sequence).toEqual(dungeonRuneSequence(run.seed, 1, tileId, 3));
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({ tileId, isFinal: false, sequence: trial.sequence });

    const locked = dungeon.move(DIRECTION_OPPOSITE[dir]);
    expect(locked).toMatchObject({ ok: false, moved: false, reasonCode: 'locked' });
    expect(run.playerTile).toBe(tileId);
    expect(run.lantern).toBe(11);

    const sequence = [...trial.sequence];
    const first = dungeon.submitRune(sequence[0]);
    expect(first).toMatchObject({ ok: true, correct: true, solved: false, progress: 1, length: 3 });
    expect(trial.progress).toBe(1);
    expect(run.lantern).toBe(11); // 正确提交不扣灯焰

    const wrong = DUNGEON_RUNE_IDS.find((rune) => rune !== sequence[1])!;
    const fail = dungeon.submitRune(wrong);
    expect(fail).toMatchObject({ ok: true, correct: false, solved: false, progress: 0, lantern: 10 });
    expect(trial.failures).toBe(1);
    expect(trial.progress).toBe(0);
    expect(run.trial).not.toBeNull();
    expect(run.lantern).toBe(10);
    expect(progressEvents[progressEvents.length - 1]).toMatchObject({
      correct: false,
      progress: 0,
      failures: 1,
      lantern: 10,
      rune: wrong,
    });

    for (let i = 0; i < sequence.length; i++) {
      const res: DungeonRuneResult = dungeon.submitRune(sequence[i]);
      if (i < sequence.length - 1) {
        expect(res).toMatchObject({ ok: true, correct: true, solved: false, progress: i + 1 });
      } else {
        expect(res).toMatchObject({
          ok: true,
          correct: true,
          solved: true,
          finished: false,
          progress: sequence.length,
        });
      }
    }
    expect(run.trial).toBeNull();
    expect(floor.tiles[tileId].resolved).toBe(true);
    expect(run.sand).toBe(4);
    expect(save.data.dungeon.stats.guardians).toBe(1);
    expect(save.data.dungeon.stats.treasures).toBe(0);
    expect(solvedEvents).toHaveLength(1);
    expect(solvedEvents[0]).toMatchObject({ tileId, isFinal: false, sandGained: 4, sequence });

    expect(dungeon.move(DIRECTION_OPPOSITE[dir])).toMatchObject({ ok: true, fresh: false, cost: 0 });
    const revisit = dungeon.move(dir);
    expect(revisit).toMatchObject({ ok: true, moved: true, fresh: false, cost: 0 });
    expect(run.trial).toBeNull();
    expect(run.sand).toBe(4);
    expect(save.data.dungeon.stats.guardians).toBe(1);
    expect(started).toHaveLength(1);
    expect(dungeon.submitRune(sequence[0])).toMatchObject({ ok: false });
  });

  it('试炼失败最低扣到 0，不产生负灯焰，之后仍可完成试炼', () => {
    const { dungeon } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const { dir } = placeAdjacent(dungeon, 'guardian');
    dungeon.move(dir);
    const trial = run.trial!;
    run.lantern = 0;
    const wrong = DUNGEON_RUNE_IDS.find((rune) => rune !== trial.sequence[0])!;
    const fail = dungeon.submitRune(wrong);
    expect(fail).toMatchObject({ ok: true, correct: false, progress: 0, lantern: 0 });
    expect(run.lantern).toBe(0);
    expect(trial.failures).toBe(1);
    expect(run.trial).not.toBeNull();
    for (const rune of [...trial.sequence]) dungeon.submitRune(rune);
    expect(run.trial).toBeNull();
    expect(run.sand).toBe(4);
  });

  it('skipTrial 后可移动，重进同一序列且从第 1 枚重新开始', () => {
    const { dungeon } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    const { dir, tileId } = placeAdjacent(dungeon, 'guardian');
    dungeon.move(dir);
    const sequence = [...run.trial!.sequence];
    expect(dungeon.submitRune(sequence[0])).toMatchObject({ correct: true, progress: 1 });

    expect(dungeon.skipTrial().ok).toBe(true);
    expect(run.trial).toBeNull();
    expect(floor.tiles[tileId].resolved).toBe(false);
    expect(dungeon.move(DIRECTION_OPPOSITE[dir])).toMatchObject({ ok: true, moved: true, fresh: false });
    expect(run.playerTile).toBe(45);
    expect(dungeon.move(dir).ok).toBe(true);
    expect(run.trial).not.toBeNull();
    expect(run.trial!.sequence).toEqual(sequence);
    expect(run.trial!.progress).toBe(0);
    expect(run.trial!.failures).toBe(0);
    expect(dungeon.skipTrial().ok).toBe(true);
    expect(dungeon.skipTrial().ok).toBe(false);
  });

  it('守灯人风铃 +3 与回声鉴赏 +2 叠加到守门试炼奖励', () => {
    const { dungeon, save } = createDungeonRig();
    save.data.dungeon.relics.push('keeper_bell');
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    run.boons.push('echo_bounty');
    const { dir } = placeAdjacent(dungeon, 'guardian');
    dungeon.move(dir);
    const sequence = [...run.trial!.sequence];
    for (const rune of sequence) dungeon.submitRune(rune);
    expect(run.trial).toBeNull();
    expect(run.sand).toBe(9); // 4 + 3 + 2
    expect(save.data.dungeon.stats.guardians).toBe(1);
  });

  it('星井之心：第 3 层通过 5 符文自动通关，按 1.25 倍率入账一次并清空 activeRun', () => {
    const { dungeon, save, events } = createDungeonRig();
    save.data.dungeon.relics.push('star_pouch');
    save.data.dungeon.upgrades.satchel = 1;
    const ended: GameEvents['dungeon:run-ended'][] = [];
    const solvedEvents: GameEvents['dungeon:trial-solved'][] = [];
    const sfxKinds: string[] = [];
    events.on('dungeon:run-ended', (payload) => ended.push(payload));
    events.on('dungeon:trial-solved', (payload) => solvedEvents.push(payload));
    events.on('dungeon:sfx', ({ kind }) => sfxKinds.push(kind));

    expect(dungeon.beginRun(12345).ok).toBe(true);
    const run = activeRun(dungeon);
    expect(run.lanternMax).toBe(12);
    descendToFloor3(dungeon);
    expect(run.playerTile).toBe(45);
    const floor3 = currentFloor(dungeon);
    expect(floor3.prepared).toBe(true);

    const heartTile = findTile(floor3, 'heart');
    expect(heartTile).toBe(floor3.stairsTile);
    let entryDir: DungeonDirection | null = null;
    let entryTile = -1;
    for (const dir of DUNGEON_DIRECTIONS) {
      if (!tileHasLink(floor3.links, heartTile, dir)) continue;
      const neighbor = getDungeonNeighbor(heartTile, dir);
      if (neighbor === null) continue;
      entryDir = DIRECTION_OPPOSITE[dir];
      entryTile = neighbor;
      break;
    }
    expect(entryDir).not.toBeNull();
    expect(entryTile).toBeGreaterThanOrEqual(0);
    teleportTo(dungeon, entryTile);
    const beforeEnterLantern = run.lantern;
    const enter = dungeon.move(entryDir!);
    expect(enter).toMatchObject({ ok: true, moved: true, fresh: true, cost: 1 });
    expect(run.playerTile).toBe(heartTile);
    expect(run.lantern).toBe(beforeEnterLantern - 1);
    expect(run.trial).not.toBeNull();
    const trial = run.trial!;
    expect(trial.isFinal).toBe(true);
    expect(trial.sequence).toHaveLength(5);
    expect(trial.sequence).toEqual(dungeonRuneSequence(run.seed, 3, heartTile, 5));
    expect(trial.progress).toBe(0);

    let last: DungeonRuneResult | null = null;
    for (const rune of [...trial.sequence]) last = dungeon.submitRune(rune);
    expect(last).not.toBeNull();
    expect(last).toMatchObject({ ok: true, correct: true, solved: true, finished: true });
    const summary = last!.summary;
    expect(summary).toBeDefined();

    expect(dungeon.activeRun).toBeNull();
    expect(dungeon.inRun).toBe(false);
    expect(summary).toMatchObject({
      reason: 'cleared',
      cleared: true,
      runId: 1,
      day: 1,
      floorIndex: 3,
      floorName: '星井深处',
      baseSand: 16,
      multiplier: 1.25,
      finalSand: 20,
      sandTotal: 20,
      newRelics: [],
      newLore: [],
      explorationBefore: 2,
      explorationCount: 2,
      rank: '潮声初闻',
      newBestFloor: true,
    });
    expect(summary!.chambersVisited).toBe(run.visitedCount);
    expect(summary!.chambersVisited).toBeGreaterThan(0);
    expect(save.data.dungeon.sand).toBe(20);
    expect(save.data.dungeon.stats).toMatchObject({
      steps: 1,
      runsCompleted: 1,
      runsCleared: 1,
      bestFloor: 3,
      guardians: 1,
      treasures: 0,
      sandEarned: 20,
    });
    expect(ended).toHaveLength(1);
    expect(ended[0]).toEqual(summary);
    expect(solvedEvents).toHaveLength(1);
    expect(solvedEvents[0]).toMatchObject({ tileId: heartTile, isFinal: true, sandGained: 16 });
    expect(sfxKinds).toContain('clear');
    expect(floor3.tiles[heartTile].resolved).toBe(true);

    const after = cloneSave(save.data.dungeon);
    expect(dungeon.extract()).toBeNull();
    expect(save.data.dungeon).toEqual(after);
    expect(save.data.dungeon.sand).toBe(20);
    expect(save.data.dungeon.stats.runsCompleted).toBe(1);
    expect(save.data.dungeon.stats.runsCleared).toBe(1);
  });
});

describe('v1.5 翻层与开局准备', () => {
  it('descend：未入廊 / 不在阶梯 / 试炼或祭坛待选时被拒，清理后可从阶梯进入下一层', () => {
    expect(createDungeonRig().dungeon.descend().ok).toBe(false);

    const { dungeon } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor = currentFloor(dungeon);
    expect(dungeon.descend()).toMatchObject({ ok: false });
    expect(run.floorIndex).toBe(1);

    // 真实进入守门试炼后，即使人已站在阶梯上也被锁
    const guardian = placeAdjacent(dungeon, 'guardian');
    expect(dungeon.move(guardian.dir).ok).toBe(true);
    expect(run.trial).not.toBeNull();
    teleportTo(dungeon, floor.stairsTile);
    expect(dungeon.descend().ok).toBe(false);
    expect(run.floorIndex).toBe(1);
    expect(dungeon.skipTrial().ok).toBe(true);
    expect(run.trial).toBeNull();

    // 非阶梯（起点）拒绝
    teleportToStart(dungeon);
    expect(dungeon.descend().ok).toBe(false);
    expect(run.floorIndex).toBe(1);

    // 祭坛待选时站在阶梯上仍被锁
    const altar = placeAdjacent(dungeon, 'altar');
    expect(dungeon.move(altar.dir).ok).toBe(true);
    expect(run.pendingAltarTile).toBe(altar.tileId);
    teleportTo(dungeon, floor.stairsTile);
    expect(dungeon.descend().ok).toBe(false);
    expect(run.floorIndex).toBe(1);
    expect(dungeon.skipAltar().ok).toBe(true);
    expect(run.pendingAltarTile).toBeNull();

    const down = dungeon.descend();
    expect(down.ok).toBe(true);
    expect(run.floorIndex).toBe(2);
    expect(run.playerTile).toBe(45);
  });

  it('descend 成功：第 2 层新起点、恢复 2 灯焰、floor2.prepared=true 并重置试炼/祭坛字段', () => {
    const { dungeon, save, events } = createDungeonRig();
    dungeon.beginRun(12345);
    const run = activeRun(dungeon);
    const floor1 = currentFloor(dungeon);
    run.lantern = 5;
    teleportTo(dungeon, floor1.stairsTile);
    floor1.pings.push({ tileId: floor1.stairsTile, type: 'stairs', source: 'wayfinder' });
    run.trial = null;
    run.pendingAltarTile = null;
    run.altarOptions = [];
    const changes: GameEvents['dungeon:floor-changed'][] = [];
    const sfxKinds: string[] = [];
    events.on('dungeon:floor-changed', (payload) => changes.push(payload));
    events.on('dungeon:sfx', ({ kind }) => sfxKinds.push(kind));

    const res = dungeon.descend();
    expect(res.ok).toBe(true);
    expect(run.floorIndex).toBe(2);
    expect(run.playerTile).toBe(45);
    expect(run.lantern).toBe(7);
    expect(run.lanternMax).toBe(12);
    expect(run.mossWickUsed).toBe(false);
    expect(run.trial).toBeNull();
    const floor2 = run.floors[1];
    expect(floor2.prepared).toBe(true);
    expect(floor2.tiles[45]).toMatchObject({ type: 'start', visited: true, discovered: true });
    expect(save.data.dungeon.stats.bestFloor).toBe(2);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      floorIndex: 2,
      name: '根须书库',
      lantern: 7,
      lanternMax: 12,
      restored: 2,
    });
    expect(sfxKinds[sfxKinds.length - 1]).toBe('floor');

    // 到达新层起点后不在阶梯上，再次 descend 被拒
    expect(dungeon.descend().ok).toBe(false);
    expect(run.floorIndex).toBe(2);
    expect(run.playerTile).toBe(45);
  });

  it('潮息护符 Lv.1/2 与归潮之心叠加翻层恢复量', () => {
    const cases: { breath: number; boons: DungeonBoonId[]; expected: number }[] = [
      { breath: 0, boons: [], expected: 2 },
      { breath: 1, boons: [], expected: 3 },
      { breath: 2, boons: [], expected: 4 },
      { breath: 0, boons: ['tide_grace'], expected: 4 },
      { breath: 1, boons: ['tide_grace'], expected: 5 },
      { breath: 2, boons: ['tide_grace'], expected: 6 },
    ];
    for (const testCase of cases) {
      installMemoryStorage();
      const rig = createDungeonRig();
      rig.save.data.dungeon.upgrades.tide_breath = testCase.breath;
      expect(rig.dungeon.beginRun(12345).ok).toBe(true);
      const run = activeRun(rig.dungeon);
      const floor = currentFloor(rig.dungeon);
      run.boons = [...testCase.boons];
      run.lantern = 5;
      teleportTo(rig.dungeon, floor.stairsTile);
      const changes: GameEvents['dungeon:floor-changed'][] = [];
      rig.events.on('dungeon:floor-changed', (payload) => changes.push(payload));
      expect(getDungeonDescendRestore(rig.save.data.dungeon, run.boons)).toBe(testCase.expected);
      expect(rig.dungeon.descend().ok).toBe(true);
      expect(run.floorIndex).toBe(2);
      expect(run.lantern).toBe(5 + testCase.expected);
      expect(changes).toHaveLength(1);
      expect(changes[0].restored).toBe(testCase.expected);
    }
  });

  it('潮路罗盘 Lv.1 用 wayfinder 标出本层潮汐阶梯', () => {
    const { dungeon, save } = createDungeonRig();
    save.data.dungeon.upgrades.wayfinder = 1;
    dungeon.beginRun(12345);
    const floor = currentFloor(dungeon);
    expect(floor.tiles[floor.stairsTile].type).toBe('stairs');
    const stairPings = floor.pings.filter(
      (ping) => ping.tileId === floor.stairsTile && ping.type === 'stairs' && ping.source === 'wayfinder',
    );
    expect(stairPings).toHaveLength(1);
  });

  it('潮路罗盘 Lv.2 另标出未解决的祭坛与守门回声', () => {
    const { dungeon, save } = createDungeonRig();
    save.data.dungeon.upgrades.wayfinder = 2;
    dungeon.beginRun(12345);
    const floor = currentFloor(dungeon);
    const wayfinderPings = floor.pings.filter((ping) => ping.source === 'wayfinder');
    for (const tileId of [findTile(floor, 'altar'), findTile(floor, 'guardian')]) {
      expect(
        wayfinderPings.some((ping) => ping.tileId === tileId && ping.type === floor.tiles[tileId].type),
      ).toBe(true);
    }
    expect(wayfinderPings.filter((ping) => ping.type === 'altar')).toHaveLength(
      floor.tiles.filter((tile) => tile.type === 'altar').length,
    );
    expect(wayfinderPings.filter((ping) => ping.type === 'guardian')).toHaveLength(1);
  });

  it('听潮直觉 Lv.1/2：开局探明最近 1/2 间石室，不访问、不扣灯焰、不增 steps', () => {
    for (const level of [1, 2] as const) {
      installMemoryStorage();
      const rig = createDungeonRig();
      rig.save.data.dungeon.upgrades.scout = level;
      let stepEvents = 0;
      rig.events.on('dungeon:step', () => stepEvents++);
      expect(rig.dungeon.beginRun(12345).ok).toBe(true);
      const run = activeRun(rig.dungeon);
      const floor = currentFloor(rig.dungeon);
      const dist = floodDistances(floor, 45);
      const expected = floor.tiles
        .map((tile, tileId) => ({ tile, tileId }))
        .filter(({ tile, tileId }) => tileId !== 45 && !tile.visited && dist[tileId] >= 0)
        .sort((a, b) => dist[a.tileId] - dist[b.tileId] || a.tileId - b.tileId)
        .slice(0, level)
        .map(({ tileId }) => tileId)
        .sort((a, b) => a - b);
      const discovered = floor.tiles
        .map((tile, tileId) => (tile.discovered && tileId !== 45 ? tileId : -1))
        .filter((tileId) => tileId >= 0)
        .sort((a, b) => a - b);
      expect(discovered).toEqual(expected);
      expect(discovered).toHaveLength(level);
      for (const tileId of discovered) {
        expect(floor.tiles[tileId].visited).toBe(false);
        expect(floor.tiles[tileId].resolved).toBe(false);
      }
      expect(run.lantern).toBe(12);
      expect(run.lanternMax).toBe(12);
      expect(run.visitedCount).toBe(0);
      expect(rig.save.data.dungeon.stats.steps).toBe(0);
      expect(floor.prepared).toBe(true);
      expect(stepEvents).toBe(0);
    }
  });
});

describe('v1.5 返航结算与星图', () => {
  it('extract：首次返航 summary 全字段正确，activeRun 清空、stats 更新，再次 extract 为 null', () => {
    const { dungeon, save, events } = createDungeonRig();
    const ended: GameEvents['dungeon:run-ended'][] = [];
    events.on('dungeon:run-ended', (payload) => ended.push(payload));
    expect(dungeon.beginRun(12345).ok).toBe(true);

    const summary = dungeon.extract();
    expect(summary).not.toBeNull();
    expect(summary).toEqual({
      reason: 'extracted',
      runId: 1,
      day: 1,
      floorIndex: 1,
      floorName: '汐音前厅',
      cleared: false,
      chambersVisited: 0,
      baseSand: 0,
      multiplier: 1,
      finalSand: 0,
      newRelics: [],
      newLore: [],
      sandTotal: 0,
      explorationBefore: 0,
      explorationCount: 0,
      rank: '潮声初闻',
      newBestFloor: true,
    });
    expect(dungeon.activeRun).toBeNull();
    expect(dungeon.inRun).toBe(false);
    expect(save.data.dungeon.stats).toMatchObject({
      runsCompleted: 1,
      runsCleared: 0,
      bestFloor: 1,
      sandEarned: 0,
      steps: 0,
    });
    expect(save.data.dungeon.sand).toBe(0);
    expect(ended).toEqual([summary]);

    const snapshot = cloneSave(save.data.dungeon);
    expect(dungeon.extract()).toBeNull();
    expect(save.data.dungeon).toEqual(snapshot);
    expect(ended).toHaveLength(1);
  });

  it('返航倍率：星砂锦囊 Lv.3 与遗珍叠加 1.45，floor(base×mult+1e-9) 逐笔入账', () => {
    const { dungeon, save } = createDungeonRig();
    save.data.dungeon.relics.push('star_pouch');
    save.data.dungeon.upgrades.satchel = 3;
    expect(getDungeonSandMultiplier(save.data.dungeon)).toBe(1.45);

    const cases: { base: number; final: number }[] = [
      { base: 3, final: 4 },
      { base: 7, final: 10 },
      { base: 10, final: 14 },
      { base: 20, final: 29 },
    ];
    let expectedWallet = 0;
    for (let index = 0; index < cases.length; index++) {
      expect(dungeon.beginRun(12345).ok).toBe(true);
      const run = activeRun(dungeon);
      run.sand = cases[index].base;
      if (index === 0) {
        run.foundRelics.push('tide_conch');
        run.foundLore.push('echo_bell');
      }
      const summary = dungeon.extract();
      expect(summary).not.toBeNull();
      expect(summary).toMatchObject({
        baseSand: cases[index].base,
        multiplier: 1.45,
        finalSand: cases[index].final,
      });
      if (index === 0) {
        expect(summary).toMatchObject({
          newRelics: ['tide_conch'],
          newLore: ['echo_bell'],
          explorationBefore: 4,
          explorationCount: 6,
          rank: '提灯客',
        });
      }
      expectedWallet += cases[index].final;
      expect(summary!.sandTotal).toBe(expectedWallet);
      expect(save.data.dungeon.sand).toBe(expectedWallet);
    }
    expect(save.data.dungeon.stats.sandEarned).toBe(expectedWallet);
    expect(save.data.dungeon.stats.runsCompleted).toBe(cases.length);
    expect(save.data.dungeon.stats.runsCleared).toBe(0);
    expect(save.data.dungeon.relics).toEqual(['star_pouch', 'tide_conch']);
    expect(save.data.dungeon.lore).toEqual(['echo_bell']);
  });

  it('bestFloor 与 newBestFloor：首次抵达高层会刷新，之后在较低层返航不刷新', () => {
    const { dungeon, save } = createDungeonRig();
    dungeon.beginRun(12345);
    teleportTo(dungeon, currentFloor(dungeon).stairsTile);
    expect(dungeon.descend().ok).toBe(true);
    const first = dungeon.extract();
    expect(first).toMatchObject({ floorIndex: 2, newBestFloor: true });
    expect(save.data.dungeon.stats.bestFloor).toBe(2);

    dungeon.beginRun(12345);
    const secondRun = activeRun(dungeon);
    expect(secondRun.bestFloorAtStart).toBe(2);
    const second = dungeon.extract();
    expect(second).toMatchObject({ floorIndex: 1, newBestFloor: false });
    expect(save.data.dungeon.stats.bestFloor).toBe(2);
    expect(save.data.dungeon.stats.runsCompleted).toBe(2);
  });

  it('星图购买：非法 id、余额不足、满级与远征中均被拒且不改数据；返航后可购买', () => {
    const { dungeon, save, events } = createDungeonRig();
    const data = save.data.dungeon;
    const bought: GameEvents['dungeon:upgrade-bought'][] = [];
    events.on('dungeon:upgrade-bought', (payload) => bought.push(payload));

    const initial = JSON.stringify(data);
    const bad = dungeon.buyUpgrade('nope' as DungeonUpgradeId);
    expect(bad.ok).toBe(false);
    expect(JSON.stringify(data)).toBe(initial);

    const poor = dungeon.buyUpgrade('lantern');
    expect(poor.ok).toBe(false);
    expect(data.sand).toBe(0);
    expect(data.upgrades.lantern).toBe(0);

    data.sand = 1000;
    data.upgrades.lantern = 3;
    const maxed = dungeon.buyUpgrade('lantern');
    expect(maxed.ok).toBe(false);
    expect(data.sand).toBe(1000);
    expect(data.upgrades.lantern).toBe(3);

    expect(dungeon.beginRun(12345).ok).toBe(true);
    const during = dungeon.buyUpgrade('satchel');
    expect(during.ok).toBe(false);
    expect(data.sand).toBe(1000);
    expect(data.upgrades.satchel).toBe(0);
    expect(bought).toHaveLength(0);

    expect(dungeon.extract()).not.toBeNull();
    const ok = dungeon.buyUpgrade('satchel');
    expect(ok.ok).toBe(true);
    expect(data.sand).toBe(990);
    expect(data.upgrades.satchel).toBe(1);
    expect(bought).toHaveLength(1);
    expect(bought[0]).toMatchObject({
      upgradeId: 'satchel',
      level: 1,
      cost: 10,
      sand: 990,
      name: '星砂锦囊',
      effectText: '返航星潮砂 +10%',
    });
  });

  it('星图五轨 12 级总价 296：逐轨逐级购买可全部点满且最终余额 704', () => {
    const { dungeon, save, events } = createDungeonRig();
    save.data.dungeon.sand = 1000;
    const bought: GameEvents['dungeon:upgrade-bought'][] = [];
    events.on('dungeon:upgrade-bought', (payload) => bought.push(payload));
    let spent = 0;
    for (const def of DUNGEON_UPGRADES) {
      for (let level = 1; level <= def.maxLevel; level++) {
        const res = dungeon.buyUpgrade(def.id);
        expect(res.ok).toBe(true);
        spent += def.costs[level - 1];
        expect(save.data.dungeon.upgrades[def.id]).toBe(level);
      }
      expect(dungeon.buyUpgrade(def.id).ok).toBe(false);
    }
    expect(spent).toBe(DUNGEON_UPGRADE_TOTAL_COST);
    expect(spent).toBe(296);
    expect(save.data.dungeon.sand).toBe(1000 - 296);
    expect(save.data.dungeon.sand).toBe(704);
    expect(getDungeonUpgradeLevelSum(save.data.dungeon)).toBe(12);
    for (const def of DUNGEON_UPGRADES) {
      expect(save.data.dungeon.upgrades[def.id]).toBe(def.maxLevel);
      expect(nextDungeonUpgradeCost(save.data.dungeon, def.id)).toBeNull();
      expect(dungeon.buyUpgrade(def.id).ok).toBe(false);
    }
    expect(bought).toHaveLength(12);
    expect(bought.reduce((sum, entry) => sum + entry.cost, 0)).toBe(296);
    expect(save.data.dungeon.sand).toBe(704);
    expect(getDungeonMaxLantern(save.data.dungeon)).toBe(18);
    expect(getDungeonSandMultiplier(save.data.dungeon)).toBeCloseTo(1.3, 10);
    expect(getDungeonDescendRestore(save.data.dungeon, [])).toBe(4);
    expect(getDungeonExplorationCount(save.data.dungeon)).toBe(12);
    expect(DUNGEON_TOTAL_PROGRESS).toBe(27);
    expect(DUNGEON_RELIC_IDS.length).toBe(6);
  });
});

describe('v1.5 存档续玩、确定性与新手引导', () => {
  it('存档续玩：祭坛待选从同一存档恢复，选择后不重复发奖', () => {
    const rig = createDungeonRig();
    expect(rig.dungeon.beginRun(12345).ok).toBe(true);
    const run = activeRun(rig.dungeon);
    const { dir, tileId } = placeAdjacent(rig.dungeon, 'altar');
    expect(rig.dungeon.move(dir).ok).toBe(true);
    expect(run.pendingAltarTile).toBe(tileId);
    const options = [...run.altarOptions];
    expect(options).toHaveLength(3);
    const savedRun = JSON.parse(JSON.stringify(run)) as DungeonRunState;
    const savedData = cloneSave(rig.save.data.dungeon);
    rig.save.flush();
    const stored = localStorage.getItem('windisle_drift_save_v12');
    expect(stored).not.toBeNull();
    expect((JSON.parse(stored!) as { dungeon: DungeonSaveData }).dungeon.activeRun).toEqual(savedRun);

    const rig2 = createDungeonRig();
    expect(rig2.save.data.dungeon).toEqual(savedData);
    expect(rig2.dungeon.activeRun).toEqual(savedRun);
    expect(rig2.dungeon.activeRun?.pendingAltarTile).toBe(tileId);
    expect(rig2.dungeon.activeRun?.altarOptions).toEqual(options);
    expect(rig2.dungeon.inRun).toBe(true);

    const pick = options[0];
    expect(rig2.dungeon.chooseBoon(pick).ok).toBe(true);
    const after = activeRun(rig2.dungeon);
    expect(after.boons).toEqual([pick]);
    expect(after.pendingAltarTile).toBeNull();
    expect(after.altarOptions).toEqual([]);
    expect(rig2.save.data.dungeon.stats.altars).toBe(1);
    expect(currentFloor(rig2.dungeon).tiles[tileId].resolved).toBe(true);
    rig2.save.flush();

    const rig3 = createDungeonRig();
    expect(rig3.dungeon.activeRun).toEqual(JSON.parse(JSON.stringify(after)) as DungeonRunState);
    expect(rig3.dungeon.chooseBoon(pick).ok).toBe(false);
    expect(rig3.dungeon.move(DIRECTION_OPPOSITE[dir])).toMatchObject({ ok: true, fresh: false, cost: 0 });
    const revisit = rig3.dungeon.move(dir);
    expect(revisit.ok).toBe(true);
    expect(rig3.dungeon.activeRun?.pendingAltarTile).toBeNull();
    expect(rig3.save.data.dungeon.stats.altars).toBe(1);
    expect(rig3.dungeon.activeRun?.boons).toEqual([pick]);
  });

  it('存档续玩：试炼进度从同一存档恢复，完成与返航只发一次奖', () => {
    const rig = createDungeonRig();
    expect(rig.dungeon.beginRun(12345).ok).toBe(true);
    const run = activeRun(rig.dungeon);
    const { dir, tileId } = placeAdjacent(rig.dungeon, 'guardian');
    expect(rig.dungeon.move(dir).ok).toBe(true);
    const sequence = [...run.trial!.sequence];
    expect(sequence).toHaveLength(3);
    expect(rig.dungeon.submitRune(sequence[0])).toMatchObject({ ok: true, correct: true, progress: 1 });
    expect(run.lantern).toBe(11); // 进入守门试炼扣 1，正确提交不扣灯焰
    rig.save.flush();

    const rig2 = createDungeonRig();
    expect(rig2.dungeon.activeRun).toEqual(JSON.parse(JSON.stringify(run)) as DungeonRunState);
    const restoredTrial = rig2.dungeon.activeRun!.trial!;
    expect(restoredTrial.progress).toBe(1);
    expect(restoredTrial.sequence).toEqual(sequence);
    expect(rig2.dungeon.submitRune(sequence[1])).toMatchObject({ correct: true, solved: false, progress: 2 });
    const final = rig2.dungeon.submitRune(sequence[2]);
    expect(final).toMatchObject({ correct: true, solved: true, finished: false });
    expect(rig2.dungeon.activeRun?.trial).toBeNull();
    expect(rig2.save.data.dungeon.sand).toBe(0); // 尚未返航，仍在 run.sand
    const after = activeRun(rig2.dungeon);
    expect(after.sand).toBe(4);
    expect(currentFloor(rig2.dungeon).tiles[tileId].resolved).toBe(true);
    expect(rig2.save.data.dungeon.stats.guardians).toBe(1);
    rig2.save.flush();

    const rig3 = createDungeonRig();
    expect(rig3.dungeon.activeRun).toEqual(JSON.parse(JSON.stringify(after)) as DungeonRunState);
    expect(rig3.dungeon.move(DIRECTION_OPPOSITE[dir])).toMatchObject({ ok: true, fresh: false });
    const reenter = rig3.dungeon.move(dir);
    expect(reenter.ok).toBe(true);
    expect(rig3.dungeon.activeRun?.trial).toBeNull();
    expect(rig3.dungeon.submitRune(sequence[0])).toMatchObject({ ok: false });
    expect(rig3.dungeon.activeRun?.sand).toBe(4);
    expect(rig3.save.data.dungeon.stats.guardians).toBe(1);

    const summary = rig3.dungeon.extract();
    expect(summary).toMatchObject({ baseSand: 4, finalSand: 4, sandTotal: 4, reason: 'extracted' });
    expect(rig3.save.data.dungeon.sand).toBe(4);
    expect(rig3.save.data.dungeon.stats.runsCompleted).toBe(1);
    expect(rig3.save.data.dungeon.stats.guardians).toBe(1);
  });

  it('同种子两套系统生成一致远征；缺省种子按 day 与 runsStarted 派生，不同种子布局不同', () => {
    const a = createDungeonRig();
    const b = createDungeonRig();
    expect(a.dungeon.beginRun(777).ok).toBe(true);
    expect(b.dungeon.beginRun(777).ok).toBe(true);
    expect(a.dungeon.activeRun).toEqual(b.dungeon.activeRun);
    expect(a.dungeon.activeRun).not.toBe(b.dungeon.activeRun);

    installMemoryStorage();
    const c = createDungeonRig();
    expect(c.dungeon.beginRun(778).ok).toBe(true);
    expect(c.dungeon.activeRun?.floors[0].links).not.toEqual(a.dungeon.activeRun?.floors[0].links);

    installMemoryStorage();
    const d = createDungeonRig();
    expect(d.dungeon.beginRun().ok).toBe(true);
    expect(d.dungeon.activeRun?.id).toBe(1);
    expect(d.dungeon.activeRun?.seed).toBe(deriveDungeonRunSeed(1, 1));
    expect(d.dungeon.activeRun?.floors).toHaveLength(3);
  });

  it('markIntroSeen 幂等：仅首次写入并 touch', () => {
    const { dungeon, save } = createDungeonRig();
    const touch = vi.spyOn(save, 'touch');
    expect(save.data.dungeon.introSeen).toBe(false);
    dungeon.markIntroSeen();
    expect(save.data.dungeon.introSeen).toBe(true);
    expect(touch).toHaveBeenCalledTimes(1);
    dungeon.markIntroSeen();
    expect(save.data.dungeon.introSeen).toBe(true);
    expect(touch).toHaveBeenCalledTimes(1);
    touch.mockRestore();
  });
});
