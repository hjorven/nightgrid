// Number formatting (03-design.md 7.1): own function, 3 significant digits, narrow no-break space before the unit.
export type Lang = 'en' | 'de' | 'xx';
const NB = ' ';
const SUF: Record<'en' | 'de', string[]> = {
  en: ['', 'k', 'M', 'B', 'T', 'Qa', 'Qi'],
  de: ['', 'Tsd', 'Mio', 'Mrd', 'Bio', 'Brd', 'Trd'],
};

function sig3(v: number): string {
  // v in [1, 1000)
  if (v >= 100) return v.toFixed(0);
  if (v >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

function dec(s: string, lang: Lang): string {
  return lang === 'de' ? s.replace('.', ',') : s;
}

export function num(x: number, lang: Lang): string {
  const L = lang === 'de' ? 'de' : 'en';
  if (!Number.isFinite(x)) return '∞';
  const neg = x < 0;
  let a = Math.abs(x);
  if (a < 1000) {
    let s = a >= 100 ? a.toFixed(0) : a >= 10 ? a.toFixed(1) : a.toFixed(2);
    if (Number.isInteger(a)) s = a.toFixed(0);
    return (neg ? '−' : '') + dec(s, lang);
  }
  let k = 0;
  while (a >= 1000 && k < SUF[L].length - 1) { a /= 1000; k++; }
  // rounding can produce 1000.0 -> carry
  let s = sig3(a);
  if (parseFloat(s) >= 1000 && k < SUF[L].length - 1) { a /= 1000; k++; s = sig3(a); }
  if (a >= 1000) return (neg ? '−' : '') + dec(x.toExponential(2), lang);
  return (neg ? '−' : '') + dec(s, lang) + NB + SUF[L][k];
}

export function full(x: number, lang: Lang): string {
  return Math.round(x).toLocaleString(lang === 'de' ? 'de-DE' : 'en-US');
}

export function watt(w: number, lang: Lang): string {
  const u: [number, string][] = [[1e12, 'TW'], [1e9, 'GW'], [1e6, 'MW'], [1e3, 'kW']];
  for (const [g, n] of u) {
    if (Math.abs(w) >= g * 0.9995) {
      let v = w / g;
      let s = sig3(Math.abs(v));
      if (parseFloat(s) >= 1000) { v = v; s = sig3(Math.abs(v)); }
      return (w < 0 ? '−' : '') + dec(s, lang) + NB + n;
    }
  }
  return (w < 0 ? '−' : '') + Math.round(Math.abs(w)) + NB + 'W';
}

export function pct(x: number, lang: Lang, sign = true): string {
  const v = Math.round(x * 100);
  const s = (sign && v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + NB + '%';
  return lang === 'de' ? s : s;
}

export function clock(secs: number): string {
  const m = Math.floor(Math.max(0, secs) / 60);
  const s = Math.floor(Math.max(0, secs) % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function duration(secs: number, lang: Lang): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (h > 0) return lang === 'de' ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h ${String(m).padStart(2, '0')} min`;
  return `${m} min`;
}

/** game clock: the day starts at 06:00 with sunrise; day part spans 06:00-18:00 visually scaled */
export function gameTime(ph: number, dayShare: number): string {
  // map phase to a 24 h clock: sunrise 06:00, sunset at 06:00 + 12 h * (dayShare / 0.6) clipped
  const sunriseH = 6;
  const dayH = 14 * (dayShare / 0.6);
  let h: number;
  if (ph < dayShare) h = sunriseH + (ph / dayShare) * dayH;
  else h = sunriseH + dayH + ((ph - dayShare) / (1 - dayShare)) * (24 - dayH);
  h = h % 24;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
