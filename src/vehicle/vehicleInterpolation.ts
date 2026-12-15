import type { VehicleState } from '../core/types';
import { angleDelta, clamp, lerp } from '../core/utils';

/**
 * v1.3 fixed-step → render-frame interpolation helpers.
 * Pure data (no THREE / DOM) so Vitest can verify them in Node.
 */
export interface KinematicSample {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  steerAngle: number;
  visualSlipYaw: number;
  suspensionDip: number;
  gliderMorph: number;
  gliderBank: number;
  amphibiousMorph: number;
  speed: number;
  longitudinalAccel: number;
  altitude: number;
}

/** Maximum single-step displacement before interpolation is treated as a teleport. */
export const TELEPORT_GUARD_DISTANCE = 12;

export function createKinematicSample(): KinematicSample {
  return {
    x: 0,
    y: 0,
    z: 0,
    heading: 0,
    pitch: 0,
    roll: 0,
    steerAngle: 0,
    visualSlipYaw: 0,
    suspensionDip: 0,
    gliderMorph: 0,
    gliderBank: 0,
    amphibiousMorph: 0,
    speed: 0,
    longitudinalAccel: 0,
    altitude: 0,
  };
}

export function captureKinematicSample(state: VehicleState, out: KinematicSample): void {
  out.x = state.position.x;
  out.y = state.position.y;
  out.z = state.position.z;
  out.heading = state.heading;
  out.pitch = state.pitch;
  out.roll = state.roll;
  out.steerAngle = state.steerAngle;
  out.visualSlipYaw = state.visualSlipYaw;
  out.suspensionDip = state.suspensionDip;
  out.gliderMorph = state.gliderMorph;
  out.gliderBank = state.gliderBank;
  out.amphibiousMorph = state.amphibiousMorph;
  out.speed = state.speed;
  out.longitudinalAccel = state.longitudinalAccel;
  out.altitude = state.altitude;
}

/**
 * Copy the authoritative snapshot into `dst`, then interpolate motion fields
 * between `prev` and `current` for smooth rendering on any refresh rate.
 * A large positional jump (teleport / reset) falls back to the current pose.
 */
export function interpolateRenderState(
  dst: VehicleState,
  current: VehicleState,
  prev: KinematicSample,
  alpha: number,
): VehicleState {
  dst.position.x = current.position.x;
  dst.position.y = current.position.y;
  dst.position.z = current.position.z;
  dst.velocity.x = current.velocity.x;
  dst.velocity.y = current.velocity.y;
  dst.velocity.z = current.velocity.z;
  dst.heading = current.heading;
  dst.speed = current.speed;
  dst.steerAngle = current.steerAngle;
  dst.mode = current.mode;
  dst.amphibiousMorph = current.amphibiousMorph;
  dst.pitch = current.pitch;
  dst.roll = current.roll;
  dst.isBoosting = current.isBoosting;
  dst.waterDepth = current.waterDepth;
  dst.currentRegion = current.currentRegion;
  dst.surfaceBiome.sand = current.surfaceBiome.sand;
  dst.surfaceBiome.meadow = current.surfaceBiome.meadow;
  dst.surfaceBiome.flowerSea = current.surfaceBiome.flowerSea;
  dst.surfaceBiome.valley = current.surfaceBiome.valley;
  dst.surfaceBiome.snow = current.surfaceBiome.snow;
  dst.surfaceBiome.road = current.surfaceBiome.road;
  dst.boost = current.boost;
  dst.boostCapacity = current.boostCapacity;
  dst.drifting = current.drifting;
  dst.driftTime = current.driftTime;
  dst.driftCharge = current.driftCharge;
  dst.miniTurbo = current.miniTurbo;
  dst.visualSlipYaw = current.visualSlipYaw;
  dst.longitudinalAccel = current.longitudinalAccel;
  dst.suspensionDip = current.suspensionDip;
  dst.beachAssist = current.beachAssist;
  dst.altitude = current.altitude;
  dst.gliderMorph = current.gliderMorph;
  dst.gliderBank = current.gliderBank;
  dst.thermalLift = current.thermalLift;

  const t = clamp(alpha, 0, 1);
  const jump = Math.hypot(current.position.x - prev.x, current.position.z - prev.z);
  if (jump > TELEPORT_GUARD_DISTANCE) return dst;

  dst.position.x = lerp(prev.x, current.position.x, t);
  dst.position.y = lerp(prev.y, current.position.y, t);
  dst.position.z = lerp(prev.z, current.position.z, t);
  dst.heading = prev.heading + angleDelta(prev.heading, current.heading) * t;
  dst.pitch = lerp(prev.pitch, current.pitch, t);
  dst.roll = lerp(prev.roll, current.roll, t);
  dst.steerAngle = lerp(prev.steerAngle, current.steerAngle, t);
  dst.visualSlipYaw = lerp(prev.visualSlipYaw, current.visualSlipYaw, t);
  dst.suspensionDip = lerp(prev.suspensionDip, current.suspensionDip, t);
  dst.gliderMorph = lerp(prev.gliderMorph, current.gliderMorph, t);
  dst.gliderBank = lerp(prev.gliderBank, current.gliderBank, t);
  dst.amphibiousMorph = lerp(prev.amphibiousMorph, current.amphibiousMorph, t);
  dst.speed = lerp(prev.speed, current.speed, t);
  dst.longitudinalAccel = lerp(prev.longitudinalAccel, current.longitudinalAccel, t);
  dst.altitude = lerp(prev.altitude, current.altitude, t);
  return dst;
}
