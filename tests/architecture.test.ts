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
  'TownBuilder.ts',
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

describe('v1.1.1 visibility hotfix', () => {
  it('grades the sRGB image after OutputPass', () => {
    const engine = readFileSync(resolve('src/core/Engine.ts'), 'utf8');
    const outputIndex = engine.indexOf('new OutputPass()');
    const gradeIndex = engine.indexOf('composer.addPass(this.colorGradePass)');
    expect(outputIndex).toBeGreaterThan(-1);
    expect(gradeIndex).toBeGreaterThan(outputIndex);

    const grade = readFileSync(resolve('src/shaders/colorGradePass.ts'), 'utf8');
    expect(grade).toContain('makeColorGradeColor(0x0e1d30)');
    expect(grade).toContain('uSaturation: { value: 1.14 }');
    expect(grade).toContain('uVignetteStrength: { value: 0.28 }');
  });

  it('keeps the stronger cloud, rim and fog constants', () => {
    const shared = readFileSync(resolve('src/shaders/sharedArtUniforms.ts'), 'utf8');
    expect(shared).toContain('smoothstep(0.40, 0.70, cloud)');
    expect(shared).toContain('uCloudTime * 0.022');
    expect(shared).toContain('uShadowTintStrength: { value: 0.62 }');
    expect(shared).toContain('* 0.68');

    const toon = readFileSync(resolve('src/shaders/ghibliToonPatch.ts'), 'utf8');
    expect(toon).toContain('uShadowTint * 0.82');
    expect(toon).toContain(', 2.2);');

    const water = readFileSync(resolve('src/shaders/waterShader.ts'), 'utf8');
    expect(water).toContain('mix(0.45, 1.0, fres)');
    expect(water).toContain('* 0.65');
  });
});

describe('v1.3 sunny clarity, smooth driving and town red lines', () => {
  it('keeps v1.3 configs pure and free of three / DOM', () => {
    const config = readFileSync(resolve('src/config/v13Config.ts'), 'utf8');
    expect(config).not.toMatch(/from\s+['"]three['"]/);
    expect(config).not.toMatch(/\bwindow\./);
    expect(config).not.toMatch(/\bdocument\./);
    expect(config).toContain('DRIVE_FEEL');
    expect(config).toContain('TOWN_SQUARE');
    expect(config).toContain('datumOffset');
  });

  it('mounts the v1.3 vibrance and contrast grade uniforms from the sky system', () => {
    const grade = readFileSync(resolve('src/shaders/colorGradePass.ts'), 'utf8');
    expect(grade).toContain('uVibrance');
    expect(grade).toContain('pass.uniforms.uVibrance = COLOR_GRADE_UNIFORMS.uVibrance');
    const sky = readFileSync(resolve('src/world/SkyAndWeather.ts'), 'utf8');
    expect(sky).toContain('COLOR_GRADE_UNIFORMS.uVibrance.value = a.vibrance');
    expect(sky).toContain('COLOR_GRADE_UNIFORMS.uContrast.value = a.contrast');
    // v1.3 replaces the 1 m world-grid shadow snap with texel-aligned snapping
    expect(sky).toContain('shadowTexelSnap');
    expect(sky).not.toMatch(/Math\.round\(x \/ snap\)/);
    const config = readFileSync(resolve('src/config/v11ArtConfig.ts'), 'utf8');
    expect(config).toContain('vibrance');
    expect(config).toContain('contrast');
  });

  it('feeds interpolated fixed-step snapshots into rendering without touching logic', () => {
    const loop = readFileSync(resolve('src/core/GameLoop.ts'), 'utf8');
    expect(loop).toContain('this.accumulator / FIXED_DT');
    expect(loop).toContain('this.render(rawDt, elapsed, alpha)');
    const app = readFileSync(resolve('src/App.ts'), 'utf8');
    expect(app).toContain('getRenderState(alpha)');
    expect(app).toContain('this.gameplay.cameraRig.update(dt, renderState');
    const physics = readFileSync(resolve('src/vehicle/AmphibiousPhysics.ts'), 'utf8');
    expect(physics).toContain('getRenderState(alpha: number)');
    expect(physics).toContain('captureKinematicSample');
  });

  it('keeps the town builder self-contained, disposable and atlas-driven', () => {
    const town = readFileSync(resolve('src/world/TownBuilder.ts'), 'utf8');
    expect(town).toContain('dispose(): void');
    expect(town).toContain('private disposed = false');
    expect(town).toContain('makeTownSignAtlasTexture');
    expect(town).toContain('isNearClock');
    expect(town).not.toMatch(/https?:\/\//);
    expect(town).not.toMatch(/new THREE\.PointLight/);
  });

  it('keeps the resident catalogue as the single source of truth for save keys', () => {
    const save = readFileSync(resolve('src/utils/SaveManager.ts'), 'utf8');
    expect(save).toContain('const KNOWN_NPC_ID_LIST: NPCId[] = NPC_RESIDENTS.map((resident) => resident.id);');
    const residents = readFileSync(resolve('src/config/v06Config.ts'), 'utf8');
    for (const id of ['mugi', 'guyu', 'qinghe', 'doudou']) {
      expect(residents).toContain(`id: '${id}'`);
    }
  });

  it('updates package metadata to v1.3.0', () => {
    const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.3.0');
    const title = readFileSync(resolve('src/ui/TitleOverlay.ts'), 'utf8');
    expect(title).toContain('v1.3');
  });
});
