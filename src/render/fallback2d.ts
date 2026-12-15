// Canvas 2D fallback without WebGL2 (03-design.md 8.3): dark engraving, lights as stepped sprites, hard day switch.
import type { MapView } from './mapview';
import { WW, WH } from './mapgen';

export class Fallback2D {
  private g: CanvasRenderingContext2D;
  private dark: HTMLCanvasElement | null = null;
  private sprites: HTMLCanvasElement[] = [];
  constructor(public canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!;
    const cols = ['rgba(110,63,18,0.5)', 'rgba(194,122,34,0.55)', 'rgba(245,176,74,0.6)', 'rgba(255,230,176,0.7)'];
    for (let i = 0; i < 4; i++) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      for (let r = 4; r >= 1; r--) {
        if (r - 1 > i) continue;
        g.fillStyle = cols[r - 1];
        g.beginPath(); g.arc(32, 32, 32 * (1 - (r - 1) / 4), 0, 7); g.fill();
      }
      this.sprites.push(c);
    }
  }
  setTone(tone: HTMLCanvasElement): void {
    const c = document.createElement('canvas');
    c.width = WW; c.height = WH;
    const g = c.getContext('2d')!;
    const src = tone.getContext('2d')!.getImageData(0, 0, WW, WH).data;
    const img = g.createImageData(WW, WH);
    const d = img.data;
    for (let y = 0; y < WH; y++) {
      for (let x = 0; x < WW; x++) {
        const o = (y * WW + x) * 4;
        const t = src[o] / 255;
        const ink = t > 0.97 || ((x + y * 3) % 4 === 0 && t > 0.3) || (y % 4 === 0 && t > 0.15);
        // #3A352D engraving on #0F0E0C ground (05-ueberarbeitung.md 4.1)
        d[o] = ink ? 58 : 15; d[o + 1] = ink ? 53 : 14; d[o + 2] = ink ? 45 : 12; d[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    this.dark = c;
  }
  resize(cssW: number, cssH: number, dpr: number): void {
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  draw(v: MapView, lights: Float32Array, n: number, lines: Float32Array, nl: number, termX: number): void {
    const g = this.g;
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#0F0E0C';
    g.fillRect(0, 0, v.cssW, v.cssH);
    const [ox, oy] = v.worldToCss(0, 0);
    const sc = v.zoom / v.apx;
    if (this.dark) g.drawImage(this.dark, ox, oy, WW * sc, WH * sc);
    for (let i = 0; i < n; i++) {
      const x = lights[i * 4];
      const y = lights[i * 4 + 1];
      const r = lights[i * 4 + 2];
      const I = lights[i * 4 + 3];
      const lvl = Math.max(0, Math.min(3, Math.floor(I * 5)));
      const [sx, sy] = v.worldToCss(x, y);
      const R = r * sc;
      g.drawImage(this.sprites[lvl], sx - R, sy - R, R * 2, R * 2);
    }
    g.strokeStyle = '#9C5A3C';
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i + 1 < nl; i += 2) {
      const [a, b] = v.worldToCss(lines[i * 6], lines[i * 6 + 1]);
      const [c, d] = v.worldToCss(lines[(i + 1) * 6], lines[(i + 1) * 6 + 1]);
      g.moveTo(a, b); g.lineTo(c, d);
    }
    g.stroke();
    if (termX > 0) {
      const [tx] = v.worldToCss(Math.min(termX, WW), 0);
      g.fillStyle = 'rgba(234,226,204,0.85)'; // paper #EAE2CC
      g.fillRect(0, 0, Math.max(0, tx), v.cssH);
    }
  }
}
