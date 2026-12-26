import { Euler, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { CameraMode } from '../config/debugState';
import type { FlightTelemetry } from '../physics/flightPhysics';
import type { FloatingOrigin } from './floatingOrigin';

/**
 * Multi-mode camera rig with quaternion slerp smoothing:
 *  - chase:   spring-damped slerped trailing camera + mouse-drag orbit + speed FOV
 *  - cockpit: inside canopy with HUD combiner sightline + G-load head lag
 *  - flyby:   cinematic static trackside pass camera that repositions ahead of flight path
 *  - tower:   airport control tower camera tracking aircraft with auto-zoom
 */
export class CameraRig {
  public mode: CameraMode = 'chase';
  private readonly smoothedQuat = new Quaternion();
  private readonly smoothedPos = new Vector3(0, 6, 280);
  private readonly desiredPos = new Vector3();
  private readonly desiredQuat = new Quaternion();
  private readonly lookMat = new Matrix4();
  private readonly worldUp = new Vector3(0, 1, 0);
  private readonly forward = new Vector3();
  private readonly tmpVec = new Vector3();
  private readonly orbitOffset = new Quaternion();
  private readonly flybyWorldPos = new Vector3();
  private flybyArmed = false;

  // Mouse orbit state (chase view)
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private orbitYaw = 0;
  private orbitPitch = 0.08;
  private chaseDistance = 19.5;

  constructor(canvas: HTMLCanvasElement) {
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: true });
  }

  public dispose(): void {
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.mode !== 'chase') return;
    this.dragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.dragging || this.mode !== 'chase') return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.orbitYaw -= dx * 0.0055;
    this.orbitPitch = Math.max(-0.55, Math.min(1.15, this.orbitPitch + dy * 0.0045));
  };

  private onPointerUp = (): void => {
    this.dragging = false;
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.mode !== 'chase') return;
    this.chaseDistance = Math.max(11, Math.min(48, this.chaseDistance + e.deltaY * 0.015));
  };

  public setMode(mode: CameraMode, aircraftWorldPos: Vector3, aircraftQuat: Quaternion): void {
    this.mode = mode;
    if (mode === 'flyby') {
      this.placeFlybyAhead(aircraftWorldPos, aircraftQuat);
    }
    if (mode === 'chase') {
      this.orbitYaw = 0;
      this.orbitPitch = 0.08;
    }
  }

  public cycleMode(aircraftWorldPos: Vector3, aircraftQuat: Quaternion): CameraMode {
    const order: CameraMode[] = ['chase', 'cockpit', 'flyby', 'tower'];
    const idx = (order.indexOf(this.mode) + 1) % order.length;
    this.setMode(order[idx], aircraftWorldPos, aircraftQuat);
    return this.mode;
  }

  public handleOriginShift(delta: Vector3): void {
    this.smoothedPos.sub(delta);
  }

  private placeFlybyAhead(aircraftWorldPos: Vector3, aircraftQuat: Quaternion): void {
    this.forward.set(0, 0, -1).applyQuaternion(aircraftQuat);
    const right = new Vector3(1, 0, 0).applyQuaternion(aircraftQuat);
    // Place 650 m ahead and 52 m abeam the jet's flight vector
    this.flybyWorldPos
      .copy(aircraftWorldPos)
      .addScaledVector(this.forward, 620)
      .addScaledVector(right, Math.random() > 0.5 ? 52 : -52);
    this.flybyWorldPos.y = Math.max(18, aircraftWorldPos.y + 8);
    this.flybyArmed = true;
  }

  public update(
    dt: number,
    camera: PerspectiveCamera,
    aircraftLocalPos: Vector3,
    aircraftWorldPos: Vector3,
    aircraftQuat: Quaternion,
    telemetry: FlightTelemetry,
    floatingOrigin: FloatingOrigin,
    slerpRate: number,
  ): void {
    const alpha = 1 - Math.exp(-slerpRate * dt);
    const posAlpha = 1 - Math.exp(-Math.min(18, slerpRate * 1.35) * dt);

    if (this.mode === 'chase') {
      // Gentle return toward rear view when not dragging
      if (!this.dragging) {
        this.orbitYaw *= Math.exp(-1.1 * dt);
      }

      this.orbitOffset.setFromEuler(
        new Euler(this.orbitPitch, this.orbitYaw, 0, 'YXZ'),
      );
      const localOffset = this.tmpVec.set(0, 3.6, this.chaseDistance).applyQuaternion(this.orbitOffset);
      this.desiredPos.copy(localOffset).applyQuaternion(aircraftQuat).add(aircraftLocalPos);
      // Keep camera safely above ground
      if (this.desiredPos.y < 1.2) this.desiredPos.y = 1.2;

      this.smoothedPos.lerp(this.desiredPos, posAlpha);

      // Look slightly ahead of aircraft nose using slerped quaternion
      const lookTarget = this.forward
        .set(0, 1.4, -14)
        .applyQuaternion(aircraftQuat)
        .add(aircraftLocalPos);
      const upVec = new Vector3(0, 1, 0).applyQuaternion(aircraftQuat);
      // Slightly blend world up so chase horizon stays comfortable when banking mildly
      upVec.lerp(this.worldUp, 0.35).normalize();

      this.lookMat.lookAt(this.smoothedPos, lookTarget, upVec);
      this.desiredQuat.setFromRotationMatrix(this.lookMat);
      this.smoothedQuat.slerp(this.desiredQuat, alpha);

      camera.position.copy(this.smoothedPos);
      camera.quaternion.copy(this.smoothedQuat);

      // Dynamic speed-reactive FOV (slight tunnel sensation past Mach 1)
      const targetFov = 58 + Math.min(16, telemetry.mach * 12);
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-5 * dt));
      camera.updateProjectionMatrix();
    } else if (this.mode === 'cockpit') {
      // Eye inside canopy with subtle G-load head compression
      const gOffset = Math.max(-0.08, Math.min(0.06, (telemetry.gLoad - 1) * -0.012));
      const eyeOffset = this.tmpVec.set(0, 0.96 + gOffset, -3.12).applyQuaternion(aircraftQuat);
      camera.position.copy(aircraftLocalPos).add(eyeOffset);
      camera.quaternion.copy(aircraftQuat);
      camera.fov += (66 - camera.fov) * (1 - Math.exp(-8 * dt));
      camera.updateProjectionMatrix();
    } else if (this.mode === 'flyby') {
      const dist = this.flybyWorldPos.distanceTo(aircraftWorldPos);
      if (!this.flybyArmed || dist > 1100) {
        this.placeFlybyAhead(aircraftWorldPos, aircraftQuat);
      }
      floatingOrigin.worldToLocal(this.flybyWorldPos, camera.position);
      this.lookMat.lookAt(camera.position, aircraftLocalPos, this.worldUp);
      this.desiredQuat.setFromRotationMatrix(this.lookMat);
      this.smoothedQuat.slerp(this.desiredQuat, 1 - Math.exp(-18 * dt));
      camera.quaternion.copy(this.smoothedQuat);

      // Auto-zoom lens
      const targetFov = Math.max(18, Math.min(54, 48 * (180 / Math.max(dist, 80))));
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
      camera.updateProjectionMatrix();
    } else {
      // Tower camera overlooking Runway 36 from control tower cab
      const towerWorld = this.tmpVec.set(175, 38.5, 65);
      floatingOrigin.worldToLocal(towerWorld, camera.position);
      const dist = towerWorld.distanceTo(aircraftWorldPos);
      this.lookMat.lookAt(camera.position, aircraftLocalPos, this.worldUp);
      this.desiredQuat.setFromRotationMatrix(this.lookMat);
      this.smoothedQuat.slerp(this.desiredQuat, 1 - Math.exp(-14 * dt));
      camera.quaternion.copy(this.smoothedQuat);

      const targetFov = Math.max(10, Math.min(52, 52 * (260 / Math.max(dist, 120))));
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-5 * dt));
      camera.updateProjectionMatrix();
    }
  }
}
