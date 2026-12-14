// "with power" bundle (03-design.md 4.4): the cheapest set of at most two generator types that keeps at least 5 %
// reserve in every second of the recent history (360 s from small towns, 60 s before), with today's generators,
// the weather of that second and storage discharge up to its current charge.
import type { Econ } from './econ';
import { genPower, lineLoss, mult, priceGen, storageCap, type State } from './sim';

export interface Sample { t: number; wind: number; sun: number; dfak: number }
export interface Bundle { gens: [number, number][]; genCost: number }
export interface Need { needs: number[]; samples: Sample[] }

/** extra supply needed per sample for a demand increase dD0 (nominal W); empty = no shortage would occur */
export function needFor(s: State, ec: Econ, hist: Sample[], dD0: number): Need | null {
  const D0 = currentD0(s, ec);
  let budget = s.charge;
  const needs: number[] = [];
  const samples: Sample[] = [];
  let shortage = false;
  for (const h of hist) {
    const D = (D0 + dD0) * h.dfak;
    const loss = lineLoss(s, ec, h.sun);
    let sup = 0;
    for (let i = 0; i < 8; i++) {
      if (ec.erz[i].kind === 'gas') sup += genPower(s, ec, i, h.wind, h.sun, s.erz[i], h.t) * (1 - loss);
      else sup += genPower(s, ec, i, h.wind, h.sun, s.erz[i], h.t) * (1 - loss);
    }
    const fromStore = Math.min(budget, Math.max(0, D * 1.05 - sup));
    if (sup + Math.min(budget, Math.max(0, D - sup)) < D * 0.999) shortage = true;
    budget -= fromStore;
    const need = D * 1.05 - sup - fromStore;
    if (need > 0) { needs.push(need); samples.push(h); }
  }
  if (!shortage) return null;
  return { needs, samples };
}

export function currentD0(s: State, ec: Econ): number {
  let D = 0;
  for (let j = 0; j < 9; j++) D += s.ver[j] * ec.ver[j].D * Math.pow(2, s.aus[j]);
  return D;
}

/** price of n more units of generator i */
export function genCost(s: State, ec: Econ, i: number, n: number): number {
  let c = 0;
  for (let k = 0; k < n; k++) c += priceGen(s, ec, i, s.erz[i] + k);
  return c;
}

function unit(s: State, ec: Econ, i: number, h: Sample): number {
  const loss = lineLoss(s, ec, h.sun);
  // power of one more unit at the current milestone multiplier (conservative: milestones only add)
  return genPower(s, ec, i, h.wind, h.sun, 1, h.t) * mult(s.erz[i]) * (1 - loss);
}

function enough(s: State, ec: Econ, need: Need, add: [number, number][]): boolean {
  for (let k = 0; k < need.needs.length; k++) {
    const h = need.samples[k];
    const loss = lineLoss(s, ec, h.sun);
    let extra = 0;
    for (const [i, n] of add) {
      extra += (genPower(s, ec, i, h.wind, h.sun, s.erz[i] + n, h.t) - genPower(s, ec, i, h.wind, h.sun, s.erz[i], h.t)) * (1 - loss);
    }
    if (extra < need.needs[k] - 1e-9) return false;
  }
  return true;
}

export function candidates(s: State, ec: Econ, allowGas: boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < 8; i++) {
    if (ec.erz[i].r > s.region) continue;
    if (ec.erz[i].kind === 'gas' && !allowGas) continue;
    out.push(i);
  }
  return out;
}

export function singleCount(s: State, ec: Econ, need: Need, i: number): number {
  let n = 0;
  for (let k = 0; k < need.needs.length; k++) {
    const u = unit(s, ec, i, need.samples[k]);
    if (u <= 0) return Infinity;
    n = Math.max(n, Math.ceil(need.needs[k] / u - 1e-9));
  }
  return Math.max(1, n);
}

export function bestBundle(s: State, ec: Econ, need: Need, allowGas: boolean, maxCost: number): Bundle | null {
  const types = candidates(s, ec, allowGas);
  const K = need.needs.length;
  const U = new Map<number, Float64Array>();
  for (const i of types) {
    const u = new Float64Array(K);
    for (let k = 0; k < K; k++) u[k] = unit(s, ec, i, need.samples[k]);
    U.set(i, u);
  }
  // prefix costs
  const LIM = 400;
  const pre = new Map<number, number[]>();
  const prefix = (i: number): number[] => {
    let p = pre.get(i);
    if (!p) {
      p = [0];
      for (let k = 0; k < LIM; k++) { p.push(p[k] + priceGen(s, ec, i, s.erz[i] + k)); if (p[k + 1] > maxCost) break; }
      pre.set(i, p);
    }
    return p;
  };
  const costOf = (i: number, n: number): number => { const p = prefix(i); return n < p.length ? p[n] : Infinity; };
  let best: Bundle | null = null;
  const consider = (gens: [number, number][]): void => {
    const g = gens.filter((x) => x[1] > 0);
    if (!g.length) return;
    const cost = g.reduce((a, [i, n]) => a + costOf(i, n), 0);
    if (!(cost <= maxCost)) return;
    if (best && cost >= best.genCost) return;
    if (!enough(s, ec, need, g)) return;
    best = { gens: g, genCost: cost };
  };
  const single = new Map<number, number>();
  for (const i of types) {
    const u = U.get(i)!;
    let n = 0;
    for (let k = 0; k < K; k++) { if (u[k] <= 0) { n = Infinity; break; } n = Math.max(n, Math.ceil(need.needs[k] / u[k] - 1e-9)); }
    n = Math.max(1, n);
    single.set(i, n);
    if (n < LIM) consider([[i, n]]);
  }
  for (const a of types) {
    const ua = U.get(a)!;
    const na = single.get(a)!;
    const lim = Math.min(Number.isFinite(na) ? na - 1 : LIM, prefix(a).length - 1);
    for (const b of types) {
      if (a === b) continue;
      const ub = U.get(b)!;
      for (let x = 1; x <= lim; x++) {
        const ca = costOf(a, x);
        if (best && ca >= (best as Bundle).genCost) break;
        let nb = 0;
        let ok = true;
        for (let k = 0; k < K; k++) {
          const rest = need.needs[k] - x * ua[k];
          if (rest <= 0) continue;
          if (ub[k] <= 0) { ok = false; break; }
          const c = Math.ceil(rest / ub[k] - 1e-9);
          if (c > nb) nb = c;
        }
        if (!ok) continue;
        if (nb >= LIM) continue;
        consider([[a, x], [b, nb]]);
      }
    }
  }
  return best;
}

export { storageCap };
