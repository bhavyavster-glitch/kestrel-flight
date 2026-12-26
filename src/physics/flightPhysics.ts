import { Quaternion, Vector3 } from 'three';
import { AIRCRAFT_SPEC } from '../config/aircraftSpec';
import type { DebugState } from '../config/debugState';
import { sampleAtmosphere, type AtmosphereSample } from './atmosphere';
import { sampleWindVelocity } from './turbulence';

export const PHYSICS_DT = 1 / 120; // Fixed 120 Hz step

export interface FlightControls {
  /** Pilot pitch command: +1 = pull up (+ω.x), -1 = push down */
  pitch: number;
  /** Pilot roll command: +1 = roll right (-ω.z), -1 = roll left */
  roll: number;
  /** Pilot yaw command: +1 = yaw right (-ω.y), -1 = yaw left */
  yaw: number;
  /** Throttle lever 0..1 (>0.78 lights afterburner) */
  throttle: number;
  /** Airbrake deployment 0..1 */
  airbrake: number;
  /** Flaps detent 0, 1, or 2 */
  flaps: 0 | 1 | 2;
  /** Landing gear commanded down */
  gearDown: boolean;
  /** Wheel brakes applied */
  brakes: boolean;
}

export interface GearTelemetry {
  id: 'nose' | 'left' | 'right';
  compression: number; // 0..1 normalized
  onGround: boolean;
  normalForceN: number;
}

export interface FlightTelemetry {
  // Position in double-precision world coordinates (m)
  posX: number;
  posY: number;
  posZ: number;
  altitudeM: number;
  aglM: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  tasMs: number;
  iasMs: number;
  groundSpeedMs: number;
  verticalSpeedMs: number;
  mach: number;
  aoaDeg: number;
  sideslipDeg: number;
  gLoad: number;
  fuelKg: number;
  fuelRatio: number;
  throttle: number;
  afterburner: number; // 0..1 normalized AB stage
  gearPosition: number; // 0 retracted, 1 extended
  flapsPosition: number; // 0..1
  airbrakePosition: number; // 0..1
  onGround: boolean;
  stalling: boolean;
  overspeed: boolean;
  pullUpWarning: boolean;
  lowFuelWarning: boolean;
  crashed: boolean;
  crashReason: string;
  // Aero diagnostics for debug panel
  liftN: number;
  dragN: number;
  thrustN: number;
  cl: number;
  cd: number;
  groundEffectFactor: number;
  quatX: number;
  quatY: number;
  quatZ: number;
  quatW: number;
  quatNormErr: number;
  omegaX: number;
  omegaY: number;
  omegaZ: number;
  atmosphere: AtmosphereSample;
  gear: GearTelemetry[];
  // Deflected control surfaces for visual animation (-1..1)
  visualPitch: number;
  visualRoll: number;
  visualYaw: number;
  steerAngleRad: number;
}

export type ScenarioPreset = 'runway' | 'approach' | 'highspeed';

/**
 * 120 Hz fixed-timestep rigid-body supersonic flight simulator.
 *
 * Frame conventions (matches Three.js right-handed Y-up):
 *   World: +X East, +Y Up, -Z North (Heading 0°)
 *   Body:  +X Starboard (right wing), +Y Dorsal (up), -Z Nose (forward)
 *   Angular velocity ω = (p, q, r) mapped to body axes:
 *     ω.x > 0 : pitch UP   (nose -Z rotates toward +Y)
 *     ω.y > 0 : yaw LEFT   (nose -Z rotates toward -X)
 *     ω.z > 0 : roll LEFT  (right wing +X rotates toward +Y)
 */
export class FlightPhysics {
  public readonly position = new Vector3(); // Exact world metres (float64 JS numbers)
  public readonly velocity = new Vector3(); // World velocity (m/s)
  public readonly orientation = new Quaternion(); // Body -> World
  public readonly angularVelocity = new Vector3(); // Body-frame ω (rad/s)

  public fuelKg: number = AIRCRAFT_SPEC.initialFuelKg;
  public gearPosition = 1.0; // 1 = down, 0 = up
  public flapsPosition = 0.0;
  public airbrakePosition = 0.0;
  public crashed = false;
  public crashReason = '';

  public simTimeS = 0;
  public terrainHeightFn: (wx: number, wz: number) => number = () => 0;

  // Smoothed control surface states
  private visualPitch = 0;
  private visualRoll = 0;
  private visualYaw = 0;
  private steerAngleRad = 0;
  private gLoadSmoothed = 1.0;

  // Scratch vectors (zero per-step allocations)
  private readonly invQuat = new Quaternion();
  private readonly deltaQuat = new Quaternion();
  private readonly windWorld = new Vector3();
  private readonly airVelWorld = new Vector3();
  private readonly airVelBody = new Vector3();
  private readonly forceBody = new Vector3();
  private readonly forceWorld = new Vector3();
  private readonly torqueBody = new Vector3();
  private readonly accelWorld = new Vector3();
  private readonly gearMountWorld = new Vector3();
  private readonly wheelWorldPos = new Vector3();
  private readonly rBody = new Vector3();
  private readonly vPointBody = new Vector3();
  private readonly vPointWorld = new Vector3();
  private readonly fGearWorld = new Vector3();
  private readonly fGearBody = new Vector3();
  private readonly tGearBody = new Vector3();
  private readonly forwardWorld = new Vector3();
  private readonly rightWorld = new Vector3();
  private readonly omegaAxis = new Vector3();
  private readonly prevForceBody = new Vector3();
  private readonly totalForceNoGravWorld = new Vector3();

  public telemetry: FlightTelemetry;

  constructor() {
    this.telemetry = this.createEmptyTelemetry();
    this.reset('runway');
  }

  private createEmptyTelemetry(): FlightTelemetry {
    return {
      posX: 0,
      posY: 0,
      posZ: 0,
      altitudeM: 0,
      aglM: 0,
      headingDeg: 0,
      pitchDeg: 0,
      rollDeg: 0,
      tasMs: 0,
      iasMs: 0,
      groundSpeedMs: 0,
      verticalSpeedMs: 0,
      mach: 0,
      aoaDeg: 0,
      sideslipDeg: 0,
      gLoad: 1,
      fuelKg: AIRCRAFT_SPEC.initialFuelKg,
      fuelRatio: AIRCRAFT_SPEC.initialFuelKg / AIRCRAFT_SPEC.maxFuelKg,
      throttle: 0,
      afterburner: 0,
      gearPosition: 1,
      flapsPosition: 0,
      airbrakePosition: 0,
      onGround: true,
      stalling: false,
      overspeed: false,
      pullUpWarning: false,
      lowFuelWarning: false,
      crashed: false,
      crashReason: '',
      liftN: 0,
      dragN: 0,
      thrustN: 0,
      cl: 0,
      cd: 0,
      groundEffectFactor: 1,
      quatX: 0,
      quatY: 0,
      quatZ: 0,
      quatW: 1,
      quatNormErr: 0,
      omegaX: 0,
      omegaY: 0,
      omegaZ: 0,
      atmosphere: sampleAtmosphere(0, true),
      gear: AIRCRAFT_SPEC.gear.map((g) => ({
        id: g.id,
        compression: 0,
        onGround: false,
        normalForceN: 0,
      })),
      visualPitch: 0,
      visualRoll: 0,
      visualYaw: 0,
      steerAngleRad: 0,
    };
  }

  public reset(preset: ScenarioPreset): void {
    this.crashed = false;
    this.crashReason = '';
    this.fuelKg = AIRCRAFT_SPEC.initialFuelKg;
    this.angularVelocity.set(0, 0, 0);
    this.orientation.identity();
    this.gLoadSmoothed = 1.0;
    this.visualPitch = 0;
    this.visualRoll = 0;
    this.visualYaw = 0;
    this.steerAngleRad = 0;
    this.airbrakePosition = 0;

    if (preset === 'runway') {
      // Positioned cleanly at south threshold of Runway 36, facing North (-Z)
      const groundY = this.terrainHeightFn(0, 260);
      this.position.set(0, groundY + 1.91, 260);
      this.velocity.set(0, 0, 0);
      this.gearPosition = 1.0;
      this.flapsPosition = 0.0;
    } else if (preset === 'approach') {
      // 3.2 km final approach on a ~3° glideslope aligned with Runway 36
      const z = 3450;
      const y = 185;
      this.position.set(0, y, z);
      this.velocity.set(0, -4.6, -86);
      this.orientation.setFromAxisAngle(new Vector3(1, 0, 0), (3.5 * Math.PI) / 180);
      this.gearPosition = 1.0;
      this.flapsPosition = 1.0;
    } else {
      // In-air high speed cruise near transonic Mach 0.90
      this.position.set(0, 2200, 1200);
      this.velocity.set(0, 0, -298);
      this.orientation.setFromAxisAngle(new Vector3(1, 0, 0), (0.8 * Math.PI) / 180);
      this.gearPosition = 0.0;
      this.flapsPosition = 0.0;
    }
    this.orientation.normalize();
    this.updateEulerAndBaseTelemetry();
  }

  public step(dt: number, controls: FlightControls, debug: DebugState): void {
    this.simTimeS += dt;
    if (this.crashed) {
      return;
    }

    const physCfg = debug.features.quaternionPhysics;
    const spec = AIRCRAFT_SPEC;
    const aero = spec.aero;

    // Actuators: gear (4 s transit), flaps (2.5 s), airbrake (1.2 s)
    const gearTarget = controls.gearDown ? 1.0 : 0.0;
    const gearRate = dt / 3.8;
    if (this.gearPosition < gearTarget) {
      this.gearPosition = Math.min(gearTarget, this.gearPosition + gearRate);
    } else if (this.gearPosition > gearTarget) {
      this.gearPosition = Math.max(gearTarget, this.gearPosition - gearRate);
    }

    const flapTarget = controls.flaps / 2;
    const flapRate = dt / 2.2;
    if (this.flapsPosition < flapTarget) {
      this.flapsPosition = Math.min(flapTarget, this.flapsPosition + flapRate);
    } else if (this.flapsPosition > flapTarget) {
      this.flapsPosition = Math.max(flapTarget, this.flapsPosition - flapRate);
    }

    const brakeRate = dt / 0.9;
    if (this.airbrakePosition < controls.airbrake) {
      this.airbrakePosition = Math.min(controls.airbrake, this.airbrakePosition + brakeRate);
    } else {
      this.airbrakePosition = Math.max(controls.airbrake, this.airbrakePosition - brakeRate);
    }

    // Smooth visual control surface deflection
    const surfLerp = 1 - Math.exp(-14 * dt);
    this.visualPitch += (controls.pitch - this.visualPitch) * surfLerp;
    this.visualRoll += (controls.roll - this.visualRoll) * surfLerp;
    this.visualYaw += (controls.yaw - this.visualYaw) * surfLerp;

    const mass = spec.dryMassKg + this.fuelKg;
    const groundY = this.terrainHeightFn(this.position.x, this.position.z);
    const agl = Math.max(0, this.position.y - groundY);
    const atm = sampleAtmosphere(this.position.y, physCfg.airDensityAltitude);

    // Sample wind & turbulence
    sampleWindVelocity(
      this.position.x,
      this.position.y,
      this.position.z,
      this.simTimeS,
      physCfg.windSpeedMs,
      physCfg.windDirDeg,
      physCfg.turbulenceEnabled,
      physCfg.turbulenceIntensity,
      this.windWorld,
    );

    // Relative air velocity in body frame
    this.invQuat.copy(this.orientation).invert();
    this.airVelWorld.copy(this.velocity).sub(this.windWorld);
    this.airVelBody.copy(this.airVelWorld).applyQuaternion(this.invQuat);

    const u = -this.airVelBody.z; // forward airspeed (+ ahead)
    const vSide = this.airVelBody.x; // sideslip velocity (+ right)
    const w = this.airVelBody.y; // vertical airspeed (+ up)
    const vSq = this.airVelBody.lengthSq();
    const tas = Math.sqrt(vSq);
    const mach = tas / Math.max(atm.speedOfSoundMs, 1);
    const qDyn = 0.5 * atm.densityKgM3 * vSq; // Dynamic pressure (Pa)

    // Angle of attack (α) and sideslip (β)
    const alpha = Math.atan2(-w, Math.max(Math.abs(u), 0.5)) * (u >= -1 ? 1 : -1);
    const beta = Math.atan2(vSide, Math.max(Math.hypot(u, w), 0.5));

    // Ground effect factor (reduces induced drag & boosts lift near ground)
    let geFactor = 1.0;
    if (physCfg.groundEffect && agl < spec.wingSpan * 1.4) {
      const ratio = Math.max(0.05, agl / spec.wingSpan);
      const t = 16 * ratio;
      geFactor = (t * t) / (1 + t * t); // approaches 0 very close to ground, 1 high up
    }
    const geLiftBoost = 1.0 + (1.0 - geFactor) * 0.14;
    const geDragScale = 0.42 + geFactor * 0.58;

    // Lift curve with smooth stall & flap contribution
    const flapLerp = this.flapsPosition * 2; // 0..2
    const flapCl =
      flapLerp <= 1
        ? aero.flapClBonus[0] + (aero.flapClBonus[1] - aero.flapClBonus[0]) * flapLerp
        : aero.flapClBonus[1] + (aero.flapClBonus[2] - aero.flapClBonus[1]) * (flapLerp - 1);
    const flapCd =
      flapLerp <= 1
        ? aero.flapCdBonus[0] + (aero.flapCdBonus[1] - aero.flapCdBonus[0]) * flapLerp
        : aero.flapCdBonus[1] + (aero.flapCdBonus[2] - aero.flapCdBonus[1]) * (flapLerp - 1);
    const flapCm =
      flapLerp <= 1
        ? aero.flapCmTrim[0] + (aero.flapCmTrim[1] - aero.flapCmTrim[0]) * flapLerp
        : aero.flapCmTrim[1] + (aero.flapCmTrim[2] - aero.flapCmTrim[1]) * (flapLerp - 1);

    // Prandtl-Glauert / supersonic compressibility factor on lift slope
    let compFactor = 1.0;
    if (mach < 0.85) {
      compFactor = 1.0 / Math.sqrt(Math.max(0.28, 1 - mach * mach));
      compFactor = Math.min(compFactor, 1.35);
    } else if (mach < 1.2) {
      compFactor = 1.35 - ((mach - 0.85) / 0.35) * 0.3;
    } else {
      compFactor = Math.max(0.62, 1.05 / Math.sqrt(Math.max(0.45, mach * mach - 1)));
    }

    const effectiveStall = aero.stallAngleRad + this.flapsPosition * 0.055;
    const absAlpha = Math.abs(alpha);
    const signAlpha = alpha >= 0 ? 1 : -1;

    let cl: number;
    let stalling = false;
    if (absAlpha <= effectiveStall) {
      cl = (aero.cl0 + aero.clAlpha * alpha + flapCl) * geLiftBoost * Math.min(compFactor, 1.22);
    } else {
      // Smooth post-stall blend toward flat-plate lift (~sin(2*alpha))
      stalling = tas > 35 && absAlpha > effectiveStall + 0.03;
      const stallPeak =
        (aero.cl0 + aero.clAlpha * signAlpha * effectiveStall + flapCl) *
        geLiftBoost *
        Math.min(compFactor, 1.22);
      const blend = Math.min(1.0, (absAlpha - effectiveStall) / 0.36);
      const s = blend * blend * (3 - 2 * blend);
      const flatPlate = 1.12 * Math.sin(2 * alpha);
      cl = stallPeak * (1 - s) + flatPlate * s;
    }
    cl = Math.max(-1.35, Math.min(1.95, cl));

    // Drag polar: parasite + gear + flaps + airbrake + induced + transonic wave drag
    const kInduced = 1.0 / (Math.PI * aero.oswaldEfficiency * spec.aspectRatio);
    const cdInduced = kInduced * cl * cl * geDragScale;
    const cdStall =
      absAlpha > effectiveStall
        ? 1.45 * Math.pow(Math.sin(Math.min(Math.PI * 0.5, absAlpha - effectiveStall)), 1.6)
        : 0;
    // Transonic wave drag bell curve peaking near Mach 1.04
    const dm = (mach - 1.04) / 0.16;
    const cdWave = aero.cdWavePeak * Math.exp(-dm * dm) * (mach > 0.72 ? 1 : 0);
    // Slight drag decrease past Mach 1.35 compared to peak, remaining higher than subsonic
    const cdSupersonicBase = mach > 1.15 ? 0.011 * Math.min(1.0, (mach - 1.15) / 0.4) : 0;

    const cd =
      aero.cd0 +
      flapCd +
      aero.cdGear * this.gearPosition +
      aero.cdAirbrake * this.airbrakePosition +
      cdInduced +
      cdStall +
      cdWave +
      cdSupersonicBase;

    const cy = aero.cyBeta * beta;

    const liftN = qDyn * spec.wingArea * cl;
    const dragN = qDyn * spec.wingArea * cd;
    const sideForceN = qDyn * spec.wingArea * cy;

    // Convert Lift/Drag from wind frame into body frame cleanly:
    // Lift is perpendicular to relative airflow (up-forward in body frame when alpha > 0)
    // Drag opposes relative airflow (-airVelBody direction)
    if (tas > 0.5) {
      const invTas = 1 / tas;
      const dx = -this.airVelBody.x * invTas;
      const dy = -this.airVelBody.y * invTas;
      const dz = -this.airVelBody.z * invTas;

      // Lift axis perpendicular to airflow in body X-plane: points dorsally (+Y) when flying forward (-Z)
      let lx = 0;
      let ly = dz; // dz = +u/tas > 0 when flying forward -> +Y lift!
      let lz = -dy;
      const lLen = Math.hypot(lx, ly, lz);
      if (lLen > 1e-4) {
        lx /= lLen;
        ly /= lLen;
        lz /= lLen;
      } else {
        ly = 1;
        lz = 0;
      }

      this.forceBody.set(
        dx * dragN + lx * liftN + sideForceN,
        dy * dragN + ly * liftN,
        dz * dragN + lz * liftN,
      );
    } else {
      this.forceBody.set(0, 0, 0);
    }

    // Propulsion (thrust along body -Z)
    const hasFuel = this.fuelKg > 0.5;
    const effectiveThrottle = hasFuel ? Math.max(0, Math.min(1, controls.throttle)) : 0;
    const dryFrac = Math.min(1, effectiveThrottle / spec.afterburnerThreshold);
    const abFrac =
      effectiveThrottle > spec.afterburnerThreshold
        ? (effectiveThrottle - spec.afterburnerThreshold) / (1 - spec.afterburnerThreshold)
        : 0;

    // Altitude lapse & ram pressure thrust recovery at supersonic speed
    const altThrustFactor = Math.pow(atm.densityRatio, 0.72);
    const ramFactor = 1.0 + 0.24 * Math.min(mach, 1.8) * Math.min(mach, 1.8) * (abFrac > 0.05 ? 1.15 : 0.75);
    const thrustN =
      hasFuel
        ? (dryFrac * spec.maxDryThrustN + abFrac * (spec.maxAfterburnerThrustN - spec.maxDryThrustN)) *
          altThrustFactor *
          ramFactor
        : 0;

    // Consume fuel
    if (hasFuel && thrustN > 0) {
      const dryThrustUsed = Math.min(thrustN, spec.maxDryThrustN * altThrustFactor * ramFactor);
      const abThrustUsed = Math.max(0, thrustN - dryThrustUsed);
      const burnKg =
        (dryThrustUsed * spec.sfcDry + abThrustUsed * spec.sfcAfterburner) * dt;
      this.fuelKg = Math.max(0, this.fuelKg - burnKg);
    }

    this.forceBody.z -= thrustN; // -Z is forward thrust

    // Aerodynamic moments (torque in body frame)
    // Scale control effectiveness smoothly with dynamic pressure (capped so supersonic pitch stays crisp)
    const qRef = 0.5 * 1.225 * 115 * 115; // ~8100 Pa reference
    const controlQ = Math.min(qDyn, qRef * 1.15);
    const dampV = Math.max(tas, 15);
    const omega = this.angularVelocity;

    // Optional FBW rate command / stability augmentation
    let cmdPitch = controls.pitch;
    let cmdRoll = controls.roll;
    let cmdYaw = controls.yaw;
    let extraPitchDamp = 0;
    let extraRollDamp = 0;
    let extraYawDamp = 0;

    if (physCfg.fbwAssist) {
      // Smooth rate damping to prevent keyboard PIO oscillations while allowing full loops/rolls
      extraPitchDamp = -omega.x * 2.1;
      extraRollDamp = -omega.z * 2.4;
      extraYawDamp = -omega.y * 2.5;
      // Gentle G-limiting above 8.5 G
      if (Math.abs(this.gLoadSmoothed) > 8.3 && Math.sign(cmdPitch) === Math.sign(this.gLoadSmoothed)) {
        cmdPitch *= 0.35;
      }
      // Subtle auto-trim at speed so straight-and-level requires minimal nose correction
      if (Math.abs(cmdPitch) < 0.05 && tas > 70) {
        extraPitchDamp += -alpha * 0.18;
      }
    }

    // Stall nose-drop tendency & wing rock
    const stallTorquePitch = stalling ? -0.35 * signAlpha * Math.min(1, (absAlpha - effectiveStall) / 0.25) : 0;
    const stallWingRock = stalling ? Math.sin(this.simTimeS * 9.5) * 0.12 : 0;

    // Moment magnitudes (Right-hand rule: +X pitch up, +Y yaw left, +Z roll left)
    const cm0 = 0.002;
    const cm =
      cm0 +
      aero.cmAlpha * alpha +
      flapCm +
      aero.cmQ * ((omega.x * spec.meanChord) / (2 * dampV)) +
      aero.cmControl * cmdPitch +
      stallTorquePitch;

    const clMoment =
      aero.clBeta * beta +
      aero.clP * ((omega.z * spec.wingSpan) / (2 * dampV)) +
      aero.clR * ((omega.y * spec.wingSpan) / (2 * dampV)) +
      aero.clControl * -cmdRoll + // roll right = -Z rotation
      stallWingRock;

    const cnMoment =
      aero.cnBeta * beta +
      aero.cnR * ((omega.y * spec.wingSpan) / (2 * dampV)) +
      aero.cnP * ((omega.z * spec.wingSpan) / (2 * dampV)) +
      aero.cnControl * -cmdYaw; // yaw right = -Y rotation

    const aeroScalePitch = controlQ * spec.wingArea * spec.meanChord;
    const aeroScaleWing = controlQ * spec.wingArea * spec.wingSpan;

    this.torqueBody.set(
      cm * aeroScalePitch + extraPitchDamp * spec.inertia.Ixx,
      cnMoment * aeroScaleWing + extraYawDamp * spec.inertia.Iyy,
      clMoment * aeroScaleWing + extraRollDamp * spec.inertia.Izz,
    );

    // Subtle turbulence torque kicks in air
    if (physCfg.turbulenceEnabled && agl > 5 && tas > 20) {
      const turbTorque = physCfg.turbulenceIntensity * Math.min(1, tas / 120) * 18000;
      this.torqueBody.x += this.windWorld.y * turbTorque * 0.04;
      this.torqueBody.z += (this.windWorld.x - this.windWorld.z) * turbTorque * 0.025;
    }

    // Track non-gravity body force for G-meter
    this.prevForceBody.copy(this.forceBody);

    // Transform aero+thrust force to world frame
    this.forceWorld.copy(this.forceBody).applyQuaternion(this.orientation);

    // Save non-gravity force (includes gear reactions added below)
    this.totalForceNoGravWorld.copy(this.forceWorld);

    // Add gravity in world frame
    this.forceWorld.y -= mass * 9.80665;

    // Tricycle landing gear suspension + tire friction + steering
    let anyGearOnGround = false;
    this.steerAngleRad = controls.yaw * (this.gearPosition > 0.8 ? 0.55 : 0);
    // Reduce steering angle at high ground speed
    const groundSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (groundSpeed > 15) {
      this.steerAngleRad *= Math.max(0.18, 1 - (groundSpeed - 15) / 85);
    }

    this.forwardWorld.set(0, 0, -1).applyQuaternion(this.orientation);
    this.rightWorld.set(1, 0, 0).applyQuaternion(this.orientation);

    for (let i = 0; i < spec.gear.length; i++) {
      const g = spec.gear[i];
      const gTel = this.telemetry.gear[i];
      gTel.onGround = false;
      gTel.compression = 0;
      gTel.normalForceN = 0;

      if (this.gearPosition < 0.85) continue;

      const legLength = g.restLength * this.gearPosition;
      // Wheel bottom point in body frame
      this.rBody.set(g.mount.x, g.mount.y - legLength, g.mount.z);
      this.gearMountWorld.copy(this.rBody).applyQuaternion(this.orientation).add(this.position);

      const gHeight = this.terrainHeightFn(this.gearMountWorld.x, this.gearMountWorld.z);
      const penetration = gHeight - this.gearMountWorld.y;

      if (penetration > 0) {
        anyGearOnGround = true;
        gTel.onGround = true;
        const maxTravel = 0.48;
        const clampedPen = Math.min(penetration, maxTravel * 1.4);
        gTel.compression = Math.min(1, clampedPen / maxTravel);

        // Velocity of contact point in world frame: v + q*(ω × r)
        this.vPointBody.crossVectors(this.angularVelocity, this.rBody);
        this.vPointWorld.copy(this.vPointBody).applyQuaternion(this.orientation).add(this.velocity);

        // Hard landing structural failure check
        if (this.vPointWorld.y < -spec.maxSinkRateMs && groundSpeed > 8) {
          this.crashed = true;
          this.crashReason = `Gear collapsed on hard impact (${(-this.vPointWorld.y).toFixed(1)} m/s sink rate).`;
        }

        // Spring-damper normal force (upward only)
        const fn = Math.max(0, clampedPen * g.springK - this.vPointWorld.y * g.damperC);
        gTel.normalForceN = fn;

        // Horizontal wheel axes (with nose-wheel steering)
        let fwdX = this.forwardWorld.x;
        let fwdZ = this.forwardWorld.z;
        const fLen = Math.hypot(fwdX, fwdZ) || 1;
        fwdX /= fLen;
        fwdZ /= fLen;

        if (g.steerable && Math.abs(this.steerAngleRad) > 0.001) {
          // Positive yaw input = turn right (clockwise from above)
          const cs = Math.cos(this.steerAngleRad);
          const sn = Math.sin(this.steerAngleRad);
          const nfx = fwdX * cs - fwdZ * sn;
          const nfz = fwdX * sn + fwdZ * cs;
          fwdX = nfx;
          fwdZ = nfz;
        }
        const rtX = -fwdZ;
        const rtZ = fwdX;

        const vLong = this.vPointWorld.x * fwdX + this.vPointWorld.z * fwdZ;
        const vLat = this.vPointWorld.x * rtX + this.vPointWorld.z * rtZ;

        // Lateral tire grip (prevents sliding sideways)
        const latCoeff = Math.min(1.0, Math.abs(vLat) * 0.45) * 0.88;
        const fLat = -Math.sign(vLat) * fn * latCoeff;

        // Rolling resistance + wheel braking
        const muRoll = controls.brakes ? 0.52 : 0.018;
        const fLong =
          Math.abs(vLong) > 0.05 ? -Math.sign(vLong) * fn * muRoll * Math.min(1, Math.abs(vLong) * 1.4) : 0;

        this.fGearWorld.set(
          rtX * fLat + fwdX * fLong,
          fn,
          rtZ * fLat + fwdZ * fLong,
        );

        this.forceWorld.add(this.fGearWorld);
        this.totalForceNoGravWorld.add(this.fGearWorld);

        // Torque r × F in body frame
        this.fGearBody.copy(this.fGearWorld).applyQuaternion(this.invQuat);
        this.tGearBody.crossVectors(this.rBody, this.fGearBody);
        this.torqueBody.add(this.tGearBody);
      }
    }

    // Belly / wingtip ground collision check
    this.wheelWorldPos.copy(this.position);
    if (this.wheelWorldPos.y - groundY < 0.72) {
      if (this.gearPosition < 0.85 || Math.abs(this.telemetry.rollDeg) > 42 || Math.abs(this.telemetry.pitchDeg) > 28) {
        this.crashed = true;
        this.crashReason =
          this.gearPosition < 0.85
            ? 'Belly impact — landing gear was retracted.'
            : 'Wing or fuselage ground strike.';
      } else {
        // Hard bottom-out cushion so suspension never tunnels below ground
        this.position.y = groundY + 0.72;
        if (this.velocity.y < 0) this.velocity.y *= -0.1;
      }
    }

    // Compute G-load (experienced acceleration along aircraft dorsal +Y axis)
    const dorsalAccelWorld = this.totalForceNoGravWorld.divideScalar(mass);
    const bodyAccel = dorsalAccelWorld.applyQuaternion(this.invQuat);
    const instantG = bodyAccel.y / 9.80665;
    this.gLoadSmoothed += (instantG - this.gLoadSmoothed) * (1 - Math.exp(-12 * dt));

    // Integrate linear velocity & position (semi-implicit Euler at 120 Hz)
    this.accelWorld.copy(this.forceWorld).divideScalar(mass);
    this.velocity.addScaledVector(this.accelWorld, dt);
    this.position.addScaledVector(this.velocity, dt);

    // Extra damping when parked nearly stationary so jet sits rock-solid
    if (anyGearOnGround && controls.brakes && controls.throttle < 0.08 && groundSpeed < 1.2) {
      this.velocity.x *= 0.85;
      this.velocity.z *= 0.85;
      this.angularVelocity.multiplyScalar(0.92);
    }

    // Integrate rotational velocity with Euler's equation: I·ω̇ = τ - ω × (I·ω)
    const Ixx = spec.inertia.Ixx;
    const Iyy = spec.inertia.Iyy;
    const Izz = spec.inertia.Izz;
    const wx = omega.x;
    const wy = omega.y;
    const wz = omega.z;

    const iwX = Ixx * wx;
    const iwY = Iyy * wy;
    const iwZ = Izz * wz;

    const crossX = wy * iwZ - wz * iwY;
    const crossY = wz * iwX - wx * iwZ;
    const crossZ = wx * iwY - wy * iwX;

    omega.x += ((this.torqueBody.x - crossX) / Ixx) * dt;
    omega.y += ((this.torqueBody.y - crossY) / Iyy) * dt;
    omega.z += ((this.torqueBody.z - crossZ) / Izz) * dt;

    // Gentle safety clamp on extreme angular rates
    const maxRate = 5.5;
    if (omega.lengthSq() > maxRate * maxRate) {
      omega.setLength(maxRate);
    }

    // Integrate quaternion using exact exponential map Δq = exp(0.5 * ω * dt),
    // then normalize every step (zero gimbal lock at any pitch/roll!).
    const omegaMag = omega.length();
    if (omegaMag > 1e-7) {
      this.omegaAxis.copy(omega).divideScalar(omegaMag);
      this.deltaQuat.setFromAxisAngle(this.omegaAxis, omegaMag * dt);
      this.orientation.multiply(this.deltaQuat);
    }
    this.orientation.normalize();

    // Update telemetry snapshot
    const qNorm = this.orientation.length();
    this.updateEulerAndBaseTelemetry();

    const t = this.telemetry;
    t.altitudeM = this.position.y;
    t.aglM = Math.max(0, this.position.y - groundY);
    t.tasMs = tas;
    t.iasMs = tas * Math.sqrt(atm.densityRatio);
    t.groundSpeedMs = Math.hypot(this.velocity.x, this.velocity.z);
    t.verticalSpeedMs = this.velocity.y;
    t.mach = mach;
    t.aoaDeg = (alpha * 180) / Math.PI;
    t.sideslipDeg = (beta * 180) / Math.PI;
    t.gLoad = this.gLoadSmoothed;
    t.fuelKg = this.fuelKg;
    t.fuelRatio = this.fuelKg / spec.maxFuelKg;
    t.throttle = effectiveThrottle;
    t.afterburner = abFrac;
    t.gearPosition = this.gearPosition;
    t.flapsPosition = this.flapsPosition;
    t.airbrakePosition = this.airbrakePosition;
    t.onGround = anyGearOnGround;
    t.stalling = stalling && !anyGearOnGround;
    t.overspeed = tas > spec.vneMs;
    t.pullUpWarning = !anyGearOnGround && t.aglM < 180 && this.velocity.y < -18 && t.aglM / Math.max(1, -this.velocity.y) < 4.5;
    t.lowFuelWarning = t.fuelRatio < 0.12;
    t.crashed = this.crashed;
    t.crashReason = this.crashReason;
    t.liftN = liftN;
    t.dragN = dragN;
    t.thrustN = thrustN;
    t.cl = cl;
    t.cd = cd;
    t.groundEffectFactor = 1.0 - geFactor;
    t.quatX = this.orientation.x;
    t.quatY = this.orientation.y;
    t.quatZ = this.orientation.z;
    t.quatW = this.orientation.w;
    t.quatNormErr = Math.abs(1.0 - qNorm);
    t.omegaX = omega.x;
    t.omegaY = omega.y;
    t.omegaZ = omega.z;
    t.atmosphere = atm;
    t.visualPitch = this.visualPitch;
    t.visualRoll = this.visualRoll;
    t.visualYaw = this.visualYaw;
    t.steerAngleRad = this.steerAngleRad;

    // Reference unused scratch cleanly
    void this.prevForceBody;
  }

  private updateEulerAndBaseTelemetry(): void {
    const t = this.telemetry;
    t.posX = this.position.x;
    t.posY = this.position.y;
    t.posZ = this.position.z;

    // Derive aircraft heading, pitch, roll directly from quaternion basis vectors (no Euler singularities for physics!)
    this.forwardWorld.set(0, 0, -1).applyQuaternion(this.orientation);
    this.rightWorld.set(1, 0, 0).applyQuaternion(this.orientation);

    const pitchRad = Math.asin(Math.max(-1, Math.min(1, this.forwardWorld.y)));
    // Heading: 0 = North (-Z), 90 = East (+X), 180 = South (+Z), 270 = West (-X)
    let headingDeg = (Math.atan2(this.forwardWorld.x, -this.forwardWorld.z) * 180) / Math.PI;
    if (headingDeg < 0) headingDeg += 360;

    // Bank angle relative to horizon plane
    const cosPitch = Math.cos(pitchRad);
    let rollRad = 0;
    if (cosPitch > 0.05) {
      const upWorld = new Vector3(0, 1, 0).applyQuaternion(this.orientation);
      rollRad = Math.atan2(-this.rightWorld.y, upWorld.y);
    }

    t.headingDeg = headingDeg;
    t.pitchDeg = (pitchRad * 180) / Math.PI;
    t.rollDeg = (rollRad * 180) / Math.PI;
  }
}
