export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface GearStrutSpec {
  id: 'nose' | 'left' | 'right';
  /** Attachment point on aircraft body frame (m): +X right, +Y up, -Z forward. */
  mount: Vec3Tuple;
  /** Uncompressed wheel contact offset from mount (always downward in -Y). */
  restLength: number;
  /** Spring stiffness (N/m). */
  springK: number;
  /** Damper constant (N·s/m). */
  damperC: number;
  /** Tire radius (m). */
  wheelRadius: number;
  /** Whether strut steers with rudder input. */
  steerable: boolean;
}

/**
 * Physical specification for the original fictional supersonic jet:
 * Kestrel VX-9 (delta-canard twin-intake single-engine multirole interceptor).
 * All units are strictly SI: metres (m), kilograms (kg), seconds (s), Newtons (N).
 */
export const AIRCRAFT_SPEC = {
  name: 'Kestrel VX-9',
  dryMassKg: 11200,
  maxFuelKg: 4800,
  initialFuelKg: 4200,

  /** Reference wing planform area (m²). */
  wingArea: 38.0,
  /** Wingspan tip-to-tip (m). */
  wingSpan: 11.4,
  /** Mean aerodynamic chord (m). */
  meanChord: 4.2,
  /** Aspect ratio b² / S. */
  aspectRatio: (11.4 * 11.4) / 38.0,

  /** Diagonal inertia tensor in body frame (kg·m²). */
  inertia: {
    // Roll about Z (aft axis)
    Izz: 24000,
    // Pitch about X (right wing axis)
    Ixx: 118000,
    // Yaw about Y (dorsal axis)
    Iyy: 132000,
  },

  /** Propulsion (sea-level static thrust, N). */
  maxDryThrustN: 94000,
  maxAfterburnerThrustN: 158000,
  /** Throttle threshold (0..1) above which afterburner lights. */
  afterburnerThreshold: 0.78,
  /** Specific fuel consumption kg / (N·s). */
  sfcDry: 0.000022,
  sfcAfterburner: 0.000056,

  /** Engine nozzle exit position in body frame (m). */
  thrustPoint: { x: 0, y: 0.02, z: 7.4 },

  /** Structural / envelope limits. */
  maxG: 9.0,
  minG: -3.0,
  vneMs: 740, // ~1440 kt structural limit at low altitude
  maxGearSpeedMs: 145, // ~280 kt
  maxSinkRateMs: 9.5, // hard landing threshold before structural failure

  /** Aerodynamic coefficients. */
  aero: {
    cl0: 0.04,
    clAlpha: 4.15, // per rad (cranked delta + vortex lift)
    clMaxClean: 1.38,
    stallAngleRad: (22 * Math.PI) / 180,
    flapClBonus: [0.0, 0.24, 0.44] as readonly number[],
    flapCdBonus: [0.0, 0.022, 0.055] as readonly number[],
    flapCmTrim: [0.0, -0.025, -0.045] as readonly number[],
    cd0: 0.0175,
    cdGear: 0.028,
    cdAirbrake: 0.085,
    oswaldEfficiency: 0.76,
    /** Transonic wave drag peak added around Mach 0.95..1.18. */
    cdWavePeak: 0.036,
    /** Lateral force coefficient per radian of sideslip. */
    cyBeta: -0.62,

    /** Stability & damping derivatives (dimensionless). */
    cmAlpha: -0.28, // pitch weathercock stability (negative restores nose)
    cmQ: -4.8, // pitch rate damping
    cmControl: 0.58, // pitch control authority (elevator/canard)

    clBeta: 0.095, // dihedral roll effect (+beta drifts right -> rolls left +omega.z)
    clP: -0.56, // roll damping
    clR: 0.12, // yaw-to-roll coupling
    clControl: 0.31, // roll control authority (elevons)

    cnBeta: -0.24, // yaw weathercock stability (+beta drifts right -> turns nose right -omega.y)
    cnR: -0.62, // yaw damping
    cnP: -0.03, // adverse yaw
    cnControl: 0.21, // rudder authority
  },

  /** Tricycle landing gear contact geometry (body frame, m). */
  gear: [
    {
      id: 'nose',
      mount: { x: 0, y: -0.58, z: -4.45 },
      restLength: 1.48,
      springK: 215000,
      damperC: 34000,
      wheelRadius: 0.27,
      steerable: true,
    },
    {
      id: 'left',
      mount: { x: -1.78, y: -0.52, z: 1.25 },
      restLength: 1.54,
      springK: 390000,
      damperC: 56000,
      wheelRadius: 0.39,
      steerable: false,
    },
    {
      id: 'right',
      mount: { x: 1.78, y: -0.52, z: 1.25 },
      restLength: 1.54,
      springK: 390000,
      damperC: 56000,
      wheelRadius: 0.39,
      steerable: false,
    },
  ] as readonly GearStrutSpec[],

  /** Cockpit eye position in body frame (m). */
  cockpitEye: { x: 0, y: 0.94, z: -3.15 },

  /** Runway 36 geometry (world frame, m). Heading 0 = facing -Z (North). */
  runway: {
    length: 3200,
    width: 60,
    centerZ: -1200,
    elevation: 0,
  },
} as const;
