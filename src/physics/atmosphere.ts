/**
 * International Standard Atmosphere (ISA) model.
 * Valid from sea level (0 m) to 32 km (troposphere + lower stratosphere).
 * Units: metres, Kelvin, Pascals, kg/m³, m/s.
 */

export interface AtmosphereSample {
  altitudeM: number;
  temperatureK: number;
  pressurePa: number;
  densityKgM3: number;
  speedOfSoundMs: number;
  /** Ratio rho / rho0 */
  densityRatio: number;
  /** Ratio P / P0 */
  pressureRatio: number;
}

export const SEA_LEVEL_T = 288.15; // K
export const SEA_LEVEL_P = 101325.0; // Pa
export const SEA_LEVEL_RHO = 1.225; // kg/m³
const GRAVITY = 9.80665; // m/s²
const GAS_R = 287.05287; // J/(kg·K)
const GAMMA = 1.4;
const LAPSE_RATE = 0.0065; // K/m up to 11,000 m

export function sampleAtmosphere(altitudeM: number, useAltitudeModel = true): AtmosphereSample {
  const h = useAltitudeModel ? Math.max(0, Math.min(altitudeM, 32000)) : 0;

  let temperatureK: number;
  let pressurePa: number;

  if (h <= 11000) {
    // Troposphere
    temperatureK = SEA_LEVEL_T - LAPSE_RATE * h;
    pressurePa =
      SEA_LEVEL_P * Math.pow(temperatureK / SEA_LEVEL_T, GRAVITY / (GAS_R * LAPSE_RATE));
  } else if (h <= 20000) {
    // Tropopause (isothermal layer at -56.5°C)
    const t11 = SEA_LEVEL_T - LAPSE_RATE * 11000;
    const p11 = SEA_LEVEL_P * Math.pow(t11 / SEA_LEVEL_T, GRAVITY / (GAS_R * LAPSE_RATE));
    temperatureK = t11;
    pressurePa = p11 * Math.exp((-GRAVITY * (h - 11000)) / (GAS_R * t11));
  } else {
    // Lower stratosphere (+0.001 K/m lapse rate)
    const t11 = SEA_LEVEL_T - LAPSE_RATE * 11000;
    const p11 = SEA_LEVEL_P * Math.pow(t11 / SEA_LEVEL_T, GRAVITY / (GAS_R * LAPSE_RATE));
    const p20 = p11 * Math.exp((-GRAVITY * (20000 - 11000)) / (GAS_R * t11));
    const lapse2 = -0.001;
    temperatureK = t11 - lapse2 * (h - 20000);
    pressurePa = p20 * Math.pow(temperatureK / t11, GRAVITY / (GAS_R * lapse2));
  }

  const densityKgM3 = pressurePa / (GAS_R * temperatureK);
  const speedOfSoundMs = Math.sqrt(GAMMA * GAS_R * temperatureK);

  return {
    altitudeM: h,
    temperatureK,
    pressurePa,
    densityKgM3,
    speedOfSoundMs,
    densityRatio: densityKgM3 / SEA_LEVEL_RHO,
    pressureRatio: pressurePa / SEA_LEVEL_P,
  };
}
