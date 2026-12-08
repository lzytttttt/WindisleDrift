import type { InputManager } from '../core/InputManager';
import type { VehicleState } from '../core/types';
import { clamp } from '../core/utils';

/**
 * Minimal mobile layer: floating left joystick, three frosted buttons and a
 * one-finger orbit zone on the upper half of the screen. Desktop stays clean.
 */
export class TouchControlsUI {
  readonly root: HTMLElement;
  private joystickZone: HTMLElement;
  private joystickBase: HTMLElement;
  private joystickKnob: HTMLElement;
  private mainBtn: HTMLButtonElement;
  private hornBtn: HTMLButtonElement;
  private talkBtn: HTMLButtonElement;
  private journalBtn: HTMLButtonElement;
  private mapBtn: HTMLButtonElement;
  private interactHint: HTMLElement;
  private orbitZone: HTMLElement;
  private input: InputManager;
  private joystickPointer = -1;
  private orbitPointer = -1;
  private originX = 0;
  private originY = 0;
  private lastOrbitX = 0;
  private lastOrbitY = 0;
  private radius = 54;
  private visible = false;
  private mainHeld = false;
  private talkHighlight = false;

  constructor(input: InputManager) {
    this.input = input;
    this.root = document.createElement('div');
    this.root.className = 'touch-ui';
    this.root.innerHTML = `
      <div class="touch-orbit"></div>
      <div class="touch-joystick-zone">
        <div class="touch-joystick-base"><i class="touch-joystick-knob"></i></div>
      </div>
      <div class="touch-actions">
        <button type="button" class="touch-btn touch-main"><span>轻跃</span></button>
        <button type="button" class="touch-btn touch-horn"><span>📯</span></button>
        <button type="button" class="touch-btn touch-talk"><span>💬</span></button>
      </div>
      <button type="button" class="touch-btn touch-map" aria-label="世界地图">地图</button>
      <button type="button" class="touch-btn touch-journal" aria-label="旅行手账">手账</button>
      <div class="touch-interact-hint">靠近朋友 · 点 💬 交谈</div>
    `;
    this.joystickZone = this.root.querySelector('.touch-joystick-zone') as HTMLElement;
    this.joystickBase = this.root.querySelector('.touch-joystick-base') as HTMLElement;
    this.joystickKnob = this.root.querySelector('.touch-joystick-knob') as HTMLElement;
    this.mainBtn = this.root.querySelector('.touch-main') as HTMLButtonElement;
    this.hornBtn = this.root.querySelector('.touch-horn') as HTMLButtonElement;
    this.talkBtn = this.root.querySelector('.touch-talk') as HTMLButtonElement;
    this.journalBtn = this.root.querySelector('.touch-journal') as HTMLButtonElement;
    this.mapBtn = this.root.querySelector('.touch-map') as HTMLButtonElement;
    this.interactHint = this.root.querySelector('.touch-interact-hint') as HTMLElement;
    this.orbitZone = this.root.querySelector('.touch-orbit') as HTMLElement;
    this.bind();
    document.getElementById('ui-root')?.appendChild(this.root);

    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const touchPoints = navigator.maxTouchPoints ?? 0;
    if (coarse || touchPoints > 0) this.setVisible(true);
    window.addEventListener(
      'touchstart',
      () => this.setVisible(true),
      { passive: true, once: true },
    );
  }

  private bind(): void {
    this.joystickZone.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.setVisible(true);
      this.joystickPointer = event.pointerId;
      this.originX = event.clientX;
      this.originY = event.clientY;
      const zoneRect = this.root.getBoundingClientRect();
      this.joystickBase.style.left = `${event.clientX - zoneRect.left}px`;
      this.joystickBase.style.top = `${event.clientY - zoneRect.top}px`;
      this.joystickBase.classList.add('active');
      this.joystickKnob.style.transform = 'translate(-50%, -50%)';
      this.joystickZone.setPointerCapture?.(event.pointerId);
    });
    this.joystickZone.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.joystickPointer) return;
      event.preventDefault();
      event.stopPropagation();
      let dx = event.clientX - this.originX;
      let dy = event.clientY - this.originY;
      const len = Math.hypot(dx, dy);
      if (len > this.radius) {
        dx = (dx / len) * this.radius;
        dy = (dy / len) * this.radius;
      }
      this.joystickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      const throttle = clamp(-dy / this.radius, -1, 1);
      const steer = clamp(dx / this.radius, -1, 1);
      this.input.setTouchDrive(throttle, steer, throttle > 0.92);
    });
    const releaseJoystick = (event: PointerEvent) => {
      if (event.pointerId !== this.joystickPointer) return;
      this.joystickPointer = -1;
      this.joystickBase.classList.remove('active');
      this.joystickKnob.style.transform = 'translate(-50%, -50%)';
      this.input.setTouchDrive(0, 0, false);
    };
    this.joystickZone.addEventListener('pointerup', releaseJoystick);
    this.joystickZone.addEventListener('pointercancel', releaseJoystick);

    this.orbitZone.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      this.orbitPointer = event.pointerId;
      this.lastOrbitX = event.clientX;
      this.lastOrbitY = event.clientY;
      this.orbitZone.setPointerCapture?.(event.pointerId);
    });
    this.orbitZone.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.orbitPointer) return;
      event.preventDefault();
      const dx = event.clientX - this.lastOrbitX;
      const dy = event.clientY - this.lastOrbitY;
      this.lastOrbitX = event.clientX;
      this.lastOrbitY = event.clientY;
      this.input.addOrbitDelta(dx, dy);
    });
    const releaseOrbit = (event: PointerEvent) => {
      if (event.pointerId === this.orbitPointer) this.orbitPointer = -1;
    };
    this.orbitZone.addEventListener('pointerup', releaseOrbit);
    this.orbitZone.addEventListener('pointercancel', releaseOrbit);

    this.mainBtn.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.mainHeld = true;
      this.mainBtn.classList.add('held');
      this.input.setTouchJump(true);
      this.mainBtn.setPointerCapture?.(event.pointerId);
    });
    const releaseMain = (event: PointerEvent) => {
      event.preventDefault();
      this.mainHeld = false;
      this.mainBtn.classList.remove('held');
      this.input.setTouchJump(false);
    };
    this.mainBtn.addEventListener('pointerup', releaseMain);
    this.mainBtn.addEventListener('pointercancel', releaseMain);
    this.mainBtn.addEventListener('pointerleave', (event) => {
      if (this.mainHeld) releaseMain(event);
    });

    this.hornBtn.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.input.pressVirtual('KeyE');
      this.hornBtn.classList.add('pulse');
      window.setTimeout(() => this.hornBtn.classList.remove('pulse'), 220);
    });
    this.talkBtn.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.input.pressVirtual('KeyF');
      this.talkBtn.classList.add('pulse');
      window.setTimeout(() => this.talkBtn.classList.remove('pulse'), 220);
    });
    this.journalBtn.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.input.pressVirtual('KeyG');
      this.journalBtn.classList.add('pulse');
      window.setTimeout(() => this.journalBtn.classList.remove('pulse'), 220);
    });
    this.mapBtn.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.input.pressVirtual('Tab');
      this.mapBtn.classList.add('pulse');
      window.setTimeout(() => this.mapBtn.classList.remove('pulse'), 220);
    });
  }

  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    this.root.classList.toggle('visible', visible);
    document.body.classList.toggle('touch-device', visible);
  }

  update(_state: VehicleState, interactAvailable: boolean, interactName: string): void {
    if (!this.visible) return;
    const label = this.mainBtn.querySelector('span') as HTMLElement;
    if (_state.mode === 'GLIDING') {
      label.textContent = '收翼';
      this.mainBtn.dataset.mode = 'glide';
    } else if (_state.altitude > 2.2) {
      label.textContent = '展翼';
      this.mainBtn.dataset.mode = 'glide';
    } else if (_state.mode === 'LAND' && Math.abs(_state.speed) > 7) {
      label.textContent = '漂移';
      this.mainBtn.dataset.mode = 'drift';
    } else if (_state.mode === 'WATER_FLOAT' || _state.mode === 'SHALLOW_WADE') {
      label.textContent = '跃浪';
      this.mainBtn.dataset.mode = 'water';
    } else {
      label.textContent = '轻跃';
      this.mainBtn.dataset.mode = 'jump';
    }

    if (this.talkHighlight !== interactAvailable) {
      this.talkHighlight = interactAvailable;
      this.talkBtn.classList.toggle('available', interactAvailable);
      this.interactHint.classList.toggle('show', interactAvailable);
      if (interactAvailable) {
        this.interactHint.textContent = `靠近 ${interactName} · 点 💬 交谈`;
      }
    }
  }
}
