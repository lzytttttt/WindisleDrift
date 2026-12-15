/**
 * v1.3「晴空小镇 · 顺滑巡航」纯数据配置源。
 * 不导入 three / DOM，Node Vitest 可安全加载；驾驶手感、小镇台地与布局
 * 全部集中在这里，避免散落的魔法数字。
 */

/** 驾驶手感与稳定性参数（P13.3）。 */
export const DRIVE_FEEL = {
  // 转向输入斜坡：键盘点按不再瞬间打满
  steerInputAttack: 9,
  steerInputRelease: 12,
  // 高速时收窄最大前轮角，低速保持灵活
  highSpeedSteerScale: 0.82,
  // 油门渐进（刹车仍用原始输入直接响应）
  throttleAttack: 8,
  throttleRelease: 11,
  // 落地前按跳跃会进入短暂缓冲
  jumpBufferSeconds: 0.16,
  // 漂移入口更宽容，奖励更明确
  driftMinSpeed: 7.4,
  driftMinSteer: 0.16,
  // 滑翔落地后不再一脚刹死，允许顺势接油门
  glideLandingHold: 0.85,
  glideLandingAlongDamp: 2.4,
  glideLandingLateralDamp: 3.2,
  // 高速时降低姿态/车高追随带宽，消除细碎颠簸
  attitudeLambdaLow: 6.8,
  attitudeLambdaHigh: 4.8,
  bodyLambdaLow: 11,
  bodyLambdaHigh: 8.8,
  // 加速度低通，避免视觉点头抖动
  accelSmoothLambda: 14,
  accelClamp: 24,
  // 镜头平滑与震动上限
  cameraHeadingLambda: 7.5,
  cameraSpeedLambda: 6.0,
  cameraSteerLambda: 9.0,
  cameraFovLambda: 3.8,
  cameraShakeScale: 0.7,
  cameraShakeMax: 0.11,
  cameraShakeDecay: 8.2,
  // 手柄摇杆中位更细腻
  gamepadSteerCurve: 1.35,
  // 太阳阴影焦点按光空间纹素对齐（倍数）
  shadowTexelSnap: 1,
} as const;

/**
 * 晴风小镇共享台地：4 次幂圆角方形（squircle），比纯椭圆更能覆盖四栋
 * 建筑的矩形转角，同时让南侧海岸的过渡带足够宽、不产生突然的陡坎。
 */
export const TOWN_SQUARE = {
  centerX: -37,
  centerZ: 36.5,
  innerRx: 13,
  innerRz: 9.6,
  blendWidth: 12,
  power: 4,
  /** 台地略低于自然中心，像一处靠海的缓坡小镇，避免在南侧海岸堆出陡坡。 */
  datumOffset: -2.8,
} as const;

export const TOWN_REGION_RADIUS = 30;

export const TOWN_LAYOUT = {
  /** 快速旅行与玩家抵达点：拱门北侧，朝南驶入小镇。 */
  arrival: { x: -36.6, z: 27.9, heading: 0 },
  gate: { x: -36.6, z: 28.8, halfSpan: 2.85, height: 4.4 },
  plaza: { x: -37, z: 36.8, radiusX: 8.0, radiusZ: 4.9, y: 0.055 },
  fountain: { x: -37, z: 36.9, radius: 1.85 },
  townHall: { x: -44.6, z: 30.6, width: 5.0, depth: 3.8, rotation: 0 },
  clockTower: { x: -41.1, z: 30.6, width: 1.8, depth: 2.0, height: 10.4, bellY: 8.6 },
  bakery: { x: -30.6, z: 30.6, width: 4.8, depth: 3.8, rotation: 0 },
  bookshop: { x: -44.0, z: 42.2, width: 4.4, depth: 3.6, rotation: Math.PI },
  teahouse: { x: -30.2, z: 42.4, width: 5.2, depth: 4.0, rotation: Math.PI },
  lamps: [
    { x: -43.0, z: 33.6 },
    { x: -30.4, z: 33.6 },
    { x: -42.4, z: 39.0 },
    { x: -31.0, z: 39.2 },
  ],
  benches: [
    { x: -40.2, z: 39.7, rotation: Math.PI + 0.25 },
    { x: -33.8, z: 39.7, rotation: Math.PI - 0.25 },
    { x: -42.6, z: 37.0, rotation: Math.PI / 2 },
    { x: -31.4, z: 37.0, rotation: -Math.PI / 2 },
  ],
  planters: [
    { x: -47.8, z: 34.2 },
    { x: -26.2, z: 34.2 },
    { x: -47.2, z: 39.2 },
    { x: -26.8, z: 39.2 },
  ],
  trees: [
    { x: -49.0, z: 36.8, scale: 1.05 },
    { x: -25.0, z: 36.8, scale: 0.95 },
    { x: -37.2, z: 45.4, scale: 1.08 },
  ],
} as const;

/** 四位新居民的小镇站位与小镇相关辅助坐标。 */
export const TOWN_RESIDENT_SPOTS = {
  mugi: { x: -30.8, z: 34.0, rotationY: 0.12 },
  guyu: { x: -43.3, z: 35.6, rotationY: 0.55 },
  qinghe: { x: -42.8, z: 39.2, rotationY: Math.PI - 0.12 },
  doudou: { x: -32.0, z: 38.8, rotationY: -0.7 },
} as const;

export const TOWN_RESIDENT_IDS = ['mugi', 'guyu', 'qinghe', 'doudou'] as const;

/** 钟楼交互半径与钟声提示距离（钟楼正门前的小台阶带）。 */
export const TOWN_BELL_INTERACTION = {
  radius: 2.4,
  frontOffsetZ: 1.9,
  verticalRange: 5.5,
} as const;

/**
 * Paved / built town footprint (pure 2D test). Grass and wildflower scatter
 * systems call this so blades never sprout through cobblestone or floorboards.
 */
export function isInsideTownPaved(x: number, z: number, margin = 0): boolean {
  const p = TOWN_LAYOUT.plaza;
  const ex = (x - p.x) / (p.radiusX + margin);
  const ez = (z - p.z) / (p.radiusZ + margin);
  if (ex * ex + ez * ez <= 1) return true;
  const rects = [
    TOWN_LAYOUT.townHall,
    TOWN_LAYOUT.clockTower,
    TOWN_LAYOUT.bakery,
    TOWN_LAYOUT.bookshop,
    TOWN_LAYOUT.teahouse,
  ];
  for (const r of rects) {
    if (
      Math.abs(x - r.x) <= r.width / 2 + margin + 0.15 &&
      Math.abs(z - r.z) <= r.depth / 2 + margin + 0.15
    ) {
      return true;
    }
  }
  const g = TOWN_LAYOUT.gate;
  if (
    Math.abs(x - g.x) <= 1.65 + margin &&
    z >= g.z - 1.4 &&
    z <= p.z - p.radiusZ + 0.7 + margin
  ) {
    return true;
  }
  return false;
}
