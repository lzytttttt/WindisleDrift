import * as THREE from 'three';
import { clamp } from '../core/utils';
import type { VehicleState } from '../core/types';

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
  return new THREE.MeshToonMaterial({ color, gradientMap });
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
  private wheels: WheelRig[] = [];
  private propeller = new THREE.Group();
  private rudderPivot = new THREE.Group();
  private flagPivot = new THREE.Group();
  private headlightMaterial = new THREE.MeshBasicMaterial({ color: 0xfff4c8 });
  private spotlights: THREE.SpotLight[] = [];
  private gradient = makeGradientMap();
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
    this.buildHeadlights();
    this.buildBlobShadow();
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
    const hull = new THREE.Mesh(hullGeo, toon(CREAM, this.gradient));
    hull.position.y = 0.02;
    this.chassis.add(hull);

    // deck
    const deckGeo = new THREE.CylinderGeometry(0.98, 1.02, 0.09, 28);
    deckGeo.scale(1.72, 1, 0.99);
    const deck = new THREE.Mesh(deckGeo, toon(CREAM_DARK, this.gradient));
    deck.position.y = 0.38;
    this.chassis.add(deck);

    // vermilion waistline, hugging the hull
    const stripeGeo = new THREE.TorusGeometry(1, 0.043, 6, 64);
    stripeGeo.rotateX(Math.PI / 2);
    stripeGeo.scale(1.725, 1, 0.995);
    const stripe = new THREE.Mesh(stripeGeo, toon(VERMILION, this.gradient));
    stripe.position.y = 0.15;
    this.chassis.add(stripe);

    // front rounded bonnet
    const bonnetGeo = new THREE.SphereGeometry(0.66, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
    bonnetGeo.scale(1.18, 0.6, 1.0);
    const bonnet = new THREE.Mesh(bonnetGeo, toon(CREAM, this.gradient));
    bonnet.position.set(0, 0.32, 1.0);
    this.chassis.add(bonnet);

    // brass bow bumper
    const bumperGeo = new THREE.CylinderGeometry(0.075, 0.075, 1.28, 10);
    bumperGeo.rotateZ(Math.PI / 2);
    const bumper = new THREE.Mesh(bumperGeo, toon(BRASS, this.gradient));
    bumper.position.set(0, 0.04, 1.6);
    this.chassis.add(bumper);
    for (const x of [-0.64, 0.64]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), toon(BRASS, this.gradient));
      cap.position.set(x, 0.04, 1.6);
      this.chassis.add(cap);
    }

    // rear bumper
    const rearBumperGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.1, 8);
    rearBumperGeo.rotateZ(Math.PI / 2);
    const rearBumper = new THREE.Mesh(rearBumperGeo, toon(BRASS, this.gradient));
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
    const rim = new THREE.Mesh(rimGeo, toon(BRASS, this.gradient));
    rim.position.set(0, 0.4, -0.15);
    this.chassis.add(rim);

    // warm seats
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.56), toon(0x8b5a3c, this.gradient));
    seatBase.position.set(0, 0.47, -0.32);
    this.chassis.add(seatBase);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.14), toon(0x9d6744, this.gradient));
    seatBack.position.set(0, 0.66, -0.58);
    seatBack.rotation.x = -0.12;
    this.chassis.add(seatBack);

    // steering wheel
    const wheelGeo = new THREE.TorusGeometry(0.18, 0.022, 6, 18);
    const steering = new THREE.Mesh(wheelGeo, toon(0x4f3b2e, this.gradient));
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
      const tire = new THREE.Mesh(tireGeo, toon(0x35302c, this.gradient));
      spin.add(tire);

      const hubGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.31, 12);
      hubGeo.rotateZ(Math.PI / 2);
      const hub = new THREE.Mesh(hubGeo, toon(BRASS, this.gradient));
      spin.add(hub);

      // cream fender over each wheel
      const fenderGeo = new THREE.TorusGeometry(0.45, 0.055, 5, 14, Math.PI);
      fenderGeo.rotateY(Math.PI / 2);
      fenderGeo.rotateZ(Math.PI / 2);
      const fender = new THREE.Mesh(fenderGeo, toon(CREAM_DARK, this.gradient));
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
    const plate = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.4), toon(CREAM_DARK, this.gradient));
    plate.position.set(0, 0.4, -1.15);
    this.chassis.add(plate);

    // brass propeller, three blades on a Z-axis hub
    this.propeller.position.set(0, 0.0, -1.82);
    this.chassis.add(this.propeller);
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), toon(BRASS, this.gradient));
    this.propeller.add(hub);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.6, 0.045), toon(BRASS, this.gradient));
      blade.position.y = 0.24;
      blade.geometry.translate(0, 0.15, 0);
      blade.rotation.z = (i / 3) * Math.PI * 2;
      this.propeller.add(blade);
    }

    // rudder
    this.rudderPivot.position.set(0, 0.14, -1.55);
    this.chassis.add(this.rudderPivot);
    const rudderGeo = new THREE.BoxGeometry(0.055, 0.58, 0.5);
    const rudder = new THREE.Mesh(rudderGeo, toon(VERMILION, this.gradient));
    rudder.position.set(0, 0.1, -0.32);
    this.rudderPivot.add(rudder);
    const rudderTrim = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.52), toon(BRASS, this.gradient));
    rudderTrim.position.set(0, 0.39, -0.32);
    this.rudderPivot.add(rudderTrim);

    // exhaust pipe
    const exhaustGeo = new THREE.CylinderGeometry(0.055, 0.07, 0.55, 8);
    const exhaust = new THREE.Mesh(exhaustGeo, toon(BRASS, this.gradient));
    exhaust.position.set(0.58, 0.15, -0.75);
    exhaust.rotation.x = 0.2;
    this.chassis.add(exhaust);
  }

  private buildRoof(): void {
    const railMat = toon(BRASS, this.gradient);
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
    const flagMat = new THREE.MeshBasicMaterial({ color: FLAG, side: THREE.DoubleSide });
    const flag = new THREE.Mesh(flagGeo, flagMat);
    this.flagPivot.add(flag);
  }

  private buildHeadlights(): void {
    const lampRingMat = toon(BRASS, this.gradient);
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

  private buildBlobShadow(): void {
    const geo = new THREE.CircleGeometry(1.45, 24);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x1b2a30,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    const blob = new THREE.Mesh(geo, mat);
    blob.scale.set(1.3, 1, 1);
    blob.position.y = -0.82;
    this.root.add(blob);
  }

  update(dt: number, state: VehicleState, lampStrength: number, boost: boolean): void {
    this.time += dt;
    this.root.position.set(state.position.x, state.position.y, state.position.z);
    this.root.rotation.y = state.heading;

    const bob = Math.sin(this.time * 2.2) * 0.012 + (state.mode === 'WATER_FLOAT' ? Math.sin(this.time * 1.7) * 0.02 : 0);
    const accelTilt = clamp(state.speed * 0.0035, -0.03, 0.03);
    this.chassis.position.y = bob;
    this.chassis.rotation.x = -state.pitch * 0.85 - accelTilt * (state.mode === 'LAND' ? 1 : 0.3);
    this.chassis.rotation.z = state.roll * 0.85 + Math.sin(this.time * 1.4) * 0.006;

    const morph = state.amphibiousMorph;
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
    if (boost) {
      this.chassis.position.y += Math.sin(this.time * 18) * 0.004;
    }
  }
}
