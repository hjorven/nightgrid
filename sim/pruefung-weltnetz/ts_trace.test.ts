import { it } from 'vitest';
import { newWorld, wDecide, wStep } from '../../src/core/world';
it('ts trace', () => {
  const w = newWorld();
  for (let i=0;i<300;i++) { wStep(w); if (w.t % 15 === 0) wDecide(w);
    if (w.t % 15 === 0) console.log('TR', w.t, w.money.toFixed(3), JSON.stringify(w.sol), JSON.stringify(w.sp), JSON.stringify(w.cab)); }
}, 120000);
