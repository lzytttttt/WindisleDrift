import { RESET_SPOTS, WORLD } from '../config/worldConfig';
import { VEHICLE } from '../config/vehicleConfig';
import type { EventBus } from '../core/EventBus';
import type { DriveInput, VehicleState } from '../core/types';
import { clamp, damp, lerp } from '../core/utils';
import { createVehicleState } from '../core/types';
import type { TerrainSampler } from '../world/TerrainSampler';
import type { WaterSampler } from '../world/WaterSampler';

interface Obstacle {
  x: number;
  z: number;
  radius: number;
}

const TWO_PI = Math.PI * 2;

/**
 * Lightweight custom four-point vehicle physics. No physics engine:
 * analytic terrain height, wave buoyancy and three hysteresis-guarded
 * amphibious modes keep the transition silky on land, snow, creek and sea.
 *
 * v0.2 adds speed-sensitive steering, a hold-Space drift with mini-turbo,
 * a replenishing wind boost gauge, beach anti-stuck assistance and smooth
 * tangential collision sliding.
 */
export class AmphibiousPhysics {
  readonly state: VehicleState;
  private terrain: TerrainSampler;
  private water: WaterSampler;
  private events: EventBus;
  private obstacles: Obstacle[] = [];
  private bodyY = 0;
  private waterVel = 0;
  private airOffset = 0;
  private airVel = 0;
  private wasJumpDown = false;
  private pitchSmooth = 0;
  private rollSmooth = 0;
  private boundaryHintTimer = 0;
  private normal = { x: 0, y: 1, z: 0 };
  private boostCapacity: number = VEHICLE.boostCapacity;
  private boostRegenTimer = 0;
  private driftThreshold: number = VEHICLE.driftChargeTime;
  private jumpCooldown = 0;
  private impactCooldown = 0;
  private prevAlong = 0;
  private dialogueBrake = false;

  constructor(terrain: TerrainSampler, water: WaterSampler, events: EventBus) {
    this.terrain = terrain;
    this.water = water;
    this.events = events;
    const spawn = WORLD.spawn;
    const ground = terrain.getHeight(spawn.x, spawn.z);
    this.state = createVehicleState(spawn.x, ground + VEHICLE.rideHeight, spawn.z);
    this.state.heading = spawn.heading;
    this.state.boostCapacity = this.boostCapacity;
    this.state.boost = this.boostCapacity;
    this.bodyY = this.state.position.y;
    this.updateSurfaceBiome();
    this.state.currentRegion = terrain.getRegion(spawn.x, spawn.z, ground);
  }

  addObstacle(x: number, z: number, radius: number): void {
    this.obstacles.push({ x, z, radius });
  }

  clearObstacles(): void {
    this.obstacles.length = 0;
  }

  /** Star-shard milestone: +30 % boost reservoir. */
  setBoostCapacity(capacity: number): void {
    this.boostCapacity = capacity;
    this.state.boostCapacity = capacity;
    this.state.boost = Math.min(capacity, Math.max(this.state.boost, capacity));
  }

  /** Star-shard milestone: shorter drift charge. */
  setDriftThreshold(seconds: number): void {
    this.driftThreshold = seconds;
  }

  refillBoost(amount: number): void {
    this.state.boost = clamp(this.state.boost + amount, 0, this.boostCapacity);
    if (this.state.boost >= this.boostCapacity) this.boostRegenTimer = 0;
  }

  /** Dialogue mode gently holds the Gull still on slopes. */
  setDialogueBrake(active: boolean): void {
    this.dialogueBrake = active;
  }

  resetToNearest(): void {
    let best = RESET_SPOTS[0];
    let bestDist = Infinity;
    for (const spot of RESET_SPOTS) {
      const ground = this.terrain.getHeight(spot.x, spot.z);
      if (ground < 0.6 || this.terrain.getSlopeDegrees(spot.x, spot.z) > 28) continue;
      const d = Math.hypot(spot.x - this.state.position.x, spot.z - this.state.position.z);
      if (d < bestDist) {
        bestDist = d;
        best = spot;
      }
    }
    const ground = this.terrain.getHeight(best.x, best.z);
    this.state.position.x = best.x;
    this.state.position.z = best.z;
    this.state.position.y = ground + VEHICLE.rideHeight;
    this.state.velocity.x = 0;
    this.state.velocity.y = 0;
    this.state.velocity.z = 0;
    this.state.speed = 0;
    this.state.heading = 0;
    this.state.mode = 'LAND';
    this.state.amphibiousMorph = 0;
    this.state.pitch = 0;
    this.state.roll = 0;
    this.state.steerAngle = 0;
    this.state.waterDepth = 0;
    this.state.drifting = false;
    this.state.driftTime = 0;
    this.state.driftCharge = 0;
    this.state.miniTurbo = 0;
    this.state.visualSlipYaw = 0;
    this.state.longitudinalAccel = 0;
    this.state.suspensionDip = 0;
    this.state.beachAssist = 0;
    this.bodyY = this.state.position.y;
    this.waterVel = 0;
    this.airOffset = 0;
    this.airVel = 0;
    this.prevAlong = 0;
    this.updateSurfaceBiome();
    this.state.currentRegion = this.terrain.getRegion(best.x, best.z, ground);
    this.events.emit('hint', { text: '海风把你送回了最近的安全岸边', duration: 3.2 });
    this.events.emit('vehicle-mode', { mode: 'LAND' });
  }

  private updateSurfaceBiome(): void {
    const h = this.terrain.getHeight(this.state.position.x, this.state.position.z);
    this.terrain.getBiomeWeights(this.state.position.x, this.state.position.z, h, this.state.surfaceBiome);
  }

  update(dt: number, input: DriveInput, time: number): void {
    const s = this.state;
    const px = s.position.x;
    const pz = s.position.z;
    const terrainY = this.terrain.getHeight(px, pz);
    const waterSurface = this.water.getSurface(px, pz, time);
    const depth = Math.max(0, waterSurface - terrainY);
    s.waterDepth = depth;
    this.terrain.getNormal(px, pz, this.normal);

    // --- three-mode state machine with hysteresis ------------------------
    let mode = s.mode;
    if (mode === 'LAND') {
      if (depth >= VEHICLE.floatEnter) mode = 'WATER_FLOAT';
      else if (depth >= VEHICLE.wadeEnter) mode = 'SHALLOW_WADE';
    } else if (mode === 'SHALLOW_WADE') {
      if (depth >= VEHICLE.floatEnter) mode = 'WATER_FLOAT';
      else if (depth < VEHICLE.wadeExit) mode = 'LAND';
    } else {
      if (depth < VEHICLE.floatExit) mode = 'SHALLOW_WADE';
    }

    let enteredWater = false;
    if (mode !== s.mode) {
      s.mode = mode;
      if (mode === 'WATER_FLOAT') {
        enteredWater = true;
        this.waterVel = 0;
        this.bodyY = s.position.y - this.airOffset;
        const impact = Math.abs(s.speed);
        if (impact > 2.5) this.events.emit('splash', { strength: clamp(impact / 14, 0.25, 1.6) });
        s.suspensionDip = -0.14;
        s.beachAssist = 0;
        if (impact > 5) this.events.emit('vehicle:impactShake', { strength: clamp(impact / 70, 0.02, 0.12) });
      }
      this.events.emit('vehicle-mode', { mode });
    }

    const landMorph = mode === 'WATER_FLOAT' ? 1 : 0;
    s.amphibiousMorph = damp(s.amphibiousMorph, landMorph, VEHICLE.morphSpeed * 1.35, dt);

    // --- wind boost gauge ------------------------------------------------
    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    this.impactCooldown = Math.max(0, this.impactCooldown - dt);
    const wantsBoost = input.boost && s.boost > 0.4;
    if (wantsBoost) {
      s.boost = Math.max(0, s.boost - VEHICLE.boostDrain * dt);
      this.boostRegenTimer = VEHICLE.boostRegenDelay;
    } else {
      this.boostRegenTimer = Math.max(0, this.boostRegenTimer - dt);
      if (this.boostRegenTimer <= 0) {
        s.boost = Math.min(this.boostCapacity, s.boost + VEHICLE.boostRegen * dt);
      }
    }
    const boostActive = wantsBoost || (input.boost && s.boost > 0);
    s.isBoosting = boostActive;

    // --- speed-sensitive steering ---------------------------------------
    s.miniTurbo = Math.max(0, s.miniTurbo - dt);
    const maxSpeed =
      mode === 'WATER_FLOAT'
        ? boostActive
          ? VEHICLE.boostWaterSpeed
          : VEHICLE.maxWaterSpeed
        : mode === 'SHALLOW_WADE'
          ? VEHICLE.maxShallowSpeed
          : boostActive
            ? VEHICLE.boostLandSpeed
            : VEHICLE.maxLandSpeed;
    const speedRatio = clamp(Math.abs(s.speed) / maxSpeed, 0, 1);

    const steerTarget = input.steer * VEHICLE.steerMax;
    const steerLambda = input.steer === 0 ? VEHICLE.steerReleaseSmooth : VEHICLE.steerSmooth;
    s.steerAngle = damp(s.steerAngle, steerTarget, steerLambda, dt);

    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    const rx = Math.cos(s.heading);
    const rz = -Math.sin(s.heading);

    let along = s.velocity.x * fx + s.velocity.z * fz;
    let lateral = s.velocity.x * rx + s.velocity.z * rz;

    // --- drift entry / exit ----------------------------------------------
    const wasDrifting = s.drifting;
    let drifting = s.drifting;
    if (drifting) {
      if (!input.jump || mode === 'WATER_FLOAT' || Math.abs(along) < 6) drifting = false;
    } else if (
      input.jump &&
      !this.wasJumpDown &&
      mode !== 'WATER_FLOAT' &&
      Math.abs(along) > 8 &&
      Math.abs(input.steer) > 0.12
    ) {
      drifting = true;
      s.driftTime = 0;
      s.driftCharge = 0;
      this.events.emit('vehicle:driftStart', { isSnow: s.surfaceBiome.snow > 0.45 });
    }

    if (drifting) {
      s.driftTime += dt;
      s.driftCharge = clamp(s.driftTime / this.driftThreshold, 0, 1);
    }

    if (wasDrifting && !drifting) {
      const charged = s.driftTime >= this.driftThreshold;
      if (charged) {
        s.miniTurbo = VEHICLE.miniTurboDuration;
        this.events.emit('vehicle:miniTurbo', { intensity: 1 });
      }
      this.events.emit('vehicle:driftEnd', { charged });
      s.driftTime = 0;
      s.driftCharge = 0;
    }
    s.drifting = drifting;

    let grip: number = VEHICLE.meadowGrip;
    if (mode === 'WATER_FLOAT') grip = VEHICLE.waterGrip;
    else if (s.surfaceBiome.snow > 0.5) grip = VEHICLE.snowGrip;
    else if (s.surfaceBiome.road > 0.3 || s.surfaceBiome.sand > 0.55) grip = VEHICLE.landGrip;
    if (drifting) {
      grip *= s.surfaceBiome.snow > 0.5 ? VEHICLE.driftGripSnow : VEHICLE.driftGripLand;
    }

    const accel =
      mode === 'WATER_FLOAT'
        ? VEHICLE.waterAccel
        : mode === 'SHALLOW_WADE'
          ? VEHICLE.shallowAccel
          : VEHICLE.landAccel;

    let alongAccel = 0;
    if (input.throttle !== 0) {
      if (along * input.throttle < -0.2) {
        alongAccel += input.throttle * VEHICLE.brakePower;
      } else {
        alongAccel += input.throttle * accel;
      }
    }
    if (drifting) alongAccel += 1.8;

    // --- beach anti-stuck assist ----------------------------------------
    let assistTarget = 0;
    if (mode !== 'LAND' && input.throttle > 0.2) {
      const aheadX = px + fx * 2.5;
      const aheadZ = pz + fz * 2.5;
      const aheadGround = this.terrain.getHeight(aheadX, aheadZ);
      const hullBottom = terrainY + 0.18;
      const shoreRise = aheadGround - hullBottom;
      if (shoreRise > -0.05 && waterSurface - aheadGround < 1.1) {
        assistTarget = clamp(0.45 + shoreRise * 0.35, 0.35, 1);
      }
    }
    s.beachAssist = damp(s.beachAssist, assistTarget, 7, dt);
    if (s.beachAssist > 0.01) {
      alongAccel += VEHICLE.beachAssistForce * input.throttle * s.beachAssist;
    }

    // gravity along the slope (normal points uphill)
    const slopeScale = mode === 'WATER_FLOAT' ? 0.0 : this.normal.y < 0.65 ? 12.0 : VEHICLE.slopeAccel;
    alongAccel += (this.normal.x * fx + this.normal.z * fz) * slopeScale;
    lateral += (this.normal.x * rx + this.normal.z * rz) * slopeScale * dt;

    // rolling + aerodynamic drag
    const drag =
      mode === 'WATER_FLOAT'
        ? 1.15
        : mode === 'SHALLOW_WADE'
          ? 1.9
          : s.surfaceBiome.snow > 0.5
            ? 0.75
            : VEHICLE.rollingDrag;
    alongAccel -= Math.sign(along) * drag;
    alongAccel -= along * Math.abs(along) * VEHICLE.airDrag;

    if (this.normal.y < 0.65 && Math.sign(input.throttle) === Math.sign(along) && Math.abs(along) > 2) {
      alongAccel *= 0.35;
    }

    if (this.dialogueBrake) {
      alongAccel = -along * 9;
    }

    if (s.miniTurbo > 0) alongAccel += VEHICLE.miniTurboAccel;
    along += alongAccel * dt;
    const effectiveMax = maxSpeed * (s.miniTurbo > 0 ? VEHICLE.miniTurboSpeedScale : 1);
    if (along > effectiveMax) along = damp(along, effectiveMax, 8, dt);
    if (along < -VEHICLE.reverseSpeed * (mode === 'WATER_FLOAT' ? 1.35 : 1)) {
      along = -VEHICLE.reverseSpeed * (mode === 'WATER_FLOAT' ? 1.35 : 1);
    }

    // lateral grip: snow slides, water glides, drift deliberately lets go
    lateral *= Math.exp(-grip * dt);
    lateral = clamp(lateral, -9, 9);

    s.velocity.x = fx * along + rx * lateral;
    s.velocity.z = fz * along + rz * lateral;

    // steering rotates the heading; reverse flips the wheel geometry
    const steerRate = lerp(
      VEHICLE.steerRateLow,
      VEHICLE.steerRateHigh,
      Math.pow(speedRatio, 0.85),
    );
    const driftTurnBonus = drifting ? 1 + VEHICLE.driftYawBonus : 1;
    const turnFactor = clamp(Math.abs(along) / 3.2, 0, 1);
    if (Math.abs(along) > 0.05) {
      const steerNorm = s.steerAngle / VEHICLE.steerMax;
      s.heading -= steerNorm * steerRate * driftTurnBonus * turnFactor * Math.sign(along) * dt;
    }
    s.heading = ((s.heading + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;

    const driftSlipTarget = drifting
      ? (s.steerAngle / VEHICLE.steerMax) * VEHICLE.driftVisualSlip * (0.7 + s.driftCharge * 0.3)
      : 0;
    s.visualSlipYaw = damp(s.visualSlipYaw, driftSlipTarget, drifting ? 7 : 10, dt);

    const accelMeasured = (along - this.prevAlong) / Math.max(dt, 0.0001);
    s.longitudinalAccel = clamp(accelMeasured, -34, 34);
    this.prevAlong = along;
    s.speed = along;

    // integrate horizontal position
    s.position.x += s.velocity.x * dt;
    s.position.z += s.velocity.z * dt;

    // --- soft boundary current ------------------------------------------
    const dist = Math.hypot(s.position.x, s.position.z);
    if (dist > WORLD.boundaryRadius) {
      const overshoot = (dist - WORLD.boundaryRadius) / 28;
      const push = clamp(overshoot, 0, 1.6) * VEHICLE.boundaryForce;
      s.velocity.x += (-s.position.x / dist) * push * dt;
      s.velocity.z += (-s.position.z / dist) * push * dt;
      this.boundaryHintTimer -= dt;
      if (this.boundaryHintTimer <= 0) {
        this.boundaryHintTimer = 10;
        this.events.emit('hint', { text: '温柔的归航洋流，正把你带回风屿', duration: 3.4 });
      }
    }
    if (dist > 256) {
      const k = 256 / dist;
      s.position.x *= k;
      s.position.z *= k;
      s.velocity.x *= 0.4;
      s.velocity.z *= 0.4;
    }

    // --- static cylinder obstacles (soft tangential slide) ---------------
    for (const ob of this.obstacles) {
      const dx = s.position.x - ob.x;
      const dz = s.position.z - ob.z;
      const minDist = ob.radius + 1.15;
      const d = Math.hypot(dx, dz);
      if (d < minDist && d > 0.0001) {
        const nx = dx / d;
        const nz = dz / d;
        s.position.x = ob.x + nx * minDist;
        s.position.z = ob.z + nz * minDist;
        const inward = s.velocity.x * nx + s.velocity.z * nz;
        if (inward < 0) {
          const impact = -inward;
          const tx = -nz;
          const tz = nx;
          const tangential = s.velocity.x * tx + s.velocity.z * tz;
          s.velocity.x = tx * tangential * VEHICLE.collisionTangentialKeep + nx * impact * 0.1;
          s.velocity.z = tz * tangential * VEHICLE.collisionTangentialKeep + nz * impact * 0.1;
          if (impact > 1.6 && this.impactCooldown <= 0) {
            this.impactCooldown = 0.45;
            this.events.emit('vehicle:impactShake', { strength: clamp(impact / 55, 0.03, 0.12) });
          }
        }
      }
    }

    // --- vertical body height / pitch / roll -----------------------------
    const fl = this.sampleCorner(-1, 1, mode, time);
    const fr = this.sampleCorner(1, 1, mode, time);
    const bl = this.sampleCorner(-1, -1, mode, time);
    const br = this.sampleCorner(1, -1, mode, time);
    const avg = (fl + fr + bl + br) * 0.25;
    const frontAvg = (fl + fr) * 0.5;
    const rearAvg = (bl + br) * 0.5;
    const rightAvg = (fr + br) * 0.5;
    const leftAvg = (fl + bl) * 0.5;

    let targetPitch = Math.atan2(frontAvg - rearAvg, VEHICLE.wheelBase * 2);
    let targetRoll = Math.atan2(rightAvg - leftAvg, VEHICLE.wheelHalfWidth * 2);
    if (mode !== 'WATER_FLOAT') {
      targetPitch = clamp(targetPitch, -0.35, 0.35);
      targetRoll = clamp(targetRoll, -0.3, 0.3);
    } else {
      targetPitch *= 0.8;
      targetRoll *= 0.8;
    }
    const attitudeSpeed = mode === 'WATER_FLOAT' ? 4.6 : 6.8;
    this.pitchSmooth = damp(this.pitchSmooth, targetPitch, attitudeSpeed, dt);
    this.rollSmooth = damp(this.rollSmooth, targetRoll, attitudeSpeed, dt);
    s.pitch = this.pitchSmooth;
    s.roll = this.rollSmooth;

    // jump / wave hop (skip when the same press just started a drift)
    const wasAirborne = this.airOffset > 0.01;
    if (
      input.jump &&
      !this.wasJumpDown &&
      !s.drifting &&
      this.jumpCooldown <= 0 &&
      this.airOffset <= 0.001
    ) {
      this.airVel = mode === 'WATER_FLOAT' ? 2.7 : 3.4;
      this.airOffset = 0.001;
      this.jumpCooldown = VEHICLE.jumpCooldown;
    }
    this.wasJumpDown = input.jump;
    if (this.airOffset > 0 || this.airVel !== 0) {
      this.airOffset += this.airVel * dt;
      this.airVel -= 15 * dt;
      if (this.airOffset <= 0) {
        this.airOffset = 0;
        this.airVel = 0;
        if (wasAirborne) {
          s.suspensionDip = -0.18;
          this.events.emit('vehicle:impactShake', { strength: 0.08 });
        }
      }
    }

    if (mode === 'WATER_FLOAT') {
      const target = avg + VEHICLE.floatOffset;
      this.waterVel += (target - this.bodyY) * VEHICLE.buoyancySpring * dt;
      this.waterVel *= Math.exp(-VEHICLE.buoyancyDamping * dt);
      this.waterVel = clamp(this.waterVel, -4, 4);
      this.bodyY += this.waterVel * dt;
      s.velocity.y = this.waterVel;
    } else {
      const target = avg + VEHICLE.rideHeight;
      const prev = this.bodyY;
      this.bodyY = damp(this.bodyY, target, mode === 'SHALLOW_WADE' ? 8 : 11, dt);
      s.velocity.y = (this.bodyY - prev) / Math.max(dt, 0.0001);
      this.waterVel = 0;
    }
    s.position.y = this.bodyY + this.airOffset;

    // springs relax back to rest without disturbing physics
    s.suspensionDip = damp(s.suspensionDip, 0, 7.5, dt);

    if (enteredWater) s.beachAssist = 0;
    this.updateSurfaceBiome();
    s.currentRegion = this.terrain.getRegion(s.position.x, s.position.z, terrainY);
  }

  private sampleCorner(side: number, front: number, mode: VehicleState['mode'], time: number): number {
    const s = this.state;
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    const rx = Math.cos(s.heading);
    const rz = -Math.sin(s.heading);
    const x = s.position.x + rx * side * VEHICLE.wheelHalfWidth + fx * front * VEHICLE.wheelHalfBase;
    const z = s.position.z + rz * side * VEHICLE.wheelHalfWidth + fz * front * VEHICLE.wheelHalfBase;
    if (mode === 'WATER_FLOAT') return this.water.getSurface(x, z, time);
    return this.terrain.getHeight(x, z);
  }
}
