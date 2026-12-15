// Main UI: HUD with the bar, buy list, map markers, chips, crank, keyboard. Dialogs live in dialogs.ts.
import { DAY, MILESTONES, UPGRADE_MAX, VMAX } from '../core/config';
import type { Game, GameEvent, Qty } from '../core/game';
import { peakForecast } from '../core/hints';
import { newQuestState, quest, questProgress, type Quest, type QuestState } from '../core/quest';
import { landById } from '../core/lands';
import { genPower, lineLoss, mult, priceGen, priceSto, priceUp, storageCap } from '../core/sim';
import { names, t, getLang } from '../i18n';
import { clock as fclock, gameTime, num, pct, watt, full } from '../i18n/format';
import type { MapView } from '../render/mapview';
import type { Audio } from '../audio/audio';
import type { Settings } from '../save/storage';
import { COIN, ICON, ICON_CON, ICON_GEN, ICON_STO } from './icons';
import { $, h, pressRepeat, setHTML, setText, toggle, esc } from './dom';
import { roman } from './guide';

type Tab = 'gen' | 'con' | 'grid' | 'tech';
interface Card { el: HTMLElement; update: () => void }

export interface AppHooks {
  openMenu: () => void;
  openStats: () => void;
  openLands: () => void;
  openWorld: () => void;
  openQuest: () => void;
  openLegend: () => void;
  openEnd: () => void;
  save: () => void;
}

/** visually hidden text for screen readers, so the accessible name contains the visible text (WCAG 2.5.3) */
function sr(x: string): string { return `<span class="sr"> ${esc(x)} </span>`; }

export class App {
  tab: Tab = 'gen';
  cards: Card[] = [];
  sig = '';
  moneyShown = 0;
  moneyFrom = 0;
  moneyAt = 0;
  lastList = 0;
  moments: { title: string; text: string; until: number }[] = [];
  momentUntil = 0;
  gasConfirm = 0;
  bundleCache = new Map<string, { t: number; r: ReturnType<Game['bundleFor']> }>();
  lastAnnounce = 0;
  lastState = '';
  handShown = false;
  lastCrankTap = 0;
  touchedCrank = false;
  holdTimer = 0;
  infoEl: HTMLElement | null = null;
  qtyCycleBtn!: HTMLButtonElement;

  constructor(public g: Game, public map: MapView, public audio: Audio, public settings: Settings, public hooks: AppHooks) {
    this.buildHud();
    this.buildSide();
    this.bindMap();
    this.bindKeys();
  }

  get qty(): Qty { return this.settings.qty; }

  // ---------------- HUD ----------------
  buildHud(): void {
    const hud = $('#hud');
    hud.innerHTML = `
      <div class="hl"><div class="money">${COIN}<span id="money" class="mono">0</span></div>
        <div class="rate" id="rate"></div><div class="title" id="sheettitle">Nightgrid</div></div>
      <div class="bar" id="bar">
        <div class="track" id="track" role="meter" aria-label="${esc(t('barLabel'))}" tabindex="0" aria-valuemin="0" aria-valuemax="150" aria-valuenow="0">
          <div class="clip"><div class="fill" id="fill"></div><div class="band"></div></div>
          <div class="need"></div><div class="ghost" id="ghost" hidden></div>
        </div>
        <div class="brow"><span class="sd" id="sd"></span><span class="state" id="bstate"></span></div>
      </div>
      <div class="hudr"><div id="clockbox"></div><button class="iconbtn" id="storebtn" hidden></button>
        <button class="iconbtn menuw" id="menubtn">${esc(t('menuWord'))}</button></div>
      <button class="quest" id="quest" hidden><span class="qt" id="qtext"></span><span class="qmore" aria-hidden="true">›</span><span class="qbar"><i id="qfill"></i></span></button>`;
    $('#quest').addEventListener('click', () => this.hooks.openQuest());
    $('#menubtn').addEventListener('click', () => this.hooks.openMenu());
    $('#track').addEventListener('click', () => (this.g.s.region >= 5 ? this.hooks.openStats() : this.hooks.openLegend()));
    $('#track').addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') (this.g.s.region >= 5 ? this.hooks.openStats() : this.hooks.openLegend()); });
    $('#storebtn').addEventListener('click', () => { this.g.s.fillStorage = !this.g.s.fillStorage; this.sig = ''; });
    const live = h('div', 'sr'); live.id = 'live'; live.setAttribute('aria-live', 'polite'); document.body.appendChild(live);
  }

  updateHud(now: number): void {
    const g = this.g;
    const s = g.s;
    const L = s.last;
    const lang = getLang();
    // money counts up in 250 ms
    if (Math.abs(s.money - this.moneyFrom) > 0 && now - this.moneyAt > 250) { this.moneyShown = this.moneyFrom; this.moneyFrom = s.money; this.moneyAt = now; }
    const k = this.settings.reduceMotion ? 1 : Math.min(1, (now - this.moneyAt) / 250);
    const shown = this.moneyShown + (this.moneyFrom - this.moneyShown) * k;
    setText($('#money'), num(Math.max(0, shown), lang));
    $('#money').title = full(s.money, lang);
    setText($('#rate'), `+${num(L.income, lang)}${t('perSec')}`);
    const bar = $('#bar');
    const early = s.erz[0] === 0;
    $('#track').hidden = early;
    $('.brow').hidden = early;
    if (!early) {
      const D = L.D || 1;
      const ratio = L.S / D;
      const r = ratio - 1;
      let state: 'bad' | 'low' | 'ok' | 'over';
      if (L.shortage) state = 'bad'; else if (r < 0.05) state = 'low'; else if (r <= 0.25) state = 'ok'; else state = 'over';
      const fill = $('#fill');
      fill.style.width = `${(Math.min(1.5, Math.max(0, ratio)) / 1.5) * 100}%`;
      bar.style.setProperty('--state', `var(--${state})`);
      toggle(fill, 'hatch', state === 'bad');
      toggle(fill, 'vhatch', state === 'low');
      toggle($('#track'), 'thick', state === 'bad' && s.win.slice(-3).every((x) => x[0]));
      setHTML($('#sd'), `${t('supply')} <b>${watt(L.S, lang)}</b> · ${t('demand')} <b>${watt(L.D, lang)}</b>`);
      const sym = state === 'bad' ? ICON.bolt : state === 'low' ? ICON.tri : state === 'ok' ? ICON.check : ICON.up;
      const word = state === 'bad' ? t('brownout') : state === 'low' ? t('tight') : state === 'ok' ? t('inBand') : s.region >= 4 ? t('surplusSold') : t('surplusUnused');
      const exp = '';
      setHTML($('#bstate'), `${sym}<span>${pct(r, lang)} ${word}${exp}</span>`);
      const tr = $('#track');
      tr.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
      tr.setAttribute('aria-valuemax', String(Math.max(150, Math.round(ratio * 100))));
      tr.setAttribute('aria-valuetext', `${pct(r, lang)} ${word}`);
      if (state !== this.lastState && now - this.lastAnnounce > 10000) {
        this.lastState = state; this.lastAnnounce = now;
        setText($('#live'), `${pct(r, lang)} ${word}`);
      }
      // evening peak ghost
      const ghost = $('#ghost');
      if (s.region >= 5) {
        const fc = peakForecast(g);
        ghost.hidden = false;
        ghost.style.left = `${(Math.min(1.5, Math.max(0, 1 + fc)) / 1.5) * 100}%`;
      } else ghost.hidden = true;
    }
    this.updateQuest();
    this.updateClock();
  }

  qs: QuestState = newQuestState();
  q: Quest | null = null;
  /** shown once the light has held 2 s after the cartouche (set by the guide) */
  questOn = false;

  questText(q: Quest): string {
    const g = this.g;
    const N = names();
    const lang = getLang();
    const n = (x: number | undefined): string => num(x ?? 0, lang);
    switch (q.k) {
      case 'fault': return t('q_fault', { x: N.lineTo[q.region ?? 1], a: q.a ?? 0 });
      case 'mill': return t('q_mill', { a: n(Math.min(Math.floor(q.a ?? 0), q.b ?? 0)), b: n(q.b) });
      case 'bulb2': return t('q_bulb2');
      case 'short': {
        const cnt = q.n ?? 1;
        const gname = cnt === 1 ? this.genName(q.i ?? 0) : `${cnt} ${this.genPlural(q.i ?? 0)}`;
        return t('q_short', { g: gname, a: n(Math.min(q.a ?? 0, q.b ?? 0)), b: n(q.b) });
      }
      case 'peak': return t('q_peak', { x: fclock(q.secs ?? 0), w: watt(q.w ?? 0, lang) });
      case 'hut': return t('q_hut', { a: q.a ?? 0 });
      case 'save': return t('q_save', { x: N.lineTo[q.region ?? 1], a: n(Math.min(q.a ?? 0, q.b ?? 0)), b: n(q.b) });
      case 'connect': {
        const j = q.i ?? 0;
        // German 'von' takes the dative plural: Häuser -> Häusern, Höfe -> Höfen (words on -n stay)
        const c = lang === 'de' ? (/n$/.test(N.cp[j]) ? N.cp[j] : N.cp[j] + 'n') : N.cp[j].toLowerCase();
        return t(q.export ? 'q_connectExp' : 'q_connect', { x: N.r[q.region ?? j], a: q.a ?? 0, b: q.b ?? 0, c });
      }
      case 'capital': return t('q_capital', { a: q.a ?? 0 });
      case 'fullday': return t('q_fullday', { a: `${Math.floor(((q.a ?? 0) / (q.b || 1)) * 24)} h`, b: '24 h' });
      case 'starB': return t('q_starB', { a: q.a ?? 0, b: q.b ?? 0 });
      default: return g.s.ended ? t('q_done') : '';
    }
  }

  updateQuest(): void {
    const el = $('#quest');
    el.hidden = !this.questOn;
    if (!this.questOn) return;
    const q = quest(this.g, this.qs);
    this.q = q;
    const txt = this.questText(q);
    setText($('#qtext'), txt);
    el.setAttribute('aria-label', `${t('questLabel')}: ${txt}. ${t('questMore')}`);
    toggle(el, 'warn', q.k === 'fault' || q.k === 'short' || q.k === 'peak');
    const p = questProgress(q);
    const f = $('#qfill');
    f.parentElement!.hidden = p === null;
    if (p !== null) f.style.width = `${Math.round(Math.max(0, Math.min(1, p)) * 100)}%`;
  }

  genName(i: number): string { const N = names(); return i === 3 && this.g.ec.erz[3].kind === 'tide' ? N.tide : N.g[i]; }
  genPlural(i: number): string { const N = names(); return i === 3 && this.g.ec.erz[3].kind === 'tide' ? N.tidep : N.gp[i]; }

  updateClock(): void {
    const g = this.g;
    const s = g.s;
    const box = $('#clockbox');
    const N = names();
    const sb = $('#storebtn') as HTMLButtonElement;
    if (s.region < 5) {
      setHTML(box, `<div class="landname">${esc(t('sheet'))} ${roman(s.land)}<b>${esc(N.lands[s.land - 1])}</b></div>`);
      sb.hidden = true;
      return;
    }
    const L = g.ec.land;
    const ph = ((((s.t - s.dayStart) % DAY) + DAY) % DAY) / DAY;
    const part = ph < L.dayShare ? t('day') : ph < L.dayShare + 0.12 ? t('peak') : t('night');
    const cap = storageCap(s, g.ec);
    const sto = cap > 0 ? `${t('storageLevel', { x: Math.round((s.charge / cap) * 100) + ' %' })}` : '';
    // dial: day arc light, evening arc accent, hand
    const r = 14;
    const arc = (a0: number, a1: number): string => {
      const p = (a: number): string => `${18 + r * Math.sin(a * 2 * Math.PI)} ${18 - r * Math.cos(a * 2 * Math.PI)}`;
      return `M${p(a0)} A${r} ${r} 0 ${a1 - a0 > 0.5 ? 1 : 0} 1 ${p(a1)}`;
    };
    const hand = `${18 + 11 * Math.sin(ph * 2 * Math.PI)} ${18 - 11 * Math.cos(ph * 2 * Math.PI)}`;
    const dial = `<svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="${r}" fill="none" stroke="#CFC5AA" stroke-width="3"/>
      <path d="${arc(0, L.dayShare)}" fill="none" stroke="#1C1A16" stroke-width="3"/><path d="${arc(L.dayShare, L.dayShare + 0.12)}" fill="none" stroke="#8A4B00" stroke-width="3"/>
      ${s.ver[8] === 4 ? `<circle cx="18" cy="18" r="17" fill="none" stroke="#1C1A16" stroke-width="1" stroke-dasharray="${(s.full / DAY) * 107} 107" transform="rotate(-90 18 18)"/>` : ''}
      <path d="M18 18 L${hand}" stroke="#8A4B00" stroke-width="1.6"/></svg>`;
    setHTML(box, `<div class="clock">${dial}<div><b>${gameTime(ph, L.dayShare)}</b>${part}${sto ? ' · ' + sto : ''}</div></div>`);
    const showFill = s.region >= 5 && s.region < g.ec.controlFrom && cap > 0;
    sb.hidden = !showFill;
    if (showFill) {
      setHTML(sb, ICON_STO[0]);
      sb.setAttribute('aria-pressed', String(s.fillStorage));
      sb.setAttribute('aria-label', `${t('fillStorage')}: ${s.fillStorage ? t('fillStorageOn') : t('fillStorageOff')}`);
      sb.title = sb.getAttribute('aria-label')!;
      toggle(sb, 'on', s.fillStorage);
    }
  }

  // ---------------- side panel ----------------
  buildSide(): void {
    const side = $('#side');
    side.innerHTML = `
      <div class="sheethead" id="sheethead"><div class="handle" id="handle"></div>
        <div class="tabsrow"><div class="tabs" role="tablist" id="tabs"></div></div></div>
      <div class="qty" id="qty"><span id="qtylabel"></span><div class="seg" id="seg"></div></div>
      <div class="list" id="list" role="list"></div>
      <div class="sidelog" id="sidelog" hidden></div>`;
    const tabs = $('#tabs');
    const ts: [Tab, string][] = [['gen', 'tabGen'], ['con', 'tabCon'], ['grid', 'tabGrid'], ['tech', 'tabTech']];
    for (const [id, key] of ts) {
      const b = h('button');
      b.id = 'tab-' + id;
      b.setAttribute('role', 'tab');
      b.innerHTML = `<span>${t(key as 'tabGen')}</span>`;
      b.addEventListener('click', () => this.setTab(id));
      tabs.appendChild(b);
    }
    this.buildQty();
    this.bindSheet();
  }

  buildQty(): void {
    const seg = $('#seg');
    seg.innerHTML = '';
    const pc = window.matchMedia('(min-width: 1100px)').matches;
    const opts: Qty[] = pc ? [1, 10, 100, 'next', 'max'] : [1, 10, 'next', 'max'];
    if (!opts.includes(this.settings.qty)) this.settings.qty = 1;
    setText($('#qtylabel'), t('qty'));
    const label = (q: Qty): string => (q === 'next' ? t('qtyNext') : q === 'max' ? t('qtyMax') : `×${q}`);
    if (this.isPhone()) {
      // phone: one button that cycles through the amounts
      const b = h('button');
      b.textContent = label(this.settings.qty);
      b.setAttribute('aria-label', `${t('qty')}: ${label(this.settings.qty)}`);
      b.setAttribute('aria-pressed', 'true');
      b.addEventListener('click', () => this.cycleQty());
      seg.appendChild(b);
      return;
    }
    for (const q of opts) {
      const b = h('button');
      b.textContent = label(q);
      b.setAttribute('aria-pressed', String(this.settings.qty === q));
      b.addEventListener('click', () => { this.settings.qty = q; this.buildQty(); this.sig = ''; });
      seg.appendChild(b);
    }
  }

  cycleQty(): void {
    const pc = window.matchMedia('(min-width: 1100px)').matches;
    const opts: Qty[] = pc ? [1, 10, 100, 'next', 'max'] : [1, 10, 'next', 'max'];
    const i = opts.indexOf(this.settings.qty);
    this.settings.qty = opts[(i + 1) % opts.length];
    this.buildQty();
    this.sig = '';
  }

  bindSheet(): void {
    const head = $('#sheethead');
    const snaps = [0.18, 0.34, 0.8];
    const app = $('#app');
    const apply = (): void => { app.style.setProperty('--sheet', `${snaps[this.settings.sheet] * 100}%`); this.onLayout?.(); };
    apply();
    let y0 = 0;
    let h0 = 0;
    let dragging = false;
    head.addEventListener('pointerdown', (e) => {
      if (!window.matchMedia('(orientation: portrait) and (max-width: 599px)').matches) return;
      if ((e.target as HTMLElement).closest('button') && (e.target as HTMLElement).id !== 'handle') return;
      dragging = true; y0 = e.clientY; h0 = $('#side').getBoundingClientRect().height;
      head.setPointerCapture(e.pointerId);
    });
    head.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const hh = Math.max(80, Math.min(window.innerHeight * 0.85, h0 - (e.clientY - y0)));
      app.style.setProperty('--sheet', `${hh}px`);
    });
    const end = (e: PointerEvent): void => {
      if (!dragging) return;
      dragging = false;
      const hh = h0 - (e.clientY - y0);
      const frac = hh / window.innerHeight;
      if (Math.abs(e.clientY - y0) < 6) this.settings.sheet = (this.settings.sheet + 1) % 3;
      else { let bi = 0; snaps.forEach((s, i) => { if (Math.abs(s - frac) < Math.abs(snaps[bi] - frac)) bi = i; }); this.settings.sheet = bi; }
      apply();
    };
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
  }

  onLayout: (() => void) | null = null;

  setTab(tb: Tab): void {
    this.tab = tb;
    this.sig = '';
    this.updateList(true);
    $('#list').scrollTop = 0;
  }

  tabVisible(tb: Tab): boolean {
    const s = this.g.s;
    if (s.region === 0) return false; // the hut: one list, no tabs (05 3.4)
    if (tb === 'gen') return true;
    if (tb === 'con') return true;
    if (tb === 'grid') return true;
    return Object.values(this.g.meta.lands).some((l) => l.done) || this.g.meta.patents > 0;
  }

  signature(): string {
    const g = this.g;
    const s = g.s;
    return [this.tab, s.region, s.erz[0] > 0, s.ver[0] >= 2, s.gasBuilt, s.ended, s.ver.map((v, k) => (v >= VMAX[k] ? 1 : 0)).join(''), s.aus.join(''), s.leit,
      s.gear, s.flywheel, s.dikes.join(), s.cooling, s.passes.join(), s.sp.map((x) => (x > 0 ? 1 : 0)).join(''), getLang(), this.qty,
      g.meta.patents, Object.values(g.meta.techs).join(''), s.crew, s.region >= g.ec.controlFrom, s.land].join('|');
  }

  updateList(force = false): void {
    // tabs
    const s = this.g.s;
    for (const tb of ['gen', 'con', 'grid', 'tech'] as Tab[]) {
      const b = $('#tab-' + tb) as HTMLButtonElement;
      b.hidden = !this.tabVisible(tb);
      b.setAttribute('aria-selected', String(this.tab === tb));
    }
    if (s.region > 0 && !this.tabVisible(this.tab)) this.tab = 'gen';
    $('.tabsrow').hidden = s.region === 0;
    $('#qty').hidden = this.tab === 'tech' || s.erz[0] < 3;
    this.updateTabDots();
    const sig = this.signature();
    if (force || sig !== this.sig) {
      this.sig = sig;
      const list = $('#list');
      const focusId = (document.activeElement as HTMLElement | null)?.dataset?.fid;
      list.innerHTML = '';
      this.cards = this.buildCards();
      for (const c of this.cards) list.appendChild(c.el);
      if (focusId) (list.querySelector(`[data-fid="${focusId}"]`) as HTMLElement | null)?.focus();
    }
    for (const c of this.cards) c.update();
  }

  updateTabDots(): void {
    const g = this.g;
    const s = g.s;
    const dot = (tb: Tab, on: boolean): void => {
      const b = $('#tab-' + tb);
      const has = !!b.querySelector('.tdot');
      if (on && !has) b.appendChild(h('span', 'tdot'));
      if (!on && has) b.querySelector('.tdot')!.remove();
    };
    let gen = false;
    for (let i = 0; i < 8; i++) if (g.ec.erz[i].r <= s.region && !(g.ec.erz[i].kind === 'gas' && !s.gasBuilt) && priceGen(s, g.ec, i) <= s.money) gen = true;
    let con = s.region < 8 && s.erz[0] > 0 && g.ec.region[s.region + 1] <= s.money;
    for (let j = 0; j <= s.region; j++) {
      if (s.ver[j] < VMAX[j] && g.conPrice(j, 1) <= s.money && !(j === 0 && s.erz[0] === 0)) con = true;
      if (s.ver[j] >= VMAX[j] && s.aus[j] < UPGRADE_MAX[j] && priceUp(s, g.ec, j) <= s.money) con = true;
    }
    const nl = g.nextLine();
    const grid = nl !== null && g.ec.lines[nl][2] <= s.region && g.ec.lines[nl][1] <= s.money;
    let tech = false;
    for (const id of ['nw', 'ing', 'kupfer', 'akkus', 'leitstelle', 'bautrupp', 'vorsprung'] as const) { const c = g.techCost(id); if (c !== null && c <= g.meta.patents) tech = true; }
    dot('gen', gen && this.tab !== 'gen');
    dot('con', con && this.tab !== 'con');
    dot('grid', grid && this.tab !== 'grid');
    dot('tech', tech && this.tab !== 'tech');
  }

  // ---------------- cards ----------------
  buildCards(): Card[] {
    if (this.g.s.region === 0) return this.startCards();
    switch (this.tab) {
      case 'gen': return this.genCards();
      case 'con': return this.conCards();
      case 'grid': return this.gridCards();
      default: return this.techCards();
    }
  }

  private buyBtn(fid: string, onFire: () => boolean | void, repeat = true): HTMLButtonElement {
    const b = h('button', 'buy');
    b.dataset.fid = fid;
    pressRepeat(b, () => {
      const ok = onFire();
      if (ok === false) { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); }
      this.updateList();
      return ok;
    }, repeat);
    return b;
  }

  private priceHTML(p: number): string { return `${COIN}<span>${num(p, getLang())}</span>`; }

  genCards(): Card[] {
    const g = this.g;
    const s = g.s;
    const lang = getLang();
    const out: Card[] = [];
    const N = names();
    for (let i = 0; i < 8; i++) {
      const e = g.ec.erz[i];
      if (e.r > s.region) {
        out.push(this.lockCard(ICON_GEN[i], this.genName(i), t('unlocksWith', { x: N.r[e.r] })));
        break;
      }
      const card = h('div', 'card');
      card.setAttribute('role', 'listitem');
      const isGas = e.kind === 'gas';
      card.innerHTML = `<div class="ic">${ICON_GEN[i]}</div><div><div class="nm"><span>${esc(this.genName(i))}</span><small class="cnt"></small><span class="tag ms"></span>${isGas ? `<span class="tag warn sa">${t('costsStarA')}</span>` : ''}</div><div class="st"></div></div><div class="btns"></div>`;
      const btn = this.buyBtn('gen' + i, () => {
        if (isGas && !s.gasBuilt) {
          const now = performance.now();
          if (this.gasConfirm > now) { this.gasConfirm = 0; return g.buyGen(i, 1, true) === 'ok'; }
          this.gasConfirm = now + 4000;
          return true;
        }
        const r = g.buyGen(i, this.qty);
        return r === 'ok';
      }, !(isGas && !s.gasBuilt));
      card.querySelector('.btns')!.appendChild(btn);
      out.push({
        el: card,
        update: () => {
          const n = s.erz[i];
          const cnt = this.qty === 1 || (isGas && !s.gasBuilt) ? 1 : g.genCount(i, this.qty);
          const price = g.genPrice(i, cnt);
          const loss = lineLoss(s, g.ec, s.last.sun);
          const avg = e.kind === 'sun' ? 0.382 : 1;
          const each = e.W * avg * mult(n + 1) * (1 - loss);
          const total = genPower(s, g.ec, i, e.kind === 'wind' ? 1 : s.last.wind, e.kind === 'sun' ? 0.382 : 1) * (1 - loss);
          setText(card.querySelector('.cnt') as HTMLElement, String(n));
          const next = MILESTONES.find((m) => m > n);
          setText(card.querySelector('.ms') as HTMLElement, next ? t('doubleAt', { n: next }) : '');
          (card.querySelector('.ms') as HTMLElement).hidden = !next;
          setText(card.querySelector('.st') as HTMLElement, `+${watt(each, lang)} ${t('each')} · ${t('total')} ${watt(total, lang)}`);
          toggle(card, 'gaswarn', isGas && !s.gasBuilt);
          const sa = card.querySelector('.sa') as HTMLElement | null;
          if (sa) sa.hidden = s.gasBuilt;
          const confirming = isGas && !s.gasBuilt && this.gasConfirm > performance.now();
          toggle(btn, 'confirm', confirming);
          toggle(btn, 'no', !confirming && price > s.money);
          setHTML(btn, confirming ? `<span>${t('tapAgain')}</span>` : sr(`${t('buy')} ${this.genName(i)}:`) + `${cnt > 1 ? `<small>×${cnt}</small>` : ''}${this.priceHTML(price)}` + sr(`${t('thaler')}, ${t('adds', { x: watt(each * cnt, lang) })}`));
        },
      });
      if (i === 0 && s.region === 0) break;
    }
    return out;
  }

  simpleCard(icon: string, name: string, desc: string, price: number, buy: () => boolean | string, fid: string): Card {
    const card = h('div', 'card');
    card.setAttribute('role', 'listitem');
    card.innerHTML = `<div class="ic">${icon}</div><div><div class="nm"><span>${esc(name)}</span></div><div class="st wrap">${esc(desc)}</div></div><div class="btns"></div>`;
    const btn = this.buyBtn(fid, () => { const r = buy(); return r === true || r === 'ok'; }, false);
    card.querySelector('.btns')!.appendChild(btn);
    return {
      el: card,
      update: () => {
        const p = typeof price === 'number' ? price : 0;
        toggle(btn, 'no', p > this.g.s.money);
        setHTML(btn, sr(`${t('buy')} ${name}:`) + this.priceHTML(p) + sr(t('thaler')));
      },
    };
  }

  lockCard(icon: string, name: string, text: string): Card {
    const card = h('div', 'card lock');
    card.setAttribute('role', 'listitem');
    card.innerHTML = `<div class="ic">${icon}</div><div><div class="nm"><span>${esc(name)}</span></div><div class="st">${esc(text)}</div></div><div></div>`;
    return { el: card, update: () => undefined };
  }

  /** the hut (region 0): one list without tabs: windmill, bulb, line to the hamlet (05 3.1, 3.4) */
  startCards(): Card[] {
    const s = this.g.s;
    const out: Card[] = [];
    out.push(...this.genCards().slice(0, 1));
    if (s.erz[0] > 0) out.push(this.conCard(0));
    if (s.erz[0] > 0 && s.ver[0] >= 2) out.push(this.regionCard());
    return out;
  }

  regionCard(): Card {
    const g = this.g;
    const s = g.s;
    const N = names();
    const lang = getLang();
    const k = s.region + 1;
    const card = h('div', 'card');
    card.setAttribute('role', 'listitem');
    const isl = g.ec.land.mech.islands?.includes(k);
    card.innerHTML = `<div class="ic">${ICON.sub}</div><div><div class="nm"><span>${esc(t('toRegion', { x: N.lineTo[k] }))}</span></div><div class="st">${isl ? esc(t('subseaCable')) + ' · ' : ''}<span class="pr"></span></div><div class="pbar"><i></i></div></div><div class="btns"></div>`;
    const btn = this.buyBtn('region', () => g.buyRegion() === 'ok', false);
    card.querySelector('.btns')!.appendChild(btn);
    return {
      el: card,
      update: () => {
        const p = g.ec.region[k];
        setText(card.querySelector('.pr') as HTMLElement, `${num(Math.min(s.money, p), lang)} / ${num(p, lang)}`);
        (card.querySelector('.pbar i') as HTMLElement).style.width = `${Math.min(100, Math.floor((s.money / p) * 100))}%`;
        toggle(btn, 'no', p > s.money || s.erz[0] === 0);
        setHTML(btn, sr(`${t('toRegion', { x: N.lineTo[k] })}:`) + this.priceHTML(p) + sr(t('thaler')));
      },
    };
  }

  conCards(): Card[] {
    const g = this.g;
    const s = g.s;
    const N = names();
    const out: Card[] = [];
    if (s.region < 8) out.push(this.regionCard());
    const order: number[] = [];
    for (let j = s.region; j >= 0; j--) order.push(j);
    const done = order.filter((j) => s.ver[j] >= VMAX[j] && s.aus[j] >= UPGRADE_MAX[j]);
    const open = order.filter((j) => !done.includes(j));
    for (const j of [...open, ...done]) {
      out.push({ el: Object.assign(h('div', 'sect'), { textContent: N.r[j] }), update: () => undefined });
      out.push(this.conCard(j));
    }
    if (s.region < 8) out.push(this.lockCard(ICON_CON[s.region + 1], N.c[s.region + 1], t('unlocksWith', { x: N.r[s.region + 1] })));
    return out;
  }

  bundle(kind: 'con' | 'up', j: number, n: number): ReturnType<Game['bundleFor']> {
    const key = `${kind}:${j}:${n}`;
    const c = this.bundleCache.get(key);
    const tt = this.g.s.t;
    if (c && c.t === tt) return c.r;
    const r = this.g.bundleFor(kind, j, n);
    this.bundleCache.set(key, { t: tt, r });
    return r;
  }

  conCard(j: number): Card {
    const g = this.g;
    const s = g.s;
    const N = names();
    const lang = getLang();
    const card = h('div', 'card');
    card.setAttribute('role', 'listitem');
    card.innerHTML = `<div class="ic">${ICON_CON[j]}</div><div><div class="nm"><span>${esc(N.c[j])}</span><small class="cnt"></small><span class="tag tier" hidden></span></div><div class="st"></div><div class="st wrap warnl" hidden></div></div><div class="btns"></div>`;
    const btns = card.querySelector('.btns')!;
    const full_ = s.ver[j] >= VMAX[j];
    const canUp = full_ && s.aus[j] < UPGRADE_MAX[j];
    const btn = this.buyBtn('con' + j, () => {
      if (full_) return canUp ? g.buyUp(j) === 'ok' : false;
      const r = g.buyCon(j, this.qty);
      if (r === 'ok') this.audio.vibrate(this.settings.vibration);
      return r === 'ok';
    }, !full_);
    const pk = h('button', 'buy pk');
    pk.dataset.fid = 'pk' + j;
    pk.addEventListener('click', () => {
      // buy exactly the amount the button shows (computed in update)
      const n = full_ ? 1 : Math.max(1, Number(pk.dataset.n ?? '1'));
      const r = g.buyBundle(full_ ? 'up' : 'con', j, n);
      if (r !== 'ok') { pk.classList.remove('shake'); void pk.offsetWidth; pk.classList.add('shake'); }
      this.updateList();
    });
    pk.addEventListener('contextmenu', (e) => e.preventDefault());
    if (full_ && !canUp) { card.classList.add('done'); btn.hidden = true; }
    btns.appendChild(btn);
    btns.appendChild(pk);
    return {
      el: card,
      update: () => {
        const ec = g.ec;
        const n = s.ver[j];
        setText(card.querySelector('.cnt') as HTMLElement, `${n}/${VMAX[j]}`);
        const tier = card.querySelector('.tier') as HTMLElement;
        tier.hidden = s.aus[j] === 0;
        setText(tier, `${t('upgradeTier')} ${s.aus[j]}`);
        const inc = ec.ver[j].p * Math.pow(2.5, s.aus[j]) * ec.prestigeMult;
        const dem = ec.ver[j].D * Math.pow(2, s.aus[j]);
        const st = card.querySelector('.st') as HTMLElement;
        const lockedBulb = j === 0 && s.ver[0] >= 1 && s.erz[0] === 0;
        let price = 0;
        let cnt = 1;
        let kind: 'con' | 'up' = 'con';
        if (!full_) {
          cnt = g.conCount(j, this.qty);
          price = g.conPrice(j, cnt);
          setText(st, `+${num(inc, lang)}${t('perSec')} · +${watt(dem, lang)}`);
          setHTML(btn, sr(`${t('buy')} ${N.c[j]}:`) + `${cnt > 1 ? `<small>×${cnt}</small>` : ''}${this.priceHTML(price)}` + sr(`${t('thaler')}, ${t('adds', { x: watt(dem * cnt, lang) })}`));
        } else if (canUp) {
          kind = 'up';
          price = priceUp(s, ec, j);
          const upName = N.up[j][s.aus[j]] ?? '';
          setText(st, `${t('upgradeTier')} ${s.aus[j] + 1}: ${upName}`);
          setHTML(btn, sr(`${t('upgradeTier')} ${s.aus[j] + 1} ${N.c[j]}:`) + this.priceHTML(price) + sr(`${t('thaler')}, ${t('adds', { x: watt(n * dem, lang) })}`));
        } else {
          setText(st, `${t('allConnected')} · ${watt(n * dem, lang)}`);
        }
        toggle(btn, 'no', price > s.money || lockedBulb);
        // bundle
        const warn = card.querySelector('.warnl') as HTMLElement;
        if ((!full_ || canUp) && s.erz[0] > 0) {
          const b = this.bundle(kind, j, kind === 'con' ? cnt : 1);
          pk.dataset.n = String(kind === 'con' ? cnt : 1);
          if (b.needs && b.bundle) {
            pk.hidden = false;
            const total = b.price + b.bundle.genCost;
            const what = b.bundle.gens.map(([i, c]) => `${c} ${c === 1 ? (getLang() === 'de' ? this.genName(i) : this.genName(i).toLowerCase()) : this.genPlural(i)}`).join(' + ');
            setHTML(pk, sr(`${t('buy')} ${N.c[j]}`) + `<span>${t('withPower')} ${num(total, lang)}</span><small>${esc(what)}</small>` + sr(t('thaler')));
            toggle(pk, 'no', total > s.money);
            warn.hidden = true;
          } else {
            pk.hidden = true;
            if (b.needs && !b.bundle && b.single.length) {
              const sg = b.single[0];
              warn.hidden = false;
              setHTML(warn, `<span class="warn">${esc(t('needsMore', { w: '', n: sg.n, g: sg.n === 1 ? this.genName(sg.i) : this.genPlural(sg.i) }).replace('  ', ' '))}${s.region >= 5 ? esc(t('orStorage')) : ''}</span>`);
            } else warn.hidden = true;
          }
        } else { pk.hidden = true; warn.hidden = true; }
      },
    };
  }

  gridCards(): Card[] {
    const g = this.g;
    const s = g.s;
    const lang = getLang();
    const N = names();
    const out: Card[] = [];
    const sect = (txt: string): void => { out.push({ el: Object.assign(h('div', 'sect'), { textContent: txt }), update: () => undefined }); };
    // lines
    sect(t('lines'));
    const nl = g.nextLine();
    const lineName = (k: number): string => t(('line' + k) as 'line0');
    if (nl !== null) {
      if (g.ec.lines[nl][2] <= s.region) {
        const card = this.simpleCard(ICON.line, lineName(nl), `${t('lossNow', { x: Math.round(g.ec.lines[s.leit][0] * 100) + ' %' })} – ${Math.round(g.ec.lines[nl][0] * 100)} %`,
          g.ec.lines[nl][1], () => g.buyLine(), 'line');
        out.push(card);
      } else out.push(this.lockCard(ICON.line, lineName(nl), t('unlocksWith', { x: N.r[g.ec.lines[nl][2]] })));
    } else out.push(this.lockCard(ICON.line, lineName(s.leit), t('lossNow', { x: Math.round(g.ec.lines[s.leit][0] * 100) + ' %' })));
    // mechanics
    const M = g.ec.land.mech;
    const mechs: Card[] = [];
    if (M.coast) for (const j of M.coast) if (j <= s.region && !s.dikes.includes(j)) mechs.push(this.simpleCard(ICON.dike, `${t('dike')} · ${N.r[j]}`, t('dikeDesc', { x: N.r[j] }), g.mechPrice('dike', j), () => g.buyMech('dike', j), 'dike' + j));
    if (M.heat !== undefined && s.region >= 5 && !s.cooling) mechs.push(this.simpleCard(ICON.cool, t('lineCooling'), t('lineCoolingDesc'), g.mechPrice('cooling', 5), () => g.buyMech('cooling', 5), 'cool'));
    if (M.passes) for (const j of M.passes) if (j <= s.region && !s.passes.includes(j)) mechs.push(this.simpleCard(ICON.pass, `${t('passLine')} · ${N.r[j]}`, t('passLineDesc', { x: N.r[j] }), g.mechPrice('pass', j), () => g.buyMech('pass', j), 'pass' + j));
    if (mechs.length) { sect(N.lands[s.land - 1]); out.push(...mechs); }
    // storage
    if (s.region >= 5 || g.ec.storage.some((x) => x[3] <= s.region)) {
      sect(t('sectStorage'));
      if (s.region < g.ec.controlFrom && s.region >= 5) out.push(this.switchCard(ICON_STO[0], t('fillStorage'), () => (s.fillStorage ? t('fillStorageOn') : t('fillStorageOff')), () => s.fillStorage, (v) => { s.fillStorage = v; }));
      for (let i = 0; i < 3; i++) {
        const st = g.ec.storage[i];
        if (st[3] > s.region) { out.push(this.lockCard(ICON_STO[i], N.s[i], t('unlocksWith', { x: N.r[st[3]] }))); break; }
        const card = this.simpleCard(ICON_STO[i], `${N.s[i]} (${s.sp[i]})`, `${watt(st[0] / 3600, lang).replace('W', 'Wh')} · ${Math.round(g.ec.efficiency * 100)} %`, priceSto(s, g.ec, i), () => g.buySto(i, this.qty), 'sto' + i);
        const up = card.update;
        card.update = () => { up(); const b = card.el.querySelector('.buy') as HTMLElement; setHTML(b, this.priceHTML(priceSto(s, g.ec, i))); toggle(b, 'no', priceSto(s, g.ec, i) > s.money); };
        out.push(card);
      }
    }
    // crew
    if (s.region >= g.ec.crewFrom) {
      sect(t('buildCrew'));
      out.push(this.switchCard(ICON.crew, t('buildCrew'), () => t('buildCrewDesc'), () => s.crew, (v) => { s.crew = v; }));
      if (s.region >= 4) out.push(this.infoCard(ICON.crew, t('repairCrew'), t('repairCrewDesc')));
    }
    // control room
    if (s.region >= g.ec.controlFrom) {
      sect(t('controlRoom'));
      out.push(this.controlCard());
    }
    // stats
    const st = h('button', 'btn');
    st.textContent = t('stats');
    st.addEventListener('click', () => this.hooks.openStats());
    const wrap = h('div', 'row'); wrap.appendChild(st);
    out.push({ el: wrap, update: () => undefined });
    return out;
  }

  infoCard(icon: string, name: string, desc: string): Card {
    const card = h('div', 'card wide');
    card.innerHTML = `<div class="ic">${icon}</div><div><div class="nm"><span>${esc(name)}</span></div><div class="st wrap">${esc(desc)}</div></div>`;
    return { el: card, update: () => undefined };
  }

  switchCard(icon: string, name: string, desc: () => string, get: () => boolean, set: (v: boolean) => void): Card {
    const card = h('div', 'card wide');
    const id = 'sw' + Math.random().toString(36).slice(2, 8);
    card.innerHTML = `<div class="ic">${icon}</div><label class="switch" for="${id}"><input type="checkbox" id="${id}"><span><b>${esc(name)}</b><br><span class="st wrap d"></span></span></label>`;
    const inp = card.querySelector('input') as HTMLInputElement;
    inp.addEventListener('change', () => { set(inp.checked); this.sig = ''; });
    return { el: card, update: () => { inp.checked = get(); setText(card.querySelector('.d') as HTMLElement, desc()); } };
  }

  controlCard(): Card {
    const g = this.g;
    const s = g.s;
    const N = names();
    const el = h('div', 'card wide');
    const gasPossible = !s.gasBuilt;
    el.innerHTML = `<div class="ic">${ICON.control}</div><div>
      <div class="rule"><label for="r-res">${t('targetReserve')}</label><output id="o-res"></output><input id="r-res" type="range" min="5" max="25" step="5" class="span2"></div>
      <div class="rule"><label for="r-chg">${t('chargeTo')}</label><output id="o-chg"></output><input id="r-chg" type="range" min="50" max="100" step="5"></div>
      <div class="rule"><label for="r-dis">${t('dischargeFrom')}</label><select id="r-dis"><option value="short">${t('dischargeShort')}</option><option value="evening">${t('dischargeEvening')}</option><option value="night">${t('dischargeNight')}</option></select></div>
      <div class="rule"><label for="r-gas">${t('gasBelow')}</label><output id="o-gas"></output><input id="r-gas" type="range" min="80" max="105" step="5"></div>
      <div class="st">${t('autoBuy')}</div><div class="chk" id="r-auto"></div>
      <div class="st">${t('windForecast')}</div><canvas id="r-wind" width="240" height="40" class="statsc windc"></canvas></div>`;
    // rows with range span both columns
    el.querySelectorAll('.rule input[type=range]').forEach((r) => ((r as HTMLElement).style.gridColumn = '1 / -1'));
    const res = el.querySelector('#r-res') as HTMLInputElement;
    const chg = el.querySelector('#r-chg') as HTMLInputElement;
    const dis = el.querySelector('#r-dis') as HTMLSelectElement;
    const gas = el.querySelector('#r-gas') as HTMLInputElement;
    res.addEventListener('input', () => { s.rules.reserve = +res.value / 100; });
    chg.addEventListener('input', () => { s.rules.chargeTo = +chg.value / 100; });
    dis.addEventListener('change', () => { s.rules.discharge = dis.value as 'short'; });
    gas.addEventListener('input', () => { s.rules.gasBelow = +gas.value / 100; });
    const auto = el.querySelector('#r-auto')!;
    for (let i = 0; i < 8; i++) {
      if (g.ec.erz[i].r > s.region) continue;
      const lab = h('label');
      const disabled = i === 4 && gasPossible;
      lab.innerHTML = `<input type="checkbox" ${disabled ? 'disabled' : ''}> <span>${esc(i === 3 && g.ec.erz[3].kind === 'tide' ? N.tide : N.g[i])}${disabled ? ' – ' + esc(t('gasLocked')) : ''}</span>`;
      const cb = lab.querySelector('input') as HTMLInputElement;
      cb.checked = s.rules.autoBuy[i] && !disabled;
      cb.addEventListener('change', () => { s.rules.autoBuy[i] = cb.checked; });
      auto.appendChild(lab);
    }
    return {
      el,
      update: () => {
        if (document.activeElement !== res) res.value = String(Math.round(s.rules.reserve * 100));
        if (document.activeElement !== chg) chg.value = String(Math.round(s.rules.chargeTo * 100));
        if (document.activeElement !== gas) gas.value = String(Math.round(s.rules.gasBelow * 100));
        dis.value = s.rules.discharge;
        setText(el.querySelector('#o-res') as HTMLElement, `${Math.round(s.rules.reserve * 100)} %`);
        setText(el.querySelector('#o-chg') as HTMLElement, `${Math.round(s.rules.chargeTo * 100)} %`);
        setText(el.querySelector('#o-gas') as HTMLElement, `${Math.round(s.rules.gasBelow * 100)} %`);
        // wind forecast: exact (the wind formula is deterministic), dithered
        const cv = el.querySelector('#r-wind') as HTMLCanvasElement;
        const c2 = cv.getContext('2d')!;
        c2.fillStyle = '#EAE2CC'; c2.fillRect(0, 0, 240, 40);
        const L = landById(s.land);
        for (let x = 0; x < 240; x++) {
          const tt = s.t + (x / 240) * 1800;
          const w = 1 + L.amp * Math.sin(2 * Math.PI * (tt / 1700 + s.windPhase));
          const hgt = Math.round((w / (1 + L.amp)) * 34);
          for (let y = 0; y < hgt; y++) if ((x + y) % 2 === 0 || y === hgt - 1) { c2.fillStyle = y === hgt - 1 ? '#1C1A16' : '#7F7666'; c2.fillRect(x, 39 - y, 1, 1); }
        }
      },
    };
  }

  techCards(): Card[] {
    const g = this.g;
    const out: Card[] = [];
    const head = h('div', 'patents');
    head.innerHTML = `<span id="patn"></span>`;
    out.push({ el: head, update: () => setHTML(head, `${t('patents')}: <b class="mono">${g.meta.patents}</b>`) });
    const groups: [string, ('nw' | 'ing' | 'kupfer' | 'akkus' | 'leitstelle' | 'bautrupp' | 'vorsprung')[]][] = [
      ['techIncome', ['nw', 'ing']], ['techGrid', ['kupfer', 'akkus', 'leitstelle']], ['techStart', ['bautrupp', 'vorsprung']],
    ];
    for (const [gk, ids] of groups) {
      out.push({ el: Object.assign(h('div', 'sect'), { textContent: t(gk as 'techIncome') }), update: () => undefined });
      for (const id of ids) {
        const el = h('div', 'tech');
        el.innerHTML = `<div><b>${t(('tech_' + id) as 'tech_nw')}</b><div class="st">${t(('tech_' + id + '_d') as 'tech_nw_d')}</div><div class="st lv"></div></div>`;
        const b = h('button', 'buy');
        b.dataset.fid = 'tech-' + id;
        b.addEventListener('click', () => { if (!g.buyTech(id)) { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); } this.sig = ''; this.updateList(); });
        el.appendChild(b);
        out.push({
          el,
          update: () => {
            const c = g.techCost(id);
            const max = { nw: 5, ing: 3, kupfer: 1, akkus: 1, leitstelle: 1, bautrupp: 1, vorsprung: 1 }[id];
            setText(el.querySelector('.lv') as HTMLElement, t('level', { a: g.meta.techs[id], b: max }));
            b.hidden = c === null;
            if (c !== null) { setText(b, `${c} ${t('patents')}`); toggle(b, 'no', c > g.meta.patents); }
          },
        });
      }
    }
    const row = h('div', 'row');
    const lb = h('button', 'btn pri'); lb.textContent = t('lands'); lb.addEventListener('click', () => this.hooks.openLands());
    row.appendChild(lb);
    if ([1, 2, 3, 4, 5].every((k) => g.meta.lands[k]?.done)) {
      const wb = h('button', 'btn'); wb.textContent = t('world'); wb.addEventListener('click', () => this.hooks.openWorld());
      row.appendChild(wb);
    }
    out.push({ el: row, update: () => undefined });
    out.push({ el: this.starsBox(), update: () => undefined });
    return out;
  }

  starsBox(): HTMLElement {
    const g = this.g;
    const s = g.s;
    const lm = g.landMeta();
    const lang = getLang();
    const box = h('div', 'stars');
    const upMax = UPGRADE_MAX.reduce((a, b) => a + b, 0);
    const up = s.aus.reduce((a, b) => a + b, 0);
    const rows: [boolean, string, string][] = [
      [lm.stars[0], t('starA'), lm.stars[0] ? t('starDone') : s.gasBuilt ? t('starLost') : t('starStill')],
      [lm.stars[1], t('starB'), t('starBProgress', { a: up, b: upMax })],
      [lm.stars[2], t('starC'), t('starCProgress', { x: pct(s.bandBest, lang, false) })],
    ];
    box.innerHTML = `<div class="sect">${t('starsTitle')}</div>` + rows.map(([on, a, b]) => `<div class="s">${ICON.star(on)}<div><b>${esc(a)}</b><div class="st">${esc(b)}</div></div></div>`).join('');
    return box;
  }

  // ---------------- map markers ----------------
  markers: Map<string, HTMLElement> = new Map();

  updateMarkers(now: number): void {
    const g = this.g;
    const s = g.s;
    const m = this.map;
    const host = $('#markers');
    const N = names();
    const lang = getLang();
    const used = new Set<string>();
    const get = (key: string, make: () => HTMLElement): HTMLElement => {
      used.add(key);
      let e = this.markers.get(key);
      if (!e) { e = make(); host.appendChild(e); this.markers.set(key, e); }
      return e;
    };
    // markers stay between the header and the drawer (visible part of the map)
    const clampPos = (x: number, y: number, w: number, hh: number): [number, number] => m.clampToVisible(x, y, 8, w, hh);
    // region labels
    for (let k = 1; k <= Math.min(8, s.region + 1); k++) {
      const e = get('rl' + k, () => h('div', 'rlabel'));
      const [wx, wy] = m.map.regions[k].label;
      const [x, y] = m.worldToCss(wx, wy);
      e.style.left = `${x}px`; e.style.top = `${y}px`;
      setText(e, N.r[k]);
      e.hidden = k > s.region || m.zoom < 0.25 && k < s.region - 2 || !m.isVisible(x, y, 12);
      toggle(e, 'lit', s.ver[k] > 0);
      toggle(e, 'day', m.isDayAt(wx - 80) || m.isDayAt(wx + 80));
      toggle(e, 'short', s.last.shortage && m.isDayAt(wx));
    }
    // next substation marker
    // in the first sheet the hamlet shows up once the hut has its second bulb (05 3.4)
    if (s.region < 8 && s.erz[0] > 0 && (s.region > 0 || s.ver[0] >= 2)) {
      const k = s.region + 1;
      const e = get('sub', () => {
        const b = h('button', 'marker sub');
        // pointerdown: the ring redraws every second, a click could fall between two redraws
        const buy = (): void => { if (g.buyRegion() !== 'ok') { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); } this.updateList(); };
        b.addEventListener('pointerdown', (e) => { if (e.button > 0) return; e.stopPropagation(); buy(); });
        b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); buy(); } });
        return b;
      });
      const p = g.ec.region[k];
      const frac = Math.min(1, s.money / p);
      const [wx, wy] = m.map.subs[k];
      const [x0, y0] = m.worldToCss(wx, wy);
      const w = e.offsetWidth || 160;
      const hh = e.offsetHeight || 44;
      const [x, y] = clampPos(x0, y0, w, hh);
      e.style.left = `${x}px`; e.style.top = `${y}px`;
      const C = 2 * Math.PI * 15;
      setHTML(e, `<svg class="ringw" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" fill="none" stroke="#CFC5AA" stroke-width="3"/><circle class="ring" cx="18" cy="18" r="15" fill="none" stroke="#8A4B00" stroke-width="3" stroke-dasharray="${(frac * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 18 18)"/></svg><span>${sr(t('substation'))}<em>${esc(N.r[k])}</em> ${num(p, lang)}${sr(t('thaler'))}</span>`);
      toggle(e, 'ready', frac >= 1);
    }
    // fault markers (crank at the gap)
    for (const f of s.faults) {
      const e = get('f' + f.region, () => {
        const b = h('button', 'marker faultm', ICON.crank);
        b.setAttribute('aria-label', t('lineDown', { n: 5 }));
        b.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); this.crankTap(); });
        return b;
      });
      const pos = m.faultPos.get(f.region);
      if (pos) {
        const [x0, y0] = m.worldToCss(pos[0], pos[1]);
        const [x, y] = clampPos(x0, y0 - 36, 52, 52);
        e.style.left = `${x}px`; e.style.top = `${y}px`;
        e.hidden = false;
      } else e.hidden = true;
    }
    // the capital is far away: an edge mark shows the way once the cities are near
    if (s.region >= 4 && s.region < 8) {
      const e = get('cap', () => { const d = h('div', 'edgem'); d.setAttribute('aria-hidden', 'true'); d.innerHTML = '<i>→</i><span></span>'; return d; });
      const [wx, wy] = m.map.regions[8].label;
      const em = m.edgeMarker(wx, wy, 10, 120, 30);
      e.hidden = em.inside;
      if (!em.inside) {
        e.style.left = `${em.x}px`; e.style.top = `${em.y}px`;
        (e.firstElementChild as HTMLElement).style.transform = `rotate(${em.angle}rad)`;
        setText(e.lastElementChild as HTMLElement, t('capitalEdge'));
      }
    }
    // ball lightning hit area
    if (s.ball && m.ballPos) {
      const e = get('ball', () => {
        const b = h('button', 'marker ballbtn');
        b.setAttribute('aria-label', t('ballChip'));
        b.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); this.catchBall(b); });
        return b;
      });
      const [x, y] = m.worldToCss(m.ballPos[0], m.ballPos[1]);
      e.style.left = `${x}px`; e.style.top = `${y}px`;
      // under the header or the drawer the chip takes over
      e.hidden = !m.isVisible(x, y, 24);
    }
    for (const [k, e] of this.markers) if (!used.has(k)) { e.remove(); this.markers.delete(k); }
    this.updateChips(now);
  }

  catchBall(at?: HTMLElement): void {
    if (!this.g.catchBall()) return;
    this.audio.bell();
    if (at) {
      const r = h('div', 'ring-burst');
      r.style.left = at.style.left; r.style.top = at.style.top;
      $('#markers').appendChild(r);
      setTimeout(() => r.remove(), 700);
    }
  }

  updateChips(_now: number): void {
    const g = this.g;
    const s = g.s;
    const N = names();
    const box = $('#chips');
    const want: string[] = [];
    const ballOutside = s.ball && (!this.map.ballPos || this.isPhone());
    for (const f of s.faults.slice(0, 2)) want.push('f' + f.region + ':' + f.taps + ':' + (g.crewIn(f) ?? ''));
    if (ballOutside && want.length < 2) want.push('ball');
    const key = want.join(',') + getLang();
    if ((box as HTMLElement & { _k?: string })._k === key) return;
    (box as HTMLElement & { _k?: string })._k = key;
    box.innerHTML = '';
    for (const f of s.faults.slice(0, 2)) {
      const b = h('button', 'chip');
      const seg = (i: number): string => {
        const a0 = (i / 5) * 2 * Math.PI + 0.08;
        const a1 = ((i + 1) / 5) * 2 * Math.PI - 0.08;
        const p = (a: number): string => `${20 + 16 * Math.sin(a)} ${20 - 16 * Math.cos(a)}`;
        return `<path d="M${p(a0)} A16 16 0 0 1 ${p(a1)}" fill="none" stroke="${i < f.taps ? '#8A4B00' : '#CFC5AA'}" stroke-width="4"/>`;
      };
      const crew = g.crewIn(f);
      b.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true">${[0, 1, 2, 3, 4].map(seg).join('')}</svg><span>${esc(f.storm ? t('storm', { n: 5 }) : t('lineDown', { n: 5 }))}<small>${esc(N.r[f.region])}${crew !== null ? ' · ' + esc(t('crewIn', { x: fclock(crew) })) : ''}</small></span>`;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.crankTap(); });
      box.appendChild(b);
    }
    if (ballOutside && s.faults.length < 2) {
      const b = h('button', 'chip calm');
      b.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="5" fill="#8A4B00"/>${Array.from({ length: 12 }, (_, i) => `<circle cx="${20 + 11 * Math.cos(i * 0.5236)}" cy="${20 + 11 * Math.sin(i * 0.5236)}" r="1.2" fill="#8A4B00"/>`).join('')}</svg><span>${esc(t('ballChip'))}</span>`;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.catchBall(); });
      b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') this.catchBall(); });
      box.appendChild(b);
    }
  }

  isPhone(): boolean { return window.matchMedia('(max-width: 599px)').matches; }

  // ---------------- crank ----------------
  crankTap(): void {
    this.g.crank();
    this.audio.unlock();
    this.audio.crank(this.g.s.swing);
    this.lastCrankTap = performance.now();
    this.touchedCrank = true;
    const ic = $('#crankbtn .ico');
    if (ic) ic.style.transform = `rotate(${((performance.now() / 50) % 8) * 45}deg)`;
  }

  updateCrank(now: number): void {
    const g = this.g;
    const s = g.s;
    const btn = $('#crankbtn');
    const show = s.erz[0] === 0 || (s.faults.length > 0 && this.isPhone());
    toggle(btn, 'hide', !show);
    // during a fault (after the first windmill) the crank is a small button at the side, not a centrepiece
    toggle(btn, 'fault', s.erz[0] > 0);
    btn.setAttribute('aria-hidden', String(!show));
    (btn as HTMLButtonElement).tabIndex = show ? 0 : -1;
    // hand hint after 5 s without a tap in phase 1
    const hand = $('#hand');
    const needHand = s.erz[0] === 0 && !this.touchedCrank && now > 5000 + (this as unknown as { startAt: number }).startAt;
    hand.hidden = !needHand;
    if (needHand) {
      const r = btn.getBoundingClientRect();
      const host = $('#mapwrap').getBoundingClientRect();
      hand.style.left = `${r.left - host.left + r.width * 0.55}px`;
      hand.style.top = `${r.top - host.top + r.height * 0.45}px`;
    }
  }

  // ---------------- input ----------------
  bindMap(): void {
    const wrap = $('#mapwrap');
    const ptrs = new Map<number, [number, number]>();
    let down: [number, number] | null = null;
    let moved = false;
    let pinch0 = 0;
    let pinchZi = 0;
    let lastTap = 0;
    wrap.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button, #hud')) return; // the header (bar, quest line) is not map
      wrap.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 1) { down = [e.clientX, e.clientY]; moved = false; }
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]);
        pinchZi = this.map.zi;
      }
      this.inputHook();
    });
    wrap.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId)) return;
      const prev = ptrs.get(e.pointerId)!;
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 1 && down) {
        if (!moved && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) moved = true;
        if (moved) this.map.pan(e.clientX - prev[0], e.clientY - prev[1]);
      } else if (ptrs.size === 2) {
        moved = true;
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const steps = Math.round(Math.log2(d / Math.max(1, pinch0)));
        const r = wrap.getBoundingClientRect();
        this.map.setZoom(pinchZi - steps, [(a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top]);
      }
    });
    const up = (e: PointerEvent): void => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (ptrs.size === 0 && down && !moved) {
        const r = wrap.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        const now = performance.now();
        if (now - lastTap < 300 && this.isPhone()) { this.map.focusRegion(this.g); lastTap = 0; }
        else {
          lastTap = now;
          if (!this.map.tap(x, y, this.g) && this.g.s.erz[0] === 0) this.crankTap();
        }
      }
      if (ptrs.size === 0) down = null;
    };
    wrap.addEventListener('pointerup', up);
    wrap.addEventListener('pointercancel', up);
    wrap.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = wrap.getBoundingClientRect();
      const now = performance.now();
      const last = (wrap as HTMLElement & { _w?: number })._w ?? 0;
      if (now - last < 180) return;
      (wrap as HTMLElement & { _w?: number })._w = now;
      this.map.setZoom(this.map.zi + (e.deltaY > 0 ? 1 : -1), [e.clientX - r.left, e.clientY - r.top]);
      this.inputHook();
    }, { passive: false });
    this.map.onTapSite = (k) => {
      const r = this.g.buyCon(k, 1);
      if (r === 'ok') this.audio.vibrate(this.settings.vibration);
      this.updateList();
    };
    this.map.onTapHut = () => this.crankTap();
    this.map.onTapGen = (i, x, y) => this.showGenInfo(i, x, y);
    // crank button: tap = 1, hold > 300 ms = 2 taps/s
    const cb = $('#crankbtn');
    cb.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.crankTap();
      this.inputHook();
      window.clearTimeout(this.holdTimer);
      this.holdTimer = window.setTimeout(() => { this.g.holding = true; }, 300);
    });
    const release = (): void => { window.clearTimeout(this.holdTimer); this.g.holding = false; };
    cb.addEventListener('pointerup', release);
    cb.addEventListener('pointercancel', release);
    cb.addEventListener('pointerleave', release);
    cb.addEventListener('contextmenu', (e) => e.preventDefault());
    cb.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.crankTap(); });
  }

  inputHook: () => void = () => undefined;

  showGenInfo(i: number, x: number, y: number): void {
    const g = this.g;
    const s = g.s;
    const lang = getLang();
    this.infoEl?.remove();
    const e = h('div', 'ginfo');
    const n = s.erz[i];
    const next = MILESTONES.find((m) => m > n);
    const loss = lineLoss(s, g.ec, s.last.sun);
    e.innerHTML = `<b>${esc(this.genName(i))}</b> ×${n}<br>${watt(genPower(s, g.ec, i, s.last.wind, s.last.sun) * (1 - loss), lang)}${next ? `<br>×2 @${next}` : ''}`;
    e.style.left = `${Math.min(x + 10, this.map.cssW - 160)}px`;
    e.style.top = `${Math.max(this.map.insets.top + 4, y - 70)}px`;
    $('#mapwrap').appendChild(e);
    this.infoEl = e;
    setTimeout(() => { if (this.infoEl === e) { e.remove(); this.infoEl = null; } }, 2500);
  }

  bindKeys(): void {
    document.addEventListener('keydown', (e) => {
      const tgt = e.target as HTMLElement;
      if (document.querySelector('#globe:not([hidden])')) return;
      if (tgt.closest('input,select,textarea') || tgt.closest('.overlay:not([hidden])')) {
        if (e.key === 'Escape') this.hooks.openMenu();
        return;
      }
      this.inputHook();
      const k = e.key;
      const s = this.g.s;
      if (k === 'Escape') { this.hooks.openMenu(); return; }
      if (!this.settings.shortcuts || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((k === ' ' && !(tgt instanceof HTMLButtonElement)) || k === 'c' || k === 'C') {
        if (s.erz[0] === 0 || s.faults.length) { e.preventDefault(); this.crankTap(); }
        return;
      }
      if (k === 'b' || k === 'B') { this.catchBall(); return; }
      if (k === 'm' || k === 'M') { this.cycleQty(); return; }
      if (k === 'u' || k === 'U') { this.settings.muted = !this.settings.muted; this.audio.muted = this.settings.muted; this.audio.applyVolumes(); return; }
      if (k === 'h' || k === 'H') { this.map.focusRegion(this.g); return; }
      if (k === '+' || k === '=') { this.map.setZoom(this.map.zi - 1); return; }
      if (k === '-' || k === '_') { this.map.setZoom(this.map.zi + 1); return; }
      const step = 40;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') { this.map.pan(step, 0); e.preventDefault(); return; }
      if (k === 'ArrowRight' || k === 'd' || k === 'D') { this.map.pan(-step, 0); e.preventDefault(); return; }
      if (k === 'ArrowUp' || k === 'w' || k === 'W') { this.map.pan(0, step); e.preventDefault(); return; }
      if (k === 'ArrowDown' || k === 's' || k === 'S') { this.map.pan(0, -step); e.preventDefault(); return; }
      if (k === 'p' || k === 'P') {
        const fid = (document.activeElement as HTMLElement | null)?.dataset?.fid ?? '';
        const m = /^(?:con|pk)(\d)$/.exec(fid);
        if (m) {
          const j = +m[1];
          const pkb = document.querySelector<HTMLElement>(`[data-fid="pk${j}"]`);
          if (pkb && !pkb.hidden) pkb.click();
          this.updateList();
        }
        return;
      }
      const code = e.code;
      const dm = /^Digit(\d)$/.exec(code);
      if (dm && e.repeat) return; // held keys do not keep buying
      if (dm) {
        const d = +dm[1];
        if (e.shiftKey && d >= 1 && d <= 9) {
          const j = d - 1;
          if (s.ver[j] < VMAX[j]) this.g.buyCon(j, this.qty); else this.g.buyUp(j);
        } else if (!e.shiftKey && d >= 1 && d <= 8) {
          const i = d - 1;
          if (this.g.ec.erz[i].kind === 'gas' && !s.gasBuilt) return; // never the first gas plant by key (star a)
          this.g.buyGen(i, this.qty);
        }
        this.updateList();
      }
    });
  }

  // ---------------- events -> feedback ----------------
  onEvents(evs: GameEvent[], now: number): void {
    const N = names();
    const lang = getLang();
    for (const ev of evs) {
      switch (ev.type) {
        case 'buy': {
          const b = ev.ev;
          if (b.kind === 'con') { this.map.connected(b.j, b.n - 1, now); this.audio.connect(b.j); if (b.j === 0) this.audio.bulbOn(); }
          if (b.kind === 'gen') { this.audio.generator(); this.map.syncSlots(this.g); if (b.i === 0 && b.n === 1) { this.map.focusRegion(this.g); this.sig = ''; } }
          if (b.kind === 'region') { this.audio.chord(); this.map.focusRegion(this.g); this.sig = ''; }
          if (b.kind === 'up') this.audio.chord(undefined, 0.05);
          break;
        }
        case 'lit': {
          if (ev.region === 0) break;
          this.map.litPulse.set(ev.region, now);
          const s = this.g.s;
          this.moment(t('lit', { x: N.r[ev.region] }), t('litStats', { n: VMAX[ev.region], w: watt(VMAX[ev.region] * this.g.ec.ver[ev.region].D, lang), t: fclock(s.t) }));
          break;
        }
        case 'unit': this.map.unitPulse = now; this.moment(ev.level === 1 ? '1 kW' : ev.level === 2 ? '1 MW' : '1 GW', t(('unit' + ev.level) as 'unit1')); break;
        case 'genMilestone': this.moment(t('milestoneGen', { g: this.genName(ev.i), n: ev.n }), ''); this.map.syncSlots(this.g); break;
        case 'fault': this.audio.fault(); setText($('#live'), ev.storm ? t('storm', { n: 5 }) : t('lineDown', { n: 5 })); break;
        case 'fixed': if (ev.by === 'player') this.audio.chord(); this.audio.vibrate(this.settings.vibration && ev.by === 'player'); break;
        case 'ball': this.audio.ball(); break;
        case 'sunrise': this.audio.sunrise(); this.moment(t('sunrise'), t('sunriseText')); break;
        case 'ended': this.audio.finale(9); this.hooks.openEnd(); break;
        case 'star': break;
        case 'poor': break;
        case 'shortage': break;
      }
    }
  }

  moment(title: string, text: string): void {
    const now = performance.now();
    const start = Math.max(now, this.momentUntil);
    this.moments.push({ title, text, until: start + 2200 });
    this.momentUntil = start + 2200;
  }

  updateMoment(now: number): void {
    const el = $('#moment');
    while (this.moments.length && this.moments[0].until < now) this.moments.shift();
    const m = this.moments[0];
    if (!m || m.until - 2200 > now) { el.hidden = true; return; }
    el.hidden = false;
    setHTML(el, `<h2>${esc(m.title)}</h2>${m.text ? `<p>${esc(m.text)}</p>` : ''}`);
  }
}
