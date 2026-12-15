// Quest line (05-ueberarbeitung.md 3.2, 05-pruefung-technik.md 1.1). Pure: reads the game, writes only the
// QuestState (hysteresis and minimum duration). Text comes from the dictionary in the UI.
import { DAY, UPGRADE_MAX, VMAX } from './config';
import type { Game } from './game';
import { peakForecast } from './hints';
import { candidates, currentD0, genCost } from './package';
import { genPower, lineLoss, mult, priceCon, priceGen } from './sim';

export type QuestKey =
  | 'fault' | 'mill' | 'bulb2' | 'short' | 'peak' | 'hut' | 'save' | 'connect' | 'capital' | 'fullday' | 'starB' | 'done';

export interface Quest {
  k: QuestKey;
  a?: number;
  b?: number;
  region?: number;
  /** generator index (short) or consumer index (connect, capital, bulb2, hut) */
  i?: number;
  /** generator count of the suggested step (short) */
  n?: number;
  /** watts: missing power (short, peak) */
  w?: number;
  secs?: number;
  /** connect: surplus is sold (from the industrial plain) */
  export?: boolean;
}

export interface QuestState {
  q: Quest | null;
  /** game time s.t when the current quest was shown */
  since: number;
  /** s.t since coverage < 95 % (-1 = not running) */
  shortSince: number;
  /** s.t since coverage >= 100 % (-1 = not running) */
  okSince: number;
  /** shortage after hysteresis */
  short: boolean;
}

export const QUEST_MIN_SECS = 8;
export const SHORT_ON = 0.95;
export const SHORT_OFF = 1.0;
export const SHORT_SECS = 5;

export function newQuestState(): QuestState {
  return { q: null, since: 0, shortSince: -1, okSince: -1, short: false };
}

/** coverage S/D of the last tick (delivered incl. crank, storage and gas over demand) */
export function coverage(g: Game): number {
  const L = g.s.last;
  return L.D > 0 ? L.S / L.D : 1;
}

function updateShortage(g: Game, st: QuestState): void {
  const t = g.s.t;
  const cov = coverage(g);
  if (cov < SHORT_ON) {
    if (st.shortSince < 0) st.shortSince = t;
    st.okSince = -1;
  } else if (cov >= SHORT_OFF) {
    if (st.okSince < 0) st.okSince = t;
    st.shortSince = -1;
  } else {
    st.shortSince = -1;
    st.okSince = -1;
  }
  if (!st.short && st.shortSince >= 0 && t - st.shortSince >= SHORT_SECS) st.short = true;
  else if (st.short && st.okSince >= 0 && t - st.okSince >= SHORT_SECS) st.short = false;
}

function upSum(g: Game): number { return g.s.aus.reduce((a, b) => a + b, 0); }
const UP_TOTAL = UPGRADE_MAX.reduce((a, b) => a + b, 0);

function starBOpen(g: Game): boolean {
  const lm = g.meta.lands[g.s.land];
  return !(lm && lm.stars[1]) && upSum(g) < UP_TOTAL;
}

/** any consumer with room that the player can pay right now */
function consumerAffordable(g: Game): boolean {
  const s = g.s;
  for (let j = 0; j <= Math.min(8, s.region); j++) {
    if (s.ver[j] < VMAX[j] && priceCon(s, g.ec, j) <= s.money) return true;
  }
  return false;
}

/** seconds to the evening peak (only from small towns), or null */
function peakSecs(g: Game): number | null {
  const s = g.s;
  if (s.region < 5) return null;
  const ph = ((((s.t - s.dayStart) % DAY) + DAY) % DAY) / DAY;
  return (g.ec.land.dayShare - ph) * DAY;
}

/** missing power: the worst of the last tick and the last 10 window entries, with 5 % reserve */
function missingW(g: Game): number {
  const s = g.s;
  const L = s.last;
  let need = L.D * 1.05 - L.S;
  for (const x of s.win.slice(-10)) need = Math.max(need, 0.05 * x[3] - x[2]);
  return need;
}

/** next step against a shortage: the deficitFix() choice (cheapest type covering the deficit at today's weather)
 * if at least half affordable, else the cheapest single generator that helps. Mirrors Game.deficitFix() but
 * works with the debounced shortage (s.last may already be covered). */
export function shortStep(g: Game): { i: number; n: number; price: number; w: number } | null {
  const s = g.s;
  const ec = g.ec;
  const L = s.last;
  const need = Math.max(missingW(g), 0);
  const loss = lineLoss(s, ec, L.sun);
  let best: { i: number; n: number; price: number } | null = null;
  // fallback: the type with the most watts per thaler (a cheap windmill that adds 0.01 % of the gap is no advice)
  let eff: { i: number; price: number; wpt: number; unit: number } | null = null;
  for (const i of candidates(s, ec, s.gasBuilt)) {
    const unit = genPower(s, ec, i, L.wind, L.sun, 1) * mult(s.erz[i]) * (1 - loss);
    if (unit <= 0) continue;
    const n = Math.max(1, Math.ceil(need / unit));
    const c = genCost(s, ec, i, n);
    if (!best || c < best.price) best = { i, n, price: c };
    const p1 = priceGen(s, ec, i);
    if (!eff || unit / p1 > eff.wpt) eff = { i, price: p1, wpt: unit / p1, unit };
  }
  if (!best || !eff) return null;
  if (s.money >= 0.5 * best.price) return { ...best, w: need };
  // as many of the most efficient type as the money buys now (at least one)
  let n = 1;
  while (n < 100 && genCost(s, ec, eff.i, n + 1) <= s.money && n * eff.unit < need) n++;
  return { i: eff.i, n, price: genCost(s, ec, eff.i, n), w: need };
}

// ---------------- the rules (strict conditions) ----------------

function rFault(g: Game): Quest | null {
  const f = g.s.faults[0];
  return f ? { k: 'fault', region: f.region, a: Math.min(5, f.taps), b: 5 } : null;
}
function rMill(g: Game): Quest | null {
  const s = g.s;
  return s.erz[0] === 0 ? { k: 'mill', i: 0, a: s.money, b: priceGen(s, g.ec, 0) } : null;
}
function rBulb2(g: Game): Quest | null {
  const s = g.s;
  return s.region === 0 && s.ver[0] < 2 ? { k: 'bulb2', i: 0, a: s.ver[0], b: 2 } : null;
}
function qShort(g: Game): Quest {
  const s = g.s;
  const st = shortStep(g);
  return st ? { k: 'short', i: st.i, n: st.n, w: st.w, a: s.money, b: st.price } : { k: 'short', w: missingW(g), a: s.money };
}
function qPeak(g: Game, secs: number, f: number): Quest {
  const D = currentD0(g.s, g.ec) * 1.35;
  return { k: 'peak', secs: Math.max(0, secs), w: Math.max(0, -f * D) };
}
function rPeak(g: Game): Quest | null {
  const secs = peakSecs(g);
  if (secs === null || !(secs > 0 && secs < 60)) return null;
  const f = peakForecast(g);
  return f < 0 ? qPeak(g, secs, f) : null;
}
function rHut(g: Game): Quest | null {
  const s = g.s;
  return s.region === 0 && s.ver[0] < VMAX[0] ? { k: 'hut', i: 0, a: s.ver[0], b: VMAX[0] } : null;
}
function qSave(g: Game): Quest {
  const s = g.s;
  return { k: 'save', region: s.region + 1, a: s.money, b: g.ec.region[s.region + 1] };
}
function saveFirst(g: Game): boolean {
  const s = g.s;
  return s.region < 8 && s.money >= 0.5 * g.ec.region[s.region + 1];
}
function rSave(g: Game): Quest | null {
  const s = g.s;
  if (s.region >= 8) return null;
  return saveFirst(g) || !consumerAffordable(g) ? qSave(g) : null;
}
/** youngest region with room (consumer index), or -1 */
function connectTarget(g: Game): number {
  const s = g.s;
  for (let j = Math.min(8, s.region); j >= 1; j--) if (s.ver[j] < VMAX[j]) return j;
  return -1;
}
function qConnect(g: Game, j: number): Quest {
  const s = g.s;
  return { k: 'connect', region: j, i: j, a: s.ver[j], b: VMAX[j], export: s.region >= 4 && s.last.exportW > 0 };
}
function rConnect(g: Game): Quest | null {
  const s = g.s;
  if (s.region >= 8) return null;
  const j = connectTarget(g);
  if (j < 0) return null;
  const L = s.last;
  const reserve = L.D > 0 ? (L.S - L.D) / L.D : 1;
  return reserve > 0.05 ? qConnect(g, j) : null;
}
function rCapital(g: Game): Quest | null {
  const s = g.s;
  return s.region === 8 && s.ver[8] < VMAX[8] ? { k: 'capital', region: 8, i: 8, a: s.ver[8], b: VMAX[8] } : null;
}
function rFullday(g: Game): Quest | null {
  const s = g.s;
  return s.ver[8] >= VMAX[8] && !s.ended ? { k: 'fullday', a: s.full, b: DAY } : null;
}
function rEnd(g: Game): Quest | null {
  if (!g.s.ended) return null;
  return starBOpen(g) ? { k: 'starB', a: upSum(g), b: UP_TOTAL } : { k: 'done' };
}

/** the rules of 3.2 in order, without minimum duration */
function candidate(g: Game, st: QuestState): Quest {
  const s = g.s;
  const r = rFault(g) ?? rMill(g) ?? rBulb2(g);
  if (r) return r;
  if (st.short) {
    // rule 7 before rule 4 when the next substation is half paid and coverage is above 90 %
    if (saveFirst(g) && coverage(g) > 0.9) return qSave(g);
    return qShort(g);
  }
  const r2 = rPeak(g) ?? rHut(g) ?? rSave(g) ?? rConnect(g) ?? rCapital(g) ?? rFullday(g) ?? rEnd(g);
  if (r2) return r2;
  // fallback below the capital: no consumer to add with reserve -> save for the next substation (no gap in the chain)
  return s.region < 8 ? qSave(g) : { k: 'done' };
}

/** a shown quest that the player completed or that no longer makes sense (may be replaced before 8 s) */
function obsolete(g: Game, q: Quest): boolean {
  const s = g.s;
  switch (q.k) {
    case 'fault': return true;
    case 'mill': return s.erz[0] > 0;
    case 'bulb2': return s.region !== 0 || s.ver[0] >= 2;
    case 'hut': return s.region !== 0 || s.ver[0] >= VMAX[0];
    // shortage and peak end on their own (weather, clock): keep them the full 8 s so the line does not flicker
    case 'short': return false;
    case 'peak': return s.region < 5;
    case 'save': return s.region !== (q.region ?? 0) - 1;
    case 'connect': return q.i === undefined || s.ver[q.i] >= VMAX[q.i] || q.i > s.region;
    case 'capital': return s.region !== 8 || s.ver[8] >= VMAX[8];
    case 'fullday': return s.ended || s.ver[8] < VMAX[8];
    case 'starB': return !s.ended || !starBOpen(g);
    case 'done': return !s.ended;
  }
}

/** fresh numbers for a held quest */
function refresh(g: Game, q: Quest): Quest {
  const s = g.s;
  switch (q.k) {
    case 'short': return qShort(g);
    case 'peak': {
      const secs = peakSecs(g);
      return qPeak(g, secs ?? 0, peakForecast(g));
    }
    case 'save': return { ...q, a: s.money };
    case 'connect': return q.i !== undefined ? qConnect(g, q.i) : q;
    default: {
      const r = rMill(g) ?? rBulb2(g);
      if (r && r.k === q.k) return r;
      for (const f of [rHut, rCapital, rFullday, rEnd]) {
        const x = f(g);
        if (x && x.k === q.k) return x;
      }
      return q;
    }
  }
}

/** Current quest. Updates `st` (hysteresis and minimum duration, clock s.t). Only reads the game. */
export function quest(g: Game, st: QuestState): Quest {
  const t = g.s.t;
  updateShortage(g, st);
  const next = candidate(g, st);
  const prev = st.q;
  if (prev && prev.k !== next.k && next.k !== 'fault' && prev.k !== 'fault'
    && t - st.since < QUEST_MIN_SECS && !obsolete(g, prev)) {
    st.q = refresh(g, prev);
    return st.q;
  }
  if (!prev || prev.k !== next.k || prev.region !== next.region || prev.i !== next.i) st.since = t;
  st.q = next;
  return next;
}

/** progress 0..1 for the thin bar under the quest line, or null when there is none */
export function questProgress(q: Quest): number | null {
  if (q.k === 'peak' || q.k === 'done') return null;
  if (q.a === undefined || q.b === undefined || !(q.b > 0)) return null;
  return Math.max(0, Math.min(1, q.a / q.b));
}
