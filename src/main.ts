// Boot, main loop, saving, offline catch-up, second tab, debug hooks.
import './styles/main.css';
import { CAP_AFTER, CAP_BEFORE, OFFLINE_AFTER, OFFLINE_BEFORE } from './core/config';
import { Game, newMeta, type Meta } from './core/game';
import { landById } from './core/lands';
import { decide } from './core/sim';
import { detectLang, setLang, t, getLang } from './i18n';
import { MapView, type ViewSettings } from './render/mapview';
import { Audio } from './audio/audio';
import {
  defaultSettings, readSave, writeSave, fromCode, KEY, KEY_DEBUG, SAVE_VERSION, type SaveData, type Settings,
} from './save/storage';
import { App } from './ui/app';
import {
  closeDialog, isOpen, openEnd, openImport, openLands, openLegend, openMenu, openQuest, openReturn, openStats, toast, type DialogHost,
} from './ui/dialogs';
import { Guide } from './ui/guide';
import { quest } from './core/quest';
import { ICON } from './ui/icons';
import { WorldView } from './ui/world';
import { wDecide } from './core/world';
import { priceGen } from './core/sim';
import { $, h } from './ui/dom';

const VERSION = `${__VERSION__} (${__BUILD__})`;
const q = new URLSearchParams(location.search);
const DEBUG = q.get('debug') === '1';
const SAVE_KEY = DEBUG ? KEY_DEBUG : KEY;

let game!: Game;
let settings: Settings = defaultSettings();
let app!: App;
let map!: MapView;
const audio = new Audio();
let lastSaveAt = 0;
let acc = 0;
let lastFrame = performance.now();
let speed = 1;
let running = false;
let lockLost = false;
let world: WorldView | null = null;
let guide: Guide | null = null;
/** the loaded save had no grid book yet (older version): log everything quietly once */
let needQuiet = false;
let fewOn: boolean | null = null;

function worldView(): WorldView {
  if (!world) {
    world = new WorldView(game.meta);
    world.onClose = () => { save(); };
    world.onDone = () => { app.moment(t('worldDone'), t('freeMode')); audio.finale(9); save(); };
  }
  world.meta = game.meta;
  world.reduceMotion = reduceMotion();
  return world;
}

function snapshot(): SaveData {
  return {
    v: SAVE_VERSION, savedAt: Date.now(), lastInputAt: Date.now() - (performance.now() - game.lastInput),
    s: game.s, meta: game.meta, settings, hist: game.hist.slice(-400), absentSince: game.absentSince,
  };
}

function save(): void {
  if (!game || lockLost) return;
  writeSave(snapshot(), SAVE_KEY);
  lastSaveAt = performance.now();
}

function reduceMotion(): boolean {
  return settings.reduceMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function viewSettings(): ViewSettings {
  return { brighter: settings.brighter, alwaysNight: settings.alwaysNight, reduceFlicker: settings.reduceFlicker, reduceMotion: reduceMotion(), battery: settings.battery };
}

function applySettings(): void {
  document.documentElement.style.setProperty('--fs', String(settings.textSize / 100));
  audio.vol = { ...settings.vol };
  audio.muted = settings.muted;
  audio.applyVolumes();
  document.documentElement.classList.toggle('rm', reduceMotion());
  document.documentElement.classList.toggle('plainfont', !!settings.plainFont);
  if (app) { app.sig = ''; app.buildQty(); relabel(); app.updateList(true); layout(); }
}

function relabel(): void {
  // static labels that depend on the language
  const cb = $('#crankbtn');
  cb.setAttribute('aria-label', `${t('holdHint')} – ${t('crank')}`);
  $('#crankbtn .lbl').textContent = t('holdHint');
  $('#mapwrap').setAttribute('aria-label', getLang() === 'de' ? 'Karte' : 'Map');
  $('#side').setAttribute('aria-label', getLang() === 'de' ? 'Bauen' : 'Build');
  const tabs: [string, string][] = [['gen', 'tabGen'], ['con', 'tabCon'], ['grid', 'tabGrid'], ['tech', 'tabTech']];
  for (const [id, key] of tabs) { const b = document.getElementById('tab-' + id); if (b) b.querySelector('span')!.textContent = t(key as 'tabGen'); }
  $('#menubtn').setAttribute('aria-label', t('menu'));
  $('#track').setAttribute('aria-label', t('barLabel'));
}

// ---------------- layout ----------------
function layout(): void {
  const wrap = $('#mapwrap');
  const r = wrap.getBoundingClientRect();
  const phone = window.matchMedia('(max-width: 599px)').matches;
  const dpr = Math.min(window.devicePixelRatio || 1, settings.battery ? 1 : 3);
  map.resize(r.width, r.height, dpr, phone);
  const hud = $('#hud').getBoundingClientRect();
  const side = $('#side').getBoundingClientRect();
  const sheetCover = phone && window.matchMedia('(orientation: portrait)').matches ? Math.max(0, r.bottom - side.top) : 0;
  // everything that floats over the map: header, quest line, grid book line, cartouche, crank
  let top = Math.max(0, hud.bottom - r.top);
  let bottom = sheetCover;
  const over = (sel: string): void => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el || el.hidden || el.offsetParent === null) return;
    const b = el.getBoundingClientRect();
    if (b.width === 0 || b.bottom <= r.top || b.top >= r.bottom) return;
    if (b.top - r.top < r.bottom - b.bottom) top = Math.max(top, b.bottom - r.top);
    else bottom = Math.max(bottom, r.bottom - b.top);
  };
  over('#quest');
  if (phone) over('#crankbtn:not(.hide)');
  const app_ = $('#app');
  if (phone && sheetCover > 0) app_.style.setProperty('--sheetpx', `${Math.round(side.height)}px`);
  else app_.style.removeProperty('--sheetpx');
  wrap.style.setProperty('--hudh', `${Math.round(Math.max(0, hud.bottom - r.top))}px`);
  wrap.style.setProperty('--mapbot', `${Math.round(sheetCover)}px`);
  map.insets = { top: Math.min(top, r.height * 0.45), bottom: Math.min(bottom, r.height * 0.5), left: 0, right: 0 };
}

// ---------------- dialogs host ----------------
const host: DialogHost = {
  game: () => game,
  settings,
  snapshot,
  version: VERSION,
  load: (d) => {
    startFrom(d, true);
    setLang(detectLang(new URLSearchParams(), settings.lang));
    applySettings();
    save();
    toast(t('continue'));
  },
  reset: () => {
    try { localStorage.removeItem(SAVE_KEY); localStorage.removeItem(SAVE_KEY === KEY ? 'nightgrid:save:prev' : SAVE_KEY + ':prev'); } catch { /* ignore */ }
    game = Game.fresh(1, newMeta());
    attachGame();
    guide?.reset();
    save();
  },
  startLand: (id) => {
    const meta: Meta = game.meta;
    game = Game.fresh(id, meta);
    attachGame();
    // a head start can begin with things already built: log them quietly, keep the cartouche
    guide?.reset();
    guide?.quiet('no');
    save();
  },
  applySettings: () => { applySettings(); save(); },
  openWorld: () => { worldView().show(); save(); },
};

function attachGame(): void {
  map.setLand(game);
  app.g = game;
  app.sig = '';
  app.tab = 'gen';
  app.moneyShown = app.moneyFrom = game.s.money;
  game.input(performance.now());
  app.updateList(true);
  audio.setAmbience(landById(game.s.land).key);
  layout();
  map.focusRegion(game, true);
}

// ---------------- offline ----------------
function catchUp(secs: number, presentSecs: number, showReturn: boolean): void {
  if (secs < 1) return;
  const report = game.catchUp(Math.floor(secs), Math.max(0, Math.floor(presentSecs)));
  const endedNow = game.events.some((e) => e.type === 'ended');
  const showIt = showReturn && secs >= 60;
  if (showIt) game.events = game.events.filter((e) => e.type !== 'ended');
  // lit moments during a catch-up are not shown one by one; the night report names them
  const lit: number[] = [];
  for (const e of game.events) if (e.type === 'lit') lit.push(e.region);
  if (showIt) game.events = game.events.filter((e) => e.type !== 'lit');
  if (game.meta.world) {
    const wv = worldView();
    const n = Math.min(Math.floor(secs), 24 * 3600 + Math.floor(presentSecs));
    for (let k = 0; k < n; k++) wv.tick(k < presentSecs ? 1 : 0.6);
  }
  app.onEvents(game.events.splice(0), performance.now());
  map.syncSlots(game);
  app.sig = '';
  if (showIt) {
    const ctrl = game.s.region >= game.ec.controlFrom;
    const rule = t('awayRule', { p: `${Math.round((ctrl ? OFFLINE_AFTER : OFFLINE_BEFORE) * 100)} %`, h: `${(ctrl ? CAP_AFTER : CAP_BEFORE) / 3600} h` });
    // do not push away a dialog the player has open (e.g. an import)
    const story = guide ? guide.quietAfterCatchUp() : null;
    const q = app.questText(quest(game, app.qs));
    const flicker = report.samples.length ? report.samples.filter((x) => x.S < x.D).length / report.samples.length : 0;
    if (!isOpen()) openReturn(host, report, rule, { story, lit, quest: q, flicker }, endedNow ? () => openEnd(host) : undefined);
    else if (endedNow) setTimeout(() => openEnd(host), 0);
    if (report.storageNote) game.s.fillStorage = false;
  } else guide?.quiet();
}

function startFrom(d: SaveData, fromImport = false): void {
  Object.assign(settings, defaultSettings(), d.settings ?? {});
  host.settings = settings;
  if (!d.meta || !Array.isArray((d.meta as Meta).log)) needQuiet = true;
  const meta = { ...newMeta(), ...d.meta };
  game = new Game(d.s, meta);
  if (d.hist) game.hist = d.hist;
  if (d.absentSince !== undefined) game.absentSince = d.absentSince;
  if (app) attachGame();
  if (!fromImport) {
    const secs = (Date.now() - d.savedAt) / 1000;
    const presentSecs = Math.min(secs, Math.max(0, (d.lastInputAt + 120000 - d.savedAt) / 1000));
    if (app && secs > 0) catchUp(secs, presentSecs, true);
    else pendingCatch = { secs, presentSecs };
  }
}
let pendingCatch: { secs: number; presentSecs: number } | null = null;

// ---------------- loop ----------------
function frame(now: number): void {
  if (!running) return;
  requestAnimationFrame(frame);
  let dt = now - lastFrame;
  lastFrame = now;
  if (dt > 5000) {
    // the tab slept: recompute the missed seconds like an absence
    const secs = Math.floor(dt / 1000);
    const presentSecs = Math.max(0, (game.lastInput + 120000 - (now - dt)) / 1000);
    catchUp(secs, Math.min(secs, presentSecs), secs >= 60);
    dt = 0;
  }
  acc += dt * speed;
  let n = 0;
  while (acc >= 1000 && n < 600) {
    acc -= 1000;
    n++;
    game.second(now);
    if (game.meta.world) worldView().tick(game.present(now) ? 1 : 0.6);
  }
  if (acc > 1000) acc = 0;
  if (game.events.length) app.onEvents(game.events.splice(0), now);
  if (n > 0) {
    const s = game.s;
    const r = s.last.D > 0 ? (s.last.S - s.last.D) / s.last.D : 0;
    audio.setHum(s.last.f, r, game.present(now), s.last.part === 'evening');
    app.updateList();
  }
  if (world?.open) world.update(now);
  else map.frame(game, now, Math.min(1, acc / 1000), viewSettings());
  app.updateHud(now);
  app.updateMarkers(now);
  app.updateCrank(now);
  // before the hamlet the drawer is only as tall as its few rows, the map gets the rest
  const few = game.s.region === 0;
  if (few !== fewOn) { fewOn = few; $('#app').classList.toggle('few', few); requestAnimationFrame(layout); }
  app.updateMoment(now);
  guide?.tick(now);
  if (n > 0 && game.meta.world && world) guide?.worldTick(world.w);
  if (now - lastSaveAt > 10000) save();
}

// ---------------- second tab ----------------
async function acquireLock(): Promise<boolean> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) return true;
  return new Promise((resolve) => {
    locks.request('nightgrid-' + SAVE_KEY, { ifAvailable: true }, (lock) => {
      if (!lock) { resolve(false); return undefined; }
      resolve(true);
      return new Promise<void>(() => undefined); // hold until the page closes
    }).catch(onLockStolen);
  });
}

/** another tab took the save over ("Play here" there): stop saving here at once */
function onLockStolen(): void {
  lockLost = true;
  running = false;
  closeDialog();
  otherTabScreen();
}

function otherTabScreen(): void {
  const ov = h('div', 'overlay');
  const d = h('div', 'dialog');
  d.setAttribute('role', 'dialog');
  d.setAttribute('aria-modal', 'true');
  d.innerHTML = `<h2>${t('otherTab')}</h2>`;
  const b = h('button', 'go');
  b.textContent = t('playHere');
  b.addEventListener('click', () => {
    const locks = (navigator as Navigator & { locks?: LockManager }).locks!;
    // save nothing until this tab owns the save, then reload it fresh from storage
    locks.request('nightgrid-' + SAVE_KEY, { steal: true }, () => new Promise<void>(() => undefined)).catch(onLockStolen);
    ov.remove();
    lockLost = false;
    if (running || game) { location.reload(); return; }
    boot2();
  });
  d.appendChild(b);
  ov.appendChild(d);
  document.body.appendChild(ov);
  b.focus();
}

// ---------------- boot ----------------
async function boot(): Promise<void> {
  const saved = readSave(SAVE_KEY);
  if (saved.data) Object.assign(settings, defaultSettings(), saved.data.settings ?? {});
  setLang(detectLang(q, settings.lang));
  document.title = 'Nightgrid';
  const ok = await acquireLock();
  if (!ok) { otherTabScreen(); return; }
  boot2();
}

function boot2(): void {
  const saved = readSave(SAVE_KEY);
  $('#crankbtn .ico').innerHTML = ICON.crank;
  $('#hand').innerHTML = ICON.hand;
  map = new MapView($('#gl') as HTMLCanvasElement, $('#mapwrap'));
  if (saved.data && saved.data.v <= SAVE_VERSION) startFrom(saved.data);
  else {
    game = Game.fresh(1, newMeta());
    // a save from a newer version (old cached app): never overwrite it
    if (saved.data) { lockLost = true; setTimeout(() => toast(t('newVersion'), 15000, { label: t('reloadHint'), run: () => location.reload() }), 500); }
  }
  host.settings = settings;
  map.setLand(game);
  app = new App(game, map, audio, settings, {
    openMenu: () => (isOpen() ? closeDialog() : openMenu(host)),
    openStats: () => openStats(host),
    openLands: () => openLands(host),
    openWorld: () => host.openWorld(),
    openEnd: () => openEnd(host),
    openQuest: () => { const qq = app.q ?? quest(game, app.qs); openQuest(host, app.questText(qq), qq.k); },
    openLegend: () => openLegend(host),
    save,
  });
  guide = new Guide(() => game, map, (on) => { if (app.questOn !== on) { app.questOn = on; app.updateQuest(); layout(); } }, layout);
  guide.paused = () => isOpen() || !!world?.open;
  if (needQuiet) { needQuiet = false; guide.quiet(); }
  (app as unknown as { startAt: number }).startAt = performance.now();
  app.onLayout = layout;
  let persistAsked = false;
  app.inputHook = () => {
    game.input(performance.now());
    audio.unlock();
    // ask once, on a real user action, that the browser keeps the save (web.dev: persistent storage)
    if (!persistAsked && game.s.region >= 1) { persistAsked = true; void navigator.storage?.persist?.().catch(() => undefined); }
  };
  app.moneyShown = app.moneyFrom = game.s.money;
  relabel();
  applySettings();
  layout();
  map.focusRegion(game, true);
  audio.setAmbience(landById(game.s.land).key);
  game.input(performance.now());
  if (pendingCatch) { const p = pendingCatch; pendingCatch = null; catchUp(p.secs, p.presentSecs, true); }
  if (saved.fromPrev) toast(t('savedFromPrev'), 6000);
  if (!map.gl) toast(t('simplified'), 5000);
  // input anywhere counts as presence and unlocks audio
  const mark = (): void => { game.input(performance.now()); audio.unlock(); };
  window.addEventListener('pointerdown', mark, { capture: true, passive: true });
  window.addEventListener('keydown', mark, { capture: true });
  window.addEventListener('resize', () => { layout(); app.buildQty(); world?.resize(); });
  const ro = new ResizeObserver(() => layout());
  ro.observe($('#side'));
  ro.observe($('#hud'));
  ro.observe($('#quest'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
    else { lastFrame = performance.now() - (Date.now() - hiddenAt); }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') hiddenAt = Date.now(); });
  window.addEventListener('pagehide', save);
  // save link
  if (location.hash.startsWith('#save=')) {
    const code = decodeURIComponent(location.hash.slice(6));
    history.replaceState(null, '', location.pathname + location.search);
    if (fromCode(code)) openImport(host, code);
  }
  // debug hooks for tests
  if (DEBUG || q.has('test')) {
    (window as unknown as { __ng: unknown }).__ng = {
      get game() { return game; }, app, map, settings, save, snapshot,
      speed: (x: number) => { speed = x; },
      run: (secs: number) => { for (let i = 0; i < secs; i++) game.second(performance.now()); app.onEvents(game.events.splice(0), performance.now()); app.sig = ''; app.updateList(true); map.syncSlots(game); },
      load: (d: SaveData) => { startFrom(d, true); if (needQuiet) { needQuiet = false; guide?.quiet(); } },
      /** log everything that is already true without showing it (tests) */
      quiet: () => guide?.quiet('yes'),
      guide: () => guide,
      /** start land id (tests) */
      land: (id: number) => { game.meta.unlocked = 5; host.startLand(id); },
      /** stop saving in this tab (tests edit the stored save) */
      freeze: () => { lockLost = true; },
      /** plays like the simulation's active player (buys every 15 s) */
      autoplay: (secs: number, noGas = true) => {
        const now = performance.now();
        game.input(now);
        for (let i = 0; i < secs && !game.s.ended; i++) {
          if (game.s.erz[0] < 1) game.taps += 3;
          game.second(now, { present: true });
          // the simulation's player gets a ball lightning bonus at t=7 that the game has not: buy the first mill like a human
          if (game.s.erz[0] === 0 && game.s.money >= priceGen(game.s, game.ec, 0)) game.buyGen(0, 1);
          if (game.s.t % 15 === 0) decide(game.s, game.ec, { automatic: false, maxBuys: 200, noGas });
        }
        game.events = game.events.filter((e) => e.type === 'ended');
        guide?.quiet('yes');
        app.sig = ''; app.updateList(true); map.syncSlots(game); map.focusRegion(game, true);
      },
      catchUp: (secs: number, present = 0) => catchUp(secs, present, true),
      /** unlock the world grid (all lands done) and open it */
      world: (secs = 0) => {
        for (let k = 1; k <= 5; k++) game.meta.lands[k] = { done: true, stars: [true, true, true], best: 9000 };
        game.meta.unlocked = 5;
        const wv = worldView();
        for (let i = 0; i < secs; i++) { wv.tick(); if (wv.w.t % 15 === 0) wDecide(wv.w); }
        wv.show();
      },
    };
  }
  registerSW();
  running = true;
  lastFrame = performance.now();
  requestAnimationFrame(frame);
  document.documentElement.classList.add('ready');
}
let hiddenAt = Date.now();

function registerSW(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV || q.has('test')) return;
  navigator.serviceWorker.register('/sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          toast(t('newVersion'), 15000, { label: t('reloadHint'), run: () => { save(); location.reload(); } });
        }
      });
    });
  }).catch(() => undefined);
}

window.addEventListener('error', (e) => { if (DEBUG) console.error('[nightgrid]', e.message); });
void boot();
