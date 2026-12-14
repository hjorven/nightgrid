// Derived price and power tables for one land with the player's techs.
// Mirrors baue() in sim/wirtschaft.py and konfiguriere() in sim/stufe3/laender.py + sim/stufe4/mechaniken.py.
import {
  DEMAND, VMAX, VFACT, GKIND, GFACT, SCALE, LINES, STORAGE, EFFICIENCY, SOLAR_PEAK, GAS_COST,
  CREW_FROM, CONTROL_FROM, q, type GenKind, type Techs,
} from './config';
import type { LandDef } from './lands';

export interface Consumer { D: number; p: number; c: number; f: number; n: number; r: number }
export interface Generator { W: number; c: number; f: number; r: number; kind: GenKind; water: boolean }
export interface Econ {
  land: LandDef;
  techs: Techs;
  ver: Consumer[];
  erz: Generator[];
  region: number[];
  lines: [number, number, number][];
  storage: [number, number, number, number][];
  efficiency: number;
  controlFrom: number;
  crewFrom: number;
  prestigeMult: number;
  ingMult: number;
}

export function buildEcon(land: LandDef, techs: Techs): Econ {
  const K = land.K;
  const M = land.mech;
  const ver: Consumer[] = [];
  for (let k = 0; k < 9; k++) {
    ver.push({
      D: DEMAND[k], p: DEMAND[k] * q(k),
      c: DEMAND[k] * q(k) * 10 * Math.pow(1.45, k) * SCALE[k],
      f: VFACT[k], n: VMAX[k], r: k,
    });
  }
  ver[8].c = 15e9 * q(8) * 10 * Math.pow(1.45, 8) * SCALE[8] / ((Math.pow(1.15, 4) - 1) / 0.15);
  const erz: Generator[] = [];
  for (let k = 0; k < 8; k++) {
    const regel = 1.6 * DEMAND[k];
    erz.push({
      W: regel * (GKIND[k] === 'sun' ? SOLAR_PEAK : 1),
      c: regel * 0.75 * q(k) * 22 * Math.pow(1.45, k) * SCALE[k],
      f: GFACT[k], r: k, kind: GKIND[k], water: k === 1 || k === 3,
    });
  }
  erz[0].c = 8.0;
  erz[4].c *= GAS_COST;
  erz[7].c = 40e9;
  const region = [0.0];
  let cap = 0.0;
  for (let k = 1; k < 9; k++) {
    cap += VMAX[k - 1] * ver[k - 1].p;
    region.push(cap * 60 * Math.pow(1.3, k) * SCALE[k]);
  }
  // land: weather and cost factor (laender.konfiguriere)
  const kupfer = techs.kupfer > 0;
  const lines = LINES.map(([v, c, r]) => [Math.max(0.0, v - (kupfer ? 0.03 : 0)), c * K, r] as [number, number, number]);
  const storage = STORAGE.map(([cap2, c, f, r]) => [cap2, c * K, f, r] as [number, number, number, number]);
  erz.forEach((e, i) => {
    const f = e.kind === 'wind' ? land.wind : e.kind === 'sun' ? land.sun : (i === 1 || i === 3) ? land.water : 1.0;
    e.W *= f;
    e.c *= K;
  });
  ver.forEach((v) => { v.c *= K; });
  for (let i = 0; i < region.length; i++) region[i] = region[i] * K;
  // mechanics (mechaniken.konfiguriere)
  if (M.tideAmp !== undefined) { erz[3].kind = 'tide'; erz[3].c *= M.tidePrice ?? 1; }
  if (M.batteryPrice !== undefined) storage[0] = [storage[0][0], storage[0][1] * M.batteryPrice, storage[0][2], storage[0][3]];
  if (M.pumpFrom !== undefined) {
    storage[1] = [storage[1][0] * (M.pumpCap ?? 1), storage[1][1] * (M.pumpPrice ?? 1), storage[1][2], M.pumpFrom];
  }
  if (M.islands) for (const j of M.islands) region[j] *= 1 + (M.cable ?? 0);
  return {
    land, techs, ver, erz, region, lines, storage,
    efficiency: techs.akkus > 0 ? 0.95 : EFFICIENCY,
    controlFrom: techs.leitstelle > 0 ? 5 : CONTROL_FROM,
    crewFrom: techs.bautrupp > 0 ? 1 : CREW_FROM,
    prestigeMult: Math.pow(1.15, techs.nw),
    ingMult: Math.pow(0.9, techs.ing),
  };
}
