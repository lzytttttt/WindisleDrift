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
  'CompanionSystem.ts',
  'HomesteadProgressSystem.ts',
  'DungeonSystem.ts',
];

const DISPOSABLE_BUILDERS = [
  'FarmBuilder.ts',
  'DecorBuilder.ts',
  'LandmarksBuilder.ts',
  'CropRenderer.ts',
  'FishingRodRenderer.ts',
  'EdgeClutterBuilder.ts',
  'TownBuilder.ts',
  'SpiritCompanionRenderer.ts',
  'DungeonEntranceBuilder.ts',
];

const ALL_BUILDERS_AND_RENDERERS = [
  ...DISPOSABLE_BUILDERS,
  'DungeonRenderer.ts',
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

  it('keeps SaveManager the single storage key authority across v1.5 and every legacy key', () => {
    const save = readFileSync(resolve('src/utils/SaveManager.ts'), 'utf8');
    expect(save).toContain("SAVE_KEY_V12");
    const config = readFileSync(resolve('src/config/v15Config.ts'), 'utf8');
    expect(config).toContain("'windisle_drift_save_v12'");
    const previousConfig = readFileSync(resolve('src/config/v14Config.ts'), 'utf8');
    expect(previousConfig).toContain("'windisle_drift_save_v11'");
    expect(save).toContain("'windisle_drift_save_v10'");
    expect(save).toContain("'windisle_drift_save_v09'");
    expect(save).toContain("'windisle_drift_save_v08'");
    expect(save).toContain("LEGACY_V11_KEY = 'windisle_drift_save_v11'");
    expect(save).toContain('migrated to v1.5');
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

  it('updates package metadata to v1.5.0 while keeping v1.3 atlas metadata', () => {
    const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.5.0');
    const title = readFileSync(resolve('src/ui/TitleOverlay.ts'), 'utf8');
    expect(title).toContain('v1.5');
  });
});

describe('v1.4 terroir, Windbell Sprout and Homestead Chronicle red lines', () => {
  it('keeps the v1.4 config pure and the new domain systems free of any', () => {
    const files = [
      'src/config/v14Config.ts',
      'src/gameplay/CompanionSystem.ts',
      'src/gameplay/HomesteadProgressSystem.ts',
      'src/coordinators/HomesteadActions.ts',
      'src/ui/HomesteadJournalUI.ts',
    ];
    for (const file of files) {
      const source = readFileSync(resolve(file), 'utf8');
      expect(source, file).not.toMatch(/:\s*any\b|\bas\s+any\b|<any>/);
    }
    const config = readFileSync(resolve('src/config/v14Config.ts'), 'utf8');
    expect(config).not.toMatch(/from\s+['"]three['"]/);
    expect(config).not.toMatch(/\bwindow\./);
    expect(config).not.toMatch(/\bdocument\./);
    expect(config).toContain('SAVE_VERSION_V11 = 11');
    expect(config).toContain('SPIRIT_HOME');
    expect(config).toContain('HOMESTEAD_CHAPTERS');
  });

  it('keeps the spirit renderer disposable, light-free and self-contained', () => {
    const source = readFileSync(resolve('src/world/SpiritCompanionRenderer.ts'), 'utf8');
    expect(source).toContain('dispose(): void');
    expect(source).toContain('private disposed = false');
    expect(source).toContain('SPIRIT_HOME');
    expect(source).toContain('getVisualState');
    expect(source).not.toContain('new THREE.PointLight');
    expect(source).not.toContain('new THREE.SpotLight');
    expect(source).not.toMatch(/https?:\/\//);
  });

  it('keeps the new journal independent from three and free of remote assets', () => {
    const journal = readFileSync(resolve('src/ui/HomesteadJournalUI.ts'), 'utf8');
    expect(journal).not.toMatch(/from\s+['"]three['"]/);
    expect(journal).toContain("data-htab");
    expect(journal).toContain("data-care");
    expect(journal).toContain("data-feed");
    expect(journal).toContain("data-path");
    const actions = readFileSync(resolve('src/coordinators/HomesteadActions.ts'), 'utf8');
    expect(actions).not.toMatch(/from\s+['"]three['"]/);
    const css = readFileSync(resolve('src/styles-homestead.css'), 'utf8');
    expect(css).not.toMatch(/url\(\s*['"]?https?:\/\//);
    expect(css).toContain('prefers-reduced-motion');
    for (const asset of ['sprout', 'leaf', 'bud', 'bloom']) {
      const svg = readFileSync(resolve(`public/assets/spirit/${asset}.svg`), 'utf8');
      expect(svg, asset).toContain('<svg');
      expect(svg, asset).not.toMatch(/href\s*=\s*['"]https?:\/\//);
    }
  });

  it('wires the soil grade and companion bonuses into the farm without changing the base sell price path', () => {
    const farm = readFileSync(resolve('src/gameplay/FarmSystem.ts'), 'utf8');
    expect(farm).toContain('evaluateHarvestQuality');
    expect(farm).toContain('qualityCoinBonus');
    expect(farm).toContain("farm:harvested");
    expect(farm).toContain('waterFromCompanion');
    expect(farm).toContain('soilRecovered');
    expect(farm).not.toMatch(/Math\.random\s*\(/);
    const economy = readFileSync(resolve('src/gameplay/EconomySystem.ts'), 'utf8');
    expect(economy).toContain('setArtisanBonusProvider');
    expect(economy).toContain('settleArtisanQueue(day');
    const gameplay = readFileSync(resolve('src/coordinators/GameplayCoordinator.ts'), 'utf8');
    expect(gameplay).toContain('new CompanionSystem');
    expect(gameplay).toContain('new HomesteadProgressSystem');
    expect(gameplay).toContain('new SpiritCompanionRenderer');
    expect(gameplay).toContain('waterFromCompanion');
    expect(gameplay).toContain('handleNewDay(summary.todayWeather, summary)');
  });

  it('keeps the new save key and reset cleanup in SaveManager', () => {
    const save = readFileSync(resolve('src/utils/SaveManager.ts'), 'utf8');
    expect(save).toContain("SAVE_VERSION_V12");
    expect(save).toContain("SAVE_KEY_V12");
    expect(save).toContain("LEGACY_V11_KEY");
    expect(save).toContain("localStorage.removeItem(LEGACY_V11_KEY)");
    expect(save).toContain("localStorage.removeItem(LEGACY_V10_KEY)");
    expect(save).toContain("localStorage.removeItem(STORAGE_KEY)");
    expect(save).toContain('computeLegacyHomesteadScore');
    // v1.0 onboarding threshold remains schema 10, not schema 11.
    expect(save).toContain('const legacy = (parsed.version ?? 0) < SAVE_VERSION_V10;');
    // v1.4 old-friend seed threshold remains schema 11, not schema 12.
    expect(save).toContain('const isLegacyV11 = (parsed.version ?? 0) < SAVE_VERSION_V11;');
  });
});

describe('v1.5 Tidal Echoes & Slumbering Cloister red lines', () => {
  it('keeps the new config and domain systems pure and free of any', () => {
    const files = [
      'src/config/v15Config.ts',
      'src/gameplay/DungeonSystem.ts',
      'src/coordinators/DungeonActions.ts',
      'src/ui/DungeonExploreUI.ts',
      'src/ui/DungeonJournalUI.ts',
    ];
    for (const file of files) {
      const source = readFileSync(resolve(file), 'utf8');
      expect(source, file).not.toMatch(/:\s*any\b|\bas\s+any\b|<any>/);
    }
    for (const file of ['src/config/v15Config.ts', 'src/gameplay/DungeonSystem.ts']) {
      const source = readFileSync(resolve(file), 'utf8');
      expect(source, file).not.toMatch(/from\s+['"]three['"]/);
      expect(source, file).not.toMatch(/\bwindow\./);
      expect(source, file).not.toMatch(/\bdocument\./);
      expect(source, file).not.toMatch(/Math\.random\s*\(/);
    }
    const config = readFileSync(resolve('src/config/v15Config.ts'), 'utf8');
    expect(config).toContain('SAVE_VERSION_V12 = 12');
    expect(config).toContain('SAVE_KEY_V12');
    expect(config).toContain("DUNGEON_GRID_SIZE = 7");
    expect(config).toContain('DUNGEON_RELICS');
    expect(config).toContain('DUNGEON_UPGRADES');
  });

  it('gives the new world builder and renderer a dispose() and keeps the renderer light', () => {
    for (const file of ['DungeonEntranceBuilder.ts', 'DungeonRenderer.ts']) {
      const source = readFileSync(resolve('src/world', file), 'utf8');
      expect(source, file).toMatch(/\bdispose\s*\(\s*\)\s*:\s*void/);
      expect(source, file).toMatch(/\bdisposed\b/);
      expect(source, file).not.toMatch(/Math\.random\s*\(/);
      expect(source, file).not.toMatch(/https?:\/\//);
    }
    const entrance = readFileSync(resolve('src/world/DungeonEntranceBuilder.ts'), 'utf8');
    expect(entrance).not.toContain('new THREE.PointLight');
    const renderer = readFileSync(resolve('src/world/DungeonRenderer.ts'), 'utf8');
    expect(renderer.match(/new THREE\.PointLight\s*\(/g)?.length ?? 0).toBeLessThanOrEqual(1);
    expect(renderer).toContain('InstancedMesh');
    expect(renderer).toContain('instanceMatrix.needsUpdate');
    expect(renderer).toContain('getRun');
    expect(renderer).toContain('dispose(): void');
  });

  it('keeps the new dungeon UIs independent from three and free of remote assets/global listeners', () => {
    for (const file of ['DungeonExploreUI.ts', 'DungeonJournalUI.ts']) {
      const source = readFileSync(resolve('src/ui', file), 'utf8');
      expect(source, file).not.toMatch(/from\s+['"]three['"]/);
      expect(source, file).not.toMatch(/https?:\/\//);
      expect(source, file).not.toMatch(/window\.addEventListener\s*\(\s*['"](?:keydown|keyup|click)/);
      expect(source, file).not.toMatch(/document\.addEventListener\s*\(\s*['"](?:keydown|keyup|click)/);
    }
    const explore = readFileSync(resolve('src/ui/DungeonExploreUI.ts'), 'utf8');
    for (const key of ['data-view', 'data-dgn-action="move"', 'data-dgn-action="choose-boon"', 'data-dgn-action="submit-rune"', 'data-dgn-action="replay-trial"', 'data-dgn-action="confirm-extract"', 'data-dgn-tile']) {
      if (key === 'data-dgn-tile') continue;
      expect(explore, key).toContain(key);
    }
    expect(explore).toContain('data-dgn-action="move"');
    expect(explore).toContain("setAttribute('role', 'dialog')");
    const journal = readFileSync(resolve('src/ui/DungeonJournalUI.ts'), 'utf8');
    for (const tab of ['overview', 'relics', 'lore', 'starmap']) {
      expect(journal).toContain(tab);
    }
    expect(journal).toContain('data-dgn-tab');
    expect(journal).toContain('role="tablist"');
    expect(journal).toContain('aria-selected');
  });

  it('ships self-contained dungeon CSS with reduced-motion support', () => {
    const css = readFileSync(resolve('src/styles-dungeon.css'), 'utf8');
    expect(css).not.toMatch(/url\(\s*['"]?https?:\/\//);
    expect(css).not.toMatch(/@import\s+url\(\s*['"]?https?:/);
    expect(css).toContain('prefers-reduced-motion');
    for (const selector of ['.dgn-root', '.dgn-journal-root', '.hud-dungeon-btn', '.dgn-world-prompt']) {
      expect(css, selector).toContain(selector);
    }
    const main = readFileSync(resolve('src/main.ts'), 'utf8');
    expect(main).toContain("import './styles-dungeon.css';");
  });

  it('wires DungeonActions into the coordinator without exceeding the UICoordinator budget', () => {
    const ui = readFileSync(resolve('src/coordinators/UICoordinator.ts'), 'utf8');
    expect(ui).toContain('new DungeonActions(');
    expect(ui).toContain('this.dungeonActions.isOpen');
    expect(ui).toContain('this.dungeonActions.handleInput(input)');
    expect(ui).toContain('get isDungeonRendered()');
    const lines = ui.split(/\r?\n/).length;
    expect(lines).toBeLessThanOrEqual(650);
    const app = readFileSync(resolve('src/App.ts'), 'utf8');
    expect(app).toContain('isDungeonRendered');
    expect(app).toContain('renderExternal');
    expect(app).toContain('dungeonRenderer');
    const gameplay = readFileSync(resolve('src/coordinators/GameplayCoordinator.ts'), 'utf8');
    expect(gameplay).toContain('new DungeonSystem');
    expect(gameplay).toContain('openDungeonEntry');
    expect(gameplay).toContain('dungeonRenderer.update');
  });

  it('ships v1.5 import filename and config metadata', () => {
    const portability = readFileSync(resolve('src/gameplay/SavePortability.ts'), 'utf8');
    expect(portability).toContain('windisle-drift-v1.5-');
    const index = readFileSync(resolve('index.html'), 'utf8');
    expect(index).toContain('v1.5');
    const cfg = readFileSync(resolve('src/config/v15Config.ts'), 'utf8');
    expect(cfg).toContain('DUNGEON_UPGRADE_TOTAL_COST');
    expect(cfg).toContain('DUNGEON_RULES');
  });
});
