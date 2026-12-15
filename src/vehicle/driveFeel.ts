import { DRIVE_FEEL } from '../config/v13Config';
import { VEHICLE } from '../config/vehicleConfig';
import { clamp, damp, lerp } from '../core/utils';

/**
 * v1.3 pure drive-feel curves. Kept separate from AmphibiousPhysics so the
 * handling rules can be unit-tested deterministically in Node.
 */

/** Gamepad stick response: finer around centre, full authority at the rim. */
export function shapeSteerCurve(
  value: number,
  curve: number = DRIVE_FEEL.gamepadSteerCurve,
): number {
  const clamped = clamp(value, -1, 1);
  if (clamped === 0) return 0;
  return Math.sign(clamped) * Math.pow(Math.abs(clamped), curve);
}

/** Maximum front-wheel angle shrinks gently with speed for high-speed calm. */
export function effectiveSteerMax(
  speedRatio: number,
  base: number = VEHICLE.steerMax,
): number {
  const ratio = clamp(speedRatio, 0, 1);
  return base * lerp(1, DRIVE_FEEL.highSpeedSteerScale, Math.pow(ratio, 1.15));
}

/** One damped step of the steering input ramp. */
export function stepSteerInput(current: number, target: number, dt: number): number {
  const lambda =
    Math.abs(target) > Math.abs(current)
      ? DRIVE_FEEL.steerInputAttack
      : DRIVE_FEEL.steerInputRelease;
  return damp(current, target, lambda, dt);
}

/** One damped step of the throttle ramp (brakes bypass this path). */
export function stepThrottleInput(current: number, target: number, dt: number): number {
  const lambda = target === 0 ? DRIVE_FEEL.throttleRelease : DRIVE_FEEL.throttleAttack;
  return damp(current, target, lambda, dt);
}

/** Jump buffer: true when a fresh press or a still-live buffered press exists. */
export function shouldConsumeJumpBuffer(
  jumpPressed: boolean,
  bufferTimer: number,
): boolean {
  return jumpPressed || bufferTimer > 0;
}
