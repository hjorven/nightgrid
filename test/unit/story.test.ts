import { describe, expect, it } from 'vitest';
import { VMAX } from '../../src/core/config';
import { Game, newMeta } from '../../src/core/game';
import { emptyTick, priceGen, priceUp } from '../../src/core/sim';
import { dueCoach, dueStory, dueWorldStory, millAffordable, upgradeReady } from '../../src/core/story';
import { newWorld } from '../../src/core/world';

function game(region = 0, land = 1): Game {
  const g = Game.fresh(land, newMeta(), 1);
  const s = g.s;
  s.region = region;
  if (region > 0) {
    s.erz[0] = 1;
    for (let k = 0; k < region; k++) s.ver[k] = VMAX[k];
  }
  s.last = { ...emptyTick(), S: 1200, D: 1000, D0: 1000 };
  return g;
}

const dark = { lightHeld: 0 };
const lit = { lightHeld: 5 };

/** keys newly due after `change`, everything due before counts as logged */
function newly(g: Game, change: (g: Game) => void, now = dark, loggedAt?: Map<string, number>): string[] {
  const logged = new Set(dueStory(g, now, new Set()));
  change(g);
  return dueStory(g, now, logged, loggedAt);
}

describe('story triggers (2.3, 2.6)', () => {
  it('intro at the start, light after 2 s held', () => {
    const g = game(0);
    expect(dueStory(g, dark, new Set())).toEqual(['intro']);
    expect(dueStory(g, { lightHeld: 1.9 }, new Set(['intro']))).toEqual([]);
    expect(dueStory(g, { lightHeld: 2 }, new Set(['intro']))).toEqual(['light']);
  });

  it('mill, bulb2, hutfull', () => {
    const g = game(0);
    expect(newly(g, (x) => { x.s.erz[0] = 1; }, lit)).toEqual(['mill']);
    expect(newly(g, (x) => { x.s.ver[0] = 2; }, lit)).toEqual(['bulb2']);
    expect(newly(g, (x) => { x.s.ver[0] = 8; }, lit)).toEqual(['hutfull']);
  });

  it('near<k> at half the substation price, on<k> when bought (k = 1..7)', () => {
    for (const k of [1, 2, 3, 4, 6, 7]) {
      const g = game(k - 1);
      g.s.erz[0] = 1;
      g.s.money = 0.49 * g.ec.region[k];
      expect(newly(g, (x) => { x.s.money = 0.5 * x.ec.region[k]; }, lit)).toEqual([`near${k}`]);
      const got = newly(g, (x) => { x.s.region = k; }, lit);
      expect(got).toContain(`on${k}`);
    }
    const g = game(4);
    expect(newly(g, (x) => { x.s.money = 0.5 * x.ec.region[5]; }, lit, new Map([['on4', g.s.t]]))).toEqual(['near5']);
  });

  it('on8 with the first district, dist4 with all four', () => {
    const g = game(7);
    g.s.ver[7] = 0;
    expect(newly(g, (x) => { x.s.region = 8; }, lit)).toEqual(['near8']);
    expect(newly(g, (x) => { x.s.ver[8] = 1; }, lit)).toEqual(['on8']);
    expect(newly(g, (x) => { x.s.ver[8] = 4; }, lit)).toEqual(['dist4']);
  });

  it('short only after the first windmill', () => {
    const g = game(0);
    g.s.last.shortage = true;
    expect(dueStory(g, dark, new Set())).not.toContain('short');
    expect(newly(g, (x) => { x.s.erz[0] = 1; }, lit)).toContain('short');
  });

  it('stove (first upgrade of the hamlet), fault (not storm)', () => {
    const g = game(3);
    expect(newly(g, (x) => { x.s.aus[1] = 1; })).toEqual(['stove']);
    expect(newly(g, (x) => { x.s.faults = [{ region: 2, start: 0, taps: 0, storm: true, until: -1 }]; })).toEqual([]);
    expect(newly(g, (x) => { x.s.faults = [{ region: 2, start: 0, taps: 0, storm: false, until: -1 }]; })).toEqual(['fault']);
  });

  it('ruin 60 s after on4 was logged', () => {
    const g = game(4);
    g.s.t = 1000;
    const logged = new Set(dueStory(g, lit, new Set()));
    expect(logged.has('ruin')).toBe(false);
    const at = new Map([['on4', 970]]);
    expect(dueStory(g, lit, logged, at)).toEqual([]);
    g.s.t = 1030;
    expect(dueStory(g, lit, logged, at)).toEqual(['ruin']);
    // a log without times (old entries) does not hold it back
    g.s.t = 1000;
    expect(dueStory(g, lit, logged)).toEqual(['ruin']);
  });

  it('export from the first export income', () => {
    const g = game(4);
    expect(newly(g, (x) => { x.s.last.exportW = 10; }, dark, new Map([['on4', g.s.t]]))).toEqual(['export']);
  });

  it('dusk at the first evening, store, gas, ball', () => {
    const h = game(5);
    expect(newly(h, (x) => { x.s.last.part = 'evening'; })).toEqual(['dusk']);
    expect(newly(h, (x) => { x.s.sp[0] = 1; })).toEqual(['store']);
    expect(newly(h, (x) => { x.s.gasBuilt = true; })).toEqual(['gas']);
    expect(newly(h, (x) => { x.s.ball = { start: 0, dur: 30, seed: 1 }; })).toEqual(['ball']);
  });

  it('sunrise via s.region >= 5', () => {
    const g = game(4);
    g.s.t = 10000;
    const got = newly(g, (x) => { x.s.region = 5; });
    expect(got).toContain('sunrise');
    expect(got).toContain('near5');
  });

  it('crew and control room from econ thresholds (with techs earlier)', () => {
    const g = game(2);
    expect(newly(g, (x) => { x.s.region = 3; })).toContain('crew');
    const h = game(6);
    expect(newly(h, (x) => { x.s.region = 7; })).toContain('ctrl');
    const meta = newMeta();
    meta.techs.bautrupp = 1;
    const t = Game.fresh(1, meta, 1);
    t.s.region = 1;
    expect(dueStory(t, dark, new Set())).toContain('crew');
  });

  it('lit:<k> at most 3 per sheet', () => {
    const g = game(6);
    const keys = dueStory(g, lit, new Set()).filter((k) => k.startsWith('lit:'));
    expect(keys).toEqual(['lit:1', 'lit:2', 'lit:3']);
    expect(dueStory(g, lit, new Set(['lit:1', 'lit:2', 'lit:3']))).not.toContain('lit:4');
  });

  it('done when the sheet ended', () => {
    const g = game(8);
    g.s.ver[8] = 4;
    expect(newly(g, (x) => { x.s.ended = true; })).toEqual(['done']);
  });

  it('land keys (sheets II to V)', () => {
    const coast = game(3, 2);
    expect(newly(coast, (x) => { x.s.faults = [{ region: 3, start: 0, taps: 0, storm: true, until: -1 }]; })).toEqual(['surge']);
    expect(newly(coast, (x) => { x.s.dikes = [3]; })).toEqual(['dike']);
    expect(newly(coast, (x) => { x.s.erz[3] = 1; })).toEqual(['tide']);
    const dunes = game(5, 3);
    expect(newly(dunes, (x) => { x.s.last.sun = 0.9; })).toEqual(['heat']);
    expect(newly(dunes, (x) => { x.s.cooling = true; })).toEqual(['cooling']);
    expect(newly(dunes, (x) => { x.s.sp[0] = 1; })).toEqual(['store', 'battery']);
    const high = game(5, 4);
    expect(newly(high, (x) => { x.s.passes = [3]; })).toEqual(['pass']);
    expect(newly(high, (x) => { x.s.sp[1] = 1; })).toEqual(['store', 'pump']);
    const isles = game(2, 5);
    expect(newly(isles, (x) => { x.s.region = 3; })).toContain('cable');
    expect(newly(isles, (x) => { x.s.region = 7; })).toContain('lastisle');
    // the vale has none of them
    const vale = game(5, 1);
    vale.s.last.sun = 1; vale.s.cooling = true; vale.s.erz[3] = 1;
    expect(dueStory(vale, lit, new Set())).not.toContain('heat');
    expect(dueStory(vale, lit, new Set())).not.toContain('tide');
  });

  it('world keys', () => {
    expect(dueWorldStory(null, new Set())).toEqual([]);
    const w = newWorld();
    expect(dueWorldStory(w, new Set())).toEqual(['w_intro']);
    w.cab[0] = 1;
    w.last.full = true;
    w.done = true;
    expect(dueWorldStory(w, new Set(['w_intro']))).toEqual(['w_cable', 'w_night', 'w_done']);
  });

  it('quiet rule: a save at region 6 returns many keys at once, then nothing', () => {
    const g = game(6);
    g.s.erz = [40, 20, 10, 5, 0, 0, 0, 0];
    g.s.aus[1] = 2;
    g.s.sp[0] = 1;
    g.s.t = 50000;
    g.s.last = { ...g.s.last, exportW: 100, part: 'evening' };
    const due = dueStory(g, dark, new Set());
    for (const k of ['intro', 'light', 'mill', 'bulb2', 'hutfull', 'near1', 'on1', 'near2', 'on2', 'stove', 'near3', 'on3',
      'near4', 'on4', 'ruin', 'export', 'near5', 'sunrise', 'dusk', 'store', 'crew', 'near6', 'on6']) {
      expect(due, k).toContain(k);
    }
    expect(due.length).toBeGreaterThanOrEqual(20);
    // table order
    expect(due.indexOf('intro')).toBe(0);
    expect(due.indexOf('on1')).toBeLessThan(due.indexOf('on6'));
    const logged = new Set(due);
    expect(dueStory(g, dark, logged)).toEqual([]);
    const coach = dueCoach(g, new Set());
    expect(coach).toEqual(expect.arrayContaining(['bar', 'tabs', 'export', 'day', 'storage']));
    expect(dueCoach(g, new Set(coach))).toEqual([]);
  });
});

describe('coach marks (3.3)', () => {
  it('bar after the first windmill, station at the second bulb in the hut region', () => {
    const g = game(0);
    expect(dueCoach(g, new Set())).toEqual([]);
    g.s.erz[0] = 1;
    expect(dueCoach(g, new Set())).toEqual(['bar']);
    g.s.ver[0] = 2;
    expect(dueCoach(g, new Set(['bar']))).toEqual(['station']);
    g.s.region = 1;
    expect(dueCoach(g, new Set(['bar']))).toEqual(['tabs']);
  });

  it('upgrade when an upgrade is affordable', () => {
    const g = game(0);
    g.s.erz[0] = 1;
    g.s.ver[0] = 8;
    g.s.money = priceUp(g.s, g.ec, 0) - 1;
    expect(dueCoach(g, new Set(['bar', 'station']))).toEqual([]);
    g.s.money += 1;
    expect(upgradeReady(g)).toBe(0);
    expect(dueCoach(g, new Set(['bar', 'station']))).toEqual(['upgrade']);
  });

  it('fault, export, day, storage, ball', () => {
    const g = game(4);
    const seen = new Set(dueCoach(g, new Set()));
    g.s.faults = [{ region: 2, start: 0, taps: 0, storm: false, until: -1 }];
    g.s.last.exportW = 5;
    g.s.ball = { start: 0, dur: 30, seed: 1 };
    expect(dueCoach(g, seen)).toEqual(['fault', 'export', 'ball']);
    g.s.region = 5;
    expect(dueCoach(g, new Set([...seen, 'fault', 'export', 'ball']))).toEqual(['day', 'storage']);
  });

  it('star when the first gas plant is affordable', () => {
    const g = game(4);
    const seen = new Set(dueCoach(g, new Set()));
    g.s.money = priceGen(g.s, g.ec, 4);
    expect(dueCoach(g, seen)).toContain('star');
    g.s.gasBuilt = true;
    expect(dueCoach(g, seen)).not.toContain('star');
  });

  it('buy helper', () => {
    const g = game(0);
    expect(millAffordable(g)).toBe(false);
    g.s.money = 8;
    expect(millAffordable(g)).toBe(true);
  });
});
