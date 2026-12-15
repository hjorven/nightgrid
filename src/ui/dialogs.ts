// Overlays: menu/settings, return screen, end of land, land select, stats, world grid entry. Plain DOM, CSP-safe.
import { DAY } from '../core/config';
import { genPower } from '../core/sim';
import type { Game, ReturnReport } from '../core/game';
import { LANDS } from '../core/lands';
import { names, t, getLang, setLang } from '../i18n';
import { duration, full, num, pct, watt } from '../i18n/format';
import type { Settings, SaveData } from '../save/storage';
import { fromCode, toCode } from '../save/storage';
import { COIN, ICON, SEAL } from './icons';
import { h, esc } from './dom';

export interface DialogHost {
  game: () => Game;
  settings: Settings;
  snapshot: () => SaveData;
  load: (d: SaveData) => void;
  reset: () => void;
  startLand: (id: number) => void;
  applySettings: () => void;
  openWorld: () => void;
  version: string;
}

let openEl: HTMLElement | null = null;
let lastFocus: HTMLElement | null = null;
let onCloseCb: (() => void) | null = null;

export function isOpen(): boolean { return !!openEl; }

export function closeDialog(): void {
  if (!openEl) return;
  openEl.remove();
  openEl = null;
  const cb = onCloseCb;
  onCloseCb = null;
  lastFocus?.focus?.();
  cb?.();
}

function open(build: (d: HTMLElement) => void, opts: { wide?: boolean; label: string; onClose?: () => void; noClose?: boolean }): HTMLElement {
  closeDialog();
  lastFocus = document.activeElement as HTMLElement | null;
  const ov = h('div', 'overlay');
  const d = h('div', 'dialog' + (opts.wide ? ' wide' : ''));
  d.setAttribute('role', 'dialog');
  d.setAttribute('aria-modal', 'true');
  d.setAttribute('aria-label', opts.label);
  d.tabIndex = -1;
  ov.appendChild(d);
  build(d);
  if (!opts.noClose) {
    const x = h('button', 'iconbtn xclose', ICON.close);
    x.setAttribute('aria-label', t('close'));
    x.addEventListener('click', closeDialog);
    d.prepend(x);
    ov.addEventListener('pointerdown', (e) => { if (e.target === ov) closeDialog(); });
  }
  ov.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !opts.noClose) { e.stopPropagation(); closeDialog(); }
    if (e.key === 'Tab') {
      const f = [...d.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex="0"]')].filter((x) => !x.hidden && x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  document.body.appendChild(ov);
  openEl = ov;
  onCloseCb = opts.onClose ?? null;
  const focusFirst = d.querySelector<HTMLElement>('.go,.pri') ?? d;
  focusFirst.focus();
  return d;
}

export function toast(text: string, ms = 3500, action?: { label: string; run: () => void }): void {
  document.querySelectorAll('.toast').forEach((e) => e.remove());
  const el = h('div', 'toast');
  el.setAttribute('role', 'status');
  el.textContent = text;
  if (action) {
    const b = h('button', 'btn');
    b.textContent = action.label;
    b.addEventListener('click', () => { el.remove(); action.run(); });
    el.appendChild(b);
  }
  document.body.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

// ---------------- settings / menu ----------------
function switchRow(label: string, get: () => boolean, set: (v: boolean) => void): HTMLElement {
  const id = 'm' + Math.random().toString(36).slice(2, 8);
  const l = h('label', 'switch');
  l.htmlFor = id;
  l.innerHTML = `<input type="checkbox" id="${id}"><span>${esc(label)}</span>`;
  const i = l.querySelector('input') as HTMLInputElement;
  i.checked = get();
  i.addEventListener('change', () => set(i.checked));
  return l;
}

function rangeRow(label: string, get: () => number, set: (v: number) => void): HTMLElement {
  const id = 'v' + Math.random().toString(36).slice(2, 8);
  const r = h('div', 'vol');
  r.innerHTML = `<label for="${id}">${esc(label)}</label><input id="${id}" type="range" min="0" max="100" step="5">`;
  const i = r.querySelector('input') as HTMLInputElement;
  i.value = String(Math.round(get() * 100));
  i.addEventListener('input', () => set(+i.value / 100));
  return r;
}

export function isIOS(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export function openMenu(host: DialogHost): void {
  const S = host.settings;
  const ch = (): void => host.applySettings();
  open((d) => {
    d.classList.add('menu-list');
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('menu'))}</h2>`);
    // language
    d.insertAdjacentHTML('beforeend', `<h3>${esc(t('language'))}</h3>`);
    const lr = h('div', 'seg');
    for (const [code, label] of [['en', 'English'], ['de', 'Deutsch']] as const) {
      const b = h('button');
      b.textContent = label;
      b.lang = code;
      b.setAttribute('aria-pressed', String(getLang() === code));
      b.addEventListener('click', () => { S.lang = code; setLang(code); ch(); openMenu(host); });
      lr.appendChild(b);
    }
    d.appendChild(lr);
    // sound
    d.insertAdjacentHTML('beforeend', `<h3>${esc(t('sound'))}</h3>`);
    d.appendChild(rangeRow(t('soundMaster'), () => S.vol.master, (v) => { S.vol.master = v; ch(); }));
    d.appendChild(rangeRow(t('soundFx'), () => S.vol.fx, (v) => { S.vol.fx = v; ch(); }));
    d.appendChild(rangeRow(t('soundHum'), () => S.vol.hum, (v) => { S.vol.hum = v; ch(); }));
    d.appendChild(rangeRow(t('soundAmb'), () => S.vol.amb, (v) => { S.vol.amb = v; ch(); }));
    d.appendChild(switchRow(t('mute'), () => S.muted, (v) => { S.muted = v; ch(); }));
    if ('vibrate' in navigator) d.appendChild(switchRow(t('vibration'), () => S.vibration, (v) => { S.vibration = v; ch(); }));
    if (isIOS()) d.insertAdjacentHTML('beforeend', `<p class="note">${esc(t('silentSwitch'))}</p>`);
    // display
    d.insertAdjacentHTML('beforeend', `<h3>${esc(t('display'))}</h3>`);
    const ts = h('div', 'seg');
    ts.setAttribute('aria-label', t('textSize'));
    for (const v of [100, 125, 150] as const) {
      const b = h('button');
      b.textContent = `${v} %`;
      b.setAttribute('aria-pressed', String(S.textSize === v));
      b.addEventListener('click', () => { S.textSize = v; ch(); ts.querySelectorAll('button').forEach((x, k) => x.setAttribute('aria-pressed', String([100, 125, 150][k] === v))); });
      ts.appendChild(b);
    }
    const tsr = h('div', 'vol');
    tsr.innerHTML = `<span>${esc(t('textSize'))}</span>`;
    tsr.appendChild(ts);
    d.appendChild(tsr);
    d.appendChild(switchRow(t('brighter'), () => S.brighter, (v) => { S.brighter = v; ch(); }));
    d.appendChild(switchRow(t('alwaysNight'), () => S.alwaysNight, (v) => { S.alwaysNight = v; ch(); }));
    d.appendChild(switchRow(t('reduceFlicker'), () => S.reduceFlicker, (v) => { S.reduceFlicker = v; ch(); }));
    d.appendChild(switchRow(t('reduceMotion'), () => S.reduceMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches, (v) => { S.reduceMotion = v; ch(); }));
    d.appendChild(switchRow(t('batterySaver'), () => S.battery, (v) => { S.battery = v; ch(); }));
    if (window.matchMedia('(pointer: fine)').matches) d.appendChild(switchRow(t('shortcuts'), () => S.shortcuts, (v) => { S.shortcuts = v; ch(); }));
    // save
    d.insertAdjacentHTML('beforeend', `<h3>${esc(t('save'))}</h3>`);
    const row = h('div', 'row');
    const ex = h('button', 'btn');
    ex.textContent = t('exportSave');
    ex.addEventListener('click', () => openExport(host));
    const im = h('button', 'btn');
    im.textContent = t('importSave');
    im.addEventListener('click', () => openImport(host));
    row.append(ex, im);
    d.appendChild(row);
    if (isIOS() && !isStandalone()) {
      d.insertAdjacentHTML('beforeend', `<p class="note">${esc(t('addHomeText'))}</p>`);
      const mv = h('button', 'btn');
      mv.textContent = t('moveToApp');
      mv.addEventListener('click', () => { void copy(toCode(host.snapshot())).then((ok) => toast(ok ? t('moveCopied') : t('exportSave'))); });
      d.appendChild(mv);
    }
    if (isIOS() && isStandalone() && host.game().s.t < 600) {
      const mv = h('button', 'btn');
      mv.textContent = t('continueFromSafari');
      mv.addEventListener('click', () => openImport(host));
      d.appendChild(mv);
    }
    const rs = h('button', 'btn warnbtn');
    rs.textContent = t('reset');
    rs.addEventListener('click', () => openReset(host));
    const rr = h('div', 'row');
    rr.appendChild(rs);
    d.appendChild(rr);
    // about
    d.insertAdjacentHTML('beforeend', `<h3>${esc(t('about'))}</h3><p class="sub2">${esc(t('version'))} ${esc(host.version)}</p>
      <div class="linkrow"><a href="https://github.com/hjorven/nightgrid" target="_blank" rel="noopener">${esc(t('repo'))}</a>
      <a href="https://hjorven.github.io/" target="_blank" rel="noopener">${esc(t('portfolio'))}</a></div>
      <p class="sub2">Fonts: Instrument Serif, Inter Tight, IBM Plex Mono (SIL OFL 1.1)</p>`);
  }, { label: t('menu') });
}

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function openExport(host: DialogHost): void {
  const code = toCode(host.snapshot());
  open((d) => {
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('exportSave'))}</h2>`);
    const ta = h('textarea');
    ta.readOnly = true;
    ta.value = code;
    ta.rows = 5;
    ta.setAttribute('aria-label', t('exportSave'));
    d.appendChild(ta);
    const row = h('div', 'row');
    const c = h('button', 'btn pri');
    c.textContent = t('copyCode');
    c.addEventListener('click', () => { void copy(code).then((ok) => { if (!ok) { ta.select(); } toast(ok ? t('copyCode') + ' ✓'.replace('✓', '') : t('copyCode')); }); });
    const dl = h('button', 'btn');
    dl.textContent = t('download');
    dl.addEventListener('click', () => {
      const blob = new Blob([code], { type: 'text/plain' });
      const a = h('a');
      a.href = URL.createObjectURL(blob);
      a.download = `nightgrid-${new Date().toISOString().slice(0, 10)}.txt`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    });
    const lk = h('button', 'btn');
    lk.textContent = t('saveLink');
    lk.addEventListener('click', () => { void copy(`${location.origin}${location.pathname}#save=${code}`).then(() => toast(t('saveLink'))); });
    row.append(c, dl, lk);
    d.appendChild(row);
  }, { label: t('exportSave') });
}

export function openImport(host: DialogHost, preset = ''): void {
  open((d) => {
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('importSave'))}</h2><p>${esc(t('importHint'))}</p>`);
    const ta = h('textarea');
    ta.rows = 5;
    ta.value = preset;
    ta.setAttribute('aria-label', t('importHint'));
    d.appendChild(ta);
    const info = h('p', 'sub2');
    d.appendChild(info);
    const file = h('input');
    file.type = 'file';
    file.accept = '.txt,text/plain';
    file.addEventListener('change', () => { const f = file.files?.[0]; if (f) void f.text().then((x) => { ta.value = x.trim(); check(); }); });
    d.appendChild(file);
    const go = h('button', 'go');
    go.textContent = t('importBtn');
    go.disabled = true;
    d.appendChild(go);
    let data: SaveData | null = null;
    const check = (): void => {
      data = fromCode(ta.value);
      go.disabled = !data;
      if (data) {
        const N = names();
        info.textContent = t('importPreview', { x: `${N.lands[data.s.land - 1]} · ${N.r[data.s.region]} · ${duration(data.s.t, getLang())}` });
      } else info.textContent = ta.value.trim() ? '–' : '';
    };
    ta.addEventListener('input', check);
    go.addEventListener('click', () => { if (data) { closeDialog(); host.load(data); } });
    check();
  }, { label: t('importSave') });
}

function openReset(host: DialogHost): void {
  open((d) => {
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('reset'))}</h2><p>${esc(t('resetHint'))}</p>`);
    const inp = h('input');
    inp.type = 'text';
    inp.autocomplete = 'off';
    inp.setAttribute('aria-label', t('resetHint'));
    const go = h('button', 'go');
    go.textContent = t('resetBtn');
    go.disabled = true;
    inp.addEventListener('input', () => { go.disabled = inp.value.trim().toUpperCase() !== 'RESET'; });
    go.addEventListener('click', () => { closeDialog(); host.reset(); });
    d.append(inp, go);
  }, { label: t('reset') });
}

// ---------------- return screen ----------------
export function openReturn(host: DialogHost, r: ReturnReport, offlineRule: string, after?: () => void): void {
  const lang = getLang();
  const N = names();
  const g = host.game();
  open((d) => {
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('away'))}</h2><div class="sub2">${esc(duration(r.secs, lang))}${r.days ? ' · ' + esc(t('gameDays', { n: r.days })) : ''} · ${esc(offlineRule)}</div>`);
    const cv = h('canvas', 'strip');
    cv.width = 360;
    cv.height = 60;
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', `${t('supply')} / ${t('demand')}`);
    d.appendChild(cv);
    drawStrip(cv, r.samples);
    const dl = h('div', 'dl');
    const crew = Object.entries(r.crew).map(([k, n]) => {
      const i = +k.slice(1);
      const nm = k[0] === 'g' ? (n === 1 ? N.g[i] : N.gp[i]) : k[0] === 'c' ? N.c[i] : N.s[i];
      return `${n} ${nm}`;
    }).join(', ');
    dl.innerHTML = `<div><span>${esc(t('earned'))}</span><b class="mono">${COIN}${esc(num(r.earned, lang))}</b></div>
      ${g.s.region >= 3 ? `<div><span>${esc(t('timeInBand'))}</span><b class="mono">${esc(pct(r.inBand, lang, false))}</b></div>` : ''}
      ${crew ? `<div><span>${esc(t('builtByCrew'))}</span><b>${esc(crew)}</b></div>` : ''}`;
    d.appendChild(dl);
    if (r.capped) d.insertAdjacentHTML('beforeend', `<p class="note">${esc(t('capped', { h: g.s.region >= g.ec.controlFrom ? '24 h' : '12 h' }))}</p>`);
    if (r.storageNote) d.insertAdjacentHTML('beforeend', `<p class="note">${esc(t('storageReset'))}</p>`);
    const go = h('button', 'go');
    go.textContent = t('continue');
    go.addEventListener('click', closeDialog);
    d.appendChild(go);
  }, { label: t('away'), onClose: after });
}

function drawStrip(cv: HTMLCanvasElement, samples: { S: number; D: number }[]): void {
  const c = cv.getContext('2d');
  if (!c) return;
  const W = cv.width;
  const H = cv.height;
  c.fillStyle = '#060914';
  c.fillRect(0, 0, W, H);
  if (!samples.length) return;
  const n = samples.length;
  for (let x = 0; x < W; x++) {
    const sm = samples[Math.min(n - 1, Math.floor((x / W) * n))];
    const r = sm.D > 0 ? sm.S / sm.D : 1;
    const hh = Math.max(1, Math.min(H, Math.round((Math.min(1.5, r) / 1.5) * H)));
    const col = r < 1 ? '#ff8a6b' : r < 1.05 ? '#ffd166' : r <= 1.25 ? '#7fd6a0' : '#8fb4ff';
    c.fillStyle = col;
    for (let y = 0; y < hh; y++) if (((x + y) & 1) === 0 || y === hh - 1) c.fillRect(x, H - 1 - y, 1, 1);
  }
  c.fillStyle = '#ffe6b0';
  c.fillRect(0, Math.round(H - (1 / 1.5) * H), W, 1);
}

// ---------------- end of a land ----------------
export function openEnd(host: DialogHost): void {
  const g = host.game();
  const s = g.s;
  const N = names();
  const lang = getLang();
  const lm = g.landMeta();
  open((d) => {
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('lit', { x: N.lands[s.land - 1] }))}</h2>
      <div class="sub2">${esc(t('landTime'))} ${esc(duration(s.endedAt || s.t, lang))}</div>
      <div class="stars">${[t('starA'), t('starB'), t('starC')].map((a, k) => `<div class="s">${ICON.star(lm.stars[k])}<div><b>${esc(a)}</b></div></div>`).join('')}</div>
      <p>${SEAL} ${esc(t('patents'))}: <b class="mono">${g.meta.patents}</b></p>`);
    const go = h('button', 'go');
    go.textContent = t('newLand');
    go.addEventListener('click', () => openLands(host));
    const keep = h('button', 'btn');
    keep.textContent = t('keepPlaying');
    keep.addEventListener('click', closeDialog);
    const row = h('div', 'row');
    row.appendChild(keep);
    d.append(go, row);
  }, { label: t('lit', { x: N.lands[s.land - 1] }) });
}

// ---------------- land select ----------------
export function openLands(host: DialogHost): void {
  const g = host.game();
  const N = names();
  const lang = getLang();
  open((d) => {
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('chooseLand'))}</h2><p>${SEAL} ${esc(t('patents'))}: <b class="mono">${g.meta.patents}</b></p>`);
    const grid = h('div', 'landgrid');
    const mechText = ['mechVale', 'mechCoast', 'mechDunes', 'mechHighlands', 'mechIsles'] as const;
    for (const L of LANDS) {
      const unlocked = L.id <= g.meta.unlocked;
      const lm = g.meta.lands[L.id];
      const c = h('div', 'landc' + (unlocked ? '' : ' lockd'));
      c.innerHTML = `<h4>${esc(N.lands[L.id - 1])}</h4><div class="wx">${esc(t('land'))} ${L.id} · K ${String(L.K).replace('.', lang === 'de' ? ',' : '.')}</div>
        <p class="st wrap">${esc(t(mechText[L.id - 1]))}</p>
        ${lm ? `<div class="wx">${[0, 1, 2].map((k) => ICON.star(lm.stars[k])).join('')}${lm.best !== null ? ` ${esc(t('best'))} ${esc(duration(lm.best, lang))}` : ''}</div>` : ''}`;
      const b = h('button', unlocked ? 'btn pri' : 'btn');
      b.disabled = !unlocked;
      b.textContent = !unlocked ? t('locked') : g.s.land === L.id && !g.s.ended ? t('continue') : lm?.done ? t('replay') : t('play');
      let armed = false;
      b.addEventListener('click', () => {
        if (g.s.land === L.id && !g.s.ended) { closeDialog(); return; }
        if (!g.s.ended && !armed) {
          // the running land would be lost: ask with a second tap
          armed = true;
          b.textContent = t('tapAgainLand', { x: N.lands[g.s.land - 1] });
          b.classList.add('confirm');
          return;
        }
        closeDialog();
        host.startLand(L.id);
      });
      c.appendChild(b);
      grid.appendChild(c);
    }
    d.appendChild(grid);
    if ([1, 2, 3, 4, 5].every((k) => g.meta.lands[k]?.done)) {
      const w = h('button', 'go');
      w.textContent = t('world');
      w.addEventListener('click', () => { closeDialog(); host.openWorld(); });
      d.appendChild(w);
    }
  }, { wide: true, label: t('chooseLand') });
}

// ---------------- stats ----------------
export function openStats(host: DialogHost): void {
  const g = host.game();
  const s = g.s;
  const lang = getLang();
  const N = names();
  open((d) => {
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('stats'))}</h2><h3>${esc(t('statsDays'))}</h3>`);
    const cv = h('canvas', 'statsc');
    cv.width = 540;
    cv.height = 150;
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', `${t('supply')} / ${t('demand')}, ${t('statsDays')}`);
    d.appendChild(cv);
    drawHist(cv, g);
    // share by generator (current output)
    let tot = 0;
    const parts: [number, number][] = [];
    const L = s.last;
    for (let i = 0; i < 8; i++) {
      if (!s.erz[i]) continue;
      const w = g.ec.erz[i].kind === 'gas' ? L.gas : genOut(g, i);
      if (w > 0) { parts.push([i, w]); tot += w; }
    }
    const cols = ['#ffe6b0', '#f5b04a', '#c98a3a', '#8fb4ff', '#ff8a6b', '#7fd6a0', '#6f86ff', '#d8c3ff'];
    if (tot > 0) {
      d.insertAdjacentHTML('beforeend', `<h3>${esc(t('share'))}</h3>`);
      const bar = h('div', 'sharebar');
      const legend = h('div', 'dl');
      for (const [i, w] of parts) {
        const sp = h('span');
        sp.style.width = `${(w / tot) * 100}%`;
        sp.style.background = cols[i];
        bar.appendChild(sp);
        legend.insertAdjacentHTML('beforeend', `<div><span><i class="dotb" data-c="${i}"></i>${esc(N.g[i])}</span><b class="mono">${esc(pct(w / tot, lang, false))}</b></div>`);
      }
      legend.querySelectorAll<HTMLElement>('.dotb').forEach((e) => { e.style.background = cols[+e.dataset.c!]; });
      d.append(bar, legend);
    }
    const dl = h('div', 'dl');
    const band = s.presentSecs > 0 ? s.inBandSecs / s.presentSecs : 0;
    dl.innerHTML = `<div><span>${esc(t('losses'))}</span><b class="mono">${esc(pct(L.loss, lang, false))}</b></div>
      <div><span>${esc(t('exportStat'))}</span><b class="mono">${esc(watt(L.exportW, lang))}</b></div>
      <div><span>${esc(t('fuel'))}</span><b class="mono">${COIN}${esc(num(s.fuelPaid, lang))}</b></div>
      <div><span>${esc(t('inBandShare'))}</span><b class="mono">${esc(pct(band, lang, false))}</b></div>
      <div><span>${esc(t('earned'))}</span><b class="mono" title="${esc(full(s.earned, lang))}">${COIN}${esc(num(s.earned, lang))}</b></div>`;
    d.appendChild(dl);
  }, { wide: true, label: t('stats') });
}

function genOut(g: Game, i: number): number {
  const L = g.s.last;
  return genPower(g.s, g.ec, i, L.wind, L.sun);
}

function drawHist(cv: HTMLCanvasElement, g: Game): void {
  const c = cv.getContext('2d');
  if (!c) return;
  const W = cv.width;
  const H = cv.height;
  c.fillStyle = '#060914';
  c.fillRect(0, 0, W, H);
  const hs = g.hist;
  if (!hs.length) return;
  const span = 3 * DAY;
  let mx = 1;
  for (const e of hs) mx = Math.max(mx, e.S, e.D);
  const y = (v: number): number => H - 6 - (v / mx) * (H - 14);
  const x0 = hs[hs.length - 1].t - span;
  // supply as dithered area, demand as a line
  for (let x = 0; x < W; x++) {
    const tt = x0 + (x / W) * span;
    const k = hs.findIndex((e) => e.t >= tt);
    if (k < 0) continue;
    const e = hs[k];
    const top = Math.round(y(e.S));
    c.fillStyle = e.S < e.D ? '#ff8a6b' : '#f5b04a';
    for (let yy = top; yy < H - 6; yy++) if (((x + yy) & 1) === 0) c.fillRect(x, yy, 1, 1);
    c.fillStyle = '#ffe6b0';
    c.fillRect(x, Math.round(y(e.D)), 1, 1);
  }
}
