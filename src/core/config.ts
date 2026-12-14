// All numbers of 01-gameplay.md section 5 (Fassung 4) and sim/wirtschaft.py (Fassung 3).
// Lands 2 to 5 follow 03-design.md 11.1 and 11.3 (sim/stufe4/mechaniken.py).

export const DEMAND = [20, 150, 1.5e3, 20e3, 300e3, 4e6, 60e6, 1e9, 3.75e9];
export const VMAX = [8, 24, 16, 12, 12, 8, 6, 4, 4];
export const VFACT = [1.25, 1.18, 1.18, 1.18, 1.18, 1.2, 1.2, 1.22, 1.15];
export const UPGRADE_MAX = [3, 3, 3, 3, 3, 3, 3, 1, 0];
export const UPGRADE_K = 8.0;
export type GenKind = 'wind' | 'const' | 'gas' | 'sun' | 'tide';
export const GKIND: GenKind[] = ['wind', 'const', 'const', 'const', 'gas', 'sun', 'wind', 'const'];
export const GFACT = [1.12, 1.13, 1.13, 1.14, 1.14, 1.14, 1.15, 1.15];
export const SCALE = [1, 1, 1, 1.5, 0.6, 1.3, 1.8, 1.7, 2.2];
/** line tiers: loss, cost, from region */
export const LINES: [number, number, number][] = [
  [0.3, 0, 0], [0.22, 800, 1], [0.15, 2e5, 3], [0.08, 3e7, 4], [0.04, 2e10, 7],
];
/** storage: capacity J, base cost, factor, from region */
export const STORAGE: [number, number, number, number][] = [
  [20e9, 1.5e8, 1.12, 5], [300e9, 1.2e9, 1.12, 6], [4.5e12, 1.2e10, 1.12, 7],
];
export const EFFICIENCY = 0.85;
export const MILESTONES = [10, 25, 50, 100, 150, 200];
export const DAY = 360;
export const SOLAR_PEAK = 3.0;
export const CRANK_W = 3.0;
export const EXPORT = 0.2;
export const BAND: [number, number, number] = [0.05, 0.25, 0.1];
export const GAS_FUEL = 0.5;
export const GAS_COST = 2.0;
export const LINE_MIN = 300;
export const PRICE_EVENING = 2.0;
export const PRICE_NIGHT = 1.3;
export const OFFLINE_BEFORE = 0.6;
export const OFFLINE_AFTER = 1.0;
export const CAP_BEFORE = 12 * 3600; // Fassung 4: 12 h
export const CAP_AFTER = 24 * 3600;
export const CREW_FROM = 3;
export const CONTROL_FROM = 7;
export const BALL = { every: 240, secs: 25 };
export const WIND_PERIOD = 1700;
export const ABSENT_AFTER = 120;

export function q(k: number): number {
  return 0.025 * Math.pow(1.25, k);
}

export const REGION_COUNT = 9;

/** Tech tree (01-gameplay.md 8.2) */
export interface TechDef {
  id: TechId;
  costs: number[];
  group: 'income' | 'grid' | 'start';
}
export type TechId = 'nw' | 'ing' | 'kupfer' | 'bautrupp' | 'leitstelle' | 'akkus' | 'vorsprung';
export const TECHS: TechDef[] = [
  { id: 'nw', costs: [5, 10, 15, 20, 25], group: 'income' },
  { id: 'ing', costs: [8, 8, 8], group: 'income' },
  { id: 'kupfer', costs: [6], group: 'grid' },
  { id: 'akkus', costs: [6], group: 'grid' },
  { id: 'leitstelle', costs: [10], group: 'grid' },
  { id: 'bautrupp', costs: [5], group: 'start' },
  { id: 'vorsprung', costs: [8], group: 'start' },
];
export type Techs = Record<TechId, number>;
export function noTechs(): Techs {
  return { nw: 0, ing: 0, kupfer: 0, bautrupp: 0, leitstelle: 0, akkus: 0, vorsprung: 0 };
}
export const PATENTS_PER_LAND = 25;
export const PATENTS_PER_STAR = 5;
