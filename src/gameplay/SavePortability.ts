import {
  SaveManager,
  validateImportedSaveShape,
  type SaveDataV10,
  type SaveImportResult,
} from '../utils/SaveManager';

export type { SaveImportResult };

/** Pretty, human-readable backup that round-trips through importSaveJson(). */
export function exportSaveJson(data: SaveDataV10): string {
  return JSON.stringify(data, null, 2);
}

export function saveFileName(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `windisle-drift-v1.0-${y}${m}${d}.json`;
}

/**
 * Strict import pipeline: parse → structural guard → lossless migration to v10.
 * The caller's live SaveManager is never touched; an error result leaves the
 * current memory snapshot exactly as it was.
 */
export function validateAndMigrateImportedSave(rawText: string): SaveImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText) as unknown;
  } catch {
    return { ok: false, message: '存档 JSON 解析失败 · 当前进度未改变' };
  }
  const invalid = validateImportedSaveShape(parsed);
  if (invalid) return { ok: false, message: `${invalid} · 当前进度未改变` };
  const data = SaveManager.migrateImportedSave(parsed);
  if (!data) return { ok: false, message: '存档迁移失败 · 当前进度未改变' };
  return { ok: true, message: '存档校验通过 · 可安全恢复', data };
}
