import type { CameraMode } from '../config/debugState';
import type { FlightTelemetry } from '../physics/flightPhysics';

/**
 * Vector Canvas fighter-jet HUD overlay.
 * Renders crisp 60 fps flight symbology:
 *  - Airspeed tape (knots) + Mach + Groundspeed
 *  - Altitude tape (metres MSL) + AGL
 *  - Heading ribbon + magnetic bearing bug
 *  - Pitch ladder + artificial horizon + flight path vector (velocity marker)
 *  - G-load, AoA, throttle/afterburner bar, fuel bar, gear/flaps/brake annunciators
 *  - Master warnings: STALL, OVERSPEED, PULL UP, LOW FUEL
 */
export class FlightHUD {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private width = 1280;
  private height = 720;
  private dpr = 1;

  constructor(container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'hud-svg';
    this.canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.resize();
  }

  public resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }

  public draw(t: FlightTelemetry, cameraMode: CameraMode, timeS: number): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // Subtle uncluttered peripheral readout in flyby/tower cameras
    const isPrimary = cameraMode === 'chase' || cameraMode === 'cockpit';
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;

    const hudColor = t.stalling ? '#ffaa33' : '#42f59b';
    const dimColor = 'rgba(66, 245, 155, 0.42)';

    ctx.strokeStyle = hudColor;
    ctx.fillStyle = hudColor;
    ctx.lineWidth = 1.6;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
    ctx.shadowBlur = 5;

    if (isPrimary) {
      // 1. Pitch Ladder & Horizon Line (centered around reticle)
      this.drawPitchLadder(ctx, cx, cy, t, cameraMode === 'cockpit' ? 1.15 : 0.85, hudColor);

      // 2. Boresight waterline reticle
      ctx.strokeStyle = hudColor;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx - 26, cy);
      ctx.lineTo(cx - 10, cy);
      ctx.lineTo(cx - 5, cy + 7);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + 5, cy + 7);
      ctx.lineTo(cx + 10, cy);
      ctx.lineTo(cx + 26, cy);
      ctx.stroke();

      // 3. Flight path vector (simplified velocity vector relative to nose)
      if (t.tasMs > 18) {
        const fpvX = cx + Math.max(-140, Math.min(140, -t.sideslipDeg * 8));
        const fpvY = cy + Math.max(-140, Math.min(140, t.aoaDeg * 6.5));
        ctx.beginPath();
        ctx.arc(fpvX, fpvY, 7, 0, Math.PI * 2);
        ctx.moveTo(fpvX - 16, fpvY);
        ctx.lineTo(fpvX - 7, fpvY);
        ctx.moveTo(fpvX + 7, fpvY);
        ctx.lineTo(fpvX + 16, fpvY);
        ctx.moveTo(fpvX, fpvY - 7);
        ctx.lineTo(fpvX, fpvY - 13);
        ctx.stroke();
      }
    }

    // 4. Heading compass tape (top center)
    const hdgY = 76;
    const hdgHalfW = Math.min(200, this.width * 0.2);
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - hdgHalfW, hdgY - 22, hdgHalfW * 2, 34);
    ctx.clip();

    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pxPerDeg = 4.2;
    const baseHdg = Math.floor(t.headingDeg / 5) * 5;
    for (let d = baseHdg - 45; d <= baseHdg + 45; d += 5) {
      let diff = d - t.headingDeg;
      while (diff > 180) diff -= 360;
      while (diff < -180) diff += 360;
      const x = cx + diff * pxPerDeg;
      const major = ((d % 10) + 10) % 10 === 0;
      ctx.strokeStyle = major ? hudColor : dimColor;
      ctx.beginPath();
      ctx.moveTo(x, hdgY + (major ? 2 : 6));
      ctx.lineTo(x, hdgY + 11);
      ctx.stroke();
      if (major) {
        const norm = ((d % 360) + 360) % 360;
        const lbl =
          norm === 0 ? 'N' : norm === 90 ? 'E' : norm === 180 ? 'S' : norm === 270 ? 'W' : String(norm / 10).padStart(2, '0');
        ctx.fillText(lbl, x, hdgY - 7);
      }
    }
    ctx.restore();

    // Heading readout box
    ctx.fillStyle = 'rgba(8, 16, 22, 0.78)';
    ctx.fillRect(cx - 28, hdgY + 13, 56, 20);
    ctx.strokeStyle = hudColor;
    ctx.strokeRect(cx - 28, hdgY + 13, 56, 20);
    ctx.fillStyle = hudColor;
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(t.headingDeg)).padStart(3, '0'), cx, hdgY + 23);

    // 5. Left Airspeed Tape (knots IAS)
    const speedKt = t.iasMs * 1.94384;
    const tapeOffset = Math.min(270, this.width * 0.28);
    this.drawVerticalTape(ctx, cx - tapeOffset, cy, speedKt, 20, 1.35, 'left', 'SPD KT', hudColor);

    // 6. Right Altitude Tape (metres MSL)
    this.drawVerticalTape(ctx, cx + tapeOffset, cy, t.altitudeM, 100, 0.28, 'right', 'ALT M', hudColor);

    // 7. Key numeric blocks flanking bottom tapes (subtle dark backing for daylight legibility)
    const displayAoa = t.tasMs < 8 ? 0 : t.aoaDeg;
    const leftX = cx - tapeOffset - 68;
    const botY = cy + 122;
    ctx.fillStyle = 'rgba(8, 14, 20, 0.52)';
    ctx.fillRect(leftX - 8, botY - 12, 96, 74);

    ctx.textAlign = 'left';
    ctx.fillStyle = hudColor;
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.fillText(`M ${t.mach.toFixed(2)}`, leftX, botY);
    ctx.fillText(`G ${t.gLoad >= 0 ? ' ' : ''}${t.gLoad.toFixed(1)}`, leftX, botY + 18);
    ctx.fillText(`α ${displayAoa.toFixed(1)}°`, leftX, botY + 36);
    ctx.fillStyle = 'rgba(233, 241, 245, 0.88)';
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillText(`TAS ${Math.round(t.tasMs * 1.94384)} KT`, leftX, botY + 54);

    const rightX = cx + tapeOffset + 68;
    ctx.fillStyle = 'rgba(8, 14, 20, 0.52)';
    ctx.fillRect(rightX - 96, botY - 12, 104, 58);

    ctx.textAlign = 'right';
    ctx.fillStyle = hudColor;
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.fillText(`AGL ${Math.round(t.aglM)}m`, rightX, botY);
    ctx.fillText(`VS ${t.verticalSpeedMs >= 0 ? '+' : ''}${t.verticalSpeedMs.toFixed(1)}`, rightX, botY + 18);
    ctx.fillText(`FUEL ${Math.round(t.fuelKg)} kg`, rightX, botY + 36);

    // 8. Bottom status strip (Throttle / AB, Fuel bar, Gear, Flaps, Brakes)
    const barY = this.height - 40;
    const thrW = 148;
    const thrX = cx - thrW - 22;

    ctx.fillStyle = 'rgba(8, 14, 20, 0.58)';
    ctx.fillRect(thrX - 10, barY - 22, thrW * 2 + 64, 54);

    ctx.fillStyle = 'rgba(8, 16, 22, 0.72)';
    ctx.fillRect(thrX, barY, thrW, 10);
    const thrFillColor = t.afterburner > 0.04 ? '#ff8e33' : hudColor;
    ctx.fillStyle = thrFillColor;
    ctx.fillRect(thrX, barY, thrW * t.throttle, 10);
    ctx.strokeStyle = 'rgba(233, 241, 245, 0.36)';
    ctx.strokeRect(thrX, barY, thrW, 10);
    // MIL detent tick (78%)
    ctx.beginPath();
    ctx.moveTo(thrX + thrW * 0.78, barY - 3);
    ctx.lineTo(thrX + thrW * 0.78, barY + 13);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = thrFillColor;
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    const thrLabel = t.afterburner > 0.04 ? `AB ${Math.round(t.throttle * 100)}%` : `THR ${Math.round(t.throttle * 100)}%`;
    ctx.fillText(thrLabel, thrX, barY - 9);

    // Fuel bar
    const fuelX = cx + 22;
    ctx.fillStyle = 'rgba(8, 16, 22, 0.72)';
    ctx.fillRect(fuelX, barY, thrW, 10);
    ctx.fillStyle = t.lowFuelWarning ? '#ff4747' : '#58b8ff';
    ctx.fillRect(fuelX, barY, thrW * t.fuelRatio, 10);
    ctx.strokeStyle = 'rgba(233, 241, 245, 0.36)';
    ctx.strokeRect(fuelX, barY, thrW, 10);
    ctx.fillStyle = t.lowFuelWarning ? '#ff4747' : '#8ed0ff';
    ctx.fillText(`FUEL ${Math.round(t.fuelRatio * 100)}%`, fuelX, barY - 9);

    // Compact config badges below center
    const badges: Array<{ label: string; color: string }> = [
      {
        label: t.gearPosition > 0.9 ? 'GEAR DN' : t.gearPosition < 0.1 ? 'GEAR UP' : 'GEAR TRN',
        color: t.gearPosition > 0.9 ? hudColor : t.gearPosition < 0.1 ? 'rgba(233,241,245,0.62)' : '#ffaa33',
      },
      {
        label: `FLAP ${Math.round(t.flapsPosition * 2)}`,
        color: t.flapsPosition > 0.1 ? '#58b8ff' : 'rgba(233,241,245,0.62)',
      },
      {
        label: 'SPDBRK',
        color: t.airbrakePosition > 0.15 ? '#ffaa33' : 'rgba(233,241,245,0.42)',
      },
    ];
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < badges.length; i++) {
      const bx = cx + (i - 1) * 74;
      ctx.fillStyle = badges[i].color;
      ctx.fillText(badges[i].label, bx, barY + 23);
    }

    // 9. Flashing critical warnings
    const blink = Math.floor(timeS * 4) % 2 === 0;
    const warnings: string[] = [];
    if (t.stalling) warnings.push('STALL');
    if (t.pullUpWarning) warnings.push('PULL UP');
    if (t.overspeed) warnings.push('OVERSPEED');
    if (t.lowFuelWarning) warnings.push('LOW FUEL');
    if (t.mach >= 0.98 && t.mach <= 1.04) warnings.push('MACH 1.0');

    if (warnings.length > 0 && (blink || warnings[0] === 'MACH 1.0')) {
      ctx.font = '700 18px "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = warnings[0] === 'MACH 1.0' ? '#58d5ff' : '#ff4747';
      ctx.fillText(warnings.join('  ·  '), cx, cy - 115);
    }
  }

  private drawPitchLadder(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    t: FlightTelemetry,
    scale: number,
    color: string,
  ): void {
    const pxPerDeg = 5.4 * scale;
    const clipR = Math.min(182, this.height * 0.27);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, clipR, 0, Math.PI * 2);
    ctx.clip();

    ctx.translate(cx, cy);
    ctx.rotate((-t.rollDeg * Math.PI) / 180);

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.font = '500 10px "IBM Plex Mono", monospace';

    for (let deg = -90; deg <= 90; deg += 10) {
      const y = (t.pitchDeg - deg) * pxPerDeg;
      if (Math.abs(y) > clipR + 40) continue;

      if (deg === 0) {
        // Extended horizon bar
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-145, y);
        ctx.lineTo(-42, y);
        ctx.moveTo(42, y);
        ctx.lineTo(145, y);
        ctx.stroke();
      } else {
        const w = 54;
        const tick = deg > 0 ? 7 : -7;
        ctx.lineWidth = 1.25;
        ctx.setLineDash(deg < 0 ? [5, 4] : []);
        ctx.beginPath();
        ctx.moveTo(-w - 28, y);
        ctx.lineTo(-28, y);
        ctx.lineTo(-28, y + tick);
        ctx.moveTo(w + 28, y);
        ctx.lineTo(28, y);
        ctx.lineTo(28, y + tick);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.textAlign = 'right';
        ctx.fillText(String(deg), -w - 34, y + 3);
        ctx.textAlign = 'left';
        ctx.fillText(String(deg), w + 34, y + 3);
      }
    }

    ctx.restore();
  }

  private drawVerticalTape(
    ctx: CanvasRenderingContext2D,
    x: number,
    cy: number,
    value: number,
    step: number,
    pxPerUnit: number,
    side: 'left' | 'right',
    title: string,
    color: string,
  ): void {
    const halfH = 102;
    const dir = side === 'left' ? -1 : 1;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x - 66, cy - halfH, 132, halfH * 2);
    ctx.clip();

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = side === 'left' ? 'right' : 'left';

    const start = Math.floor((value - halfH / pxPerUnit) / step) * step;
    const end = value + halfH / pxPerUnit;
    for (let v = start; v <= end; v += step) {
      if (v < 0 && side === 'left') continue;
      const y = cy - (v - value) * pxPerUnit;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dir * 10, y);
      ctx.stroke();
      ctx.fillText(String(Math.round(v)), x + dir * 15, y);
    }
    ctx.restore();

    // Tape title & readout box
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.textAlign = side === 'left' ? 'right' : 'left';
    ctx.fillStyle = 'rgba(233, 241, 245, 0.72)';
    ctx.fillText(title, x + dir * 8, cy - halfH - 12);

    const boxW = 60;
    const boxX = side === 'left' ? x - boxW - 2 : x + 2;
    ctx.fillStyle = 'rgba(8, 16, 22, 0.7)';
    ctx.fillRect(boxX, cy - 12, boxW, 24);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(boxX, cy - 12, boxW, 24);

    ctx.fillStyle = color;
    ctx.font = '600 13px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(value)), boxX + boxW * 0.5, cy);
  }
}
