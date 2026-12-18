// Exploratory PDF viewer check: opens fixtures, screenshots, reports errors.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const shots = process.argv[2];
const PORT = 4180;
const fx = (n) => new URL(`./fixtures/${n}`, import.meta.url).pathname;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));
const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.type() + ' ' + m.text()));
const log = (...a) => console.log(...a);
try {
  await page.goto(`http://localhost:${PORT}/`);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForSelector('.home-greeting');
  const chooser = page.waitForEvent('filechooser');
  await page.click('text=Open PDF…');
  await (await chooser).setFiles(fx('sample.pdf'));
  await page.waitForSelector('.pdf-page canvas.ready', { timeout: 15000 });
  await page.waitForTimeout(800);
  log('pages in DOM', await page.locator('.pdf-page').count(), 'thumbs', await page.locator('.thumb').count());
  log('status', await page.locator('.reader-pageno').innerText());
  log('spans', await page.locator('.pdf-page[data-page="1"] .textLayer span').count());
  await page.screenshot({ path: `${shots}/pdf-1.png` });
  // find
  await page.keyboard.press('Control+f');
  await page.fill('.find-input', 'coffee machine');
  await page.waitForTimeout(800);
  log('find count', await page.locator('.find-count').innerText(), 'hl', await page.locator('.hl').count());
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  log('after 2x next', await page.locator('.find-count').innerText(), await page.locator('.reader-pageno input').inputValue());
  await page.screenshot({ path: `${shots}/pdf-2-find.png` });
  await page.keyboard.press('Escape');
  // zoom
  await page.click('[data-command="reader.zoomIn"]');
  await page.click('[data-command="reader.zoomIn"]');
  await page.waitForTimeout(700);
  log('zoom label', await page.locator('.zoom-label').innerText());
  await page.click('[data-command="reader.fitPage"]');
  await page.waitForTimeout(700);
  log('fit page zoom', await page.locator('.zoom-label').innerText());
  // go to page 4 (rotated)
  await page.click('.thumb[data-i="3"]');
  await page.waitForTimeout(900);
  log('page after thumb', await page.locator('.reader-pageno input').inputValue());
  await page.screenshot({ path: `${shots}/pdf-3-rotated.png` });
  await page.click('[data-command="reader.rotateCw"]');
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${shots}/pdf-4-rotatecw.png` });
  // text selection on page 1 after rotate back
  await page.click('[data-command="reader.rotateCcw"]');
  await page.click('[data-command="reader.firstPage"]');
  await page.waitForTimeout(900);
  const sel = await page.evaluate(() => {
    const span = [...document.querySelectorAll('.pdf-page[data-page="1"] .textLayer span')].find((s) => s.textContent.includes('coffee'));
    const r = document.createRange(); r.selectNodeContents(span); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    const b = span.getBoundingClientRect(); return { text: s.toString(), b: [b.x, b.y, b.width, b.height] };
  });
  log('selection', JSON.stringify(sel));
  await page.screenshot({ path: `${shots}/pdf-5-select.png` });
  // properties
  await page.click('.ribbon-tab:has-text("View")');
  await page.click('[data-command="reader.properties"]');
  await page.waitForSelector('.props-table');
  log('props', (await page.locator('.props-table').innerText()).replace(/\n/g, ' | '));
  await page.screenshot({ path: `${shots}/pdf-6-props.png` });
  await page.click('.modal-actions button');
  // locked
  const ch2 = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+o');
  await (await ch2).setFiles(fx('locked.pdf'));
  await page.waitForSelector('.modal input[type=password]');
  await page.fill('.modal input', 'wrong');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  log('retry msg', await page.locator('.modal-body').innerText());
  await page.fill('.modal input', 'tessera');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  log('tabs', await page.locator('.doc-tab').allInnerTexts());
  // broken
  const ch3 = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+o');
  await (await ch3).setFiles(fx('broken.pdf'));
  await page.waitForTimeout(1500);
  log('toasts', await page.locator('.toast').allInnerTexts());
} catch (e) {
  log('FAILED', e.message);
  await page.screenshot({ path: `${shots}/pdf-fail.png` });
} finally {
  log('errors', JSON.stringify(errors, null, 1));
  await browser.close();
  process.kill(-server.pid);
}
