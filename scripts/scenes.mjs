// Scene screenshots: node scripts/scenes.mjs [sizes=pc,phone] [scenes=all] [lang=en]
import { chromium } from '@playwright/test';
const SIZES = { pc: [1440, 900, 1], tablet: [820, 1180, 2], phone: [390, 844, 2], phoneland: [844, 390, 2], phones: [390, 660, 2] };
const sizes = (process.argv[2] ?? 'pc,phone').split(',');
const want = process.argv[3] ?? 'all';
const lang = process.argv[4] ?? 'en';
const click = (sel) => `document.querySelector('${sel}')?.click()`;
const SCENES = {
  start: '',
  // first seconds: crank until the light holds, the cartouche gives way to the quest line
  crank: [`const g=window.__ng.game; setInterval(()=>{g.taps+=1; g.input(performance.now())},250)`, 11000],
  coachbuy: [`const g=window.__ng.game; setInterval(()=>{g.taps+=1; g.input(performance.now())},250); setTimeout(()=>{g.s.money=9},9000)`, 21500],
  firstmill: [`window.__ng.autoplay(40)`, 4500],
  questsheet: `window.__ng.autoplay(1500); ${click('#quest')}`,
  legend: `window.__ng.autoplay(300); ${click('#track')}`,
  logbook: `window.__ng.autoplay(3000); ${click('#menubtn')}; document.querySelectorAll('.menu-list .row .btn')[1]?.click()`,
  early: 'window.__ng.autoplay(400)',
  consume: `window.__ng.autoplay(1500); ${click('#tab-con')}`,
  grid: `window.__ng.autoplay(3000); ${click('#tab-grid')}`,
  fault: `window.__ng.autoplay(2400); const g=window.__ng.game; g.s.nextFault=g.s.t+1; window.__ng.run(2)`,
  dusk: `window.__ng.autoplay(5600)`,
  night: `window.__ng.autoplay(6400); ${click('#tab-con')}`,
  control: `window.__ng.autoplay(7600); ${click('#tab-grid')}`,
  menu: `window.__ng.autoplay(300); ${click('#menubtn')}`,
  back: `window.__ng.autoplay(2000); window.__ng.catchUp(3*3600, 60)`,
  stats: `window.__ng.autoplay(6000); ${click('#track')}`,
  end: `window.__ng.autoplay(9500)`,
  land2: `window.__ng.land(2); window.__ng.autoplay(3600)`,
  land3: `window.__ng.land(3); window.__ng.autoplay(4200); document.querySelector('#tab-grid')?.click()`,
  land4: `window.__ng.land(4); window.__ng.autoplay(3600)`,
  land5: `window.__ng.land(5); window.__ng.autoplay(3000)`,
  lands: `window.__ng.game.meta.lands[1]={done:true,stars:[true,false,true],best:9000}; window.__ng.game.meta.unlocked=3; window.__ng.game.meta.patents=35; document.querySelector('#tab-tech')?.click(); window.__ng.app.updateList(true); document.querySelector('.row .btn.pri')?.click()`,
  world0: `window.__ng.world(0)`,
  world: `window.__ng.world(1500)`,
  worlddone: `window.__ng.world(3800)`,
};
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [scene, def] of Object.entries(SCENES)) {
  const [js, wait] = Array.isArray(def) ? def : [def, 1600];
  if (want !== 'all' && !want.split(',').includes(scene)) continue;
  for (const name of sizes) {
    const [w, h, dpr] = SIZES[name];
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: name !== 'pc', isMobile: name.startsWith('phone') });
    const p = await ctx.newPage();
    const logs = [];
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('GL Driver')) logs.push(m.type() + ': ' + m.text()); });
    p.on('pageerror', (e) => logs.push('pageerror: ' + e.message + '\n' + e.stack));
    await p.goto(`http://localhost:4173/?test=1&lang=${lang}`);
    await p.waitForTimeout(500);
    try { if (js) await p.evaluate(js); } catch (e) { logs.push('eval: ' + e.message); }
    await p.waitForTimeout(wait);
    await p.screenshot({ path: `shots/${scene}-${name}${lang === 'en' ? '' : '-' + lang}.png` });
    if (logs.length) console.log(scene, name, logs.join('\n'));
    await ctx.close();
  }
}
await b.close();
