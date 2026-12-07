import * as THREE from 'three';
import { CHALLENGES, type ChallengeDef } from '../config/v02Config';
import type { EventBus } from '../core/EventBus';
import type { VehicleState } from '../core/types';
import { ColoredMeshBuilder } from '../utils/ColoredMeshBuilder';
import type { SaveManager } from '../utils/SaveManager';
import type { TerrainSampler } from './../world/TerrainSampler';
import type { WaterSampler } from './../world/WaterSampler';

const FORWARD = new THREE.Vector3(0, 0, 1);

interface RingRuntime {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  radius: number;
  passed: boolean;
}

interface ChallengeRuntime {
  def: ChallengeDef;
  rings: RingRuntime[];
  mesh: THREE.InstancedMesh;
  gate: THREE.Mesh;
  gateMaterial: THREE.MeshBasicMaterial;
  unlocked: boolean;
}

interface ActiveRun {
  runtime: ChallengeRuntime;
  elapsed: number;
  nextRing: number;
  awayTime: number;
}

/**
 * Three optional scenic ring routes. Crossing a flower gate starts a quiet
 * personal-best timer; each ring chimes a rising note and refills 35 % boost.
 */
export class RingChallengeSystem {
  readonly group = new THREE.Group();
  private events: EventBus;
  private save: SaveManager;
  private challenges: ChallengeRuntime[] = [];
  private active: ActiveRun | null = null;
  private time = 0;
  private matrix = new THREE.Matrix4();
  private pos = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private scale = new THREE.Vector3(1, 1, 1);

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSampler,
    water: WaterSampler,
    events: EventBus,
    save: SaveManager,
  ) {
    this.events = events;
    this.save = save;

    const ringGeo = new THREE.TorusGeometry(2.6, 0.14, 5, 20);
    for (const def of CHALLENGES) {
      const unlocked = save.data.completedDeliveries.includes(def.unlockedBy);
      const ringMat = new THREE.MeshBasicMaterial({
        color: def.color,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.InstancedMesh(ringGeo, ringMat, def.rings.length);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.visible = unlocked;
      this.group.add(mesh);

      const rings: RingRuntime[] = [];
      for (let i = 0; i < def.rings.length; i++) {
        const ring = def.rings[i];
        const y =
          (ring.water ? water.getSurface(ring.x, ring.z, 0) : terrain.getHeight(ring.x, ring.z)) +
          (ring.yOffset ?? 2.2);
        const prev = i === 0 ? def.start : def.rings[i - 1];
        const next = i === def.rings.length - 1 ? null : def.rings[i + 1];
        const tx = (next ? next.x : ring.x) - prev.x;
        const tz = (next ? next.z : ring.z) - prev.z;
        const tangent = new THREE.Vector3(tx, -0.25, tz).normalize();
        const quaternion = new THREE.Quaternion().setFromUnitVectors(FORWARD, tangent);
        rings.push({
          position: new THREE.Vector3(ring.x, y, ring.z),
          quaternion,
          radius: ring.radius ?? 2.6,
          passed: false,
        });
      }

      const gateBuilder = new ColoredMeshBuilder();
      gateBuilder.add(new THREE.TorusGeometry(3.2, 0.1, 5, 20), def.color, 0, 0, 0);
      for (const side of [-1, 1]) {
        gateBuilder.add(new THREE.CylinderGeometry(0.08, 0.11, 3.0, 5), 0xfff0d0, side * 2.8, -1.8, 0, 0, 0, side * 0.12);
        gateBuilder.add(new THREE.IcosahedronGeometry(0.15, 0), def.color, side * 2.8, -3.1, 0);
      }
      const petalColors = [0xfff4dd, def.color, 0xffd98a, 0x9fd8ff, 0xffc6d9];
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        const rr = 3.2 + Math.sin(i * 2.3) * 0.08;
        gateBuilder.add(
          new THREE.IcosahedronGeometry(0.13 + (i % 3) * 0.025, 0),
          petalColors[i % petalColors.length],
          Math.cos(a) * rr,
          Math.sin(a) * rr,
          0.02,
        );
        if (i % 3 === 0) {
          gateBuilder.add(
            new THREE.IcosahedronGeometry(0.09, 0),
            0x6f9457,
            Math.cos(a + 0.12) * (rr + 0.1),
            Math.sin(a + 0.12) * (rr + 0.1),
            0.03,
          );
        }
      }
      const gateGeo = gateBuilder.buildGeometry();
      const gateMaterial = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: unlocked ? 0.92 : 0.28,
        depthWrite: false,
      });
      const gate = new THREE.Mesh(gateGeo ?? new THREE.TorusGeometry(3.2, 0.14, 6, 28), gateMaterial);
      const gateBase =
        (def.start.x > 40 && def.start.z > 100 ? water.getSurface(def.start.x, def.start.z, 0) : terrain.getHeight(def.start.x, def.start.z)) +
        3.2;
      gate.position.set(def.start.x, gateBase, def.start.z);
      const startRing = rings[0];
      const dir = new THREE.Vector3(startRing.position.x - def.start.x, 0, startRing.position.z - def.start.z);
      if (dir.lengthSq() > 0.001) {
        dir.normalize();
        gate.quaternion.setFromUnitVectors(FORWARD, dir);
      }
      gate.frustumCulled = false;
      gate.visible = unlocked;
      this.group.add(gate);

      this.challenges.push({ def, rings, mesh, gate, gateMaterial, unlocked });
      this.writeRingMatrices({ def, rings, mesh, gate, gateMaterial, unlocked });
    }
    scene.add(this.group);
  }

  isUnlocked(id: string): boolean {
    const challenge = this.challenges.find((c) => c.def.id === id);
    return challenge?.unlocked ?? false;
  }

  get bestTimes(): Record<string, number> {
    return this.save.data.challengeBestTimes;
  }

  /** Unlock can change after a delivery completes mid-session. */
  private refreshUnlocks(): void {
    for (const c of this.challenges) {
      const unlocked = this.save.data.completedDeliveries.includes(c.def.unlockedBy);
      if (unlocked !== c.unlocked) {
        c.unlocked = unlocked;
        c.mesh.visible = unlocked;
        c.gate.visible = unlocked;
        c.gateMaterial.opacity = unlocked ? 0.92 : 0.28;
      }
    }
  }

  private writeRingMatrices(c: ChallengeRuntime): void {
    const active = this.active && this.active.runtime === c ? this.active : null;
    for (let i = 0; i < c.rings.length; i++) {
      const ring = c.rings[i];
      let scale = 1;
      if (active) {
        if (i < active.nextRing) scale = 0.92;
        else if (i === active.nextRing) {
          const pulse = 1.06 + Math.sin(this.time * 5.2) * 0.07;
          scale = pulse;
        }
      } else {
        scale = 1 + Math.sin(this.time * 1.7 + i * 0.7) * 0.035;
      }
      this.pos.copy(ring.position);
      this.quat.copy(ring.quaternion);
      this.scale.setScalar(scale);
      this.matrix.compose(this.pos, this.quat, this.scale);
      c.mesh.setMatrixAt(i, this.matrix);
    }
    c.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, state: VehicleState): void {
    this.time += dt;
    this.refreshUnlocks();

    if (dt > 0) {
      if (!this.active) {
        for (const challenge of this.challenges) {
          if (!challenge.unlocked) continue;
          const d = Math.hypot(
            state.position.x - challenge.def.start.x,
            state.position.z - challenge.def.start.z,
          );
          if (d < 3.6) {
            this.beginChallenge(challenge);
            break;
          }
        }
      } else {
        this.tickRun(dt, state);
      }
    }

    for (const challenge of this.challenges) {
      this.writeRingMatrices(challenge);
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.4);
      challenge.gateMaterial.opacity = challenge.unlocked ? 0.78 + pulse * 0.16 : 0.24;
      if (this.active && this.active.runtime === challenge) {
        (challenge.mesh.material as THREE.MeshBasicMaterial).opacity = 0.64;
      } else {
        (challenge.mesh.material as THREE.MeshBasicMaterial).opacity = challenge.unlocked ? 0.44 : 0;
      }
    }
  }

  private beginChallenge(challenge: ChallengeRuntime): void {
    for (const c of challenge.rings) c.passed = false;
    this.active = { runtime: challenge, elapsed: 0, nextRing: 0, awayTime: 0 };
    this.events.emit('challenge:started', {
      challengeId: challenge.def.id,
      totalRings: challenge.rings.length,
    });
    this.events.emit('hint', {
      text: `风景挑战「${challenge.def.name}」· 穿过第一道光环`,
      duration: 4,
    });
  }

  private tickRun(dt: number, state: VehicleState): void {
    const run = this.active;
    if (!run) return;
    run.elapsed += dt;
    const ring = run.runtime.rings[run.nextRing];
    if (!ring) {
      this.finishRun(run);
      return;
    }
    const dx = state.position.x - ring.position.x;
    const dy = state.position.y + 0.7 - ring.position.y;
    const dz = state.position.z - ring.position.z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (distance < ring.radius + 0.9) {
      ring.passed = true;
      run.nextRing++;
      this.events.emit('challenge:ringPassed', {
        challengeId: run.runtime.def.id,
        ringIndex: run.nextRing - 1,
        totalRings: run.runtime.rings.length,
      });
      if (run.nextRing >= run.runtime.rings.length) {
        this.finishRun(run);
      }
      return;
    }

    // Leaving the route for a while silently cancels; no failure state.
    if (distance > 85) {
      run.awayTime += dt;
      if (run.awayTime > 5) {
        this.events.emit('challenge:cancelled', { challengeId: run.runtime.def.id });
        this.events.emit('hint', { text: '风景挑战已自然取消 · 风不催你', duration: 3 });
        this.active = null;
      }
    } else {
      run.awayTime = 0;
    }
  }

  private finishRun(run: ActiveRun): void {
    const seconds = Math.max(0.1, run.elapsed);
    const isBest = this.save.recordChallengeTime(run.runtime.def.id, seconds);
    this.events.emit('challenge:finished', {
      challengeId: run.runtime.def.id,
      timeSec: seconds,
      isNewBest: isBest,
    });
    this.events.emit('hint', {
      text: isBest
        ? `新纪录 · ${run.runtime.def.name} ${seconds.toFixed(1)} 秒`
        : `${run.runtime.def.name} · ${seconds.toFixed(1)} 秒`,
      duration: 4.6,
    });
    this.active = null;
  }

  get isRunning(): boolean {
    return this.active !== null;
  }

  get currentChallengeId(): string | null {
    return this.active?.runtime.def.id ?? null;
  }

  getDebugSnapshot(): Record<string, unknown> {
    return {
      active: this.active?.runtime.def.id ?? null,
      nextRing: this.active?.nextRing ?? 0,
      bestTimes: this.save.data.challengeBestTimes,
      unlocked: this.challenges.filter((c) => c.unlocked).map((c) => c.def.id),
    };
  }
}
