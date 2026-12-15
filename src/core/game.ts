// Game layer around the economy core: real events (faults, storms, ball lightning), build crew, offline catch-up,
// player commands with quantities, bundles, stars, patents and lands. Still pure logic without DOM.
import {
  ABSENT_AFTER, CAP_AFTER, CAP_BEFORE, DAY, MILESTONES, OFFLINE_AFTER, OFFLINE_BEFORE, PATENTS_PER_LAND, PATENTS_PER_STAR,
  TECHS, UPGRADE_MAX, VMAX, noTechs, type TechId, type Techs,
} from './config';
import { buildEcon, type Econ } from './econ';
import { landById } from './lands';
import { bestBundle, needFor, singleCount, candidates, genCost, type Bundle, type Sample } from './package';
import { rngInt, rngNext } from './rng';
import {
  checkEnd, conDeltaD, decide, demand, genDeltaW, genPower, lineLoss, mult, newState, pay, priceCon, priceCooling, priceDike,
  priceGen, pricePass, priceSto, priceUp, shiftWindow, step, storageCap, type BuyEvent, type State,
} from './sim';

export type Qty = 1 | 10 | 100 | 'next' | 'max';

export interface LandMeta { done: boolean; stars: [boolean, boolean, boolean]; best: number | null; light?: number[] }
export interface Meta {
  patents: number;
  techs: Techs;
  lands: Record<number, LandMeta>;
  unlocked: number;
  world: import('./world').WorldState | null;
  worldDone: boolean;
  backupDot: boolean;
  /** grid book: story keys with land (0 = world) and game time (05 2.5); optional for old saves */
  log?: LogEntry[];
  /** coach marks already shown */
  seen?: string[];
}
export interface LogEntry { k: string; land: number; t: number }

export function newMeta(): Meta {
  return { patents: 0, techs: noTechs(), lands: {}, unlocked: 1, world: null, worldDone: false, backupDot: false, log: [], seen: [] };
}

export type GameEvent =
  | { type: 'buy'; ev: BuyEvent; by: 'player' | 'crew' }
  | { type: 'lit'; region: number }
  | { type: 'unit'; level: 1 | 2 | 3 }
  | { type: 'genMilestone'; i: number; n: number }
  | { type: 'fault'; region: number; storm: boolean }
  | { type: 'fixed'; region: number; bonus: number; by: 'player' | 'crew' }
  | { type: 'ball' }
  | { type: 'caught'; bonus: number }
  | { type: 'sunrise' }
  | { type: 'ended' }
  | { type: 'star'; star: number }
  | { type: 'poor' }
  | { type: 'shortage'; on: boolean };

export interface HistEntry extends Sample { S: number; D: number; charge: number; gas: number; exp: number; f: number }

export interface ReturnReport {
  secs: number;
  earned: number;
  inBand: number; // fraction of absence with 5..25 % reserve
  crew: Record<string, number>;
  capped: boolean;
  storageNote: boolean;
  samples: { S: number; D: number }[];
  frames: { ver: number[]; f: number }[];
  startT: number;
  days: number;
}

export function landEndCheckStars(s: State): [boolean, boolean, boolean] {
  const up = s.aus.reduce((a, b) => a + b, 0);
  const upMax = UPGRADE_MAX.reduce((a, b) => a + b, 0);
  return [!s.gasBuilt, up >= upMax, s.bandBest >= 1];
}

export class Game {
  s: State;
  ec: Econ;
  meta: Meta;
  hist: HistEntry[] = [];
  events: GameEvent[] = [];
  taps = 0;
  holding = false;
  lastInput = 0; // wall ms
  playerBuyT = -100;
  lastCrewT = 0;
  absentSince: number | null = null;
  gasConfirmUntil = 0;
  debugParity = false;
  litRegions = new Set<number>();
  wasShort = false;

  constructor(s: State, meta: Meta) {
    this.s = s;
    this.meta = meta;
    this.ec = buildEcon(landById(s.land), meta.techs);
    for (let k = 0; k < 9; k++) if (s.ver[k] >= VMAX[k]) this.litRegions.add(k);
  }

  static fresh(land = 1, meta = newMeta(), seed = Math.floor(Math.random() * 1e9)): Game {
    const phase = land === 1 ? (seed % 1000) / 1000 * 0.25 : (seed % 1000) / 1000;
    const s = newState(land, phase, seed, meta.techs.vorsprung > 0);
    return new Game(s, meta);
  }

  rebuildEcon(): void { this.ec = buildEcon(landById(this.s.land), this.meta.techs); }

  present(now: number): boolean { return now - this.lastInput < ABSENT_AFTER * 1000; }

  input(now: number): void { this.lastInput = now; }

  get starAReachable(): boolean { return !this.s.gasBuilt; }

  // ---------------- one second ----------------
  second(now: number, opts: { present?: boolean; quiet?: boolean } = {}): void {
    const s = this.s;
    const ec = this.ec;
    const present = opts.present ?? this.present(now);
    let offline = 1.0;
    if (present) this.absentSince = null;
    else {
      if (this.absentSince === null) this.absentSince = s.t;
      const cap = s.region >= ec.controlFrom ? CAP_AFTER : CAP_BEFORE;
      offline = s.t - this.absentSince > cap ? 0 : s.region >= ec.controlFrom ? OFFLINE_AFTER : OFFLINE_BEFORE;
    }
    if (!opts.quiet) this.events_(present);
    else this.quietFaults(present);
    let taps = this.taps + (this.holding ? 2 : 0);
    if (s.faults.length && taps > 0) { this.repairTaps(taps); taps = 0; }
    this.taps = 0;
    const regionBefore = s.region;
    step(s, ec, { present, taps, offline, parity: false });
    void regionBefore;
    // history
    const en = s.last;
    this.hist.push({ t: s.t, wind: en.wind, sun: en.sun, dfak: en.dfak, S: en.S, D: en.D, charge: s.charge, gas: en.gas, exp: en.exportW, f: en.f });
    if (this.hist.length > 3 * DAY) this.hist.shift();
    // automation
    const crewOn = s.crew && s.region >= ec.crewFrom;
    if (present) {
      if (crewOn && s.t - this.lastCrewT >= 15 && s.t - this.playerBuyT >= 15) {
        this.lastCrewT = s.t;
        this.auto(1);
      }
    } else if (crewOn && s.t % 600 === 0) this.auto(1);
    // milestones and lit regions
    if (!opts.quiet) {
      const lvl = en.S >= 1e9 ? 3 : en.S >= 1e6 ? 2 : en.S >= 1e3 ? 1 : 0;
      for (let k = 1; k <= lvl; k++) {
        if (!(s.milestonesSeen & (1 << k))) { s.milestonesSeen |= 1 << k; this.events.push({ type: 'unit', level: k as 1 | 2 | 3 }); }
      }
      if (en.shortage !== this.wasShort) { this.wasShort = en.shortage; this.events.push({ type: 'shortage', on: en.shortage }); }
    }
    for (let k = 0; k < 9; k++) {
      if (s.ver[k] >= VMAX[k] && !this.litRegions.has(k)) {
        this.litRegions.add(k);
        if (!opts.quiet) this.events.push({ type: 'lit', region: k });
      }
    }
    const before = s.ended;
    if (checkEnd(s) && !before) {
      this.onEnded();
    }
    this.awardLateStars();
    s.t += 1;
  }

  private auto(maxBuys: number): void {
    const s = this.s;
    const allowed = s.rules.autoBuy.map((v, i) => v && !(i === 4 && !s.gasBuilt));
    decide(s, this.ec, {
      automatic: true, maxBuys, noGas: !s.gasBuilt || !s.rules.autoBuy[4], allowed, knapp: s.region >= this.ec.controlFrom ? s.rules.reserve : 0.10,
      onBuy: (ev) => this.events.push({ type: 'buy', ev, by: 'crew' }),
    });
  }

  private events_(present: boolean): void {
    const s = this.s;
    const M = this.ec.land.mech;
    // ball lightning: present, after the first windmill, every 180-300 s, visible 30-45 s
    if (present && s.erz[0] > 0) {
      if (s.nextBall < 0) s.nextBall = s.t + rngInt(s.rng2, 180, 300);
      if (!s.ball && s.t >= s.nextBall) {
        s.ball = { start: s.t, dur: rngInt(s.rng2, 30, 45), seed: Math.floor(rngNext(s.rng2) * 1e6) };
        s.nextBall = s.t + rngInt(s.rng2, 180, 300);
        this.events.push({ type: 'ball' });
      }
    }
    if (s.ball && (!present || s.t >= s.ball.start + s.ball.dur)) s.ball = null;
    // faults: present, from river villages, every 180-300 s
    if (present && s.region >= 3) {
      if (s.nextFault < 0) s.nextFault = s.t + rngInt(s.rng2, 180, 300);
      if (s.t >= s.nextFault) {
        s.nextFault = s.t + rngInt(s.rng2, 180, 300);
        const coast = M.coast ?? [];
        const targets: number[] = [];
        for (let j = 1; j <= s.region; j++) {
          if (s.ver[j] > 0 && !coast.includes(j) && !s.faults.some((f) => f.region === j)) targets.push(j);
        }
        if (targets.length && s.faults.length < 2) {
          const j = targets[Math.floor(rngNext(s.rng2) * targets.length)];
          s.faults.push({ region: j, start: s.t, taps: 0, storm: false, until: -1 });
          this.events.push({ type: 'fault', region: j, storm: false });
        }
      }
    }
    // storms are created inside step(); announce new ones
    for (const f of s.faults) if (f.storm && f.start === s.t - 1 && f.taps === 0 && !(f as { told?: boolean }).told) {
      (f as { told?: boolean }).told = true;
      this.events.push({ type: 'fault', region: f.region, storm: true });
    }
    this.quietFaults(present);
  }

  private quietFaults(present: boolean): void {
    const s = this.s;
    const keep = [];
    for (const f of s.faults) {
      const age = s.t - f.start;
      let fixed = false;
      if (!present && this.absentSince !== null && s.t - this.absentSince >= 60) fixed = true;
      if (f.storm) {
        if (age >= 45) fixed = true;
        if (s.region >= 4 && age >= 40) fixed = true;
      } else if (s.region >= 4 && age >= 20) fixed = true;
      if (fixed) this.events.push({ type: 'fixed', region: f.region, bonus: 0, by: 'crew' });
      else keep.push(f);
    }
    s.faults = keep;
  }

  crewIn(f: { start: number; storm: boolean }): number | null {
    const s = this.s;
    if (s.region < 4) return f.storm ? Math.max(0, 45 - (s.t - f.start)) : null;
    return Math.max(0, (f.storm ? 40 : 20) - (s.t - f.start));
  }

  private repairTaps(n: number): void {
    const s = this.s;
    const f = s.faults[0];
    if (!f) return;
    f.taps += n;
    if (f.taps >= 5) {
      s.faults.shift();
      const bonus = f.storm ? 0 : 10 * s.last.income;
      s.money += bonus;
      s.earned += bonus;
      this.events.push({ type: 'fixed', region: f.region, bonus, by: 'player' });
    }
  }

  // ---------------- commands ----------------
  crank(): void {
    if (this.s.faults.length) this.repairTaps(1);
    else this.taps += 1;
  }

  catchBall(): boolean {
    const s = this.s;
    if (!s.ball) return false;
    const bonus = 25 * s.last.income;
    s.money += bonus;
    s.earned += bonus;
    s.ball = null;
    this.events.push({ type: 'caught', bonus });
    return true;
  }

  buyCrankUpgrade(which: 'gear' | 'flywheel'): boolean {
    const s = this.s;
    const p = which === 'gear' ? 10 : 40;
    if (which === 'gear' && s.gear) return false;
    if (which === 'flywheel' && s.flywheel) return false;
    if (s.money < p) { this.events.push({ type: 'poor' }); return false; }
    pay(s, p);
    if (which === 'gear') s.gear = 1; else s.flywheel = true;
    this.playerBuyT = s.t;
    return true;
  }

  /** how many units a quantity means for a generator */
  genCount(i: number, q: Qty): number {
    const s = this.s;
    if (q === 'next') {
      const n = s.erz[i];
      const m = MILESTONES.find((x) => x > n);
      return m ? m - n : 1;
    }
    if (q === 'max') {
      let money = s.money;
      let k = 0;
      while (k < 1000) {
        const p = priceGen(s, this.ec, i, s.erz[i] + k);
        if (p > money) break;
        money -= p;
        k++;
      }
      return Math.max(1, k);
    }
    return q;
  }

  genPrice(i: number, n: number): number { return genCost(this.s, this.ec, i, n); }

  /** returns 'ok', 'poor', 'locked' or 'confirm' (first gas plant needs a second tap) */
  buyGen(i: number, q: Qty, confirmed = false): 'ok' | 'poor' | 'locked' | 'confirm' {
    const s = this.s;
    const ec = this.ec;
    if (ec.erz[i].r > s.region) return 'locked';
    if (ec.erz[i].kind === 'gas' && !s.gasBuilt) {
      if (!confirmed || q !== 1) return 'confirm';
    }
    const n = q === 'max' ? this.genCount(i, 'max') : this.genCount(i, q);
    const cost = this.genPrice(i, n);
    if (cost > s.money) {
      if (q === 'max') {
        // buy as many as affordable
        let k = 0; let m = s.money;
        while (k < n && priceGen(s, ec, i, s.erz[i] + k) <= m) { m -= priceGen(s, ec, i, s.erz[i] + k); k++; }
        if (k === 0) { this.events.push({ type: 'poor' }); return 'poor'; }
        return this.doBuyGen(i, k);
      }
      this.events.push({ type: 'poor' });
      return 'poor';
    }
    return this.doBuyGen(i, n);
  }

  private doBuyGen(i: number, n: number): 'ok' {
    const s = this.s;
    const ec = this.ec;
    const before = s.erz[i];
    for (let k = 0; k < n; k++) { pay(s, priceGen(s, ec, i)); s.erz[i] += 1; }
    if (ec.erz[i].kind === 'gas') s.gasBuilt = true;
    shiftWindow(s, genDeltaW(s, ec, i, before, s.erz[i]));
    this.playerBuyT = s.t;
    for (const m of MILESTONES) if (before < m && s.erz[i] >= m) this.events.push({ type: 'genMilestone', i, n: m });
    this.events.push({ type: 'buy', ev: { kind: 'gen', i, n: s.erz[i] }, by: 'player' });
    return 'ok';
  }

  conCount(j: number, q: Qty): number {
    const s = this.s;
    const left = VMAX[j] - s.ver[j];
    if (left <= 0) return 0;
    if (q === 'next' || q === 'max') {
      let money = s.money; let k = 0;
      while (k < left) { const p = priceCon(s, this.ec, j, s.ver[j] + k); if (p > money) break; money -= p; k++; }
      return Math.max(1, k);
    }
    return Math.min(q, left);
  }

  conPrice(j: number, n: number): number {
    let c = 0;
    for (let k = 0; k < n; k++) c += priceCon(this.s, this.ec, j, this.s.ver[j] + k);
    return c;
  }

  buyCon(j: number, q: Qty): 'ok' | 'poor' | 'locked' | 'full' {
    const s = this.s;
    const ec = this.ec;
    if (j > s.region) return 'locked';
    if (j === 0 && s.ver[0] >= 1 && s.erz[0] === 0) return 'locked';
    let n = this.conCount(j, q);
    if (n <= 0) return 'full';
    if (this.conPrice(j, n) > s.money) {
      if (q === 'max' || q === 'next') n = 0;
      if (n === 0 || this.conPrice(j, n) > s.money) { this.events.push({ type: 'poor' }); return 'poor'; }
    }
    for (let k = 0; k < n; k++) {
      const p = priceCon(s, ec, j);
      pay(s, p);
      const dD = conDeltaD(s, ec, j, 'ver');
      s.ver[j] += 1;
      shiftWindow(s, 0, dD);
      this.events.push({ type: 'buy', ev: { kind: 'con', j, n: s.ver[j] }, by: 'player' });
    }
    this.playerBuyT = s.t;
    return 'ok';
  }

  buyUp(j: number): 'ok' | 'poor' | 'locked' {
    const s = this.s;
    const ec = this.ec;
    if (s.ver[j] < VMAX[j] || s.aus[j] >= UPGRADE_MAX[j]) return 'locked';
    const p = priceUp(s, ec, j);
    if (p > s.money) { this.events.push({ type: 'poor' }); return 'poor'; }
    pay(s, p);
    const dD = conDeltaD(s, ec, j, 'aus');
    s.aus[j] += 1;
    shiftWindow(s, 0, dD);
    this.playerBuyT = s.t;
    this.events.push({ type: 'buy', ev: { kind: 'up', j, n: s.aus[j] }, by: 'player' });
    return 'ok';
  }

  buySto(i: number, q: Qty): 'ok' | 'poor' | 'locked' {
    const s = this.s;
    const ec = this.ec;
    if (ec.storage[i][3] > s.region) return 'locked';
    const n = q === 'max' || q === 'next' ? 1000 : q;
    let k = 0;
    while (k < n && priceSto(s, ec, i) <= s.money) { pay(s, priceSto(s, ec, i)); s.sp[i] += 1; k++; }
    if (k === 0) { this.events.push({ type: 'poor' }); return 'poor'; }
    this.playerBuyT = s.t;
    this.events.push({ type: 'buy', ev: { kind: 'sto', i, n: s.sp[i] }, by: 'player' });
    return 'ok';
  }

  buyRegion(): 'ok' | 'poor' | 'locked' {
    const s = this.s;
    if (s.region >= 8) return 'locked';
    if (s.erz[0] === 0) return 'locked';
    const p = this.ec.region[s.region + 1];
    if (p > s.money) { this.events.push({ type: 'poor' }); return 'poor'; }
    pay(s, p);
    s.region += 1;
    if (s.region === 5) { s.dayStart = s.t; this.events.push({ type: 'sunrise' }); }
    s.win = [];
    this.playerBuyT = s.t;
    this.events.push({ type: 'buy', ev: { kind: 'region', k: s.region }, by: 'player' });
    return 'ok';
  }

  nextLine(): number | null {
    const s = this.s;
    if (s.leit + 1 >= this.ec.lines.length) return null;
    return s.leit + 1;
  }

  buyLine(): 'ok' | 'poor' | 'locked' {
    const s = this.s;
    const k = this.nextLine();
    if (k === null || this.ec.lines[k][2] > s.region) return 'locked';
    const p = this.ec.lines[k][1];
    if (p > s.money) { this.events.push({ type: 'poor' }); return 'poor'; }
    s.leit = k;
    pay(s, p);
    this.playerBuyT = s.t;
    this.events.push({ type: 'buy', ev: { kind: 'line', k }, by: 'player' });
    return 'ok';
  }

  mechPrice(what: 'dike' | 'cooling' | 'pass', j: number): number {
    return what === 'dike' ? priceDike(this.ec, j) : what === 'cooling' ? priceCooling(this.ec) : pricePass(this.ec, j);
  }

  buyMech(what: 'dike' | 'cooling' | 'pass', j: number): 'ok' | 'poor' | 'locked' {
    const s = this.s;
    const p = this.mechPrice(what, j);
    if (j > s.region) return 'locked';
    if (what === 'dike' && s.dikes.includes(j)) return 'locked';
    if (what === 'pass' && s.passes.includes(j)) return 'locked';
    if (what === 'cooling' && s.cooling) return 'locked';
    if (p > s.money) { this.events.push({ type: 'poor' }); return 'poor'; }
    pay(s, p);
    if (what === 'dike') { s.dikes.push(j); s.faults = s.faults.filter((f) => !(f.storm && f.region === j)); }
    else if (what === 'pass') s.passes.push(j);
    else s.cooling = true;
    this.playerBuyT = s.t;
    this.events.push({ type: 'buy', ev: { kind: 'mech', what, j }, by: 'player' });
    return 'ok';
  }

  // ---------------- bundles ----------------
  windowSamples(): Sample[] {
    const n = this.s.region >= 5 ? 360 : 60;
    return this.hist.slice(-n);
  }

  /** bundle for buying `n` consumers of type j (kind 'con') or the next upgrade of j */
  bundleFor(kind: 'con' | 'up', j: number, n = 1): { bundle: Bundle | null; price: number; needs: boolean; single: { i: number; n: number }[] } {
    const s = this.s;
    const ec = this.ec;
    const price = kind === 'con' ? this.conPrice(j, n) : priceUp(s, ec, j);
    const dD0 = kind === 'con' ? n * ec.ver[j].D * Math.pow(2, s.aus[j]) : s.ver[j] * ec.ver[j].D * Math.pow(2, s.aus[j]);
    if (s.erz[0] === 0) return { bundle: null, price, needs: false, single: [] };
    const hist = this.windowSamples();
    if (!hist.length) return { bundle: null, price, needs: false, single: [] };
    const need = needFor(s, ec, hist, dD0);
    if (!need) return { bundle: null, price, needs: false, single: [] };
    const bundle = bestBundle(s, ec, need, s.gasBuilt, price * 10);
    const single: { i: number; n: number }[] = [];
    if (!bundle) {
      for (const i of candidates(s, ec, s.gasBuilt)) {
        const c = singleCount(s, ec, need, i);
        if (Number.isFinite(c)) single.push({ i, n: c });
      }
      single.sort((a, b) => genCost(s, ec, a.i, a.n) - genCost(s, ec, b.i, b.n));
    }
    return { bundle, price, needs: true, single };
  }

  buyBundle(kind: 'con' | 'up', j: number, n = 1): 'ok' | 'poor' | 'none' {
    const r = this.bundleFor(kind, j, n);
    if (!r.bundle) return 'none';
    const total = r.price + r.bundle.genCost;
    if (total > this.s.money) { this.events.push({ type: 'poor' }); return 'poor'; }
    for (const [i, c] of r.bundle.gens) this.doBuyGen(i, c);
    if (kind === 'con') this.buyCon(j, n as Qty);
    else this.buyUp(j);
    return 'ok';
  }

  /** shortage now: cheapest single type that covers the deficit with 5 % reserve at the current weather */
  deficitFix(): { watts: number; i: number; n: number } | null {
    const s = this.s;
    const L = s.last;
    if (!L.shortage) return null;
    const need = L.D * 1.05 - L.S;
    let best: { watts: number; i: number; n: number; c: number } | null = null;
    const loss = lineLoss(s, this.ec, L.sun);
    for (const i of candidates(s, this.ec, s.gasBuilt)) {
      const unit = genPower(s, this.ec, i, L.wind, L.sun, 1) * mult(s.erz[i]) * (1 - loss);
      if (unit <= 0) continue;
      const n = Math.ceil(need / unit);
      const c = genCost(s, this.ec, i, n);
      if (!best || c < best.c) best = { watts: need, i, n, c };
    }
    return best ? { watts: best.watts, i: best.i, n: best.n } : null;
  }

  // ---------------- end, stars, patents ----------------
  landMeta(): LandMeta {
    const id = this.s.land;
    if (!this.meta.lands[id]) this.meta.lands[id] = { done: false, stars: [false, false, false], best: null };
    return this.meta.lands[id];
  }

  private onEnded(): void {
    const lm = this.landMeta();
    const first = !lm.done;
    lm.done = true;
    lm.best = lm.best === null ? this.s.t : Math.min(lm.best, this.s.t);
    if (first) this.meta.patents += PATENTS_PER_LAND;
    this.meta.unlocked = Math.max(this.meta.unlocked, Math.min(5, this.s.land + 1));
    const st = landEndCheckStars(this.s);
    st.forEach((v, k) => { if (v && !lm.stars[k]) { lm.stars[k] = true; this.meta.patents += PATENTS_PER_STAR; this.events.push({ type: 'star', star: k }); } });
    this.events.push({ type: 'ended' });
  }

  private awardLateStars(): void {
    if (!this.s.ended) return;
    const lm = this.landMeta();
    const st = landEndCheckStars(this.s);
    // star a can only be won at the end itself
    for (const k of [1, 2]) {
      if (st[k] && !lm.stars[k]) { lm.stars[k] = true; this.meta.patents += PATENTS_PER_STAR; this.events.push({ type: 'star', star: k }); }
    }
  }

  techLevel(id: TechId): number { return this.meta.techs[id]; }
  techCost(id: TechId): number | null {
    const d = TECHS.find((x) => x.id === id)!;
    const lv = this.meta.techs[id];
    return lv < d.costs.length ? d.costs[lv] : null;
  }
  buyTech(id: TechId): boolean {
    const c = this.techCost(id);
    if (c === null || c > this.meta.patents) return false;
    this.meta.patents -= c;
    this.meta.techs[id] += 1;
    this.rebuildEcon();
    return true;
  }

  // ---------------- offline catch-up ----------------
  /** Recompute `secs` seconds; the first `presentSecs` with presence rules (no events), the rest absent. */
  catchUp(secs: number, presentSecs: number): ReturnReport {
    const s = this.s;
    const startT = s.t;
    const startMoney = s.earned;
    const crew: Record<string, number> = {};
    const samples: { S: number; D: number }[] = [];
    const frames: { ver: number[]; f: number }[] = [];
    let band = 0;
    let absentN = 0;
    const capSecs = (s.region >= this.ec.controlFrom ? CAP_AFTER : CAP_BEFORE) + presentSecs;
    const perSecond = Math.min(secs, capSecs, 30 * 86400);
    const eventsBefore = this.events.length;
    this.absentSince = null;
    const storageNote = s.fillStorage && s.region >= 5 && s.region < this.ec.controlFrom;
    for (let k = 0; k < perSecond; k++) {
      const present = k < presentSecs;
      this.second(0, { present, quiet: true });
      if (!present) {
        absentN++;
        const L = s.last;
        const r = L.D > 0 ? (L.S - L.D) / L.D : 0;
        if (r >= 0.05 && r <= 0.25) band++;
      }
      if (k % 60 === 0) samples.push({ S: s.last.S, D: s.last.D });
      if (k % 600 === 0) frames.push({ ver: [...s.ver], f: s.last.f });
    }
    // after the cap: no income, the crew may still buy with the money there is (one decision per 10 min)
    const rest = Math.min(secs, 30 * 86400) - perSecond;
    let capped = false;
    if (rest > 0) {
      capped = true;
      const n = Math.floor(rest / 600);
      for (let k = 0; k < n; k++) {
        const before = JSON.stringify([s.erz, s.ver, s.sp]);
        if (s.crew && s.region >= this.ec.crewFrom) this.auto(1);
        if (JSON.stringify([s.erz, s.ver, s.sp]) === before) break;
      }
      s.t += rest;
    }
    for (const ev of this.events.slice(eventsBefore)) {
      if (ev.type === 'buy' && ev.by === 'crew') {
        const key = ev.ev.kind === 'gen' ? `g${ev.ev.i}` : ev.ev.kind === 'con' ? `c${ev.ev.j}` : ev.ev.kind === 'sto' ? `s${ev.ev.i}` : 'x';
        crew[key] = (crew[key] ?? 0) + 1;
      }
    }
    // keep only meaningful events for the UI after a catch-up
    this.events = this.events.slice(0, eventsBefore).concat(this.events.slice(eventsBefore).filter((e) => e.type === 'ended' || e.type === 'star' || e.type === 'lit'));
    if (s.fillStorage && storageNote) void 0;
    return {
      secs, earned: s.earned - startMoney, inBand: absentN ? band / absentN : 0, crew, capped, storageNote,
      samples, frames, startT, days: s.region >= 5 ? Math.floor(secs / DAY) : 0,
    };
  }

  storageCap(): number { return storageCap(this.s, this.ec); }
  demandNow(): [number, number] { return demand(this.s, this.ec); }
}
