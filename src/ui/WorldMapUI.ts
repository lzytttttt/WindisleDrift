import { NPC_DEFS, RAILWAY_POINTS } from '../config/v02Config';
import { THERMAL_DEFS } from '../config/v03Config';
import { FAST_TRAVEL_SPOTS } from '../config/v04Config';
import { portraitUrl } from '../config/v06Config';
import { BEACONS, CREEK, ROADS, WORLD } from '../config/worldConfig';
import { TOWN_LAYOUT } from '../config/v13Config';
import type { BiomeWeights } from '../core/types';
import { REGION_POETIC } from '../core/utils';
import type { SaveManager } from '../utils/SaveManager';
import { yieldFrame } from '../utils/async';
import type { NPCId } from '../npc/NPCTypes';
import type { TerrainSampler } from '../world/TerrainSampler';

type RGB = [number, number, number];

const MAP_RES = 256;
const MAP_SIZE = 512;
const SEA_DEEP: RGB = [43, 116, 158];
const SEA_MID: RGB = [68, 160, 183];
const SEA_SHALLOW: RGB = [131, 218, 202];
const SAND: RGB = [242, 224, 178];
const MEADOW: RGB = [151, 198, 120];
const MEADOW_LIGHT: RGB = [189, 218, 138];
const FLOWER: RGB = [244, 200, 194];
const FLOWER_GOLD: RGB = [247, 219, 160];
const VALLEY: RGB = [115, 184, 145];
const SNOW: RGB = [238, 245, 250];
const ROAD: RGB = [214, 185, 143];

function mix(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

export interface MapLiveState {
  x: number;
  z: number;
  heading: number;
  tram: { x: number; z: number }[];
  weather: string;
  time: string;
  region: string;
  poetic: string;
}

/**
 * V4.4 hand-painted watercolour chart. The base layer is generated entirely
 * from TerrainSampler heights + biome weights, never from a fake image, so
 * coastlines and landmark dots align with the actual drivable world.
 */
export class WorldMapUI {
  readonly root: HTMLElement;
  private terrain: TerrainSampler;
  private save: SaveManager;
  private onTravel: (id: string) => void;
  private baseCanvas: HTMLCanvasElement;
  private displayCanvas: HTMLCanvasElement;
  private playerMarker: HTMLElement;
  private tramMarkers: HTMLElement[] = [];
  private spotButtons = new Map<string, HTMLButtonElement>();
  private statusRegion: HTMLElement;
  private statusWeather: HTMLElement;
  private statusTime: HTMLElement;
  private poetic: HTMLElement;
  private npcPreview: HTMLElement;
  private openState = false;
  private live: MapLiveState | null = null;
  private liveTimer = 0;
  private built = false;
  private travelLocked = false;

  constructor(terrain: TerrainSampler, save: SaveManager, onTravel: (id: string) => void) {
    this.terrain = terrain;
    this.save = save;
    this.onTravel = onTravel;
    this.baseCanvas = document.createElement('canvas');
    this.baseCanvas.width = MAP_SIZE;
    this.baseCanvas.height = MAP_SIZE;

    this.root = document.createElement('div');
    this.root.className = 'worldmap-root';
    this.root.innerHTML = `
      <div class="worldmap-backdrop"></div>
      <section class="worldmap-panel">
        <header class="worldmap-head">
          <div>
            <span class="worldmap-kicker">WINDISLE CHART · 手绘海图</span>
            <h2>风屿晴海图</h2>
            <p class="worldmap-sub">沿着真实地形绘成的水彩航图 · 点击已到访地标即可随风抵达</p>
          </div>
          <div class="worldmap-status">
            <span class="map-region">晴风车站</span>
            <span class="map-weather">晴朗微风</span>
            <span class="map-time">晴昼</span>
          </div>
          <button type="button" class="worldmap-close" aria-label="关闭地图">×</button>
        </header>
        <div class="worldmap-stage">
          <canvas class="worldmap-canvas" width="${MAP_SIZE}" height="${MAP_SIZE}"></canvas>
          <div class="map-marker-layer"></div>
          <div class="map-spot-layer"></div>
          <div class="map-compass"><b>N</b><i></i></div>
          <div class="map-legend">
            <span><i class="dot player"></i>海鸥号</span>
            <span><i class="dot tram"></i>浅海小电车</span>
            <span><i class="dot beacon"></i>风铃信标</span>
            <span><i class="dot thermal"></i>上升暖流</span>
            <span><i class="dot npc"></i>岛屿居民</span>
          </div>
        </div>
        <footer class="worldmap-foot">
          <p class="map-poetic">风把海与山，写成了一封慢慢打开的信</p>
          <span>按 <kbd>Tab</kbd> 收起 · 仅能传送至已到访的地标</span>
        </footer>
      </section>
      <div class="map-fade"></div>
    `;
    this.displayCanvas = this.root.querySelector('.worldmap-canvas') as HTMLCanvasElement;
    this.npcPreview = document.createElement('div');
    this.npcPreview.className = 'map-npc-preview';
    this.npcPreview.innerHTML = '<div class="map-npc-preview-frame"><img alt="" decoding="async" /></div><b></b><span></span>';
    (this.root.querySelector('.worldmap-stage') as HTMLElement).appendChild(this.npcPreview);
    this.playerMarker = document.createElement('div');
    this.playerMarker.className = 'map-player';
    this.playerMarker.innerHTML = '<i></i>';
    (this.root.querySelector('.map-marker-layer') as HTMLElement).appendChild(this.playerMarker);

    for (let i = 0; i < 2; i++) {
      const tram = document.createElement('div');
      tram.className = 'map-tram';
      tram.textContent = '❖';
      tram.style.display = 'none';
      (this.root.querySelector('.map-marker-layer') as HTMLElement).appendChild(tram);
      this.tramMarkers.push(tram);
    }

    this.buildStaticMarkers();
    this.buildSpots();

    this.statusRegion = this.root.querySelector('.map-region') as HTMLElement;
    this.statusWeather = this.root.querySelector('.map-weather') as HTMLElement;
    this.statusTime = this.root.querySelector('.map-time') as HTMLElement;
    this.poetic = this.root.querySelector('.map-poetic') as HTMLElement;

    (this.root.querySelector('.worldmap-close') as HTMLButtonElement).addEventListener('click', () => this.close());
    this.root.querySelector('.worldmap-backdrop')?.addEventListener('click', () => this.close());
    document.getElementById('ui-root')?.appendChild(this.root);
  }

  private buildStaticMarkers(): void {
    const layer = this.root.querySelector('.map-marker-layer') as HTMLElement;
    for (const def of NPC_DEFS) {
      const el = document.createElement('div');
      el.className = 'map-npc';
      el.textContent = def.name.slice(0, 1);
      el.title = `${def.name} · ${def.subtitle}`;
      el.addEventListener('mouseenter', () => this.showNpcPreview(def.id, def.name, def.subtitle, el));
      el.addEventListener('mouseleave', () => this.hideNpcPreview());
      this.place(el, def.x, def.z);
      layer.appendChild(el);
    }
    for (const thermal of THERMAL_DEFS) {
      const el = document.createElement('div');
      el.className = 'map-thermal';
      el.title = thermal.name;
      el.textContent = '↟';
      this.place(el, thermal.x, thermal.z);
      layer.appendChild(el);
    }
    const beaconLayer = this.root.querySelector('.map-marker-layer') as HTMLElement;
    for (const beacon of BEACONS) {
      const el = document.createElement('div');
      el.className = 'map-beacon';
      el.title = `${beacon.name} · ${this.save.data.activatedBeacons.includes(String(beacon.id)) ? '已点亮' : '未点亮'}`;
      el.dataset.beacon = String(beacon.id);
      el.classList.toggle('lit', this.save.data.activatedBeacons.includes(String(beacon.id)));
      this.place(el, beacon.x, beacon.z);
      beaconLayer.appendChild(el);
    }
  }

  private buildSpots(): void {
    const layer = this.root.querySelector('.map-spot-layer') as HTMLElement;
    for (const spot of FAST_TRAVEL_SPOTS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'map-spot';
      button.dataset.spot = spot.id;
      button.innerHTML = `<i></i><span>${spot.name}</span>`;
      button.title = spot.subtitle;
      this.place(button, spot.x, spot.z);
      button.addEventListener('click', () => this.tryTravel(spot.id));
      layer.appendChild(button);
      this.spotButtons.set(spot.id, button);
    }
  }

  /** v0.6: hovering a resident shows their watercolour portrait if met. */
  private showNpcPreview(id: NPCId, name: string, subtitle: string, marker: HTMLElement): void {
    const met = this.save.hasMetNpc(id);
    const img = this.npcPreview.querySelector('img') as HTMLImageElement;
    const url = portraitUrl(id);
    if (img.getAttribute('src') !== url) img.src = url;
    img.alt = met ? `${name} 水彩立绘` : '尚未结识的居民';
    img.onerror = () => this.npcPreview.classList.add('image-missing');
    this.npcPreview.classList.toggle('image-missing', img.complete && img.naturalWidth === 0);
    (this.npcPreview.querySelector('b') as HTMLElement).textContent = met ? name : '???';
    (this.npcPreview.querySelector('span') as HTMLElement).textContent = met
      ? subtitle
      : '在风屿的某个角落等待相遇';
    this.npcPreview.classList.toggle('unmet', !met);
    this.npcPreview.style.left = `${marker.offsetLeft}px`;
    this.npcPreview.style.top = `${marker.offsetTop - 8}px`;
    this.npcPreview.classList.add('show');
  }

  private hideNpcPreview(): void {
    this.npcPreview.classList.remove('show');
  }

  private place(el: HTMLElement, x: number, z: number): void {
    el.style.left = `${((x - -WORLD.radius) / (WORLD.radius * 2)) * 100}%`;
    el.style.top = `${((z - -WORLD.radius) / (WORLD.radius * 2)) * 100}%`;
  }

  private refreshSpots(): void {
    for (const [id, button] of this.spotButtons) {
      const unlocked = this.save.isLandmarkVisited(id);
      button.classList.toggle('locked', !unlocked);
      button.disabled = !unlocked;
    }
    const layer = this.root.querySelector('.map-marker-layer') as HTMLElement;
    for (const el of layer.querySelectorAll('.map-beacon')) {
      const id = (el as HTMLElement).dataset.beacon ?? '';
      el.classList.toggle('lit', this.save.data.activatedBeacons.includes(id));
    }
  }

  private tryTravel(id: string): void {
    if (!this.save.isLandmarkVisited(id) || this.travelLocked) return;
    const fade = this.root.querySelector('.map-fade') as HTMLElement;
    this.travelLocked = true;
    this.root.classList.add('travelling');
    fade.classList.add('on');
    window.setTimeout(() => {
      this.onTravel(id);
      fade.classList.remove('on');
      window.setTimeout(() => {
        this.close();
        this.root.classList.remove('travelling');
        this.travelLocked = false;
      }, 330);
    }, 300);
  }

  open(): void {
    if (!this.built) this.drawBase();
    this.refreshSpots();
    this.openState = true;
    this.root.classList.add('open');
    if (this.live) this.applyLive(this.live, true);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.hideNpcPreview();
    this.root.classList.remove('open');
  }

  toggle(): boolean {
    if (this.openState) this.close();
    else this.open();
    return this.openState;
  }

  get isOpen(): boolean {
    return this.openState;
  }

  setLive(state: MapLiveState): void {
    this.live = state;
    if (this.openState) this.applyLive(state, false);
  }

  update(dt: number): void {
    if (!this.openState || !this.live) return;
    this.liveTimer += dt;
    if (this.liveTimer < 0.09) return;
    this.liveTimer = 0;
    this.applyLive(this.live, false);
  }

  private applyLive(state: MapLiveState, immediate: boolean): void {
    this.statusRegion.textContent = state.region;
    this.statusWeather.textContent = state.weather;
    this.statusTime.textContent = state.time;
    this.poetic.textContent = REGION_POETIC[this.regionIdFromLabel(state.region)] ?? state.poetic;
    const left = ((state.x + WORLD.radius) / (WORLD.radius * 2)) * 100;
    const top = ((state.z + WORLD.radius) / (WORLD.radius * 2)) * 100;
    this.playerMarker.style.left = `${left}%`;
    this.playerMarker.style.top = `${top}%`;
    this.playerMarker.style.transform = `translate(-50%, -50%) rotate(${Math.PI - state.heading}rad)`;
    for (let i = 0; i < this.tramMarkers.length; i++) {
      const tram = state.tram[i];
      const el = this.tramMarkers[i];
      if (!tram) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = 'grid';
      el.style.left = `${((tram.x + WORLD.radius) / (WORLD.radius * 2)) * 100}%`;
      el.style.top = `${((tram.z + WORLD.radius) / (WORLD.radius * 2)) * 100}%`;
    }
    if (immediate) this.liveTimer = 0;
  }

  private regionIdFromLabel(label: string): keyof typeof REGION_POETIC {
    switch (label) {
      case '风吹花海':
        return 'FLOWER_SEA';
      case '林雾溪谷':
        return 'MISTY_CREEK';
      case '白雪云顶山':
        return 'SNOW_MOUNTAIN';
      case '星潮孤岛':
        return 'STARLIGHT_ISLE';
      case '天空浮石秘境':
        return 'SKY_ISLAND';
      case '晴风小镇':
        return 'WINDISLE_TOWN';
      case '沉眠回廊':
        return 'TIDAL_CLOISTER';
      case '远海':
        return 'OPEN_SEA';
      default:
        return 'BUS_STOP_MEADOW';
    }
  }

  /** Chunked so the boot plate stays responsive; called once during loading. */
  async prebuild(): Promise<void> {
    await this.bakeMap();
    this.drawBase();
  }

  private drawBase(): void {
    if (this.built) return;
    this.built = true;
    const ctx = this.displayCanvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.baseCanvas, 0, 0, MAP_SIZE, MAP_SIZE);
    this.drawRoutes(ctx);
    this.drawFrame(ctx);
  }

  private async bakeMap(): Promise<void> {
    const data = new Uint8ClampedArray(MAP_RES * MAP_RES * 4);
    const heights = new Float32Array(MAP_RES * MAP_RES);
    const biomes: BiomeWeights = { sand: 0, meadow: 0, flowerSea: 0, valley: 0, snow: 0, road: 0 };
    const width = WORLD.radius * 2;
    for (let j = 0; j < MAP_RES; j++) {
      const z = -WORLD.radius + ((j + 0.5) / MAP_RES) * width;
      for (let i = 0; i < MAP_RES; i++) {
        const x = -WORLD.radius + ((i + 0.5) / MAP_RES) * width;
        const h = this.terrain.getHeight(x, z);
        heights[j * MAP_RES + i] = h;
        const w = this.terrain.getBiomeWeights(x, z, h, biomes);
        const grain = hash(i * 0.83, j * 1.31);
        let color: RGB;
        if (h < -0.15) {
          const depth = Math.max(0, -h);
          color = mix(SEA_SHALLOW, SEA_MID, Math.min(1, depth / 3.5));
          color = mix(color, SEA_DEEP, Math.min(1, Math.max(0, (depth - 3.5) / 6)));
          color = mix(color, [190, 238, 232], grain * 0.14);
        } else {
          let land = mix(MEADOW, MEADOW_LIGHT, grain * 0.55);
          land = mix(land, FLOWER, w.flowerSea * 1.35);
          land = mix(land, FLOWER_GOLD, w.flowerSea * grain * 0.25);
          land = mix(land, VALLEY, w.valley * 0.9);
          land = mix(land, SAND, w.sand * 0.95);
          land = mix(land, SNOW, w.snow * 1.2);
          land = mix(land, ROAD, Math.min(1, w.road * 1.4));
          // hand-painted hill shading from the upper-left light
          if (i > 0 && j > 0) {
            const hL = heights[j * MAP_RES + i - 1];
            const hU = heights[(j - 1) * MAP_RES + i];
            const shade = Math.max(0.86, Math.min(1.12, 1 + (hL - hU) * 0.035));
            land = [land[0] * shade, land[1] * shade, land[2] * shade];
          }
          color = land;
          // soft white-sand coastline rim
          if (h < 0.35) color = mix(SAND, color, 0.45);
          else if (h < 1.1) color = mix(SAND, color, 0.72);
        }
        const p = (j * MAP_RES + i) * 4;
        data[p] = color[0];
        data[p + 1] = color[1];
        data[p + 2] = color[2];
        data[p + 3] = 255;
      }
      if ((j & 15) === 15) {
        await yieldFrame();
      }
    }

    // Ink contour lines every 6 m, plus a faint coastline stroke.
    for (let j = 1; j < MAP_RES - 1; j++) {
      for (let i = 1; i < MAP_RES - 1; i++) {
        const index = j * MAP_RES + i;
        const h = heights[index];
        if (h < 0.2) continue;
        const level = Math.floor(h / 6);
        const right = Math.floor(heights[index + 1] / 6);
        const down = Math.floor(heights[index + MAP_RES] / 6);
        if (level !== right || level !== down) {
          const p = index * 4;
          data[p] = data[p] * 0.86;
          data[p + 1] = data[p + 1] * 0.86;
          data[p + 2] = data[p + 2] * 0.85;
        }
      }
    }

    const image = new ImageData(data, MAP_RES, MAP_RES);
    const small = document.createElement('canvas');
    small.width = MAP_RES;
    small.height = MAP_RES;
    small.getContext('2d')!.putImageData(image, 0, 0);
    const ctx = this.baseCanvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small, 0, 0, MAP_SIZE, MAP_SIZE);

    // parchment wash, watercolour blooms and edge vignette
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgba(246, 228, 190, 0.18)';
    ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * MAP_SIZE;
      const y = Math.random() * MAP_SIZE;
      const r = 4 + Math.random() * 26;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(255, 250, 226, ${0.02 + Math.random() * 0.03})`);
      grad.addColorStop(1, 'rgba(255, 250, 226, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 2400; i++) {
      const x = Math.random() * MAP_SIZE;
      const y = Math.random() * MAP_SIZE;
      const a = 0.02 + Math.random() * 0.045;
      ctx.fillStyle = `rgba(104, 84, 58, ${a})`;
      ctx.fillRect(x, y, 1, 1);
    }
    const vignette = ctx.createRadialGradient(MAP_SIZE / 2, MAP_SIZE / 2, MAP_SIZE * 0.28, MAP_SIZE / 2, MAP_SIZE / 2, MAP_SIZE * 0.72);
    vignette.addColorStop(0, 'rgba(92, 66, 38, 0)');
    vignette.addColorStop(1, 'rgba(92, 66, 38, 0.28)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);
  }

  private drawRoutes(ctx: CanvasRenderingContext2D): void {
    const toX = (x: number): number => ((x + WORLD.radius) / (WORLD.radius * 2)) * MAP_SIZE;
    const toY = (z: number): number => ((z + WORLD.radius) / (WORLD.radius * 2)) * MAP_SIZE;

    ctx.save();
    // creek ribbon
    ctx.strokeStyle = 'rgba(74, 174, 168, 0.72)';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    CREEK.forEach((p, i) => {
      if (i === 0) ctx.moveTo(toX(p.x), toY(p.z));
      else ctx.lineTo(toX(p.x), toY(p.z));
    });
    ctx.stroke();

    // country lanes
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(150, 111, 70, 0.62)';
    ctx.lineWidth = 1.35;
    for (const road of ROADS) {
      ctx.beginPath();
      road.points.forEach((p, i) => {
        if (i === 0) ctx.moveTo(toX(p.x), toY(p.z));
        else ctx.lineTo(toX(p.x), toY(p.z));
      });
      ctx.stroke();
    }

    // half-submerged sea railway
    ctx.setLineDash([7, 3]);
    ctx.strokeStyle = 'rgba(78, 104, 114, 0.76)';
    ctx.lineWidth = 1.55;
    ctx.beginPath();
    RAILWAY_POINTS.forEach((p, i) => {
      if (i === 0) ctx.moveTo(toX(p.x), toY(p.z));
      else ctx.lineTo(toX(p.x), toY(p.z));
    });
    ctx.stroke();
    ctx.setLineDash([]);
    for (const p of RAILWAY_POINTS) {
      ctx.fillStyle = 'rgba(250, 243, 220, 0.9)';
      ctx.fillRect(toX(p.x) - 1.2, toY(p.z) - 1.2, 2.4, 2.4);
    }

    // the floating sky island gets a pale cloud-ring on the open sea
    const skySpot = FAST_TRAVEL_SPOTS.find((spot) => spot.skyIsland);
    if (skySpot) {
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = 'rgba(226, 244, 218, 0.72)';
      ctx.strokeStyle = 'rgba(112, 82, 48, 0.32)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.ellipse(toX(skySpot.x), toY(skySpot.z), 20, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // v1.3 Windisle Town: a tiny illustrated plaza + roofs on the chart
    const townX = toX(TOWN_LAYOUT.plaza.x);
    const townY = toY(TOWN_LAYOUT.plaza.z);
    ctx.save();
    ctx.fillStyle = 'rgba(246, 228, 190, 0.82)';
    ctx.strokeStyle = 'rgba(132, 88, 54, 0.62)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(townX, townY, 4.4, 3.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(190, 78, 62, 0.82)';
    for (const [dx, dy] of [
      [-2.4, -0.8],
      [0.4, -1.2],
      [2.2, 0.6],
    ] as [number, number][]) {
      ctx.beginPath();
      ctx.moveTo(townX + dx - 1.6, townY + dy + 0.8);
      ctx.lineTo(townX + dx, townY + dy - 0.8);
      ctx.lineTo(townX + dx + 1.6, townY + dy + 0.8);
      ctx.closePath();
      ctx.fill();
    }
    // small clock tower needle
    ctx.fillStyle = 'rgba(74, 102, 106, 0.9)';
    ctx.fillRect(townX + 0.2, townY - 5.2, 1.5, 4.4);
    ctx.restore();

    // landmark ink dots
    for (const spot of FAST_TRAVEL_SPOTS) {
      const x = toX(spot.x);
      const y = toY(spot.z);
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(150, 54, 42, 0.75)';
      ctx.fill();
    }

    ctx.restore();
  }

  private drawFrame(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    const margin = 13;
    ctx.strokeStyle = 'rgba(112, 82, 48, 0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(margin, margin, MAP_SIZE - margin * 2, MAP_SIZE - margin * 2);
    ctx.strokeStyle = 'rgba(112, 82, 48, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(margin + 5, margin + 5, MAP_SIZE - (margin + 5) * 2, MAP_SIZE - (margin + 5) * 2);
    // hand-drawn title seal
    ctx.fillStyle = 'rgba(112, 82, 48, 0.55)';
    ctx.font = '600 15px "Songti SC", "STSong", serif';
    ctx.textAlign = 'left';
    ctx.fillText('晴 风 列 岛', 28, 42);
    ctx.font = '10px "Songti SC", "STSong", serif';
    ctx.fillStyle = 'rgba(112, 82, 48, 0.4)';
    ctx.fillText('ISLES OF THE CLEAR WIND', 28, 57);
    ctx.restore();
  }
}
