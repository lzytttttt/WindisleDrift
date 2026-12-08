import * as THREE from 'three';
import { BEACONS } from '../config/worldConfig';
import type { AtmosphereState } from '../core/Atmosphere';
import type { EventBus } from '../core/EventBus';
import type { BeaconDef } from '../core/types';
import type { TerrainSampler } from './TerrainSampler';
import type { WaterSampler } from './WaterSampler';
import type { VehicleVFX } from '../vehicle/VehicleVFX';

function makeHaloTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.32, 'rgba(255,235,170,0.85)');
  grad.addColorStop(1, 'rgba(255,210,120,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface BeaconRuntime {
  def: BeaconDef;
  baseY: number;
  collected: boolean;
  phase: number;
  x: number;
  z: number;
}

/**
 * 12 wind-chime beacons: wooden posts, brass bells and ribbons. Auto-resonates
 * within 10 m, or with a horn blast within 18 m. All 12 trigger the star-wind
 * celebration.
 */
export class BeaconSystem {
  readonly group = new THREE.Group();
  private events: EventBus;
  private vfx: VehicleVFX;
  private beacons: BeaconRuntime[] = [];
  private posts: THREE.InstancedMesh;
  private bells: THREE.InstancedMesh;
  private ribbons: THREE.InstancedMesh;
  private buoys: THREE.InstancedMesh;
  private halo: THREE.Points;
  private haloPositions: Float32Array;
  private haloColors: Float32Array;
  private bellColor = new THREE.Color();
  private collectedCount = 0;
  private matrix = new THREE.Matrix4();
  private quat = new THREE.Quaternion();
  private pos = new THREE.Vector3();
  private scale = new THREE.Vector3(1, 1, 1);
  private euler = new THREE.Euler();
  private lastNear: number | null = null;
  private time = 0;
  private complete = false;

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSampler,
    water: WaterSampler,
    events: EventBus,
    vfx: VehicleVFX,
  ) {
    this.events = events;
    this.vfx = vfx;

    for (const def of BEACONS) {
      const ground = terrain.getHeight(def.x, def.z);
      const baseY = def.water ? Math.max(water.getSurface(def.x, def.z, 0), ground) + 0.12 : ground;
      this.beacons.push({
        def,
        baseY,
        collected: false,
        phase: def.id * 0.73,
        x: def.x,
        z: def.z,
      });
    }

    const woodMat = new THREE.MeshToonMaterial({ color: 0x7a5638 });
    const brassMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const ribbonMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    const buoyMat = new THREE.MeshToonMaterial({ color: 0xe05a47 });

    this.posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.09, 2.5, 7), woodMat, 12);
    this.bells = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.26, 1), brassMat, 12);
    this.ribbons = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.13, 1.1), ribbonMat, 12);
    this.buoys = new THREE.InstancedMesh(new THREE.TorusGeometry(0.55, 0.13, 6, 16), buoyMat, 4);
    for (const mesh of [this.posts, this.bells, this.ribbons, this.buoys]) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
    }
    this.bells.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(12 * 3), 3);
    this.ribbons.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(12 * 3), 3);

    this.haloPositions = new Float32Array(12 * 3);
    this.haloColors = new Float32Array(12 * 3);
    const haloGeo = new THREE.BufferGeometry();
    haloGeo.setAttribute('position', new THREE.BufferAttribute(this.haloPositions, 3).setUsage(THREE.DynamicDrawUsage));
    haloGeo.setAttribute('color', new THREE.BufferAttribute(this.haloColors, 3).setUsage(THREE.DynamicDrawUsage));
    const haloMat = new THREE.PointsMaterial({
      map: makeHaloTexture(),
      size: 0.62,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      sizeAttenuation: true,
    });
    this.halo = new THREE.Points(haloGeo, haloMat);
    this.halo.frustumCulled = false;
    this.group.add(this.halo);

    let buoyIndex = 0;
    for (const b of this.beacons) {
      this.setLit(b, false, 0);
      if (b.def.water) {
        const baseMatrix = new THREE.Matrix4().compose(
          new THREE.Vector3(b.x, b.baseY + 0.05, b.z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
          new THREE.Vector3(1, 1, 1),
        );
        this.buoys.setMatrixAt(buoyIndex++, baseMatrix);
      }
    }
    this.buoys.count = buoyIndex;
    this.buoys.instanceMatrix.needsUpdate = true;
    this.updateMatrices(0);
    scene.add(this.group);
  }

  /** Low quality keeps the posts/bells but drops ribbons and halo glow. */
  setLowDetail(low: boolean): void {
    this.ribbons.visible = !low;
    this.halo.visible = !low;
  }

  /** Restore collected chimes from the v0.2 save without replaying rewards. */
  restore(ids: number[]): void {
    const set = new Set(ids);
    let count = 0;
    for (const b of this.beacons) {
      if (set.has(b.def.id)) {
        b.collected = true;
        this.setLit(b, true, 0);
        count++;
      }
    }
    this.collectedCount = count;
    this.complete = count >= this.beacons.length;
    this.updateMatrices(0);
  }

  private setLit(b: BeaconRuntime, lit: boolean, time: number): void {
    const listIndex = b.def.id;
    if (lit) {
      const pulse = 0.82 + Math.sin(time * 2.4 + b.phase) * 0.18;
      this.bellColor.setRGB(2.15 * pulse, 1.72 * pulse, 0.85 * pulse);
      this.bells.setColorAt(listIndex, this.bellColor);
      this.bellColor.setRGB(0.95, 0.42, 0.3);
      this.ribbons.setColorAt(listIndex, this.bellColor);
      this.haloColors[listIndex * 3] = 1.4;
      this.haloColors[listIndex * 3 + 1] = 1.1;
      this.haloColors[listIndex * 3 + 2] = 0.5;
    } else {
      this.bellColor.setRGB(0.42, 0.33, 0.2);
      this.bells.setColorAt(listIndex, this.bellColor);
      this.bellColor.setRGB(0.55, 0.43, 0.3);
      this.ribbons.setColorAt(listIndex, this.bellColor);
      this.haloColors[listIndex * 3] = 0;
      this.haloColors[listIndex * 3 + 1] = 0;
      this.haloColors[listIndex * 3 + 2] = 0;
    }
    this.bells.instanceColor!.needsUpdate = true;
    this.ribbons.instanceColor!.needsUpdate = true;
  }

  private updateMatrices(time: number): void {
    const sin = Math.sin;
    for (const b of this.beacons) {
      const id = b.def.id;
      const bob = b.def.water ? sin(time * 1.4 + b.phase) * 0.07 : 0;
      const base = b.baseY + bob;
      const breathe = b.collected ? 1.0 + sin(time * 2.4 + b.phase) * 0.06 : 1.0 + sin(time * 1.1 + b.phase) * 0.025;

      this.pos.set(b.x, base + 1.25, b.z);
      this.quat.identity();
      this.scale.set(1, 1, 1);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.posts.setMatrixAt(id, this.matrix);

      this.pos.set(b.x, base + 2.55, b.z);
      this.scale.setScalar(breathe);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.bells.setMatrixAt(id, this.matrix);

      this.euler.set(0, sin(time * 1.4 + b.phase) * 0.35, sin(time * 1.8 + b.phase) * 0.16);
      this.quat.setFromEuler(this.euler);
      this.pos.set(b.x + 0.2, base + 1.92, b.z);
      this.scale.set(1, 1, 1);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.ribbons.setMatrixAt(id, this.matrix);

      this.haloPositions[id * 3] = b.x;
      this.haloPositions[id * 3 + 1] = base + 2.55;
      this.haloPositions[id * 3 + 2] = b.z;
    }
    this.posts.instanceMatrix.needsUpdate = true;
    this.bells.instanceMatrix.needsUpdate = true;
    this.ribbons.instanceMatrix.needsUpdate = true;
    (this.halo.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  private collect(b: BeaconRuntime): void {
    if (b.collected) return;
    b.collected = true;
    this.collectedCount++;
    this.setLit(b, true, this.time);
    this.events.emit('beacon-collected', {
      id: b.def.id,
      name: b.def.name,
      count: this.collectedCount,
      total: this.beacons.length,
    });
    this.vfx.goldenBurst(b.x, b.baseY + 2.2, b.z);
    if (this.collectedCount >= this.beacons.length && !this.complete) {
      this.complete = true;
      this.events.emit('beacons-complete', { total: this.beacons.length });
    }
  }

  /** Called when the player sounds the horn. */
  hornResonate(px: number, pz: number): void {
    let nearest: BeaconRuntime | null = null;
    let best = 18;
    for (const b of this.beacons) {
      if (b.collected) continue;
      const d = Math.hypot(b.x - px, b.z - pz);
      if (d < best) {
        best = d;
        nearest = b;
      }
    }
    if (nearest) {
      this.collect(nearest);
    }
  }

  update(_dt: number, time: number, playerX: number, playerZ: number, _atm: AtmosphereState): void {
    this.time = time;
    this.updateMatrices(time);

    let near: BeaconRuntime | null = null;
    let nearDist = Infinity;
    for (const b of this.beacons) {
      if (b.collected) continue;
      const d = Math.hypot(b.x - playerX, b.z - playerZ);
      if (d < 9) {
        this.collect(b);
      }
      if (d < nearDist) {
        near = b;
        nearDist = d;
      }
    }
    if (near && nearDist < 22) {
      if (this.lastNear !== near.def.id) {
        this.lastNear = near.def.id;
        this.events.emit('beacon-near', { active: true, name: near.def.name });
      }
    } else if (this.lastNear !== null) {
      this.lastNear = null;
      this.events.emit('beacon-near', { active: false, name: '' });
    }

    for (const b of this.beacons) {
      if (b.collected) {
        const pulse = 0.82 + Math.sin(time * 2.4 + b.phase) * 0.18;
        this.bellColor.setRGB(2.15 * pulse, 1.72 * pulse, 0.85 * pulse);
        this.bells.setColorAt(b.def.id, this.bellColor);
      }
    }
    this.bells.instanceColor!.needsUpdate = true;
    (this.halo.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Nearest uncollected beacon for the compass. */
  nearestUncollected(px: number, pz: number): { x: number; z: number; name: string; distance: number } | null {
    let best: BeaconRuntime | null = null;
    let bestDist = Infinity;
    for (const b of this.beacons) {
      if (b.collected) continue;
      const d = Math.hypot(b.x - px, b.z - pz);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best ? { x: best.x, z: best.z, name: best.def.name, distance: bestDist } : null;
  }

  get progress(): number {
    return this.collectedCount;
  }

  get total(): number {
    return this.beacons.length;
  }
}
