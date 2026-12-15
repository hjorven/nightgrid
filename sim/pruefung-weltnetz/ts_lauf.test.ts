import { it } from 'vitest';
import { newWorld, wDecide, wStep } from '../../src/core/world';
it('ts lauf', () => {
  const w = newWorld();
  while (!w.done && w.t < 4 * 3600) { wStep(w); if (w.t % 15 === 0) wDecide(w);
    if (w.t % 300 === 0) console.log(w.t/60, Math.round(w.money), JSON.stringify(w.sol), JSON.stringify(w.sp), JSON.stringify(w.cab)); }
  console.log('ENDE', w.doneAt, w.sol, w.sp, w.cab, w.earned);
}, 120000);
