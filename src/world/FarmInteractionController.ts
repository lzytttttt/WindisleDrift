import * as THREE from 'three';
import { FARM_LAYOUT, plotCenter } from '../config/v07FarmConfig';
import { DECOR_ANCHORS } from '../config/v08Config';
import type { TerrainSampler } from './TerrainSampler';
import type { FarmSystem } from '../gameplay/FarmSystem';

export type FarmInteractionMode = 'farm' | 'decor';

export interface FarmInteractionCallbacks {
  canInteract: () => boolean;
  onPlotSelected: (index: number) => void;
  onDecorSlotSelected: (index: number) => void;
}

/**
 * v0.8: all 3D farm / decoration picking lives here instead of UICoordinator.
 * Owns the golden plot frame, the eight soft decoration anchor rings, pointer
 * NDC projection, the ground ray-plane and WASD grid selection.
 */
export class FarmInteractionController {
  mode: FarmInteractionMode = 'farm';
  selectedPlot = 0;
  selectedDecorSlot = 0;
  private active = false;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private canvas: HTMLCanvasElement;
  private terrain: TerrainSampler;
  private farm: FarmSystem;
  private callbacks: FarmInteractionCallbacks | null = null;
  private plotHighlight!: THREE.Mesh;
  private anchorRings!: THREE.InstancedMesh;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private groundPlane = new THREE.Plane();
  private planeHit = new THREE.Vector3();
  private tmpMatrix = new THREE.Matrix4();
  private tmpQuat = new THREE.Quaternion();
  private tmpPos = new THREE.Vector3();
  private tmpScale = new THREE.Vector3(1, 1, 1);
  private groundY = 0;
  private pulse = 0;
  private anchorColorsDirty = false;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement,
    terrain: TerrainSampler,
    farm: FarmSystem,
  ) {
    this.scene = scene;
    this.camera = camera;
    this.canvas = canvas;
    this.terrain = terrain;
    this.farm = farm;
    this.createPlotHighlight();
    this.createAnchorRings();
    this.bindPointer();
  }

  setCallbacks(callbacks: FarmInteractionCallbacks): void {
    this.callbacks = callbacks;
  }

  private createPlotHighlight(): void {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(255, 214, 128, 0.98)';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.roundRect(12, 12, 232, 232, 20);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(120, 72, 42, 0.92)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.roundRect(30, 30, 196, 196, 12);
    ctx.stroke();
    ctx.fillStyle = '#ffd66b';
    for (const [x, y] of [
      [12, 12],
      [244, 12],
      [12, 244],
      [244, 244],
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(2.7, 2.7);
    geo.rotateX(-Math.PI / 2);
    this.plotHighlight = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.plotHighlight.name = 'FarmPlotHighlight';
    this.plotHighlight.visible = false;
    this.plotHighlight.renderOrder = 6;
    this.scene.add(this.plotHighlight);
    this.groundY = this.terrain.getHeight(FARM_LAYOUT.centerX, FARM_LAYOUT.centerZ);
    this.groundPlane.setFromNormalAndCoplanarPoint(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(FARM_LAYOUT.centerX, this.groundY, FARM_LAYOUT.centerZ),
    );
  }

  private createAnchorRings(): void {
    const geo = new THREE.RingGeometry(1.05, 1.28, 40);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.anchorRings = new THREE.InstancedMesh(geo, mat, DECOR_ANCHORS.length);
    this.anchorRings.name = 'DecorAnchorRings';
    this.anchorRings.frustumCulled = false;
    this.anchorRings.renderOrder = 6;
    this.anchorRings.visible = false;
    for (let i = 0; i < DECOR_ANCHORS.length; i++) {
      const anchor = DECOR_ANCHORS[i];
      const y = this.terrain.getHeight(anchor.x, anchor.z) + 0.09;
      this.tmpPos.set(anchor.x, y, anchor.z);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat.identity(), this.tmpScale);
      this.anchorRings.setMatrixAt(i, this.tmpMatrix);
      this.anchorRings.setColorAt(i, new THREE.Color(0xffd66b));
    }
    this.anchorRings.instanceMatrix.needsUpdate = true;
    if (this.anchorRings.instanceColor) this.anchorRings.instanceColor.needsUpdate = true;
    this.scene.add(this.anchorRings);
  }

  private bindPointer(): void {
    this.canvas.addEventListener('pointermove', (event) => {
      if (!this.active || !this.callbacks?.canInteract()) return;
      this.setPointerNDC(event.clientX, event.clientY);
      if (this.mode === 'farm') {
        const plot = this.pickPlot();
        if (plot >= 0 && plot !== this.selectedPlot) {
          this.selectedPlot = plot;
          this.refreshHighlights();
        }
      } else {
        const slot = this.pickDecorSlot();
        if (slot >= 0 && slot !== this.selectedDecorSlot) {
          this.selectedDecorSlot = slot;
          this.refreshHighlights();
        }
      }
    });
    this.canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.active || !this.callbacks?.canInteract()) return;
      this.setPointerNDC(event.clientX, event.clientY);
      if (this.mode === 'farm') {
        const plot = this.pickPlot();
        if (plot < 0) return;
        this.selectedPlot = plot;
        this.refreshHighlights();
        this.callbacks.onPlotSelected(plot);
      } else {
        const slot = this.pickDecorSlot();
        if (slot < 0) return;
        this.selectedDecorSlot = slot;
        this.refreshHighlights();
        this.callbacks.onDecorSlotSelected(slot);
      }
    });
  }

  /** Normalized device coordinates, fed by UICoordinator / pointer events. */
  setPointerNDC(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
  }

  setActive(active: boolean, mode: FarmInteractionMode = 'farm'): void {
    this.active = active;
    this.mode = mode;
    this.refreshHighlights();
  }

  setMode(mode: FarmInteractionMode): void {
    this.mode = mode;
    this.refreshHighlights();
  }

  setSelectedPlot(index: number): void {
    this.selectedPlot = index;
    this.refreshHighlights();
  }

  setSelectedDecorSlot(index: number): void {
    this.selectedDecorSlot = index;
    this.refreshHighlights();
  }

  selectedSlot(): number {
    return this.mode === 'farm' ? this.selectedPlot : this.selectedDecorSlot;
  }

  moveFarmSelection(dx: number, dy: number): void {
    const cols = FARM_LAYOUT.cols;
    const currentCol = this.selectedPlot % cols;
    const currentRow = Math.floor(this.selectedPlot / cols);
    const nextCol = Math.max(0, Math.min(cols - 1, currentCol + dx));
    const nextRow = Math.max(0, Math.min(FARM_LAYOUT.rows - 1, currentRow + dy));
    const next = nextRow * cols + nextCol;
    if (next === this.selectedPlot) return;
    this.selectedPlot = next;
    this.refreshHighlights();
  }

  moveDecorSelection(dx: number, dy: number): void {
    const step = dx + dy;
    if (step === 0) return;
    this.selectedDecorSlot =
      (this.selectedDecorSlot + step + DECOR_ANCHORS.length) % DECOR_ANCHORS.length;
    this.refreshHighlights();
  }

  private pickPlot(): number {
    if (!this.pickGround()) return -1;
    return this.farm.nearestPlot(this.planeHit.x, this.planeHit.z, 2.3);
  }

  private pickDecorSlot(): number {
    if (!this.pickGround()) return -1;
    let best = -1;
    let bestDist = 1.9;
    for (let i = 0; i < DECOR_ANCHORS.length; i++) {
      const anchor = DECOR_ANCHORS[i];
      const dist = Math.hypot(this.planeHit.x - anchor.x, this.planeHit.z - anchor.z);
      if (dist < bestDist) {
        best = i;
        bestDist = dist;
      }
    }
    return best;
  }

  private pickGround(): boolean {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster.ray.intersectPlane(this.groundPlane, this.planeHit) !== null;
  }

  private refreshHighlights(): void {
    if (this.plotHighlight) {
      if (this.active && this.mode === 'farm') {
        const center = plotCenter(this.selectedPlot);
        const y = this.terrain.getHeight(center.x, center.z) + 0.1;
        this.plotHighlight.position.set(center.x, y, center.z);
        this.plotHighlight.visible = true;
      } else {
        this.plotHighlight.visible = false;
      }
    }
    if (this.anchorRings) {
      this.anchorRings.visible = this.active && this.mode === 'decor';
      if (this.anchorRings.visible) {
        for (let i = 0; i < DECOR_ANCHORS.length; i++) {
          const selected = i === this.selectedDecorSlot;
          this.anchorRings.setColorAt(
            i,
            selected ? new THREE.Color(0xfff4c8) : new THREE.Color(0xffd66b),
          );
        }
        this.anchorColorsDirty = true;
      }
    }
  }

  update(dt: number, farm: FarmSystem): void {
    this.farm = farm;
    this.pulse += dt;
    if (this.plotHighlight.visible) {
      const pulse = 1 + Math.sin(this.pulse * 2.6) * 0.018;
      this.plotHighlight.scale.set(pulse, 1, pulse);
      (this.plotHighlight.material as THREE.MeshBasicMaterial).opacity =
        0.82 + Math.sin(this.pulse * 2.6) * 0.12;
    }
    if (this.anchorRings.visible) {
      (this.anchorRings.material as THREE.MeshBasicMaterial).opacity =
        0.5 + Math.sin(this.pulse * 2.2) * 0.18;
      if (this.anchorColorsDirty && this.anchorRings.instanceColor) {
        this.anchorRings.instanceColor.needsUpdate = true;
        this.anchorColorsDirty = false;
      }
    }
  }
}
