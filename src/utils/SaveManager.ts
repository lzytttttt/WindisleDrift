/**
 * v0.2 local persistence. The payload is intentionally tiny and versioned so a
 * future v0.3 can migrate it without touching the world systems.
 */
export interface SaveDataV02 {
  version: 2;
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
}

const STORAGE_KEY = 'windisle_drift_save_v02';

export function defaultSaveData(): SaveDataV02 {
  return {
    version: 2,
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
  };
}

function unique<T>(list: T[]): T[] {
  return [...new Set(list)];
}

/**
 * Throttled localStorage writer + in-memory progress contract. Every gameplay
 * system writes through this class so a refresh always restores a consistent
 * snapshot.
 */
export class SaveManager {
  readonly data: SaveDataV02;
  private timer: number | null = null;
  private dirty = false;

  constructor() {
    this.data = this.read();
    window.addEventListener('pagehide', () => this.flush());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flush();
    });
  }

  private read(): SaveDataV02 {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultSaveData();
      const parsed = JSON.parse(raw) as Partial<SaveDataV02>;
      if (parsed.version !== 2) return defaultSaveData();
      const base = defaultSaveData();
      return {
        ...base,
        ...parsed,
        activatedBeacons: unique(Array.isArray(parsed.activatedBeacons) ? parsed.activatedBeacons.map(String) : []),
        collectedShards: unique(Array.isArray(parsed.collectedShards) ? parsed.collectedShards.filter((n) => Number.isInteger(n)) : []),
        completedDeliveries: unique(Array.isArray(parsed.completedDeliveries) ? parsed.completedDeliveries : []),
        unlockedPaints: unique(['classic', ...(Array.isArray(parsed.unlockedPaints) ? parsed.unlockedPaints : [])]),
        unlockedPostcards: unique(Array.isArray(parsed.unlockedPostcards) ? parsed.unlockedPostcards : []),
        challengeBestTimes: parsed.challengeBestTimes && typeof parsed.challengeBestTimes === 'object' ? parsed.challengeBestTimes : {},
      };
    } catch {
      return defaultSaveData();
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
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // private browsing / quota: keep the in-memory journey alive
    }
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

  reset(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    this.dirty = false;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}
