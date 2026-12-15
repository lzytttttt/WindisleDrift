import * as THREE from 'three';
import type { NPCId } from './NPCTypes';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import { patchGhibliToonMaterial } from '../shaders/ghibliToonPatch';

export interface NPCVisual {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  armPivot: THREE.Group;
  catTail?: THREE.Group;
  catGroup?: THREE.Group;
}

let sharedMaterial: THREE.MeshToonMaterial | null = null;

function material(): THREE.MeshToonMaterial {
  if (!sharedMaterial) {
    sharedMaterial = patchGhibliToonMaterial(
      makeToonVertexMaterial(makeToonGradient()),
      { rimScale: 1.25 },
    );
  }
  return sharedMaterial;
}

function addEyes(builder: ColoredMeshBuilder, y: number, z: number, spread = 0.16, size = 0.055): void {
  for (const side of [-1, 1]) {
    builder.add(new THREE.SphereGeometry(size, 7, 5), 0x2d2622, side * spread, y, z);
    builder.add(new THREE.SphereGeometry(size * 0.35, 5, 4), 0xffffff, side * spread + 0.018, y + 0.015, z + size * 0.75);
  }
}

function addSmile(builder: ColoredMeshBuilder, y: number, z: number, width = 0.12): void {
  builder.add(new THREE.BoxGeometry(width, 0.018, 0.018), 0x6b4235, 0, y, z, 0, 0, 0.08);
}

function addLimb(
  builder: ColoredMeshBuilder,
  color: number,
  from: [number, number, number],
  to: [number, number, number],
  r0: number,
  r1: number,
  seg = 7,
): void {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const dir = b.clone().sub(a);
  const len = dir.length() || 0.001;
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.divideScalar(len));
  const matrix = new THREE.Matrix4().compose(
    a.clone().add(b).multiplyScalar(0.5),
    q,
    new THREE.Vector3(1, 1, 1),
  );
  builder.addMatrix(new THREE.CylinderGeometry(r1, r0, len, seg), color, matrix);
}

/** Smooth surface-of-revolution body/skirt from [radius, y] pairs. */
function addLathe(
  builder: ColoredMeshBuilder,
  color: number,
  profile: readonly (readonly [number, number])[],
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
  segments = 14,
): void {
  const geo = new THREE.LatheGeometry(
    profile.map(([r, py]) => new THREE.Vector2(Math.max(0.001, r), py)),
    segments,
  );
  geo.computeVertexNormals();
  builder.add(geo, color, x, y, z, 0, 0, 0, sx, sy, sz);
}

function buildOkusu(): NPCVisual {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const headPivot = new THREE.Group();
  const armPivot = new THREE.Group();
  const body = new ColoredMeshBuilder();
  const head = new ColoredMeshBuilder();
  const arm = new ColoredMeshBuilder();

  // round grey-green belly and cream tummy
  body.add(new THREE.SphereGeometry(0.72, 16, 12), 0x7f9c8e, 0, 1.08, 0, 0, 0, 0, 1, 1.18, 0.92);
  body.add(new THREE.SphereGeometry(0.48, 12, 10), 0xf2ead4, 0, 1.0, 0.42, 0, 0, 0, 0.9, 1.12, 0.62);
  body.add(new THREE.SphereGeometry(0.28, 8, 6), 0x92ab9e, -0.46, 0.14, 0.18, 0, 0, 0, 1, 0.55, 1.2);
  body.add(new THREE.SphereGeometry(0.28, 8, 6), 0x92ab9e, 0.46, 0.14, 0.18, 0, 0, 0, 1, 0.55, 1.2);
  // grey forehead stripes
  body.add(new THREE.BoxGeometry(0.1, 0.38, 0.04), 0x627b70, -0.3, 1.55, 0.63, 0, 0, 0.08);
  body.add(new THREE.BoxGeometry(0.1, 0.28, 0.04), 0x627b70, 0.3, 1.58, 0.63, 0, 0, -0.08);

  // head sits on headPivot
  head.add(new THREE.SphereGeometry(0.46, 16, 12), 0x89a596, 0, 0, 0, 0, 0, 0, 1.02, 0.92, 0.94);
  head.add(new THREE.SphereGeometry(0.16, 8, 6), 0xf2ead4, 0, -0.16, 0.36, 0, 0, 0, 1.2, 0.85, 0.7);
  head.add(new THREE.SphereGeometry(0.055, 6, 4), 0x4d3a2c, 0, -0.1, 0.48);
  addEyes(head, 0.09, 0.37, 0.17, 0.065);
  addSmile(head, -0.17, 0.45, 0.15);
  // pointed ears
  for (const side of [-1, 1]) {
    head.add(new THREE.ConeGeometry(0.14, 0.34, 5), 0x7f9c8e, side * 0.34, 0.38, 0, 0, 0, -side * 0.5);
    head.add(new THREE.ConeGeometry(0.07, 0.18, 5), 0xe9cfc1, side * 0.33, 0.36, 0.035, 0, 0, -side * 0.5);
  }
  // big camphor leaf on the head
  head.add(new THREE.SphereGeometry(0.36, 8, 6), 0x4e8c4b, 0.04, 0.58, 0.02, 0.2, 0.3, 0.48, 1.65, 0.16, 0.95);
  head.add(new THREE.CylinderGeometry(0.018, 0.025, 0.38, 5), 0x3c6f41, 0.04, 0.67, 0.02, 0.4, 0, 0.1);

  // arm holds a little warm wooden lantern
  arm.add(new THREE.SphereGeometry(0.17, 8, 6), 0x7f9c8e, 0, -0.28, 0, 0, 0, 0, 0.72, 1.8, 0.72);
  arm.add(new THREE.CylinderGeometry(0.17, 0.2, 0.26, 6), 0x7a5638, 0, -0.68, 0.02);
  arm.add(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 6), 0xffd98a, 0, -0.68, 0.02);
  arm.add(new THREE.ConeGeometry(0.2, 0.12, 6), 0x62432c, 0, -0.53, 0.02);

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.93, 0);
  armPivot.position.set(0.72, 1.32, 0.05);
  root.add(bodyPivot, headPivot, armPivot);
  return { root, bodyPivot, headPivot, armPivot };
}

function buildAoi(): NPCVisual {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const headPivot = new THREE.Group();
  const armPivot = new THREE.Group();
  const body = new ColoredMeshBuilder();
  const head = new ColoredMeshBuilder();
  const arm = new ColoredMeshBuilder();

  // Lace-up boots and stockings.
  for (const side of [-1, 1]) {
    body.add(new THREE.CylinderGeometry(0.13, 0.115, 0.34, 9), 0xf6ead8, side * 0.15, 0.3, 0);
    body.add(new THREE.SphereGeometry(0.14, 9, 6), 0x8e5b3e, side * 0.15, 0.1, 0.06, 0, 0, 0, 0.9, 0.72, 1.5);
    body.add(new THREE.CylinderGeometry(0.14, 0.16, 0.2, 9), 0x8e5b3e, side * 0.15, 0.2, 0.0);
    body.add(new THREE.TorusGeometry(0.135, 0.025, 5, 10), 0x6f452e, side * 0.15, 0.29, 0, Math.PI / 2, 0, 0);
  }
  // Bell-shaped sunflower dress with layered petticoat hem.
  addLathe(
    body,
    0xf2c94c,
    [
      [0.22, 0.72],
      [0.32, 0.62],
      [0.48, 0.34],
      [0.58, 0.06],
      [0.62, 0.0],
      [0.56, 0.07],
    ],
    0,
    0,
    0,
    1,
    1,
    0.86,
    16,
  );
  addLathe(body, 0xe3b33e, [[0.5, 0.16], [0.61, 0.03], [0.63, 0.0]], 0, 0, 0, 1, 1, 0.86, 16);
  // white pinafore apron + golden sash ribbon
  addLathe(body, 0xfff8ea, [[0.25, 0.7], [0.34, 0.5], [0.45, 0.14], [0.47, 0.03]], 0, 0, 0.05, 0.82, 1, 0.92, 14);
  body.add(new THREE.CylinderGeometry(0.27, 0.31, 0.14, 14), 0xf7e6b8, 0, 1.05, 0, 0, 0, 0, 1, 1, 0.82);
  body.add(new THREE.TorusGeometry(0.275, 0.04, 6, 14), 0xd9534f, 0, 1.0, 0, Math.PI / 2, 0, 0);
  // big bow at the back
  for (const side of [-1, 1]) {
    body.add(new THREE.SphereGeometry(0.17, 8, 6), 0xd9534f, side * 0.18, 1.03, -0.29, 0, 0, side * 0.4, 1.15, 0.7, 0.4);
  }
  body.add(new THREE.SphereGeometry(0.09, 7, 5), 0xb8403a, 0, 1.03, -0.3);
  body.add(new THREE.BoxGeometry(0.1, 0.42, 0.03), 0xd9534f, -0.1, 0.8, -0.32, 0, 0, 0.2);
  body.add(new THREE.BoxGeometry(0.1, 0.42, 0.03), 0xd9534f, 0.1, 0.8, -0.32, 0, 0, -0.2);
  // bodice and puff sleeves
  body.add(new THREE.CylinderGeometry(0.23, 0.29, 0.46, 12), 0xf2c94c, 0, 1.23, 0, 0, 0, 0, 1, 1, 0.82);
  body.add(new THREE.SphereGeometry(0.19, 9, 7), 0xf7f1e3, 0, 1.4, 0.15, 0, 0, 0, 1.18, 0.46, 0.62);
  for (const side of [-1, 1]) {
    body.add(new THREE.SphereGeometry(0.15, 9, 7), 0xfff8ea, side * 0.3, 1.37, 0.02, 0, 0, 0, 1.0, 0.85, 0.9);
    body.add(new THREE.CylinderGeometry(0.135, 0.14, 0.08, 8), 0xd9534f, side * 0.3, 1.29, 0.02);
  }
  body.add(new THREE.CylinderGeometry(0.115, 0.13, 0.3, 9), 0xf6dcc3, 0, 1.56, 0);

  // head with bob hair, straw sun hat, red ribbon and freckled smile
  head.add(new THREE.SphereGeometry(0.29, 18, 14), 0xf8dfc5, 0, 0, 0, 0, 0, 0, 1, 0.97, 0.95);
  // back hair + bangs + side locks
  head.add(new THREE.SphereGeometry(0.32, 16, 12), 0x7b4b34, 0, 0.06, -0.07, 0, 0, 0, 1.03, 0.95, 1.02);
  for (const side of [-1, 1]) {
    head.add(new THREE.SphereGeometry(0.14, 9, 7), 0x854f36, side * 0.27, -0.1, 0.05, 0, 0, side * 0.15, 0.72, 1.55, 0.95);
    head.add(new THREE.ConeGeometry(0.13, 0.32, 6), 0x7b4b34, side * 0.23, -0.2, -0.08, 0.1, 0, side * 0.26);
  }
  head.add(new THREE.SphereGeometry(0.2, 10, 7), 0x7b4b34, -0.1, 0.19, 0.21, 0, 0, -0.35, 1.2, 0.55, 0.7);
  head.add(new THREE.SphereGeometry(0.16, 9, 6), 0x7b4b34, 0.16, 0.2, 0.2, 0, 0, 0.4, 1.15, 0.5, 0.7);
  // face
  addEyes(head, 0.01, 0.265, 0.105, 0.046);
  addSmile(head, -0.095, 0.275, 0.095);
  head.add(new THREE.SphereGeometry(0.022, 6, 4), 0xd76a62, 0, -0.065, 0.295);
  for (const side of [-1, 1]) {
    head.add(new THREE.SphereGeometry(0.055, 7, 5), 0xffb2a8, side * 0.175, -0.055, 0.205, 0, 0, 0, 1, 0.52, 0.5);
    for (const [fx, fy] of [
      [0.11, 0.02],
      [0.15, -0.005],
      [0.08, -0.02],
    ] as [number, number][]) {
      head.add(new THREE.SphereGeometry(0.012, 4, 3), 0xd29575, side * fx, fy - 0.02, 0.264);
    }
  }
  // wide woven sun hat with stitched brim, crown and red ribbon bow
  const brim = new THREE.CylinderGeometry(0.68, 0.72, 0.055, 20);
  head.add(brim, 0xe6c680, 0, 0.33, 0, 0, 0, 0.05, 1, 1, 1);
  head.add(new THREE.TorusGeometry(0.7, 0.032, 5, 22), 0xd4ad63, 0, 0.32, 0, Math.PI / 2, 0, 0.05);
  head.add(new THREE.CylinderGeometry(0.28, 0.38, 0.27, 16), 0xecd08f, 0, 0.47, 0, 0, 0, 0, 1, 1, 0.95);
  head.add(new THREE.SphereGeometry(0.28, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0xe6c680, 0, 0.6, 0, 0, 0, 0, 1, 0.35, 0.95);
  head.add(new THREE.TorusGeometry(0.335, 0.04, 6, 18), 0xd04b3f, 0, 0.365, 0, Math.PI / 2, 0, 0);
  for (const side of [-1, 1]) {
    head.add(new THREE.SphereGeometry(0.14, 8, 6), 0xd9534f, side * 0.24, 0.37, 0.27, 0, 0, side * 0.4, 1.15, 0.62, 0.45);
  }
  head.add(new THREE.SphereGeometry(0.07, 7, 5), 0xb8403a, 0, 0.37, 0.3);
  // small daisy tucked into the hat band
  head.add(new THREE.SphereGeometry(0.09, 7, 5), 0xfff8ea, 0.38, 0.39, 0.2);
  head.add(new THREE.SphereGeometry(0.045, 6, 4), 0xffd15c, 0.41, 0.4, 0.23);

  // arms cradling a wicker basket overflowing with summer flowers
  for (const side of [-1, 1]) {
    addLimb(arm, 0xf8dfc5, [side * 0.3, 0.3, 0.02], [side * 0.28, 0.06, 0.2], 0.075, 0.065, 8);
    arm.add(new THREE.SphereGeometry(0.085, 8, 6), 0xf8dfc5, side * 0.27, 0.02, 0.24);
    arm.add(new THREE.SphereGeometry(0.08, 7, 5), 0xfff8ea, side * 0.3, 0.26, 0.04);
  }
  addLathe(arm, 0xb78552, [[0.19, 0.0], [0.25, 0.1], [0.29, 0.3], [0.3, 0.36]], 0, 0.36, 0.26, 1, 1, 0.9, 14);
  for (const [ay, ar] of [
    [0.46, 0.305],
    [0.56, 0.31],
  ] as [number, number][]) {
    arm.add(new THREE.TorusGeometry(ar, 0.032, 5, 16), 0x8f633c, 0, ay, 0.26, Math.PI / 2, 0, 0, 1, 1, 0.9);
  }
  arm.add(new THREE.TorusGeometry(0.3, 0.035, 5, 16, Math.PI), 0x8f633c, 0, 0.66, 0.26, 0, 0, 0, 1, 1.2, 0.9);
  const flowers = [0xff8fab, 0xffd15c, 0xfff0f4, 0x9fd8ff, 0xc6a5e8];
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * Math.PI * 2;
    const r = 0.1 + (i % 3) * 0.07;
    const fx = Math.cos(a) * r;
    const fz = 0.26 + Math.sin(a) * r * 0.75;
    const fy = 0.7 + (i % 4) * 0.055;
    addLimb(arm, 0x4e8c4b, [fx * 0.6, 0.64, 0.26 + (fz - 0.26) * 0.6], [fx, fy, fz], 0.018, 0.014, 5);
    arm.add(new THREE.SphereGeometry(0.095, 7, 5), flowers[i % flowers.length], fx, fy + 0.03, fz, 0, 0, 0, 1, 0.7, 1);
    arm.add(new THREE.SphereGeometry(0.038, 6, 4), i % 2 ? 0xfff2c8 : 0xf2a23c, fx, fy + 0.075, fz + 0.01);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    arm.add(
      new THREE.SphereGeometry(0.11, 7, 5),
      0x5c9a58,
      Math.cos(a) * 0.21,
      0.66 + (i % 2) * 0.05,
      0.26 + Math.sin(a) * 0.17,
      0,
      a,
      0,
      1.1,
      0.36,
      0.8,
    );
  }

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.8, 0);
  // Basket rests at waist height so the bouquet never hides her face.
  armPivot.position.set(0, 0.98, 0.18);
  root.add(bodyPivot, headPivot, armPivot);
  return { root, bodyPivot, headPivot, armPivot };
}

function buildNami(): NPCVisual {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const headPivot = new THREE.Group();
  const armPivot = new THREE.Group();
  const body = new ColoredMeshBuilder();
  const head = new ColoredMeshBuilder();
  const arm = new ColoredMeshBuilder();

  // Low wooden fishing stool, crossed legs and woven straw sandals.
  body.add(new THREE.CylinderGeometry(0.36, 0.4, 0.1, 12), 0x8f6848, 0, 0.12, -0.05);
  for (const [lx, lz] of [
    [-0.28, -0.25],
    [0.28, -0.25],
    [-0.28, 0.2],
    [0.28, 0.2],
  ] as [number, number][]) {
    body.add(new THREE.CylinderGeometry(0.045, 0.055, 0.16, 6), 0x6f4f36, lx, 0.05, lz);
  }
  for (const side of [-1, 1]) {
    addLimb(body, 0x587f99, [side * 0.2, 0.32, 0.0], [side * 0.26, 0.26, 0.42], 0.18, 0.15, 9);
    addLimb(body, 0x587f99, [side * 0.26, 0.26, 0.42], [side * 0.15, 0.1, 0.62], 0.15, 0.125, 9);
    body.add(new THREE.SphereGeometry(0.11, 8, 6), 0xbf9562, side * 0.15, 0.065, 0.64, 0, 0, 0, 1.05, 0.55, 1.5);
    body.add(new THREE.TorusGeometry(0.105, 0.02, 4, 10), 0x8f6b44, side * 0.15, 0.11, 0.66, Math.PI / 2, 0, 0, 1, 1.4, 1);
  }
  // Layered haori jacket with cream collar and rope belt.
  addLathe(body, 0x6d9ab3, [[0.34, 0.22], [0.38, 0.34], [0.36, 0.62], [0.3, 0.84], [0.24, 0.94]], 0, 0.22, -0.02, 1, 1, 0.86, 14);
  for (const side of [-1, 1]) {
    body.add(new THREE.BoxGeometry(0.09, 0.62, 0.05), 0xf5ecd9, side * 0.09, 0.84, 0.285, 0.08, 0, side * 0.34);
  }
  body.add(new THREE.TorusGeometry(0.33, 0.045, 6, 14), 0xd9c293, 0, 0.62, -0.02, Math.PI / 2, 0, 0, 1, 1, 0.86);
  body.add(new THREE.CylinderGeometry(0.12, 0.14, 0.26, 9), 0xf1d6bb, 0, 1.18, -0.02);
  // little woven creel with two silver fish tails peeking out
  addLathe(body, 0xb98a56, [[0.13, 0], [0.19, 0.12], [0.21, 0.34], [0.19, 0.38]], 0.62, 0.0, 0.05, 1, 1, 1, 12);
  body.add(new THREE.TorusGeometry(0.2, 0.028, 5, 14), 0x8a643f, 0.62, 0.32, 0.05, Math.PI / 2, 0, 0);
  body.add(new THREE.TorusGeometry(0.2, 0.028, 5, 14), 0x8a643f, 0.62, 0.16, 0.05, Math.PI / 2, 0, 0);
  for (const [ox, tilt] of [
    [-0.06, -0.3],
    [0.05, 0.25],
  ] as [number, number][]) {
    body.add(new THREE.ConeGeometry(0.06, 0.25, 5), 0xa9c8d8, 0.62 + ox, 0.45, 0.05, 0.2, 0, tilt, 0.7, 1, 1.2);
  }

  // Weathered face with cheeks, nose, bushy brows, whiskers & beard.
  head.add(new THREE.SphereGeometry(0.29, 18, 14), 0xf1d4b4, 0, 0, 0, 0, 0, 0, 1, 0.98, 0.95);
  for (const side of [-1, 1]) {
    head.add(new THREE.SphereGeometry(0.085, 8, 6), 0xf1d4b4, side * 0.29, -0.01, 0, 0, 0, 0, 0.6, 0.95, 0.75);
    head.add(new THREE.SphereGeometry(0.06, 7, 5), 0xec9a80, side * 0.17, -0.07, 0.2, 0, 0, 0, 1, 0.6, 0.45);
    head.add(new THREE.BoxGeometry(0.13, 0.035, 0.045), 0xf6f3ec, side * 0.105, 0.115, 0.265, 0, 0, side * -0.18);
    head.add(new THREE.SphereGeometry(0.14, 8, 6), 0xd9d5cc, side * 0.25, 0.03, -0.04, 0, 0, 0, 0.7, 1.1, 1.0);
  }
  head.add(new THREE.SphereGeometry(0.065, 8, 6), 0xe8b99c, 0, -0.03, 0.3, 0, 0, 0, 0.9, 0.85, 0.95);
  addEyes(head, 0.02, 0.255, 0.105, 0.042);
  addSmile(head, -0.095, 0.265, 0.1);
  head.add(new THREE.SphereGeometry(0.075, 7, 5), 0xf8f5ee, -0.115, -0.115, 0.265, 0, 0, 0.25, 1.35, 0.5, 0.7);
  head.add(new THREE.SphereGeometry(0.075, 7, 5), 0xf8f5ee, 0.115, -0.115, 0.265, 0, 0, -0.25, 1.35, 0.5, 0.7);
  head.add(new THREE.ConeGeometry(0.19, 0.38, 8), 0xf8f5ee, 0, -0.33, 0.18, Math.PI, 0, 0);
  head.add(new THREE.SphereGeometry(0.15, 8, 6), 0xf8f5ee, 0, -0.2, 0.2, 0, 0, 0, 1.25, 0.7, 0.75);
  // wide conical straw kasa with brass finial and stitched rings
  addLathe(head, 0xd6b66c, [[0.7, 0.0], [0.66, 0.03], [0.35, 0.24], [0.08, 0.38], [0.02, 0.42]], 0, 0.22, 0, 1, 1, 1, 18);
  head.add(new THREE.TorusGeometry(0.52, 0.028, 5, 20), 0xbe9a52, 0, 0.3, 0, Math.PI / 2, 0, 0);
  head.add(new THREE.TorusGeometry(0.69, 0.032, 5, 20), 0xbe9a52, 0, 0.225, 0, Math.PI / 2, 0, 0);
  head.add(new THREE.SphereGeometry(0.05, 7, 5), 0xd9a74a, 0, 0.66, 0);
  for (const side of [-1, 1]) {
    addLimb(head, 0x8f6b44, [side * 0.24, 0.26, 0.0], [side * 0.15, -0.25, 0.16], 0.015, 0.015, 4);
  }

  // Sleeves and hands gripping a bamboo rod with brass reel + float.
  for (const side of [-1, 1]) {
    arm.add(new THREE.SphereGeometry(0.14, 9, 7), 0x6d9ab3, side * 0.25, 0.02, 0.04, 0, 0, side * 0.2, 1.0, 1.15, 0.95);
    addLimb(arm, 0x6d9ab3, [side * 0.28, 0.0, 0.06], [side * 0.14, -0.12, 0.28], 0.1, 0.085, 7);
    arm.add(new THREE.SphereGeometry(0.08, 7, 5), 0xf1d6bb, side * 0.12, -0.14, 0.32);
  }
  addLimb(arm, 0x9b7a4a, [-0.06, -0.36, 0.16], [0.2, 1.55, 1.0], 0.032, 0.016, 6);
  arm.add(new THREE.CylinderGeometry(0.06, 0.06, 0.07, 10), 0xd9a74a, 0.04, 0.1, 0.42, 0.6, 0, 0);
  arm.add(new THREE.TorusGeometry(0.065, 0.015, 5, 10), 0x8d6a32, 0.04, 0.1, 0.42, 0.6 + Math.PI / 2, 0, 0);
  arm.add(new THREE.SphereGeometry(0.05, 7, 5), 0xe05a47, 0.19, 1.46, 0.94);
  arm.add(new THREE.SphereGeometry(0.045, 7, 5), 0xfffaf0, 0.19, 1.5, 0.96);

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.46, 0);
  armPivot.position.set(0.12, 1.02, 0.14);
  root.add(bodyPivot, headPivot, armPivot);
  return { root, bodyPivot, headPivot, armPivot };
}

function buildShiro(): NPCVisual {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const headPivot = new THREE.Group();
  const armPivot = new THREE.Group();
  const body = new ColoredMeshBuilder();
  const head = new ColoredMeshBuilder();
  const arm = new ColoredMeshBuilder();

  // Leather walking boots, ribbed socks and a long navy naturalist coat.
  for (const side of [-1, 1]) {
    body.add(new THREE.CylinderGeometry(0.125, 0.115, 0.3, 9), 0xd9d2c4, side * 0.16, 0.38, 0);
    body.add(new THREE.SphereGeometry(0.14, 9, 6), 0x5a4132, side * 0.16, 0.11, 0.05, 0, 0, 0, 0.95, 0.72, 1.5);
    body.add(new THREE.CylinderGeometry(0.13, 0.145, 0.22, 9), 0x5a4132, side * 0.16, 0.23, 0);
  }
  addLathe(body, 0x355d83, [[0.46, 0.04], [0.48, 0.18], [0.4, 0.62], [0.34, 1.0], [0.29, 1.1]], 0, 0.36, 0, 1, 1, 0.84, 14);
  // coat front flare, lapels, brass buttons and a cream scarf
  body.add(new THREE.CylinderGeometry(0.24, 0.3, 0.14, 14), 0xf2e5cd, 0, 1.43, 0.01, 0, 0, 0, 1, 1, 0.88);
  for (const side of [-1, 1]) {
    body.add(new THREE.BoxGeometry(0.11, 0.46, 0.05), 0x2c4d6e, side * 0.11, 1.22, 0.29, 0.06, 0, side * 0.3);
    body.add(new THREE.BoxGeometry(0.14, 0.44, 0.05), 0x2a4967, side * 0.2, 0.75, 0.3, 0, 0, side * 0.05);
  }
  for (const by of [1.12, 0.92, 0.72]) {
    body.add(new THREE.SphereGeometry(0.036, 7, 5), 0xd9a74a, 0.02, by, 0.355);
  }
  body.add(new THREE.TorusGeometry(0.345, 0.045, 5, 14), 0x4a3529, 0, 0.86, 0, Math.PI / 2, 0, 0, 1, 1, 0.86);
  body.add(new THREE.BoxGeometry(0.12, 0.1, 0.05), 0xd9a74a, 0, 0.86, 0.33);
  // red scarf tail fluttering on the breeze
  body.add(new THREE.BoxGeometry(0.16, 0.5, 0.05), 0xc8403a, -0.3, 1.24, 0.14, 0.05, 0.25, 0.18);
  body.add(new THREE.BoxGeometry(0.12, 0.36, 0.05), 0xc8403a, 0.32, 1.28, 0.1, 0.05, -0.2, -0.24);
  // leather satchel slung across the coat
  addLimb(body, 0x76553b, [0.26, 1.45, 0.14], [-0.34, 0.8, 0.22], 0.04, 0.04, 6);
  body.add(new THREE.BoxGeometry(0.34, 0.28, 0.16), 0x7d5a3e, -0.38, 0.72, 0.16, 0, 0.3, 0.06);
  body.add(new THREE.BoxGeometry(0.35, 0.1, 0.17), 0x936c49, -0.38, 0.82, 0.16, 0, 0.3, 0.06);
  body.add(new THREE.SphereGeometry(0.035, 6, 5), 0xd9a74a, -0.36, 0.7, 0.25);
  // brass binoculars hanging at the chest
  for (const side of [-1, 1]) {
    body.add(new THREE.CylinderGeometry(0.07, 0.08, 0.2, 10), 0x9c6b33, side * 0.09, 1.18, 0.35, Math.PI / 2 - 0.2, 0, 0);
    body.add(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 10), 0xd9a74a, side * 0.09, 1.2, 0.45, Math.PI / 2 - 0.2, 0, 0);
  }
  addLimb(body, 0x5d412d, [-0.2, 1.4, 0.28], [-0.09, 1.24, 0.36], 0.015, 0.015, 4);
  addLimb(body, 0x5d412d, [0.2, 1.4, 0.28], [0.09, 1.24, 0.36], 0.015, 0.015, 4);
  body.add(new THREE.CylinderGeometry(0.14, 0.155, 0.28, 9), 0xf1d6bb, 0, 1.5, 0);

  // Brass telescope on a wooden tripod parked beside the observer.
  const tripodTop: [number, number, number] = [1.12, 1.52, 0.02];
  for (const [fx, fz] of [
    [0.86, 0.22],
    [1.38, 0.22],
    [1.12, -0.28],
  ] as [number, number][]) {
    addLimb(body, 0x5d4b39, tripodTop, [fx, 0.02, fz], 0.032, 0.026, 6);
  }
  body.add(new THREE.CylinderGeometry(0.075, 0.09, 0.16, 8), 0x4a3a2c, 1.12, 1.5, 0.02);
  addLimb(body, 0xb98a3f, [1.02, 1.48, -0.34], [1.24, 1.74, 0.4], 0.1, 0.14, 12);
  body.add(new THREE.CylinderGeometry(0.165, 0.14, 0.1, 12), 0xd9a74a, 1.25, 1.75, 0.44, Math.PI / 2 - 0.3, 0, 0);
  body.add(new THREE.CylinderGeometry(0.07, 0.09, 0.08, 10), 0x7d5a2d, 1.0, 1.47, -0.39, Math.PI / 2 - 0.3, 0, 0);

  // Friendly face, sideburns, spectacles and a jaunty field cap with red band.
  head.add(new THREE.SphereGeometry(0.29, 18, 14), 0xf3d8bc, 0, 0, 0, 0, 0, 0, 1, 0.98, 0.95);
  for (const side of [-1, 1]) {
    head.add(new THREE.SphereGeometry(0.085, 8, 6), 0xf3d8bc, side * 0.29, -0.01, 0, 0, 0, 0, 0.6, 0.95, 0.75);
    head.add(new THREE.SphereGeometry(0.13, 9, 7), 0x2e3a4a, side * 0.25, 0.04, -0.05, 0, 0, 0, 0.65, 1.15, 1.1);
    head.add(new THREE.SphereGeometry(0.055, 7, 5), 0xee9a82, side * 0.17, -0.07, 0.2, 0, 0, 0, 1, 0.55, 0.4);
    head.add(new THREE.TorusGeometry(0.075, 0.014, 5, 12), 0xd9a74a, side * 0.105, 0.03, 0.265);
    head.add(new THREE.SphereGeometry(0.02, 5, 4), 0x2d2622, side * 0.105, 0.03, 0.262);
    head.add(new THREE.SphereGeometry(0.018, 5, 4), 0xffffff, side * 0.105 + 0.012, 0.042, 0.278);
  }
  head.add(new THREE.BoxGeometry(0.075, 0.018, 0.02), 0xd9a74a, 0, 0.035, 0.275);
  addSmile(head, -0.09, 0.27, 0.095);
  head.add(new THREE.SphereGeometry(0.04, 6, 5), 0xe8bb9e, 0, -0.025, 0.295, 0, 0, 0, 0.85, 0.8, 0.9);
  // cap: flared crown + red band + curved peak
  addLathe(head, 0xeef1f2, [[0.31, 0.1], [0.36, 0.2], [0.35, 0.34], [0.26, 0.42], [0.04, 0.45]], 0, 0.12, -0.02, 1, 1, 1, 16);
  head.add(new THREE.TorusGeometry(0.315, 0.042, 6, 18), 0xc8403a, 0, 0.26, -0.02, Math.PI / 2, 0, 0);
  head.add(new THREE.SphereGeometry(0.24, 10, 6), 0x2e3a4a, 0, 0.25, 0.25, 0, 0, 0, 0.95, 0.2, 0.9);
  head.add(new THREE.SphereGeometry(0.065, 7, 5), 0xd9a74a, 0, 0.57, -0.02);

  // Raised arm holding a brass spyglass, other hand on the satchel strap.
  arm.add(new THREE.SphereGeometry(0.13, 9, 7), 0x355d83, 0, -0.04, 0, 0, 0, 0, 0.95, 1.1, 0.95);
  addLimb(arm, 0x355d83, [0, -0.06, 0], [0.18, -0.44, 0.22], 0.095, 0.08, 7);
  arm.add(new THREE.CylinderGeometry(0.075, 0.085, 0.1, 8), 0xf2e5cd, 0.17, -0.43, 0.21, 0.2, 0, -0.4);
  arm.add(new THREE.SphereGeometry(0.085, 8, 6), 0xf3d8bc, 0.22, -0.5, 0.27);
  addLimb(arm, 0xd9a74a, [0.22, -0.5, 0.27], [0.28, 0.24, 0.48], 0.045, 0.06, 10);
  arm.add(new THREE.CylinderGeometry(0.085, 0.085, 0.06, 10), 0x8b642c, 0.28, 0.25, 0.49, Math.PI / 2 - 0.25, 0, 0);

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.8, 0.02);
  armPivot.position.set(0.36, 1.2, 0.08);
  root.add(bodyPivot, headPivot, armPivot);
  return { root, bodyPivot, headPivot, armPivot };
}

function buildTomo(): NPCVisual {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const headPivot = new THREE.Group();
  const armPivot = new THREE.Group();
  const body = new ColoredMeshBuilder();
  const head = new ColoredMeshBuilder();
  const arm = new ColoredMeshBuilder();

  // Dark trousers, polished shoes and a warm brick-red station-master coat.
  for (const side of [-1, 1]) {
    body.add(new THREE.CylinderGeometry(0.14, 0.13, 0.46, 9), 0x3e4e5e, side * 0.17, 0.3, 0);
    body.add(new THREE.SphereGeometry(0.15, 9, 6), 0x2f2a28, side * 0.17, 0.1, 0.06, 0, 0, 0, 0.95, 0.68, 1.5);
    body.add(new THREE.CylinderGeometry(0.145, 0.16, 0.18, 9), 0x2f2a28, side * 0.17, 0.2, 0);
  }
  addLathe(body, 0xb8443c, [[0.46, 0.04], [0.47, 0.2], [0.4, 0.62], [0.33, 1.0], [0.28, 1.1]], 0, 0.34, 0, 1, 1, 0.84, 14);
  // double-breasted front, gold buttons, epaulettes and cream shirt collar
  body.add(new THREE.CylinderGeometry(0.23, 0.28, 0.14, 12), 0xf0d9c0, 0, 1.43, 0.01, 0, 0, 0, 1, 1, 0.86);
  for (const side of [-1, 1]) {
    body.add(new THREE.BoxGeometry(0.12, 0.48, 0.05), 0xa33c36, side * 0.115, 1.2, 0.285, 0.06, 0, side * 0.3);
    body.add(new THREE.BoxGeometry(0.14, 0.45, 0.05), 0xa33c36, side * 0.2, 0.74, 0.3, 0, 0, side * 0.04);
    body.add(new THREE.BoxGeometry(0.18, 0.055, 0.12), 0xd9a74a, side * 0.33, 1.48, 0.0, 0, 0, side * 0.18);
    for (const by of [1.26, 1.04, 0.82]) {
      body.add(new THREE.SphereGeometry(0.038, 7, 5), 0xf0c75e, side * 0.11, by, 0.34);
    }
  }
  body.add(new THREE.TorusGeometry(0.34, 0.05, 5, 14), 0x4a3529, 0, 0.88, 0, Math.PI / 2, 0, 0, 1, 1, 0.85);
  body.add(new THREE.BoxGeometry(0.14, 0.12, 0.055), 0xf0c75e, 0, 0.88, 0.33);
  // brass station-master pocket watch chain
  body.add(new THREE.TorusGeometry(0.12, 0.014, 5, 12, Math.PI), 0xf0c75e, 0.22, 1.02, 0.34, 0, 0, -0.3);
  body.add(new THREE.CylinderGeometry(0.14, 0.155, 0.28, 9), 0xf1d6bb, 0, 1.5, 0);

  // Round kind face, fluffy white brows, curled moustache & beard.
  head.add(new THREE.SphereGeometry(0.29, 18, 14), 0xf3d8bc, 0, 0, 0, 0, 0, 0, 1, 0.98, 0.95);
  for (const side of [-1, 1]) {
    head.add(new THREE.SphereGeometry(0.085, 8, 6), 0xf3d8bc, side * 0.29, -0.01, 0, 0, 0, 0, 0.6, 0.95, 0.75);
    head.add(new THREE.SphereGeometry(0.06, 7, 5), 0xee9a82, side * 0.17, -0.065, 0.2, 0, 0, 0, 1, 0.56, 0.42);
    head.add(new THREE.SphereGeometry(0.13, 9, 7), 0xe4e0d8, side * 0.25, 0.02, -0.05, 0, 0, 0, 0.65, 1.05, 1.05);
    head.add(new THREE.BoxGeometry(0.13, 0.04, 0.05), 0xf8f5ee, side * 0.105, 0.105, 0.26, 0, 0, side * -0.18);
    // curled moustache ends
    head.add(new THREE.SphereGeometry(0.07, 7, 5), 0xf8f5ee, side * 0.1, -0.105, 0.26, 0, 0, side * 0.3, 1.45, 0.5, 0.7);
    head.add(new THREE.SphereGeometry(0.045, 6, 5), 0xf8f5ee, side * 0.2, -0.085, 0.24, 0, 0, side * 0.7, 1.0, 0.8, 0.8);
  }
  head.add(new THREE.ConeGeometry(0.2, 0.4, 9), 0xf8f5ee, 0, -0.33, 0.17, Math.PI, 0, 0);
  head.add(new THREE.SphereGeometry(0.17, 9, 6), 0xf8f5ee, 0, -0.22, 0.19, 0, 0, 0, 1.25, 0.7, 0.8);
  head.add(new THREE.SphereGeometry(0.06, 8, 6), 0xe8bb9e, 0, -0.025, 0.295, 0, 0, 0, 0.9, 0.82, 0.95);
  addEyes(head, 0.01, 0.255, 0.105, 0.042);
  addSmile(head, -0.085, 0.265, 0.095);
  // navy sailor / conductor cap with cream trim, badge and visor
  addLathe(head, 0xf4f2ea, [[0.34, 0.16], [0.39, 0.24], [0.41, 0.31], [0.34, 0.38]], 0, 0.14, -0.01, 1, 1, 1, 18);
  head.add(new THREE.CylinderGeometry(0.27, 0.325, 0.17, 16), 0x2f4668, 0, 0.37, -0.01, 0, 0, 0, 1, 1, 0.95);
  head.add(new THREE.SphereGeometry(0.3, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0x2f4668, 0, 0.45, -0.01, 0, 0, 0, 1.1, 0.26, 1);
  head.add(new THREE.TorusGeometry(0.29, 0.03, 5, 18), 0xe4d5b4, 0, 0.285, -0.01, Math.PI / 2, 0, 0);
  head.add(new THREE.SphereGeometry(0.21, 10, 6), 0x243a58, 0, 0.28, 0.27, 0, 0, 0, 1.0, 0.16, 0.85);
  head.add(new THREE.SphereGeometry(0.075, 8, 6), 0xf0c75e, 0, 0.43, 0.31);
  head.add(new THREE.CylinderGeometry(0.04, 0.04, 0.025, 6), 0xc23e33, 0, 0.43, 0.385, Math.PI / 2, 0, 0);

  // Raised station-master arm holding a brass hand lantern.
  arm.add(new THREE.SphereGeometry(0.13, 9, 7), 0xb8443c, 0, -0.04, 0, 0, 0, 0, 0.95, 1.1, 0.95);
  addLimb(arm, 0xb8443c, [0, -0.06, 0], [0.16, -0.42, 0.2], 0.1, 0.085, 7);
  arm.add(new THREE.CylinderGeometry(0.08, 0.09, 0.1, 8), 0xf0d9c0, 0.15, -0.4, 0.19, 0.2, 0, -0.4);
  arm.add(new THREE.SphereGeometry(0.085, 8, 6), 0xf3d8bc, 0.2, -0.47, 0.25);
  addLimb(arm, 0x8d6a32, [0.2, -0.47, 0.25], [0.2, -0.6, 0.25], 0.018, 0.018, 5);
  arm.add(new THREE.CylinderGeometry(0.12, 0.15, 0.07, 8), 0xd9a74a, 0.2, -0.64, 0.25);
  arm.add(new THREE.CylinderGeometry(0.11, 0.12, 0.26, 8), 0xffdf9a, 0.2, -0.81, 0.25);
  arm.add(new THREE.CylinderGeometry(0.14, 0.13, 0.06, 8), 0xd9a74a, 0.2, -0.96, 0.25);
  arm.add(new THREE.ConeGeometry(0.15, 0.12, 8), 0x8d6a32, 0.2, -0.58, 0.25);

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.8, 0.02);
  armPivot.position.set(0.36, 1.19, 0.08);

  // Round orange tabby cat 小柑 sitting beside the keeper.
  const catTail = new THREE.Group();
  const catBuilder = new ColoredMeshBuilder();
  const cx = -0.94;
  catBuilder.add(new THREE.SphereGeometry(0.23, 12, 9), 0xe38c44, cx, 0.25, 0.26, 0, 0, 0, 1.05, 0.95, 1.38);
  catBuilder.add(new THREE.SphereGeometry(0.18, 10, 8), 0xf3ead8, cx, 0.22, 0.42, 0, 0, 0, 0.82, 0.85, 0.72);
  catBuilder.add(new THREE.SphereGeometry(0.19, 12, 9), 0xea964e, cx, 0.47, 0.5, 0, 0, 0, 1.08, 0.94, 0.96);
  // white muzzle, chest fluff and cheeky whiskers
  catBuilder.add(new THREE.SphereGeometry(0.085, 8, 6), 0xfbf5e8, cx, 0.41, 0.65, 0, 0, 0, 1.2, 0.72, 0.7);
  catBuilder.add(new THREE.SphereGeometry(0.03, 6, 5), 0xe58a7f, cx, 0.43, 0.72, 0, 0, 0, 1.2, 0.8, 0.7);
  for (const side of [-1, 1]) {
    // pointed ears with pink inner
    catBuilder.add(new THREE.ConeGeometry(0.068, 0.17, 5), 0xe38c44, cx + side * 0.115, 0.66, 0.48, 0, 0, -side * 0.2);
    catBuilder.add(new THREE.ConeGeometry(0.036, 0.1, 5), 0xf2b8a8, cx + side * 0.115, 0.66, 0.54, 0, 0, -side * 0.2);
    // big amber eyes with vertical pupils and catchlights
    catBuilder.add(new THREE.SphereGeometry(0.055, 8, 6), 0xf2d36b, cx + side * 0.085, 0.51, 0.635);
    catBuilder.add(new THREE.SphereGeometry(0.027, 6, 5), 0x2d2622, cx + side * 0.085, 0.51, 0.68, 0, 0, 0, 0.55, 1.25, 0.6);
    catBuilder.add(new THREE.SphereGeometry(0.013, 5, 4), 0xffffff, cx + side * 0.085 + 0.015, 0.535, 0.688);
    // whiskers
    for (const [wy, tilt] of [
      [0.42, 0.12],
      [0.39, -0.05],
      [0.36, -0.22],
    ] as [number, number][]) {
      addLimb(catBuilder, 0xfdf7ea, [cx + side * 0.08, 0.405, 0.68], [cx + side * 0.24, wy, 0.69], 0.008, 0.005, 4);
      void tilt;
    }
    // front paws with cream socks
    catBuilder.add(new THREE.CylinderGeometry(0.045, 0.05, 0.26, 7), 0xe38c44, cx + side * 0.11, 0.14, 0.51);
    catBuilder.add(new THREE.SphereGeometry(0.065, 7, 5), 0xfbf5e8, cx + side * 0.11, 0.055, 0.58, 0, 0, 0, 1.0, 0.65, 1.4);
  }
  // darker orange tabby stripes on the back and tail
  for (const [bz, tilt] of [
    [0.1, 0.1],
    [0.24, -0.05],
    [0.37, 0.08],
  ] as [number, number][]) {
    catBuilder.add(new THREE.SphereGeometry(0.08, 6, 4), 0xc87434, cx, 0.47, bz, 0, 0, tilt, 1.25, 0.3, 0.5);
  }
  // red collar with a little brass bell
  catBuilder.add(new THREE.TorusGeometry(0.145, 0.025, 6, 14), 0xd9534f, cx, 0.38, 0.51, 0.25, 0, 0);
  catBuilder.add(new THREE.SphereGeometry(0.048, 7, 6), 0xf0c75e, cx, 0.32, 0.64);
  const catMesh = catBuilder.build(material());
  const catGroup = new THREE.Group();
  if (catMesh) {
    catMesh.frustumCulled = false;
    catGroup.add(catMesh);
  }
  // separate curved tail mesh so it can wag happily
  const tailBuilder = new ColoredMeshBuilder();
  addLimb(tailBuilder, 0xe38c44, [0, 0, 0], [0.1, 0.14, -0.02], 0.055, 0.05, 6);
  addLimb(tailBuilder, 0xe38c44, [0.1, 0.14, -0.02], [0.14, 0.34, 0], 0.05, 0.045, 6);
  addLimb(tailBuilder, 0xf0a45e, [0.14, 0.34, 0], [0.08, 0.5, 0.03], 0.045, 0.035, 6);
  tailBuilder.add(new THREE.TorusGeometry(0.046, 0.017, 5, 9), 0xc87434, 0.125, 0.24, -0.01, 0, 0, -0.4);
  tailBuilder.add(new THREE.SphereGeometry(0.05, 6, 5), 0xf7b36a, 0.08, 0.51, 0.03);
  const tailMesh = tailBuilder.build(material());
  catTail.position.set(cx + 0.04, 0.17, 0.08);
  if (tailMesh) {
    tailMesh.frustumCulled = false;
    catTail.add(tailMesh);
  }
  catGroup.add(catTail);
  root.add(bodyPivot, headPivot, armPivot, catGroup);
  return { root, bodyPivot, headPivot, armPivot, catTail, catGroup };
}

// ------------------------------------------------ v1.3 town residents -------

function buildMugi(): NPCVisual {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const headPivot = new THREE.Group();
  const armPivot = new THREE.Group();
  const body = new ColoredMeshBuilder();
  const head = new ColoredMeshBuilder();
  const arm = new ColoredMeshBuilder();

  // Warm leather clogs and cream stockings.
  for (const side of [-1, 1]) {
    body.add(new THREE.CylinderGeometry(0.125, 0.115, 0.3, 9), 0xfff3e2, side * 0.15, 0.34, 0);
    body.add(new THREE.SphereGeometry(0.14, 9, 6), 0x8b583d, side * 0.15, 0.1, 0.06, 0, 0, 0, 0.95, 0.72, 1.5);
    body.add(new THREE.CylinderGeometry(0.135, 0.15, 0.16, 9), 0x8b583d, side * 0.15, 0.2, 0);
  }
  // Berry-rose dress with a cream pinafore apron.
  addLathe(body, 0xc96d5d, [[0.22, 0.72], [0.32, 0.6], [0.46, 0.32], [0.56, 0.05], [0.58, 0.0], [0.53, 0.06]], 0, 0, 0, 1, 1, 0.86, 16);
  addLathe(body, 0xfff4e4, [[0.24, 0.72], [0.33, 0.52], [0.43, 0.16], [0.45, 0.04]], 0, 0, 0.05, 0.8, 1, 0.92, 14);
  // apron bib + waist tie + pocket with wooden spoon
  body.add(new THREE.BoxGeometry(0.34, 0.36, 0.06), 0xfff4e4, 0, 1.22, 0.24, -0.06, 0, 0);
  body.add(new THREE.TorusGeometry(0.285, 0.04, 6, 14), 0xf0d8b8, 0, 1.02, 0, Math.PI / 2, 0, 0, 1, 1, 0.86);
  body.add(new THREE.BoxGeometry(0.2, 0.16, 0.04), 0xf7e7cf, 0, 0.62, 0.37, -0.1, 0, 0);
  addLimb(body, 0xb9824f, [0.08, 0.72, 0.38], [0.11, 0.98, 0.4], 0.02, 0.025, 5);
  body.add(new THREE.SphereGeometry(0.05, 7, 5), 0xd9a74a, 0.115, 1.02, 0.4);
  // bodice, puff sleeves, neckerchief
  body.add(new THREE.CylinderGeometry(0.23, 0.29, 0.44, 12), 0xc96d5d, 0, 1.24, 0, 0, 0, 0, 1, 1, 0.82);
  for (const side of [-1, 1]) {
    body.add(new THREE.SphereGeometry(0.15, 9, 7), 0xfff4e4, side * 0.3, 1.37, 0.02, 0, 0, 0, 1.0, 0.86, 0.9);
    body.add(new THREE.CylinderGeometry(0.13, 0.14, 0.07, 8), 0xc96d5d, side * 0.3, 1.29, 0.02);
  }
  body.add(new THREE.TorusGeometry(0.18, 0.045, 6, 12), 0xf6e5c8, 0, 1.47, 0.03, Math.PI / 2, 0, 0, 1, 1, 0.82);
  body.add(new THREE.CylinderGeometry(0.115, 0.13, 0.28, 9), 0xf5d6bb, 0, 1.56, 0);

  // Round rosy face, chestnut bun and towering white baker's toque.
  head.add(new THREE.SphereGeometry(0.29, 18, 14), 0xf8dcc2, 0, 0, 0, 0, 0, 0, 1, 0.98, 0.95);
  head.add(new THREE.SphereGeometry(0.32, 16, 12), 0x8a5338, 0, 0.07, -0.08, 0, 0, 0, 1.02, 0.94, 1.0);
  head.add(new THREE.SphereGeometry(0.17, 10, 8), 0x8a5338, 0.02, -0.18, -0.27, 0, 0, 0, 1.2, 0.9, 0.9);
  head.add(new THREE.SphereGeometry(0.2, 10, 7), 0x7e4a32, -0.08, 0.2, 0.21, 0, 0, -0.3, 1.15, 0.52, 0.7);
  head.add(new THREE.SphereGeometry(0.15, 9, 6), 0x8a5338, 0.17, 0.21, 0.19, 0, 0, 0.38, 1.1, 0.5, 0.7);
  for (const side of [-1, 1]) {
    head.add(new THREE.SphereGeometry(0.07, 8, 6), 0xf8dcc2, side * 0.28, -0.01, 0, 0, 0, 0, 0.62, 0.9, 0.75);
    head.add(new THREE.SphereGeometry(0.06, 7, 5), 0xffab9b, side * 0.17, -0.06, 0.2, 0, 0, 0, 1, 0.58, 0.45);
  }
  addEyes(head, 0.02, 0.26, 0.105, 0.045);
  addSmile(head, -0.09, 0.27, 0.1);
  head.add(new THREE.SphereGeometry(0.03, 6, 5), 0xdf8d80, 0, -0.05, 0.29);
  // toque: band + three puffy crown lobes + little flour dusting
  head.add(new THREE.CylinderGeometry(0.31, 0.29, 0.13, 16), 0xfffaf0, 0, 0.27, -0.01);
  head.add(new THREE.SphereGeometry(0.3, 12, 9), 0xfffdf7, 0, 0.45, -0.02, 0, 0, 0, 1.1, 0.62, 1.05);
  for (const [ox, oy, oz, rr] of [
    [-0.18, 0.5, 0.04, 0.2],
    [0.18, 0.51, 0.02, 0.2],
    [0, 0.58, -0.08, 0.23],
  ] as [number, number, number, number][]) {
    head.add(new THREE.SphereGeometry(rr, 9, 7), 0xfffdf7, ox, oy, oz);
  }
  head.add(new THREE.TorusGeometry(0.295, 0.025, 5, 16), 0xe5d8c4, 0, 0.22, -0.01, Math.PI / 2, 0, 0);

  // Arms cradling a wicker basket of baguettes and a round boule.
  for (const side of [-1, 1]) {
    addLimb(arm, 0xfff4e4, [side * 0.3, 0.28, 0.02], [side * 0.28, 0.04, 0.22], 0.075, 0.065, 8);
    arm.add(new THREE.SphereGeometry(0.08, 8, 6), 0xf8dcc2, side * 0.26, 0.0, 0.27);
  }
  addLathe(arm, 0xb78450, [[0.18, 0.0], [0.24, 0.1], [0.28, 0.3], [0.29, 0.38]], 0, 0.3, 0.27, 1, 1, 0.9, 14);
  arm.add(new THREE.TorusGeometry(0.29, 0.03, 5, 16), 0x8f633c, 0, 0.5, 0.27, Math.PI / 2, 0, 0);
  arm.add(new THREE.TorusGeometry(0.29, 0.03, 5, 16), 0x8f633c, 0, 0.62, 0.27, Math.PI / 2, 0, 0);
  arm.add(new THREE.TorusGeometry(0.285, 0.035, 5, 16, Math.PI), 0x8f633c, 0, 0.68, 0.27, 0, 0, 0, 1, 1, 0.9);
  // baguettes leaning out of the basket
  for (const [bx, tilt, len] of [
    [-0.1, -0.32, 0.58],
    [0.02, -0.12, 0.66],
    [0.13, 0.22, 0.52],
  ] as [number, number, number][]) {
    arm.add(new THREE.CapsuleGeometry(0.07, len, 4, 8), 0xdca052, bx, 0.8, 0.27, 0.08, 0, tilt);
    for (let k = -1; k <= 1; k++) {
      arm.add(new THREE.BoxGeometry(0.07, 0.018, 0.12), 0xf4cf8e, bx + Math.sin(tilt) * -k * 0.12, 0.8 + k * 0.12, 0.34, 0.1, 0, tilt);
    }
  }
  arm.add(new THREE.SphereGeometry(0.17, 10, 7), 0xd89a4a, -0.02, 0.69, 0.31, 0, 0, 0, 1.15, 0.72, 0.9);
  arm.add(new THREE.BoxGeometry(0.16, 0.02, 0.05), 0xf7dda8, -0.02, 0.78, 0.36, 0.2, 0, 0.25);
  arm.add(new THREE.BoxGeometry(0.14, 0.02, 0.05), 0xf7dda8, -0.02, 0.78, 0.36, 0.2, 0, -0.3);

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.8, 0);
  armPivot.position.set(0, 0.98, 0.18);
  root.add(bodyPivot, headPivot, armPivot);
  return { root, bodyPivot, headPivot, armPivot };
}

function buildGuyu(): NPCVisual {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const headPivot = new THREE.Group();
  const armPivot = new THREE.Group();
  const body = new ColoredMeshBuilder();
  const head = new ColoredMeshBuilder();
  const arm = new ColoredMeshBuilder();

  // Sturdy work boots, slate trousers and a rolled-sleeve linen shirt.
  for (const side of [-1, 1]) {
    body.add(new THREE.CylinderGeometry(0.135, 0.125, 0.42, 9), 0x4d5c6b, side * 0.16, 0.34, 0);
    body.add(new THREE.SphereGeometry(0.145, 9, 6), 0x5a4030, side * 0.16, 0.1, 0.06, 0, 0, 0, 0.95, 0.7, 1.5);
    body.add(new THREE.CylinderGeometry(0.14, 0.155, 0.16, 9), 0x5a4030, side * 0.16, 0.21, 0);
  }
  addLathe(body, 0xf0e3c8, [[0.4, 0.5], [0.42, 0.72], [0.37, 1.06], [0.31, 1.24]], 0, 0.1, 0, 1, 1, 0.84, 14);
  // Mustard waistcoat, brass buttons and a leather tool belt with pouches.
  addLathe(body, 0xc9963a, [[0.42, 0.56], [0.43, 0.74], [0.38, 1.06], [0.3, 1.22]], 0, 0.12, 0.01, 1, 1, 0.86, 14);
  body.add(new THREE.BoxGeometry(0.13, 0.5, 0.04), 0x8f6a2d, 0, 0.92, 0.34, 0.02, 0, 0);
  for (const by of [1.06, 0.92, 0.78]) {
    body.add(new THREE.SphereGeometry(0.032, 6, 5), 0xf0c75e, 0.05, by, 0.37);
  }
  body.add(new THREE.TorusGeometry(0.37, 0.055, 6, 14), 0x6e4a2f, 0, 0.62, 0, Math.PI / 2, 0, 0, 1, 1, 0.86);
  body.add(new THREE.BoxGeometry(0.13, 0.12, 0.06), 0xd9a74a, 0, 0.62, 0.35);
  for (const side of [-1, 1]) {
    body.add(new THREE.BoxGeometry(0.16, 0.2, 0.12), 0x7c5538, side * 0.33, 0.58, 0.16, 0, side * 0.4, 0);
    body.add(new THREE.BoxGeometry(0.17, 0.07, 0.13), 0x956843, side * 0.33, 0.67, 0.16, 0, side * 0.4, 0);
  }
  // tiny gear keychain + wrench stuck in belt
  body.add(new THREE.CylinderGeometry(0.055, 0.055, 0.035, 10), 0xd9a74a, -0.3, 0.5, 0.28, Math.PI / 2, 0, 0);
  addLimb(body, 0x9aa4ac, [0.3, 0.6, 0.25], [0.34, 0.95, 0.3], 0.025, 0.03, 6);
  body.add(new THREE.TorusGeometry(0.055, 0.022, 5, 10, Math.PI * 1.4), 0x9aa4ac, 0.345, 0.97, 0.3, 0.2, 0, 0.4);
  body.add(new THREE.CylinderGeometry(0.115, 0.13, 0.28, 9), 0xf1d4b8, 0, 1.52, 0);
  // rolled sleeves + neckerchief
  for (const side of [-1, 1]) {
    body.add(new THREE.SphereGeometry(0.16, 9, 7), 0xf0e3c8, side * 0.32, 1.34, 0.02, 0, 0, 0, 1.0, 0.9, 0.92);
    body.add(new THREE.CylinderGeometry(0.14, 0.15, 0.07, 9), 0xd8c8a8, side * 0.36, 1.25, 0.04, 0, 0, side * 0.4);
  }
  body.add(new THREE.TorusGeometry(0.18, 0.04, 6, 12), 0x7d4b3a, 0, 1.43, 0.03, Math.PI / 2, 0, 0, 1, 1, 0.82);

  // Friendly face with sideburns, round nose and a grey-brown flat cap.
  head.add(new THREE.SphereGeometry(0.29, 18, 14), 0xf3d6ba, 0, 0, 0, 0, 0, 0, 1, 0.98, 0.95);
  for (const side of [-1, 1]) {
    head.add(new THREE.SphereGeometry(0.08, 8, 6), 0xf3d6ba, side * 0.28, -0.01, 0, 0, 0, 0, 0.6, 0.95, 0.75);
    head.add(new THREE.SphereGeometry(0.12, 9, 7), 0x6f513d, side * 0.24, 0.04, -0.05, 0, 0, 0, 0.62, 1.05, 1.02);
    head.add(new THREE.SphereGeometry(0.055, 7, 5), 0xec9c84, side * 0.17, -0.06, 0.2, 0, 0, 0, 1, 0.55, 0.4);
    // little silver-rimmed goggles pushed up onto the cap
    head.add(new THREE.TorusGeometry(0.08, 0.016, 5, 12), 0xd9a74a, side * 0.12, 0.27, 0.27, -0.55, 0, 0);
  }
  addEyes(head, 0.02, 0.255, 0.105, 0.042);
  addSmile(head, -0.095, 0.26, 0.1);
  head.add(new THREE.SphereGeometry(0.055, 8, 6), 0xe8b89b, 0, -0.035, 0.3, 0, 0, 0, 0.9, 0.82, 0.95);
  head.add(new THREE.BoxGeometry(0.12, 0.025, 0.04), 0x6f513d, -0.105, 0.115, 0.265, 0, 0, -0.1);
  head.add(new THREE.BoxGeometry(0.12, 0.025, 0.04), 0x6f513d, 0.105, 0.115, 0.265, 0, 0, 0.1);
  // flat newsboy cap with front brim and button
  addLathe(head, 0x8b6b4c, [[0.33, 0.08], [0.38, 0.17], [0.36, 0.27], [0.24, 0.34], [0.03, 0.36]], 0, 0.14, -0.02, 1, 1, 1, 18);
  head.add(new THREE.SphereGeometry(0.27, 10, 6), 0x7a5c40, 0, 0.22, 0.24, 0, 0, 0, 0.95, 0.2, 0.85);
  head.add(new THREE.SphereGeometry(0.055, 7, 5), 0x6b4f36, 0, 0.5, -0.02);

  // Raised hands showing off a brass gear and a little wrench.
  arm.add(new THREE.SphereGeometry(0.14, 9, 7), 0xf0e3c8, 0, -0.04, 0, 0, 0, 0, 0.95, 1.05, 0.95);
  addLimb(arm, 0xf0e3c8, [0, -0.06, 0], [0.16, -0.38, 0.22], 0.095, 0.08, 7);
  arm.add(new THREE.SphereGeometry(0.085, 8, 6), 0xf3d6ba, 0.19, -0.44, 0.27);
  // brass gear: disc + hub + 8 teeth
  const gx = 0.2;
  const gy = -0.5;
  const gz = 0.36;
  arm.add(new THREE.CylinderGeometry(0.16, 0.16, 0.055, 16), 0xd9a74a, gx, gy, gz, Math.PI / 2 - 0.3, 0, 0);
  arm.add(new THREE.CylinderGeometry(0.055, 0.055, 0.08, 10), 0x8b642c, gx, gy, gz, Math.PI / 2 - 0.3, 0, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    arm.add(new THREE.BoxGeometry(0.06, 0.065, 0.05), 0xe6b85a, gx + Math.cos(a) * 0.185, gy + Math.sin(a) * 0.185, gz, 0, 0, a);
  }
  // second arm / hand holding a tiny oil can
  addLimb(arm, 0xf0e3c8, [-0.3, -0.1, 0.02], [-0.16, -0.38, 0.25], 0.085, 0.075, 7);
  arm.add(new THREE.SphereGeometry(0.075, 8, 6), 0xf3d6ba, -0.15, -0.43, 0.29);
  arm.add(new THREE.CylinderGeometry(0.07, 0.085, 0.16, 9), 0x6f8a7c, -0.16, -0.53, 0.3);
  arm.add(new THREE.ConeGeometry(0.045, 0.14, 8), 0xd9a74a, -0.21, -0.45, 0.31, 0, 0, 0.7);

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.8, 0);
  armPivot.position.set(0.3, 1.28, 0.12);
  root.add(bodyPivot, headPivot, armPivot);
  return { root, bodyPivot, headPivot, armPivot };
}

function buildQinghe(): NPCVisual {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const headPivot = new THREE.Group();
  const armPivot = new THREE.Group();
  const body = new ColoredMeshBuilder();
  const head = new ColoredMeshBuilder();
  const arm = new ColoredMeshBuilder();

  // Cream blouse, long deep-teal skirt and soft moss cardigan.
  for (const side of [-1, 1]) {
    body.add(new THREE.SphereGeometry(0.13, 9, 6), 0x7a5238, side * 0.14, 0.09, 0.06, 0, 0, 0, 0.9, 0.68, 1.45);
    body.add(new THREE.CylinderGeometry(0.12, 0.14, 0.16, 9), 0x7a5238, side * 0.14, 0.2, 0);
  }
  addLathe(body, 0x2f6b66, [[0.25, 0.9], [0.34, 0.7], [0.42, 0.36], [0.5, 0.06], [0.52, 0.0], [0.47, 0.07]], 0, 0, 0, 1, 1, 0.88, 16);
  addLathe(body, 0xf7ecd9, [[0.28, 0.56], [0.2, 0.86], [0.18, 1.2]], 0, 0, 0, 1, 1, 0.84, 14);
  // cardigan front panels, ribbed hem, wooden buttons
  for (const side of [-1, 1]) {
    body.add(new THREE.BoxGeometry(0.13, 0.58, 0.07), 0x4c7a58, side * 0.14, 1.16, 0.24, -0.05, 0, side * 0.08);
    body.add(new THREE.SphereGeometry(0.15, 9, 7), 0x4c7a58, side * 0.31, 1.35, 0.02, 0, 0, side * 0.1, 1.0, 0.95, 0.95);
  }
  for (const by of [1.3, 1.12, 0.94]) {
    body.add(new THREE.SphereGeometry(0.032, 6, 5), 0xc99a5b, 0.16, by, 0.31);
  }
  body.add(new THREE.TorusGeometry(0.31, 0.045, 6, 14), 0xe6d4b8, 0, 0.92, 0, Math.PI / 2, 0, 0, 1, 1, 0.86);
  // ink-blue sash with a small reader's satchel
  body.add(new THREE.BoxGeometry(0.16, 0.62, 0.05), 0x39536f, -0.16, 1.02, 0.28, 0.02, 0, 0.32);
  body.add(new THREE.BoxGeometry(0.3, 0.26, 0.12), 0x6e4e36, 0.34, 0.66, 0.1, 0, -0.4, 0);
  body.add(new THREE.BoxGeometry(0.31, 0.09, 0.13), 0x8d6845, 0.34, 0.76, 0.1, 0, -0.4, 0);
  body.add(new THREE.CylinderGeometry(0.11, 0.125, 0.26, 9), 0xf3d5ba, 0, 1.52, 0);

  // Gentle face, round brass spectacles, low bun with a wooden hairpin.
  head.add(new THREE.SphereGeometry(0.285, 18, 14), 0xf6d9bf, 0, 0, 0, 0, 0, 0, 1, 0.98, 0.95);
  head.add(new THREE.SphereGeometry(0.31, 16, 12), 0x3c2f2a, 0, 0.05, -0.07, 0, 0, 0, 1.02, 0.95, 1.0);
  head.add(new THREE.SphereGeometry(0.18, 10, 8), 0x3c2f2a, 0.03, -0.2, -0.26, 0, 0, 0, 1.25, 0.95, 0.9);
  head.add(new THREE.SphereGeometry(0.2, 10, 7), 0x352925, -0.06, 0.2, 0.21, 0, 0, -0.32, 1.1, 0.45, 0.65);
  head.add(new THREE.SphereGeometry(0.15, 9, 6), 0x3c2f2a, 0.33, -0.12, 0.06, 0, 0, 0.2, 0.5, 1.3, 0.7);
  head.add(new THREE.SphereGeometry(0.14, 9, 6), 0x3c2f2a, -0.32, -0.12, 0.06, 0, 0, -0.2, 0.5, 1.3, 0.7);
  addLimb(head, 0xb9824f, [-0.35, -0.05, -0.12], [0.12, 0.24, -0.24], 0.018, 0.014, 5);
  head.add(new THREE.SphereGeometry(0.04, 6, 5), 0xffd15c, -0.37, -0.07, -0.11);
  for (const side of [-1, 1]) {
    head.add(new THREE.SphereGeometry(0.07, 8, 6), 0xf6d9bf, side * 0.28, -0.01, 0, 0, 0, 0, 0.6, 0.9, 0.75);
    head.add(new THREE.SphereGeometry(0.055, 7, 5), 0xf3a99d, side * 0.17, -0.07, 0.2, 0, 0, 0, 1, 0.55, 0.4);
    head.add(new THREE.TorusGeometry(0.085, 0.016, 5, 14), 0xc18a3e, side * 0.11, 0.02, 0.28);
  }
  head.add(new THREE.BoxGeometry(0.07, 0.018, 0.02), 0xc18a3e, 0, 0.025, 0.29);
  addEyes(head, 0.02, 0.25, 0.09, 0.04);
  addSmile(head, -0.095, 0.265, 0.09);
  head.add(new THREE.SphereGeometry(0.024, 6, 5), 0xd78578, 0, -0.06, 0.285);

  // Arms hugging a stack of books with pressed wildflowers peeking out.
  for (const side of [-1, 1]) {
    addLimb(arm, 0x4c7a58, [side * 0.27, 0.26, 0.02], [side * 0.25, 0.02, 0.24], 0.075, 0.065, 8);
    arm.add(new THREE.SphereGeometry(0.08, 8, 6), 0xf6d9bf, side * 0.24, -0.02, 0.29);
    arm.add(new THREE.CylinderGeometry(0.085, 0.09, 0.07, 8), 0xeadfc9, side * 0.25, 0.04, 0.22, 0.5, 0, 0);
  }
  // three stacked books with distinguishable covers and page edges
  const books: [number, number, number, number, number][] = [
    [0.58, 0.12, 0.38, 0xd9534f, 0.38],
    [0.54, 0.11, 0.36, 0x4f7fae, 0.45],
    [0.5, 0.1, 0.34, 0xd9a74a, 0.52],
  ];
  for (const [bw, bh, bd, color, by] of books) {
    arm.add(new THREE.BoxGeometry(bw, bh, bd), color, 0, by, 0.28, 0, 0, 0.02);
    arm.add(new THREE.BoxGeometry(bw - 0.04, bh - 0.045, bd + 0.01), 0xfff8e8, 0, by, 0.285, 0, 0, 0.02);
    arm.add(new THREE.BoxGeometry(0.035, bh, bd), 0xfff3db, bw * 0.5 - 0.02, by, 0.28, 0, 0, 0.02);
  }
  // pressed dried flowers tucked between the pages
  const stems: [number, number][] = [
    [0.06, 0.95],
    [-0.04, 1.02],
    [0.01, 0.88],
  ];
  for (const [fx, fy] of stems) {
    addLimb(arm, 0x6f9554, [0.12, 0.6, 0.26], [0.12 + fx, fy, 0.25], 0.014, 0.01, 4);
    arm.add(new THREE.SphereGeometry(0.07, 7, 5), 0xffc2cf, 0.12 + fx, fy + 0.025, 0.25, 0, 0, 0, 1, 0.6, 1);
    arm.add(new THREE.SphereGeometry(0.03, 5, 4), 0xffe08a, 0.12 + fx, fy + 0.06, 0.26);
  }

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.8, 0);
  armPivot.position.set(0, 0.96, 0.2);
  root.add(bodyPivot, headPivot, armPivot);
  return { root, bodyPivot, headPivot, armPivot };
}

function buildDoudou(): NPCVisual {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const headPivot = new THREE.Group();
  const armPivot = new THREE.Group();
  const body = new ColoredMeshBuilder();
  const head = new ColoredMeshBuilder();
  const arm = new ColoredMeshBuilder();

  // Short, energetic apprentice postman: ankle boots, olive shorts, cream shirt.
  for (const side of [-1, 1]) {
    body.add(new THREE.CylinderGeometry(0.115, 0.105, 0.26, 9), 0xf5e6cf, side * 0.14, 0.36, 0);
    body.add(new THREE.SphereGeometry(0.125, 9, 6), 0x6f4a32, side * 0.14, 0.08, 0.05, 0, 0, 0, 0.95, 0.72, 1.45);
    body.add(new THREE.CylinderGeometry(0.115, 0.13, 0.16, 9), 0x6f4a32, side * 0.14, 0.19, 0);
    // shorts leg
    body.add(new THREE.CylinderGeometry(0.16, 0.175, 0.24, 10), 0x6f8150, side * 0.15, 0.55, 0);
  }
  addLathe(body, 0x6f8150, [[0.3, 0.68], [0.33, 0.78], [0.3, 0.86]], 0, 0, 0, 1, 1, 0.84, 14);
  // cream shirt + leather suspenders + red neckerchief
  addLathe(body, 0xf7ecd7, [[0.28, 0.8], [0.29, 0.98], [0.26, 1.15], [0.19, 1.25]], 0, 0, 0, 1, 1, 0.82, 14);
  for (const side of [-1, 1]) {
    body.add(new THREE.BoxGeometry(0.055, 0.4, 0.05), 0x7a5638, side * 0.13, 1.02, 0.235, 0.06, 0, side * 0.1);
    body.add(new THREE.SphereGeometry(0.028, 6, 5), 0xd9a74a, side * 0.13, 1.18, 0.27);
    body.add(new THREE.SphereGeometry(0.135, 9, 7), 0xf7ecd7, side * 0.27, 1.18, 0.01, 0, 0, side * 0.1, 1.0, 0.9, 0.9);
  }
  body.add(new THREE.TorusGeometry(0.155, 0.04, 6, 12), 0xd9534f, 0, 1.27, 0.02, Math.PI / 2, 0, 0, 1, 1, 0.84);
  body.add(new THREE.ConeGeometry(0.1, 0.22, 5), 0xc8403a, 0.05, 1.16, 0.25, 0.2, 0, 0.25);
  body.add(new THREE.CylinderGeometry(0.095, 0.105, 0.22, 9), 0xf3d5ba, 0, 1.34, 0);
  // oversized leather mail satchel slung across the body with letters peeking out
  addLimb(body, 0x7c5538, [0.24, 1.24, 0.14], [-0.3, 0.72, 0.24], 0.04, 0.04, 6);
  body.add(new THREE.BoxGeometry(0.4, 0.32, 0.17), 0x9a6b42, 0.34, 0.74, 0.08, 0, -0.35, 0.08);
  body.add(new THREE.BoxGeometry(0.41, 0.11, 0.18), 0xb07c4f, 0.34, 0.86, 0.08, 0, -0.35, 0.08);
  body.add(new THREE.SphereGeometry(0.035, 6, 5), 0xf0c75e, 0.34, 0.76, 0.2);
  body.add(new THREE.BoxGeometry(0.22, 0.02, 0.15), 0xfff6e2, 0.36, 0.92, 0.1, 0.1, -0.35, 0.3);
  body.add(new THREE.BoxGeometry(0.18, 0.02, 0.13), 0xfff6e2, 0.32, 0.94, 0.07, -0.1, -0.2, -0.5);

  // Big bright eyes, messy chestnut hair and an oversized teal postal cap.
  head.add(new THREE.SphereGeometry(0.295, 18, 14), 0xf8ddc5, 0, 0, 0, 0, 0, 0, 1, 0.98, 0.96);
  head.add(new THREE.SphereGeometry(0.32, 16, 12), 0x7a4a30, 0, 0.06, -0.07, 0, 0, 0, 1.02, 0.94, 1.0);
  for (const [hx, hy, hz, hr] of [
    [-0.18, 0.28, 0.2, 0.15],
    [0.02, 0.32, 0.22, 0.16],
    [0.2, 0.27, 0.18, 0.14],
  ] as [number, number, number, number][]) {
    head.add(new THREE.SphereGeometry(hr, 8, 6), 0x7a4a30, hx, hy, hz, 0, 0, 0, 1.1, 0.55, 0.75);
  }
  for (const side of [-1, 1]) {
    head.add(new THREE.SphereGeometry(0.075, 8, 6), 0xf8ddc5, side * 0.285, -0.01, 0, 0, 0, 0, 0.6, 0.9, 0.75);
    head.add(new THREE.SphereGeometry(0.065, 7, 5), 0xffab9b, side * 0.18, -0.065, 0.2, 0, 0, 0, 1, 0.6, 0.45);
  }
  addEyes(head, 0.02, 0.265, 0.11, 0.055);
  addSmile(head, -0.095, 0.27, 0.11);
  head.add(new THREE.SphereGeometry(0.05, 7, 5), 0xe8b89b, 0, -0.04, 0.3, 0, 0, 0, 0.85, 0.8, 0.9);
  // little gap-toothed grin accent
  head.add(new THREE.BoxGeometry(0.028, 0.028, 0.02), 0xfffaf0, 0, -0.087, 0.305);
  // postal cap: teal crown, cream band, brass envelope badge, visor
  addLathe(head, 0x2f6f86, [[0.32, 0.14], [0.38, 0.25], [0.36, 0.37], [0.25, 0.44], [0.04, 0.46]], 0, 0.12, -0.02, 1, 1, 1, 18);
  head.add(new THREE.TorusGeometry(0.325, 0.04, 6, 18), 0xf2e2c2, 0, 0.28, -0.02, Math.PI / 2, 0, 0);
  head.add(new THREE.SphereGeometry(0.24, 10, 6), 0x22556b, 0, 0.26, 0.25, 0, 0, 0, 0.95, 0.18, 0.85);
  head.add(new THREE.BoxGeometry(0.12, 0.09, 0.03), 0xf0c75e, 0, 0.42, 0.3, -0.35, 0, 0);
  head.add(new THREE.BoxGeometry(0.075, 0.012, 0.035), 0x8b642c, 0, 0.425, 0.32, -0.35, 0, 0.55);

  // Raised arm waving a sealed letter, other hand gripping the satchel strap.
  arm.add(new THREE.SphereGeometry(0.13, 9, 7), 0xf7ecd7, 0, -0.04, 0, 0, 0, 0, 0.95, 1.05, 0.95);
  addLimb(arm, 0xf7ecd7, [0, -0.06, 0], [0.16, 0.3, 0.2], 0.085, 0.07, 7);
  arm.add(new THREE.SphereGeometry(0.08, 8, 6), 0xf8ddc5, 0.18, 0.36, 0.22);
  // envelope held up high
  arm.add(new THREE.BoxGeometry(0.32, 0.22, 0.025), 0xfff8e8, 0.2, 0.55, 0.24, 0.1, 0.1, -0.2);
  arm.add(new THREE.BoxGeometry(0.14, 0.13, 0.03), 0xf3e2c4, 0.2, 0.55, 0.245, 0.1, 0.1, -0.2);
  arm.add(new THREE.BoxGeometry(0.32, 0.01, 0.03), 0xd9c3a0, 0.2, 0.56, 0.25, 0.1, 0.1, 0.65);
  arm.add(new THREE.SphereGeometry(0.045, 6, 5), 0xd9534f, 0.2, 0.55, 0.265);
  // second arm across the chest
  addLimb(arm, 0xf7ecd7, [-0.28, -0.08, 0.02], [-0.14, -0.32, 0.23], 0.08, 0.07, 7);
  arm.add(new THREE.SphereGeometry(0.07, 8, 6), 0xf8ddc5, -0.12, -0.34, 0.27);

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.57, 0);
  armPivot.position.set(0.28, 0.82, 0.12);
  root.add(bodyPivot, headPivot, armPivot);
  return { root, bodyPivot, headPivot, armPivot };
}

export function createNPCVisual(id: NPCId): NPCVisual {
  switch (id) {
    case 'okusu':
      return buildOkusu();
    case 'aoi':
      return buildAoi();
    case 'nami':
      return buildNami();
    case 'shiro':
      return buildShiro();
    case 'tomo':
      return buildTomo();
    case 'mugi':
      return buildMugi();
    case 'guyu':
      return buildGuyu();
    case 'qinghe':
      return buildQinghe();
    case 'doudou':
      return buildDoudou();
  }
}
