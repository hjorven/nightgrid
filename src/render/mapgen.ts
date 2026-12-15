// Map recipe per land (03-design.md 3.4): regions spiral around the hut, fixed seed per land so every player sees
// the same map. Produces positions for consumers, substations, generator slots and the terrain drawing.
import { VMAX } from '../core/config';
import type { LandDef } from '../core/lands';

export const WW = 2000;
export const WH = 1300;

export interface Site { region: number; k: number; idx: number; x: number; y: number; r: number; win: [number, number][]; blocks: [number, number][] }
export interface Slot { type: number; idx: number; x: number; y: number }
export interface MapData {
  land: LandDef;
  regions: { c: [number, number]; s: number; label: [number, number] }[];
  subs: [number, number][];
  sites: Site[];
  slots: Slot[];
  river: [number, number][] | null;
  islands: { c: [number, number]; rx: number; ry: number; rot: number }[];
  sea: (x: number, y: number) => boolean;
  rnd: () => number;
}

export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE: { c: [number, number]; s: number; r: number }[] = [
  { c: [300, 700], s: 6, r: 9 },
  { c: [400, 610], s: 40, r: 16 },
  { c: [470, 810], s: 70, r: 24 },
  { c: [730, 600], s: 120, r: 40 },
  { c: [960, 850], s: 90, r: 48 },
  { c: [1130, 440], s: 110, r: 55 },
  { c: [1260, 230], s: 240, r: 60 },
  { c: [1500, 760], s: 150, r: 75 },
  { c: [1780, 520], s: 60, r: 80 },
];
const WIN = [1, 3, 5, 10, 14, 26, 12, 60, 80];
const WSP = [1, 3, 5, 12, 16, 30, 24, 60, 48];

function riverPath(rnd: () => number, y0: number): [number, number][] {
  const out: [number, number][] = [];
  const a = 1 + rnd() * 0.3;
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    out.push([80 + t * 1560, y0 + Math.sin(t * 7 * a) * 60 + t * 120 - Math.sin(t * 2.3) * 80]);
  }
  return out;
}

export function riverY(river: [number, number][] | null, x: number): number {
  if (!river) return -9999;
  for (let i = 1; i < river.length; i++) {
    if (river[i][0] >= x) {
      const a = river[i - 1];
      const b = river[i];
      const t = (x - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return -9999;
}

export function makeMap(land: LandDef): MapData {
  const rnd = mulberry(land.seed * 7919 + 13);
  const key = land.key;
  const regions = BASE.map((b) => ({ c: [b.c[0], b.c[1]] as [number, number], s: b.s, label: [0, 0] as [number, number] }));
  const river = key === 'dunes' || key === 'isles' ? null : riverPath(rnd, key === 'highlands' ? 560 : 520);
  const islands: MapData['islands'] = [];
  if (key === 'isles') {
    islands.push({ c: [400, 720], rx: 230, ry: 200, rot: 0.2 });
    islands.push({ c: [850, 740], rx: 230, ry: 230, rot: -0.3 });
    islands.push({ c: [1200, 330], rx: 300, ry: 220, rot: 0.1 });
    islands.push({ c: [1620, 660], rx: 300, ry: 240, rot: 0.25 });
    islands.push({ c: [700, 250], rx: 90, ry: 60, rot: 0.5 });
    islands.push({ c: [1450, 1120], rx: 120, ry: 70, rot: -0.2 });
    islands.push({ c: [180, 1150], rx: 80, ry: 55, rot: 0.1 });
  }
  const inIsland = (x: number, y: number): boolean => islands.some((I) => {
    const dx = x - I.c[0];
    const dy = y - I.c[1];
    const c = Math.cos(-I.rot);
    const s = Math.sin(-I.rot);
    const u = dx * c - dy * s;
    const v = dx * s + dy * c;
    const wob = 1 + 0.08 * Math.sin(Math.atan2(v, u) * 5 + I.c[0]);
    return (u * u) / (I.rx * I.rx) + (v * v) / (I.ry * I.ry) < wob * wob;
  });
  const sea = (x: number, y: number): boolean => {
    if (key === 'isles') return !inIsland(x, y);
    if (key === 'coast') return x < 150 + Math.sin(y / 90) * 30 || y > 1120 + Math.sin(x / 120) * 30;
    if (key === 'vale') return x > 1750 + Math.sin(y / 60) * 20 && y < 470 - (x - 1750) * 0.0;
    return false;
  };
  const sites: Site[] = [];
  regions.forEach((g, ri) => {
    const n = VMAX[ri];
    for (let i = 0; i < n; i++) {
      let x = 0;
      let y = 0;
      let tries = 0;
      do {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * g.s;
        x = g.c[0] + Math.cos(a) * d * 1.3;
        y = g.c[1] + Math.sin(a) * d * 0.8;
        tries++;
      } while (tries < 60 && ((river && Math.abs(y - riverY(river, x)) < 24) || sea(x, y) || sites.some((o) => Math.hypot(o.x - x, o.y - y) < BASE[ri].r * 0.55)));
      if (ri === 0) { x = g.c[0] + (i % 4) * 5 - 7; y = g.c[1] + Math.floor(i / 4) * 5 - 3; }
      if (ri === 6) { x = 900 + i * 120; y = 230 + Math.sin(i) * 40; }
      if (ri === 8) { x = g.c[0] + [-46, 46, -46, 46][i]; y = g.c[1] + [-36, -36, 36, 36][i]; }
      const win: [number, number][] = [];
      const nw = Math.round(WIN[ri] * 2.5); // windows for all upgrade tiers, the first WIN[ri] are base
      for (let w = 0; w < nw; w++) win.push([x + (rnd() - 0.5) * WSP[ri] * 2, y + (rnd() - 0.5) * WSP[ri] * 1.4]);
      const blocks: [number, number][] = [];
      if (ri >= 5 && ri !== 6) {
        const nb = ri === 5 ? 6 : ri === 7 ? 18 : 24;
        const sp = ri === 5 ? 30 : ri === 7 ? 64 : 52;
        for (let b = 0; b < nb; b++) blocks.push([x + (rnd() - 0.5) * sp * 2, y + (rnd() - 0.5) * sp * 1.3]);
      }
      sites.push({ region: ri, k: ri, idx: i, x, y, r: BASE[ri].r, win, blocks });
    }
  });
  const subs = regions.map((g, ri) => (ri === 0 ? [g.c[0] + 14, g.c[1] - 10] : [g.c[0] - g.s * 0.45 - 22, g.c[1] - g.s * 0.2 - 18]) as [number, number]);
  regions.forEach((g, ri) => { g.label = [g.c[0], g.c[1] + (ri === 6 ? 70 : g.s * 0.8 + 28)]; });
  // generator slots
  const slots: Slot[] = [];
  const add = (type: number, n: number, f: (i: number) => [number, number]): void => {
    for (let i = 0; i < n; i++) { const [x, y] = f(i); slots.push({ type, idx: i, x, y }); }
  };
  // the first windmill stands right next to the hut (hut drawing: x 286..298, y 687..701), clear of its roof
  // and rotor (05-ueberarbeitung.md 4.4: about 284,688)
  add(0, 12, (i) => (i === 0 ? [280, 686] : [250 + (i % 6) * 17, 650 + Math.floor(i / 6) * 22 + (i % 2) * 6]));
  add(1, 10, (i) => { const x = 360 + i * 34; return [x, river ? riverY(river, x) - 2 : 900 + i]; });
  add(2, 10, (i) => [430 + (i % 5) * 22, 905 + Math.floor(i / 5) * 18]);
  add(3, 8, (i) => { const x = 820 + i * 60; return [x, river ? riverY(river, x) : 1000 + (i % 2) * 20]; });
  add(4, 8, (i) => [1060 + (i % 4) * 26, 935 + Math.floor(i / 4) * 22]);
  add(5, 8, (i) => [1250 + (i % 2) * 62, 520 + Math.floor(i / 2) * 34]);
  add(6, 8, (i) => [1600 + (i % 4) * 46, 250 + Math.floor(i / 4) * 40]);
  add(7, 8, (i) => (key === 'vale' ? [1800 + (i % 2) * 40, 240 + Math.floor(i / 2) * 50] : [1500 + i * 50, 1060]));
  // keep slots out of the sea (except tidal plants)
  for (const sl of slots) {
    if (sl.type !== 7 && sea(sl.x, sl.y)) { sl.x += 60; }
  }
  return { land, regions, subs, sites, slots, river, islands, sea, rnd };
}
