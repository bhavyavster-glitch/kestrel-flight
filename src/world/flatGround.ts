import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';
import { AIRCRAFT_SPEC } from '../config/aircraftSpec';
import type { FloatingOrigin } from '../core/floatingOrigin';

/**
 * Generates crisp procedural Runway 36/18 asphalt texture with centerline dashes,
 * threshold piano keys, aiming points, touchdown markers, and heading numerals.
 */
function createRunwayTexture(): CanvasTexture {
  const w = 1024;
  const h = 4096;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Weathered dark asphalt base
  ctx.fillStyle = '#2f3237';
  ctx.fillRect(0, 0, w, h);

  // Subtle aggregate noise streaks
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const s = 1 + Math.random() * 2.5;
    const v = 38 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, y, s, s * 2);
  }

  // Rubber skid marks in touchdown zones
  for (const ty of [h * 0.14, h * 0.86]) {
    const grad = ctx.createRadialGradient(w * 0.5, ty, 30, w * 0.5, ty, 240);
    grad.addColorStop(0, 'rgba(12, 13, 15, 0.55)');
    grad.addColorStop(1, 'rgba(12, 13, 15, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, ty - 280, w, 560);
  }

  ctx.fillStyle = '#e7e9ec';

  // Side edge stripes
  ctx.fillRect(36, 0, 18, h);
  ctx.fillRect(w - 54, 0, 18, h);

  // Dashed centerline
  const dashCount = 46;
  const step = h / dashCount;
  for (let i = 2; i < dashCount - 2; i++) {
    ctx.fillRect(w / 2 - 10, i * step + 12, 20, step * 0.56);
  }

  // Threshold piano keys (both ends)
  const keyPositions = [80, h - 220];
  for (const ky of keyPositions) {
    for (let i = 0; i < 10; i++) {
      const kx = 100 + i * 84;
      ctx.fillRect(kx, ky, 44, 140);
    }
  }

  // Aiming point blocks (fixed distance markers)
  for (const ay of [520, h - 680]) {
    ctx.fillRect(180, ay, 130, 160);
    ctx.fillRect(w - 310, ay, 130, 160);
  }

  // Touchdown zone bars
  for (const dir of [1, -1]) {
    const base = dir === 1 ? 820 : h - 820;
    for (let r = 0; r < 3; r++) {
      const y = base + dir * r * 220;
      const bars = r === 0 ? 3 : r === 1 ? 2 : 1;
      for (let b = 0; b < bars; b++) {
        const offset = b * 36;
        ctx.fillRect(160 + offset, y - 40, 22, 80);
        ctx.fillRect(w - 182 - offset, y - 40, 22, 80);
      }
    }
  }

  // Heading numerals: "36" at south end (bottom of canvas, facing -Z) & "18" at north end
  ctx.save();
  ctx.font = '700 210px "Space Grotesk", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('36', w / 2, h - 380);
  ctx.restore();

  ctx.save();
  ctx.translate(w / 2, 380);
  ctx.rotate(Math.PI);
  ctx.font = '700 210px "Space Grotesk", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('18', 0, 0);
  ctx.restore();

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

/**
 * Builds the Stage 1 flat-ground environment:
 *  - Shader-driven infinite steppe plain (follows floating origin seamlessly)
 *  - Runway 36/18 (3,200 m × 60 m) with markings, apron, edge/threshold lights & PAPI
 *  - Control tower silhouette & distance marker beacons for speed perception
 */
export class FlatGroundWorld {
  public readonly root = new Group();
  private readonly airportGroup = new Group();
  private readonly groundMesh: Mesh;
  private readonly groundMat: ShaderMaterial;
  private readonly papiMats: MeshBasicMaterial[] = [];

  constructor() {
    // Infinite-feeling flat ground centered beneath camera with world-space procedural steppe shader
    this.groundMat = new ShaderMaterial({
      name: 'FlatSteppeGround',
      uniforms: {
        uOriginOffset: { value: new Vector2(0, 0) },
        uSunDir: { value: new Vector3(0.5, 0.4, -0.75).normalize() },
        uHorizonColor: { value: new Color(0xaacbe8) },
        uDayFactor: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        uniform vec2 uOriginOffset;
        varying vec2 vWorldXZ;
        varying float vDist;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldXZ = wp.xz + uOriginOffset;
          vDist = length((modelViewMatrix * vec4(position, 1.0)).xyz);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform vec3 uHorizonColor;
        uniform float uDayFactor;
        varying vec2 vWorldXZ;
        varying float vDist;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float amp = 0.5;
          for (int i = 0; i < 4; i++) {
            v += amp * noise2(p);
            p *= 2.07;
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 p = vWorldXZ;
          float macro = fbm(p * 0.00055);
          float mid = fbm(p * 0.008);
          float micro = noise2(p * 0.14);

          vec3 dryGrass = vec3(0.16, 0.19, 0.09);
          vec3 lushGrass = vec3(0.09, 0.15, 0.06);
          vec3 soil = vec3(0.21, 0.16, 0.10);

          vec3 base = mix(lushGrass, dryGrass, macro);
          base = mix(base, soil, smoothstep(0.58, 0.85, mid) * 0.55);
          base *= (0.84 + micro * 0.32);

          // Subtle agricultural field patchwork far from runway for speed/altitude cues
          vec2 gridCell = floor(p / 450.0);
          float fieldHash = hash21(gridCell);
          float runwayMask = smoothstep(320.0, 620.0, abs(p.x)) + smoothstep(2200.0, 2700.0, abs(p.y + 1200.0));
          base = mix(base, base * (0.72 + fieldHash * 0.52), clamp(runwayMask, 0.0, 0.78));

          // Subtle 1 km survey reference lines fading into ground (helps verify floating origin & speed)
          vec2 line1k = abs(fract(p / 1000.0 + 0.5) - 0.5) * 1000.0;
          float lineMask = 1.0 - smoothstep(0.0, 3.2, min(line1k.x, line1k.y));
          base = mix(base, vec3(0.28, 0.31, 0.24), lineMask * 0.32);

          // Simple Lambertian sun lighting matching sky dome
          float ndl = max(uSunDir.y, 0.0);
          vec3 light = vec3(0.05, 0.07, 0.10) * (0.3 + 0.7 * uDayFactor) + vec3(1.12, 1.05, 0.94) * ndl;
          vec3 col = base * light;

          // Distance aerial perspective haze
          float fog = 1.0 - exp(-vDist * 0.000028);
          col = mix(col, uHorizonColor * 0.72, clamp(fog, 0.0, 0.92));

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const groundGeom = new PlaneGeometry(160000, 160000, 1, 1);
    groundGeom.rotateX(-Math.PI / 2);
    this.groundMesh = new Mesh(groundGeom, this.groundMat);
    this.groundMesh.position.y = 0;
    this.groundMesh.receiveShadow = true;
    this.root.add(this.groundMesh);

    // Airport geometry lives inside airportGroup so floating origin can shift it cleanly
    this.buildRunwayAndAirport();
    this.root.add(this.airportGroup);
  }

  private buildRunwayAndAirport(): void {
    const rw = AIRCRAFT_SPEC.runway;
    const rwTex = createRunwayTexture();

    // Main asphalt runway surface (sits 0.08 m above steppe to avoid coplanar artifacts)
    const rwGeom = new PlaneGeometry(rw.width, rw.length);
    rwGeom.rotateX(-Math.PI / 2);
    const rwMat = new MeshStandardMaterial({
      map: rwTex,
      roughness: 0.88,
      metalness: 0.04,
      side: DoubleSide,
    });
    const runway = new Mesh(rwGeom, rwMat);
    runway.position.set(0, 0.08, rw.centerZ);
    runway.receiveShadow = true;
    this.airportGroup.add(runway);

    // Concrete shoulder pad under runway
    const shoulderGeom = new PlaneGeometry(rw.width + 24, rw.length + 140);
    shoulderGeom.rotateX(-Math.PI / 2);
    const shoulderMat = new MeshStandardMaterial({
      color: 0x515356,
      roughness: 0.94,
      metalness: 0.02,
    });
    const shoulder = new Mesh(shoulderGeom, shoulderMat);
    shoulder.position.set(0, 0.04, rw.centerZ);
    shoulder.receiveShadow = true;
    this.airportGroup.add(shoulder);

    // Parallel taxiway & hangar apron east of Runway 36
    const apronMat = new MeshStandardMaterial({
      color: 0x45494e,
      roughness: 0.9,
      metalness: 0.03,
    });
    const taxiGeom = new PlaneGeometry(26, rw.length - 120);
    taxiGeom.rotateX(-Math.PI / 2);
    const taxiway = new Mesh(taxiGeom, apronMat);
    taxiway.position.set(125, 0.06, rw.centerZ);
    taxiway.receiveShadow = true;
    this.airportGroup.add(taxiway);

    // Connector stubs
    for (const cz of [250, -600, -1650, -2650]) {
      const stubGeom = new PlaneGeometry(95, 22);
      stubGeom.rotateX(-Math.PI / 2);
      const stub = new Mesh(stubGeom, apronMat);
      stub.position.set(78, 0.06, cz);
      this.airportGroup.add(stub);
    }

    // Apron pad
    const apronGeom = new PlaneGeometry(160, 440);
    apronGeom.rotateX(-Math.PI / 2);
    const apron = new Mesh(apronGeom, apronMat);
    apron.position.set(220, 0.06, -200);
    apron.receiveShadow = true;
    this.airportGroup.add(apron);

    // Minimalist Stage 1 airport structures (hangars + control tower for crisp takeoff parallax;
    // Stage 5 replaces/expands with WFC cities + interior mapping!)
    const concreteMat = new MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.85, metalness: 0.08 });
    const glassMat = new MeshStandardMaterial({ color: 0x1d3b52, roughness: 0.14, metalness: 0.78 });
    const roofMat = new MeshStandardMaterial({ color: 0x3b434d, roughness: 0.6, metalness: 0.4 });

    for (let i = 0; i < 3; i++) {
      const hangar = new Mesh(new BoxGeometry(48, 16, 62), concreteMat);
      hangar.position.set(275, 8, -50 - i * 110);
      hangar.castShadow = true;
      hangar.receiveShadow = true;
      this.airportGroup.add(hangar);

      const roof = new Mesh(new BoxGeometry(50, 2.2, 64), roofMat);
      roof.position.set(275, 17, -50 - i * 110);
      this.airportGroup.add(roof);
    }

    // Control tower (matches Tower camera vantage!)
    const towerShaft = new Mesh(new CylinderGeometry(4.2, 5.4, 34, 8), concreteMat);
    towerShaft.position.set(175, 17, 65);
    towerShaft.castShadow = true;
    this.airportGroup.add(towerShaft);

    const towerCab = new Mesh(new CylinderGeometry(8.2, 5.8, 7.5, 8), glassMat);
    towerCab.position.set(175, 37, 65);
    this.airportGroup.add(towerCab);

    const towerCap = new Mesh(new CylinderGeometry(9.0, 8.6, 1.8, 8), roofMat);
    towerCap.position.set(175, 41.5, 65);
    this.airportGroup.add(towerCap);

    // Runway edge lights (InstancedMesh for crisp 60fps rendering)
    const southZ = rw.centerZ + rw.length * 0.5; // +400
    const northZ = rw.centerZ - rw.length * 0.5; // -2800
    const edgeCount = 54 * 2;
    const edgeGeom = new SphereGeometry(0.45, 6, 6);
    const edgeMat = new MeshBasicMaterial({ color: 0xffeed2 });
    const edgeInst = new InstancedMesh(edgeGeom, edgeMat, edgeCount);
    const m = new Matrix4();
    let idx = 0;
    for (let i = 0; i < 54; i++) {
      const z = southZ - (i / 53) * rw.length;
      for (const side of [-1, 1]) {
        m.makeTranslation(side * (rw.width * 0.5 + 2.5), 0.75, z);
        edgeInst.setMatrixAt(idx++, m);
      }
    }
    this.airportGroup.add(edgeInst);

    // Threshold green lights (south) & red end lights (north)
    const greenMat = new MeshBasicMaterial({ color: 0x33ff88 });
    const redMat = new MeshBasicMaterial({ color: 0xff3333 });
    for (let i = 0; i < 10; i++) {
      const x = -rw.width * 0.45 + (i / 9) * rw.width * 0.9;
      const gLamp = new Mesh(edgeGeom, greenMat);
      gLamp.position.set(x, 0.75, southZ + 2.0);
      this.airportGroup.add(gLamp);

      const rLamp = new Mesh(edgeGeom, redMat);
      rLamp.position.set(x, 0.75, northZ - 2.0);
      this.airportGroup.add(rLamp);
    }

    // Distance-to-go marker boards along runway west edge
    const signMat = new MeshBasicMaterial({ color: 0xf4b63c });
    for (let k = 1; k <= 3; k++) {
      const sign = new Mesh(new BoxGeometry(1.2, 2.2, 4.0), signMat);
      sign.position.set(-rw.width * 0.5 - 16, 1.1, southZ - k * 800);
      this.airportGroup.add(sign);
    }

    // 4-light PAPI glideslope indicator left of Runway 36 aiming point
    for (let i = 0; i < 4; i++) {
      const mat = new MeshBasicMaterial({ color: i < 2 ? 0xffffff : 0xff2222 });
      const lamp = new Mesh(new SphereGeometry(0.95, 10, 10), mat);
      lamp.position.set(-rw.width * 0.5 - 16 - i * 4.5, 1.4, southZ - 320);
      this.airportGroup.add(lamp);
      this.papiMats.push(mat);
    }

    // Reference runway stripe textures repeat config avoided (unique canvas map)
    rwTex.wrapS = RepeatWrapping;
    rwTex.wrapT = RepeatWrapping;
  }

  public update(
    floatingOrigin: FloatingOrigin,
    aircraftWorldPos: Vector3,
    sunDir: Vector3,
    dayFactor: number,
  ): void {
    // Keep infinite ground mesh centered underneath aircraft horizontally
    this.groundMesh.position.set(
      aircraftWorldPos.x - floatingOrigin.origin.x,
      0,
      aircraftWorldPos.z - floatingOrigin.origin.z,
    );
    this.groundMat.uniforms.uOriginOffset.value.set(
      floatingOrigin.origin.x,
      floatingOrigin.origin.z,
    );
    this.groundMat.uniforms.uSunDir.value.copy(sunDir);
    this.groundMat.uniforms.uDayFactor.value = dayFactor;

    // Shift static airport geometry opposite floating origin
    this.airportGroup.position.set(-floatingOrigin.origin.x, 0, -floatingOrigin.origin.z);

    // Update live PAPI glideslope lights for Runway 36 approach (aim point at Z = +80)
    const aimZ = 80;
    const distZ = aircraftWorldPos.z - aimZ;
    if (distZ > 50) {
      const glideDeg = (Math.atan2(aircraftWorldPos.y, distZ) * 180) / Math.PI;
      const thresholds = [2.5, 2.83, 3.17, 3.5];
      for (let i = 0; i < 4; i++) {
        // Above threshold = white, below = red
        this.papiMats[i].color.setHex(glideDeg >= thresholds[i] ? 0xfff8e6 : 0xff2626);
      }
    }
  }
}
