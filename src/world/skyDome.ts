import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';

/**
 * Stage 1 GLSL sky dome: crisp atmospheric gradient with horizon glow and sun disc.
 * (Stage 3 upgrades this to physically based Rayleigh + Mie scattering + IBL + crepuscular rays.)
 */
export class SkyDome {
  public readonly mesh: Mesh;
  public readonly sunDirection = new Vector3(0.5, 0.4, -0.75).normalize();
  private readonly material: ShaderMaterial;

  constructor() {
    this.material = new ShaderMaterial({
      name: 'Stage1SkyDome',
      side: BackSide,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: this.sunDirection.clone() },
        uZenithColor: { value: new Color(0x163d7a) },
        uHorizonColor: { value: new Color(0xaacbe8) },
        uGroundColor: { value: new Color(0x6b7c8a) },
        uSunColor: { value: new Color(0xfff1d6) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uGroundColor;
        uniform vec3 uSunColor;
        varying vec3 vDir;

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          float horizonBand = pow(1.0 - h, 3.6);
          vec3 sky = mix(uZenithColor, uHorizonColor, horizonBand);

          // Lower hemisphere ground bounce
          if (d.y < 0.0) {
            sky = mix(uHorizonColor * 0.85, uGroundColor, clamp(-d.y * 4.5, 0.0, 1.0));
          }

          // Sun halo & crisp HDR disc
          float mu = max(dot(d, normalize(uSunDir)), 0.0);
          float halo = pow(mu, 18.0) * 0.28 + pow(mu, 180.0) * 0.65;
          float disc = smoothstep(0.99935, 0.99972, mu) * 14.0;
          sky += uSunColor * (halo + disc);

          // Warm horizon tint near low sun
          float sunLow = clamp(1.0 - uSunDir.y * 2.2, 0.0, 1.0);
          sky += vec3(0.45, 0.22, 0.06) * sunLow * pow(mu, 4.0) * horizonBand * 0.9;

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.mesh = new Mesh(new SphereGeometry(95000, 40, 24), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
  }

  public update(cameraLocalPos: Vector3, elevationDeg: number, azimuthDeg: number, altitudeM: number): void {
    this.mesh.position.copy(cameraLocalPos);

    const elevRad = (elevationDeg * Math.PI) / 180;
    const azimRad = (azimuthDeg * Math.PI) / 180;
    this.sunDirection.set(
      Math.cos(elevRad) * Math.sin(azimRad),
      Math.sin(elevRad),
      -Math.cos(elevRad) * Math.cos(azimRad),
    ).normalize();

    this.material.uniforms.uSunDir.value.copy(this.sunDirection);

    // Subtle darkening of zenith with altitude + warmer dusk colors at low sun
    const altDarken = Math.min(0.65, altitudeM / 22000);
    const dayFactor = Math.max(0.0, Math.min(1.0, (elevationDeg + 4) / 22));
    const sunsetFactor = Math.max(0.0, 1.0 - Math.abs(elevationDeg - 4) / 14);

    const zenith = new Color().setRGB(
      (0.015 + dayFactor * 0.07) * (1 - altDarken),
      (0.025 + dayFactor * 0.24) * (1 - altDarken * 0.9),
      (0.065 + dayFactor * 0.62) * (1 - altDarken * 0.7),
    );
    const horizon = new Color().setRGB(
      0.06 + dayFactor * 0.56 + sunsetFactor * 0.55,
      0.08 + dayFactor * 0.66 + sunsetFactor * 0.12,
      0.16 + dayFactor * 0.84 - sunsetFactor * 0.22,
    );

    this.material.uniforms.uZenithColor.value.copy(zenith);
    this.material.uniforms.uHorizonColor.value.copy(horizon);
    this.material.uniforms.uGroundColor.value.copy(horizon).multiplyScalar(0.45);
  }
}
