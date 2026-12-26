import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

export interface AirframeTextureSet {
  albedo: CanvasTexture;
  roughness: CanvasTexture;
  bump: CanvasTexture;
}

/**
 * Generates procedural PBR airframe textures with panel lines, fastener rivets,
 * subtle weathered tonal variation, and tactical markings (no real brands).
 */
export function createAirframeTextures(): AirframeTextureSet {
  const size = 1024;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Base tactical low-visibility slate-grey coating
  aCtx.fillStyle = '#aeb6bf';
  aCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#767676'; // ~0.46 roughness base
  rCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Subtle composite panel tonal variation
  const cols = 8;
  const rows = 8;
  const pw = size / cols;
  const ph = size / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const frac = hash - Math.floor(hash);
      const tone = Math.round(166 + (frac - 0.5) * 18);
      aCtx.fillStyle = `rgb(${tone}, ${tone + 6}, ${tone + 13})`;
      aCtx.fillRect(x * pw, y * ph, pw, ph);

      const rTone = Math.round(110 + (frac - 0.5) * 34);
      rCtx.fillStyle = `rgb(${rTone}, ${rTone}, ${rTone})`;
      rCtx.fillRect(x * pw, y * ph, pw, ph);
    }
  }

  // Subtle airframe grime / streaks
  for (let i = 0; i < 160; i++) {
    const hash = Math.sin(i * 45.123) * 12345.67;
    const fx = hash - Math.floor(hash);
    const fy = Math.abs(Math.cos(i * 19.87));
    aCtx.fillStyle = `rgba(60, 68, 78, ${0.03 + (i % 4) * 0.01})`;
    aCtx.fillRect(fx * size, fy * size, 3 + (i % 5) * 2, 28 + (i % 7) * 10);
  }

  // Crisp recessed panel seams
  aCtx.strokeStyle = 'rgba(42, 48, 56, 0.55)';
  aCtx.lineWidth = 2;
  rCtx.strokeStyle = 'rgb(165, 165, 165)';
  rCtx.lineWidth = 2.5;
  bCtx.strokeStyle = 'rgb(42, 42, 42)';
  bCtx.lineWidth = 3;

  for (let i = 0; i <= cols; i++) {
    const x = i * pw;
    aCtx.beginPath();
    aCtx.moveTo(x, 0);
    aCtx.lineTo(x, size);
    aCtx.stroke();

    rCtx.beginPath();
    rCtx.moveTo(x, 0);
    rCtx.lineTo(x, size);
    rCtx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(x, 0);
    bCtx.lineTo(x, size);
    bCtx.stroke();
  }
  for (let j = 0; j <= rows; j++) {
    const y = j * ph;
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(size, y);
    aCtx.stroke();

    rCtx.beginPath();
    rCtx.moveTo(0, y);
    rCtx.lineTo(size, y);
    rCtx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(0, y);
    bCtx.lineTo(size, y);
    bCtx.stroke();
  }

  // Fastener rivets along seams
  aCtx.fillStyle = 'rgba(55, 62, 70, 0.45)';
  bCtx.fillStyle = 'rgb(58, 58, 58)';
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      for (let k = 12; k < pw; k += 18) {
        aCtx.fillRect(x * pw + k, y * ph + 6, 2.2, 2.2);
        bCtx.fillRect(x * pw + k, y * ph + 6, 2.2, 2.2);
      }
      for (let k = 12; k < ph; k += 18) {
        aCtx.fillRect(x * pw + 6, y * ph + k, 2.2, 2.2);
        bCtx.fillRect(x * pw + 6, y * ph + k, 2.2, 2.2);
      }
    }
  }

  // Low-vis geometric wing stencil accents
  aCtx.strokeStyle = 'rgba(230, 120, 42, 0.55)';
  aCtx.lineWidth = 4;
  aCtx.strokeRect(pw * 1 + 16, ph * 2 + 16, pw - 32, ph * 0.45);

  const configure = (canvas: HTMLCanvasElement, isColor: boolean): CanvasTexture => {
    const tex = new CanvasTexture(canvas);
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.repeat.set(1.5, 1.5);
    tex.anisotropy = 8;
    if (isColor) tex.colorSpace = SRGBColorSpace;
    return tex;
  };

  return {
    albedo: configure(albedoCanvas, true),
    roughness: configure(roughCanvas, false),
    bump: configure(bumpCanvas, false),
  };
}

/**
 * Generates crisp tail emblem decal texture ("VX-9" Kestrel crest).
 */
export function createTailDecalTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, 512, 512);

  // Dark stealth accent band
  ctx.fillStyle = '#252c35';
  ctx.fillRect(0, 32, 512, 62);

  // High-vis amber squadron stripe
  ctx.fillStyle = '#e87a24';
  ctx.fillRect(0, 94, 512, 22);

  // Stylized fictional chevron emblem
  ctx.fillStyle = '#d9dfe6';
  ctx.beginPath();
  ctx.moveTo(256, 155);
  ctx.lineTo(355, 255);
  ctx.lineTo(310, 255);
  ctx.lineTo(256, 200);
  ctx.lineTo(202, 255);
  ctx.lineTo(157, 255);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#e87a24';
  ctx.beginPath();
  ctx.moveTo(256, 210);
  ctx.lineTo(318, 272);
  ctx.lineTo(286, 272);
  ctx.lineTo(256, 240);
  ctx.lineTo(226, 272);
  ctx.lineTo(194, 272);
  ctx.closePath();
  ctx.fill();

  // Registration text
  ctx.fillStyle = '#edf1f5';
  ctx.font = '700 84px "Space Grotesk", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('VX-9', 256, 390);

  ctx.fillStyle = 'rgba(232, 122, 36, 0.9)';
  ctx.font = '600 28px "IBM Plex Mono", monospace';
  ctx.fillText('KESTREL · 009', 256, 434);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
