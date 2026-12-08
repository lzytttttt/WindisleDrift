import * as THREE from 'three';
import { LANDMARKS } from '../config/worldConfig';
import type { EventBus } from '../core/EventBus';
import type { TerrainSampler } from './TerrainSampler';

const PARTICLE_VERT = /* glsl */ `
attribute float aAlpha;
attribute float aSize;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (760.0 / max(-mv.z, 1.0));
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha;
  vColor = aColor;
}
`;

const PARTICLE_FRAG = /* glsl */ `
precision highp float;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  if (d > 0.5) discard;
  float core = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(vColor, core * vAlpha);
}
`;

const MAX_PARTICLES = 720;
const DURATION = 18;

const GOLD_PALETTE = [0xffe6a3, 0xffc45c, 0xfff6d8, 0xffae6b, 0xffd98a];

interface FireworkParticle {
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
}

/**
 * V5.4 100 % ceremony: a warm golden star-rain firework show above the camphor
 * station and a permanent "wind traveller" chime plaque. One points draw call
 * and one static plaque, all procedurally generated.
 */
export class CelebrationSystem {
  readonly group = new THREE.Group();
  readonly plaqueGroup = new THREE.Group();
  private terrain: TerrainSampler;
  private events: EventBus;
  private points: THREE.Points;
  private positions = new Float32Array(MAX_PARTICLES * 3);
  private colors = new Float32Array(MAX_PARTICLES * 3);
  private alphas = new Float32Array(MAX_PARTICLES);
  private sizes = new Float32Array(MAX_PARTICLES);
  private particles: FireworkParticle[] = [];
  private cursor = 0;
  private activeTimer = 0;
  private burstTimer = 0;
  private plaqueUnlocked = false;
  private chimeTimer = 0;

  constructor(scene: THREE.Scene, terrain: TerrainSampler, events: EventBus) {
    this.terrain = terrain;
    this.events = events;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.name = 'CelebrationFireworks';
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.visible = false;
    this.group.add(this.points);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, gravity: 1.5 });
      this.positions[i * 3 + 1] = -100;
    }

    this.buildPlaque();
    this.group.add(this.plaqueGroup);
    scene.add(this.group);
  }

  private buildPlaque(): void {
    const x = LANDMARKS.camphor.x + 4.6;
    const z = LANDMARKS.camphor.z + 4.2;
    const y = this.terrain.getHeight(x, z);
    this.plaqueGroup.position.set(x, y, z);
    this.plaqueGroup.rotation.y = -0.55;
    this.plaqueGroup.visible = false;

    const wood = new THREE.MeshToonMaterial({ color: 0x8b5e3c });
    const darkWood = new THREE.MeshToonMaterial({ color: 0x62432c });
    const brass = new THREE.MeshToonMaterial({ color: 0xd9a74a });

    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 2.0, 8), darkWood);
      post.position.set(side * 0.75, 1.0, 0);
      this.plaqueGroup.add(post);
    }
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.86, 0.1),
      new THREE.MeshBasicMaterial({ map: this.makePlaqueTexture() }),
    );
    board.position.set(0, 1.72, 0.02);
    this.plaqueGroup.add(board);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.1, 0.2), wood);
    cap.position.set(0, 2.2, 0.02);
    this.plaqueGroup.add(cap);

    for (let i = 0; i < 4; i++) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.46 + i * 0.05, 6), brass);
      tube.position.set(-0.44 + i * 0.28, 1.16, 0.12);
      this.plaqueGroup.add(tube);
    }
    const hanger = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.02, 4, 12, Math.PI), darkWood);
    hanger.position.set(0, 1.66, 0.12);
    hanger.rotation.z = Math.PI;
    this.plaqueGroup.add(hanger);
  }

  private makePlaqueTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 232;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const gradient = ctx.createLinearGradient(0, 0, 0, 232);
      gradient.addColorStop(0, '#fff7df');
      gradient.addColorStop(1, '#f2dfb4');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 512, 232);
      ctx.strokeStyle = '#b48a4a';
      ctx.lineWidth = 8;
      ctx.strokeRect(10, 10, 492, 212);
      ctx.strokeStyle = '#d9b46a';
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 24, 464, 184);
      ctx.fillStyle = '#4b3827';
      ctx.textAlign = 'center';
      ctx.font = '600 54px "Songti SC", "Microsoft YaHei", serif';
      ctx.fillText('晴风旅人纪念风铃牌', 256, 108);
      ctx.font = '400 26px "Songti SC", "Microsoft YaHei", serif';
      ctx.fillStyle = '#7a5a3a';
      ctx.fillText('愿每一次出发，都能被风温柔记住', 256, 160);
      ctx.font = '400 18px "Songti SC", "Microsoft YaHei", serif';
      ctx.fillStyle = '#9a7b52';
      ctx.fillText('WINDISLE DRIFT · 100%', 256, 198);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  setUnlocked(unlocked: boolean): void {
    this.plaqueUnlocked = unlocked;
    this.plaqueGroup.visible = unlocked;
  }

  get isActive(): boolean {
    return this.activeTimer > 0;
  }

  start(): void {
    this.activeTimer = DURATION;
    this.burstTimer = 0;
    this.plaqueGroup.visible = true;
    this.points.visible = true;
    this.events.emit('celebration:started', { seconds: DURATION });
  }

  update(dt: number, time: number): void {
    if (this.plaqueUnlocked) {
      this.plaqueGroup.rotation.z = Math.sin(time * 0.9) * 0.012;
      if (this.activeTimer > 0) {
        this.chimeTimer -= dt;
        if (this.chimeTimer <= 0) {
          this.chimeTimer = 4.2;
          this.events.emit('sky-chime:rung', { position: this.plaqueGroup.position });
        }
      }
    }

    if (this.activeTimer > 0) {
      this.activeTimer -= dt;
      this.burstTimer -= dt;
      if (this.burstTimer <= 0) {
        this.burstTimer = 0.55;
        const station = LANDMARKS.station;
        for (let b = 0; b < 2; b++) {
          this.spawnBurst(
            station.x + (Math.random() - 0.5) * 22,
            this.terrain.getHeight(station.x, station.z) + 18 + Math.random() * 12,
            station.z + 4 + (Math.random() - 0.5) * 20,
          );
        }
      }
    } else {
      this.points.visible = false;
    }

    let anyAlive = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (p.life <= 0) {
        this.alphas[i] = 0;
        continue;
      }
      anyAlive = true;
      p.life -= dt;
      p.vy -= p.gravity * dt;
      p.vx *= Math.exp(-0.35 * dt);
      p.vz *= Math.exp(-0.35 * dt);
      const i3 = i * 3;
      this.positions[i3] += p.vx * dt;
      this.positions[i3 + 1] += p.vy * dt;
      this.positions[i3 + 2] += p.vz * dt;
      const t = Math.max(0, p.life / p.maxLife);
      this.alphas[i] = t * t * (0.55 + 0.45 * Math.sin(time * 9 + i));
    }
    if (anyAlive) {
      this.points.visible = true;
      (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.points.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
      (this.points.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
      (this.points.geometry.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  private spawnBurst(x: number, y: number, z: number): void {
    const color = new THREE.Color(GOLD_PALETTE[Math.floor(Math.random() * GOLD_PALETTE.length)]);
    for (let n = 0; n < 64; n++) {
      const index = this.cursor;
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      const p = this.particles[index];
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 5 + Math.random() * 9;
      p.vx = Math.sin(phi) * Math.cos(theta) * speed;
      p.vy = Math.cos(phi) * speed * 0.92 + 2.2;
      p.vz = Math.sin(phi) * Math.sin(theta) * speed;
      p.gravity = 2.0 + Math.random() * 1.8;
      p.life = 2.1 + Math.random() * 1.8;
      p.maxLife = p.life;
      const i3 = index * 3;
      this.positions[i3] = x;
      this.positions[i3 + 1] = y;
      this.positions[i3 + 2] = z;
      const warm = 0.75 + Math.random() * 0.35;
      this.colors[i3] = color.r * warm;
      this.colors[i3 + 1] = color.g * warm;
      this.colors[i3 + 2] = color.b * warm;
      this.sizes[index] = 0.5 + Math.random() * 0.85;
      this.alphas[index] = 0.9;
    }
  }

  getDebugSnapshot(): Record<string, unknown> {
    return {
      active: this.activeTimer > 0,
      remaining: Number(Math.max(0, this.activeTimer).toFixed(1)),
      plaque: this.plaqueUnlocked,
    };
  }
}
