import {
  ARTISAN,
  CROPS,
  FARM_SHOP_ENTRIES,
  NPC_FARM_PROFILES,
  PAINT_SKIN_IDS,
  isFarmItemId,
  itemName,
  itemSellPrice,
  type ArtisanId,
  type CropId,
  type DailyOrder,
  type DailySummaryLine,
  type FarmItemId,
  type ShopEntry,
  type ArtisanSummaryLine,
} from '../config/v07FarmConfig';
import { DECOR_ITEMS, MARKET, isFishId } from '../config/v08Config';
import type { EventBus } from '../core/EventBus';
import type { NPCId } from '../npc/NPCTypes';
import { createRng } from '../core/utils';
import type { SaveManager } from '../utils/SaveManager';
import { getExplorationSummary } from './exploration';
import type { PaintSystem } from './PaintSystem';

export interface PurchaseResult {
  ok: boolean;
  message: string;
}

export interface DeliveryResult {
  ok: boolean;
  message: string;
  order?: DailyOrder;
}

export interface ArtisanBonusConfig {
  chance: number;
  extra: number;
}

/**
 * 晴风币、无限堆叠背包、小葵商店、出货箱、手工坊、NPC 每日订单与亲密度。
 * The system deliberately mutates the single SaveManager.farm snapshot and then
 * calls save.touch(); no second source of truth exists.
 */
export class EconomySystem {
  private save: SaveManager;
  private events: EventBus;
  private paint: PaintSystem;
  private forecastProvider: (() => boolean) | null = null;
  private artisanBonusProvider: (() => ArtisanBonusConfig) | null = null;

  constructor(save: SaveManager, events: EventBus, paint: PaintSystem) {
    this.save = save;
    this.events = events;
    this.paint = paint;
  }

  /** v0.9: a placed mini wind vane reveals tomorrow's weather. */
  setForecastProvider(provider: (() => boolean) | null): void {
    this.forecastProvider = provider;
  }

  /** v1.4：小匠星手工坊额外产出（返回 0/0 即关闭）。 */
  setArtisanBonusProvider(provider: (() => ArtisanBonusConfig) | null): void {
    this.artisanBonusProvider = provider;
  }

  get farm() {
    return this.save.data.farm;
  }

  get coins(): number {
    return this.farm.coins;
  }

  get day(): number {
    return this.farm.day;
  }

  get tomorrowWeather() {
    return this.farm.tomorrowWeather;
  }

  get hearts(): Record<string, number> {
    return this.farm.npcHearts;
  }

  get activeOrder(): DailyOrder | null {
    return this.farm.dailyOrders.find((order) => order.accepted && !order.completed) ?? null;
  }

  get todaysOrders(): DailyOrder[] {
    return this.farm.dailyOrders;
  }

  get ordersForActiveCargo(): { itemId: FarmItemId; quantity: number }[] {
    const order = this.activeOrder;
    return order ? [{ itemId: order.itemId, quantity: order.quantity }] : [];
  }

  get hasWeatherVane(): boolean {
    return (this.farm.npcHearts.shiro ?? 0) >= 3;
  }

  /** Shiro's first conversation or the 3-heart brass weather vane reveals tomorrow. */
  get knowsForecast(): boolean {
    return this.hasWeatherVane || this.save.hasMetNpc('shiro') || (this.forecastProvider?.() ?? false);
  }

  get hasCreekCanal(): boolean {
    return (this.farm.npcHearts.nami ?? 0) >= 3;
  }

  get hasRainbowSpray(): boolean {
    return (this.farm.npcHearts.tomo ?? 0) >= 3;
  }

  get hasFriendDiscount(): boolean {
    return (this.farm.npcHearts.aoi ?? 0) >= 3;
  }

  heartsFor(npcId: NPCId): number {
    return Math.max(0, Math.min(5, this.farm.npcHearts[npcId] ?? 0));
  }

  countItem(itemId: FarmItemId): number {
    if (itemId in CROPS) return this.farm.crops[itemId] ?? 0;
    if (isFishId(itemId)) return this.save.data.fishing.fishInventory[itemId] ?? 0;
    return this.farm.artisan[itemId] ?? 0;
  }

  countSeed(cropId: CropId): number {
    return this.farm.seeds[cropId] ?? 0;
  }

  addSeed(cropId: CropId, count: number): void {
    if (count <= 0) return;
    this.farm.seeds[cropId] = (this.farm.seeds[cropId] ?? 0) + count;
    this.save.touch();
  }

  addItem(itemId: FarmItemId, count: number): void {
    if (count <= 0) return;
    if (itemId in CROPS) {
      this.farm.crops[itemId] = (this.farm.crops[itemId] ?? 0) + count;
    } else if (isFishId(itemId)) {
      this.save.data.fishing.fishInventory[itemId] =
        (this.save.data.fishing.fishInventory[itemId] ?? 0) + count;
    } else {
      this.farm.artisan[itemId] = (this.farm.artisan[itemId] ?? 0) + count;
    }
    this.save.touch();
  }

  removeItem(itemId: FarmItemId, count: number): boolean {
    if (count <= 0) return true;
    if (isFishId(itemId)) {
      const have = this.save.data.fishing.fishInventory[itemId] ?? 0;
      if (have < count) return false;
      const next = have - count;
      if (next <= 0) delete this.save.data.fishing.fishInventory[itemId];
      else this.save.data.fishing.fishInventory[itemId] = next;
      this.save.touch();
      return true;
    }
    const map = itemId in CROPS ? this.farm.crops : this.farm.artisan;
    const have = map[itemId] ?? 0;
    if (have < count) return false;
    map[itemId] = have - count;
    if (map[itemId] <= 0) delete map[itemId];
    this.save.touch();
    return true;
  }

  spendCoins(amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 0) return false;
    if (this.farm.coins < amount) return false;
    this.farm.coins -= Math.floor(amount);
    this.save.touch();
    this.emitCoins(-amount);
    return true;
  }

  earnCoins(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.farm.coins += Math.floor(amount);
    this.save.touch();
    this.emitCoins(amount);
  }

  private emitCoins(delta: number): void {
    this.events.emit('farm:coins', { coins: this.farm.coins, delta: Math.round(delta) });
    if (delta > 0) this.events.emit('farm:coin', { amount: Math.round(delta) });
  }

  // ---- shop --------------------------------------------------------------

  get isMarketDay(): boolean {
    return this.farm.day % MARKET.interval === 0;
  }

  isShopItemVisible(entry: ShopEntry): boolean {
    if (entry.kind === 'decor' && entry.needsMoonJelly) {
      return this.save.data.fishing.caughtSpecies.includes('moon_jelly');
    }
    if (entry.kind === 'decor' && entry.unlockOnly) {
      return this.save.data.decor.unlockedIds.includes(entry.decorId);
    }
    if (entry.kind !== 'seed') return true;
    if (entry.cropId === 'sky_lotus' && this.isMarketDay) return true;
    if (!entry.needsSkyDiscovery) return true;
    return this.skySeedUnlocked;
  }

  get skySeedUnlocked(): boolean {
    if (this.save.data.visitedLandmarks.includes('sky_island')) return true;
    return getExplorationSummary(this.save).percent >= 50;
  }

  shopPrice(entry: ShopEntry): number {
    let price = entry.price;
    if (entry.kind === 'seed') {
      if (this.hasFriendDiscount) price *= 0.8;
      if (this.isMarketDay) price *= MARKET.shopDiscount;
    } else if (entry.kind === 'decor' && this.isMarketDay) {
      price *= MARKET.shopDiscount;
    }
    return Math.max(1, Math.ceil(price));
  }

  shopLimitRemaining(entry: ShopEntry): number {
    if (entry.kind !== 'upgrade' || entry.limit === undefined) return Infinity;
    if (entry.id === 'sprinkler') {
      const limit = this.upgradeLimit(entry.id, 2);
      return Math.max(0, limit - this.farm.upgrades.sprinklerCount);
    }
    if (entry.id === 'scarecrow') return this.farm.upgrades.scarecrow ? 0 : 1;
    if (entry.id === 'artisan_table') return this.farm.upgrades.artisanTable ? 0 : 1;
    if (entry.id === 'expand24') return this.farm.upgrades.expanded24 ? 0 : 1;
    return Infinity;
  }

  private upgradeLimit(id: string, fallback: number): number {
    const entry = FARM_SHOP_ENTRIES.find((item) => item.kind === 'upgrade' && item.id === id);
    return entry?.kind === 'upgrade' && entry.limit !== undefined ? entry.limit : fallback;
  }

  canBuy(entry: ShopEntry): PurchaseResult {
    if (entry.kind === 'decor' && entry.unlockOnly) {
      return { ok: false, message: '这是寻宝纪念摆件，只能在漂流瓶线索中解锁' };
    }
    if (!this.isShopItemVisible(entry)) {
      if (entry.kind === 'decor' && entry.needsMoonJelly) {
        return { ok: false, message: '先在金昏或星夜钓起浅海月光水母' };
      }
      return { ok: false, message: '这种种子还没有在风屿上出现' };
    }
    if (this.shopLimitRemaining(entry) <= 0) return { ok: false, message: '已经拥有这件农庄设施了' };
    if (entry.kind === 'upgrade' && entry.id in PAINT_SKIN_IDS) {
      const paintId = PAINT_SKIN_IDS[entry.id as keyof typeof PAINT_SKIN_IDS];
      if (this.save.data.unlockedPaints.includes(paintId)) {
        return { ok: false, message: '这套田园涂装已经在车库里了' };
      }
    }
    const price = this.shopPrice(entry);
    if (this.farm.coins < price) return { ok: false, message: `还差 ${price - this.farm.coins} 晴风币` };
    return { ok: true, message: '' };
  }

  buy(entryId: string): PurchaseResult {
    const entry = FARM_SHOP_ENTRIES.find((item) => item.id === entryId);
    if (!entry) return { ok: false, message: '商店里暂时没有这件商品' };
    const check = this.canBuy(entry);
    if (!check.ok) return check;
    const price = this.shopPrice(entry);
    if (!this.spendCoins(price)) return { ok: false, message: '晴风币不够了' };

    if (entry.kind === 'seed') {
      this.addSeed(entry.cropId, 1);
      this.events.emit('farm:shop-purchased', { itemId: entry.id, name: entry.name });
      return { ok: true, message: `买下 1 袋${entry.name}` };
    }

    if (entry.kind === 'decor') {
      const decor = DECOR_ITEMS[entry.decorId];
      this.save.data.decor.ownedCounts[decor.id] =
        (this.save.data.decor.ownedCounts[decor.id] ?? 0) + 1;
      this.save.touch();
      this.events.emit('decor:purchased', { decorId: decor.id, name: decor.name });
      this.events.emit('farm:shop-purchased', { itemId: entry.id, name: entry.name });
      this.events.emit('farm:chime', { kind: 'shop' });
      return { ok: true, message: `入手「${decor.name}」 · 去农庄装扮里摆起来吧` };
    }

    switch (entry.id) {
      case 'sprinkler':
        this.farm.upgrades.sprinklerCount = Math.min(
          this.upgradeLimit('sprinkler', 2),
          this.farm.upgrades.sprinklerCount + 1,
        );
        break;
      case 'scarecrow':
        this.farm.upgrades.scarecrow = true;
        break;
      case 'artisan_table':
        this.farm.upgrades.artisanTable = true;
        break;
      case 'expand24': {
        this.farm.upgrades.expanded24 = true;
        for (const plot of this.farm.plots) plot.unlocked = true;
        break;
      }
      case 'paint_sunflower':
      case 'paint_sakura': {
        const paintId = PAINT_SKIN_IDS[entry.id];
        this.paint.unlock(paintId);
        this.paint.select(paintId);
        break;
      }
      default:
        break;
    }
    this.save.touch();
    this.events.emit('farm:shop-purchased', { itemId: entry.id, name: entry.name });
    this.events.emit('farm:chime', { kind: 'shop' });
    return { ok: true, message: `入手「${entry.name}」` };
  }

  // ---- shipping ----------------------------------------------------------

  shipItem(itemId: FarmItemId, quantity = 1): PurchaseResult {
    if (quantity <= 0) return { ok: false, message: '数量不对' };
    if (!this.removeItem(itemId, quantity)) return { ok: false, message: '背包里没有这么多' };
    this.farm.shippingBin[itemId] = (this.farm.shippingBin[itemId] ?? 0) + quantity;
    this.save.touch();
    this.events.emit('farm:ship', { itemId, quantity });
    return { ok: true, message: `把 ${quantity} 份「${itemName(itemId)}」放进出货箱` };
  }

  shipAll(): number {
    let moved = 0;
    for (const id of Object.keys(this.farm.crops)) {
      const quantity = this.farm.crops[id] ?? 0;
      if (quantity > 0 && (id in CROPS)) {
        this.farm.shippingBin[id] = (this.farm.shippingBin[id] ?? 0) + quantity;
        delete this.farm.crops[id];
        moved += quantity;
      }
    }
    for (const id of Object.keys(this.farm.artisan)) {
      const quantity = this.farm.artisan[id] ?? 0;
      if (quantity > 0) {
        this.farm.shippingBin[id] = (this.farm.shippingBin[id] ?? 0) + quantity;
        delete this.farm.artisan[id];
        moved += quantity;
      }
    }
    for (const id of Object.keys(this.save.data.fishing.fishInventory)) {
      const quantity = this.save.data.fishing.fishInventory[id] ?? 0;
      if (quantity > 0 && isFishId(id)) {
        this.farm.shippingBin[id] = (this.farm.shippingBin[id] ?? 0) + quantity;
        delete this.save.data.fishing.fishInventory[id];
        moved += quantity;
      }
    }
    if (moved > 0) {
      this.save.touch();
      this.events.emit('farm:ship', { itemId: 'turnip', quantity: moved });
    }
    return moved;
  }

  settleShippingBin(): { lines: DailySummaryLine[]; total: number } {
    const lines: DailySummaryLine[] = [];
    let total = 0;
    for (const [id, quantity] of Object.entries(this.farm.shippingBin)) {
      if (!isFarmItemId(id)) continue;
      const itemId = id as FarmItemId;
      const coins = itemSellPrice(itemId) * quantity;
      if (coins <= 0) continue;
      lines.push({ itemId, quantity, coins });
      total += coins;
    }
    this.farm.shippingBin = {};
    if (total > 0) this.earnCoins(total);
    return { lines, total };
  }

  // ---- artisan workshop --------------------------------------------------

  canQueueArtisan(inputId: FarmItemId): PurchaseResult {
    if (!this.farm.upgrades.artisanTable) return { ok: false, message: '先在农庄添置花果酱手工坊' };
    if (!(inputId in CROPS)) return { ok: false, message: '手工坊只接受新鲜作物' };
    const crop = CROPS[inputId as CropId];
    if (!crop.artisanOutput) return { ok: false, message: `${crop.name}还不适合加工` };
    if (this.farm.artisanQueue.length >= 4) return { ok: false, message: '手工坊的木架已经排满了' };
    if (this.countItem(inputId) <= 0) return { ok: false, message: `背包里没有${crop.name}` };
    return { ok: true, message: '' };
  }

  queueArtisan(inputId: FarmItemId): PurchaseResult {
    const check = this.canQueueArtisan(inputId);
    if (!check.ok) return check;
    const crop = CROPS[inputId as CropId];
    if (!crop.artisanOutput) return { ok: false, message: '这份作物不能加工' };
    if (!this.removeItem(inputId, 1)) return { ok: false, message: '背包里没有这份作物' };
    this.farm.artisanQueue.push({ inputId, outputId: crop.artisanOutput });
    this.save.touch();
    this.events.emit('farm:chime', { kind: 'shop' });
    return { ok: true, message: `把${crop.name}放上手工坊，明早就能闻到香气` };
  }

  settleArtisanQueue(day: number = this.farm.day): ArtisanSummaryLine[] {
    const lines: ArtisanSummaryLine[] = [];
    const byOutput = new Map<ArtisanId, ArtisanSummaryLine>();
    const safeDay = Number.isFinite(day) ? Math.max(1, Math.floor(day)) : this.farm.day;
    for (let index = 0; index < this.farm.artisanQueue.length; index++) {
      const item = this.farm.artisanQueue[index];
      const outputId = item.outputId as ArtisanId;
      if (!(outputId in ARTISAN)) continue;
      let quantity = 1;
      let bonus = 0;
      if (this.artisanBonusProvider) {
        const config = this.artisanBonusProvider();
        const chance = Number.isFinite(config.chance)
          ? Math.min(1, Math.max(0, config.chance))
          : 0;
        if (chance > 0) {
          const rng = createRng(safeDay * 8191 + index * 131 + 17);
          if (rng() < chance) {
            bonus = Math.max(
              1,
              Math.floor(Number.isFinite(config.extra) ? config.extra : 0),
            );
            quantity += bonus;
          }
        }
      }
      this.farm.artisan[outputId] = (this.farm.artisan[outputId] ?? 0) + quantity;
      const existing = byOutput.get(outputId);
      if (existing) {
        existing.quantity += quantity;
        if (bonus > 0) existing.bonus = (existing.bonus ?? 0) + bonus;
      }
      else {
        const line: ArtisanSummaryLine = {
          inputId: item.inputId as FarmItemId,
          outputId,
          quantity,
        };
        if (bonus > 0) line.bonus = bonus;
        byOutput.set(outputId, line);
        lines.push(line);
      }
    }
    this.farm.artisanQueue = [];
    if (lines.length > 0) this.save.touch();
    return lines;
  }

  // ---- daily orders + hearts --------------------------------------------

  rollDailyOrders(day: number): DailyOrder[] {
    const rng = createRng(day * 7919 + 1301);
    // v1.3: every island resident (including Windisle Town) can post orders.
    const npcIds = Object.keys(NPC_FARM_PROFILES) as NPCId[];
    const shuffled = [...npcIds];
    // Unbiased Fisher-Yates instead of sort(() => rng() - 0.5).
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const temp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = temp;
    }
    const picked = shuffled.slice(0, 2);
    const marketMultiplier = day % MARKET.interval === 0 ? MARKET.orderMultiplier : 1;
    const orders: DailyOrder[] = picked.map((npcId) => {
      const profile = NPC_FARM_PROFILES[npcId];
      const itemId = profile.favourites[Math.floor(rng() * profile.favourites.length)];
      const quantity = 1 + Math.floor(rng() * 2);
      const rewardCoins = Math.round(itemSellPrice(itemId) * quantity * 1.5 * marketMultiplier);
      return {
        id: `d${day}_${npcId}_${itemId}`,
        npcId,
        itemId,
        quantity,
        rewardCoins,
        accepted: false,
        completed: false,
      };
    });
    this.farm.dailyOrders = orders;
    this.save.touch();
    return orders;
  }

  acceptOrder(orderId: string): PurchaseResult {
    if (this.activeOrder) return { ok: false, message: '车顶农产篮已经装着另一笔订单了' };
    const order = this.farm.dailyOrders.find((item) => item.id === orderId);
    if (!order) return { ok: false, message: '这份订单已经不在今天的邮筒里' };
    if (order.accepted || order.completed) return { ok: false, message: '这份订单已经接取过了' };
    order.accepted = true;
    this.save.touch();
    this.events.emit('farm:order-accepted', { orderId: order.id, npcId: order.npcId });
    return { ok: true, message: `接取订单 · 给 ${NPC_FARM_PROFILES[order.npcId].name} 送 ${order.quantity} 份「${itemName(order.itemId)}」` };
  }

  acceptFirstOrder(): PurchaseResult {
    const order = this.farm.dailyOrders.find((item) => !item.accepted && !item.completed);
    if (!order) return { ok: false, message: '今天的农产订单都已经接取或完成了' };
    return this.acceptOrder(order.id);
  }

  deliverOrderForNpc(npcId: NPCId): DeliveryResult {
    const order = this.activeOrder;
    if (!order || order.npcId !== npcId) {
      return { ok: false, message: '车顶没有这位居民需要的农产篮' };
    }
    if (this.countItem(order.itemId) < order.quantity) {
      return {
        ok: false,
        message: `还差 ${order.quantity - this.countItem(order.itemId)} 份「${itemName(order.itemId)}」`,
      };
    }
    this.removeItem(order.itemId, order.quantity);
    order.completed = true;
    const coins = order.rewardCoins;
    this.earnCoins(coins);
    const hearts = this.addHeart(npcId);
    this.save.touch();
    this.events.emit('farm:order-completed', {
      orderId: order.id,
      npcId,
      itemId: order.itemId,
      coins,
      hearts,
    });
    this.events.emit('farm:chime', { kind: 'shop' });
    return {
      ok: true,
      message: `交付订单 · 获得 ${coins} 晴风币 · ${NPC_FARM_PROFILES[npcId].name} 亲密度 ${hearts} 星`,
      order,
    };
  }

  addHeart(npcId: NPCId): number {
    const current = this.heartsFor(npcId);
    if (current < 5) this.farm.npcHearts[npcId] = current + 1;
    const hearts = this.farm.npcHearts[npcId] ?? 0;
    this.events.emit('farm:hearts', { npcId, hearts });
    this.grantHeartGift(npcId);
    this.save.touch();
    return hearts;
  }

  grantHeartGift(npcId: NPCId): void {
    if (this.heartsFor(npcId) < 3) return;
    if (this.farm.npcGiftsClaimed.includes(npcId)) return;
    this.farm.npcGiftsClaimed.push(npcId);
    const seedGift: Partial<Record<NPCId, [CropId, number]>> = {
      okusu: ['sky_lotus', 2],
      mugi: ['dewberry', 2],
      guyu: ['frost_mint', 2],
      qinghe: ['sunflower', 2],
      doudou: ['glow_melon', 1],
    };
    const gift = seedGift[npcId];
    if (gift) this.addSeed(gift[0], gift[1]);
    this.save.touch();
    const profile = NPC_FARM_PROFILES[npcId];
    this.events.emit('farm:gift', { npcId, message: profile.giftLine });
    this.events.emit('farm:chime', { kind: 'shop' });
  }

  /** Repair-date safety for older saves that already have hearts but no gifts. */
  reconcileGifts(): void {
    for (const npcId of Object.keys(this.farm.npcHearts) as NPCId[]) {
      this.grantHeartGift(npcId);
    }
  }

  orderForNpc(npcId: NPCId): DailyOrder | null {
    return this.farm.dailyOrders.find((order) => order.npcId === npcId && !order.completed) ?? null;
  }

  isPaintOwned(paintId: string): boolean {
    return this.save.data.unlockedPaints.includes(paintId);
  }

  getItemSellPrice(itemId: FarmItemId): number {
    return itemSellPrice(itemId);
  }

  getItemName(itemId: FarmItemId): string {
    return itemName(itemId);
  }
}
