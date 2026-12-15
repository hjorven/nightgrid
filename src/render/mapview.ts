// The map: builds lights, wires and markers from the game state every frame and handles map gestures.
import { DAY, VMAX } from '../core/config';
import type { Game } from '../core/game';
import { landById } from '../core/lands';
import { mult } from '../core/sim';
import { GLMap, type Frame } from './gl';
import { makeMap, WW, WH, type MapData } from './mapgen';
import { paintTerrain, drawSlot, toRG } from './tonemap';
import { Fallback2D } from './fallback2d';

export const ZOOMS = [4, 2, 1, 0.5, 0.25, 0.125];
const WIN = [1, 3, 5, 10, 14, 26, 12, 60, 80];
const LIGHT_R = [9, 16, 24, 40, 48, 55, 60, 75, 80];

type RGBA = [number, number, number, number];
const hex = (h: string, a = 1): RGBA => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255, a];
// Atlas palette (05-ueberarbeitung.md 4.1): copper wires, warm light, warm greys, no blue.
const WIRE = hex('#9C5A3C'); // muted copper, night
const WIRE_DAY = hex('#8C4A2E'); // copper on paper
const WIRE_HEAVY = hex('#C8875C'); // top line tier: brighter copper
const ALARM = hex('#FF5A3C');
const ALARM_DAY = hex('#B3261E');
const G5 = hex('#FFE6B0');
const LIGHT = hex('#F5B04A');
const AMBER = hex('#8A4B00');
const MUTED = hex('#A39A86'); // night secondary text colour
const SITE_DAY = hex('#5A5246'); // paper secondary text colour
const ROTOR = hex('#E6DDC6'); // night text colour, so the rotor reads on unlit ground
const ROTOR_DAY = hex('#1C1A16');
/** minimum on-screen sizes in art px (about CSS px on phones) */
const ROTOR_MIN = 9; // blade length: rotor at least 18 px across
const MAST_MIN = 12;
const SITE_MIN = 9; // build-site ring radius: at least 18 px across

export interface ViewSettings { brighter: boolean; alwaysNight: boolean; reduceFlicker: boolean; reduceMotion: boolean; battery: boolean }

class Buf {
  a: Float32Array;
  n = 0;
  constructor(public stride: number, cap: number) { this.a = new Float32Array(cap * stride); }
  push(...v: number[]): void {
    if ((this.n + 1) * this.stride > this.a.length) { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; }
    this.a.set(v, this.n * this.stride);
    this.n++;
  }
  reset(): void { this.n = 0; }
}

export class MapView {
  gl: GLMap | null = null;
  fb: Fallback2D | null = null;
  map!: MapData;
  toneCanvas!: HTMLCanvasElement;
  zi = 0;
  cam: [number, number] = [300, 700];
  camTarget: [number, number] | null = null;
  slotsDrawn: number[] = [];
  slotForm: number[] = [];
  private lights = new Buf(4, 4096);
  private lines = new Buf(6, 8192);
  private pts = new Buf(6, 8192);
  private pts2 = new Buf(6, 1024);
  private scr = new Buf(6, 1024);
  connectAt = new Map<string, number>(); // site key -> ms when connected
  litPulse = new Map<number, number>(); // region -> ms
  unitPulse = 0;
  flick = new Map<string, { next: number; on: boolean }>();
  landId = 0;
  phone = false;
  cssW = 1;
  cssH = 1;
  dpr = 1;
  insets = { top: 0, bottom: 0, left: 0, right: 0 };
  onTapSite: ((k: number) => void) | null = null;
  onTapHut: (() => void) | null = null;
  onTapGen: ((i: number, x: number, y: number) => void) | null = null;
  termX = -1e9;
  frameTime = 0;
  ballPos: [number, number] | null = null;
  faultPos = new Map<number, [number, number]>();

  constructor(public canvas: HTMLCanvasElement, public host: HTMLElement) {
    try { this.gl = new GLMap(canvas); } catch { this.gl = null; }
    if (!this.gl) this.fb = new Fallback2D(canvas);
  }

  get zoom(): number { return ZOOMS[this.zi]; }

  setLand(game: Game): void {
    const land = landById(game.s.land);
    this.landId = land.id;
    this.map = makeMap(land);
    this.toneCanvas = document.createElement('canvas');
    this.toneCanvas.width = WW;
    this.toneCanvas.height = WH;
    const g = this.toneCanvas.getContext('2d', { willReadFrequently: true })!;
    paintTerrain(g, this.map);
    this.slotsDrawn = new Array(8).fill(0);
    this.slotForm = new Array(8).fill(0);
    this.syncSlots(game, false);
    const rg = toRG(this.toneCanvas);
    if (this.gl) this.gl.setTone(rg, WW, WH);
    if (this.fb) this.fb.setTone(this.toneCanvas);
    this.connectAt.clear();
    this.focusRegion(game, true);
  }

  /** draw generator symbols for built units (bounded by the slots) */
  syncSlots(game: Game, upload = true): void {
    const g = this.toneCanvas.getContext('2d')!;
    for (let i = 0; i < 8; i++) {
      const n = game.s.erz[i];
      const form = n >= 150 ? 3 : n >= 50 ? 2 : n >= 10 ? 1 : 0;
      const slots = this.map.slots.filter((s) => s.type === i);
      const want = Math.min(slots.length, n);
      if (want !== this.slotsDrawn[i] || form !== this.slotForm[i]) {
        for (let k = 0; k < want; k++) {
          const s = slots[k];
          drawSlot(g, s, form);
          if (upload && this.gl) {
            const x = Math.max(0, Math.floor(s.x - 30));
            const y = Math.max(0, Math.floor(s.y - 30));
            const w = Math.min(WW - x, 70);
            const h = Math.min(WH - y, 60);
            this.gl.patchTone(x, y, w, h, toRG(this.toneCanvas, x, y, w, h));
          }
        }
        this.slotsDrawn[i] = want;
        this.slotForm[i] = form;
        if (upload && this.fb) this.fb.setTone(this.toneCanvas);
      }
    }
  }

  resize(cssW: number, cssH: number, dpr: number, phone: boolean): void {
    this.cssW = cssW; this.cssH = cssH; this.dpr = dpr; this.phone = phone;
    const devW = Math.round(cssW * dpr);
    const devH = Math.round(cssH * dpr);
    if (this.gl) {
      const r = this.gl.resize(devW, devH, dpr, phone);
      this.canvas.style.width = r.cssW + 'px';
      this.canvas.style.height = r.cssH + 'px';
    } else if (this.fb) this.fb.resize(cssW, cssH, dpr);
  }

  /** art pixel per CSS px */
  get apx(): number { return this.gl ? this.dpr / this.gl.n : 1; }
  get W(): number { return this.gl ? this.gl.W : Math.round(this.cssW); }
  get H(): number { return this.gl ? this.gl.H : Math.round(this.cssH); }

  camPx(): [number, number] { return [Math.round(this.cam[0] * this.zoom), Math.round(this.cam[1] * this.zoom)]; }

  worldToCss(x: number, y: number): [number, number] {
    const [cx, cy] = this.camPx();
    const sx = Math.floor(x * this.zoom) - cx + Math.floor(this.W / 2);
    const sy = Math.floor(y * this.zoom) - cy + Math.floor(this.H / 2);
    return [sx / this.apx, sy / this.apx];
  }

  cssToWorld(px: number, py: number): [number, number] {
    const [cx, cy] = this.camPx();
    const sx = px * this.apx;
    const sy = py * this.apx;
    return [(sx - Math.floor(this.W / 2) + cx) / this.zoom, (sy - Math.floor(this.H / 2) + cy) / this.zoom];
  }

  setZoom(zi: number, anchorCss?: [number, number]): void {
    zi = Math.max(0, Math.min(ZOOMS.length - 1, zi));
    if (zi === this.zi) return;
    if (anchorCss) {
      const before = this.cssToWorld(anchorCss[0], anchorCss[1]);
      this.zi = zi;
      const after = this.cssToWorld(anchorCss[0], anchorCss[1]);
      this.cam[0] += before[0] - after[0];
      this.cam[1] += before[1] - after[1];
    } else this.zi = zi;
    this.clampCam();
  }

  pan(dxCss: number, dyCss: number): void {
    this.camTarget = null;
    this.cam[0] -= (dxCss * this.apx) / this.zoom;
    this.cam[1] -= (dyCss * this.apx) / this.zoom;
    this.clampCam();
  }

  /**
   * Keep the view on the map, asymmetric: the map edge may reach the inner edge of the HUD / drawer but no further,
   * so nothing is hidden behind them for good. When the map is smaller than the free area it is centred in it.
   * (05-pruefung-technik.md 4: minY=(H/2-top)/z, maxY=WH-(H/2-bottom)/z)
   */
  clampPoint(p: [number, number], zi = this.zi): [number, number] {
    const z = ZOOMS[zi];
    const a = this.apx;
    const ins = this.insets;
    const cl = (v: number, half: number, lo: number, hi: number, size: number): number => {
      const min = (half - lo * a) / z;
      const max = size - (half - hi * a) / z;
      return max < min ? (min + max) / 2 : Math.max(min, Math.min(max, v));
    };
    return [cl(p[0], this.W / 2, ins.left, ins.right, WW), cl(p[1], this.H / 2, ins.top, ins.bottom, WH)];
  }

  clampCam(): void {
    this.cam = this.clampPoint(this.cam);
  }

  /** the free part of the canvas between the insets (HUD, quest line, drawer, log line, crank), in CSS px */
  visibleRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number; cx: number; cy: number } {
    const i = this.insets;
    const left = Math.max(0, i.left);
    const top = Math.max(0, i.top);
    const right = Math.max(left, this.cssW - Math.max(0, i.right));
    const bottom = Math.max(top, this.cssH - Math.max(0, i.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top, cx: (left + right) / 2, cy: (top + bottom) / 2 };
  }

  /** the same area in world units */
  visibleWorldRect(): { x0: number; y0: number; x1: number; y1: number } {
    const r = this.visibleRect();
    const [x0, y0] = this.cssToWorld(r.left, r.top);
    const [x1, y1] = this.cssToWorld(r.right, r.bottom);
    return { x0, y0, x1, y1 };
  }

  /** is a CSS point inside the free area (shrunk by margin)? */
  isVisible(x: number, y: number, margin = 0): boolean {
    const r = this.visibleRect();
    return x >= r.left + margin && x <= r.right - margin && y >= r.top + margin && y <= r.bottom - margin;
  }

  /**
   * Clamp a marker position (CSS px, its centre) into the free area. w/h: the marker size, so the whole
   * marker stays inside; margin: extra distance to the edges. Centres the marker when the area is too small.
   */
  clampToVisible(x: number, y: number, margin = 8, w = 0, h = 0): [number, number] {
    const r = this.visibleRect();
    const cl = (v: number, lo: number, hi: number): number => (hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
    return [cl(x, r.left + margin + w / 2, r.right - margin - w / 2), cl(y, r.top + margin + h / 2, r.bottom - margin - h / 2)];
  }

  /**
   * Edge marker for a world target ("Capital ->"): if the target is in the free area, its own position;
   * otherwise the point where the line from the centre of the free area towards the target leaves the area
   * (shrunk by margin and half the marker size). angle: direction to the target in radians (0 = right, PI/2 = down).
   */
  edgeMarker(wx: number, wy: number, margin = 8, w = 0, h = 0): { x: number; y: number; angle: number; inside: boolean } {
    const [tx, ty] = this.worldToCss(wx, wy);
    const r = this.visibleRect();
    const x0 = r.left + margin + w / 2;
    const x1 = r.right - margin - w / 2;
    const y0 = r.top + margin + h / 2;
    const y1 = r.bottom - margin - h / 2;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const dx = tx - cx;
    const dy = ty - cy;
    const angle = Math.atan2(dy, dx);
    if (tx >= x0 && tx <= x1 && ty >= y0 && ty <= y1) return { x: tx, y: ty, angle, inside: true };
    const hx = Math.max(0, (x1 - x0) / 2);
    const hy = Math.max(0, (y1 - y0) / 2);
    const s = Math.min(dx ? hx / Math.abs(dx) : Infinity, dy ? hy / Math.abs(dy) : Infinity);
    return { x: cx + dx * s, y: cy + dy * s, angle, inside: false };
  }

  /** bounding box of owned regions and the next one */
  focusRegion(game: Game, instant = false): void {
    const s = game.s;
    const last = Math.min(8, s.region + 1);
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (let k = Math.max(0, s.region - 1); k <= last; k++) {
      const r = this.map.regions[k];
      const sx = r.s * 1.4 + 30;
      x0 = Math.min(x0, r.c[0] - sx); x1 = Math.max(x1, r.c[0] + sx);
      y0 = Math.min(y0, r.c[1] - r.s - 30); y1 = Math.max(y1, r.c[1] + r.s + 40);
    }
    // start: hut, first windmill and the hamlet; centre between hut and hamlet (about 340,670)
    if (s.region === 0) { x0 = 265; x1 = 415; y0 = 625; y1 = 715; }
    const target: [number, number] = [(x0 + x1) / 2, (y0 + y1) / 2];
    // pick the largest zoom where the box fits into the free area
    const vr = this.visibleRect();
    const availW = vr.width * this.apx;
    const availH = vr.height * this.apx;
    let zi = ZOOMS.length - 1;
    for (let i = 0; i < ZOOMS.length; i++) {
      if ((x1 - x0) * ZOOMS[i] <= availW && (y1 - y0) * ZOOMS[i] <= availH) { zi = i; break; }
    }
    if (s.region === 0) zi = this.phone ? 1 : Math.max(zi, 0); // zoom 2 on phones
    // shift the centre so the box sits in the middle of the free area between HUD and drawer
    const offY = ((this.insets.top - this.insets.bottom) / 2) * this.apx / ZOOMS[zi];
    const offX = ((this.insets.left - this.insets.right) / 2) * this.apx / ZOOMS[zi];
    target[0] -= offX; target[1] -= offY;
    const tc = this.clampPoint(target, zi);
    target[0] = tc[0]; target[1] = tc[1];
    if (instant || game.s.region === 0) { this.zi = zi; this.cam = target; this.camTarget = null; }
    else { if (zi > this.zi) this.zi = zi; this.camTarget = target; }
  }

  // ---------------- per-frame build ----------------
  frame(game: Game, now: number, frac: number, vs: ViewSettings): void {
    const s = game.s;
    this.frameTime = now;
    if (this.camTarget) {
      const k = vs.reduceMotion ? 1 : 0.12;
      this.cam[0] += (this.camTarget[0] - this.cam[0]) * k;
      this.cam[1] += (this.camTarget[1] - this.cam[1]) * k;
      if (Math.hypot(this.camTarget[0] - this.cam[0], this.camTarget[1] - this.cam[1]) * this.zoom < 1) this.camTarget = null;
    }
    const tt = s.t + frac; // smooth game time
    // terminator
    let termX = -1e9;
    if (s.region >= 5 && !vs.alwaysNight) {
      const L = landById(s.land);
      const ph = ((((tt - s.dayStart) % DAY) + DAY) % DAY);
      const dayLen = DAY * L.dayShare;
      const trans = vs.reduceMotion ? 0.6 : 20;
      if (ph < trans) termX = vs.reduceMotion ? (ph < 0.6 ? WW * (ph / 0.6) : 1e9) : (ph / trans) * (WW + 200) - 100;
      else if (ph < dayLen) termX = 1e9;
      else if (ph < dayLen + trans) termX = vs.reduceMotion ? -1e9 : WW + 100 - ((ph - dayLen) / trans) * (WW + 200);
      else termX = -1e9;
    }
    this.termX = termX;
    const isDay = (x: number): boolean => x < termX;
    const L = s.last;
    const f = s.region === 0 && s.erz[0] === 0 ? Math.min(1, L.D > 0 ? L.S / L.D : 0) : L.f;
    const dim = 0.5 + 0.5 * f * f;
    const faultRegions = new Set(s.faults.map((x) => x.region));
    const lights = this.lights; lights.reset();
    const lines = this.lines; lines.reset();
    const pts = this.pts; pts.reset();
    const pts2 = this.pts2; pts2.reset();
    const scr = this.scr; scr.reset();
    const z = this.zoom;
    // flicker planner (03-design.md 5.3)
    const flickering = (key: string, region: number): number => {
      if (vs.reduceFlicker) return 1;
      if (!(L.shortage || faultRegions.has(region))) return 1;
      let st = this.flick.get(key);
      if (!st) { st = { next: now + 500 + Math.random() * 1500, on: true }; this.flick.set(key, st); }
      if (now >= st.next) {
        // at most 30 % of a region's windows off at the same time: off phases are short, on phases long
        st.on = !st.on;
        st.next = now + (st.on ? 1200 + Math.random() * 2500 : 500 + Math.random() * 300);
      }
      return st.on ? 1 : 0.5;
    };
    const pulseOf = (k: number): number => {
      const t0 = this.litPulse.get(k);
      if (t0 === undefined || vs.reduceFlicker) return 1;
      const d = now - t0;
      if (d < 600) return 1 + 0.3 * (d / 600);
      if (d < 1800) return 1.3 - 0.3 * ((d - 600) / 1200);
      this.litPulse.delete(k);
      return 1;
    };
    let unit = 1;
    if (this.unitPulse && !vs.reduceFlicker) {
      const d = now - this.unitPulse;
      unit = d < 600 ? 1 + 0.25 * (d / 600) : d < 1800 ? 1.25 - 0.25 * ((d - 600) / 1200) : 1;
      if (d >= 1800) this.unitPulse = 0;
    }
    const showWin = z >= 0.5;
    const peak = L.part === 'evening' ? 1.3 : 1;
    // consumers
    for (const site of this.map.sites) {
      const k = site.k;
      if (site.idx >= s.ver[k]) continue;
      const key = `${k}:${site.idx}`;
      let t0 = this.connectAt.get(key);
      if (t0 === undefined) { t0 = 0; this.connectAt.set(key, 0); }
      const since = now - t0;
      const up = 1 + 0.5 * s.aus[k];
      const dayF = isDay(site.x) ? 0.12 : 1;
      let I = (k >= 5 && k !== 6 ? 0.38 : 0.55) * up * dim * dayF * pulseOf(k);
      if (faultRegions.has(k)) I *= 0.5;
      if (k === 0) I = 0.55 * Math.max(0.15, f) * (faultRegions.has(0) ? 0.5 : 1);
      const ramp = Math.min(1, since / 400);
      I *= ramp;
      if (site.blocks.length) {
        for (const [bx, by] of site.blocks) lights.push(bx, by, LIGHT_R[k] * 0.55, I * 0.5);
      } else lights.push(site.x, site.y, site.r, I);
      const nw = Math.min(site.win.length, Math.round(WIN[k] * up));
      for (let w = 0; w < nw; w++) {
        const delay = 400 + w * 40;
        if (since < delay) continue;
        const [wx, wy] = site.win[w];
        const fl = flickering(key + ':' + w, k);
        const day = isDay(wx);
        if (!day) lights.push(wx, wy, site.r * 0.35, 0.25 * dim * fl * (faultRegions.has(k) ? 0.5 : 1));
        if (showWin) {
          if (day) { if (w % 3 === 0) pts2.push(wx, wy, ...AMBER); }
          else {
            const c = fl < 1 ? G5.map((v, i) => (i < 3 ? v * 0.55 : v)) : G5;
            if (peak > 1 || z >= 1.5) pts2.push(wx, wy, c[0], c[1], c[2], c[3]); else pts.push(wx, wy, c[0], c[1], c[2], c[3]);
          }
        }
      }
    }
    // gas plants glow while running
    if (L.gas > 0) for (const sl of this.map.slots) if (sl.type === 4 && sl.idx < this.slotsDrawn[4]) lights.push(sl.x, sl.y - 10, 10, 0.4);
    // wires: trunk lines between substations
    const tier = s.leit;
    const wireCol = (x: number): RGBA => (isDay(x) ? WIRE_DAY : WIRE);
    const seg = (x0: number, y0: number, x1: number, y1: number, c: RGBA): void => {
      lines.push(x0, y0, c[0], c[1], c[2], c[3]);
      lines.push(x1, y1, c[0], c[1], c[2], c[3]);
    };
    const trunk = (a: [number, number], b: [number, number], region: number): void => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const off = tier >= 3 ? [-1.5, 0, 1.5] : tier === 2 ? [-0.8, 0.8] : [0];
      const col = wireCol((a[0] + b[0]) / 2);
      const broken = faultRegions.has(region);
      const bright: RGBA = broken ? (isDay((a[0] + b[0]) / 2) ? ALARM_DAY : ALARM) : tier === 4 ? WIRE_HEAVY : col;
      for (const o of off) {
        const ox = (nx * o) / Math.max(1, z);
        const oy = (ny * o) / Math.max(1, z);
        if (broken) {
          const g0 = 0.46;
          const g1 = 0.54;
          seg(a[0] + ox, a[1] + oy, a[0] + dx * g0 + ox, a[1] + dy * g0 + oy, bright);
          seg(a[0] + dx * g1 + ox, a[1] + dy * g1 + oy, b[0] + ox, b[1] + oy, bright);
        } else seg(a[0] + ox, a[1] + oy, b[0] + ox, b[1] + oy, bright);
      }
      // masts
      const step = 30;
      for (let d = step; d < len; d += step) {
        const x = a[0] + (dx * d) / len;
        const y = a[1] + (dy * d) / len;
        pts.push(x, y, col[0], col[1], col[2], 1);
      }
      if (broken) {
        const mx = a[0] + dx * 0.5;
        const my = a[1] + dy * 0.5;
        this.faultPos.set(region, [mx, my]);
        const shift = vs.reduceFlicker ? 0 : Math.floor(now / 500);
        const r2 = mulberrySimple(region * 97 + shift);
        for (let i = 0; i < 7; i++) pts2.push(mx + (r2() - 0.5) * 16 / Math.max(0.5, z), my + (r2() - 0.5) * 16 / Math.max(0.5, z), ...G5);
      } else this.faultPos.delete(region);
      // pulses
      if (!vs.reduceMotion && !vs.battery && !broken) {
        const spacing = 63 / z;
        const speed = (40 / z) * (L.shortage ? 0.5 : 1);
        const base = ((now / 1000) * speed) % spacing;
        for (let d = base; d < len; d += spacing) {
          const jitter = L.shortage ? Math.sin(d * 13 + now / 300) * 4 / z : 0;
          pts2.push(a[0] + (dx * (d + jitter)) / len, a[1] + (dy * (d + jitter)) / len, ...(isDay(a[0] + dx * d / len) ? AMBER : G5));
        }
      }
    };
    for (let k = 1; k <= s.region; k++) trunk(this.map.subs[k - 1], this.map.subs[k], k);
    // distribution: substation -> connected consumers
    for (const site of this.map.sites) {
      if (site.k === 0 || site.idx >= s.ver[site.k]) continue;
      const sub = this.map.subs[site.k];
      seg(sub[0], sub[1], site.x, site.y, wireCol(site.x));
    }
    // generators -> hut / nearest owned substation (short stubs)
    for (const sl of this.map.slots) {
      if (sl.idx >= this.slotsDrawn[sl.type]) continue;
      let best = this.map.subs[0];
      let bd = Infinity;
      for (let k = 0; k <= s.region; k++) { const d = Math.hypot(this.map.subs[k][0] - sl.x, this.map.subs[k][1] - sl.y); if (d < bd) { bd = d; best = this.map.subs[k]; } }
      if (bd < 260) seg(sl.x, sl.y, best[0], best[1], [wireCol(sl.x)[0], wireCol(sl.x)[1], wireCol(sl.x)[2], 0.45]);
    }
    // substations (owned)
    for (let k = 0; k <= s.region; k++) {
      const [x, y] = this.map.subs[k];
      const c = wireCol(x);
      const [sx, sy] = this.toScreen(x, y);
      this.square(scr, sx, sy, 3, c);
      scr.push(sx - 3, sy - 3, ...c); scr.push(sx + 4, sy + 4, ...c);
      scr.push(sx + 3, sy - 3, ...c); scr.push(sx - 4, sy + 4, ...c);
    }
    // rotors: drawn in screen space with a minimum size so they read on a phone at every zoom
    const spin = vs.reduceMotion ? 0.3 : 1;
    const windSpeed = L.wind;
    for (const sl of this.map.slots) {
      if (sl.idx >= this.slotsDrawn[sl.type]) continue;
      if (sl.type === 0 || sl.type === 6) {
        const n = sl.type === 0 ? 4 : 3;
        const count = sl.type === 0 ? 1 : 3;
        const big = 1 + this.slotForm[sl.type] * 0.2;
        // zoomed out, the windmill row by the hut would merge into one blot: only the first keeps the full minimum
        const shrink = z < 1 && !(sl.type === 0 && sl.idx === 0) ? 0.6 : 1;
        const blade = Math.max(ROTOR_MIN * shrink, (sl.type === 0 ? 6 : 8) * big * z);
        const mast = Math.max(MAST_MIN * shrink, (sl.type === 0 ? 9 : 14) * (1 + this.slotForm[sl.type] * 0.18) * z);
        const ang = (now / 1000) * windSpeed * 2.2 * spin + sl.idx;
        const col = isDay(sl.x) ? ROTOR_DAY : ROTOR;
        for (let c = 0; c < count; c++) {
          const [X, Y] = this.toScreen(sl.x + (count > 1 ? c * 12 - 12 : 0), sl.y);
          // mast and foot (the tone map has the same mast; this keeps it visible when zoomed out)
          scr.push(X, Y, ...col); scr.push(X, Y + mast, ...col);
          scr.push(X - 3, Y + mast, ...col); scr.push(X + 4, Y + mast, ...col);
          for (let b = 0; b < n; b++) {
            const an = ang + (b * Math.PI * 2) / n;
            const ex = Math.cos(an) * blade;
            const ey = Math.sin(an) * blade;
            // two px wide blades: a second stroke shifted across the blade
            const px = Math.abs(ey) > Math.abs(ex) ? 1 : 0;
            const py = 1 - px;
            scr.push(X, Y, ...col); scr.push(X + ex, Y + ey, ...col);
            scr.push(X + px, Y + py, ...col); scr.push(X + ex * 0.8 + px, Y + ey * 0.8 + py, ...col);
          }
          this.square(scr, X, Y, 1, col);
        }
      }
      if (sl.type === 1) {
        const a = (now / 1000) * 1.5 * spin;
        const col = isDay(sl.x) ? ROTOR_DAY : ROTOR;
        const r = Math.max(6, 5 * z);
        const [X, Y] = this.toScreen(sl.x, sl.y);
        for (let b = 0; b < 4; b++) { scr.push(X, Y, ...col); scr.push(X + Math.cos(a + b * 1.57) * r, Y + Math.sin(a + b * 1.57) * r, ...col); }
      }
    }
    // build sites (dashed circles) for owned regions
    for (const site of this.map.sites) {
      const k = site.k;
      if (k === 0 || k > s.region || site.idx < s.ver[k]) continue;
      if (site.idx > s.ver[k] + 5 && z < 1) continue;
      const afford = s.money >= game.conPrice(k, 1) && site.idx === s.ver[k];
      const day = isDay(site.x);
      const col: RGBA = afford ? (day ? AMBER : LIGHT) : (day ? SITE_DAY : MUTED);
      const [sx, sy] = this.toScreen(site.x, site.y);
      const R = Math.max(SITE_MIN, Math.min(18, site.r * 0.32 * z + 3));
      const nd = Math.max(10, Math.round(R * 1.6));
      for (let i = 0; i < nd; i += 2) {
        const a0 = (i / nd) * Math.PI * 2;
        const a1 = ((i + 1) / nd) * Math.PI * 2;
        scr.push(sx + Math.cos(a0) * R, sy + Math.sin(a0) * R, ...col);
        scr.push(sx + Math.cos(a1) * R, sy + Math.sin(a1) * R, ...col);
      }
    }
    // next substation marker on the map (square, the DOM marker shows name and price)
    if (s.region < 8) {
      const [x, y] = this.map.subs[s.region + 1];
      const [sx, sy] = this.toScreen(x, y);
      this.square(scr, sx, sy, 3, MUTED);
    }
    // ball lightning
    this.ballPos = null;
    if (s.ball) {
      const p = this.ballPath(game, tt);
      this.ballPos = p;
      lights.push(p[0], p[1], 22 / Math.max(0.5, z) * 2, 0.9);
      const [sx, sy] = this.toScreen(p[0], p[1]);
      const rot = vs.reduceMotion ? 0 : now / 600;
      for (let i = 0; i < 12; i++) {
        const a = rot + (i * Math.PI * 2) / 12;
        scr.push(sx + Math.cos(a) * 7, sy + Math.sin(a) * 7, ...G5);
        scr.push(sx + Math.cos(a) * 7 + 0.5, sy + Math.sin(a) * 7 + 0.5, ...G5);
      }
      this.square(scr, sx, sy, 3, G5);
    }
    // the hut bulb before the first windmill: crank glow
    if (s.erz[0] === 0) {
      const site = this.map.sites[0];
      lights.push(site.x - 12, site.y, 14, 0.25 + 0.35 * f);
    }
    if (this.gl) {
      const frameData: Frame = {
        camPx: this.camPx(), zoom: z,
        lights: lights.a, nLights: lights.n,
        lines: lines.a, nLines: lines.n,
        points: pts.a, nPoints: pts.n,
        points2: pts2.a, nPoints2: pts2.n,
        screenLines: scr.a, nScreenLines: scr.n,
        termX, bright: vs.brighter ? 1 : 0, lightScale: unit,
      };
      this.gl.draw(frameData);
    } else if (this.fb) {
      this.fb.draw(this, lights.a, lights.n, lines.a, lines.n, termX);
    }
  }

  toScreen(x: number, y: number): [number, number] {
    const [cx, cy] = this.camPx();
    return [Math.floor(x * this.zoom) - cx + Math.floor(this.W / 2), Math.floor(y * this.zoom) - cy + Math.floor(this.H / 2)];
  }

  private square(b: Buf, x: number, y: number, r: number, c: RGBA): void {
    b.push(x - r, y - r, ...c); b.push(x + r, y - r, ...c);
    b.push(x + r, y - r, ...c); b.push(x + r, y + r, ...c);
    b.push(x + r, y + r, ...c); b.push(x - r, y + r, ...c);
    b.push(x - r, y + r, ...c); b.push(x - r, y - r, ...c);
  }

  /** ball lightning drifts across the visible map on a soft curve */
  ballPath(game: Game, tt: number): [number, number] {
    const b = game.s.ball!;
    const u = Math.min(1, Math.max(0, (tt - b.start) / b.dur));
    const r = mulberrySimple(b.seed);
    const vw = this.W / this.zoom;
    const vh = this.H / this.zoom;
    const cx = this.cam[0];
    const cy = this.cam[1];
    const y0 = cy + (r() - 0.5) * vh * 0.5;
    const y1 = cy + (r() - 0.5) * vh * 0.5;
    const bend = (r() - 0.5) * vh * 0.4;
    const dir = r() < 0.5 ? 1 : -1;
    const x = cx + dir * (u - 0.5) * vw * 0.85;
    const y = y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * bend;
    return [x, y];
  }

  /** tap on the map (CSS px relative to the canvas) */
  tap(px: number, py: number, game: Game): boolean {
    const s = game.s;
    const [wx, wy] = this.cssToWorld(px, py);
    const tolW = (24 * this.apx) / this.zoom;
    // build sites
    let best: { k: number; d: number } | null = null;
    for (const site of this.map.sites) {
      const k = site.k;
      if (k === 0 || k > s.region || site.idx < s.ver[k]) continue;
      const d = Math.hypot(site.x - wx, site.y - wy);
      if (d < Math.max(tolW, site.r * 0.4) && (!best || d < best.d)) best = { k, d };
    }
    if (best && this.onTapSite) { this.onTapSite(best.k); return true; }
    // hut (crank) in phase 1
    const hut = this.map.sites[0];
    if (s.erz[0] === 0 && Math.hypot(hut.x - wx, hut.y - wy) < Math.max(tolW, 16)) { this.onTapHut?.(); return true; }
    // generator info
    for (const sl of this.map.slots) {
      if (sl.idx >= this.slotsDrawn[sl.type]) continue;
      if (Math.hypot(sl.x - wx, sl.y - wy) < Math.max(tolW, 12)) { this.onTapGen?.(sl.type, px, py); return true; }
    }
    return false;
  }

  regionVisible(k: number): boolean {
    const [x, y] = this.worldToCss(this.map.regions[k].c[0], this.map.regions[k].c[1]);
    return this.isVisible(x, y);
  }

  isDayAt(x: number): boolean { return x < this.termX; }

  connected(k: number, idx: number, now: number): void { this.connectAt.set(`${k}:${idx}`, now); }

  maxFor(k: number): number { return VMAX[k]; }
  mult = mult;
}

function mulberrySimple(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
