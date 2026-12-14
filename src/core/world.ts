// World grid finale (03-design.md 11.4). Numbers come from sim/weltnetz.py (built before B12).
export interface WorldState {
  t: number;
  money: number;
  links: number[]; // purchased interconnector levels per link
  done: boolean;
}
