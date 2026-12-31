import type { Design } from '@packages/app-core/maps/venues';
import { tint, type Surface } from '@packages/app-core/maps/venueScene';

export function drawMaterial(c: CanvasRenderingContext2D, s: Surface, d: Design, logo?: HTMLImageElement) {
  const w = 512,
    h = 192;
  const rect = (x: number, y: number, width: number, height: number, color: string | CanvasGradient) => {
    c.fillStyle = color;
    c.fillRect(x, y, width, height);
  };
  const gradient = (...colors: string[]) => {
    const fill = c.createLinearGradient(0, 0, 0, h);
    colors.forEach((v, i) => fill.addColorStop(i / (colors.length - 1), v));
    return fill;
  };
  const power = s.lit ? d.intensity : 0;
  const accent = tint('#32232b', d.light, power),
    sun = tint('#504a45', d.style === 'Classic' ? '#ffebc5' : '#ffd699', power);
  const metal =
    d.appearance?.frame === 'black' ? '#211e27' : d.appearance?.frame === 'silver' ? '#b8b4c3' : '#d5a26c';
  const glow = (x: number, y: number, r: number, color: string) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + '00');
    rect(x - r, y - r, 2 * r, 2 * r, g);
  };
  if (s.texture === 'halo') {
    const g = gradient(d.light + '00', d.light + '38', d.light + '99', d.light + '38', d.light + '00');
    rect(0, 0, w, h, g);
    return;
  }
  if (s.texture === 'sign') {
    c.save();
    if (d.appearance?.signLit !== false) {
      c.shadowColor = accent;
      c.shadowBlur = 15;
    }
    if (logo && logo.naturalWidth) {
      const scale = Math.min(470 / logo.naturalWidth, 162 / logo.naturalHeight);
      c.drawImage(
        logo,
        (w - logo.naturalWidth * scale) / 2,
        (h - logo.naturalHeight * scale) / 2,
        logo.naturalWidth * scale,
        logo.naturalHeight * scale,
      );
    } else {
      const face =
        d.appearance?.signFont ?? (d.style === 'Luxury' || d.style === 'Classic' ? 'serif' : 'sans');
      c.font =
        face === 'serif'
          ? 'bold 138px Georgia'
          : face === 'italic'
            ? 'italic 900 138px Arial'
            : face === 'mono'
              ? 'bold 138px monospace'
              : 'bold 138px Arial';
      c.fillStyle = d.appearance?.signLit === false ? '#d9b795' : '#fff3ea';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const label = Array.from(d.sign.trim().toLocaleUpperCase('ro-RO')).join(' ');
      c.fillText(label, w / 2, h * 0.55, 405);
    }
    c.restore();
    return;
  }
  if (s.texture === 'door') {
    rect(0, 0, w, h, gradient('#0d0e16', '#241823', '#9f6b56'));
    for (const x of [0, 244, 268, 505]) rect(x, 0, 6, h, metal);
    for (const x of [224, 284]) rect(x, 75, 5, 50, '#fff4c8');
    for (const x of [16, 277]) rect(x, 6, 216, 8, '#765341');
    return;
  }
  const dark = d.style === 'Underground',
    classic = d.style === 'Classic',
    industrial = d.style === 'Industrial';
  const brick = d.material === 'brick';
  rect(0, 0, w, h, gradient(tint(s.color, '#080818', 0.47), s.color, tint(s.color, '#120919', 0.42)));
  if (brick || d.material === 'stone' || d.material === 'concrete') {
    const height = brick ? 8 : 40;
    for (let y = 0; y < h; y += height) {
      rect(0, y, w, 1, '#00000066');
      for (let x = ((y / height) % 2) * height; x < w; x += height * 2.7) rect(x, y, 1, height, '#15141c88');
    }
  } else if (d.material === 'timber' || d.material === 'metal') {
    for (let x = 0; x < w; x += 18) rect(x, 0, 2, h, '#03061266');
  }
  const n = Math.min(4, s.count),
    pitch = w / Math.max(1, n);
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * pitch,
      r = pitch * (dark ? 0.3 : d.style === 'Luxury' ? 0.48 : 0.39),
      y = classic ? 31 : dark ? 58 : 21;
    c.save();
    c.beginPath();
    c.roundRect(x - r, y, r * 2, h - y - 9, classic ? [Math.min(64, r), Math.min(64, r), 0, 0] : 0);
    c.clip();
    rect(
      x - r,
      y,
      r * 2,
      h,
      gradient(
        '#080818',
        '#1e1724',
        tint('#232129', accent, i % 2 ? 0.46 : 0.76),
        tint('#262029', sun, 0.68),
        '#191220',
      ),
    );
    if (dark) {
      rect(x - r, y, r * 2, h, gradient('#080812', '#151023', tint('#171525', accent, 0.62), '#151023'));
      for (let k = 0; k < 13; k++) rect(x - r + (2 * r * k) / 13, y, 3, h, '#101019d8');
    } else if (power > 0) {
      glow(x, y + 47, 65, sun + 'bc');
      c.fillStyle = '#ffe2ad';
      c.beginPath();
      c.ellipse(x, y + 47, 6, 4, 0, 0, 7);
      c.fill();
      rect(x, y, 1, 44, '#e2af7950');
    }
    for (let j = 0; j < 7; j++) rect(x - r + (r * j) / 3.5, 145 + ((j * 7) % 13), r * 0.27, 50, '#120f1c99');
    rect(x - r, 139, 2 * r, 1.5, '#fff4de77');
    c.beginPath();
    c.moveTo(x - r, y);
    c.lineTo(x - r * 0.5, y);
    c.lineTo(x + r, h);
    c.lineTo(x + r * 0.71, h);
    c.fillStyle = '#ffefd90b';
    c.fill();
    c.restore();
    if (classic || !dark) {
      rect(x - pitch * 0.5, y, 4, h, metal);
      rect(x - pitch * 0.5 + 4, y, 4, h, '#180f18');
    }
    if (classic) {
      c.strokeStyle = metal;
      c.lineWidth = 3;
      c.beginPath();
      c.roundRect(x - r, y, r * 2, h - y - 9, [Math.min(64, r), Math.min(64, r), 0, 0]);
      c.stroke();
      rect(x - 1, y, 2, h - y, '#281d25');
      rect(x - r, y + 54, r * 2, 3, '#211821');
    }
    if (industrial || d.appearance?.frame === 'grid') {
      for (let j = -1; j < 2; j++) rect(x + j * 35, 24, 3, h, '#241820');
      for (let j = 1; j < 5; j++) rect(x - r, 26 + 30 * j, r * 2, 3, '#201e25');
    }
  }
  let seed = 8731;
  for (let j = 0; j < 2400; j++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    rect(seed % 512, (seed >>> 16) % 192, 1, 1, '#fff1d91e');
  }
  rect(0, 0, w, 10, '#14121b');
  rect(0, 10, w, dark ? 5 : 2, dark ? accent : metal);
  if (power > 0) rect(0, h - 4, w, 4, accent);
}
