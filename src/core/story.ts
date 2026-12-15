// Story triggers (05-ueberarbeitung.md 2.3, 2.4, 2.6) and state-derived coach marks (3.3), mapped to state fields
// as in 05-pruefung-technik.md 1.2/1.3. Pure queries of the game state: no DOM, no i18n, no clock of their own.
// The caller keeps the log ({k, land, t}) and the seen list and applies the quiet rule: after loading without a
// log, at a land start with a head start, after catchUp or autoplay it logs everything returned here silently.
import { UPGRADE_MAX, VMAX } from './config';
import type { Game } from './game';
import { priceGen, priceUp } from './sim';
import type { WorldState } from './world';

export type StoryKey = string;

/** keys of sheet I (table 2.3) in table order; 'lit:<k>' stands for lit:1..lit:7 */
export const STORY_KEYS: readonly string[] = [
  'intro', 'light', 'mill', 'bulb2', 'hutfull', 'near1', 'on1', 'short', 'near2', 'on2', 'stove', 'near3', 'on3',
  'fault', 'near4', 'on4', 'ruin', 'export', 'near5', 'sunrise', 'dusk', 'store', 'crew', 'near6', 'on6', 'ctrl',
  'near7', 'on7', 'gas', 'ball', 'near8', 'on8', 'dist4', 'lit:<k>', 'done',
];

/** own lines of sheets II to V (table 2.4) by land key */
export const LAND_KEYS: Record<string, readonly string[]> = {
  vale: [],
  coast: ['surge', 'dike', 'tide'],
  dunes: ['heat', 'cooling', 'battery'],
  highlands: ['pump', 'pass'],
  isles: ['cable', 'lastisle'],
};

export const WORLD_KEYS: readonly string[] = ['w_intro', 'w_cable', 'w_night', 'w_done'];

export const LIT_MAX = 3;
export const RUIN_AFTER = 60;
/** sun share above which the Dunes count as "midday heat" */
export const HEAT_SUN = 0.7;

/** "halb bezahlt": the substation k is half paid (or already bought, so the log has no gap) */
function near(g: Game, k: number): boolean {
  const s = g.s;
  return s.region >= k || (s.region === k - 1 && s.money >= 0.5 * g.ec.region[k]);
}

function landKeyDue(g: Game, k: string): boolean {
  const s = g.s;
  const M = g.ec.land.mech;
  switch (k) {
    case 'surge': return s.faults.some((f) => f.storm);
    case 'dike': return s.dikes.length > 0;
    case 'tide': return M.tideAmp !== undefined && s.erz[3] > 0;
    case 'heat': return M.heat !== undefined && s.region >= 5 && s.last.sun >= HEAT_SUN;
    case 'cooling': return s.cooling;
    case 'battery': return s.sp[0] > 0;
    case 'pump': return s.sp[1] > 0;
    case 'pass': return s.passes.length > 0;
    case 'cable': return !!M.islands && s.region >= Math.min(...M.islands);
    case 'lastisle': return !!M.islands && s.region >= Math.max(...M.islands);
    default: return false;
  }
}

/**
 * Story keys whose trigger is true now and that are not logged yet, in table order.
 * `now.lightHeld`: seconds the light has held (UI). `loggedAt`: game time s.t of logged keys (for 'ruin').
 * Land keys are returned bare; the caller stores them with the land.
 */
export function dueStory(
  g: Game, now: { lightHeld: number }, logged: Set<string>, loggedAt?: Map<string, number>,
): string[] {
  const s = g.s;
  const ec = g.ec;
  const out: string[] = [];
  const add = (k: string, cond: boolean): void => { if (cond && !logged.has(k)) out.push(k); };
  const on4At = loggedAt?.get('on4');
  add('intro', true);
  add('light', now.lightHeld >= 2 || s.erz[0] > 0);
  add('mill', s.erz[0] >= 1);
  add('bulb2', s.ver[0] >= 2);
  add('hutfull', s.ver[0] >= VMAX[0]);
  add('near1', near(g, 1));
  add('on1', s.region >= 1);
  add('short', s.last.shortage && s.erz[0] > 0);
  add('near2', near(g, 2));
  add('on2', s.region >= 2);
  add('stove', s.aus[1] >= 1);
  add('near3', near(g, 3));
  add('on3', s.region >= 3);
  add('fault', s.faults.some((f) => !f.storm));
  add('near4', near(g, 4));
  add('on4', s.region >= 4);
  add('ruin', s.region >= 5
    || (s.region >= 4 && logged.has('on4') && (on4At === undefined || s.t - on4At >= RUIN_AFTER)));
  add('export', s.region >= 4 && s.last.exportW > 0);
  add('near5', near(g, 5));
  add('sunrise', s.region >= 5);
  add('dusk', s.region >= 5 && s.last.part === 'evening');
  add('store', s.sp.some((x) => x > 0));
  add('crew', s.region >= ec.crewFrom);
  add('near6', near(g, 6));
  add('on6', s.region >= 6);
  add('ctrl', s.region >= ec.controlFrom);
  add('near7', near(g, 7));
  add('on7', s.region >= 7);
  add('gas', s.gasBuilt);
  add('ball', s.ball !== null);
  add('near8', near(g, 8));
  add('on8', s.region >= 8 && s.ver[8] >= 1);
  add('dist4', s.ver[8] >= VMAX[8]);
  let lit = 0;
  for (const k of logged) if (k.startsWith('lit:')) lit++;
  for (let k = 1; k <= 7 && lit < LIT_MAX; k++) {
    const key = `lit:${k}`;
    if (s.ver[k] >= VMAX[k] && !logged.has(key)) { out.push(key); lit++; }
  }
  for (const k of LAND_KEYS[ec.land.key] ?? []) add(k, landKeyDue(g, k));
  add('done', s.ended);
  return out;
}

/** world map lines (2.4): opened, first cable, first full world night, done */
export function dueWorldStory(w: WorldState | null, logged: Set<string>): string[] {
  if (!w) return [];
  const out: string[] = [];
  const add = (k: string, cond: boolean): void => { if (cond && !logged.has(k)) out.push(k); };
  add('w_intro', true);
  add('w_cable', w.cab.some((x) => x > 0));
  add('w_night', w.last.full);
  add('w_done', w.done);
  return out;
}

// ---------------- coach marks (3.3) ----------------

export const COACH_KEYS: readonly string[] = ['bar', 'station', 'tabs', 'upgrade', 'fault', 'export', 'day', 'storage', 'ball', 'star'];

/** 'buy' (UI timer: shown after 10 s without a purchase): no windmill yet and it is affordable */
export function millAffordable(g: Game): boolean {
  const s = g.s;
  return s.erz[0] === 0 && priceGen(s, g.ec, 0) <= s.money;
}

/** first consumer whose upgrade can be bought now, or -1 (target of the 'upgrade' mark) */
export function upgradeReady(g: Game): number {
  const s = g.s;
  for (let j = 0; j < 9; j++) {
    if (s.ver[j] === VMAX[j] && s.aus[j] < UPGRADE_MAX[j] && priceUp(s, g.ec, j) <= s.money) return j;
  }
  return -1;
}

/** region from which the storage row is shown */
export function storageFrom(g: Game): number {
  return Math.min(...g.ec.storage.map((x) => x[3]));
}

/** gas row visible, no gas plant yet and affordable: the next gas tap asks for confirmation ('star' mark) */
export function gasConfirmAhead(g: Game): boolean {
  const s = g.s;
  const i = g.ec.erz.findIndex((e) => e.kind === 'gas');
  return i >= 0 && !s.gasBuilt && g.ec.erz[i].r <= s.region && priceGen(s, g.ec, i) <= s.money;
}

/**
 * State-derived coach marks that are due now and not seen, in table order. The UI adds its delays
 * ('bar' 3 s after the first windmill, 'tabs' 1.5 s after the moment, 'day' 2 s after the sunrise moment)
 * and keeps 'buy', 'world' and 'keys' (timers, open globe, input device) itself.
 */
export function dueCoach(g: Game, seen: Set<string>): string[] {
  const s = g.s;
  const out: string[] = [];
  const add = (k: string, cond: boolean): void => { if (cond && !seen.has(k)) out.push(k); };
  add('bar', s.erz[0] >= 1);
  add('station', s.region === 0 && s.erz[0] >= 1 && s.ver[0] >= 2);
  add('tabs', s.region >= 1);
  add('upgrade', upgradeReady(g) >= 0);
  add('fault', s.faults.length > 0);
  add('export', s.region >= 4 && s.last.exportW > 0);
  add('day', s.region >= 5);
  add('storage', s.region >= storageFrom(g));
  add('ball', s.ball !== null);
  add('star', gasConfirmAhead(g));
  return out;
}
