// Screenshots: node scripts/shot.mjs [url] [outdir] [setup]
import { chromium } from '@playwright/test';
const url = process.argv[2] ?? 'http://localhost:4173/?test=1';
const out = process.argv[3] ?? 'shots';
const setup = process.argv[4] ?? '';
const sizes = [['pc', 1440, 900, 1], ['tablet', 820, 1180, 2], ['phone', 390, 844, 3], ['phoneland', 844, 390, 3]];
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [name, w, h, dpr] of sizes) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr === 1 ? 1 : 2, hasTouch: name !== 'pc', isMobile: name.startsWith('phone') });
  const p = await ctx.newPage();
  const logs = [];
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await p.goto(url);
  await p.waitForTimeout(800);
  if (setup) await p.evaluate(setup);
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${out}/${name}.png` });
  if (logs.length) console.log(name, logs.join('\n'));
  await ctx.close();
}
await b.close();
