# Kestrel VX-9

A browser-based 3D supersonic flight simulation built with **Three.js**, **TypeScript**, **Vite**, **WebGL2**, custom GLSL shaders, HDR rendering with ACES filmic tone mapping, and **120 Hz quaternion flight physics**.

**Live Demo:** https://bhavyavster-glitch.github.io/kestrel-flight/

## Current Progress: Stage 1 — Flight on Flat Ground

- **120 Hz Quaternion Flight Physics**: exponential-map integration normalized every step (zero gimbal lock), ISA atmosphere (`0–32 km`), lift/stall curve, transonic wave drag around Mach 1.04, ground effect, 3D wind/turbulence, optional FBW rate damper, and spring-damper tricycle landing gear with nose-wheel steering and brakes.
- **HDR WebGL2 Pipeline**: `HalfFloatType` render target, subtle HDR bloom, `ACESFilmicToneMapping`, logarithmic depth buffer, floating origin recentering, and **Low / Medium / High** presets.
- **Procedural Kestrel VX-9 Jet**: original fictional delta-canard fighter with animated canards, elevons, rudders, airbrake, nozzle petals, retractable gear, cockpit combiner glass, and procedural canvas PBR textures.
- **Runway 36/18 & Flat Steppe**: procedural GLSL steppe shader, `3,200 m × 60 m` runway with edge/threshold lights, control tower, hangars, and live 4-light PAPI glideslope indicator.
- **4 Slerped Cameras & Fighter HUD**: Chase (mouse-drag orbit + scroll zoom), Cockpit, Fly-by, and Tower views; SVG/Canvas HUD with tapes, heading ribbon, circular pitch ladder, Mach/G/AoA, throttle/fuel, and warnings.
- **Debug Panel (`` ` ``)**: live controls for Feature 12 (quaternion physics), exposure, sun angles, quality presets, quick scenarios, live telemetry, and roadmap cards for Features 1–11.

## Roadmap

1. **Stage 1** — Flight on flat ground *(done)*
2. **Stage 2** — Hydraulic erosion (Web Worker), geometry clipmaps, texture splatting + triplanar cliffs
3. **Stage 3** — Physical Rayleigh + Mie sky, dynamic IBL, crepuscular rays
4. **Stage 4** — Wingtip vortices, afterburner shock diamonds, Mach vapor cone & sonic boom
5. **Stage 5** — Wave function collapse towns/roads/airport + interior mapping windows
6. **Stage 6** — Day/night cycle, volumetric clouds, rain/storms, Web Audio sound, missions & polish

## Controls

| Key | Action |
| --- | --- |
| `W` / `S` or `↑` / `↓` | Pitch down / up |
| `A` / `D` or `←` / `→` | Roll left / right |
| `Q` / `E` | Yaw / nose-wheel steering |
| `Shift` / `Z` | Throttle up / down |
| `Tab` | Afterburner toggle / max MIL |
| `X` or `Space` | Airbrake (hold) |
| `G` | Landing gear toggle |
| `F` | Flaps cycle (`0 / 1 / 2`) |
| `B` | Wheel brakes toggle |
| `C` | Cycle camera (`Chase`, `Cockpit`, `Fly-by`, `Tower`) |
| `R` | Reset to Runway 36 |
| `H` | Toggle controls overlay |
| `` ` `` | Toggle Debug panel |

Standard USB/Bluetooth gamepads are supported via the Web Gamepad API.

## Local Development

```bash
npm install
npm run dev
```

Production build:

```bash
npm run build
```
