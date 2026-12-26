export type QualityPreset = 'low' | 'medium' | 'high';
export type CameraMode = 'chase' | 'cockpit' | 'flyby' | 'tower';

export interface DebugState {
  quality: QualityPreset;
  exposure: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  floatingOriginEnabled: boolean;
  floatingOriginThreshold: number;
  showHitboxes: boolean;

  /**
   * All 12 requested technical features.
   * Features active in Stage 1 are live immediately; later-stage features are
   * explicitly tagged with their delivery stage in the debug panel.
   */
  features: {
    // 1. Hydraulic erosion (Stage 2)
    hydraulicErosion: { enabled: boolean; droplets: number; erosionStrength: number };
    // 2. Geometry clipmaps (Stage 2)
    geometryClipmaps: { enabled: boolean; levels: number; morphRange: number };
    // 3. Texture splatting (Stage 2)
    textureSplatting: { enabled: boolean; triplanarBlend: number; snowAltitude: number };
    // 4. Rayleigh + Mie sky (Stage 3)
    rayleighMieSky: { enabled: boolean; mieTurbidity: number; rayleighScale: number };
    // 5. Image-based lighting (Stage 3)
    imageBasedLighting: { enabled: boolean; intensity: number };
    // 6. Crepuscular rays (Stage 3)
    crepuscularRays: { enabled: boolean; intensity: number; density: number };
    // 7. Wingtip vortices (Stage 4)
    wingtipVortices: { enabled: boolean; humidity: number; strength: number };
    // 8. Shock diamonds (Stage 4)
    shockDiamonds: { enabled: boolean; brightness: number };
    // 9. Vapor cone (Stage 4)
    vaporCone: { enabled: boolean; humidity: number; opacity: number };
    // 10. Wave function collapse (Stage 5)
    waveFunctionCollapse: { enabled: boolean; cityDensity: number; seed: number };
    // 11. Interior mapping (Stage 5)
    interiorMapping: { enabled: boolean; nightEmission: number };
    // 12. Quaternion flight physics (Stage 1 — ACTIVE)
    quaternionPhysics: {
      enabled: boolean;
      fbwAssist: boolean;
      groundEffect: boolean;
      airDensityAltitude: boolean;
      turbulenceEnabled: boolean;
      turbulenceIntensity: number;
      windSpeedMs: number;
      windDirDeg: number;
      cameraSlerpRate: number;
    };
  };
}

export function createDefaultDebugState(): DebugState {
  return {
    quality: 'high',
    exposure: 1.05,
    sunElevationDeg: 24,
    sunAzimuthDeg: 132,
    floatingOriginEnabled: true,
    floatingOriginThreshold: 2000,
    showHitboxes: false,
    features: {
      hydraulicErosion: { enabled: false, droplets: 80000, erosionStrength: 0.45 },
      geometryClipmaps: { enabled: false, levels: 7, morphRange: 0.35 },
      textureSplatting: { enabled: false, triplanarBlend: 0.65, snowAltitude: 2200 },
      rayleighMieSky: { enabled: false, mieTurbidity: 2.0, rayleighScale: 1.0 },
      imageBasedLighting: { enabled: false, intensity: 1.0 },
      crepuscularRays: { enabled: false, intensity: 0.45, density: 0.85 },
      wingtipVortices: { enabled: false, humidity: 0.65, strength: 1.0 },
      shockDiamonds: { enabled: false, brightness: 1.0 },
      vaporCone: { enabled: false, humidity: 0.72, opacity: 0.9 },
      waveFunctionCollapse: { enabled: false, cityDensity: 0.6, seed: 4209 },
      interiorMapping: { enabled: false, nightEmission: 1.0 },
      quaternionPhysics: {
        enabled: true,
        fbwAssist: true,
        groundEffect: true,
        airDensityAltitude: true,
        turbulenceEnabled: true,
        turbulenceIntensity: 0.25,
        windSpeedMs: 3.5,
        windDirDeg: 320,
        cameraSlerpRate: 8.5,
      },
    },
  };
}
