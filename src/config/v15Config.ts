/**
 * v1.5「潮汐回声 · 沉眠回廊」的单一纯数据/纯函数配置源。
 * 只包含常量、类型与无副作用函数；严禁依赖 three / window / document。
 * 所有回廊数值、文案、生成、公式与存档清洗都必须从这里读取。
 */

export const SAVE_VERSION_V12 = 12;
export const SAVE_KEY_V12 = 'windisle_drift_save_v12';
export const DUNGEON_ENTRANCE_ID = 'tidal_cloister';
export const DUNGEON_GRID_SIZE = 7;
export const DUNGEON_CELL_COUNT = 49;
export const DUNGEON_START_TILE = 45;
export const DUNGEON_BASE_LANTERN = 12;
export const DUNGEON_MAX_LANTERN_CAP = 40;
export const DUNGEON_STEP_LANTERN_COST = 1;
export const DUNGEON_DESCEND_LANTERN = 2;
export const DUNGEON_MOSS_LANTERN = 3;
export const DUNGEON_MOSS_WICK_BONUS = 2;
export const DUNGEON_LORE_SAND = 2;
export const DUNGEON_HEART_SAND = 16;
export const DUNGEON_ALTAR_FALLBACK_SAND = 3;
export const DUNGEON_KEEN_FALLBACK_SAND = 2;
export const DUNGEON_STRIDE_STEP = 5;
export const DUNGEON_STRIDE_RESTORE = 1;
export const DUNGEON_TRIAL_FAIL_COST = 1;
export const DUNGEON_MAX_SAND = 99_999_999;
export const DUNGEON_MAX_RUNS = 999_999;
export const DUNGEON_MAX_STAT = 999_999_999;

export const DUNGEON_TITLE = '沉眠回廊';
export const DUNGEON_SUBTITLE = '潮汐回声 · 漫步三层古代观潮所';
export const DUNGEON_WORLD_SUBTITLE = '潮汐台地 · 退潮时显现的古代观潮所';
export const DUNGEON_BASE_LANTERN_LABEL = '灯焰';

/** 世界入口的石门草坡；不改地形高度场，数值来自 TerrainSampler 实测。 */
export const CLOISTER_LAYOUT = {
  x: -50,
  z: -6,
  arrivalX: -50,
  arrivalZ: -2.2,
  interactionX: -50,
  interactionZ: -3.4,
  interactionRadius: 3.4,
  regionRadius: 14,
  maxInteractSpeed: 3,
  groundY: 6.95,
  vehicleRideHeight: 0.86,
  // 入口前庭的石板/台阶范围（供草、花与落点净空判断）
  paveHalfWidth: 3.25,
  paveFrontZ: -0.8,
  paveBackZ: -7.4,
} as const;

export function isNearCloisterInteraction(
  x: number,
  z: number,
  y: number,
  speed: number,
  mode: string,
): boolean {
  if (mode !== 'LAND') return false;
  if (!Number.isFinite(speed) || Math.abs(speed) >= CLOISTER_LAYOUT.maxInteractSpeed) return false;
  if (Math.hypot(x - CLOISTER_LAYOUT.interactionX, z - CLOISTER_LAYOUT.interactionZ) > CLOISTER_LAYOUT.interactionRadius) {
    return false;
  }
  const expectedY = CLOISTER_LAYOUT.groundY + CLOISTER_LAYOUT.vehicleRideHeight;
  return Math.abs(y - expectedY) <= 4;
}

/** 入口石灯与铺装附近的草花排除范围（保持 3D 入口前庭干净）。 */
export function isInsideCloisterPaved(x: number, z: number, margin = 0): boolean {
  const dx = Math.abs(x - CLOISTER_LAYOUT.x);
  if (dx > CLOISTER_LAYOUT.paveHalfWidth + margin) return false;
  return z >= CLOISTER_LAYOUT.paveBackZ - margin && z <= CLOISTER_LAYOUT.paveFrontZ + margin;
}

// --------------------------------------------------------------- directions ---

export const DUNGEON_DIRECTIONS = ['north', 'east', 'south', 'west'] as const;
export type DungeonDirection = (typeof DUNGEON_DIRECTIONS)[number];

export const DIRECTION_BITS: Record<DungeonDirection, number> = {
  north: 1,
  east: 2,
  south: 4,
  west: 8,
};

export const DIRECTION_OPPOSITE: Record<DungeonDirection, DungeonDirection> = {
  north: 'south',
  east: 'west',
  south: 'north',
  west: 'east',
};

export const DIRECTION_DELTAS: Record<DungeonDirection, { dx: number; dy: number }> = {
  north: { dx: 0, dy: -1 },
  east: { dx: 1, dy: 0 },
  south: { dx: 0, dy: 1 },
  west: { dx: -1, dy: 0 },
};

export function isDungeonDirection(value: unknown): value is DungeonDirection {
  return typeof value === 'string' && (DUNGEON_DIRECTIONS as readonly string[]).includes(value);
}

export function getDungeonNeighbor(tileId: number, dir: DungeonDirection): number | null {
  if (!Number.isInteger(tileId) || tileId < 0 || tileId >= DUNGEON_CELL_COUNT) return null;
  const x = tileId % DUNGEON_GRID_SIZE;
  const y = Math.floor(tileId / DUNGEON_GRID_SIZE);
  const nx = x + DIRECTION_DELTAS[dir].dx;
  const ny = y + DIRECTION_DELTAS[dir].dy;
  if (nx < 0 || nx >= DUNGEON_GRID_SIZE || ny < 0 || ny >= DUNGEON_GRID_SIZE) return null;
  return ny * DUNGEON_GRID_SIZE + nx;
}

export function tileHasLink(links: readonly number[], tileId: number, dir: DungeonDirection): boolean {
  if (!Number.isInteger(tileId) || tileId < 0 || tileId >= DUNGEON_CELL_COUNT) return false;
  return ((links[tileId] ?? 0) & DIRECTION_BITS[dir]) !== 0;
}

export function tileCoords(tileId: number): { x: number; y: number } {
  return { x: tileId % DUNGEON_GRID_SIZE, y: Math.floor(tileId / DUNGEON_GRID_SIZE) };
}

// -------------------------------------------------------------------- tiles ---

export const DUNGEON_TILE_TYPES = [
  'start',
  'empty',
  'treasure',
  'moss',
  'lore',
  'altar',
  'relic',
  'guardian',
  'stairs',
  'heart',
] as const;
export type DungeonTileType = (typeof DUNGEON_TILE_TYPES)[number];

export interface DungeonTileMeta {
  label: string;
  glyph: string;
  icon: string;
  summary: string;
}

export const DUNGEON_TILE_META: Record<DungeonTileType, DungeonTileMeta> = {
  start: { label: '潮声入口', glyph: '⌂', icon: '🕯️', summary: '门槛上的灯还亮着。潮水把你送到这里，也随时愿意送你回去。' },
  empty: { label: '回声空室', glyph: '·', icon: '◌', summary: '潮水来过，又很轻地退下去了。' },
  treasure: { label: '潮纹宝箱', glyph: '▣', icon: '🎁', summary: '铜扣上缠着细细的潮纹，像很久以前有人认真把它收好。' },
  moss: { label: '微光萤苔', glyph: '✿', icon: '🍄', summary: '石缝里长着一簇不肯熄灭的萤苔，光像呼吸一样一明一暗。' },
  lore: { label: '回声石碑', glyph: '▤', icon: '📜', summary: '碑面浮着细小的光字，等待被认真读完。' },
  altar: { label: '回声祭坛', glyph: '✦', icon: '🔮', summary: '三枚浮石缓缓旋转，每一个都带着一种只属于这趟旅程的赠礼。' },
  relic: { label: '遗珍展台', glyph: '◆', icon: '💎', summary: '潮水退去后，有件东西仍留在石台上，像一直在等来拿它的人。' },
  guardian: { label: '守门回声', glyph: '◎', icon: '🌀', summary: '三枚符文在石鼓上依次亮起：它不问你从哪来，只想确认你听清了潮声。' },
  stairs: { label: '潮汐阶梯', glyph: '↓', icon: '🪜', summary: '石阶向下没入柔光，潮水在下面轻轻翻了个身。' },
  heart: { label: '星井之心', glyph: '★', icon: '🌟', summary: '井底盛着一小片夜空。五枚符文，是它留给提灯人的最后一句话。' },
};

export function isDungeonTileType(value: unknown): value is DungeonTileType {
  return typeof value === 'string' && (DUNGEON_TILE_TYPES as readonly string[]).includes(value);
}

export const DUNGEON_EMPTY_FLAVORS: readonly string[] = [
  '潮水来过，又很轻地退下去了。',
  '石缝里有风经过，像谁在远处翻了一页书。',
  '墙上的潮线比记忆中高了一指，又好像什么都没变。',
  '一盏很小的灯在角落里睡着，你走过时，它亮了一瞬。',
  '没有宝箱，也没有回声。只有这一刻的安静，也值得被记下。',
];

// ------------------------------------------------------------------- floors ---

export type DungeonFloorId = 'tide_hall' | 'root_library' | 'star_well';
export type DungeonFloorIndex = 1 | 2 | 3;

export interface DungeonFloorPalette {
  fog: number;
  slabA: number;
  slabB: number;
  slabTop: number;
  ring: number;
  wall: number;
  wallCap: number;
  glow: number;
  accent: number;
  ambient: number;
  light: number;
  point: number;
  water: number;
  particleA: number;
  particleB: number;
}

export interface DungeonFloorDef {
  index: DungeonFloorIndex;
  id: DungeonFloorId;
  name: string;
  subtitle: string;
  guardianName: string;
  guardianIntro: string;
  guardianPass: string;
  heartName: string | null;
  heartIntro: string | null;
  heartPass: string | null;
  pathTarget: number;
  guardianSequenceLength: number;
  heartSequenceLength: number;
  treasureSand: number;
  guardianSand: number;
  palette: DungeonFloorPalette;
}

export const DUNGEON_FLOORS: readonly DungeonFloorDef[] = [
  {
    index: 1,
    id: 'tide_hall',
    name: '汐音前厅',
    subtitle: '潮声在拱顶回旋，像一封还没拆开的信',
    guardianName: '潮纹守卫 · 涟',
    guardianIntro: '三枚潮纹，是汐音前厅最轻的一句问候。看好了——',
    guardianPass: '潮声对上啦。第一道门，记得你了。',
    heartName: null,
    heartIntro: null,
    heartPass: null,
    pathTarget: 8,
    guardianSequenceLength: 3,
    heartSequenceLength: 0,
    treasureSand: 3,
    guardianSand: 4,
    palette: {
      fog: 0x07141c,
      slabA: 0x3f6074,
      slabB: 0x56768a,
      slabTop: 0x6d8c9a,
      ring: 0x7ce8e1,
      wall: 0x2c475a,
      wallCap: 0x4f6b7b,
      glow: 0x64e6e6,
      accent: 0xffc56e,
      ambient: 0x8fbcd6,
      light: 0xd6efff,
      point: 0xffc879,
      water: 0x0a2531,
      particleA: 0x7ce8e1,
      particleB: 0xffd38a,
    },
  },
  {
    index: 2,
    id: 'root_library',
    name: '根须书库',
    subtitle: '古树的根须把失落的篇章，一页页抱在怀里',
    guardianName: '根须守卫 · 苔',
    guardianIntro: '书页翻动也有次序。四枚回声，慢慢听。',
    guardianPass: '根须把路让开了一寸。它喜欢记得住故事的人。',
    heartName: null,
    heartIntro: null,
    heartPass: null,
    pathTarget: 9,
    guardianSequenceLength: 4,
    heartSequenceLength: 0,
    treasureSand: 5,
    guardianSand: 6,
    palette: {
      fog: 0x08160f,
      slabA: 0x405f50,
      slabB: 0x577867,
      slabTop: 0x718d78,
      ring: 0x9fe6a0,
      wall: 0x2b4338,
      wallCap: 0x4d6656,
      glow: 0x9be99a,
      accent: 0xffd37a,
      ambient: 0x98bca7,
      light: 0xd9f2d9,
      point: 0xffce78,
      water: 0x0d241e,
      particleA: 0xa5e6a2,
      particleB: 0xffd37a,
    },
  },
  {
    index: 3,
    id: 'star_well',
    name: '星井深处',
    subtitle: '井底盛着一小片夜空，等提灯的人把它读完',
    guardianName: '星井守卫 · 眠',
    guardianIntro: '星井很深，但回声很短。四枚，别着急。',
    guardianPass: '井水亮了一下。再往下，就是星井之心了。',
    heartName: '星井之心',
    heartIntro: '井底盛着一小片夜空。五枚星的回声——准备好了就听。',
    heartPass: '五枚回声连成一线。星井之心，记住你了。',
    pathTarget: 10,
    guardianSequenceLength: 4,
    heartSequenceLength: 5,
    treasureSand: 7,
    guardianSand: 8,
    palette: {
      fog: 0x0b0b20,
      slabA: 0x454576,
      slabB: 0x5c5a92,
      slabTop: 0x7774ad,
      ring: 0x8fe8ff,
      wall: 0x2e2c5a,
      wallCap: 0x504d88,
      glow: 0x9deaff,
      accent: 0xd0b4ff,
      ambient: 0x9b98cf,
      light: 0xe2e0ff,
      point: 0xffd8a2,
      water: 0x13143b,
      particleA: 0x9deaff,
      particleB: 0xd0b4ff,
    },
  },
];

export function dungeonFloorDef(floorIndex: number): DungeonFloorDef {
  const safe = Math.min(3, Math.max(1, Math.round(Number.isFinite(floorIndex) ? floorIndex : 1)));
  return DUNGEON_FLOORS[safe - 1];
}

// ------------------------------------------------------------------ relics ---

export const DUNGEON_RELIC_IDS = [
  'tide_conch',
  'root_compass',
  'moss_wick',
  'star_pouch',
  'keeper_bell',
  'echo_key',
] as const;
export type DungeonRelicId = (typeof DUNGEON_RELIC_IDS)[number];

export interface DungeonRelicDef {
  id: DungeonRelicId;
  name: string;
  icon: string;
  floor: DungeonFloorIndex;
  effectShort: string;
  effect: string;
  lore: string;
}

export const DUNGEON_RELICS: readonly DungeonRelicDef[] = [
  {
    id: 'tide_conch',
    name: '汐音海螺',
    icon: '🐚',
    floor: 1,
    effectShort: '开局灯焰上限 +2',
    effect: '每趟远征的灯焰上限 +2；获得时也会立刻令本次上限 +2 并恢复 2 点灯焰。',
    lore: '贴在耳边，能听见一盏灯被海风轻轻托住的声音。',
  },
  {
    id: 'root_compass',
    name: '根须罗盘',
    icon: '🧭',
    floor: 1,
    effectShort: '标出最近的宝箱与萤苔',
    effect: '每层准备时，在回廊图上标出离起点最近的未开启宝箱与未采集萤苔；本层获得时立即补标。',
    lore: '指针不指南北，只指向你还没打开的那点好奇。',
  },
  {
    id: 'moss_wick',
    name: '萤苔灯芯',
    icon: '🌿',
    floor: 2,
    effectShort: '每层首次萤苔额外 +2 灯焰',
    effect: '每层首次采集萤苔时，额外恢复 2 点灯焰。',
    lore: '守灯人留下的备用灯芯。放在灯里，每层第一次采苔时会多亮一会儿。',
  },
  {
    id: 'star_pouch',
    name: '星砂锦囊',
    icon: '👝',
    floor: 2,
    effectShort: '返航星潮砂 +15%',
    effect: '返航结算时，带出的星潮砂 +15%。',
    lore: '针脚细密的旧锦囊，装进去的星潮砂会悄悄多出一小撮。',
  },
  {
    id: 'keeper_bell',
    name: '守灯人风铃',
    icon: '🔔',
    floor: 3,
    effectShort: '通过守门试炼额外 +3 星潮砂',
    effect: '每次通过守门回声或星井之心试炼，额外获得 3 星潮砂。',
    lore: '回声对了，它便替你记下一声赞许。',
  },
  {
    id: 'echo_key',
    name: '回声之钥',
    icon: '🗝️',
    floor: 3,
    effectShort: '每只宝箱额外 +1 星潮砂',
    effect: '每开启一只宝箱，额外获得 1 星潮砂。',
    lore: '没有锁孔，却让每只宝箱的铜扣松了一点——里面好像多藏了一粒星砂。',
  },
];

export function isDungeonRelicId(value: unknown): value is DungeonRelicId {
  return typeof value === 'string' && (DUNGEON_RELIC_IDS as readonly string[]).includes(value);
}

export function dungeonRelicDef(id: DungeonRelicId): DungeonRelicDef {
  return DUNGEON_RELICS.find((entry) => entry.id === id) ?? DUNGEON_RELICS[0];
}

// -------------------------------------------------------------------- lore ---

export const DUNGEON_LORE_IDS = [
  'echo_bell',
  'echo_offer',
  'echo_map',
  'echo_root',
  'echo_children',
  'echo_lanterns',
  'echo_well',
  'echo_keeper',
  'echo_return',
] as const;
export type DungeonLoreId = (typeof DUNGEON_LORE_IDS)[number];

export interface DungeonLoreDef {
  id: DungeonLoreId;
  floor: DungeonFloorIndex;
  order: number;
  title: string;
  icon: string;
  whisper: string;
  body: string;
}

export const DUNGEON_LORES: readonly DungeonLoreDef[] = [
  {
    id: 'echo_bell',
    floor: 1,
    order: 1,
    title: '潮钟初鸣',
    icon: '🔔',
    whisper: '观潮所曾以九声潮钟记录月相，钟声退去后，潮水把秘密留在了地下。',
    body: '观潮所建成的那一天，风屿人没有敲钟，是潮水自己先响了三声。后来他们铸了九口潮钟，挂在汐音前厅的穹顶下，按月亮圆缺的顺序敲响。钟声被海风带走以后，并没有消失，只是沉进石缝，等下一个提灯的人经过。你听见的那一声，也许就是当年九声里最短的一响。',
  },
  {
    id: 'echo_offer',
    floor: 1,
    order: 2,
    title: '灯下之约',
    icon: '🪔',
    whisper: '守灯人入廊前会留一盏小灯在门槛，灯不是给回程照路，而是给后来的人。',
    body: '入廊的人会在门槛留下一盏小灯，这是守灯人的约定。灯不是留给自己的回程——回程自有潮水记路；灯是留给后来的人：让他知道，在他之前已经有人带着好奇走过这里。所以你不必害怕灯焰熄灭，只要记得给下一个走进石室的人，也留一点亮。',
  },
  {
    id: 'echo_map',
    floor: 1,
    order: 3,
    title: '倒悬的海图',
    icon: '🗺️',
    whisper: '穹顶的星图与海面互为倒影，回廊本就是一张铺开的航海图。',
    body: '抬头看，汐音前厅的穹顶刻着风屿的海岸线；低头看，潮水正把同一张图轻轻倒映出来。有人说，沉眠回廊本来就是一张折起来的航海图：每一间石室是一处港湾，每一次选择是潮水的走向。走得越深，你越会明白——所谓探索，不过是把未知慢慢变成可以回去的地方。',
  },
  {
    id: 'echo_root',
    floor: 2,
    order: 4,
    title: '会读字的根',
    icon: '🌱',
    whisper: '古树根须沿书脊生长，把没有读完的故事带往更深的地底。',
    body: '古树的根须沿着书架一路长过来，碰到书脊便停下来。守灯人原本担心它会弄坏书页，后来才发现，根须只是把没读完的故事带去更深的地方。你在石壁上看见的纹路，有些不是潮纹，而是书页被根须翻过以后留下的折痕。它们没有丢，只是换了一种方式被记住。',
  },
  {
    id: 'echo_children',
    floor: 2,
    order: 5,
    title: '借书的孩子们',
    icon: '📚',
    whisper: '从前小镇的孩子会在退潮时来这儿读一页书，再把贝壳压作书签。',
    body: '退潮的午后，小镇的孩子会结伴从溪谷跑下来，在这层书库里读一页书，再把一枚贝壳压在停下的一页当书签。他们总说，根须守卫会记住谁按时回来还书。如今孩子们长大了，书库也沉进了梦里，可翻开任何一块松动的石板，里面还夹着当年的小贝壳——潮水替他们保管得很好。',
  },
  {
    id: 'echo_lanterns',
    floor: 2,
    order: 6,
    title: '萤苔与灯芯',
    icon: '🍄',
    whisper: '萤苔是守灯人留下的备用灯芯，它们只肯在有人需要光的地方发亮。',
    body: '萤苔不是普通的苔。守灯人把用剩的灯芯埋在石缝里，它们便一代一代长成发光的苔藓。它们不争阳光，只肯在有人需要光的地方发亮。所以采下一簇萤苔时，记得轻轻道一声谢：你续上的不只是灯焰，也是很久以前某个人留在这里的好意。',
  },
  {
    id: 'echo_well',
    floor: 3,
    order: 7,
    title: '星井的倒影',
    icon: '🌌',
    whisper: '井里盛着的不是水，是一小片被轻轻放好的夜空，每颗星都是一句未说完的话。',
    body: '星井里盛着的不是水，是一小片被轻轻放好的夜空。每一颗星，都是观潮人没有说完的一句话：有的关于明天，有的关于一位远航的人，有的只是『今天潮水很好』。井口的风很轻，怕惊动那些话。你把灯举高一些，便会看见自己的光也成了星群里的一颗。',
  },
  {
    id: 'echo_keeper',
    floor: 3,
    order: 8,
    title: '最后一位守灯人',
    icon: '🪶',
    whisper: '她把名字留在井沿，把灯留给后来的人，自己顺着潮声去往海面之外。',
    body: '最后一位守灯人把自己的名字留在井沿，把灯留在门槛，把没读完的故事留给根须，然后顺着潮声去往海面之外。她相信潮水会带回来愿意听回声的人，不必是英雄，只要肯在灯下多停一会儿。你看见石碑上的字时，不必知道她的名字——她更希望你把灯举稳，照一照前面那一格未知。',
  },
  {
    id: 'echo_return',
    floor: 3,
    order: 9,
    title: '潮水会记得',
    icon: '🌊',
    whisper: '所有带回岸上的回声，都会在某个夜晚重新亮起，潮水会记得每一位提灯的人。',
    body: '所有带回岸上的回声，都会在某个夜晚重新亮起：也许是农庄窗边的一盏灯，也许是溪谷石桥下的一声水响，也许只是你再次想起这座回廊的时候。潮水不催人，也不忘事。它记得每一位提灯走过的人，记得你把哪份光带了回来。下一次退潮时，门还会为你开着。',
  },
];

export function isDungeonLoreId(value: unknown): value is DungeonLoreId {
  return typeof value === 'string' && (DUNGEON_LORE_IDS as readonly string[]).includes(value);
}

export function dungeonLoreDef(id: DungeonLoreId): DungeonLoreDef {
  return DUNGEON_LORES.find((entry) => entry.id === id) ?? DUNGEON_LORES[0];
}

// ------------------------------------------------------------------- boons ---

export const DUNGEON_BOON_IDS = [
  'ember_heart',
  'keen_sense',
  'sand_grace',
  'tide_grace',
  'echo_bounty',
  'lantern_stride',
] as const;
export type DungeonBoonId = (typeof DUNGEON_BOON_IDS)[number];

export interface DungeonBoonDef {
  id: DungeonBoonId;
  name: string;
  icon: string;
  tag: '续航' | '洞察' | '收益';
  copy: string;
  effectSummary: string;
}

export const DUNGEON_BOONS: readonly DungeonBoonDef[] = [
  {
    id: 'ember_heart',
    name: '余烬之心',
    icon: '🔥',
    tag: '续航',
    copy: '把一点暖意留在灯芯里。灯焰上限 +2，并立刻恢复 2 点灯焰。',
    effectSummary: '灯焰上限 +2，立即恢复 2 灯焰',
  },
  {
    id: 'keen_sense',
    name: '寻珍直觉',
    icon: '🔎',
    tag: '洞察',
    copy: '闭上眼也知道宝箱在哪里。标出本层最近的未开启宝箱与未采集萤苔；若已没有，改为 +2 星潮砂。',
    effectSummary: '标出最近的宝箱与萤苔；无目标时 +2 星潮砂',
  },
  {
    id: 'sand_grace',
    name: '潮汐慷慨',
    icon: '🌊',
    tag: '收益',
    copy: '空室并非一无所有。此后每首次踏进一间空室，额外 +1 星潮砂。',
    effectSummary: '此后每首次踏入空室 +1 星潮砂',
  },
  {
    id: 'tide_grace',
    name: '归潮之心',
    icon: '🫧',
    tag: '续航',
    copy: '往下走，潮水会托你一把。之后每踏入新一层，额外恢复 2 点灯焰。',
    effectSummary: '之后每次翻层额外恢复 2 灯焰',
  },
  {
    id: 'echo_bounty',
    name: '回声鉴赏',
    icon: '💠',
    tag: '收益',
    copy: '你听见了别人错过的细节。此后开启宝箱与通过守门试炼各额外 +2 星潮砂。',
    effectSummary: '此后宝箱与守门试炼各额外 +2 星潮砂',
  },
  {
    id: 'lantern_stride',
    name: '灯行者',
    icon: '🕯️',
    tag: '续航',
    copy: '走得稳，灯就亮得久。此后每首次踏入 5 间石室，恢复 1 点灯焰。',
    effectSummary: '此后每首次踏入 5 间石室恢复 1 灯焰',
  },
];

export function isDungeonBoonId(value: unknown): value is DungeonBoonId {
  return typeof value === 'string' && (DUNGEON_BOON_IDS as readonly string[]).includes(value);
}

export function dungeonBoonDef(id: DungeonBoonId): DungeonBoonDef {
  return DUNGEON_BOONS.find((entry) => entry.id === id) ?? DUNGEON_BOONS[0];
}

// ------------------------------------------------------------------- runes ---

export const DUNGEON_RUNE_IDS = ['wave', 'moon', 'star'] as const;
export type DungeonRuneId = (typeof DUNGEON_RUNE_IDS)[number];

export interface DungeonRuneDef {
  id: DungeonRuneId;
  index: number;
  name: string;
  glyph: string;
  color: string;
  toneHz: number;
}

export const DUNGEON_RUNES: readonly DungeonRuneDef[] = [
  { id: 'wave', index: 0, name: '潮纹', glyph: '≈', color: '#7ce8e1', toneHz: 523.25 },
  { id: 'moon', index: 1, name: '月环', glyph: '☾', color: '#f0d99a', toneHz: 659.25 },
  { id: 'star', index: 2, name: '星芒', glyph: '✦', color: '#c8b0ff', toneHz: 783.99 },
];

export function isDungeonRuneId(value: unknown): value is DungeonRuneId {
  return typeof value === 'string' && (DUNGEON_RUNE_IDS as readonly string[]).includes(value);
}

export function dungeonRuneDef(id: DungeonRuneId): DungeonRuneDef {
  return DUNGEON_RUNES.find((entry) => entry.id === id) ?? DUNGEON_RUNES[0];
}

export const DUNGEON_TRIAL_FAIL_LINES: readonly string[] = [
  '潮声晃了一下 · 灯焰 −1，再听一遍吧。',
  '没关系，回声还在原处。',
  '差一点点。深呼吸，我们从头听。',
];

// ---------------------------------------------------------------- upgrades ---

export const DUNGEON_UPGRADE_IDS = ['lantern', 'satchel', 'wayfinder', 'tide_breath', 'scout'] as const;
export type DungeonUpgradeId = (typeof DUNGEON_UPGRADE_IDS)[number];

export interface DungeonUpgradeDef {
  id: DungeonUpgradeId;
  name: string;
  icon: string;
  maxLevel: number;
  costs: number[];
  levelEffects: string[];
  description: string;
  accent: string;
}

export const DUNGEON_UPGRADES: readonly DungeonUpgradeDef[] = [
  {
    id: 'lantern',
    name: '长明灯芯',
    icon: '🔥',
    maxLevel: 3,
    costs: [10, 24, 48],
    levelEffects: ['开局灯焰上限 +2', '开局灯焰上限再 +2', '开局灯焰上限再 +2'],
    description: '把灯芯捻得更长一些。每级使每趟远征的开局灯焰上限 +2。',
    accent: '#ffd38a',
  },
  {
    id: 'satchel',
    name: '星砂锦囊',
    icon: '✨',
    maxLevel: 3,
    costs: [10, 24, 48],
    levelEffects: ['返航星潮砂 +10%', '返航星潮砂再 +10%', '返航星潮砂再 +10%'],
    description: '返航结算时，带出的星潮砂多 10% / 20% / 30%。',
    accent: '#d7a654',
  },
  {
    id: 'wayfinder',
    name: '潮路罗盘',
    icon: '🧭',
    maxLevel: 2,
    costs: [16, 36],
    levelEffects: ['每层开局标出阶梯与星井之心', '每层开局再标出祭坛与守门回声'],
    description: '指针认得潮水的纹路。点亮后，地图会替你标出关键石室。',
    accent: '#7ce8e1',
  },
  {
    id: 'tide_breath',
    name: '潮息护符',
    icon: '🫧',
    maxLevel: 2,
    costs: [12, 28],
    levelEffects: ['翻入下一层时额外恢复 1 点灯焰', '翻入下一层时额外恢复 2 点灯焰'],
    description: '让潮水托住灯芯。每次踏入新一层，额外恢复 1 / 2 点灯焰。',
    accent: '#8fe8ff',
  },
  {
    id: 'scout',
    name: '听潮直觉',
    icon: '👁️',
    maxLevel: 2,
    costs: [12, 28],
    levelEffects: ['每层开局透过迷雾探明 1 间相邻石室', '每层开局透过迷雾探明 2 间相邻石室'],
    description: '潮声会把附近的轮廓提前描给你看；只探明，不代替你走进去。',
    accent: '#c8b0ff',
  },
];

export function isDungeonUpgradeId(value: unknown): value is DungeonUpgradeId {
  return typeof value === 'string' && (DUNGEON_UPGRADE_IDS as readonly string[]).includes(value);
}

export function dungeonUpgradeDef(id: DungeonUpgradeId): DungeonUpgradeDef {
  return DUNGEON_UPGRADES.find((entry) => entry.id === id) ?? DUNGEON_UPGRADES[0];
}

export const DUNGEON_UPGRADE_TOTAL_COST = DUNGEON_UPGRADES.reduce(
  (sum, def) => sum + def.costs.reduce((inner, cost) => inner + cost, 0),
  0,
);
export const DUNGEON_UPGRADE_TOTAL_LEVELS = DUNGEON_UPGRADES.reduce((sum, def) => sum + def.maxLevel, 0);
export const DUNGEON_TOTAL_PROGRESS = DUNGEON_RELICS.length + DUNGEON_LORES.length + DUNGEON_UPGRADE_TOTAL_LEVELS;

// ------------------------------------------------------------------- ranks ---

export interface DungeonRankDef {
  title: string;
  min: number;
}

export const DUNGEON_RANKS: readonly DungeonRankDef[] = [
  { title: '潮声初闻', min: 0 },
  { title: '提灯客', min: 4 },
  { title: '拾遗人', min: 10 },
  { title: '守灯人', min: 17 },
  { title: '回廊知音', min: 23 },
  { title: '沉眠回廊的主人', min: 27 },
];

// ------------------------------------------------------------------- rules ---

export const DUNGEON_RULES: readonly string[] = [
  '踏入未访问的石室，灯焰会减去 1；没有灯焰也能走回已探明的地方。',
  '萤苔能续上灯焰，祭坛会赠你一份只属于这趟的祝福，守门回声只考记性，不考输赢。',
  '阶梯会引你向下，也会补回 2 灯焰。想家的时候随时可以收灯——你带回的东西，一样都不会少。',
];

export const DUNGEON_KEYS_HELP: readonly { keys: string; label: string }[] = [
  { keys: 'WASD / 方向键', label: '移动（长按连走）' },
  { keys: '1 / 2 / 3', label: '选择祝福与符印' },
  { keys: 'F / Enter', label: '收好事件 / 下阶梯' },
  { keys: 'Esc', label: '暂离试炼 / 收灯归航' },
  { keys: 'K', label: '回廊手记' },
];

// -------------------------------------------------------------- save shapes ---

export interface DungeonTileState {
  type: DungeonTileType;
  discovered: boolean;
  visited: boolean;
  resolved: boolean;
  relicId?: DungeonRelicId;
  loreId?: DungeonLoreId;
}

export type DungeonPingSource = 'compass' | 'wayfinder' | 'keen';

export interface DungeonPing {
  tileId: number;
  type: DungeonTileType;
  source: DungeonPingSource;
}

export interface DungeonFloorState {
  index: DungeonFloorIndex;
  id: DungeonFloorId;
  tiles: DungeonTileState[];
  links: number[];
  startTile: number;
  stairsTile: number;
  pings: DungeonPing[];
  prepared: boolean;
}

export interface DungeonTrialState {
  tileId: number;
  sequence: DungeonRuneId[];
  progress: number;
  isFinal: boolean;
  failures: number;
}

export interface DungeonRunState {
  id: number;
  seed: number;
  day: number;
  /** 开局前的历史最高层，用于结算时判断是否刷新最深层。 */
  bestFloorAtStart: number;
  /** 开局时的探索度，结算卡用于展示本趟带来的成长。 */
  explorationAtStart: number;
  floorIndex: DungeonFloorIndex;
  floors: DungeonFloorState[];
  playerTile: number;
  lantern: number;
  lanternMax: number;
  sand: number;
  boons: DungeonBoonId[];
  strideCounter: number;
  mossWickUsed: boolean;
  trial: DungeonTrialState | null;
  pendingAltarTile: number | null;
  altarOptions: DungeonBoonId[];
  foundRelics: DungeonRelicId[];
  foundLore: DungeonLoreId[];
  visitedCount: number;
}

export interface DungeonStats {
  steps: number;
  runsCompleted: number;
  runsCleared: number;
  bestFloor: number;
  treasures: number;
  guardians: number;
  altars: number;
  moss: number;
  sandEarned: number;
}

export interface DungeonSaveData {
  introSeen: boolean;
  runsStarted: number;
  sand: number;
  relics: DungeonRelicId[];
  lore: DungeonLoreId[];
  upgrades: Record<DungeonUpgradeId, number>;
  stats: DungeonStats;
  activeRun: DungeonRunState | null;
}

export interface DungeonRunSummary {
  reason: 'extracted' | 'cleared';
  runId: number;
  day: number;
  floorIndex: DungeonFloorIndex;
  floorName: string;
  cleared: boolean;
  chambersVisited: number;
  baseSand: number;
  multiplier: number;
  finalSand: number;
  newRelics: DungeonRelicId[];
  newLore: DungeonLoreId[];
  sandTotal: number;
  explorationBefore: number;
  explorationCount: number;
  rank: string;
  newBestFloor: boolean;
}

export interface DungeonActionResult {
  ok: boolean;
  message: string;
}

export interface DungeonDiscoveryEvent {
  kind: 'treasure' | 'moss' | 'lore' | 'relic' | 'empty' | 'altar' | 'guardian' | 'heart' | 'stairs' | 'start';
  tileId: number;
  type: DungeonTileType;
  title: string;
  line: string;
  sandGained: number;
  lanternGained: number;
  relicId?: DungeonRelicId;
  loreId?: DungeonLoreId;
  fresh: boolean;
}

export interface DungeonMoveResult extends DungeonActionResult {
  moved: boolean;
  fresh?: boolean;
  cost?: number;
  targetTileId?: number;
  event?: DungeonDiscoveryEvent;
  reasonCode?: 'no-run' | 'locked' | 'wall' | 'no-lantern';
}

export interface DungeonRuneResult extends DungeonActionResult {
  correct?: boolean;
  solved?: boolean;
  finished?: boolean;
  summary?: DungeonRunSummary;
  progress?: number;
  length?: number;
  lantern?: number;
}

export type DungeonSfxKind =
  | 'enter'
  | 'step'
  | 'treasure'
  | 'moss'
  | 'lore'
  | 'relic'
  | 'altar'
  | 'trial_start'
  | 'trial_hit'
  | 'trial_miss'
  | 'trial_win'
  | 'floor'
  | 'extract'
  | 'clear'
  | 'upgrade';

// --------------------------------------------------------------- utilities ---

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteInt(value: unknown, fallback: number, min: number, max: number): number {
  const n =
    typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.min(max, Math.max(min, n));
}

function uniqueValid<T extends string>(value: unknown, isValid: (v: unknown) => v is T): T[] {
  if (!Array.isArray(value)) return [];
  const out: T[] = [];
  for (const entry of value) {
    if (isValid(entry) && !out.includes(entry)) out.push(entry);
  }
  return out;
}

function sortByConfig<T extends string>(ids: T[], order: readonly string[]): T[] {
  return [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

export function mixSeed(a: number, b: number): number {
  let h = ((a | 0) ^ Math.imul(b | 0, 0x9e3779b1)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** 本地 mulberry32：确定性、可同位复现，不依赖外部库。 */
export function createDungeonRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashUnit(seed: number, a: number, b = 0): number {
  return mixSeed(mixSeed(seed, a), b) / 4294967296;
}

function shuffled<T>(list: readonly T[], rng: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

export function deriveDungeonRunSeed(day: number, runsStarted: number): number {
  const safeDay = Math.max(1, Math.floor(Number.isFinite(day) ? day : 1));
  const safeRuns = Math.max(1, Math.floor(Number.isFinite(runsStarted) ? runsStarted : 1));
  return mixSeed(Math.imul(safeDay, 0x9e3779b1) >>> 0, Math.imul(safeRuns, 0x85ebca6b) >>> 0);
}

// ------------------------------------------------------------- default data ---

export function defaultDungeonUpgrades(): Record<DungeonUpgradeId, number> {
  return { lantern: 0, satchel: 0, wayfinder: 0, tide_breath: 0, scout: 0 };
}

export function defaultDungeonStats(): DungeonStats {
  return {
    steps: 0,
    runsCompleted: 0,
    runsCleared: 0,
    bestFloor: 0,
    treasures: 0,
    guardians: 0,
    altars: 0,
    moss: 0,
    sandEarned: 0,
  };
}

export function defaultDungeonData(): DungeonSaveData {
  return {
    introSeen: false,
    runsStarted: 0,
    sand: 0,
    relics: [],
    lore: [],
    upgrades: defaultDungeonUpgrades(),
    stats: defaultDungeonStats(),
    activeRun: null,
  };
}

// --------------------------------------------------------- formula/derived ---

export function dungeonUpgradeLevel(data: DungeonSaveData, id: DungeonUpgradeId): number {
  const def = dungeonUpgradeDef(id);
  const raw = data.upgrades?.[id];
  const level = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : 0;
  return Math.min(def.maxLevel, Math.max(0, level));
}

export function nextDungeonUpgradeCost(data: DungeonSaveData, id: DungeonUpgradeId): number | null {
  const def = dungeonUpgradeDef(id);
  const level = dungeonUpgradeLevel(data, id);
  return level < def.maxLevel ? def.costs[level] : null;
}

export function getDungeonUpgradeLevelSum(data: DungeonSaveData): number {
  return DUNGEON_UPGRADES.reduce((sum, def) => sum + dungeonUpgradeLevel(data, def.id), 0);
}

export function getDungeonMaxLantern(data: DungeonSaveData): number {
  const base =
    DUNGEON_BASE_LANTERN +
    dungeonUpgradeLevel(data, 'lantern') * 2 +
    (data.relics.includes('tide_conch') ? 2 : 0);
  return Math.min(DUNGEON_MAX_LANTERN_CAP, base);
}

export function getDungeonSandMultiplier(data: DungeonSaveData): number {
  const raw =
    1 +
    dungeonUpgradeLevel(data, 'satchel') * 0.1 +
    (data.relics.includes('star_pouch') ? 0.15 : 0);
  return Math.round(raw * 100) / 100;
}

export function getDungeonDescendRestore(
  data: DungeonSaveData,
  boons: readonly DungeonBoonId[],
): number {
  return (
    DUNGEON_DESCEND_LANTERN +
    dungeonUpgradeLevel(data, 'tide_breath') +
    (boons.includes('tide_grace') ? 2 : 0)
  );
}

export function getDungeonExplorationCount(data: DungeonSaveData): number {
  return data.relics.length + data.lore.length + getDungeonUpgradeLevelSum(data);
}

export interface DungeonRankView {
  title: string;
  min: number;
  nextTitle: string | null;
  nextMin: number | null;
}

export function getDungeonRank(data: DungeonSaveData): DungeonRankView {
  const count = getDungeonExplorationCount(data);
  let current: DungeonRankDef = DUNGEON_RANKS[0];
  let next: DungeonRankDef | null = null;
  for (let i = 0; i < DUNGEON_RANKS.length; i++) {
    const rank = DUNGEON_RANKS[i];
    if (count >= rank.min) {
      current = rank;
      next = DUNGEON_RANKS[i + 1] ?? null;
    }
  }
  return {
    title: current.title,
    min: current.min,
    nextTitle: next ? next.title : null,
    nextMin: next ? next.min : null,
  };
}

export function hasDungeonProgress(data: DungeonSaveData): boolean {
  return (
    data.introSeen ||
    data.runsStarted > 0 ||
    data.sand > 0 ||
    data.relics.length > 0 ||
    data.lore.length > 0 ||
    DUNGEON_UPGRADE_IDS.some((id) => dungeonUpgradeLevel(data, id) > 0) ||
    data.stats.steps > 0 ||
    data.stats.runsCompleted > 0 ||
    data.stats.runsCleared > 0 ||
    data.stats.bestFloor > 0 ||
    data.stats.treasures > 0 ||
    data.stats.guardians > 0 ||
    data.stats.altars > 0 ||
    data.stats.moss > 0 ||
    data.stats.sandEarned > 0 ||
    data.activeRun !== null
  );
}

// ------------------------------------------------------------- graph helpers ---

function bfsLinks(links: readonly number[], from: number): number[] {
  const dist = new Array<number>(DUNGEON_CELL_COUNT).fill(-1);
  if (!Number.isInteger(from) || from < 0 || from >= DUNGEON_CELL_COUNT) return dist;
  const queue: number[] = [from];
  dist[from] = 0;
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const dir of DUNGEON_DIRECTIONS) {
      if (!tileHasLink(links, cur, dir)) continue;
      const next = getDungeonNeighbor(cur, dir);
      if (next === null || dist[next] >= 0) continue;
      dist[next] = dist[cur] + 1;
      queue.push(next);
    }
  }
  return dist;
}

export function floodDistances(floor: DungeonFloorState, from: number): number[] {
  return bfsLinks(floor.links, from);
}

function linkBetween(a: number, b: number): DungeonDirection | null {
  for (const dir of DUNGEON_DIRECTIONS) {
    if (getDungeonNeighbor(a, dir) === b) return dir;
  }
  return null;
}

// ------------------------------------------------------------------ runes ---

export function dungeonRuneSequence(
  seed: number,
  floorIndex: number,
  tileId: number,
  length: number,
): DungeonRuneId[] {
  const len = Math.min(8, Math.max(2, Math.floor(Number.isFinite(length) ? length : 3)));
  const rng = createDungeonRng(
    mixSeed(
      seed >>> 0,
      mixSeed((Math.imul(floorIndex, 0x45d9f3b) ^ Math.imul(tileId, 0x119de1f3)) >>> 0, 0x2f6e2b1),
    ),
  );
  const out: DungeonRuneId[] = [];
  let guard = 0;
  while (out.length < len && guard++ < 200) {
    const idx = Math.floor(rng() * DUNGEON_RUNE_IDS.length) % DUNGEON_RUNE_IDS.length;
    if (out.length >= 2 && out[out.length - 1] === DUNGEON_RUNE_IDS[idx] && out[out.length - 2] === DUNGEON_RUNE_IDS[idx]) {
      continue;
    }
    out.push(DUNGEON_RUNE_IDS[idx]);
  }
  while (out.length < len) out.push(DUNGEON_RUNE_IDS[out.length % DUNGEON_RUNE_IDS.length]);
  return out;
}

export function altarBoonOptions(
  seed: number,
  floorIndex: number,
  tileId: number,
  ownedBoons: readonly DungeonBoonId[],
): DungeonBoonId[] {
  const rng = createDungeonRng(
    mixSeed(
      seed >>> 0,
      mixSeed((Math.imul(floorIndex, 0x51ed270b) ^ Math.imul(tileId + 1, 0x27d4eb2f)) >>> 0, 0x165667b1),
    ),
  );
  const eligible = DUNGEON_BOON_IDS.filter((id) => !ownedBoons.includes(id));
  return shuffled(eligible, rng).slice(0, 3);
}

// --------------------------------------------------------------- generator ---

function neighborsOf(tileId: number): number[] {
  const out: number[] = [];
  for (const dir of DUNGEON_DIRECTIONS) {
    const nb = getDungeonNeighbor(tileId, dir);
    if (nb !== null) out.push(nb);
  }
  return out;
}

function openBetween(links: number[], a: number, b: number): void {
  const dir = linkBetween(a, b);
  if (!dir) return;
  const back = DIRECTION_OPPOSITE[dir];
  links[a] |= DIRECTION_BITS[dir];
  links[b] |= DIRECTION_BITS[back];
}

function degreeOf(links: readonly number[], tileId: number): number {
  let degree = 0;
  for (const dir of DUNGEON_DIRECTIONS) {
    if (tileHasLink(links, tileId, dir)) degree++;
  }
  return degree;
}

const BASE_TREASURE_COUNT: Record<DungeonFloorIndex, number> = { 1: 3, 2: 4, 3: 4 };
const ALTAR_COUNT: Record<DungeonFloorIndex, number> = { 1: 1, 2: 2, 3: 2 };
const RELIC_SLOTS_PER_FLOOR = 2;
const LORE_SLOTS_PER_FLOOR = 3;
const MOSS_COUNT_PER_FLOOR = 2;

export interface DungeonFloorGenOptions {
  relicPool: readonly DungeonRelicId[];
  lorePool: readonly DungeonLoreId[];
}

export function generateDungeonFloor(
  seed: number,
  floorIndex: DungeonFloorIndex,
  opts: DungeonFloorGenOptions,
): DungeonFloorState {
  const def = dungeonFloorDef(floorIndex);
  const rng = createDungeonRng(
    mixSeed(seed >>> 0, (Math.imul(floorIndex, 0x9e3779b1) ^ 0x51ed270b) >>> 0),
  );
  const links = new Array<number>(DUNGEON_CELL_COUNT).fill(0);
  const visited = new Set<number>([DUNGEON_START_TILE]);
  const stack: number[] = [DUNGEON_START_TILE];
  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const options = neighborsOf(cur).filter((nb) => !visited.has(nb));
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const next = options[Math.floor(rng() * options.length) % options.length];
    openBetween(links, cur, next);
    visited.add(next);
    stack.push(next);
  }

  // Braid: add loops and turn dead ends into choices.
  for (let a = 0; a < DUNGEON_CELL_COUNT; a++) {
    const east = getDungeonNeighbor(a, 'east');
    const south = getDungeonNeighbor(a, 'south');
    for (const b of [east, south]) {
      if (b === null) continue;
      if (!tileHasLink(links, a, linkBetween(a, b) ?? 'east') && rng() < 0.16) {
        openBetween(links, a, b);
      }
    }
  }
  for (let a = 0; a < DUNGEON_CELL_COUNT; a++) {
    if (degreeOf(links, a) !== 1) continue;
    const candidates = neighborsOf(a).filter((nb) => {
      const dir = linkBetween(a, nb);
      return dir !== null && !tileHasLink(links, a, dir);
    });
    if (candidates.length > 0) {
      const nb = candidates[Math.floor(rng() * candidates.length) % candidates.length];
      openBetween(links, a, nb);
    }
  }

  const dist = bfsLinks(links, DUNGEON_START_TILE);
  const stairType: DungeonTileType = floorIndex === 3 ? 'heart' : 'stairs';
  const reachableCandidates: number[] = [];
  for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
    if (i === DUNGEON_START_TILE) continue;
    if (dist[i] >= 2 && dist[i] <= def.pathTarget) reachableCandidates.push(i);
  }
  let stairCandidates = reachableCandidates;
  if (stairCandidates.length === 0) {
    for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
      if (i !== DUNGEON_START_TILE && dist[i] >= 1 && dist[i] <= def.pathTarget) stairCandidates.push(i);
    }
  }
  if (stairCandidates.length === 0) {
    let best = -1;
    let bestDist = -1;
    for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
      if (i !== DUNGEON_START_TILE && dist[i] > bestDist) {
        best = i;
        bestDist = dist[i];
      }
    }
    stairCandidates = [best >= 0 ? best : DUNGEON_START_TILE + 1];
  }
  const maxStairDist = Math.max(...stairCandidates.map((id) => dist[id]));
  const farthest = stairCandidates.filter((id) => dist[id] === maxStairDist);
  const stairsTile = farthest[Math.floor(rng() * farthest.length) % farthest.length];

  const types = new Array<DungeonTileType>(DUNGEON_CELL_COUNT).fill('empty');
  types[DUNGEON_START_TILE] = 'start';
  types[stairsTile] = stairType;
  const used = new Set<number>([DUNGEON_START_TILE, stairsTile]);
  const tileRelic = new Map<number, DungeonRelicId>();
  const tileLore = new Map<number, DungeonLoreId>();

  const place = (type: DungeonTileType, minDist = 0): number | null => {
    let eligible: number[] = [];
    for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
      if (used.has(i) || dist[i] < 0) continue;
      if (minDist > 0 && dist[i] < minDist) continue;
      eligible.push(i);
    }
    if (eligible.length === 0 && minDist > 0) {
      eligible = [];
      for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
        if (!used.has(i) && dist[i] >= 0) eligible.push(i);
      }
    }
    if (eligible.length === 0) return null;
    const pick = eligible[Math.floor(rng() * eligible.length) % eligible.length];
    used.add(pick);
    types[pick] = type;
    return pick;
  };

  // One guardian per floor.
  place('guardian', 3);

  // Relic slots: place an unowned relic, or a bonus treasure when the pool is exhausted.
  const relicPool = sortByConfig(
    uniqueValid(opts.relicPool, isDungeonRelicId).filter((id) => dungeonRelicDef(id).floor === floorIndex),
    DUNGEON_RELIC_IDS,
  );
  const relicPicks = shuffled(relicPool, rng).slice(0, RELIC_SLOTS_PER_FLOOR);
  for (let i = 0; i < RELIC_SLOTS_PER_FLOOR; i++) {
    const relicId = relicPicks[i];
    if (relicId) {
      const pos = place('relic', 3);
      if (pos !== null) tileRelic.set(pos, relicId);
    } else {
      place('treasure', 0);
    }
  }

  // Lore slots: only uncollected echoes of this floor; empty otherwise.
  const lorePool = sortByConfig(
    uniqueValid(opts.lorePool, isDungeonLoreId).filter((id) => dungeonLoreDef(id).floor === floorIndex),
    DUNGEON_LORE_IDS,
  );
  const lorePicks = shuffled(lorePool, rng).slice(0, LORE_SLOTS_PER_FLOOR);
  for (const loreId of lorePicks) {
    const pos = place('lore', 2);
    if (pos !== null) tileLore.set(pos, loreId);
  }

  for (let i = 0; i < ALTAR_COUNT[floorIndex]; i++) place('altar', 2);
  for (let i = 0; i < BASE_TREASURE_COUNT[floorIndex]; i++) place('treasure', 0);
  for (let i = 0; i < MOSS_COUNT_PER_FLOOR; i++) place('moss', 0);

  const tiles: DungeonTileState[] = [];
  for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
    const type = types[i];
    const tile: DungeonTileState = {
      type,
      discovered: i === DUNGEON_START_TILE,
      visited: i === DUNGEON_START_TILE,
      resolved: type === 'start' || type === 'stairs',
    };
    const relicId = tileRelic.get(i);
    const loreId = tileLore.get(i);
    if (type === 'relic' && relicId) tile.relicId = relicId;
    if (type === 'lore' && loreId) tile.loreId = loreId;
    tiles.push(tile);
  }

  return {
    index: floorIndex,
    id: def.id,
    tiles,
    links,
    startTile: DUNGEON_START_TILE,
    stairsTile,
    pings: [],
    prepared: false,
  };
}

export function generateDungeonRun(
  seed: number,
  day: number,
  id: number,
  relicPool: readonly DungeonRelicId[],
  lorePool: readonly DungeonLoreId[],
): DungeonFloorState[] {
  // day/id are part of the documented signature; layout depends only on seed + floor.
  void day;
  void id;
  const floors: DungeonFloorState[] = [];
  for (const floorIndex of [1, 2, 3] as const) {
    const floorSeed = mixSeed(seed >>> 0, (Math.imul(floorIndex, 0x7f4a7c15) ^ 0x3c6ef372) >>> 0);
    floors.push(generateDungeonFloor(floorSeed, floorIndex, { relicPool, lorePool }));
  }
  return floors;
}

export function emptyFlavorFor(seed: number, floorIndex: number, tileId: number): string {
  const idx = Math.floor(hashUnit(seed, floorIndex * 131 + tileId, 0x45d9f3b) * DUNGEON_EMPTY_FLAVORS.length);
  return DUNGEON_EMPTY_FLAVORS[Math.abs(idx) % DUNGEON_EMPTY_FLAVORS.length];
}

// ---------------------------------------------------------------- sanitizer ---

function sanitizeLinks(raw: unknown, floorIndex: DungeonFloorIndex): number[] | null {
  if (!Array.isArray(raw) || raw.length !== DUNGEON_CELL_COUNT) return null;
  const links: number[] = [];
  for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
    const value = raw[i];
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    const bits = Math.floor(value);
    if (bits < 0 || bits > 15) return null;
    links.push(bits);
  }
  for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
    for (const dir of DUNGEON_DIRECTIONS) {
      const has = tileHasLink(links, i, dir);
      const nb = getDungeonNeighbor(i, dir);
      if (has && nb === null) return null;
      if (has && nb !== null && !tileHasLink(links, nb, DIRECTION_OPPOSITE[dir])) return null;
      if (!has) {
        // No extra requirement; closed edges simply stay closed.
      }
    }
  }
  const dist = bfsLinks(links, DUNGEON_START_TILE);
  for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
    if (dist[i] < 0) return null;
  }
  void floorIndex;
  return links;
}

function sanitizeTrial(raw: unknown, tiles: DungeonTileState[], playerTile: number): DungeonTrialState | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (!isRecord(raw)) return undefined;
  const tileId = raw.tileId;
  if (typeof tileId !== 'number' || !Number.isInteger(tileId) || tileId < 0 || tileId >= DUNGEON_CELL_COUNT) return undefined;
  if (tileId !== playerTile) return undefined;
  const tile = tiles[tileId];
  if (tile.type !== 'guardian' && tile.type !== 'heart') return undefined;
  if (tile.resolved) return undefined;
  const isFinal = tile.type === 'heart';
  if (raw.isFinal !== isFinal) return undefined;
  if (!Array.isArray(raw.sequence) || raw.sequence.length < 2 || raw.sequence.length > 8) return undefined;
  const sequence: DungeonRuneId[] = [];
  for (const entry of raw.sequence) {
    if (!isDungeonRuneId(entry)) return undefined;
    sequence.push(entry);
  }
  const progress = raw.progress;
  if (typeof progress !== 'number' || !Number.isInteger(progress) || progress < 0 || progress > sequence.length) {
    return undefined;
  }
  const failures = finiteInt(raw.failures, 0, 0, 99999);
  return { tileId, sequence, progress, isFinal, failures };
}

function sanitizeFloor(
  raw: unknown,
  expectedIndex: DungeonFloorIndex,
): DungeonFloorState | null {
  if (!isRecord(raw)) return null;
  const def = dungeonFloorDef(expectedIndex);
  if (raw.index !== expectedIndex) return null;
  const rawTiles = raw.tiles;
  if (!Array.isArray(rawTiles) || rawTiles.length !== DUNGEON_CELL_COUNT) return null;
  const tiles: DungeonTileState[] = [];
  for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
    const rawTile = rawTiles[i];
    if (!isRecord(rawTile) || !isDungeonTileType(rawTile.type)) return null;
    const type = rawTile.type;
    const discovered = rawTile.discovered === true;
    const visited = rawTile.visited === true;
    if (visited && !discovered) return null;
    const resolved = rawTile.resolved === true;
    const tile: DungeonTileState = { type, discovered, visited, resolved };
    if (type === 'relic') {
      if (!isDungeonRelicId(rawTile.relicId)) return null;
      if (dungeonRelicDef(rawTile.relicId).floor !== expectedIndex) return null;
      tile.relicId = rawTile.relicId;
    } else if (type === 'lore') {
      if (!isDungeonLoreId(rawTile.loreId)) return null;
      if (dungeonLoreDef(rawTile.loreId).floor !== expectedIndex) return null;
      tile.loreId = rawTile.loreId;
    }
    tiles.push(tile);
  }
  const links = sanitizeLinks(raw.links, expectedIndex);
  if (!links) return null;
  if (raw.startTile !== DUNGEON_START_TILE || tiles[DUNGEON_START_TILE].type !== 'start') return null;
  if (!tiles[DUNGEON_START_TILE].visited || !tiles[DUNGEON_START_TILE].discovered) return null;
  const expectedStairType: DungeonTileType = expectedIndex === 3 ? 'heart' : 'stairs';
  let stairCount = 0;
  let stairTile = -1;
  for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
    if (tiles[i].type === 'stairs' || tiles[i].type === 'heart') {
      if (tiles[i].type !== expectedStairType) return null;
      stairCount++;
      stairTile = i;
    }
    if (tiles[i].type === 'start' && i !== DUNGEON_START_TILE) return null;
  }
  if (stairCount !== 1 || raw.stairsTile !== stairTile) return null;
  const dist = bfsLinks(links, DUNGEON_START_TILE);
  for (let i = 0; i < DUNGEON_CELL_COUNT; i++) {
    if (tiles[i].visited && dist[i] < 0) return null;
  }

  const pings: DungeonPing[] = [];
  if (raw.pings !== undefined) {
    if (!Array.isArray(raw.pings)) return null;
    const seen = new Set<string>();
    for (const rawPing of raw.pings) {
      if (!isRecord(rawPing)) return null;
      const tileId = rawPing.tileId;
      if (typeof tileId !== 'number' || !Number.isInteger(tileId) || tileId < 0 || tileId >= DUNGEON_CELL_COUNT) {
        return null;
      }
      if (!isDungeonTileType(rawPing.type)) return null;
      const source = rawPing.source;
      if (source !== 'compass' && source !== 'wayfinder' && source !== 'keen') return null;
      const key = `${tileId}:${rawPing.type}:${source}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pings.push({ tileId, type: rawPing.type, source });
      if (pings.length >= 49) break;
    }
  }
  return {
    index: expectedIndex,
    id: def.id,
    tiles,
    links,
    startTile: DUNGEON_START_TILE,
    stairsTile: stairTile,
    pings,
    prepared: raw.prepared === true,
  };
}

export function sanitizeDungeonRun(raw: unknown): DungeonRunState | null {
  try {
    if (!isRecord(raw)) return null;
    const id = raw.id;
    const seed = raw.seed;
    const day = raw.day;
    const bestFloorAtStart = finiteInt(raw.bestFloorAtStart, 0, 0, 3);
    const explorationAtStart = finiteInt(raw.explorationAtStart, 0, 0, DUNGEON_TOTAL_PROGRESS);
    const floorIndex = raw.floorIndex;
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > DUNGEON_MAX_RUNS) return null;
    if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return null;
    if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 999999) return null;
    if (floorIndex !== 1 && floorIndex !== 2 && floorIndex !== 3) return null;
    if (!Array.isArray(raw.floors) || raw.floors.length !== 3) return null;
    const floors: DungeonFloorState[] = [];
    for (let i = 0; i < 3; i++) {
      const floor = sanitizeFloor(raw.floors[i], (i + 1) as DungeonFloorIndex);
      if (!floor) return null;
      floors.push(floor);
    }
    const currentFloor = floors[floorIndex - 1];
    const playerTile = raw.playerTile;
    if (typeof playerTile !== 'number' || !Number.isInteger(playerTile) || playerTile < 0 || playerTile >= DUNGEON_CELL_COUNT) {
      return null;
    }
    if (!currentFloor.tiles[playerTile].visited) return null;

    const lanternMax = finiteInt(raw.lanternMax, DUNGEON_BASE_LANTERN, 1, DUNGEON_MAX_LANTERN_CAP);
    const lantern = Math.min(lanternMax, finiteInt(raw.lantern, lanternMax, 0, DUNGEON_MAX_LANTERN_CAP));
    const sand = finiteInt(raw.sand, 0, 0, DUNGEON_MAX_SAND);
    const boons = uniqueValid<DungeonBoonId>(raw.boons, isDungeonBoonId).slice(0, DUNGEON_BOON_IDS.length);
    const strideCounter = finiteInt(raw.strideCounter, 0, 0, 99);
    const mossWickUsed = raw.mossWickUsed === true;
    const visitedCount = finiteInt(raw.visitedCount, 0, 0, 999999);

    const trial = sanitizeTrial(raw.trial, currentFloor.tiles, playerTile);
    if (trial === undefined) return null;

    let pendingAltarTile: number | null = null;
    let altarOptions: DungeonBoonId[] = [];
    if (raw.pendingAltarTile !== null && raw.pendingAltarTile !== undefined) {
      const value = raw.pendingAltarTile;
      if (typeof value !== 'number' || !Number.isInteger(value) || value !== playerTile) return null;
      const altarTile = currentFloor.tiles[value];
      if (altarTile.type !== 'altar' || altarTile.resolved) return null;
      pendingAltarTile = value;
      const rawOptions = Array.isArray(raw.altarOptions) ? raw.altarOptions : [];
      const seenOpt = new Set<DungeonBoonId>();
      for (const entry of rawOptions) {
        if (!isDungeonBoonId(entry) || seenOpt.has(entry) || boons.includes(entry)) return null;
        seenOpt.add(entry);
        altarOptions.push(entry);
      }
      if (altarOptions.length === 0 || altarOptions.length > 3) return null;
    }
    if (trial !== null && pendingAltarTile !== null) return null;

    const foundRelics = sortByConfig(uniqueValid<DungeonRelicId>(raw.foundRelics, isDungeonRelicId), DUNGEON_RELIC_IDS);
    const foundLore = sortByConfig(uniqueValid<DungeonLoreId>(raw.foundLore, isDungeonLoreId), DUNGEON_LORE_IDS);

    return {
      id,
      seed: seed >>> 0,
      day,
      bestFloorAtStart,
      explorationAtStart,
      floorIndex,
      floors,
      playerTile,
      lantern,
      lanternMax,
      sand,
      boons,
      strideCounter,
      mossWickUsed,
      trial,
      pendingAltarTile,
      altarOptions: pendingAltarTile !== null ? altarOptions : [],
      foundRelics,
      foundLore,
      visitedCount,
    };
  } catch {
    return null;
  }
}

export function sanitizeDungeonData(raw: unknown): DungeonSaveData {
  const base = defaultDungeonData();
  if (!isRecord(raw)) return base;
  const upgrades = defaultDungeonUpgrades();
  const rawUpgrades = isRecord(raw.upgrades) ? raw.upgrades : {};
  for (const def of DUNGEON_UPGRADES) {
    upgrades[def.id] = finiteInt(rawUpgrades[def.id], 0, 0, def.maxLevel);
  }
  const stats = defaultDungeonStats();
  const rawStats = isRecord(raw.stats) ? raw.stats : {};
  stats.steps = finiteInt(rawStats.steps, 0, 0, DUNGEON_MAX_STAT);
  stats.runsCompleted = finiteInt(rawStats.runsCompleted, 0, 0, DUNGEON_MAX_STAT);
  stats.runsCleared = finiteInt(rawStats.runsCleared, 0, 0, DUNGEON_MAX_STAT);
  stats.bestFloor = finiteInt(rawStats.bestFloor, 0, 0, 3);
  stats.treasures = finiteInt(rawStats.treasures, 0, 0, DUNGEON_MAX_STAT);
  stats.guardians = finiteInt(rawStats.guardians, 0, 0, DUNGEON_MAX_STAT);
  stats.altars = finiteInt(rawStats.altars, 0, 0, DUNGEON_MAX_STAT);
  stats.moss = finiteInt(rawStats.moss, 0, 0, DUNGEON_MAX_STAT);
  stats.sandEarned = finiteInt(rawStats.sandEarned, 0, 0, DUNGEON_MAX_STAT);

  const relics = new Set<DungeonRelicId>(uniqueValid<DungeonRelicId>(raw.relics, isDungeonRelicId));
  const lore = new Set<DungeonLoreId>(uniqueValid<DungeonLoreId>(raw.lore, isDungeonLoreId));

  let activeRun: DungeonRunState | null = null;
  if (raw.activeRun !== null && raw.activeRun !== undefined) {
    activeRun = sanitizeDungeonRun(raw.activeRun);
    if (activeRun) {
      for (const relicId of activeRun.foundRelics) relics.add(relicId);
      for (const loreId of activeRun.foundLore) lore.add(loreId);
    }
  }
  let runsStarted = finiteInt(raw.runsStarted, 0, 0, DUNGEON_MAX_RUNS);
  if (activeRun) runsStarted = Math.max(runsStarted, activeRun.id);
  return {
    introSeen: raw.introSeen === true,
    runsStarted,
    sand: finiteInt(raw.sand, 0, 0, DUNGEON_MAX_SAND),
    relics: sortByConfig([...relics], DUNGEON_RELIC_IDS),
    lore: sortByConfig([...lore], DUNGEON_LORE_IDS),
    upgrades,
    stats,
    activeRun,
  };
}
