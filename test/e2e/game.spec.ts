import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

type NG = { game: { s: { money: number; erz: number[]; t: number; land: number }; meta: { world: unknown } }; autoplay: (n: number) => void; world: (n: number) => void; save: () => void };
const ng = (p: Page) => p.evaluate(() => (window as unknown as { __ng: NG }).__ng !== undefined);

function watchErrors(p: Page): string[] {
  const errs: string[] = [];
  // WebKit (like real Safari) reports the Chromium-only viewport key "interactive-widget" as a console error; it is harmless there
  p.on('console', (m) => { if (m.type() === 'error' && !/interactive-widget/.test(m.text())) errs.push(m.text()); });
  p.on('pageerror', (e) => errs.push(e.message));
  return errs;
}

async function open(p: Page, q = ''): Promise<void> {
  await p.goto('/?test=1' + q);
  await expect.poll(() => ng(p)).toBe(true);
}

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { if (!sessionStorage.getItem('keep')) localStorage.clear(); }); });

test('start screen: crank earns, first windmill can be bought, no errors', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page);
  await expect(page.locator('#crankbtn')).toBeVisible();
  for (let i = 0; i < 40; i++) await page.locator('#crankbtn').dispatchEvent('pointerdown', { button: 0 });
  await page.locator('#crankbtn').dispatchEvent('pointerup');
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __ng: NG }).__ng.game.s.money), { timeout: 15000 }).toBeGreaterThan(1);
  await page.evaluate(() => { (window as unknown as { __ng: NG }).__ng.game.s.money += 10; });
  await page.locator('[data-fid="gen0"]').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __ng: NG }).__ng.game.s.erz[0])).toBe(1);
  expect(errs).toEqual([]);
});

test('save survives a reload', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const n = (window as unknown as { __ng: NG }).__ng; n.autoplay(900); n.save(); sessionStorage.setItem('keep', '1'); });
  const t1 = await page.evaluate(() => (window as unknown as { __ng: NG }).__ng.game.s.t);
  await page.reload();
  await expect.poll(() => ng(page)).toBe(true);
  const t2 = await page.evaluate(() => (window as unknown as { __ng: NG }).__ng.game.s.t);
  expect(t2).toBeGreaterThanOrEqual(t1);
});

test('return screen after two hours away', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const n = (window as unknown as { __ng: NG }).__ng; n.autoplay(1200); n.save(); sessionStorage.setItem('keep', '1'); });
  await page.evaluate(() => {
    (window as unknown as { __ng: { freeze: () => void } }).__ng.freeze();
    const k = 'nightgrid:save';
    const d = JSON.parse(localStorage.getItem(k)!);
    d.savedAt -= 2 * 3600 * 1000; d.lastInputAt -= 2 * 3600 * 1000;
    delete d.checksum;
    // re-sign like storage.ts (FNV-1a)
    const body = JSON.stringify(d);
    let h = 0x811c9dc5; for (let i = 0; i < body.length; i++) { h ^= body.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    localStorage.setItem(k, JSON.stringify({ ...d, checksum: h.toString(16).padStart(8, '0') }));
  });
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'Night report' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('German interface', async ({ page }) => {
  await open(page, '&lang=de');
  await expect(page.locator('#tab-gen')).toHaveText(/Erzeugen/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});

test('second tab is blocked and can take over', async ({ page, context }) => {
  await open(page);
  const p2 = await context.newPage();
  await p2.goto('/?test=1');
  await expect(p2.getByText('Nightgrid is open in another tab')).toBeVisible();
  await p2.getByRole('button', { name: 'Play here' }).click();
  await expect(page.getByText('Nightgrid is open in another tab')).toBeVisible({ timeout: 10000 });
});

test('accessibility: no serious axe violations on game and menu', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as unknown as { __ng: NG }).__ng.autoplay(1500));
  await page.waitForTimeout(1200); // the crank fades out
  const r1 = await new AxeBuilder({ page }).exclude('#gl').analyze();
  const bad1 = r1.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad1.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.failureSummary ?? ''}`).join(' | ')}`)).toEqual([]);
  await page.locator('#menubtn').click();
  const r2 = await new AxeBuilder({ page }).include('.dialog').analyze();
  const bad2 = r2.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad2.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.failureSummary ?? ''}`).join(' | ')}`)).toEqual([]);
});

test('keyboard: space cranks, 1 buys a windmill, Escape opens the menu', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc');
  await open(page);
  await page.locator('body').click({ position: { x: 5, y: 500 } });
  await page.evaluate(() => { (window as unknown as { __ng: NG }).__ng.game.s.money = 50; });
  await page.keyboard.press('Digit1');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __ng: NG }).__ng.game.s.erz[0])).toBe(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
});

test('text size 150 % keeps the buy list inside the screen', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const n = (window as unknown as { __ng: NG & { settings: { textSize: number } } }).__ng; n.autoplay(3000); n.settings.textSize = 150; });
  await page.locator('#menubtn').click();
  await page.getByRole('button', { name: '150 %' }).click();
  await page.keyboard.press('Escape');
  const over = await page.evaluate(() => [...document.querySelectorAll('#side .card')].filter((c) => c.getBoundingClientRect().right > window.innerWidth + 1).length);
  expect(over).toBe(0);
  const docW = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(docW).toBeLessThanOrEqual(0);
});

test('phone drawer leaves the map visible', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await open(page);
  const side = await page.locator('#side').boundingBox();
  const vh = page.viewportSize()!.height;
  expect(side!.height / vh).toBeLessThan(0.4);
});

test('world grid opens, a link can be bought', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page);
  await page.evaluate(() => (window as unknown as { __ng: NG }).__ng.world(0));
  await expect(page.locator('#globe')).toBeVisible();
  const b = page.locator('button.buy[data-kind="cab"]').first();
  await page.evaluate(() => { ((window as unknown as { __ng: NG }).__ng.game.meta.world as { money: number }).money = 1e5; });
  await b.click();
  const diag = await b.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const w = (window as unknown as { __ng: NG }).__ng.game.meta.world as { money: number; cab: number[] };
    return `rect ${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)} hit ${hit?.tagName}.${(hit as HTMLElement | null)?.className} money ${w.money} cab ${w.cab.join()}`;
  });
  await expect(page.locator('.wland').nth(5), diag).toContainText('1/6');
  expect(errs).toEqual([]);
});

// ---------------- redesign: story, quest line, footnotes (05-ueberarbeitung.md) ----------------
type NGx = { game: { s: { money: number; erz: number[]; ver: number[]; region: number }; meta: { log?: unknown[] } }; autoplay: (n: number) => void; run: (n: number) => void; save: () => void };

test('first minute: cartouche, then quest line; a footnote never swallows the buy tap', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page);
  await expect(page.locator('.carto')).toBeVisible();
  await expect(page.locator('.carto')).toContainText('Bring the light back');
  await expect(page.locator('#quest')).toBeHidden();
  // crank like a player for ten seconds
  const end = Date.now() + 10_000;
  while (Date.now() < end) { await page.locator('#crankbtn').dispatchEvent('pointerdown', { button: 0 }); await page.locator('#crankbtn').dispatchEvent('pointerup'); await page.waitForTimeout(220); }
  await expect(page.locator('.carto')).toBeHidden({ timeout: 4000 });
  await expect(page.locator('#quest')).toBeVisible();
  await expect(page.locator('#qtext')).toContainText(/windmill/i);
  // enough money: the buy footnote may show; a tap on the buy button still buys
  await page.evaluate(() => { (window as unknown as { __ng: NGx }).__ng.game.s.money = 9; });
  await page.locator('[data-fid="gen0"]').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __ng: NGx }).__ng.game.s.erz[0])).toBe(1);
  expect(errs).toEqual([]);
});

test('an old save without a grid book shows no flood of story lines or footnotes', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const n = (window as unknown as { __ng: NGx & { snapshot: () => { meta: { log?: unknown; seen?: unknown } }; load: (d: unknown) => void; speed: (x: number) => void } }).__ng;
    // stop the clock: only what the load itself shows counts, not a fault that happens a second later
    n.speed(0);
    n.autoplay(6500);
    const d = n.snapshot();
    delete d.meta.log; delete d.meta.seen;
    n.load(d);
  });
  await page.waitForTimeout(2500);
  await expect(page.locator('.carto')).toBeHidden();
  await expect(page.locator('.logline')).toBeHidden();
  await expect(page.locator('.coach')).toHaveCount(0);
  await expect(page.locator('#quest')).toBeVisible();
});

test('quest sheet, legend and grid book open', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as unknown as { __ng: NGx }).__ng.autoplay(1500));
  await page.waitForTimeout(300);
  await page.locator('#quest').click();
  await expect(page.getByRole('dialog', { name: 'Task' })).toBeVisible();
  await page.locator('.dialog .xclose').click();
  await page.locator('#track').click();
  await expect(page.getByRole('dialog', { name: 'Legend' })).toBeVisible();
  await page.locator('.dialog .xclose').click();
  await page.locator('#menubtn').click();
  await page.getByRole('button', { name: 'Grid book' }).click();
  await expect(page.getByRole('dialog', { name: 'Grid book' })).toBeVisible();
  await expect(page.locator('ol.log li').first()).toBeVisible();
});

test('map markers stay between the header and the drawer', async ({ page }) => {
  await open(page);
  for (const secs of [300, 1500, 3000]) {
    await page.evaluate((s) => (window as unknown as { __ng: NGx }).__ng.autoplay(s), secs);
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const hud = document.querySelector('#hud')!.getBoundingClientRect();
      const side = document.querySelector('#side')!.getBoundingClientRect();
      const phone = window.matchMedia('(max-width: 599px) and (orientation: portrait)').matches;
      const bottom = phone ? side.top : document.querySelector('#mapwrap')!.getBoundingClientRect().bottom;
      return [...document.querySelectorAll<HTMLElement>('#markers .marker:not([hidden])')].map((m) => {
        const b = m.getBoundingClientRect();
        return { cls: m.className, top: b.top - hud.bottom, bottom: bottom - b.bottom };
      });
    });
    for (const m of r) { expect(m.top, m.cls).toBeGreaterThanOrEqual(-1); expect(m.bottom, m.cls).toBeGreaterThanOrEqual(-1); }
  }
});
