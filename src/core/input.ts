import type { FlightControls } from '../physics/flightPhysics';

export interface InputCallbacks {
  onCycleCamera?: () => void;
  onReset?: () => void;
  onToggleDebug?: () => void;
  onToggleHelp?: () => void;
}

/**
 * Unified keyboard + Web Gamepad API input controller.
 * Smooths binary keyboard inputs to emulate natural stick response while passing
 * analog gamepad axes through a crisp deadzone & exponential curve.
 */
export class InputController {
  private keys = new Set<string>();
  public readonly controls: FlightControls = {
    pitch: 0,
    roll: 0,
    yaw: 0,
    throttle: 0,
    airbrake: 0,
    flaps: 0,
    gearDown: true,
    brakes: false,
  };

  public gamepadName: string | null = null;

  private rawPitch = 0;
  private rawRoll = 0;
  private rawYaw = 0;
  private callbacks: InputCallbacks;

  constructor(callbacks: InputCallbacks = {}) {
    this.callbacks = callbacks;
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
  }

  private handleBlur = (): void => {
    this.keys.clear();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }

    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space' ||
      code === 'Tab'
    ) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (code === 'KeyG') {
        this.controls.gearDown = !this.controls.gearDown;
      } else if (code === 'KeyF') {
        this.controls.flaps = ((this.controls.flaps + 1) % 3) as 0 | 1 | 2;
      } else if (code === 'KeyB') {
        this.controls.brakes = !this.controls.brakes;
      } else if (code === 'KeyC') {
        this.callbacks.onCycleCamera?.();
      } else if (code === 'KeyR') {
        this.callbacks.onReset?.();
      } else if (code === 'Backquote') {
        this.callbacks.onToggleDebug?.();
      } else if (code === 'KeyH') {
        this.callbacks.onToggleHelp?.();
      } else if (code === 'Tab') {
        // Toggle between full MIL (0.78) and full AB (1.0) quickly
        this.controls.throttle = this.controls.throttle > 0.85 ? 0.78 : 1.0;
      }
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public applyScenarioDefaults(preset: 'runway' | 'approach' | 'highspeed'): void {
    if (preset === 'runway') {
      this.controls.throttle = 0.0;
      this.controls.gearDown = true;
      this.controls.flaps = 0;
      this.controls.brakes = false;
      this.controls.airbrake = 0;
    } else if (preset === 'approach') {
      this.controls.throttle = 0.42;
      this.controls.gearDown = true;
      this.controls.flaps = 2;
      this.controls.brakes = false;
      this.controls.airbrake = 0;
    } else {
      this.controls.throttle = 0.76;
      this.controls.gearDown = false;
      this.controls.flaps = 0;
      this.controls.brakes = false;
      this.controls.airbrake = 0;
    }
  }

  private applyCurve(val: number, deadzone = 0.08): number {
    const abs = Math.abs(val);
    if (abs < deadzone) return 0;
    const norm = (abs - deadzone) / (1 - deadzone);
    return Math.sign(val) * Math.pow(norm, 1.45);
  }

  public update(dt: number): FlightControls {
    const k = this.keys;

    // Keyboard axes (W/Up pitches nose DOWN? Conventional flight sim: S/Down pulls back = pitch UP, W/Up pushes forward = pitch DOWN)
    let targetPitch = 0;
    if (k.has('KeyS') || k.has('ArrowDown')) targetPitch += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) targetPitch -= 1;

    let targetRoll = 0;
    if (k.has('KeyD') || k.has('ArrowRight')) targetRoll += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) targetRoll -= 1;

    let targetYaw = 0;
    if (k.has('KeyE')) targetYaw += 1;
    if (k.has('KeyQ')) targetYaw -= 1;

    let throttleRate = 0;
    if (k.has('ShiftLeft') || k.has('ShiftRight') || k.has('Equal')) throttleRate += 0.55;
    if (k.has('KeyZ') || k.has('Minus')) throttleRate -= 0.55;

    let airbrakeTarget = k.has('KeyX') || k.has('Space') ? 1 : 0;

    // Poll first connected standard gamepad
    this.gamepadName = null;
    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of gamepads) {
      if (!gp) continue;
      this.gamepadName = gp.id;
      const gpRoll = this.applyCurve(gp.axes[0] ?? 0);
      const gpPitch = this.applyCurve(gp.axes[1] ?? 0); // Pull back = positive pitch up
      const gpYaw =
        (gp.buttons[7]?.value ?? 0) - (gp.buttons[6]?.value ?? 0); // RT right, LT left
      if (Math.abs(gpPitch) > 0.01) targetPitch = gpPitch;
      if (Math.abs(gpRoll) > 0.01) targetRoll = gpRoll;
      if (Math.abs(gpYaw) > 0.02) targetYaw = this.applyCurve(gpYaw, 0.05);

      if (gp.buttons[3]?.pressed) throttleRate += 0.6; // Y / Triangle
      if (gp.buttons[0]?.pressed) throttleRate -= 0.6; // A / Cross
      if (gp.buttons[4]?.pressed) airbrakeTarget = 1; // LB
      break;
    }

    if (throttleRate !== 0) {
      this.controls.throttle = Math.max(0, Math.min(1, this.controls.throttle + throttleRate * dt));
    }

    // Smooth response for natural stick feel
    const stickRate = 1 - Math.exp(-9.5 * dt);
    this.rawPitch += (targetPitch - this.rawPitch) * stickRate;
    this.rawRoll += (targetRoll - this.rawRoll) * stickRate;
    this.rawYaw += (targetYaw - this.rawYaw) * stickRate;

    this.controls.pitch = Math.abs(this.rawPitch) < 0.002 ? 0 : this.rawPitch;
    this.controls.roll = Math.abs(this.rawRoll) < 0.002 ? 0 : this.rawRoll;
    this.controls.yaw = Math.abs(this.rawYaw) < 0.002 ? 0 : this.rawYaw;
    this.controls.airbrake = airbrakeTarget;

    return this.controls;
  }
}
