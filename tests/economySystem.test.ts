import { beforeEach, describe, expect, it } from 'vitest';
import { createRig, installMemoryStorage } from './testUtils';
import { FARM_SHOP_ENTRIES, itemSellPrice } from '../src/config/v07FarmConfig';

describe('EconomySystem v0.8', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('refuses purchases without enough coins and keeps the wallet untouched', () => {
    const { economy } = createRig();
    economy.farm.coins = 10;
    const result = economy.buy('seed_turnip');
    expect(result.ok).toBe(false);
    expect(economy.coins).toBe(10);
  });

  it('applies Aoi 3-heart seed discount and the market-day 85% discount', () => {
    const friend = createRig();
    friend.economy.farm.npcHearts.aoi = 3;
    const turnip = FARM_SHOP_ENTRIES.find((entry) => entry.id === 'seed_turnip')!;
    expect(friend.economy.shopPrice(turnip)).toBe(12);

    const market = createRig();
    market.economy.farm.day = 10;
    expect(market.economy.isMarketDay).toBe(true);
    expect(market.economy.shopPrice(turnip)).toBe(13);
  });

  it('blocks sprinkler purchases at the v07FarmConfig limit', () => {
    const { economy } = createRig();
    economy.farm.coins = 5000;
    expect(economy.buy('sprinkler').ok).toBe(true);
    expect(economy.buy('sprinkler').ok).toBe(true);
    expect(economy.farm.upgrades.sprinklerCount).toBe(2);
    const third = economy.buy('sprinkler');
    expect(third.ok).toBe(false);
    expect(economy.farm.upgrades.sprinklerCount).toBe(2);
  });

  it('settles the shipping bin and artisan workshop on the next morning', () => {
    const { farm, economy } = createRig();
    economy.addItem('turnip', 2);
    economy.shipItem('turnip', 2);
    const before = economy.coins;
    const summary = farm.processNewDay('CLEAR', 'natural');
    expect(summary.shippingTotal).toBe(2 * itemSellPrice('turnip'));
    expect(economy.coins).toBe(before + 2 * itemSellPrice('turnip'));

    economy.farm.upgrades.artisanTable = true;
    economy.addItem('dewberry', 1);
    expect(economy.queueArtisan('dewberry').ok).toBe(true);
    farm.processNewDay('CLEAR', 'natural');
    expect(economy.farm.artisan.berry_jam).toBe(1);
  });

  it('delivers NPC orders for 1.5x reward, hearts and the 3-star keepsake', () => {
    const { economy } = createRig();
    economy.farm.dailyOrders = [
      {
        id: 'test_order',
        npcId: 'okusu',
        itemId: 'turnip',
        quantity: 1,
        rewardCoins: Math.round(itemSellPrice('turnip') * 1.5),
        accepted: true,
        completed: false,
      },
    ];
    economy.farm.npcHearts.okusu = 2;
    economy.addItem('turnip', 1);
    const before = economy.coins;
    const result = economy.deliverOrderForNpc('okusu');
    expect(result.ok).toBe(true);
    expect(economy.coins).toBe(before + result.order!.rewardCoins);
    expect(economy.heartsFor('okusu')).toBe(3);
    expect(economy.farm.npcGiftsClaimed).toContain('okusu');
    expect(economy.farm.seeds.sky_lotus).toBe(2);

    const { economy: fishEconomy } = createRig();
    fishEconomy.farm.dailyOrders = [
      {
        id: 'fish_order',
        npcId: 'nami',
        itemId: 'sweetfish',
        quantity: 2,
        rewardCoins: Math.round(itemSellPrice('sweetfish') * 2 * 1.5),
        accepted: true,
        completed: false,
      },
    ];
    fishEconomy.addItem('sweetfish', 2);
    expect(fishEconomy.deliverOrderForNpc('nami').ok).toBe(true);
    expect(fishEconomy.countItem('sweetfish')).toBe(0);
  });

  it('doubles market-day order rewards', () => {
    const { economy } = createRig();
    economy.farm.day = 10;
    const orders = economy.rollDailyOrders(10);
    for (const order of orders) {
      expect(order.rewardCoins).toBe(
        Math.round(itemSellPrice(order.itemId) * order.quantity * 1.5 * 2),
      );
    }
  });

  it('unlocks the jelly pond only after catching a moon jelly', () => {
    const locked = createRig();
    const lockedResult = locked.economy.buy('decor_jelly_pond');
    expect(lockedResult.ok).toBe(false);

    const unlocked = createRig();
    unlocked.economy.farm.coins = 1000;
    unlocked.save.data.fishing.caughtSpecies.push('moon_jelly');
    const result = unlocked.economy.buy('decor_jelly_pond');
    expect(result.ok).toBe(true);
    expect(unlocked.save.data.decor.ownedCounts.jelly_pond).toBe(1);
  });
});
