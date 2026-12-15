import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  TOWN_BELL_INTERACTION,
  TOWN_LAYOUT,
  TOWN_SQUARE,
} from '../config/v13Config';
import type { AtmosphereState } from '../core/Atmosphere';
import { clamp } from '../core/utils';
import {
  ColoredMeshBuilder,
  makeToonGradient,
  makeToonVertexMaterial,
} from '../utils/ColoredMeshBuilder';
import { catenaryPoints, gableRoofPanel } from '../utils/modelCraft';
import { disposeObject3D } from '../utils/disposeObject3D';
import {
  TOWN_ATLAS_SIZE,
  TOWN_SIGN_CELLS,
  makeTownSignAtlasTexture,
  type TownSignCellKey,
} from '../utils/ProceduralSignTexture';
import type { AmphibiousPhysics } from '../vehicle/AmphibiousPhysics';
import type { TerrainSampler } from './TerrainSampler';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * v1.3 「晴风小镇」 World Builder.
 *
 * Everything inside the town shelf is assembled from layered procedural parts
 * and merged into five draw calls:
 *   1) vertex-coloured static town mesh (buildings, plaza, fountain, props)
 *   2) vertex-coloured warm glow mesh (windows, lanterns, belfry)
 *   3) single sign-atlas mesh (shop signs, gate plaque, clock dials)
 *   4/5) clock tower hour + minute hands (only visible inside the town)
 */
export class TownBuilder {
  readonly group = new THREE.Group();
  /** Grounded foot of the clock tower for the F-key bell interaction. */
  readonly clockPosition = new THREE.Vector3();
  readonly fountainPosition = new THREE.Vector3();

  private terrain: TerrainSampler;
  private physics: AmphibiousPhysics;
  private baseY: number;
  private gradient: THREE.Texture;
  private staticBuilder = new ColoredMeshBuilder();
  private glowBuilder = new ColoredMeshBuilder();
  private staticMat: THREE.Material;
  private glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  private signAtlas: THREE.Texture;
  private signMaterial: THREE.MeshBasicMaterial;
  private signGeos: THREE.BufferGeometry[] = [];
  private clockGroup = new THREE.Group();
  private hourHand: THREE.Mesh | null = null;
  private minuteHand: THREE.Mesh | null = null;
  private bellPulse = 0;
  private disposed = false;

  constructor(scene: THREE.Scene, terrain: TerrainSampler, physics: AmphibiousPhysics) {
    this.terrain = terrain;
    this.physics = physics;
    this.baseY = terrain.getHeight(TOWN_SQUARE.centerX, TOWN_SQUARE.centerZ);
    this.gradient = makeToonGradient();
    this.staticMat = makeToonVertexMaterial(this.gradient);
    this.signAtlas = makeTownSignAtlasTexture();
    this.signMaterial = new THREE.MeshBasicMaterial({
      map: this.signAtlas,
      side: THREE.DoubleSide,
    });
    this.group.name = 'WindisleTown';
    this.clockPosition.set(
      TOWN_LAYOUT.clockTower.x,
      this.baseY + 0.9,
      TOWN_LAYOUT.clockTower.z + TOWN_BELL_INTERACTION.frontOffsetZ,
    );
    this.fountainPosition.set(
      TOWN_LAYOUT.fountain.x,
      this.baseY,
      TOWN_LAYOUT.fountain.z,
    );

    this.buildPlaza();
    this.buildFountain();
    this.buildGate();
    this.buildTownHall();
    this.buildBakery();
    this.buildBookshop();
    this.buildTeahouse();
    this.buildFurniture();
    this.flush();

    scene.add(this.group);
  }

  // ------------------------------------------------------------- transforms
  private localMatrix(
    cx: number,
    cz: number,
    rot: number,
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
      .makeTranslation(cx, this.baseY, cz)
      .multiply(new THREE.Matrix4().makeRotationY(rot))
      .multiply(local);
  }

  private localPoint(
    cx: number,
    cz: number,
    rot: number,
    lx: number,
    lz: number,
    ly = 0,
  ): THREE.Vector3 {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    return new THREE.Vector3(cx + lx * c + lz * s, this.baseY + ly, cz - lx * s + lz * c);
  }

  private addPart(
    builder: ColoredMeshBuilder,
    geo: THREE.BufferGeometry,
    color: number,
    cx: number,
    cz: number,
    rot: number,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ): void {
    builder.addMatrix(geo, color, this.localMatrix(cx, cz, rot, lx, ly, lz, rx, ry, rz, sx, sy, sz));
    geo.dispose();
  }

  private staticBox(
    color: number,
    w: number,
    h: number,
    d: number,
    cx: number,
    cz: number,
    rot: number,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.addPart(
      this.staticBuilder,
      new THREE.BoxGeometry(w, h, d),
      color,
      cx,
      cz,
      rot,
      lx,
      ly,
      lz,
      rx,
      ry,
      rz,
    );
  }

  private staticCyl(
    color: number,
    rt: number,
    rb: number,
    h: number,
    seg: number,
    cx: number,
    cz: number,
    rot: number,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.addPart(
      this.staticBuilder,
      new THREE.CylinderGeometry(rt, rb, h, seg),
      color,
      cx,
      cz,
      rot,
      lx,
      ly,
      lz,
      rx,
      ry,
      rz,
    );
  }

  private staticSphere(
    color: number,
    radius: number,
    cx: number,
    cz: number,
    rot: number,
    lx: number,
    ly: number,
    lz: number,
    sx = 1,
    sy = 1,
    sz = 1,
  ): void {
    this.addPart(
      this.staticBuilder,
      new THREE.SphereGeometry(radius, 10, 8),
      color,
      cx,
      cz,
      rot,
      lx,
      ly,
      lz,
      0,
      0,
      0,
      sx,
      sy,
      sz,
    );
  }

  private glowBox(
    color: number,
    w: number,
    h: number,
    d: number,
    cx: number,
    cz: number,
    rot: number,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.addPart(
      this.glowBuilder,
      new THREE.BoxGeometry(w, h, d),
      color,
      cx,
      cz,
      rot,
      lx,
      ly,
      lz,
      rx,
      ry,
      rz,
    );
  }

  private addWorldBox(
    color: number,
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
    const geo = new THREE.BoxGeometry(w, h, d);
    this.staticBuilder.add(geo, color, x, y, z, rx, ry, rz);
    geo.dispose();
  }

  private addBar(
    builder: ColoredMeshBuilder,
    color: number,
    from: THREE.Vector3,
    to: THREE.Vector3,
    radius: number,
    seg = 6,
  ): void {
    const dir = to.clone().sub(from);
    const len = dir.length() || 0.001;
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.divideScalar(len));
    const m = new THREE.Matrix4().compose(
      from.clone().add(to).multiplyScalar(0.5),
      q,
      new THREE.Vector3(1, 1, 1),
    );
    const geo = new THREE.CylinderGeometry(radius, radius, len, seg);
    builder.addMatrix(geo, color, m);
    geo.dispose();
  }

  private addSignQuad(
    key: TownSignCellKey,
    width: number,
    height: number,
    cx: number,
    cz: number,
    rot: number,
    lx: number,
    ly: number,
    lz: number,
    ry = 0,
  ): void {
    const cell = TOWN_SIGN_CELLS[key];
    const geo = new THREE.PlaneGeometry(width, height);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const uMin = cell.x / TOWN_ATLAS_SIZE;
    const uMax = (cell.x + cell.w) / TOWN_ATLAS_SIZE;
    const vMin = 1 - (cell.y + cell.h) / TOWN_ATLAS_SIZE;
    const vMax = 1 - cell.y / TOWN_ATLAS_SIZE;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      uv.setXY(i, uMin + u * (uMax - uMin), vMin + v * (vMax - vMin));
    }
    uv.needsUpdate = true;
    geo.applyMatrix4(this.localMatrix(cx, cz, rot, lx, ly, lz, 0, ry, 0));
    this.signGeos.push(geo);
  }

  private gablePrismGeometry(span: number, rise: number, length: number): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    shape.moveTo(-span / 2, 0);
    shape.lineTo(span / 2, 0);
    shape.lineTo(0, rise);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: length,
      bevelEnabled: false,
      steps: 1,
    });
    geo.translate(0, 0, -length / 2);
    geo.rotateY(Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }

  /** Gabled roof whose ridge runs along the building's local X axis. */
  private addGable(
    cx: number,
    cz: number,
    rot: number,
    span: number,
    rise: number,
    overhang: number,
    length: number,
    lx: number,
    roofBaseY: number,
    lz: number,
    wallColor: number,
    roofColor: number,
    ridgeColor: number,
  ): void {
    const thickness = 0.16;
    this.addPart(
      this.staticBuilder,
      this.gablePrismGeometry(span, rise, length),
      wallColor,
      cx,
      cz,
      rot,
      lx,
      roofBaseY,
      lz,
    );
    for (const side of [1, -1] as const) {
      const panel = gableRoofPanel(span, rise, overhang, thickness, side);
      this.addPart(
        this.staticBuilder,
        new THREE.BoxGeometry(length + overhang * 1.2, thickness, panel.slopeLength),
        roofColor,
        cx,
        cz,
        rot,
        lx,
        roofBaseY + panel.centerY,
        lz + panel.centerZ,
        panel.angle,
      );
      // two subtle tile courses per slope
      for (const t of [0.36, 0.68]) {
        const z = panel.centerZ * t * 2 + side * 0.02;
        const y = roofBaseY + rise + (panel.eaveY - rise) * t + thickness * 0.55;
        this.addPart(
          this.staticBuilder,
          new THREE.BoxGeometry(length + overhang * 1.25, 0.05, 0.1),
          ridgeColor,
          cx,
          cz,
          rot,
          lx,
          y,
          lz + z,
          panel.angle,
        );
      }
      // eave fascia board
      this.staticBox(
        ridgeColor,
        length + overhang * 1.25,
        0.14,
        0.16,
        cx,
        cz,
        rot,
        lx,
        roofBaseY + panel.eaveY - 0.04,
        lz + side * (span / 2 + overhang),
      );
    }
    // ridge cap
    this.addPart(
      this.staticBuilder,
      new THREE.CylinderGeometry(0.11, 0.11, length + overhang * 1.2, 8),
      ridgeColor,
      cx,
      cz,
      rot,
      lx,
      roofBaseY + rise + 0.1,
      lz,
      0,
      0,
      Math.PI / 2,
    );
  }

  private addWindowFront(
    cx: number,
    cz: number,
    rot: number,
    lx: number,
    ly: number,
    lz: number,
    width: number,
    height: number,
    frameColor = 0x7d5537,
    shutterColor?: number,
  ): void {
    this.staticBox(frameColor, width + 0.2, height + 0.2, 0.12, cx, cz, rot, lx, ly, lz);
    this.glowBox(0xffe1a2, width, height, 0.06, cx, cz, rot, lx, ly, lz + 0.08);
    // mullions
    this.staticBox(frameColor, 0.055, height, 0.08, cx, cz, rot, lx, ly, lz + 0.12);
    this.staticBox(frameColor, width, 0.055, 0.08, cx, cz, rot, lx, ly, lz + 0.12);
    if (shutterColor !== undefined) {
      for (const side of [-1, 1]) {
        this.staticBox(
          shutterColor,
          width * 0.42,
          height + 0.12,
          0.08,
          cx,
          cz,
          rot,
          lx + side * (width * 0.5 + width * 0.21 + 0.14),
          ly,
          lz + 0.02,
        );
      }
    }
    this.staticBox(0xcbbfa8, width + 0.38, 0.12, 0.26, cx, cz, rot, lx, ly - height / 2 - 0.12, lz + 0.14);
  }

  private addWindowSide(
    cx: number,
    cz: number,
    rot: number,
    side: 1 | -1,
    lx: number,
    ly: number,
    lz: number,
    width: number,
    height: number,
    frameColor = 0x7d5537,
  ): void {
    this.staticBox(frameColor, 0.12, height + 0.2, width + 0.2, cx, cz, rot, lx + side * 0.04, ly, lz);
    this.glowBox(0xffe1a2, 0.06, height, width, cx, cz, rot, lx + side * 0.11, ly, lz);
    this.staticBox(frameColor, 0.08, height, 0.055, cx, cz, rot, lx + side * 0.15, ly, lz);
    this.staticBox(frameColor, 0.08, 0.055, width, cx, cz, rot, lx + side * 0.15, ly, lz);
  }

  // ---------------------------------------------------------------- plaza --
  private buildPlaza(): void {
    const p = TOWN_LAYOUT.plaza;
    const disc = (inner: number, outer: number, color: number, y: number): void => {
      const geo =
        inner <= 0
          ? new THREE.CircleGeometry(outer, 48)
          : new THREE.RingGeometry(inner, outer, 48);
      geo.rotateX(-Math.PI / 2);
      this.addPart(
        this.staticBuilder,
        geo,
        color,
        p.x,
        p.z,
        0,
        0,
        y,
        0,
        0,
        0,
        0,
        p.radiusX,
        1,
        p.radiusZ,
      );
    };
    disc(0, 1, 0xd8c9ae, p.y);
    disc(0.34, 0.42, 0xc6b28f, p.y + 0.007);
    disc(0.7, 0.74, 0xc9b28b, p.y + 0.009);
    disc(0.93, 1.0, 0xb9ad9b, p.y + 0.014);
    // hand-painted radial paving joints
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const dx = Math.cos(a) * p.radiusX;
      const dz = Math.sin(a) * p.radiusZ;
      const ry = Math.atan2(dx, dz);
      const segLen = Math.hypot(dx, dz) * 0.5;
      this.addPart(
        this.staticBuilder,
        new THREE.BoxGeometry(0.045, 0.018, 1),
        0xbaa98e,
        p.x,
        p.z,
        0,
        dx * 0.67,
        p.y + 0.018,
        dz * 0.67,
        0,
        ry,
        0,
        1,
        1,
        segLen,
      );
    }
    // stone walkway from the gate to the plaza
    for (let i = 0; i < 5; i++) {
      const z = TOWN_LAYOUT.gate.z + 0.72 + i * 0.58;
      const x = TOWN_LAYOUT.gate.x + Math.sin(i * 0.9) * 0.1;
      this.addWorldBox(i % 2 === 0 ? 0xd2c4a9 : 0xc9baa0, 2.9, 0.07, 0.56, x, this.baseY + 0.045, z);
      this.addWorldBox(0xb7aa95, 0.12, 0.025, 0.46, x - 1.54, this.baseY + 0.085, z);
      this.addWorldBox(0xb7aa95, 0.12, 0.025, 0.46, x + 1.54, this.baseY + 0.085, z);
    }
  }

  // -------------------------------------------------------------- fountain --
  private buildFountain(): void {
    const f = TOWN_LAYOUT.fountain;
    const cx = f.x;
    const cz = f.z;
    const rot = 0;
    this.staticCyl(0xbfb6a5, 2.42, 2.55, 0.16, 12, cx, cz, rot, 0, 0.08, 0);
    this.staticCyl(0xcac1b0, 2.08, 2.2, 0.16, 12, cx, cz, rot, 0, 0.2, 0);
    this.staticCyl(0xb9ad99, 1.8, 1.94, 0.62, 12, cx, cz, rot, 0, 0.55, 0);
    this.addPart(
      this.staticBuilder,
      new THREE.TorusGeometry(1.76, 0.13, 8, 28),
      0xd8cfbd,
      cx,
      cz,
      rot,
      0,
      0.9,
      0,
      Math.PI / 2,
    );
    this.staticCyl(0x6fd4e4, 1.58, 1.58, 0.06, 24, cx, cz, rot, 0, 0.88, 0);
    this.staticCyl(0x54bfd1, 1.24, 1.24, 0.02, 24, cx, cz, rot, 0, 0.915, 0);
    // central pedestal and upper bowl
    this.staticCyl(0xc7bda9, 0.4, 0.64, 0.7, 12, cx, cz, rot, 0, 1.22, 0);
    const bowlProfile = [
      new THREE.Vector2(0.2, 0),
      new THREE.Vector2(0.66, 0.07),
      new THREE.Vector2(0.9, 0.28),
      new THREE.Vector2(0.86, 0.35),
      new THREE.Vector2(0.74, 0.25),
      new THREE.Vector2(0.34, 0.11),
    ];
    const bowl = new THREE.LatheGeometry(bowlProfile, 18);
    this.addPart(this.staticBuilder, bowl, 0xd5ccb9, cx, cz, rot, 0, 1.52, 0);
    this.staticCyl(0x7ee0ef, 0.68, 0.68, 0.03, 18, cx, cz, rot, 0, 1.82, 0);
    this.staticCyl(0xc4b8a2, 0.15, 0.22, 0.62, 10, cx, cz, rot, 0, 2.1, 0);
    this.staticSphere(0xd9a74a, 0.15, cx, cz, rot, 0, 2.46, 0);
    this.staticCyl(0xd9a74a, 0.045, 0.07, 0.34, 8, cx, cz, rot, 0, 2.72, 0);
    // four thin water arcs falling into the basin
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const dirX = Math.cos(a);
      const dirZ = Math.sin(a);
      const from = this.localPoint(cx, cz, rot, dirX * 0.72, dirZ * 0.72, 1.84);
      const mid = this.localPoint(cx, cz, rot, dirX * 1.08, dirZ * 1.08, 1.5);
      const to = this.localPoint(cx, cz, rot, dirX * 1.34, dirZ * 1.34, 0.94);
      this.addBar(this.staticBuilder, 0xb6eff8, from, mid, 0.032, 5);
      this.addBar(this.staticBuilder, 0x98e2ef, mid, to, 0.024, 5);
      // brass spout heads on the basin rim
      this.staticSphere(0xd9a74a, 0.13, cx, cz, rot, dirX * 1.74, 0.78, dirZ * 1.74, 1.1, 0.85, 1.1);
    }
    // little floating petals on the basin water
    for (const [px, pz, col] of [
      [0.92, 0.5, 0xffc6d4],
      [-1.12, -0.25, 0xfff1c2],
      [0.25, -1.02, 0xffd3df],
      [-0.48, 0.9, 0xfff6de],
      [1.28, -0.45, 0xffd1dc],
    ] as [number, number, number][]) {
      this.staticSphere(col, 0.105, cx, cz, rot, px, 0.93, pz, 1.2, 0.22, 0.9);
    }
    this.physics.addObstacle(cx, cz, 2.15);
  }

  // ------------------------------------------------------------------ gate --
  private buildGate(): void {
    const g = TOWN_LAYOUT.gate;
    const cx = g.x;
    const cz = g.z;
    const rot = 0;
    for (const side of [-1, 1] as const) {
      const lx = side * g.halfSpan;
      // stepped stone plinth + timber post
      this.staticBox(0xb9af9d, 1.0, 0.45, 1.0, cx, cz, rot, lx, 0.14, 0);
      this.staticBox(0xc9bfab, 0.82, 0.55, 0.82, cx, cz, rot, lx, 0.62, 0);
      this.staticCyl(0x9c6d47, 0.21, 0.27, 3.35, 10, cx, cz, rot, lx, 0.88 + 1.675, 0);
      this.staticCyl(0xd9a74a, 0.26, 0.26, 0.14, 10, cx, cz, rot, lx, 1.15, 0);
      this.staticCyl(0xd9a74a, 0.25, 0.25, 0.12, 10, cx, cz, rot, lx, 3.0, 0);
      this.staticSphere(0xd9a74a, 0.19, cx, cz, rot, lx, 4.28, 0);
      // diagonal braces
      this.addBar(
        this.staticBuilder,
        0x7b5234,
        this.localPoint(cx, cz, rot, lx, 0, 3.55),
        this.localPoint(cx, cz, rot, lx - side * 0.65, 0, 4.12),
        0.075,
        6,
      );
      // hanging lanterns under the beam
      const lxLamp = side * (g.halfSpan - 0.62);
      this.staticBox(0x7a5335, 0.44, 0.09, 0.44, cx, cz, rot, lxLamp, 3.64, 0);
      this.glowBox(0xffe2a4, 0.32, 0.4, 0.32, cx, cz, rot, lxLamp, 3.38, 0);
      for (const [qx, qz] of [
        [-0.18, -0.18],
        [0.18, -0.18],
        [-0.18, 0.18],
        [0.18, 0.18],
      ] as [number, number][]) {
        this.staticBox(0x6b4a30, 0.05, 0.46, 0.05, cx, cz, rot, lxLamp + qx, 3.38, qz);
      }
      this.staticBox(0x7a5335, 0.44, 0.08, 0.44, cx, cz, rot, lxLamp, 3.16, 0);
      this.addPart(
        this.staticBuilder,
        new THREE.ConeGeometry(0.32, 0.22, 4),
        0x8f4f3d,
        cx,
        cz,
        rot,
        lxLamp,
        3.78,
        0,
        0,
        Math.PI / 4,
        0,
      );
      this.addBar(
        this.staticBuilder,
        0x4b4b4b,
        this.localPoint(cx, cz, rot, lxLamp, 0, 4.08),
        this.localPoint(cx, cz, rot, lxLamp, 0, 3.7),
        0.02,
        4,
      );
      this.physics.addObstacle(cx + lx, cz, 0.45);
    }
    // top crossbeam
    this.staticBox(0x7b5234, g.halfSpan * 2 + 0.84, 0.28, 0.34, cx, cz, rot, 0, 4.08, 0);
    this.staticBox(0x8f613e, g.halfSpan * 2 + 0.4, 0.16, 0.26, cx, cz, rot, 0, 3.8, 0);
    // miniature canopy roof
    for (const side of [1, -1] as const) {
      this.staticBox(0xb64a3e, g.halfSpan * 2 + 1.2, 0.12, 0.62, cx, cz, rot, 0, 4.42 + (side > 0 ? 0.02 : 0.02), side * 0.26, side * 0.52, 0, 0);
    }
    this.staticBox(0x8f392f, g.halfSpan * 2 + 1.3, 0.14, 0.16, cx, cz, rot, 0, 4.6, 0);
    // double-sided town plaque
    this.addSignQuad('gate', 2.65, 0.92, cx, cz, rot, 0, 3.28, 0.2, 0);
    this.addSignQuad('gate', 2.65, 0.92, cx, cz, rot, 0, 3.28, -0.2, Math.PI);
    for (const side of [-1, 1] as const) {
      this.addBar(
        this.staticBuilder,
        0x8b6a32,
        this.localPoint(cx, cz, rot, side * 1.0, 0, 3.78),
        this.localPoint(cx, cz, rot, side * 1.0, 0, 3.72),
        0.022,
        4,
      );
    }
    // sagging bunting rope + little flags
    const flagColors = [0xe05a47, 0xffd15c, 0x5fb3a4, 0xf7e9d2, 0xd97a9a, 0x6c9fd1];
    const ropePts = catenaryPoints(
      { x: -g.halfSpan, y: 3.5, z: 0.24 },
      { x: g.halfSpan, y: 3.5, z: 0.24 },
      0.62,
      12,
    );
    for (let i = 0; i < ropePts.length - 1; i++) {
      const a = ropePts[i];
      const b = ropePts[i + 1];
      this.addBar(
        this.staticBuilder,
        0x7b5b3e,
        this.localPoint(cx, cz, rot, a.x, a.z, a.y),
        this.localPoint(cx, cz, rot, b.x, b.z, b.y),
        0.018,
        4,
      );
      if (i < ropePts.length - 2 && i % 1 === 0) {
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const wp = this.localPoint(cx, cz, rot, mx, 0.24, my - 0.16);
        this.addWorldBox(flagColors[i % flagColors.length], 0.26, 0.28, 0.035, wp.x, wp.y, wp.z, 0, 0, 0.12);
      }
    }
  }

  // --------------------------------------------------- town hall + clock ---
  private buildTownHall(): void {
    const th = TOWN_LAYOUT.townHall;
    const cx = th.x;
    const cz = th.z;
    const rot = th.rotation;
    const w = th.width;
    const d = th.depth;
    const wallTop = 3.45;
    this.staticBox(0xbcb3a1, w + 0.45, 0.85, d + 0.45, cx, cz, rot, 0, 0.12, 0);
    this.staticBox(0xf3e7d1, w, wallTop - 0.45, d, cx, cz, rot, 0, 0.45 + (wallTop - 0.45) / 2, 0);
    // stone steps
    this.staticBox(0xc7bdab, 2.2, 0.3, 0.55, cx, cz, rot, 0, 0.15, d / 2 + 0.5);
    this.staticBox(0xd0c6b4, 1.9, 0.34, 0.5, cx, cz, rot, 0, 0.32, d / 2 + 0.28);
    // timber frame: corner posts + bands + braces
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        this.staticBox(0x7d5537, 0.25, wallTop - 0.45, 0.25, cx, cz, rot, sx * (w / 2 - 0.02), 0.45 + (wallTop - 0.45) / 2, sz * (d / 2 - 0.02));
      }
    }
    for (const sy of [1.05, 2.6]) {
      this.staticBox(0x7d5537, w + 0.08, 0.16, d + 0.08, cx, cz, rot, 0, sy, 0);
    }
    for (const sz of [-1, 1] as const) {
      this.staticBox(0x7d5537, w + 0.06, 0.18, 0.16, cx, cz, rot, 0, wallTop - 0.1, sz * (d / 2 + 0.02));
    }
    this.addGable(cx, cz, rot, d, 1.55, 0.52, w + 1.0, 0, wallTop, 0, 0xf3e7d1, 0xb8503f, 0x8f392f);
    // attic vents on side gables
    for (const side of [-1, 1] as const) {
      this.staticCyl(0x7d5537, 0.36, 0.36, 0.12, 12, cx, cz, rot, side * (w / 2 + 0.015), wallTop + 0.62, 0, 0, 0, Math.PI / 2);
      this.glowBox(0xffe1a2, 0.08, 0.42, 0.42, cx, cz, rot, side * (w / 2 + 0.09), wallTop + 0.62, 0);
    }
    // double front door with stone lintel + brass handles
    this.staticBox(0x7a5236, 1.42, 2.16, 0.16, cx, cz, rot, 0, 0.45 + 1.08, d / 2 + 0.03);
    for (const side of [-1, 1] as const) {
      this.staticBox(0x8f613e, 0.6, 1.96, 0.1, cx, cz, rot, side * 0.32, 0.5 + 0.98, d / 2 + 0.1);
      this.staticBox(0x7d5537, 0.42, 0.68, 0.06, cx, cz, rot, side * 0.32, 1.88, d / 2 + 0.16);
      this.staticBox(0x7d5537, 0.42, 0.52, 0.06, cx, cz, rot, side * 0.32, 1.02, d / 2 + 0.16);
      this.staticSphere(0xd9a74a, 0.07, cx, cz, rot, side * 0.09, 1.55, d / 2 + 0.18);
    }
    this.staticBox(0xc9bfad, 1.8, 0.22, 0.34, cx, cz, rot, 0, 2.68, d / 2 + 0.12);
    // windows with shutters & flower boxes
    for (const side of [-1, 1] as const) {
      this.addWindowFront(cx, cz, rot, side * 1.58, 2.08, d / 2 + 0.03, 0.72, 1.02, 0x7d5537, 0x4f7f86);
      this.staticBox(0x6f5238, 0.9, 0.2, 0.28, cx, cz, rot, side * 1.58, 1.4, d / 2 + 0.22);
      for (let i = 0; i < 4; i++) {
        this.staticSphere(i % 2 ? 0xffd15c : 0xe87a8f, 0.105, cx, cz, rot, side * 1.58 - 0.3 + i * 0.2, 1.56, d / 2 + 0.24);
        this.staticSphere(0x5a9452, 0.095, cx, cz, rot, side * 1.58 - 0.3 + i * 0.2, 1.47, d / 2 + 0.21, 1.1, 0.5, 0.8);
      }
    }
    this.addSignQuad('townHall', 2.45, 0.6, cx, cz, rot, 0, 3.06, d / 2 + 0.13, 0);
    // small wall lanterns beside the door
    for (const side of [-1, 1] as const) {
      this.staticBox(0x4a4139, 0.06, 0.06, 0.34, cx, cz, rot, side * 1.02, 2.5, d / 2 + 0.16);
      this.glowBox(0xffdf9e, 0.2, 0.28, 0.2, cx, cz, rot, side * 1.02, 2.34, d / 2 + 0.32);
      this.staticBox(0x4a4139, 0.26, 0.05, 0.26, cx, cz, rot, side * 1.02, 2.5, d / 2 + 0.32);
      this.staticBox(0x4a4139, 0.26, 0.05, 0.26, cx, cz, rot, side * 1.02, 2.18, d / 2 + 0.32);
    }
    this.physics.addObstacle(cx, cz, 3.1);

    // ---- clock tower (adjacent east wing) ---------------------------------
    const ct = TOWN_LAYOUT.clockTower;
    const tx = ct.x;
    const tz = ct.z;
    const trot = 0;
    this.staticBox(0xb8ae9c, 2.2, 0.95, 2.5, tx, tz, trot, 0, 0.1, 0);
    this.staticBox(0xefe2ca, 1.78, 6.05, 2.08, tx, tz, trot, 0, 0.55 + 3.02, 0);
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        this.staticBox(0x7d5537, 0.2, 6.05, 0.2, tx, tz, trot, sx * 0.82, 3.58, sz * 0.96);
      }
    }
    for (const by of [1.3, 3.1, 4.9, 6.55]) {
      this.staticBox(0x7d5537, 1.92, 0.16, 2.2, tx, tz, trot, 0, by, 0);
    }
    // tower base door & slim glowing arrow slits
    this.staticBox(0x7a5236, 0.76, 1.15, 0.12, tx, tz, trot, 0, 1.1, 1.07);
    this.staticBox(0xc9bfad, 0.96, 0.16, 0.26, tx, tz, trot, 0, 1.74, 1.13);
    for (const wy of [3.45, 5.25]) {
      this.addWindowFront(tx, tz, trot, 0, wy, 1.05, 0.26, 0.62, 0x5d4a3b);
    }
    for (const side of [-1, 1] as const) {
      this.glowBox(0xffe1a2, 0.06, 0.56, 0.24, tx, tz, trot, side * 0.93, 4.35, 0);
    }
    // clock stage
    this.staticBox(0xe8d9be, 2.18, 1.58, 2.44, tx, tz, trot, 0, 7.38, 0);
    this.staticBox(0x7d5537, 2.42, 0.2, 2.68, tx, tz, trot, 0, 6.6, 0);
    this.staticBox(0x7d5537, 2.42, 0.2, 2.68, tx, tz, trot, 0, 8.18, 0);
    // clock dials (front, back, east)
    this.addSignQuad('clock', 1.34, 1.34, tx, tz, trot, 0, 7.4, 1.27, 0);
    this.addSignQuad('clock', 1.34, 1.34, tx, tz, trot, 0, 7.4, -1.27, Math.PI);
    this.addSignQuad('clock', 1.34, 1.34, tx, tz, trot, 1.14, 7.4, 0, Math.PI / 2);
    // belfry
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        this.staticBox(0x7d5537, 0.2, 1.15, 0.2, tx, tz, trot, sx * 0.78, 8.85, sz * 0.92);
      }
    }
    this.staticBox(0x8f613e, 1.96, 0.18, 2.24, tx, tz, trot, 0, 9.38, 0);
    this.staticBox(0x8f613e, 1.5, 0.14, 1.8, tx, tz, trot, 0, 8.3, 0);
    for (const side of [-1, 1] as const) {
      this.staticBox(0x8f613e, 1.5, 0.07, 0.07, tx, tz, trot, 0, 8.56, side * 0.92);
      this.staticBox(0x8f613e, 1.5, 0.07, 0.07, tx, tz, trot, 0, 9.06, side * 0.92);
      this.staticBox(0x8f613e, 0.07, 0.07, 1.8, tx, tz, trot, side * 0.78, 8.82, 0);
    }
    // bronze bell + clapper
    const bellProfile = [
      new THREE.Vector2(0.06, 0.74),
      new THREE.Vector2(0.22, 0.64),
      new THREE.Vector2(0.34, 0.32),
      new THREE.Vector2(0.42, 0.08),
      new THREE.Vector2(0.48, 0.0),
      new THREE.Vector2(0.44, 0.02),
    ];
    const bell = new THREE.LatheGeometry(bellProfile, 16);
    this.addPart(this.staticBuilder, bell, 0xd9a74a, tx, tz, trot, 0, 8.28, 0);
    this.staticSphere(0x5d4a3b, 0.1, tx, tz, trot, 0, 8.36, 0.02);
    this.glowBox(0xffe1a2, 0.36, 0.36, 0.36, tx, tz, trot, 0, 8.82, 0);
    // oxidized-copper spire + weathervane
    this.addPart(
      this.staticBuilder,
      new THREE.ConeGeometry(1.82, 1.9, 4),
      0x3f7d7a,
      tx,
      tz,
      trot,
      0,
      9.47 + 0.95,
      0,
      0,
      Math.PI / 4,
      0,
    );
    this.staticCyl(0xd9a74a, 0.06, 0.06, 0.8, 8, tx, tz, trot, 0, 11.15, 0);
    this.staticSphere(0xd9a74a, 0.14, tx, tz, trot, 0, 11.02, 0);
    this.staticBox(0xd9a74a, 0.75, 0.06, 0.05, tx, tz, trot, 0.12, 11.42, 0);
    this.addPart(
      this.staticBuilder,
      new THREE.ConeGeometry(0.16, 0.34, 4),
      0xd9a74a,
      tx,
      tz,
      trot,
      0.56,
      11.42,
      0,
      0,
      0,
      -Math.PI / 2,
    );
    this.staticBox(0xffd15c, 0.32, 0.2, 0.035, tx, tz, trot, -0.26, 11.52, 0);

    // animated clock hands (front dial)
    const face = this.localPoint(tx, tz, trot, 0, 1.34, 7.4);
    this.clockGroup.position.copy(face);
    this.clockGroup.rotation.y = trot;
    const handMat = new THREE.MeshBasicMaterial({ color: 0x3d2c22 });
    const hourGeo = new THREE.BoxGeometry(0.075, 0.42, 0.035);
    hourGeo.translate(0, 0.17, 0);
    const minuteGeo = new THREE.BoxGeometry(0.055, 0.58, 0.035);
    minuteGeo.translate(0, 0.24, 0);
    this.hourHand = new THREE.Mesh(hourGeo, handMat);
    this.minuteHand = new THREE.Mesh(minuteGeo, handMat);
    this.hourHand.position.z = 0.035;
    this.minuteHand.position.z = 0.06;
    this.clockGroup.add(this.hourHand, this.minuteHand);
    this.group.add(this.clockGroup);
    this.physics.addObstacle(tx, tz, 1.55);
  }

  // --------------------------------------------------------------- bakery --
  private buildBakery(): void {
    const b = TOWN_LAYOUT.bakery;
    const cx = b.x;
    const cz = b.z;
    const rot = b.rotation;
    const w = b.width;
    const d = b.depth;
    const wallTop = 3.45;
    this.staticBox(0xbdb3a1, w + 0.4, 0.8, d + 0.4, cx, cz, rot, 0, 0.1, 0);
    this.staticBox(0xf6e8cf, w, wallTop - 0.45, d, cx, cz, rot, 0, 0.45 + (wallTop - 0.45) / 2, 0);
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        this.staticBox(0x8f613e, 0.22, wallTop - 0.45, 0.22, cx, cz, rot, sx * (w / 2 - 0.02), 0.45 + (wallTop - 0.45) / 2, sz * (d / 2 - 0.02));
      }
    }
    for (const sy of [1.15, 2.75]) {
      this.staticBox(0x8f613e, w + 0.06, 0.15, d + 0.06, cx, cz, rot, 0, sy, 0);
    }
    this.addGable(cx, cz, rot, d, 1.35, 0.5, w + 1.15, 0, wallTop, 0, 0xf6e8cf, 0xc85a44, 0x923b30);
    // chimney
    this.staticBox(0xb9aa93, 0.68, 2.0, 0.68, cx, cz, rot, -1.5, 4.75, -0.35);
    this.staticBox(0x9f9280, 0.86, 0.18, 0.86, cx, cz, rot, -1.5, 5.72, -0.35);
    this.staticCyl(0xb55a45, 0.14, 0.16, 0.42, 8, cx, cz, rot, -1.68, 5.98, -0.35);
    this.staticCyl(0xb55a45, 0.14, 0.16, 0.42, 8, cx, cz, rot, -1.32, 5.98, -0.35);
    // shop window (left) + door (right)
    this.staticBox(0x8f613e, 2.05, 1.25, 0.14, cx, cz, rot, -1.15, 1.95, d / 2 + 0.03);
    this.glowBox(0xffd98f, 1.82, 1.0, 0.06, cx, cz, rot, -1.15, 1.95, d / 2 + 0.11);
    this.staticBox(0x8f613e, 0.06, 1.0, 0.08, cx, cz, rot, -1.15, 1.95, d / 2 + 0.15);
    this.staticBox(0x8f613e, 1.82, 0.06, 0.08, cx, cz, rot, -1.15, 1.95, d / 2 + 0.15);
    this.staticBox(0xcbbfa8, 2.3, 0.14, 0.3, cx, cz, rot, -1.15, 1.28, d / 2 + 0.17);
    // baguettes and loaves displayed on the sill
    for (const [bx, tilt, col] of [
      [-1.72, 0.5, 0xdfa255],
      [-1.42, -0.3, 0xe7ad62],
      [-1.1, 0.25, 0xdca052],
    ] as [number, number, number][]) {
      this.addPart(
        this.staticBuilder,
        new THREE.CapsuleGeometry(0.085, 0.34, 4, 7),
        col,
        cx,
        cz,
        rot,
        bx,
        1.48,
        d / 2 + 0.26,
        0.15,
        0,
        tilt,
      );
    }
    this.staticSphere(0xd89a4a, 0.16, cx, cz, rot, -0.56, 1.46, d / 2 + 0.24, 1.15, 0.72, 0.9);
    this.staticBox(0xe8c58e, 0.16, 0.025, 0.05, cx, cz, rot, -0.56, 1.56, d / 2 + 0.27, 0.2, 0, 0.25);
    // door
    this.staticBox(0x8b5a3a, 0.98, 2.06, 0.14, cx, cz, rot, 1.5, 1.5, d / 2 + 0.03);
    this.staticBox(0x7d5537, 0.86, 0.86, 0.08, cx, cz, rot, 1.5, 2.0, d / 2 + 0.1);
    this.glowBox(0xffe1a2, 0.64, 0.64, 0.05, cx, cz, rot, 1.5, 2.0, d / 2 + 0.16);
    this.staticBox(0x7d5537, 0.05, 0.64, 0.07, cx, cz, rot, 1.5, 2.0, d / 2 + 0.19);
    this.staticBox(0x7d5537, 0.64, 0.05, 0.07, cx, cz, rot, 1.5, 2.0, d / 2 + 0.19);
    this.staticSphere(0xd9a74a, 0.065, cx, cz, rot, 1.13, 1.42, d / 2 + 0.17);
    this.staticBox(0xcbbfa8, 1.3, 0.25, 0.52, cx, cz, rot, 1.5, 0.2, d / 2 + 0.34);
    // striped awning
    const stripeCount = 6;
    const stripeW = 2.26 / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      this.staticBox(
        i % 2 === 0 ? 0xfff2dc : 0xd95c48,
        stripeW + 0.01,
        0.07,
        1.0,
        cx,
        cz,
        rot,
        -1.15 + (i - (stripeCount - 1) / 2) * stripeW,
        2.62,
        d / 2 + 0.44,
        0.4,
      );
    }
    this.addBar(
      this.staticBuilder,
      0x8f613e,
      this.localPoint(cx, cz, rot, -2.28, d / 2 + 0.02, 2.84),
      this.localPoint(cx, cz, rot, -2.28, d / 2 + 0.86, 2.44),
      0.03,
      5,
    );
    this.addBar(
      this.staticBuilder,
      0x8f613e,
      this.localPoint(cx, cz, rot, -0.02, d / 2 + 0.02, 2.84),
      this.localPoint(cx, cz, rot, -0.02, d / 2 + 0.86, 2.44),
      0.03,
      5,
    );
    this.addSignQuad('bakery', 2.45, 0.62, cx, cz, rot, 0, 3.14, d / 2 + 0.1, 0);
    this.addWindowSide(cx, cz, rot, 1, w / 2, 2.0, 0.2, 0.7, 0.92, 0x8f613e);
    this.addWindowSide(cx, cz, rot, -1, -w / 2, 2.0, -0.4, 0.7, 0.92, 0x8f613e);
    // hanging lantern by the door
    this.staticBox(0x4a4139, 0.06, 0.06, 0.3, cx, cz, rot, 2.12, 2.55, d / 2 + 0.26);
    this.glowBox(0xffdf9e, 0.2, 0.28, 0.2, cx, cz, rot, 2.12, 2.37, d / 2 + 0.38);
    this.staticBox(0x4a4139, 0.26, 0.05, 0.26, cx, cz, rot, 2.12, 2.52, d / 2 + 0.38);
    // crate of fresh loaves beside the door
    this.staticBox(0xb68a5b, 0.56, 0.34, 0.42, cx, cz, rot, 0.62, 0.17, d / 2 + 0.32);
    for (const [lx, col] of [
      [0.48, 0xdca052],
      [0.7, 0xe8b568],
    ] as [number, number][]) {
      this.staticSphere(col, 0.15, cx, cz, rot, lx, 0.42, d / 2 + 0.32, 1.25, 0.72, 0.95);
    }
    this.physics.addObstacle(cx, cz, 2.85);
  }

  // ------------------------------------------------------------- bookshop --
  private buildBookshop(): void {
    const b = TOWN_LAYOUT.bookshop;
    const cx = b.x;
    const cz = b.z;
    const rot = b.rotation;
    const w = b.width;
    const d = b.depth;
    const wallTop = 3.55;
    this.staticBox(0xbab29f, w + 0.4, 0.8, d + 0.4, cx, cz, rot, 0, 0.1, 0);
    this.staticBox(0xe8ead6, w, wallTop - 0.45, d, cx, cz, rot, 0, 0.45 + (wallTop - 0.45) / 2, 0);
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        this.staticBox(0x3d6257, 0.22, wallTop - 0.45, 0.22, cx, cz, rot, sx * (w / 2 - 0.02), 0.45 + (wallTop - 0.45) / 2, sz * (d / 2 - 0.02));
      }
    }
    this.staticBox(0x3d6257, w + 0.06, 0.15, d + 0.06, cx, cz, rot, 0, 2.85, 0);
    this.addGable(cx, cz, rot, d, 1.3, 0.48, w + 1.05, 0, wallTop, 0, 0xe8ead6, 0x3f7c8a, 0x2a5661);
    // projecting bay window in the middle
    this.staticBox(0x3d6257, 2.35, 1.55, 0.56, cx, cz, rot, 0, 2.0, d / 2 + 0.27);
    this.glowBox(0xffd996, 1.86, 1.05, 0.07, cx, cz, rot, 0, 2.05, d / 2 + 0.58);
    this.staticBox(0x3d6257, 0.07, 1.05, 0.18, cx, cz, rot, 0, 2.05, d / 2 + 0.64);
    this.staticBox(0x3d6257, 1.86, 0.07, 0.18, cx, cz, rot, 0, 2.05, d / 2 + 0.64);
    this.glowBox(0xffd996, 0.07, 1.05, 0.34, cx, cz, rot, 1.16, 2.05, d / 2 + 0.32);
    this.glowBox(0xffd996, 0.07, 1.05, 0.34, cx, cz, rot, -1.16, 2.05, d / 2 + 0.32);
    this.staticBox(0xbfb5a1, 2.6, 0.14, 0.72, cx, cz, rot, 0, 1.18, d / 2 + 0.28);
    // little sloped bay roof
    this.staticBox(0x2f5f6c, 2.55, 0.12, 0.84, cx, cz, rot, 0, 2.83, d / 2 + 0.34, 0.22);
    // flower boxes on the bay sill
    for (const side of [-1, 1] as const) {
      this.staticBox(0x7a5638, 0.9, 0.22, 0.26, cx, cz, rot, side * 0.68, 1.42, d / 2 + 0.62);
      for (let i = 0; i < 4; i++) {
        this.staticSphere(i % 2 ? 0xffc2cf : 0xfff2c2, 0.11, cx, cz, rot, side * 0.68 - 0.3 + i * 0.2, 1.61, d / 2 + 0.64);
        this.staticSphere(0x5d9456, 0.105, cx, cz, rot, side * 0.68 - 0.3 + i * 0.2, 1.51, d / 2 + 0.6, 1.1, 0.5, 0.85);
      }
    }
    // narrow wooden door on the left wing
    this.staticBox(0x7a5236, 0.82, 1.98, 0.14, cx, cz, rot, -1.7, 1.46, d / 2 + 0.03);
    this.staticBox(0x3d6257, 0.62, 0.62, 0.07, cx, cz, rot, -1.7, 1.95, d / 2 + 0.11);
    this.glowBox(0xffe1a2, 0.44, 0.44, 0.05, cx, cz, rot, -1.7, 1.95, d / 2 + 0.16);
    this.staticSphere(0xd9a74a, 0.06, cx, cz, rot, -1.42, 1.4, d / 2 + 0.17);
    this.staticBox(0xc7bda9, 1.05, 0.22, 0.46, cx, cz, rot, -1.7, 0.2, d / 2 + 0.3);
    this.addSignQuad('bookshop', 2.3, 0.58, cx, cz, rot, 0, 3.18, d / 2 + 0.1, 0);
    // book crates outside
    for (const [lx, col] of [
      [1.55, 0xd9534f],
      [1.8, 0x4f7fae],
      [1.62, 0xd9a74a],
    ] as [number, number][]) {
      this.staticBox(0xc09a66, 0.85, 0.36, 0.5, cx, cz, rot, 1.58, 0.18, d / 2 + 0.4);
      this.staticBox(col, 0.62, 0.1, 0.34, cx, cz, rot, lx, 0.42 + (lx - 1.55) * 0.4, d / 2 + 0.4, 0, lx * 0.4, 0.05);
    }
    this.addWindowSide(cx, cz, rot, 1, w / 2, 1.98, -0.3, 0.8, 0.98, 0x3d6257);
    this.addWindowSide(cx, cz, rot, -1, -w / 2, 1.98, 0.3, 0.8, 0.98, 0x3d6257);
    this.physics.addObstacle(cx, cz, 2.8);
  }

  // ------------------------------------------------------------ teahouse ---
  private buildTeahouse(): void {
    const b = TOWN_LAYOUT.teahouse;
    const cx = b.x;
    const cz = b.z;
    const rot = b.rotation;
    const w = b.width;
    const d = b.depth;
    const groundTop = 3.15;
    const upperZ = -0.35;
    const upperTop = 5.25;
    const upperCenterZ = upperZ - 0.2;
    const upperDepth = d - 1.0;
    const upperFront = upperCenterZ + upperDepth / 2;
    const deckFront = upperFront + 1.45;
    this.staticBox(0xbfb5a2, w + 0.45, 0.85, d + 0.45, cx, cz, rot, 0, 0.12, 0);
    this.staticBox(0xf4ead6, w, groundTop - 0.45, d, cx, cz, rot, 0, 0.45 + (groundTop - 0.45) / 2, 0);
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        this.staticBox(0x7f5a3b, 0.23, groundTop - 0.45, 0.23, cx, cz, rot, sx * (w / 2 - 0.02), 0.45 + (groundTop - 0.45) / 2, sz * (d / 2 - 0.02));
      }
    }
    this.staticBox(0x7f5a3b, w + 0.07, 0.16, d + 0.07, cx, cz, rot, 0, 2.35, 0);
    // ground floor big teal windows + door
    this.addWindowFront(cx, cz, rot, -1.62, 1.72, d / 2 + 0.03, 0.95, 1.0, 0x7f5a3b);
    this.addWindowFront(cx, cz, rot, 1.62, 1.72, d / 2 + 0.03, 0.95, 1.0, 0x7f5a3b);
    this.staticBox(0x7a5236, 0.94, 2.0, 0.14, cx, cz, rot, 0, 1.46, d / 2 + 0.03);
    this.glowBox(0xffe1a2, 0.5, 0.62, 0.05, cx, cz, rot, 0, 1.95, d / 2 + 0.12);
    this.staticBox(0x7f5a3b, 0.06, 0.62, 0.07, cx, cz, rot, 0, 1.95, d / 2 + 0.15);
    this.staticSphere(0xd9a74a, 0.06, cx, cz, rot, 0.32, 1.38, d / 2 + 0.17);
    this.staticBox(0xcbbfa8, 1.25, 0.22, 0.48, cx, cz, rot, 0, 0.2, d / 2 + 0.3);
    // teal & cream striped awning over both windows
    const stripes = 10;
    const sw = 4.3 / stripes;
    for (let i = 0; i < stripes; i++) {
      this.staticBox(
        i % 2 === 0 ? 0xe8f6f2 : 0x3f7c8a,
        sw + 0.01,
        0.065,
        0.95,
        cx,
        cz,
        rot,
        (i - (stripes - 1) / 2) * sw,
        2.36,
        d / 2 + 0.42,
        0.36,
      );
    }
    this.addSignQuad('teahouse', 2.45, 0.58, cx, cz, rot, 0, 2.86, d / 2 + 0.1, 0);
    // upper floor (set back) + balcony deck
    this.staticBox(0xf7eedc, w - 0.7, upperTop - groundTop, upperDepth, cx, cz, rot, 0, groundTop + (upperTop - groundTop) / 2, upperCenterZ);
    this.staticBox(0x8a623f, w - 0.6, 0.18, 0.24, cx, cz, rot, 0, groundTop + 0.1, upperFront - 0.05);
    for (const side of [-1, 1] as const) {
      this.staticBox(0x8a623f, 0.2, upperTop - groundTop, 0.2, cx, cz, rot, side * ((w - 0.7) / 2 - 0.02), groundTop + (upperTop - groundTop) / 2, upperFront - 0.04);
    }
    this.addWindowFront(cx, cz, rot, -1.15, 4.12, upperFront + 0.02, 0.92, 1.25, 0x7f5a3b, 0x3f7c8a);
    this.addWindowFront(cx, cz, rot, 1.15, 4.12, upperFront + 0.02, 0.92, 1.25, 0x7f5a3b, 0x3f7c8a);
    this.staticBox(0x7a5236, 0.72, 1.78, 0.1, cx, cz, rot, 0, 4.08, upperFront + 0.04);
    this.glowBox(0xffe1a2, 0.46, 0.7, 0.05, cx, cz, rot, 0, 4.42, upperFront + 0.12);
    // balcony deck, brackets & railing
    const deckCenterZ = upperFront + 0.725;
    this.staticBox(0xb5875a, w - 0.55, 0.16, 1.45, cx, cz, rot, 0, 3.22, deckCenterZ);
    this.staticBox(0x8a623f, w - 0.5, 0.12, 0.12, cx, cz, rot, 0, 3.1, deckFront - 0.05);
    for (const side of [-1, 1] as const) {
      this.addPart(
        this.staticBuilder,
        new THREE.BoxGeometry(0.16, 0.16, 1.8),
        0x7a5638,
        cx,
        cz,
        rot,
        side * (w / 2 - 0.55),
        2.85,
        deckCenterZ,
        -0.68,
      );
      this.addPart(
        this.staticBuilder,
        new THREE.BoxGeometry(0.15, 0.15, 1.3),
        0x7a5638,
        cx,
        cz,
        rot,
        side * (w / 2 - 1.7),
        2.95,
        deckCenterZ,
        -0.68,
      );
    }
    for (const sx of [-1, 1] as const) {
      this.staticBox(0x8a623f, 0.12, 0.92, 0.12, cx, cz, rot, sx * (w / 2 - 0.35), 3.74, deckFront - 0.05);
    }
    this.staticBox(0x9b6c46, w - 0.55, 0.1, 0.12, cx, cz, rot, 0, 4.2, deckFront - 0.05);
    this.staticBox(0x9b6c46, w - 0.55, 0.07, 0.07, cx, cz, rot, 0, 3.72, deckFront - 0.05);
    for (let i = 0; i <= 10; i++) {
      const lx = -(w / 2 - 0.45) + (i / 10) * (w - 0.9);
      this.staticBox(0x9b6c46, 0.07, 0.82, 0.07, cx, cz, rot, lx, 3.74, deckFront - 0.05);
    }
    for (const side of [-1, 1] as const) {
      this.staticBox(0x9b6c46, 0.1, 0.1, 1.35, cx, cz, rot, side * (w / 2 - 0.35), 4.2, deckCenterZ);
      for (let i = 0; i < 4; i++) {
        this.staticBox(0x9b6c46, 0.07, 0.82, 0.07, cx, cz, rot, side * (w / 2 - 0.35), 3.74, upperFront + 0.1 + i * 0.34);
      }
    }
    // terrace table & two stools
    this.staticCyl(0xe8dcc4, 0.44, 0.44, 0.06, 12, cx, cz, rot, 0.2, 3.68, deckCenterZ);
    this.staticCyl(0x8a623f, 0.05, 0.07, 0.58, 6, cx, cz, rot, 0.2, 3.4, deckCenterZ);
    this.staticCyl(0x8a623f, 0.2, 0.24, 0.1, 8, cx, cz, rot, 0.78, 3.33, deckCenterZ + 0.06);
    this.staticCyl(0xd9a74a, 0.05, 0.06, 0.14, 6, cx, cz, rot, 0.06, 3.78, deckCenterZ - 0.04);
    this.staticCyl(0xfff6e8, 0.06, 0.04, 0.07, 6, cx, cz, rot, 0.06, 3.87, deckCenterZ - 0.04);
    // roof (ridge along local X over the set-back upper floor)
    this.addGable(
      cx,
      cz,
      rot,
      upperDepth + 0.1,
      1.35,
      0.5,
      w - 0.2,
      0,
      upperTop,
      upperCenterZ,
      0xf7eedc,
      0x3f7c8a,
      0x2a5661,
    );
    // rooftop weathervane & cream pennant
    this.staticCyl(0xd9a74a, 0.045, 0.05, 1.25, 6, cx, cz, rot, 0.6, upperTop + 2.15, upperCenterZ);
    this.staticBox(0xd9a74a, 0.05, 0.05, 0.8, cx, cz, rot, 0.6, upperTop + 2.63, upperCenterZ, 0, Math.PI / 2);
    this.staticBox(0xfff2d8, 0.05, 0.24, 0.42, cx, cz, rot, 0.36, upperTop + 2.76, upperCenterZ, 0, Math.PI / 2);
    this.addWindowSide(cx, cz, rot, 1, (w - 0.7) / 2 - 0.06, 4.12, upperCenterZ, 0.8, 0.95, 0x7f5a3b);
    this.addWindowSide(cx, cz, rot, -1, -(w - 0.7) / 2 + 0.04, 4.12, upperCenterZ, 0.8, 0.95, 0x7f5a3b);
    this.addWindowSide(cx, cz, rot, 1, w / 2 - 0.03, 1.85, 0.2, 1.2, 0.95, 0x7f5a3b);
    this.physics.addObstacle(cx, cz, 3.2);
  }

  // ------------------------------------------------------------- furniture --
  private buildFurniture(): void {
    // cast-iron street lamps with triple warm lanterns
    for (const lamp of TOWN_LAYOUT.lamps) {
      const cx = lamp.x;
      const cz = lamp.z;
      const rot = 0;
      this.staticCyl(0x3f4a4c, 0.28, 0.36, 0.3, 8, cx, cz, rot, 0, 0.15, 0);
      this.staticCyl(0x455154, 0.075, 0.11, 3.25, 8, cx, cz, rot, 0, 0.3 + 1.625, 0);
      this.staticCyl(0xd9a74a, 0.13, 0.13, 0.1, 8, cx, cz, rot, 0, 1.25, 0);
      this.staticCyl(0xd9a74a, 0.11, 0.11, 0.08, 8, cx, cz, rot, 0, 3.45, 0);
      // cross arm
      this.staticBox(0x455154, 0.95, 0.07, 0.07, cx, cz, rot, 0, 3.15, 0);
      for (const side of [-1, 1] as const) {
        this.glowBox(0xffe3a6, 0.22, 0.28, 0.22, cx, cz, rot, side * 0.42, 2.98, 0);
        this.staticBox(0x3f4a4c, 0.28, 0.05, 0.28, cx, cz, rot, side * 0.42, 3.13, 0);
        this.staticBox(0x3f4a4c, 0.28, 0.05, 0.28, cx, cz, rot, side * 0.42, 2.82, 0);
        this.addPart(
          this.staticBuilder,
          new THREE.ConeGeometry(0.22, 0.16, 4),
          0x3f4a4c,
          cx,
          cz,
          rot,
          side * 0.42,
          3.24,
          0,
          0,
          Math.PI / 4,
          0,
        );
      }
      // main lantern
      this.glowBox(0xffe3a6, 0.34, 0.42, 0.34, cx, cz, rot, 0, 3.72, 0);
      this.staticBox(0x3f4a4c, 0.46, 0.07, 0.46, cx, cz, rot, 0, 3.96, 0);
      this.staticBox(0x3f4a4c, 0.46, 0.07, 0.46, cx, cz, rot, 0, 3.49, 0);
      this.addPart(
        this.staticBuilder,
        new THREE.ConeGeometry(0.42, 0.28, 4),
        0x3f4a4c,
        cx,
        cz,
        rot,
        0,
        4.12,
        0,
        0,
        Math.PI / 4,
        0,
      );
      this.staticSphere(0xd9a74a, 0.08, cx, cz, rot, 0, 4.3, 0);
      this.physics.addObstacle(cx, cz, 0.38);
    }
    // wooden benches facing the fountain
    for (const bench of TOWN_LAYOUT.benches) {
      const cx = bench.x;
      const cz = bench.z;
      const rot = bench.rotation;
      for (let i = 0; i < 3; i++) {
        this.staticBox(0xbd8b5a, 1.85, 0.06, 0.14, cx, cz, rot, 0, 0.5, -0.15 + i * 0.15);
      }
      for (const by of [0.78, 0.96]) {
        this.staticBox(0xb07f50, 1.85, 0.13, 0.06, cx, cz, rot, 0, by, -0.25, -0.18);
      }
      for (const side of [-1, 1] as const) {
        this.staticBox(0x4c4a45, 0.08, 0.5, 0.08, cx, cz, rot, side * 0.76, 0.25, 0.12);
        this.staticBox(0x4c4a45, 0.08, 0.95, 0.08, cx, cz, rot, side * 0.76, 0.47, -0.23, -0.18);
        this.staticBox(0x4c4a45, 0.1, 0.06, 0.46, cx, cz, rot, side * 0.76, 0.62, 0.0);
      }
      this.staticBox(0x4c4a45, 1.5, 0.07, 0.07, cx, cz, rot, 0, 0.24, 0);
      this.physics.addObstacle(cx, cz, 0.62);
    }
    // stone planters overflowing with flowers
    for (const planter of TOWN_LAYOUT.planters) {
      const cx = planter.x;
      const cz = planter.z;
      const rot = 0.3;
      this.staticCyl(0xc3baa8, 0.74, 0.82, 0.56, 8, cx, cz, rot, 0, 0.28, 0);
      this.staticCyl(0xd4ccba, 0.8, 0.8, 0.12, 8, cx, cz, rot, 0, 0.56, 0);
      this.staticCyl(0x5a4030, 0.64, 0.64, 0.06, 8, cx, cz, rot, 0, 0.63, 0);
      const blossom = [0xff8fab, 0xffd15c, 0xfff2f6, 0xc6a5e8];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        const r = 0.24 + (i % 3) * 0.14;
        const lx = Math.cos(a) * r;
        const lz = Math.sin(a) * r;
        this.staticSphere(i % 3 === 0 ? 0x5d9456 : 0x6da55d, 0.2, cx, cz, rot, lx, 0.8 + (i % 2) * 0.08, lz, 1.1, 0.8, 1.05);
        this.staticSphere(blossom[i % blossom.length], 0.1, cx, cz, rot, lx * 1.05, 0.98 + (i % 3) * 0.04, lz * 1.05);
      }
      this.staticSphere(0x5d9456, 0.34, cx, cz, rot, 0, 0.92, 0, 1.0, 0.95, 1.0);
      this.physics.addObstacle(cx, cz, 0.86);
    }
    // three small camphor trees
    for (const tree of TOWN_LAYOUT.trees) {
      const gy = this.terrain.getHeight(tree.x, tree.z);
      const rel = gy - this.baseY;
      const cx = tree.x;
      const cz = tree.z;
      const rot = tree.x * 0.31;
      const s = tree.scale;
      this.staticCyl(0x6b4b34, 0.24 * s, 0.38 * s, 2.5 * s, 9, cx, cz, 0, 0, rel + 1.25 * s, 0);
      this.staticCyl(0xd0c6b4, 0.52 * s, 0.62 * s, 0.16, 9, cx, cz, rot, 0, rel + 0.08, 0);
      for (const [ang, tilt] of [
        [0.4, 0.55],
        [2.5, 0.5],
        [4.4, 0.6],
      ] as [number, number][]) {
        const bx = Math.cos(ang) * 0.75 * s;
        const bz = Math.sin(ang) * 0.75 * s;
        this.addBar(
          this.staticBuilder,
          0x62452f,
          this.localPoint(cx, cz, 0, 0, 0, rel + 2.1 * s),
          this.localPoint(cx, cz, 0, bx, bz, rel + (2.95 + tilt * 0.3) * s),
          0.1 * s,
        );
      }
      const leafColors = [0x4f914d, 0x6aa95a, 0x3f7d47, 0x78b466, 0x5b9b54];
      const clusters: [number, number, number, number][] = [
        [0, 3.3, 0, 1.35],
        [1.0, 3.1, 0.25, 1.05],
        [-0.95, 3.15, 0.35, 1.08],
        [0.25, 3.05, -0.95, 1.0],
        [-0.35, 3.65, 0.4, 0.95],
        [0.35, 3.8, -0.25, 0.85],
      ];
      clusters.forEach(([lx, ly, lz, r], i) => {
        this.addPart(
          this.staticBuilder,
          new THREE.IcosahedronGeometry(1, 1),
          leafColors[i % leafColors.length],
          cx,
          cz,
          rot,
          lx * s,
          rel + ly * s,
          lz * s,
          0,
          0,
          0,
          r * s,
          r * 0.82 * s,
          r * s,
        );
      });
      this.physics.addObstacle(cx, cz, 0.7);
    }
    // village noticeboard beside the town hall
    const nx = -48.2;
    const nz = 35.1;
    this.staticBox(0x8a613e, 0.12, 1.25, 0.12, nx, nz, 0, -0.55, 0.62, 0, 0, 0, 0);
    this.staticBox(0x8a613e, 0.12, 1.25, 0.12, nx, nz, 0, 0.55, 0.62, 0, 0, 0, 0);
    this.staticBox(0x7a5236, 1.35, 0.9, 0.1, nx, nz, 0, 0, 1.55, 0, 0, Math.PI / 2, 0);
    this.staticBox(0xc25a44, 1.25, 0.1, 0.22, nx, nz, 0, 0, 2.04, 0, 0, 0, 0.1);
    this.staticBox(0xfff7e4, 0.32, 0.4, 0.03, nx, nz - 0.08, 0, -0.32, 1.62, 0, 0, 0, 0.05);
    this.staticBox(0xffefcf, 0.3, 0.34, 0.03, nx, nz - 0.08, 0, 0.08, 1.55, 0, 0, 0, -0.06);
    this.staticBox(0xfff7e4, 0.26, 0.28, 0.03, nx, nz - 0.08, 0, 0.42, 1.68, 0, 0, 0, 0.08);
    this.physics.addObstacle(nx, nz, 0.55);
  }

  // ---------------------------------------------------------------- flush --
  private flush(): void {
    const staticMesh = this.staticBuilder.build(this.staticMat);
    if (staticMesh) {
      staticMesh.name = 'TownStatic';
      this.group.add(staticMesh);
    }
    const glowMesh = this.glowBuilder.build(this.glowMat);
    if (glowMesh) {
      glowMesh.name = 'TownWarmGlow';
      this.group.add(glowMesh);
    }
    if (this.signGeos.length > 0) {
      const merged = mergeGeometries(this.signGeos, false);
      for (const geo of this.signGeos) geo.dispose();
      this.signGeos.length = 0;
      if (merged) {
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, this.signMaterial);
        mesh.name = 'TownSigns';
        this.group.add(mesh);
      }
    }
  }

  // ------------------------------------------------------------- runtime ---
  /** F-key bell interaction at the foot of the clock tower. */
  isNearClock(x: number, z: number, y: number): boolean {
    const dx = x - this.clockPosition.x;
    const dz = z - this.clockPosition.z;
    return (
      Math.hypot(dx, dz) <= TOWN_BELL_INTERACTION.radius &&
      Math.abs(y - this.clockPosition.y) <= TOWN_BELL_INTERACTION.verticalRange
    );
  }

  ringBell(): void {
    this.bellPulse = 1.5;
  }

  update(dt: number, time: number, atm: AtmosphereState): void {
    const lamp = clamp(atm.lampStrength, 0, 1);
    const pulse = this.bellPulse > 0 ? Math.sin(this.bellPulse * 14) * this.bellPulse * 0.12 : 0;
    if (this.bellPulse > 0) this.bellPulse = Math.max(0, this.bellPulse - dt);
    this.glowMat.color.setRGB(
      0.62 + lamp * 0.55 + pulse,
      0.66 + lamp * 0.42 + pulse * 0.7,
      0.68 + lamp * 0.1 + pulse * 0.2,
    );
    // slow mechanical clock: one minute-hand revolution every 4 minutes of play.
    const minute = time * (Math.PI * 2 / 240);
    if (this.minuteHand) this.minuteHand.rotation.z = -minute + 0.6;
    if (this.hourHand) this.hourHand.rotation.z = -minute / 12 + 1.05;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.remove(this.clockGroup);
    this.hourHand?.geometry.dispose();
    this.minuteHand?.geometry.dispose();
    if (this.hourHand) (this.hourHand.material as THREE.Material).dispose();
    this.hourHand = null;
    this.minuteHand = null;
    for (const geo of this.signGeos) geo.dispose();
    this.signGeos.length = 0;
    this.signMaterial.dispose();
    this.signAtlas.dispose();
    this.glowMat.dispose();
    (this.staticMat as THREE.Material).dispose();
    this.gradient.dispose();
    disposeObject3D(this.group);
    this.group.removeFromParent();
  }
}
