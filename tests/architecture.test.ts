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
  'OnboardingSystem.ts',
  'SavePortability.ts',
];

const DISPOSABLE_BUILDERS = [
  'FarmBuilder.ts',
  'DecorBuilder.ts',
  'LandmarksBuilder.ts',
  'CropRenderer.ts',
  'FishingRodRenderer.ts',
  'EdgeClutterBuilder.ts',
];

const ALL_BUILDERS_AND_RENDERERS = [
  ...DISPOSABLE_BUILDERS,
  'TerrainMeshBuilder.ts',
  'SkyIslandBuilder.ts',
  'SceneDetailsBuilder.ts',
];

describe('v1.0 architecture red lines', () => {
  it('keeps the gameplay systems free of three / window / document', () => {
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

  it('gives every world Builder/Renderer a dispose() method', () => {
    for (const file of ALL_BUILDERS_AND_RENDERERS) {
      const source = readFileSync(resolve('src/world', file), 'utf8');
      expect(source, file).toMatch(/\bdispose\s*\(\s*\)\s*:\s*void/);
    }
    for (const file of DISPOSABLE_BUILDERS) {
      const source = readFileSync(resolve('src/world', file), 'utf8');
      expect(source, file).toMatch(/\bdisposed\b/);
    }
    const finale = readFileSync(
      resolve('src/coordinators/FinaleTourController.ts'),
      'utf8',
    );
    expect(finale).toMatch(/\bdispose\s*\(\s*\)\s*:\s*void/);
  });

  it('keeps SaveManager the single v1.0 storage key authority', () => {
    const save = readFileSync(resolve('src/utils/SaveManager.ts'), 'utf8');
    expect(save).toContain("'windisle_drift_save_v10'");
    expect(save).toContain("'windisle_drift_save_v09'");
    expect(save).toContain("'windisle_drift_save_v08'");
    expect(save).toContain('migrated to v1.0');
  });
});

describe('v1.1 art-upgrade red lines', () => {
  it('mounts every shared art uniform in one container', () => {
    const source = readFileSync(resolve('src/shaders/sharedArtUniforms.ts'), 'utf8');
    for (const key of [
      'uSunDir',
      'uShadowTint',
      'uRimColor',
      'uRimStrength',
      'uCloudTime',
      'uWindDir',
      'uCloudShadowStrength',
      'uHeightFogDensity',
      'uHeightFogBaseY',
      'uHeightFogFalloff',
      'uSunScatterColor',
      'uSunScatterStrength',
    ]) {
      expect(source, key).toContain(key);
    }
  });

  it('uses a stable toon program cache key and one extra post pass only', () => {
    const toon = readFileSync(resolve('src/shaders/ghibliToonPatch.ts'), 'utf8');
    expect(toon).toContain("'ghibli-toon-v11'");
    const engine = readFileSync(resolve('src/core/Engine.ts'), 'utf8');
    expect(engine).toContain('createColorGradePass()');
    expect(engine).toContain('colorGradePass.dispose()');
    expect(engine).toContain("quality !== 'low'");
    expect(engine).not.toMatch(/\bSSAOPass\b|\bSSRPass\b|\bOutlinePass\b/);
  });

  it('keeps EdgeClutter inside two InstancedMesh draw calls', () => {
    const source = readFileSync(resolve('src/world/EdgeClutterBuilder.ts'), 'utf8');
    const instanced = source.match(/new THREE\.InstancedMesh/g) ?? [];
    expect(instanced.length).toBeLessThanOrEqual(2);
    expect(source).toMatch(/\bdispose\s*\(\s*\)\s*:\s*void/);
    expect(source).toMatch(/\bdisposed\b/);
  });
});
