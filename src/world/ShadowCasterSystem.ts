import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANDMARKS } from '../config/worldConfig';
import { BELL_POS, TORII_POS } from '../config/v02Config';
import { TOWN_LAYOUT } from '../config/v13Config';
import type { NPCSystem } from '../npc/NPCSystem';
import type { SeaTramSystem } from './SeaTramSystem';
import type { SkyIslandBuilder } from './SkyIslandBuilder';
import type { TerrainSampler } from './TerrainSampler';
import type { WaterSampler } from './WaterSampler';

const SHADOW_LAYER = 1;

function transform(
  geo: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  ry = 0,
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.applyMatrix4(
    new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
      new THREE.Vector3(1, 1, 1),
    ),
  );
  return g;
}

/**
 * V4.2 high-quality sun shadows with a tiny budget: the actual world stays
 * untouched, while one merged low-poly proxy casts into a 2048 shadow map.
 * Proxies live on layer 1, visible only to the sun's shadow camera, so the
 * main pass gains almost zero draw calls.
 */
export class ShadowCasterSystem {
  readonly group = new THREE.Group();
  private staticGroup = new THREE.Group();
  private vehicleProxy = new THREE.Group();
  private tramProxies: THREE.Mesh[] = [];
  private skyProxy!: THREE.Mesh;
  private terrain: TerrainSampler;
  private water: WaterSampler;
  private skyIsland: SkyIslandBuilder;
  private npcSpots: { x: number; z: number; y: number }[] = [];
  private enabled = false;
  private material = new THREE.MeshBasicMaterial({ color: 0x3c4652 });

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSampler,
    water: WaterSampler,
    skyIsland: SkyIslandBuilder,
    tram: SeaTramSystem,
  ) {
    this.terrain = terrain;
    this.water = water;
    this.skyIsland = skyIsland;
    void this.water;
    this.group.name = 'SunShadowProxies';
    this.group.visible = false;
    this.buildStaticLandmarks();
    this.buildTram(tram);
    this.buildSkyIsland();
    this.group.add(this.staticGroup, this.vehicleProxy);
    scene.add(this.group);
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = false;
        obj.frustumCulled = false;
        obj.layers.set(SHADOW_LAYER);
      }
    });
    this.group.layers.set(SHADOW_LAYER);
    this.vehicleProxy.visible = false;
  }

  private buildStaticLandmarks(): void {
    const geos: THREE.BufferGeometry[] = [];
    const terrain = this.terrain;
    const add = (geo: THREE.BufferGeometry, x: number, z: number, yOffset: number, ry = 0): void => {
      const ground = terrain.getHeight(x, z);
      geos.push(transform(geo, x, ground + yOffset, z, ry));
    };

    const station = LANDMARKS.station;
    add(new THREE.BoxGeometry(7.6, 3.8, 5.0), station.x, station.z, 1.9);
    const camphor = LANDMARKS.camphor;
    add(new THREE.CylinderGeometry(0.9, 1.15, 5.4, 7), camphor.x, camphor.z, 2.7);
    add(new THREE.IcosahedronGeometry(4.2, 0), camphor.x, camphor.z, 8.2);
    const cottage = LANDMARKS.cottage;
    add(new THREE.BoxGeometry(5.2, 3.5, 4.0), cottage.x, cottage.z, 1.75, 0.1);
    const windmill = LANDMARKS.windmill;
    add(new THREE.ConeGeometry(3.1, 10.5, 9), windmill.x, windmill.z, 5.2);
    const bridge = LANDMARKS.creekBridge;
    add(new THREE.BoxGeometry(3.2, 0.5, 7.6), bridge.x, bridge.z, 1.0, 0.28);
    const pavilion = LANDMARKS.pavilion;
    add(new THREE.ConeGeometry(4.4, 2.2, 4), pavilion.x, pavilion.z, 4.8, Math.PI / 4);
    const lighthouse = LANDMARKS.lighthouse;
    add(new THREE.CylinderGeometry(1.7, 2.1, 13.5, 9), lighthouse.x, lighthouse.z, 6.8);
    add(new THREE.ConeGeometry(1.9, 1.6, 9), lighthouse.x, lighthouse.z, 14.2);
    add(new THREE.BoxGeometry(0.45, 4.2, 0.45), TORII_POS.x - 2.4, TORII_POS.z, 2.1);
    add(new THREE.BoxGeometry(0.45, 4.2, 0.45), TORII_POS.x + 2.4, TORII_POS.z, 2.1);
    add(new THREE.BoxGeometry(6.2, 0.5, 0.6), TORII_POS.x, TORII_POS.z, 4.1);
    add(new THREE.CylinderGeometry(0.9, 1.1, 2.8, 7), BELL_POS.x, BELL_POS.z, 1.5);

    // v1.3 Windisle Town silhouettes (low-poly proxy shadows on High/Medium).
    const th = TOWN_LAYOUT.townHall;
    add(new THREE.BoxGeometry(th.width + 0.3, 4.6, th.depth + 0.3), th.x, th.z, 2.2, th.rotation);
    const ct = TOWN_LAYOUT.clockTower;
    add(new THREE.BoxGeometry(2.1, 10.6, 2.4), ct.x, ct.z, 5.2);
    add(new THREE.ConeGeometry(1.85, 1.9, 4), ct.x, ct.z, 10.3, Math.PI / 4);
    const bk = TOWN_LAYOUT.bakery;
    add(new THREE.BoxGeometry(bk.width + 0.2, 4.4, bk.depth + 0.2), bk.x, bk.z, 2.2, bk.rotation);
    const bs = TOWN_LAYOUT.bookshop;
    add(new THREE.BoxGeometry(bs.width + 0.2, 4.3, bs.depth + 0.2), bs.x, bs.z, 2.1, bs.rotation);
    const tea = TOWN_LAYOUT.teahouse;
    add(new THREE.BoxGeometry(tea.width + 0.2, 6.1, tea.depth + 0.2), tea.x, tea.z, 2.9, tea.rotation);
    const gate = TOWN_LAYOUT.gate;
    add(new THREE.BoxGeometry(0.5, 4.3, 0.5), gate.x - gate.halfSpan, gate.z, 2.1);
    add(new THREE.BoxGeometry(0.5, 4.3, 0.5), gate.x + gate.halfSpan, gate.z, 2.1);
    add(new THREE.BoxGeometry(gate.halfSpan * 2 + 0.8, 0.4, 0.5), gate.x, gate.z, 4.1);
    const fountain = TOWN_LAYOUT.fountain;
    add(new THREE.CylinderGeometry(2.2, 2.4, 1.2, 12), fountain.x, fountain.z, 0.6);

    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (merged) {
      const mesh = new THREE.Mesh(merged, this.material);
      mesh.name = 'ShadowLandmarkProxies';
      this.staticGroup.add(mesh);
    }
  }

  private buildTram(tram: SeaTramSystem): void {
    const box = new THREE.BoxGeometry(2.4, 2.6, 4.6);
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(box, this.material);
      mesh.name = `ShadowTram${i}`;
      mesh.position.set(0, -100, 0);
      this.tramProxies.push(mesh);
      this.group.add(mesh);
    }
    void tram;
  }

  private buildSkyIsland(): void {
    this.skyProxy = new THREE.Mesh(
      new THREE.CylinderGeometry(15.5, 15.5, 0.8, 16),
      this.material,
    );
    this.skyProxy.name = 'ShadowSkyIsland';
    this.group.add(this.skyProxy);
  }

  attachVehicle(_root: THREE.Object3D): void {
    this.vehicleProxy.clear();
    const parts: THREE.BufferGeometry[] = [
      transform(new THREE.BoxGeometry(3.1, 0.9, 3.6), 0, 0.15, 0),
      transform(new THREE.SphereGeometry(0.86, 10, 7), 0, 0.72, -0.15),
      transform(new THREE.CylinderGeometry(0.42, 0.42, 2.3, 10), 0, -0.42, 0),
    ];
    for (const [x, z] of [
      [-0.98, 1.15],
      [0.98, 1.15],
      [-0.98, -1.15],
      [0.98, -1.15],
    ] as [number, number][]) {
      const wheel = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 10);
      wheel.rotateZ(Math.PI / 2);
      parts.push(transform(wheel, x, -0.42, z));
    }
    const merged = mergeGeometries(parts, false);
    for (const g of parts) g.dispose();
    if (merged) {
      const mesh = new THREE.Mesh(merged, this.material);
      mesh.name = 'ShadowVehicleProxy';
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.layers.set(SHADOW_LAYER);
      this.vehicleProxy.add(mesh);
    }
    this.vehicleProxy.visible = true;
  }

  attachNpcs(npcs: NPCSystem): void {
    this.npcSpots = npcs.getShadowSpots();
    const geos: THREE.BufferGeometry[] = [];
    for (const spot of this.npcSpots) {
      geos.push(transform(new THREE.CapsuleGeometry(0.48, 1.35, 4, 7), spot.x, spot.y + 0.95, spot.z));
      geos.push(transform(new THREE.SphereGeometry(0.46, 8, 6), spot.x, spot.y + 1.95, spot.z));
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (merged) {
      const mesh = new THREE.Mesh(merged, this.material);
      mesh.name = 'ShadowNpcProxies';
      mesh.layers.set(SHADOW_LAYER);
      this.staticGroup.add(mesh);
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  update(
    state: { position: { x: number; y: number; z: number }; heading: number },
    tramPoses: { x: number; z: number; heading: number }[],
  ): void {
    if (!this.enabled) return;
    this.vehicleProxy.position.set(state.position.x, state.position.y, state.position.z);
    this.vehicleProxy.rotation.y = state.heading;
    for (let i = 0; i < this.tramProxies.length; i++) {
      const pose = tramPoses[i];
      if (!pose) continue;
      this.tramProxies[i].position.set(pose.x, 1.4, pose.z);
      this.tramProxies[i].rotation.y = pose.heading;
    }
    const top = this.skyIsland.topY;
    this.skyProxy.position.set(this.skyIsland.platform.x, top + 0.2, this.skyIsland.platform.z);
  }
}
