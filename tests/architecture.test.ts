import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PURE_SYSTEMS = [
  'FarmSystem.ts',
  'FishingSystem.ts',
  'DecorSystem.ts',
  'CookingSystem.ts',
  'BuffSystem.ts',
  'BottleQuestSystem.ts',
  'HomesteadSynergySystem.ts',
  'MarketSpecialOrderSystem.ts',
];

describe('v0.9 architecture red lines', () => {
  it('keeps the v0.9 gameplay systems free of three / window / document', () => {
    for (const file of PURE_SYSTEMS) {
      const source = readFileSync(resolve('src/gameplay', file), 'utf8');
      expect(source, file).not.toMatch(/from\s+['"]three['"]/);
      expect(source, file).not.toMatch(/\bwindow\./);
      expect(source, file).not.toMatch(/\bdocument\./);
    }
  });

  it('keeps UICoordinator under the 650-line budget', () => {
    const source = readFileSync(resolve('src/coordinators/UICoordinator.ts'), 'utf8');
    const lines = source.split(/\r?\n/).length;
    expect(lines).toBeLessThanOrEqual(650);
  });

  it('keeps SaveManager the single v0.9 storage key authority', () => {
    const save = readFileSync(resolve('src/utils/SaveManager.ts'), 'utf8');
    expect(save).toContain("'windisle_drift_save_v09'");
    expect(save).toContain("'windisle_drift_save_v08'");
    expect(save).toContain('migrated to v0.9');
  });
});
