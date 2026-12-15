// Guide: cartouche, grid book line, coach marks (05-ueberarbeitung.md 2.2, 2.5, 2.6, 3.1, 3.3).
// The story and coach triggers are pure state queries (core/story.ts); this module adds the timing, the
// quiet rule (log silently what is already true) and the DOM. Nothing here changes the simulation.
import type { Game, LogEntry } from '../core/game';
import { dueCoach, dueStory, dueWorldStory, gasConfirmAhead, millAffordable, upgradeReady } from '../core/story';
import { names, t } from '../i18n';
import type { MapView } from '../render/mapview';
import { $, h, esc, setText } from './dom';

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
export function roman(n: number): string { return ROMAN[n] ?? String(n); }

/** text of a grid book entry in the current language */
export function logText(k: string, land: number): string {
  const N = names();
  if (k === 'intro') {
    const key = landKey(land);
    return `${t(('intro1_' + key) as 'intro1_vale')} ${t(('intro2_' + key) as 'intro2_vale')}`;
  }
  if (k.startsWith('lit:')) return t('s_lit', { x: N.r[+k.slice(4)] ?? '' });
  if (k === 'done') return t('s_done', { n: roman(land) });
  const key = ('s_' + k) as 's_light';
  const txt = t(key);
  return txt === undefined ? '' : txt;
}

function landKey(land: number): string { return ['vale', 'vale', 'coast', 'dunes', 'highlands', 'isles'][land] ?? 'vale'; }

/** seconds the light has held: trailing seconds without shortage */
function lightHeld(g: Game): number {
  const w = g.s.win;
  let n = 0;
  for (let i = w.length - 1; i >= 0 && !w[i][0]; i--) n++;
  return n;
}

interface Coach { k: string; el: HTMLElement; target: () => HTMLElement | null; shownAt: number; seenMarked: boolean }

export class Guide {
  carto: HTMLElement;
  line: HTMLElement;
  coachEl: HTMLElement | null = null;
  coach: Coach | null = null;
  queue: string[] = [];
  lineUntil = 0;
  lineNext = 0;
  cartoAt = 0;
  millAt = -1;
  litMomentAt = 0;
  sunAt = 0;
  affordAt = -1;
  /** the light held 2 s at least once while the cartouche was up */
  heldOk = false;
  pc = window.matchMedia('(pointer: fine)').matches;
  /** set while a dialog is open or the game is catching up */
  paused = () => false;

  constructor(public game: () => Game, public map: MapView, public onQuestOn: (on: boolean) => void, public onLayout: () => void) {
    this.carto = h('div', 'carto');
    this.carto.setAttribute('role', 'note');
    this.carto.hidden = true;
    this.line = h('div', 'logline');
    this.line.setAttribute('aria-hidden', 'true');
    this.line.hidden = true;
    const wrap = $('#mapwrap');
    wrap.appendChild(this.carto);
    wrap.appendChild(this.line);
    // a tap anywhere except the crank closes the coach mark, without swallowing the tap
    window.addEventListener('pointerdown', (e) => {
      if (!this.coach) return;
      const tg = e.target as HTMLElement;
      if (tg.closest('#crankbtn')) return;
      this.closeCoach(true);
    }, { capture: true, passive: true });
  }

  get g(): Game { return this.game(); }
  get log(): LogEntry[] { const m = this.g.meta; if (!m.log) m.log = []; return m.log; }
  get seen(): string[] { const m = this.g.meta; if (!m.seen) m.seen = []; return m.seen; }

  logged(land = this.g.s.land): Set<string> { return new Set(this.log.filter((e) => e.land === land).map((e) => e.k)); }
  loggedAt(land = this.g.s.land): Map<string, number> { return new Map(this.log.filter((e) => e.land === land).map((e) => [e.k, e.t])); }

  add(k: string, land = this.g.s.land): void {
    if (this.log.some((e) => e.k === k && e.land === land)) return;
    this.log.push({ k, land, t: this.g.s.t });
    if (this.log.length > 300) this.log.splice(0, this.log.length - 300);
    this.sideSig = '';
  }

  sideSig = '';
  /** PC and tablet landscape: the free space under the list shows the last grid book entries (05 4.4) */
  updateSide(): void {
    const el = document.getElementById('sidelog');
    if (!el) return;
    const wide = window.matchMedia('(min-width: 900px) and (orientation: landscape)').matches;
    const land = this.g.s.land;
    const last = this.log.filter((e) => e.land === land && e.k !== 'intro').slice(-5).reverse();
    const sig = `${wide}|${land}|${last.map((e) => e.k).join(',')}|${t('logbook')}`;
    if (sig === this.sideSig) return;
    this.sideSig = sig;
    el.hidden = !wide || !last.length;
    if (el.hidden) return;
    el.innerHTML = `<div class="sect">${esc(t('logbook'))}</div><ol class="log">${last.map((e) => `<li>${esc(logText(e.k, e.land))}</li>`).join('')}</ol>`;
  }

  /** quiet rule (05 2.6): write everything that is already true without showing it */
  quiet(intro: 'auto' | 'yes' | 'no' = 'auto'): void {
    const g = this.g;
    const logged = this.logged();
    if (intro === 'yes' || (intro === 'auto' && (g.s.region > 0 || g.s.erz[0] > 0))) { this.add('intro'); logged.add('intro'); }
    // a fresh sheet keeps its own first lines (light, mill ...) for the player: log only what is already past
    if (logged.has('intro')) for (const k of dueStory(g, { lightHeld: lightHeld(g) }, logged, this.loggedAt())) if (k !== 'intro') this.add(k);
    for (const k of dueCoach(g, new Set(this.seen))) this.seen.push(k);
    if (g.s.erz[0] > 0 && !this.seen.includes('buy')) this.seen.push('buy');
    if (g.s.erz[0] > 0 && !this.seen.includes('keys')) this.seen.push('keys');
    this.queue = [];
  }

  /** after a catch-up: log silently, return the most important new entry for the night report */
  quietAfterCatchUp(): string | null {
    const before = new Set(this.log.map((e) => e.land + ':' + e.k));
    this.quiet();
    const fresh = this.log.filter((e) => !before.has(e.land + ':' + e.k));
    const pick = fresh.reverse().find((e) => e.k.startsWith('on') || e.k.startsWith('lit:') || e.k === 'dist4') ?? fresh[0];
    return pick ? logText(pick.k, pick.land) : null;
  }

  worldTick(w: Parameters<typeof dueWorldStory>[0]): void {
    const logged = this.logged(0);
    for (const k of dueWorldStory(w, logged)) { this.add(k, 0); this.enqueue(k, 0); }
  }

  enqueue(k: string, land = this.g.s.land): void {
    if (this.queue.length >= 2) return; // the rest stays in the book only
    this.queue.push(land + '|' + k);
  }

  questVisible(): boolean {
    const g = this.g;
    const lg = this.logged();
    return lg.has('intro') && !this.cartoOpen() && (lg.has('light') || g.s.erz[0] > 0 || g.s.region > 0);
  }

  cartoOpen(): boolean { return !this.carto.hidden; }

  tick(now: number): void {
    const g = this.g;
    const s = g.s;
    const lg = this.logged();
    // cartouche at the start of a sheet
    if (!lg.has('intro')) {
      if (this.carto.hidden) this.showCarto(now);
      if (lightHeld(g) >= 2) this.heldOk = true;
      if (now - this.cartoAt >= 8000 && (this.heldOk || s.erz[0] > 0)) { this.add('intro'); this.hideCarto(); }
    } else if (!this.carto.hidden) this.hideCarto();
    this.onQuestOn(this.questVisible());
    if (this.paused()) return;
    // story lines
    if (lg.has('intro')) {
      const due = dueStory(g, { lightHeld: lightHeld(g) }, lg, this.loggedAt()).filter((k) => k !== 'intro');
      for (const k of due) { this.add(k); this.enqueue(k); }
    }
    this.updateLine(now);
    this.updateCoach(now);
    this.updateSide();
  }

  showCarto(now: number): void {
    const g = this.g;
    const s = g.s;
    const N = names();
    const key = landKey(s.land);
    const dots = Array.from({ length: 9 }, (_, k) => `<i class="${s.region >= k && k > 0 ? 'on' : ''}"></i>`).join('');
    this.carto.innerHTML = `<div class="ch">${esc(t('atlasTitle'))} · ${esc(t('sheet'))} ${roman(s.land)} · ${esc(N.lands[s.land - 1])}</div>
      <p>${esc(t(('intro1_' + key) as 'intro1_vale'))}</p><p>${esc(t(('intro2_' + key) as 'intro2_vale'))}</p><p class="goal">${esc(t('intro3'))}</p>
      <div class="chap" aria-label="${esc(t('sheetGoal'))}">${dots}<span>${Math.max(0, s.region)}/8</span></div>`;
    this.carto.hidden = false;
    this.cartoAt = now;
    this.onLayout();
  }

  hideCarto(): void {
    this.carto.hidden = true;
    this.onLayout();
  }

  updateLine(now: number): void {
    if (now < this.lineUntil) return;
    if (!this.line.hidden) { this.line.hidden = true; this.lineNext = now + 13000; this.onLayout(); }
    if (now < this.lineNext || !this.queue.length || this.cartoOpen() || this.coach) return;
    const [land, k] = this.queue.shift()!.split('|');
    const txt = logText(k, +land);
    if (!txt) return;
    setText(this.line, txt);
    this.line.hidden = false;
    // while the crank is on screen the line sits at the top, else above the drawer
    this.line.classList.toggle('top', !$('#crankbtn').classList.contains('hide'));
    this.lineUntil = now + 7000;
    const live = document.getElementById('live');
    if (live) live.textContent = txt;
    this.onLayout();
  }

  // ---------------- coach marks ----------------
  target(k: string): () => HTMLElement | null {
    const q = (sel: string) => () => document.querySelector<HTMLElement>(sel);
    switch (k) {
      case 'buy': return q('[data-fid="gen0"]');
      case 'bar': case 'export': return q('#track');
      case 'station': return q('.marker.sub');
      case 'tabs': return q('.tabsrow');
      case 'upgrade': return () => { const j = upgradeReady(this.g); return j >= 0 ? document.querySelector<HTMLElement>(`[data-fid="con${j}"]`) : null; };
      case 'fault': return q('.marker.faultm:not([hidden])');
      case 'day': return q('#clockbox');
      case 'storage': return q('[data-fid^="sto"]');
      case 'ball': return q('.marker.ballbtn');
      case 'star': return () => { const i = this.g.ec.erz.findIndex((e) => e.kind === 'gas'); return i >= 0 ? document.querySelector<HTMLElement>(`[data-fid="gen${i}"]`) : null; };
      case 'world': return q('#globe canvas');
      case 'keys': return q('#crankbtn');
      default: return () => null;
    }
  }

  nextCoach(now: number): string | null {
    const g = this.g;
    const s = g.s;
    const seen = new Set(this.seen);
    // UI timers
    if (s.erz[0] > 0 && this.millAt < 0) this.millAt = now;
    if (millAffordable(g) && s.erz[0] === 0) { if (this.affordAt < 0) this.affordAt = now; } else this.affordAt = -1;
    const cand: string[] = [];
    if (!seen.has('buy') && this.affordAt >= 0 && now - this.affordAt > 10000 && !this.cartoOpen()) cand.push('buy');
    if (this.pc && !seen.has('keys') && s.erz[0] > 0 && seen.has('bar')) cand.push('keys');
    for (const k of dueCoach(g, seen)) {
      if (k === 'bar' && now - this.millAt < 3000) continue;
      if (k === 'star' && !gasConfirmAhead(g)) continue;
      cand.push(k);
    }
    if (document.querySelector('#globe:not([hidden])') && !seen.has('world')) cand.unshift('world');
    for (const k of cand) { const el = this.target(k)(); if (el && el.offsetParent !== null && el.getBoundingClientRect().width > 0) return k; }
    return null;
  }

  updateCoach(now: number): void {
    if (this.coach) {
      const c = this.coach;
      const tg = c.target();
      if (!tg || tg.offsetParent === null) { this.closeCoach(c.seenMarked); return; }
      if (!c.seenMarked && now - c.shownAt > 3000) { c.seenMarked = true; if (!this.seen.includes(c.k)) this.seen.push(c.k); }
      this.place(c.el, tg);
      return;
    }
    if (this.cartoOpen()) return;
    const k = this.nextCoach(now);
    if (!k) return;
    const el = h('div', 'coach');
    el.setAttribute('role', 'note');
    el.innerHTML = `<span>${esc(t(('c_' + k) as 'c_buy'))}</span>`;
    document.body.appendChild(el);
    this.coach = { k, el, target: this.target(k), shownAt: now, seenMarked: false };
    // a footnote asks for an action: it goes first, the grid book line waits
    if (!this.line.hidden) { this.line.hidden = true; this.lineUntil = 0; this.lineNext = now + 4000; }
    const tg = this.coach.target();
    if (tg) this.place(el, tg);
  }

  closeCoach(markSeen: boolean): void {
    const c = this.coach;
    if (!c) return;
    if (markSeen && !this.seen.includes(c.k)) this.seen.push(c.k);
    c.el.remove();
    this.coach = null;
  }

  place(el: HTMLElement, tg: HTMLElement): void {
    const r = tg.getBoundingClientRect();
    const W = window.innerWidth;
    const H = window.innerHeight;
    const w = Math.min(280, W - 24);
    el.style.width = `${w}px`;
    const eh = el.offsetHeight || 60;
    const below = r.bottom + 12 + eh < H - 8;
    const above = r.top - 12 - eh > 8;
    const down = below && (!above || r.top < H / 2);
    const cx = r.left + r.width / 2;
    const left = Math.max(12, Math.min(W - w - 12, cx - w / 2));
    const top = down ? r.bottom + 10 : r.top - 10 - eh;
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.classList.toggle('up', !down);
    el.style.setProperty('--ax', `${Math.round(Math.max(14, Math.min(w - 14, cx - left)))}px`);
  }

  reset(): void {
    this.closeCoach(false);
    this.queue = [];
    this.line.hidden = true;
    this.carto.hidden = true;
    this.lineUntil = 0;
    this.lineNext = 0;
    this.millAt = -1;
    this.affordAt = -1;
    this.heldOk = false;
    this.sideSig = '';
  }
}
