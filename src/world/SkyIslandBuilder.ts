import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SKY_ISLAND } from '../config/v03Config';
import type { AtmosphereState } from '../core/Atmosphere';
import type { EventBus } from '../core/EventBus';
import { createRng } from '../core/utils';
import { ColoredMeshBuilder, makeToonGradient, makeToonVertexMaterial } from '../utils/ColoredMeshBuilder';
import { disposeObject3D } from '../utils/disposeObject3D';
import { applySphericalNormals } from '../utils/sphericalNormals';
import { ringPoints } from '../utils/modelCraft';
import type { FlightPlatform } from '../config/v03Config';

const ROCK = 0x607a62;
const ROCK_MID = 0x748b6d;
const ROCK_DARK = 0x3f574a;
const ROCK_WARM = 0x8f8f76;
const MOSS = 0x6f9d63;
const LAWN = 0x74b05e;
const LAWN_LIGHT = 0x8cc96d;
const STONE = 0xe0d9c8;
const STONE_SHADE = 0xc1b9a6;
const MARBLE_WARM = 0xefe6d2;
const BLOSSOM = 0xf4b8cb;
const BLOSSOM_LIGHT = 0xffd6e2;
const BLOSSOM_DEEP = 0xe897b5;
const TRUNK = 0x6d4a3c;
const TRUNK_DARK = 0x53392f;
const BRASS = 0xd9a74a;
const TEAL_ROOF = 0x4f9aa0;
const TEAL_DARK = 0x3b7a83;
const WARM = 0xffdf9c;

/**
 * v1.2 floating sky sanctuary at (10, 34, 95). The island now has a jagged
 * multi-spire rock underside with mossy strata, a marble domed gazebo, a
 * sculpted cloud-canopy cherry tree, a koi pond and two gossamer waterfalls
 * spilling off the rim. The lawn remains flat for landings.
 */
export class SkyIslandBuilder {
  readonly group = new THREE.Group();
  readonly platform: FlightPlatform;
  readonly chimePosition = new THREE.Vector3();
  private events: EventBus;
  private vineGroup = new THREE.Group();
  private crystalMesh: THREE.Mesh | null = null;
  private crystalMat = new THREE.MeshBasicMaterial({
    color: 0xa9e9ff,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private chimePivot = new THREE.Group();
  private chimeSwing = 0;
  private chimeSwingVel = 0;
  private localChime = new THREE.Vector3(1.8, 3.32, -1.0);
  private baseY = SKY_ISLAND.y;
  private waterfallUniforms: Record<string, THREE.IUniform> = { uTime: { value: 0 } };
  private waterfallGroup = new THREE.Group();
  private pondMaterial!: THREE.MeshPhongMaterial;

  constructor(scene: THREE.Scene, events: EventBus) {
    this.events = events;
    this.group.name = 'SkyIsland';
    this.group.position.set(SKY_ISLAND.x, SKY_ISLAND.y, SKY_ISLAND.z);
    this.buildStaticIsland();
    this.buildVines();
    this.buildCrystals();
    this.buildChime();
    scene.add(this.group);

    this.platform = {
      x: SKY_ISLAND.x,
      z: SKY_ISLAND.z,
      radius: SKY_ISLAND.lawnRadius + 1.4,
      getTopY: () => this.group.position.y,
    };
    this.updateChimeWorldPosition();
  }

  private addBlossomLobe(
    builder: ColoredMeshBuilder,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    color: number,
  ): void {
    const geo = new THREE.IcosahedronGeometry(1, 2);
    geo.scale(sx, sy, sz);
    applySphericalNormals(geo, -0.22, 0.9);
    builder.add(geo, color, x, y, z);
  }

  private buildStaticIsland(): void {
    const rng = createRng(73019);
    const builder = new ColoredMeshBuilder();

    // ---- Underside: main ribbed spire + secondary spires & hanging boulders.
    const mainRock = new THREE.CylinderGeometry(SKY_ISLAND.lawnRadius + 1.4, 4.2, 12.2, 24, 7, false);
    mainRock.translate(0, -6.1, 0);
    const rp = mainRock.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < rp.count; i++) {
      const x = rp.getX(i);
      const y = rp.getY(i);
      const z = rp.getZ(i);
      const radial = Math.hypot(x, z);
      if (radial > 0.1) {
        const angle = Math.atan2(z, x);
        const t = Math.min(1, Math.max(0, (-y - 0.2) / 12));
        // vertical flutes carved into the rock face, stronger toward the tip
        const flute = 1 + Math.sin(angle * 7 + y * 0.35) * (0.03 + t * 0.06) + Math.cos(angle * 3 - y * 0.6) * 0.035;
        const wobble = (1 + (rng() - 0.5) * 0.1) * flute;
        rp.setX(i, x * wobble);
        rp.setZ(i, z * wobble);
        if (y < -1) rp.setY(i, y + (rng() - 0.5) * 0.55);
      }
    }
    mainRock.computeVertexNormals();
    builder.add(mainRock, ROCK, 0, 0, 0);

    // Deep central stalactite spire continuing below the main rock.
    const spire = new THREE.CylinderGeometry(5.4, 0.55, 8.6, 14, 5, false);
    spire.translate(0, -15.6, 0);
    const sp = spire.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const x = sp.getX(i);
      const y = sp.getY(i);
      const z = sp.getZ(i);
      if (Math.hypot(x, z) > 0.1) {
        const angle = Math.atan2(z, x);
        const w = 1 + Math.sin(angle * 5 + y * 0.5) * 0.1 + (rng() - 0.5) * 0.12;
        sp.setX(i, x * w);
        sp.setZ(i, z * w);
      }
    }
    spire.computeVertexNormals();
    builder.add(spire, ROCK_DARK, 0, 0, 0);

    // Satellite spires / rock curtains hanging from the underside rim.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rng() * 0.25;
      const r = 8.2 + rng() * 5.2;
      const drop = 4.2 + rng() * 5.0;
      const px = Math.cos(a) * r;
      const pz = Math.sin(a) * r;
      const py = -1.2 - rng() * 2.0;
      const spike = new THREE.ConeGeometry(1.25 + rng() * 1.35, drop, 6, 2);
      spike.rotateX(Math.PI);
      spike.rotateY(rng() * Math.PI);
      builder.add(spike, i % 3 === 0 ? ROCK_WARM : i % 3 === 1 ? ROCK_DARK : ROCK, px, py - drop * 0.5, pz);
    }
    // Mossy strata rings wrapped around the upper rock body.
    for (let i = 0; i < 4; i++) {
      const r = 13.4 - i * 2.25;
      const y = -2.1 - i * 2.45;
      builder.add(
        new THREE.TorusGeometry(r, 0.42 + i * 0.1, 5, 26),
        i % 2 === 0 ? MOSS : ROCK_MID,
        0,
        y,
        0,
        Math.PI / 2,
        0,
        0,
        1,
        0.85,
        1,
      );
    }
    // Hanging vine roots under the rim.
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rng() * 0.2;
      const r = 13.8 + rng() * 1.2;
      const sx = Math.cos(a) * r;
      const sz = Math.sin(a) * r;
      builder.add(
        new THREE.SphereGeometry(0.9 + rng() * 0.6, 7, 5),
        i % 2 === 0 ? MOSS : 0x5d8b57,
        sx,
        -1.0 - rng() * 0.5,
        sz,
        0,
        a,
        0,
        1.1,
        0.62,
        1.1,
      );
    }

    // ---- Lawn cap, rim stones, flower drifts and stepping stone path.
    builder.add(new THREE.CylinderGeometry(SKY_ISLAND.lawnRadius, SKY_ISLAND.lawnRadius + 1.1, 0.95, 28), LAWN, 0, -0.48, 0);
    builder.add(new THREE.CylinderGeometry(SKY_ISLAND.lawnRadius + 0.3, SKY_ISLAND.lawnRadius + 0.85, 0.22, 28), LAWN_LIGHT, 0, 0.01, 0);
    for (const p of ringPoints(22, SKY_ISLAND.lawnRadius - 0.25, 0.1)) {
      if (rng() < 0.25) continue;
      const s = 0.42 + rng() * 0.34;
      builder.add(
        new THREE.DodecahedronGeometry(s, 0),
        rng() > 0.5 ? STONE : STONE_SHADE,
        p.x + (rng() - 0.5) * 0.4,
        0.12,
        p.z + (rng() - 0.5) * 0.4,
        rng() * 2,
        rng() * 2,
        rng() * 2,
        1.2,
        0.65,
        1.1,
      );
    }
    // Warm pebble path from the south landing to the gazebo steps.
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const zz = 8.8 - t * 5.2;
      const xx = 1.8 + Math.sin(t * 5.2) * 0.55;
      builder.add(
        new THREE.CylinderGeometry(0.44 - (i % 3) * 0.05, 0.48 - (i % 3) * 0.05, 0.09, 7),
        i % 2 === 0 ? STONE : 0xe3ddcd,
        xx,
        0.06,
        zz,
        0,
        i * 1.31,
        0,
        1.1,
        1,
        0.82,
      );
    }
    // Flower drifts (15 soft clusters) and tiny grass tufts.
    const flowerColors = [0xfff0a8, 0xffc2d6, 0xbfe3ff, 0xfffaf0, 0xf7a8c4];
    for (let i = 0; i < 22; i++) {
      const a = rng() * Math.PI * 2;
      const r = 5.2 + Math.sqrt(rng()) * 8.2;
      const fx = Math.cos(a) * r;
      const fz = Math.sin(a) * r;
      if (Math.hypot(fx - 1.8, fz + 1.0) < 4.5) continue;
      if (Math.hypot(fx - 3.8, fz - 6.6) < 2.7) continue;
      const c = flowerColors[Math.floor(rng() * flowerColors.length)];
      for (let k = 0; k < 3; k++) {
        const ox = (rng() - 0.5) * 0.9;
        const oz = (rng() - 0.5) * 0.9;
        builder.add(new THREE.ConeGeometry(0.045, 0.32, 4), 0x4f8a52, fx + ox, 0.18, fz + oz);
        builder.add(new THREE.SphereGeometry(0.11, 6, 4), c, fx + ox, 0.35, fz + oz, 0, 0, 0, 1, 0.62, 1);
        builder.add(new THREE.SphereGeometry(0.045, 5, 4), 0xffd15c, fx + ox, 0.37, fz + oz + 0.05);
      }
    }
    for (let i = 0; i < 60; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * (SKY_ISLAND.lawnRadius - 1.2);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.hypot(x - 1.8, z + 1.0) < 3.9) continue;
      if (Math.hypot(x - 3.8, z - 6.6) < 2.4) continue;
      builder.add(new THREE.ConeGeometry(0.11 + rng() * 0.11, 0.45 + rng() * 0.42, 4), rng() > 0.4 ? LAWN_LIGHT : 0x69ad57, x, 0.25, z, (rng() - 0.5) * 0.2, rng() * 3, (rng() - 0.5) * 0.2);
    }

    this.buildPond(builder, rng);
    this.buildGazebo(builder);
    this.buildCherryTree(builder, rng);
    this.buildCompanionRocks(builder, rng);

    const material = makeToonVertexMaterial(makeToonGradient());
    const mesh = builder.build(material);
    if (mesh) {
      mesh.frustumCulled = false;
      mesh.name = 'SkyIslandStatic';
      this.group.add(mesh);
    }
  }

  private buildPond(builder: ColoredMeshBuilder, rng: () => number): void {
    // A small crescent koi pond in the south-east meadow with stone coping.
    const px = 3.9;
    const pz = 6.7;
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(2.15, 26),
      (this.pondMaterial = new THREE.MeshPhongMaterial({
        color: 0x3fbad8,
        emissive: 0x0d4250,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.9,
        shininess: 130,
        specular: 0xffffff,
        depthWrite: false,
      })),
    );
    water.rotation.x = -Math.PI / 2;
    water.scale.set(1.15, 0.82, 1);
    water.position.set(px, 0.075, pz);
    water.renderOrder = 2;
    water.name = 'SkyPondWater';
    this.group.add(water);
    // pebble bank and lily pads
    for (const p of ringPoints(18, 2.2, 0.2)) {
      const rx = px + p.x * 1.15 + (rng() - 0.5) * 0.22;
      const rz = pz + p.z * 0.82 + (rng() - 0.5) * 0.22;
      const s = 0.24 + rng() * 0.2;
      builder.add(new THREE.DodecahedronGeometry(s, 0), rng() > 0.45 ? STONE_SHADE : STONE, rx, 0.1, rz, rng(), p.angle, rng(), 1.2, 0.6, 1.0);
    }
    for (const [lx, lz, r] of [
      [px - 0.6, pz + 0.25, 0.28],
      [px + 0.7, pz - 0.4, 0.24],
      [px + 0.15, pz + 0.6, 0.2],
    ] as [number, number, number][]) {
      builder.add(new THREE.CylinderGeometry(r, r, 0.035, 10, 1, false, 0.4, Math.PI * 2 - 0.8), 0x5a9c58, lx, 0.095, lz, 0, lx * 2.1, 0);
      builder.add(new THREE.SphereGeometry(r * 0.34, 6, 4), 0xffd1de, lx + 0.06, 0.17, lz + 0.04, 0, 0, 0, 1, 0.7, 1);
    }
    // A mossy spillway lip and two waterfall ribbons off the rim.
    const fallMat = new THREE.ShaderMaterial({
      uniforms: this.waterfallUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float streak = sin(vUv.x * 22.0 + sin(vUv.y * 9.0 - uTime * 2.4) * 1.4) * 0.5 + 0.5;
          float flow = sin(vUv.y * 26.0 - uTime * 5.2 + streak * 2.0) * 0.5 + 0.5;
          float edge = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x) * smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
          vec3 col = mix(vec3(0.55, 0.84, 0.93), vec3(0.97, 1.0, 1.0), smoothstep(0.35, 0.95, flow * 0.7 + streak * 0.3));
          float alpha = edge * (0.34 + 0.42 * smoothstep(0.2, 0.9, flow));
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    // Two gossamer ribbons spill from the pond's rim, merged into a single
    // transparent draw call so the sanctuary stays light on draw calls.
    const a = 0.93;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const fallParts: THREE.BufferGeometry[] = [];
    for (const [offset, width, height] of [
      [0, 1.45, 9.2],
      [0.42, 0.8, 7.3],
    ] as [number, number, number][]) {
      const g = new THREE.PlaneGeometry(width, height, 1, 12);
      const mat4 = new THREE.Matrix4().compose(
        new THREE.Vector3(
          dx * (SKY_ISLAND.lawnRadius + 0.5 + offset * 0.2),
          -height * 0.44,
          dz * (SKY_ISLAND.lawnRadius + 0.5 + offset * 0.2),
        ),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, Math.atan2(dx, dz) + offset * 0.16, 0)),
        new THREE.Vector3(1, 1, 1),
      );
      g.applyMatrix4(mat4);
      fallParts.push(g);
    }
    const fallMerged = mergeGeometries(fallParts, false);
    for (const g of fallParts) g.dispose();
    if (fallMerged) {
      const fall = new THREE.Mesh(fallMerged, fallMat);
      fall.frustumCulled = false;
      fall.renderOrder = 3;
      fall.name = 'SkyIslandWaterfalls';
      this.waterfallGroup.add(fall);
    }
    this.group.add(this.waterfallGroup);
  }

  private buildGazebo(builder: ColoredMeshBuilder): void {
    const gx = 1.8;
    const gz = -1.0;
    // three shallow marble steps + inlaid floor
    builder.add(new THREE.CylinderGeometry(3.9, 4.05, 0.2, 24), STONE_SHADE, gx, 0.1, gz);
    builder.add(new THREE.CylinderGeometry(3.55, 3.72, 0.2, 24), STONE, gx, 0.29, gz);
    builder.add(new THREE.TorusGeometry(3.22, 0.11, 6, 30), MARBLE_WARM, gx, 0.42, gz, Math.PI / 2, 0, 0);
    builder.add(new THREE.CylinderGeometry(3.12, 3.24, 0.2, 24), MARBLE_WARM, gx, 0.48, gz);
    // warm mosaic tiles in the centre
    builder.add(new THREE.RingGeometry(0.85, 1.5, 20), 0xe7cba0, gx, 0.59, gz, -Math.PI / 2, 0, 0);
    builder.add(new THREE.CircleGeometry(0.8, 18), 0xf2d9b4, gx, 0.592, gz, -Math.PI / 2, 0, 0);
    builder.add(new THREE.RingGeometry(1.55, 1.72, 20), 0xd9a74a, gx, 0.594, gz, -Math.PI / 2, 0, 0);

    const columns = ringPoints(8, 2.68, Math.PI / 8);
    const floorY = 0.59;
    const colTop = floorY + 2.65;
    for (const p of columns) {
      const cx = gx + p.x;
      const cz = gz + p.z;
      builder.add(new THREE.CylinderGeometry(0.3, 0.36, 0.16, 8), STONE_SHADE, cx, floorY + 0.07, cz);
      builder.add(new THREE.SphereGeometry(0.24, 9, 6), MARBLE_WARM, cx, floorY + 0.24, cz, 0, 0, 0, 1, 0.75, 1);
      builder.add(new THREE.CylinderGeometry(0.14, 0.18, 2.34, 10), STONE, cx, floorY + 1.45, cz);
      // fluted brass collar
      builder.add(new THREE.TorusGeometry(0.175, 0.035, 5, 12), BRASS, cx, floorY + 0.82, cz, Math.PI / 2, 0, 0);
      // capital: flared echinus + square abacus
      builder.add(new THREE.CylinderGeometry(0.32, 0.16, 0.18, 10), STONE_SHADE, cx, colTop - 0.28, cz);
      builder.add(new THREE.BoxGeometry(0.62, 0.14, 0.62), MARBLE_WARM, cx, colTop - 0.14, cz, 0, p.angle, 0);
    }
    // octagonal architrave ring + frieze band and hanging lanterns
    for (let i = 0; i < 8; i++) {
      const a = columns[i];
      const b = columns[(i + 1) % 8];
      const mx = gx + (a.x + b.x) * 0.5;
      const mz = gz + (a.z + b.z) * 0.5;
      const chord = Math.hypot(b.x - a.x, b.z - a.z);
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      builder.add(new THREE.BoxGeometry(0.28, 0.24, chord + 0.16), MARBLE_WARM, mx, colTop + 0.02, mz, 0, yaw, 0);
      builder.add(new THREE.BoxGeometry(0.2, 0.13, chord), 0xd8cdb8, mx, colTop + 0.2, mz, 0, yaw, 0);
      builder.add(new THREE.BoxGeometry(0.34, 0.1, chord + 0.1), STONE_SHADE, mx, colTop + 0.3, mz, 0, yaw, 0);
      // balustrade except south (+Z) entrance and east (+X) side opening
      const midZ = a.z + b.z;
      const midX = a.x + b.x;
      const open = (midZ > 1.3 && Math.abs(midX) < 1.6) || (midX > 1.3 && Math.abs(midZ) < 1.6);
      if (!open) {
        builder.add(new THREE.BoxGeometry(0.16, 0.1, chord - 0.1), STONE, mx, floorY + 0.92, mz, 0, yaw, 0);
        builder.add(new THREE.BoxGeometry(0.12, 0.08, chord - 0.1), STONE_SHADE, mx, floorY + 0.36, mz, 0, yaw, 0);
        for (let k = 1; k <= 4; k++) {
          const t = k / 5;
          const bx = gx + a.x + (b.x - a.x) * t;
          const bz = gz + a.z + (b.z - a.z) * t;
          builder.add(new THREE.CylinderGeometry(0.05, 0.065, 0.64, 6), MARBLE_WARM, bx, floorY + 0.6, bz);
        }
      }
      // lanterns on alternating bays
      if (i % 2 === 0) {
        const lx = mx + (gx - mx) * 0.05;
        const lz = mz + (gz - mz) * 0.05;
        builder.add(new THREE.CylinderGeometry(0.025, 0.025, 0.32, 5), BRASS, lx, colTop - 0.1, lz);
        builder.add(new THREE.ConeGeometry(0.19, 0.12, 4), TEAL_DARK, lx, colTop - 0.27, lz, 0, Math.PI / 4, 0);
        builder.add(new THREE.BoxGeometry(0.22, 0.3, 0.22), WARM, lx, colTop - 0.48, lz);
        for (const ox of [-0.12, 0.12]) {
          for (const oz of [-0.12, 0.12]) {
            builder.add(new THREE.BoxGeometry(0.028, 0.32, 0.028), BRASS, lx + ox, colTop - 0.48, lz + oz);
          }
        }
        builder.add(new THREE.BoxGeometry(0.26, 0.04, 0.26), BRASS, lx, colTop - 0.65, lz);
      }
    }

    // Copper-teal dome with ribs, scalloped eave lip and brass finial.
    const domeProfile: [number, number][] = [
      [3.28, 0.0],
      [3.2, 0.18],
      [2.72, 0.58],
      [2.02, 1.06],
      [1.25, 1.45],
      [0.46, 1.74],
      [0.12, 1.88],
    ];
    const domePts = domeProfile.map(([r, h]) => new THREE.Vector2(r, h));
    const dome = new THREE.LatheGeometry(domePts, 20);
    dome.computeVertexNormals();
    builder.add(dome, TEAL_ROOF, gx, colTop + 0.32, gz);
    builder.add(new THREE.TorusGeometry(3.24, 0.11, 6, 34), TEAL_DARK, gx, colTop + 0.35, gz, Math.PI / 2, 0, 0);
    builder.add(new THREE.TorusGeometry(2.74, 0.07, 5, 28), BRASS, gx, colTop + 0.86, gz, Math.PI / 2, 0, 0);
    for (const p of ringPoints(8, 1, Math.PI / 8)) {
      // warm ridge ribs hugging the dome from apex to eave
      const ribPts: THREE.Vector3[] = [];
      for (const [r, h] of domeProfile) {
        ribPts.push(new THREE.Vector3(gx + p.x * (r + 0.04), colTop + 0.32 + h + 0.05, gz + p.z * (r + 0.04)));
      }
      builder.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ribPts), 10, 0.055, 5, false), TEAL_DARK);
    }
    // scalloped brass finial + little weather pennant
    builder.add(new THREE.SphereGeometry(0.24, 12, 9), BRASS, gx, colTop + 2.34, gz);
    builder.add(new THREE.CylinderGeometry(0.05, 0.09, 0.72, 8), BRASS, gx, colTop + 2.78, gz);
    builder.add(new THREE.ConeGeometry(0.11, 0.34, 8), BRASS, gx, colTop + 3.3, gz);
    builder.add(new THREE.ConeGeometry(0.13, 0.24, 4), 0xe05a47, gx + 0.26, colTop + 3.05, gz, 0, 0, -Math.PI / 2, 1, 1, 0.5);

    // A tiny tea table and two cushions under the dome.
    builder.add(new THREE.CylinderGeometry(0.46, 0.5, 0.08, 12), BRASS, gx - 0.1, floorY + 0.68, gz + 0.1);
    builder.add(new THREE.CylinderGeometry(0.09, 0.16, 0.62, 8), STONE_SHADE, gx - 0.1, floorY + 0.34, gz + 0.1);
    for (const [ox, oz, c] of [
      [-0.86, 0.35, 0xe8948a],
      [0.5, -0.7, 0x6fa7c7],
    ] as [number, number, number][]) {
      builder.add(new THREE.SphereGeometry(0.3, 9, 6), c, gx + ox, floorY + 0.2, gz + oz, 0, 0, 0, 1, 0.42, 1);
    }
    builder.add(new THREE.CylinderGeometry(0.07, 0.09, 0.16, 9), 0xf7f0e0, gx - 0.1, floorY + 0.78, gz + 0.1);
    builder.add(new THREE.SphereGeometry(0.075, 7, 5), BRASS, gx - 0.1, floorY + 0.9, gz + 0.1);
  }

  private buildCherryTree(builder: ColoredMeshBuilder, rng: () => number): void {
    const tx = -6.1;
    const tz = -2.4;
    // root flare + leaning sculpted trunk
    for (const a of [0.2, 1.1, 2.0, 2.9, 3.9, 5.0]) {
      builder.add(
        new THREE.ConeGeometry(0.9, 0.48, 5),
        TRUNK_DARK,
        tx + Math.cos(a) * 0.42,
        0.18,
        tz + Math.sin(a) * 0.42,
        Math.cos(a) * 0.95,
        -a,
        Math.sin(a) * 0.95,
      );
    }
    const trunkProfile: [number, number][] = [
      [0.62, 0],
      [0.5, 0.7],
      [0.42, 1.8],
      [0.37, 2.9],
      [0.3, 3.8],
      [0.2, 4.5],
    ];
    const trunkPts = trunkProfile.map(([r, y]) => new THREE.Vector2(r, y));
    const trunk = new THREE.LatheGeometry(trunkPts, 10);
    trunk.computeVertexNormals();
    builder.add(trunk, TRUNK, tx, 0, tz);
    builder.add(new THREE.TorusGeometry(0.47, 0.06, 5, 12), TRUNK_DARK, tx, 1.55, tz, Math.PI / 2, 0, 0);

    const branches: [number, number, number, number][] = [
      [-1.8, 5.1, 0.8, 0.13],
      [1.75, 5.3, -0.45, 0.13],
      [0.45, 5.55, -1.85, 0.11],
      [-0.85, 5.85, -1.25, 0.09],
      [0.35, 6.15, 0.5, 0.1],
      [-1.1, 5.65, 1.65, 0.09],
      [2.5, 5.75, 1.3, 0.07],
    ];
    for (const [bx, by, bz, r1] of branches) {
      const start = new THREE.Vector3(tx, 4.0 + by * 0.16, tz);
      const end = new THREE.Vector3(tx + bx, by, tz + bz);
      const mid = start.clone().lerp(end, 0.5).add(new THREE.Vector3((rng() - 0.5) * 0.24, 0.22, (rng() - 0.5) * 0.24));
      builder.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([start, mid, end]), 8, r1 * 1.45, 6, false), TRUNK);
      // dense branch tip bud
      builder.add(new THREE.SphereGeometry(r1 * 1.2, 6, 5), TRUNK_DARK, end.x + bx * 0.16, end.y + 0.12, end.z + bz * 0.16);
    }
    // Cloud-like blossom crown: 13 large soft lobes in three pink values.
    const crown: [number, number, number, number, number, number, number][] = [
      [0.3, 6.15, 0.1, 2.25, 1.7, 2.1, BLOSSOM],
      [-2.1, 5.45, 1.0, 1.7, 1.35, 1.55, BLOSSOM_LIGHT],
      [2.1, 5.55, -0.6, 1.8, 1.4, 1.7, BLOSSOM],
      [0.55, 5.75, -2.15, 1.65, 1.3, 1.55, BLOSSOM_DEEP],
      [-1.0, 6.0, -1.5, 1.55, 1.25, 1.45, BLOSSOM],
      [-1.4, 5.35, 2.0, 1.35, 1.1, 1.3, BLOSSOM_DEEP],
      [2.75, 5.9, 1.45, 1.25, 1.05, 1.3, BLOSSOM_LIGHT],
      [1.55, 6.75, 0.85, 1.45, 1.15, 1.35, BLOSSOM_LIGHT],
      [-1.5, 6.85, 0.15, 1.35, 1.1, 1.3, BLOSSOM],
      [0.1, 7.15, -0.8, 1.4, 1.05, 1.25, BLOSSOM_LIGHT],
      [-2.9, 5.7, 0.45, 1.05, 0.9, 1.05, BLOSSOM],
      [2.5, 6.5, -0.2, 1.05, 0.9, 1.15, BLOSSOM],
      [0.75, 5.45, 2.25, 1.1, 0.9, 1.05, BLOSSOM_LIGHT],
    ];
    for (const [dx, y, dz, sx, sy, sz, c] of crown) {
      this.addBlossomLobe(builder, tx + dx, y, tz + dz, sx, sy, sz, c);
    }
    // Loose pink petals carpet the lawn and the pond edge.
    for (let i = 0; i < 26; i++) {
      const a = rng() * Math.PI * 2;
      const r = 1.2 + rng() * 5.2;
      const px = tx + 0.5 + Math.cos(a) * r;
      const pz = tz + 0.2 + Math.sin(a) * r;
      builder.add(new THREE.CircleGeometry(0.08 + rng() * 0.08, 5), rng() > 0.4 ? BLOSSOM_LIGHT : BLOSSOM, px, 0.085, pz, -Math.PI / 2, rng() * 3, 0);
    }
    // Stone lantern and little shrine stone beneath the tree.
    builder.add(new THREE.CylinderGeometry(0.4, 0.46, 0.22, 8), STONE_SHADE, tx + 2.4, 0.11, tz + 2.1);
    builder.add(new THREE.CylinderGeometry(0.14, 0.19, 0.76, 8), STONE, tx + 2.4, 0.58, tz + 2.1);
    builder.add(new THREE.BoxGeometry(0.46, 0.36, 0.46), MARBLE_WARM, tx + 2.4, 1.13, tz + 2.1);
    builder.add(new THREE.BoxGeometry(0.2, 0.24, 0.2), WARM, tx + 2.4, 1.13, tz + 2.1);
    builder.add(new THREE.ConeGeometry(0.56, 0.36, 4), STONE_SHADE, tx + 2.4, 1.5, tz + 2.1, 0, Math.PI / 4, 0);
    builder.add(new THREE.SphereGeometry(0.1, 7, 5), BRASS, tx + 2.4, 1.74, tz + 2.1);
    // wooden bench facing the pond
    builder.add(new THREE.BoxGeometry(1.5, 0.1, 0.46), TRUNK, -1.6, 0.46, 3.8, 0, -0.35, 0);
    builder.add(new THREE.BoxGeometry(1.5, 0.42, 0.09), TRUNK_DARK, -1.78, 0.75, 3.85, -0.15, -0.35, 0);
    for (const ox of [-0.58, 0.58]) {
      builder.add(new THREE.BoxGeometry(0.11, 0.45, 0.42), TRUNK_DARK, -1.6 + ox * Math.cos(0.35), 0.22, 3.8 + ox * Math.sin(0.35) * -1, 0, -0.35, 0);
    }
  }

  private buildCompanionRocks(builder: ColoredMeshBuilder, rng: () => number): void {
    for (let i = 0; i < 7; i++) {
      const a = rng() * Math.PI * 2;
      const r = SKY_ISLAND.lawnRadius + 2.6 + rng() * 3.2;
      const s = 0.55 + rng() * 0.6;
      const px = Math.cos(a) * r;
      const pz = Math.sin(a) * r;
      const py = -2.6 - rng() * 4.8;
      builder.add(new THREE.DodecahedronGeometry(s, 1), i % 2 === 0 ? ROCK : ROCK_DARK, px, py, pz, rng() * 2, rng() * 2, rng() * 2, 1.1, 0.9, 1.0);
      if (i % 2 === 0) {
        builder.add(new THREE.SphereGeometry(s * 0.8, 6, 4), MOSS, px, py + s * 0.55, pz, 0, 0, 0, 1.15, 0.42, 1.05);
      }
    }
  }

  private buildVines(): void {
    const rng = createRng(8871);
    const builder = new ColoredMeshBuilder();
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + rng() * 0.22;
      const radius = 13.2 + rng() * 2.1;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      const drop = 3.6 + rng() * 5.2;
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        pts.push(new THREE.Vector3(x + Math.sin(t * 5 + i) * 0.3, -0.9 - drop * t, z + Math.cos(t * 4 + i) * 0.3));
      }
      builder.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.06, 4, false), 0x4f7f4a);
      for (let j = 1; j <= 4; j++) {
        const p = pts[j];
        builder.add(new THREE.SphereGeometry(0.15 + rng() * 0.12, 6, 4), j % 2 === 0 ? 0x79a85e : 0x5e9154, p.x + (rng() - 0.5) * 0.35, p.y, p.z + (rng() - 0.5) * 0.35, 0, 0, 0.3, 1.4, 0.42, 1.0);
      }
      if (i % 3 === 0) {
        builder.add(new THREE.SphereGeometry(0.12, 6, 4), i % 2 === 0 ? BLOSSOM_LIGHT : 0xfff0b8, x + 0.2, -0.6, z + 0.15);
      }
    }
    const mesh = builder.build(makeToonVertexMaterial(makeToonGradient()));
    if (mesh) {
      mesh.frustumCulled = false;
      mesh.name = 'SkyIslandVines';
      this.vineGroup.add(mesh);
      this.group.add(this.vineGroup);
    }
  }

  private buildCrystals(): void {
    const builder = new ColoredMeshBuilder();
    const spots = [
      { x: -1.0, y: -12.8, z: 1.2, s: 1.0 },
      { x: 1.8, y: -11.2, z: -2.6, s: 0.72 },
      { x: 3.6, y: -9.5, z: 3.0, s: 0.58 },
      { x: -3.8, y: -9.9, z: -1.8, s: 0.5 },
    ];
    for (const spot of spots) {
      builder.add(new THREE.OctahedronGeometry(1.05 * spot.s, 0), 0xa9e9ff, spot.x, spot.y, spot.z, 0.2, 0.5, 0.1, 0.7, 1.8, 0.7);
      builder.add(new THREE.OctahedronGeometry(0.5 * spot.s, 0), 0xd9f8ff, spot.x + 0.9, spot.y + 0.6, spot.z - 0.3, 0, 0.3, 0.2, 0.6, 1.2, 0.6);
    }
    const geo = builder.buildGeometry();
    if (geo) {
      this.crystalMesh = new THREE.Mesh(geo, this.crystalMat);
      this.crystalMesh.frustumCulled = false;
      this.crystalMesh.name = 'SkyIslandCrystals';
      this.group.add(this.crystalMesh);
    }
  }

  private buildChime(): void {
    this.chimePivot.position.copy(this.localChime);
    const builder = new ColoredMeshBuilder();
    builder.add(new THREE.CylinderGeometry(0.035, 0.035, 0.96, 5), 0xcbb48b, 0, -0.52, 0);
    builder.add(new THREE.CylinderGeometry(0.06, 0.06, 0.15, 6), BRASS, 0, -0.05, 0);
    builder.add(new THREE.CylinderGeometry(0.13, 0.3, 0.5, 10, 1, true), 0xe7bd62, 0, -1.08, 0);
    builder.add(new THREE.TorusGeometry(0.28, 0.045, 4, 12), 0xc89b42, 0, -1.33, 0, Math.PI / 2, 0, 0);
    builder.add(new THREE.SphereGeometry(0.1, 7, 5), 0xa87b2b, 0, -1.33, 0);
    // Clapper and little paper wish tags
    builder.add(new THREE.CylinderGeometry(0.06, 0.09, 0.36, 6), 0xcbb48b, 0, -1.42, 0);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      builder.add(new THREE.BoxGeometry(0.18, 0.32, 0.02), 0xfff3cf, Math.cos(a) * 0.44, -0.58, Math.sin(a) * 0.44, 0, a, 0.12);
      builder.add(new THREE.SphereGeometry(0.055, 6, 4), 0xe05a47, Math.cos(a) * 0.44, -0.4, Math.sin(a) * 0.44);
    }
    const mesh = builder.build(makeToonVertexMaterial(makeToonGradient()));
    if (mesh) {
      mesh.frustumCulled = false;
      this.chimePivot.add(mesh);
    }
    this.chimePivot.frustumCulled = false;
    this.group.add(this.chimePivot);
  }

  ringChime(): void {
    this.chimeSwingVel += 3.2;
    this.events.emit('sky-chime:rung', { position: this.chimePosition.clone() });
  }

  private updateChimeWorldPosition(): void {
    this.chimePosition.set(
      this.group.position.x + this.localChime.x,
      this.group.position.y + this.localChime.y - 1.0,
      this.group.position.z + this.localChime.z,
    );
  }

  update(dt: number, time: number, atm: AtmosphereState): void {
    this.group.position.y = this.baseY + Math.sin(time * SKY_ISLAND.bobSpeed) * SKY_ISLAND.bobAmplitude;
    this.group.rotation.y = Math.sin(time * 0.045) * 0.03;
    this.vineGroup.rotation.x = Math.sin(time * 0.45) * 0.022;
    this.vineGroup.rotation.z = Math.cos(time * 0.37) * 0.02;
    this.waterfallUniforms.uTime.value = time;
    if (this.pondMaterial) {
      this.pondMaterial.opacity = 0.84 + Math.sin(time * 1.3) * 0.03;
    }
    if (this.crystalMesh) {
      const pulse = 0.78 + Math.sin(time * 1.6) * 0.12 + atm.lampStrength * 0.12;
      this.crystalMat.opacity = Math.min(1, pulse);
      this.crystalMesh.scale.setScalar(0.98 + Math.sin(time * 1.2) * 0.035);
    }
    this.chimeSwingVel += -this.chimeSwing * 9 * dt;
    this.chimeSwingVel *= Math.exp(-1.8 * dt);
    this.chimeSwing += this.chimeSwingVel * dt;
    this.chimePivot.rotation.z = this.chimeSwing * 0.16;
    this.chimePivot.rotation.x = this.chimeSwing * 0.08;
    this.updateChimeWorldPosition();
  }

  dispose(): void {
    disposeObject3D(this.group);
    this.group.removeFromParent();
  }

  get topY(): number {
    return this.group.position.y;
  }

  getDebugSnapshot(): Record<string, unknown> {
    return {
      x: SKY_ISLAND.x,
      y: Number(this.group.position.y.toFixed(2)),
      z: SKY_ISLAND.z,
      chime: {
        x: Number(this.chimePosition.x.toFixed(1)),
        y: Number(this.chimePosition.y.toFixed(1)),
        z: Number(this.chimePosition.z.toFixed(1)),
      },
    };
  }
}
