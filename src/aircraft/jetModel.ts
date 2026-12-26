import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PointLight,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { AIRCRAFT_SPEC } from '../config/aircraftSpec';
import type { FlightTelemetry } from '../physics/flightPhysics';
import { createAirframeTextures, createTailDecalTexture } from './textures';

/**
 * Helper: builds a smoothly lofted chined fuselage along the Z axis
 * (-Z nose forward, +Z aft nozzle).
 */
function buildLoftedFuselage(): BufferGeometry {
  interface Section {
    z: number;
    w: number;
    hTop: number;
    hBot: number;
    chine: number; // sharper horizontal edge
  }

  const sections: Section[] = [
    { z: -8.35, w: 0.02, hTop: 0.02, hBot: 0.02, chine: 0.1 },
    { z: -7.5, w: 0.24, hTop: 0.17, hBot: 0.16, chine: 0.35 },
    { z: -6.1, w: 0.56, hTop: 0.34, hBot: 0.31, chine: 0.55 },
    { z: -4.5, w: 0.84, hTop: 0.56, hBot: 0.48, chine: 0.72 },
    { z: -2.8, w: 1.05, hTop: 0.68, hBot: 0.56, chine: 0.78 },
    { z: -1.0, w: 1.32, hTop: 0.74, hBot: 0.6, chine: 0.82 },
    { z: 1.2, w: 1.52, hTop: 0.76, hBot: 0.62, chine: 0.86 },
    { z: 3.4, w: 1.44, hTop: 0.72, hBot: 0.58, chine: 0.78 },
    { z: 5.2, w: 1.16, hTop: 0.66, hBot: 0.56, chine: 0.55 },
    { z: 6.45, w: 0.82, hTop: 0.62, hBot: 0.62, chine: 0.1 },
  ];

  const radial = 28;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s < sections.length; s++) {
    const sec = sections[s];
    const vCoord = s / (sections.length - 1);
    for (let i = 0; i <= radial; i++) {
      const theta = (i / radial) * Math.PI * 2;
      const cx = Math.cos(theta);
      const sy = Math.sin(theta);

      // Slightly sharpen the side chine for stealth interceptor silhouette
      const chineBoost = 1 + sec.chine * 0.18 * Math.pow(Math.abs(cx), 3);
      const x = cx * sec.w * chineBoost;
      const h = sy >= 0 ? sec.hTop : sec.hBot;
      const y = sy * h * (1 - 0.15 * Math.pow(Math.abs(cx), 4));

      positions.push(x, y, sec.z);
      uvs.push(i / radial, vCoord * 2.2);
    }
  }

  const stride = radial + 1;
  for (let s = 0; s < sections.length - 1; s++) {
    for (let i = 0; i < radial; i++) {
      const a = s * stride + i;
      const b = (s + 1) * stride + i;
      const c = (s + 1) * stride + i + 1;
      const d = s * stride + i + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geom = new BufferGeometry();
  geom.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Helper: extrudes a thin beveled wing panel lying in the XZ plane (side = +1 right, -1 left).
 */
function buildWingPanel(
  pts: Array<[number, number]>,
  thickness: number,
  bevelSize = 0.04,
): BufferGeometry {
  const shape = new Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  const geom = new ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.45,
    bevelSize,
    bevelSegments: 2,
  });
  // Rotate so shape X stays X, shape Y becomes Z (aft), depth becomes Y (up)
  geom.rotateX(Math.PI / 2);
  geom.translate(0, thickness * 0.5, 0);
  geom.computeVertexNormals();
  return geom;
}

export interface JetVisualRig {
  root: Group;
  /** Cockpit camera anchor in body space */
  cockpitAnchor: Vector3;
  /** Wingtip world-relative anchor points for future Stage 4 vortices */
  leftWingtipAnchor: Vector3;
  rightWingtipAnchor: Vector3;
  /** Nozzle exit anchor for future Stage 4 shock diamonds */
  nozzleAnchor: Vector3;
  /** Updates all moving control surfaces, gear struts, nozzle petals, beacons & AB glow */
  update: (t: FlightTelemetry, timeS: number) => void;
}

/**
 * Builds the procedural Kestrel VX-9 supersonic delta-canard fighter.
 * Coordinate system matches physics body frame: +X right, +Y up, -Z nose forward.
 */
export function createKestrelJet(): JetVisualRig {
  const root = new Group();
  root.name = 'KestrelVX9';

  const tex = createAirframeTextures();
  const tailDecal: CanvasTexture = createTailDecalTexture();

  const hullMat = new MeshStandardMaterial({
    map: tex.albedo,
    roughnessMap: tex.roughness,
    bumpMap: tex.bump,
    bumpScale: 0.025,
    metalness: 0.42,
    roughness: 0.55,
  });

  const darkTrimMat = new MeshStandardMaterial({
    color: 0x262d36,
    metalness: 0.52,
    roughness: 0.42,
  });

  const accentMat = new MeshStandardMaterial({
    color: 0xd96e1e,
    metalness: 0.25,
    roughness: 0.45,
  });

  const titaniumMat = new MeshStandardMaterial({
    color: 0x565c66,
    metalness: 0.88,
    roughness: 0.34,
  });

  const canopyMat = new MeshPhysicalMaterial({
    color: 0x1c2f42,
    metalness: 0.15,
    roughness: 0.06,
    transmission: 0.72,
    thickness: 0.12,
    transparent: true,
    opacity: 0.78,
    ior: 1.52,
    reflectivity: 0.9,
  });

  const tireMat = new MeshStandardMaterial({
    color: 0x191b1e,
    roughness: 0.92,
    metalness: 0.05,
  });

  const strutMat = new MeshStandardMaterial({
    color: 0xd6dbe0,
    metalness: 0.75,
    roughness: 0.28,
  });

  // Main chined fuselage
  const fuselage = new Mesh(buildLoftedFuselage(), hullMat);
  fuselage.castShadow = true;
  fuselage.receiveShadow = true;
  root.add(fuselage);

  // Dorsal spine fairing behind canopy
  const spine = new Mesh(new BoxGeometry(0.76, 0.36, 5.2), hullMat);
  spine.position.set(0, 0.72, 1.45);
  spine.castShadow = true;
  root.add(spine);

  const spineCap = new Mesh(new CylinderGeometry(0.32, 0.38, 5.2, 16), hullMat);
  spineCap.rotation.x = Math.PI / 2;
  spineCap.position.set(0, 0.86, 1.45);
  spineCap.scale.set(1.0, 1.0, 0.65);
  root.add(spineCap);

  // Radome nose cone & pitot probe
  const radome = new Mesh(new ConeGeometry(0.24, 1.1, 20), darkTrimMat);
  radome.rotation.x = -Math.PI / 2;
  radome.position.set(0, -0.01, -8.55);
  root.add(radome);

  const pitot = new Mesh(new CylinderGeometry(0.012, 0.022, 0.95, 8), titaniumMat);
  pitot.rotation.x = -Math.PI / 2;
  pitot.position.set(0, -0.01, -9.45);
  root.add(pitot);

  // Twin side diverterless supersonic intakes
  for (const side of [-1, 1]) {
    const intakeOuter = new Mesh(new BoxGeometry(0.68, 0.72, 3.8), hullMat);
    intakeOuter.position.set(side * 1.18, -0.1, -0.45);
    intakeOuter.rotation.y = side * -0.07;
    intakeOuter.castShadow = true;
    root.add(intakeOuter);

    // Swept intake lip cowl
    const cowl = new Mesh(new BoxGeometry(0.72, 0.76, 0.45), darkTrimMat);
    cowl.position.set(side * 1.12, -0.09, -2.3);
    cowl.rotation.x = 0.28;
    root.add(cowl);

    // Dark recessed duct cavity
    const duct = new Mesh(
      new BoxGeometry(0.56, 0.56, 0.14),
      new MeshBasicMaterial({ color: 0x05070a }),
    );
    duct.position.set(side * 1.11, -0.1, -2.44);
    duct.rotation.x = 0.28;
    root.add(duct);

    // Small amber intake warning chevron
    const stripe = new Mesh(new BoxGeometry(0.04, 0.22, 0.55), accentMat);
    stripe.position.set(side * 1.52, -0.05, -1.6);
    root.add(stripe);
  }

  // Main cranked-delta wings
  const rightWingGeom = buildWingPanel(
    [
      [1.05, -1.25],
      [2.65, 0.45],
      [5.7, 2.75],
      [5.7, 3.85],
      [1.05, 4.15],
    ],
    0.15,
    0.04,
  );
  const rightWing = new Mesh(rightWingGeom, hullMat);
  rightWing.position.y = -0.05;
  rightWing.castShadow = true;
  rightWing.receiveShadow = true;
  root.add(rightWing);

  const leftWingGeom = buildWingPanel(
    [
      [-1.05, -1.25],
      [-1.05, 4.15],
      [-5.7, 3.85],
      [-5.7, 2.75],
      [-2.65, 0.45],
    ],
    0.15,
    0.04,
  );
  const leftWing = new Mesh(leftWingGeom, hullMat);
  leftWing.position.y = -0.05;
  leftWing.castShadow = true;
  leftWing.receiveShadow = true;
  root.add(leftWing);

  // Wingtip launch rails & navigation lights
  for (const side of [-1, 1]) {
    const rail = new Mesh(new BoxGeometry(0.11, 0.14, 1.95), darkTrimMat);
    rail.position.set(side * 5.72, 0.01, 3.25);
    root.add(rail);

    const navColor = side < 0 ? 0xff2828 : 0x22ff66;
    const navLight = new Mesh(
      new SphereGeometry(0.065, 10, 10),
      new MeshBasicMaterial({ color: navColor }),
    );
    navLight.position.set(side * 5.78, 0.02, 2.65);
    root.add(navLight);
  }

  // Moving elevons (hinged along trailing edge Z = 4.05)
  const leftElevonPivot = new Group();
  leftElevonPivot.position.set(-3.2, 0.02, 4.08);
  const leftElevonMesh = new Mesh(new BoxGeometry(3.45, 0.09, 0.72), darkTrimMat);
  leftElevonMesh.position.set(0, 0, 0.34);
  leftElevonPivot.add(leftElevonMesh);
  root.add(leftElevonPivot);

  const rightElevonPivot = new Group();
  rightElevonPivot.position.set(3.2, 0.02, 4.08);
  const rightElevonMesh = new Mesh(new BoxGeometry(3.45, 0.09, 0.72), darkTrimMat);
  rightElevonMesh.position.set(0, 0, 0.34);
  rightElevonPivot.add(rightElevonMesh);
  root.add(rightElevonPivot);

  // Moving all-moving forward canards
  const leftCanardPivot = new Group();
  leftCanardPivot.position.set(-0.98, 0.08, -3.15);
  const leftCanard = new Mesh(
    buildWingPanel(
      [
        [0, -0.55],
        [0, 0.75],
        [-1.95, 0.85],
        [-1.95, 0.25],
      ],
      0.08,
      0.025,
    ),
    hullMat,
  );
  leftCanard.position.y = -0.04;
  leftCanardPivot.add(leftCanard);
  root.add(leftCanardPivot);

  const rightCanardPivot = new Group();
  rightCanardPivot.position.set(0.98, 0.08, -3.15);
  const rightCanard = new Mesh(
    buildWingPanel(
      [
        [0, -0.55],
        [1.95, 0.25],
        [1.95, 0.85],
        [0, 0.75],
      ],
      0.08,
      0.025,
    ),
    hullMat,
  );
  rightCanard.position.y = -0.04;
  rightCanardPivot.add(rightCanard);
  root.add(rightCanardPivot);

  // Twin canted vertical stabilizers + rudders + VX-9 decal
  const leftRudderPivot = new Group();
  const rightRudderPivot = new Group();
  const decalMat = new MeshStandardMaterial({
    map: tailDecal,
    transparent: true,
    roughness: 0.48,
    metalness: 0.15,
    side: DoubleSide,
  });

  for (const side of [-1, 1]) {
    const finGroup = new Group();
    finGroup.position.set(side * 1.12, 0.56, 3.35);
    finGroup.rotation.z = side * -0.34; // outward cant

    const finShape = new Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(1.75, 2.35);
    finShape.lineTo(2.95, 2.35);
    finShape.lineTo(3.15, 0);
    finShape.closePath();

    const finGeom = new ExtrudeGeometry(finShape, {
      depth: 0.12,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 2,
    });
    // Map X -> Z (aft), Y -> Y (up)
    finGeom.rotateY(-Math.PI / 2);
    finGeom.translate(0.06, 0, -1.2);
    finGeom.computeVertexNormals();

    const finMesh = new Mesh(finGeom, hullMat);
    finMesh.castShadow = true;
    finGroup.add(finMesh);

    // Tail emblem decal plane on outer face
    const decal = new Mesh(new BoxGeometry(0.01, 1.35, 1.35), decalMat);
    decal.position.set(side * 0.1, 1.25, 0.98);
    finGroup.add(decal);

    // Moving rudder attached to trailing edge
    const rPivot = side < 0 ? leftRudderPivot : rightRudderPivot;
    rPivot.position.set(0, 1.05, 1.92);
    const rudder = new Mesh(new BoxGeometry(0.09, 1.85, 0.46), darkTrimMat);
    rudder.position.set(0, 0, 0.23);
    rPivot.add(rudder);
    finGroup.add(rPivot);

    // Top tail strobe
    if (side === 1) {
      const tailStrobe = new Mesh(
        new SphereGeometry(0.06, 8, 8),
        new MeshBasicMaterial({ color: 0xffaa33 }),
      );
      tailStrobe.position.set(0, 2.42, 1.4);
      tailStrobe.name = 'TailStrobe';
      finGroup.add(tailStrobe);
    }

    root.add(finGroup);
  }

  // Dorsal airbrake flap
  const airbrakePivot = new Group();
  airbrakePivot.position.set(0, 0.96, 2.75);
  const airbrakeMesh = new Mesh(new BoxGeometry(0.92, 0.07, 1.45), accentMat);
  airbrakeMesh.position.set(0, 0.02, 0.72);
  airbrakePivot.add(airbrakeMesh);
  root.add(airbrakePivot);

  // Detailed cockpit interior visible from cockpit & chase cameras
  const cockpitWell = new Mesh(new BoxGeometry(0.84, 0.42, 2.4), darkTrimMat);
  cockpitWell.position.set(0, 0.5, -3.25);
  root.add(cockpitWell);

  const glareshield = new Mesh(new BoxGeometry(0.76, 0.22, 0.6), darkTrimMat);
  glareshield.position.set(0, 0.72, -4.18);
  root.add(glareshield);

  // Subtle green HUD combiner glass frame in cockpit (aligned with eye line)
  const hudGlassMat = new MeshBasicMaterial({
    color: 0x3cff9e,
    transparent: true,
    opacity: 0.055,
    side: DoubleSide,
    depthWrite: false,
  });
  const hudGlass = new Mesh(new BoxGeometry(0.24, 0.17, 0.006), hudGlassMat);
  hudGlass.position.set(0, 0.96, -3.88);
  hudGlass.rotation.x = -0.32;
  root.add(hudGlass);

  // Ejection seat + headrest + pilot helmet
  const seatBack = new Mesh(new BoxGeometry(0.42, 0.72, 0.22), darkTrimMat);
  seatBack.position.set(0, 0.75, -2.72);
  seatBack.rotation.x = -0.22;
  root.add(seatBack);

  const helmet = new Mesh(
    new SphereGeometry(0.16, 14, 14),
    new MeshStandardMaterial({ color: 0xe6e8eb, roughness: 0.22, metalness: 0.3 }),
  );
  helmet.position.set(0, 0.96, -2.92);
  root.add(helmet);

  const visor = new Mesh(
    new SphereGeometry(0.145, 12, 12, 0, Math.PI, 0.3, 1.1),
    new MeshStandardMaterial({ color: 0x16181d, roughness: 0.08, metalness: 0.95 }),
  );
  visor.position.set(0, 0.96, -2.96);
  visor.rotation.y = -Math.PI / 2;
  root.add(visor);

  // Frameless bubble tinted canopy
  const canopyGeom = new SphereGeometry(0.6, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.56);
  canopyGeom.scale(0.95, 0.98, 3.05);
  const canopy = new Mesh(canopyGeom, canopyMat);
  canopy.position.set(0, 0.56, -3.22);
  root.add(canopy);

  const canopyBow = new Mesh(
    new TorusGeometry(0.55, 0.032, 8, 24, Math.PI),
    darkTrimMat,
  );
  canopyBow.position.set(0, 0.57, -2.18);
  root.add(canopyBow);

  // Engine nozzle & animated petals
  const nozzleRing = new Mesh(new CylinderGeometry(0.68, 0.76, 0.65, 24), titaniumMat);
  nozzleRing.rotation.x = Math.PI / 2;
  nozzleRing.position.set(0, 0.02, 6.72);
  root.add(nozzleRing);

  const petalPivots: Group[] = [];
  const petalCount = 12;
  for (let i = 0; i < petalCount; i++) {
    const angle = (i / petalCount) * Math.PI * 2;
    const pivot = new Group();
    pivot.position.set(Math.cos(angle) * 0.62, 0.02 + Math.sin(angle) * 0.62, 6.82);
    pivot.rotation.z = angle;

    const petal = new Mesh(new BoxGeometry(0.08, 0.34, 0.72), titaniumMat);
    petal.position.set(0, 0, 0.34);
    pivot.add(petal);
    root.add(pivot);
    petalPivots.push(pivot);
  }

  // Interior glowing turbine/afterburner core (Stage 4 adds full physics-driven shock diamonds!)
  const burnerCoreMat = new MeshBasicMaterial({
    color: 0xff9b3d,
    transparent: true,
    opacity: 0.2,
  });
  const burnerCore = new Mesh(new CylinderGeometry(0.46, 0.38, 0.6, 20), burnerCoreMat);
  burnerCore.rotation.x = Math.PI / 2;
  burnerCore.position.set(0, 0.02, 6.95);
  root.add(burnerCore);

  // Stage 1 simple exhaust plume cone (hidden unless AB active; upgraded to shock diamonds in Stage 4)
  const abPlumeMat = new MeshBasicMaterial({
    color: 0x7cb8ff,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const abPlume = new Mesh(new ConeGeometry(0.42, 4.4, 20, 1, true), abPlumeMat);
  abPlume.rotation.x = Math.PI / 2;
  abPlume.position.set(0, 0.02, 9.4);
  root.add(abPlume);

  const abLight = new PointLight(0xff9c44, 0, 32, 1.8);
  abLight.position.set(0, 0.02, 8.1);
  root.add(abLight);

  // Retractable tricycle landing gear assemblies
  interface GearAssembly {
    pivot: Group;
    lowerPiston: Group;
    wheelGroup: Group;
    retractDir: 'forward' | 'inward';
    side: number;
  }

  const gearAssemblies: GearAssembly[] = [];
  for (const g of AIRCRAFT_SPEC.gear) {
    const pivot = new Group();
    pivot.position.set(g.mount.x, g.mount.y, g.mount.z);

    const upperLen = g.restLength * 0.62;
    const upper = new Mesh(new CylinderGeometry(0.075, 0.068, upperLen, 12), strutMat);
    upper.position.y = -upperLen * 0.5;
    pivot.add(upper);

    const lowerPiston = new Group();
    lowerPiston.position.y = -upperLen;
    const lowerLen = g.restLength * 0.38;
    const piston = new Mesh(new CylinderGeometry(0.048, 0.048, lowerLen, 12), titaniumMat);
    piston.position.y = -lowerLen * 0.45;
    lowerPiston.add(piston);

    const wheelGroup = new Group();
    wheelGroup.position.y = -(g.restLength - upperLen - g.wheelRadius);
    const tireWidth = g.id === 'nose' ? 0.22 : 0.32;
    const tire = new Mesh(
      new CylinderGeometry(g.wheelRadius, g.wheelRadius, tireWidth, 20),
      tireMat,
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    wheelGroup.add(tire);

    const hub = new Mesh(
      new CylinderGeometry(g.wheelRadius * 0.45, g.wheelRadius * 0.45, tireWidth + 0.02, 14),
      strutMat,
    );
    hub.rotation.z = Math.PI / 2;
    wheelGroup.add(hub);

    // Nose landing light
    if (g.id === 'nose') {
      const lamp = new Mesh(
        new SphereGeometry(0.08, 10, 10),
        new MeshBasicMaterial({ color: 0xfff3cc }),
      );
      lamp.position.set(0, 0.55, -0.14);
      pivot.add(lamp);
    }

    lowerPiston.add(wheelGroup);
    pivot.add(lowerPiston);
    root.add(pivot);

    gearAssemblies.push({
      pivot,
      lowerPiston,
      wheelGroup,
      retractDir: g.id === 'nose' ? 'forward' : 'inward',
      side: g.id === 'left' ? -1 : g.id === 'right' ? 1 : 0,
    });
  }

  const tailStrobeObj = root.getObjectByName('TailStrobe') as Mesh | undefined;

  const update = (t: FlightTelemetry, timeS: number): void => {
    // Canards pitch smoothly with command + AoA visual feedback
    const canardAngle = t.visualPitch * 0.38;
    leftCanardPivot.rotation.x = canardAngle;
    rightCanardPivot.rotation.x = canardAngle;

    // Elevons combine pitch + differential roll
    const leftElevonAngle = -t.visualPitch * 0.32 + t.visualRoll * 0.28 + t.flapsPosition * 0.22;
    const rightElevonAngle = -t.visualPitch * 0.32 - t.visualRoll * 0.28 + t.flapsPosition * 0.22;
    leftElevonPivot.rotation.x = leftElevonAngle;
    rightElevonPivot.rotation.x = rightElevonAngle;

    // Twin rudders deflect with yaw
    const rudderAngle = t.visualYaw * 0.42;
    leftRudderPivot.rotation.y = rudderAngle;
    rightRudderPivot.rotation.y = rudderAngle;

    // Dorsal airbrake hinges upward
    airbrakePivot.rotation.x = t.airbrakePosition * 0.92;

    // Nozzle petals open wider under afterburner
    const petalOpen = 0.08 + t.afterburner * 0.24;
    for (const p of petalPivots) {
      p.rotation.y = 0;
      p.children[0].rotation.x = petalOpen;
    }

    // Turbine core glow & Stage 1 simple AB plume
    const flicker = 0.9 + Math.sin(timeS * 47.0) * 0.08 + Math.cos(timeS * 31.0) * 0.04;
    burnerCoreMat.opacity = Math.min(1, 0.14 + t.throttle * 0.45 + t.afterburner * 0.5);
    burnerCoreMat.color.setHex(t.afterburner > 0.1 ? 0xffb366 : 0xd96828);

    abPlumeMat.opacity = t.afterburner > 0.02 ? t.afterburner * 0.55 * flicker : 0;
    abPlume.scale.set(
      0.85 + t.afterburner * 0.32,
      0.8 + t.afterburner * 0.95 * flicker,
      0.85 + t.afterburner * 0.32,
    );
    abLight.intensity = t.afterburner * 90 * flicker;

    // Strobe blink (aviation anti-collision double flash)
    if (tailStrobeObj) {
      const cyc = timeS % 1.25;
      const flash = (cyc < 0.06 || (cyc > 0.16 && cyc < 0.22));
      tailStrobeObj.visible = flash;
    }

    // Gear retraction & suspension compression
    const retract = 1.0 - t.gearPosition;
    for (let i = 0; i < gearAssemblies.length; i++) {
      const ga = gearAssemblies[i];
      const gTel = t.gear[i];
      if (ga.retractDir === 'forward') {
        ga.pivot.rotation.x = retract * 1.62;
        ga.wheelGroup.rotation.y = -t.steerAngleRad;
      } else {
        ga.pivot.rotation.z = ga.side * -retract * 1.56;
      }
      ga.pivot.visible = t.gearPosition > 0.04;
      ga.lowerPiston.position.y = -(AIRCRAFT_SPEC.gear[i].restLength * 0.62) + gTel.compression * 0.36;
    }
  };

  return {
    root,
    cockpitAnchor: new Vector3(
      AIRCRAFT_SPEC.cockpitEye.x,
      AIRCRAFT_SPEC.cockpitEye.y,
      AIRCRAFT_SPEC.cockpitEye.z,
    ),
    leftWingtipAnchor: new Vector3(-5.72, 0.02, 3.85),
    rightWingtipAnchor: new Vector3(5.72, 0.02, 3.85),
    nozzleAnchor: new Vector3(0, 0.02, 7.1),
    update,
  };
}
