import { RESET_SPOTS, WORLD } from '../config/worldConfig';
import { VEHICLE } from '../config/vehicleConfig';
import { DRIVE_FEEL } from '../config/v13Config';
import type { FlightPlatform, ThermalColumn } from '../config/v03Config';
import type { EventBus } from '../core/EventBus';
import type { DriveInput, ObstacleCircle, VehicleState } from '../core/types';
import { clamp, damp, lerp } from '../core/utils';
import { createVehicleState } from '../core/types';
import { SpatialGrid } from '../utils/SpatialGrid';
import type { TerrainSampler } from '../world/TerrainSampler';
import type { WaterSampler } from '../world/WaterSampler';
import {
  captureKinematicSample,
  createKinematicSample,
  interpolateRenderState,
  type KinematicSample,
} from './vehicleInterpolation';
import {
  effectiveSteerMax,
  shouldConsumeJumpBuffer,
  stepSteerInput,
  stepThrottleInput,
} from './driveFeel';

interface DynamicObstacle extends ObstacleCircle {
  active: boolean;
}

const TWO_PI = Math.PI * 2;
const GLIDING_BASE_SINK = -2.4;
const GLIDING_TURN_RATE = 1.4;
const GLIDING_CRUISE_MIN = 15;
const GLIDING_CRUISE_MAX = 24;
const THERMAL_CLIMB = 7.5;

/**
 * Lightweight custom four-point vehicle physics. No physics engine:
 * analytic terrain height, wave buoyancy and four hysteresis-guarded
 * amphibious / flight modes keep the transition silky on land, snow, creek,
 * sea and in the open sky.
 *
 * v0.2 adds speed-sensitive steering, a hold-Space drift with mini-turbo,
 * a replenishing wind boost gauge, beach anti-stuck assistance and smooth
 * tangential collision sliding.
 *
 * v0.3 adds the wind glider (GLIDING), thermal updrafts, cliff freefall and
 * landing support for the floating sky island.
 */
export class AmphibiousPhysics {
  readonly state: VehicleState;
  private terrain: TerrainSampler;
  private water: WaterSampler;
  private events: EventBus;
  private obstacleGrid = new SpatialGrid<ObstacleCircle>(16);
  private nearbyObstacles: ObstacleCircle[] = [];
  private dynamicObstacle: DynamicObstacle = { x: 0, z: 0, radius: 0, active: false };
  private thermalColumns: ThermalColumn[] = [];
  private flightPlatforms: FlightPlatform[] = [];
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
  private sailingSpeedScale = 1;
  private walkSpeedScale = 1;
  private glidingVertical = -1.4;
  private thermalTime = 0;
  private thermalHintTimer = 0;
  private lastThermalName = '';
  private inThermal = false;
  private landingHold = 0;
  private jumpHoldTime = 0;
  // ---- v1.3 feel + fixed-step render interpolation ----------------------
  private steerInput = 0;
  private smoothThrottle = 0;
  private jumpBufferTimer = 0;
  private prevSample: KinematicSample = createKinematicSample();
  private renderState: VehicleState;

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
    this.renderState = createVehicleState(this.state.position.x, this.state.position.y, this.state.position.z);
    this.syncSnapshots();
  }

  /** v1.3: snap the interpolation history (teleport / reset / first frame). */
  private syncSnapshots(): void {
    captureKinematicSample(this.state, this.prevSample);
    interpolateRenderState(this.renderState, this.state, this.prevSample, 1);
  }

  /**
   * v1.3: interpolated visual state for the current render frame. Logic
   * systems keep reading the authoritative `state`; camera, vehicle model,
   * shadows and VFX consume this smooth snapshot.
   */
  getRenderState(alpha: number): VehicleState {
    return interpolateRenderState(this.renderState, this.state, this.prevSample, alpha);
  }

  addObstacle(x: number, z: number, radius: number): void {
    this.obstacleGrid.insert(x, z, { x, z, radius });
  }

  /**
   * Zero-allocation look-ahead query for the scenic autopilot. The caller's
   * array is reused; the dynamic tram collider is appended when active.
   */
  queryObstacles(x: number, z: number, out: ObstacleCircle[]): ObstacleCircle[] {
    this.obstacleGrid.query(x, z, this.nearbyObstacles);
    out.length = 0;
    for (let i = 0; i < this.nearbyObstacles.length; i++) out.push(this.nearbyObstacles[i]);
    if (this.dynamicObstacle.active) out.push(this.dynamicObstacle);
    return out;
  }

  clearObstacles(): void {
    this.obstacleGrid.clear();
  }

  setThermalColumns(columns: ThermalColumn[]): void {
    this.thermalColumns = columns;
  }

  setFlightPlatforms(platforms: FlightPlatform[]): void {
    this.flightPlatforms = platforms;
  }

  /** Soft moving collider used by the sea tram. */
  setDynamicObstacle(x: number, z: number, radius: number, active: boolean): void {
    this.dynamicObstacle.x = x;
    this.dynamicObstacle.z = z;
    this.dynamicObstacle.radius = radius;
    this.dynamicObstacle.active = active;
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

  /** v0.9: campfire sailing buff gently raises the water cruise ceiling. */
  setSailingSpeedScale(scale: number): void {
    this.sailingSpeedScale = Math.min(1.4, Math.max(0.8, scale));
  }

  /** v0.9: 轻快步履 buff softly raises the on-foot driving ceiling. */
  setWalkSpeedScale(scale: number): void {
    this.walkSpeedScale = Math.min(1.25, Math.max(0.85, scale));
  }

  /** Debug / title-screen helper that also aligns the internal vertical spring. */
  teleport(x: number, y: number, z: number, mode: VehicleState['mode'] = 'LAND'): void {
    const s = this.state;
    s.position.x = x;
    s.position.y = y;
    s.position.z = z;
    s.velocity.x = 0;
    s.velocity.y = 0;
    s.velocity.z = 0;
    s.speed = 0;
    s.mode = mode;
    s.altitude = 0;
    s.gliderMorph = 0;
    s.gliderBank = 0;
    s.thermalLift = 0;
    s.drifting = false;
    s.driftTime = 0;
    s.driftCharge = 0;
    s.suspensionDip = 0;
    this.bodyY = y;
    this.airOffset = 0;
    this.airVel = 0;
    this.waterVel = 0;
    this.glidingVertical = -1.4;
    this.prevAlong = 0;
    this.landingHold = 0;
    this.jumpHoldTime = 0;
    this.steerInput = 0;
    this.smoothThrottle = 0;
    this.jumpBufferTimer = 0;
    this.wasJumpDown = false;
    this.syncSnapshots();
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
    this.state.altitude = 0;
    this.state.gliderMorph = 0;
    this.state.gliderBank = 0;
    this.state.thermalLift = 0;
    this.bodyY = this.state.position.y;
    this.waterVel = 0;
    this.airOffset = 0;
    this.airVel = 0;
    this.prevAlong = 0;
    this.thermalTime = 0;
    this.inThermal = false;
    this.landingHold = 0;
    this.jumpHoldTime = 0;
    this.steerInput = 0;
    this.smoothThrottle = 0;
    this.jumpBufferTimer = 0;
    this.wasJumpDown = false;
    this.pitchSmooth = 0;
    this.rollSmooth = 0;
    this.updateSurfaceBiome();
    this.state.currentRegion = this.terrain.getRegion(best.x, best.z, ground);
    this.syncSnapshots();
    this.events.emit('hint', { text: '海风把你送回了最近的安全岸边', duration: 3.2 });
    this.events.emit('vehicle-mode', { mode: 'LAND' });
  }

  private updateSurfaceBiome(): void {
    const h = this.terrain.getHeight(this.state.position.x, this.state.position.z);
    this.terrain.getBiomeWeights(this.state.position.x, this.state.position.z, h, this.state.surfaceBiome);
  }

  /** Floating island top when the hull is above its lawn, otherwise null. */
  private getPlatformTop(x: number, z: number, y: number): number | null {
    let best: number | null = null;
    for (const platform of this.flightPlatforms) {
      if (Math.hypot(x - platform.x, z - platform.z) > platform.radius) continue;
      const top = platform.getTopY();
      if (y >= top - 0.35 && (best === null || top > best)) best = top;
    }
    return best;
  }

  private sampleThermal(x: number, z: number, y: number): ThermalColumn | null {
    for (const column of this.thermalColumns) {
      if (Math.hypot(x - column.x, z - column.z) > column.radius) continue;
      if (y < column.baseY - 2.5 || y > column.topY) continue;
      return column;
    }
    return null;
  }

  private updateThermalFeedback(column: ThermalColumn | null, dt: number): void {
    const s = this.state;
    if (column) {
      if (!this.inThermal || this.lastThermalName !== column.name) {
        this.inThermal = true;
        this.lastThermalName = column.name;
        this.thermalHintTimer = 0;
        this.events.emit('vehicle:thermal', { active: true, name: column.name });
      }
      s.thermalLift = 1;
      this.thermalHintTimer -= dt;
      if (this.thermalHintTimer <= 0 && s.mode !== 'GLIDING') {
        this.thermalHintTimer = 4.8;
        this.events.emit('hint', {
          text: '暖气流正在托起海鸥号 · 按 Space 展开滑翔翼',
          duration: 3.0,
        });
      }
    } else {
      if (this.inThermal) {
        this.inThermal = false;
        this.events.emit('vehicle:thermal', { active: false, name: this.lastThermalName });
      }
      s.thermalLift = 0;
    }
  }

  update(dt: number, input: DriveInput, time: number): void {
    const s = this.state;
    captureKinematicSample(s, this.prevSample);
    const jumpPressed = input.jump && !this.wasJumpDown;
    if (jumpPressed) this.jumpBufferTimer = DRIVE_FEEL.jumpBufferSeconds;
    else this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    const px = s.position.x;
    const pz = s.position.z;
    const terrainY = this.terrain.getHeight(px, pz);
    const platformY = this.getPlatformTop(px, pz, s.position.y);
    const groundY = platformY !== null ? Math.max(terrainY, platformY) : terrainY;
    const waterSurface = this.water.getSurface(px, pz, time);
    const depth = Math.max(0, waterSurface - terrainY);
    const effectiveDepth = platformY !== null ? 0 : depth;
    s.waterDepth = depth;
    this.terrain.getNormal(px, pz, this.normal);
    this.jumpHoldTime = input.jump ? this.jumpHoldTime + dt : 0;

    const thermal = this.sampleThermal(px, pz, s.position.y);
    this.updateThermalFeedback(thermal, dt);

    if (s.mode === 'GLIDING') {
      this.updateGliding(dt, input, groundY, waterSurface, effectiveDepth, platformY, thermal);
      this.wasJumpDown = input.jump;
      this.finishFrame(groundY, waterSurface);
      return;
    }

    // --- three-mode state machine with hysteresis ------------------------
    let mode = s.mode;
    if (this.airOffset <= 0.06) {
      if (mode === 'LAND') {
        if (effectiveDepth >= VEHICLE.floatEnter) mode = 'WATER_FLOAT';
        else if (effectiveDepth >= VEHICLE.wadeEnter) mode = 'SHALLOW_WADE';
      } else if (mode === 'SHALLOW_WADE') {
        if (effectiveDepth >= VEHICLE.floatEnter) mode = 'WATER_FLOAT';
        else if (effectiveDepth < VEHICLE.wadeExit) mode = 'LAND';
      } else if (mode === 'WATER_FLOAT') {
        if (effectiveDepth < VEHICLE.floatExit) mode = 'SHALLOW_WADE';
      }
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
    s.gliderMorph = damp(s.gliderMorph, 0, 8.5, dt);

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
    this.landingHold = Math.max(0, this.landingHold - dt);

    // --- speed-sensitive steering ---------------------------------------
    s.miniTurbo = Math.max(0, s.miniTurbo - dt);
    const maxSpeed =
      mode === 'WATER_FLOAT'
        ? (boostActive
            ? VEHICLE.boostWaterSpeed
            : VEHICLE.maxWaterSpeed) * this.sailingSpeedScale
        : mode === 'SHALLOW_WADE'
          ? VEHICLE.maxShallowSpeed
          : (boostActive ? VEHICLE.boostLandSpeed : VEHICLE.maxLandSpeed) * this.walkSpeedScale;
    const speedRatio = clamp(Math.abs(s.speed) / maxSpeed, 0, 1);

    // v1.3: damped analog steering ramp + speed-narrowed front wheel angle.
    this.steerInput = stepSteerInput(this.steerInput, input.steer, dt);
    this.smoothThrottle = stepThrottleInput(this.smoothThrottle, input.throttle, dt);
    const steerTarget = this.steerInput * effectiveSteerMax(speedRatio);
    const steerLambda =
      Math.abs(input.steer) < 0.05 || input.steer * s.steerAngle < 0
        ? VEHICLE.steerReleaseSmooth
        : VEHICLE.steerSmooth;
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
      jumpPressed &&
      mode !== 'WATER_FLOAT' &&
      Math.abs(along) > DRIVE_FEEL.driftMinSpeed &&
      Math.abs(input.steer) > DRIVE_FEEL.driftMinSteer
    ) {
      drifting = true;
      s.driftTime = 0;
      s.driftCharge = 0;
      this.jumpBufferTimer = 0;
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
        // Braking keeps the raw input for crisp, immediate response.
        alongAccel += input.throttle * VEHICLE.brakePower;
      } else {
        // v1.3: progressive throttle launch / reverse for a silkier start.
        alongAccel += this.smoothThrottle * accel;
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
    if (this.landingHold > 0.001) {
      along *= Math.exp(-DRIVE_FEEL.glideLandingAlongDamp * dt);
      lateral *= Math.exp(-DRIVE_FEEL.glideLandingLateralDamp * dt);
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

    const accelMeasured = clamp(
      (along - this.prevAlong) / Math.max(dt, 0.0001),
      -DRIVE_FEEL.accelClamp,
      DRIVE_FEEL.accelClamp,
    );
    s.longitudinalAccel = damp(s.longitudinalAccel, accelMeasured, DRIVE_FEEL.accelSmoothLambda, dt);
    this.prevAlong = along;
    s.speed = along;

    // integrate horizontal position
    s.position.x += s.velocity.x * dt;
    s.position.z += s.velocity.z * dt;

    // --- soft boundary current ------------------------------------------
    this.applyBoundary(dt);

    // --- static + dynamic obstacles (soft tangential slide) --------------
    if (this.airOffset <= 0.35) {
      this.resolveObstacle(this.dynamicObstacle, 1.9, dt);
      this.obstacleGrid.query(s.position.x, s.position.z, this.nearbyObstacles);
      for (const ob of this.nearbyObstacles) this.resolveObstacle(ob, 1.15, dt);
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
    const attitudeSpeed =
      mode === 'WATER_FLOAT'
        ? 4.6
        : lerp(DRIVE_FEEL.attitudeLambdaLow, DRIVE_FEEL.attitudeLambdaHigh, speedRatio);
    this.pitchSmooth = damp(this.pitchSmooth, targetPitch, attitudeSpeed, dt);
    this.rollSmooth = damp(this.rollSmooth, targetRoll, attitudeSpeed, dt);
    s.pitch = this.pitchSmooth;
    s.roll = this.rollSmooth;

    // --- thermal uplift / cliff freefall / glider deployment -------------
    const wasAirborne = this.airOffset > 0.01;
    if (thermal && this.airOffset <= 0.03 && groundY < 30) {
      this.thermalTime += dt;
      this.airOffset = Math.max(0.001, this.airOffset);
      this.airVel = Math.max(this.airVel, 5.2);
    } else {
      this.thermalTime = Math.max(0, this.thermalTime - dt * 1.8);
    }

    // jump / wave hop (skip when the same press just started a drift).
    // v1.3: a press up to 0.16 s before touchdown is buffered and fires on landing.
    if (
      !s.drifting &&
      this.jumpCooldown <= 0 &&
      this.airOffset <= 0.001 &&
      shouldConsumeJumpBuffer(jumpPressed, this.jumpBufferTimer)
    ) {
      this.airVel = mode === 'WATER_FLOAT' ? 2.7 : 3.4;
      this.airOffset = 0.001;
      this.jumpCooldown = VEHICLE.jumpCooldown;
      this.jumpBufferTimer = 0;
    }

    if (this.airOffset > 0 || this.airVel !== 0) {
      this.airOffset += this.airVel * dt;
      if (thermal) {
        this.airVel = Math.max(this.airVel, 5.2);
      } else {
        this.airVel -= 15 * dt;
      }
      if (this.airOffset <= 0) {
        this.airOffset = 0;
        this.airVel = 0;
        if (wasAirborne) {
          s.suspensionDip = -0.18;
          this.events.emit('vehicle:impactShake', { strength: 0.08 });
          this.events.emit('vehicle:landed', {
            mode,
            water: mode !== 'LAND',
            strength: 0.45,
          });
        }
      }
    }

    // Enter gliding when the hull is high enough and Space is tapped.
    const altitude = s.position.y - Math.max(groundY, waterSurface);
    s.altitude = altitude;
    if (
      input.jump &&
      altitude > 2.2 &&
      this.jumpCooldown <= 0 &&
      (!this.wasJumpDown || this.jumpHoldTime > 0.35)
    ) {
      this.enterGliding();
      this.updateGliding(dt, input, groundY, waterSurface, effectiveDepth, platformY, thermal);
      this.wasJumpDown = input.jump;
      this.finishFrame(groundY, waterSurface);
      return;
    }

    if (mode === 'WATER_FLOAT') {
      const target = avg + VEHICLE.floatOffset;
      this.waterVel += (target - this.bodyY) * VEHICLE.buoyancySpring * dt;
      this.waterVel *= Math.exp(-VEHICLE.buoyancyDamping * dt);
      this.waterVel = clamp(this.waterVel, -4, 4);
      this.bodyY += this.waterVel * dt;
      s.velocity.y = this.waterVel;
    } else {
      const target =
        effectiveDepth >= VEHICLE.floatEnter
          ? waterSurface + VEHICLE.floatOffset
          : avg + VEHICLE.rideHeight;
      // Driving off a cliff should not snap the chassis down instantly.
      if (this.airOffset <= 0.001 && target < this.bodyY - 1.2) {
        this.airOffset = this.bodyY - target;
        this.airVel = 0;
        this.bodyY = target;
      } else {
        const prev = this.bodyY;
        const bodyLambda =
          mode === 'SHALLOW_WADE'
            ? 8
            : lerp(DRIVE_FEEL.bodyLambdaLow, DRIVE_FEEL.bodyLambdaHigh, speedRatio);
        this.bodyY = damp(this.bodyY, target, bodyLambda, dt);
        s.velocity.y = (this.bodyY - prev) / Math.max(dt, 0.0001);
      }
      this.waterVel = 0;
    }
    s.position.y = this.bodyY + this.airOffset;
    s.altitude = s.position.y - Math.max(groundY, waterSurface);

    // springs relax back to rest without disturbing physics
    s.suspensionDip = damp(s.suspensionDip, 0, 7.5, dt);

    if (enteredWater) s.beachAssist = 0;
    this.wasJumpDown = input.jump;
    this.finishFrame(groundY, waterSurface);
  }

  private finishFrame(groundY: number, waterSurface: number): void {
    const s = this.state;
    this.updateSurfaceBiome();
    const platformY = this.getPlatformTop(s.position.x, s.position.z, s.position.y);
    if (platformY !== null) {
      s.currentRegion = 'SKY_ISLAND';
    } else {
      s.currentRegion = this.terrain.getRegion(s.position.x, s.position.z, groundY);
    }
    s.altitude = s.position.y - Math.max(groundY, waterSurface);
  }

  private applyBoundary(dt: number): void {
    const s = this.state;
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
  }

  private resolveObstacle(ob: ObstacleCircle, extraRadius: number, dt: number): void {
    const s = this.state;
    if ('active' in ob && !(ob as DynamicObstacle).active) return;
    const dx = s.position.x - ob.x;
    const dz = s.position.z - ob.z;
    const minDist = ob.radius + extraRadius;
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
    void dt;
  }

  private enterGliding(): void {
    const s = this.state;
    s.mode = 'GLIDING';
    s.drifting = false;
    s.driftTime = 0;
    s.driftCharge = 0;
    s.amphibiousMorph = damp(s.amphibiousMorph, 0, 8, 0.016);
    s.gliderMorph = Math.max(s.gliderMorph, 0.2);
    s.speed = clamp(Math.max(15, Math.abs(s.speed)), GLIDING_CRUISE_MIN, GLIDING_CRUISE_MAX);
    this.glidingVertical = clamp(s.velocity.y, -3.2, 2.4);
    s.velocity.y = this.glidingVertical;
    this.airOffset = 0;
    this.airVel = 0;
    this.waterVel = 0;
    this.jumpCooldown = 0.55;
    this.jumpBufferTimer = 0;
    this.events.emit('vehicle:glider', { open: true });
    this.events.emit('vehicle-mode', { mode: 'GLIDING' });
    this.events.emit('hint', {
      text: '滑翔翼展开 · W/S 轻压俯仰 · A/D 优雅盘旋 · 穿过暖流可抬升',
      duration: 4.0,
    });
  }

  private updateGliding(
    dt: number,
    input: DriveInput,
    groundY: number,
    waterSurface: number,
    effectiveDepth: number,
    platformY: number | null,
    thermal: ThermalColumn | null,
  ): void {
    const s = this.state;
    s.gliderMorph = damp(s.gliderMorph, 1, 9, dt);
    this.airOffset = 0;
    this.airVel = 0;
    this.waterVel = 0;
    this.airVel = 0;
    s.drifting = false;
    s.beachAssist = 0;
    s.amphibiousMorph = damp(s.amphibiousMorph, 0, 8, dt);
    s.steerAngle = damp(s.steerAngle, input.steer * VEHICLE.steerMax, VEHICLE.steerSmooth, dt);

    // Space retracts the wings in flight for a graceful dive.
    if (input.jump && !this.wasJumpDown && this.jumpCooldown <= 0) {
      this.exitGliding(groundY, waterSurface, effectiveDepth, platformY);
      return;
    }

    const steer = clamp(input.steer, -1, 1);
    s.heading -= steer * GLIDING_TURN_RATE * dt;
    s.heading = ((s.heading + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;

    let targetSpeed = 18;
    if (input.throttle > 0.12) targetSpeed = 23.5;
    else if (input.throttle < -0.12) targetSpeed = 15.5;
    if (input.boost && s.boost > 0.5) {
      targetSpeed = 24;
      s.boost = Math.max(0, s.boost - VEHICLE.boostDrain * 0.55 * dt);
      this.boostRegenTimer = VEHICLE.boostRegenDelay;
    } else {
      this.boostRegenTimer = Math.max(0, this.boostRegenTimer - dt);
      if (this.boostRegenTimer <= 0) {
        s.boost = Math.min(this.boostCapacity, s.boost + VEHICLE.boostRegen * 0.8 * dt);
      }
    }
    s.isBoosting = input.boost && s.boost > 0.5;
    s.speed = damp(s.speed, clamp(targetSpeed, GLIDING_CRUISE_MIN, GLIDING_CRUISE_MAX), 1.9, dt);

    let sink = GLIDING_BASE_SINK;
    if (input.throttle > 0.12) sink = -3.6;
    else if (input.throttle < -0.12) sink = -1.35;
    if (s.isBoosting) sink = Math.min(sink, -2.0);
    if (thermal) {
      sink = THERMAL_CLIMB;
      this.refillBoost(24 * dt);
      s.thermalLift = 1;
    }
    this.glidingVertical = damp(this.glidingVertical, sink, 2.4, dt);
    s.position.y += this.glidingVertical * dt;
    s.position.y = Math.min(s.position.y, 92);

    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    s.velocity.x = fx * s.speed;
    s.velocity.z = fz * s.speed;
    s.velocity.y = this.glidingVertical;
    s.position.x += s.velocity.x * dt;
    s.position.z += s.velocity.z * dt;
    this.applyBoundary(dt);

    s.pitch = damp(s.pitch, clamp(-this.glidingVertical * 0.035, -0.2, 0.2), 3.4, dt);
    s.gliderBank = damp(s.gliderBank, -steer * 0.45, 4.2, dt);
    s.roll = s.gliderBank;
    s.visualSlipYaw = damp(s.visualSlipYaw, 0, 6, dt);
    s.longitudinalAccel = damp(s.longitudinalAccel, (input.throttle > 0.12 ? 5 : input.throttle < -0.12 ? -4 : 0), 4, dt);
    s.suspensionDip = damp(s.suspensionDip, 0, 5, dt);

    const support = Math.max(groundY, waterSurface);
    const altitude = s.position.y - support;
    s.altitude = altitude;
    if (altitude <= 0.55) {
      const onPlatform = platformY !== null;
      const targetMode = onPlatform
        ? 'LAND'
        : effectiveDepth >= VEHICLE.floatEnter
          ? 'WATER_FLOAT'
          : effectiveDepth >= VEHICLE.wadeEnter
            ? 'SHALLOW_WADE'
            : 'LAND';
      this.landFromGliding(targetMode, groundY, waterSurface, platformY);
    }
  }

  private exitGliding(
    groundY: number,
    waterSurface: number,
    effectiveDepth: number,
    platformY: number | null,
  ): void {
    const s = this.state;
    const onPlatform = platformY !== null;
    const targetMode = onPlatform
      ? 'LAND'
      : effectiveDepth >= VEHICLE.floatEnter
        ? 'WATER_FLOAT'
        : effectiveDepth >= VEHICLE.wadeEnter
          ? 'SHALLOW_WADE'
          : 'LAND';
    const surfaceY =
      targetMode === 'WATER_FLOAT' ? waterSurface + VEHICLE.floatOffset : groundY + VEHICLE.rideHeight;
    s.mode = targetMode;
    s.gliderMorph = 0.85;
    s.velocity.y = this.glidingVertical;
    this.bodyY = surfaceY;
    this.airOffset = Math.max(0, s.position.y - surfaceY);
    this.airVel = this.glidingVertical;
    this.waterVel = 0;
    this.jumpCooldown = 0.6;
    this.events.emit('vehicle:glider', { open: false });
    this.events.emit('vehicle-mode', { mode: targetMode });
  }

  private landFromGliding(
    targetMode: VehicleState['mode'],
    groundY: number,
    waterSurface: number,
    platformY: number | null,
  ): void {
    const s = this.state;
    const water = targetMode !== 'LAND';
    s.mode = targetMode;
    s.amphibiousMorph = targetMode === 'WATER_FLOAT' ? 1 : 0;
    s.gliderMorph = 0.9;
    s.drifting = false;
    s.driftTime = 0;
    s.driftCharge = 0;
    s.visualSlipYaw = 0;
    this.airOffset = 0;
    this.airVel = 0;
    this.waterVel = 0;
    this.bodyY =
      targetMode === 'WATER_FLOAT'
        ? waterSurface + VEHICLE.floatOffset
        : (platformY !== null ? platformY : groundY) + VEHICLE.rideHeight;
    s.position.y = this.bodyY;
    s.velocity.y = 0;
    s.suspensionDip = water ? -0.24 : -0.2;
    this.landingHold = DRIVE_FEEL.glideLandingHold;
    this.jumpCooldown = 0.7;
    this.jumpBufferTimer = 0;
    if (water) {
      this.events.emit('splash', { strength: 1.1 });
      this.events.emit('vehicle:impactShake', { strength: 0.08 });
    } else {
      this.events.emit('vehicle:impactShake', { strength: 0.06 });
    }
    this.events.emit('vehicle:landed', {
      mode: targetMode,
      water,
      strength: water ? 1.1 : 0.7,
    });
    this.events.emit('vehicle:glider', { open: false });
    this.events.emit('vehicle-mode', { mode: targetMode });
    this.events.emit('hint', {
      text: platformY !== null ? '轻轻落在天空浮石的草坪上' : water ? '滑翔翼收起 · 海面溅起一圈银花' : '滑翔翼收起 · 车轮重新贴住大地',
      duration: 2.4,
    });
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
    const terrainY = this.terrain.getHeight(x, z);
    const platformY = this.getPlatformTop(x, z, s.position.y);
    return platformY !== null ? Math.max(terrainY, platformY) : terrainY;
  }
}
