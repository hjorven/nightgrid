// mulberry32, state is a single uint32 so it can be saved. sim/export_trace.py has the same generator.
export function rngNext(state: { r: number }): number {
  let a = (state.r + 0x6d2b79f5) | 0;
  state.r = a >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** integer in [a, b] like Python random.randint */
export function rngInt(state: { r: number }, a: number, b: number): number {
  return a + Math.floor(rngNext(state) * (b - a + 1));
}
export function rngChoice<T>(state: { r: number }, arr: T[]): T {
  return arr[Math.floor(rngNext(state) * arr.length)];
}
