// Tone map (03-design.md 3.3): terrain and buildings painted once per land with Canvas 2D.
// R = tone 0..1, G = hatch direction (0..3) * 80. Converted to RG8 for the GPU.
import type { MapData, Site, Slot } from './mapgen';
import { WW, WH, riverY } from './mapgen';

type Ctx = CanvasRenderingContext2D;
const C = (t: number, d: number): string => `rgb(${Math.round(Math.min(0.85, t) * 255)},${d * 80},0)`;
const EDGE = (d = 0): string => `rgb(255,${d * 80},0)`;

export function paintTerrain(g: Ctx, m: MapData): void {
  const rnd = m.rnd;
  const key = m.land.key;
  g.fillStyle = C(0.07, 0);
  g.fillRect(0, 0, WW, WH);
  // hills / dunes / contours
  if (key === 'dunes') {
    for (let y = 0; y < WH; y += 26) {
      g.strokeStyle = C(0.3 + 0.2 * Math.sin(y / 70), 1);
      g.lineWidth = 9;
      g.beginPath();
      for (let x = 0; x <= WW; x += 20) { const yy = y + Math.sin(x / 90 + y) * 10; if (x) g.lineTo(x, yy); else g.moveTo(x, yy); }
      g.stroke();
    }
    for (let i = 0; i < 9; i++) { // oases
      const x = 200 + rnd() * 1600;
      const y = 150 + rnd() * 1000;
      g.fillStyle = C(0.36, 0); g.beginPath(); g.ellipse(x, y, 22, 14, 0, 0, 7); g.fill();
      g.strokeStyle = EDGE(); g.lineWidth = 1.5; g.stroke();
    }
  } else if (key === 'highlands') {
    for (let i = 0; i < 26; i++) {
      const x = rnd() * WW;
      const y = rnd() * WH;
      const r = 60 + rnd() * 160;
      for (let k = 0; k < 6; k++) {
        g.strokeStyle = C(0.75, 0); g.lineWidth = 1.2;
        g.beginPath(); g.ellipse(x, y, r * (1 - k * 0.15), r * 0.65 * (1 - k * 0.15), rnd() * 0.3, 0, 7); g.stroke();
      }
      g.fillStyle = C(0.18, 2); g.beginPath(); g.ellipse(x, y, r * 0.2, r * 0.13, 0, 0, 7); g.fill();
    }
  } else {
    for (let i = 0; i < 46; i++) {
      const x = rnd() * WW;
      const y = rnd() * WH;
      const r = 40 + rnd() * 130;
      if (m.river && Math.abs(y - riverY(m.river, x)) < r * 0.6) continue;
      for (let k = 0; k < 7; k++) {
        g.fillStyle = C(0.14 + k * 0.06, 1);
        g.beginPath(); g.ellipse(x + k * 4, y + k * 3, r * (1 - k * 0.13), r * 0.6 * (1 - k * 0.13), 0, 0, 7); g.fill();
      }
    }
  }
  // sea
  paintSea(g, m);
  // forests
  if (key !== 'dunes') {
    for (let i = 0; i < 900; i++) {
      const x = rnd() * WW;
      const y = rnd() * WH;
      if (m.sea(x, y)) continue;
      if (m.river && Math.abs(y - riverY(m.river, x)) < 30) continue;
      const near = m.regions.some((r) => Math.hypot(x - r.c[0], y - r.c[1]) < r.s * 1.2 + 20);
      if (near && rnd() < 0.8) continue;
      g.fillStyle = C(0.62, 2); g.beginPath(); g.arc(x, y, 3 + rnd() * 4, 0, 7); g.fill();
      g.strokeStyle = EDGE(2); g.lineWidth = 1; g.stroke();
    }
  }
  // fields
  for (const ri of [2, 3, 4]) {
    const R = m.regions[ri];
    for (let i = 0; i < 14; i++) {
      const x = R.c[0] + (rnd() - 0.5) * R.s * 2.6;
      const y = R.c[1] + (rnd() - 0.5) * R.s * 1.6;
      if (m.sea(x, y)) continue;
      g.save(); g.translate(x, y); g.rotate((rnd() - 0.5) * 0.6);
      g.fillStyle = C(0.22 + rnd() * 0.2, rnd() < 0.5 ? 3 : 0); g.fillRect(-18, -12, 36, 24);
      g.strokeStyle = C(0.7, 0); g.lineWidth = 1; g.strokeRect(-18, -12, 36, 24); g.restore();
    }
  }
  // river
  if (m.river) {
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = EDGE(); g.lineWidth = 18; g.beginPath();
    m.river.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke();
    g.strokeStyle = C(0.36, 0); g.lineWidth = 15; g.stroke();
  }
  // roads
  g.strokeStyle = C(0.85, 0); g.lineWidth = 1.6; g.setLineDash([6, 3]);
  for (let i = 1; i < m.regions.length; i++) {
    const a = m.regions[i - 1].c;
    const b = m.regions[i].c;
    if (key === 'isles' && [3, 5, 7].includes(i)) continue;
    g.beginPath(); g.moveTo(a[0], a[1]); g.quadraticCurveTo((a[0] + b[0]) / 2 + 30, (a[1] + b[1]) / 2 - 40, b[0], b[1]); g.stroke();
  }
  g.setLineDash([]);
  // railway
  g.strokeStyle = EDGE(); g.lineWidth = 2; g.beginPath(); g.moveTo(850, 240);
  for (let i = 0; i <= 6; i++) g.lineTo(900 + i * 120, 230 + Math.sin(i) * 40);
  g.stroke();
  for (let i = 0; i < 70; i++) {
    const x = 860 + i * 12;
    const y = 230 + Math.sin((x - 900) / 120) * 40;
    g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x, y + 4); g.stroke();
  }
  // passes (highlands): a narrow notch drawn as two short heavy strokes
  if (m.land.mech.passes) {
    for (const j of m.land.mech.passes) {
      const a = m.regions[j - 1].c;
      const b = m.regions[j].c;
      const x = (a[0] + b[0]) / 2;
      const y = (a[1] + b[1]) / 2;
      g.fillStyle = C(0.8, 3);
      g.beginPath(); g.moveTo(x - 30, y - 22); g.lineTo(x - 6, y); g.lineTo(x - 30, y + 22); g.fill();
      g.beginPath(); g.moveTo(x + 30, y - 22); g.lineTo(x + 6, y); g.lineTo(x + 30, y + 22); g.fill();
    }
  }
  // lighthouse (coast) next to the hut
  if (key === 'coast') {
    const [x, y] = [m.regions[0].c[0] - 40, m.regions[0].c[1] - 30];
    g.fillStyle = EDGE(); g.fillRect(x - 2, y - 14, 4, 14); g.beginPath(); g.moveTo(x - 4, y - 14); g.lineTo(x, y - 19); g.lineTo(x + 4, y - 14); g.fill();
  }
  for (const s of m.sites) drawSite(g, m, s);
}

function paintSea(g: Ctx, m: MapData): void {
  const key = m.land.key;
  if (key === 'isles') {
    // sea everywhere, islands cut out
    g.fillStyle = C(0.33, 0);
    g.fillRect(0, 0, WW, WH);
    for (const I of m.islands) {
      g.save(); g.translate(I.c[0], I.c[1]); g.rotate(I.rot);
      g.beginPath();
      for (let a = 0; a <= 64; a++) {
        const ang = (a / 64) * Math.PI * 2;
        const wob = 1 + 0.08 * Math.sin(ang * 5 + I.c[0]);
        const x = Math.cos(ang) * I.rx * wob;
        const y = Math.sin(ang) * I.ry * wob;
        if (a) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.fillStyle = C(0.09, 0); g.fill();
      g.strokeStyle = EDGE(); g.lineWidth = 2; g.stroke();
      g.restore();
    }
    return;
  }
  const img = g.getImageData(0, 0, WW, WH);
  const d = img.data;
  for (let y = 0; y < WH; y += 1) {
    for (let x = 0; x < WW; x += 1) {
      if (m.sea(x, y)) { const o = (y * WW + x) * 4; d[o] = Math.round(0.33 * 255); d[o + 1] = 0; }
    }
  }
  g.putImageData(img, 0, 0);
  // coast line
  g.fillStyle = EDGE();
  for (let y = 0; y < WH; y += 1) {
    for (let x = 1; x < WW; x += 1) {
      if (m.sea(x, y) !== m.sea(x - 1, y)) g.fillRect(x - 1, y, 2, 1);
    }
  }
  for (let x = 0; x < WW; x += 1) {
    for (let y = 1; y < WH; y += 1) {
      if (m.sea(x, y) !== m.sea(x, y - 1)) g.fillRect(x, y - 1, 1, 2);
    }
  }
}

export function drawSite(g: Ctx, m: MapData, c: Site): void {
  const k = c.k;
  g.lineWidth = 1;
  const box = (x: number, y: number, w: number, h: number, t: number): void => {
    g.fillStyle = C(t, 3); g.fillRect(x - w / 2, y - h / 2, w, h);
    g.strokeStyle = EDGE(); g.strokeRect(x - w / 2 + 0.5, y - h / 2 + 0.5, w - 1, h - 1);
  };
  const rnd = m.rnd;
  if (k === 0) {
    if (c.idx === 0) {
      box(c.x, c.y, 10, 8, 0.5);
      g.fillStyle = EDGE(); g.beginPath(); g.moveTo(c.x - 7, c.y - 4); g.lineTo(c.x, c.y - 10); g.lineTo(c.x + 7, c.y - 4); g.fill();
    }
    return;
  }
  if (k === 1) { box(c.x, c.y, 7, 5, 0.45); g.fillStyle = EDGE(); g.beginPath(); g.moveTo(c.x - 5, c.y - 2); g.lineTo(c.x, c.y - 6); g.lineTo(c.x + 5, c.y - 2); g.fill(); return; }
  if (k === 2) { box(c.x, c.y, 10, 7, 0.4); box(c.x + 9, c.y + 2, 6, 5, 0.6); return; }
  if (k === 3) {
    for (let i = 0; i < 9; i++) box(c.x + ((i % 3) - 1) * 10, c.y + (Math.floor(i / 3) - 1) * 8, 7, 5, 0.45);
    box(c.x, c.y - 14, 4, 12, 0.8);
    g.fillStyle = EDGE(); g.beginPath(); g.moveTo(c.x - 3, c.y - 20); g.lineTo(c.x, c.y - 27); g.lineTo(c.x + 3, c.y - 20); g.fill();
    return;
  }
  if (k === 4) {
    box(c.x, c.y, 30, 14, 0.55);
    g.fillStyle = EDGE();
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(c.x - 15 + i * 7.5, c.y - 7); g.lineTo(c.x - 15 + i * 7.5, c.y - 13); g.lineTo(c.x - 7.5 + i * 7.5, c.y - 7); g.fill(); }
    box(c.x + 12, c.y - 15, 3, 16, 0.9);
    return;
  }
  if (k === 5 || k === 7 || k === 8) {
    const n = ({ 5: 22, 7: 70, 8: 26 } as Record<number, number>)[k];
    const sp = ({ 5: 34, 7: 70, 8: 30 } as Record<number, number>)[k];
    for (let i = 0; i < n; i++) {
      const x = c.x + (rnd() - 0.5) * sp * 2;
      const y = c.y + (rnd() - 0.5) * sp * 1.3;
      box(x, y, 5 + rnd() * 6, 4 + rnd() * 5, 0.35 + rnd() * 0.35);
    }
    g.strokeStyle = C(0.9, 0); g.lineWidth = 1; g.beginPath(); g.ellipse(c.x, c.y, sp * 1.15, sp * 0.75, 0, 0, 7); g.stroke();
    return;
  }
  if (k === 6) { box(c.x, c.y, 16, 9, 0.7); }
}

/** generator symbol; form 0..3 grows with milestones (10 / 50 / 150) */
export function drawSlot(g: Ctx, s: Slot, form: number): void {
  g.strokeStyle = EDGE(); g.fillStyle = EDGE(); g.lineWidth = 1.2;
  const { x, y } = s;
  const big = 1 + form * 0.18;
  switch (s.type) {
    case 0: // windmill: mast only, blades are animated in the overlay
      g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 9 * big); g.stroke();
      g.fillRect(x - 3, y + 9 * big, 6, 1.5);
      break;
    case 1:
      g.beginPath(); g.arc(x, y, 5 * big, 0, 7); g.stroke();
      if (form >= 2) { g.beginPath(); g.arc(x + 12, y, 5, 0, 7); g.stroke(); }
      g.fillStyle = C(0.7, 3); g.fillRect(x - 3, y - 12, 8, 6); g.strokeRect(x - 3, y - 12, 8, 6);
      break;
    case 2:
      g.fillStyle = C(0.7, 3); g.fillRect(x - 6 * big, y - 4, 12 * big, 8); g.strokeRect(x - 6 * big, y - 4, 12 * big, 8);
      g.fillStyle = EDGE(); g.fillRect(x + 3, y - 12, 2, 8);
      break;
    case 3:
      g.fillStyle = C(0.85, 3); g.fillRect(x - 14 * big, y - 5, 28 * big, 10); g.strokeRect(x - 14 * big, y - 5, 28 * big, 10);
      break;
    case 4:
      g.fillStyle = C(0.6, 1); g.fillRect(x - 8, y - 6, 16, 12); g.strokeRect(x - 8, y - 6, 16, 12);
      g.fillStyle = EDGE(); g.fillRect(x - 4, y - 14, 3, 8); g.fillRect(x + 2, y - 12, 3, 6);
      break;
    case 5:
      g.fillStyle = C(0.75, 3);
      for (let i = 0; i < 5 + form; i++) g.fillRect(x - 20 + i * 8, y - 12, 6, 24);
      break;
    case 6:
      for (let i = 0; i < 3; i++) { const X = x + i * 12 - 12; g.beginPath(); g.moveTo(X, y); g.lineTo(X, y + 14 * big); g.stroke(); }
      break;
    case 7:
      g.fillStyle = C(0.9, 0); g.fillRect(x - 18, y - 4, 36, 8); g.strokeRect(x - 18, y - 4, 36, 8);
      for (let i = 0; i < 4; i++) g.fillRect(x - 15 + i * 9, y - 9, 3, 5);
      break;
  }
}

/** Canvas RGBA -> RG8 bytes */
export function toRG(cv: HTMLCanvasElement | OffscreenCanvas, x = 0, y = 0, w = WW, h = WH): Uint8Array {
  const g = cv.getContext('2d') as CanvasRenderingContext2D;
  const d = g.getImageData(x, y, w, h).data;
  const out = new Uint8Array(w * h * 2);
  for (let i = 0, o = 0; i < d.length; i += 4, o += 2) { out[o] = d[i]; out[o + 1] = d[i + 1]; }
  return out;
}
