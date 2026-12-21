import { describe, expect, it } from 'vitest';
import {
  CLOISTER_LAYOUT,
  DUNGEON_BASE_LANTERN,
  DUNGEON_BOON_IDS,
  DUNGEON_BOONS,
  DUNGEON_CELL_COUNT,
  DUNGEON_DESCEND_LANTERN,
  DUNGEON_DIRECTIONS,
  DUNGEON_FLOORS,
  DUNGEON_GRID_SIZE,
  DUNGEON_LORE_IDS,
  DUNGEON_LORES,
  DUNGEON_MAX_LANTERN_CAP,
  DUNGEON_MAX_RUNS,
  DUNGEON_MAX_SAND,
  DUNGEON_MAX_STAT,
  DUNGEON_MOSS_LANTERN,
  DUNGEON_RELIC_IDS,
  DUNGEON_RELICS,
  DUNGEON_RANKS,
  DUNGEON_RUNE_IDS,
  DUNGEON_RUNES,
  DUNGEON_START_TILE,
  DUNGEON_TILE_META,
  DUNGEON_TILE_TYPES,
  DUNGEON_TOTAL_PROGRESS,
  DUNGEON_UPGRADE_IDS,
  DUNGEON_UPGRADE_TOTAL_COST,
  DUNGEON_UPGRADE_TOTAL_LEVELS,
  DUNGEON_UPGRADES,
  DIRECTION_BITS,
  DIRECTION_OPPOSITE,
  altarBoonOptions,
  defaultDungeonData,
  defaultDungeonStats,
  defaultDungeonUpgrades,
  dungeonFloorDef,
  dungeonLoreDef,
  dungeonRelicDef,
  dungeonRuneSequence,
  dungeonUpgradeDef,
  dungeonUpgradeLevel,
  floodDistances,
  generateDungeonFloor,
  generateDungeonRun,
  getDungeonDescendRestore,
  getDungeonExplorationCount,
  getDungeonMaxLantern,
  getDungeonNeighbor,
  getDungeonRank,
  getDungeonSandMultiplier,
  getDungeonUpgradeLevelSum,
  hasDungeonProgress,
  isDungeonBoonId,
  isDungeonLoreId,
  isDungeonRelicId,
  isDungeonTileType,
  isDungeonUpgradeId,
  isInsideCloisterPaved,
  isNearCloisterInteraction,
  nextDungeonUpgradeCost,
  sanitizeDungeonData,
  tileCoords,
  tileHasLink,
} from '../src/config/v15Config';
import type {
  DungeonBoonId,
  DungeonFloorState,
  DungeonLoreId,
  DungeonRelicId,
  DungeonRuneId,
  DungeonRunState,
  DungeonSaveData,
  DungeonTileState,
  DungeonTileType,
} from '../src/config/v15Config';

const ALL_RELIC_POOL: readonly DungeonRelicId[] = DUNGEON_RELIC_IDS;
const ALL_LORE_POOL: readonly DungeonLoreId[] = DUNGEON_LORE_IDS;

function countTiles(floor: DungeonFloorState, type: DungeonTileType): number {
  return floor.tiles.filter((tile) => tile.type === type).length;
}

function tilesOfType(
  floor: DungeonFloorState,
  type: DungeonTileType,
): { tileId: number; tile: DungeonTileState }[] {
  return floor.tiles
    .map((tile, tileId) => ({ tile, tileId }))
    .filter((entry) => entry.tile.type === type);
}

/** 满池（所有遗珍/回声都未拥有）时的生成保底断言。 */
function expectFullPoolFloorInvariants(floor: DungeonFloorState): void {
  const def = DUNGEON_FLOORS[floor.index - 1];
  expect(floor.index).toBe(def.index);
  expect(floor.id).toBe(def.id);
  expect(floor.tiles).toHaveLength(DUNGEON_CELL_COUNT);
  expect(floor.links).toHaveLength(DUNGEON_CELL_COUNT);
  expect(floor.startTile).toBe(DUNGEON_START_TILE);
  expect(floor.prepared).toBe(false);
  expect(floor.pings).toEqual([]);

  for (let tileId = 0; tileId < DUNGEON_CELL_COUNT; tileId++) {
    const bits = floor.links[tileId];
    expect(Number.isInteger(bits)).toBe(true);
    expect(bits).toBeGreaterThanOrEqual(0);
    expect(bits).toBeLessThanOrEqual(15);
    for (const dir of DUNGEON_DIRECTIONS) {
      const neighbor = getDungeonNeighbor(tileId, dir);
      const linked = tileHasLink(floor.links, tileId, dir);
      expect(linked).toBe((bits & DIRECTION_BITS[dir]) !== 0);
      if (neighbor === null) {
        expect(linked).toBe(false);
      } else {
        expect(tileHasLink(floor.links, neighbor, DIRECTION_OPPOSITE[dir])).toBe(linked);
        expect(getDungeonNeighbor(neighbor, DIRECTION_OPPOSITE[dir])).toBe(tileId);
      }
    }
  }

  const dist = floodDistances(floor, DUNGEON_START_TILE);
  expect(dist).toHaveLength(DUNGEON_CELL_COUNT);
  expect(dist.every((distance) => distance >= 0)).toBe(true);
  expect(dist[DUNGEON_START_TILE]).toBe(0);

  const allowedRelicIds = DUNGEON_RELICS.filter((relic) => relic.floor === floor.index).map((relic) => relic.id);
  const allowedLoreIds = DUNGEON_LORES.filter((lore) => lore.floor === floor.index).map((lore) => lore.id);
  floor.tiles.forEach((tile, tileId) => {
    expect(isDungeonTileType(tile.type)).toBe(true);
    if (tileId === DUNGEON_START_TILE) {
      expect(tile).toMatchObject({ type: 'start', discovered: true, visited: true, resolved: true });
    } else {
      expect(tile.type).not.toBe('start');
      expect(tile.discovered).toBe(false);
      expect(tile.visited).toBe(false);
    }
    expect(tile.resolved).toBe(tile.type === 'start' || tile.type === 'stairs');
    if (tile.type === 'relic') {
      expect(isDungeonRelicId(tile.relicId)).toBe(true);
      expect(allowedRelicIds).toContain(tile.relicId);
      expect(tile.loreId).toBeUndefined();
    } else if (tile.type === 'lore') {
      expect(isDungeonLoreId(tile.loreId)).toBe(true);
      expect(allowedLoreIds).toContain(tile.loreId);
      expect(tile.relicId).toBeUndefined();
    } else {
      expect(tile.relicId).toBeUndefined();
      expect(tile.loreId).toBeUndefined();
    }
  });

  expect(countTiles(floor, 'start')).toBe(1);
  expect(countTiles(floor, 'guardian')).toBe(1);
  expect(countTiles(floor, 'moss')).toBe(2);
  expect(countTiles(floor, 'altar')).toBe(floor.index === 1 ? 1 : 2);
  expect(countTiles(floor, 'treasure')).toBeGreaterThanOrEqual(floor.index === 1 ? 3 : 4);

  const stairsType: DungeonTileType = floor.index === 3 ? 'heart' : 'stairs';
  const otherStairsType: DungeonTileType = floor.index === 3 ? 'stairs' : 'heart';
  expect(countTiles(floor, stairsType)).toBe(1);
  expect(countTiles(floor, otherStairsType)).toBe(0);
  expect(floor.tiles[floor.stairsTile].type).toBe(stairsType);
  expect(floor.stairsTile).not.toBe(DUNGEON_START_TILE);
  expect(dist[floor.stairsTile]).toBeGreaterThanOrEqual(2);
  expect(dist[floor.stairsTile]).toBeLessThanOrEqual(def.pathTarget);

  const relicTiles = tilesOfType(floor, 'relic');
  expect(relicTiles).toHaveLength(2);
  const loreTiles = tilesOfType(floor, 'lore');
  expect(loreTiles).toHaveLength(3);
  const relicIds = relicTiles.map(({ tile }) => tile.relicId);
  const loreIds = loreTiles.map(({ tile }) => tile.loreId);
  expect(new Set(relicIds).size).toBe(2);
  expect(new Set(loreIds).size).toBe(3);
  for (const relicId of relicIds) expect(allowedRelicIds).toContain(relicId);
  for (const loreId of loreIds) expect(allowedLoreIds).toContain(loreId);
}

function makeActiveRun(seed = 12345, id = 1, day = 1): DungeonRunState {
  const floors = generateDungeonRun(seed, day, id, ALL_RELIC_POOL, ALL_LORE_POOL);
  return {
    id,
    seed,
    day,
    bestFloorAtStart: 0,
    explorationAtStart: 0,
    floorIndex: 1,
    floors,
    playerTile: DUNGEON_START_TILE,
    lantern: DUNGEON_BASE_LANTERN,
    lanternMax: DUNGEON_BASE_LANTERN,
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
}

function makeRunWithTrial(id = 1): DungeonRunState {
  const run = makeActiveRun(12345, id, 2);
  const floor = run.floors[0];
  const tileId = floor.tiles.findIndex((tile) => tile.type === 'guardian');
  floor.tiles[tileId] = { ...floor.tiles[tileId], discovered: true, visited: true };
  run.playerTile = tileId;
  run.trial = {
    tileId,
    sequence: dungeonRuneSequence(run.seed, 1, tileId, 3),
    progress: 1,
    isFinal: false,
    failures: 2,
  };
  return run;
}

function makeRunWithAltar(id = 1): DungeonRunState {
  const run = makeActiveRun(12345, id, 2);
  const floor = run.floors[0];
  const tileId = floor.tiles.findIndex((tile) => tile.type === 'altar');
  floor.tiles[tileId] = { ...floor.tiles[tileId], discovered: true, visited: true };
  run.playerTile = tileId;
  run.pendingAltarTile = tileId;
  run.altarOptions = altarBoonOptions(run.seed, 1, tileId, []);
  return run;
}

function bankData(): DungeonSaveData {
  return {
    introSeen: true,
    runsStarted: 3,
    sand: 77,
    relics: ['tide_conch', 'moss_wick'],
    lore: ['echo_bell', 'echo_well'],
    upgrades: { lantern: 1, satchel: 2, wayfinder: 1, tide_breath: 0, scout: 1 },
    stats: {
      steps: 12,
      runsCompleted: 2,
      runsCleared: 1,
      bestFloor: 2,
      treasures: 3,
      guardians: 2,
      altars: 1,
      moss: 4,
      sandEarned: 50,
    },
    activeRun: makeActiveRun(12345, 3, 2),
  };
}

function sanitizeWithActiveRun(activeRun: unknown): DungeonSaveData {
  return sanitizeDungeonData({ ...bankData(), activeRun });
}

function dataWithExploration(count: number): DungeonSaveData {
  const data = defaultDungeonData();
  let left = count;
  const relicCount = Math.min(left, DUNGEON_RELIC_IDS.length);
  data.relics = DUNGEON_RELIC_IDS.slice(0, relicCount);
  left -= relicCount;
  const loreCount = Math.min(left, DUNGEON_LORE_IDS.length);
  data.lore = DUNGEON_LORE_IDS.slice(0, loreCount);
  left -= loreCount;
  for (const def of DUNGEON_UPGRADES) {
    const level = Math.min(left, def.maxLevel);
    data.upgrades[def.id] = level;
    left -= level;
  }
  if (left !== 0) throw new Error(`cannot build exploration ${count}`);
  return data;
}

describe('v1.5 回廊配置与数值公式', () => {
  it('三层、十类石室、六遗珍、九回声、六祝福与五条星图轨道配置完整', () => {
    expect(DUNGEON_FLOORS).toHaveLength(3);
    expect(DUNGEON_FLOORS.map((floor) => floor.index)).toEqual([1, 2, 3]);
    expect(DUNGEON_FLOORS.map((floor) => floor.id)).toEqual(['tide_hall', 'root_library', 'star_well']);
    expect(DUNGEON_FLOORS.map((floor) => floor.pathTarget)).toEqual([8, 9, 10]);
    expect(DUNGEON_FLOORS.map((floor) => floor.guardianSequenceLength)).toEqual([3, 4, 4]);
    expect(DUNGEON_FLOORS.map((floor) => floor.heartSequenceLength)).toEqual([0, 0, 5]);
    expect(DUNGEON_FLOORS.map((floor) => floor.treasureSand)).toEqual([3, 5, 7]);
    expect(DUNGEON_FLOORS.map((floor) => floor.guardianSand)).toEqual([4, 6, 8]);
    expect(DUNGEON_FLOORS[2].heartName).toBe('星井之心');
    expect(DUNGEON_FLOORS[0].heartName).toBeNull();
    expect(DUNGEON_FLOORS[1].heartName).toBeNull();
    for (const floor of DUNGEON_FLOORS) {
      expect(floor.name.length).toBeGreaterThan(0);
      expect(floor.subtitle.length).toBeGreaterThan(0);
      expect(floor.guardianName.length).toBeGreaterThan(0);
      expect(floor.guardianIntro.length).toBeGreaterThan(0);
      expect(floor.guardianPass.length).toBeGreaterThan(0);
      for (const color of Object.values(floor.palette)) expect(Number.isInteger(color)).toBe(true);
    }
    expect(dungeonFloorDef(2).id).toBe('root_library');
    expect(dungeonFloorDef(0).id).toBe('tide_hall');
    expect(dungeonFloorDef(99).id).toBe('star_well');

    expect(DUNGEON_TILE_TYPES).toHaveLength(10);
    expect(Object.keys(DUNGEON_TILE_META).sort()).toEqual([...DUNGEON_TILE_TYPES].sort());
    for (const type of DUNGEON_TILE_TYPES) {
      const meta = DUNGEON_TILE_META[type];
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.glyph.length).toBeGreaterThan(0);
      expect(meta.icon.length).toBeGreaterThan(0);
      expect(meta.summary.length).toBeGreaterThan(0);
      expect(isDungeonTileType(type)).toBe(true);
    }
    expect(isDungeonTileType('boss')).toBe(false);
    expect(isDungeonTileType(1)).toBe(false);

    expect(DUNGEON_RELICS).toHaveLength(6);
    expect(DUNGEON_RELICS.map((relic) => relic.id)).toEqual([...DUNGEON_RELIC_IDS]);
    expect(new Set(DUNGEON_RELIC_IDS).size).toBe(6);
    for (const floorIndex of [1, 2, 3] as const) {
      const onFloor = DUNGEON_RELICS.filter((relic) => relic.floor === floorIndex);
      expect(onFloor).toHaveLength(2);
      for (const relic of onFloor) {
        expect(dungeonRelicDef(relic.id).id).toBe(relic.id);
        expect(relic.name.length).toBeGreaterThan(0);
        expect(relic.effect.length).toBeGreaterThan(0);
        expect(relic.effectShort.length).toBeGreaterThan(0);
        expect(relic.lore.length).toBeGreaterThan(0);
        expect(isDungeonRelicId(relic.id)).toBe(true);
      }
    }
    expect(isDungeonRelicId('nope')).toBe(false);

    expect(DUNGEON_LORES).toHaveLength(9);
    expect(DUNGEON_LORES.map((lore) => lore.id)).toEqual([...DUNGEON_LORE_IDS]);
    expect(new Set(DUNGEON_LORE_IDS).size).toBe(9);
    expect(DUNGEON_LORES.map((lore) => lore.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const floorIndex of [1, 2, 3] as const) {
      expect(DUNGEON_LORES.filter((lore) => lore.floor === floorIndex)).toHaveLength(3);
    }
    for (const lore of DUNGEON_LORES) {
      expect(lore.title.length).toBeGreaterThan(0);
      expect(lore.whisper.length).toBeGreaterThan(0);
      expect(lore.body.length).toBeGreaterThan(0);
      expect(dungeonLoreDef(lore.id).id).toBe(lore.id);
      expect(isDungeonLoreId(lore.id)).toBe(true);
    }
    expect(isDungeonLoreId('nope')).toBe(false);

    expect(DUNGEON_BOONS).toHaveLength(6);
    expect(DUNGEON_BOONS.map((boon) => boon.id)).toEqual([...DUNGEON_BOON_IDS]);
    expect(new Set(DUNGEON_BOON_IDS).size).toBe(6);
    for (const boon of DUNGEON_BOONS) {
      expect(isDungeonBoonId(boon.id)).toBe(true);
      expect(boon.name.length).toBeGreaterThan(0);
      expect(boon.copy.length).toBeGreaterThan(0);
      expect(boon.effectSummary.length).toBeGreaterThan(0);
    }
    expect(isDungeonBoonId('nope')).toBe(false);

    expect(DUNGEON_UPGRADES).toHaveLength(5);
    expect(DUNGEON_UPGRADES.map((upgrade) => upgrade.id)).toEqual([...DUNGEON_UPGRADE_IDS]);
    expect(DUNGEON_UPGRADES.map((upgrade) => upgrade.maxLevel)).toEqual([3, 3, 2, 2, 2]);
    let totalCost = 0;
    let totalLevels = 0;
    for (const def of DUNGEON_UPGRADES) {
      expect(def.costs).toHaveLength(def.maxLevel);
      expect(def.levelEffects).toHaveLength(def.maxLevel);
      expect(isDungeonUpgradeId(def.id)).toBe(true);
      expect(dungeonUpgradeDef(def.id).id).toBe(def.id);
      for (const cost of def.costs) {
        expect(Number.isInteger(cost)).toBe(true);
        expect(cost).toBeGreaterThan(0);
        totalCost += cost;
      }
      totalLevels += def.maxLevel;
    }
    expect(totalCost).toBe(296);
    expect(DUNGEON_UPGRADE_TOTAL_COST).toBe(296);
    expect(DUNGEON_UPGRADES.map((upgrade) => upgrade.costs.reduce((sum, cost) => sum + cost, 0))).toEqual([
      82, 82, 52, 40, 40,
    ]);
    expect(totalLevels).toBe(12);
    expect(DUNGEON_UPGRADE_TOTAL_LEVELS).toBe(12);
    expect(DUNGEON_TOTAL_PROGRESS).toBe(27);
    expect(DUNGEON_RELICS.length + DUNGEON_LORES.length + totalLevels).toBe(27);
    expect(isDungeonUpgradeId('nope')).toBe(false);

    expect(DUNGEON_RUNE_IDS).toHaveLength(3);
    expect(DUNGEON_RUNES.map((rune) => rune.index)).toEqual([0, 1, 2]);
    expect(DUNGEON_RUNES.map((rune) => rune.id)).toEqual([...DUNGEON_RUNE_IDS]);
    for (const rune of DUNGEON_RUNES) {
      expect(rune.name.length).toBeGreaterThan(0);
      expect(rune.glyph.length).toBeGreaterThan(0);
      expect(rune.toneHz).toBeGreaterThan(0);
    }

    expect(DUNGEON_RANKS.map((rank) => rank.min)).toEqual([0, 4, 10, 17, 23, 27]);
    expect(new Set(DUNGEON_RANKS.map((rank) => rank.title)).size).toBe(DUNGEON_RANKS.length);
    expect(DUNGEON_RANKS[0].min).toBe(0);
    expect(DUNGEON_RANKS[DUNGEON_RANKS.length - 1].min).toBe(DUNGEON_TOTAL_PROGRESS);
    for (let i = 1; i < DUNGEON_RANKS.length; i++) {
      expect(DUNGEON_RANKS[i].min).toBeGreaterThan(DUNGEON_RANKS[i - 1].min);
    }

    expect(DUNGEON_GRID_SIZE).toBe(7);
    expect(DUNGEON_CELL_COUNT).toBe(49);
    expect(DUNGEON_START_TILE).toBe(45);
    expect(DUNGEON_BASE_LANTERN).toBe(12);
    expect(DUNGEON_MOSS_LANTERN).toBe(3);
    expect(DUNGEON_DESCEND_LANTERN).toBe(2);
    expect(DUNGEON_MAX_LANTERN_CAP).toBe(40);
  });

  it('defaultDungeonData 每次返回独立的数组/对象引用，初始进度为零', () => {
    const a = defaultDungeonData();
    const b = defaultDungeonData();
    const zero = {
      introSeen: false,
      runsStarted: 0,
      sand: 0,
      relics: [],
      lore: [],
      upgrades: defaultDungeonUpgrades(),
      stats: defaultDungeonStats(),
      activeRun: null,
    };
    expect(a).toEqual(zero);
    expect(b).toEqual(zero);
    expect(a).not.toBe(b);
    expect(a.relics).not.toBe(b.relics);
    expect(a.lore).not.toBe(b.lore);
    expect(a.upgrades).not.toBe(b.upgrades);
    expect(a.stats).not.toBe(b.stats);

    a.relics.push('tide_conch');
    a.lore.push('echo_bell');
    a.upgrades.lantern = 2;
    a.stats.steps = 3;
    expect(b).toEqual(zero);
    expect(defaultDungeonUpgrades()).toEqual({ lantern: 0, satchel: 0, wayfinder: 0, tide_breath: 0, scout: 0 });
    expect(defaultDungeonStats()).toEqual({
      steps: 0,
      runsCompleted: 0,
      runsCleared: 0,
      bestFloor: 0,
      treasures: 0,
      guardians: 0,
      altars: 0,
      moss: 0,
      sandEarned: 0,
    });
    expect(Object.keys(defaultDungeonUpgrades()).sort()).toEqual([...DUNGEON_UPGRADE_IDS].sort());
    expect(getDungeonUpgradeLevelSum(defaultDungeonData())).toBe(0);
    expect(getDungeonExplorationCount(defaultDungeonData())).toBe(0);
    expect(hasDungeonProgress(defaultDungeonData())).toBe(false);
    expect(getDungeonUpgradeLevelSum(a)).toBe(2);
    expect(getDungeonExplorationCount(a)).toBe(4);
  });

  it('灯焰上限、返航倍率、翻层恢复与升级价格符合数值表', () => {
    const data = defaultDungeonData();
    expect(getDungeonMaxLantern(data)).toBe(12);
    data.upgrades.lantern = 1;
    expect(getDungeonMaxLantern(data)).toBe(14);
    data.upgrades.lantern = 2;
    expect(getDungeonMaxLantern(data)).toBe(16);
    data.upgrades.lantern = 3;
    expect(getDungeonMaxLantern(data)).toBe(18);
    data.relics.push('tide_conch');
    expect(getDungeonMaxLantern(data)).toBe(20);
    data.upgrades.lantern = 0;
    expect(getDungeonMaxLantern(data)).toBe(14);

    data.relics = [];
    data.upgrades = defaultDungeonUpgrades();
    expect(getDungeonSandMultiplier(data)).toBe(1);
    for (const [level, expected] of [
      [1, 1.1],
      [2, 1.2],
      [3, 1.3],
    ] as const) {
      data.upgrades.satchel = level;
      expect(getDungeonSandMultiplier(data)).toBeCloseTo(expected, 10);
    }
    data.relics.push('star_pouch');
    expect(getDungeonSandMultiplier(data)).toBeCloseTo(1.45, 10);
    data.upgrades.satchel = 1;
    expect(getDungeonSandMultiplier(data)).toBeCloseTo(1.25, 10);
    data.relics = ['star_pouch'];
    data.upgrades.satchel = 0;
    expect(getDungeonSandMultiplier(data)).toBeCloseTo(1.15, 10);

    const restoreData = defaultDungeonData();
    expect(getDungeonDescendRestore(restoreData, [])).toBe(DUNGEON_DESCEND_LANTERN);
    restoreData.upgrades.tide_breath = 1;
    expect(getDungeonDescendRestore(restoreData, [])).toBe(3);
    restoreData.upgrades.tide_breath = 2;
    expect(getDungeonDescendRestore(restoreData, [])).toBe(4);
    expect(getDungeonDescendRestore(restoreData, ['tide_grace'])).toBe(6);
    restoreData.upgrades.tide_breath = 1;
    expect(getDungeonDescendRestore(restoreData, ['tide_grace'])).toBe(5);
    restoreData.upgrades.tide_breath = 0;
    expect(getDungeonDescendRestore(restoreData, ['tide_grace'])).toBe(4);
    expect(getDungeonDescendRestore(restoreData, ['ember_heart'])).toBe(2);

    const costData = defaultDungeonData();
    expect(nextDungeonUpgradeCost(costData, 'lantern')).toBe(10);
    costData.upgrades.lantern = 1;
    expect(nextDungeonUpgradeCost(costData, 'lantern')).toBe(24);
    costData.upgrades.lantern = 2;
    expect(nextDungeonUpgradeCost(costData, 'lantern')).toBe(48);
    costData.upgrades.lantern = 3;
    expect(nextDungeonUpgradeCost(costData, 'lantern')).toBeNull();
    for (const def of DUNGEON_UPGRADES) {
      expect(nextDungeonUpgradeCost(defaultDungeonData(), def.id)).toBe(def.costs[0]);
    }

    costData.upgrades.lantern = 99;
    expect(dungeonUpgradeLevel(costData, 'lantern')).toBe(3);
    costData.upgrades.lantern = -2;
    expect(dungeonUpgradeLevel(costData, 'lantern')).toBe(0);
    costData.upgrades.lantern = 1.9;
    expect(dungeonUpgradeLevel(costData, 'lantern')).toBe(1);
    costData.upgrades.lantern = Number.NaN;
    expect(dungeonUpgradeLevel(costData, 'lantern')).toBe(0);
  });

  it('探索度 = 遗珍 + 回声 + 星图等级，头衔在 0/4/10/17/23/27 边界切换', () => {
    const boundaries: [number, string, number | null][] = [
      [0, '潮声初闻', 4],
      [3, '潮声初闻', 4],
      [4, '提灯客', 10],
      [9, '提灯客', 10],
      [10, '拾遗人', 17],
      [16, '拾遗人', 17],
      [17, '守灯人', 23],
      [22, '守灯人', 23],
      [23, '回廊知音', 27],
      [26, '回廊知音', 27],
      [27, '沉眠回廊的主人', null],
    ];
    for (const [count, title, nextMin] of boundaries) {
      const data = dataWithExploration(count);
      expect(getDungeonExplorationCount(data)).toBe(count);
      const rank = getDungeonRank(data);
      expect(rank.title, `exploration ${count}`).toBe(title);
      expect(rank.min).toBeLessThanOrEqual(count);
      expect(rank.nextMin).toBe(nextMin);
      expect(rank.nextTitle).toBe(nextMin === null ? null : getDungeonRank(dataWithExploration(nextMin)).title);
    }
    expect(getDungeonRank(dataWithExploration(0))).toMatchObject({
      title: '潮声初闻',
      min: 0,
      nextTitle: '提灯客',
      nextMin: 4,
    });
    expect(getDungeonRank(dataWithExploration(4))).toMatchObject({ title: '提灯客', min: 4 });
    expect(getDungeonRank(dataWithExploration(27))).toMatchObject({
      title: '沉眠回廊的主人',
      min: 27,
      nextTitle: null,
      nextMin: null,
    });

    const full = defaultDungeonData();
    full.relics = [...DUNGEON_RELIC_IDS];
    full.lore = [...DUNGEON_LORE_IDS];
    for (const def of DUNGEON_UPGRADES) full.upgrades[def.id] = def.maxLevel;
    expect(getDungeonExplorationCount(full)).toBe(27);
    expect(getDungeonUpgradeLevelSum(full)).toBe(12);
    expect(full.relics.length + full.lore.length + getDungeonUpgradeLevelSum(full)).toBe(27);
    expect(getDungeonRank(full).title).toBe('沉眠回廊的主人');
  });

  it('入口判定覆盖近/远/高速/非 LAND/高差，铺装边界支持 margin', () => {
    const {
      interactionX,
      interactionZ,
      interactionRadius,
      maxInteractSpeed,
      groundY,
      vehicleRideHeight,
    } = CLOISTER_LAYOUT;
    const restY = groundY + vehicleRideHeight;
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY, 0, 'LAND')).toBe(true);
    expect(
      isNearCloisterInteraction(
        interactionX + interactionRadius - 0.01,
        interactionZ,
        restY,
        maxInteractSpeed - 0.01,
        'LAND',
      ),
    ).toBe(true);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY + 4, 0, 'LAND')).toBe(true);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY - 4, 0, 'LAND')).toBe(true);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY, -2.99, 'LAND')).toBe(true);

    expect(isNearCloisterInteraction(interactionX + interactionRadius + 0.01, interactionZ, restY, 0, 'LAND')).toBe(false);
    expect(isNearCloisterInteraction(interactionX, interactionZ + interactionRadius + 0.01, restY, 0, 'LAND')).toBe(false);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY, maxInteractSpeed, 'LAND')).toBe(false);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY, -maxInteractSpeed, 'LAND')).toBe(false);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY, 0, 'WATER')).toBe(false);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY, 0, 'AIR')).toBe(false);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY, 0, 'land')).toBe(false);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY + 4.01, 0, 'LAND')).toBe(false);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY - 4.01, 0, 'LAND')).toBe(false);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY, Number.NaN, 'LAND')).toBe(false);
    expect(isNearCloisterInteraction(interactionX, interactionZ, restY, Number.POSITIVE_INFINITY, 'LAND')).toBe(false);

    const x = CLOISTER_LAYOUT.x;
    const midZ = (CLOISTER_LAYOUT.paveFrontZ + CLOISTER_LAYOUT.paveBackZ) / 2;
    expect(isInsideCloisterPaved(x, midZ)).toBe(true);
    expect(isInsideCloisterPaved(x + CLOISTER_LAYOUT.paveHalfWidth, midZ)).toBe(true);
    expect(isInsideCloisterPaved(x + CLOISTER_LAYOUT.paveHalfWidth + 0.01, midZ)).toBe(false);
    expect(isInsideCloisterPaved(x, CLOISTER_LAYOUT.paveFrontZ)).toBe(true);
    expect(isInsideCloisterPaved(x, CLOISTER_LAYOUT.paveBackZ)).toBe(true);
    expect(isInsideCloisterPaved(x, CLOISTER_LAYOUT.paveFrontZ + 0.01)).toBe(false);
    expect(isInsideCloisterPaved(x, CLOISTER_LAYOUT.paveBackZ - 0.01)).toBe(false);
    expect(isInsideCloisterPaved(x + CLOISTER_LAYOUT.paveHalfWidth + 0.5, midZ, 1)).toBe(true);
    expect(isInsideCloisterPaved(x, CLOISTER_LAYOUT.paveFrontZ + 0.5, 1)).toBe(true);
    expect(isInsideCloisterPaved(x, CLOISTER_LAYOUT.paveBackZ - 0.5, 1)).toBe(true);
    expect(isInsideCloisterPaved(x, CLOISTER_LAYOUT.paveFrontZ + 1.01, 1)).toBe(false);
  });
});

describe('v1.5 回廊生成器保底', () => {
  it('六个固定种子 × 三层：49 格、连通、对称、起点固定、阶梯距离与配额/池过滤全部满足', () => {
    const seeds = [1, 7, 42, 12345, 20260101, 987654321];
    for (const seed of seeds) {
      for (const floorIndex of [1, 2, 3] as const) {
        const floor = generateDungeonFloor(seed, floorIndex, {
          relicPool: ALL_RELIC_POOL,
          lorePool: ALL_LORE_POOL,
        });
        expectFullPoolFloorInvariants(floor);
      }
    }
  });

  it('遗珍池为空时遗珍槽改宝箱，回声池为空时不生成回声碑；只接受本层池', () => {
    for (const floorIndex of [1, 2, 3] as const) {
      const floor = generateDungeonFloor(12345, floorIndex, { relicPool: [], lorePool: [] });
      expect(floor.tiles).toHaveLength(DUNGEON_CELL_COUNT);
      expect(countTiles(floor, 'relic')).toBe(0);
      expect(countTiles(floor, 'lore')).toBe(0);
      expect(countTiles(floor, 'treasure')).toBe((floorIndex === 1 ? 3 : 4) + 2);
      expect(floor.tiles.every((tile) => tile.relicId === undefined && tile.loreId === undefined)).toBe(true);
    }

    const mixedRelics: DungeonRelicId[] = ['keeper_bell', 'tide_conch', 'echo_key', 'nope' as DungeonRelicId];
    const mixedLore: DungeonLoreId[] = ['echo_well', 'echo_bell', 'nope' as DungeonLoreId];
    const expected = {
      1: { relics: ['tide_conch'], lore: ['echo_bell'], treasure: 4, loreCount: 1 },
      2: { relics: [], lore: [], treasure: 6, loreCount: 0 },
      3: { relics: ['keeper_bell', 'echo_key'], lore: ['echo_well'], treasure: 4, loreCount: 1 },
    } as const;
    for (const floorIndex of [1, 2, 3] as const) {
      const floor = generateDungeonFloor(12345, floorIndex, { relicPool: mixedRelics, lorePool: mixedLore });
      const relicIds = tilesOfType(floor, 'relic')
        .map(({ tile }) => tile.relicId)
        .filter((id): id is DungeonRelicId => id !== undefined)
        .sort();
      const loreIds = tilesOfType(floor, 'lore')
        .map(({ tile }) => tile.loreId)
        .filter((id): id is DungeonLoreId => id !== undefined)
        .sort();
      expect(relicIds).toEqual([...expected[floorIndex].relics].sort());
      expect(loreIds).toEqual([...expected[floorIndex].lore].sort());
      expect(countTiles(floor, 'treasure')).toBe(expected[floorIndex].treasure);
      expect(countTiles(floor, 'lore')).toBe(expected[floorIndex].loreCount);
    }

    const duplicated = generateDungeonFloor(12345, 1, {
      relicPool: ['tide_conch', 'tide_conch'],
      lorePool: ['echo_bell', 'echo_bell'],
    });
    expect(countTiles(duplicated, 'relic')).toBe(1);
    expect(countTiles(duplicated, 'lore')).toBe(1);
    expect(countTiles(duplicated, 'treasure')).toBe(4);
  });

  it('同种子重复生成 deepEqual；不同种子/层布局不同；generateDungeonRun 仅依赖 seed 与层', () => {
    const opts = { relicPool: ALL_RELIC_POOL, lorePool: ALL_LORE_POOL };
    for (const floorIndex of [1, 2, 3] as const) {
      const first = generateDungeonFloor(12345, floorIndex, opts);
      const second = generateDungeonFloor(12345, floorIndex, opts);
      expect(first).toEqual(second);
      expect(first).not.toBe(second);
    }
    const floor1 = generateDungeonFloor(12345, 1, opts);
    const floor1OtherSeed = generateDungeonFloor(12346, 1, opts);
    expect(floor1OtherSeed.links).not.toEqual(floor1.links);
    const floor2 = generateDungeonFloor(12345, 2, opts);
    expect(floor2.links).not.toEqual(floor1.links);
    expect(floor2.tiles.map((tile) => tile.type)).not.toEqual(floor1.tiles.map((tile) => tile.type));

    const runA = generateDungeonRun(12345, 1, 1, ALL_RELIC_POOL, ALL_LORE_POOL);
    const runB = generateDungeonRun(12345, 1, 1, ALL_RELIC_POOL, ALL_LORE_POOL);
    expect(runA).toEqual(runB);
    expect(runA.map((floor) => floor.index)).toEqual([1, 2, 3]);
    expect(runA.map((floor) => floor.id)).toEqual(['tide_hall', 'root_library', 'star_well']);
    const runOtherMeta = generateDungeonRun(12345, 99, 7, ALL_RELIC_POOL, ALL_LORE_POOL);
    expect(runOtherMeta).toEqual(runA);
    const runOtherSeed = generateDungeonRun(54321, 1, 1, ALL_RELIC_POOL, ALL_LORE_POOL);
    expect(runOtherSeed[0].links).not.toEqual(runA[0].links);
    expect(runOtherSeed[1].links).not.toEqual(runA[1].links);
  });
});

describe('v1.5 符文、祭坛选项与邻接', () => {
  it('符文序列：长度 2..8、只含合法符文、同参数确定且无连续三枚相同', () => {
    const seeds = [0, 1, 12345, 20260101, 0xffffffff];
    for (const seed of seeds) {
      for (const floorIndex of [1, 2, 3]) {
        for (const tileId of [0, 16, 45, 48]) {
          for (let length = 2; length <= 8; length++) {
            const sequence = dungeonRuneSequence(seed, floorIndex, tileId, length);
            expect(sequence).toHaveLength(length);
            expect(sequence).toEqual(dungeonRuneSequence(seed, floorIndex, tileId, length));
            for (const rune of sequence) expect(DUNGEON_RUNE_IDS).toContain(rune);
            for (let i = 2; i < sequence.length; i++) {
              expect(sequence[i] === sequence[i - 1] && sequence[i - 1] === sequence[i - 2]).toBe(false);
            }
          }
        }
      }
    }
    expect(dungeonRuneSequence(12345, 1, 16, 99)).toHaveLength(8);
    expect(dungeonRuneSequence(12345, 1, 16, 1)).toHaveLength(2);
    expect(dungeonRuneSequence(12345, 1, 16, 0)).toHaveLength(2);
    expect(dungeonRuneSequence(12345, 1, 16, Number.NaN)).toHaveLength(3);
    expect(dungeonRuneSequence(12345, 1, 16, 3)).not.toEqual(dungeonRuneSequence(54321, 2, 30, 3));
  });

  it('祭坛祝福选项确定、不含已拥有、最多 3 个且不重复，全部拥有时为 []', () => {
    const ownedSets: DungeonBoonId[][] = [
      [],
      ['ember_heart'],
      ['ember_heart', 'keen_sense', 'sand_grace'],
      ['ember_heart', 'keen_sense', 'sand_grace', 'tide_grace'],
      ['ember_heart', 'keen_sense', 'sand_grace', 'tide_grace', 'echo_bounty'],
      [...DUNGEON_BOON_IDS],
    ];
    for (const seed of [0, 1, 12345]) {
      for (const floorIndex of [1, 2, 3]) {
        for (const owned of ownedSets) {
          const options = altarBoonOptions(seed, floorIndex, 16, owned);
          expect(options).toEqual(altarBoonOptions(seed, floorIndex, 16, owned));
          expect(options.length).toBe(Math.min(3, DUNGEON_BOON_IDS.length - owned.length));
          expect(new Set(options).size).toBe(options.length);
          for (const id of options) {
            expect(DUNGEON_BOON_IDS).toContain(id);
            expect(owned).not.toContain(id);
          }
        }
      }
    }
    expect(altarBoonOptions(12345, 1, 16, [...DUNGEON_BOON_IDS])).toEqual([]);
    expect(altarBoonOptions(12345, 1, 16, [])).not.toEqual(altarBoonOptions(12345, 2, 30, []));
  });

  it('getDungeonNeighbor 四向边界、反向对称，非法输入返回 null', () => {
    expect(getDungeonNeighbor(45, 'north')).toBe(38);
    expect(getDungeonNeighbor(45, 'east')).toBe(46);
    expect(getDungeonNeighbor(45, 'south')).toBeNull();
    expect(getDungeonNeighbor(45, 'west')).toBe(44);
    expect(getDungeonNeighbor(0, 'north')).toBeNull();
    expect(getDungeonNeighbor(0, 'west')).toBeNull();
    expect(getDungeonNeighbor(0, 'east')).toBe(1);
    expect(getDungeonNeighbor(0, 'south')).toBe(7);
    expect(getDungeonNeighbor(6, 'east')).toBeNull();
    expect(getDungeonNeighbor(6, 'south')).toBe(13);
    expect(getDungeonNeighbor(6, 'west')).toBe(5);
    expect(getDungeonNeighbor(42, 'south')).toBeNull();
    expect(getDungeonNeighbor(42, 'west')).toBeNull();
    expect(getDungeonNeighbor(48, 'east')).toBeNull();
    expect(getDungeonNeighbor(48, 'south')).toBeNull();
    expect(getDungeonNeighbor(48, 'north')).toBe(41);
    for (const invalid of [-1, 49, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      for (const dir of DUNGEON_DIRECTIONS) expect(getDungeonNeighbor(invalid, dir)).toBeNull();
    }
    for (let tileId = 0; tileId < DUNGEON_CELL_COUNT; tileId++) {
      for (const dir of DUNGEON_DIRECTIONS) {
        const neighbor = getDungeonNeighbor(tileId, dir);
        if (neighbor !== null) expect(getDungeonNeighbor(neighbor, DIRECTION_OPPOSITE[dir])).toBe(tileId);
      }
    }
    expect(tileCoords(45)).toEqual({ x: 3, y: 6 });
    const links = generateDungeonFloor(12345, 1, {
      relicPool: ALL_RELIC_POOL,
      lorePool: ALL_LORE_POOL,
    }).links;
    for (let tileId = 0; tileId < DUNGEON_CELL_COUNT; tileId++) {
      for (const dir of DUNGEON_DIRECTIONS) {
        const neighbor = getDungeonNeighbor(tileId, dir);
        if (neighbor === null) expect(tileHasLink(links, tileId, dir)).toBe(false);
        else if (tileHasLink(links, tileId, dir)) {
          expect(tileHasLink(links, neighbor, DIRECTION_OPPOSITE[dir])).toBe(true);
        }
      }
    }
    expect(tileHasLink([0], 0, 'north')).toBe(false);
    expect(tileHasLink([], 99, 'north')).toBe(false);
  });
});

describe('v1.5 存档清洗', () => {
  it('非对象/数组/标量返回全新的默认数据', () => {
    for (const raw of [null, undefined, 0, 42, 'bad', [], ['tide_conch'], true]) {
      const out = sanitizeDungeonData(raw);
      expect(out).toEqual(defaultDungeonData());
      expect(out).not.toBe(raw);
    }
    const a = sanitizeDungeonData(null);
    const b = sanitizeDungeonData(null);
    expect(a).not.toBe(b);
    a.relics.push('tide_conch');
    a.upgrades.lantern = 3;
    a.stats.steps = 5;
    expect(b).toEqual(defaultDungeonData());
    expect(sanitizeDungeonData(null)).toEqual(defaultDungeonData());
  });

  it('数值取整/夹紧到上限，白名单过滤未知或重复的 id，未知键不保留', () => {
    const raw = {
      introSeen: 'yes',
      runsStarted: -4.6,
      sand: 12.9,
      relics: ['star_pouch', 'bad', 'star_pouch', 42, 'tide_conch'],
      lore: ['echo_well', 'echo_well', 'nope', 'echo_bell'],
      upgrades: {
        lantern: 99,
        satchel: -1,
        wayfinder: 1.9,
        tide_breath: Number.NaN,
        scout: '2',
        unknown: 4,
      },
      stats: {
        steps: -5,
        runsCompleted: 2.8,
        runsCleared: 3.9,
        bestFloor: 9,
        treasures: Number.NaN,
        guardians: -1,
        altars: 7,
        moss: 1e12,
        sandEarned: 5.9,
        extra: 1,
      },
      activeRun: null,
      extra: 'ignored',
    };
    const out = sanitizeDungeonData(raw);
    expect(out.introSeen).toBe(false);
    expect(out.runsStarted).toBe(0);
    expect(out.sand).toBe(12);
    expect(out.relics).toEqual(['tide_conch', 'star_pouch']);
    expect(out.lore).toEqual(['echo_bell', 'echo_well']);
    expect(out.upgrades).toEqual({ lantern: 3, satchel: 0, wayfinder: 1, tide_breath: 0, scout: 0 });
    expect(out.stats).toEqual({
      steps: 0,
      runsCompleted: 2,
      runsCleared: 3,
      bestFloor: 3,
      treasures: 0,
      guardians: 0,
      altars: 7,
      moss: DUNGEON_MAX_STAT,
      sandEarned: 5,
    });
    expect(out.activeRun).toBeNull();
    expect(Object.keys(out).sort()).toEqual(
      ['activeRun', 'introSeen', 'lore', 'relics', 'runsStarted', 'sand', 'stats', 'upgrades'].sort(),
    );
    expect('extra' in out).toBe(false);
    expect(Object.keys(out.upgrades)).toEqual([...DUNGEON_UPGRADE_IDS]);
    expect(Object.keys(out.stats)).toHaveLength(9);

    const high = sanitizeDungeonData({
      ...defaultDungeonData(),
      introSeen: true,
      runsStarted: 9e12,
      sand: 1e12,
      relics: ['echo_key'],
      activeRun: null,
    });
    expect(high.introSeen).toBe(true);
    expect(high.runsStarted).toBe(DUNGEON_MAX_RUNS);
    expect(high.sand).toBe(DUNGEON_MAX_SAND);
    expect(high.relics).toEqual(['echo_key']);
  });

  it('__proto__ 与未知键不会污染结果或全局原型', () => {
    const raw: unknown = JSON.parse(
      JSON.stringify({
        ['__proto__']: { polluted: true },
        introSeen: true,
        sand: 5,
        upgrades: { ['__proto__']: { polluted: true }, lantern: 1, nope: 2 },
        stats: { ['__proto__']: { polluted: true }, steps: 2 },
        activeRun: null,
        dungeonExtra: 'x',
      }),
    );
    const out = sanitizeDungeonData(raw);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(out, 'polluted')).toBe(false);
    expect('__proto__' in out === false || Object.prototype.hasOwnProperty.call(out, '__proto__')).toBe(false);
    expect(JSON.stringify(out)).not.toContain('polluted');
    expect(JSON.stringify(out)).not.toContain('dungeonExtra');
    expect(out.sand).toBe(5);
    expect(out.introSeen).toBe(true);
    expect(out.upgrades).toEqual({ lantern: 1, satchel: 0, wayfinder: 0, tide_breath: 0, scout: 0 });
    expect(Object.keys(out.upgrades).sort()).toEqual([...DUNGEON_UPGRADE_IDS].sort());
    expect(out.stats.steps).toBe(2);
    expect(Object.keys(out.stats)).toHaveLength(9);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
  });

  it('合法存档（含 generateDungeonRun 构造的 activeRun）无损往返且不修改入参', () => {
    const input = bankData();
    const snapshot = JSON.parse(JSON.stringify(input)) as DungeonSaveData;
    const out = sanitizeDungeonData(input);
    expect(out).toEqual(snapshot);
    expect(out).not.toBe(input);
    expect(out.activeRun).not.toBeNull();
    expect(out.activeRun?.floors).toHaveLength(3);
    expect(out.activeRun?.floors[0].tiles).toHaveLength(DUNGEON_CELL_COUNT);
    expect(input).toEqual(snapshot);
    expect(sanitizeDungeonData(JSON.parse(JSON.stringify(out)))).toEqual(out);
  });

  it('合法 activeRun 的试炼与祭坛待选状态往返保留', () => {
    const trialData: DungeonSaveData = { ...defaultDungeonData(), activeRun: makeRunWithTrial() };
    const trialOut = sanitizeDungeonData(JSON.parse(JSON.stringify(trialData)));
    expect(trialOut.activeRun).toEqual(trialData.activeRun);
    expect(trialOut.activeRun?.trial).toMatchObject({ progress: 1, failures: 2, isFinal: false });
    expect(trialOut.activeRun?.trial?.sequence).toHaveLength(3);

    const altarData: DungeonSaveData = { ...defaultDungeonData(), activeRun: makeRunWithAltar() };
    const altarOut = sanitizeDungeonData(JSON.parse(JSON.stringify(altarData)));
    expect(altarOut.activeRun).toEqual(altarData.activeRun);
    expect(altarOut.activeRun?.pendingAltarTile).toBe(altarData.activeRun!.pendingAltarTile);
    expect(altarOut.activeRun?.altarOptions).toEqual(altarData.activeRun!.altarOptions);
    expect(altarOut.activeRun?.altarOptions).toHaveLength(3);
  });

  it('损坏的 activeRun 只丢弃远征，sand/relics/lore/upgrades/stats 全部保留', () => {
    const base = bankData();
    const run = base.activeRun!;
    const cloneRun = (): DungeonRunState => JSON.parse(JSON.stringify(run)) as DungeonRunState;
    const withTrial = makeRunWithTrial(3);
    const withAltar = makeRunWithAltar(3);

    const corruptSequence: DungeonRunState = JSON.parse(JSON.stringify(withTrial));
    corruptSequence.trial!.sequence = ['wave', 'bogus' as DungeonRuneId];
    const progressTooHigh: DungeonRunState = JSON.parse(JSON.stringify(withTrial));
    progressTooHigh.trial!.progress = progressTooHigh.trial!.sequence.length + 1;
    const badAltar: DungeonRunState = JSON.parse(JSON.stringify(withAltar));
    badAltar.pendingAltarTile = (badAltar.pendingAltarTile! + 1) % DUNGEON_CELL_COUNT;

    const missingFloor = cloneRun();
    missingFloor.floors = missingFloor.floors.slice(0, 2);
    const shortTiles = cloneRun();
    shortTiles.floors[0].tiles = shortTiles.floors[0].tiles.slice(0, 48);
    const asymmetric = cloneRun();
    {
      let broke = false;
      for (let tileId = 0; tileId < DUNGEON_CELL_COUNT && !broke; tileId++) {
        for (const dir of DUNGEON_DIRECTIONS) {
          if (!tileHasLink(asymmetric.floors[0].links, tileId, dir)) continue;
          const neighbor = getDungeonNeighbor(tileId, dir);
          if (neighbor === null) continue;
          asymmetric.floors[0].links[neighbor] &= ~DIRECTION_BITS[DIRECTION_OPPOSITE[dir]];
          broke = true;
          break;
        }
      }
      expect(broke).toBe(true);
    }
    const outOfBoundsLink = cloneRun();
    outOfBoundsLink.floors[0].links[0] |= DIRECTION_BITS.north;
    const unknownTile = cloneRun();
    unknownTile.floors[0].tiles[0].type = 'unknown' as DungeonTileType;
    const visitedNotDiscovered = cloneRun();
    {
      const tileId = visitedNotDiscovered.floors[0].tiles.findIndex(
        (tile, index) => index !== DUNGEON_START_TILE && !tile.visited,
      );
      visitedNotDiscovered.floors[0].tiles[tileId] = {
        ...visitedNotDiscovered.floors[0].tiles[tileId],
        discovered: false,
        visited: true,
      };
    }
    const unvisitedPlayer = cloneRun();
    unvisitedPlayer.playerTile = unvisitedPlayer.floors[0].tiles.findIndex(
      (tile, index) => index !== DUNGEON_START_TILE && !tile.visited,
    );

    const cases: { name: string; activeRun: unknown }[] = [
      { name: 'activeRun 非对象', activeRun: 'broken' },
      { name: '缺层 / floors 长度 2', activeRun: missingFloor },
      { name: '一层只有 48 格', activeRun: shortTiles },
      { name: 'links 不对称', activeRun: asymmetric },
      { name: '越界 link', activeRun: outOfBoundsLink },
      { name: '未知 tile 类型', activeRun: unknownTile },
      { name: 'visited 但未 discovered', activeRun: visitedNotDiscovered },
      { name: '试炼序列含非法符文', activeRun: corruptSequence },
      { name: '试炼 progress 越界', activeRun: progressTooHigh },
      { name: 'pendingAltarTile 不在当前格', activeRun: badAltar },
      { name: 'playerTile 未被 visited', activeRun: unvisitedPlayer },
    ];
    for (const { name, activeRun } of cases) {
      const out = sanitizeWithActiveRun(activeRun);
      expect(out.activeRun, name).toBeNull();
      expect(out.introSeen, name).toBe(true);
      expect(out.runsStarted, name).toBe(3);
      expect(out.sand, name).toBe(77);
      expect(out.relics, name).toEqual(['tide_conch', 'moss_wick']);
      expect(out.lore, name).toEqual(['echo_bell', 'echo_well']);
      expect(out.upgrades, name).toEqual(base.upgrades);
      expect(out.stats, name).toEqual(base.stats);
    }
  });

  it('activeRun 灯焰越界按实现夹紧（不丢弃）：0..lanternMax、lanternMax 1..40', () => {
    const run = makeActiveRun(12345, 3, 2);
    const overLantern = sanitizeWithActiveRun({ ...run, lantern: 99 });
    expect(overLantern.activeRun).not.toBeNull();
    expect(overLantern.activeRun).toMatchObject({ lantern: 12, lanternMax: 12 });
    expect(overLantern.sand).toBe(77);

    const negativeLantern = sanitizeWithActiveRun({ ...run, lantern: -8 });
    expect(negativeLantern.activeRun).toMatchObject({ lantern: 0 });

    const nanLantern = sanitizeWithActiveRun({ ...run, lantern: Number.NaN });
    expect(nanLantern.activeRun).toMatchObject({ lantern: 12 });

    const highMax = sanitizeWithActiveRun({ ...run, lanternMax: 99, lantern: 99 });
    expect(highMax.activeRun).toMatchObject({ lanternMax: DUNGEON_MAX_LANTERN_CAP, lantern: DUNGEON_MAX_LANTERN_CAP });

    const lowMax = sanitizeWithActiveRun({ ...run, lanternMax: 0, lantern: 0 });
    expect(lowMax.activeRun).toMatchObject({ lanternMax: 1, lantern: 0 });
  });

  it('activeRun 的 foundRelics/foundLore 会并入银行收藏并去重排序', () => {
    const run = makeActiveRun(12345, 3, 2);
    run.foundRelics = ['root_compass', 'root_compass'];
    run.foundLore = ['echo_well', 'echo_well'];
    const raw: DungeonSaveData = {
      ...bankData(),
      relics: ['tide_conch'],
      lore: ['echo_bell'],
      activeRun: run,
    };
    const out = sanitizeDungeonData(JSON.parse(JSON.stringify(raw)));
    expect(out.relics).toEqual(['tide_conch', 'root_compass']);
    expect(out.lore).toEqual(['echo_bell', 'echo_well']);
    expect(out.activeRun?.foundRelics).toEqual(['root_compass']);
    expect(out.activeRun?.foundLore).toEqual(['echo_well']);
  });

  it('hasDungeonProgress：默认 false，任一永久/统计/活动字段有进度即为 true', () => {
    expect(hasDungeonProgress(defaultDungeonData())).toBe(false);
    const marks: { label: string; apply: (data: DungeonSaveData) => void }[] = [
      { label: 'introSeen', apply: (data) => { data.introSeen = true; } },
      { label: 'runsStarted', apply: (data) => { data.runsStarted = 1; } },
      { label: 'sand', apply: (data) => { data.sand = 1; } },
      { label: 'relics', apply: (data) => { data.relics.push('tide_conch'); } },
      { label: 'lore', apply: (data) => { data.lore.push('echo_bell'); } },
      { label: 'upgrades', apply: (data) => { data.upgrades.lantern = 1; } },
      { label: 'stats.steps', apply: (data) => { data.stats.steps = 1; } },
      { label: 'stats.runsCompleted', apply: (data) => { data.stats.runsCompleted = 1; } },
      { label: 'stats.runsCleared', apply: (data) => { data.stats.runsCleared = 1; } },
      { label: 'stats.bestFloor', apply: (data) => { data.stats.bestFloor = 1; } },
      { label: 'stats.treasures', apply: (data) => { data.stats.treasures = 1; } },
      { label: 'stats.guardians', apply: (data) => { data.stats.guardians = 1; } },
      { label: 'stats.altars', apply: (data) => { data.stats.altars = 1; } },
      { label: 'stats.moss', apply: (data) => { data.stats.moss = 1; } },
      { label: 'stats.sandEarned', apply: (data) => { data.stats.sandEarned = 1; } },
      { label: 'activeRun', apply: (data) => { data.activeRun = makeActiveRun(); } },
    ];
    for (const { label, apply } of marks) {
      const data = defaultDungeonData();
      apply(data);
      expect(hasDungeonProgress(data), label).toBe(true);
    }
  });
});
