import { describe, expect, it } from 'vitest';
import { newWorld, wDecide, wStep } from '../../src/core/world';

// sim/weltnetz.py (PREIS 1.4): "Ende: 62 min 38 s | Sonne [54, 69, 55, 70, 62] Speicher [18, 13, 20, 15, 23] Kabel [5, 5, 4, 4, 5]"
describe('world grid parity with sim/weltnetz.py', () => {
  it('greedy player ends like the Python simulation', () => {
    const w = newWorld();
    while (!w.done && w.t < 4 * 3600) {
      wStep(w);
      if (w.t % 15 === 0) wDecide(w);
    }
    console.log('world end', w.doneAt, w.sol, w.sp, w.cab);
    expect(w.doneAt).not.toBeNull();
    expect(Math.abs((w.doneAt ?? 0) - (62 * 60 + 38))).toBeLessThanOrEqual(60);
  });
});
