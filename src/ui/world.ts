// World grid finale screen: globe (shader), head with coverage bar, list of purchases. 03-design.md 11.4.
import {
  W_CAB_MAX, W_LON, W_N, W_RAFFER, W_SOL, W_SP, W_TAG, newWorld, wBuy, wForecast, wPrice, wStep, wWeakest, type WBuy, type WorldState,
} from '../core/world';
import type { Meta } from '../core/game';
import { GLMap } from '../render/gl';
import { names, t, getLang } from '../i18n';
import { duration, num, pct, watt } from '../i18n/format';
import { COIN, ICON } from './icons';
import { $, h, esc, setText, toggle } from './dom';

const TW = 1024;
const TH = 512;
const LW = 256;
const LH = 128;
export const W_LAT = [0.42, -0.18, 0.2, 0.52, -0.38];

function rnd(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

/** world position of land k in texture uv (u = lon/2pi + 0.5, v = 0.5 - lat/pi) */
function landUV(k: number): [number, number] { return [((W_LON[k] + 0.5) % 1), 0.5 - W_LAT[k] / Math.PI]; }

interface Blob { cx: number; cy: number; parts: [number, number, number][] }

function makeBlobs(): Blob[] {
  const out: Blob[] = [];
  for (let k = 0; k < W_N; k++) {
    const r = rnd(101 + k * 7);
    const [u, v] = landUV(k);
    const parts: [number, number, number][] = [];
    const n = k === 4 ? 6 : 4; // the isles are many small pieces
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const d = (k === 4 ? 0.05 : 0.025) * r();
      parts.push([u + Math.cos(a) * d, v + Math.sin(a) * d * 1.4, (k === 4 ? 0.018 : 0.035) + r() * 0.02]);
    }
    out.push({ cx: u, cy: v, parts });
  }
  return out;
}

export class WorldView {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  gl: GLMap | null = null;
  blobs = makeBlobs();
  tone = new Uint8Array(TW * TH * 2);
  lights = new Uint8Array(LW * LH);
  cityDots: [number, number, number][][] = []; // per land: lx, ly, threshold
  cabSig = '';
  offset = 0;
  spin = 0; // finale spin start (ms) or 0
  open = false;
  listSig = '';
  selected: number | null = null;
  onClose: () => void = () => undefined;
  onDone: () => void = () => undefined;
  reduceMotion = false;
  raffer = false;
  forecast: { s: number; k: number; missing: number } | null = null;
  forecastT = -999;

  constructor(public meta: Meta) {
    this.root = h('div');
    this.root.id = 'globe';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.canvas = h('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.className = 'globecv';
    this.root.appendChild(this.canvas);
    this.root.insertAdjacentHTML('beforeend', `<div class="globehead"><div><div class="money">${COIN}<span id="wmoney" class="mono">0</span></div><div class="rate" id="wrate"></div></div>
      <div class="bar wbar"><div class="track"><div class="clip"><div class="fill" id="wfill"></div></div></div><div class="brow"><span class="sd" id="wcov"></span><span class="state" id="wstate"></span></div><div class="hint" id="whint"></div></div>
      <button class="iconbtn" id="wclose">${ICON.close}</button></div><div class="globeui" id="wlist"></div>`);
    document.body.appendChild(this.root);
    try { this.gl = new GLMap(this.canvas); } catch { this.gl = null; }
    this.paintTone();
    this.makeCities();
    $('#wclose').addEventListener('click', () => this.hide());
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.hide(); } });
    this.bindDrag();
  }

  get w(): WorldState {
    if (!this.meta.world) this.meta.world = newWorld();
    return this.meta.world;
  }

  paintTone(): void {
    const T = this.tone;
    T.fill(0);
    for (const b of this.blobs) {
      for (const [u, v, r] of b.parts) {
        const x0 = Math.floor((u - r * 1.6) * TW);
        const x1 = Math.ceil((u + r * 1.6) * TW);
        const y0 = Math.floor((v - r * 3.2) * TH);
        const y1 = Math.ceil((v + r * 3.2) * TH);
        for (let y = Math.max(0, y0); y < Math.min(TH, y1); y++) {
          for (let xx = x0; xx < x1; xx++) {
            const x = ((xx % TW) + TW) % TW;
            const du = xx / TW - u;
            const dv = (y / TH - v) / 2; // equirect stretch
            const d = Math.hypot(du, dv) / r;
            const wob = 0.12 * Math.sin(xx * 0.09 + y * 0.05) + 0.08 * Math.sin(y * 0.13 - xx * 0.04);
            const val = d < 1 + wob ? 255 : d < 1.35 + wob ? 90 : 0;
            const i = (y * TW + x) * 2;
            if (val > T[i]) T[i] = val;
          }
        }
      }
    }
  }

  paintLinks(): void {
    const T = this.tone;
    for (let i = 1; i < T.length; i += 2) T[i] = 0;
    const w = this.w;
    for (let k = 0; k < W_N; k++) {
      const lv = w.cab[k];
      if (!lv) continue;
      const [u0, v0] = landUV(k);
      let [u1, v1] = landUV((k + 1) % W_N);
      if (u1 - u0 > 0.5) u1 -= 1;
      if (u0 - u1 > 0.5) u1 += 1;
      const steps = 600;
      const th = 1 + Math.floor(lv / 2);
      for (let s = 0; s <= steps; s++) {
        const f = s / steps;
        const u = u0 + (u1 - u0) * f;
        const v = v0 + (v1 - v0) * f - Math.sin(f * Math.PI) * 0.04; // arc towards the pole like a great circle
        const cx = Math.round(u * TW);
        const cy = Math.round(v * TH);
        for (let dy = -th; dy <= th; dy++) for (let dx = -th; dx <= th; dx++) {
          const x = (((cx + dx) % TW) + TW) % TW;
          const y = cy + dy;
          if (y >= 0 && y < TH) T[(y * TW + x) * 2 + 1] = 255;
        }
      }
    }
  }

  makeCities(): void {
    this.cityDots = [];
    for (let k = 0; k < W_N; k++) {
      const r = rnd(500 + k);
      const dots: [number, number, number][] = [];
      const b = this.blobs[k];
      for (let i = 0; i < 70; i++) {
        const p = b.parts[Math.floor(r() * b.parts.length)];
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * p[2] * 0.85;
        const u = p[0] + Math.cos(a) * d;
        const v = p[1] + Math.sin(a) * d * 2;
        dots.push([Math.floor((((u % 1) + 1) % 1) * LW), Math.max(0, Math.min(LH - 1, Math.floor(v * LH))), r()]);
      }
      this.cityDots.push(dots);
    }
  }

  paintLights(): void {
    const L = this.lights;
    L.fill(0);
    const w = this.w;
    for (let k = 0; k < W_N; k++) {
      const cov = Math.min(1, w.last.covered[k] / w.last.demand[k]);
      for (const [x, y, th] of this.cityDots[k]) {
        if (th > cov) continue;
        const i = y * LW + x;
        L[i] = Math.max(L[i], 200 + Math.floor(th * 55));
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = (x + dx + LW) % LW;
          const yy = y + dy;
          if (yy >= 0 && yy < LH) L[yy * LW + xx] = Math.max(L[yy * LW + xx], 90);
        }
      }
    }
  }

  show(): void {
    this.open = true;
    this.root.hidden = false;
    document.getElementById('app')?.setAttribute('inert', '');
    this.root.setAttribute('aria-label', t('world'));
    setText($('#wclose'), '');
    $('#wclose').innerHTML = ICON.close;
    $('#wclose').setAttribute('aria-label', t('close'));
    this.listSig = '';
    this.resize();
    this.update(performance.now());
    ($('#wclose') as HTMLButtonElement).focus();
  }

  hide(): void {
    this.open = false;
    this.root.hidden = true;
    document.getElementById('app')?.removeAttribute('inert');
    this.onClose();
  }

  resize(): void {
    if (!this.gl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.root.getBoundingClientRect();
    const res = this.gl.resize(Math.round(r.width * dpr), Math.round(r.height * dpr), dpr, r.width < 600);
    this.canvas.style.width = res.cssW + 'px';
    this.canvas.style.height = res.cssH + 'px';
  }

  bindDrag(): void {
    let x0: number | null = null;
    this.canvas.addEventListener('pointerdown', (e) => { x0 = e.clientX; this.canvas.setPointerCapture(e.pointerId); });
    this.canvas.addEventListener('pointermove', (e) => {
      if (x0 === null) return;
      this.offset -= ((e.clientX - x0) / Math.max(200, this.canvas.clientWidth * 0.4)) * Math.PI * 0.5;
      x0 = e.clientX;
    });
    const up = (): void => { x0 = null; };
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
  }

  /** one world second; returns true when the world was finished in this second */
  tick(factor = 1): boolean {
    const w = this.w;
    const was = w.done;
    // the proof day runs in time-lapse once the forecast holds a whole world day (less motion: jump)
    const n = this.raffer && !w.done && factor === 1 ? (this.reduceMotion ? W_TAG : W_RAFFER) : 1;
    for (let i = 0; i < n && !w.done; i++) wStep(w, true, w.t, w.charge, 1, factor);
    if (!w.done && !this.raffer && w.t - this.forecastT >= 5 && factor === 1) {
      this.forecastT = w.t;
      this.forecast = w.fullSince !== null || w.last.full ? wForecast(w) : null;
      if ((w.fullSince !== null || w.last.full) && this.forecast === null) this.raffer = true;
    }
    if (!was && w.done) {
      this.raffer = false;
      this.meta.worldDone = true;
      this.spin = performance.now();
      this.onDone();
      return true;
    }
    return false;
  }

  /** after a purchase the forecast is stale */
  invalidate(): void { this.forecastT = -999; }

  update(now: number): void {
    if (!this.open) return;
    const w = this.w;
    const lang = getLang();
    const N = names();
    // head
    setText($('#wmoney'), num(w.money, lang));
    const inc = w.last.covered.reduce((a, b) => a + b, 0) * 1.4e-9;
    setText($('#wrate'), `+${num(inc, lang)}${t('perSec')}`);
    const tot = w.last.covered.reduce((a, b) => a + b, 0);
    const dem = w.last.demand.reduce((a, b) => a + b, 0);
    const r = dem > 0 ? tot / dem : 0;
    const fill = $('#wfill');
    fill.style.width = `${Math.min(1, r) * 100}%`;
    const state = w.last.full ? 'ok' : r > 0.95 ? 'low' : 'bad';
    $('.wbar').style.setProperty('--state', `var(--${state})`);
    toggle(fill, 'hatch', state === 'bad');
    setText($('#wcov'), `${t('worldCoverage')} ${pct(r, lang, false)}`);
    const goal = w.done ? t('worldDone') : w.fullSince !== null ? `${duration(w.t - w.fullSince, lang)} / ${duration(W_TAG, lang)}` : t('worldGoal');
    setText($('#wstate'), goal);
    const weak = wWeakest(w);
    const fc = this.forecast;
    let hint = t('worldIntro');
    if (w.done) hint = t('freeMode');
    else if (this.raffer) hint = t('worldProof', { n: W_RAFFER });
    else if (weak !== null) hint = t('worldWeak', { x: N.lands[weak] });
    else if (fc) hint = t('worldGap', { x: N.lands[fc.k], n: fc.s, w: watt(fc.missing, lang) });
    setText($('#whint'), hint);
    // globe
    if (this.gl) {
      const sig = w.cab.join(',');
      if (sig !== this.cabSig || !this.cabSig) { this.cabSig = sig; this.paintLinks(); this.paintLights(); this.gl.setGlobe(this.tone, TW, TH, this.lights, LW, LH); }
      else if (Math.floor(now / 1000) !== Math.floor((now - 16) / 1000)) { this.paintLights(); this.gl.setGlobe(this.tone, TW, TH, this.lights, LW, LH); }
      const frac = (w.t % W_TAG) / W_TAG;
      const sun = 2 * Math.PI * (0.25 - frac);
      let rot = sun + Math.PI * 0.32 + this.offset;
      if (this.spin && !this.reduceMotion) {
        const k = (now - this.spin) / 10000;
        if (k < 1) rot += k * 2 * Math.PI; else this.spin = 0;
      }
      const rr = this.root.getBoundingClientRect();
      const head = (this.root.querySelector('.globehead') as HTMLElement).offsetHeight;
      const list = (this.root.querySelector('.globeui') as HTMLElement).offsetHeight;
      const k = this.gl.W / Math.max(1, rr.width); // art px per css px
      const free = rr.height - head - list;
      const rad = Math.max(50, Math.min(rr.width * 0.46, free * 0.46));
      const cyCss = head + free / 2; // from top
      this.gl.drawGlobe(rot, sun, rad * k, this.gl.W / 2, this.gl.H - cyCss * k);
    }
    this.updateList();
  }

  updateList(): void {
    const w = this.w;
    const lang = getLang();
    const N = names();
    const host = $('#wlist');
    const sig = [lang, w.sol.join(), w.sp.join(), w.cab.join(), w.done].join('|');
    if (sig !== this.listSig) {
      this.listSig = sig;
      host.innerHTML = '';
      const grid = h('div', 'wgrid');
      for (let k = 0; k < W_N; k++) {
        const c = h('div', 'wland');
        c.innerHTML = `<div class="nm"><b>${esc(N.lands[k])}</b> <span class="st cov" data-k="${k}"></span></div>`;
        c.appendChild(this.btn('sol', k, `${t('worldSolar')} ${w.sol[k]}`, `+${watt(W_SOL, lang)}`));
        c.appendChild(this.btn('sp', k, `${t('worldStorage')} ${w.sp[k]}`, `${watt(W_SP / 3600, lang).replace('W', 'Wh')}`));
        grid.appendChild(c);
      }
      host.appendChild(grid);
      const links = h('div', 'wgrid');
      for (let k = 0; k < W_N; k++) {
        const c = h('div', 'wland');
        const a = N.lands[k];
        const b = N.lands[(k + 1) % W_N];
        c.innerHTML = `<div class="nm"><b>${esc(t('worldLink', { a, b }))}</b> <span class="st">${w.cab[k]}/${W_CAB_MAX}</span></div>`;
        if (w.cab[k] < W_CAB_MAX) c.appendChild(this.btn('cab', k, `${t('worldLevel')} ${w.cab[k] + 1}`, watt(12e9 * 2 ** w.cab[k], lang)));
        links.appendChild(c);
      }
      host.insertAdjacentHTML('beforeend', `<div class="sect">${esc(t('worldLinks'))}</div>`);
      host.appendChild(links);
    }
    host.querySelectorAll<HTMLElement>('.cov').forEach((e) => {
      const k = +e.dataset.k!;
      const r = Math.min(1, w.last.covered[k] / w.last.demand[k]);
      setText(e, pct(r, lang, false));
      toggle(e, 'warn', r < 0.999);
    });
    host.querySelectorAll<HTMLButtonElement>('button.buy').forEach((b) => {
      const p = wPrice(w, b.dataset.kind as WBuy, +b.dataset.k!);
      toggle(b, 'no', p === null || p > w.money);
      // write only on change: WebKit on iOS drops a tap when the target's content changes under the finger
      const span = b.querySelector<HTMLElement>('.pp');
      if (span && p !== null) setText(span, num(p, lang));
    });
  }

  btn(kind: WBuy, k: number, label: string, effect: string): HTMLElement {
    const row = h('div', 'wrow');
    row.innerHTML = `<span>${esc(label)} <small class="st">${esc(effect)}</small></span>`;
    const b = h('button', 'buy');
    b.dataset.kind = kind;
    b.dataset.k = String(k);
    b.innerHTML = `${COIN}<span class="pp"></span>`;
    b.setAttribute('aria-label', `${label}, ${effect}`);
    b.addEventListener('click', () => {
      if (!wBuy(this.w, kind, k)) { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); }
      else this.invalidate();
      this.listSig = '';
      this.updateList();
    });
    row.appendChild(b);
    return row;
  }
}
