import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CREEK, LANDMARKS, MOUNTAIN_ROAD, WORLD } from '../config/worldConfig';
import type { AtmosphereState } from '../core/Atmosphere';
import { createRng, distanceToPolyline } from '../core/utils';
import type { TerrainSampler } from './TerrainSampler';
import type { WaterSampler } from './WaterSampler';
import type { AmphibiousPhysics } from '../vehicle/AmphibiousPhysics';
import { TextureLibrary, type LoadedArtTextures } from '../utils/TextureLibrary';
import { disposeObject3D } from '../utils/disposeObject3D';
import { bakeGeometryBottomAO } from '../utils/bakeVertexAO';
import { applySphericalNormals } from '../utils/sphericalNormals';
import { patchGhibliToonMaterial } from '../shaders/ghibliToonPatch';

type MaterialKey =
  | 'wood'
  | 'woodDark'
  | 'plank'
  | 'bark'
  | 'cream'
  | 'red'
  | 'roof'
  | 'brass'
  | 'stone'
  | 'stoneDark'
  | 'moss'
  | 'white'
  | 'leaf'
  | 'leafLight'
  | 'leafDark'
  | 'pine'
  | 'snow'
  | 'glowstone'
  | 'flagRed'
  | 'flagYellow'
  | 'flagBlue';

interface LampLight {
  light: THREE.PointLight;
  baseIntensity: number;
}

/**
 * All classic landmarks, built procedurally and aggressively merged by
 * material so the whole world's architecture costs only ~20 draw calls.
 */
export class LandmarksBuilder {
  readonly group = new THREE.Group();
  readonly chimneyPosition = new THREE.Vector3();
  private terrain: TerrainSampler;
  private water: WaterSampler;
  private physics: AmphibiousPhysics;
  private mats: Record<MaterialKey, THREE.Material> = {} as Record<MaterialKey, THREE.Material>;
  private staticBuckets = new Map<MaterialKey, THREE.BufferGeometry[]>();
  private gradient: THREE.Texture;
  private art: LoadedArtTextures;
  private windowMat = new THREE.MeshBasicMaterial({ color: 0x9fb0ad });
  private glowMat = new THREE.MeshBasicMaterial({ color: 0xffefb0 });
  private lampLights: LampLight[] = [];
  private windmillBlades?: THREE.Group;
  private floatingRocks?: THREE.Group;
  private glowGeos: THREE.BufferGeometry[] = [];
  private windowGeos: THREE.BufferGeometry[] = [];
  private shadowGeos: THREE.BufferGeometry[] = [];
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSampler,
    water: WaterSampler,
    physics: AmphibiousPhysics,
    art: LoadedArtTextures = TextureLibrary.textures,
  ) {
    this.terrain = terrain;
    this.water = water;
    this.physics = physics;
    this.art = art;
    this.gradient = this.makeGradientMap();
    this.createMaterials();

    this.buildCamphor();
    this.buildStation();
    this.buildCottage();
    this.buildWindmill();
    this.buildCreekLandmarks();
    this.buildPavilion();
    this.buildLighthouse();
    this.buildSeaArch();
    this.buildPier();
    this.buildPines();
    this.buildRoadMarkers();
    this.flushStatic();
    this.buildDynamicPieces();

    scene.add(this.group);
  }

  private makeGradientMap(): THREE.Texture {
    const data = new Uint8Array([60, 120, 185, 255]);
    const tex = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    return tex;
  }

  private toon(color: number): THREE.MeshToonMaterial {
    return patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({ color, gradientMap: this.gradient, vertexColors: true }),
      { rimScale: 0.75 },
    );
  }

  private toonPainted(color: number, map: THREE.Texture): THREE.MeshToonMaterial {
    return patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({ color, gradientMap: this.gradient, map, vertexColors: true }),
      { rimScale: 0.75 },
    );
  }

  private createMaterials(): void {
    this.mats = {
      // v0.6 warm near-white tints let the hand-painted grain read without
      // darkening the original Ghibli palette.
      wood: this.toonPainted(0xf5e9d6, this.art.paintedWood),
      woodDark: this.toonPainted(0xd8c2a4, this.art.paintedWood),
      plank: this.toonPainted(0xfff2dc, this.art.paintedWood),
      bark: this.toon(0x5a4030),
      cream: this.toon(0xfff2d9),
      red: this.toon(0xd9534f),
      roof: this.toon(0xb64a3e),
      brass: this.toon(0xd9a74a),
      stone: this.toonPainted(0xe9e5dc, this.art.paintedCliff),
      stoneDark: this.toonPainted(0xc7c2b7, this.art.paintedCliff),
      moss: this.toon(0x6f9457),
      white: this.toon(0xf8f5e9),
      leaf: this.toon(0x4e8c4b),
      leafLight: this.toon(0x6da85d),
      leafDark: this.toon(0x3c6f41),
      pine: this.toon(0x34603f),
      snow: this.toon(0xfbfdff),
      glowstone: new THREE.MeshBasicMaterial({ color: 0xa8f0d8 }),
      flagRed: new THREE.MeshBasicMaterial({ color: 0xe05a47, side: THREE.DoubleSide }),
      flagYellow: new THREE.MeshBasicMaterial({ color: 0xffd15c, side: THREE.DoubleSide }),
      flagBlue: new THREE.MeshBasicMaterial({ color: 0x6eb5ff, side: THREE.DoubleSide }),
    };
  }

  // ---------------------------------------------------------------- helpers
  private addGeo(
    key: MaterialKey,
    geo: THREE.BufferGeometry,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ): void {
    let g = geo.clone();
    if (!g.attributes.uv) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (g.index) g = g.toNonIndexed();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz),
    );
    g.applyMatrix4(m);
    g.normalizeNormals();
    bakeGeometryBottomAO(g, 0.9, 0.2);
    let list = this.staticBuckets.get(key);
    if (!list) {
      list = [];
      this.staticBuckets.set(key, list);
    }
    list.push(g);
  }

  private box(
    key: MaterialKey,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.addGeo(key, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  }

  private cyl(
    key: MaterialKey,
    rt: number,
    rb: number,
    h: number,
    seg: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.addGeo(key, new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z, rx, ry, rz);
  }

  private shadow(x: number, y: number, z: number, radius: number): void {
    const geo = new THREE.CircleGeometry(radius, 22);
    geo.rotateX(-Math.PI / 2);
    this.shadowGeos.push(geo.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(x, y + 0.035, z)));
  }

  private makeBusSignTexture(): THREE.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath();
    ctx.arc(128, 128, 124, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 30;
    ctx.strokeStyle = '#d9534f';
    ctx.beginPath();
    ctx.arc(128, 128, 108, 0, Math.PI * 2);
    ctx.stroke();
    // little cream bus
    ctx.fillStyle = '#d9534f';
    ctx.beginPath();
    ctx.roundRect(68, 98, 120, 66, 14);
    ctx.fill();
    ctx.fillStyle = '#fff6e5';
    ctx.fillRect(82, 112, 24, 22);
    ctx.fillRect(116, 112, 24, 22);
    ctx.fillRect(150, 112, 24, 22);
    ctx.fillStyle = '#7a5638';
    ctx.beginPath();
    ctx.arc(94, 170, 12, 0, Math.PI * 2);
    ctx.arc(162, 170, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7a5638';
    ctx.font = '600 26px "Songti SC", "Microsoft YaHei", serif';
    ctx.textAlign = 'center';
    ctx.fillText('晴风站', 128, 208);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private crown(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    key: MaterialKey,
  ): void {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    geo.scale(sx, sy, sz);
    applySphericalNormals(geo, -0.18, 0.9);
    this.addGeo(key, geo, x, y, z);
  }

  // ------------------------------------------------------------- landmarks
  private buildCamphor(): void {
    const { x, z } = LANDMARKS.camphor;
    const y = this.terrain.getHeight(x, z);
    this.box('stone', 3.4, 0.25, 3.4, x, y + 0.08, z);
    this.cyl('bark', 0.62, 1.05, 5.4, 9, x, y + 2.7, z);
    // large parting branches
    this.cyl('bark', 0.2, 0.42, 3.8, 7, x - 0.8, y + 5.2, z + 0.3, 0.3, 0, 0.6);
    this.cyl('bark', 0.18, 0.36, 3.6, 7, x + 0.9, y + 5.0, z - 0.2, -0.2, 0, -0.55);
    this.cyl('bark', 0.13, 0.26, 2.6, 6, x + 0.1, y + 5.6, z + 0.9, -0.5, 0, 0.1);

    const crownY = y + 7.15;
    this.crown(x, crownY + 0.8, z, 3.3, 2.6, 3.0, 'leaf');
    this.crown(x - 2.4, crownY + 0.1, z + 0.8, 2.5, 2.0, 2.4, 'leaf');
    this.crown(x + 2.3, crownY + 0.2, z - 0.4, 2.6, 2.0, 2.3, 'leafLight');
    this.crown(x + 0.4, crownY + 0.3, z - 2.2, 2.4, 1.9, 2.2, 'leafDark');
    this.crown(x - 0.5, crownY + 2.1, z - 0.5, 2.2, 1.7, 2.1, 'leafLight');
    this.crown(x + 1.7, crownY + 1.7, z + 1.4, 1.9, 1.5, 1.8, 'leaf');
    this.shadow(x, y, z, 4.2);
    this.physics.addObstacle(x, z, 1.5);
  }

  private buildStation(): void {
    const { x, z } = LANDMARKS.station;
    const y = this.terrain.getHeight(x, z);
    // Extend the stone plinth down to the lowest footprint corner so the
    // station never floats over the downhill side of its clearing.
    const minH = this.terrain.getFootprintMinHeight(x, z, 3.7, 2.5);
    const baseTop = y + 0.2;
    const baseBottom = minH - 0.4;
    this.box('stone', 7.4, baseTop - baseBottom, 5.0, x, (baseTop + baseBottom) * 0.5, z);
    this.box('plank', 7.0, 0.22, 4.6, x, y + 0.25, z);
    // canopy posts
    for (const px of [-3.0, 3.0]) {
      for (const pz of [-1.7, 1.7]) {
        this.cyl('wood', 0.09, 0.1, 2.9, 7, x + px, y + 1.7, z + pz);
      }
    }
    // gabled wooden roof (ridge at z=0, eaves sloping down to ±z)
    this.box('woodDark', 7.6, 0.16, 2.75, x, y + 3.28, z - 1.15, -0.26, 0, 0);
    this.box('woodDark', 7.6, 0.16, 2.75, x, y + 3.28, z + 1.15, 0.26, 0, 0);
    this.box('wood', 7.65, 0.1, 0.18, x, y + 3.63, z);

    // bench
    this.box('woodDark', 2.3, 0.12, 0.5, x - 0.6, y + 0.86, z - 1.25);
    this.box('woodDark', 2.3, 0.5, 0.12, x - 0.6, y + 1.12, z - 1.48, -0.14, 0, 0);
    this.box('woodDark', 0.1, 0.45, 0.42, x - 1.68, y + 0.62, z - 1.25);
    this.box('woodDark', 0.1, 0.45, 0.42, x + 0.48, y + 0.62, z - 1.25);

    // classic red/white round bus sign
    this.cyl('wood', 0.055, 0.07, 2.9, 8, x + 2.7, y + 1.45, z + 1.45);
    this.addGeo('red', new THREE.CylinderGeometry(0.54, 0.54, 0.09, 24), x + 2.7, y + 2.55, z + 1.45, Math.PI / 2, 0, 0);
    const signTexture = this.makeBusSignTexture();
    const signMat = new THREE.MeshBasicMaterial({ map: signTexture, toneMapped: true });
    const signGeo = new THREE.CircleGeometry(0.5, 32);
    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(x + 2.7, y + 2.55, z + 1.505);
    this.group.add(sign);

    // lamp post + hanging lantern
    this.cyl('woodDark', 0.055, 0.075, 3.3, 8, x - 2.95, y + 1.65, z + 1.7);
    this.box('woodDark', 0.5, 0.06, 0.06, x - 2.7, y + 3.2, z + 1.7);
    this.cyl('brass', 0.12, 0.16, 0.12, 8, x - 2.5, y + 3.13, z + 1.7);
    const lanternGeo = new THREE.BoxGeometry(0.2, 0.28, 0.2);
    this.glowGeos.push(lanternGeo.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(x - 2.5, y + 2.9, z + 1.7)));
    this.box('woodDark', 0.3, 0.05, 0.3, x - 2.5, y + 3.06, z + 1.7);
    const lamp = new THREE.PointLight(0xffd98a, 0, 20, 1.8);
    lamp.position.set(x - 2.5, y + 2.9, z + 1.7);
    this.group.add(lamp);
    this.lampLights.push({ light: lamp, baseIntensity: 22 });

    // little timetable board
    this.box('woodDark', 0.08, 1.25, 0.9, x - 1.2, y + 1.3, z + 2.0);
    this.box('cream', 0.03, 0.8, 0.6, x - 1.16, y + 1.45, z + 2.0);
    // Outside the 7.4 x 5.0 plinth the contact shadow remains visible instead
    // of being swallowed by the stone base.
    this.shadow(x, y, z, 5.4);
  }

  private buildCottage(): void {
    const { x, z } = LANDMARKS.cottage;
    const y = this.terrain.getHeight(x, z);
    // Double insurance: the plateau is level, and the stone skirt still extends
    // 0.65 m below the lowest footprint corner.
    const minH = this.terrain.getFootprintMinHeight(x, z, 2.6, 2.1);
    const baseTop = y + 0.375;
    const baseBottom = minH - 0.65;
    this.box('stone', 5.2, baseTop - baseBottom, 4.2, x, (baseTop + baseBottom) * 0.5, z);
    this.box('cream', 4.6, 2.55, 3.5, x, y + 1.6, z);
    this.box('roof', 5.3, 0.16, 2.3, x, y + 3.15, z - 0.9, -0.52, 0, 0);
    this.box('roof', 5.3, 0.16, 2.3, x, y + 3.15, z + 0.9, 0.52, 0, 0);
    this.box('stoneDark', 0.62, 1.5, 0.62, x + 1.4, y + 3.3, z - 0.55);
    this.box('wood', 0.92, 1.55, 0.1, x - 0.5, y + 1.3, z + 1.78);
    this.box('brass', 0.07, 0.07, 0.05, x - 0.2, y + 1.25, z + 1.84);
    // windows
    const windowA = new THREE.BoxGeometry(0.9, 0.72, 0.06);
    this.windowGeos.push(windowA.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(x + 1.1, y + 2.0, z + 1.79)));
    this.box('woodDark', 1.02, 0.84, 0.06, x + 1.1, y + 2.0, z + 1.77);
    const windowB = new THREE.BoxGeometry(0.06, 0.7, 0.86);
    this.windowGeos.push(windowB.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(x + 2.32, y + 1.95, z + 0.2)));
    this.box('woodDark', 0.06, 0.82, 0.98, x + 2.31, y + 1.95, z + 0.2);
    // little flower boxes
    this.box('woodDark', 1.0, 0.18, 0.28, x + 1.1, y + 1.56, z + 1.86);
    this.shadow(x, y, z, 3.6);
    this.chimneyPosition.set(x + 1.4, y + 4.15, z - 0.55);
    this.physics.addObstacle(x, z, 3.1);
  }

  private buildWindmill(): void {
    const { x, z } = LANDMARKS.windmill;
    const y = this.terrain.getHeight(x, z);
    this.cyl('stone', 2.6, 3.0, 0.7, 10, x, y + 0.25, z);
    this.cyl('cream', 1.25, 2.3, 8.2, 9, x, y + 4.7, z);
    this.addGeo('roof', new THREE.ConeGeometry(1.55, 1.8, 9), x, y + 9.7, z);
    this.box('wood', 0.9, 1.7, 0.1, x, y + 1.25, z + 2.13);
    this.box('woodDark', 0.13, 0.13, 3.4, x - 2.2, y + 6.6, z + 0.8, 0.25, 0.4, 0.7);
    this.shadow(x, y, z, 3.6);
    this.physics.addObstacle(x, z, 2.5);
  }

  private buildCreekLandmarks(): void {
    // mossy half-round stone arch across the creek
    const arch = LANDMARKS.creekArch;
    const archGround = this.terrain.getHeight(arch.x, arch.z);
    const archY = Math.max(archGround, this.water.getSurface(arch.x, arch.z, 0)) - 0.15;
    const archRotY = -0.42;
    this.addGeo('stone', new THREE.TorusGeometry(4.6, 0.72, 7, 22, Math.PI), arch.x, archY, arch.z, 0, archRotY, 0);
    for (let i = 0; i < 5; i++) {
      const a = 0.25 + i * 0.55;
      const px = arch.x + Math.cos(a) * 4.6 * Math.cos(archRotY);
      const pz = arch.z - Math.cos(a) * 4.6 * Math.sin(archRotY);
      const py = archY + Math.sin(a) * 4.6;
      this.addGeo('moss', new THREE.IcosahedronGeometry(0.5 + (i % 3) * 0.2, 0), px, py, pz);
    }
    const legX = Math.cos(archRotY) * 4.6;
    const legZ = -Math.sin(archRotY) * 4.6;
    this.physics.addObstacle(arch.x + legX, arch.z + legZ, 0.8);
    this.physics.addObstacle(arch.x - legX, arch.z - legZ, 0.8);

    // low wooden bridge over the creek
    const bridge = LANDMARKS.creekBridge;
    const bridgeY = Math.max(this.terrain.getHeight(bridge.x, bridge.z), this.water.getSurface(bridge.x, bridge.z, 0)) + 0.9;
    this.box('plank', 3.0, 0.22, 7.4, bridge.x, bridgeY, bridge.z, 0, 0.28, 0);
    for (const side of [-1, 1]) {
      this.box('woodDark', 0.12, 0.16, 7.2, bridge.x + side * 1.42, bridgeY + 0.9, bridge.z, 0, 0.28, 0);
      for (let i = 0; i < 4; i++) {
        this.cyl('woodDark', 0.06, 0.07, 1.0, 6, bridge.x + side * 1.42, bridgeY + 0.42, bridge.z - 3 + i * 2);
      }
    }
    this.shadow(bridge.x, bridgeY - 0.9, bridge.z, 2.0);

    // glowing floating stones along the upper creek
    this.floatingRocks = new THREE.Group();
    const rockMat = this.mats.glowstone as THREE.MeshBasicMaterial;
    const rockGeo = new THREE.IcosahedronGeometry(0.55, 0);
    for (let i = 0; i < 4; i++) {
      const t = 0.18 + i * 0.09;
      const river = CREEK[Math.floor(t * (CREEK.length - 1))];
      const rock = new THREE.Mesh(rockGeo, rockMat);
      const rx = river.x + (i - 1.5) * 1.5;
      const rz = river.z + (i % 2 ? 1.2 : -1.2);
      // Half-buried in the real creek bank, never dropped to y = 0.
      const ry = this.terrain.getHeight(rx, rz) - 0.08;
      rock.position.set(rx, ry, rz);
      rock.scale.setScalar(0.7 + i * 0.12);
      this.floatingRocks.add(rock);
    }
    this.group.add(this.floatingRocks);
  }

  private buildPavilion(): void {
    const { x, z } = LANDMARKS.pavilion;
    const y = this.terrain.getHeight(x, z);
    // The 7.2 m-diameter stone drum becomes a load-bearing skirt reaching from
    // the lowest footprint corner up to the original deck height.
    const minH = this.terrain.getFootprintMinHeight(x, z, 3.6, 3.6);
    const topY = y + 0.52;
    const bottomY = minH - 0.4;
    this.cyl('stone', 3.3, 3.6, topY - bottomY, 10, x, (topY + bottomY) * 0.5, z);
    this.box('plank', 5.5, 0.22, 5.5, x, y + 0.62, z);
    for (const px of [-2.25, 2.25]) {
      for (const pz of [-2.25, 2.25]) {
        this.cyl('woodDark', 0.1, 0.12, 2.7, 7, x + px, y + 2.05, z + pz);
      }
    }
    this.addGeo('roof', new THREE.ConeGeometry(4.3, 1.9, 4), x, y + 3.95, z, 0, Math.PI / 4, 0);
    this.cyl('brass', 0.22, 0.24, 0.3, 8, x, y + 2.55, z);
    this.cyl('brass', 0.05, 0.05, 0.5, 6, x, y + 2.3, z);
    this.addGeo('brass', new THREE.ConeGeometry(0.18, 0.4, 8), x, y + 2.0, z);
    // railings
    this.box('woodDark', 4.6, 0.1, 0.08, x, y + 1.55, z + 2.65);
    this.box('woodDark', 4.6, 0.1, 0.08, x, y + 1.55, z - 2.65);
    this.box('woodDark', 0.08, 0.1, 5.2, x + 2.65, y + 1.55, z);
    this.box('woodDark', 0.08, 0.1, 5.2, x - 2.65, y + 1.55, z);
    this.shadow(x, y, z, 4.0);
  }

  private buildLighthouse(): void {
    const { x, z } = LANDMARKS.lighthouse;
    const y = this.terrain.getHeight(x, z);
    this.cyl('stone', 3.0, 3.5, 1.1, 10, x, y + 0.45, z);
    this.cyl('white', 1.9, 2.15, 3.8, 12, x, y + 2.85, z);
    this.cyl('red', 1.72, 1.9, 3.1, 12, x, y + 6.3, z);
    this.cyl('white', 1.54, 1.72, 3.1, 12, x, y + 9.4, z);
    this.cyl('red', 1.4, 1.54, 2.6, 12, x, y + 12.25, z);
    this.cyl('stoneDark', 2.15, 2.15, 0.24, 12, x, y + 13.62, z);
    this.cyl('white', 1.35, 1.35, 1.0, 8, x, y + 14.2, z);
    const glassGeo = new THREE.CylinderGeometry(1.08, 1.08, 1.25, 10);
    this.glowGeos.push(glassGeo.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(x, y + 14.75, z)));
    this.addGeo('red', new THREE.ConeGeometry(1.55, 1.3, 10), x, y + 15.6, z);
    this.box('wood', 0.85, 1.55, 0.1, x, y + 1.4, z + 2.18);
    // warm little windows up the tower
    for (let i = 0; i < 3; i++) {
      const ang = -0.6 + i * 1.1;
      const wx = x + Math.sin(ang) * 1.8;
      const wz = z + Math.cos(ang) * 1.8;
      const geo = new THREE.BoxGeometry(0.34, 0.56, 0.08);
      const q = new THREE.Matrix4().makeRotationY(ang);
      q.setPosition(wx, y + 3.4 + i * 3.0, wz);
      this.windowGeos.push(geo.clone().applyMatrix4(q));
    }
    const lamp = new THREE.PointLight(0xffd98a, 0, 55, 1.7);
    lamp.position.set(x, y + 14.75, z);
    this.lampLights.push({ light: lamp, baseIntensity: 45 });
    this.group.add(lamp);
    this.shadow(x, y, z, 4.4);
    this.physics.addObstacle(x, z, 2.3);
  }

  private buildSeaArch(): void {
    const { x, z } = LANDMARKS.seaArch;
    const y = Math.max(WORLD.waterLevel - 1.1, this.terrain.getHeight(x, z));
    this.addGeo('stone', new THREE.TorusGeometry(6.4, 1.5, 8, 24, Math.PI), x, y, z, 0, 0.1, 0);
    for (let i = 0; i < 6; i++) {
      const a = 0.2 + i * 0.45;
      this.addGeo('moss', new THREE.IcosahedronGeometry(0.6 + (i % 2) * 0.3, 0), x + Math.cos(a) * 6.4, y + Math.sin(a) * 6.4, z + 0.1);
    }
    // weathered rock buttresses at both feet
    for (const side of [-1, 1]) {
      this.addGeo('stoneDark', new THREE.IcosahedronGeometry(2.1, 0), x + side * 6.1, y + 0.4, z, 0.3, side * 0.7, 0.2, 1.2, 0.8, 1.0);
      this.addGeo('moss', new THREE.IcosahedronGeometry(1.15, 0), x + side * 5.6, y + 1.5, z + 0.4, 0, side, 0, 1.1, 0.5, 1.0);
      this.addGeo('stone', new THREE.IcosahedronGeometry(1.4, 0), x + side * 7.3, y - 0.4, z + 1.1, 0, 0, 0.2);
    }
    this.physics.addObstacle(x - 6.4, z, 1.2);
    this.physics.addObstacle(x + 6.4, z, 1.2);
  }

  private buildPier(): void {
    const { x, z } = LANDMARKS.pier;
    const dx = 34 - x;
    const dz = 151 - z;
    const len = Math.hypot(dx, dz);
    const dirX = dx / len;
    const dirZ = dz / len;
    const y = Math.max(this.terrain.getHeight(x, z), WORLD.waterLevel) + 0.55;
    const yaw = Math.atan2(dirX, dirZ);
    const deckLen = 17;
    for (let i = 0; i < 9; i++) {
      const t = (i / 8) * deckLen;
      this.box('plank', 2.6, 0.16, 2.15, x + dirX * t, y, z + dirZ * t, 0, yaw, 0);
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const t = i * 3.2;
        const px = x + dirX * t + Math.cos(yaw) * side * 1.35;
        const pz = z + dirZ * t - Math.sin(yaw) * side * 1.35;
        this.cyl('woodDark', 0.11, 0.13, 3.0, 6, px, y - 1.3, pz);
        if (i % 2 === 0) {
          const flagKey: MaterialKey = i === 0 ? 'flagRed' : i === 2 ? 'flagBlue' : 'flagYellow';
          const fx = px;
          const fz = pz;
          const fy = y + 1.7;
          const geo = new THREE.BufferGeometry();
          geo.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(
              [0, 0, 0, Math.cos(yaw + Math.PI / 2) * 1.2, -0.35, Math.sin(yaw + Math.PI / 2) * 1.2, 0, -0.7, 0],
              3,
            ),
          );
          geo.computeVertexNormals();
          this.addGeo(flagKey, geo, fx, fy, fz);
        }
      }
    }
  }

  private buildPines(): void {
    const rng = createRng(7391);
    const foliageParts: THREE.BufferGeometry[] = [];
    const capParts: THREE.BufferGeometry[] = [];
    for (const [r, y, h] of [
      [1.55, 1.7, 2.5],
      [1.2, 3.2, 2.2],
      [0.82, 4.6, 1.9],
    ] as [number, number, number][]) {
      const cone = new THREE.ConeGeometry(r, h, 6);
      cone.translate(0, y, 0);
      foliageParts.push(cone.toNonIndexed());
    }
    const foliageGeo = mergeGeometries(foliageParts);
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.25, 1.8, 6).translate(0, 0.8, 0).toNonIndexed();
    for (const [r, y] of [
      [1.18, 2.85],
      [0.86, 4.25],
      [0.58, 5.4],
    ] as [number, number][]) {
      const cap = new THREE.ConeGeometry(r, 0.5, 6);
      cap.translate(0, y, 0);
      capParts.push(cap.toNonIndexed());
    }
    const capGeo = mergeGeometries(capParts);
    if (!foliageGeo || !capGeo) return;

    // v1.1 puffy cloud-like canopies and baked root contact shade.
    applySphericalNormals(foliageGeo, -0.22, 0.82);
    bakeGeometryBottomAO(foliageGeo, 0.85, 0.2);
    bakeGeometryBottomAO(trunkGeo, 0.7, 0.2);
    bakeGeometryBottomAO(capGeo, 0.5, 0.18);

    const foliageMat = this.mats.pine;
    const trunkMat = this.mats.bark;
    const capMat = this.mats.snow;
    const maxTrees = 130;
    const foliage = new THREE.InstancedMesh(foliageGeo, foliageMat, maxTrees);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, maxTrees);
    const caps = new THREE.InstancedMesh(capGeo, capMat, maxTrees);
    foliage.frustumCulled = false;
    trunks.frustumCulled = false;
    caps.frustumCulled = false;

    const matrix = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const biomes = { sand: 0, meadow: 0, flowerSea: 0, valley: 0, snow: 0, road: 0 };
    const normal = { x: 0, y: 1, z: 0 };
    let count = 0;
    let capCount = 0;
    let attempts = 0;
    while (count < maxTrees && attempts < 5000) {
      attempts++;
      const x = -140 + rng() * 210;
      const z = -195 + rng() * 135;
      const y = this.terrain.getHeight(x, z);
      if (y < 11 || y > 40) continue;
      this.terrain.getNormal(x, z, normal);
      if (normal.y < 0.68) continue;
      this.terrain.getBiomeWeights(x, z, y, biomes);
      if (biomes.road > 0.28 || biomes.snow < 0.12) continue;
      if (distanceToPolyline(x, z, MOUNTAIN_ROAD).distance < 7) continue;
      const s = 0.75 + rng() * 0.85;
      pos.set(x, y, z);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
      scale.set(s, s * (0.9 + rng() * 0.25), s);
      matrix.compose(pos, quat, scale);
      foliage.setMatrixAt(count, matrix);
      trunks.setMatrixAt(count, matrix);
      this.physics.addObstacle(x, z, 0.55 * s);
      if (biomes.snow > 0.3) {
        caps.setMatrixAt(capCount, matrix);
        capCount++;
      }
      count++;
    }
    foliage.count = count;
    trunks.count = count;
    caps.count = capCount;
    foliage.instanceMatrix.needsUpdate = true;
    trunks.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    this.group.add(foliage, trunks, caps);
  }

  private buildRoadMarkers(): void {
    for (let i = 0; i < MOUNTAIN_ROAD.length - 1; i++) {
      const a = MOUNTAIN_ROAD[i];
      const b = MOUNTAIN_ROAD[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const side = i % 2 === 0 ? 1 : -1;
      const count = Math.max(1, Math.floor(len / 22));
      for (let j = 0; j < count; j++) {
        const t = (j + 0.5) / count;
        const px = a.x + dx * t + nx * side * 4.4;
        const pz = a.z + dz * t + nz * side * 4.4;
        const y = this.terrain.getHeight(px, pz);
        this.cyl('woodDark', 0.055, 0.075, 1.05, 6, px, y + 0.52, pz);
        this.box('red', 0.24, 0.16, 0.045, px, y + 1.0, pz, 0, Math.atan2(nx, nz), 0);
      }
    }
  }

  private flushStatic(): void {    for (const [key, geos] of this.staticBuckets) {
      if (!geos.length) continue;
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const mat = this.mats[key];
      const mesh = new THREE.Mesh(merged, mat);
      mesh.frustumCulled = false;
      mesh.name = `LandmarkStatic_${key}`;
      this.group.add(mesh);
      for (const g of geos) g.dispose();
    }
    this.staticBuckets.clear();

    if (this.shadowGeos.length) {
      const merged = mergeGeometries(this.shadowGeos, false);
      if (merged) {
        const mat = new THREE.MeshBasicMaterial({
          color: 0x1c2a30,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(merged, mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = 1;
        this.group.add(mesh);
      }
    }

    // merged window panes, sharing one tunable material
    if (this.windowGeos.length) {
      const merged = mergeGeometries(this.windowGeos, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.windowMat);
        mesh.frustumCulled = false;
        this.group.add(mesh);
      }
    }
    // merged lamp glass + lantern glow
    if (this.glowGeos.length) {
      const merged = mergeGeometries(this.glowGeos, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.glowMat);
        mesh.frustumCulled = false;
        this.group.add(mesh);
      }
    }
  }

  private buildDynamicPieces(): void {
    const wm = LANDMARKS.windmill;
    const wy = this.terrain.getHeight(wm.x, wm.z);
    this.windmillBlades = new THREE.Group();
    const bladeParts: THREE.BufferGeometry[] = [];
    const hub = new THREE.CylinderGeometry(0.3, 0.3, 0.45, 10).rotateX(Math.PI / 2).toNonIndexed();
    bladeParts.push(hub);
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.BoxGeometry(1.1, 4.2, 0.07);
      blade.translate(0, 2.2, 0);
      const m = new THREE.Matrix4().makeRotationZ((i / 4) * Math.PI * 2);
      blade.applyMatrix4(m);
      bladeParts.push(blade.toNonIndexed());
    }
    const bladeGeo = mergeGeometries(bladeParts);
    if (bladeGeo) {
      bakeGeometryBottomAO(bladeGeo, 1.2, 0.16);
      const blades = new THREE.Mesh(bladeGeo, this.mats.cream);
      this.windmillBlades.add(blades);
      const tipParts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 4; i++) {
        const tip = new THREE.BoxGeometry(1.12, 0.48, 0.075);
        tip.translate(0, 4.02, 0);
        const m = new THREE.Matrix4().makeRotationZ((i / 4) * Math.PI * 2);
        tip.applyMatrix4(m);
        tipParts.push(tip.toNonIndexed());
      }
      const tipGeo = mergeGeometries(tipParts);
      if (tipGeo) {
        bakeGeometryBottomAO(tipGeo, 0.6, 0.14);
        const tips = new THREE.Mesh(tipGeo, this.mats.red);
        this.windmillBlades.add(tips);
      }
      this.windmillBlades.position.set(wm.x, wy + 8.7, wm.z + 1.95);
      this.windmillBlades.rotation.y = -0.85;
      this.group.add(this.windmillBlades);
    }
  }

  /** Idempotent teardown for every merged mesh, sign texture and lamp light. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of this.lampLights) {
      this.group.remove(entry.light);
      entry.light.dispose();
    }
    this.lampLights.length = 0;
    for (const geos of this.staticBuckets.values()) for (const geo of geos) geo.dispose();
    this.staticBuckets.clear();
    for (const geo of this.glowGeos) geo.dispose();
    for (const geo of this.windowGeos) geo.dispose();
    for (const geo of this.shadowGeos) geo.dispose();
    this.glowGeos.length = 0;
    this.windowGeos.length = 0;
    this.shadowGeos.length = 0;
    disposeObject3D(this.group);
    this.gradient.dispose();
    this.group.removeFromParent();
  }

  update(dt: number, time: number, atm: AtmosphereState): void {
    const lamp = atm.lampStrength;
    const night = atm.starStrength;

    if (this.windmillBlades) this.windmillBlades.rotation.z += dt * 0.55;

    for (const entry of this.lampLights) {
      entry.light.intensity = entry.baseIntensity * lamp;
    }
    this.windowMat.color.setRGB(
      0.62 + lamp * 0.38,
      0.64 + lamp * 0.27,
      0.58 + lamp * 0.05,
    );
    this.glowMat.color.setRGB(0.32 + lamp * 0.58, 0.27 + lamp * 0.52, 0.15 + lamp * 0.42);

    if (this.floatingRocks) {
      this.floatingRocks.position.y = Math.sin(time * 1.1) * 0.06;
      this.floatingRocks.rotation.y = time * 0.08;
    }

    // a subtle pulse of the lighthouse glow at night
    const windowPulse = night > 0.5 ? 0.92 + Math.sin(time * 2.2) * 0.08 : 1;
    this.windowMat.color.multiplyScalar(windowPulse);
  }
}
