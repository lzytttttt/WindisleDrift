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
import { ColoredMeshBuilder, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import { catenaryPoints, gableRoofPanel, ringPoints } from '../utils/modelCraft';

type MaterialKey =
  | 'wood'
  | 'woodDark'
  | 'plank'
  | 'bark'
  | 'cream'
  | 'plaster'
  | 'red'
  | 'roof'
  | 'roofDark'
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
  | 'glowstone';

interface LampLight {
  light: THREE.PointLight;
  baseIntensity: number;
}

type Vec3 = [number, number, number];

const UP = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * v1.2 "Atelier" landmarks: every hero building is hand-assembled from
 * layered, bevelled and trimmed parts, then merged by material so the richer
 * silhouettes still stay around the original draw-call budget.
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
  private detailBuilder = new ColoredMeshBuilder();
  private detailMat: THREE.MeshToonMaterial;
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
    this.detailMat = patchGhibliToonMaterial(
      makeToonVertexMaterial(this.gradient),
      { rimScale: 0.95 },
    );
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
    const data = new Uint8Array([58, 118, 182, 255]);
    const tex = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    return tex;
  }

  private toon(color: number): THREE.MeshToonMaterial {
    return patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({ color, gradientMap: this.gradient, vertexColors: true }),
      { rimScale: 0.72 },
    );
  }

  private toonPainted(color: number, map: THREE.Texture): THREE.MeshToonMaterial {
    return patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({ color, gradientMap: this.gradient, map, vertexColors: true }),
      { rimScale: 0.72 },
    );
  }

  private createMaterials(): void {
    this.mats = {
      wood: this.toonPainted(0xf2e3ca, this.art.paintedWood),
      woodDark: this.toonPainted(0xc3a27d, this.art.paintedWood),
      plank: this.toonPainted(0xfff1d8, this.art.paintedWood),
      bark: this.toon(0x5a4030),
      cream: this.toon(0xfff1d6),
      plaster: this.toon(0xf8edd8),
      red: this.toon(0xd9534f),
      roof: this.toon(0xbf4d3f),
      roofDark: this.toon(0x8f392f),
      brass: this.toon(0xdca94d),
      stone: this.toonPainted(0xe7e2d6, this.art.paintedCliff),
      stoneDark: this.toonPainted(0xbcb7aa, this.art.paintedCliff),
      moss: this.toon(0x547f4e),
      white: this.toon(0xf8f4e8),
      leaf: this.toon(0x4f914d),
      leafLight: this.toon(0x7ab967),
      leafDark: this.toon(0x3a7044),
      pine: this.toon(0x3b704b),
      snow: this.toon(0xfcfefc),
      glowstone: new THREE.MeshBasicMaterial({ color: 0xa8f0d8 }),
    };
  }

  // ---------------------------------------------------------------- helpers
  private ensureMergeable(geo: THREE.BufferGeometry): THREE.BufferGeometry {
    let g = geo.clone();
    if (!g.attributes.uv) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (g.index) g = g.toNonIndexed();
    g.clearGroups();
    return g;
  }

  private addGeoM(key: MaterialKey, geo: THREE.BufferGeometry, matrix: THREE.Matrix4): void {
    const g = this.ensureMergeable(geo);
    g.applyMatrix4(matrix);
    g.normalizeNormals();
    bakeGeometryBottomAO(g, 0.9, 0.2);
    let list = this.staticBuckets.get(key);
    if (!list) {
      list = [];
      this.staticBuckets.set(key, list);
    }
    list.push(g);
  }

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
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz),
    );
    this.addGeoM(key, geo, m);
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

  private detail(
    geo: THREE.BufferGeometry,
    color: number,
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
    this.detailBuilder.add(geo, color, x, y, z, rx, ry, rz, sx, sy, sz);
  }

  private shadow(x: number, y: number, z: number, radius: number): void {
    const geo = new THREE.CircleGeometry(radius, 22);
    geo.rotateX(-Math.PI / 2);
    this.shadowGeos.push(geo.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(x, y + 0.035, z)));
  }

  private detailMatrix(geo: THREE.BufferGeometry, color: number, matrix: THREE.Matrix4): void {
    this.detailBuilder.addMatrix(geo, color, matrix);
  }

  private barMatrix(from: Vec3, to: Vec3, width: number, height: number): THREE.Matrix4 {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const dir = b.clone().sub(a);
    const len = dir.length() || 0.001;
    const q = new THREE.Quaternion().setFromUnitVectors(Z_AXIS, dir.divideScalar(len));
    const mid = a.add(b).multiplyScalar(0.5);
    return new THREE.Matrix4().compose(mid, q, new THREE.Vector3(width, height, len));
  }

  private addBar(key: MaterialKey, from: Vec3, to: Vec3, width: number, height = width): void {
    this.addGeoM(key, new THREE.BoxGeometry(1, 1, 1), this.barMatrix(from, to, width, height));
  }

  private detailBar(color: number, from: Vec3, to: Vec3, width: number, height = width): void {
    this.detailMatrix(new THREE.BoxGeometry(1, 1, 1), color, this.barMatrix(from, to, width, height));
  }

  private limbMatrix(from: Vec3, to: Vec3): { matrix: THREE.Matrix4; length: number } {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const dir = b.clone().sub(a);
    const length = dir.length() || 0.001;
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.divideScalar(length));
    const mid = a.add(b).multiplyScalar(0.5);
    return { matrix: new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)), length };
  }

  private addLimb(key: MaterialKey, from: Vec3, to: Vec3, r0: number, r1: number, seg = 7): void {
    const { matrix, length } = this.limbMatrix(from, to);
    this.addGeoM(key, new THREE.CylinderGeometry(r1, r0, length, seg), matrix);
  }

  private detailLimb(color: number, from: Vec3, to: Vec3, r0: number, r1: number, seg = 6): void {
    const { matrix, length } = this.limbMatrix(from, to);
    this.detailMatrix(new THREE.CylinderGeometry(r1, r0, length, seg), color, matrix);
  }

  private localMatrix(
    origin: Vec3,
    yaw: number,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ): THREE.Matrix4 {
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(lx, ly, lz),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz),
    );
    return new THREE.Matrix4()
      .makeTranslation(origin[0], origin[1], origin[2])
      .multiply(new THREE.Matrix4().makeRotationY(yaw))
      .multiply(local);
  }

  private localPoint(
    origin: Vec3,
    yaw: number,
    lx: number,
    ly: number,
    lz: number,
  ): Vec3 {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return [origin[0] + lx * c + lz * s, origin[1] + ly, origin[2] - lx * s + lz * c];
  }

  private rope(
    from: Vec3,
    to: Vec3,
    sag: number,
    radius = 0.025,
    color = 0x7a5d40,
    segments = 8,
  ): void {
    const pts = catenaryPoints(
      { x: from[0], y: from[1], z: from[2] },
      { x: to[0], y: to[1], z: to[2] },
      sag,
      segments,
    ).map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const curve = new THREE.CatmullRomCurve3(pts);
    this.detail(new THREE.TubeGeometry(curve, segments * 2, radius, 4, false), color);
  }

  private gablePrism(
    span: number,
    rise: number,
    thickness: number,
    alongX: boolean,
  ): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    shape.moveTo(-span / 2, 0);
    shape.lineTo(span / 2, 0);
    shape.lineTo(0, rise);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: false,
      steps: 1,
      curveSegments: 1,
    });
    geo.translate(0, 0, -thickness / 2);
    if (alongX) geo.rotateY(Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Adds a complete gabled roof. `datumY` is the eave-line elevation at the
   * wall top; `span` is the wall depth across the ridge (local Z when the ridge
   * runs along X).
   */
  private addGableRoof(opts: {
    x: number;
    datumY: number;
    z: number;
    width: number;
    span: number;
    rise: number;
    overhang: number;
    thickness: number;
    alongX?: boolean;
    key?: MaterialKey;
    capKey?: MaterialKey;
    endCap?: number;
  }): { ridgeY: number; eaveY: number; slopeAngle: number } {
    const alongX = opts.alongX ?? true;
    const key = opts.key ?? 'roof';
    const capKey = opts.capKey ?? 'roofDark';
    const width = opts.width + (opts.endCap ?? 0.34) * 2;
    const pPos = gableRoofPanel(opts.span, opts.rise, opts.overhang, opts.thickness, 1);
    const pNeg = gableRoofPanel(opts.span, opts.rise, opts.overhang, opts.thickness, -1);
    for (const p of [pNeg, pPos]) {
      if (alongX) {
        this.box(
          key,
          width,
          opts.thickness,
          p.slopeLength,
          opts.x,
          opts.datumY + p.centerY,
          opts.z + p.centerZ,
          p.angle,
          0,
          0,
        );
      } else {
        this.box(
          key,
          p.slopeLength,
          opts.thickness,
          width,
          opts.x + p.centerZ,
          opts.datumY + p.centerY,
          opts.z,
          0,
          0,
          -p.angle,
        );
      }
    }
    const ridgeY = opts.datumY + opts.rise;
    if (alongX) {
      this.box(capKey, width + 0.06, 0.14, 0.3, opts.x, ridgeY + opts.thickness * 0.62, opts.z);
    } else {
      this.box(capKey, 0.3, 0.14, width + 0.06, opts.x, ridgeY + opts.thickness * 0.62, opts.z);
    }
    // Thin shingle courses break up large roof planes without many draw calls.
    // Note: the slab's local +Z (alongX) or +X (alongZ) axis maps to
    // (down by sin(angle), across by cos(angle)); the surface normal offset
    // uses (cos(angle), sin(angle)). This keeps every batten glued to the roof.
    const slopeLen = pPos.slopeLength;
    const courses = Math.max(2, Math.round(slopeLen / 0.48));
    const lift = opts.thickness * 0.5 + 0.012;
    for (const p of [pNeg, pPos]) {
      const sinA = Math.sin(p.angle);
      const cosA = Math.cos(p.angle);
      for (let i = 1; i < courses; i++) {
        const k = i / courses;
        const along = (k - 0.5) * slopeLen;
        const localY = p.centerY - sinA * along + lift * cosA;
        const across = p.centerZ + cosA * along + lift * sinA;
        if (alongX) {
          this.detailBar(
            0x7c3a30,
            [opts.x - width / 2 + 0.06, opts.datumY + localY, opts.z + across],
            [opts.x + width / 2 - 0.06, opts.datumY + localY, opts.z + across],
            0.035,
            0.04,
          );
        } else {
          this.detailBar(
            0x7c3a30,
            [opts.x + across, opts.datumY + localY, opts.z - width / 2 + 0.06],
            [opts.x + across, opts.datumY + localY, opts.z + width / 2 - 0.06],
            0.04,
            0.035,
          );
        }
      }
    }
    return { ridgeY, eaveY: opts.datumY + pPos.eaveY, slopeAngle: pPos.angle };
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
    const geo = new THREE.IcosahedronGeometry(1, 2);
    geo.scale(sx, sy, sz);
    applySphericalNormals(geo, -0.2, 0.9);
    this.addGeo(key, geo, x, y, z);
  }

  private addFlowerTuft(
    x: number,
    y: number,
    z: number,
    radius: number,
    colors: number[],
    seed = 1,
  ): void {
    const rng = createRng(seed * 7919);
    const count = 5 + Math.floor(rng() * 4);
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * radius;
      const fx = x + Math.cos(a) * r;
      const fz = z + Math.sin(a) * r;
      const fy = y + 0.07 + rng() * 0.08;
      const h = 0.12 + rng() * 0.14;
      this.detail(new THREE.CylinderGeometry(0.012, 0.016, h, 4), 0x4f8a4c, fx, fy + h * 0.35, fz);
      this.detail(new THREE.SphereGeometry(0.06 + rng() * 0.035, 6, 4), colors[i % colors.length], fx, fy + h * 0.9, fz, 0, 0, 0, 1, 0.75, 1);
      this.detail(new THREE.SphereGeometry(0.04, 5, 4), 0x5f9d59, fx + 0.06, fy + 0.02, fz + 0.02, 0, 0, 0.6, 1, 0.4, 1);
    }
  }

  // ------------------------------------------------------------- landmarks
  private buildCamphor(): void {
    const { x, z } = LANDMARKS.camphor;
    const y = this.terrain.getHeight(x, z);
    // Octagonal stone planter ring with a mossy lip and shallow steps.
    this.cyl('stoneDark', 2.5, 2.75, 0.26, 8, x, y + 0.1, z, 0, Math.PI / 8, 0);
    this.cyl('stone', 2.32, 2.46, 0.24, 8, x, y + 0.32, z, 0, Math.PI / 8, 0);
    this.addGeo('moss', new THREE.TorusGeometry(2.15, 0.17, 5, 18), x, y + 0.45, z, Math.PI / 2, 0, 0);
    let soilY = y + 0.34;
    for (let i = 0; i < 9; i++) {
      const a = 0.35 + i * 0.6;
      const r = 2.38;
      this.cyl('stone', 0.34, 0.4, 0.16, 6, x + Math.cos(a) * r + 1.1, y + 0.2, z + Math.sin(a) * r + 0.4, 0, a, 0);
    }
    // Buttress roots flare into the planter and anchor the giant trunk.
    for (const [a, r, tilt] of [
      [0.2, 2.0, 1.16],
      [0.95, 1.95, 1.2],
      [1.7, 2.05, 1.14],
      [2.5, 1.9, 1.22],
      [3.3, 1.85, 1.18],
      [4.1, 2.0, 1.2],
      [4.9, 1.95, 1.15],
      [5.65, 2.1, 1.2],
    ] as [number, number, number][]) {
      const rx = x + Math.cos(a) * r * 0.56;
      const rz = z + Math.sin(a) * r * 0.56;
      const tx = x + Math.cos(a) * r * 1.2;
      const tz = z + Math.sin(a) * r * 1.2;
      this.addLimb('bark', [x + Math.cos(a) * 0.4, soilY + 0.55, z + Math.sin(a) * 0.4], [tx, soilY + 0.02, tz], 0.34, 0.12 + (tilt - 1.16) * 0.4, 7);
      this.addGeo('moss', new THREE.IcosahedronGeometry(0.34, 1), rx, soilY + 0.06, rz, 0, a, 0, 1.2, 0.35, 1.0);
    }
    // Sculpted trunk with a gentle taper and knot rings.
    const trunkProfile: [number, number][] = [
      [1.18, 0],
      [1.02, 0.45],
      [0.86, 1.3],
      [0.76, 2.5],
      [0.68, 3.8],
      [0.6, 4.7],
      [0.54, 5.2],
    ];
    const trunkPts = trunkProfile.map(([r, h]) => new THREE.Vector2(r, h));
    const trunk = new THREE.LatheGeometry(trunkPts, 12);
    this.addGeo('bark', trunk, x, soilY, z);
    this.addGeo('bark', new THREE.TorusGeometry(0.85, 0.11, 5, 12), x, soilY + 1.25, z, Math.PI / 2, 0, 0);
    this.addGeo('woodDark', new THREE.TorusGeometry(0.66, 0.085, 5, 12), x, soilY + 3.25, z, Math.PI / 2, 0, 0);
    this.cyl('bark', 1.3, 1.46, 0.32, 10, x, soilY + 0.02, z);

    // Wide spreading limbs.
    const b = soilY + 4.55;
    this.addLimb('bark', [x, b, z], [x - 2.5, b + 1.45, z + 0.9], 0.46, 0.2, 8);
    this.addLimb('bark', [x, b + 0.2, z], [x + 2.5, b + 1.3, z - 0.5], 0.44, 0.19, 8);
    this.addLimb('bark', [x, b + 0.1, z], [x + 0.6, b + 1.55, z - 2.5], 0.4, 0.17, 8);
    this.addLimb('bark', [x, b + 0.2, z], [x - 1.3, b + 1.9, z - 1.5], 0.34, 0.15, 7);
    this.addLimb('bark', [x + 0.1, b + 0.3, z], [x + 0.4, b + 2.15, z + 0.5], 0.4, 0.17, 8);
    this.addLimb('bark', [x - 2.0, b + 1.2, z + 0.7], [x - 3.9, b + 1.55, z + 2.0], 0.17, 0.08, 6);
    this.addLimb('bark', [x + 2.0, b + 1.1, z - 0.4], [x + 4.0, b + 1.35, z - 1.4], 0.17, 0.08, 6);

    // Cloud-pruned storybook crown: 11 soft lobes in three value families.
    const cy = b + 2.15;
    const lobes: [number, number, number, number, number, number, MaterialKey][] = [
      [0, 0.45, 0, 3.35, 2.5, 3.05, 'leaf'],
      [-2.65, 0.1, 0.75, 2.55, 2.05, 2.4, 'leaf'],
      [2.55, 0.15, -0.45, 2.7, 2.1, 2.35, 'leafLight'],
      [0.55, 0.15, -2.55, 2.5, 2.0, 2.3, 'leafDark'],
      [-2.0, -0.25, -1.85, 2.2, 1.75, 2.1, 'leafDark'],
      [-0.45, 2.05, -0.45, 2.35, 1.75, 2.2, 'leafLight'],
      [1.95, 1.8, 1.45, 2.0, 1.55, 1.9, 'leaf'],
      [-2.9, 1.35, 2.1, 1.75, 1.4, 1.65, 'leaf'],
      [3.55, 1.05, 0.7, 1.55, 1.25, 1.5, 'leafLight'],
      [0.75, 2.75, 1.05, 1.65, 1.3, 1.55, 'leaf'],
      [-1.45, 2.5, 1.65, 1.45, 1.15, 1.4, 'leafLight'],
    ];
    for (const [dx, dy, dz, sx, sy, sz, key] of lobes) {
      this.crown(x + dx, cy + dy, z + dz, sx, sy, sz, key);
    }
    // Darker underside bunches peek beneath the crown edges.
    this.crown(x - 1.4, cy - 0.8, z + 1.7, 1.35, 0.85, 1.25, 'leafDark');
    this.crown(x + 2.1, cy - 0.75, z - 0.7, 1.4, 0.8, 1.3, 'leafDark');

    // Small paper wind chimes rustling from the lower boughs.
    for (const [dx, dz, len, color] of [
      [-2.75, 1.55, 0.85, 0xf6c85f],
      [-1.75, 2.25, 0.65, 0xe56b5c],
      [2.35, 1.55, 0.75, 0x8ed1e8],
      [0.7, 2.45, 0.6, 0xf8f0df],
    ] as [number, number, number, number][]) {
      const topY = cy - 1.45;
      this.detailLimb(0x8b6a49, [x + dx, topY, z + dz], [x + dx, topY - len, z + dz], 0.018, 0.018, 4);
      this.detail(new THREE.BoxGeometry(0.12, 0.34, 0.015), color, x + dx, topY - len - 0.16, z + dz, 0, dx * 0.4, 0.18);
      this.detail(new THREE.SphereGeometry(0.055, 6, 4), 0xd9a74a, x + dx, topY - len + 0.02, z + dz);
    }

    this.shadow(x, y, z, 5.0);
    this.physics.addObstacle(x, z, 1.75);
  }

  private makeStationBoardTexture(): THREE.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 180;
    const ctx = canvas.getContext('2d')!;
    const bg = ctx.createLinearGradient(0, 0, 0, 180);
    bg.addColorStop(0, '#fff4d9');
    bg.addColorStop(1, '#f1d8a9');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 180);
    ctx.strokeStyle = '#8e4a35';
    ctx.lineWidth = 12;
    ctx.strokeRect(10, 10, 492, 160);
    ctx.strokeStyle = 'rgba(142,74,53,0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(26, 26, 460, 128);
    ctx.fillStyle = '#5a3524';
    ctx.textAlign = 'center';
    ctx.font = '600 74px "Songti SC", "SimSun", "Microsoft YaHei", serif';
    ctx.fillText('晴 风 站', 256, 100);
    ctx.font = '600 19px Georgia, "Times New Roman", serif';
    ctx.fillStyle = '#8e4a35';
    ctx.fillText('Q I N G F E N G   H A L T', 256, 140);
    ctx.fillStyle = '#d9534f';
    for (const sx of [48, 464]) {
      ctx.beginPath();
      ctx.arc(sx, 90, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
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
    ctx.lineWidth = 22;
    ctx.strokeStyle = '#d9534f';
    ctx.beginPath();
    ctx.arc(128, 128, 108, 0, Math.PI * 2);
    ctx.stroke();
    // little cream-and-red tram
    ctx.fillStyle = '#d9534f';
    ctx.beginPath();
    ctx.roundRect(62, 92, 132, 72, 20);
    ctx.fill();
    ctx.fillStyle = '#fff6e5';
    ctx.beginPath();
    ctx.roundRect(76, 106, 104, 28, 8);
    ctx.fill();
    ctx.fillStyle = '#3c6e8f';
    ctx.fillRect(88, 112, 20, 16);
    ctx.fillRect(118, 112, 20, 16);
    ctx.fillRect(148, 112, 20, 16);
    ctx.fillStyle = '#7a5638';
    ctx.beginPath();
    ctx.arc(94, 170, 12, 0, Math.PI * 2);
    ctx.arc(162, 170, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7a5638';
    ctx.font = '600 28px "Songti SC", "Microsoft YaHei", serif';
    ctx.textAlign = 'center';
    ctx.fillText('晴风站', 128, 212);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private buildStation(): void {
    const { x, z } = LANDMARKS.station;
    const y = this.terrain.getHeight(x, z);
    const minH = this.terrain.getFootprintMinHeight(x, z, 3.7, 2.5);
    const baseTop = y + 0.28;
    const baseBottom = minH - 0.42;

    // Stone podium with a darker lip, plank deck and generous front steps.
    this.box('stone', 8.7, baseTop - baseBottom, 5.9, x, (baseTop + baseBottom) * 0.5, z);
    this.box('stoneDark', 8.92, 0.15, 6.12, x, baseTop - 0.02, z);
    this.box('plank', 8.34, 0.16, 5.56, x, y + 0.43, z);
    for (let i = 0; i < 12; i++) {
      const px = x - 3.7 + i * 0.672;
      this.detail(new THREE.BoxGeometry(0.035, 0.02, 5.42), 0x8a684b, px, y + 0.518, z);
    }
    this.box('stone', 2.6, 0.2, 0.72, x, y + 0.2, z + 3.15);
    this.box('stoneDark', 2.9, 0.16, 0.62, x, y + 0.06, z + 3.58);

    // Timber frame with feet, braces and truss beams.
    const deckTop = y + 0.51;
    const postH = 3.08;
    const postXs = [-3.72, 0, 3.72];
    const postZs = [-2.34, 2.34];
    for (const px of postXs) {
      for (const pz of postZs) {
        if (px === 0 && pz > 0) continue;
        this.box('stoneDark', 0.44, 0.24, 0.44, x + px, deckTop + 0.1, z + pz, 0, Math.PI / 8, 0);
        this.cyl('woodDark', 0.115, 0.14, postH, 8, x + px, deckTop + 0.2 + postH / 2, z + pz);
        this.box('woodDark', 0.28, 0.14, 0.28, x + px, deckTop + 0.24, z + pz, 0, Math.PI / 4, 0);
        this.cyl('brass', 0.135, 0.135, 0.08, 8, x + px, deckTop + postH - 0.38, z + pz);
      }
    }
    const beamY = deckTop + postH + 0.06;
    for (const pz of postZs) {
      this.box('woodDark', 8.35, 0.2, 0.18, x, beamY, z + pz);
      // curved knee braces under the long beams
      for (const px of [-3.72, 0, 3.72]) {
        const dir = px === 0 ? 0 : Math.sign(px);
        if (dir !== 0) {
          this.addBar('woodDark', [x + px - dir * 0.05, beamY - 0.12, z + pz], [x + px - dir * 0.72, beamY - 0.62, z + pz], 0.09, 0.1);
        }
      }
    }
    for (const px of [-3.72, 0, 3.72]) {
      this.box('woodDark', 0.16, 0.18, 5.0, x + px, beamY + 0.14, z);
      // king post + rafters at each portal frame
      const roofDatum = y + 3.86;
      this.cyl('woodDark', 0.075, 0.09, 1.06, 6, x + px, roofDatum + 0.52, z);
      for (const side of [-1, 1]) {
        const p = gableRoofPanel(5.2, 1.12, 0.55, 0.16, side as 1 | -1);
        this.box('woodDark', 0.13, 0.12, p.slopeLength, x + px, roofDatum + p.centerY - 0.14, z + p.centerZ, p.angle, 0, 0);
      }
      this.addBar('woodDark', [x + px, beamY + 0.05, z - 2.34], [x + px, roofDatum + 0.92, z], 0.09, 0.1);
      this.addBar('woodDark', [x + px, beamY + 0.05, z + 2.34], [x + px, roofDatum + 0.92, z], 0.09, 0.1);
    }

    // Gabled plank roof with a proper ridge cap and carved bargeboards.
    this.addGableRoof({
      x,
      datumY: y + 3.86,
      z,
      width: 8.25,
      span: 5.2,
      rise: 1.12,
      overhang: 0.58,
      thickness: 0.17,
      key: 'plank',
      capKey: 'woodDark',
      endCap: 0.38,
    });
    for (const side of [-1, 1]) {
      const p = gableRoofPanel(5.2, 1.12, 0.58, 0.17, side as 1 | -1);
      this.box('woodDark', 0.15, 0.22, p.slopeLength + 0.05, x - 4.42, y + 3.86 + p.centerY - 0.02, z + p.centerZ, p.angle, 0, 0);
      this.box('woodDark', 0.15, 0.22, p.slopeLength + 0.05, x + 4.42, y + 3.86 + p.centerY - 0.02, z + p.centerZ, p.angle, 0, 0);
    }
    // chimney pipe peeking behind the ridge
    this.cyl('stoneDark', 0.2, 0.24, 1.55, 8, x - 3.2, y + 4.25, z - 1.25);
    this.cyl('brass', 0.27, 0.2, 0.16, 8, x - 3.2, y + 5.08, z - 1.25);

    // Hanging station name board under the front tie beam.
    const boardTex = this.makeStationBoardTexture();
    const boardMat = new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: true });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 0.9), boardMat);
    board.position.set(x, y + 3.14, z + 2.53);
    board.frustumCulled = false;
    this.group.add(board);
    this.box('woodDark', 2.72, 0.98, 0.09, x, y + 3.14, z + 2.47);
    this.box('woodDark', 2.86, 0.09, 0.15, x, y + 3.65, z + 2.5);
    for (const side of [-1, 1]) {
      this.detailLimb(0x6f5138, [x + side * 1.05, y + 3.66, z + 2.45], [x + side * 1.05, y + 3.62, z + 2.45], 0.025, 0.025, 4);
    }

    // Trusty slatted bench along the back of the shelter.
    const benchX = x - 1.0;
    const benchZ = z - 1.45;
    this.box('woodDark', 2.5, 0.1, 0.58, benchX, y + 0.93, benchZ);
    this.box('wood', 2.5, 0.06, 0.14, benchX, y + 0.98, benchZ + 0.2);
    for (const side of [-1, 1]) {
      this.box('stoneDark', 0.16, 0.5, 0.5, benchX + side * 0.95, y + 0.74, benchZ);
      this.detailBar(0x6b4c34, [benchX + side * 0.98, y + 0.92, benchZ - 0.16], [benchX + side * 0.94, y + 1.62, benchZ - 0.44], 0.075, 0.075);
      this.detailBar(0x6b4c34, [benchX + side * 0.98, y + 1.2, benchZ - 0.24], [benchX + side * 0.98, y + 1.22, benchZ + 0.22], 0.06, 0.06);
      this.detailBar(0x6b4c34, [benchX + side * 0.98, y + 0.98, benchZ - 0.02], [benchX + side * 0.98, y + 0.98, benchZ + 0.24], 0.06, 0.06);
    }
    for (const [dy, tilt] of [
      [1.48, -0.15],
      [1.24, -0.1],
    ] as [number, number][]) {
      this.box('plank', 2.42, 0.17, 0.06, benchX, y + dy, benchZ - 0.34 + (dy - 1.24) * 0.2, tilt, 0, 0);
    }
    // A tiny folded blanket and a wicker hamper add life to the bench.
    this.detail(new THREE.BoxGeometry(0.52, 0.11, 0.44), 0xe8a45c, benchX + 0.75, y + 1.02, benchZ + 0.02, 0, 0.1, 0);
    this.detail(new THREE.BoxGeometry(0.48, 0.04, 0.4), 0xf4c98a, benchX + 0.75, y + 1.085, benchZ + 0.02, 0, 0.1, 0);
    this.detail(new THREE.CylinderGeometry(0.22, 0.26, 0.36, 10), 0xc79a5f, benchX - 0.95, y + 1.08, benchZ - 0.22);
    this.detail(new THREE.TorusGeometry(0.22, 0.03, 5, 12), 0x9a7446, benchX - 0.95, y + 1.27, benchZ - 0.22, Math.PI / 2, 0, 0);

    // Classic round red/white bus stop sign on its own painted post, planted
    // well clear of the roof overhang so no slope can push it through the eaves.
    const signX = x + 5.05;
    const signZ = z + 3.05;
    const signBaseY = this.terrain.getHeight(signX, signZ);
    this.cyl('stoneDark', 0.2, 0.24, 0.14, 8, signX, signBaseY + 0.07, signZ);
    this.cyl('woodDark', 0.06, 0.08, 3.15, 8, signX, signBaseY + 1.58, signZ);
    this.cyl('red', 0.56, 0.56, 0.1, 28, signX, signBaseY + 2.72, signZ, Math.PI / 2, 0, 0);
    this.addGeo('brass', new THREE.TorusGeometry(0.5, 0.032, 6, 28), signX, signBaseY + 2.72, signZ + 0.065);
    const signTexture = this.makeBusSignTexture();
    const signMat = new THREE.MeshBasicMaterial({ map: signTexture, toneMapped: true });
    const sign = new THREE.Mesh(new THREE.CircleGeometry(0.48, 32), signMat);
    sign.position.set(signX, signBaseY + 2.72, signZ + 0.074);
    sign.frustumCulled = false;
    this.group.add(sign);
    this.addGeo('brass', new THREE.SphereGeometry(0.075, 8, 6), signX, signBaseY + 3.2, signZ);
    this.box('cream', 0.42, 0.28, 0.05, signX, signBaseY + 2.02, signZ + 0.05);
    this.detail(new THREE.BoxGeometry(0.3, 0.025, 0.02), 0x8b6548, signX, signBaseY + 2.06, signZ + 0.082);
    this.detail(new THREE.BoxGeometry(0.22, 0.025, 0.02), 0x8b6548, signX, signBaseY + 2.0, signZ + 0.082);

    // Lamp bracket and hanging brass lantern on the front-left post.
    const lampX = x - 3.72;
    const lampZ = z + 2.34;
    this.addBar('woodDark', [lampX, y + 3.45, lampZ], [lampX + 0.7, y + 3.45, lampZ], 0.07, 0.08);
    this.detailLimb(0x6b4c34, [lampX + 0.6, y + 3.42, lampZ], [lampX + 0.6, y + 3.1, lampZ], 0.02, 0.02, 4);
    this.cyl('brass', 0.18, 0.1, 0.12, 8, lampX + 0.6, y + 3.06, lampZ);
    this.glowGeos.push(
      new THREE.CylinderGeometry(0.13, 0.16, 0.3, 8)
        .toNonIndexed()
        .applyMatrix4(new THREE.Matrix4().makeTranslation(lampX + 0.6, y + 2.84, lampZ)),
    );
    this.cyl('brass', 0.17, 0.13, 0.06, 8, lampX + 0.6, y + 2.66, lampZ);
    for (const a of [0, Math.PI / 2]) {
      this.detail(new THREE.BoxGeometry(0.34, 0.025, 0.025), 0x8d6c37, lampX + 0.6, y + 2.86, lampZ, 0, a, 0);
    }
    const lamp = new THREE.PointLight(0xffd98a, 0, 20, 1.8);
    lamp.position.set(lampX + 0.6, y + 2.84, lampZ);
    this.group.add(lamp);
    this.lampLights.push({ light: lamp, baseIntensity: 22 });

    // Flower planters on the front corners and a potted fern beside the steps.
    for (const [fx, fz, seed, colors] of [
      [x - 3.2, z + 2.2, 11, [0xff8fa8, 0xffd15c, 0xfff1dc]],
      [x + 3.85, z + 1.3, 17, [0xffd15c, 0xf08b6c, 0xfff1dc]],
    ] as [number, number, number, number[]][]) {
      const gy = this.terrain.getHeight(fx, fz);
      this.box('woodDark', 0.62, 0.32, 0.42, fx, gy + 0.16, fz);
      this.detail(new THREE.BoxGeometry(0.54, 0.05, 0.34), 0x4d3a2a, fx, gy + 0.33, fz);
      this.addFlowerTuft(fx, gy + 0.34, fz, 0.22, colors, seed);
    }
    // old-fashioned milk churns by the timetable corner
    for (const [cx, cz] of [
      [x + 2.9, z + 1.65],
      [x + 2.55, z + 1.95],
    ] as [number, number][]) {
      const gy = y + 0.51;
      this.detail(new THREE.CylinderGeometry(0.19, 0.22, 0.56, 10), 0xd7dde0, cx, gy + 0.28, cz);
      this.detail(new THREE.CylinderGeometry(0.13, 0.19, 0.16, 10), 0xc2cbd0, cx, gy + 0.63, cz);
      this.detail(new THREE.CylinderGeometry(0.15, 0.15, 0.05, 10), 0x8d9aa2, cx, gy + 0.73, cz);
      this.detail(new THREE.SphereGeometry(0.13, 8, 5), 0xd7dde0, cx, gy + 0.82, cz, 0, 0, 0, 1, 0.55, 1);
      this.detail(new THREE.TorusGeometry(0.2, 0.022, 4, 10), 0xe8b75a, cx, gy + 0.5, cz, Math.PI / 2, 0, 0);
    }

    this.shadow(x, y, z, 5.6);
  }

  private buildCottage(): void {
    const { x, z } = LANDMARKS.cottage;
    const y = this.terrain.getHeight(x, z);
    const minH = this.terrain.getFootprintMinHeight(x, z, 2.8, 2.2);
    const baseTop = y + 0.38;
    const baseBottom = minH - 0.65;
    const wallTop = y + 3.2;

    // Foundation + lime-washed wall body.
    this.box('stone', 5.7, baseTop - baseBottom, 4.55, x, (baseTop + baseBottom) * 0.5, z);
    this.box('stoneDark', 5.82, 0.14, 4.66, x, baseTop - 0.02, z);
    this.box('plaster', 4.84, 2.78, 3.56, x, y + 0.42 + 1.39, z);
    // wainscot band and corner timber framing
    this.box('woodDark', 4.9, 0.2, 3.62, x, y + 0.62, z);
    for (const px of [-2.42, 2.42]) {
      for (const pz of [-1.8, 1.8]) {
        this.box('woodDark', 0.17, 2.8, 0.17, x + px, y + 1.82, z + pz);
      }
      this.box('woodDark', 0.11, 2.5, 0.14, x + px, y + 1.9, z + 1.81);
    }
    for (const pz of [-1.8, 1.8]) {
      this.box('woodDark', 4.98, 0.17, 0.14, x, wallTop - 0.06, z + pz);
      // subtle plaster lower rail
      this.box('wood', 4.9, 0.09, 0.08, x, y + 1.28, z + pz + 0.02);
    }

    // Gable infills, roof, ridge cap and carved bargeboards.
    const span = 3.76;
    const rise = 1.48;
    const roofSpec = {
      x,
      datumY: wallTop,
      z,
      width: 4.86,
      span,
      rise,
      overhang: 0.56,
      thickness: 0.18,
      key: 'roof' as MaterialKey,
      capKey: 'roofDark' as MaterialKey,
      endCap: 0.36,
    };
    for (const sx of [-2.42, 2.42]) {
      this.addGeo('plaster', this.gablePrism(span - 0.08, rise * 0.93, 0.22, true), x + sx, wallTop, z);
      // vertical king stud and collar beam on each gable
      this.box('woodDark', 0.13, rise * 0.86, 0.13, x + sx * 1.02, wallTop + rise * 0.42, z);
    }
    this.addGableRoof(roofSpec);
    for (const side of [-1, 1]) {
      const p = gableRoofPanel(span, rise, 0.56, 0.18, side as 1 | -1);
      for (const sx of [-2.65, 2.65]) {
        this.box(
          'woodDark',
          0.12,
          0.24,
          p.slopeLength + 0.06,
          x + sx,
          wallTop + p.centerY - 0.02,
          z + p.centerZ,
          p.angle,
          0,
          0,
        );
      }
      // rafter tails peeking beneath the eaves
      for (let i = 0; i < 5; i++) {
        const rx = x - 2.1 + i * 1.05;
        this.box('woodDark', 0.1, 0.12, 0.64, rx, wallTop + p.eaveY + 0.12, z + Math.sign(side) * 2.22, p.angle, 0, 0);
      }
    }
    // Brick chimney with two terracotta pots and a stone cap.
    const chX = x + 1.55;
    const chZ = z - 0.62;
    this.box('stoneDark', 0.8, 2.75, 0.8, chX, y + 4.48, chZ);
    this.box('stone', 0.92, 0.16, 0.92, chX, y + 5.9, chZ);
    this.box('roofDark', 0.98, 0.12, 0.98, chX, y + 6.0, chZ);
    for (const ox of [-0.17, 0.17]) {
      this.cyl('roof', 0.11, 0.135, 0.36, 8, chX + ox, y + 6.22, chZ);
      this.addGeo('roofDark', new THREE.TorusGeometry(0.125, 0.03, 5, 10), chX + ox, y + 6.41, chZ, Math.PI / 2, 0, 0);
    }
    this.addGeo('moss', new THREE.IcosahedronGeometry(0.34, 1), chX - 0.28, y + 5.98, chZ + 0.3, 0, 0.4, 0, 1.2, 0.35, 1);
    this.chimneyPosition.set(chX, y + 6.5, chZ);

    // Front door with a little gabled porch canopy.
    const doorX = x - 0.72;
    const frontZ = z + 1.80;
    this.box('stone', 1.7, 0.24, 0.72, doorX, y + 0.26, frontZ + 0.42);
    this.box('stoneDark', 1.9, 0.16, 0.56, doorX, y + 0.08, frontZ + 0.82);
    this.box('woodDark', 1.14, 1.96, 0.14, doorX, y + 1.38, frontZ + 0.04);
    this.box('wood', 0.92, 1.78, 0.08, doorX, y + 1.34, frontZ + 0.11);
    // door panels + brass handle + tiny arched window
    this.detail(new THREE.BoxGeometry(0.3, 0.52, 0.03), 0xcaa77c, doorX - 0.21, y + 0.84, frontZ + 0.16);
    this.detail(new THREE.BoxGeometry(0.3, 0.52, 0.03), 0xcaa77c, doorX + 0.21, y + 0.84, frontZ + 0.16);
    this.detail(new THREE.BoxGeometry(0.62, 0.18, 0.03), 0xcaa77c, doorX, y + 1.44, frontZ + 0.16);
    this.windowGeos.push(
      new THREE.PlaneGeometry(0.48, 0.42).toNonIndexed().applyMatrix4(new THREE.Matrix4().makeTranslation(doorX, y + 1.94, frontZ + 0.157)),
    );
    this.detail(new THREE.TorusGeometry(0.255, 0.04, 5, 14, Math.PI), 0x7a5638, doorX, y + 1.94, frontZ + 0.165, 0, 0, 0);
    this.detailBar(0x7a5638, [doorX, y + 1.7, frontZ + 0.165], [doorX, y + 2.18, frontZ + 0.165], 0.032, 0.04);
    this.detail(new THREE.SphereGeometry(0.055, 8, 6), 0xd9a74a, doorX + 0.33, y + 1.24, frontZ + 0.18);
    // Porch canopy: sloped shingle slab on two carved brackets.
    this.box('roof', 1.9, 0.1, 1.05, doorX, y + 2.92, frontZ + 0.48, 0.34, 0, 0);
    this.box('roofDark', 1.98, 0.07, 0.12, doorX, y + 2.74, frontZ + 0.93, 0.34, 0, 0);
    for (const side of [-1, 1]) {
      this.detailBar(0x6b4c34, [doorX + side * 0.78, y + 2.42, frontZ + 0.08], [doorX + side * 0.86, y + 2.74, frontZ + 0.86], 0.075, 0.085);
      this.detailBar(0x6b4c34, [doorX + side * 0.86, y + 2.74, frontZ + 0.86], [doorX + side * 0.86, y + 2.48, frontZ + 0.86], 0.06, 0.06);
    }
    // Porch lantern.
    this.detailLimb(0x6b4c34, [doorX + 0.72, y + 2.82, frontZ + 0.58], [doorX + 0.72, y + 2.58, frontZ + 0.58], 0.018, 0.018, 4);
    this.detail(new THREE.BoxGeometry(0.16, 0.22, 0.16), 0xffd98a, doorX + 0.72, y + 2.46, frontZ + 0.58);
    this.detail(new THREE.ConeGeometry(0.15, 0.1, 4), 0x5d4633, doorX + 0.72, y + 2.61, frontZ + 0.58, 0, Math.PI / 4, 0);
    this.detail(new THREE.BoxGeometry(0.19, 0.035, 0.19), 0x5d4633, doorX + 0.72, y + 2.34, frontZ + 0.58);

    const addWindow = (
      wx: number,
      wy: number,
      wz: number,
      axis: 'z' | 'x',
      width: number,
      height: number,
      shutters: boolean,
      flowerBox: boolean,
      seed: number,
    ): void => {
      if (axis === 'z') {
        this.box('woodDark', width + 0.22, height + 0.22, 0.1, wx, wy, wz);
        this.windowGeos.push(
          new THREE.PlaneGeometry(width, height).toNonIndexed().applyMatrix4(new THREE.Matrix4().makeTranslation(wx, wy, wz + 0.06)),
        );
        this.box('woodDark', 0.055, height, 0.07, wx, wy, wz + 0.085);
        this.box('woodDark', width, 0.055, 0.07, wx, wy, wz + 0.085);
        this.box('wood', width + 0.34, 0.1, 0.24, wx, wy - height / 2 - 0.13, wz + 0.12);
        if (shutters) {
          for (const side of [-1, 1]) {
            this.box('red', 0.3, height + 0.04, 0.07, wx + side * (width / 2 + 0.27), wy, wz + 0.08);
            this.detail(new THREE.BoxGeometry(0.22, 0.045, 0.025), 0x8f392f, wx + side * (width / 2 + 0.27), wy, wz + 0.125);
          }
        }
        if (flowerBox) {
          this.addWindowBox(wx, wy - height / 2 - 0.3, wz + 0.26, seed);
        }
      } else {
        this.box('woodDark', 0.1, height + 0.22, width + 0.22, wx, wy, wz);
        this.windowGeos.push(
          new THREE.PlaneGeometry(width, height)
            .rotateY(Math.PI / 2)
            .toNonIndexed()
            .applyMatrix4(new THREE.Matrix4().makeTranslation(wx + 0.058, wy, wz)),
        );
        this.box('woodDark', 0.07, height, 0.055, wx + 0.085, wy, wz);
        this.box('woodDark', 0.07, 0.055, width, wx + 0.085, wy, wz);
        this.box('wood', 0.24, 0.1, width + 0.34, wx + 0.12, wy - height / 2 - 0.13, wz);
        if (shutters) {
          for (const side of [-1, 1]) {
            this.box('red', 0.07, height + 0.04, 0.3, wx + 0.08, wy, wz + side * (width / 2 + 0.27));
          }
        }
      }
    };

    addWindow(x + 1.05, y + 2.12, frontZ + 0.005, 'z', 0.86, 0.72, false, true, 31);
    // west/front second small window
    addWindow(x - 2.42, y + 2.08, z - 0.3, 'x', 0.76, 0.7, true, false, 32);
    addWindow(x + 2.42, y + 2.12, z + 0.35, 'x', 0.86, 0.74, true, false, 33);
    // Round gable porthole on the sunny east wall.
    this.addGeo('woodDark', new THREE.TorusGeometry(0.33, 0.065, 6, 18), x + 2.455, wallTop + 0.66, z, 0, Math.PI / 2, 0);
    this.windowGeos.push(
      new THREE.CircleGeometry(0.29, 20)
        .toNonIndexed()
        .applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x + 2.47, wallTop + 0.66, z)),
    );
    this.detailBar(0x7a5638, [x + 2.49, wallTop + 0.36, z], [x + 2.49, wallTop + 0.96, z], 0.045, 0.04);
    this.detailBar(0x7a5638, [x + 2.49, wallTop + 0.66, z - 0.3], [x + 2.49, wallTop + 0.66, z + 0.3], 0.04, 0.04);

    // Firewood stack and terracotta pots along the west wall.
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4 - row; col++) {
        const lx = x - 2.78;
        const ly = y + 0.52 + row * 0.19;
        const lz = z + 0.35 + col * 0.21 + row * 0.105;
        this.detail(
          new THREE.CylinderGeometry(0.095, 0.1, 0.62, 7),
          row % 2 === 0 ? 0x8c6644 : 0x76553a,
          lx,
          ly,
          lz,
          Math.PI / 2,
          0,
          0.08,
        );
        this.detail(new THREE.CircleGeometry(0.088, 7), 0xd8b48a, lx + 0.04, ly, lz + 0.315, 0, 0, 0.08);
      }
    }
    for (const [px, pz, seed, colors] of [
      [x - 2.85, z - 1.55, 41, [0xff9db5, 0xffe08a]],
      [x - 2.2, z + 2.25, 42, [0xfff1dc, 0xf4a261]],
    ] as [number, number, number, number[]][]) {
      const gy = this.terrain.getHeight(px, pz);
      this.detail(new THREE.CylinderGeometry(0.24, 0.17, 0.38, 10), 0xc97452, px, gy + 0.19, pz);
      this.detail(new THREE.TorusGeometry(0.235, 0.035, 5, 12), 0xb26043, px, gy + 0.35, pz, Math.PI / 2, 0, 0);
      this.addFlowerTuft(px, gy + 0.38, pz, 0.18, colors, seed);
    }

    this.shadow(x, y, z, 4.0);
    this.physics.addObstacle(x, z, 3.25);
  }

  private addWindowBox(x: number, y: number, z: number, seed: number): void {
    this.detail(new THREE.BoxGeometry(1.08, 0.2, 0.28), 0x8f6242, x, y, z);
    this.detail(new THREE.BoxGeometry(1.14, 0.045, 0.32), 0x6e4b33, x, y + 0.1, z);
    const rng = createRng(seed * 7717);
    const colors = [0xff8fa8, 0xffd15c, 0xfff3e2, 0xf08b6c, 0xc8a5e8];
    for (let i = 0; i < 11; i++) {
      const fx = x - 0.45 + i * 0.09 + (rng() - 0.5) * 0.03;
      const fz = z + (rng() - 0.5) * 0.16;
      const fy = y + 0.17 + rng() * 0.13;
      this.detail(new THREE.SphereGeometry(0.085, 5, 4), 0x5a9955, fx, y + 0.14, fz, 0, 0, 0, 1, 0.55, 1);
      this.detail(new THREE.CylinderGeometry(0.012, 0.014, 0.15, 4), 0x4d864b, fx, fy + 0.02, fz);
      this.detail(new THREE.SphereGeometry(0.055, 6, 4), colors[i % colors.length], fx, fy + 0.11, fz, 0, 0, 0, 1, 0.8, 1);
    }
  }

  private buildWindmill(): void {
    const { x, z } = LANDMARKS.windmill;
    const y = this.terrain.getHeight(x, z);
    const baseY = y + 0.52;

    // Broad octagonal stone plinth with a moulded lip.
    this.cyl('stoneDark', 3.35, 3.65, 0.35, 12, x, y + 0.05, z);
    this.cyl('stone', 2.95, 3.25, 0.58, 12, x, y + 0.3, z);
    this.cyl('stoneDark', 2.88, 2.96, 0.15, 16, x, baseY - 0.02, z);

    // Gently curved lime-washed tower body built from a lathe profile.
    const towerProfile: [number, number][] = [
      [2.36, 0],
      [2.3, 0.8],
      [2.12, 2.1],
      [1.92, 3.6],
      [1.76, 5.0],
      [1.6, 6.4],
      [1.48, 7.4],
      [1.54, 7.75],
      [1.5, 8.3],
      [1.36, 8.9],
    ];
    const towerPts = towerProfile.map(([r, h]) => new THREE.Vector2(r, h));
    const towerGeo = new THREE.LatheGeometry(towerPts, 18);
    towerGeo.computeVertexNormals();
    this.addGeo('plaster', towerGeo, x, baseY, z);

    // Timber belt courses and a wrap-around gallery balcony.
    for (const [gy, gr] of [
      [1.15, 2.28],
      [8.28, 1.52],
    ] as [number, number][]) {
      this.addGeo('woodDark', new THREE.TorusGeometry(gr, 0.1, 6, 22), x, baseY + gy, z, Math.PI / 2, 0, 0);
    }
    const galleryY = baseY + 4.78;
    this.addGeo('wood', new THREE.CylinderGeometry(3.02, 2.92, 0.16, 14), x, galleryY, z);
    this.addGeo('woodDark', new THREE.TorusGeometry(2.98, 0.13, 6, 26), x, galleryY + 0.02, z, Math.PI / 2, 0, 0);
    const railR = 2.8;
    const railRing = ringPoints(14, railR);
    for (const p of railRing) {
      this.cyl('woodDark', 0.055, 0.07, 0.92, 6, x + p.x, galleryY + 0.54, z + p.z);
      this.detail(new THREE.SphereGeometry(0.085, 6, 4), 0xd8b073, x + p.x, galleryY + 1.03, z + p.z);
      // diagonal support brackets beneath the deck
      this.addBar('woodDark', [x + Math.cos(p.angle) * 2.05, galleryY - 0.95, z + Math.sin(p.angle) * 2.05], [x + Math.cos(p.angle) * 2.82, galleryY - 0.08, z + Math.sin(p.angle) * 2.82], 0.1, 0.11);
    }
    this.addGeo('woodDark', new THREE.TorusGeometry(railR, 0.075, 6, 28), x, galleryY + 1.0, z, Math.PI / 2, 0, 0);
    this.addGeo('woodDark', new THREE.TorusGeometry(railR, 0.048, 5, 28), x, galleryY + 0.54, z, Math.PI / 2, 0, 0);

    // Curved cap roof with tile ribs, finial and weather vane.
    const capProfile: [number, number][] = [
      [1.96, 0],
      [1.84, 0.22],
      [1.48, 0.72],
      [0.96, 1.18],
      [0.42, 1.48],
      [0.1, 1.62],
    ];
    const capPts = capProfile.map(([r, h]) => new THREE.Vector2(r, h));
    const capGeo = new THREE.LatheGeometry(capPts, 16);
    const capY = baseY + 8.82;
    this.addGeo('roof', capGeo, x, capY, z);
    this.addGeo('roofDark', new THREE.TorusGeometry(1.94, 0.11, 6, 24), x, capY + 0.02, z, Math.PI / 2, 0, 0);
    for (const p of ringPoints(8, 1.45)) {
      this.detailLimb(0x7e332b, [x + p.x * 1.32, capY + 0.04, z + p.z * 1.32], [x + p.x * 0.36, capY + 1.28, z + p.z * 0.36], 0.06, 0.035, 5);
    }
    this.cyl('brass', 0.1, 0.14, 0.8, 8, x, capY + 1.98, z);
    this.addGeo('brass', new THREE.SphereGeometry(0.22, 10, 8), x, capY + 2.2, z);
    this.addGeo('brass', new THREE.ConeGeometry(0.12, 0.48, 8), x, capY + 2.62, z);
    this.detailLimb(0xdca94d, [x - 0.62, capY + 2.52, z], [x + 0.62, capY + 2.52, z], 0.035, 0.035, 5);
    this.detailBar(0xdca94d, [x - 0.5, capY + 2.62, z], [x - 0.22, capY + 2.52, z], 0.09, 0.04);
    this.detailBar(0xdca94d, [x - 0.5, capY + 2.42, z], [x - 0.22, capY + 2.52, z], 0.09, 0.04);

    // Arched front doorway set proudly against the tower base.
    const doorZ = z + 2.3;
    this.box('stoneDark', 1.42, 2.16, 0.32, x, baseY + 1.08, doorZ - 0.06);
    this.box('wood', 0.98, 1.76, 0.12, x, baseY + 0.94, doorZ + 0.12);
    this.addGeo('woodDark', new THREE.TorusGeometry(0.49, 0.085, 6, 16, Math.PI), x, baseY + 1.82, doorZ + 0.12);
    this.box('woodDark', 1.1, 0.12, 0.16, x, baseY + 2.2, doorZ + 0.1);
    for (let i = 0; i < 3; i++) {
      this.detail(new THREE.BoxGeometry(0.035, 1.7, 0.025), 0xc59e73, x - 0.33 + i * 0.33, baseY + 0.94, doorZ + 0.187);
    }
    for (const hx of [-0.42, 0.42]) {
      for (const hy of [0.42, 1.2]) {
        this.detail(new THREE.BoxGeometry(0.24, 0.075, 0.04), 0x4c3a2c, x + hx, baseY + hy, doorZ + 0.192);
      }
    }
    this.detail(new THREE.SphereGeometry(0.06, 8, 6), 0xdca94d, x + 0.32, baseY + 0.95, doorZ + 0.21);
    this.box('stone', 1.55, 0.18, 0.62, x, baseY - 0.03, doorZ + 0.42);
    this.box('stoneDark', 1.85, 0.15, 0.55, x, y + 0.52, z + 2.95);
    // small warm lamp above the door
    this.detail(new THREE.BoxGeometry(0.16, 0.22, 0.14), 0xffd98a, x - 0.74, baseY + 1.72, doorZ + 0.16);
    this.detail(new THREE.ConeGeometry(0.16, 0.1, 4), 0x6b4c34, x - 0.74, baseY + 1.9, doorZ + 0.16, 0, Math.PI / 4, 0);

    // Windows with timber frames, shutters and little glow planes.
    const addTowerWindow = (ang: number, wy: number, radius: number, shutters: boolean): void => {
      const wx = x + Math.sin(ang) * (radius + 0.02);
      const wz = z + Math.cos(ang) * (radius + 0.02);
      const g = new THREE.PlaneGeometry(0.5, 0.7);
      this.windowGeos.push(g.toNonIndexed().applyMatrix4(this.localMatrix([wx, baseY + wy, wz], ang, 0, 0, 0.02)));
      this.addGeoM('woodDark', new THREE.BoxGeometry(0.68, 0.86, 0.1), this.localMatrix([wx, baseY + wy, wz], ang, 0, 0, 0.0));
      this.addGeoM('woodDark', new THREE.BoxGeometry(0.06, 0.7, 0.05), this.localMatrix([wx, baseY + wy, wz], ang, 0, 0, 0.07));
      this.addGeoM('woodDark', new THREE.BoxGeometry(0.5, 0.06, 0.05), this.localMatrix([wx, baseY + wy, wz], ang, 0, 0, 0.07));
      this.addGeoM('wood', new THREE.BoxGeometry(0.88, 0.1, 0.2), this.localMatrix([wx, baseY + wy, wz], ang, 0, -0.45, 0.1));
      if (shutters) {
        for (const side of [-1, 1]) {
          this.addGeoM('roof', new THREE.BoxGeometry(0.24, 0.72, 0.07), this.localMatrix([wx, baseY + wy, wz], ang, side * 0.46, 0, 0.03));
        }
      }
    };
    addTowerWindow(0, 2.85, 2.07, true);
    addTowerWindow(Math.PI / 2, 3.35, 1.97, false);
    addTowerWindow(-Math.PI / 2, 3.1, 1.95, true);
    addTowerWindow(0.55, 6.1, 1.7, false);

    // Flour sacks, crate and a coiled rope at the foot of the tower.
    const sackSpots: [number, number, number][] = [
      [x + 1.85, z + 2.2, 0.34],
      [x + 2.25, z + 1.92, 0.28],
      [x + 1.62, z + 2.52, 0.25],
    ];
    for (const [sx, sz, r] of sackSpots) {
      const gy = this.terrain.getHeight(sx, sz);
      this.detail(new THREE.SphereGeometry(r, 9, 7), 0xe6d2aa, sx, gy + r * 0.85, sz, 0, 0, 0, 1, 0.9, 0.82);
      this.detail(new THREE.CylinderGeometry(r * 0.26, r * 0.36, r * 0.32, 7), 0xd9c192, sx, gy + r * 1.65, sz);
      this.detail(new THREE.TorusGeometry(r * 0.34, 0.025, 4, 9), 0x9a7446, sx, gy + r * 1.52, sz, Math.PI / 2, 0, 0);
    }
    this.box('woodDark', 0.86, 0.62, 0.78, x - 2.15, y + 0.95, z + 2.05, 0, 0.35, 0);
    for (const oy of [-0.2, 0.2]) {
      this.detail(new THREE.BoxGeometry(0.9, 0.045, 0.82), 0xb38f68, x - 2.15, y + 0.95 + oy, z + 2.05, 0, 0.35, 0);
    }

    this.shadow(x, y, z, 4.5);
    this.physics.addObstacle(x, z, 2.8);
  }

  private buildCreekLandmarks(): void {
    const arch = LANDMARKS.creekArch;
    const archGround = this.terrain.getHeight(arch.x, arch.z);
    const archY = Math.max(archGround, this.water.getSurface(arch.x, arch.z, 0)) - 0.15;
    const archYaw = -0.42;
    const origin: Vec3 = [arch.x, archY, arch.z];
    const archR = 4.25;
    // Hand-laid voussoir ring: 13 wedge blocks following the semicircle.
    const blocks = 13;
    for (let i = 0; i < blocks; i++) {
      const a = 0.08 + (i / (blocks - 1)) * (Math.PI - 0.16);
      const radial = archR + (i % 2 === 0 ? 0.04 : -0.03);
      const lx = Math.cos(a) * radial;
      const ly = Math.sin(a) * radial;
      const depth = 1.72 + (i % 3) * 0.1;
      const blockMat = i === Math.floor(blocks / 2) ? 'stoneDark' : i % 2 === 0 ? 'stone' : 'stoneDark';
      const scaleR = i === Math.floor(blocks / 2) ? 1.16 : 1.0;
      this.addGeoM(
        blockMat,
        new THREE.BoxGeometry(1.64 * scaleR, 1.02 * scaleR, depth),
        this.localMatrix(origin, archYaw, lx, ly, 0, 0, 0, a - Math.PI / 2),
      );
      if (a > 0.42 && a < Math.PI - 0.42 && i % 2 === 0) {
        // Low, chunky moss pads scattered along the crown stones.
        for (let k = 0; k < 2; k++) {
          const mossR = radial + 0.62 + k * 0.14;
          const aOff = a + (k === 0 ? -0.08 : 0.1);
          this.addGeoM(
            'moss',
            new THREE.DodecahedronGeometry(0.3 + ((i + k) % 3) * 0.07, 0),
            this.localMatrix(
              origin,
              archYaw,
              Math.cos(aOff) * mossR,
              Math.sin(aOff) * mossR + 0.1,
              (k === 0 ? -1 : 1) * (0.35 + (i % 3) * 0.12),
              a,
              aOff,
              0,
              1.35,
              0.42,
              1.15,
            ),
          );
        }
      }
    }
    // Secondary inner ring gives the arch real masonry depth without gaps.
    const innerBlocks = 15;
    for (let i = 0; i < innerBlocks; i++) {
      const a = 0.06 + (i / (innerBlocks - 1)) * (Math.PI - 0.12);
      this.addGeoM(
        i % 2 ? 'stone' : 'stoneDark',
        new THREE.BoxGeometry(1.08, 0.62, 0.9),
        this.localMatrix(origin, archYaw, Math.cos(a) * (archR - 0.82), Math.sin(a) * (archR - 0.82), 0.58, 0, 0, a - Math.PI / 2),
      );
    }
    // Buttress boulders at both feet, sunk into the creek bank.
    for (const side of [-1, 1]) {
      const foot = this.localPoint(origin, archYaw, side * (archR + 0.15), 0.35, 0);
      this.addGeo('stoneDark', new THREE.IcosahedronGeometry(1.35, 1), foot[0], foot[1], foot[2], 0.2, side * 0.5, 0.1, 1.15, 1.0, 1.15);
      this.addGeo('stone', new THREE.IcosahedronGeometry(0.95, 1), foot[0] + 0.3, foot[1] - 0.1, foot[2] + 0.95, 0, side, 0, 1.2, 0.85, 0.95);
      this.addGeo('moss', new THREE.IcosahedronGeometry(0.6, 1), foot[0] - 0.15, foot[1] + 0.9, foot[2] + 0.1, 0, side, 0, 1.2, 0.45, 1.1);
      const wp = this.localPoint(origin, archYaw, side * (archR + 0.35), 0.25, 1.1);
      this.addFlowerTuft(wp[0], wp[1], wp[2], 0.3, [0xffd6e4, 0xfff0b8, 0xc7b7f2], 70 + side);
    }
    // Hanging ivy curtains along the arch crown.
    const rngIvy = createRng(5519);
    for (let i = 0; i < 9; i++) {
      const a = 0.5 + (i / 8) * (Math.PI - 1.0);
      const r = archR + 0.82;
      const lx = Math.cos(a) * r;
      const ly = Math.sin(a) * r - 0.1;
      let prev = this.localPoint(origin, archYaw, lx, ly, 0.72);
      const len = 0.7 + rngIvy() * 1.3;
      for (let s = 1; s <= 3; s++) {
        const next = this.localPoint(origin, archYaw, lx + (rngIvy() - 0.5) * 0.22, ly - (len * s) / 3, 0.72 - s * 0.04);
        this.detailLimb(0x558348, prev, next, 0.035, 0.022, 4);
        this.detail(new THREE.SphereGeometry(0.13, 5, 4), s % 2 ? 0x6fa35c : 0x8ab96c, next[0], next[1], next[2], 0, 0, 0, 1.25, 0.55, 1.0);
        prev = next;
      }
    }
    const legX = Math.cos(archYaw) * archR;
    const legZ = -Math.sin(archYaw) * archR;
    this.physics.addObstacle(arch.x + legX, arch.z + legZ, 0.95);
    this.physics.addObstacle(arch.x - legX, arch.z - legZ, 0.95);

    this.buildCreekBridge();
    this.buildCreekGlowRocks();
  }

  private buildCreekBridge(): void {
    const bridge = LANDMARKS.creekBridge;
    const deckY = Math.max(
      this.terrain.getHeight(bridge.x, bridge.z),
      this.water.getSurface(bridge.x, bridge.z, 0),
    ) + 0.86;
    const yaw = 0.28;
    const origin: Vec3 = [bridge.x, deckY, bridge.z];
    const halfW = 1.55;
    const halfL = 3.9;
    // Plank deck: 15 individual boards with tiny width variation and darker seams.
    const plankCount = 15;
    const step = (halfL * 2) / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const lz = -halfL + step * (i + 0.5);
      const depth = step - 0.035;
      if (i % 4 === 0) {
        this.woodPlankBox(origin, yaw, 0, lz, halfW * 2, 0.14, depth, i % 8 === 0 ? 'woodDark' : 'plank');
      } else {
        this.addGeoM(
          i % 3 === 0 ? 'wood' : 'plank',
          new THREE.BoxGeometry(halfW * 2, 0.14, depth),
          this.localMatrix(origin, yaw, 0, 0, lz, 0, 0, 0),
        );
      }
    }
    // Stringers under the deck.
    for (const side of [-1, 1]) {
      this.addGeoM('woodDark', new THREE.BoxGeometry(0.18, 0.24, halfL * 2 + 0.3), this.localMatrix(origin, yaw, side * 1.15, -0.18, 0));
    }
    // Stone piers from the creek bed up to the deck.
    for (const lx of [-1.05, 1.05]) {
      for (const lz of [-2.9, 0, 2.9]) {
        const wp = this.localPoint(origin, yaw, lx, 0, lz);
        const ground = Math.min(this.terrain.getHeight(wp[0], wp[2]), deckY - 0.6) - 0.35;
        const height = Math.max(0.5, deckY - 0.26 - ground);
        this.addGeoM(
          'stoneDark',
          new THREE.CylinderGeometry(0.24, 0.34, height, 7),
          this.localMatrix([wp[0], ground + height / 2, wp[2]], yaw, 0, 0, 0, 0, 0.3, 0),
        );
        this.addGeoM('moss', new THREE.IcosahedronGeometry(0.28, 1), this.localMatrix([wp[0], deckY - 0.36, wp[2]], yaw, 0, 0, 0, 0, 0, 0, 1.25, 0.4, 1.1));
      }
    }
    // Rail posts with brass caps, cross-braced rails and catenary ropes.
    const postZs = [-3.45, -1.72, 0, 1.72, 3.45];
    for (const side of [-1, 1]) {
      const lx = side * (halfW - 0.12);
      const pts: Vec3[] = [];
      for (const lz of postZs) {
        const base = this.localPoint(origin, yaw, lx, 0, lz);
        this.cyl('woodDark', 0.075, 0.09, 1.08, 7, base[0], deckY + 0.5, base[2]);
        this.addGeo('brass', new THREE.SphereGeometry(0.085, 7, 5), base[0], deckY + 1.06, base[2]);
        pts.push([base[0], deckY + 0.92, base[2]]);
      }
      for (let i = 0; i < pts.length; i++) {
        if (i < pts.length - 1) this.rope(pts[i], pts[i + 1], 0.22, 0.028, 0x76583c, 6);
        if (i > 0 && i < pts.length - 1) {
          this.detailBar(0x6b4e36, [pts[i][0], deckY + 0.25, pts[i][2]], [pts[i - 1][0], deckY + 0.9, pts[i - 1][2]], 0.055, 0.06);
        }
      }
    }
    // Warm lantern posts at both approaches.
    for (const lz of [-halfL + 0.25, halfL - 0.25]) {
      for (const side of [-1, 1]) {
        const base = this.localPoint(origin, yaw, side * (halfW + 0.12), 0, lz);
        this.cyl('woodDark', 0.045, 0.06, 1.85, 6, base[0], deckY + 0.56, base[2]);
        this.addBar('woodDark', [base[0], deckY + 1.42, base[2]], [base[0] - side * 0.32, deckY + 1.42, base[2]], 0.05, 0.055);
        this.detail(new THREE.BoxGeometry(0.18, 0.24, 0.18), 0xffd98a, base[0] - side * 0.32, deckY + 1.23, base[2]);
        this.detail(new THREE.ConeGeometry(0.17, 0.12, 4), 0x5d4633, base[0] - side * 0.32, deckY + 1.4, base[2], 0, Math.PI / 4, 0);
      }
    }
    const deckMid = this.localPoint(origin, yaw, 0, 0, 0);
    this.shadow(deckMid[0], deckY - 0.9, deckMid[2], 2.1);
  }

  private woodPlankBox(
    origin: Vec3,
    yaw: number,
    lx: number,
    lz: number,
    w: number,
    h: number,
    d: number,
    key: MaterialKey,
  ): void {
    this.addGeoM(key, new THREE.BoxGeometry(w, h, d), this.localMatrix(origin, yaw, lx, 0, lz));
  }

  private buildCreekGlowRocks(): void {
    this.floatingRocks = new THREE.Group();
    const rockMat = this.mats.glowstone as THREE.MeshBasicMaterial;
    const rockGeo = new THREE.IcosahedronGeometry(0.52, 1);
    for (let i = 0; i < 5; i++) {
      const t = 0.15 + i * 0.075;
      const river = CREEK[Math.min(CREEK.length - 1, Math.floor(t * (CREEK.length - 1)))];
      const rock = new THREE.Mesh(rockGeo, rockMat);
      const rx = river.x + (i - 2) * 1.35;
      const rz = river.z + (i % 2 ? 1.35 : -1.35);
      const ry = this.terrain.getHeight(rx, rz) - 0.12;
      rock.position.set(rx, ry, rz);
      rock.scale.set(0.75 + i * 0.07, 0.85 + (i % 2) * 0.3, 0.72 + i * 0.05);
      rock.rotation.set(i * 0.4, i * 0.9, i * 0.2);
      this.floatingRocks.add(rock);
      // little glow crystal cluster on the bank
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), rockMat);
      crystal.position.set(rx + 0.55, ry + 0.2, rz + 0.3);
      crystal.scale.set(0.7, 1.5, 0.7);
      this.floatingRocks.add(crystal);
    }
    this.group.add(this.floatingRocks);
  }

  private buildPavilion(): void {
    const { x, z } = LANDMARKS.pavilion;
    const y = this.terrain.getHeight(x, z);
    const minH = this.terrain.getFootprintMinHeight(x, z, 3.9, 3.9);
    const topY = y + 0.8;
    const bottomY = minH - 0.45;

    // Stepped stone drum base: wide foot, narrower neck, top paving ring.
    this.cyl('stoneDark', 4.15, 4.42, 0.42, 8, x, bottomY + 0.2, z, 0, Math.PI / 8, 0);
    // Extend the load-bearing core down to the lowest footprint.
    this.cyl('stone', 3.7, 3.95, topY - 0.3 - (bottomY + 0.35), 8, x, (topY - 0.3 + bottomY + 0.35) * 0.5, z, 0, Math.PI / 8, 0);
    this.cyl('stoneDark', 4.05, 4.05, 0.2, 8, x, topY - 0.38, z, 0, Math.PI / 8, 0);
    this.cyl('plank', 3.62, 3.72, 0.24, 8, x, topY - 0.12, z, 0, Math.PI / 8, 0);
    // stairs descending toward the approach (+Z) until they meet the snow.
    for (let i = 0; i < 5; i++) {
      const sz = z + 3.75 + i * 0.5;
      const ground = this.terrain.getHeight(x, sz);
      const stepY = topY - 0.16 - i * 0.2;
      const h = Math.max(0.25, stepY - ground + 0.45);
      this.box(i % 2 ? 'stone' : 'stoneDark', 2.5 - i * 0.08, h, 0.58, x, stepY - h * 0.5, sz);
    }
    // second short stair on the east side for the ridge approach
    for (let i = 0; i < 3; i++) {
      const sx = x + 3.9 + i * 0.48;
      const ground = this.terrain.getHeight(sx, z + 0.4);
      const stepY = topY - 0.2 - i * 0.22;
      const h = Math.max(0.25, stepY - ground + 0.3);
      this.box(i % 2 ? 'stoneDark' : 'stone', 0.55, h, 2.0 - i * 0.08, sx, stepY - h * 0.5, z + 0.3);
    }

    // Eight lacquer-red timber columns on stone lotus feet.
    const columnRing = 2.72;
    const colTop = topY + 3.05;
    const columnPositions = ringPoints(8, columnRing, Math.PI / 8);
    for (const p of columnPositions) {
      const px = x + p.x;
      const pz = z + p.z;
      this.cyl('stone', 0.28, 0.36, 0.2, 8, px, topY + 0.08, pz);
      this.cyl('woodDark', 0.15, 0.18, 3.0, 9, px, topY + 1.58, pz);
      this.cyl('brass', 0.185, 0.185, 0.09, 9, px, topY + 0.72, pz);
      // bracket cluster under the eave beam
      this.box('roof', 0.46, 0.16, 0.46, px, colTop - 0.1, pz, 0, Math.PI / 4, 0);
      this.box('wood', 0.78, 0.14, 0.2, px, colTop - 0.24, pz, 0, -p.angle + Math.PI / 2, 0);
    }
    // octagonal ring beams connecting the columns
    for (let i = 0; i < 8; i++) {
      const a = columnPositions[i];
      const b = columnPositions[(i + 1) % 8];
      const from: Vec3 = [x + a.x, colTop - 0.02, z + a.z];
      const to: Vec3 = [x + b.x, colTop - 0.02, z + b.z];
      this.addBar('woodDark', from, to, 0.2, 0.26);
      this.addBar('roof', [from[0], colTop - 0.2, from[2]], [to[0], colTop - 0.2, to[2]], 0.12, 0.14);
      // mid rail and balusters, leaving the front (+Z) bay open as the entrance
      const midZ = (a.z + b.z) * 0.5;
      if (midZ > columnRing * 0.72) continue;
      const railY = topY + 0.85;
      this.addBar('wood', [from[0], railY, from[2]], [to[0], railY, to[2]], 0.09, 0.1);
      this.addBar('wood', [from[0], railY - 0.34, from[2]], [to[0], railY - 0.34, to[2]], 0.065, 0.075);
      for (let k = 1; k <= 3; k++) {
        const t = k / 4;
        const bx = from[0] + (to[0] - from[0]) * t;
        const bz = from[2] + (to[2] - from[2]) * t;
        this.detailLimb(0x8a5a3c, [bx, topY + 0.22, bz], [bx, railY, bz], 0.042, 0.042, 5);
      }
    }

    // Two-tier upturned pagoda roof, with carved ribs and a brass finial.
    const eaveProfile: [number, number][] = [
      [4.55, 0.0],
      [4.82, 0.2],
      [3.2, 0.7],
      [1.7, 1.18],
      [1.15, 1.32],
    ];
    const roofPts = eaveProfile.map(([r, h]) => new THREE.Vector2(r, h));
    const roofGeo = new THREE.LatheGeometry(roofPts, 8);
    roofGeo.rotateY(Math.PI / 8);
    roofGeo.computeVertexNormals();
    const roofDatum = colTop + 0.04;
    this.addGeo('roof', roofGeo, x, roofDatum, z);
    this.addGeo('roofDark', new THREE.TorusGeometry(4.52, 0.12, 5, 16), x, roofDatum + 0.08, z, Math.PI / 2, 0, 0);
    // roof ridges radiate from the cupola to each eave corner
    for (const p of ringPoints(8, 1)) {
      const top: Vec3 = [x + p.x * 1.22, roofDatum + 1.32, z + p.z * 1.22];
      const knee: Vec3 = [x + p.x * 2.65, roofDatum + 0.88, z + p.z * 2.65];
      const tip: Vec3 = [x + p.x * 4.66, roofDatum + 0.2, z + p.z * 4.66];
      this.addBar('roofDark', top, knee, 0.15, 0.13);
      this.addBar('roofDark', knee, tip, 0.13, 0.11);
      // upturned eave tips with tiny bells
      this.detailLimb(0x8f392f, tip, [x + p.x * 5.05, roofDatum + 0.36, z + p.z * 5.05], 0.075, 0.035, 5);
      this.detail(new THREE.ConeGeometry(0.11, 0.24, 6), 0xd9a74a, x + p.x * 4.94, roofDatum + 0.15, z + p.z * 4.94);
      this.detail(new THREE.SphereGeometry(0.065, 6, 4), 0x8c6a32, x + p.x * 4.94, roofDatum + 0.01, z + p.z * 4.94);
    }
    // upper drum + roof + finial
    const upperDrumY = roofDatum + 1.28;
    this.cyl('woodDark', 1.05, 1.15, 0.72, 8, x, upperDrumY + 0.3, z, 0, Math.PI / 8, 0);
    for (const p of ringPoints(8, 1.12, Math.PI / 8)) {
      this.cyl('roof', 0.075, 0.085, 0.66, 6, x + p.x, upperDrumY + 0.3, z + p.z);
    }
    const upperProfile: [number, number][] = [
      [2.15, 0],
      [2.34, 0.16],
      [1.55, 0.52],
      [0.72, 0.9],
      [0.22, 1.12],
    ];
    const upperPts = upperProfile.map(([r, h]) => new THREE.Vector2(r, h));
    const upperGeo = new THREE.LatheGeometry(upperPts, 8);
    upperGeo.rotateY(Math.PI / 8);
    upperGeo.computeVertexNormals();
    const upperY = upperDrumY + 0.76;
    this.addGeo('roof', upperGeo, x, upperY, z);
    this.addGeo('roofDark', new THREE.TorusGeometry(2.12, 0.085, 5, 16), x, upperY + 0.06, z, Math.PI / 2, 0, 0);
    for (const p of ringPoints(8, 1)) {
      this.addBar('roofDark', [x + p.x * 0.25, upperY + 1.1, z + p.z * 0.25], [x + p.x * 1.55, upperY + 0.55, z + p.z * 1.55], 0.1, 0.09);
      this.addBar('roofDark', [x + p.x * 1.55, upperY + 0.55, z + p.z * 1.55], [x + p.x * 2.24, upperY + 0.2, z + p.z * 2.24], 0.095, 0.085);
    }
    this.cyl('brass', 0.11, 0.15, 0.48, 8, x, upperY + 1.32, z);
    this.addGeo('brass', new THREE.SphereGeometry(0.24, 10, 8), x, upperY + 1.64, z);
    this.addGeo('brass', new THREE.ConeGeometry(0.13, 0.56, 8), x, upperY + 2.12, z);

    // Warm hanging lanterns around the ring beam.
    for (const p of ringPoints(4, 1.95, Math.PI / 4)) {
      const lx = x + p.x;
      const lz = z + p.z;
      this.detailLimb(0x6b4c34, [lx, colTop - 0.2, lz], [lx, colTop - 0.62, lz], 0.018, 0.018, 4);
      this.detail(new THREE.BoxGeometry(0.3, 0.4, 0.3), 0xffd689, lx, colTop - 0.85, lz);
      this.detail(new THREE.BoxGeometry(0.4, 0.06, 0.4), 0x5d4633, lx, colTop - 0.62, lz);
      this.detail(new THREE.BoxGeometry(0.38, 0.06, 0.38), 0x5d4633, lx, colTop - 1.08, lz);
      this.detail(new THREE.ConeGeometry(0.32, 0.15, 4), 0x5d4633, lx, colTop - 0.54, lz, 0, Math.PI / 4, 0);
      this.glowGeos.push(
        new THREE.BoxGeometry(0.2, 0.28, 0.2).toNonIndexed().applyMatrix4(new THREE.Matrix4().makeTranslation(lx, colTop - 0.85, lz)),
      );
    }

    this.shadow(x, y, z, 4.8);
    this.physics.addObstacle(x, z, 4.15);
  }

  private buildLighthouse(): void {
    const { x, z } = LANDMARKS.lighthouse;
    const y = this.terrain.getHeight(x, z);
    const baseY = y + 0.92;

    // Coastal boulders nestle the plinth into the headland.
    for (const [a, r, s] of [
      [0.3, 4.2, 1.25],
      [1.05, 4.45, 1.0],
      [1.8, 4.1, 1.35],
      [2.6, 4.35, 1.1],
      [3.45, 4.15, 1.3],
      [4.25, 4.4, 1.0],
      [5.1, 4.2, 1.2],
      [5.85, 4.35, 1.05],
    ] as [number, number, number][]) {
      const bx = x + Math.cos(a) * r;
      const bz = z + Math.sin(a) * r;
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.35) continue;
      const gy = this.terrain.getHeight(bx, bz);
      this.addGeo('stoneDark', new THREE.IcosahedronGeometry(s, 1), bx, gy + s * 0.18, bz, 0.3, a, 0.2, 1.15, 0.75, 1.05);
    }
    this.cyl('stoneDark', 3.6, 3.95, 0.75, 14, x, y + 0.08, z);
    this.cyl('stone', 3.25, 3.45, 0.55, 14, x, y + 0.64, z);
    this.addGeo('stoneDark', new THREE.TorusGeometry(3.25, 0.1, 6, 28), x, baseY - 0.06, z, Math.PI / 2, 0, 0);

    // Tapered candy-striped tower, five bands continuous to the gallery.
    const bands: { h: number; rb: number; rt: number; key: MaterialKey }[] = [
      { h: 2.7, rb: 2.36, rt: 2.16, key: 'white' },
      { h: 2.55, rb: 2.16, rt: 1.95, key: 'red' },
      { h: 2.55, rb: 1.95, rt: 1.74, key: 'white' },
      { h: 2.45, rb: 1.74, rt: 1.55, key: 'red' },
      { h: 1.9, rb: 1.55, rt: 1.42, key: 'white' },
    ];
    let cy = baseY;
    for (const band of bands) {
      this.cyl(band.key, band.rt, band.rb, band.h, 22, x, cy + band.h / 2, z);
      cy += band.h;
      this.addGeo('stoneDark', new THREE.TorusGeometry(band.rt, 0.05, 5, 26), x, cy, z, Math.PI / 2, 0, 0);
    }
    const galleryY = cy; // 12.15 m above baseY
    this.cyl('stoneDark', 2.15, 2.0, 0.24, 18, x, galleryY + 0.08, z);
    this.addGeo('woodDark', new THREE.TorusGeometry(2.08, 0.09, 6, 28), x, galleryY + 0.24, z, Math.PI / 2, 0, 0);
    // gallery railing
    for (const p of ringPoints(16, 2.02)) {
      this.detailLimb(0x3f4a55, [x + p.x, galleryY + 0.22, z + p.z], [x + p.x, galleryY + 0.92, z + p.z], 0.032, 0.032, 5);
    }
    this.addGeo('brass', new THREE.TorusGeometry(2.02, 0.05, 6, 30), x, galleryY + 0.92, z, Math.PI / 2, 0, 0);
    this.addGeo('woodDark', new THREE.TorusGeometry(2.02, 0.035, 5, 30), x, galleryY + 0.58, z, Math.PI / 2, 0, 0);
    // corbel brackets under gallery
    for (const p of ringPoints(8, 1)) {
      this.addBar('woodDark', [x + p.x * 1.42, galleryY - 0.85, z + p.z * 1.42], [x + p.x * 2.0, galleryY - 0.05, z + p.z * 2.0], 0.13, 0.14);
    }

    // Lantern room, mullions, red-copper dome, finial and weathervane.
    const lanternBaseY = galleryY + 0.26;
    this.cyl('white', 1.3, 1.42, 0.55, 16, x, lanternBaseY + 0.27, z);
    this.addGeo('brass', new THREE.TorusGeometry(1.3, 0.06, 6, 22), x, lanternBaseY + 0.55, z, Math.PI / 2, 0, 0);
    const glassY = lanternBaseY + 1.38;
    this.glowGeos.push(
      new THREE.CylinderGeometry(1.0, 1.06, 1.62, 14)
        .toNonIndexed()
        .applyMatrix4(new THREE.Matrix4().makeTranslation(x, glassY, z)),
    );
    for (const p of ringPoints(10, 1.04)) {
      this.detailLimb(0x5b4633, [x + p.x, lanternBaseY + 0.54, z + p.z], [x + p.x * 0.98, lanternBaseY + 2.2, z + p.z * 0.98], 0.05, 0.045, 5);
    }
    this.addGeo('brass', new THREE.TorusGeometry(1.04, 0.055, 6, 22), x, lanternBaseY + 2.18, z, Math.PI / 2, 0, 0);
    const domeProfile: [number, number][] = [
      [1.5, 0],
      [1.42, 0.22],
      [1.08, 0.68],
      [0.58, 1.08],
      [0.16, 1.34],
      [0.03, 1.52],
    ];
    const domePts = domeProfile.map(([r, h]) => new THREE.Vector2(r, h));
    const domeGeo = new THREE.LatheGeometry(domePts, 18);
    domeGeo.computeVertexNormals();
    const domeY = lanternBaseY + 2.2;
    this.addGeo('roof', domeGeo, x, domeY, z);
    this.addGeo('roofDark', new THREE.TorusGeometry(1.5, 0.085, 6, 26), x, domeY + 0.02, z, Math.PI / 2, 0, 0);
    this.cyl('brass', 0.06, 0.1, 0.72, 8, x, domeY + 1.82, z);
    this.addGeo('brass', new THREE.SphereGeometry(0.16, 9, 7), x, domeY + 2.02, z);
    this.detailLimb(0xdca94d, [x - 0.55, domeY + 2.32, z], [x + 0.55, domeY + 2.32, z], 0.03, 0.03, 5);
    this.detailBar(0xdca94d, [x - 0.46, domeY + 2.44, z], [x - 0.2, domeY + 2.32, z], 0.085, 0.035);
    this.detailBar(0xdca94d, [x - 0.46, domeY + 2.2, z], [x - 0.2, domeY + 2.32, z], 0.085, 0.035);

    // Arched door + stone steps at the +Z face.
    const frontR = 2.44;
    const doorZ = z + frontR;
    this.box('stoneDark', 1.66, 2.42, 0.4, x, baseY + 1.18, doorZ - 0.1);
    this.box('wood', 1.14, 1.92, 0.14, x, baseY + 1.02, doorZ + 0.1);
    this.addGeo('woodDark', new THREE.TorusGeometry(0.57, 0.085, 6, 18, Math.PI), x, baseY + 1.98, doorZ + 0.11);
    this.detail(new THREE.PlaneGeometry(1.1, 0.5), 0x8f6644, x, baseY + 2.18, doorZ + 0.18);
    for (let i = 0; i < 4; i++) {
      this.detail(new THREE.BoxGeometry(0.04, 1.92, 0.03), 0xc59e73, x - 0.4 + i * 0.27, baseY + 1.02, doorZ + 0.185);
    }
    this.detail(new THREE.BoxGeometry(0.92, 0.08, 0.035), 0x4c3a2c, x, baseY + 1.5, doorZ + 0.19);
    this.detail(new THREE.BoxGeometry(0.92, 0.08, 0.035), 0x4c3a2c, x, baseY + 0.55, doorZ + 0.19);
    this.detail(new THREE.SphereGeometry(0.075, 8, 6), 0xdca94d, x + 0.38, baseY + 1.04, doorZ + 0.21);
    for (let i = 0; i < 3; i++) {
      const sz = doorZ + 0.42 + i * 0.42;
      const gy = this.terrain.getHeight(x, sz);
      const top = baseY - i * 0.22;
      const h = Math.max(0.3, top - gy + 0.45);
      this.box(i % 2 ? 'stone' : 'stoneDark', 1.8 - i * 0.12, h, 0.48, x, top - h / 2, sz);
    }
    // Door lantern.
    this.detail(new THREE.BoxGeometry(0.18, 0.26, 0.16), 0xffd98a, x - 0.78, baseY + 1.72, doorZ + 0.1);
    this.detail(new THREE.ConeGeometry(0.17, 0.12, 4), 0x5b4633, x - 0.78, baseY + 1.91, doorZ + 0.1, 0, Math.PI / 4, 0);
    this.detailLimb(0x5b4633, [x - 0.78, baseY + 1.94, doorZ + 0.04], [x - 0.78, baseY + 2.04, doorZ + 0.04], 0.02, 0.02, 4);

    // Glowing windows climb the tower with frames and little sills.
    const windowAngles = [-0.58, 0.52, -0.25, 0.82, 0.15];
    const windowHeights = [3.9, 6.65, 9.0, 10.9, 7.9];
    for (let i = 0; i < windowAngles.length; i++) {
      const ang = windowAngles[i];
      const wy = windowHeights[i];
      // Follow the actual stacked-band taper (2.36 m at the base down to
      // 1.42 m under the gallery) so every window stays flush on the tower.
      const radius = 2.36 - (wy / 12.15) * (2.36 - 1.42);
      const wx = x + Math.sin(ang) * (radius + 0.035);
      const wz = z + Math.cos(ang) * (radius + 0.035);
      this.windowGeos.push(
        new THREE.PlaneGeometry(0.44, 0.72).toNonIndexed().applyMatrix4(this.localMatrix([wx, baseY + wy, wz], ang, 0, 0, 0.04)),
      );
      this.addGeoM('woodDark', new THREE.BoxGeometry(0.62, 0.9, 0.1), this.localMatrix([wx, baseY + wy, wz], ang, 0, 0, 0.0));
      this.addGeoM('woodDark', new THREE.BoxGeometry(0.055, 0.72, 0.05), this.localMatrix([wx, baseY + wy, wz], ang, 0, 0, 0.075));
      this.addGeoM('wood', new THREE.BoxGeometry(0.78, 0.1, 0.2), this.localMatrix([wx, baseY + wy, wz], ang, 0, -0.5, 0.12));
      this.addGeoM('woodDark', new THREE.BoxGeometry(0.6, 0.08, 0.16), this.localMatrix([wx, baseY + wy, wz], ang, 0, 0.48, 0.08));
    }

    const lamp = new THREE.PointLight(0xffd98a, 0, 55, 1.7);
    lamp.position.set(x, glassY, z);
    this.lampLights.push({ light: lamp, baseIntensity: 45 });
    this.group.add(lamp);
    this.shadow(x, y, z, 5.2);
    this.physics.addObstacle(x, z, 2.6);
  }

  private buildSeaArch(): void {
    const { x, z } = LANDMARKS.seaArch;
    const yaw = 0.1;
    const y = Math.max(WORLD.waterLevel - 1.25, this.terrain.getHeight(x, z));
    const origin: Vec3 = [x, y, z];
    const radius = 6.15;
    const rng = createRng(90417);
    // Main arch spine built from overlapping faceted sea stacks.
    const segments = 15;
    for (let i = 0; i < segments; i++) {
      const a = 0.02 + (i / (segments - 1)) * (Math.PI - 0.04);
      const thick = (0.86 + Math.sin(a) * 0.18) * (0.92 + rng() * 0.16);
      const radialR = radius + (rng() - 0.5) * 0.28;
      const lx = Math.cos(a) * radialR;
      const ly = Math.sin(a) * radialR;
      const key: MaterialKey = i % 3 === 0 ? 'stoneDark' : 'stone';
      // core stone + front and back shelves for real volume
      this.addGeoM(
        key,
        new THREE.DodecahedronGeometry(1.55 * thick, 1),
        this.localMatrix(origin, yaw, lx, ly, 0, rng() * 0.6, a, rng() * 0.4, 1.15, 0.94, 1.55),
      );
      this.addGeoM(
        i % 2 ? 'stoneDark' : 'stone',
        new THREE.DodecahedronGeometry(1.05 * thick, 1),
        this.localMatrix(origin, yaw, lx + Math.cos(a) * 0.35, ly + Math.sin(a) * 0.35, 0.72, rng(), a, rng() * 0.5, 1.15, 0.8, 1.15),
      );
      this.addGeoM(
        i % 2 ? 'stone' : 'stoneDark',
        new THREE.DodecahedronGeometry(1.0 * thick, 1),
        this.localMatrix(origin, yaw, lx - Math.cos(a) * 0.1, ly - Math.sin(a) * 0.15, -0.8, rng(), a, rng() * 0.5, 1.15, 0.85, 1.15),
      );
      // lush moss/grass cap on the upper half
      if (a > 0.45 && a < Math.PI - 0.35 && i % 2 === 0) {
        const capR = radius + 1.18 * thick;
        this.addGeoM(
          i % 4 === 0 ? 'leaf' : 'moss',
          new THREE.IcosahedronGeometry(0.75 + rng() * 0.25, 1),
          this.localMatrix(origin, yaw, Math.cos(a) * capR, Math.sin(a) * capR + 0.12, (rng() - 0.5) * 0.7, 0, a, 0, 1.3, 0.5, 1.1),
        );
      }
    }
    // Weathered rock buttresses and skerries at both feet.
    for (const side of [-1, 1]) {
      const foot = this.localPoint(origin, yaw, side * (radius + 0.25), 0.05, 0);
      this.addGeo('stoneDark', new THREE.DodecahedronGeometry(2.5, 1), foot[0], foot[1], foot[2], 0.2, side * 0.6, 0.1, 1.25, 0.95, 1.35);
      this.addGeo('stone', new THREE.DodecahedronGeometry(1.85, 1), foot[0] + side * 1.05, foot[1] - 0.25, foot[2] + 1.25, 0, side * 0.2, 0.2, 1.2, 0.8, 1.05);
      this.addGeo('stoneDark', new THREE.DodecahedronGeometry(1.55, 1), foot[0] - side * 0.75, foot[1] - 0.3, foot[2] - 1.25, 0.2, side, 0, 1.15, 0.85, 1.05);
      this.addGeo('stone', new THREE.DodecahedronGeometry(1.2, 1), foot[0] + side * 0.6, foot[1] - 0.4, foot[2] + 2.6, 0.2, side * 2, 0.1, 1.1, 0.7, 1.0);
      this.addGeo('moss', new THREE.IcosahedronGeometry(1.05, 1), foot[0] + side * 0.1, foot[1] + 1.55, foot[2] + 0.25, 0, side, 0, 1.3, 0.42, 1.1);
      const cap = this.localPoint(origin, yaw, side * 0.8, 0.9, 1.25);
      this.addFlowerTuft(cap[0], cap[1], cap[2], 0.55, [0xfff0b8, 0xffc5d8, 0xbfd8ff], 90 + side);
      // distant sea stacks
      for (const [ox, oz, s] of [
        [side * 3.2, 3.0, 0.8],
        [-side * 2.0, -2.6, 0.65],
      ] as [number, number, number][]) {
        const p = this.localPoint(origin, yaw, side * (radius + 1.5) + ox, -0.3, oz);
        this.addGeo('stoneDark', new THREE.DodecahedronGeometry(s, 1), p[0], p[1], p[2], 0.4, ox, 0.2, 1.1, 0.9, 1.0);
      }
    }
    // White surf collars around the stones (flat foam discs).
    for (const side of [-1, 1]) {
      const p = this.localPoint(origin, yaw, side * (radius + 1.2), 0.02, 0.4);
      this.addGeo('white', new THREE.RingGeometry(1.5, 2.15, 18), p[0], p[1], p[2], -Math.PI / 2, 0, 0);
    }
    // Hanging vines draped under the crown.
    for (let i = 0; i < 7; i++) {
      const a = 0.7 + (i / 6) * (Math.PI - 1.4);
      const r = radius - 1.05;
      const top = this.localPoint(origin, yaw, Math.cos(a) * r, Math.sin(a) * r, 0.85);
      const bottom = this.localPoint(origin, yaw, Math.cos(a) * r - 0.1, Math.sin(a) * r - 1.0 - rng() * 0.9, 0.9);
      this.detailLimb(0x4d7d46, top, bottom, 0.045, 0.025, 4);
      this.detail(new THREE.SphereGeometry(0.18, 5, 4), 0x7caf65, (top[0] + bottom[0]) / 2, (top[1] + bottom[1]) / 2, (top[2] + bottom[2]) / 2, 0, 0, 0, 1.2, 0.5, 1);
    }
    const legX = Math.cos(yaw) * radius;
    const legZ = -Math.sin(yaw) * radius;
    this.physics.addObstacle(x - legX, z - legZ, 1.7);
    this.physics.addObstacle(x + legX, z + legZ, 1.7);
  }

  private buildPier(): void {
    const { x, z } = LANDMARKS.pier;
    const dx = 34 - x;
    const dz = 151 - z;
    const len = Math.hypot(dx, dz);
    const dirX = dx / len;
    const dirZ = dz / len;
    const yaw = Math.atan2(dirX, dirZ);
    const deckY = Math.max(this.terrain.getHeight(x, z), WORLD.waterLevel) + 0.58;
    const origin: Vec3 = [x, deckY, z];
    const deckLen = 18.2;
    const halfWidth = 1.38;

    // 22 individual deck planks, a slightly irregular rhythm and painted grain.
    const plankCount = 22;
    const plankStep = deckLen / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const lz = plankStep * (i + 0.5);
      const w = halfWidth * 2 + (i % 5 === 0 ? 0.1 : 0) - (i % 3 === 0 ? 0.05 : 0);
      this.addGeoM(
        i % 4 === 0 ? 'wood' : 'plank',
        new THREE.BoxGeometry(w, 0.13, plankStep - 0.035),
        this.localMatrix(origin, yaw, (i % 2 ? 0.02 : -0.02), 0, lz, 0, (i % 7 - 3) * 0.004, 0),
      );
    }
    // two stringers + cross joists
    for (const side of [-1, 1]) {
      this.addGeoM('woodDark', new THREE.BoxGeometry(0.18, 0.26, deckLen + 0.2), this.localMatrix(origin, yaw, side * 0.95, -0.18, deckLen / 2));
    }
    for (let lz = 1.0; lz < deckLen; lz += 2.6) {
      this.addGeoM('woodDark', new THREE.BoxGeometry(halfWidth * 2 + 0.1, 0.16, 0.18), this.localMatrix(origin, yaw, 0, -0.34, lz));
    }
    // posts reach down to the true seabed; upper posts become rope-rail stanchions
    const postRows = 7;
    const railPts: { left: Vec3; right: Vec3 }[] = [];
    for (let i = 0; i < postRows; i++) {
      const lz = 0.35 + (i / (postRows - 1)) * (deckLen - 0.7);
      const row: { left?: Vec3; right?: Vec3 } = {};
      for (const side of [-1, 1]) {
        const wp = this.localPoint(origin, yaw, side * (halfWidth + 0.05), 0, lz);
        const seabed = Math.min(this.terrain.getHeight(wp[0], wp[2]), WORLD.waterLevel - 1.4) - 0.4;
        const bottomY = Math.min(seabed, deckY - 3.0);
        const topY = deckY + 1.02;
        this.cyl('woodDark', 0.115, 0.15, topY - bottomY, 8, wp[0], (topY + bottomY) / 2, wp[2]);
        this.addGeo('brass', new THREE.SphereGeometry(0.12, 8, 6), wp[0], topY + 0.04, wp[2]);
        // weathered rope lashing at the waterline
        this.addGeo('woodDark', new THREE.TorusGeometry(0.16, 0.05, 5, 9), wp[0], 0.12, wp[2], Math.PI / 2, 0, 0);
        if (side < 0) row.left = [wp[0], deckY + 0.84, wp[2]];
        else row.right = [wp[0], deckY + 0.84, wp[2]];
      }
      if (row.left && row.right) railPts.push({ left: row.left, right: row.right });
    }
    // sagging ropes along both sides and cross-ties between opposing posts
    for (const side of ['left', 'right'] as const) {
      for (let i = 0; i < railPts.length - 1; i++) {
        this.rope(railPts[i][side], railPts[i + 1][side], 0.24, 0.032, 0x7d5f43, 7);
      }
    }
    for (let i = 1; i < railPts.length - 1; i++) {
      this.rope(railPts[i].left, railPts[i].right, 0.38, 0.024, 0x7d5f43, 7);
    }

    // Entrance lanterns flank the shoreward end (local z = 0).
    for (const side of [-1, 1]) {
      const wp = this.localPoint(origin, yaw, side * (halfWidth + 0.05), 0, 0.02);
      const ground = this.terrain.getHeight(wp[0], wp[2]);
      const bottom = Math.min(ground - 0.35, deckY - 0.5);
      this.cyl('woodDark', 0.075, 0.095, deckY + 1.9 - bottom, 8, wp[0], (deckY + 1.9 + bottom) / 2, wp[2]);
      this.addBar('woodDark', [wp[0], deckY + 1.84, wp[2]], [wp[0] - Math.cos(yaw) * side * 0.42, deckY + 1.84, wp[2] + Math.sin(yaw) * side * 0.42], 0.065, 0.07);
      const tip = this.localPoint(origin, yaw, side * (halfWidth - 0.38), 0, 0.02);
      this.detail(new THREE.BoxGeometry(0.26, 0.34, 0.26), 0xffd98a, tip[0], deckY + 1.56, tip[2]);
      this.detail(new THREE.ConeGeometry(0.25, 0.16, 4), 0x5b4633, tip[0], deckY + 1.8, tip[2], 0, Math.PI / 4, 0);
      this.detail(new THREE.BoxGeometry(0.3, 0.055, 0.3), 0x5b4633, tip[0], deckY + 1.36, tip[2]);
      this.detail(new THREE.BoxGeometry(0.2, 0.28, 0.2), 0xffe2a1, tip[0], deckY + 1.56, tip[2]);
      this.glowGeos.push(
        new THREE.BoxGeometry(0.18, 0.25, 0.18).toNonIndexed().applyMatrix4(new THREE.Matrix4().makeTranslation(tip[0], deckY + 1.56, tip[2])),
      );
    }
    // Mid-deck crate, barrel and coiled rope.
    const mid = this.localPoint(origin, yaw, -0.75, 0, 7.4);
    this.addGeo('woodDark', new THREE.BoxGeometry(0.72, 0.62, 0.72), mid[0], deckY + 0.38, mid[2], 0, yaw + 0.2, 0);
    this.detail(new THREE.BoxGeometry(0.78, 0.07, 0.78), 0x8e6a48, mid[0], deckY + 0.69, mid[2], 0, yaw + 0.2, 0);
    this.detail(new THREE.BoxGeometry(0.08, 0.6, 0.76), 0x8e6a48, mid[0], deckY + 0.38, mid[2], 0, yaw + 0.2, 0);
    const barrel = this.localPoint(origin, yaw, 0.78, 0, 8.25);
    this.addGeo('wood', new THREE.CylinderGeometry(0.32, 0.35, 0.74, 12), barrel[0], deckY + 0.44, barrel[2]);
    this.detail(new THREE.TorusGeometry(0.345, 0.035, 5, 14), 0x59616a, barrel[0], deckY + 0.24, barrel[2], Math.PI / 2, 0, 0);
    this.detail(new THREE.TorusGeometry(0.345, 0.035, 5, 14), 0x59616a, barrel[0], deckY + 0.62, barrel[2], Math.PI / 2, 0, 0);
    const coil = this.localPoint(origin, yaw, -0.65, 0, 9.2);
    for (let i = 0; i < 3; i++) {
      this.detail(new THREE.TorusGeometry(0.26 - i * 0.03, 0.045, 5, 14), 0xd5b480, coil[0], deckY + 0.14 + i * 0.07, coil[2], Math.PI / 2, 0, 0);
    }

    // Festive bunting from the shoreward posts to the first rail pair.
    const flagColors = [0xe4574d, 0xf7c548, 0x6ea9d8, 0x83bc7e, 0xf4efe1];
    const buntA = this.localPoint(origin, yaw, -(halfWidth + 0.03), deckY + 1.55, 0.05);
    const buntB = this.localPoint(origin, yaw, -(halfWidth + 0.03), deckY + 1.02, deckLen * 0.44);
    const buntPts = catenaryPoints(
      { x: buntA[0], y: buntA[1], z: buntA[2] },
      { x: buntB[0], y: buntB[1], z: buntB[2] },
      0.36,
      10,
    );
    this.detail(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(buntPts.map((p) => new THREE.Vector3(p.x, p.y, p.z))), 16, 0.018, 4, false), 0x8a6b4a);
    for (let i = 1; i < 9; i++) {
      const p = buntPts[i];
      const tri = new THREE.ConeGeometry(0.15, 0.34, 4);
      tri.rotateY(Math.PI / 4);
      this.detail(tri, flagColors[(i - 1) % flagColors.length], p.x, p.y - 0.18, p.z, Math.PI, yaw, 0);
    }

    // Mooring bollard and flag pole at the seaward tip.
    const tip = this.localPoint(origin, yaw, halfWidth - 0.25, 0, deckLen - 0.35);
    this.cyl('stoneDark', 0.24, 0.3, 0.2, 8, tip[0], deckY + 0.14, tip[2]);
    this.cyl('brass', 0.1, 0.14, 0.44, 8, tip[0], deckY + 0.45, tip[2]);
    this.addGeo('brass', new THREE.SphereGeometry(0.14, 8, 6), tip[0], deckY + 0.7, tip[2]);
    const pole = this.localPoint(origin, yaw, -(halfWidth - 0.3), 0, deckLen - 0.45);
    this.cyl('woodDark', 0.055, 0.075, 4.2, 8, pole[0], deckY + 2.12, pole[2]);
    this.addGeo('brass', new THREE.SphereGeometry(0.09, 8, 6), pole[0], deckY + 4.26, pole[2]);
    // waving pennant faces the crosswind direction
    const flag = new THREE.BufferGeometry();
    flag.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [0, 0.05, 0, 1.25, -0.24, 0.15, 0, -0.5, 0, 0, -0.5, 0, 1.25, -0.24, 0.15, 0.72, -0.56, 0.12, 0, -0.5, 0, 0.72, -0.56, 0.12, 1.25, -0.24, 0.15, 1.25, -0.7, 0.28, 0.72, -0.56, 0.12, 1.25, -0.24, 0.15],
        3,
      ),
    );
    flag.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    flag.computeVertexNormals();
    this.detailMatrix(flag, 0xe4574d, this.localMatrix([pole[0], deckY + 3.94, pole[2]], yaw + 0.75, 0, 0, 0));

    this.shadow(x + dirX * 5, deckY - 0.9, z + dirZ * 5, 2.4);
  }

  private buildPines(): void {
    const rng = createRng(7391);
    const foliageParts: THREE.BufferGeometry[] = [];
    const capParts: THREE.BufferGeometry[] = [];
    const tiers: [number, number, number][] = [
      [1.78, 1.55, 2.15],
      [1.52, 2.45, 2.0],
      [1.25, 3.3, 1.85],
      [0.98, 4.08, 1.7],
      [0.72, 4.78, 1.55],
      [0.45, 5.42, 1.35],
    ];
    for (const [r, y, h] of tiers) {
      // Main cone skirt
      const skirt = new THREE.ConeGeometry(r, h, 8, 1, false);
      skirt.translate(0, y + h * 0.5, 0);
      foliageParts.push(skirt.toNonIndexed());
      // Drooping boughs around the skirt's lower rim break up the perfect cone.
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + y * 1.7;
        const bough = new THREE.ConeGeometry(r * 0.34, h * 0.74, 5);
        bough.rotateX(Math.PI * 0.52);
        bough.rotateZ(-0.18);
        bough.translate(Math.cos(a) * r * 0.54, y + h * 0.22, Math.sin(a) * r * 0.54);
        bough.rotateY(-a);
        foliageParts.push(bough.toNonIndexed());
      }
    }
    const foliageGeo = mergeGeometries(foliageParts);
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.27, 2.2, 7).translate(0, 0.95, 0).toNonIndexed();
    // snow shoulders sit on each tier like powdered sugar
    for (const [r, y, h] of tiers.slice(0, 5)) {
      const cap = new THREE.ConeGeometry(r * 0.62, h * 0.46, 8);
      cap.translate(0, y + h * 0.72, 0);
      capParts.push(cap.toNonIndexed());
    }
    const capGeo = mergeGeometries(capParts);
    if (!foliageGeo || !capGeo) return;

    applySphericalNormals(foliageGeo, -0.34, 0.62);
    bakeGeometryBottomAO(foliageGeo, 0.95, 0.22);
    bakeGeometryBottomAO(trunkGeo, 0.65, 0.2);
    bakeGeometryBottomAO(capGeo, 0.45, 0.16);

    const maxTrees = 130;
    const foliage = new THREE.InstancedMesh(foliageGeo, this.mats.pine, maxTrees);
    const trunks = new THREE.InstancedMesh(trunkGeo, this.mats.bark, maxTrees);
    const caps = new THREE.InstancedMesh(capGeo, this.mats.snow, maxTrees);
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
      const s = 0.72 + rng() * 0.85;
      pos.set(x, y - 0.05, z);
      quat.setFromAxisAngle(UP, rng() * Math.PI * 2);
      scale.set(s * (0.94 + rng() * 0.12), s * (0.9 + rng() * 0.28), s * (0.94 + rng() * 0.12));
      matrix.compose(pos, quat, scale);
      foliage.setMatrixAt(count, matrix);
      trunks.setMatrixAt(count, matrix);
      this.physics.addObstacle(x, z, 0.55 * s);
      if (biomes.snow > 0.26) {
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
      const count = Math.max(1, Math.floor(len / 19));
      for (let j = 0; j < count; j++) {
        const t = (j + 0.5) / count;
        for (const side of [-1, 1]) {
          const px = a.x + dx * t + nx * side * 4.35;
          const pz = a.z + dz * t + nz * side * 4.35;
          const y = this.terrain.getHeight(px, pz);
          const yaw = Math.atan2(nx * side, nz * side) + Math.PI / 2;
          this.cyl('woodDark', 0.06, 0.085, 1.12, 7, px, y + 0.52, pz);
          this.addGeoM('cream', new THREE.BoxGeometry(0.3, 0.38, 0.045), this.localMatrix([px, y + 0.88, pz], yaw, 0, 0, 0));
          this.addGeoM('red', new THREE.BoxGeometry(0.3, 0.14, 0.052), this.localMatrix([px, y + 1.01, pz], yaw, 0, 0, 0));
          this.addGeoM('brass', new THREE.SphereGeometry(0.075, 7, 5), this.localMatrix([px, y + 1.14, pz], yaw, 0, 0, 0));
          // little reflector studs
          this.detail(new THREE.BoxGeometry(0.07, 0.07, 0.02), 0xfff3c2, ...this.localPoint([px, y + 0.88, pz], yaw, 0, 0, 0.03), 0, yaw, 0);
        }
      }
    }
  }

  private flushStatic(): void {
    for (const [key, geos] of this.staticBuckets) {
      if (!geos.length) continue;
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, this.mats[key]);
      mesh.frustumCulled = false;
      mesh.name = `LandmarkStatic_${key}`;
      this.group.add(mesh);
      for (const g of geos) g.dispose();
    }
    this.staticBuckets.clear();

    // One extra merged vertex-colour mesh carries every tiny ornament.
    const detailMesh = this.detailBuilder.build(this.detailMat);
    if (detailMesh) {
      detailMesh.name = 'LandmarkAtelierDetails';
      detailMesh.frustumCulled = false;
      this.group.add(detailMesh);
    }

    if (this.shadowGeos.length) {
      const merged = mergeGeometries(this.shadowGeos, false);
      if (merged) {
        const mat = new THREE.MeshBasicMaterial({
          color: 0x1c2a30,
          transparent: true,
          opacity: 0.15,
          depthWrite: false,
          side: THREE.DoubleSide,
          userData: { sharedResource: true },
        });
        const mesh = new THREE.Mesh(merged, mat);
        mesh.frustumCulled = false;
        mesh.name = 'LandmarkSoftShadows';
        mesh.renderOrder = 1;
        this.group.add(mesh);
      }
    }

    if (this.windowGeos.length) {
      const merged = mergeGeometries(this.windowGeos, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.windowMat);
        mesh.frustumCulled = false;
        mesh.name = 'LandmarkWindowGlow';
        this.group.add(mesh);
      }
    }
    if (this.glowGeos.length) {
      const merged = mergeGeometries(this.glowGeos, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.glowMat);
        mesh.frustumCulled = false;
        mesh.name = 'LandmarkLanternGlow';
        this.group.add(mesh);
      }
    }
  }

  private buildDynamicPieces(): void {
    const wm = LANDMARKS.windmill;
    const wy = this.terrain.getHeight(wm.x, wm.z);
    this.windmillBlades = new THREE.Group();
    this.windmillBlades.name = 'WindmillRotor';
    this.windmillBlades.position.set(wm.x, wy + 0.52 + 8.48, wm.z + 1.54);

    // Rotor built in its own XY plane, facing +Z. Frame, sails and tips merge
    // into three meshes so the spinning mill still costs only three draw calls.
    const makeRotorPart = (
      material: THREE.Material,
      entries: { geo: THREE.BufferGeometry; angle: number }[],
    ): THREE.Mesh | null => {
      const parts: THREE.BufferGeometry[] = [];
      for (const { geo, angle } of entries) {
        const g = geo.index ? geo.toNonIndexed() : geo.clone();
        g.clearGroups();
        g.applyMatrix4(new THREE.Matrix4().makeRotationZ(angle));
        parts.push(g);
      }
      const merged = mergeGeometries(parts, false);
      for (const p of parts) p.dispose();
      if (!merged) return null;
      bakeGeometryBottomAO(merged, 0.35, 0.12);
      const mesh = new THREE.Mesh(merged, material);
      mesh.frustumCulled = false;
      return mesh;
    };

    const frameEntries: { geo: THREE.BufferGeometry; angle: number }[] = [];
    const sailEntries: { geo: THREE.BufferGeometry; angle: number }[] = [];
    const tipEntries: { geo: THREE.BufferGeometry; angle: number }[] = [];
    // hub + nose cone + eight brass bolts remain static on the rotor
    const hub = new THREE.CylinderGeometry(0.36, 0.42, 0.62, 12);
    hub.rotateX(Math.PI / 2);
    hub.translate(0, 0, 0.02);
    frameEntries.push({ geo: hub, angle: 0 });
    const backing = new THREE.CylinderGeometry(0.62, 0.62, 0.12, 14);
    backing.rotateX(Math.PI / 2);
    backing.translate(0, 0, -0.3);
    frameEntries.push({ geo: backing, angle: 0 });

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 8;
      // main spar
      frameEntries.push({ geo: new THREE.BoxGeometry(0.15, 4.85, 0.14).translate(0, 2.85, 0), angle: a });
      // lattice sail frame extends to one side (windward) of the spar
      frameEntries.push({ geo: new THREE.BoxGeometry(0.085, 3.35, 0.11).translate(0.98, 3.3, 0), angle: a });
      frameEntries.push({ geo: new THREE.BoxGeometry(0.9, 0.085, 0.1).translate(0.52, 1.64, 0), angle: a });
      frameEntries.push({ geo: new THREE.BoxGeometry(0.9, 0.085, 0.1).translate(0.52, 4.96, 0), angle: a });
      for (let r = 1; r <= 4; r++) {
        const ly = 1.64 + (r / 5) * 3.32;
        frameEntries.push({ geo: new THREE.BoxGeometry(0.1, 0.06, 0.075).translate(0.52, ly, 0), angle: a });
      }
      // five cream canvas slats
      for (let s = 0; s < 5; s++) {
        const ly = 1.64 + (s + 0.5) * (3.32 / 5);
        sailEntries.push({ geo: new THREE.BoxGeometry(0.72, 0.54, 0.045).translate(0.51, ly, 0.07), angle: a });
      }
      // vermilion tip cap and cheek stripes
      tipEntries.push({ geo: new THREE.BoxGeometry(1.08, 0.2, 0.09).translate(0.46, 5.05, 0.04), angle: a });
      tipEntries.push({ geo: new THREE.BoxGeometry(0.16, 0.42, 0.095).translate(0.98, 4.82, 0.05), angle: a });
      // iron bracket linking spar to hub
      frameEntries.push({ geo: new THREE.BoxGeometry(0.07, 0.7, 0.08).translate(0.2, 0.75, 0.08), angle: a });
    }

    const frameMesh = makeRotorPart(this.mats.woodDark, frameEntries);
    if (frameMesh) this.windmillBlades.add(frameMesh);
    const sailMesh = makeRotorPart(this.mats.cream, sailEntries);
    if (sailMesh) this.windmillBlades.add(sailMesh);
    const tipMesh = makeRotorPart(this.mats.red, tipEntries);
    if (tipMesh) this.windmillBlades.add(tipMesh);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.56, 12), this.mats.brass);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0, 0.6);
    nose.frustumCulled = false;
    this.windmillBlades.add(nose);
    const noseBall = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), this.mats.brass);
    noseBall.position.set(0, 0, 0.9);
    noseBall.frustumCulled = false;
    this.windmillBlades.add(noseBall);

    // Wind shaft bridging the cap to the rotor so the hub never floats.
    this.cyl('woodDark', 0.18, 0.2, 0.9, 8, wm.x, wy + 0.52 + 8.48, wm.z + 1.15, Math.PI / 2, 0, 0);
    this.group.add(this.windmillBlades);

    // dispose raw template geometries
    for (const entry of [...frameEntries, ...sailEntries, ...tipEntries]) entry.geo.dispose();
    hub.dispose();
    backing.dispose();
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

    if (this.windmillBlades) this.windmillBlades.rotation.z += dt * 0.48;

    for (const entry of this.lampLights) {
      entry.light.intensity = entry.baseIntensity * lamp;
    }
    this.windowMat.color.setRGB(
      0.52 + lamp * 0.46,
      0.58 + lamp * 0.32,
      0.56 + lamp * 0.06,
    );
    this.glowMat.color.setRGB(0.3 + lamp * 0.62, 0.26 + lamp * 0.54, 0.15 + lamp * 0.4);

    if (this.floatingRocks) {
      this.floatingRocks.position.y = Math.sin(time * 1.1) * 0.055;
      this.floatingRocks.rotation.y = Math.sin(time * 0.22) * 0.014;
    }

    // A subtle pulse of the lighthouse glow at night.
    const windowPulse = night > 0.5 ? 0.94 + Math.sin(time * 2.2) * 0.06 : 1;
    this.windowMat.color.multiplyScalar(windowPulse);
  }
}
