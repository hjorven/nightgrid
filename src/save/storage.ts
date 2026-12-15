// Save game (03-design.md 8.6): localStorage with version, checksum, previous copy, export as text / file / link.
import type { Meta } from '../core/game';
import type { State } from '../core/sim';

export interface Settings {
  lang: 'en' | 'de' | null;
  vol: { master: number; fx: number; hum: number; amb: number };
  muted: boolean;
  vibration: boolean;
  textSize: 100 | 125 | 150;
  brighter: boolean;
  alwaysNight: boolean;
  reduceFlicker: boolean;
  reduceMotion: boolean | null; // null = follow the system
  battery: boolean;
  shortcuts: boolean;
  qty: 1 | 10 | 100 | 'next' | 'max';
  sheet: number; // phone drawer snap 0..2
  homeHintSeen: boolean;
  plainFont: boolean;
}

export function defaultSettings(): Settings {
  return {
    lang: null, vol: { master: 0.7, fx: 1, hum: 0.3, amb: 0.4 }, muted: false, vibration: true, textSize: 100,
    brighter: false, alwaysNight: false, reduceFlicker: false, reduceMotion: null, battery: false, shortcuts: true,
    qty: 1, sheet: 1, homeHintSeen: false, plainFont: false,
  };
}

export interface SaveData {
  v: number;
  savedAt: number;
  lastInputAt: number;
  s: State;
  meta: Meta;
  settings: Settings;
  hist?: import('../core/game').HistEntry[];
  absentSince?: number | null;
  checksum?: string;
}

export const SAVE_VERSION = 1;
export const KEY = 'nightgrid:save';
export const KEY_PREV = 'nightgrid:save:prev';
export const KEY_DEBUG = 'nightgrid:save:debug';

export function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function serialize(d: SaveData): string {
  const copy = { ...d };
  delete copy.checksum;
  const body = JSON.stringify(copy);
  return JSON.stringify({ ...copy, checksum: fnv1a(body) });
}

export function parse(text: string): SaveData | null {
  try {
    const d = JSON.parse(text) as SaveData;
    const sum = d.checksum;
    const copy = { ...d };
    delete copy.checksum;
    if (!sum || fnv1a(JSON.stringify(copy)) !== sum) return null;
    return migrate(d);
  } catch {
    return null;
  }
}

/** migration chain (03-design.md 8.6). Version 1 is the first. */
export function migrate(d: SaveData): SaveData {
  if (d.v > SAVE_VERSION) return d;
  // v1 -> v2 would go here
  // grid book and coach marks (optional, may come from an import code): keep only well-formed entries
  const m = d.meta as unknown as Record<string, unknown> | undefined;
  if (m) {
    const log = Array.isArray(m.log) ? m.log : [];
    m.log = log.filter((e): e is { k: string; land: number; t: number } => !!e && typeof (e as { k: unknown }).k === 'string' && (e as { k: string }).k.length < 24
      && typeof (e as { land: unknown }).land === 'number' && typeof (e as { t: unknown }).t === 'number').slice(-300);
    const seen = Array.isArray(m.seen) ? m.seen : [];
    m.seen = seen.filter((x): x is string => typeof x === 'string' && x.length < 24).slice(0, 60);
  }
  return d;
}

export function writeSave(d: SaveData, key = KEY): void {
  try {
    const text = serialize(d);
    const cur = localStorage.getItem(key);
    if (cur && key === KEY) localStorage.setItem(KEY_PREV, cur);
    localStorage.setItem(key, text);
  } catch {
    /* storage full or blocked: the game keeps running */
  }
}

export function readSave(key = KEY): { data: SaveData | null; fromPrev: boolean } {
  try {
    const t = localStorage.getItem(key);
    if (!t) return { data: null, fromPrev: false };
    const d = parse(t);
    if (d) return { data: d, fromPrev: false };
    const p = localStorage.getItem(key === KEY ? KEY_PREV : key + ':prev');
    const dp = p ? parse(p) : null;
    return { data: dp, fromPrev: !!dp };
  } catch {
    return { data: null, fromPrev: false };
  }
}

// export code NG1.<base64url(json)>
export function toCode(d: SaveData): string {
  const bytes = new TextEncoder().encode(serialize(d));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return 'NG1.' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromCode(code: string): SaveData | null {
  const c = code.trim();
  if (!c.startsWith('NG1.')) return null;
  try {
    const b64 = c.slice(4).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    return parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
