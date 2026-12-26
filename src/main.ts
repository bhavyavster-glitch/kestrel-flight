import './style.css';
import {
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
} from 'three';
import { createKestrelJet } from './aircraft/jetModel';
import { createDefaultDebugState, type CameraMode } from './config/debugState';
import { CameraRig } from './core/cameraRig';
import { FloatingOrigin } from './core/floatingOrigin';
import { InputController } from './core/input';
import { RenderPipeline } from './core/renderer';
import { FlightPhysics, PHYSICS_DT, type ScenarioPreset } from './physics/flightPhysics';
import { DebugPanel } from './ui/debugPanel';
import { FlightHUD } from './ui/hud';
import { FlatGroundWorld } from './world/flatGround';
import { SkyDome } from './world/skyDome';

const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;
const debugEl = document.getElementById('debug-panel') as HTMLElement;
const controlsDrawer = document.getElementById('controls-drawer') as HTMLElement;
const gamepadStatusEl = document.getElementById('gamepad-status') as HTMLElement;
const crashBanner = document.getElementById('crash-banner') as HTMLElement;
const crashReasonEl = document.getElementById('crash-reason') as HTMLElement;
const btnHelp = document.getElementById('btn-help') as HTMLButtonElement;
const btnDebug = document.getElementById('btn-debug') as HTMLButtonElement;
const btnCrashRestart = document.getElementById('btn-crash-restart') as HTMLButtonElement;
const camButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-camera]'));

const debugState = createDefaultDebugState();
const scene = new Scene();
const camera = new PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.25, 130000);
const pipeline = new RenderPipeline(canvas, scene, camera);

// Stage 1 lighting (sun directional light + sky/ground hemisphere bounce)
// Stage 3 upgrades this to dynamic PMREM IBL generated from the physical Rayleigh+Mie sky.
const hemiLight = new HemisphereLight(0x9bc4ec, 0x3b4036, 0.85);
scene.add(hemiLight);

const sunLight = new DirectionalLight(0xfff2d8, 2.7);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 2;
sunLight.shadow.camera.far = 160;
const shadowBound = 32;
sunLight.shadow.camera.left = -shadowBound;
sunLight.shadow.camera.right = shadowBound;
sunLight.shadow.camera.top = shadowBound;
sunLight.shadow.camera.bottom = -shadowBound;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);
scene.add(sunLight.target);

// Core systems
const floatingOrigin = new FloatingOrigin();
const physics = new FlightPhysics();
const jet = createKestrelJet();
scene.add(jet.root);

const sky = new SkyDome();
scene.add(sky.mesh);

const world = new FlatGroundWorld();
scene.add(world.root);

const cameraRig = new CameraRig(canvas);
const hud = new FlightHUD(hudRoot);

const syncCameraButtons = (mode: CameraMode): void => {
  camButtons.forEach((b) => b.classList.toggle('active', b.dataset.camera === mode));
};

const resetScenario = (preset: ScenarioPreset): void => {
  physics.reset(preset);
  input.applyScenarioDefaults(preset);
  floatingOrigin.origin.set(0, 0, 0);
  crashBanner.classList.add('hidden');
  cameraRig.setMode(cameraRig.mode, physics.position, physics.orientation);
};

const toggleDebug = (): void => {
  const hidden = debugEl.classList.toggle('hidden');
  btnDebug.setAttribute('aria-expanded', String(!hidden));
};

const toggleHelp = (): void => {
  const hidden = controlsDrawer.classList.toggle('hidden');
  btnHelp.setAttribute('aria-expanded', String(!hidden));
};

const input = new InputController({
  onCycleCamera: () => {
    const mode = cameraRig.cycleMode(physics.position, physics.orientation);
    syncCameraButtons(mode);
  },
  onReset: () => resetScenario('runway'),
  onToggleDebug: toggleDebug,
  onToggleHelp: toggleHelp,
});

const debugPanel = new DebugPanel(debugEl, debugState, {
  onQualityChange: (q) => pipeline.applyQuality(q),
  onScenario: (sc) => resetScenario(sc),
  onExposureChange: (val) => pipeline.setExposure(val),
});

// UI wiring
camButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.camera as CameraMode;
    cameraRig.setMode(mode, physics.position, physics.orientation);
    syncCameraButtons(mode);
  });
});
btnHelp.addEventListener('click', toggleHelp);
btnDebug.addEventListener('click', toggleDebug);
btnCrashRestart.addEventListener('click', () => resetScenario('runway'));

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  pipeline.resize(window.innerWidth, window.innerHeight);
  hud.resize();
});

// Fixed 120 Hz simulation loop
let lastTimeMs = performance.now();
let accumulator = 0;
let fpsSmoothed = 60;
const aircraftLocalPos = new Vector3();

// Initial runway state
resetScenario('runway');

function animate(nowMs: number): void {
  requestAnimationFrame(animate);

  const rawDt = Math.min(0.05, Math.max(0.0001, (nowMs - lastTimeMs) / 1000));
  lastTimeMs = nowMs;

  const frameMs = rawDt * 1000;
  fpsSmoothed += (1 / rawDt - fpsSmoothed) * 0.08;

  // Poll keyboard & gamepad
  const controls = input.update(rawDt);
  gamepadStatusEl.textContent = input.gamepadName
    ? `Gamepad: ${input.gamepadName}`
    : 'Gamepad: not connected';

  // Fixed 120 Hz physics accumulator
  accumulator += rawDt;
  let subSteps = 0;
  while (accumulator >= PHYSICS_DT && subSteps < 8) {
    physics.step(PHYSICS_DT, controls, debugState);
    accumulator -= PHYSICS_DT;
    subSteps++;
  }

  // Handle crash UI
  if (physics.crashed && crashBanner.classList.contains('hidden')) {
    crashReasonEl.textContent = physics.crashReason;
    crashBanner.classList.remove('hidden');
  }

  // Floating origin recentering (zero precision jitter at huge distances)
  const shift = floatingOrigin.recenterIfNeeded(
    physics.position,
    debugState.floatingOriginEnabled,
    debugState.floatingOriginThreshold,
  );
  if (shift.shifted) {
    cameraRig.handleOriginShift(shift.delta);
  }

  // Update jet transform in local floating-origin coordinates
  floatingOrigin.worldToLocal(physics.position, aircraftLocalPos);
  jet.root.position.copy(aircraftLocalPos);
  jet.root.quaternion.copy(physics.orientation);
  jet.update(physics.telemetry, physics.simTimeS);

  // Update cameras (with quaternion slerp)
  cameraRig.update(
    rawDt,
    camera,
    aircraftLocalPos,
    physics.position,
    physics.orientation,
    physics.telemetry,
    floatingOrigin,
    debugState.features.quaternionPhysics.cameraSlerpRate,
  );

  // Keep sky dome centered on camera and update sun light
  sky.update(
    camera.position,
    debugState.sunElevationDeg,
    debugState.sunAzimuthDeg,
    physics.position.y,
  );

  const dayFactor = Math.max(0.05, Math.min(1.0, (debugState.sunElevationDeg + 5) / 24));
  sunLight.position.copy(aircraftLocalPos).addScaledVector(sky.sunDirection, 65);
  sunLight.target.position.copy(aircraftLocalPos);
  sunLight.intensity = 0.25 + dayFactor * 2.75;
  hemiLight.intensity = 0.22 + dayFactor * 0.7;

  // Update ground shader & airport group
  world.update(floatingOrigin, physics.position, sky.sunDirection, dayFactor);

  // Render HDR scene with ACES Filmic Tone Mapping
  pipeline.render();

  // Render HUD overlay & throttled debug telemetry
  hud.draw(physics.telemetry, cameraRig.mode, physics.simTimeS);
  debugPanel.updateTelemetry(
    nowMs,
    fpsSmoothed,
    frameMs,
    physics.telemetry,
    floatingOrigin.origin.x,
    floatingOrigin.origin.z,
    floatingOrigin.shiftCount,
  );
}

requestAnimationFrame(animate);
