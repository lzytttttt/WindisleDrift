import type { QualityLevel } from '../core/types';
import { DEFAULT_UNLOCKED_LANDMARKS } from '../config/v04Config';
import { NPC_RESIDENTS } from '../config/v06Config';

/**
 * v0.6 local persistence. v0.2 ~ v0.5 keys are migrated automatically and kept
 * in place so an older build can still be opened without losing the journey.
 */
export interface SaveDataV06 {
  version: 6;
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

  // v0.6 painterly art
  paperGrain: number;
  metNpcs: string[];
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
  paperGrain?: number;
  metNpcs?: unknown;
}

const STORAGE_KEY = 'windisle_drift_save_v06';
const LEGACY_V05_KEY = 'windisle_drift_save_v05';
const LEGACY_V04_KEY = 'windisle_drift_save_v04';
const LEGACY_V03_KEY = 'windisle_drift_save_v03';
const LEGACY_V02_KEY = 'windisle_drift_save_v02';
const KNOWN_NPC_IDS: ReadonlySet<string> = new Set(NPC_RESIDENTS.map((resident) => resident.id));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function defaultQuality(): QualityLevel {
  if (typeof window === 'undefined') return 'high';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  if (!coarse) return 'high';
  return Math.min(window.innerWidth, window.innerHeight) < 820 ? 'low' : 'medium';
}

export function defaultSaveData(): SaveDataV06 {
  return {
    version: 6,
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
    paperGrain: 0.09,
    metNpcs: [],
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
 * snapshot. v0.2 ~ v0.5 data is migrated losslessly into v0.6.
 */
export class SaveManager {
  readonly data: SaveDataV06;
  private timer: number | null = null;
  private dirty = false;

  constructor() {
    this.data = this.read();
    window.addEventListener('pagehide', () => this.flush());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flush();
    });
  }

  private normalize(parsed: LegacySave, base: SaveDataV06): SaveDataV06 {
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
      paperGrain:
        typeof parsed.paperGrain === 'number' && Number.isFinite(parsed.paperGrain)
          ? Math.min(0.18, Math.max(0, parsed.paperGrain))
          : base.paperGrain,
      metNpcs: unique(
        (Array.isArray(parsed.metNpcs) ? (parsed.metNpcs as unknown[]).map(String) : []).filter(
          (id) => KNOWN_NPC_IDS.has(id),
        ),
      ),
    };
  }

  private applySettings(
    parsed: LegacySave,
    target: SaveDataV06,
    base: SaveDataV06,
  ): SaveDataV06 {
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

  private readJson(key: string): unknown {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as unknown) : null;
    } catch {
      return null;
    }
  }

  private read(): SaveDataV06 {
    const base = defaultSaveData();
    const current = this.readJson(STORAGE_KEY);
    if (isRecord(current) && current.version === 6) {
      try {
        const normalized = this.applySettings(
          current as LegacySave,
          this.normalize(current as LegacySave, base),
          base,
        );
        // Repair malformed / out-of-range fields so the next boot is clean too.
        this.persist(normalized);
        return normalized;
      } catch (error) {
        console.warn('[Windisle Drift] v0.6 save is malformed, checking legacy keys', error);
      }
    }

    const legacyKeys: { key: string; version: number; label: string }[] = [
      { key: LEGACY_V05_KEY, version: 5, label: 'v0.5' },
      { key: LEGACY_V04_KEY, version: 4, label: 'v0.4' },
      { key: LEGACY_V03_KEY, version: 3, label: 'v0.3' },
      { key: LEGACY_V02_KEY, version: 2, label: 'v0.2' },
    ];
    for (const entry of legacyKeys) {
      const legacy = this.readJson(entry.key);
      if (!isRecord(legacy) || legacy.version !== entry.version) continue;
      try {
        const migrated = this.applySettings(
          legacy as LegacySave,
          this.normalize(legacy as LegacySave, base),
          base,
        );
        this.persist(migrated);
        console.info(`[Windisle Drift] ${entry.label} save migrated to v0.6`);
        return migrated;
      } catch (error) {
        console.warn(`[Windisle Drift] ${entry.label} save is malformed, skipping`, error);
      }
    }
    return base;
  }

  private persist(data: SaveDataV06): void {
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
      this.data.metNpcs.length > 0 ||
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

  // ---- v0.6 painterly art ------------------------------------------------

  setPaperGrain(value: number): void {
    if (!Number.isFinite(value)) return;
    const next = Math.min(0.18, Math.max(0, value));
    if (this.data.paperGrain === next) return;
    this.data.paperGrain = next;
    this.schedule();
  }

  markNpcMet(id: string): boolean {
    if (!KNOWN_NPC_IDS.has(id)) return false;
    if (this.data.metNpcs.includes(id)) return false;
    this.data.metNpcs = [...this.data.metNpcs, id];
    this.schedule();
    return true;
  }

  hasMetNpc(id: string): boolean {
    return this.data.metNpcs.includes(id);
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
    const paperGrain = this.data.paperGrain;
    Object.assign(this.data, defaultSaveData(), {
      quality,
      musicEnabled,
      musicVolume,
      sfxVolume,
      weatherAuto,
      paperGrain,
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
      localStorage.removeItem(LEGACY_V05_KEY);
      localStorage.removeItem(LEGACY_V04_KEY);
      localStorage.removeItem(LEGACY_V03_KEY);
      localStorage.removeItem(LEGACY_V02_KEY);
    } catch {
      // ignore
    }
  }
}
