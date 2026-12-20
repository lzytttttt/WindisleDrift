import {
  ARTISAN,
  CROPS,
  FARM_LAYOUT,
  FARM_PLOTS,
  FARM_SPRINKLER_ANCHORS,
  FORECAST_WEIGHTS,
  SPRINKLER_RADIUS,
  itemName,
  plotCenter,
  plotIndexAt,
  type CropId,
  type DailySummaryData,
  type FarmItemId,
  type FarmPlotState,
} from '../config/v07FarmConfig';
import { FISH_IDS, FISH_SPECIES } from '../config/v08Config';
import {
  SOIL_COST,
  SOIL_RULES,
  clampVitality,
  companionXpForQuality,
  evaluateHarvestQuality,
  qualityCoinBonus,
  qualityXpBase,
  qualityXpMultiplier,
  type HarvestQuality,
} from '../config/v14Config';
import type { EventBus } from '../core/EventBus';
import type { VehicleState, WeatherType } from '../core/types';
import { createRng } from '../core/utils';
import type { SaveManager } from '../utils/SaveManager';
import type { EconomySystem } from './EconomySystem';

export type FarmTool = 'smart' | 'hoe' | 'seed' | 'can' | 'basket';

export interface FarmActionResult {
  ok: boolean;
  action: 'till' | 'plant' | 'water' | 'harvest' | 'none';
  message: string;
  index?: number;
  /** v1.4：本次收获的品级与结算明细（仅 harvest 成功时提供）。 */
  quality?: HarvestQuality;
  quantity?: number;
  extraQuantity?: number;
  bonusCoins?: number;
  homesteadXp?: number;
  companionXp?: number;
  score?: number;
  rotated?: boolean;
}

export interface FarmModifiers {
  extraSeedDropChance(): number;
  interactRadiusBonus(): number;
  /** 收获庄园经验的全局加成：小穗「晨风相伴」+ 庄园 Lv.10 名望。 */
  harvestXpBonus(): number;
  /** 庄园 Lv.5 / Lv.8 的休耕恢复加成（每级 +1）。 */
  restRecoveryBonus(): number;
  /** v1.4：拾穗者额外作物的概率 / 数量 / 种子返还。 */
  companionExtraCropChance(): number;
  companionExtraCropCount(): number;
  companionSeedRefund(): boolean;
}

const NO_FARM_MODIFIERS: FarmModifiers = {
  extraSeedDropChance: () => 0,
  interactRadiusBonus: () => 0,
  harvestXpBonus: () => 0,
  restRecoveryBonus: () => 0,
  companionExtraCropChance: () => 0,
  companionExtraCropCount: () => 0,
  companionSeedRefund: () => false,
};

/**
 * 晴风历法 + 24 块农田状态机 + 天气联动 + 每日结算。
 * All long-lived state lives in SaveManager.farm; this class is the state
 * machine that turns clicks / day transitions into deterministic changes.
 */
export class FarmSystem {
  readonly economy: EconomySystem;
  selectedSeed: CropId = 'turnip';
  selectedTool: FarmTool = 'smart';
  smartMode = true;
  revision = 0;
  /** Seconds of visible sprinkler / soil watering celebration. */
  wateringFlash = 0;
  lastWateredSource: 'rain' | 'sprinkler' | 'canal' | 'horn' | 'manual' | 'companion' = 'manual';
  waterFx: { x: number; z: number } | null = null;
  private save: SaveManager;
  private events: EventBus;
  private weather: WeatherType = 'CLEAR';
  private modifiers: FarmModifiers = NO_FARM_MODIFIERS;
  private harvestCount = 0;

  constructor(save: SaveManager, events: EventBus, economy: EconomySystem) {
    this.save = save;
    this.events = events;
    this.economy = economy;
    this.initialize();
  }

  /** v0.9: buff / homestead modifiers are injected after construction. */
  setModifiers(modifiers: Partial<FarmModifiers>): void {
    this.modifiers = { ...NO_FARM_MODIFIERS, ...modifiers };
  }

  get farm() {
    return this.save.data.farm;
  }

  get day(): number {
    return this.farm.day;
  }

  get plots(): FarmPlotState[] {
    return this.farm.plots;
  }

  get coins(): number {
    return this.farm.coins;
  }

  get tomorrowWeather(): WeatherType {
    return this.farm.tomorrowWeather;
  }

  get todayWeather(): WeatherType {
    return this.weather;
  }

  get matureCount(): number {
    return this.farm.plots.filter((plot) => plot.unlocked && plot.cropId && plot.mature).length;
  }

  get plantedCount(): number {
    return this.farm.plots.filter((plot) => plot.cropId !== null).length;
  }

  get unlockedCount(): number {
    return this.farm.plots.filter((plot) => plot.unlocked).length;
  }

  get selectedSeedCount(): number {
    return this.farm.seeds[this.selectedSeed] ?? 0;
  }

  initialize(): void {
    // Day 1 (or a v0.6 migration) always wakes up with two warm little orders.
    if (this.farm.dailyOrders.length === 0) this.economy.rollDailyOrders(this.farm.day);
    this.economy.reconcileGifts();
    if (this.selectedSeedCount <= 0) {
      const firstSeed = (Object.keys(this.farm.seeds) as CropId[]).find(
        (id) => (this.farm.seeds[id] ?? 0) > 0 && id in CROPS,
      );
      if (firstSeed) this.selectedSeed = firstSeed;
    }
    this.revision++;
  }

  setWeather(weather: WeatherType): void {
    this.weather = weather;
  }

  setSelectedSeed(cropId: CropId): void {
    this.selectedSeed = cropId;
  }

  setSelectedTool(tool: FarmTool): void {
    this.selectedTool = tool;
    this.smartMode = tool === 'smart';
  }

  plot(index: number): FarmPlotState | null {
    return this.farm.plots[index] ?? null;
  }

  stageOf(plot: FarmPlotState): number {
    if (!plot.cropId || !plot.tilled) return 0;
    if (plot.mature) return 3;
    const crop = CROPS[plot.cropId];
    if (plot.growthDays <= 0) return 0;
    const progress = plot.growthDays / Math.max(1, crop.matureDays);
    return progress < 0.55 ? 1 : 2;
  }

  nearestPlot(x: number, z: number, radius = 1.9): number {
    return plotIndexAt(x, z, radius);
  }

  plotWorld(index: number): { x: number; z: number } {
    const center = plotCenter(index);
    return { x: center.x, z: center.z };
  }

  // ---- farming actions ---------------------------------------------------

  private touch(
    action: Exclude<FarmActionResult['action'], 'none'>,
    index: number,
    cropId?: CropId,
  ): void {
    this.revision++;
    this.save.touch();
    this.events.emit('farm:plot', { index, action, cropId });
  }

  till(index: number): FarmActionResult {
    const plot = this.plot(index);
    if (!plot) return { ok: false, action: 'none', message: '这块田不在地图里' };
    if (!plot.unlocked) return { ok: false, action: 'none', message: '东侧梯田还没有扩建' };
    if (plot.tilled) return { ok: false, action: 'none', message: '这块土已经松好啦' };
    if (plot.cropId) return { ok: false, action: 'none', message: '这里还长着作物' };
    plot.tilled = true;
    plot.watered = false;
    this.touch('till', index);
    this.events.emit('farm:till', {
      x: plotCenter(index).x,
      y: 0,
      z: plotCenter(index).z,
    });
    return { ok: true, action: 'till', message: '翻土 · 松软的深暖棕沃土翻开了', index };
  }

  plant(index: number, cropId: CropId = this.selectedSeed): FarmActionResult {
    const plot = this.plot(index);
    if (!plot) return { ok: false, action: 'none', message: '这块田不在地图里' };
    if (!plot.unlocked) return { ok: false, action: 'none', message: '东侧梯田还没有扩建' };
    if (!plot.tilled) return { ok: false, action: 'none', message: '先用锄头把草地翻开' };
    if (plot.cropId) return { ok: false, action: 'none', message: '这块田已经种下作物了' };
    const crop = CROPS[cropId];
    if (!crop) return { ok: false, action: 'none', message: '这袋种子有点陌生' };
    if ((this.farm.seeds[cropId] ?? 0) <= 0) {
      return { ok: false, action: 'none', message: `${crop.name}种子用完了 · 去小葵的种子铺看看` };
    }
    this.farm.seeds[cropId] = (this.farm.seeds[cropId] ?? 0) - 1;
    if (this.farm.seeds[cropId] <= 0) delete this.farm.seeds[cropId];
    plot.cropId = cropId;
    plot.growthDays = 0;
    plot.mature = false;
    plot.golden = false;
    this.touch('plant', index, cropId);
    return { ok: true, action: 'plant', message: `播下${crop.name} · 今天也要记得浇水`, index };
  }

  water(index: number, source: 'manual' | 'rain' | 'sprinkler' | 'canal' | 'horn' = 'manual'): FarmActionResult {
    const plot = this.plot(index);
    if (!plot) return { ok: false, action: 'none', message: '这块田不在地图里' };
    if (!plot.unlocked) return { ok: false, action: 'none', message: '东侧梯田还没有扩建' };
    if (!plot.tilled) return { ok: false, action: 'none', message: '这片草地还不需要浇水' };
    if (plot.watered) return { ok: false, action: 'none', message: '土壤已经喝饱水啦' };
    plot.watered = true;
    this.lastWateredSource = source;
    this.wateringFlash = Math.max(this.wateringFlash, source === 'manual' ? 1.4 : 4.5);
    const center = plotCenter(index);
    this.waterFx = { x: center.x, z: center.z };
    this.touch('water', index);
    this.events.emit('farm:water', { x: center.x, y: 0, z: center.z });
    return { ok: true, action: 'water', message: '浇水 · 土壤变成深湿润的巧克力色', index };
  }

  harvest(index: number): FarmActionResult {
    const plot = this.plot(index);
    if (!plot) return { ok: false, action: 'none', message: '这块田不在地图里' };
    if (!plot.cropId) return { ok: false, action: 'none', message: '这里还没有成熟作物' };
    if (!plot.mature) return { ok: false, action: 'none', message: '再等一等，果实还在晒太阳' };
    const cropId = plot.cropId;
    const crop = CROPS[cropId];
    const grade = evaluateHarvestQuality(plot, cropId, plot.golden);
    const quantity = grade.grade === 'gold' ? 2 : 1;
    this.economy.addItem(cropId, quantity);
    this.harvestCount++;
    const bonusCoins = qualityCoinBonus(crop.sellPrice, grade.grade);
    if (bonusCoins > 0) this.economy.earnCoins(bonusCoins);

    let bonusSeed = false;
    const seedChance = Math.max(0, this.modifiers.extraSeedDropChance());
    if (seedChance > 0) {
      const rng = createRng(this.farm.day * 7919 + this.harvestCount * 104729 + index * 31);
      if (rng() < seedChance) {
        this.economy.addSeed(cropId, 1);
        bonusSeed = true;
      }
    }

    // 拾穗者：概率为 0 时不消耗随机数，旧玩法 / 旧测试完全不受影响。
    let extraQuantity = 0;
    let companionSeed = false;
    const companionChance = Math.min(1, Math.max(0, this.modifiers.companionExtraCropChance()));
    if (companionChance > 0) {
      const rng = createRng(this.farm.day * 9439 + index * 131 + this.harvestCount * 17 + 7);
      if (rng() < companionChance) {
        const extra = Math.max(0, Math.floor(this.modifiers.companionExtraCropCount()));
        if (extra > 0) {
          this.economy.addItem(cropId, extra);
          extraQuantity = extra;
        }
        if (this.modifiers.companionSeedRefund()) {
          this.economy.addSeed(cropId, 1);
          companionSeed = true;
        }
      }
    }

    const rawXp = Math.round(qualityXpBase(cropId) * qualityXpMultiplier(grade.grade));
    const xpBonus = Math.max(0, this.modifiers.harvestXpBonus());
    const homesteadXp = Math.max(1, Math.round(rawXp * (1 + xpBonus)));
    const companionXp = companionXpForQuality(grade.grade);

    if (!this.farm.discoveredCrops.includes(cropId)) {
      this.farm.discoveredCrops.push(cropId);
    }
    const golden = plot.golden;
    plot.vitality = clampVitality(
      plot.vitality - SOIL_COST[cropId] + (grade.rotated ? SOIL_RULES.rotationVitalityGain : 0),
    );
    plot.lastCropId = cropId;
    plot.careDays = 0;
    plot.golden = false;
    if (crop.regrowDays) {
      plot.mature = false;
      plot.growthDays = Math.max(0, crop.matureDays - crop.regrowDays);
      plot.watered = false;
    } else {
      plot.cropId = null;
      plot.mature = false;
      plot.growthDays = 0;
      plot.watered = false;
    }
    this.touch('harvest', index, cropId);
    const center = plotCenter(index);
    this.events.emit('farm:harvest', { x: center.x, y: 0, z: center.z, cropId });
    this.events.emit('farm:harvested', {
      index,
      cropId,
      quality: grade.grade,
      score: grade.score,
      quantity,
      extraQuantity,
      bonusCoins,
      homesteadXp,
      companionXp,
      rotated: grade.rotated,
      bonusSeed,
      companionSeed,
      golden,
      x: center.x,
      y: 0,
      z: center.z,
    });
    const gradePrefix =
      grade.grade === 'gold'
        ? '🌟 金穗大丰收'
        : grade.grade === 'silver'
          ? '✨ 银辉好收成'
          : '收获';
    const details: string[] = [];
    details.push(`评分 ${grade.score}`);
    if (bonusCoins > 0) details.push(`赏金 +${bonusCoins}`);
    if (extraQuantity > 0) details.push(`小穗拾穗 +${extraQuantity}`);
    if (companionSeed) details.push('返还种子 +1');
    if (bonusSeed) details.push('收获祝福 +1 种子');
    details.push(`庄园经验 +${homesteadXp}`);
    const extraCropText = extraQuantity > 0 ? `（含小穗 ${extraQuantity}）` : '';
    return {
      ok: true,
      action: 'harvest',
      message: `${gradePrefix} · ${crop.name} ×${quantity + extraQuantity}${extraCropText} · ${details.join(' · ')}${crop.regrowDays ? ' · 植株会继续结果' : ''}`,
      index,
      quality: grade.grade,
      quantity,
      extraQuantity,
      bonusCoins,
      homesteadXp,
      companionXp,
      score: grade.score,
      rotated: grade.rotated,
    };
  }

  applyTool(index: number, tool: FarmTool = this.selectedTool): FarmActionResult {
    if (tool === 'smart') return this.smartAction(index);
    if (tool === 'hoe') return this.till(index);
    if (tool === 'seed') return this.plant(index, this.selectedSeed);
    if (tool === 'can') return this.water(index);
    return this.harvest(index);
  }

  smartAction(index: number): FarmActionResult {
    const plot = this.plot(index);
    if (!plot) return { ok: false, action: 'none', message: '这块田不在地图里' };
    if (!plot.unlocked) return { ok: false, action: 'none', message: '东侧梯田还没有扩建' };
    if (!plot.tilled) return this.till(index);
    if (!plot.cropId) return this.plant(index, this.selectedSeed);
    if (plot.mature) return this.harvest(index);
    if (!plot.watered) return this.water(index);
    return {
      ok: false,
      action: 'none',
      message: `${CROPS[plot.cropId].name}已经喝饱水，正在安静生长`,
      index,
    };
  }

  canEnterFarm(state: VehicleState): { ok: boolean; reason: string } {
    if (state.mode !== 'LAND') return { ok: false, reason: '把海鸥号稳稳停在农庄门牌旁的草地上' };
    if (Math.abs(state.speed) > 2.6) return { ok: false, reason: '先让车轮慢慢停稳，再进入农艺模式' };
    const dist = Math.hypot(
      state.position.x - FARM_LAYOUT.entrance.x,
      state.position.z - FARM_LAYOUT.entrance.z,
    );
    if (dist > FARM_LAYOUT.entranceRadius) {
      return { ok: false, reason: '靠近晴风农庄的木拱门或门牌再按 F' };
    }
    return { ok: true, reason: '' };
  }

  isNearEntrance(x: number, z: number): boolean {
    return Math.hypot(x - FARM_LAYOUT.entrance.x, z - FARM_LAYOUT.entrance.z) < FARM_LAYOUT.entranceRadius;
  }

  isNearShippingBin(x: number, z: number, radiusBonus = 0): boolean {
    return (
      Math.hypot(x - FARM_LAYOUT.shippingBin.x, z - FARM_LAYOUT.shippingBin.z) <
      FARM_LAYOUT.interactRadius * (1 + radiusBonus)
    );
  }

  isNearWell(x: number, z: number, radiusBonus = 0): boolean {
    return (
      Math.hypot(x - FARM_LAYOUT.well.x, z - FARM_LAYOUT.well.z) <
      FARM_LAYOUT.interactRadius * (1 + radiusBonus)
    );
  }

  isNearRestSign(x: number, z: number, radiusBonus = 0): boolean {
    return Math.hypot(x - FARM_LAYOUT.restSign.x, z - FARM_LAYOUT.restSign.z) < 3.6 * (1 + radiusBonus);
  }

  get interactRadiusBonus(): number {
    return Math.max(0, this.modifiers.interactRadiusBonus());
  }

  isNearFarm(x: number, z: number, radius = 22): boolean {
    return Math.hypot(x - FARM_LAYOUT.centerX, z - FARM_LAYOUT.centerZ) < radius;
  }

  // ---- weather -----------------------------------------------------------

  applyWeatherWatering(weather: WeatherType): number {
    this.setWeather(weather);
    if (weather !== 'SUNSHOWER') return 0;
    return this.waterAll('rain');
  }

  waterAll(source: 'rain' | 'sprinkler' | 'canal' | 'horn' = 'rain'): number {
    let count = 0;
    for (const plot of this.farm.plots) {
      if (!plot.unlocked || !plot.tilled || plot.watered) continue;
      plot.watered = true;
      count++;
    }
    if (count > 0) {
      this.lastWateredSource = source;
      this.wateringFlash = Math.max(this.wateringFlash, source === 'rain' ? 5 : 3.5);
      this.revision++;
      this.save.touch();
      this.events.emit('farm:watered', { count, source });
      this.events.emit('farm:water', {
        x: FARM_LAYOUT.centerX,
        y: 0,
        z: FARM_LAYOUT.centerZ,
      });
    }
    return count;
  }

  waterAround(x: number, z: number, radius: number, maxCount: number): number {
    const candidates = this.farm.plots
      .filter((plot) => plot.unlocked && plot.tilled && !plot.watered)
      .map((plot) => {
        const center = plotCenter(plot.index);
        return { plot, distance: Math.hypot(center.x - x, center.z - z) };
      })
      .filter((entry) => entry.distance <= radius)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, maxCount);
    if (candidates.length === 0) return 0;
    for (const { plot } of candidates) plot.watered = true;
    this.lastWateredSource = 'horn';
    this.wateringFlash = 3.2;
    this.waterFx = { x, z };
    this.revision++;
    this.save.touch();
    this.events.emit('farm:watered', { count: candidates.length, source: 'horn' });
    this.events.emit('farm:water', { x, y: 0, z });
    return candidates.length;
  }

  private sprinklerCount(): number {
    return this.farm.upgrades.sprinklerCount;
  }

  private waterFromSprinklers(): number {
    const count = this.sprinklerCount();
    if (count <= 0) return 0;
    let watered = 0;
    for (const plot of this.farm.plots) {
      if (!plot.unlocked || !plot.tilled || plot.watered) continue;
      const center = plotCenter(plot.index);
      const covered = FARM_SPRINKLER_ANCHORS.slice(0, count).some(
        (anchor) => Math.hypot(center.x - anchor.x, center.z - anchor.z) <= SPRINKLER_RADIUS,
      );
      if (!covered) continue;
      plot.watered = true;
      watered++;
    }
    return watered;
  }

  private waterFromCanal(day: number): number {
    if (!this.economy.hasCreekCanal) return 0;
    const rng = createRng(day * 3571 + 19);
    const dry = this.farm.plots.filter((plot) => plot.unlocked && plot.tilled && !plot.watered);
    if (dry.length === 0) return 0;
    const shuffled = [...dry];
    // Standard Fisher-Yates shuffle: no probability bias at the ends.
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const temp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = temp;
    }
    const picked = shuffled.slice(0, 6);
    for (const plot of picked) plot.watered = true;
    return picked.length;
  }

  /** v0.9 漂流风铃：每天清晨替 2 块已种植、还干着的田浇水。 */
  waterFromWindchime(count: number, day: number): number {
    if (count <= 0) return 0;
    const rng = createRng(day * 5077 + 233);
    const dry = this.farm.plots.filter(
      (plot) => plot.unlocked && plot.tilled && plot.cropId !== null && !plot.watered,
    );
    if (dry.length === 0) return 0;
    const picked = [...dry];
    for (let i = picked.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const temp = picked[i];
      picked[i] = picked[j];
      picked[j] = temp;
    }
    const targets = picked.slice(0, count);
    for (const plot of targets) plot.watered = true;
    this.lastWateredSource = 'canal';
    this.wateringFlash = Math.max(this.wateringFlash, 3.8);
    this.revision++;
    this.save.touch();
    this.events.emit('farm:watered', { count: targets.length, source: 'canal' });
    return targets.length;
  }

  /**
   * v1.4 晨露使：每天清晨自动浇灌最多 count 块仍然干燥的已种植田。
   * 使用确定性洗牌，排在雨 / 洒水器 / 竹渠 / 风铃之后调用，只处理剩余干田。
   */
  waterFromCompanion(count: number, day: number): number {
    if (!Number.isFinite(count) || count <= 0) return 0;
    const rng = createRng(Math.floor(day) * 6101 + 337);
    const dry = this.farm.plots.filter(
      (plot) => plot.unlocked && plot.tilled && plot.cropId !== null && !plot.watered,
    );
    if (dry.length === 0) return 0;
    const picked = [...dry];
    for (let i = picked.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const temp = picked[i];
      picked[i] = picked[j];
      picked[j] = temp;
    }
    const targets = picked.slice(0, Math.floor(count));
    if (targets.length === 0) return 0;
    for (const plot of targets) plot.watered = true;
    this.lastWateredSource = 'companion';
    this.wateringFlash = Math.max(this.wateringFlash, 3.6);
    this.waterFx = null;
    this.revision++;
    this.save.touch();
    this.events.emit('farm:watered', { count: targets.length, source: 'companion' });
    return targets.length;
  }

  private rollForecast(day: number): WeatherType {
    const rng = createRng(day * 104729 + 271);
    const total = FORECAST_WEIGHTS.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = rng() * total;
    for (const entry of FORECAST_WEIGHTS) {
      roll -= entry.weight;
      if (roll <= 0) return entry.weather;
    }
    return 'CLEAR';
  }

  // ---- day transition ----------------------------------------------------

  processNewDay(yesterdayWeather: WeatherType, source: 'sleep' | 'natural'): DailySummaryData {
    // The weather passed in belongs to the day that is ending. All growth
    // bonuses read yesterdayWeather; today's weather is advanced internally so
    // a standalone FarmSystem is fully self-consistent in headless tests.
    this.setWeather(yesterdayWeather);
    const nextDay = this.farm.day + 1;
    const todayWeather = this.farm.tomorrowWeather;
    const nextForecast = this.rollForecast(nextDay);
    const growthBonus = yesterdayWeather === 'SUNSHOWER' || yesterdayWeather === 'MISTY' ? 1 : 0;
    const rng = createRng(nextDay * 6151 + 97);

    // 1) Grow every watered crop, with frost mint's weather bonus.
    for (const plot of this.farm.plots) {
      if (!plot.cropId || plot.mature) continue;
      if (!plot.watered) continue;
      const crop = CROPS[plot.cropId];
      plot.growthDays += 1 + (plot.cropId === 'frost_mint' ? growthBonus : 0);
      plot.careDays = Math.min(99, plot.careDays + 1);
      if (plot.growthDays >= crop.matureDays) {
        plot.mature = true;
        plot.golden = this.farm.upgrades.scarecrow && rng() < 0.25;
        // Every crop that ripens overnight announces itself, not only golden ones.
        this.events.emit('farm:plot', { index: plot.index, action: 'grow', cropId: plot.cropId });
      }
    }

    // 2) Reset today's watering; the new day's weather / sprinklers refill it.
    for (const plot of this.farm.plots) plot.watered = false;

    this.farm.day = nextDay;
    this.farm.tomorrowWeather = nextForecast;
    this.setWeather(todayWeather);

    let autoWatered = 0;
    if (todayWeather === 'SUNSHOWER') autoWatered += this.waterAll('rain');
    const sprinklerWatered = this.waterFromSprinklers();
    const canalWatered = this.waterFromCanal(nextDay);
    autoWatered += sprinklerWatered + canalWatered;
    if (sprinklerWatered > 0 && todayWeather !== 'SUNSHOWER') {
      this.lastWateredSource = 'sprinkler';
      this.wateringFlash = Math.max(this.wateringFlash, 4.5);
    }
    if (canalWatered > 0) {
      this.lastWateredSource = 'canal';
      this.wateringFlash = Math.max(this.wateringFlash, 3.5);
    }
    if (autoWatered > 0) {
      this.events.emit('farm:watered', {
        count: autoWatered,
        source: todayWeather === 'SUNSHOWER' ? 'rain' : sprinklerWatered > 0 ? 'sprinkler' : 'canal',
      });
    }

    // 2b) v1.4 风土：空田休耕 / 自然恢复（只影响这一件事，不发额外事件）。
    const restBonus = Math.max(0, Math.round(this.modifiers.restRecoveryBonus()));
    let soilRecovered = 0;
    for (const plot of this.farm.plots) {
      if (!plot.unlocked || plot.cropId !== null) continue;
      const before = clampVitality(plot.vitality);
      const delta = plot.tilled ? SOIL_RULES.restRecovery + restBonus : SOIL_RULES.untilledRecovery;
      const after = clampVitality(before + delta);
      if (after > before) soilRecovered += 1;
      plot.vitality = after;
    }

    // 3) Fresh daily orders, then settle the shipping bin + artisan workshop.
    this.economy.rollDailyOrders(nextDay);
    const artisanLines = this.economy.settleArtisanQueue(nextDay);
    const shipping = this.economy.settleShippingBin();
    const artisanTotal = artisanLines.reduce((sum, line) => sum + line.quantity, 0);
    if (artisanTotal > 0) {
      this.events.emit('farm:artisan-settled', {
        lines: artisanLines,
        totalQuantity: artisanTotal,
        bonusQuantity: artisanLines.reduce((sum, line) => sum + (line.bonus ?? 0), 0),
      });
    }

    this.revision++;
    this.save.touch();
    this.events.emit('farm:day', { day: nextDay, source });

    return {
      day: nextDay,
      shippingLines: shipping.lines,
      shippingTotal: shipping.total,
      artisanLines,
      todayWeather,
      tomorrowWeather: nextForecast,
      matureCount: this.matureCount,
      coinsAfter: this.farm.coins,
      source,
      soilRecovered,
    };
  }

  update(dt: number): void {
    if (this.wateringFlash > 0) this.wateringFlash = Math.max(0, this.wateringFlash - dt);
  }

  // ---- helpers for UI ----------------------------------------------------

  seedEntries(): { cropId: CropId; name: string; count: number }[] {
    return (Object.keys(CROPS) as CropId[]).map((cropId) => ({
      cropId,
      name: CROPS[cropId].name,
      count: this.farm.seeds[cropId] ?? 0,
    }));
  }

  inventoryEntries(): { itemId: FarmItemId; name: string; count: number; sellPrice: number }[] {
    const out: { itemId: FarmItemId; name: string; count: number; sellPrice: number }[] = [];
    for (const [id, count] of Object.entries(this.farm.crops)) {
      if (!(id in CROPS) || count <= 0) continue;
      out.push({
        itemId: id as FarmItemId,
        name: itemName(id as FarmItemId),
        count,
        sellPrice: this.economy.getItemSellPrice(id as FarmItemId),
      });
    }
    for (const [id, count] of Object.entries(this.farm.artisan)) {
      if (!(id in ARTISAN) || count <= 0) continue;
      out.push({
        itemId: id as FarmItemId,
        name: itemName(id as FarmItemId),
        count,
        sellPrice: this.economy.getItemSellPrice(id as FarmItemId),
      });
    }
    for (const fishId of FISH_IDS) {
      const count = this.save.data.fishing.fishInventory[fishId] ?? 0;
      if (count <= 0) continue;
      out.push({
        itemId: fishId,
        name: FISH_SPECIES[fishId].name,
        count,
        sellPrice: this.economy.getItemSellPrice(fishId),
      });
    }
    return out;
  }

  artisanInputs(): { itemId: CropId; name: string; count: number; outputName: string }[] {
    const out: { itemId: CropId; name: string; count: number; outputName: string }[] = [];
    for (const cropId of Object.keys(CROPS) as CropId[]) {
      const crop = CROPS[cropId];
      if (!crop.artisanOutput) continue;
      const count = this.farm.crops[cropId] ?? 0;
      if (count <= 0) continue;
      out.push({ itemId: cropId, name: crop.name, count, outputName: ARTISAN[crop.artisanOutput].name });
    }
    return out;
  }

  get plotLayout() {
    return FARM_PLOTS;
  }
}
