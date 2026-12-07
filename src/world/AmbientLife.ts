import * as THREE from 'three';
import type { AtmosphereState } from '../core/Atmosphere';
import { createRng } from '../core/utils';
import { snowFragmentShader, snowVertexShader } from '../shaders/ambientShader';
import type { LandmarksBuilder } from './LandmarksBuilder';
import type { TerrainSampler } from './TerrainSampler';

function makeSoftTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Low-cost ambient life: snow over the cloud peak, drifting petals, circling
 * gulls, fireflies after dusk and a curl of cottage chimney smoke.
 */
export class AmbientLife {
  readonly group = new THREE.Group();
  private rng = createRng(11037);
  private soft = makeSoftTexture();
  private snowPoints: THREE.Points;
  private snowPositions = new Float32Array(450 * 3);
  private snowSpeeds = new Float32Array(450);
  private snowPhases = new Float32Array(450);
  private snowUniforms: Record<string, THREE.IUniform>;

  private petalMesh: THREE.InstancedMesh;
  private petalData: { x: number; y: number; z: number; phase: number; spin: number; speed: number; cx: number; cz: number; r: number }[] = [];
  private petalMatrix = new THREE.Matrix4();
  private petalPos = new THREE.Vector3();
  private petalQuat = new THREE.Quaternion();
  private petalScale = new THREE.Vector3(1, 1, 1);
  private petalEuler = new THREE.Euler();

  private gullMesh: THREE.InstancedMesh;
  private gulls: { cx: number; cz: number; radius: number; height: number; speed: number; phase: number; scale: number }[] = [];
  private gullMat: THREE.MeshBasicMaterial;
  private gullQuat = new THREE.Quaternion();
  private gullEuler = new THREE.Euler();
  private gullScale = new THREE.Vector3(1, 1, 1);

  private fireflyPoints: THREE.Points;
  private fireflyPositions = new Float32Array(240 * 3);
  private fireflyBase = new Float32Array(240 * 3);
  private fireflyColors = new Float32Array(240 * 3);
  private fireflyPhases = new Float32Array(240);
  private fireflyMat: THREE.PointsMaterial;

  private smoke: THREE.InstancedMesh;
  private smokeData: { phase: number; x: number; y: number; z: number; drift: number }[] = [];
  private smokeQuat = new THREE.Quaternion();
  private smokePos = new THREE.Vector3();
  private smokeScale = new THREE.Vector3(1, 1, 1);
  private snowBoostTimer = 0;


  constructor(scene: THREE.Scene, terrain: TerrainSampler, landmarks: LandmarksBuilder) {
    // ---- snow over the cloud peak --------------------------------------
    for (let i = 0; i < 450; i++) {
      const i3 = i * 3;
      this.snowPositions[i3] = -80 + this.rng() * 150;
      this.snowPositions[i3 + 1] = 16 + this.rng() * 40;
      this.snowPositions[i3 + 2] = -180 + this.rng() * 130;
      this.snowSpeeds[i] = 1.2 + this.rng() * 2.6;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < 450; i++) {
      this.snowPhases[i] = this.rng();
    }
    snowGeo.setAttribute('aPhase', new THREE.BufferAttribute(this.snowPhases, 1).setUsage(THREE.StaticDrawUsage));
    this.snowUniforms = {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0xf7fbff) },
      uOpacity: { value: 0.85 },
      uMap: { value: this.soft },
    };
    const snowMat = new THREE.ShaderMaterial({
      vertexShader: snowVertexShader,
      fragmentShader: snowFragmentShader,
      uniforms: this.snowUniforms,
      transparent: true,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.group.add(this.snowPoints);

    // ---- petals over the flower sea / meadow ---------------------------
    const petalGeo = new THREE.BufferGeometry();
    petalGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [0, 0.09, 0, 0.1, 0, 0, 0, -0.09, 0, 0, 0.09, 0, 0, -0.09, 0, -0.1, 0, 0],
        3,
      ),
    );
    petalGeo.computeVertexNormals();
    const petalMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
    this.petalMesh = new THREE.InstancedMesh(petalGeo, petalMat, 320);
    this.petalMesh.frustumCulled = false;
    const petalPalette = [0xffadc6, 0xffe066, 0x6eb5ff, 0xfff8e7];
    const petalColor = new THREE.Color();
    for (let i = 0; i < 320; i++) {
      const flowerZone = i < 220;
      const cx = flowerZone ? 92 : 4;
      const cz = flowerZone ? -2 : 10;
      const radius = flowerZone ? 70 : 34;
      const ang = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * radius;
      const x = cx + Math.cos(ang) * r;
      const z = cz + Math.sin(ang) * r;
      const ground = terrain.getHeight(x, z);
      this.petalData.push({
        x,
        y: ground + 1 + this.rng() * 7,
        z,
        phase: this.rng() * Math.PI * 2,
        spin: this.rng() * Math.PI * 2,
        speed: 0.25 + this.rng() * 0.5,
        cx,
        cz,
        r: radius,
      });
      petalColor.setHex(petalPalette[Math.floor(this.rng() * petalPalette.length)]);
      this.petalMesh.setColorAt(i, petalColor);
    }
    if (this.petalMesh.instanceColor) this.petalMesh.instanceColor.needsUpdate = true;
    this.group.add(this.petalMesh);

    // ---- gull V geometry ------------------------------------------------
    const gullGeo = new THREE.BufferGeometry();
    gullGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          0, 0, 0.28, -1.35, 0.05, -0.38, -0.12, 0, -0.05,
          0, 0, 0.28, 0.12, 0, -0.05, 1.35, 0.05, -0.38,
          0, 0.02, 0.35, -0.16, 0.04, -0.1, 0.16, 0.04, -0.1,
        ],
        3,
      ),
    );
    gullGeo.computeVertexNormals();
    this.gullMat = new THREE.MeshBasicMaterial({ color: 0xfffdf4, side: THREE.DoubleSide, transparent: true, opacity: 1 });
    this.gullMesh = new THREE.InstancedMesh(gullGeo, this.gullMat, 16);
    this.gullMesh.frustumCulled = false;
    for (let i = 0; i < 16; i++) {
      const aroundIsland = i >= 9;
      this.gulls.push({
        cx: aroundIsland ? 25 : 20 + this.rng() * 55,
        cz: aroundIsland ? 168 : 105 + this.rng() * 40,
        radius: aroundIsland ? 22 + this.rng() * 34 : 28 + this.rng() * 55,
        height: aroundIsland ? 18 + this.rng() * 16 : 22 + this.rng() * 20,
        speed: (0.08 + this.rng() * 0.07) * (this.rng() > 0.5 ? 1 : -1),
        phase: this.rng() * Math.PI * 2,
        scale: 0.8 + this.rng() * 0.9,
      });
    }
    this.group.add(this.gullMesh);

    // ---- fireflies ------------------------------------------------------
    for (let i = 0; i < 240; i++) {
      const zone = i % 3;
      let x = 0;
      let z = 0;
      if (zone === 0) {
        x = -8 + (this.rng() - 0.5) * 18;
        z = 6 + (this.rng() - 0.5) * 18;
      } else if (zone === 1) {
        x = 84 + (this.rng() - 0.5) * 46;
        z = -2 + (this.rng() - 0.5) * 38;
      } else {
        x = -72 + (this.rng() - 0.5) * 26;
        z = 10 + (this.rng() - 0.5) * 34;
      }
      const ground = terrain.getHeight(x, z);
      const i3 = i * 3;
      const y = ground + 0.6 + this.rng() * 4.5;
      this.fireflyBase[i3] = x;
      this.fireflyBase[i3 + 1] = y;
      this.fireflyBase[i3 + 2] = z;
      this.fireflyPositions[i3] = x;
      this.fireflyPositions[i3 + 1] = y;
      this.fireflyPositions[i3 + 2] = z;
      this.fireflyPhases[i] = this.rng() * Math.PI * 2;
      const warm = this.rng() > 0.35;
      this.fireflyColors[i3] = warm ? 1.0 : 0.55;
      this.fireflyColors[i3 + 1] = warm ? 0.85 : 0.95;
      this.fireflyColors[i3 + 2] = warm ? 0.42 : 0.8;
    }
    const fireflyGeo = new THREE.BufferGeometry();
    fireflyGeo.setAttribute('position', new THREE.BufferAttribute(this.fireflyPositions, 3).setUsage(THREE.DynamicDrawUsage));
    fireflyGeo.setAttribute('color', new THREE.BufferAttribute(this.fireflyColors, 3).setUsage(THREE.DynamicDrawUsage));
    this.fireflyMat = new THREE.PointsMaterial({
      map: this.soft,
      size: 0.6,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      sizeAttenuation: true,
    });
    this.fireflyPoints = new THREE.Points(fireflyGeo, this.fireflyMat);
    this.fireflyPoints.frustumCulled = false;
    this.group.add(this.fireflyPoints);

    // ---- chimney smoke --------------------------------------------------
    const smokeGeo = new THREE.SphereGeometry(0.3, 8, 6);
    const smokeMat = new THREE.MeshBasicMaterial({ color: 0xf5f7f7, transparent: true, opacity: 0.3, depthWrite: false });
    this.smoke = new THREE.InstancedMesh(smokeGeo, smokeMat, 10);
    this.smoke.frustumCulled = false;
    for (let i = 0; i < 10; i++) {
      this.smokeData.push({
        phase: (i / 10) * Math.PI * 2,
        x: 0,
        y: 0,
        z: 0,
        drift: this.rng() * 0.5 + 0.3,
      });
    }
    this.group.add(this.smoke);

    this.chimney = landmarks.chimneyPosition.clone();
    scene.add(this.group);
  }

  private chimney: THREE.Vector3;

  /** Bell ring makes the snow dance harder for a few seconds. */
  accelerateSnow(seconds: number): void {
    this.snowBoostTimer = Math.max(this.snowBoostTimer, seconds);
  }

  update(dt: number, time: number, atm: AtmosphereState): void {
    const night = atm.starStrength;
    this.snowBoostTimer = Math.max(0, this.snowBoostTimer - dt);
    const snowBoost = this.snowBoostTimer > 0 ? 2.4 : 1;

    // snow
    for (let i = 0; i < 450; i++) {
      const i3 = i * 3;
      this.snowPositions[i3 + 1] -= this.snowSpeeds[i] * snowBoost * dt;
      this.snowPositions[i3] += Math.sin(time * 0.7 + i) * 0.22 * snowBoost * dt;
      this.snowPositions[i3 + 2] += 0.32 * snowBoost * dt;
      if (this.snowPositions[i3 + 1] < 15) {
        this.snowPositions[i3 + 1] = 48 + this.rng() * 8;
        this.snowPositions[i3] = -80 + this.rng() * 150;
        this.snowPositions[i3 + 2] = -180 + this.rng() * 130;
      }
    }
    (this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.snowUniforms.uTime.value = time;
    (this.snowUniforms.uColor.value as THREE.Color).copy(atm.snowLit);

    // petals
    for (let i = 0; i < this.petalData.length; i++) {
      const p = this.petalData[i];
      p.phase += p.speed * dt;
      p.x += (Math.sin(p.phase) * 0.6 + 0.32) * dt;
      p.z += Math.cos(p.phase * 0.7) * 0.45 * dt;
      p.y -= 0.18 * dt;
      const dx = p.x - p.cx;
      const dz = p.z - p.cz;
      if (dx * dx + dz * dz > p.r * p.r || p.y < 0.5) {
        const ang = this.rng() * Math.PI * 2;
        const rr = Math.sqrt(this.rng()) * p.r;
        p.x = p.cx + Math.cos(ang) * rr;
        p.z = p.cz + Math.sin(ang) * rr;
        p.y = 6 + this.rng() * 8;
      }
      this.petalEuler.set(p.phase * 1.7, p.phase * 2.3, p.phase * 1.1);
      this.petalQuat.setFromEuler(this.petalEuler);
      this.petalPos.set(p.x, p.y, p.z);
      this.petalScale.set(0.8 + Math.sin(p.phase) * 0.2, 0.8, 0.8);
      this.petalMatrix.compose(this.petalPos, this.petalQuat, this.petalScale);
      this.petalMesh.setMatrixAt(i, this.petalMatrix);
    }
    this.petalMesh.instanceMatrix.needsUpdate = true;

    // gulls
    const gullVisibility = 1 - night * 0.92;
    this.gullMat.opacity = gullVisibility;
    this.gullMesh.visible = gullVisibility > 0.02;
    for (let i = 0; i < this.gulls.length; i++) {
      const g = this.gulls[i];
      const a = g.phase + time * g.speed;
      const x = g.cx + Math.cos(a) * g.radius;
      const z = g.cz + Math.sin(a) * g.radius;
      const y = g.height + Math.sin(time * 0.9 + g.phase) * 1.4;
      this.gullEuler.set(0, -a + Math.PI / 2, Math.sin(time * 2.2 + g.phase) * 0.22);
      this.gullQuat.setFromEuler(this.gullEuler);
      this.gullScale.setScalar(g.scale);
      this.petalPos.set(x, y, z);
      this.petalMatrix.compose(this.petalPos, this.gullQuat, this.gullScale);
      this.gullMesh.setMatrixAt(i, this.petalMatrix);
    }
    this.gullMesh.instanceMatrix.needsUpdate = true;

    // fireflies
    const fireflyOpacity = Math.max(Math.max(0, night - 0.1) * 1.1, atm.lampStrength > 0.9 ? 0.22 : 0);
    this.fireflyMat.opacity = fireflyOpacity;
    this.fireflyPoints.visible = fireflyOpacity > 0.02;
    if (this.fireflyPoints.visible) {
      for (let i = 0; i < 240; i++) {
        const i3 = i * 3;
        const phase = this.fireflyPhases[i];
        this.fireflyPositions[i3] = this.fireflyBase[i3] + Math.sin(time * 0.5 + phase) * 0.9;
        this.fireflyPositions[i3 + 1] = this.fireflyBase[i3 + 1] + Math.sin(time * 0.7 + phase * 1.7) * 0.7;
        this.fireflyPositions[i3 + 2] = this.fireflyBase[i3 + 2] + Math.cos(time * 0.42 + phase) * 0.9;
        const glow = 0.25 + 0.75 * Math.pow(Math.max(0, Math.sin(time * 2.2 + phase * 3.0)), 2);
        const alpha = glow * fireflyOpacity;
        this.fireflyColors[i3] = (i % 3 === 2 ? 0.55 : 1.0) * alpha;
        this.fireflyColors[i3 + 1] = (i % 3 === 2 ? 0.95 : 0.86) * alpha;
        this.fireflyColors[i3 + 2] = (i % 3 === 2 ? 0.8 : 0.42) * alpha;
      }
      (this.fireflyPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.fireflyPoints.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }

    // smoke
    for (let i = 0; i < 10; i++) {
      const s = this.smokeData[i];
      const t = ((time * 0.22 + i / 10) % 1 + 1) % 1;
      this.smokePos.set(
        this.chimney.x + Math.sin(t * 5 + s.phase) * 0.7 * t + t * 0.8,
        this.chimney.y + t * 7.2,
        this.chimney.z + Math.cos(t * 4 + s.phase) * 0.5 * t,
      );
      this.smokeScale.setScalar(0.45 + t * 2.2);
      this.petalMatrix.compose(this.smokePos, this.smokeQuat, this.smokeScale);
      this.smoke.setMatrixAt(i, this.petalMatrix);
    }
    this.smoke.instanceMatrix.needsUpdate = true;
  }
}
