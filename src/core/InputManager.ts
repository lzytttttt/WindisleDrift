import type { DriveInput } from './types';
import { shapeSteerCurve } from '../vehicle/driveFeel';

type InteractionListener = () => void;

function clampValue(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

interface OrbitDelta {
  dx: number;
  dy: number;
}

/**
 * Aggregates keyboard, mouse-drag and touch input. One-shot actions are
 * consumed once per rendered frame; continuous driving keys stay latched.
 */
export class InputManager {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private orbitDX = 0;
  private orbitDY = 0;
  private wheelDelta = 0;
  private dragging = false;
  private dragPointerId = -1;
  private lastClientX = 0;
  private lastClientY = 0;
  private interactionListeners: InteractionListener[] = [];
  private bound = false;
  private target: HTMLElement;
  private drive: DriveInput = { throttle: 0, steer: 0, boost: false, jump: false };
  private orbit: OrbitDelta = { dx: 0, dy: 0 };

  // v0.3 touch + gamepad
  private touchThrottle = 0;
  private touchSteer = 0;
  private touchBoost = false;
  private touchJump = false;
  private gamepadThrottle = 0;
  private gamepadSteer = 0;
  private gamepadBoost = false;
  private gamepadJump = false;
  private gamepadButtons = new Map<number, boolean>();
  private gamepadIndex = -1;
  private gamepadOrbitX = 0;
  private gamepadOrbitY = 0;

  constructor(target: HTMLElement) {
    this.target = target;
    this.bind();
  }

  private bind(): void {
    if (this.bound) return;
    this.bound = true;

    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.target.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.target.addEventListener('wheel', this.onWheel, { passive: false });
    this.target.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('gamepadconnected', (event) => {
      const gamepadEvent = event as GamepadEvent;
      this.gamepadIndex = gamepadEvent.gamepad.index;
      this.gamepadButtons.clear();
      console.info(`[Windisle Drift] gamepad connected: ${gamepadEvent.gamepad.id}`);
    });
    window.addEventListener('gamepaddisconnected', (event) => {
      const gamepadEvent = event as GamepadEvent;
      if (this.gamepadIndex === gamepadEvent.gamepad.index) {
        this.gamepadIndex = -1;
        this.gamepadButtons.clear();
        this.gamepadThrottle = 0;
        this.gamepadSteer = 0;
        this.gamepadBoost = false;
        this.gamepadJump = false;
      }
    });
  }

  onInteraction(listener: InteractionListener): void {
    this.interactionListeners.push(listener);
  }

  private notifyInteraction(): void {
    for (const listener of this.interactionListeners) listener();
    this.interactionListeners = [];
  }

  private isTypingTarget(e: Event): boolean {
    const t = e.target as HTMLElement | null;
    if (!t) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.isTypingTarget(e)) return;
    this.notifyInteraction();
    if (!this.down.has(e.code)) {
      this.pressed.add(e.code);
    }
    this.down.add(e.code);
    if (
      e.code === 'Space' ||
      e.code === 'Tab' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.down.delete(e.code);
  };

  private onBlur = (): void => {
    this.down.clear();
    this.pressed.clear();
    this.dragging = false;
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.notifyInteraction();
    this.dragging = true;
    this.dragPointerId = e.pointerId;
    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.dragging || e.pointerId !== this.dragPointerId) return;
    const dx = e.clientX - this.lastClientX;
    const dy = e.clientY - this.lastClientY;
    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;
    this.orbitDX += dx;
    this.orbitDY += dy;
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.dragPointerId) return;
    this.dragging = false;
    this.dragPointerId = -1;
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.wheelDelta += e.deltaY;
  };

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  /** True only on the first frame after the key went down. */
  consume(code: string): boolean {
    if (!this.pressed.has(code)) return false;
    this.pressed.delete(code);
    return true;
  }

  private deadzone(value: number, zone = 0.15): number {
    if (Math.abs(value) < zone) return 0;
    const sign = Math.sign(value);
    return sign * ((Math.abs(value) - zone) / (1 - zone));
  }

  /**
   * Poll the first connected standard gamepad. Button edges feed the same
   * one-shot `pressed` set as the keyboard, so E/F/C/T/G need no special cases.
   */
  pollGamepad(): void {
    if (typeof navigator.getGamepads !== 'function') return;
    const pads = navigator.getGamepads();
    let pad: Gamepad | null = null;
    if (this.gamepadIndex >= 0) {
      const picked = pads[this.gamepadIndex];
      if (picked) pad = picked;
    }
    if (!pad) {
      for (const candidate of pads) {
        if (candidate) {
          pad = candidate;
          this.gamepadIndex = candidate.index;
          break;
        }
      }
    }
    if (!pad) return;

    const axes = pad.axes;
    // v1.3: non-linear stick response for finer mid-range steering.
    this.gamepadSteer = shapeSteerCurve(this.deadzone(axes[0] ?? 0));
    const rt = pad.buttons[7]?.value ?? 0;
    const lt = pad.buttons[6]?.value ?? 0;
    const stickThrottle = this.deadzone(-(axes[1] ?? 0));
    this.gamepadThrottle = clampValue(rt - lt + (Math.abs(rt - lt) < 0.02 ? stickThrottle : 0), -1, 1);
    this.gamepadBoost = pad.buttons[1]?.pressed ?? false;
    this.gamepadJump = pad.buttons[0]?.pressed ?? false;

    const rightX = this.deadzone(axes[2] ?? 0);
    const rightY = this.deadzone(axes[3] ?? 0);
    if (rightX !== 0 || rightY !== 0) {
      this.gamepadOrbitX += rightX * 9;
      this.gamepadOrbitY += rightY * 7;
    }

    const mapping: [number, string][] = [
      [0, 'Space'],
      [2, 'KeyE'],
      [3, 'KeyF'],
      [4, 'KeyC'],
      [5, 'KeyT'],
      [9, 'KeyG'],
      // v1.5: standard-gamepad D-pad feeds the dungeon's grid movement (Arrow keys).
      [12, 'ArrowUp'],
      [13, 'ArrowDown'],
      [14, 'ArrowLeft'],
      [15, 'ArrowRight'],
    ];
    for (const [index, code] of mapping) {
      const down = pad.buttons[index]?.pressed ?? false;
      const wasDown = this.gamepadButtons.get(index) ?? false;
      if (down && !wasDown) this.pressed.add(code);
      this.gamepadButtons.set(index, down);
    }
  }

  getDriveInput(): DriveInput {
    const forward = (this.isDown('KeyW') || this.isDown('ArrowUp') ? 1 : 0) - (this.isDown('KeyS') || this.isDown('ArrowDown') ? 1 : 0);
    const steer = (this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0) - (this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0);
    this.drive.throttle = clampValue(forward + this.gamepadThrottle + this.touchThrottle, -1, 1);
    this.drive.steer = clampValue(steer + this.gamepadSteer + this.touchSteer, -1, 1);
    this.drive.boost =
      this.isDown('ShiftLeft') ||
      this.isDown('ShiftRight') ||
      this.gamepadBoost ||
      this.touchBoost;
    this.drive.jump =
      this.isDown('Space') || this.gamepadJump || this.touchJump;
    return this.drive;
  }

  /** True on the frame the player touches any driving control (autopilot hand-off). */
  hasManualDriveInput(): boolean {
    return (
      this.isDown('KeyW') ||
      this.isDown('KeyA') ||
      this.isDown('KeyS') ||
      this.isDown('KeyD') ||
      this.isDown('ArrowUp') ||
      this.isDown('ArrowDown') ||
      this.isDown('ArrowLeft') ||
      this.isDown('ArrowRight') ||
      this.isDown('Space') ||
      this.isDown('ShiftLeft') ||
      this.isDown('ShiftRight') ||
      Math.abs(this.touchThrottle) > 0.02 ||
      Math.abs(this.touchSteer) > 0.02 ||
      this.touchBoost ||
      this.touchJump ||
      Math.abs(this.gamepadThrottle) > 0.02 ||
      Math.abs(this.gamepadSteer) > 0.02 ||
      this.gamepadBoost ||
      this.gamepadJump
    );
  }

  setTouchDrive(throttle: number, steer: number, boost: boolean): void {
    this.touchThrottle = clampValue(throttle, -1, 1);
    this.touchSteer = clampValue(steer, -1, 1);
    this.touchBoost = boost;
  }

  setTouchJump(active: boolean): void {
    this.touchJump = active;
  }

  pressVirtual(code: string): void {
    this.pressed.add(code);
  }

  addOrbitDelta(dx: number, dy: number): void {
    this.orbitDX += dx;
    this.orbitDY += dy;
  }

  consumeOrbit(): OrbitDelta {
    this.orbit.dx = this.orbitDX + this.gamepadOrbitX;
    this.orbit.dy = this.orbitDY + this.gamepadOrbitY;
    this.orbitDX = 0;
    this.orbitDY = 0;
    this.gamepadOrbitX = 0;
    this.gamepadOrbitY = 0;
    return this.orbit;
  }

  consumeWheel(): number {
    const delta = this.wheelDelta;
    this.wheelDelta = 0;
    return delta;
  }

  /** Clear one-shot keys after a frame so they cannot leak across frames. */
  endFrame(): void {
    this.pressed.clear();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.target.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.target.removeEventListener('wheel', this.onWheel);
  }
}
