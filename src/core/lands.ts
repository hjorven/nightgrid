// Weather, cost factor and mechanic per land (03-design.md 11.1 and 11.3).

export interface Mechanic {
  /** Coastland */
  coast?: number[]; // coastal regions hit by storm surges
  storm?: [number, number];
  stormSecs?: number; // max duration in the game (45 s); the sim models 12 s reaction
  dike?: number; // dike price factor x substation
  tideAmp?: number;
  tidePeriod?: number;
  tidePrice?: number;
  /** Dunes */
  heat?: number;
  cooling?: number; // factor on heat surcharge after line cooling
  coolingPrice?: number; // x substation small towns
  dayDemand?: number;
  batteryPrice?: number;
  /** Highlands */
  pumpFrom?: number;
  pumpPrice?: number;
  pumpCap?: number;
  passes?: number[];
  passLoss?: number;
  passPrice?: number;
  /** Isles */
  islands?: number[];
  islandLoss?: number[];
  cable?: number;
  cableLoss?: number;
}

export interface LandDef {
  id: number;
  key: 'vale' | 'coast' | 'dunes' | 'highlands' | 'isles';
  wind: number;
  sun: number;
  water: number;
  amp: number;
  dayShare: number;
  K: number;
  mech: Mechanic;
  seed: number;
}

export const LANDS: LandDef[] = [
  { id: 1, key: 'vale', wind: 1.0, sun: 1.0, water: 1.0, amp: 0.45, dayShare: 0.6, K: 1.0, mech: {}, seed: 7 },
  {
    id: 2, key: 'coast', wind: 2.0, sun: 0.7, water: 1.0, amp: 0.45, dayShare: 0.6, K: 1.05, seed: 21,
    mech: { coast: [3, 4, 5, 7], storm: [240, 360], stormSecs: 45, dike: 1.0, tideAmp: 0.6, tidePeriod: 720, tidePrice: 0.8 },
  },
  {
    id: 3, key: 'dunes', wind: 1.0, sun: 2.5, water: 0.3, amp: 0.45, dayShare: 0.75, K: 1.25, seed: 33,
    mech: { heat: 0.8, cooling: 0.5, coolingPrice: 0.5, dayDemand: 1.0, batteryPrice: 0.6 },
  },
  {
    id: 4, key: 'highlands', wind: 1.0, sun: 1.0, water: 2.0, amp: 0.8, dayShare: 0.6, K: 1.3, seed: 45,
    mech: { pumpFrom: 5, pumpPrice: 0.5, pumpCap: 2.0, passes: [3, 5, 7], passLoss: 0.08, passPrice: 0.5 },
  },
  {
    id: 5, key: 'isles', wind: 1.2, sun: 1.0, water: 0.8, amp: 0.65, dayShare: 0.6, K: 1.5, seed: 57,
    mech: { islands: [3, 5, 7], islandLoss: [3, 5, 7, 8], cable: 0.35, cableLoss: 0.04 },
  },
];

export function landById(id: number): LandDef {
  return LANDS[Math.max(1, Math.min(5, id)) - 1];
}
