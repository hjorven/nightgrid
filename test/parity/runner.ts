// Replays the reference loops of sim/export_trace.py with the TypeScript core.
import { buildEcon } from '../../src/core/econ';
import { landById } from '../../src/core/lands';
import { noTechs, CAP_BEFORE, CAP_AFTER, OFFLINE_AFTER, OFFLINE_BEFORE, DAY, type Techs } from '../../src/core/config';
import { newState, step, decide, checkEnd, type State } from '../../src/core/sim';

export interface Trace {
  land: number; mode: string; phase: number; noGas?: boolean; end: number | null;
  buys: [number, string, number, number][]; money: [number, number][]; techs?: Record<string, number>;
}

type Snap = [number, number, number[], number[], number[], number[], number[], boolean, number[]];
const snap = (s: State): Snap => [s.region, s.leit, [...s.erz], [...s.ver], [...s.aus], [...s.sp],
  [...s.dikes].sort((a, b) => a - b), s.cooling, [...s.passes].sort((a, b) => a - b)];

function diff(t: number, a: Snap, b: Snap, log: Trace['buys']): void {
  if (b[0] !== a[0]) log.push([t, 'region', b[0], b[0]]);
  if (b[1] !== a[1]) log.push([t, 'line', b[1], b[1]]);
  const names: [string, number][] = [['gen', 2], ['con', 3], ['up', 4], ['sto', 5]];
  for (const [name, ia] of names) {
    const x = a[ia] as number[]; const y = b[ia] as number[];
    for (let i = 0; i < x.length; i++) if (y[i] !== x[i]) log.push([t, name, i, y[i]]);
  }
  for (const j of b[6]) if (!a[6].includes(j)) log.push([t, 'dike', j, 1]);
  if (b[7] && !a[7]) log.push([t, 'cooling', 5, 1]);
  for (const j of b[8]) if (!a[8].includes(j)) log.push([t, 'pass', j, 1]);
}

export function runLand1(mode: 'aktiv' | 'gemischt' | 'idle', phase: number, noGas = false): Trace {
  const ec = buildEcon(landById(1), noTechs());
  const s = newState(1, phase, 1, false);
  const log: Trace['buys'] = [];
  const money: [number, number][] = [];
  let absentSince: number | null = null;
  let end: number | null = null;
  while (s.t < 30 * 86400) {
    let present: boolean;
    if (mode === 'aktiv') present = true;
    else if (mode === 'gemischt') present = (s.t % 10800) < 1200;
    else present = s.t < 600 || (s.t % 28800) < 120;
    const crank = present && s.erz[0] < 1;
    let factor: number;
    if (present) { absentSince = null; factor = 1.0; } else {
      if (absentSince === null) absentSince = s.t;
      const cap = s.region >= ec.controlFrom ? CAP_AFTER : CAP_BEFORE;
      factor = s.t - absentSince > cap ? 0.0 : (s.region >= ec.controlFrom ? OFFLINE_AFTER : OFFLINE_BEFORE);
    }
    step(s, ec, { present, taps: crank ? 3 : 0, offline: factor, parity: true });
    const a = snap(s);
    if (present && s.t % 15 === 0) decide(s, ec, { automatic: false, maxBuys: 200, noGas });
    else if (!present && s.region >= ec.crewFrom && s.t % 600 === 0) decide(s, ec, { automatic: true, maxBuys: 1, noGas });
    diff(s.t, a, snap(s), log);
    if (s.t % 60 === 0) money.push([s.t, s.money]);
    if (checkEnd(s)) { end = s.t; break; }
    s.t += 1;
  }
  return { land: 1, mode, phase, noGas, end, buys: log, money };
}

export function runLandN(land: number, phase: number, techs: Techs): Trace {
  const ec = buildEcon(landById(land), techs);
  const s = newState(land, phase, 1, techs.vorsprung > 0);
  const log: Trace['buys'] = [];
  const money: [number, number][] = [];
  let end: number | null = null;
  while (s.t < 6 * 3600) {
    const crank = s.erz[0] < 1;
    step(s, ec, { present: true, taps: crank ? 3 : 0, offline: 1.0, parity: true });
    const a = snap(s);
    if (s.t % 15 === 0) decide(s, ec, { automatic: false, maxBuys: 200, noGas: false });
    diff(s.t, a, snap(s), log);
    if (s.t % 60 === 0) money.push([s.t, s.money]);
    if (checkEnd(s)) { end = s.t; break; }
    s.t += 1;
  }
  void DAY;
  return { land, mode: 'aktiv', phase, end, buys: log, money };
}
