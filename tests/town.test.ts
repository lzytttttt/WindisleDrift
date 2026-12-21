import { beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TerrainSampler } from '../src/world/TerrainSampler';
import * as THREE from 'three';
import {
  DRIVE_FEEL,
  TOWN_BELL_INTERACTION,
  TOWN_LAYOUT,
  TOWN_RESIDENT_IDS,
  TOWN_RESIDENT_SPOTS,
  TOWN_SQUARE,
  isInsideTownPaved,
} from '../src/config/v13Config';
import { createNPCVisual } from '../src/npc/NPCModels';
import { NPC_DEFS } from '../src/config/v02Config';
import { NPC_RESIDENTS, portraitUrl } from '../src/config/v06Config';
import { NPC_FARM_PROFILES } from '../src/config/v07FarmConfig';
import { NPC_VISIT_LINES } from '../src/config/v09Config';
import { buildDialogue } from '../src/npc/NPCDialogueData';
import type { DialogueContext, NPCId } from '../src/npc/NPCTypes';
import { TOWN_SIGN_CELLS, TOWN_ATLAS_SIZE } from '../src/utils/ProceduralSignTexture';
import { SaveManager } from '../src/utils/SaveManager';
import { createRig, installMemoryStorage, SAVE_V10_KEY, SAVE_V12_KEY } from './testUtils';
import { itemSellPrice } from '../src/config/v07FarmConfig';

const terrain = TerrainSampler.createHeadless();

const footprintHeights = (x: number, z: number, halfW: number, halfD: number): number[] => [
  terrain.getHeight(x, z),
  terrain.getHeight(x - halfW, z - halfD),
  terrain.getHeight(x + halfW, z - halfD),
  terrain.getHeight(x - halfW, z + halfD),
  terrain.getHeight(x + halfW, z + halfD),
];

describe('v1.3 Windisle Town terrain & layout', () => {
  it('flattens the town shelf and every building footprint to a shared datum', () => {
    const center = terrain.getHeight(TOWN_SQUARE.centerX, TOWN_SQUARE.centerZ);
    const rings: number[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      for (const r of [0, 0.4, 0.75]) {
        rings.push(
          terrain.getHeight(
            TOWN_SQUARE.centerX + Math.cos(a) * TOWN_SQUARE.innerRx * r,
            TOWN_SQUARE.centerZ + Math.sin(a) * TOWN_SQUARE.innerRz * r,
          ),
        );
      }
    }
    expect(Math.max(...rings) - Math.min(...rings)).toBeLessThan(0.02);
    for (const [name, b] of [
      ['townHall', TOWN_LAYOUT.townHall],
      ['bakery', TOWN_LAYOUT.bakery],
      ['bookshop', TOWN_LAYOUT.bookshop],
      ['teahouse', TOWN_LAYOUT.teahouse],
    ] as const) {
      const hs = footprintHeights(b.x, b.z, b.width / 2 + 0.2, b.depth / 2 + 0.2);
      expect(Math.max(...hs) - Math.min(...hs), name).toBeLessThan(0.05);
      expect(Math.abs(hs[0] - center), name).toBeLessThan(0.05);
    }
  });

  it('blends the town rim without sudden cliffs and stays above sea level', () => {
    const outer =
      1 + TOWN_SQUARE.blendWidth / Math.min(TOWN_SQUARE.innerRx, TOWN_SQUARE.innerRz);
    let maxStep = 0;
    let worst = '';
    for (let x = -76; x <= -4; x += 1) {
      for (let z = 4; z <= 68; z += 1) {
        const dx = Math.abs(x - TOWN_SQUARE.centerX) / TOWN_SQUARE.innerRx;
        const dz = Math.abs(z - TOWN_SQUARE.centerZ) / TOWN_SQUARE.innerRz;
        const p = TOWN_SQUARE.power;
        const d = Math.pow(Math.pow(dx, p) + Math.pow(dz, p), 1 / p);
        if (d < 0.9 || d > outer + 0.15) continue;
        const h = terrain.getHeight(x, z);
        const sx = Math.abs(terrain.getHeight(x + 1, z) - h);
        const sz = Math.abs(terrain.getHeight(x, z + 1) - h);
        if (sx > maxStep) {
          maxStep = sx;
          worst = `x=${x},z=${z},dx`;
        }
        if (sz > maxStep) {
          maxStep = sz;
          worst = `x=${x},z=${z},dz`;
        }
      }
    }
    expect(maxStep, worst).toBeLessThan(0.82);
    expect(terrain.getHeight(TOWN_SQUARE.centerX, TOWN_SQUARE.centerZ)).toBeGreaterThan(2);
    expect(terrain.getRegion(TOWN_LAYOUT.arrival.x, TOWN_LAYOUT.arrival.z, 7)).toBe('WINDISLE_TOWN');
    expect(terrain.getRegion(3, 5, 4)).toBe('BUS_STOP_MEADOW');
  });

  it('keeps the gate corridor, arrival pad and resident spots clear of buildings', () => {
    const gate = TOWN_LAYOUT.gate;
    // 4.3+ metre vehicle-friendly opening between the two gate posts
    expect(gate.halfSpan * 2).toBeGreaterThan(5.2);
    const towerRight = TOWN_LAYOUT.clockTower.x + TOWN_LAYOUT.clockTower.width / 2;
    const bakeryLeft = TOWN_LAYOUT.bakery.x - TOWN_LAYOUT.bakery.width / 2;
    expect(bakeryLeft - towerRight).toBeGreaterThan(5.6);
    // arrival faces south toward the gate
    expect(TOWN_LAYOUT.arrival.heading).toBe(0);
    expect(TOWN_LAYOUT.arrival.z).toBeLessThan(gate.z);
    expect(Math.abs(TOWN_LAYOUT.arrival.x - gate.x)).toBeLessThan(0.5);
    const arrivalSlope = terrain.getSlopeDegrees(TOWN_LAYOUT.arrival.x, TOWN_LAYOUT.arrival.z);
    // arrival sits on the level shelf so the Gull never rolls off on its own
    expect(arrivalSlope).toBeLessThan(6);
    expect(terrain.getHeight(TOWN_LAYOUT.arrival.x, TOWN_LAYOUT.arrival.z)).toBeGreaterThan(1);
    // arrival is safely between the gate posts with the vehicle pointing inside
    expect(Math.abs(TOWN_LAYOUT.arrival.x - gate.x)).toBeLessThan(0.5);
    expect(Math.hypot(TOWN_LAYOUT.arrival.x - (gate.x - gate.halfSpan), TOWN_LAYOUT.arrival.z - gate.z)).toBeGreaterThan(2.5);
    // resident standing spots are on the flat shelf and outside every building footprint
    const buildings = [
      TOWN_LAYOUT.townHall,
      TOWN_LAYOUT.bakery,
      TOWN_LAYOUT.bookshop,
      TOWN_LAYOUT.teahouse,
    ];
    for (const id of TOWN_RESIDENT_IDS) {
      const spot = TOWN_RESIDENT_SPOTS[id];
      const n = terrain.getNormal(spot.x, spot.z);
      expect(n.y, id).toBeGreaterThan(0.99);
      for (const b of buildings) {
        const dx = Math.max(Math.abs(spot.x - b.x) - b.width / 2, 0);
        const dz = Math.max(Math.abs(spot.z - b.z) - b.depth / 2, 0);
        expect(Math.hypot(dx, dz), id).toBeGreaterThan(0.5);
      }
      const fromFountain = Math.hypot(
        spot.x - TOWN_LAYOUT.fountain.x,
        spot.z - TOWN_LAYOUT.fountain.z,
      );
      expect(fromFountain, id).toBeGreaterThan(3);
    }
  });

  it('keeps the town sign atlas cells inside one 1024 texture', () => {
    for (const cell of Object.values(TOWN_SIGN_CELLS)) {
      expect(cell.x).toBeGreaterThanOrEqual(0);
      expect(cell.y).toBeGreaterThanOrEqual(0);
      expect(cell.x + cell.w).toBeLessThanOrEqual(TOWN_ATLAS_SIZE);
      expect(cell.y + cell.h).toBeLessThanOrEqual(TOWN_ATLAS_SIZE);
      expect(cell.w).toBeGreaterThan(0);
      expect(cell.h).toBeGreaterThan(0);
    }
  });

  it('suppresses meadow scatter on cobblestone, walkway and building footprints', () => {
    expect(isInsideTownPaved(TOWN_LAYOUT.plaza.x, TOWN_LAYOUT.plaza.z)).toBe(true);
    expect(isInsideTownPaved(TOWN_LAYOUT.fountain.x, TOWN_LAYOUT.fountain.z)).toBe(true);
    expect(isInsideTownPaved(TOWN_LAYOUT.townHall.x, TOWN_LAYOUT.townHall.z)).toBe(true);
    expect(isInsideTownPaved(TOWN_LAYOUT.bakery.x + 1.5, TOWN_LAYOUT.bakery.z - 1.0)).toBe(true);
    expect(isInsideTownPaved(TOWN_LAYOUT.gate.x, TOWN_LAYOUT.gate.z + 1.0)).toBe(true);
    expect(isInsideTownPaved(0, 24)).toBe(false);
    expect(isInsideTownPaved(-52, 34)).toBe(false);
  });

  it('keeps the clock-tower bell interaction point separate from Guyu’s talk spot', () => {
    const clock = TOWN_LAYOUT.clockTower;
    const bellX = clock.x;
    const bellZ = clock.z + TOWN_BELL_INTERACTION.frontOffsetZ;
    const guyu = TOWN_RESIDENT_SPOTS.guyu;
    const distToGuyu = Math.hypot(bellX - guyu.x, bellZ - guyu.z);
    expect(distToGuyu).toBeGreaterThan(TOWN_BELL_INTERACTION.radius + 1);
    // standing right at the tower step is inside the bell radius
    expect(Math.hypot(bellX - clock.x, clock.z + clock.depth / 2 + 0.6 - bellZ)).toBeLessThan(
      TOWN_BELL_INTERACTION.radius,
    );
  });

  it('builds a hover-free procedural model for every town resident', () => {
    for (const id of TOWN_RESIDENT_IDS) {
      const visual = createNPCVisual(id);
      expect(visual.root, id).toBeTruthy();
      expect(visual.bodyPivot.children.length, id).toBeGreaterThan(0);
      expect(visual.headPivot.children.length, id).toBeGreaterThan(0);
      expect(visual.armPivot.children.length, id).toBeGreaterThan(0);
      visual.root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(visual.root);
      expect(Number.isFinite(box.min.y), id).toBe(true);
      expect(box.max.y - box.min.y, id).toBeGreaterThan(1.4);
      expect(box.max.y - box.min.y, id).toBeLessThan(3.2);
      // feet should rest near ground level (no floating model)
      expect(box.min.y, id).toBeLessThan(0.1);
      expect(visual.headPivot.position.y, id).toBeGreaterThan(1.2);
    }
  });
});

describe('v1.3 four new town residents', () => {
  const context: DialogueContext = {
    activeDeliveryId: null,
    completedDeliveries: [],
    bellRungForQuest2: false,
    shardCount: 2,
    postcardCount: 1,
  };

  it('registers nine unique residents across defs, cards, farm profiles and visit lines', () => {
    expect(NPC_RESIDENTS).toHaveLength(9);
    expect(new Set(NPC_RESIDENTS.map((r) => r.id)).size).toBe(9);
    expect(NPC_DEFS).toHaveLength(9);
    for (const id of TOWN_RESIDENT_IDS) {
      expect(NPC_RESIDENTS.some((r) => r.id === id), id).toBe(true);
      expect(NPC_DEFS.some((d) => d.id === id), id).toBe(true);
      expect(NPC_FARM_PROFILES[id]?.favourites.length ?? 0).toBeGreaterThan(0);
      expect(NPC_VISIT_LINES[id]?.length ?? 0).toBeGreaterThan(4);
    }
    // NPCs use grounded, gentle town spots
    for (const id of TOWN_RESIDENT_IDS) {
      const def = NPC_DEFS.find((d) => d.id === id)!;
      expect(def.interactRadius).toBeGreaterThanOrEqual(5.5);
      expect(terrain.getSlopeDegrees(def.x, def.z)).toBeLessThan(20);
      expect(def.x).toBe(TOWN_RESIDENT_SPOTS[id].x);
    }
  });

  it('ships a local portrait file for every resident and 3-page town dialogues', () => {
    for (const resident of NPC_RESIDENTS) {
      const id = resident.id;
      const url = portraitUrl(id);
      const ext = TOWN_RESIDENT_IDS.includes(id as (typeof TOWN_RESIDENT_IDS)[number])
        ? 'svg'
        : 'webp';
      expect(url.endsWith(`/assets/portraits/${id}.${ext}`), id).toBe(true);
      const file = resolve('public/assets/portraits', `${id}.${ext}`);
      expect(existsSync(file), file).toBe(true);
      const source = readFileSync(file, 'utf8');
      expect(source.length, id).toBeGreaterThan(200);
    }
    for (const id of TOWN_RESIDENT_IDS) {
      const pages = buildDialogue(id as NPCId, context);
      expect(pages.length, id).toBeGreaterThanOrEqual(3);
      for (const page of pages) {
        expect(page.speaker.length).toBeGreaterThan(0);
        expect(page.text.length).toBeGreaterThan(8);
      }
    }
  });

  it('lets new residents post daily orders and grants their 3-heart seed keepsakes', () => {
    const rig = createRig();
    expect(Object.keys(rig.save.data.farm.npcHearts).sort()).toEqual(
      NPC_RESIDENTS.map((r) => r.id).sort(),
    );
    const seen = new Set<string>();
    for (let day = 1; day <= 40; day++) {
      for (const order of rig.economy.rollDailyOrders(day)) {
        seen.add(order.npcId);
        expect(NPC_FARM_PROFILES[order.npcId]).toBeTruthy();
      }
    }
    for (const id of TOWN_RESIDENT_IDS) expect(seen.has(id), id).toBe(true);

    // Mugi: 3 hearts -> 2 dewberry seeds, exactly once
    const baker = createRig();
    baker.economy.farm.dailyOrders = [
      {
        id: 'town_baker_order',
        npcId: 'mugi',
        itemId: 'dewberry',
        quantity: 1,
        rewardCoins: Math.round(itemSellPrice('dewberry') * 1.5),
        accepted: true,
        completed: false,
      },
    ];
    baker.economy.farm.npcHearts.mugi = 2;
    baker.economy.addItem('dewberry', 1);
    const before = baker.economy.coins;
    const result = baker.economy.deliverOrderForNpc('mugi');
    expect(result.ok).toBe(true);
    expect(baker.economy.coins).toBe(before + result.order!.rewardCoins);
    expect(baker.economy.heartsFor('mugi')).toBe(3);
    expect(baker.economy.farm.seeds.dewberry).toBe(2);
    expect(baker.economy.farm.npcGiftsClaimed).toContain('mugi');
    baker.economy.addHeart('mugi');
    expect(baker.economy.farm.seeds.dewberry).toBe(2);

    // Doudou: 3 hearts -> 1 glow melon seed
    const kid = createRig();
    kid.economy.farm.npcHearts.doudou = 3;
    kid.economy.grantHeartGift('doudou');
    expect(kid.economy.farm.seeds.glow_melon).toBe(1);
  });
});

describe('v1.3 save compatibility with town residents', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('extends a v10 save losslessly and initialises new residents at zero hearts', () => {
    const storage = installMemoryStorage();
    storage.setItem(
      SAVE_V10_KEY,
      JSON.stringify({
        version: 10,
        activatedBeacons: ['0', '2'],
        collectedShards: [1, 3, 5],
        completedDeliveries: ['flower_mail'],
        metNpcs: ['okusu', 'aoi', 'ghost_resident'],
        farm: {
          day: 8,
          coins: 1234,
          tomorrowWeather: 'MISTY',
          seeds: { dewberry: 3 },
          crops: { turnip: 2 },
          npcHearts: { okusu: 4, aoi: 3, ghost: 5 },
          discoveredCrops: ['turnip'],
          npcGiftsClaimed: ['okusu'],
        },
        fishing: {
          caughtSpecies: ['sweetfish'],
          totalCaught: 5,
          readBottles: [0],
          fishInventory: { sweetfish: 2 },
        },
        quality: 'medium',
        paperGrain: 0.12,
      }),
    );
    const save = new SaveManager();
    expect(save.data.farm.day).toBe(8);
    expect(save.data.farm.coins).toBe(1234);
    expect(save.data.farm.npcHearts.okusu).toBe(4);
    expect(save.data.farm.npcHearts.aoi).toBe(3);
    expect(save.data.activatedBeacons).toEqual(['0', '2']);
    expect(save.data.completedDeliveries).toEqual(['flower_mail']);
    // unknown NPC ids are filtered, known town residents are accepted
    expect(save.data.metNpcs).toEqual(['okusu', 'aoi']);
    for (const id of TOWN_RESIDENT_IDS) {
      expect(save.data.farm.npcHearts[id], id).toBe(0);
      expect(save.markNpcMet(id), id).toBe(true);
      expect(save.markNpcMet(id), id).toBe(false);
    }
    expect(save.data.metNpcs).toContain('mugi');
    expect(save.hasMetNpc('doudou')).toBe(true);
    expect((save.data.farm.npcHearts as Record<string, number>).ghost).toBeUndefined();
  });

  it('upgrades fresh saves to v12 while keeping all nine town residents and v1.3 drive feel', () => {
    const storage = installMemoryStorage();
    const save = new SaveManager();
    expect(save.data.version).toBe(12);
    for (const id of TOWN_RESIDENT_IDS) expect(save.data.farm.npcHearts[id]).toBe(0);
    expect(DRIVE_FEEL.shadowTexelSnap).toBeGreaterThan(0);
    save.touch();
    save.flush();
    expect(storage.getItem(SAVE_V12_KEY)).toBeTruthy();
  });
});
