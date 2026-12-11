import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from '../core/utils';
import type { VehicleState } from '../core/types';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import { patchGhibliToonMaterial } from '../shaders/ghibliToonPatch';

const CREAM = 0xfff6e5;
const CREAM_DARK = 0xf3e3c8;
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
    { rimScale: 1.25 },
  );
}

function makeGradientMap(): THREE.Texture {
  const data = new Uint8Array([70, 128, 195, 255]);
  const tex = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural "Gull-01" amphibious rover. All geometry is generated in code:
 * rounded cream hull, vermilion waistline, bubble canopy, brass propeller and
 * four independently steering / retracting wheels.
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
  private spotlights: THREE.SpotLight[] = [];
  private gradient = makeGradientMap();
  private bodyMat = toon(CREAM, this.gradient);
  private bodyDarkMat = toon(CREAM_DARK, this.gradient);
  private accentMat = toon(VERMILION, this.gradient);
  private trimMat = toon(BRASS, this.gradient);
  private tireMat = toon(0x35302c, this.gradient);
  private seatMat = toon(0x8b5a3c, this.gradient);
  private seatBackMat = toon(0x9d6744, this.gradient);
  private steeringMat = toon(0x4f3b2e, this.gradient);
  private flagMat = new THREE.MeshBasicMaterial({ color: FLAG, side: THREE.DoubleSide });
  private cargoPitch = 0;
  private cargoRoll = 0;
  private time = 0;
  private wheelSpin = 0;

  constructor() {
    this.root.name = 'GullVehicleRoot';
    this.chassis.name = 'ChassisVisual';
    this.root.add(this.chassis);

    this.buildHull();
    this.buildCanopy();
    this.buildWheels();
    this.buildRear();
    this.buildRoof();
    this.buildGliderWing();
    this.buildHeadlights();
    this.mergeStaticChassis();

    this.cargoMount.name = 'CargoMountPoint';
    this.cargoMount.position.set(0, 1.07, -0.52);
    this.chassis.add(this.cargoMount);

    // v0.7 farm basket sits forward of the mail cargo, same roof rack.
    this.farmCargoMount.name = 'FarmCargoMountPoint';
    this.farmCargoMount.position.set(0, 1.07, 0.28);
    this.chassis.add(this.farmCargoMount);
  }

  /** Hot-swap the four Ghibli paint presets without rebuilding geometry. */
  applyPaint(paint: { body: number; accent: number; trim: number; flag: number }): void {
    const body = new THREE.Color(paint.body);
    const bodyDark = body.clone().multiplyScalar(0.94);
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
      const child = this.cargoMount.children[0];
      this.cargoMount.remove(child);
    }
  }

  attachFarmCargo(cargo: THREE.Object3D): void {
    this.clearFarmCargo();
    this.farmCargoMount.add(cargo);
  }

  clearFarmCargo(): void {
    while (this.farmCargoMount.children.length) {
      const child = this.farmCargoMount.children[0];
      this.farmCargoMount.remove(child);
    }
  }

  private buildHull(): void {
    const profile = [
      new THREE.Vector2(0.02, -0.52),
      new THREE.Vector2(0.34, -0.49),
      new THREE.Vector2(0.66, -0.37),
      new THREE.Vector2(0.91, -0.13),
      new THREE.Vector2(1.0, 0.14),
      new THREE.Vector2(0.97, 0.32),
      new THREE.Vector2(0.84, 0.4),
    ];
    const hullGeo = new THREE.LatheGeometry(profile, 32);
    hullGeo.scale(1.78, 0.92, 1.04);
    const hull = new THREE.Mesh(hullGeo, this.bodyMat);
    hull.position.y = 0.02;
    this.chassis.add(hull);

    // deck
    const deckGeo = new THREE.CylinderGeometry(0.98, 1.02, 0.09, 28);
    deckGeo.scale(1.72, 1, 0.99);
    const deck = new THREE.Mesh(deckGeo, this.bodyDarkMat);
    deck.position.y = 0.38;
    this.chassis.add(deck);

    // vermilion waistline, hugging the hull
    const stripeGeo = new THREE.TorusGeometry(1, 0.043, 6, 64);
    stripeGeo.rotateX(Math.PI / 2);
    stripeGeo.scale(1.725, 1, 0.995);
    const stripe = new THREE.Mesh(stripeGeo, this.accentMat);
    stripe.position.y = 0.15;
    this.chassis.add(stripe);

    // front rounded bonnet
    const bonnetGeo = new THREE.SphereGeometry(0.66, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
    bonnetGeo.scale(1.18, 0.6, 1.0);
    const bonnet = new THREE.Mesh(bonnetGeo, this.bodyMat);
    bonnet.position.set(0, 0.32, 1.0);
    this.chassis.add(bonnet);

    // brass bow bumper
    const bumperGeo = new THREE.CylinderGeometry(0.075, 0.075, 1.28, 10);
    bumperGeo.rotateZ(Math.PI / 2);
    const bumper = new THREE.Mesh(bumperGeo, this.trimMat);
    bumper.position.set(0, 0.04, 1.6);
    this.chassis.add(bumper);
    for (const x of [-0.64, 0.64]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), this.trimMat);
      cap.position.set(x, 0.04, 1.6);
      this.chassis.add(cap);
    }

    // rear bumper
    const rearBumperGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.1, 8);
    rearBumperGeo.rotateZ(Math.PI / 2);
    const rearBumper = new THREE.Mesh(rearBumperGeo, this.trimMat);
    rearBumper.position.set(0, 0.08, -1.62);
    this.chassis.add(rearBumper);
  }

  private buildCanopy(): void {
    const canopyGeo = new THREE.SphereGeometry(0.82, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.5);
    canopyGeo.scale(1.0, 0.88, 0.88);
    const canopyMat = new THREE.MeshPhongMaterial({
      color: GLASS,
      transparent: true,
      opacity: 0.42,
      shininess: 100,
      specular: 0xffffff,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const canopy = new THREE.Mesh(canopyGeo, canopyMat);
    canopy.position.set(0, 0.4, -0.15);
    canopy.renderOrder = 3;
    this.chassis.add(canopy);

    // canopy brass rim
    const rimGeo = new THREE.TorusGeometry(0.82, 0.035, 6, 32);
    rimGeo.rotateX(Math.PI / 2);
    rimGeo.scale(1.0, 1, 0.88);
    const rim = new THREE.Mesh(rimGeo, this.trimMat);
    rim.position.set(0, 0.4, -0.15);
    this.chassis.add(rim);

    // warm seats
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.56), this.seatMat);
    seatBase.position.set(0, 0.47, -0.32);
    this.chassis.add(seatBase);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.14), this.seatBackMat);
    seatBack.position.set(0, 0.66, -0.58);
    seatBack.rotation.x = -0.12;
    this.chassis.add(seatBack);

    // steering wheel
    const wheelGeo = new THREE.TorusGeometry(0.18, 0.022, 6, 18);
    const steering = new THREE.Mesh(wheelGeo, this.steeringMat);
    steering.position.set(-0.34, 0.66, 0.02);
    steering.rotation.x = -0.6;
    this.chassis.add(steering);
  }

  private buildWheels(): void {
    const wheelPositions = [
      [-1, 1],
      [1, 1],
      [-1, -1],
      [1, -1],
    ];
    for (const [side, front] of wheelPositions) {
      const steerPivot = new THREE.Group();
      const x = side * 0.98;
      const z = front * 1.15;
      steerPivot.position.set(x, -0.42, z);
      this.chassis.add(steerPivot);

      const spin = new THREE.Group();
      steerPivot.add(spin);

      const tireGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 18);
      tireGeo.rotateZ(Math.PI / 2);
      const tire = new THREE.Mesh(tireGeo, this.tireMat);
      spin.add(tire);

      const hubGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.31, 12);
      hubGeo.rotateZ(Math.PI / 2);
      const hub = new THREE.Mesh(hubGeo, this.trimMat);
      spin.add(hub);

      // cream fender over each wheel
      const fenderGeo = new THREE.TorusGeometry(0.45, 0.055, 5, 14, Math.PI);
      fenderGeo.rotateY(Math.PI / 2);
      fenderGeo.rotateZ(Math.PI / 2);
      const fender = new THREE.Mesh(fenderGeo, this.bodyDarkMat);
      fender.position.set(side * 0.02, 0.0, 0);
      steerPivot.add(fender);

      this.wheels.push({
        steerPivot,
        spinGroup: spin,
        side,
        baseX: x,
        baseY: -0.42,
        baseZ: z,
      });
    }
  }

  private buildRear(): void {
    // stern deck plate
    const plate = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.4), this.bodyDarkMat);
    plate.position.set(0, 0.4, -1.15);
    this.chassis.add(plate);

    // brass propeller, three blades on a Z-axis hub
    this.propeller.position.set(0, 0.0, -1.82);
    this.chassis.add(this.propeller);
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), this.trimMat);
    this.propeller.add(hub);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.6, 0.045), this.trimMat);
      blade.position.y = 0.24;
      blade.geometry.translate(0, 0.15, 0);
      blade.rotation.z = (i / 3) * Math.PI * 2;
      this.propeller.add(blade);
    }

    // rudder
    this.rudderPivot.position.set(0, 0.14, -1.55);
    this.chassis.add(this.rudderPivot);
    const rudderGeo = new THREE.BoxGeometry(0.055, 0.58, 0.5);
    const rudder = new THREE.Mesh(rudderGeo, this.accentMat);
    rudder.position.set(0, 0.1, -0.32);
    this.rudderPivot.add(rudder);
    const rudderTrim = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.52), this.trimMat);
    rudderTrim.position.set(0, 0.39, -0.32);
    this.rudderPivot.add(rudderTrim);

    // exhaust pipe
    const exhaustGeo = new THREE.CylinderGeometry(0.055, 0.07, 0.55, 8);
    const exhaust = new THREE.Mesh(exhaustGeo, this.trimMat);
    exhaust.position.set(0.58, 0.15, -0.75);
    exhaust.rotation.x = 0.2;
    this.chassis.add(exhaust);
  }

  private buildRoof(): void {
    const railMat = this.trimMat;
    for (const x of [-0.55, 0.55]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.25, 6), railMat);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(x, 0.98, -0.5);
      this.chassis.add(rail);
    }
    for (const z of [-1.08, 0.05]) {
      const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.15, 6), railMat);
      cross.rotation.z = Math.PI / 2;
      cross.position.set(0, 0.98, z);
      this.chassis.add(cross);
    }

    // little lemon flag
    this.flagPivot.position.set(0.55, 1.0, -1.08);
    this.chassis.add(this.flagPivot);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.85, 6), railMat);
    pole.position.y = 0.42;
    this.flagPivot.add(pole);

    const flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0.6, 0, 0.44, 0.48, 0, 0, 0.35, 0], 3),
    );
    flagGeo.computeVertexNormals();
    const flag = new THREE.Mesh(flagGeo, this.flagMat);
    this.flagPivot.add(flag);
  }

  /**
   * Foldable cream-canvas glider wings: compact rolls on the roof rack at
   * rest, a 6.2 m curved double wing in flight.
   */
  private buildGliderWing(): void {
    this.gliderGroup.name = 'GliderWingGroup';
    this.gliderGroup.position.set(0, 1.02, 0.08);
    this.chassis.add(this.gliderGroup);

    const spanSegments = 14;
    const chordSegments = 4;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const cream = new THREE.Color(0xfff8ea);
    const red = new THREE.Color(0xd9534a);
    const brass = new THREE.Color(0xd9a74a);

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
      { rimScale: 1.25 },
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
    const strut = new THREE.CylinderGeometry(0.018, 0.018, 1.7, 5);
    euler.set(0, 0, 1.18);
    quat.setFromEuler(euler);
    offset.set(0.95, -0.3, -0.05);
    matrix.compose(offset, quat, one);
    strut.applyMatrix4(matrix);
    tintGeometry(strut, brass);
    const strut2 = new THREE.CylinderGeometry(0.015, 0.015, 1.1, 5);
    euler.set(0.6, 0, 0.9);
    quat.setFromEuler(euler);
    offset.set(0.55, -0.22, 0.3);
    matrix.compose(offset, quat, one);
    strut2.applyMatrix4(matrix);
    tintGeometry(strut2, brass);
    const rightWingGeo = mergeGeometries([wingGeo, strut, strut2], false) as THREE.BufferGeometry;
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
      if (side < 0) {
        this.trailMatA = trailMat;
      } else {
        this.trailMatB = trailMat;
      }
      const trail = new THREE.Mesh(trailGeo, trailMat);
      trail.visible = false;
      trail.frustumCulled = false;
      wing.add(trail);
      this.wingtipTrails.push(trail);
      this.gliderWingPivots.push(pivot);
    }

    // folded canvas rolls and red leather straps (one merged draw call)
    const rollMat = makeToonVertexMaterial(makeToonGradient());
    const builder = new ColoredMeshBuilder();
    for (const side of [-1, 1]) {
      builder.add(new THREE.CylinderGeometry(0.13, 0.13, 1.18, 9), 0xfff8ea, side * 0.62, 0.05, -0.32, Math.PI / 2, 0, 0);
      builder.add(new THREE.TorusGeometry(0.135, 0.022, 5, 10), 0xd9534a, side * 0.62, 0.05, -0.66, Math.PI / 2, 0, 0);
      builder.add(new THREE.TorusGeometry(0.135, 0.022, 5, 10), 0xd9534a, side * 0.62, 0.05, -0.02, Math.PI / 2, 0, 0);
      builder.add(new THREE.CylinderGeometry(0.028, 0.028, 1.24, 5), 0xd9a74a, side * 0.62, 0.07, -0.32, Math.PI / 2, 0, 0);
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

  /**
   * v0.4 draw-call polish: every direct, non-animated chassis mesh is merged by
   * material. Wheels, propeller, rudder, flag, cargo and glider wings keep their
   * own groups so animation is untouched.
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
      this.chassis.add(mesh);
      if (geometries.length > 1) {
        for (const geometry of geometries) geometry.dispose();
      }
    }
  }

  private buildHeadlights(): void {
    const lampRingMat = this.trimMat;
    for (const x of [-0.55, 0.55]) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.14, 14), lampRingMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 0.36, 1.47);
      this.chassis.add(ring);

      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 10), this.headlightMaterial);
      lens.scale.z = 0.5;
      lens.position.set(x, 0.36, 1.53);
      this.chassis.add(lens);
    }

    for (const x of [-0.55, 0.55]) {
      const light = new THREE.SpotLight(0xffe9b8, 0, 36, 0.52, 0.65, 1.3);
      light.position.set(x, 0.45, 1.5);
      light.target.position.set(x * 1.4, 0.1, 12);
      this.chassis.add(light);
      this.chassis.add(light.target);
      this.spotlights.push(light);
    }
  }

  update(dt: number, state: VehicleState, lampStrength: number, boost: boolean): void {
    this.time += dt;
    this.root.position.set(state.position.x, state.position.y, state.position.z);
    this.root.rotation.y = state.heading;

    const bob = Math.sin(this.time * 2.2) * 0.012 + (state.mode === 'WATER_FLOAT' ? Math.sin(this.time * 1.7) * 0.02 : 0);
    const speedRatio = clamp(Math.abs(state.speed) / 24, 0, 1);
    const steerNorm = state.steerAngle / 0.5;
    const accelTilt = clamp(-state.longitudinalAccel * 0.012, -0.09, 0.09);
    const rollOffset = clamp(-steerNorm * speedRatio * 0.14, -0.18, 0.18);
    this.chassis.position.y = bob + state.suspensionDip;
    this.chassis.rotation.x =
      -state.pitch * 0.85 + accelTilt - state.beachAssist * 0.08;
    this.chassis.rotation.z =
      state.roll * 0.85 + rollOffset + Math.sin(this.time * 1.4) * 0.006;
    this.chassis.rotation.y = state.visualSlipYaw;

    // cargo spring: lags the chassis under acceleration and cornering
    const cargoPitchTarget = clamp(-state.longitudinalAccel * 0.014, -0.22, 0.22);
    const cargoRollTarget = clamp(-steerNorm * speedRatio * 0.2 + state.visualSlipYaw * 0.35, -0.3, 0.3);
    const spring = 1 - Math.exp(-7.5 * dt);
    this.cargoPitch += (cargoPitchTarget - this.cargoPitch) * spring;
    this.cargoRoll += (cargoRollTarget - this.cargoRoll) * spring;
    this.cargoMount.rotation.x = this.cargoPitch + Math.sin(this.time * 4.2) * 0.014;
    this.cargoMount.rotation.z = this.cargoRoll + Math.sin(this.time * 3.1 + 0.7) * 0.01;
    this.cargoMount.position.y = 1.07 + Math.sin(this.time * 2.6) * 0.01;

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

    const propSpeed = state.mode === 'WATER_FLOAT' ? 9 + Math.abs(state.speed) * 1.5 : state.mode === 'SHALLOW_WADE' ? 3 : 0;
    this.propeller.rotation.z += propSpeed * dt;
    this.rudderPivot.rotation.y = -state.steerAngle * (0.25 + state.amphibiousMorph * 0.65);

    this.flagPivot.rotation.y = Math.sin(this.time * 3.2) * 0.22;
    this.flagPivot.rotation.z = Math.sin(this.time * 2.4 + 1.0) * 0.06;

    const lamp = clamp(lampStrength, 0, 1);
    this.spotlights[0].intensity = lamp * 55;
    this.spotlights[1].intensity = lamp * 55;
    this.headlightMaterial.color.setRGB(0.55 + lamp * 0.45, 0.5 + lamp * 0.42, 0.35 + lamp * 0.25);
    if (boost || state.miniTurbo > 0) {
      this.chassis.position.y += Math.sin(this.time * 24) * 0.004;
    }
  }
}
