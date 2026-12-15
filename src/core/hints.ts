// Hint line with priority (03-design.md 4.3). Returns one hint or null.
import { DAY } from './config';
import type { Game } from './game';
import { genPower, lineLoss } from './sim';
import { currentD0 } from './package';

export type Hint =
  | { k: 'fault'; region: number }
  | { k: 'crank' }
  | { k: 'short'; watts: number; n: number; i: number }
  | { k: 'peak'; secs: number; forecast: number }
  | { k: 'region'; region: number }
  | { k: 'city' }
  | { k: 'firstMill' }
  | { k: 'capital' }
  | { k: 'starB' };

export function hint(g: Game): Hint | null {
  const s = g.s;
  if (s.faults.length) return { k: 'fault', region: s.faults[0].region };
  if (s.erz[0] === 0) return s.money >= 6 ? { k: 'firstMill' } : { k: 'crank' };
  if (s.last.shortage) {
    const fix = g.deficitFix();
    if (fix) return { k: 'short', watts: fix.watts, n: fix.n, i: fix.i };
  }
  if (s.region >= 5) {
    const ph = ((((s.t - s.dayStart) % DAY) + DAY) % DAY) / DAY;
    const share = g.ec.land.dayShare;
    const secs = (share - ph) * DAY;
    if (secs > 0 && secs < 60) {
      const f = peakForecast(g);
      if (f < 0) return { k: 'peak', secs, forecast: f };
    }
  }
  if (s.region < 8 && s.money >= g.ec.region[s.region + 1]) return { k: 'region', region: s.region + 1 };
  if (s.region === 7 && s.ver[7] === 0) return { k: 'city' };
  if (s.ver[8] === 4 && !s.ended) return { k: 'capital' };
  if (s.ended && s.aus.reduce((a, b) => a + b, 0) < 22) return { k: 'starB' };
  return null;
}

/** reserve at the evening peak with the current wind, no sun, storage at its current charge spread over the peak */
export function peakForecast(g: Game): number {
  const s = g.s;
  const ec = g.ec;
  const D = currentD0(s, ec) * 1.35;
  const loss = lineLoss(s, ec, 0);
  let sup = 0;
  for (let i = 0; i < 8; i++) sup += genPower(s, ec, i, s.last.wind, 0) * (1 - loss);
  const peakSecs = 0.12 * DAY;
  sup += s.charge / peakSecs;
  return D > 0 ? (sup - D) / D : 0;
}
