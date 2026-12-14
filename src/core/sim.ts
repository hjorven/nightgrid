// Core economy: a port of sim/wirtschaft.py (Fassung 3, 01-gameplay.md Fassung 4) plus the land mechanics of
// sim/stufe4/mechaniken.py. Pure logic: no DOM, no clock. One call of step() is one second.
import {
  MILESTONES, DAY, CRANK_W, EXPORT, BAND, GAS_FUEL, LINE_MIN, PRICE_EVENING, PRICE_NIGHT, BALL, WIND_PERIOD,
  UPGRADE_K, UPGRADE_MAX,
} from './config';
import type { Econ } from './econ';
import { rngInt, rngChoice } from './rng';

export type DayPart = 'day' | 'evening' | 'night';
/** window entry: [shortage, part, reserveW (incl. full gas), demand, gasRan, gasW] */
export type WinEntry = [boolean, DayPart, number, number, boolean, number];

export interface Rules {
  reserve: number; // control room target reserve 0.05..0.25 (automation buys generators below it)
  chargeTo: number; // 0.5..1
  discharge: 'short' | 'evening' | 'night';
  gasBelow: number; // 0.8..1.05
  autoBuy: boolean[]; // per generator type
}

export interface Fault {
  region: number;
  start: number;
  taps: number;
  storm: boolean;
  until: number; // parity storms end at a fixed time; game faults use -1
}

export interface State {
  v: number;
  land: number;
  t: number;
  money: number;
  region: number;
  leit: number;
  erz: number[];
  ver: number[];
  aus: number[];
  sp: number[];
  charge: number;
  swing: number;
  win: WinEntry[];
  full: number;
  lastBuy: number;
  dayStart: number;
  maxPrice: number;
  gasBuilt: boolean;
  windPhase: number;
  rng: { r: number }; // storms (same stream as the parity trace)
  rng2: { r: number }; // game events (ball lightning, faults)
  // mechanics
  dikes: number[];
  cooling: boolean;
  passes: number[];
  nextStorm: number; // -1 = not scheduled
  faults: Fault[];
  // game layer
  gear: number; // crank upgrades: 0 none, 1 gearing bought
  flywheel: boolean;
  fillStorage: boolean;
  crew: boolean;
  rules: Rules;
  nextFault: number;
  nextBall: number;
  ball: { start: number; dur: number; seed: number } | null;
  // progress
  ended: boolean;
  endedAt: number;
  bandDay: number; // seconds in a row all 4 districts in band
  bandBest: number; // best fraction of a day
  earned: number;
  inBandSecs: number;
  presentSecs: number;
  fuelPaid: number;
  milestonesSeen: number; // 1 kW, 1 MW, 1 GW bits
  // last tick (for display)
  last: Tick;
}

export interface Tick {
  S: number; // delivered
  D: number; // demand now
  D0: number;
  P: number;
  f: number;
  income: number; // per second incl. offline factor, without ball
  gas: number;
  gasMax: number;
  exportW: number;
  charged: number;
  discharged: number;
  part: DayPart;
  wind: number;
  sun: number;
  dfak: number;
  loss: number;
  shortage: boolean;
  crankW: number;
}

export function emptyTick(): Tick {
  return { S: 0, D: 0, D0: 0, P: 0, f: 0, income: 0, gas: 0, gasMax: 0, exportW: 0, charged: 0, discharged: 0,
    part: 'night', wind: 1, sun: 0, dfak: 1, loss: 0.3, shortage: false, crankW: 0 };
}

export function defaultRules(): Rules {
  return { reserve: 0.1, chargeTo: 1.0, discharge: 'short', gasBelow: 1.05, autoBuy: [true, true, true, true, false, true, true, true] };
}

export function newState(land: number, windPhase: number, seed: number, vorsprung: boolean): State {
  const s: State = {
    v: 1, land, t: 0, money: 0, region: 0, leit: 0,
    erz: [0, 0, 0, 0, 0, 0, 0, 0], ver: [1, 0, 0, 0, 0, 0, 0, 0, 0], aus: [0, 0, 0, 0, 0, 0, 0, 0, 0], sp: [0, 0, 0],
    charge: 0, swing: 0, win: [], full: 0, lastBuy: 0, dayStart: 0, maxPrice: 0, gasBuilt: false,
    windPhase, rng: { r: 1234 }, rng2: { r: (seed * 2654435761) >>> 0 },
    dikes: [], cooling: false, passes: [], nextStorm: -1, faults: [],
    gear: 0, flywheel: false, fillStorage: true, crew: true, rules: defaultRules(),
    nextFault: -1, nextBall: -1, ball: null,
    ended: false, endedAt: 0, bandDay: 0, bandBest: 0, earned: 0, inBandSecs: 0, presentSecs: 0, fuelPaid: 0, milestonesSeen: 0,
    last: emptyTick(),
  };
  if (vorsprung) { s.region = 2; s.money = 1000.0; }
  return s;
}

export function mult(n: number): number {
  let c = 0;
  for (const m of MILESTONES) if (n >= m) c++;
  return Math.pow(2, c);
}

export interface Env { wind: number; sun: number; dfak: number; pfak: number; part: DayPart }

export function env(s: State, ec: Econ, t = s.t): Env {
  const L = ec.land;
  const wind = 1.0 + L.amp * Math.sin(2 * Math.PI * (t / WIND_PERIOD + s.windPhase));
  if (s.region < 5) return { wind, sun: 0.0, dfak: 1.0, pfak: 1.0, part: 'night' };
  const ph = (mod(t - s.dayStart, DAY)) / DAY;
  const tag = L.dayShare;
  const sun = ph < tag ? Math.sin(Math.PI * ph / tag) : 0.0;
  if (tag <= ph && ph < tag + 0.12) return { wind, sun, dfak: 1.35, pfak: PRICE_EVENING, part: 'evening' };
  if (ph < tag) return { wind, sun, dfak: ec.land.mech.dayDemand ?? 0.9, pfak: 1.0, part: 'day' };
  return { wind, sun: 0.0, dfak: 0.75, pfak: PRICE_NIGHT, part: 'night' };
}

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

/** share of demand of the given consumer types */
function share(s: State, ec: Econ, types: number[]): number {
  let D = 0;
  for (let j = 0; j < 9; j++) D += s.ver[j] * ec.ver[j].D * Math.pow(2, s.aus[j]);
  let d = 0;
  for (const j of types) d += s.ver[j] * ec.ver[j].D * Math.pow(2, s.aus[j]);
  return D > 0 ? d / D : 0.0;
}

export function lineLoss(s: State, ec: Econ, sunNow: number): number {
  const M = ec.land.mech;
  let v = ec.lines[s.leit][0];
  if (M.heat !== undefined) v *= 1 + M.heat * (s.cooling ? (M.cooling ?? 1) : 1.0) * sunNow;
  if (M.passes) {
    const open = M.passes.filter((k) => !s.passes.includes(k));
    if (open.length) v += (M.passLoss ?? 0) * share(s, ec, open);
  }
  if (M.islands) v += (M.cableLoss ?? 0) * share(s, ec, M.islandLoss ?? []);
  return Math.min(v, 0.9);
}

export function genPower(s: State, ec: Econ, i: number, wind: number, sun: number, n = s.erz[i], t = s.t): number {
  const e = ec.erz[i];
  let f: number;
  if (e.kind === 'tide') {
    const M = ec.land.mech;
    f = 1 + (M.tideAmp ?? 0) * Math.sin(2 * Math.PI * t / (M.tidePeriod ?? 720));
  } else f = e.kind === 'wind' ? wind : e.kind === 'sun' ? sun : 1.0;
  return n * e.W * mult(n) * f;
}

export function demand(s: State, ec: Econ): [number, number] {
  let D = 0;
  let P = 0;
  for (let j = 0; j < 9; j++) D += s.ver[j] * ec.ver[j].D * Math.pow(2, s.aus[j]);
  for (let j = 0; j < 9; j++) P += s.ver[j] * ec.ver[j].p * Math.pow(2.5, s.aus[j]);
  P = P * ec.prestigeMult;
  // storms and faults: the consumers of the region behind the line pay half
  for (const fl of s.faults) {
    const j = fl.region;
    P -= 0.5 * s.ver[j] * ec.ver[j].p * Math.pow(2.5, s.aus[j]) * ec.prestigeMult;
  }
  return [D, P];
}

export function storageCap(s: State, ec: Econ): number {
  let cap = 0;
  for (let i = 0; i < 3; i++) cap += s.sp[i] * ec.storage[i][0];
  return cap;
}

export interface StepOpts {
  present: boolean;
  taps: number; // crank taps in this second
  offline: number; // income factor (1, 0.6 or 0)
  parity: boolean;
}

/** One second. Mirrors Netz.schritt in wirtschaft.py (+ mechaniken.Netz.schritt). Returns the ball bonus paid. */
export function step(s: State, ec: Econ, o: StepOpts): void {
  const M = ec.land.mech;
  // storm surges (Coastland), only present, from river villages
  if (M.coast && o.present && s.region >= 3) {
    if (s.nextStorm < 0) s.nextStorm = s.t + rngInt(s.rng, M.storm![0], M.storm![1]);
    if (s.t >= s.nextStorm) {
      s.nextStorm = s.t + rngInt(s.rng, M.storm![0], M.storm![1]);
      const targets = M.coast.filter((j) => j <= s.region && s.ver[j] > 0 && !s.dikes.includes(j));
      if (targets.length) {
        const j = rngChoice(s.rng, targets);
        if (!s.faults.some((f) => f.region === j)) {
          s.faults.push({ region: j, start: s.t, taps: 0, storm: true, until: o.parity ? s.t + 12 : -1 });
        }
      }
    }
  }
  // parity storms end after 12 s (mechaniken.py models the reaction time); game storms end in updateFaults
  if (s.faults.length) s.faults = s.faults.filter((f) => f.until < 0 || s.t < f.until);

  const en = env(s, ec);
  const { wind, sun, pfak, part } = en;
  const dfak = en.dfak;
  const [D0, P] = demand(s, ec);
  const D = D0 * dfak;
  const loss = lineLoss(s, ec, sun);
  let fest = 0;
  for (let i = 0; i < 8; i++) if (ec.erz[i].kind !== 'gas') fest += genPower(s, ec, i, wind, sun);
  const gasMax = genPower(s, ec, 4, wind, sun) * (1 - loss);
  let S = fest * (1 - loss);
  const decay = s.flywheel ? 0.9 : 0.75;
  s.swing = s.swing * decay + o.taps;
  const crankW = s.swing * CRANK_W * (s.gear ? 2 : 1);
  S += crankW;
  const cap = storageCap(s, ec);
  let limit: number;
  if (o.parity) limit = (o.present || s.region >= ec.controlFrom) ? cap : cap * 0.5;
  else if (s.region >= ec.controlFrom) limit = cap * s.rules.chargeTo;
  else limit = (o.present && s.fillStorage) ? cap : cap * 0.5;
  let charged = 0.0;
  let discharged = 0.0;
  if (S > D) {
    if (s.charge < limit) {
      charged = Math.min(S - D, (limit - s.charge) / ec.efficiency);
      s.charge += charged * ec.efficiency;
    }
  } else {
    const mode = o.parity || s.region < ec.controlFrom ? 'short' : s.rules.discharge;
    const ok = mode === 'short' || (mode === 'evening' && part === 'evening') || (mode === 'night' && part !== 'day');
    if (ok) {
      const ent = Math.min(D - S, s.charge);
      s.charge -= ent;
      S += ent;
      discharged = ent;
    }
  }
  let gas = 0.0;
  const Spossible = S + gasMax;
  const qavg = P / Math.max(D0, 1);
  const income = (S_: number): number => {
    const f = D > 0 ? Math.min(1.0, S_ / D) : 0;
    let e = P * f * f * pfak;
    const r = D > 0 ? (S_ - D) / D : 0;
    if (BAND[0] <= r && r <= BAND[1]) e *= 1 + BAND[2];
    if (s.region >= 4 && S_ - charged > D) e += (S_ - charged - D) * qavg * EXPORT;
    return e;
  };
  let e = income(S);
  const gasLimit = o.parity ? 1.05 : (s.region >= ec.controlFrom ? s.rules.gasBelow : 1.05);
  if (S < D * gasLimit && gasMax > 0) {
    gas = Math.min(gasMax, D * gasLimit - S);
    const eGas = income(S + gas);
    const fuel = (eGas - e) * GAS_FUEL;
    e = eGas - fuel;
    S += gas;
    s.fuelPaid += fuel * o.offline;
  }
  const incomeNoBall = e * o.offline;
  let paid = e;
  if (o.parity && o.present && s.t % BALL.every === 7 && s.t > 0) paid += BALL.secs * e;
  paid *= o.offline;
  s.money += paid;
  s.earned += paid;
  const shortage = S < D * 0.999;
  s.win.push([shortage, part, Spossible - D, D, gas > 0, gas]);
  if (s.win.length > (s.region >= 5 ? DAY : 20)) s.win.shift();
  const f = D > 0 ? Math.min(1, S / D) : 1;
  const exportW = s.region >= 4 && S - charged > D ? S - charged - D : 0;
  s.last = { S, D, D0, P, f, income: incomeNoBall, gas, gasMax, exportW, charged, discharged, part, wind, sun, dfak, loss,
    shortage, crankW };
  const r = D > 0 ? (S - D) / D : 0;
  if (o.present) {
    s.presentSecs++;
    if (r >= BAND[0] && r <= BAND[1]) s.inBandSecs++;
  }
}

/** End condition and stars, called after decisions (wirtschaft.simuliere). Returns true when the land just ended. */
export function checkEnd(s: State): boolean {
  if (s.ver[8] !== 4) { s.full = 0; s.bandDay = 0; return false; }
  s.full = s.last.shortage ? 0 : s.full + 1;
  const r = s.last.D > 0 ? (s.last.S - s.last.D) / s.last.D : 0;
  s.bandDay = r >= BAND[0] && r <= BAND[1] ? s.bandDay + 1 : 0;
  s.bandBest = Math.max(s.bandBest, Math.min(1, s.bandDay / DAY));
  if (!s.ended && s.full >= DAY) { s.ended = true; s.endedAt = s.t; return true; }
  return false;
}

// ---------------- prices ----------------
export const priceGen = (s: State, ec: Econ, i: number, n = s.erz[i]): number => ec.erz[i].c * Math.pow(ec.erz[i].f, n) * ec.ingMult;
export const priceCon = (s: State, ec: Econ, j: number, n = s.ver[j]): number => ec.ver[j].c * Math.pow(ec.ver[j].f, n);
export const priceUp = (s: State, ec: Econ, j: number): number =>
  UPGRADE_K * ec.ver[j].c * Math.pow(ec.ver[j].f, s.ver[j]) * Math.pow(3, s.aus[j]);
export const priceSto = (s: State, ec: Econ, i: number): number => ec.storage[i][1] * Math.pow(ec.storage[i][2], s.sp[i]);
export const priceRegion = (ec: Econ, k: number): number => ec.region[k];
export const priceDike = (ec: Econ, j: number): number => (ec.land.mech.dike ?? 1) * ec.region[j];
export const priceCooling = (ec: Econ): number => (ec.land.mech.coolingPrice ?? 0.5) * ec.region[5];
export const pricePass = (ec: Econ, j: number): number => (ec.land.mech.passPrice ?? 0.5) * ec.region[j];

export function incomeNow(s: State): number {
  return s.last.income;
}

export type BuyEvent =
  | { kind: 'region'; k: number }
  | { kind: 'line'; k: number }
  | { kind: 'gen'; i: number; n: number }
  | { kind: 'con'; j: number; n: number }
  | { kind: 'up'; j: number; n: number }
  | { kind: 'sto'; i: number; n: number }
  | { kind: 'mech'; what: 'dike' | 'cooling' | 'pass'; j: number };

export function pay(s: State, price: number): void {
  s.money -= price;
  s.lastBuy = s.t;
  s.maxPrice = Math.max(s.maxPrice, price);
}

/** fortschreiben statt loeschen (Pruefung 2, B1) */
export function shiftWindow(s: State, dS = 0.0, dD = 0.0): void {
  for (const x of s.win) {
    x[2] += dS - dD;
    x[3] += dD;
    x[0] = x[2] < 0;
  }
}

export function genDeltaW(s: State, ec: Econ, i: number, before: number, after: number): number {
  const e = ec.erz[i];
  const mw = e.W * (e.kind === 'sun' ? 0.382 : 1);
  return (after * mult(after) - before * mult(before)) * mw * (1 - lineLoss(s, ec, s.last.sun));
}

export function conDeltaD(s: State, ec: Econ, j: number, kind: 'ver' | 'aus'): number {
  return kind === 'ver' ? ec.ver[j].D * Math.pow(2, s.aus[j]) : s.ver[j] * ec.ver[j].D * Math.pow(2, s.aus[j]);
}

export interface DecideOpts {
  automatic: boolean;
  maxBuys: number;
  noGas: boolean;
  allowed?: boolean[]; // control room purchase rules
  knapp?: number; // reserve threshold for generators (default 0.10)
  onBuy?: (ev: BuyEvent) => void;
}

/** Mechanic purchases of the player model (mechaniken.Netz.entscheide), only when not automatic. */
function decideMech(s: State, ec: Econ, o: DecideOpts): void {
  const M = ec.land.mech;
  const grenze = s.last.income * 300;
  if (M.coast) {
    for (const j of [...M.coast].sort((a, b) => a - b)) {
      const p = priceDike(ec, j);
      if (j <= s.region && !s.dikes.includes(j) && s.ver[j] > 0 && p <= Math.min(s.money, grenze)) {
        s.dikes.push(j); pay(s, p); o.onBuy?.({ kind: 'mech', what: 'dike', j });
      }
    }
  }
  if (M.cooling !== undefined && s.region >= 5 && !s.cooling) {
    const p = priceCooling(ec);
    if (p <= Math.min(s.money, grenze)) { s.cooling = true; pay(s, p); o.onBuy?.({ kind: 'mech', what: 'cooling', j: 5 }); }
  }
  if (M.passes) {
    for (const j of [...M.passes].sort((a, b) => a - b)) {
      const p = pricePass(ec, j);
      if (j <= s.region && !s.passes.includes(j) && s.ver[j] > 0 && p <= Math.min(s.money, grenze)) {
        s.passes.push(j); pay(s, p); o.onBuy?.({ kind: 'mech', what: 'pass', j });
      }
    }
  }
}

/** The player who follows the bar (wirtschaft.Netz.entscheide). automatic: build crew / control room. */
export function decide(s: State, ec: Econ, o: DecideOpts): void {
  if (!o.automatic && Object.keys(ec.land.mech).length) decideMech(s, ec, o);
  const control = s.region >= ec.controlFrom;
  const knappF = o.knapp ?? 0.10;
  for (let it = 0; it < o.maxBuys; it++) {
    if (!o.automatic && s.region < 8 && s.money >= ec.region[s.region + 1]) {
      pay(s, ec.region[s.region + 1]);
      s.region += 1;
      if (s.region === 5) s.dayStart = s.t;
      s.win = [];
      o.onBuy?.({ kind: 'region', k: s.region });
      continue;
    }
    if (!o.automatic && s.leit + 1 < ec.lines.length && ec.lines[s.leit + 1][2] <= s.region
      && ec.lines[s.leit + 1][1] <= Math.min(s.money, s.last.income * LINE_MIN)) {
      s.leit += 1;
      pay(s, ec.lines[s.leit][1]);
      o.onBuy?.({ kind: 'line', k: s.leit });
      continue;
    }
    const w = s.win;
    if (!w.length) break;
    const shortage = w.filter((x) => x[0]);
    const gasRan = w.filter((x) => x[4]);
    const tight = w.filter((x) => x[2] < knappF * x[3]);
    const genAllowed = !o.automatic || control;
    if ((shortage.length || tight.length) && genAllowed) {
      const src = shortage.length ? shortage : gasRan.length ? gasRan : tight;
      const evening = src.filter((x) => x[1] !== 'day');
      const sl = shortage.length ? shortage : tight;
      const onlyNight = s.region >= 5 && evening.length > 0 && sl.every((x) => x[1] !== 'day');
      const surplusDay = w.some((x) => x[1] === 'day' && x[2] > 0.05 * x[3]);
      const cap = storageCap(s, ec);
      let deficitJ = 0;
      for (const x of w) if (x[2] < 0.1 * x[3] && x[1] !== 'day') deficitJ += x[2] - 0.1 * x[3];
      deficitJ = -deficitJ;
      let gasJ = 0;
      for (const x of w) if (x[1] !== 'day') gasJ += x[5];
      const storageUseful = s.region >= 5 && surplusDay && ((onlyNight && cap < deficitJ * 1.3) || (gasJ > 0 && cap < gasJ * 1.3));
      if (storageUseful) {
        let best = -1;
        let bestV = Infinity;
        for (let i = 0; i < 3; i++) {
          if (ec.storage[i][3] > s.region) continue;
          const v = priceSto(s, ec, i) / ec.storage[i][0];
          if (v < bestV) { bestV = v; best = i; }
        }
        if (best >= 0) {
          const i = best;
          const p = priceSto(s, ec, i);
          if (s.money >= p) {
            pay(s, p);
            s.sp[i] += 1;
            let rest = ec.storage[i][0] * ec.efficiency;
            for (const x of s.win) {
              if (x[1] === 'day') x[2] -= ec.storage[i][0] / 216.0;
              else if (x[5] > 0 && rest > 0) { const d = Math.min(x[5], rest); x[5] -= d; rest -= d; }
            }
            o.onBuy?.({ kind: 'sto', i, n: s.sp[i] });
            continue;
          }
          break;
        }
      }
      let best = -1;
      let bestV = Infinity;
      for (let i = 0; i < 8; i++) {
        const e = ec.erz[i];
        if (e.r > s.region) continue;
        if (onlyNight && e.kind === 'sun') continue;
        if (o.noGas && e.kind === 'gas') continue;
        if (o.allowed && !o.allowed[i]) continue;
        const mw = e.W * (e.kind === 'sun' ? 0.382 : 1);
        const surcharge = e.kind === 'gas' ? 1.6 : 1.0;
        const v = priceGen(s, ec, i) / mw * surcharge;
        if (v < bestV) { bestV = v; best = i; }
      }
      if (best < 0) break;
      const i = best;
      const p = priceGen(s, ec, i);
      if (s.money >= p) {
        const before = s.erz[i];
        pay(s, p);
        s.erz[i] += 1;
        if (ec.erz[i].kind === 'gas') s.gasBuilt = true;
        shiftWindow(s, genDeltaW(s, ec, i, before, s.erz[i]));
        o.onBuy?.({ kind: 'gen', i, n: s.erz[i] });
        continue;
      }
      break;
    }
    let bp = Infinity;
    let bk: 'aus' | 'ver' = 'ver';
    let bj = -1;
    const consider = (p: number, k: 'aus' | 'ver', j: number): void => {
      // Python min() over (price, kind, j): ties broken by kind string ('aus' < 'ver') then index
      if (p < bp || (p === bp && (k < bk || (k === bk && j < bj)))) { bp = p; bk = k; bj = j; }
    };
    for (let j = 0; j < 9; j++) {
      const v = ec.ver[j];
      if (j === 0 && s.ver[0] >= 1 && s.erz[0] === 0) continue;
      if (v.r <= s.region && s.ver[j] < v.n) consider(priceCon(s, ec, j), 'ver', j);
      if (s.ver[j] === v.n && s.aus[j] < UPGRADE_MAX[j] && !o.automatic) consider(priceUp(s, ec, j), 'aus', j);
    }
    if (bj < 0) break;
    if (s.money < bp) break;
    const j = bj;
    const dD = conDeltaD(s, ec, j, bk);
    if (o.automatic && s.win.some((x) => x[2] - dD < 0.05 * (x[3] + dD))) break;
    pay(s, bp);
    if (bk === 'ver') { s.ver[j] += 1; o.onBuy?.({ kind: 'con', j, n: s.ver[j] }); }
    else { s.aus[j] += 1; o.onBuy?.({ kind: 'up', j, n: s.aus[j] }); }
    shiftWindow(s, 0, dD);
  }
}
