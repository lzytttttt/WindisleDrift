import type { EventBus } from '../core/EventBus';
import type { RegionId, TimeOfDay, VehicleMode, VehicleState, WeatherType } from '../core/types';
import { REGION_LABEL, REGION_POETIC, TIME_LABEL, WEATHER_LABEL } from '../core/utils';

const TIME_ICON: Record<TimeOfDay, string> = {
  DAWN: '◐',
  NOON: '☀',
  GOLDEN: '◑',
  NIGHT: '☾',
};

const MODE_ICON: Record<VehicleMode, string> = {
  LAND: '⛰',
  SHALLOW_WADE: '≈',
  WATER_FLOAT: '⛵',
  GLIDING: '🪁',
};

const MODE_TEXT: Record<VehicleMode, string> = {
  LAND: '陆地',
  SHALLOW_WADE: '涉水',
  WATER_FLOAT: '航行',
  GLIDING: '滑翔',
};

const WEATHER_ICON: Record<WeatherType, string> = {
  CLEAR: '☀',
  SUNSHOWER: '☂',
  MISTY: '☁',
  AURORA: '✧',
};

const COMPASS_LABELS: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };

/**
 * Minimal diegetic HUD: hairline compass, poetic region name, beacon compass,
 * mode/speed readout and a restrained key legend. H hides everything.
 */
export class HudOverlay {
  readonly root: HTMLElement;
  private compassInner: HTMLElement;
  private regionName: HTMLElement;
  private regionToast: HTMLElement;
  private poetic: HTMLElement;
  private speedValue: HTMLElement;
  private modeValue: HTMLElement;
  private timeValue: HTMLElement;
  private beaconCount: HTMLElement;
  private beaconDot: HTMLElement;
  private hint: HTMLElement;
  private boostRing: HTMLElement;
  private hintTimer = 0;
  private toastTimer = 0;
  private farmDayEl: HTMLElement | null = null;
  private farmCoinsEl: HTMLElement | null = null;
  private farmForecastEl: HTMLElement | null = null;
  private farmMarketEl: HTMLElement | null = null;
  private regionId: RegionId = 'BUS_STOP_MEADOW';
  private hidden = false;
  private cinematicHidden = false;
  private mode: VehicleMode = 'LAND';
  private compassWidth = 420;
  private pxPerDegree = 1.7;
  private beaconX = 0;
  private beaconZ = 0;
  private beaconName = '';
  private beaconDistance = 0;
  private legendOpen = false;
  private events: EventBus;

  constructor(events: EventBus) {
    this.events = events;
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="compass">
          <div class="compass-strip"></div>
          <div class="compass-needle"></div>
          <div class="compass-beacon" title="最近的风铃"><span>✦</span></div>
          <div class="compass-region"><span class="region-name">晴风车站</span></div>
        </div>
        <div class="region-toast">
          <div class="toast-line"></div>
          <div class="toast-name"></div>
          <div class="toast-poetic"></div>
        </div>
      </div>
      <div class="hud-left">
        <div class="status-pill">
          <span class="mode-icon">⛰</span>
          <span class="mode-text">陆地</span>
          <span class="status-divider"></span>
          <span class="speed"><b>0</b><small>km/h</small></span>
          <span class="status-divider"></span>
          <span class="time-icon">☀</span>
          <span class="time-text">晴昼</span>
          <span class="status-divider"></span>
          <span class="weather-icon">☀</span>
          <span class="weather-text">晴朗</span>
        </div>
        <div class="beacon-pill"><span class="beacon-star">✦</span><span class="beacon-count">0 / 12</span><span class="beacon-label">风铃</span></div>
        <div class="farm-day-pill" title="晴风历法"><span class="farm-day-label">第 1 天</span><span class="farm-pill-divider"></span><span class="farm-coin-label">🍃 150</span><span class="farm-market-label"></span><span class="farm-forecast-label"></span></div>
        <button class="hud-homestead-btn" type="button" title="打开庄园手札 · 看看小穗和风土">
          <span class="hh-icon">🌱</span>
          <span class="hh-copy"><b class="hh-title">小穗 Lv.1 · 雀跃</b><small class="hh-sub">庄园 Lv.1 · 新芽邻人</small></span>
          <kbd>J</kbd>
        </button>
        <button class="hud-dungeon-btn" type="button" title="打开回廊手记 · 沉眠回廊">
          <span class="hd-icon">◈</span>
          <span class="hd-copy"><b class="hd-title">沉眠回廊</b><small class="hd-sub">星潮砂 0 · 遗珍 0/6</small></span>
          <kbd>K</kbd>
        </button>
        <div class="boost-ring" title="顺风加速槽"><span>风</span></div>
      </div>
      <div class="hud-right">
        <div class="hud-buff" hidden><span class="hud-buff-icon">🍲</span><div><b></b><small></small></div></div>
        <button class="hud-map-btn" type="button"><span>地图</span><kbd>Tab</kbd></button>
        <button class="legend-toggle" type="button">按键</button>
        <div class="autopilot-route">
          <span class="ap-dot"></span>
          <span class="ap-name">大陆风景环线</span>
          <button type="button" class="ap-switch">切换路线</button>
        </div>
        <div class="legend">
          <div><kbd>W A S D</kbd><span>驾驶</span></div>
          <div><kbd>Shift</kbd><span>顺风加速</span></div>
          <div><kbd>Space</kbd><span>漂移 / 跃浪 / 展翼</span></div>
          <div><kbd>E</kbd><span>汽笛 / 共鸣</span></div>
          <div><kbd>F</kbd><span>交谈 / 敲钟 / 邮筒 / 农庄 / 回廊</span></div>
          <div><kbd>0 ~ 4</kbd><span>农艺工具（农庄内）</span></div>
          <div><kbd>G</kbd><span>旅行手账</span></div>
          <div><kbd>J</kbd><span>庄园手札</span></div>
          <div><kbd>K</kbd><span>回廊手记</span></div>
          <div><kbd>C</kbd><span>切换视角</span></div>
          <div><kbd>R</kbd><span>安全复位</span></div>
          <div><kbd>T</kbd><span>时段流转</span></div>
          <div><kbd>Y</kbd><span>天气流转</span></div>
          <div><kbd>N</kbd><span>背景音乐</span></div>
          <div><kbd>P</kbd><span>拍照模式</span></div>
          <div><kbd>Tab</kbd><span>手绘世界地图</span></div>
          <div><kbd>B</kbd><span>篝火露营</span></div>
          <div><kbd>U</kbd><span>风景自动巡游</span></div>
          <div><kbd>H</kbd><span>隐藏界面</span></div>
          <div><kbd>M</kbd><span>静音</span></div>
          <div><kbd>~</kbd><span>调试面板</span></div>
        </div>
      </div>
      <div class="center-hint"></div>
      <div class="beacon-near-hint"><kbd>E</kbd><span>鸣笛与风铃共鸣</span></div>
      <div class="hud-footer">
        <span class="footer-title">风屿晴航</span>
        <span class="footer-sub">WINDISLE DRIFT</span>
      </div>
      <div class="photo-hint">P · 拍照模式</div>
    `;

    const strip = this.root.querySelector('.compass-strip') as HTMLElement;
    this.compassInner = strip;
    this.compassInner.style.width = `${this.pxPerDegree * 1080}px`;
    const frag = document.createElement('div');
    frag.className = 'ticks';
    for (let angle = -360; angle <= 720; angle += 15) {
      const tick = document.createElement('i');
      const norm = ((angle % 360) + 360) % 360;
      const isMajor = norm % 90 === 0;
      tick.className = isMajor ? 'tick major' : 'tick';
      tick.style.left = `${(angle + 360) * this.pxPerDegree}px`;
      if (isMajor) {
        tick.dataset.label = COMPASS_LABELS[norm] ?? '';
      }
      frag.appendChild(tick);
    }
    this.compassInner.appendChild(frag);

    this.regionName = this.root.querySelector('.region-name') as HTMLElement;
    this.regionToast = this.root.querySelector('.region-toast') as HTMLElement;
    this.poetic = this.root.querySelector('.toast-poetic') as HTMLElement;
    this.speedValue = this.root.querySelector('.speed b') as HTMLElement;
    this.modeValue = this.root.querySelector('.mode-text') as HTMLElement;
    this.timeValue = this.root.querySelector('.time-text') as HTMLElement;
    this.beaconCount = this.root.querySelector('.beacon-count') as HTMLElement;
    this.beaconDot = this.root.querySelector('.compass-beacon') as HTMLElement;
    this.hint = this.root.querySelector('.center-hint') as HTMLElement;
    this.boostRing = this.root.querySelector('.boost-ring') as HTMLElement;
    const modeIcon = this.root.querySelector('.mode-icon') as HTMLElement;
    const timeIcon = this.root.querySelector('.time-icon') as HTMLElement;
    this.modeIconEl = modeIcon;
    this.timeIconEl = timeIcon;
    this.weatherIconEl = this.root.querySelector('.weather-icon') as HTMLElement;
    this.weatherTextEl = this.root.querySelector('.weather-text') as HTMLElement;
    this.farmDayEl = this.root.querySelector('.farm-day-label') as HTMLElement;
    this.farmCoinsEl = this.root.querySelector('.farm-coin-label') as HTMLElement;
    this.farmForecastEl = this.root.querySelector('.farm-forecast-label') as HTMLElement;
    this.farmMarketEl = this.root.querySelector('.farm-market-label') as HTMLElement;

    const toggle = this.root.querySelector('.legend-toggle') as HTMLButtonElement;
    const legend = this.root.querySelector('.legend') as HTMLElement;
    toggle.addEventListener('click', () => {
      this.legendOpen = !this.legendOpen;
      legend.classList.toggle('open', this.legendOpen);
      toggle.textContent = this.legendOpen ? '收起' : '按键';
    });
    const mapButton = this.root.querySelector('.hud-map-btn') as HTMLButtonElement;
    this.mapButton = mapButton;
    mapButton.addEventListener('click', () => this.mapHandler?.());
    (this.root.querySelector('.ap-switch') as HTMLButtonElement).addEventListener('click', () =>
      this.autopilotRouteHandler?.(),
    );
    (this.root.querySelector('.hud-homestead-btn') as HTMLButtonElement | null)?.addEventListener(
      'click',
      () => this.homesteadHandler?.(),
    );
    (this.root.querySelector('.hud-dungeon-btn') as HTMLButtonElement | null)?.addEventListener(
      'click',
      () => this.dungeonHandler?.(),
    );

    this.bindEvents();
    document.getElementById('ui-root')?.appendChild(this.root);
  }

  private modeIconEl: HTMLElement;
  private timeIconEl: HTMLElement;
  private weatherIconEl: HTMLElement;
  private weatherTextEl: HTMLElement;
  private titleMode = false;
  private mapHandler: (() => void) | null = null;
  private autopilotRouteHandler: (() => void) | null = null;
  private homesteadHandler: (() => void) | null = null;
  private dungeonHandler: (() => void) | null = null;
  readonly mapButton: HTMLButtonElement;

  onMapRequest(handler: () => void): void {
    this.mapHandler = handler;
  }

  onAutopilotRouteRequest(handler: () => void): void {
    this.autopilotRouteHandler = handler;
  }

  onHomesteadRequest(handler: () => void): void {
    this.homesteadHandler = handler;
  }

  onDungeonRequest(handler: () => void): void {
    this.dungeonHandler = handler;
  }

  /** v1.5: 回廊全屏层（入场/探索/结算/手记）打开时暂时隐藏世界 HUD。 */
  setDungeonMode(active: boolean): void {
    this.root.classList.toggle('dungeon-open', active);
    this.root.style.display = active ? 'none' : '';
  }

  /** v1.5: HUD 常驻回廊入口；有活动远征时改为显示所在层与灯焰。 */
  setDungeonStatus(
    sand: number,
    relicCount: number,
    loreCount: number,
    active: { floorIndex: number; lantern: number; lanternMax: number } | null,
  ): void {
    const button = this.root.querySelector('.hud-dungeon-btn') as HTMLElement | null;
    const titleEl = this.root.querySelector('.hd-title') as HTMLElement | null;
    const subEl = this.root.querySelector('.hd-sub') as HTMLElement | null;
    if (!button) return;
    button.classList.toggle('active-run', active !== null);
    if (active) {
      if (titleEl) titleEl.textContent = `远征中 · 第 ${active.floorIndex} 层`;
      if (subEl) subEl.textContent = `灯焰 ${active.lantern}/${active.lanternMax} · 点按继续`;
      button.title = `继续沉眠回廊远征 · 第 ${active.floorIndex} 层`;
    } else {
      if (titleEl) titleEl.textContent = '沉眠回廊';
      if (subEl) subEl.textContent = `星潮砂 ${sand} · 遗珍 ${relicCount}/6 · 回声 ${loreCount}/9`;
      button.title = '打开回廊手记 · 沉眠回廊';
    }
  }

  /** v1.4: HUD 上的常驻入口显示庄园等级 / 称号与小穗等级 / 心情。 */
  setHomesteadStatus(level: number, title: string, companionLevel: number, moodLabel: string): void {
    const titleEl = this.root.querySelector('.hh-title') as HTMLElement | null;
    const subEl = this.root.querySelector('.hh-sub') as HTMLElement | null;
    if (titleEl) titleEl.textContent = `小穗 Lv.${companionLevel} · ${moodLabel}`;
    if (subEl) subEl.textContent = `庄园 Lv.${level} · ${title}`;
  }

  setMapOpen(open: boolean): void {
    this.root.classList.toggle('worldmap-open', open);
  }

  private bindEvents(): void {
    this.events.on('region-changed', ({ region, name, poetic }) => {
      this.regionId = region;
      this.regionName.textContent = name;
      const toastName = this.root.querySelector('.toast-name') as HTMLElement;
      toastName.textContent = name;
      this.poetic.textContent = poetic;
      this.regionToast.classList.remove('show');
      void this.regionToast.offsetWidth;
      this.regionToast.classList.add('show');
      this.toastTimer = 5.2;
    });
    this.events.on('beacon-collected', ({ count, total, name }) => {
      this.beaconCount.textContent = `${count} / ${total}`;
      this.showHint(`风铃共鸣 · ${name}`, 2.6);
      this.root.classList.remove('beacon-flash');
      void this.root.offsetWidth;
      this.root.classList.add('beacon-flash');
    });
    this.events.on('beacons-complete', ({ total }) => {
      this.beaconCount.textContent = `${total} / ${total}`;
      this.showHint('星风庆典 · 十二座风铃同时歌唱', 9);
      this.root.classList.add('celebrate');
    });
    this.events.on('hint', ({ text, duration }) => this.showHint(text, duration));
    this.events.on('vehicle-mode', ({ mode }) => {
      this.mode = mode;
      this.modeValue.textContent = MODE_TEXT[mode];
      this.modeIconEl.textContent = MODE_ICON[mode];
    });
    this.events.on('time-changed', ({ time }) => {
      this.timeValue.textContent = TIME_LABEL[time];
      this.timeIconEl.textContent = TIME_ICON[time];
    });
    this.events.on('weather-changed', ({ weather }) => {
      this.weatherIconEl.textContent = WEATHER_ICON[weather];
      this.weatherTextEl.textContent = WEATHER_LABEL[weather];
    });
    this.events.on('beacon-near', ({ active, name }) => {
      const el = this.root.querySelector('.beacon-near-hint') as HTMLElement;
      el.style.opacity = active ? '1' : '0';
      if (active) (el.querySelector('span') as HTMLElement).textContent = `鸣笛与「${name}」共鸣`;
    });
    this.events.on('hud-hidden', ({ hidden }) => {
      this.hidden = hidden;
      this.root.classList.toggle('hidden', hidden);
    });
    this.events.on('photo-mode', ({ active }) => {
      this.root.classList.toggle('photo', active);
    });
    this.events.on('npc:dialogueStart', () => {
      this.root.classList.add('dialogue');
    });
    this.events.on('npc:dialogueEnd', () => {
      this.root.classList.remove('dialogue');
    });
    this.events.on('journal:toggle', ({ open }) => {
      this.root.classList.toggle('journal', open);
    });
    this.events.on('worldmap:toggle', ({ open }) => {
      this.root.classList.toggle('worldmap-open', open);
    });
    this.events.on('campfire:toggle', ({ active }) => {
      this.root.classList.toggle('campfire', active);
    });
    this.events.on('autopilot:toggle', ({ active }) => {
      this.root.classList.toggle('autopilot', active);
    });
    this.events.on('autopilot:route', ({ name }) => {
      (this.root.querySelector('.ap-name') as HTMLElement).textContent = name;
    });
  }

  showHint(text: string, duration: number): void {
    this.hint.textContent = text;
    this.hint.classList.add('show');
    this.hintTimer = duration;
  }

  setBeaconTarget(x: number, z: number, name: string, distance: number): void {
    this.beaconX = x;
    this.beaconZ = z;
    this.beaconName = name;
    this.beaconDistance = distance;
  }

  setBeaconProgress(count: number, total: number): void {
    this.beaconCount.textContent = `${count} / ${total}`;
  }

  /** v0.9: tiny HUD badge for the active campfire meal buff. */
  setBuff(label: string | null, detail = ''): void {
    const badge = this.root.querySelector('.hud-buff') as HTMLElement | null;
    if (!badge) return;
    badge.hidden = !label;
    if (!label) return;
    const title = badge.querySelector('b') as HTMLElement | null;
    const sub = badge.querySelector('small') as HTMLElement | null;
    if (title) title.textContent = label;
    if (sub) sub.textContent = detail;
    badge.title = detail ? `${label} · ${detail}` : label;
  }

  /** v0.7 calendar / wallet pill: day, wind coins and (optional) tomorrow's forecast. */
  setFarmStatus(day: number, coins: number, forecast: string, marketDay = false): void {
    if (this.farmDayEl) this.farmDayEl.textContent = `第 ${day} 天`;
    if (this.farmCoinsEl) this.farmCoinsEl.textContent = `🍃 ${coins}`;
    if (this.farmMarketEl) {
      this.farmMarketEl.textContent = marketDay ? '🎪 市集日' : '';
      this.farmMarketEl.classList.toggle('hidden', !marketDay);
    }
    if (this.farmForecastEl) {
      this.farmForecastEl.textContent = forecast ? `· 明日 ${forecast}` : '';
      this.farmForecastEl.classList.toggle('hidden', !forecast);
    }
  }

  update(dt: number, state: VehicleState): void {
    this.speedValue.textContent = String(Math.round(Math.abs(state.speed) * 3.6));
    if (state.mode !== this.mode) {
      this.mode = state.mode;
      this.modeValue.textContent = MODE_TEXT[state.mode];
      this.modeIconEl.textContent = MODE_ICON[state.mode];
    }

    const boostPct = Math.max(0, Math.min(100, (state.boost / Math.max(1, state.boostCapacity)) * 100));
    this.boostRing.style.setProperty('--boost', boostPct.toFixed(1));
    this.boostRing.classList.toggle('idle', boostPct >= 99.4 && !state.isBoosting);
    this.boostRing.classList.toggle('active', state.isBoosting || state.miniTurbo > 0);

    // Compass bearing: heading 0 faces +Z (south), north is -Z.
    const bearing = ((Math.atan2(Math.sin(state.heading), -Math.cos(state.heading)) * 180) / Math.PI + 360) % 360;
    const offset = this.compassWidth / 2 - (bearing + 360) * this.pxPerDegree;
    this.compassInner.style.transform = `translateX(${offset}px)`;

    if (this.beaconX !== 0 || this.beaconZ !== 0) {
      const dx = this.beaconX - state.position.x;
      const dz = this.beaconZ - state.position.z;
      const beaconBearing = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
      let rel = beaconBearing - bearing;
      while (rel > 180) rel -= 360;
      while (rel < -180) rel += 360;
      const px = this.compassWidth / 2 + rel * this.pxPerDegree;
      const clamped = Math.max(16, Math.min(this.compassWidth - 16, px));
      this.beaconDot.style.transform = `translateX(${clamped - this.compassWidth / 2}px)`;
      this.beaconDot.style.opacity = this.beaconDistance < 220 ? '1' : '0';
      this.beaconDot.title = `${this.beaconName} · ${Math.round(this.beaconDistance)}m`;
    } else {
      this.beaconDot.style.opacity = '0';
    }

    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.hint.classList.remove('show');
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.regionToast.classList.remove('show');
    }
  }

  toggleHidden(): boolean {
    this.hidden = !this.hidden;
    this.applyHidden();
    this.events.emit('hud-hidden', { hidden: this.hidden });
    return this.hidden;
  }

  /** Temporary HUD hiding for the sunset tour; restores the player's choice. */
  setCinematicHidden(active: boolean): void {
    this.cinematicHidden = active;
    this.applyHidden();
  }

  private applyHidden(): void {
    this.root.classList.toggle('hidden', this.hidden || this.cinematicHidden);
  }

  setTitleMode(active: boolean): void {
    this.titleMode = active;
    this.root.classList.toggle('title', active);
  }

  get isTitleMode(): boolean {
    return this.titleMode;
  }

  setRegionLabel(region: RegionId): void {
    this.regionName.textContent = REGION_LABEL[region];
    this.regionId = region;
  }

  get currentRegion(): RegionId {
    return this.regionId;
  }

  get poeticLine(): string {
    return REGION_POETIC[this.regionId];
  }
}
