import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runLand1, runLandN, type Trace } from './runner';
import type { Techs } from '../../src/core/config';

const dir = join(__dirname, 'traces');
const load = (n: string): Trace => JSON.parse(readFileSync(join(dir, n + '.json'), 'utf8'));

function compare(ref: Trace, got: Trace, endTol: number): void {
  // first 50 purchases identical (kind, index, count, second)
  const n = Math.min(50, ref.buys.length);
  expect(got.buys.slice(0, n)).toEqual(ref.buys.slice(0, n));
  // region times within 5 s
  const regs = (tr: Trace) => tr.buys.filter((b) => b[1] === 'region').map((b) => b[0]);
  const a = regs(ref); const b = regs(got);
  expect(b.length).toBe(a.length);
  a.forEach((t, i) => expect(Math.abs(b[i] - t)).toBeLessThanOrEqual(5));
  expect(got.end).not.toBeNull();
  expect(Math.abs((got.end ?? 0) - (ref.end ?? 0))).toBeLessThanOrEqual(endTol);
  // money every 60 s within 0.1 % (while both runs are on the same purchase path)
  const m = Math.min(ref.money.length, got.money.length, 20);
  for (let i = 0; i < m; i++) {
    const r = ref.money[i][1]; const g = got.money[i][1];
    expect(Math.abs(g - r)).toBeLessThanOrEqual(Math.max(1e-6, Math.abs(r) * 0.001));
  }
}

describe('parity land 1 with wirtschaft.py', () => {
  for (const k of [0, 3, 6, 9]) {
    it(`active, wind phase ${k}/12`, () => compare(load(`land1-aktiv-${k}`), runLand1('aktiv', k / 12), 30));
  }
  it('active without gas (star a)', () => compare(load('land1-aktiv-ohnegas-0'), runLand1('aktiv', 0, true), 30));
  it('mixed', () => compare(load('land1-gemischt-0'), runLand1('gemischt', 0), 1200));
  it('idle', () => compare(load('land1-idle-0'), runLand1('idle', 0), 28800));
});

describe('parity lands 2-5 with mechaniken.py', () => {
  for (const land of [2, 3, 4, 5]) {
    it(`land ${land}`, () => {
      const ref = load(`land${land}-aktiv-0`);
      compare(ref, runLandN(land, 0, ref.techs as unknown as Techs), 60);
    });
  }
});
