// World grid finale (03-design.md 11.4). Port of sim/weltnetz.py (numbers and rules live there).
export const W_TAG = 720;
export const W_N = 5;
export const W_LON = [0, 0.2, 0.4, 0.6, 0.8];
export const W_D = 100e9;
export const W_B = 40e9;
export const W_SOL = 4e9;
export const W_SOL_PRICE = 400;
export const W_SOL_F = 1.06;
export const W_SP = 4e9 * 120;
export const W_SP_RATE = 4e9;
export const W_SP_PRICE = 900;
export const W_SP_F = 1.1;
export const W_ETA = 0.85;
export const W_CAB = 12e9;
export const W_CAB_PRICE = 2500;
export const W_CAB_F = 2.6;
export const W_CAB_MAX = 6;
export const W_LOSS = 0.05;
export const W_PRICE = 0.85e-9; // thaler per W and s (0.85 per GW)
export const W_RAFFER = 8; // the proof day runs 8x once the forecast holds a full world day
export const W_START = 2000;
const VOLL_GEWICHT = 0.5;

export interface WorldState {
  t: number;
  money: number;
  sol: number[];
  sp: number[];
  charge: number[];
  cab: number[]; // level per ring link k -> k+1
  fullSince: number | null;
  done: boolean;
  doneAt: number | null;
  earned: number;
  last: { covered: number[]; demand: number[]; full: boolean; flows: number[] };
}

export function newWorld(): WorldState {
  return {
    t: 0, money: W_START, sol: [0, 0, 0, 0, 0], sp: [0, 0, 0, 0, 0], charge: [0, 0, 0, 0, 0], cab: [0, 0, 0, 0, 0],
    fullSince: null, done: false, doneAt: null, earned: 0,
    last: { covered: [0, 0, 0, 0, 0], demand: [W_D, W_D, W_D, W_D, W_D], full: false, flows: [0, 0, 0, 0, 0] },
  };
}

export function wPhase(k: number, t: number): number { return (((t / W_TAG + W_LON[k]) % 1) + 1) % 1; }
export function wSun(k: number, t: number): number { const p = wPhase(k, t); return p < 0.5 ? Math.sin((Math.PI * p) / 0.5) : 0; }
export function wDemand(k: number, t: number): number { const p = wPhase(k, t); return W_D * (p >= 0.5 && p < 0.62 ? 1.35 : 1); }
export function wCap(w: WorldState): number[] { return w.cab.map((l) => (l > 0 ? W_CAB * 2 ** (l - 1) : 0)); }

/** Edmonds-Karp on 5 lands + source + sink; returns import per land after loss and the flow per ring link (signed, k -> k+1) */
export function maxFlow(over: number[], short: number[], cap: number[]): { imp: number[]; flows: number[] } {
  const N = W_N;
  const S = N;
  const T = N + 1;
  const V = N + 2;
  const c: number[][] = Array.from({ length: V }, () => new Array(V).fill(0));
  const f: number[][] = Array.from({ length: V }, () => new Array(V).fill(0));
  for (let k = 0; k < N; k++) {
    c[S][k] = over[k];
    c[k][T] = short[k] > 0 ? short[k] / (1 - W_LOSS) : 0;
  }
  for (let i = 0; i < N; i++) {
    const a = i;
    const b = (i + 1) % N;
    c[a][b] += cap[i];
    c[b][a] += cap[i];
  }
  const eps = 1e-9 * 1e9; // python works in GW with 1e-9; here in W
  for (;;) {
    const prev = new Array(V).fill(-1);
    prev[S] = S;
    const q = [S];
    while (q.length && prev[T] < 0) {
      const u = q.shift()!;
      for (let v = 0; v < V; v++) if (prev[v] < 0 && c[u][v] - f[u][v] > eps) { prev[v] = u; q.push(v); }
    }
    if (prev[T] < 0) break;
    let v = T;
    let bott = Infinity;
    while (v !== S) { const u = prev[v]; bott = Math.min(bott, c[u][v] - f[u][v]); v = u; }
    v = T;
    while (v !== S) { const u = prev[v]; f[u][v] += bott; f[v][u] -= bott; v = u; }
  }
  const imp = new Array(N).fill(0).map((_, k) => f[k][T] * (1 - W_LOSS));
  const flows = new Array(N).fill(0).map((_, i) => f[i][(i + 1) % N]);
  return { imp, flows };
}

export function wStep(w: WorldState, real = true, t = w.t, charge = w.charge, dt = 1, factor = 1): { covered: number[]; demand: number[]; full: boolean } {
  const N = W_N;
  const over = new Array(N).fill(0);
  const short = new Array(N).fill(0);
  const local = new Array(N).fill(0);
  const dem = new Array(N).fill(0);
  for (let k = 0; k < N; k++) {
    const g = W_B + w.sol[k] * W_SOL * wSun(k, t);
    const d = wDemand(k, t);
    dem[k] = d;
    local[k] = Math.min(g, d);
    if (g >= d) over[k] = g - d; else short[k] = d - g;
  }
  for (let k = 0; k < N; k++) {
    if (short[k] > 0 && charge[k] > 0) {
      const x = Math.min(short[k], charge[k] / dt, w.sp[k] * W_SP_RATE);
      charge[k] -= x * dt; short[k] -= x; local[k] += x;
    }
  }
  const { imp, flows } = maxFlow(over, short, wCap(w));
  const exp = imp.reduce((a, b) => a + b, 0) / (1 - W_LOSS);
  const overSum = over.reduce((a, b) => a + b, 0);
  for (let k = 0; k < N; k++) {
    const rest = overSum > 0 ? over[k] * (1 - exp / overSum) : 0;
    if (rest > 0 && w.sp[k] > 0) charge[k] = Math.min(w.sp[k] * W_SP, charge[k] + Math.min(rest, w.sp[k] * W_SP_RATE) * W_ETA * dt);
  }
  const covered = local.map((x, k) => x + imp[k]);
  const full = covered.every((x, k) => x >= dem[k] - 1e-3 * 1e9 * 1e-3);
  if (real) {
    const inc = covered.reduce((a, b) => a + b, 0) * W_PRICE * factor;
    w.money += inc;
    w.earned += inc;
    if (full) {
      if (w.fullSince === null) w.fullSince = w.t;
      if (w.t - w.fullSince + 1 >= W_TAG && !w.done) { w.done = true; w.doneAt = w.t; }
    } else w.fullSince = null;
    w.last = { covered, demand: dem, full, flows };
    w.t += 1;
  }
  return { covered, demand: dem, full };
}

export type WBuy = 'sol' | 'sp' | 'cab';

export function wPrice(w: WorldState, kind: WBuy, k: number): number | null {
  if (kind === 'sol') return W_SOL_PRICE * W_SOL_F ** w.sol[k];
  if (kind === 'sp') return W_SP_PRICE * W_SP_F ** w.sp[k];
  return w.cab[k] < W_CAB_MAX ? W_CAB_PRICE * W_CAB_F ** w.cab[k] : null;
}

export function wBuy(w: WorldState, kind: WBuy, k: number): boolean {
  const p = wPrice(w, kind, k);
  if (p === null || p > w.money) return false;
  w.money -= p;
  if (kind === 'sol') w.sol[k]++;
  else if (kind === 'sp') w.sp[k]++;
  else w.cab[k]++;
  return true;
}

/** covered energy over the next two world days (15 s steps) from the real charge; used by the test player */
export function wDayValue(w: WorldState): number {
  let s = 0;
  const charge = [...w.charge];
  for (let i = 0; i < (2 * W_TAG) / 15; i++) {
    const r = wStep(w, false, w.t + i * 15, charge, 15);
    for (let k = 0; k < W_N; k++) {
      s += Math.min(r.covered[k], r.demand[k]) * 15 / 1e9;
      if (r.covered[k] >= r.demand[k] - 1e-6 * 1e9) s += (W_D / 1e9) * 15 * VOLL_GEWICHT;
    }
  }
  return s;
}

/** greedy player of the simulation (best value per price, saves up to 4x money) */
export function wDecide(w: WorldState): void {
  for (let n = 0; n < 50; n++) {
    const base = wDayValue(w);
    let best: { q: number; kind: WBuy; k: number; p: number } | null = null;
    for (let k = 0; k < W_N; k++) {
      for (const kind of ['sol', 'sp', 'cab'] as WBuy[]) {
        const p = wPrice(w, kind, k);
        if (p === null || p > w.money * 4) continue;
        const arr = kind === 'sol' ? w.sol : kind === 'sp' ? w.sp : w.cab;
        arr[k]++;
        const val = wDayValue(w) - base;
        arr[k]--;
        const q = val / p;
        if (!best || q > best.q) best = { q, kind, k, p };
      }
    }
    if (!best || best.q <= 0 || best.p > w.money) return;
    wBuy(w, best.kind, best.k);
  }
}

/** first second in the next world day where a land falls short: { s, k, missing } or null (deterministic) */
export function wForecast(w: WorldState): { s: number; k: number; missing: number } | null {
  const charge = [...w.charge];
  for (let i = 0; i < W_TAG; i++) {
    const r = wStep(w, false, w.t + i, charge, 1);
    for (let k = 0; k < W_N; k++) if (r.covered[k] < r.demand[k] - 1e-6 * 1e9) return { s: i, k, missing: r.demand[k] - r.covered[k] };
  }
  return null;
}

/** weakest land right now (lowest coverage), for the hint line */
export function wWeakest(w: WorldState): number | null {
  let worst = -1;
  let r = 1;
  w.last.covered.forEach((c, k) => { const x = c / w.last.demand[k]; if (x < r - 1e-6) { r = x; worst = k; } });
  return worst < 0 ? null : worst;
}
