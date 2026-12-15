import { describe, expect, it } from 'vitest';
import { createVehicleState } from '../src/core/types';
import { EventBus } from '../src/core/EventBus';
import {
  captureKinematicSample,
  createKinematicSample,
  interpolateRenderState,
  TELEPORT_GUARD_DISTANCE,
} from '../src/vehicle/vehicleInterpolation';
import {
  effectiveSteerMax,
  shapeSteerCurve,
  shouldConsumeJumpBuffer,
  stepSteerInput,
  stepThrottleInput,
} from '../src/vehicle/driveFeel';
import { AmphibiousPhysics } from '../src/vehicle/AmphibiousPhysics';
import { TerrainSampler } from '../src/world/TerrainSampler';
import { WaterSampler } from '../src/world/WaterSampler';
import { DRIVE_FEEL } from '../src/config/v13Config';
import { VEHICLE } from '../src/config/vehicleConfig';

describe('v1.3 fixed-step render interpolation', () => {
  it('interpolates position, attitude and heading between physics steps', () => {
    const prev = createKinematicSample();
    const current = createVehicleState(0, 0, 0);
    const dst = createVehicleState(0, 0, 0);
    prev.x = 0;
    prev.y = 1;
    prev.z = 0;
    prev.heading = 0.2;
    prev.pitch = 0.05;
    prev.roll = -0.02;
    prev.speed = 10;
    prev.steerAngle = 0.1;
    current.position.x = 4;
    current.position.y = 2;
    current.position.z = 2;
    current.heading = 0.8;
    current.pitch = 0.15;
    current.roll = 0.02;
    current.speed = 14;
    current.steerAngle = 0.2;
    current.mode = 'WATER_FLOAT';

    interpolateRenderState(dst, current, prev, 0);
    expect(dst.position.x).toBeCloseTo(0, 6);
    expect(dst.position.z).toBeCloseTo(0, 6);
    expect(dst.heading).toBeCloseTo(0.2, 6);
    expect(dst.mode).toBe('WATER_FLOAT');

    interpolateRenderState(dst, current, prev, 0.5);
    expect(dst.position.x).toBeCloseTo(2, 6);
    expect(dst.position.y).toBeCloseTo(1.5, 6);
    expect(dst.position.z).toBeCloseTo(1, 6);
    expect(dst.pitch).toBeCloseTo(0.1, 6);
    expect(dst.roll).toBeCloseTo(0, 6);
    expect(dst.speed).toBeCloseTo(12, 6);
    expect(dst.heading).toBeCloseTo(0.5, 6);

    interpolateRenderState(dst, current, prev, 1);
    expect(dst.position.x).toBeCloseTo(4, 6);
    expect(dst.heading).toBeCloseTo(0.8, 6);
    expect(dst.speed).toBeCloseTo(14, 6);
  });

  it('takes the shortest arc when heading wraps across ±π', () => {
    const prev = createKinematicSample();
    const current = createVehicleState(0, 0, 0);
    const dst = createVehicleState(0, 0, 0);
    prev.heading = Math.PI - 0.1;
    current.heading = -Math.PI + 0.1;
    interpolateRenderState(dst, current, prev, 0.5);
    // must stay near ±π, not cross zero
    expect(Math.abs(Math.abs(dst.heading) - Math.PI)).toBeLessThan(0.11);
  });

  it('falls back to the current pose after a teleport-sized jump', () => {
    const prev = createKinematicSample();
    const current = createVehicleState(0, 0, 0);
    const dst = createVehicleState(0, 0, 0);
    prev.x = 0;
    prev.z = 0;
    current.position.x = TELEPORT_GUARD_DISTANCE + 5;
    interpolateRenderState(dst, current, prev, 0.2);
    expect(dst.position.x).toBe(current.position.x);
    expect(dst.position.z).toBe(current.position.z);
  });

  it('physics exposes smooth alpha 0/0.5/1 render states while keeping authoritative state', () => {
    const terrain = TerrainSampler.createHeadless();
    const physics = new AmphibiousPhysics(terrain, new WaterSampler(), new EventBus());
    const startX = physics.state.position.x;
    const startZ = physics.state.position.z;
    const before = createKinematicSample();
    for (let i = 0; i < 6; i++) {
      captureKinematicSample(physics.state, before);
      physics.update(1 / 60, { throttle: 1, steer: 0, boost: false, jump: false }, i / 60);
    }
    const cur = physics.state;
    expect(Math.hypot(cur.position.x - startX, cur.position.z - startZ)).toBeGreaterThan(0.01);
    const at0 = physics.getRenderState(0);
    expect(at0.position.x).toBeCloseTo(before.x, 6);
    expect(at0.position.z).toBeCloseTo(before.z, 6);
    // Spawn faces north (-Z), so forward motion decreases z.
    const atHalf = physics.getRenderState(0.5);
    expect(atHalf.position.z).toBeLessThan(before.z);
    expect(atHalf.position.z).toBeGreaterThan(cur.position.z);
    const at1 = physics.getRenderState(1);
    expect(at1.position.x).toBeCloseTo(cur.position.x, 6);
    expect(at1.position.z).toBeCloseTo(cur.position.z, 6);
    expect(at1.speed).toBeCloseTo(cur.speed, 6);
  });
});

describe('v1.3 drive feel curves', () => {
  it('narrows the front wheel angle gently at high speed', () => {
    const low = effectiveSteerMax(0, VEHICLE.steerMax);
    const mid = effectiveSteerMax(0.5, VEHICLE.steerMax);
    const high = effectiveSteerMax(1, VEHICLE.steerMax);
    expect(low).toBeCloseTo(VEHICLE.steerMax, 6);
    expect(mid).toBeLessThan(low);
    expect(mid).toBeGreaterThan(high);
    expect(high).toBeCloseTo(VEHICLE.steerMax * DRIVE_FEEL.highSpeedSteerScale, 6);
    // clamped outside [0, 1]
    expect(effectiveSteerMax(-2, VEHICLE.steerMax)).toBeCloseTo(low, 6);
    expect(effectiveSteerMax(3, VEHICLE.steerMax)).toBeCloseTo(high, 6);
  });

  it('shapes gamepad steering to be finer at mid-range without losing full lock', () => {
    expect(shapeSteerCurve(0)).toBe(0);
    expect(shapeSteerCurve(1)).toBeCloseTo(1, 6);
    expect(shapeSteerCurve(-1)).toBeCloseTo(-1, 6);
    expect(shapeSteerCurve(0.5)).toBeLessThan(0.5);
    expect(shapeSteerCurve(0.5)).toBeGreaterThan(0.35);
    expect(shapeSteerCurve(-0.5)).toBeCloseTo(-shapeSteerCurve(0.5), 6);
    let last = 0;
    for (let i = 1; i <= 10; i++) {
      const v = shapeSteerCurve(i / 10);
      expect(v).toBeGreaterThan(last);
      last = v;
    }
  });

  it('ramps steering and throttle smoothly and monotonically', () => {
    let steer = 0;
    let throttle = 0;
    let prevSteer = 0;
    let prevThrottle = 0;
    for (let i = 0; i < 12; i++) {
      steer = stepSteerInput(steer, 1, 1 / 60);
      throttle = stepThrottleInput(throttle, 1, 1 / 60);
      expect(steer).toBeGreaterThan(prevSteer);
      expect(steer).toBeLessThanOrEqual(1);
      expect(throttle).toBeGreaterThan(prevThrottle);
      expect(throttle).toBeLessThanOrEqual(1);
      prevSteer = steer;
      prevThrottle = throttle;
    }
    expect(steer).toBeGreaterThan(0.8);
    // releasing should shrink the input
    const released = stepSteerInput(steer, 0, 1 / 60);
    expect(released).toBeLessThan(steer);
  });

  it('consumes fresh or buffered jump presses', () => {
    expect(shouldConsumeJumpBuffer(false, 0)).toBe(false);
    expect(shouldConsumeJumpBuffer(true, 0)).toBe(true);
    expect(shouldConsumeJumpBuffer(false, 0.05)).toBe(true);
  });
});
