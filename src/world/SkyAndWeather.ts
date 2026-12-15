import * as THREE from 'three';
import { PALETTES, TIME_ORDER } from '../config/palettes';
import { ART_PALETTES } from '../config/v11ArtConfig';
import { DRIVE_FEEL } from '../config/v13Config';
import type { QualityLevel, TimeOfDay } from '../core/types';
import { createRng } from '../core/utils';
import type { AtmosphereState } from '../core/Atmosphere';
import { COLOR_GRADE_UNIFORMS, makeColorGradeColor } from '../shaders/colorGradePass';
import { SHARED_ART_UNIFORMS } from '../shaders/sharedArtUniforms';
import { cloudFragmentShader, cloudVertexShader } from '../shaders/skyShader';
import { skyFragmentShader, skyVertexShader } from '../shaders/skyShader';

const TRANSITION_SECONDS = 2.5;
const PHASE_SECONDS = 120; // 4 phases ≈ 8 minute day

interface PaletteState {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  skyZenith: THREE.Color;
  skyHorizon: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  fogColor: THREE.Color;
  waterShallow: THREE.Color;
  waterDeep: THREE.Color;
  grassBase: THREE.Color;
  grassTip: THREE.Color;
  snowLit: THREE.Color;
  snowShadow: THREE.Color;
  shadowTint: THREE.Color;
  sunIntensity: number;
  hemiIntensity: number;
  fogDensity: number;
  starStrength: number;
  lampStrength: number;
  artShadowTint: THREE.Color;
  artRimColor: THREE.Color;
  artSunScatterColor: THREE.Color;
  artShadowLift: THREE.Color;
  artHighlightGain: THREE.Color;
  rimStrength: number;
  sunScatterStrength: number;
  heightFogFalloff: number;
  heightFogBaseY: number;
  heightFogDensity: number;
  saturation: number;
  contrast: number;
  vibrance: number;
  vignetteStrength: number;
}

function createPaletteState(time: TimeOfDay): PaletteState {
  const p = PALETTES[time];
  const art = ART_PALETTES[time];
  return {
    sunDir: new THREE.Vector3(...p.sunDir).normalize(),
    sunColor: new THREE.Color(p.sunColor),
    skyZenith: new THREE.Color(p.skyZenith),
    skyHorizon: new THREE.Color(p.skyHorizon),
    hemiSky: new THREE.Color(p.hemiSky),
    hemiGround: new THREE.Color(p.hemiGround),
    fogColor: new THREE.Color(p.fogColor),
    waterShallow: new THREE.Color(p.waterShallow),
    waterDeep: new THREE.Color(p.waterDeep),
    grassBase: new THREE.Color(p.grassBase),
    grassTip: new THREE.Color(p.grassTip),
    snowLit: new THREE.Color(p.snowLit),
    snowShadow: new THREE.Color(p.snowShadow),
    shadowTint: new THREE.Color(p.shadowTint),
    sunIntensity: p.sunIntensity,
    hemiIntensity: p.hemiIntensity,
    fogDensity: p.fogDensity,
    starStrength: p.starStrength,
    lampStrength: p.lampStrength,
    artShadowTint: new THREE.Color(art.shadowTint),
    artRimColor: new THREE.Color(art.rimColor),
    artSunScatterColor: new THREE.Color(art.sunScatterColor),
    artShadowLift: makeColorGradeColor(art.shadowLift),
    artHighlightGain: makeColorGradeColor(art.highlightGain),
    rimStrength: art.rimStrength,
    sunScatterStrength: art.sunScatterStrength,
    heightFogFalloff: art.heightFogFalloff,
    heightFogBaseY: art.heightFogBaseY,
    heightFogDensity: art.heightFogDensity,
    saturation: art.saturation,
    contrast: art.contrast,
    vibrance: art.vibrance,
    vignetteStrength: art.vignetteStrength,
  };
}

function clonePalette(src: PaletteState, dst: PaletteState): void {
  dst.sunDir.copy(src.sunDir);
  dst.sunColor.copy(src.sunColor);
  dst.skyZenith.copy(src.skyZenith);
  dst.skyHorizon.copy(src.skyHorizon);
  dst.hemiSky.copy(src.hemiSky);
  dst.hemiGround.copy(src.hemiGround);
  dst.fogColor.copy(src.fogColor);
  dst.waterShallow.copy(src.waterShallow);
  dst.waterDeep.copy(src.waterDeep);
  dst.grassBase.copy(src.grassBase);
  dst.grassTip.copy(src.grassTip);
  dst.snowLit.copy(src.snowLit);
  dst.snowShadow.copy(src.snowShadow);
  dst.shadowTint.copy(src.shadowTint);
  dst.sunIntensity = src.sunIntensity;
  dst.hemiIntensity = src.hemiIntensity;
  dst.fogDensity = src.fogDensity;
  dst.starStrength = src.starStrength;
  dst.lampStrength = src.lampStrength;
  dst.artShadowTint.copy(src.artShadowTint);
  dst.artRimColor.copy(src.artRimColor);
  dst.artSunScatterColor.copy(src.artSunScatterColor);
  dst.artShadowLift.copy(src.artShadowLift);
  dst.artHighlightGain.copy(src.artHighlightGain);
  dst.rimStrength = src.rimStrength;
  dst.sunScatterStrength = src.sunScatterStrength;
  dst.heightFogFalloff = src.heightFogFalloff;
  dst.heightFogBaseY = src.heightFogBaseY;
  dst.heightFogDensity = src.heightFogDensity;
  dst.saturation = src.saturation;
  dst.contrast = src.contrast;
  dst.vibrance = src.vibrance;
  dst.vignetteStrength = src.vignetteStrength;
}

function lerpPalette(a: PaletteState, b: PaletteState, t: number, out: PaletteState): void {
  out.sunDir.copy(a.sunDir).lerp(b.sunDir, t).normalize();
  out.sunColor.copy(a.sunColor).lerp(b.sunColor, t);
  out.skyZenith.copy(a.skyZenith).lerp(b.skyZenith, t);
  out.skyHorizon.copy(a.skyHorizon).lerp(b.skyHorizon, t);
  out.hemiSky.copy(a.hemiSky).lerp(b.hemiSky, t);
  out.hemiGround.copy(a.hemiGround).lerp(b.hemiGround, t);
  out.fogColor.copy(a.fogColor).lerp(b.fogColor, t);
  out.waterShallow.copy(a.waterShallow).lerp(b.waterShallow, t);
  out.waterDeep.copy(a.waterDeep).lerp(b.waterDeep, t);
  out.grassBase.copy(a.grassBase).lerp(b.grassBase, t);
  out.grassTip.copy(a.grassTip).lerp(b.grassTip, t);
  out.snowLit.copy(a.snowLit).lerp(b.snowLit, t);
  out.snowShadow.copy(a.snowShadow).lerp(b.snowShadow, t);
  out.shadowTint.copy(a.shadowTint).lerp(b.shadowTint, t);
  out.sunIntensity = a.sunIntensity + (b.sunIntensity - a.sunIntensity) * t;
  out.hemiIntensity = a.hemiIntensity + (b.hemiIntensity - a.hemiIntensity) * t;
  out.fogDensity = a.fogDensity + (b.fogDensity - a.fogDensity) * t;
  out.starStrength = a.starStrength + (b.starStrength - a.starStrength) * t;
  out.lampStrength = a.lampStrength + (b.lampStrength - a.lampStrength) * t;
  out.artShadowTint.copy(a.artShadowTint).lerp(b.artShadowTint, t);
  out.artRimColor.copy(a.artRimColor).lerp(b.artRimColor, t);
  out.artSunScatterColor.copy(a.artSunScatterColor).lerp(b.artSunScatterColor, t);
  out.artShadowLift.copy(a.artShadowLift).lerp(b.artShadowLift, t);
  out.artHighlightGain.copy(a.artHighlightGain).lerp(b.artHighlightGain, t);
  out.rimStrength = a.rimStrength + (b.rimStrength - a.rimStrength) * t;
  out.sunScatterStrength = a.sunScatterStrength + (b.sunScatterStrength - a.sunScatterStrength) * t;
  out.heightFogFalloff = a.heightFogFalloff + (b.heightFogFalloff - a.heightFogFalloff) * t;
  out.heightFogBaseY = a.heightFogBaseY + (b.heightFogBaseY - a.heightFogBaseY) * t;
  out.heightFogDensity = a.heightFogDensity + (b.heightFogDensity - a.heightFogDensity) * t;
  out.saturation = a.saturation + (b.saturation - a.saturation) * t;
  out.contrast = a.contrast + (b.contrast - a.contrast) * t;
  out.vibrance = a.vibrance + (b.vibrance - a.vibrance) * t;
  out.vignetteStrength = a.vignetteStrength + (b.vignetteStrength - a.vignetteStrength) * t;
}

function makeAtmosphere(): { state: AtmosphereState; palette: PaletteState } {
  const palette = createPaletteState('NOON');
  const state: AtmosphereState = {
    time: 'NOON',
    sunDir: palette.sunDir,
    sunColor: palette.sunColor,
    skyZenith: palette.skyZenith,
    skyHorizon: palette.skyHorizon,
    hemiSky: palette.hemiSky,
    hemiGround: palette.hemiGround,
    fogColor: palette.fogColor,
    waterShallow: palette.waterShallow,
    waterDeep: palette.waterDeep,
    grassBase: palette.grassBase,
    grassTip: palette.grassTip,
    snowLit: palette.snowLit,
    snowShadow: palette.snowShadow,
    shadowTint: palette.shadowTint,
    cloudLit: new THREE.Color(0xffffff),
    cloudShadow: new THREE.Color(0x9fb9d6),
    sunIntensity: palette.sunIntensity,
    hemiIntensity: palette.hemiIntensity,
    fogDensity: palette.fogDensity,
    starStrength: palette.starStrength,
    lampStrength: palette.lampStrength,
    artShadowTint: palette.artShadowTint,
    artRimColor: palette.artRimColor,
    artSunScatterColor: palette.artSunScatterColor,
    artShadowLift: palette.artShadowLift,
    artHighlightGain: palette.artHighlightGain,
    rimStrength: palette.rimStrength,
    sunScatterStrength: palette.sunScatterStrength,
    heightFogFalloff: palette.heightFogFalloff,
    heightFogBaseY: palette.heightFogBaseY,
    heightFogDensity: palette.heightFogDensity,
    saturation: palette.saturation,
    contrast: palette.contrast,
    vibrance: palette.vibrance,
    vignetteStrength: palette.vignetteStrength,
  };
  return { state, palette };
}

/**
 * Gradient sky dome, sun/moon, stars, puffy instanced cumulus, four-phase
 * smooth transitions and the scene's only directional + hemisphere lights.
 */
export class SkyAndWeather {
  readonly atmosphere: AtmosphereState;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  timeOfDay: TimeOfDay = 'NOON';
  autoCycle = true;

  private scene: THREE.Scene;
  private skyUniforms: Record<string, THREE.IUniform>;
  private cloudUniforms: Record<string, THREE.IUniform>;
  private cloudGroup = new THREE.Group();
  private palettes: Record<TimeOfDay, PaletteState>;
  private from: PaletteState;
  private to: PaletteState;
  private transition = 1;
  private autoTimer = 0;
  private white = new THREE.Color(0xffffff);
  private onTimeChange?: (time: TimeOfDay) => void;
  private weatherFogScale = 1;
  private weatherSunScale = 1;
  private weatherLampBoost = 0;
  private weatherRain = 0;
  private shadowEnabled = false;
  private shadowFocus = new THREE.Vector3();
  private shadowMapSize = 2048;
  private shadowExtent = 72;
  private shadowRadius = 3.2;
  private shadowNormalBias = 0.04;
  private shadowTexelSnap: number = DRIVE_FEEL.shadowTexelSnap;
  private naturalDawnFlag = false;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.palettes = {
      DAWN: createPaletteState('DAWN'),
      NOON: createPaletteState('NOON'),
      GOLDEN: createPaletteState('GOLDEN'),
      NIGHT: createPaletteState('NIGHT'),
    };
    const base = makeAtmosphere();
    this.atmosphere = base.state;
    this.from = createPaletteState('NOON');
    this.to = createPaletteState('NOON');

    scene.fog = new THREE.FogExp2(this.atmosphere.fogColor.getHex(), this.atmosphere.fogDensity);

    this.hemiLight = new THREE.HemisphereLight(0x9ad9ff, 0x6a9b68, 1.4);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff7e0, 2.4);
    this.sunLight.position.set(60, 120, 40);
    this.sunLight.target.position.set(0, 0, 0);
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.skyUniforms = {
      uZenith: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color() },
      uFogColor: { value: new THREE.Color() },
      uStarStrength: { value: 0 },
      uNight: { value: 0 },
      uTime: { value: 0 },
    };
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: skyVertexShader,
      fragmentShader: skyFragmentShader,
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), skyMat);
    skyMesh.frustumCulled = false;
    skyMesh.renderOrder = -20;
    scene.add(skyMesh);

    this.cloudUniforms = {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uCloudLit: { value: new THREE.Color(0xffffff) },
      uCloudShadow: { value: new THREE.Color(0xaac4dc) },
      uSunColor: { value: new THREE.Color(0xfff7e0) },
      uFogColor: { value: new THREE.Color(0xc5ebff) },
      uFogDensity: { value: 0.0018 },
      uTime: { value: 0 },
    };
    this.buildClouds();
    scene.add(this.cloudGroup);

    this.apply();
  }

  onTimeChanged(listener: (time: TimeOfDay) => void): void {
    this.onTimeChange = listener;
  }

  /**
   * v1.1 three-tier shadow matrix:
   * Medium 1024² / ±52 m / radius 2.4 / 1.5 m snap, High 2048² / ±72 m.
   * Shadow-casting proxies live on layer 1 so the main view stays clean.
   */
  applyShadowQuality(quality: QualityLevel): void {
    if (quality === 'low') {
      this.setShadowEnabled(false);
      return;
    }
    const medium = quality === 'medium';
    this.shadowMapSize = medium ? 1024 : 2048;
    this.shadowExtent = medium ? 52 : 72;
    this.shadowRadius = medium ? 2.4 : 3.2;
    this.shadowNormalBias = medium ? 0.045 : 0.04;
    this.shadowTexelSnap = DRIVE_FEEL.shadowTexelSnap;
    this.setShadowEnabled(true);
  }

  setShadowEnabled(enabled: boolean, mapSize = this.shadowMapSize): void {
    this.shadowEnabled = enabled;
    this.sunLight.castShadow = enabled;
    const shadow = this.sunLight.shadow;
    if (enabled) {
      // Changing map size needs a fresh render target; otherwise stale depth
      // attachments keep the old resolution around.
      if (shadow.map) {
        shadow.map.dispose();
        shadow.map = null;
      }
      this.shadowMapSize = mapSize;
      shadow.mapSize.set(mapSize, mapSize);
      shadow.camera.left = -this.shadowExtent;
      shadow.camera.right = this.shadowExtent;
      shadow.camera.top = this.shadowExtent;
      shadow.camera.bottom = -this.shadowExtent;
      shadow.camera.near = 1;
      shadow.camera.far = 320;
      shadow.camera.layers.set(1);
      shadow.bias = -0.0005;
      shadow.normalBias = this.shadowNormalBias;
      shadow.radius = this.shadowRadius;
      shadow.camera.updateProjectionMatrix();
    } else if (shadow.map) {
      shadow.map.dispose();
      shadow.map = null;
    }
    this.apply();
  }

  /**
   * v1.3: snap the shadow focus to whole shadow-map texels in light space
   * instead of a 1 m world grid. The orthographic frustum now glides smoothly
   * with the Gull (no once-per-metre shadow jump) while texel alignment keeps
   * static shadow edges free of shimmer.
   */
  updateShadowFocus(x: number, y: number, z: number): void {
    if (!this.shadowEnabled) return;
    const dx = this.atmosphere.sunDir.x;
    const dy = this.atmosphere.sunDir.y;
    const dz = this.atmosphere.sunDir.z;
    // right = up × dir, upLight = dir × right
    let rx = dz;
    let rz = -dx;
    const rLen = Math.hypot(rx, rz);
    if (rLen < 1e-5) {
      rx = 1;
      rz = 0;
    } else {
      rx /= rLen;
      rz /= rLen;
    }
    const ux = -dy * dx;
    const uy = dz * dz + dx * dx;
    const uz = -dy * dz;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    const uxN = ux / uLen;
    const uyN = uy / uLen;
    const uzN = uz / uLen;

    const texel = ((this.shadowExtent * 2) / this.shadowMapSize) * this.shadowTexelSnap;
    const alongRight = x * rx + z * rz;
    const alongUp = x * uxN + y * uyN + z * uzN;
    const alongDir = x * dx + y * dy + z * dz;
    const snappedRight = Math.round(alongRight / texel) * texel;
    const snappedUp = Math.round(alongUp / texel) * texel;
    this.shadowFocus.set(
      rx * snappedRight + uxN * snappedUp + dx * alongDir,
      uyN * snappedUp + dy * alongDir,
      rz * snappedRight + uzN * snappedUp + dz * alongDir,
    );
    this.positionSun();
  }

  private positionSun(): void {
    const a = this.atmosphere;
    if (this.shadowEnabled) {
      this.sunLight.position.set(
        this.shadowFocus.x + a.sunDir.x * 150,
        this.shadowFocus.y + a.sunDir.y * 150,
        this.shadowFocus.z + a.sunDir.z * 150,
      );
      this.sunLight.target.position.copy(this.shadowFocus);
      this.sunLight.target.updateMatrixWorld();
    } else {
      this.sunLight.position.copy(a.sunDir).multiplyScalar(150);
      this.sunLight.target.position.set(0, 0, 0);
    }
  }

  get isShadowEnabled(): boolean {
    return this.shadowEnabled;
  }

  /** v0.3 weather blend: fog thickness, sunlight softening, early lamps. */
  setWeatherModifiers(
    fogScale: number,
    sunScale: number,
    lampBoost: number,
    rainIntensity = 0,
  ): void {
    this.weatherFogScale = fogScale;
    this.weatherSunScale = sunScale;
    this.weatherLampBoost = lampBoost;
    this.weatherRain = Math.min(1, Math.max(0, rainIntensity));
  }

  nextTime(): TimeOfDay {
    const index = TIME_ORDER.indexOf(this.timeOfDay);
    const next = TIME_ORDER[(index + 1) % TIME_ORDER.length];
    this.beginTransition(next);
    return next;
  }

  /** v0.7: true once per naturally-cycled sunrise (manual T presses do not count). */
  consumeNaturalDawn(): boolean {
    if (!this.naturalDawnFlag) return false;
    this.naturalDawnFlag = false;
    return true;
  }

  setTime(time: TimeOfDay): void {
    if (time === this.timeOfDay) return;
    this.beginTransition(time);
  }

  private beginTransition(time: TimeOfDay): void {
    // start from whatever is currently on screen, even mid-transition
    clonePalette(this.atmosphere, this.from);
    clonePalette(this.palettes[time], this.to);
    this.transition = 0;
    this.timeOfDay = time;
    this.autoTimer = 0;
    this.onTimeChange?.(time);
  }

  update(dt: number, elapsed: number): void {
    if (this.autoCycle) {
      this.autoTimer += dt;
      if (this.autoTimer > PHASE_SECONDS) {
        this.autoTimer = 0;
        const index = TIME_ORDER.indexOf(this.timeOfDay);
        const next = TIME_ORDER[(index + 1) % TIME_ORDER.length];
        if (next === 'DAWN') this.naturalDawnFlag = true;
        this.nextTime();
      }
    }

    if (this.transition < 1) {
      this.transition = Math.min(1, this.transition + dt / TRANSITION_SECONDS);
      const t = this.transition * this.transition * (3 - 2 * this.transition);
      lerpPalette(this.from, this.to, t, this.atmosphere);
      if (this.transition >= 1) {
        clonePalette(this.to, this.from);
      }
    } else {
      clonePalette(this.to, this.atmosphere);
    }
    this.atmosphere.time = this.timeOfDay;
    this.atmosphere.fogDensity *= this.weatherFogScale;
    this.atmosphere.lampStrength = Math.min(1, this.atmosphere.lampStrength + this.weatherLampBoost);

    // derived cloud colours
    this.atmosphere.cloudLit.copy(this.white).lerp(this.atmosphere.sunColor, 0.34);
    this.atmosphere.cloudShadow.copy(this.atmosphere.hemiSky).lerp(this.atmosphere.shadowTint, 0.42).multiplyScalar(0.78);

    this.apply();
    SHARED_ART_UNIFORMS.uCloudTime.value += dt;
    this.skyUniforms.uTime.value = elapsed;
    this.cloudUniforms.uTime.value = elapsed;
    this.cloudGroup.position.x = Math.sin(elapsed * 0.006) * 30;
    this.cloudGroup.position.z = Math.cos(elapsed * 0.0047) * 22;
  }

  private apply(): void {
    const a = this.atmosphere;
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(a.fogColor);
    fog.density = a.fogDensity;

    this.hemiLight.color.copy(a.hemiSky);
    this.hemiLight.groundColor.copy(a.hemiGround);
    this.hemiLight.intensity = a.hemiIntensity * 0.82 * (1 - (1 - this.weatherSunScale) * 0.55);

    this.sunLight.color.copy(a.sunColor);
    this.sunLight.intensity = a.sunIntensity * 0.9 * this.weatherSunScale;
    this.positionSun();

    this.skyUniforms.uZenith.value.copy(a.skyZenith);
    this.skyUniforms.uHorizon.value.copy(a.skyHorizon);
    this.skyUniforms.uSunDir.value.copy(a.sunDir);
    this.skyUniforms.uSunColor.value.copy(a.sunColor);
    this.skyUniforms.uFogColor.value.copy(a.fogColor);
    this.skyUniforms.uStarStrength.value = a.starStrength;
    this.skyUniforms.uNight.value = a.starStrength;

    this.cloudUniforms.uSunDir.value.copy(a.sunDir);
    this.cloudUniforms.uSunColor.value.copy(a.sunColor);
    this.cloudUniforms.uCloudLit.value.copy(a.cloudLit);
    this.cloudUniforms.uCloudShadow.value.copy(a.cloudShadow);
    this.cloudUniforms.uFogColor.value.copy(a.fogColor);
    this.cloudUniforms.uFogDensity.value = a.fogDensity;

    // ---- v1.1 shared Ghibli art pass (one write, every shader syncs) ------
    const art = SHARED_ART_UNIFORMS;
    art.uSunDir.value.copy(a.sunDir);
    art.uShadowTint.value.copy(a.artShadowTint);
    art.uRimColor.value.copy(a.artRimColor);
    art.uRimStrength.value = a.rimStrength;
    art.uSunScatterColor.value.copy(a.artSunScatterColor);
    art.uSunScatterStrength.value = a.sunScatterStrength;
    art.uHeightFogFalloff.value = a.heightFogFalloff;
    art.uHeightFogBaseY.value = a.heightFogBaseY;
    art.uHeightFogDensity.value = a.heightFogDensity;
    // Sunny cloud shade is now unmistakable (0.60); night removes it, rain
    // tapers to the soft 0.06 overcast whisper.
    const dayCloud = Math.max(0, 1 - a.starStrength);
    const clearCloud = 0.6 * dayCloud;
    const rainCloud = 0.06 * dayCloud;
    art.uCloudShadowStrength.value = clearCloud + (rainCloud - clearCloud) * this.weatherRain;

    COLOR_GRADE_UNIFORMS.uShadowLift.value.copy(a.artShadowLift);
    COLOR_GRADE_UNIFORMS.uHighlightGain.value.copy(a.artHighlightGain);
    COLOR_GRADE_UNIFORMS.uSaturation.value = a.saturation;
    COLOR_GRADE_UNIFORMS.uVignetteStrength.value = a.vignetteStrength;
    COLOR_GRADE_UNIFORMS.uContrast.value = a.contrast;
    COLOR_GRADE_UNIFORMS.uVibrance.value = a.vibrance;
  }

  private buildClouds(): THREE.InstancedMesh {
    const rng = createRng(55123);
    const geo = new THREE.SphereGeometry(1, 8, 6);
    const mat = new THREE.ShaderMaterial({
      vertexShader: cloudVertexShader,
      fragmentShader: cloudFragmentShader,
      uniforms: this.cloudUniforms,
      fog: false,
    });
    const clusters = 26;
    const perCluster: { pos: THREE.Vector3; scale: number }[] = [];
    for (let c = 0; c < clusters; c++) {
      const angle = rng() * Math.PI * 2;
      const radius = 90 + rng() * 360;
      const cx = Math.cos(angle) * radius;
      const cz = Math.sin(angle) * radius;
      const cy = 88 + rng() * 72;
      const puffs = 5 + Math.floor(rng() * 4);
      for (let p = 0; p < puffs; p++) {
        perCluster.push({
          pos: new THREE.Vector3(
            cx + (rng() - 0.5) * 34,
            cy + (rng() - 0.5) * 10,
            cz + (rng() - 0.5) * 28,
          ),
          scale: 7 + rng() * 13,
        });
      }
    }
    const mesh = new THREE.InstancedMesh(geo, mat, perCluster.length);
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    for (let i = 0; i < perCluster.length; i++) {
      const puff = perCluster[i];
      scale.set(puff.scale, puff.scale * (0.55 + rng() * 0.25), puff.scale * (0.75 + rng() * 0.2));
      matrix.compose(puff.pos, quat, scale);
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = -5;
    this.cloudGroup.add(mesh);
    return mesh;
  }

  get nightAmount(): number {
    return this.atmosphere.starStrength;
  }

  get lampStrength(): number {
    return this.atmosphere.lampStrength;
  }
}

