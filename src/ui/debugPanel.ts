import type { DebugState, QualityPreset } from '../config/debugState';
import type { FlightTelemetry, ScenarioPreset } from '../physics/flightPhysics';

export interface DebugPanelCallbacks {
  onQualityChange: (q: QualityPreset) => void;
  onScenario: (s: ScenarioPreset) => void;
  onExposureChange: (val: number) => void;
}

/** Syncs native range slider custom properties for WebKit filled track visualization. */
function bindRangeSync(el: HTMLInputElement): void {
  const sync = (): void => {
    el.style.setProperty('--attr-min', el.min || '0');
    el.style.setProperty('--attr-max', el.max || '100');
    el.style.setProperty('--control-value', el.value);
  };
  sync();
  el.addEventListener('input', sync);
}

/**
 * Debug Panel exposing all 12 requested technical features, quality presets,
 * scenario jump buttons, and live physics/quaternion telemetry.
 * Stage 1 active features are fully live; Stage 2–5 features are clearly badged
 * with their scheduled stage rather than fake dead toggles.
 */
export class DebugPanel {
  private readonly container: HTMLElement;
  private readonly telemetryEls: Record<string, HTMLElement> = {};
  private lastTelemetryUpdate = 0;

  constructor(
    container: HTMLElement,
    state: DebugState,
    callbacks: DebugPanelCallbacks,
  ) {
    this.container = container;
    this.build(state, callbacks);
  }

  private build(state: DebugState, cb: DebugPanelCallbacks): void {
    const html = `
      <div class="dbg-header">
        <h2>Systems &amp; 12 Features</h2>
        <span class="stage-tag live">120 Hz</span>
      </div>

      <section class="dbg-section">
        <div class="dbg-section-title"><span>Graphics Preset</span></div>
        <div class="preset-row" role="group" aria-label="Graphics quality preset">
          <button type="button" class="chip" data-q="low">Low</button>
          <button type="button" class="chip" data-q="medium">Medium</button>
          <button type="button" class="chip active" data-q="high">High</button>
        </div>
        <div class="dbg-row" style="margin-top:0.55rem">
          <label for="dbg-exposure">HDR Exposure</label>
          <input id="dbg-exposure" type="range" min="0.4" max="2.0" step="0.05" value="${state.exposure}" />
          <span class="dbg-val" id="val-exposure">${state.exposure.toFixed(2)}</span>
        </div>
        <div class="dbg-row">
          <label for="dbg-sun-el">Sun Elevation</label>
          <input id="dbg-sun-el" type="range" min="-2" max="82" step="1" value="${state.sunElevationDeg}" />
          <span class="dbg-val" id="val-sun-el">${state.sunElevationDeg}°</span>
        </div>
        <div class="dbg-row">
          <label for="dbg-sun-az">Sun Azimuth</label>
          <input id="dbg-sun-az" type="range" min="0" max="360" step="1" value="${state.sunAzimuthDeg}" />
          <span class="dbg-val" id="val-sun-az">${state.sunAzimuthDeg}°</span>
        </div>
        <div class="dbg-row">
          <label><input id="dbg-fo" type="checkbox" ${state.floatingOriginEnabled ? 'checked' : ''} /> Floating Origin</label>
          <span class="dbg-val" id="val-fo-shifts">0 shifts</span>
        </div>
      </section>

      <section class="dbg-section">
        <div class="dbg-section-title"><span>Quick Scenarios</span></div>
        <div class="scenario-row">
          <button type="button" class="chip" data-sc="runway">Runway 36</button>
          <button type="button" class="chip" data-sc="approach">Final 3 km</button>
          <button type="button" class="chip accent" data-sc="highspeed" style="grid-column:span 2">In-Air Mach 0.90 (2.2 km)</button>
        </div>
      </section>

      <section class="dbg-section">
        <div class="dbg-section-title"><span>Feature 12 · Active in Stage 1</span></div>
        <div class="feature-card active">
          <div class="feature-head">
            <span>12. Quaternion Flight Physics</span>
            <span class="stage-tag live">LIVE</span>
          </div>
          <div class="dbg-row">
            <label><input id="dbg-fbw" type="checkbox" ${state.features.quaternionPhysics.fbwAssist ? 'checked' : ''} /> FBW Rate Damper</label>
          </div>
          <div class="dbg-row">
            <label><input id="dbg-ge" type="checkbox" ${state.features.quaternionPhysics.groundEffect ? 'checked' : ''} /> Ground Effect</label>
          </div>
          <div class="dbg-row">
            <label><input id="dbg-atm" type="checkbox" ${state.features.quaternionPhysics.airDensityAltitude ? 'checked' : ''} /> ISA Air Density</label>
          </div>
          <div class="dbg-row">
            <label><input id="dbg-turb" type="checkbox" ${state.features.quaternionPhysics.turbulenceEnabled ? 'checked' : ''} /> Turbulence</label>
          </div>
          <div class="dbg-row">
            <label for="dbg-turb-amp">Gust Strength</label>
            <input id="dbg-turb-amp" type="range" min="0" max="1" step="0.05" value="${state.features.quaternionPhysics.turbulenceIntensity}" />
            <span class="dbg-val" id="val-turb-amp">${state.features.quaternionPhysics.turbulenceIntensity.toFixed(2)}</span>
          </div>
          <div class="dbg-row">
            <label for="dbg-wind">Wind Speed</label>
            <input id="dbg-wind" type="range" min="0" max="28" step="0.5" value="${state.features.quaternionPhysics.windSpeedMs}" />
            <span class="dbg-val" id="val-wind">${state.features.quaternionPhysics.windSpeedMs.toFixed(1)} m/s</span>
          </div>
          <div class="dbg-row">
            <label for="dbg-slerp">Camera Slerp</label>
            <input id="dbg-slerp" type="range" min="2" max="20" step="0.5" value="${state.features.quaternionPhysics.cameraSlerpRate}" />
            <span class="dbg-val" id="val-slerp">${state.features.quaternionPhysics.cameraSlerpRate.toFixed(1)}</span>
          </div>
        </div>
      </section>

      <section class="dbg-section">
        <div class="dbg-section-title"><span>Live Telemetry</span></div>
        <div class="telemetry-grid">
          <span>FPS / Frame</span><strong id="t-fps">--</strong>
          <span>Quat (x,y,z,w)</span><strong id="t-quat">--</strong>
          <span>|q| error</span><strong id="t-qerr">--</strong>
          <span>Air density ρ</span><strong id="t-rho">--</strong>
          <span>Sound speed a</span><strong id="t-sos">--</strong>
          <span>Lift / Drag</span><strong id="t-ld">--</strong>
          <span>Thrust</span><strong id="t-thr">--</strong>
          <span>CL / CD</span><strong id="t-clcd">--</strong>
          <span>Ground Effect</span><strong id="t-ge">--</strong>
          <span>Gear (N/L/R)</span><strong id="t-gear">--</strong>
          <span>World (X, Z)</span><strong id="t-pos">--</strong>
          <span>Origin Offset</span><strong id="t-orig">--</strong>
        </div>
      </section>

      <section class="dbg-section">
        <div class="dbg-section-title"><span>Features 1–11 · Upcoming Stages</span></div>
        ${this.renderRoadmapCard('1. Hydraulic Erosion', 'STAGE 2', 'Droplet sim in Web Worker → flow, sediment & wear maps')}
        ${this.renderRoadmapCard('2. Geometry Clipmaps', 'STAGE 2', 'Nested camera-centered grids with smooth morphing')}
        ${this.renderRoadmapCard('3. Texture Splatting', 'STAGE 2', 'Slope/height/erosion blending + triplanar cliff mapping')}
        ${this.renderRoadmapCard('4. Rayleigh + Mie Sky', 'STAGE 3', 'Physical scattering, blue mountains, altitude sky darkening')}
        ${this.renderRoadmapCard('5. Image-Based Lighting', 'STAGE 3', 'Dynamic PMREM reflections updated with time of day')}
        ${this.renderRoadmapCard('6. Crepuscular Rays', 'STAGE 3', 'Radial light shafts when low sun is occluded')}
        ${this.renderRoadmapCard('7. Wingtip Vortices', 'STAGE 4', 'Lift/G/humidity-driven trails drifting with wind')}
        ${this.renderRoadmapCard('8. Shock Diamonds', 'STAGE 4', 'Afterburner-only Mach diamonds scaled by air pressure')}
        ${this.renderRoadmapCard('9. Vapor Cone & Boom', 'STAGE 4', 'Mach 0.92–1.05 condensation cone + external sonic boom')}
        ${this.renderRoadmapCard('10. Wave Function Collapse', 'STAGE 5', 'Seeded towns, roads & airport layout with flat runway')}
        ${this.renderRoadmapCard('11. Interior Mapping', 'STAGE 5', 'Parallax 3D lit rooms behind building windows')}
      </section>
    `;

    this.container.innerHTML = html;

    // Cache telemetry fields
    for (const id of [
      't-fps', 't-quat', 't-qerr', 't-rho', 't-sos', 't-ld',
      't-thr', 't-clcd', 't-ge', 't-gear', 't-pos', 't-orig', 'val-fo-shifts',
    ]) {
      const el = this.container.querySelector<HTMLElement>(`#${id}`);
      if (el) this.telemetryEls[id] = el;
    }

    // Bind quality buttons
    const qBtns = this.container.querySelectorAll<HTMLButtonElement>('[data-q]');
    qBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.q as QualityPreset;
        state.quality = q;
        qBtns.forEach((b) => b.classList.toggle('active', b === btn));
        cb.onQualityChange(q);
      });
    });

    // Bind scenario buttons
    this.container.querySelectorAll<HTMLButtonElement>('[data-sc]').forEach((btn) => {
      btn.addEventListener('click', () => cb.onScenario(btn.dataset.sc as ScenarioPreset));
    });

    // Helper for sliders
    const bindRange = (id: string, valId: string, fmt: (n: number) => string, apply: (n: number) => void): void => {
      const el = this.container.querySelector<HTMLInputElement>(`#${id}`)!;
      const lbl = this.container.querySelector<HTMLElement>(`#${valId}`)!;
      bindRangeSync(el);
      el.addEventListener('input', () => {
        const v = Number(el.value);
        lbl.textContent = fmt(v);
        apply(v);
      });
    };

    bindRange('dbg-exposure', 'val-exposure', (v) => v.toFixed(2), (v) => {
      state.exposure = v;
      cb.onExposureChange(v);
    });
    bindRange('dbg-sun-el', 'val-sun-el', (v) => `${v}°`, (v) => { state.sunElevationDeg = v; });
    bindRange('dbg-sun-az', 'val-sun-az', (v) => `${v}°`, (v) => { state.sunAzimuthDeg = v; });
    bindRange('dbg-turb-amp', 'val-turb-amp', (v) => v.toFixed(2), (v) => {
      state.features.quaternionPhysics.turbulenceIntensity = v;
    });
    bindRange('dbg-wind', 'val-wind', (v) => `${v.toFixed(1)} m/s`, (v) => {
      state.features.quaternionPhysics.windSpeedMs = v;
    });
    bindRange('dbg-slerp', 'val-slerp', (v) => v.toFixed(1), (v) => {
      state.features.quaternionPhysics.cameraSlerpRate = v;
    });

    // Checkboxes
    const bindCheck = (id: string, apply: (checked: boolean) => void): void => {
      const el = this.container.querySelector<HTMLInputElement>(`#${id}`)!;
      el.addEventListener('change', () => apply(el.checked));
    };

    bindCheck('dbg-fo', (c) => { state.floatingOriginEnabled = c; });
    bindCheck('dbg-fbw', (c) => { state.features.quaternionPhysics.fbwAssist = c; });
    bindCheck('dbg-ge', (c) => { state.features.quaternionPhysics.groundEffect = c; });
    bindCheck('dbg-atm', (c) => { state.features.quaternionPhysics.airDensityAltitude = c; });
    bindCheck('dbg-turb', (c) => { state.features.quaternionPhysics.turbulenceEnabled = c; });
  }

  private renderRoadmapCard(title: string, stage: string, note: string): string {
    return `
      <div class="feature-card">
        <div class="feature-head">
          <span>${title}</span>
          <span class="stage-tag">${stage}</span>
        </div>
        <p class="feature-note">${note}</p>
      </div>
    `;
  }

  public updateTelemetry(
    nowMs: number,
    fps: number,
    frameMs: number,
    t: FlightTelemetry,
    originX: number,
    originZ: number,
    shifts: number,
  ): void {
    if (this.container.classList.contains('hidden')) return;
    if (nowMs - this.lastTelemetryUpdate < 110) return;
    this.lastTelemetryUpdate = nowMs;

    this.telemetryEls['t-fps'].textContent = `${Math.round(fps)} / ${frameMs.toFixed(1)} ms`;
    this.telemetryEls['t-quat'].textContent = `${t.quatX.toFixed(2)}, ${t.quatY.toFixed(2)}, ${t.quatZ.toFixed(2)}, ${t.quatW.toFixed(2)}`;
    this.telemetryEls['t-qerr'].textContent = t.quatNormErr.toExponential(1);
    this.telemetryEls['t-rho'].textContent = `${t.atmosphere.densityKgM3.toFixed(3)} kg/m³`;
    this.telemetryEls['t-sos'].textContent = `${t.atmosphere.speedOfSoundMs.toFixed(1)} m/s`;
    this.telemetryEls['t-ld'].textContent = `${(t.liftN / 1000).toFixed(0)} / ${(t.dragN / 1000).toFixed(0)} kN`;
    this.telemetryEls['t-thr'].textContent = `${(t.thrustN / 1000).toFixed(0)} kN`;
    this.telemetryEls['t-clcd'].textContent = `${t.cl.toFixed(2)} / ${t.cd.toFixed(3)}`;
    this.telemetryEls['t-ge'].textContent = `${Math.round(t.groundEffectFactor * 100)}%`;
    this.telemetryEls['t-gear'].textContent = t.gear.map((g) => Math.round(g.compression * 100)).join('/') + '%';
    this.telemetryEls['t-pos'].textContent = `${Math.round(t.posX)}, ${Math.round(t.posZ)} m`;
    this.telemetryEls['t-orig'].textContent = `${Math.round(originX)}, ${Math.round(originZ)} m`;
    this.telemetryEls['val-fo-shifts'].textContent = `${shifts} shifts`;
  }
}
