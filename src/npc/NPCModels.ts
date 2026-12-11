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

  body.add(new THREE.CylinderGeometry(0.16, 0.14, 0.42, 7), 0xf1dcc1, -0.16, 0.21, 0);
  body.add(new THREE.CylinderGeometry(0.16, 0.14, 0.42, 7), 0xf1dcc1, 0.16, 0.21, 0);
  body.add(new THREE.ConeGeometry(0.52, 0.9, 10), 0xf2c94c, 0, 0.75, 0, 0, 0, 0, 1, 1, 0.82);
  body.add(new THREE.CylinderGeometry(0.3, 0.38, 0.3, 10), 0xe8b93e, 0, 1.16, 0, 0, 0, 0, 1, 1, 0.8);
  body.add(new THREE.TorusGeometry(0.28, 0.035, 5, 12), 0xd9a74a, 0, 1.22, 0, Math.PI / 2, 0, 0);
  body.add(new THREE.CylinderGeometry(0.14, 0.14, 0.35, 7), 0xf1dcc1, 0, 1.3, 0);

  // wide straw hat + red ribbon + brown hair + face
  head.add(new THREE.SphereGeometry(0.28, 14, 10), 0xf6dcc3, 0, 0, 0);
  head.add(new THREE.SphereGeometry(0.3, 12, 8), 0x7b4b34, 0, 0.05, -0.05, 0, 0, 0, 1.02, 0.9, 1.02);
  head.add(new THREE.CylinderGeometry(0.6, 0.64, 0.06, 16), 0xe0c07a, 0, 0.3, 0);
  head.add(new THREE.CylinderGeometry(0.3, 0.32, 0.16, 12), 0xe8cb8b, 0, 0.4, 0);
  head.add(new THREE.TorusGeometry(0.3, 0.035, 5, 14), 0xd04b3f, 0, 0.32, 0, Math.PI / 2, 0, 0);
  addEyes(head, 0.01, 0.26, 0.1, 0.043);
  addSmile(head, -0.08, 0.27, 0.09);
  head.add(new THREE.SphereGeometry(0.05, 6, 4), 0xffb2a8, -0.16, -0.04, 0.22, 0, 0, 0, 1, 0.5, 1);
  head.add(new THREE.SphereGeometry(0.05, 6, 4), 0xffb2a8, 0.16, -0.04, 0.22, 0, 0, 0, 1, 0.5, 1);
  head.add(new THREE.ConeGeometry(0.16, 0.36, 5), 0x7b4b34, -0.22, -0.06, -0.18, 0, 0, 0.35);
  head.add(new THREE.ConeGeometry(0.16, 0.36, 5), 0x7b4b34, 0.22, -0.06, -0.18, 0, 0, -0.35);

  // arms cradle a summer bouquet
  for (const side of [-1, 1]) {
    arm.add(new THREE.SphereGeometry(0.1, 7, 5), 0xf6dcc3, side * 0.27, -0.1, 0.04, 0, 0, side * 0.35, 0.7, 1.5, 0.7);
  }
  arm.add(new THREE.CylinderGeometry(0.16, 0.2, 0.26, 8), 0xb78552, 0, -0.2, 0.2);
  const flowers = [0xff8fab, 0xffd15c, 0xfff0f4, 0x9fd8ff];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    arm.add(
      new THREE.SphereGeometry(0.085, 6, 5),
      flowers[i % flowers.length],
      Math.cos(a) * 0.12,
      -0.02 + Math.sin(i * 2.1) * 0.07,
      0.2 + Math.sin(a) * 0.1,
    );
  }
  arm.add(new THREE.CylinderGeometry(0.02, 0.02, 0.28, 5), 0x4e8c4b, 0, -0.08, 0.16, 0.35, 0, 0);

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.65, 0);
  armPivot.position.set(0, 1.1, 0.16);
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

  // seated, folded legs on the stone bridge
  body.add(new THREE.BoxGeometry(0.72, 0.22, 0.5), 0x567a90, 0, 0.25, 0.12);
  body.add(new THREE.SphereGeometry(0.34, 10, 8), 0x5f8aa3, -0.18, 0.18, 0.33, 0, 0, 0, 1.2, 0.55, 1.4);
  body.add(new THREE.SphereGeometry(0.34, 10, 8), 0x5f8aa3, 0.18, 0.18, 0.33, 0, 0, 0, 1.2, 0.55, 1.4);
  body.add(new THREE.CylinderGeometry(0.27, 0.34, 0.72, 9), 0x8fb4c7, 0, 0.66, 0, 0, 0, 0, 1, 1, 0.86);
  body.add(new THREE.CylinderGeometry(0.12, 0.12, 0.3, 7), 0xf1dcc1, 0, 1.05, 0.02);

  head.add(new THREE.SphereGeometry(0.27, 14, 10), 0xf1d6bb, 0, 0, 0);
  head.add(new THREE.CylinderGeometry(0.62, 0.66, 0.06, 16), 0xcaa85e, 0, 0.22, 0);
  head.add(new THREE.ConeGeometry(0.34, 0.32, 12), 0xd8b96e, 0, 0.38, 0);
  head.add(new THREE.TorusGeometry(0.3, 0.025, 4, 12), 0x9c793b, 0, 0.28, 0, Math.PI / 2, 0, 0);
  addEyes(head, 0.02, 0.25, 0.1, 0.04);
  // white moustache and beard
  head.add(new THREE.SphereGeometry(0.07, 6, 4), 0xf6f3ec, -0.12, -0.1, 0.22, 0, 0, 0, 1.4, 0.5, 0.7);
  head.add(new THREE.SphereGeometry(0.07, 6, 4), 0xf6f3ec, 0.12, -0.1, 0.22, 0, 0, 0, 1.4, 0.5, 0.7);
  head.add(new THREE.ConeGeometry(0.18, 0.34, 6), 0xf6f3ec, 0, -0.3, 0.16, Math.PI, 0, 0);
  addSmile(head, -0.08, 0.25, 0.1);

  // long bamboo rod
  arm.add(new THREE.SphereGeometry(0.11, 7, 5), 0x8fb4c7, 0, -0.06, 0, 0, 0, 0, 0.75, 1.5, 0.75);
  arm.add(new THREE.CylinderGeometry(0.025, 0.035, 2.6, 5), 0x9b7a4a, 0, 0.55, 0.9, 1.08, 0, 0);

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.28, 0);
  armPivot.position.set(0.3, 0.85, 0.18);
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

  body.add(new THREE.CylinderGeometry(0.13, 0.12, 0.45, 7), 0x344f6b, -0.16, 0.22, 0);
  body.add(new THREE.CylinderGeometry(0.13, 0.12, 0.45, 7), 0x344f6b, 0.16, 0.22, 0);
  body.add(new THREE.CylinderGeometry(0.33, 0.42, 0.82, 10), 0x365b80, 0, 0.87, 0, 0, 0, 0, 1, 1, 0.85);
  body.add(new THREE.BoxGeometry(0.55, 0.08, 0.08), 0xb6c7d6, 0, 0.75, 0.32);
  body.add(new THREE.TorusGeometry(0.27, 0.1, 5, 12), 0xc8403a, 0, 1.25, 0, Math.PI / 2, 0, 0);
  body.add(new THREE.BoxGeometry(0.16, 0.5, 0.06), 0xc8403a, -0.32, 1.08, 0.16, 0, 0, 0.15);
  body.add(new THREE.BoxGeometry(0.12, 0.36, 0.06), 0xc8403a, 0.34, 1.16, 0.12, 0, 0, -0.22);
  body.add(new THREE.CylinderGeometry(0.15, 0.15, 0.3, 7), 0xf1d6bb, 0, 1.4, 0);

  // telescope tripod parked beside the observer
  body.add(new THREE.CylinderGeometry(0.025, 0.03, 1.15, 5), 0x5d4b39, 0.95, 0.58, 0.1, 0, 0, -0.32);
  body.add(new THREE.CylinderGeometry(0.025, 0.03, 1.15, 5), 0x5d4b39, 1.28, 0.58, 0.1, 0, 0, 0.32);
  body.add(new THREE.CylinderGeometry(0.025, 0.03, 1.15, 5), 0x5d4b39, 1.12, 0.58, -0.16, 0.3, 0, 0);
  body.add(new THREE.CylinderGeometry(0.12, 0.16, 0.9, 10), 0xd9a74a, 1.12, 1.22, 0.02, 0.5, 0, 0);
  body.add(new THREE.CylinderGeometry(0.18, 0.18, 0.1, 10), 0x8b642c, 1.12, 1.7, 0.36, 0.5, 0, 0);

  head.add(new THREE.SphereGeometry(0.28, 14, 10), 0xf1d6bb, 0, 0, 0);
  head.add(new THREE.SphereGeometry(0.3, 12, 8), 0x2e3a4a, 0, 0.05, -0.05);
  head.add(new THREE.SphereGeometry(0.31, 10, 8), 0xe9eef2, 0, 0.22, -0.02, 0, 0, 0, 1, 0.7, 1);
  head.add(new THREE.SphereGeometry(0.1, 6, 5), 0xffffff, 0, 0.48, -0.02);
  head.add(new THREE.TorusGeometry(0.3, 0.035, 4, 12), 0xc8403a, 0, 0.14, 0, Math.PI / 2, 0, 0);
  addEyes(head, 0.02, 0.26, 0.1, 0.045);
  addSmile(head, -0.08, 0.27, 0.09);

  arm.add(new THREE.SphereGeometry(0.1, 7, 5), 0x365b80, 0, -0.08, 0, 0, 0, 0, 0.75, 1.6, 0.75);
  arm.add(new THREE.SphereGeometry(0.075, 6, 5), 0xf1d6bb, 0, -0.42, 0.04);

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.62, 0);
  armPivot.position.set(0.42, 1.18, 0.04);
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

  body.add(new THREE.CylinderGeometry(0.14, 0.13, 0.46, 7), 0x3e4e5e, -0.17, 0.23, 0);
  body.add(new THREE.CylinderGeometry(0.14, 0.13, 0.46, 7), 0x3e4e5e, 0.17, 0.23, 0);
  body.add(new THREE.CylinderGeometry(0.34, 0.43, 0.86, 10), 0xb8443c, 0, 0.88, 0, 0, 0, 0, 1, 1, 0.84);
  body.add(new THREE.BoxGeometry(0.5, 0.08, 0.08), 0xf0d9c0, 0, 0.76, 0.32);
  body.add(new THREE.CylinderGeometry(0.15, 0.15, 0.3, 7), 0xf1d6bb, 0, 1.4, 0);

  head.add(new THREE.SphereGeometry(0.28, 14, 10), 0xf1d6bb, 0, 0, 0);
  // white beard and eyebrows
  head.add(new THREE.ConeGeometry(0.22, 0.42, 7), 0xf8f5ee, 0, -0.28, 0.15, Math.PI, 0, 0);
  head.add(new THREE.SphereGeometry(0.09, 6, 4), 0xf8f5ee, -0.12, -0.09, 0.23, 0, 0, 0, 1.4, 0.5, 0.6);
  head.add(new THREE.SphereGeometry(0.09, 6, 4), 0xf8f5ee, 0.12, -0.09, 0.23, 0, 0, 0, 1.4, 0.5, 0.6);
  // navy sailor cap
  head.add(new THREE.CylinderGeometry(0.36, 0.38, 0.18, 14), 0x2f4668, 0, 0.27, 0);
  head.add(new THREE.CylinderGeometry(0.24, 0.3, 0.18, 12), 0x314b70, 0, 0.4, 0);
  head.add(new THREE.TorusGeometry(0.31, 0.03, 4, 12), 0xe4d5b4, 0, 0.25, 0.04, Math.PI / 2, 0, 0);
  addEyes(head, 0.01, 0.25, 0.1, 0.045);
  addSmile(head, -0.09, 0.25, 0.09);

  arm.add(new THREE.SphereGeometry(0.1, 7, 5), 0xb8443c, 0, -0.08, 0, 0, 0, 0, 0.75, 1.6, 0.75);
  arm.add(new THREE.SphereGeometry(0.075, 6, 5), 0xf1d6bb, 0, -0.42, 0.04);

  const bodyMesh = body.build(material());
  if (bodyMesh) bodyMesh.frustumCulled = false;
  const headMesh = head.build(material());
  if (headMesh) headMesh.frustumCulled = false;
  const armMesh = arm.build(material());
  if (armMesh) armMesh.frustumCulled = false;
  if (bodyMesh) bodyPivot.add(bodyMesh);
  if (headMesh) headPivot.add(headMesh);
  if (armMesh) armPivot.add(armMesh);
  headPivot.position.set(0, 1.62, 0);
  armPivot.position.set(0.42, 1.18, 0.04);

  // round orange cat 小柑 beside the keeper
  const catTail = new THREE.Group();
  const catBuilder = new ColoredMeshBuilder();
  catBuilder.add(new THREE.SphereGeometry(0.2, 9, 7), 0xe08a42, -0.92, 0.2, 0.28, 0, 0, 0, 1.15, 0.9, 1.4);
  catBuilder.add(new THREE.SphereGeometry(0.16, 9, 7), 0xe89b52, -0.92, 0.34, 0.52);
  catBuilder.add(new THREE.SphereGeometry(0.045, 5, 4), 0x2d2622, -0.98, 0.38, 0.65);
  catBuilder.add(new THREE.SphereGeometry(0.045, 5, 4), 0x2d2622, -0.86, 0.38, 0.65);
  catBuilder.add(new THREE.SphereGeometry(0.03, 5, 4), 0xf6c6a0, -0.92, 0.31, 0.66);
  for (const side of [-1, 1]) {
    catBuilder.add(new THREE.ConeGeometry(0.055, 0.14, 4), 0xe08a42, -0.92 + side * 0.11, 0.48, 0.5, 0, 0, -side * 0.18);
    catBuilder.add(new THREE.SphereGeometry(0.04, 5, 4), 0xffffff, -0.92 + side * 0.11, 0.24, 0.78);
  }
  catBuilder.add(new THREE.CylinderGeometry(0.035, 0.045, 0.22, 5), 0xe08a42, -0.78, 0.13, 0.38, 0, 0, -0.5);
  catBuilder.add(new THREE.CylinderGeometry(0.035, 0.045, 0.22, 5), 0xe08a42, -1.06, 0.13, 0.38, 0, 0, 0.5);
  const catMesh = catBuilder.build(material());
  const catGroup = new THREE.Group();
  if (catMesh) {
    catMesh.frustumCulled = false;
    catGroup.add(catMesh);
  }
  // separate tail mesh so it can wag
  const tailBuilder = new ColoredMeshBuilder();
  tailBuilder.add(new THREE.CylinderGeometry(0.035, 0.055, 0.42, 5), 0xe08a42, 0, 0.16, 0, 0, 0, 0.35);
  tailBuilder.add(new THREE.SphereGeometry(0.06, 5, 4), 0xf0a45e, 0.07, 0.38, 0);
  const tailMesh = tailBuilder.build(material());
  catTail.position.set(-0.78, 0.13, 0.18);
  if (tailMesh) {
    tailMesh.frustumCulled = false;
    catTail.add(tailMesh);
  }
  catGroup.add(catTail);
  root.add(bodyPivot, headPivot, armPivot, catGroup);
  return { root, bodyPivot, headPivot, armPivot, catTail, catGroup };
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
  }
}
