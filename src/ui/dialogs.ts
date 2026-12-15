// Overlays: menu/settings, return screen, end of land, land select, stats, world grid entry. Plain DOM, CSP-safe.
import { DAY } from '../core/config';
import { genPower } from '../core/sim';
import { landEndCheckStars, type Game, type ReturnReport } from '../core/game';
import { UPGRADE_MAX } from '../core/config';
import { LANDS } from '../core/lands';
import { names, t, getLang, setLang } from '../i18n';
import { duration, full, num, pct, watt } from '../i18n/format';
import type { Settings, SaveData } from '../save/storage';
import { fromCode, toCode } from '../save/storage';
import { COIN, ICON, SEAL } from './icons';
import { h, esc } from './dom';
import { logText, roman } from './guide';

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
    const help = h('div', 'row');
    const lg = h('button', 'btn');
    lg.textContent = t('legend');
    lg.addEventListener('click', () => openLegend(host));
    const nb = h('button', 'btn');
    nb.textContent = t('logbook');
    nb.addEventListener('click', () => openLog(host));
    help.append(lg, nb);
    d.appendChild(help);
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
    d.appendChild(switchRow(t('plainFont'), () => S.plainFont, (v) => { S.plainFont = v; ch(); }));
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
      <p class="sub2">Font: EB Garamond (SIL OFL 1.1)</p>`);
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
export interface ReturnExtra { story: string | null; lit: number[]; quest: string; flicker: boolean }

export function openReturn(host: DialogHost, r: ReturnReport, offlineRule: string, extra: ReturnExtra, after?: () => void): void {
  const lang = getLang();
  const N = names();
  const g = host.game();
  open((d) => {
    d.classList.add('report');
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('nightReport'))}</h2><div class="sub2">${esc(t('awayFor', { x: duration(r.secs, lang) }))}${r.days ? ' · ' + esc(t('gameDays', { n: r.days })) : ''}</div>`);
    // line 1: what happened (only things that can happen offline)
    const crewN = Object.entries(r.crew).filter(([k]) => k[0] === 'c').reduce((a, [, n]) => a + n, 0);
    const line1 = extra.story
      ?? (extra.lit.length ? t('r_lit', { x: N.r[extra.lit[extra.lit.length - 1]] })
      : crewN > 0 ? t('r_crew', { n: num(crewN, lang) })
      : extra.flicker ? t('r_flicker') : t('r_calm'));
    d.insertAdjacentHTML('beforeend', `<p class="rl">${esc(line1)}</p>`);
    const cv = h('canvas', 'strip');
    cv.width = 360;
    cv.height = 60;
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', `${t('supply')} / ${t('demand')}`);
    d.appendChild(cv);
    drawStrip(cv, r.samples);
    // line 2: earned, rule small below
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
    d.insertAdjacentHTML('beforeend', `<p class="note">${esc(offlineRule)}</p>`);
    if (r.capped) d.insertAdjacentHTML('beforeend', `<p class="note">${esc(t('capped', { h: g.s.region >= g.ec.controlFrom ? '24 h' : '12 h' }))}</p>`);
    if (r.storageNote) d.insertAdjacentHTML('beforeend', `<p class="note">${esc(t('storageReset'))}</p>`);
    // line 3: what to do now
    if (extra.quest) d.insertAdjacentHTML('beforeend', `<p class="rl now">${esc(t('r_now', { x: extra.quest }))}</p>`);
    const go = h('button', 'go');
    go.textContent = t('continueWord');
    go.addEventListener('click', closeDialog);
    d.appendChild(go);
  }, { label: t('nightReport'), onClose: after });
}

// ---------------- quest sheet ----------------
export function openQuest(host: DialogHost, now: string, whyKey: string): void {
  const g = host.game();
  const s = g.s;
  const N = names();
  open((d) => {
    d.classList.add('questsheet');
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('sheetOf', { n: roman(s.land), x: N.lands[s.land - 1] }))}</h2>`);
    const why = t(('why_' + whyKey) as 'why_mill');
    d.insertAdjacentHTML('beforeend', `<h3>${esc(t('nowWord'))}</h3><p class="qnow">${esc(now)}</p>${why ? `<p class="sub2">${esc(why)}</p>` : ''}`);
    const next = [s.region + 1, s.region + 2].filter((k) => k <= 8).map((k) => N.r[k]);
    if (next.length) d.insertAdjacentHTML('beforeend', `<h3>${esc(t('nextWord'))}</h3><p class="muted">${next.map(esc).join(' · ')}</p>`);
    const dots = Array.from({ length: 9 }, (_, k) => {
      const on = s.ver[k] > 0 || (k === 0 && s.erz[0] > 0);
      const cls = on ? 'on' : k === s.region + 1 || (k === 0 && !on) ? 'next' : '';
      return `<i class="${cls}" title="${esc(N.r[k])}"></i>`;
    }).join('');
    d.insertAdjacentHTML('beforeend', `<h3>${esc(t('sheetGoal'))}</h3><div class="chap" aria-label="${esc(N.r[Math.max(0, s.region)])}">${dots}<span>${Math.max(0, s.region)}/8</span></div><p>${esc(t('sheetGoalText'))}</p>`);
    const st = landEndCheckStars(s);
    const up = s.aus.reduce((a, b) => a + b, 0);
    const upMax = UPGRADE_MAX.reduce((a, b) => a + b, 0);
    const prog = ['', t('starBProgress', { a: up, b: upMax }), ''];
    d.insertAdjacentHTML('beforeend', `<h3>${esc(t('legendStars'))}</h3><div class="stars">${[t('starA'), t('starB'), t('starC')].map((a, k) => `<div class="s">${ICON.star(st[k])}<div><b>${esc(a)}</b>${prog[k] ? `<span class="sub2"> · ${esc(prog[k])}</span>` : ''}</div></div>`).join('')}</div><p class="sub2">${esc(t('starsWhy'))}</p>`);
    if (s.land > 1) {
      const mechText = ['mechVale', 'mechCoast', 'mechDunes', 'mechHighlands', 'mechIsles'] as const;
      d.insertAdjacentHTML('beforeend', `<h3>${esc(t('specialWord'))}</h3><p>${esc(t(mechText[s.land - 1]))}</p>`);
    }
    const go = h('button', 'go');
    go.textContent = t('continueWord');
    go.addEventListener('click', closeDialog);
    d.appendChild(go);
  }, { label: t('questLabel') });
}

// ---------------- legend ----------------
export function openLegend(_host: DialogHost): void {
  const de = getLang() === 'de';
  const units = de
    ? ['1 W: eine kleine Lampe', '1 kW: Toaster oder Wasserkocher', '1 MW: ein kleines Dorf', '1 GW: ein großes Kraftwerk']
    : ['1 W: a small lamp', '1 kW: a toaster or a kettle', '1 MW: a small village', '1 GW: a large power station'];
  open((d) => {
    d.classList.add('legendd');
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('legend'))}</h2>
      <h3>${esc(t('legendBar'))}</h3>
      <div class="lgbar" aria-hidden="true"><span class="fill"></span><span class="band"></span><span class="need"></span></div>
      <p>${esc(t('legendBarText'))}</p>
      <h3>${esc(t('legendUnits'))}</h3><ul class="plain">${units.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>
      <h3>${esc(t('legendStars'))}</h3><p>${esc(t('legendStarsText'))}</p>
      <h3>${esc(t('legendStorage'))}</h3><p>${esc(t('legendStorageText'))}</p>
      ${window.matchMedia('(pointer: fine)').matches ? `<h3>${esc(t('legendKeys'))}</h3><p>${esc(t('legendKeysText'))}</p>` : ''}`);
    const go = h('button', 'go');
    go.textContent = t('continueWord');
    go.addEventListener('click', closeDialog);
    d.appendChild(go);
  }, { label: t('legend') });
}

// ---------------- grid book ----------------
export function openLog(host: DialogHost): void {
  const g = host.game();
  const N = names();
  const log = (g.meta.log ?? []).slice().reverse();
  open((d) => {
    d.classList.add('logbookd');
    d.insertAdjacentHTML('beforeend', `<h2>${esc(t('logbook'))}</h2>`);
    if (!log.length) { d.insertAdjacentHTML('beforeend', `<p class="sub2">${esc(t('logEmpty'))}</p>`); return; }
    let land = -1;
    const parts: string[] = [];
    for (const e of log) {
      const txt = logText(e.k, e.land);
      if (!txt) continue;
      if (e.land !== land) {
        if (land !== -1) parts.push('</ol>');
        land = e.land;
        parts.push(`<h3>${esc(land === 0 ? t('world') : t('sheetOf', { n: roman(land), x: N.lands[land - 1] }))}</h3><ol class="log">`);
      }
      parts.push(`<li>${esc(txt)}</li>`);
    }
    if (land !== -1) parts.push('</ol>');
    d.insertAdjacentHTML('beforeend', parts.join(''));
  }, { label: t('logbook'), wide: true });
}

function drawStrip(cv: HTMLCanvasElement, samples: { S: number; D: number }[]): void {
  const c = cv.getContext('2d');
  if (!c) return;
  const W = cv.width;
  const H = cv.height;
  c.fillStyle = '#EAE2CC';
  c.fillRect(0, 0, W, H);
  if (!samples.length) return;
  const n = samples.length;
  for (let x = 0; x < W; x++) {
    const sm = samples[Math.min(n - 1, Math.floor((x / W) * n))];
    const r = sm.D > 0 ? sm.S / sm.D : 1;
    const hh = Math.max(1, Math.min(H, Math.round((Math.min(1.5, r) / 1.5) * H)));
    const col = r < 1 ? '#B3261E' : r < 1.05 ? '#8A4B00' : r <= 1.25 ? '#1C1A16' : '#7F7666';
    c.fillStyle = col;
    for (let y = 0; y < hh; y++) if (((x + y) & 1) === 0 || y === hh - 1) c.fillRect(x, H - 1 - y, 1, 1);
  }
  c.fillStyle = '#1C1A16';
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
    const cols = ['#1C1A16', '#8A4B00', '#5A5246', '#8C4A2E', '#B3261E', '#A39A86', '#3A352D', '#C27A22'];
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
  c.fillStyle = '#EAE2CC';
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
    c.fillStyle = e.S < e.D ? '#B3261E' : '#8A4B00';
    for (let yy = top; yy < H - 6; yy++) if (((x + yy) & 1) === 0) c.fillRect(x, yy, 1, 1);
    c.fillStyle = '#1C1A16';
    c.fillRect(x, Math.round(y(e.D)), 1, 1);
  }
}
