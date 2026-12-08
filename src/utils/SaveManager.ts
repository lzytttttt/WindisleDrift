import type { QualityLevel } from '../core/types';
import { DEFAULT_UNLOCKED_LANDMARKS } from '../config/v04Config';

/**
 * v0.5 local persistence. v0.2 / v0.3 / v0.4 keys are migrated automatically
 * and kept in place so an older build can still be opened without losing the
 * journey.
 */
export interface SaveDataV05 {
  version: 5;
  activatedBeacons: string[];
  collectedShards: number[];
  completedDeliveries: string[];
  activeDeliveryId: string | null;
  bellRungForQuest2: boolean;
  unlockedPaints: string[];
  currentPaintId: string;
  challengeBestTimes: Record<string, number>;
  unlockedPostcards: string[];
  sonarHornUnlocked: boolean;

  // v0.3 settings
  quality: QualityLevel;
  musicEnabled: boolean;
  musicVolume: number;
  sfxVolume: number;
  weatherAuto: boolean;

  // v0.4 world map
  visitedLandmarks: string[];

  // v0.5 onboarding + 100 % ceremony
  seenHints: string[];
  hundredPercentCelebrated: boolean;
}

interface LegacySave {
  version?: number;
  activatedBeacons?: unknown;
  collectedShards?: unknown;
  completedDeliveries?: unknown;
  activeDeliveryId?: unknown;
  bellRungForQuest2?: unknown;
  unlockedPaints?: unknown;
  currentPaintId?: unknown;
  challengeBestTimes?: unknown;
  unlockedPostcards?: unknown;
  sonarHornUnlocked?: unknown;
  visitedLandmarks?: unknown;
  seenHints?: unknown;
  hundredPercentCelebrated?: unknown;
  quality?: QualityLevel;
  musicEnabled?: boolean;
  musicVolume?: number;
  sfxVolume?: number;
  weatherAuto?: boolean;
}

const STORAGE_KEY = 'windisle_drift_save_v05';
const LEGACY_V04_KEY = 'windisle_drift_save_v04';
const LEGACY_V03_KEY = 'windisle_drift_save_v03';
const LEGACY_V02_KEY = 'windisle_drift_save_v02';

function defaultQuality(): QualityLevel {
  if (typeof window === 'undefined') return 'high';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  if (!coarse) return 'high';
  return Math.min(window.innerWidth, window.innerHeight) < 820 ? 'low' : 'medium';
}

export function defaultSaveData(): SaveDataV05 {
  return {
    version: 5,
    activatedBeacons: [],
    collectedShards: [],
    completedDeliveries: [],
    activeDeliveryId: null,
    bellRungForQuest2: false,
    unlockedPaints: ['classic'],
    currentPaintId: 'classic',
    challengeBestTimes: {},
    unlockedPostcards: [],
    sonarHornUnlocked: false,
    quality: defaultQuality(),
    musicEnabled: true,
    musicVolume: 0.55,
    sfxVolume: 0.72,
    weatherAuto: true,
    visitedLandmarks: [...DEFAULT_UNLOCKED_LANDMARKS],
    seenHints: [],
    hundredPercentCelebrated: false,
  };
}

function unique<T>(list: T[]): T[] {
  return [...new Set(list)];
}

function clamp01(value: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : fallback;
}

/**
 * Throttled localStorage writer + in-memory progress contract. Every gameplay
 * system writes through this class so a refresh always restores a consistent
 * snapshot. v0.2 / v0.3 / v0.4 data is migrated losslessly into v0.5.
 */
export class SaveManager {
  readonly data: SaveDataV05;
  private timer: number | null = null;
  private dirty = false;

  constructor() {
    this.data = this.read();
    window.addEventListener('pagehide', () => this.flush());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flush();
    });
  }

  private normalize(parsed: LegacySave, base: SaveDataV05): SaveDataV05 {
    return {
      ...base,
      activatedBeacons: unique(
        Array.isArray(parsed.activatedBeacons) ? parsed.activatedBeacons.map(String) : [],
      ),
      collectedShards: unique(
        Array.isArray(parsed.collectedShards)
          ? (parsed.collectedShards as unknown[]).filter((n): n is number => Number.isInteger(n))
          : [],
      ),
      completedDeliveries: unique(
        Array.isArray(parsed.completedDeliveries) ? (parsed.completedDeliveries as string[]) : [],
      ),
      activeDeliveryId: typeof parsed.activeDeliveryId === 'string' ? parsed.activeDeliveryId : null,
      bellRungForQuest2: parsed.bellRungForQuest2 === true,
      unlockedPaints: unique([
        'classic',
        ...(Array.isArray(parsed.unlockedPaints) ? (parsed.unlockedPaints as string[]) : []),
      ]),
      currentPaintId: typeof parsed.currentPaintId === 'string' ? parsed.currentPaintId : 'classic',
      challengeBestTimes:
        parsed.challengeBestTimes && typeof parsed.challengeBestTimes === 'object'
          ? (parsed.challengeBestTimes as Record<string, number>)
          : {},
      unlockedPostcards: unique(
        Array.isArray(parsed.unlockedPostcards) ? (parsed.unlockedPostcards as string[]) : [],
      ),
      sonarHornUnlocked: parsed.sonarHornUnlocked === true,
      visitedLandmarks: unique([
        ...DEFAULT_UNLOCKED_LANDMARKS,
        ...(Array.isArray(parsed.visitedLandmarks) ? (parsed.visitedLandmarks as string[]) : []),
      ]),
      seenHints: unique(
        Array.isArray(parsed.seenHints) ? (parsed.seenHints as string[]) : [],
      ),
      hundredPercentCelebrated: parsed.hundredPercentCelebrated === true,
    };
  }

  private applySettings(
    parsed: LegacySave,
    target: SaveDataV05,
    base: SaveDataV05,
  ): SaveDataV05 {
    target.quality =
      parsed.quality === 'low' || parsed.quality === 'medium' || parsed.quality === 'high'
        ? parsed.quality
        : base.quality;
    target.musicEnabled = parsed.musicEnabled !== false;
    target.musicVolume = clamp01(parsed.musicVolume ?? base.musicVolume, base.musicVolume);
    target.sfxVolume = clamp01(parsed.sfxVolume ?? base.sfxVolume, base.sfxVolume);
    target.weatherAuto = parsed.weatherAuto !== false;
    return target;
  }

  private read(): SaveDataV05 {
    const base = defaultSaveData();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SaveDataV05>;
        if (parsed.version === 5) {
          return this.applySettings(parsed as LegacySave, this.normalize(parsed as LegacySave, base), base);
        }
      }

      // v0.4 -> v0.5
      const v4Raw = localStorage.getItem(LEGACY_V04_KEY);
      if (v4Raw) {
        const legacy = JSON.parse(v4Raw) as LegacySave;
        if (legacy.version === 4) {
          const migrated = this.applySettings(legacy, this.normalize(legacy, base), base);
          this.persist(migrated);
          console.info('[Windisle Drift] v0.4 save migrated to v0.5');
          return migrated;
        }
      }

      // v0.3 -> v0.5
      const v3Raw = localStorage.getItem(LEGACY_V03_KEY);
      if (v3Raw) {
        const legacy = JSON.parse(v3Raw) as LegacySave;
        if (legacy.version === 3) {
          const migrated = this.applySettings(legacy, this.normalize(legacy, base), base);
          this.persist(migrated);
          console.info('[Windisle Drift] v0.3 save migrated to v0.5');
          return migrated;
        }
      }

      // v0.2 -> v0.5
      const v2Raw = localStorage.getItem(LEGACY_V02_KEY);
      if (v2Raw) {
        const legacy = JSON.parse(v2Raw) as LegacySave;
        if (legacy.version === 2) {
          const migrated = this.applySettings(legacy, this.normalize(legacy, base), base);
          this.persist(migrated);
          console.info('[Windisle Drift] v0.2 save migrated to v0.5');
          return migrated;
        }
      }
    } catch {
      // corrupted save: fall back to a fresh journey
    }
    return base;
  }

  private persist(data: SaveDataV05): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // private browsing: keep in memory
    }
  }

  private schedule(): void {
    this.dirty = true;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), 240);
  }

  flush(): void {
    if (!this.dirty) return;
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.dirty = false;
    this.persist(this.data);
  }

  get hasProgress(): boolean {
    return (
      this.data.activatedBeacons.length > 0 ||
      this.data.collectedShards.length > 0 ||
      this.data.completedDeliveries.length > 0 ||
      this.data.unlockedPostcards.length > 0 ||
      Object.keys(this.data.challengeBestTimes).length > 0 ||
      this.data.visitedLandmarks.length > DEFAULT_UNLOCKED_LANDMARKS.length
    );
  }

  markBeacon(id: number): void {
    const key = String(id);
    if (this.data.activatedBeacons.includes(key)) return;
    this.data.activatedBeacons = [...this.data.activatedBeacons, key];
    this.schedule();
  }

  markShard(id: number): void {
    if (this.data.collectedShards.includes(id)) return;
    this.data.collectedShards = [...this.data.collectedShards, id];
    this.schedule();
  }

  markLandmark(id: string): boolean {
    if (this.data.visitedLandmarks.includes(id)) return false;
    this.data.visitedLandmarks = [...this.data.visitedLandmarks, id];
    this.schedule();
    return true;
  }

  isLandmarkVisited(id: string): boolean {
    return this.data.visitedLandmarks.includes(id);
  }

  setActiveDelivery(id: string | null): void {
    this.data.activeDeliveryId = id;
    this.schedule();
  }

  completeDelivery(id: string): void {
    if (!this.data.completedDeliveries.includes(id)) {
      this.data.completedDeliveries = [...this.data.completedDeliveries, id];
    }
    if (this.data.activeDeliveryId === id) this.data.activeDeliveryId = null;
    this.schedule();
  }

  setBellRung(value: boolean): void {
    this.data.bellRungForQuest2 = value;
    this.schedule();
  }

  unlockPaint(id: string): void {
    if (this.data.unlockedPaints.includes(id)) return;
    this.data.unlockedPaints = [...this.data.unlockedPaints, id];
    this.schedule();
  }

  setCurrentPaint(id: string): void {
    this.data.currentPaintId = id;
    this.schedule();
  }

  recordChallengeTime(id: string, seconds: number): boolean {
    const previous = this.data.challengeBestTimes[id];
    const isBest = previous === undefined || seconds < previous;
    if (isBest) {
      this.data.challengeBestTimes = { ...this.data.challengeBestTimes, [id]: seconds };
      this.schedule();
    }
    return isBest;
  }

  unlockPostcard(id: string): void {
    if (this.data.unlockedPostcards.includes(id)) return;
    this.data.unlockedPostcards = [...this.data.unlockedPostcards, id];
    this.schedule();
  }

  unlockSonar(): void {
    if (this.data.sonarHornUnlocked) return;
    this.data.sonarHornUnlocked = true;
    this.schedule();
  }

  // ---- v0.3 settings -----------------------------------------------------

  setQuality(quality: QualityLevel): void {
    if (this.data.quality === quality) return;
    this.data.quality = quality;
    this.schedule();
  }

  setMusicEnabled(enabled: boolean): void {
    this.data.musicEnabled = enabled;
    this.schedule();
  }

  setMusicVolume(volume: number): void {
    this.data.musicVolume = clamp01(volume, 0.55);
    this.schedule();
  }

  setSfxVolume(volume: number): void {
    this.data.sfxVolume = clamp01(volume, 0.72);
    this.schedule();
  }

  setWeatherAuto(enabled: boolean): void {
    this.data.weatherAuto = enabled;
    this.schedule();
  }

  // ---- v0.5 onboarding + ceremony ---------------------------------------

  hasSeenHint(id: string): boolean {
    return this.data.seenHints.includes(id);
  }

  markHintSeen(id: string): void {
    if (this.data.seenHints.includes(id)) return;
    this.data.seenHints = [...this.data.seenHints, id];
    this.schedule();
  }

  markHundredPercentCelebrated(): void {
    if (this.data.hundredPercentCelebrated) return;
    this.data.hundredPercentCelebrated = true;
    this.schedule();
  }

  /** Title-screen "start over": clear journey progress, keep quality/audio. */
  resetJourney(): void {
    const quality = this.data.quality;
    const musicEnabled = this.data.musicEnabled;
    const musicVolume = this.data.musicVolume;
    const sfxVolume = this.data.sfxVolume;
    const weatherAuto = this.data.weatherAuto;
    Object.assign(this.data, defaultSaveData(), {
      quality,
      musicEnabled,
      musicVolume,
      sfxVolume,
      weatherAuto,
    });
    this.dirty = true;
    this.flush();
  }

  reset(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    this.dirty = false;
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LEGACY_V04_KEY);
      localStorage.removeItem(LEGACY_V03_KEY);
      localStorage.removeItem(LEGACY_V02_KEY);
    } catch {
      // ignore
    }
  }
}
