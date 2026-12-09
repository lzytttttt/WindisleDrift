import { beforeEach, describe, expect, it } from 'vitest';
import { createRig, installMemoryStorage } from './testUtils';
import { CookingSystem } from '../src/gameplay/CookingSystem';
import { BuffSystem } from '../src/gameplay/BuffSystem';
import { HomesteadSynergySystem } from '../src/gameplay/HomesteadSynergySystem';
import { MarketSpecialOrderSystem } from '../src/gameplay/MarketSpecialOrderSystem';
import { COOKING_RECIPES, recipeById } from '../src/config/v09Config';

function makeKitchen() {
  const rig = createRig();
  const cooking = new CookingSystem(rig.save, rig.events, rig.economy);
  const buff = new BuffSystem(rig.save, rig.events, cooking);
  const homestead = new HomesteadSynergySystem(rig.save, rig.events, rig.decor, () => 'CLEAR');
  const market = new MarketSpecialOrderSystem(rig.save, rig.events, rig.economy, cooking, homestead);
  return { ...rig, cooking, buff, homestead, market };
}

describe('v0.9 cooking + buff + market specials', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('rejects a recipe when any ingredient is missing', () => {
    const { cooking, economy } = makeKitchen();
    economy.addItem('sweetfish', 1);
    expect(cooking.canCraft('smoked_creek_fish', 'campfire')).toBe(false);
    expect(cooking.craft('smoked_creek_fish', 'campfire').ok).toBe(false);
    economy.addItem('turnip', 1);
    expect(cooking.canCraft('smoked_creek_fish', 'campfire')).toBe(true);
  });

  it('consumes real fish + crop inventory and records the first-cooked recipe', () => {
    const { cooking, economy, events } = makeKitchen();
    economy.addItem('sweetfish', 2);
    economy.addItem('turnip', 1);
    let firstTime: boolean | null = null;
    events.on('cooking:crafted', ({ firstTime: first }) => {
      firstTime = first;
    });
    const result = cooking.craft('smoked_creek_fish', 'campfire');
    expect(result.ok).toBe(true);
    expect(result.firstTime).toBe(true);
    expect(firstTime).toBe(true);
    expect(economy.countItem('sweetfish')).toBe(1);
    expect(economy.countItem('turnip')).toBe(0);
    expect(cooking.getDishCount('smoked_creek_fish')).toBe(1);
    expect(cooking.unlockedRecipes).toContain('smoked_creek_fish');
    const second = cooking.craft('smoked_creek_fish', 'campfire');
    expect(second.ok).toBe(false);
    economy.addItem('turnip', 1);
    expect(cooking.craft('smoked_creek_fish', 'campfire').firstTime).toBe(false);
  });

  it('respects station restrictions for workshop-only recipes', () => {
    const { cooking, economy } = makeKitchen();
    economy.addItem('star_tuna', 1);
    economy.addItem('frost_mint', 1);
    expect(cooking.craft('herb_grilled_carp', 'campfire').ok).toBe(false);
    expect(cooking.craft('herb_grilled_carp', 'workshop').ok).toBe(true);
    expect(cooking.getDishCount('herb_grilled_carp')).toBe(1);
  });

  it('supports alternative ingredients such as any basic crop', () => {
    const { cooking, economy } = makeKitchen();
    economy.addItem('sweetfish', 1);
    economy.addItem('dewberry', 1);
    expect(cooking.canCraft('smoked_creek_fish', 'campfire')).toBe(true);
    expect(cooking.craft('smoked_creek_fish', 'campfire').ok).toBe(true);
    expect(economy.countItem('dewberry')).toBe(0);
  });

  it('applies one meal buff, consumes the dish and exposes its modifier', () => {
    const { cooking, buff, economy } = makeKitchen();
    economy.addItem('sweetfish', 1);
    economy.addItem('turnip', 1);
    cooking.craft('smoked_creek_fish', 'campfire');
    const applied = buff.applyDishBuff('smoked_creek_fish', 3, 'campfire');
    expect(applied?.label).toContain('稳竿手感');
    expect(buff.getModifier('fishingSafeZoneBonus')).toBe(0.15);
    expect(cooking.getDishCount('smoked_creek_fish')).toBe(0);
  });

  it('lets a second dish overwrite the first and clears on the next dawn', () => {
    const { cooking, buff, economy, events } = makeKitchen();
    let changes = 0;
    events.on('buff:changed', () => changes++);
    economy.addItem('sweetfish', 2);
    economy.addItem('moon_jelly', 1);
    economy.addItem('glow_melon', 1);
    economy.addItem('turnip', 1);
    cooking.craft('smoked_creek_fish', 'campfire');
    cooking.craft('starlight_fish_soup', 'campfire');
    buff.applyDishBuff('smoked_creek_fish', 1);
    buff.applyDishBuff('starlight_fish_soup', 1);
    expect(buff.activeBuff?.recipeId).toBe('starlight_fish_soup');
    expect(buff.getModifier('rareFishWeightBonus')).toBe(0.25);
    expect(buff.getModifier('fishingSafeZoneBonus')).toBe(0);
    buff.onNewDay(2);
    expect(buff.activeBuff).toBeNull();
    expect(buff.getModifier('rareFishWeightBonus')).toBe(0);
    expect(changes).toBeGreaterThanOrEqual(3);
  });

  it('rolls two deterministic market specials only on market day', () => {
    const { market, save } = makeKitchen();
    save.data.farm.day = 4;
    market.ensureForDay(4);
    expect(market.getOrders(4)).toHaveLength(0);
    save.data.farm.day = 10;
    market.ensureForDay(10);
    const orders = market.getOrders(10);
    expect(orders).toHaveLength(2);
    expect(orders[0].recipeId).not.toBe(orders[1].recipeId);
    expect(market.getOrders(10).map((order) => order.id)).toEqual(orders.map((order) => order.id));
  });

  it('fulfills a special once for base × market × flower-arch tip', () => {
    const { market, cooking, save, economy, decor, homestead, events } = makeKitchen();
    save.data.farm.day = 10;
    save.data.decor.ownedCounts.flower_arch = 1;
    expect(decor.place(0, 'flower_arch').ok).toBe(true);
    homestead.refresh();
    market.ensureForDay(10);
    const order = market.getOrders(10)[0];
    const recipe = recipeById(order.recipeId)!;
    save.data.cooking.dishes[order.recipeId] = 1;
    void cooking;
    const before = economy.coins;
    let fulfilled = 0;
    events.on('market:special_order_fulfilled', ({ rewardGold }) => {
      fulfilled = rewardGold;
    });
    const expected = Math.round(recipe.basePrice * recipe.marketMultiplier * 1.1);
    const result = market.fulfill(order.id);
    expect(result.ok).toBe(true);
    expect(result.rewardGold).toBe(expected);
    expect(fulfilled).toBe(expected);
    expect(economy.coins).toBe(before + expected);
    expect(market.fulfill(order.id).ok).toBe(false);
  });
});
