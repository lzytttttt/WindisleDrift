import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { createColorGradePass } from '../shaders/colorGradePass';
import type { QualityLevel } from '../core/types';

/**
 * Renderer, scene, camera + a WebGL2 MSAA/HDR post-processing composer.
 * The custom render target keeps hardware anti-aliasing alive through the
 * bloom chain and preserves >1.0 highlights for the sun, lamps and aurora.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly colorGradePass: ShaderPass;
  private readonly canvas: HTMLCanvasElement;
  private resizeHandler: () => void;
  private pixelRatioCap = 2;
  private bloomEnabled = true;
  private msaaSamples = 4;
  private shadowEnabled = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = false;
    // r187 maps PCFSoftShadowMap to the basic depth path; PCF + radius gives
    // the soft Vogel-filtered penumbra the v0.4 lighting brief asks for.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(0xc5ebff);
    this.renderer.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xc5ebff, 0.00175);

    this.camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 2000);
    this.camera.position.set(0, 16, 30);

    const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
    this.composer = new EffectComposer(this.renderer, this.createRenderTarget());
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomPass = new UnrealBloomPass(size, 0.13, 0.5, 0.96);
    this.composer.addPass(this.bloomPass);
    // v1.1.1: grade the final sRGB image, not the linear HDR buffer.
    this.composer.addPass(new OutputPass());
    this.colorGradePass = createColorGradePass();
    this.composer.addPass(this.colorGradePass);

    this.resizeHandler = () => this.resize();
    window.addEventListener('resize', this.resizeHandler);
    this.resize();
  }

  private createRenderTarget(): THREE.WebGLRenderTarget {
    const maxSamples = this.renderer.capabilities.maxSamples ?? 4;
    const samples = Math.max(0, Math.min(this.msaaSamples, maxSamples));
    const target = new THREE.WebGLRenderTarget(
      Math.max(1, window.innerWidth),
      Math.max(1, window.innerHeight),
      {
        type: THREE.HalfFloatType,
        samples,
        depthBuffer: true,
        stencilBuffer: false,
      },
    );
    target.texture.name = 'WindisleHDR';
    return target;
  }

  /** Rebuild the composer buffers when MSAA changes (e.g. quality switch). */
  private rebuildRenderTargets(): void {
    const previousA = this.composer.renderTarget1;
    const previousB = this.composer.renderTarget2;
    const target = this.createRenderTarget();
    this.composer.renderTarget1 = target;
    this.composer.renderTarget2 = target.clone();
    this.composer.renderTarget2.texture.name = 'WindisleHDR_2';
    this.composer.writeBuffer = this.composer.renderTarget1;
    this.composer.readBuffer = this.composer.renderTarget2;
    previousA.dispose();
    previousB.dispose();
    this.resize();
  }

  /**
   * V4.1: High/Medium get 4x hardware MSAA through the composer, Low uses 0.
   */
  setMSAASamples(samples: number): void {
    const capped = Math.max(0, Math.min(samples, this.renderer.capabilities.maxSamples ?? 4));
    if (capped === this.msaaSamples) return;
    this.msaaSamples = capped;
    this.rebuildRenderTargets();
  }

  /** v1.1: Medium/High get local sun shadows, Low stays shadow-free. */
  setShadowMap(enabled: boolean): void {
    if (this.shadowEnabled === enabled) return;
    this.shadowEnabled = enabled;
    this.renderer.shadowMap.enabled = enabled;
    this.renderer.shadowMap.needsUpdate = true;
  }

  resize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const pixelRatio = Math.min(window.devicePixelRatio, this.pixelRatioCap);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  setPixelRatioCap(cap: number): void {
    this.pixelRatioCap = cap;
    this.resize();
  }

  setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    this.bloomPass.enabled = enabled;
  }

  get isBloomEnabled(): boolean {
    return this.bloomEnabled;
  }

  setBloom(strength: number, threshold = 0.96): void {
    this.bloomPass.strength = strength;
    this.bloomPass.threshold = threshold;
  }

  setExposure(value: number): void {
    this.renderer.toneMappingExposure = value;
  }

  setQuality(quality: QualityLevel): void {
    this.setMSAASamples(quality === 'low' ? 0 : 4);
    this.setShadowMap(quality !== 'low');
    this.colorGradePass.enabled = quality !== 'low';
  }

  get isColorGradeEnabled(): boolean {
    return this.colorGradePass.enabled;
  }

  render(): void {
    // Single-frame statistics: includes the shadow pass + post-processing.
    this.renderer.info.reset();
    this.composer.render();
  }

  /**
   * v1.5: render a separate scene/camera through the existing composer chain
   * (HDR + bloom + output + colour grade) without touching the world scene.
   * Used by the Slumbering Cloister's independent 3D view.
   */
  renderExternal(scene: THREE.Scene, camera: THREE.Camera): void {
    const pass = this.composer.passes[0] as RenderPass;
    const prevScene = pass.scene;
    const prevCamera = pass.camera;
    pass.scene = scene;
    pass.camera = camera;
    this.renderer.info.reset();
    this.composer.render();
    pass.scene = prevScene;
    pass.camera = prevCamera;
  }

  get drawCalls(): number {
    return this.renderer.info.render.calls;
  }

  get triangles(): number {
    return this.renderer.info.render.triangles;
  }

  get canvasElement(): HTMLCanvasElement {
    return this.canvas;
  }

  dispose(): void {
    window.removeEventListener('resize', this.resizeHandler);
    this.colorGradePass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
