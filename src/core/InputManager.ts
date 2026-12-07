import type { DriveInput } from './types';

type InteractionListener = () => void;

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

  getDriveInput(): DriveInput {
    const forward = (this.isDown('KeyW') || this.isDown('ArrowUp') ? 1 : 0) - (this.isDown('KeyS') || this.isDown('ArrowDown') ? 1 : 0);
    const steer = (this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0) - (this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0);
    this.drive.throttle = forward;
    this.drive.steer = steer;
    this.drive.boost = this.isDown('ShiftLeft') || this.isDown('ShiftRight');
    this.drive.jump = this.isDown('Space');
    return this.drive;
  }

  consumeOrbit(): OrbitDelta {
    this.orbit.dx = this.orbitDX;
    this.orbit.dy = this.orbitDY;
    this.orbitDX = 0;
    this.orbitDY = 0;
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
