import { describe, expect, it } from 'vitest';
import { DAY, VMAX, WIND_PERIOD } from '../../src/core/config';
import { Game, newMeta } from '../../src/core/game';
import { newQuestState, quest, questProgress, type Quest, type QuestKey, type QuestState } from '../../src/core/quest';
import { currentD0 } from '../../src/core/package';
import { emptyTick, genPower, lineLoss, priceCon, priceGen, type Tick } from '../../src/core/sim';

function game(region = 0, land = 1): Game {
  const g = Game.fresh(land, newMeta(), 1);
  const s = g.s;
  s.region = region;
  if (region > 0) {
    s.erz[0] = 1;
    for (let k = 0; k < region; k++) s.ver[k] = VMAX[k];
  }
  setLast(g, 1.2);
  return g;
}

function setLast(g: Game, cov: number, extra: Partial<Tick> = {}): void {
  const D = 1000;
  g.s.last = { ...emptyTick(), D, D0: D, S: cov * D, shortage: cov < 0.999, ...extra };
}

/** fresh quest state: first call shows the candidate */
function q1(g: Game): Quest { return quest(g, newQuestState()); }

/** run quest once per game second for n seconds */
function run(g: Game, st: QuestState, n: number, each?: (t: number) => void): Quest {
  let q = quest(g, st);
  for (let k = 0; k < n; k++) { g.s.t++; each?.(g.s.t); q = quest(g, st); }
  return q;
}

describe('quest rules (3.2)', () => {
  it('1 fault first, with taps, also before the windmill rule', () => {
    const g = game(3);
    g.s.erz[0] = 0;
    g.s.faults = [{ region: 2, start: 0, taps: 3, storm: false, until: -1 }];
    expect(q1(g)).toMatchObject({ k: 'fault', region: 2, a: 3, b: 5 });
  });

  it('2 no windmill: money / price', () => {
    const g = game(0);
    g.s.money = 3;
    expect(q1(g)).toMatchObject({ k: 'mill', a: 3, b: priceGen(g.s, g.ec, 0) });
    expect(q1(g).b).toBe(8);
  });

  it('3 second bulb only in the hut region', () => {
    const g = game(0);
    g.s.erz[0] = 1;
    expect(q1(g)).toMatchObject({ k: 'bulb2', a: 1, b: 2 });
    g.s.region = 2; // head start with ver[0] = 1
    expect(q1(g).k).not.toBe('bulb2');
  });

  it('4 shortage after 5 s below 95 %, with the next step from deficitFix', () => {
    const g = game(2);
    g.s.ver[2] = 4;
    g.s.money = 1e6;
    setLast(g, 0.8, { wind: 1 });
    const st = newQuestState();
    const first = quest(g, st);
    expect(first.k).not.toBe('short');
    const q = run(g, st, 8);
    expect(q.k).toBe('short');
    expect(q.i).toBeDefined();
    expect(q.b).toBeGreaterThan(0);
    expect(q.a).toBe(1e6);
    expect(q.w).toBeGreaterThan(0);
    // same choice as Game.deficitFix() when the last tick is short
    const fix = g.deficitFix()!;
    expect(q.i).toBe(fix.i);
    expect(q.n).toBe(fix.n);
  });

  it('4 shortage: cheapest helping generator when the fix is not half affordable', () => {
    const g = game(3);
    g.s.money = 1;
    setLast(g, 0.2, { wind: 1 });
    const st = newQuestState();
    st.short = true;
    const q = quest(g, st);
    expect(q.k).toBe('short');
    expect(q.n).toBe(1);
    const cheapest = Math.min(...[0, 1, 2, 3].map((i) => priceGen(g.s, g.ec, i)));
    expect(q.b).toBeCloseTo(cheapest);
  });

  it('4 shortage ends after 5 s at >= 100 %', () => {
    const g = game(2);
    const st = newQuestState();
    st.short = true;
    setLast(g, 1.0);
    run(g, st, 4);
    expect(st.short).toBe(true);
    run(g, st, 1);
    expect(st.short).toBe(false);
  });

  it('4 between 95 and 100 % the shortage neither starts nor ends', () => {
    const g = game(2);
    const st = newQuestState();
    setLast(g, 0.97);
    run(g, st, 20);
    expect(st.short).toBe(false);
    st.short = true;
    run(g, st, 20);
    expect(st.short).toBe(true);
  });

  it('7 before 4: money >= 50 % of the substation and coverage above 90 %', () => {
    const g = game(2);
    g.s.money = 0.6 * g.ec.region[3];
    setLast(g, 0.93);
    const st = newQuestState();
    st.short = true;
    expect(quest(g, st)).toMatchObject({ k: 'save', region: 3 });
    setLast(g, 0.85);
    expect(quest(newGameCopy(g), { ...newQuestState(), short: true }).k).toBe('short');
  });

  it('5 evening peak within 60 s with a negative forecast', () => {
    const g = game(5);
    g.s.ver[5] = 2;
    g.s.dayStart = 0;
    g.s.t = Math.round(g.ec.land.dayShare * DAY) - 30;
    setLast(g, 1.2, { wind: 1 });
    const q = q1(g);
    expect(q.k).toBe('peak');
    expect(q.secs).toBeCloseTo(30);
    expect(q.w).toBeGreaterThan(0);
    g.s.t -= 100; // 130 s before the peak: no peak quest
    expect(q1(g).k).not.toBe('peak');
  });

  it('6 hut: lamps n/8', () => {
    const g = game(0);
    g.s.erz[0] = 1;
    g.s.ver[0] = 3;
    expect(q1(g)).toMatchObject({ k: 'hut', a: 3, b: 8 });
  });

  it('7 save for the next substation after a full hut', () => {
    const g = game(0);
    g.s.erz[0] = 1;
    g.s.ver[0] = 8;
    g.s.money = 140;
    expect(q1(g)).toMatchObject({ k: 'save', region: 1, a: 140, b: g.ec.region[1] });
  });

  it('7 save when no consumer is affordable, 8 connect when one is', () => {
    const g = game(2);
    g.s.ver[2] = 3;
    g.s.money = 0;
    expect(q1(g)).toMatchObject({ k: 'save', region: 3 });
    g.s.money = priceCon(g.s, g.ec, 2);
    expect(q1(g)).toMatchObject({ k: 'connect', i: 2, region: 2, a: 3, b: VMAX[2], export: false });
  });

  it('8 connect needs more than 5 % reserve; export flag from the industrial plain', () => {
    const g = game(4);
    g.s.ver[4] = 2;
    g.s.money = priceCon(g.s, g.ec, 4);
    setLast(g, 1.04);
    expect(q1(g).k).toBe('save');
    setLast(g, 1.3, { exportW: 300 });
    expect(q1(g)).toMatchObject({ k: 'connect', i: 4, export: true });
  });

  it('9 capital districts n/4', () => {
    const g = game(8);
    g.s.ver[8] = 2;
    expect(q1(g)).toMatchObject({ k: 'capital', a: 2, b: 4 });
  });

  it('10 a whole day without flicker: running streak s.full / DAY', () => {
    const g = game(8);
    g.s.ver[8] = 4;
    g.s.full = 100;
    expect(q1(g)).toMatchObject({ k: 'fullday', a: 100, b: DAY });
  });

  it('11 star b open, else done', () => {
    const g = game(8);
    g.s.ver[8] = 4;
    g.s.ended = true;
    g.s.aus = [3, 3, 1, 0, 0, 0, 0, 0, 0];
    expect(q1(g)).toMatchObject({ k: 'starB', a: 7, b: 22 });
    g.landMeta().stars[1] = true;
    expect(q1(g).k).toBe('done');
  });

  it('quest only reads the game', () => {
    const g = game(5);
    g.s.money = 123;
    const before = JSON.stringify(g.s);
    const st = newQuestState();
    st.short = true;
    for (let k = 0; k < 20; k++) quest(g, st);
    expect(JSON.stringify(g.s)).toBe(before);
    expect(g.events.length).toBe(0);
  });

  it('questProgress', () => {
    expect(questProgress({ k: 'hut', a: 2, b: 8 })).toBe(0.25);
    expect(questProgress({ k: 'save', a: 900, b: 300 })).toBe(1);
    expect(questProgress({ k: 'done' })).toBeNull();
    expect(questProgress({ k: 'peak', secs: 30, w: 5 })).toBeNull();
  });
});

function newGameCopy(g: Game): Game {
  return new Game(JSON.parse(JSON.stringify(g.s)), g.meta);
}

describe('quest chain', () => {
  it('has no gap for regions 0..8 in any money / fill / reserve state', () => {
    const allowed: QuestKey[] = ['mill', 'bulb2', 'short', 'peak', 'hut', 'save', 'connect', 'capital', 'fullday'];
    for (let k = 0; k <= 8; k++) {
      for (const fill of [0, 0.5, 1]) {
        for (const moneyF of [0, 0.3, 0.6, 2]) {
          for (const cov of [0.5, 1.02, 1.5]) {
            const g = game(k);
            if (k === 0) g.s.erz[0] = 1;
            g.s.ver[k] = Math.round(fill * VMAX[k]) || (k === 0 ? 1 : 0);
            g.s.money = moneyF * (k < 8 ? g.ec.region[k + 1] : 1e12);
            setLast(g, cov);
            for (const short of [false, true]) {
              const q = quest(g, { ...newQuestState(), short });
              expect(allowed, `region ${k} fill ${fill} money ${moneyF} cov ${cov}`).toContain(q.k);
              if (k === 8 && g.s.ver[8] < 4 && !short) expect(q.k).toBe('capital');
            }
          }
        }
      }
    }
  });

  it('follows the opening: mill, bulb2, hut, save, connect', () => {
    const g = game(0);
    const keys: QuestKey[] = [];
    keys.push(q1(g).k);
    g.s.erz[0] = 1; keys.push(q1(g).k);
    g.s.ver[0] = 2; keys.push(q1(g).k);
    g.s.ver[0] = 8; keys.push(q1(g).k);
    g.s.region = 1; g.s.money = priceCon(g.s, g.ec, 1); keys.push(q1(g).k);
    expect(keys).toEqual(['mill', 'bulb2', 'hut', 'save', 'connect']);
  });
});

describe('quest minimum duration and hysteresis', () => {
  function changes(log: [number, QuestKey][]): [number, QuestKey, QuestKey][] {
    const out: [number, QuestKey, QuestKey][] = [];
    for (let k = 1; k < log.length; k++) if (log[k][1] !== log[k - 1][1]) out.push([log[k][0], log[k - 1][1], log[k][1]]);
    return out;
  }
  function assertSpacing(log: [number, QuestKey][]): number {
    const ch = changes(log);
    let lastT = -Infinity;
    for (const [t, from, to] of ch) {
      if (from !== 'fault' && to !== 'fault') expect(t - lastT, `${from} -> ${to} at ${t}`).toBeGreaterThanOrEqual(8);
      lastT = t;
    }
    return ch.length;
  }

  it('fluctuating coverage over 600 s: at most one change per 8 s', () => {
    const g = game(3);
    g.s.ver[3] = 4;
    let seed = 7;
    const rnd = (): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const st = newQuestState();
    const log: [number, QuestKey][] = [];
    for (let t = 0; t < 600; t++) {
      g.s.t = t;
      // wind gusts: coverage 0.85..1.15 per second, slow drift, money slowly crosses 50 % and affordability
      setLast(g, 1 + 0.15 * Math.sin(t / 40) + (rnd() - 0.5) * 0.2, { wind: 1 });
      g.s.money = t * g.ec.region[4] / 800;
      if (t === 300) g.s.faults = [{ region: 2, start: t, taps: 0, storm: false, until: -1 }];
      if (t === 310) g.s.faults = [];
      log.push([t, quest(g, st).k]);
    }
    const n = assertSpacing(log);
    expect(n).toBeGreaterThan(3);
    expect(log.some(([, k]) => k === 'short')).toBe(true);
    expect(log.some(([, k]) => k === 'fault')).toBe(true);
  });

  it('real step loop over 600 s with the wind crossing the balance point', () => {
    const g = game(3);
    g.s.ver[3] = 0;
    g.s.money = 0;
    g.s.windPhase = 1 - 300 / WIND_PERIOD; // wind factor 1 at t = 300
    // wind farms (type 0) so that supply equals demand at wind factor 1
    const D0 = currentD0(g.s, g.ec);
    const loss = lineLoss(g.s, g.ec, 0);
    while (genPower(g.s, g.ec, 0, 1, 0) * (1 - loss) < D0) g.s.erz[0]++;
    const st = newQuestState();
    const log: [number, QuestKey][] = [];
    let now = 0;
    for (let k = 0; k < 600; k++) {
      now += 1000;
      g.input(now);
      g.taps = k % 3 === 0 ? 4 : 0; // uneven cranking adds noise
      g.second(now, { present: true });
      log.push([g.s.t, quest(g, st).k]);
    }
    const n = assertSpacing(log);
    expect(n).toBeGreaterThan(0);
    expect(log.some(([, k]) => k === 'short')).toBe(true);
  });

  it('a fault replaces any quest at once, and a fulfilled quest may go early', () => {
    const g = game(2);
    g.s.ver[2] = 3;
    g.s.money = priceCon(g.s, g.ec, 2);
    const st = newQuestState();
    expect(quest(g, st).k).toBe('connect');
    g.s.t++;
    g.s.faults = [{ region: 1, start: g.s.t, taps: 0, storm: false, until: -1 }];
    expect(quest(g, st).k).toBe('fault');
    g.s.t++;
    g.s.faults = [];
    expect(quest(g, st).k).toBe('connect');
    // a new candidate waits while the shown quest is valid and younger than 8 s
    g.s.money = 0.6 * g.ec.region[3];
    g.s.t++;
    expect(quest(g, st).k).toBe('connect');
    g.s.t += 8;
    expect(quest(g, st).k).toBe('save');
    // fulfilled: the substation is bought -> next quest right away
    g.s.t++;
    g.s.region = 3; g.s.money = 0;
    expect(quest(g, st)).toMatchObject({ k: 'save', region: 4 });
  });
});
