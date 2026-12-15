import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, damp } from '../core/utils';
import type { VehicleState } from '../core/types';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import { patchGhibliToonMaterial } from '../shaders/ghibliToonPatch';
import { roundedBoxGeometry } from '../utils/modelCraft';

const CREAM = 0xf5e4c8;
const CREAM_DARK = 0xd8bf9c;
const VERMILION = 0xe05a47;
const BRASS = 0xd9a74a;
const GLASS = 0xa8e4f0;
const FLAG = 0xffd15c;

interface WheelRig {
  steerPivot: THREE.Group;
  spinGroup: THREE.Group;
  side: number;
  baseX: number;
  baseZ: number;
  baseY: number;
}

function toon(color: number, gradientMap: THREE.Texture): THREE.MeshToonMaterial {
  return patchGhibliToonMaterial(
    new THREE.MeshToonMaterial({ color, gradientMap }),
    { rimScale: 1.1 },
  );
}

function makeGradientMap(): THREE.Texture {
  const data = new Uint8Array([66, 126, 190, 255]);
  const tex = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * v1.2 "Atelier" Gull-01 amphibious rover.
 *
 * Rebuilt with correct carriage proportions (the old hull was accidentally
 * lathed 3.5 m wide × 2.0 m long and its fenders were rotated sideways):
 * rounded cream boat-hull, bonnet, open cockpit with windscreen, four arched
 * fenders, chunky wheels with domed hubs, boat-tail propeller shroud, spare
 * wheel, roof rack, foldable canvas glider wing and four paint presets.
 */
export class GullVehicleModel {
  readonly root = new THREE.Group();
  readonly chassis = new THREE.Group();
  readonly cargoMount = new THREE.Group();
  readonly farmCargoMount = new THREE.Group();
  readonly gliderGroup = new THREE.Group();
  private wheels: WheelRig[] = [];
  private gliderWingPivots: THREE.Group[] = [];
  private gliderRollGroup = new THREE.Group();
  private wingtipTrails: THREE.Mesh[] = [];
  private gliderMorph = 0;
  private trailMatA!: THREE.MeshBasicMaterial;
  private trailMatB!: THREE.MeshBasicMaterial;
  private propeller = new THREE.Group();
  private rudderPivot = new THREE.Group();
  private flagPivot = new THREE.Group();
  private headlightMaterial = new THREE.MeshBasicMaterial({ color: 0xfff4c8 });
  private tailLightMaterial = new THREE.MeshBasicMaterial({ color: 0xc8372f });
  private spotlights: THREE.SpotLight[] = [];
  private gradient = makeGradientMap();
  private bodyMat = toon(CREAM, this.gradient);
  private bodyDarkMat = toon(CREAM_DARK, this.gradient);
  private accentMat = toon(VERMILION, this.gradient);
  private trimMat = toon(BRASS, this.gradient);
  private tireMat = toon(0x35302c, this.gradient);
  private hubMat = toon(0xf3e6cf, this.gradient);
  private seatMat = toon(0xa86a45, this.gradient);
  private seatBackMat = toon(0xbb7b52, this.gradient);
  private steeringMat = toon(0x4f3b2e, this.gradient);
  private underMat = toon(0x4a4039, this.gradient);
  private flagMat = new THREE.MeshBasicMaterial({ color: FLAG, side: THREE.DoubleSide });
  private glassMat = new THREE.MeshPhongMaterial({
    color: GLASS,
    transparent: true,
    opacity: 0.36,
    shininess: 110,
    specular: 0xffffff,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private cargoPitch = 0;
  private cargoRoll = 0;
  private time = 0;
  private wheelSpin = 0;
  private accelTilt = 0;

  constructor() {
    this.root.name = 'GullVehicleRoot';
    this.chassis.name = 'ChassisVisual';
    this.root.add(this.chassis);

    this.buildHull();
    this.buildBonnet();
    this.buildCockpit();
    this.buildRear();
    this.buildWheelsAndFenders();
    this.buildRoofRack();
    this.buildGliderWing();
    this.buildHeadlightsAndLights();
    this.buildProtectedDetails();
    this.mergeStaticChassis();

    this.cargoMount.name = 'CargoMountPoint';
    this.cargoMount.position.set(0, 1.07, -0.52);
    this.chassis.add(this.cargoMount);

    this.farmCargoMount.name = 'FarmCargoMountPoint';
    this.farmCargoMount.position.set(0, 1.07, 0.28);
    this.chassis.add(this.farmCargoMount);
  }

  /** Hot-swap the four paint presets without rebuilding geometry. */
  applyPaint(paint: { body: number; accent: number; trim: number; flag: number }): void {
    const body = new THREE.Color(paint.body);
    const bodyDark = body.clone().multiplyScalar(0.93);
    this.bodyMat.color.copy(body);
    this.bodyDarkMat.color.copy(bodyDark);
    this.accentMat.color.setHex(paint.accent);
    this.trimMat.color.setHex(paint.trim);
    this.flagMat.color.setHex(paint.flag);
  }

  attachCargo(cargo: THREE.Object3D): void {
    this.clearCargo();
    this.cargoMount.add(cargo);
  }

  clearCargo(): void {
    while (this.cargoMount.children.length) {
      this.cargoMount.remove(this.cargoMount.children[0]);
    }
  }

  attachFarmCargo(cargo: THREE.Object3D): void {
    this.clearFarmCargo();
    this.farmCargoMount.add(cargo);
  }

  clearFarmCargo(): void {
    while (this.farmCargoMount.children.length) {
      this.farmCargoMount.remove(this.farmCargoMount.children[0]);
    }
  }

  // ------------------------------------------------------------ build helpers
  private mesh(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.scale.set(sx, sy, sz);
    this.chassis.add(mesh);
    return mesh;
  }

  private softBox(
    mat: THREE.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    radius = 0.06,
    rx = 0,
    ry = 0,
    rz = 0,
  ): THREE.Mesh {
    return this.mesh(roundedBoxGeometry(w, h, d, radius, 2), mat, x, y, z, rx, ry, rz);
  }

  private tube(
    mat: THREE.Material,
    points: [number, number, number][],
    radius: number,
    closed = false,
    tubularSegments = 24,
    radialSegments = 6,
  ): THREE.Mesh {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, 'catmullrom', 0.35);
    return this.mesh(new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, closed), mat);
  }

  private ellipseRingPoints(y: number, rx: number, rz: number, segments = 28): [number, number, number][] {
    const pts: [number, number, number][] = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      pts.push([Math.cos(a) * rx, y, Math.sin(a) * rz]);
    }
    return pts;
  }

  // -------------------------------------------------------------------- hull
  private buildHull(): void {
    // Correct proportions: 1.6 m beam × 3.55 m length. The previous lathe was
    // scaled (1.78, 0.92, 1.04) and produced a 3.5 m-wide flying saucer.
    const profile = [
      new THREE.Vector2(0.02, -0.55),
      new THREE.Vector2(0.42, -0.51),
      new THREE.Vector2(0.72, -0.36),
      new THREE.Vector2(0.9, -0.12),
      new THREE.Vector2(1.0, 0.14),
      new THREE.Vector2(0.985, 0.3),
      new THREE.Vector2(0.9, 0.42),
      new THREE.Vector2(0.82, 0.46),
    ];
    const hullGeo = new THREE.LatheGeometry(profile, 36);
    hullGeo.scale(0.8, 0.74, 1.77);
    hullGeo.computeVertexNormals();
    this.mesh(hullGeo, this.bodyMat, 0, 0.06, 0);
    // Keel strip along the bottom hints at the boat hull from low angles.
    this.softBox(this.bodyDarkMat, 0.16, 0.12, 3.1, 0, -0.32, 0, 0.05);

    // Deck plate with warm cream tone and rounded rim.
    this.softBox(this.bodyDarkMat, 1.42, 0.09, 2.78, 0, 0.405, 0, 0.045);

    // Vermilion waistline hugging the true hull ellipse.
    const stripePts = this.ellipseRingPoints(0.145, 0.797, 1.755, 32);
    this.tube(this.accentMat, stripePts, 0.055, true, 46, 7);
    // Thin brass rub-rail just below the deck.
    const trimPts = this.ellipseRingPoints(0.335, 0.766, 1.67, 32);
    this.tube(this.trimMat, trimPts, 0.035, true, 46, 6);

    // Dark belly pan between the axles.
    this.softBox(this.underMat, 1.12, 0.2, 2.42, 0, -0.21, 0, 0.06);
    // Axles (static tubes connecting wheel pivots).
    for (const z of [-1.15, 1.15]) {
      const axle = new THREE.CylinderGeometry(0.065, 0.065, 2.0, 8);
      axle.rotateZ(Math.PI / 2);
      this.mesh(axle, this.underMat, 0, -0.44, z);
    }

    // Side running boards with brass tread strips.
    for (const side of [-1, 1]) {
      this.softBox(this.seatMat, 0.3, 0.075, 1.28, side * 0.87, -0.24, 0, 0.03);
      for (const z of [-0.36, 0, 0.36]) {
        this.mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.16, 6).rotateZ(Math.PI / 2), this.trimMat, side * 0.95, -0.195, z);
      }
      // curved porthole medallion on the hull flank
      const port = new THREE.CylinderGeometry(0.17, 0.17, 0.045, 18);
      port.rotateZ(Math.PI / 2);
      this.mesh(port, this.accentMat, side * 0.795, 0.12, 0.25);
      const portRing = new THREE.TorusGeometry(0.17, 0.035, 6, 20);
      portRing.rotateY(Math.PI / 2);
      this.mesh(portRing, this.trimMat, side * 0.822, 0.12, 0.25);
      // brass door handle
      this.softBox(this.trimMat, 0.06, 0.06, 0.28, side * 0.81, 0.27, -0.28, 0.025);
      // curved door seam
      this.tube(this.bodyDarkMat, [
        [side * 0.792, 0.31, 0.54],
        [side * 0.812, 0.18, 0.42],
        [side * 0.81, 0.03, 0.22],
        [side * 0.79, -0.06, -0.15],
        [side * 0.805, 0.04, -0.52],
        [side * 0.795, 0.3, -0.62],
      ], 0.02, false, 20, 5);
    }
  }

  private buildBonnet(): void {
    // Rounded bonnet dome, slightly tapered toward the nose.
    this.softBox(this.bodyMat, 1.2, 0.44, 1.03, 0, 0.59, 1.06, 0.19);
    // raised centre spine + brass hood strip
    this.softBox(this.bodyMat, 0.32, 0.1, 0.94, 0, 0.805, 1.06, 0.05);
    this.softBox(this.trimMat, 0.055, 0.035, 0.82, 0, 0.865, 1.07, 0.015);
    // hood louvers
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        this.softBox(this.bodyDarkMat, 0.03, 0.045, 0.2, side * 0.585, 0.64, 0.78 + i * 0.16, 0.01);
      }
    }
    // Brass nose grille + vertical slats and round red badge.
    this.softBox(this.bodyDarkMat, 0.78, 0.26, 0.08, 0, 0.5, 1.57, 0.035);
    for (let i = -2; i <= 2; i++) {
      this.softBox(this.trimMat, 0.05, 0.21, 0.05, i * 0.125, 0.5, 1.615, 0.02);
    }
    this.softBox(this.trimMat, 0.86, 0.045, 0.065, 0, 0.625, 1.6, 0.02);
    this.softBox(this.trimMat, 0.86, 0.045, 0.065, 0, 0.375, 1.6, 0.02);
    const badge = new THREE.CylinderGeometry(0.075, 0.075, 0.055, 14);
    badge.rotateX(Math.PI / 2);
    this.mesh(badge, this.accentMat, 0, 0.79, 1.52, -0.3, 0, 0);

    // Wraparound brass front bumper with two overriders.
    this.tube(this.trimMat, [
      [-0.6, -0.02, 1.42],
      [-0.62, -0.02, 1.68],
      [-0.38, -0.02, 1.86],
      [0, -0.02, 1.92],
      [0.38, -0.02, 1.86],
      [0.62, -0.02, 1.68],
      [0.6, -0.02, 1.42],
    ], 0.055, false, 26, 7);
    for (const x of [-0.42, 0.42]) {
      this.mesh(new THREE.CapsuleGeometry(0.07, 0.24, 4, 8), this.trimMat, x, 0.04, 1.87, 0.16, 0, 0);
    }
  }

  private buildCockpit(): void {
    const deckY = 0.44;
    // Cockpit tub coaming.
    for (const side of [-1, 1]) {
      this.softBox(this.bodyMat, 0.13, 0.22, 1.24, side * 0.68, deckY + 0.11, -0.12, 0.055);
    }
    this.softBox(this.bodyMat, 1.42, 0.18, 0.13, 0, deckY + 0.1, -0.72, 0.055);
    // Cream bench seat: cushion, two back cushions, piping and brass studs.
    this.softBox(this.seatMat, 1.12, 0.16, 0.54, 0, deckY + 0.14, -0.1, 0.07);
    for (const side of [-1, 1]) {
      this.softBox(this.seatBackMat, 0.51, 0.46, 0.16, side * 0.29, deckY + 0.46, -0.46, 0.07, -0.16, 0, 0);
      this.softBox(this.seatMat, 0.42, 0.1, 0.42, side * 0.29, deckY + 0.23, -0.1, 0.045);
      this.softBox(this.seatBackMat, 0.27, 0.16, 0.12, side * 0.29, deckY + 0.75, -0.52, 0.055, -0.16, 0, 0);
    }
    this.softBox(this.trimMat, 0.11, 0.28, 0.07, 0, deckY + 0.47, -0.42, 0.035, -0.16, 0, 0);
    // Dashboard with brass gauge rims facing the driver.
    this.softBox(this.bodyDarkMat, 1.22, 0.2, 0.24, 0, deckY + 0.18, 0.44, 0.07);
    this.softBox(this.trimMat, 1.16, 0.035, 0.05, 0, deckY + 0.275, 0.52, 0.015);
    for (const gx of [-0.34, -0.1]) {
      const rim = new THREE.TorusGeometry(0.085, 0.022, 6, 16);
      this.mesh(rim, this.trimMat, gx, deckY + 0.2, 0.565, 0.25, 0, 0);
      const face = new THREE.CylinderGeometry(0.07, 0.07, 0.025, 14);
      face.rotateX(Math.PI / 2);
      this.mesh(face, this.hubMat, gx, deckY + 0.195, 0.565, 0.25, 0, 0);
    }
    // Steering column and three-spoke wheel.
    this.mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.46, 8), this.steeringMat, -0.34, deckY + 0.34, 0.32, -0.95, 0, 0);
    const steering = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.026, 8, 22), this.steeringMat);
    steering.position.set(-0.34, deckY + 0.52, 0.17);
    steering.rotation.x = -0.42;
    this.chassis.add(steering);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      const spoke = new THREE.CylinderGeometry(0.014, 0.014, 0.17, 5);
      spoke.translate(0, 0.085, 0);
      spoke.rotateZ(a);
      this.mesh(spoke, this.trimMat, -0.34, deckY + 0.52, 0.17, -0.42, 0, 0);
    }
    const centreCap = new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10);
    centreCap.rotateX(Math.PI / 2);
    this.mesh(centreCap, this.trimMat, -0.34, deckY + 0.52, 0.19, -0.42, 0, 0);
    // Passenger grab handle and floor gear lever.
    this.softBox(this.trimMat, 0.34, 0.035, 0.045, 0.34, deckY + 0.3, 0.51, 0.015);
    this.mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.26, 6), this.trimMat, 0.05, deckY + 0.23, 0.05, 0.25, 0, 0.15);
    this.mesh(new THREE.SphereGeometry(0.055, 8, 6), this.accentMat, 0.07, deckY + 0.36, 0.02);

    // Brass-framed raked windscreen. All three panes merge into one transparent
    // draw call (kept outside the opaque material merge).
    const glassParts: THREE.BufferGeometry[] = [];
    const pane = (w: number, h: number, d: number, r: number, x: number, y: number, z: number, rx: number, ry: number): void => {
      const g = roundedBoxGeometry(w, h, d, r, 1).toNonIndexed();
      g.clearGroups();
      g.applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0)),
        new THREE.Vector3(1, 1, 1),
      ));
      glassParts.push(g);
    };
    pane(1.08, 0.36, 0.035, 0.016, 0, 0.86, 0.5, -0.22, 0);
    for (const side of [-1, 1]) {
      pane(0.035, 0.3, 0.28, 0.014, side * 0.56, 0.85, 0.4, -0.2, side * 0.55);
      // windscreen pillars
      this.mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.5, 7), this.trimMat, side * 0.55, 0.78, 0.46, -0.2, 0, side * 0.08);
      // round brass wing mirrors
      this.mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 6), this.trimMat, side * 0.68, 0.8, 0.46, 0, 0, side * 0.9);
      const mirrorRim = new THREE.TorusGeometry(0.095, 0.022, 6, 16);
      this.mesh(mirrorRim, this.trimMat, side * 0.8, 0.9, 0.48, 0, side * 0.35, 0);
      const mirror = new THREE.CylinderGeometry(0.082, 0.082, 0.035, 14);
      mirror.rotateX(Math.PI / 2);
      this.mesh(mirror, this.hubMat, side * 0.8, 0.9, 0.48, 0, side * 0.35, 0);
    }
    const glassMerged = mergeGeometries(glassParts, false);
    for (const g of glassParts) g.dispose();
    if (glassMerged) {
      const windscreen = new THREE.Mesh(glassMerged, this.glassMat);
      windscreen.renderOrder = 3;
      windscreen.frustumCulled = false;
      this.chassis.add(windscreen);
    }
    // Top windscreen rail + centre stay.
    this.mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.14, 8).rotateZ(Math.PI / 2), this.trimMat, 0, 1.035, 0.41);
    this.mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.56, 7), this.trimMat, 0, 0.72, 0.5, -0.2, 0, 0);
  }

  private buildRear(): void {
    // Rounded boat-tail trunk lid with brass luggage strap and handle.
    this.softBox(this.bodyMat, 1.26, 0.3, 0.84, 0, 0.48, -1.06, 0.12);
    this.softBox(this.trimMat, 0.06, 0.03, 0.72, -0.22, 0.64, -1.06, 0.012);
    this.softBox(this.trimMat, 0.06, 0.03, 0.72, 0.22, 0.64, -1.06, 0.012);
    this.softBox(this.trimMat, 0.34, 0.05, 0.06, 0, 0.45, -1.5, 0.02);
    // Spare wheel bolted to the boat-tail (axis Z), kept compact so it reads
    // as a spare and never hides the rear lamp clusters.
    const spareGeo = new THREE.CylinderGeometry(0.285, 0.285, 0.15, 22);
    spareGeo.rotateX(Math.PI / 2);
    this.mesh(spareGeo, this.tireMat, 0, 0.2, -1.6);
    for (const side of [-1, 1]) {
      const ring = new THREE.TorusGeometry(0.235, 0.052, 7, 20);
      this.mesh(ring, this.tireMat, 0, 0.2, -1.6 + side * 0.07, 0, 0, 0);
    }
    const spareHub = new THREE.CylinderGeometry(0.15, 0.15, 0.17, 18);
    spareHub.rotateX(Math.PI / 2);
    this.mesh(spareHub, this.hubMat, 0, 0.2, -1.605);
    const spareCap = new THREE.CylinderGeometry(0.065, 0.075, 0.06, 14);
    spareCap.rotateX(Math.PI / 2);
    this.mesh(spareCap, this.accentMat, 0, 0.2, -1.69);

    // Compact brass propeller shroud with three struts under the boat-tail.
    const shroudR = 0.34;
    const shroudY = -0.06;
    const shroudZ = -1.82;
    const shroud = new THREE.TorusGeometry(shroudR, 0.04, 8, 26);
    this.mesh(shroud, this.trimMat, 0, shroudY, shroudZ);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
      const sx = Math.cos(a) * (shroudR - 0.02);
      const sy = shroudY + Math.sin(a) * (shroudR - 0.02);
      this.tube(this.trimMat, [
        [sx * 0.66, shroudY + (sy - shroudY) * 0.66, shroudZ + 0.26],
        [sx, sy, shroudZ],
      ], 0.022, false, 6, 5);
    }

    // Propeller hub + three rounded blades (rotates around local Z).
    this.propeller.position.set(0, shroudY, shroudZ);
    this.chassis.add(this.propeller);
    const hubGeo = new THREE.CylinderGeometry(0.085, 0.105, 0.19, 12);
    hubGeo.rotateX(Math.PI / 2);
    const hub = new THREE.Mesh(hubGeo, this.trimMat);
    this.propeller.add(hub);
    const propCap = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 7), this.trimMat);
    propCap.position.z = -0.11;
    propCap.scale.z = 0.7;
    this.propeller.add(propCap);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(roundedBoxGeometry(0.12, 0.3, 0.045, 0.03, 2), this.trimMat);
      blade.geometry.translate(0, 0.18, 0);
      blade.rotation.y = 0.55;
      blade.rotation.z = (i / 3) * Math.PI * 2;
      this.propeller.add(blade);
    }
    this.mergeDirectMeshes(this.propeller);

    // Rudder fin with brass top cap.
    this.rudderPivot.position.set(0, 0.32, -1.52);
    this.chassis.add(this.rudderPivot);
    const rudder = new THREE.Mesh(roundedBoxGeometry(0.065, 0.64, 0.48, 0.04, 2), this.accentMat);
    rudder.position.set(0, -0.06, -0.26);
    this.rudderPivot.add(rudder);
    const rudderTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.54, 8).rotateX(Math.PI / 2), this.trimMat);
    rudderTrim.position.set(0, 0.27, -0.26);
    this.rudderPivot.add(rudderTrim);

    // Exhaust pipe curving up the right flank.
    this.tube(this.trimMat, [
      [0.5, 0.12, -0.55],
      [0.66, 0.15, -0.82],
      [0.72, 0.24, -1.14],
      [0.72, 0.4, -1.36],
    ], 0.052, false, 16, 7);
    this.mesh(new THREE.CylinderGeometry(0.07, 0.055, 0.16, 8).rotateX(0.5), this.trimMat, 0.72, 0.45, -1.41);

    // Wraparound rear bumper and two little tail lamps.
    this.tube(this.trimMat, [
      [-0.58, -0.1, -1.5],
      [-0.46, -0.1, -1.82],
      [0, -0.1, -1.9],
      [0.46, -0.1, -1.82],
      [0.58, -0.1, -1.5],
    ], 0.055, false, 22, 7);
    for (const side of [-1, 1]) {
      this.softBox(this.trimMat, 0.24, 0.17, 0.1, side * 0.57, 0.3, -1.5, 0.045);
      this.softBox(this.tailLightMaterial, 0.16, 0.1, 0.05, side * 0.57, 0.3, -1.56, 0.035);
    }
  }

  private buildWheelsAndFenders(): void {
    // Static cream fenders arch properly over each wheel in the YZ plane.
    for (const side of [-1, 1]) {
      for (const z of [-1.15, 1.15]) {
        // Torus arc runs +X → +Y → -X; rotateY(PI/2) maps it into the YZ plane
        // arching cleanly over the wheel (the old fender was rotated sideways).
        const archGeo = new THREE.TorusGeometry(0.54, 0.075, 8, 22, Math.PI);
        archGeo.rotateY(Math.PI / 2);
        this.mesh(archGeo, this.bodyMat, side * 0.96, -0.44, z);
        // thin red pinstripe along the fender crown
        const stripeGeo = new THREE.TorusGeometry(0.615, 0.028, 6, 22, Math.PI);
        stripeGeo.rotateY(Math.PI / 2);
        this.mesh(stripeGeo, this.accentMat, side * 0.96, -0.44, z);
        // mud flap behind each wheel
        this.softBox(this.underMat, 0.32, 0.26, 0.05, side * 0.97, -0.61, z - Math.sign(z) * 0.57, 0.02);
      }
    }

    const wheelPositions = [
      [-1, 1],
      [1, 1],
      [-1, -1],
      [1, -1],
    ];
    for (const [side, front] of wheelPositions) {
      const steerPivot = new THREE.Group();
      const x = side * 0.97;
      const z = front * 1.15;
      steerPivot.position.set(x, -0.44, z);
      this.chassis.add(steerPivot);

      const spin = new THREE.Group();
      steerPivot.add(spin);

      // Tire with rounded shoulders: wide cylinder + two bevel torus rings.
      const tireGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.25, 22);
      tireGeo.rotateZ(Math.PI / 2);
      const tire = new THREE.Mesh(tireGeo, this.tireMat);
      spin.add(tire);
      for (const shoulder of [-1, 1]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.09, 8, 20), this.tireMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.x = shoulder * 0.112;
        spin.add(ring);
      }
      // Cream wheel disc, brass hub and domed cap on the outer face.
      const discGeo = new THREE.CylinderGeometry(0.245, 0.245, 0.27, 20);
      discGeo.rotateZ(Math.PI / 2);
      const disc = new THREE.Mesh(discGeo, this.hubMat);
      spin.add(disc);
      const hubGeo = new THREE.CylinderGeometry(0.12, 0.15, 0.3, 14);
      hubGeo.rotateZ(Math.PI / 2);
      const hub = new THREE.Mesh(hubGeo, this.trimMat);
      spin.add(hub);
      for (let b = 0; b < 5; b++) {
        const a = (b / 5) * Math.PI * 2;
        const bolt = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 4), this.trimMat);
        bolt.position.set(side * 0.155, Math.cos(a) * 0.175, Math.sin(a) * 0.175);
        spin.add(bolt);
      }
      // Chevron-style red tick on the tire sidewall so rotation reads clearly.
      for (const a of [0, Math.PI]) {
        const tick = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.11, 0.075), this.accentMat);
        tick.position.set(side * 0.135, Math.cos(a) * 0.34, Math.sin(a) * 0.34);
        tick.rotation.x = a;
        spin.add(tick);
      }

      // Collapse the tire / rim / hub / bolts into one mesh per material so
      // each wheel costs four draw calls instead of twelve.
      this.mergeDirectMeshes(spin);

      this.wheels.push({
        steerPivot,
        spinGroup: spin,
        side,
        baseX: x,
        baseY: -0.44,
        baseZ: z,
      });
    }
  }

  /** Merge the direct opaque mesh children of a small animated group by material. */
  private mergeDirectMeshes(group: THREE.Group): void {
    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const child of [...group.children]) {
      if (!(child instanceof THREE.Mesh)) continue;
      const material = Array.isArray(child.material) ? null : child.material;
      if (!material || material.transparent) continue;
      child.updateMatrix();
      const source = child.geometry.clone().applyMatrix4(child.matrix);
      const geometry = source.index ? source.toNonIndexed() : source;
      if (geometry !== source) source.dispose();
      geometry.clearGroups();
      const list = buckets.get(material) ?? [];
      list.push(geometry);
      buckets.set(material, list);
      group.remove(child);
      child.geometry.dispose();
    }
    for (const [material, geometries] of buckets) {
      const merged =
        geometries.length === 1
          ? geometries[0]
          : (mergeGeometries(geometries, false) as THREE.BufferGeometry | null);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, material);
      mesh.frustumCulled = false;
      group.add(mesh);
      if (geometries.length > 1) for (const g of geometries) g.dispose();
    }
  }

  private buildRoofRack(): void {
    // Brass roof cage over the rear cockpit, aligned with the cargo mounts.
    for (const x of [-0.55, 0.55]) {
      this.mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.72, 7).rotateX(Math.PI / 2), this.trimMat, x, 1.0, -0.28);
      for (const z of [0.55, -1.08]) {
        this.mesh(new THREE.CylinderGeometry(0.028, 0.036, 0.58, 7), this.trimMat, x, 0.74, z, z > 0 ? -0.1 : 0.08, 0, 0);
      }
    }
    for (const z of [0.55, 0.1, -0.38, -0.82, -1.08]) {
      this.mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.12, 7).rotateZ(Math.PI / 2), this.trimMat, 0, 1.0, z);
    }
    // Side rail hoop connectors (soft square corners).
    for (const x of [-0.55, 0.55]) {
      for (const z of [0.55, -1.08]) {
        this.mesh(new THREE.SphereGeometry(0.055, 8, 6), this.trimMat, x, 1.0, z);
      }
    }

    // Little lemon pennant on the rear corner of the rack.
    this.flagPivot.position.set(0.55, 1.0, -1.04);
    this.chassis.add(this.flagPivot);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.78, 6), this.trimMat);
    pole.position.y = 0.38;
    this.flagPivot.add(pole);
    const flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0.74, 0, 0, 0.46, 0, -0.14, 0.6, 0.02, 0, 0.74, 0, -0.14, 0.6, 0.02, -0.34, 0.6, 0.04, 0, 0.46, 0, -0.34, 0.6, 0.04, -0.14, 0.6, 0.02], 3),
    );
    flagGeo.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    flagGeo.computeVertexNormals();
    const flag = new THREE.Mesh(flagGeo, this.flagMat);
    this.flagPivot.add(flag);
  }

  /**
   * Foldable cream-canvas glider wings: compact rolls on the roof rack at
   * rest, a 6.2 m curved double wing in flight with brass struts and red tips.
   */
  private buildGliderWing(): void {
    this.gliderGroup.name = 'GliderWingGroup';
    this.gliderGroup.position.set(0, 1.05, 0.08);
    this.chassis.add(this.gliderGroup);

    const spanSegments = 14;
    const chordSegments = 4;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const cream = new THREE.Color(0xfff8ea);
    const red = new THREE.Color(0xd9534a);
    const brass = new THREE.Color(0xd9a74a);
    const seam = new THREE.Color(0xe9dcc4);

    for (let i = 0; i <= spanSegments; i++) {
      const t = i / spanSegments;
      for (let j = 0; j <= chordSegments; j++) {
        const v = j / chordSegments;
        const x = 0.18 + t * 2.86;
        const z = -0.58 + v * 1.12;
        const camber = Math.sin(v * Math.PI) * 0.13 * Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.9);
        const y = t * 0.09 + camber;
        positions.push(x, y, z);
        let c = cream;
        if (t > 0.77 && t <= 0.9) c = red;
        else if (v < 0.08) c = brass;
        else if (i % 3 === 0) c = seam;
        colors.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < spanSegments; i++) {
      for (let j = 0; j < chordSegments; j++) {
        const a = i * (chordSegments + 1) + j;
        const b = a + chordSegments + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    wingGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    wingGeo.setIndex(indices);
    wingGeo.computeVertexNormals();
    const wingMat = patchGhibliToonMaterial(
      new THREE.MeshToonMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        gradientMap: this.gradient,
      }),
      { rimScale: 1.15 },
    );

    const tintGeometry = (geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry => {
      geo.deleteAttribute('uv');
      const count = geo.getAttribute('position').count;
      const values = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        values[i * 3] = color.r;
        values[i * 3 + 1] = color.g;
        values[i * 3 + 2] = color.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(values, 3));
      return geo;
    };
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const offset = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const strutParts: THREE.BufferGeometry[] = [];
    for (const [len, a1, a2, x, y, z, cylR] of [
      [1.7, 0, 1.18, 0.95, -0.3, -0.05, 0.02],
      [1.1, 0.6, 0.9, 0.55, -0.22, 0.3, 0.016],
      [1.45, 0, 1.05, 1.8, -0.16, 0.22, 0.018],
    ] as [number, number, number, number, number, number, number][]) {
      const strut = new THREE.CylinderGeometry(cylR, cylR, len, 5);
      euler.set(a1, 0, a2);
      quat.setFromEuler(euler);
      offset.set(x, y, z);
      matrix.compose(offset, quat, one);
      strut.applyMatrix4(matrix);
      tintGeometry(strut, brass);
      strutParts.push(strut);
    }
    const rightWingGeo = mergeGeometries([wingGeo, ...strutParts], false) as THREE.BufferGeometry;
    rightWingGeo.computeVertexNormals();

    const trailGeo = new THREE.BufferGeometry();
    const trailPositions: number[] = [];
    const trailIndices: number[] = [];
    const trailSegments = 8;
    for (let i = 0; i <= trailSegments; i++) {
      const t = i / trailSegments;
      const width = 0.065 * (1 - t);
      const z = -t * 4.6;
      const y = Math.sin(t * Math.PI) * 0.16;
      trailPositions.push(2.92, y, z - width, 2.92, y, z + width);
      if (i < trailSegments) {
        const a = i * 2;
        trailIndices.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
      }
    }
    trailGeo.setAttribute('position', new THREE.Float32BufferAttribute(trailPositions, 3));
    trailGeo.setIndex(trailIndices);

    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.18, 0.02, 0);
      this.gliderGroup.add(pivot);
      const wing = new THREE.Mesh(rightWingGeo, wingMat);
      wing.scale.x = side;
      wing.frustumCulled = false;
      pivot.add(wing);

      const trailMat = new THREE.MeshBasicMaterial({
        color: 0xf2fbff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      if (side < 0) this.trailMatA = trailMat;
      else this.trailMatB = trailMat;
      const trail = new THREE.Mesh(trailGeo, trailMat);
      trail.visible = false;
      trail.frustumCulled = false;
      wing.add(trail);
      this.wingtipTrails.push(trail);
      this.gliderWingPivots.push(pivot);
    }

    // Folded canvas rolls lashed onto the roof rack (one merged draw call).
    const rollMat = makeToonVertexMaterial(makeToonGradient());
    const builder = new ColoredMeshBuilder();
    for (const side of [-1, 1]) {
      builder.add(new THREE.CylinderGeometry(0.12, 0.12, 1.14, 10), 0xfff8ea, side * 0.6, 0.12, -0.3, Math.PI / 2, 0, 0);
      builder.add(new THREE.TorusGeometry(0.125, 0.022, 5, 10), 0xd9534a, side * 0.6, 0.12, -0.64, Math.PI / 2, 0, 0);
      builder.add(new THREE.TorusGeometry(0.125, 0.022, 5, 10), 0xd9534a, side * 0.6, 0.12, 0.02, Math.PI / 2, 0, 0);
      builder.add(new THREE.CylinderGeometry(0.026, 0.026, 1.2, 5), 0xd9a74a, side * 0.6, 0.14, -0.3, Math.PI / 2, 0, 0);
      builder.add(new THREE.SphereGeometry(0.09, 7, 5), 0xd9534a, side * 0.6, 0.12, 0.28, 0, 0, 0, 1, 1, 1.2);
    }
    const rollMesh = builder.build(rollMat);
    if (rollMesh) {
      rollMesh.frustumCulled = false;
      this.gliderRollGroup.add(rollMesh);
      this.gliderGroup.add(this.gliderRollGroup);
    }
    this.gliderGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.frustumCulled = false;
    });
  }

  private buildHeadlightsAndLights(): void {
    for (const x of [-0.46, 0.46]) {
      // Brass bucket + glass lens sitting on the front fenders/bonnet corners.
      const bucket = new THREE.CylinderGeometry(0.16, 0.185, 0.2, 16);
      bucket.rotateX(Math.PI / 2);
      this.mesh(bucket, this.trimMat, x, 0.67, 1.58);
      const bezel = new THREE.TorusGeometry(0.175, 0.032, 7, 18);
      this.mesh(bezel, this.trimMat, x, 0.67, 1.68);
      const lens = new THREE.SphereGeometry(0.155, 16, 10);
      lens.scale(1, 1, 0.55);
      this.mesh(lens, this.headlightMaterial, x, 0.67, 1.7);
      // amber indicator below
      this.softBox(this.trimMat, 0.14, 0.09, 0.05, x * 1.16, 0.4, 1.52, 0.03);

      const light = new THREE.SpotLight(0xffe9b8, 0, 38, 0.5, 0.65, 1.3);
      light.position.set(x, 0.7, 1.72);
      light.target.position.set(x * 1.5, 0.1, 13);
      this.chassis.add(light);
      this.chassis.add(light.target);
      this.spotlights.push(light);
    }
  }

  private buildProtectedDetails(): void {
    // Subtle underbody shadow skirt + rear tow hook: these live in the merged
    // buckets, so they cost only vertices, never extra draw calls.
    this.softBox(this.underMat, 0.16, 0.1, 0.24, 0.44, -0.2, -1.65, 0.035);
    this.mesh(new THREE.TorusGeometry(0.075, 0.025, 6, 12), this.trimMat, 0.44, -0.26, -1.76, 0, Math.PI / 2, 0);
    // Small coiled rope on the rear deck (nautical touch).
    for (let i = 0; i < 2; i++) {
      this.mesh(new THREE.TorusGeometry(0.16 - i * 0.03, 0.035, 5, 14), this.hubMat, -0.36, 0.665 + i * 0.045, -1.08, Math.PI / 2, 0.3, 0);
    }
  }

  /**
   * Draw-call polish: every direct, non-transparent chassis mesh is merged by
   * material. Wheels, propeller, rudder, flag, cargo and glider keep their own
   * groups so animation is untouched.
   */
  private mergeStaticChassis(): void {
    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const child of [...this.chassis.children]) {
      if (!(child instanceof THREE.Mesh)) continue;
      const material = Array.isArray(child.material) ? null : child.material;
      if (!material || material.transparent) continue;
      child.updateMatrix();
      const source = child.geometry.clone().applyMatrix4(child.matrix);
      const geometry = source.index ? source.toNonIndexed() : source;
      if (geometry !== source) source.dispose();
      geometry.clearGroups();
      const list = buckets.get(material) ?? [];
      list.push(geometry);
      buckets.set(material, list);
      this.chassis.remove(child);
      child.geometry.dispose();
    }
    for (const [material, geometries] of buckets) {
      const merged =
        geometries.length === 1
          ? geometries[0]
          : (mergeGeometries(geometries, false) as THREE.BufferGeometry | null);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, material);
      mesh.frustumCulled = false;
      mesh.name = 'GullStatic';
      this.chassis.add(mesh);
      if (geometries.length > 1) {
        for (const geometry of geometries) geometry.dispose();
      }
    }
  }

  update(dt: number, state: VehicleState, lampStrength: number, boost: boolean): void {
    this.time += dt;
    this.root.position.set(state.position.x, state.position.y, state.position.z);
    this.root.rotation.y = state.heading;

    const speedRatio = clamp(Math.abs(state.speed) / 24, 0, 1);
    // v1.3: calm the idle bob as speed rises so the hull reads stable on the move.
    const bobAmp = 0.012 * (1 - speedRatio * 0.65);
    const bob =
      Math.sin(this.time * 2.2) * bobAmp +
      (state.mode === 'WATER_FLOAT' ? Math.sin(this.time * 1.7) * 0.03 : 0);
    const steerNorm = state.steerAngle / 0.5;
    const accelTiltTarget = clamp(-state.longitudinalAccel * 0.012, -0.07, 0.07);
    this.accelTilt = damp(this.accelTilt, accelTiltTarget, 8, dt);
    const rollOffset = clamp(-steerNorm * speedRatio * 0.14, -0.18, 0.18);
    this.chassis.position.y = bob + state.suspensionDip;
    this.chassis.rotation.x = -state.pitch * 0.85 + this.accelTilt - state.beachAssist * 0.08;
    this.chassis.rotation.z =
      state.roll * 0.85 + rollOffset + Math.sin(this.time * 1.4) * 0.006 * (1 - speedRatio * 0.5);
    this.chassis.rotation.y = state.visualSlipYaw;

    // Cargo spring: lags the chassis under acceleration and cornering.
    const cargoPitchTarget = clamp(-state.longitudinalAccel * 0.014, -0.22, 0.22);
    const cargoRollTarget = clamp(-steerNorm * speedRatio * 0.2 + state.visualSlipYaw * 0.35, -0.3, 0.3);
    const spring = 1 - Math.exp(-7.5 * dt);
    this.cargoPitch += (cargoPitchTarget - this.cargoPitch) * spring;
    this.cargoRoll += (cargoRollTarget - this.cargoRoll) * spring;
    this.cargoMount.rotation.x = this.cargoPitch + Math.sin(this.time * 4.2) * 0.014;
    this.cargoMount.rotation.z = this.cargoRoll + Math.sin(this.time * 3.1 + 0.7) * 0.01;
    this.cargoMount.position.y = 1.07 + Math.sin(this.time * 2.6) * 0.01;
    this.farmCargoMount.rotation.x = this.cargoPitch * 0.9 + Math.sin(this.time * 3.8 + 0.4) * 0.012;
    this.farmCargoMount.rotation.z = this.cargoRoll * 0.9 + Math.sin(this.time * 2.9 + 1.1) * 0.009;
    this.farmCargoMount.position.y = 1.07 + Math.sin(this.time * 2.4 + 0.8) * 0.009;

    this.gliderMorph += (state.gliderMorph - this.gliderMorph) * Math.min(1, dt * 10);
    const gm = this.gliderMorph;
    for (let i = 0; i < this.gliderWingPivots.length; i++) {
      const side = i === 0 ? -1 : 1;
      const pivot = this.gliderWingPivots[i];
      pivot.rotation.z = side * (1 - gm) * 1.16;
      pivot.rotation.x = Math.sin(this.time * 2.3 + i) * 0.018 * gm;
      pivot.scale.set(0.16 + 0.84 * gm, 0.42 + 0.58 * gm, 0.3 + 0.7 * gm);
    }
    this.gliderRollGroup.visible = gm < 0.68;
    const rollScale = 1 - gm * 0.5;
    this.gliderRollGroup.scale.set(rollScale, rollScale, rollScale);
    const trailStrength =
      gm * clamp((Math.abs(state.speed) - 6) / 16, 0, 1) * (state.mode === 'GLIDING' ? 0.55 : 0.18);
    if (this.trailMatA && this.trailMatB) {
      this.trailMatA.opacity = trailStrength;
      this.trailMatB.opacity = trailStrength;
    }
    for (const trail of this.wingtipTrails) trail.visible = trailStrength > 0.02;

    const morph = Math.max(state.amphibiousMorph, gm * 0.92);
    this.wheelSpin += (state.speed / 0.42) * dt;
    for (const wheel of this.wheels) {
      const front = wheel.baseZ > 0;
      wheel.steerPivot.position.y = wheel.baseY + 0.28 * morph;
      wheel.steerPivot.position.x = wheel.baseX - wheel.side * 0.12 * morph;
      wheel.steerPivot.rotation.z = -wheel.side * 0.55 * morph;
      wheel.steerPivot.rotation.y = front ? state.steerAngle * 0.9 * (1 - morph * 0.35) : 0;
      wheel.spinGroup.rotation.x = this.wheelSpin * (1 - morph * 0.65);
    }

    const propSpeed =
      state.mode === 'WATER_FLOAT'
        ? 9 + Math.abs(state.speed) * 1.5
        : state.mode === 'SHALLOW_WADE'
          ? 3
          : 0;
    this.propeller.rotation.z += propSpeed * dt;
    this.rudderPivot.rotation.y = -state.steerAngle * (0.25 + state.amphibiousMorph * 0.65);

    this.flagPivot.rotation.y = Math.sin(this.time * 3.2) * 0.22;
    this.flagPivot.rotation.z = Math.sin(this.time * 2.4 + 1.0) * 0.06;

    const lamp = clamp(lampStrength, 0, 1);
    this.spotlights[0].intensity = lamp * 55;
    this.spotlights[1].intensity = lamp * 55;
    this.headlightMaterial.color.setRGB(0.58 + lamp * 0.42, 0.52 + lamp * 0.4, 0.34 + lamp * 0.25);
    this.tailLightMaterial.color.setRGB(0.5 + lamp * 0.5, 0.1 + lamp * 0.14, 0.08 + lamp * 0.08);
    if (boost || state.miniTurbo > 0) {
      // v1.3: replace the 24 Hz buzz with a barely-there low purr.
      this.chassis.position.y += Math.sin(this.time * 9) * 0.0012 * (1 - speedRatio * 0.5);
    }
  }
}
