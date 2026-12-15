import { describe, expect, it } from 'vitest';
import { W_RAFFER, newWorld, wDecide, wForecast, wStep } from '../../src/core/world';

// sim/weltnetz.py (SP 480, PREIS 0.85, Zeitraffer 8): "Ende: 57 min 0 s (Weltzeit 4046) | Sonne [56, 53, 57, 54, 53] Speicher [11, 9, 11, 11, 9] Kabel [4, 4, 4, 4, 4]"
describe('world grid parity with sim/weltnetz.py', () => {
  it('greedy player ends like the Python simulation', () => {
    const w = newWorld();
    let real = 0;
    let raffer = false;
    while (!w.done && real < 4 * 3600) {
      for (let i = 0; i < (raffer ? W_RAFFER : 1) && !w.done; i++) wStep(w);
      real++;
      if (!raffer && real % 15 === 0) { wDecide(w); raffer = wForecast(w) === null; }
    }
    console.log('world end', real, w.doneAt, w.sol, w.sp, w.cab);
    expect(w.done).toBe(true);
    expect(Math.abs(real - (57 * 60 + 0))).toBeLessThanOrEqual(120);
    expect(w.cab).toEqual([4, 4, 4, 4, 4]);
  });
});
