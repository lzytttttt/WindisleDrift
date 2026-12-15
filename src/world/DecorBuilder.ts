import * as THREE from 'three';
import type { AtmosphereState } from '../core/Atmosphere';
import { DECOR_ANCHORS, type DecorId } from '../config/v08Config';
import { DECOR_LIGHT_BUDGET } from '../config/v10Config';
import type { DecorSystem } from '../gameplay/DecorSystem';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import { disposeObject3D } from '../utils/disposeObject3D';
import { patchGhibliToonMaterial } from '../shaders/ghibliToonPatch';
import { bakeGeometryBottomAO } from '../utils/bakeVertexAO';
import { catenaryPoints, roundedBoxGeometry } from '../utils/modelCraft';
import type { LoadedArtTextures } from '../utils/TextureLibrary';
import type { TerrainSampler } from './TerrainSampler';

interface DecorModel {
  group: THREE.Group;
  spinner: THREE.Group | null;
  glow: THREE.Mesh | null;
  jelly: THREE.Group | null;
  fireflies: THREE.Group | null;
  chimeTubes: THREE.Mesh[];
  lightAnchor: THREE.Vector3;
}

interface DecorSlot {
  group: THREE.Group;
  decorId: DecorId | null;
  model: DecorModel | null;
}

interface LanternBinding {
  anchor: THREE.Vector3;
  glow: THREE.Mesh | null;
  intensity: number;
}

/**
 * v1.0 homestead decoration builder.
 *
 * - Lazy slot materialisation: only placed props exist in GPU memory.
 * - A fixed 3-light pool follows the nearest lanterns; every other lantern
 *   keeps its emissive glass core and additive halo.
 * - Every geometry / material created here is released by dispose().
 */
export class DecorBuilder {
  readonly group = new THREE.Group();
  private terrain: TerrainSampler;
  private gradient: THREE.Texture;
  private woodMat: THREE.MeshToonMaterial;
  private stoneMat: THREE.MeshToonMaterial;
  private colorMat: THREE.MeshToonMaterial;
  private glowMat: THREE.MeshBasicMaterial;
  private waterMat: THREE.MeshBasicMaterial;
  private ropeMat: THREE.MeshToonMaterial;
  private fireflyGeo: THREE.SphereGeometry;
  private fireflyMat: THREE.MeshBasicMaterial;
  private slots: DecorSlot[] = [];
  private marketGroup = new THREE.Group();
  private marketLanterns: THREE.Mesh[] = [];
  private lanternBindings: LanternBinding[] = [];
  private lanternLightPool: THREE.PointLight[] = [];
  private lastRevision = -1;
  private lastMarketDay = false;
  private lightSortTimer = 0;
  private focus = new THREE.Vector3();
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSampler,
    art: LoadedArtTextures,
    decorSystem: DecorSystem,
  ) {
    this.terrain = terrain;
    this.group.name = 'HomesteadDecor';
    this.gradient = makeToonGradient();
    this.woodMat = patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        map: art.paintedWood,
        vertexColors: true,
        gradientMap: this.gradient,
      }),
      { rimScale: 0.75 },
    );
    this.stoneMat = patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        map: art.paintedCliff,
        vertexColors: true,
        gradientMap: this.gradient,
      }),
      { rimScale: 0.75 },
    );
    this.colorMat = patchGhibliToonMaterial(
      makeToonVertexMaterial(this.gradient),
      { rimScale: 0.85 },
    );
    this.glowMat = new THREE.MeshBasicMaterial({
      color: 0xffb45e,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.waterMat = new THREE.MeshBasicMaterial({
      color: 0x9fe8ef,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
    });
    this.ropeMat = patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({ color: 0xb49a71, gradientMap: this.gradient }),
      { rimScale: 0.65 },
    );
    this.fireflyGeo = new THREE.SphereGeometry(0.045, 6, 6);
    this.fireflyMat = new THREE.MeshBasicMaterial({
      color: 0xfff1a8,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    for (const material of [
      this.woodMat,
      this.stoneMat,
      this.colorMat,
      this.glowMat,
      this.waterMat,
      this.ropeMat,
      this.fireflyMat,
    ]) {
      material.userData.sharedResource = true;
    }
    this.fireflyGeo.userData.sharedResource = true;
    this.gradient.userData.sharedResource = true;

    for (let i = 0; i < DECOR_ANCHORS.length; i++) this.buildSlot(i);
    for (let i = 0; i < DECOR_LIGHT_BUDGET.maxPointLights; i++) {
      const light = new THREE.PointLight(
        0xffb45e,
        0,
        DECOR_LIGHT_BUDGET.lightDistance,
        DECOR_LIGHT_BUDGET.lightDecay,
      );
      light.position.set(0, -100, 0);
      this.lanternLightPool.push(light);
      this.group.add(light);
    }
    this.buildMarket();
    scene.add(this.group);
    this.group.add(this.marketGroup);
    this.sync(decorSystem);
  }

  private buildSlot(index: number): void {
    const anchor = DECOR_ANCHORS[index];
    const group = new THREE.Group();
    group.position.set(anchor.x, this.terrain.getHeight(anchor.x, anchor.z) + 0.02, anchor.z);
    group.rotation.y = anchor.rotationY;
    this.group.add(group);
    this.slots.push({ group, decorId: null, model: null });
  }

  private mesh(
    builder: ColoredMeshBuilder,
    material: THREE.Material,
    name: string,
  ): THREE.Mesh | null {
    const mesh = builder.build(material);
    if (!mesh) return null;
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildModel(id: DecorId): DecorModel {
    const group = new THREE.Group();
    const wood = new ColoredMeshBuilder();
    const stone = new ColoredMeshBuilder();
    const color = new ColoredMeshBuilder();
    let spinner: THREE.Group | null = null;
    let glow: THREE.Mesh | null = null;
    let jelly: THREE.Group | null = null;
    let fireflies: THREE.Group | null = null;
    const chimeTubes: THREE.Mesh[] = [];

    if (id === 'flower_arch') {
      for (const side of [-1, 1]) {
        wood.add(bakeGeometryBottomAO(new THREE.CylinderGeometry(0.09, 0.125, 2.15, 8), 0.9, 0.22), 0xdcc09b, side * 0.8, 1.07, 0);
        stone.add(new THREE.CylinderGeometry(0.2, 0.26, 0.18, 8), 0xc8c5b8, side * 0.8, 0.09, 0);
        stone.add(new THREE.TorusGeometry(0.19, 0.035, 5, 10), 0xb9b5a8, side * 0.8, 0.2, 0, Math.PI / 2);
      }
      // double timber arch + inner curved brace
      wood.add(new THREE.TorusGeometry(0.82, 0.085, 8, 22, Math.PI), 0xe2c69f, 0, 2.08, 0);
      wood.add(new THREE.TorusGeometry(0.68, 0.04, 6, 20, Math.PI), 0xcfae82, 0, 2.08, 0.02);
      // leafy garland winding around the arch, dotted with blossoms
      for (let i = 0; i <= 26; i++) {
        const a = (i / 26) * Math.PI;
        const side = i % 2 === 0 ? 1 : -1;
        const px = Math.cos(a) * 0.82;
        const py = 2.08 + Math.sin(a) * 0.82;
        const pz = side * 0.09;
        color.add(new THREE.SphereGeometry(0.105, 6, 4), i % 3 === 0 ? 0x6da55d : 0x89bf6b, px, py, pz, 0, a, 0, 1.35, 0.55, 0.9);
        if (i % 2 === 0) {
          const fc = i % 6 === 0 ? 0xff9ebd : i % 6 === 2 ? 0xfff1a8 : 0xfff5e8;
          color.add(new THREE.SphereGeometry(0.085, 6, 4), fc, px + Math.cos(a) * 0.1, py + Math.sin(a) * 0.1, pz * 1.6, 0, 0, 0, 1, 0.72, 1);
        }
        if (i % 4 === 0) {
          color.add(new THREE.ConeGeometry(0.055, 0.26, 4), 0x7ab068, px, py - 0.16, -0.1, Math.PI, 0, 0);
        }
      }
      for (let i = 0; i < 10; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const yy = 0.28 + i * 0.17;
        color.add(new THREE.SphereGeometry(0.085, 5, 4), i % 3 === 0 ? 0x6da55d : 0x8ac06c, side * 0.8 + Math.sin(i * 1.9) * 0.13, yy, 0.08, 0, 0, side * 0.5, 1.2, 0.8, 0.9);
        if (i % 2 === 0) {
          color.add(new THREE.SphereGeometry(0.07, 6, 4), i % 4 === 0 ? 0xff92b4 : 0xfff0a4, side * 0.88 + Math.sin(i) * 0.14, yy + 0.05, 0.14);
        }
      }
      // hanging flower baskets at the arch crown
      for (const side of [-1, 1]) {
        wood.add(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 4), 0x8f6b44, side * 0.46, 2.56, 0.12);
        color.add(new THREE.SphereGeometry(0.14, 7, 5), 0xb78552, side * 0.46, 2.4, 0.12);
        color.add(new THREE.SphereGeometry(0.17, 7, 5), 0xff9ebd, side * 0.46, 2.5, 0.12, 0, 0, 0, 1.1, 0.62, 1);
      }
    } else if (id === 'stone_lantern') {
      // Traditional tōrō: stepped base, carved post, firebox with four glowing
      // windows, upswept cap, finial and a cap of moss.
      stone.add(new THREE.CylinderGeometry(0.36, 0.46, 0.16, 8), 0xbdb9aa, 0, 0.08, 0);
      stone.add(new THREE.CylinderGeometry(0.27, 0.34, 0.14, 8), 0xcdc9bb, 0, 0.22, 0);
      stone.add(new THREE.CylinderGeometry(0.15, 0.19, 0.54, 8), 0xbfbcae, 0, 0.55, 0);
      stone.add(new THREE.TorusGeometry(0.17, 0.035, 5, 10), 0xaeaa9d, 0, 0.76, 0, Math.PI / 2);
      stone.add(new THREE.CylinderGeometry(0.38, 0.25, 0.14, 8), 0xcac6b7, 0, 0.87, 0);
      // firebox frame: four corner posts around a glowing core
      for (const [ox, oz] of [
        [0.2, 0.2],
        [-0.2, 0.2],
        [0.2, -0.2],
        [-0.2, -0.2],
      ] as [number, number][]) {
        stone.add(new THREE.BoxGeometry(0.075, 0.34, 0.075), 0xc8c4b6, ox, 1.11, oz);
      }
      for (const [px, pz, ry] of [
        [0, 0.2, 0],
        [0, -0.2, 0],
        [0.2, 0, Math.PI / 2],
        [-0.2, 0, Math.PI / 2],
      ] as [number, number, number][]) {
        stone.add(new THREE.BoxGeometry(0.32, 0.05, 0.055), 0xb8b4a6, px, 0.97, pz, 0, ry, 0);
        stone.add(new THREE.BoxGeometry(0.32, 0.05, 0.055), 0xb8b4a6, px, 1.25, pz, 0, ry, 0);
      }
      // broad hipped cap with upturned corners + lotus finial
      stone.add(new THREE.ConeGeometry(0.56, 0.28, 8), 0xb3b0a2, 0, 1.42, 0);
      stone.add(new THREE.TorusGeometry(0.47, 0.045, 5, 12), 0xa5a294, 0, 1.3, 0, Math.PI / 2);
      stone.add(new THREE.CylinderGeometry(0.08, 0.13, 0.13, 8), 0xc4c0b2, 0, 1.61, 0);
      color.add(new THREE.SphereGeometry(0.085, 8, 6), 0xd9a34a, 0, 1.73, 0);
      color.add(new THREE.ConeGeometry(0.055, 0.13, 8), 0xd9a34a, 0, 1.84, 0);
      // moss cushions on the roof and base
      for (const [mx, my, mz, ms] of [
        [0.25, 1.33, 0.25, 0.18],
        [-0.28, 1.26, -0.16, 0.15],
        [-0.32, 0.13, 0.26, 0.16],
      ] as [number, number, number, number][]) {
        color.add(new THREE.SphereGeometry(ms, 7, 5), 0x7d9f5f, mx, my, mz, 0, 0, 0, 1.2, 0.45, 1.05);
      }
      glow = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), this.glowMat);
      glow.position.set(0, 1.11, 0);
      group.add(glow);
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(0.34, 8, 6),
        new THREE.MeshBasicMaterial({
          color: 0xffc46b,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      halo.position.set(0, 1.11, 0);
      group.add(halo);
    } else if (id === 'bunting_pole') {
      // Twin poles + sagging quadratic rope; flags sample the exact rope curve.
      for (const side of [-1, 1]) {
        wood.add(new THREE.CylinderGeometry(0.06, 0.08, 2.3, 6), 0xe8d4b6, side * 1.1, 1.15, 0);
        stone.add(new THREE.CylinderGeometry(0.22, 0.26, 0.14, 7), 0xc8c5b8, side * 1.1, 0.07, 0);
      }
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-1.1, 2.05, 0),
        new THREE.Vector3(0, 1.68, 0),
        new THREE.Vector3(1.1, 2.05, 0),
      );
      const rope = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.012, 4, false), this.ropeMat);
      rope.userData.sharedGeometry = false;
      group.add(rope);
      const flagColors = [0xe3564f, 0xffc94f, 0x7fbf8a, 0x7fb7d6];
      for (let i = 0; i < 6; i++) {
        const t = (i + 0.5) / 6;
        const point = curve.getPoint(t);
        color.add(
          new THREE.ConeGeometry(0.14, 0.3, 3),
          flagColors[i % flagColors.length],
          point.x,
          point.y - 0.15,
          0,
          0,
          0,
          Math.PI / 2,
        );
      }
      color.add(new THREE.SphereGeometry(0.07, 6, 4), 0xffd15c, -1.1, 2.34, 0);
      color.add(new THREE.SphereGeometry(0.07, 6, 4), 0xffd15c, 1.1, 2.34, 0);
    } else if (id === 'picnic_blanket') {
      const cell = 0.42;
      for (let x = 0; x < 4; x++) {
        for (let z = 0; z < 3; z++) {
          color.add(
            new THREE.BoxGeometry(cell - 0.015, 0.025, cell - 0.015),
            (x + z) % 2 === 0 ? 0xf3d6c2 : 0xe0b28f,
            -0.63 + x * cell,
            0.03,
            -0.42 + z * cell,
          );
        }
      }
      wood.add(new THREE.CylinderGeometry(0.24, 0.22, 0.04, 10), 0xc79c70, 0.4, 0.1, 0.02);
      color.add(new THREE.CylinderGeometry(0.14, 0.11, 0.18, 8), 0xf7f0dc, 0.4, 0.21, 0.02);
      color.add(new THREE.TorusGeometry(0.09, 0.025, 4, 10), 0xf7f0dc, 0.4, 0.33, 0.02, Math.PI / 2);
      color.add(new THREE.SphereGeometry(0.05, 5, 4), 0xe7c26b, 0.4, 0.35, 0.02);
      for (const [x, z] of [
        [-0.38, -0.24],
        [-0.38, 0.24],
      ]) {
        color.add(new THREE.CylinderGeometry(0.055, 0.05, 0.08, 7), 0xfff8e8, x, 0.1, z);
      }
      color.add(new THREE.SphereGeometry(0.16, 7, 5), 0xd9534f, 0.05, 0.14, -0.02, 0, 0, 0, 1, 0.68, 1);
      color.add(new THREE.SphereGeometry(0.09, 6, 4), 0xf2b56b, 0.05, 0.22, -0.02);
    } else if (id === 'mini_windmill') {
      wood.add(new THREE.CylinderGeometry(0.06, 0.09, 1.85, 6), 0xe8d4b6, 0, 0.93, 0);
      stone.add(new THREE.CylinderGeometry(0.24, 0.3, 0.14, 7), 0xc8c5b8, 0, 0.07, 0);
      // Forward axle sleeve gives the rotor 0.10 m clear of the post.
      wood.add(
        new THREE.CylinderGeometry(0.06, 0.06, 0.24, 8),
        0xd9a74a,
        0,
        1.78,
        0.1,
        Math.PI / 2,
        0,
        0,
      );
      wood.add(new THREE.BoxGeometry(0.04, 0.24, 0.36), 0xd8b98e, 0, 1.78, -0.22);
      spinner = new THREE.Group();
      spinner.position.set(0, 1.78, 0.2);
      const blade = new ColoredMeshBuilder();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        blade.add(
          new THREE.BoxGeometry(0.07, 0.55, 0.02),
          i % 2 === 0 ? 0xf2d7a0 : 0xfff1d2,
          Math.sin(a) * 0.24,
          Math.cos(a) * 0.24,
          0,
          a,
        );
      }
      blade.add(new THREE.SphereGeometry(0.07, 6, 4), 0xd9a74a, 0, 0, 0.02);
      const bladeMesh = this.mesh(blade, this.colorMat, 'WindmillBlades');
      if (bladeMesh) spinner.add(bladeMesh);
      group.add(spinner);
      color.add(new THREE.SphereGeometry(0.06, 5, 4), 0xd9a74a, 0, 1.83, 0.1);
    } else if (id === 'jelly_pond') {
      stone.add(new THREE.CylinderGeometry(0.62, 0.7, 0.32, 10), 0xc8c5b8, 0, 0.16, 0);
      stone.add(new THREE.TorusGeometry(0.61, 0.08, 5, 14), 0xb9b5a8, 0, 0.32, 0, Math.PI / 2);
      const water = new THREE.Mesh(new THREE.CircleGeometry(0.56, 18), this.waterMat);
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.3;
      group.add(water);
      jelly = new THREE.Group();
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 10, 7, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: 0xc9f4ff,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      jelly.add(dome);
      for (let i = 0; i < 5; i++) {
        const tentacle = new THREE.Mesh(
          new THREE.CylinderGeometry(0.008, 0.004, 0.32, 4),
          this.glowMat,
        );
        tentacle.position.set((i - 2) * 0.055, -0.2, Math.sin(i * 1.7) * 0.05);
        jelly.add(tentacle);
      }
      jelly.position.y = 0.45;
      group.add(jelly);
      glow = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 4), this.glowMat);
      glow.position.y = 0.35;
      group.add(glow);
      fireflies = new THREE.Group();
      for (let i = 0; i < 8; i++) {
        const fly = new THREE.Mesh(this.fireflyGeo, this.fireflyMat);
        fly.scale.setScalar(0.48 + (i % 3) * 0.12);
        fly.position.set(Math.cos(i * 2.4) * 0.45, 0.55 + (i % 4) * 0.16, Math.sin(i * 2.4) * 0.45);
        fireflies.add(fly);
      }
      group.add(fireflies);
    } else {
      wood.add(new THREE.CylinderGeometry(0.07, 0.1, 2.05, 6), 0xe8d4b6, 0, 1.02, 0);
      stone.add(new THREE.CylinderGeometry(0.24, 0.3, 0.14, 7), 0xc8c5b8, 0, 0.07, 0);
      wood.add(new THREE.BoxGeometry(0.9, 0.07, 0.08), 0xd8b98e, 0.42, 1.98, 0, 0, 0, 0.04);
      wood.add(new THREE.CylinderGeometry(0.018, 0.018, 0.32, 4), 0xcbb48b, 0.62, 1.82, 0);
      const bottle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.34, 10),
        new THREE.MeshBasicMaterial({
          color: 0xbfe9d8,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
        }),
      );
      bottle.rotation.z = 1.15;
      bottle.position.set(0.86, 1.5, 0);
      group.add(bottle);
      const tubeMat = patchGhibliToonMaterial(
        new THREE.MeshToonMaterial({ color: 0xd9a74a }),
        { rimScale: 0.65 },
      );
      for (let i = 0; i < 5; i++) {
        const tube = new THREE.Mesh(
          new THREE.CylinderGeometry(0.022, 0.022, 0.46 + (i % 2) * 0.12, 6),
          tubeMat,
        );
        tube.position.set(0.2 + i * 0.12, 1.72, 0);
        tube.userData.phase = i * 0.9;
        group.add(tube);
        chimeTubes.push(tube);
      }
      color.add(new THREE.SphereGeometry(0.055, 6, 4), 0xffd15c, 0, 2.1, 0);
    }

    const woodMesh = this.mesh(wood, this.woodMat, `${id}_wood`);
    if (woodMesh) group.add(woodMesh);
    const stoneMesh = this.mesh(stone, this.stoneMat, `${id}_stone`);
    if (stoneMesh) group.add(stoneMesh);
    const colorMesh = this.mesh(color, this.colorMat, `${id}_color`);
    if (colorMesh) group.add(colorMesh);

    const lightAnchor = new THREE.Vector3(0, 1.02, 0);
    return { group, spinner, glow, jelly, fireflies, chimeTubes, lightAnchor };
  }

  private buildMarket(): void {
    this.marketGroup.name = 'StarwindMarket';
    this.marketGroup.visible = false;
    const wood = new ColoredMeshBuilder();
    const cloth = new ColoredMeshBuilder();
    const tents: { x: number; z: number; color: number }[] = [
      { x: 7.6, z: 16.4, color: 0xe3564f },
      { x: 12.6, z: 18.2, color: 0xf0b84e },
      { x: 17.2, z: 14.6, color: 0x6eaa7c },
    ];
    for (let i = 0; i < tents.length; i++) {
      const tent = tents[i];
      const ground = this.terrain.getHeight(tent.x, tent.z);
      for (const side of [-1, 1]) {
        wood.add(
          new THREE.CylinderGeometry(0.045, 0.055, 1.8, 5),
          0xe8d4b6,
          tent.x + side * 1.05,
          ground + 0.9,
          tent.z,
        );
      }
      wood.add(new THREE.BoxGeometry(2.4, 0.1, 1.8), 0xd8b98e, tent.x, ground + 1.78, tent.z);
      cloth.add(
        new THREE.ConeGeometry(1.7, 0.7, 4),
        tent.color,
        tent.x,
        ground + 2.15,
        tent.z,
        Math.PI / 4,
      );
      cloth.add(new THREE.BoxGeometry(2.4, 0.38, 0.04), 0xfff1d2, tent.x, ground + 1.55, tent.z + 0.9);
      for (let b = 0; b < 3; b++) {
        cloth.add(
          new THREE.SphereGeometry(0.1, 6, 4),
          [0xe3564f, 0xffd15c, 0x7fb7d6][b],
          tent.x - 0.8 + b * 0.8,
          ground + 1.42,
          tent.z + 0.94,
        );
      }
    }
    const poleA = { x: 2.2, z: 13.2 };
    const poleB = { x: 18.6, z: 11.8 };
    let topA = 0;
    let topB = 0;
    for (const pole of [poleA, poleB]) {
      const ground = this.terrain.getHeight(pole.x, pole.z);
      if (pole === poleA) topA = ground + 3.25;
      else topB = ground + 3.25;
      wood.add(bakeGeometryBottomAO(new THREE.CylinderGeometry(0.055, 0.085, 3.3, 8), 1.4, 0.25), 0xe8d4b6, pole.x, ground + 1.65, pole.z);
      wood.add(new THREE.SphereGeometry(0.11, 7, 5), 0xf0c75e, pole.x, ground + 3.34, pole.z);
    }
    // The bunting rope now truly sags from pole-top to pole-top; every flag
    // samples the exact catenary instead of hovering along a guessed curve.
    const ropePts = catenaryPoints(
      { x: poleA.x, y: topA, z: poleA.z },
      { x: poleB.x, y: topB, z: poleB.z },
      0.62,
      16,
    ).map((p) => new THREE.Vector3(p.x, p.y, p.z));
    wood.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ropePts), 24, 0.025, 5, false), 0x7d5f43);
    const colors = [0xe3564f, 0xffd15c, 0x7fbf8a, 0x7fb7d6, 0xf0a8b8];
    for (let i = 1; i < 16; i++) {
      const p = ropePts[i];
      cloth.add(new THREE.ConeGeometry(0.16, 0.36, 3), colors[i % colors.length], p.x, p.y - 0.17, p.z, 0, i * 0.7, Math.PI / 2);
    }
    // Market stalls: counter tables, crates of produce and striped awnings.
    for (const tent of tents) {
      const gy = this.terrain.getHeight(tent.x, tent.z);
      wood.add(roundedBoxGeometry(1.7, 0.1, 0.62, 0.04, 1), 0xd8b98e, tent.x, gy + 0.78, tent.z + 0.42);
      wood.add(roundedBoxGeometry(1.62, 0.62, 0.5, 0.04, 1), 0xc9a377, tent.x, gy + 0.44, tent.z + 0.42);
      for (const side of [-1, 1]) {
        wood.add(new THREE.CylinderGeometry(0.05, 0.06, 1.8, 6), 0xdcc09b, tent.x + side * 1.05, gy + 0.9, tent.z - 0.82);
      }
      wood.add(new THREE.BoxGeometry(2.45, 0.08, 1.9), 0xd8b98e, tent.x, gy + 1.78, tent.z);
      const produce = [0xe36a4f, 0xf0b84e, 0x7fbf6a, 0xd98cae];
      for (let k = 0; k < 4; k++) {
        const px = tent.x - 0.56 + k * 0.37;
        cloth.add(roundedBoxGeometry(0.3, 0.14, 0.34, 0.04, 1), 0xc7a06c, px, gy + 0.88, tent.z + 0.42);
        for (let f = 0; f < 3; f++) {
          cloth.add(new THREE.SphereGeometry(0.085, 7, 5), produce[(k + f) % produce.length], px - 0.08 + f * 0.08, gy + 1.01 + (f % 2) * 0.04, tent.z + 0.4 + (f % 2) * 0.08);
        }
      }
    }
    const woodMesh = this.mesh(wood, this.woodMat, 'MarketWood');
    if (woodMesh) this.marketGroup.add(woodMesh);
    const clothMesh = this.mesh(cloth, this.colorMat, 'MarketCloth');
    if (clothMesh) this.marketGroup.add(clothMesh);
    for (const tent of tents) {
      for (const side of [-1, 1]) {
        const glow = new THREE.Mesh(new THREE.SphereGeometry(0.12, 7, 5), this.glowMat);
        const ground = this.terrain.getHeight(tent.x, tent.z);
        glow.position.set(tent.x + side * 1.2, ground + 1.92, tent.z + 0.9);
        this.marketGroup.add(glow);
        this.marketLanterns.push(glow);
      }
    }
  }

  private disposeSlotModel(slot: DecorSlot): void {
    if (!slot.model) return;
    slot.group.remove(slot.model.group);
    disposeObject3D(slot.model.group);
    slot.model = null;
    slot.decorId = null;
  }

  sync(decor: DecorSystem): void {
    if (decor.revision === this.lastRevision) return;
    this.lastRevision = decor.revision;
    this.lanternBindings.length = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const placed = decor.placedAt(i);
      if (slot.decorId === placed && slot.model) {
        if (placed === 'stone_lantern' && slot.model) {
          this.lanternBindings.push({
            anchor: slot.group.position.clone().add(slot.model.lightAnchor),
            glow: slot.model.glow,
            intensity: 0,
          });
        }
        continue;
      }
      this.disposeSlotModel(slot);
      if (!placed) continue;
      const model = this.buildModel(placed);
      slot.group.add(model.group);
      slot.decorId = placed;
      slot.model = model;
      if (placed === 'stone_lantern') {
        this.lanternBindings.push({
          anchor: slot.group.position.clone().add(model.lightAnchor),
          glow: model.glow,
          intensity: 0,
        });
      }
    }
  }

  setMarketDay(active: boolean): void {
    if (active === this.lastMarketDay) return;
    this.lastMarketDay = active;
    this.marketGroup.visible = active;
  }

  /** World-space focus (the Gull) used for the 3-nearest lantern pool. */
  setLightFocus(x: number, z: number): void {
    this.focus.set(x, 0, z);
  }

  private updateLanternLights(dt: number, time: number, night: number): void {
    this.lightSortTimer -= dt;
    if (this.lightSortTimer <= 0) {
      this.lightSortTimer = DECOR_LIGHT_BUDGET.sortThrottleSec;
      this.lanternBindings.sort(
        (a, b) =>
          a.anchor.distanceToSquared(this.focus) - b.anchor.distanceToSquared(this.focus),
      );
    }
    const active = night > 0.1;
    for (let i = 0; i < this.lanternLightPool.length; i++) {
      const light = this.lanternLightPool[i];
      const binding = active ? this.lanternBindings[i] : undefined;
      if (binding) {
        light.position.copy(binding.anchor);
        const target = night * 2.8 + Math.sin(time * 7.3) * night * 0.22;
        light.intensity += (target - light.intensity) * Math.min(1, dt * 6);
      } else {
        light.intensity += (0 - light.intensity) * Math.min(1, dt * 6);
        if (light.intensity < 0.01) {
          light.intensity = 0;
          light.position.set(0, -100, 0);
        }
      }
    }
  }

  update(
    dt: number,
    time: number,
    atm: AtmosphereState,
    decor: DecorSystem,
    focus?: { x: number; z: number },
  ): void {
    if (this.disposed) return;
    this.sync(decor);
    this.setMarketDay(decor.isMarketDay);
    if (focus) this.setLightFocus(focus.x, focus.z);
    const night = Math.max(atm.lampStrength, atm.starStrength);
    this.glowMat.opacity = 0.28 + night * 0.72;
    for (const slot of this.slots) {
      const model = slot.model;
      if (!model) continue;
      if (model.spinner) {
        model.spinner.rotation.z = time * 1.7;
        model.spinner.rotation.y = Math.sin(time * 0.22) * 0.5;
      }
      if (model.jelly) {
        model.jelly.position.y = 0.44 + Math.sin(time * 1.3) * 0.05;
        model.jelly.rotation.y = time * 0.35;
      }
      if (model.glow) model.glow.scale.setScalar(0.9 + Math.sin(time * 2.4) * 0.12);
      if (model.fireflies) {
        const active = night > 0.18;
        model.fireflies.visible = active;
        if (active) {
          for (let i = 0; i < model.fireflies.children.length; i++) {
            const fly = model.fireflies.children[i];
            const base = i * 2.4;
            fly.position.set(
              Math.cos(base + time * 0.35) * 0.42,
              0.55 + (i % 4) * 0.16 + Math.sin(time * 1.7 + base) * 0.12,
              Math.sin(base + time * 0.35) * 0.42,
            );
            fly.scale.setScalar(0.42 + 0.28 * Math.abs(Math.sin(time * 1.6 + base)));
          }
        }
      }
      for (const tube of model.chimeTubes) {
        const phase = Number(tube.userData.phase) || 0;
        tube.rotation.z = Math.sin(time * 1.9 + phase) * 0.14;
        tube.rotation.x = Math.cos(time * 1.4 + phase) * 0.08;
      }
    }
    this.updateLanternLights(dt, time, night);
    if (this.marketGroup.visible) {
      for (let i = 0; i < this.marketLanterns.length; i++) {
        this.marketLanterns[i].scale.setScalar(0.85 + Math.sin(time * 2.1 + i * 1.4) * 0.18);
      }
    }
  }

  /** Idempotent release of every geometry, material, texture and point light. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const slot of this.slots) this.disposeSlotModel(slot);
    this.group.remove(this.marketGroup);
    disposeObject3D(this.marketGroup);
    for (const light of this.lanternLightPool) {
      this.group.remove(light);
      light.dispose();
    }
    this.lanternLightPool.length = 0;
    this.lanternBindings.length = 0;
    disposeObject3D(this.group);
    for (const material of [
      this.woodMat,
      this.stoneMat,
      this.colorMat,
      this.glowMat,
      this.waterMat,
      this.ropeMat,
      this.fireflyMat,
    ]) {
      material.dispose();
    }
    this.fireflyGeo.dispose();
    this.gradient.dispose();
    this.group.removeFromParent();
  }
}
