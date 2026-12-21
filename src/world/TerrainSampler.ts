import * as THREE from 'three';
import { CREEK, MOUNTAIN_ROAD, ROADS, WORLD } from '../config/worldConfig';
import { HOMESTEAD_PLATEAU } from '../config/v10Config';
import { TOWN_REGION_RADIUS, TOWN_SQUARE } from '../config/v13Config';
import { CLOISTER_LAYOUT } from '../config/v15Config';
import type { BiomeWeights, RegionId } from '../core/types';
import {
  clamp,
  distanceToPolyline,
  lerp,
  samplePolylineValue,
  smoothMax,
  smoothMin,
  smoothstep,
} from '../core/utils';
import { yieldFrame } from '../utils/async';
import { fbm2, ridgedNoise2 } from './noise';

function gauss(x: number, z: number, cx: number, cz: number, sx: number, sz: number): number {
  const dx = (x - cx) / sx;
  const dz = (z - cz) / sz;
  return Math.exp(-0.5 * (dx * dx + dz * dz));
}

/**
 * The single analytic truth source for the whole island world.
 * Terrain mesh, vehicle wheel physics, water shader depth, scatter systems,
 * the v0.4 watercolour map and region detection all read from this class.
 *
 * V4.1: the GPU height field uses HalfFloatType with a linear-filter fallback,
 * avoiding black water on mobile GPUs that lack OES_texture_float_linear.
 * The bake is chunked across animation frames so the loading plate stays alive.
 */
export class TerrainSampler {
  readonly heightmapData!: Float32Array;
  readonly heightmapTexture!: THREE.DataTexture;
  readonly linearHeightFilter: boolean = true;

  /** Natural elevation at the plateau centre, cached before flattening. */
  private readonly homesteadBaseY: number;
  /** Natural elevation at the Windisle town square centre (v1.3). */
  private readonly townBaseY: number;

  private constructor() {
    this.homesteadBaseY = this.naturalHeight(
      HOMESTEAD_PLATEAU.centerX,
      HOMESTEAD_PLATEAU.centerZ,
    );
    this.townBaseY =
      this.naturalHeight(TOWN_SQUARE.centerX, TOWN_SQUARE.centerZ) + TOWN_SQUARE.datumOffset;
  }

  /** Headless sampler for pure-Node terrain / layout regression tests. */
  static createHeadless(): TerrainSampler {
    return new TerrainSampler();
  }

  static async create(
    renderer: THREE.WebGLRenderer,
    onProgress?: (t: number) => void,
  ): Promise<TerrainSampler> {
    const sampler = new TerrainSampler();
    const data = await sampler.bakeHeightmapAsync(onProgress);
    (sampler as { heightmapData: Float32Array }).heightmapData = data;

    const gl = renderer.getContext();
    const linear = renderer.capabilities.isWebGL2 || !!gl.getExtension('OES_texture_half_float_linear');
    (sampler as { linearHeightFilter: boolean }).linearHeightFilter = linear;

    const half = new Uint16Array(data.length);
    for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
    const texture = new THREE.DataTexture(
      half,
      WORLD.heightmapSize,
      WORLD.heightmapSize,
      THREE.RedFormat,
      THREE.HalfFloatType,
    );
    const filter = linear ? THREE.LinearFilter : THREE.NearestFilter;
    texture.minFilter = filter;
    texture.magFilter = filter;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.needsUpdate = true;
    (sampler as { heightmapTexture: THREE.DataTexture }).heightmapTexture = texture;
    return sampler;
  }

  /** Continuous mainland envelope: a wind-blown coastal headland + bays. */
  private mainlandEnvelope(x: number, z: number): number {
    const dx = x - WORLD.mainland.centerX;
    const dz = z - WORLD.mainland.centerZ;
    const rad = Math.hypot(dx, dz) || 0.001;
    const ang = Math.atan2(dz, dx);
    let radius = 130;
    radius += 46 * Math.pow(Math.max(0, Math.cos(ang)), 2.6);
    // south-east flower headland and west creek mouth lobe
    radius += 20 * Math.exp(-Math.pow((ang - 0.62) / 0.42, 2));
    radius += 8 * Math.exp(-Math.pow((ang + 1.0) / 0.5, 2));
    radius += 6 * Math.sin(ang * 3 + 1.1) + 4 * Math.sin(ang * 5 - 0.7);
    return rad / Math.max(60, radius);
  }

  /** Height of the one crescent island to the south. */
  private islandHeight(x: number, z: number): number {
    const dx = (x - WORLD.island.centerX) / WORLD.island.radius;
    const dz = (z - WORLD.island.centerZ) / WORLD.island.radius;
    const ang = Math.atan2(dz, dx);
    const d = Math.hypot(dx, dz) + 0.045 * Math.sin(ang * 4 + 1.7) + 0.025 * Math.sin(ang * 7);
    let h = -7.5 + 13.5 * smoothstep(1.04, 0.8, d);
    h += 8.6 * gauss(x, z, 18, 186, 19, 17);
    h += 3.4 * gauss(x, z, 8, 176, 14, 15);
    // The moon-crescent inner bay, open to the north-west.
    const bay = gauss(x, z, 34, 151, 23, 21);
    h -= 15.5 * bay;
    // a shallow shelf on the north so boats can glide ashore
    h += 1.4 * gauss(x, z, 38, 137, 26, 12);
    return h;
  }

  /**
   * The analytic height of the untouched island. The homestead plateau and any
   * future authored flats are applied by getHeight() on top of this baseline.
   */
  private naturalHeight(x: number, z: number): number {
    const d = this.mainlandEnvelope(x, z);
    let h = WORLD.seaFloor + 12.4 * smoothstep(1.08, 0.72, d);

    // gentle center meadow terrace
    h += 3.1 * gauss(x, z, 0, 10, 55, 45);
    // rolling fertile hills
    h += 0.85 * fbm2(x * 0.022 + 4.1, z * 0.022 - 2.7, 3);
    h += 0.35 * fbm2(x * 0.06 - 9.0, z * 0.06 + 3.0, 2);

    // two rounded flower hills east of the station
    h += 9.4 * gauss(x, z, 94, -4, 34, 30);
    h += 5.4 * gauss(x, z, 72, 25, 25, 23);

    // Cloud-Peak snowy mountain: max of a main peak + two bristling spurs
    const m1 = 41.6 * gauss(x, z, -10, -112, 44, 40);
    const m2 = 24.0 * gauss(x, z, -46, -88, 29, 31);
    const m3 = 27.0 * gauss(x, z, 18, -140, 27, 26);
    const mountain = Math.max(m1, m2, m3);
    const mountainMask = smoothstep(0.7, 5.5, mountain);
    // Blend the peak into existing *land* only; never lift the open seabed.
    if (mountain > 0.3 && h > -0.5) {
      h = smoothMax(h, 4.4 + mountain, 4.2);
    }
    h += mountainMask * (ridgedNoise2(x * 0.045, z * 0.045, 3) - 0.5) * 3.2;
    h += mountainMask * fbm2(x * 0.11, z * 0.11, 2) * 1.1;

    // the snowmelt creek is carved into the western valley
    const creek = distanceToPolyline(x, z, CREEK);
    const waterY = samplePolylineValue(CREEK, creek, 'y', 0);
    const halfWidth = samplePolylineValue(CREEK, creek, 'width', 4);
    const bank = halfWidth * 1.7 + 4;
    if (creek.distance < bank) {
      const t = clamp(creek.distance / bank, 0, 1);
      const bankRise = Math.pow(t, 1.35) * 9.5;
      const target = waterY - 0.55 + bankRise;
      h = smoothMin(h, target, 1.35);
    }

    // the only offshore island
    h = smoothMax(h, this.islandHeight(x, z), 2.4);

    // the switchback carriageway is flattened into a comfortable road ramp
    const road = distanceToPolyline(x, z, MOUNTAIN_ROAD);
    if (road.distance < 13) {
      const targetY = samplePolylineValue(MOUNTAIN_ROAD, road, 'y', 6.4);
      const w = 1 - smoothstep(4.6, 13, road.distance);
      h = lerp(h, targetY, w);
    }

    // seafloor variation far offshore
    if (h < -1.2) {
      h += fbm2(x * 0.02 + 1.7, z * 0.02 + 7.1, 3) * 0.55;
    }
    return h;
  }

  /** Read-only natural island height (no authored flats) for QA tooling. */
  getNaturalHeight(x: number, z: number): number {
    return this.naturalHeight(x, z);
  }

  /** 5-tap low-pass used only while blending the plateau rim. */
  private smoothedNaturalHeight(x: number, z: number): number {
    const e = 1.6;
    return (
      this.naturalHeight(x, z) * 0.4 +
      this.naturalHeight(x - e, z) * 0.15 +
      this.naturalHeight(x + e, z) * 0.15 +
      this.naturalHeight(x, z - e) * 0.15 +
      this.naturalHeight(x, z + e) * 0.15
    );
  }

  /**
   * Final world height: natural island + a smooth elliptical homestead plateau.
   * The plateau uses the cached natural centre elevation so the sea level, the
   * mountain road and every neighbouring hill keep their original silhouette.
   */
  getHeight(x: number, z: number): number {
    let h = this.naturalHeight(x, z);
    const dx = (x - HOMESTEAD_PLATEAU.centerX) / HOMESTEAD_PLATEAU.innerRx;
    const dz = (z - HOMESTEAD_PLATEAU.centerZ) / HOMESTEAD_PLATEAU.innerRz;
    const ellipDist = Math.hypot(dx, dz);
    const outerNorm =
      1 +
      HOMESTEAD_PLATEAU.blendWidth /
        Math.min(HOMESTEAD_PLATEAU.innerRx, HOMESTEAD_PLATEAU.innerRz);
    if (ellipDist < outerNorm) {
      // Mild low-pass only around the rim keeps the authored flat circle from
      // inheriting a 1 m noise cliff while leaving the inner farm perfectly flat
      // and the untouched island outside the annulus bit-for-bit unchanged.
      const rimSmooth =
        smoothstep(0.82, 1.18, ellipDist) *
        (1 - smoothstep(outerNorm - 0.55, outerNorm, ellipDist));
      if (rimSmooth > 0.001) {
        const smooth = this.smoothedNaturalHeight(x, z);
        h += (smooth - h) * rimSmooth * 0.72;
      }
      // A linear ramp has a lower mid-band slope than smoothstep, which keeps
      // the outer rim below the 0.45 m/m acceptance budget without narrowing
      // the authored 10.5 m blend width.
      const flatWeight = clamp(1 - (ellipDist - 1.0) / (outerNorm - 1.0), 0, 1);
      h += (this.homesteadBaseY - h) * flatWeight;
    }
    // The red cottage is the western anchor of the same homestead apron; a
    // compact pad keeps its 5.2 x 4.2 m foundation level without enlarging the
    // main farm plateau over the flower hills.
    const pad = HOMESTEAD_PLATEAU.cottagePad;
    const padDx = (x - pad.centerX) / pad.innerRx;
    const padDz = (z - pad.centerZ) / pad.innerRz;
    const padDist = Math.hypot(padDx, padDz);
    const padOuter = 1 + pad.blendWidth / Math.min(pad.innerRx, pad.innerRz);
    if (padDist < padOuter) {
      const padWeight = 1 - smoothstep(1.0, padOuter, padDist);
      h += (this.homesteadBaseY - h) * padWeight;
    }
    // v1.3 Windisle Town: one shared, gently blended elliptical shelf so the
    // plaza, four buildings and gate all sit on the same horizontal datum.
    const townDx = Math.abs(x - TOWN_SQUARE.centerX) / TOWN_SQUARE.innerRx;
    const townDz = Math.abs(z - TOWN_SQUARE.centerZ) / TOWN_SQUARE.innerRz;
    const townPow = TOWN_SQUARE.power;
    const townDist = Math.pow(
      Math.pow(townDx, townPow) + Math.pow(townDz, townPow),
      1 / townPow,
    );
    const townOuter =
      1 + TOWN_SQUARE.blendWidth / Math.min(TOWN_SQUARE.innerRx, TOWN_SQUARE.innerRz);
    if (townDist < townOuter) {
      const rimSmooth =
        smoothstep(0.82, 1.18, townDist) *
        (1 - smoothstep(townOuter - 0.55, townOuter, townDist));
      if (rimSmooth > 0.001) {
        const smooth = this.smoothedNaturalHeight(x, z);
        h += (smooth - h) * rimSmooth * 0.72;
      }
      const flatWeight = clamp(1 - (townDist - 1.0) / (townOuter - 1.0), 0, 1);
      h += (this.townBaseY - h) * flatWeight;
    }
    return clamp(h, -9.5, 48.5);
  }

  /**
   * Lowest terrain height across a building footprint (centre + four corners).
   * Builders extend their stone skirt down from this value, which makes
   * floating foundations mathematically impossible on sloping ground.
   */
  getFootprintMinHeight(x: number, z: number, halfW: number, halfD: number): number {
    let min = this.getHeight(x, z);
    const corners: [number, number][] = [
      [x - halfW, z - halfD],
      [x + halfW, z - halfD],
      [x - halfW, z + halfD],
      [x + halfW, z + halfD],
    ];
    for (const [cx, cz] of corners) {
      const h = this.getHeight(cx, cz);
      if (h < min) min = h;
    }
    return min;
  }

  getNormal(x: number, z: number, out = { x: 0, y: 1, z: 0 }): { x: number; y: number; z: number } {
    const e = 0.85;
    const hL = this.getHeight(x - e, z);
    const hR = this.getHeight(x + e, z);
    const hD = this.getHeight(x, z - e);
    const hU = this.getHeight(x, z + e);
    let nx = hL - hR;
    let ny = 2 * e;
    let nz = hD - hU;
    const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
    nx *= inv;
    ny *= inv;
    nz *= inv;
    out.x = nx;
    out.y = ny;
    out.z = nz;
    return out;
  }

  getRoadDistance(x: number, z: number): number {
    let best = Infinity;
    for (const road of ROADS) {
      const d = distanceToPolyline(x, z, road.points).distance - road.width;
      if (d < best) best = d;
    }
    return best;
  }

  getCreekDistance(x: number, z: number): number {
    return distanceToPolyline(x, z, CREEK).distance;
  }

  getSlopeDegrees(x: number, z: number): number {
    const n = this.getNormal(x, z);
    return (Math.acos(clamp(n.y, -1, 1)) * 180) / Math.PI;
  }

  /**
   * Continuous ecological weights. The returned object always sums to 1.
   * Pass a reusable `out` object in the hot path to avoid GC.
   */
  getBiomeWeights(x: number, z: number, y: number, out: BiomeWeights = { ...EMPTY_BIOME }): BiomeWeights {
    const n1 = fbm2(x * 0.045 + 13.1, z * 0.045 - 7.2, 3);
    const n2 = fbm2(x * 0.11 - 4.0, z * 0.11 + 9.0, 2);
    const land = smoothstep(-0.45, 0.9, y);

    let sand = (1 - smoothstep(1.15, 4.8 + n1 * 0.5, y)) * land;
    sand = Math.max(sand, 0);
    const snow = smoothstep(19.5 + n1 * 3.2, 26.5 + n1 * 2.2, y) * land;
    const flowerBase = Math.max(
      1 - smoothstep(28, 76, Math.hypot(x - 100, z + 2)),
      (1 - smoothstep(10, 46, Math.hypot(x - 72, z - 25))) * 0.86,
    );
    const flower = flowerBase * (0.72 + n2 * 0.42) * (1 - snow * 0.92) * land;
    const valleyBase = Math.max(
      1 - smoothstep(11, 43, this.getCreekDistance(x, z)),
      (1 - smoothstep(30, 88, Math.hypot(x + 84, z - 22))) * 0.48,
    );
    const valley = valleyBase * (1 - snow) * land;
    const road = clamp((1 - smoothstep(-0.4, 1.2, this.getRoadDistance(x, z))) * land, 0, 1);

    let meadow = (0.28 + 0.72 * land) * (1 - snow) * (1 - sand * 0.55);
    meadow = Math.max(meadow, 0.001);

    const total = sand + meadow + flower + valley + snow + road || 1;
    out.sand = sand / total;
    out.meadow = meadow / total;
    out.flowerSea = flower / total;
    out.valley = valley / total;
    out.snow = snow / total;
    out.road = road / total;
    return out;
  }

  getRegion(x: number, z: number, y: number): RegionId {
    const islandDist = Math.hypot(x - WORLD.island.centerX, z - WORLD.island.centerZ);
    if (islandDist < 60) return 'STARLIGHT_ISLE';
    if (y < -0.2 && islandDist > 60) return 'OPEN_SEA';
    if (
      y > 0 &&
      Math.hypot(x - CLOISTER_LAYOUT.x, z - CLOISTER_LAYOUT.z) <= CLOISTER_LAYOUT.regionRadius
    ) {
      return 'TIDAL_CLOISTER';
    }
    if (Math.hypot(x - TOWN_SQUARE.centerX, z - TOWN_SQUARE.centerZ) < TOWN_REGION_RADIUS) {
      return 'WINDISLE_TOWN';
    }
    if (y > 17.5 && z < -38) return 'SNOW_MOUNTAIN';
    if (this.getCreekDistance(x, z) < 34) return 'MISTY_CREEK';
    if (Math.hypot(x - 100, z + 2) < 76) return 'FLOWER_SEA';
    return 'BUS_STOP_MEADOW';
  }

  private async bakeHeightmapAsync(onProgress?: (t: number) => void): Promise<Float32Array> {
    const size = WORLD.heightmapSize;
    const data = new Float32Array(size * size);
    const min = -WORLD.radius;
    const step = (WORLD.radius * 2) / (size - 1);
    for (let j = 0; j < size; j++) {
      const z = min + j * step;
      const row = j * size;
      for (let i = 0; i < size; i++) {
        data[row + i] = this.getHeight(min + i * step, z);
      }
      if ((j & 47) === 47) {
        onProgress?.(j / size);
        // Let the warm loading plate breathe between heightmap slices.
        await yieldFrame();
      }
    }
    onProgress?.(1);
    return data;
  }
}

const EMPTY_BIOME: BiomeWeights = {
  sand: 0,
  meadow: 0,
  flowerSea: 0,
  valley: 0,
  snow: 0,
  road: 0,
};
