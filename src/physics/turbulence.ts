import { Vector3 } from 'three';

/**
 * Deterministic smooth 3D multi-frequency wind & turbulence field.
 * Produces continuous wind gusts in world coordinates (m/s) with altitude modulation.
 */
function smoothField(x: number, y: number, z: number, t: number): number {
  const a = Math.sin(x * 0.017 + t * 0.85) * Math.cos(z * 0.019 - t * 0.62);
  const b = Math.sin(y * 0.031 + x * 0.011 + t * 1.45) * 0.5;
  const c = Math.cos(z * 0.043 - y * 0.023 + t * 2.15) * 0.25;
  return (a + b + c) / 1.75;
}

export function sampleWindVelocity(
  wx: number,
  wy: number,
  wz: number,
  timeS: number,
  windSpeedMs: number,
  windDirDeg: number,
  turbulenceEnabled: boolean,
  turbulenceIntensity: number,
  out: Vector3,
): Vector3 {
  // Meteorological wind direction: blowing FROM windDirDeg (0 = North/-Z -> blows South/+Z)
  const rad = (windDirDeg * Math.PI) / 180;
  // Wind increases gently with altitude (boundary layer shear)
  const shear = Math.min(1.0, Math.max(0.25, wy / 150));
  const speed = windSpeedMs * shear;
  const windToX = -Math.sin(rad) * speed;
  const windToZ = Math.cos(rad) * speed;

  if (!turbulenceEnabled || turbulenceIntensity <= 0.001) {
    return out.set(windToX, 0, windToZ);
  }

  // Lower altitude thermal turbulence + faint high-altitude jet-stream ripples
  const aglFactor = wy < 1500 ? 1.0 - wy / 2500 : 0.35;
  const amp = turbulenceIntensity * 6.5 * aglFactor;

  const gx = smoothField(wx, wy, wz, timeS) * amp;
  const gy = smoothField(wx + 113.7, wy + 47.2, wz - 89.4, timeS * 1.15) * amp * 0.72;
  const gz = smoothField(wx - 71.1, wy - 29.8, wz + 141.3, timeS * 0.92) * amp;

  return out.set(windToX + gx, gy, windToZ + gz);
}
