import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const shots = process.argv[2];
const PORT = 4181;
const fx = (n) => new URL(`./fixtures/${n}`, import.meta.url).pathname;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));
const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const log = (...a) => console.log(...a);
try {
  await page.goto(`http://localhost:${PORT}/`);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForSelector('.home-greeting');
  const chooser = page.waitForEvent('filechooser');
  await page.click('text=Open PDF…');
  await (await chooser).setFiles(fx('sample.pdf'));
  await page.waitForSelector('.pdf-page canvas.ready');
  // rotated page: text span should lie over the drawn text area (right half of the page)
  await page.click('.thumb[data-i="3"]');
  await page.waitForTimeout(1200);
  const r = await page.evaluate(() => {
    const pg = document.querySelector('.pdf-page[data-page="4"]');
    const span = [...pg.querySelectorAll('.textLayer span')].find((s) => s.textContent.includes('heading'));
    const a = pg.getBoundingClientRect(), b = span.getBoundingClientRect();
    return { page: [a.x, a.y, a.width, a.height].map(Math.round), span: [b.x, b.y, b.width, b.height].map(Math.round) };
  });
  log('rotated page4', JSON.stringify(r));
  // ctrl+wheel zoom
  const before = await page.locator('.zoom-label').innerText();
  await page.mouse.move(700, 500);
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -100); await page.keyboard.up('Control');
  await page.waitForTimeout(400);
  log('ctrl+wheel', before, '->', await page.locator('.zoom-label').innerText());
  // keyboard: page input
  await page.fill('.page-input', '2');
  await page.press('.page-input', 'Enter');
  await page.waitForTimeout(600);
  log('page input -> ', await page.locator('.page-input').inputValue());
  // print preparation (stub window.print)
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed = document.querySelectorAll('#reader-print img').length; }; });
  await page.keyboard.press('Control+p');
  await page.waitForFunction(() => window.__printed > 0, null, { timeout: 15000 });
  log('printed images', await page.evaluate(() => window.__printed));
  await page.waitForTimeout(1300);
  log('print host removed', await page.locator('#reader-print').count() === 0);
  // OS hand-off of a second file while running
  log('tabs before', await page.locator('.doc-tab').count());
  // close tab, verify recents shows pdf on home
  await page.click('.doc-tab .doc-tab-close');
  await page.waitForSelector('text=PDFs you open will appear here', { state: 'detached' });
  log('reader start recents', await page.locator('.recents-row:not(.header)').count());
  await page.click('[aria-label="Home"], .rail-item:has-text("Home")').catch(() => {});
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/pdf-home.png` });
} catch (e) {
  log('FAILED', e.message);
  await page.screenshot({ path: `${shots}/pdf2-fail.png` });
} finally {
  log('errors', JSON.stringify(errors));
  await browser.close();
  process.kill(-server.pid);
}
