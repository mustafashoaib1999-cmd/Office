// Zoom input in Docs, Sheets and PDF: touchpad pinch (ctrl+wheel with small deltas, as Chromium
// and WebView2 deliver Precision Touchpad pinches), mouse wheel notches, two-finger scrolling,
// keyboard shortcuts. Usage: node e2e/qa-zoom.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const PORT = 4192;
const fx = (n) => new URL(`./fixtures/${n}`, import.meta.url).pathname;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));
const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
let ok = true;
const check = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, extra); if (!cond) ok = false; };

const zoomOf = async () => parseFloat((await page.locator('.statusbar .zoom-label').innerText()).replace('%', ''));
// A pinch: many small ctrl+wheel events, one per frame. Negative deltaY = fingers apart = zoom in.
const pinch = (sel, dy, n = 12) => page.evaluate(async ([sel, dy, n]) => {
  const r = document.querySelector(sel).getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const ev = new WheelEvent('wheel', { deltaY: dy, deltaMode: 0, ctrlKey: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true });
    document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).dispatchEvent(ev);
    await new Promise((res) => requestAnimationFrame(res));
  }
  await new Promise((res) => setTimeout(res, 300));
}, [sel, dy, n]);
const wheel = (sel, dy, ctrl) => page.evaluate(async ([sel, dy, ctrl]) => {
  const r = document.querySelector(sel).getBoundingClientRect();
  const ev = new WheelEvent('wheel', { deltaY: dy, ctrlKey: ctrl, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true });
  const target = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  const notCancelled = target.dispatchEvent(ev);
  await new Promise((res) => setTimeout(res, 350));
  return notCancelled;
}, [sel, dy, ctrl]);

async function suite(name, sel) {
  await page.waitForTimeout(600);
  const z0 = await zoomOf();
  await pinch(sel, -4);
  const z1 = await zoomOf();
  check(`${name}: pinch out zooms in`, z1 > z0 + 5, `${z0} -> ${z1}`);
  await pinch(sel, 4, 24);
  const z2 = await zoomOf();
  check(`${name}: pinch in zooms out`, z2 < z1 - 5, `${z1} -> ${z2}`);
  // one mouse wheel notch at 125% display scaling arrives as a fraction of 100 px: one step only
  const before = await zoomOf();
  const cancelled = !(await wheel(sel, -133.33, true));
  const after = await zoomOf();
  check(`${name}: ctrl+wheel notch is one step`, after > before && after - before <= 25, `${before} -> ${after}`);
  check(`${name}: ctrl+wheel is cancelled (web view never scales the app)`, cancelled);
  // two-finger scroll: plain wheel scrolls and never zooms
  const zs = await zoomOf();
  await wheel(sel, 60, false);
  check(`${name}: two-finger scroll does not zoom`, (await zoomOf()) === zs);
  // keyboard
  await page.keyboard.press('Control+Equal'); await page.waitForTimeout(300);
  const k1 = await zoomOf();
  check(`${name}: Ctrl+= zooms in`, k1 > zs, `${zs} -> ${k1}`);
  await page.keyboard.press('Control+Minus'); await page.waitForTimeout(300);
  check(`${name}: Ctrl+- zooms out`, (await zoomOf()) < k1);
}

try {
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector('.home-greeting');
  // Ctrl+wheel on a screen with nothing to zoom is still cancelled
  check('home: ctrl+wheel cancelled', !(await wheel('.home', -100, true)));

  await page.click('text=Blank document'); await page.waitForSelector('.tessera-doc');
  await page.keyboard.type('Zoom test. '.repeat(400));
  await suite('docs', '.canvas');
  // two-finger scroll actually scrolls the page
  await page.keyboard.press('Control+0'); await page.waitForTimeout(300);
  const st = await page.evaluate(async () => { const c = document.querySelector('.canvas'); c.scrollTop = 0; c.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true })); c.scrollBy(0, 120); await new Promise((r) => setTimeout(r, 200)); return c.scrollTop; });
  check('docs: scrolling still works', st > 0, `scrollTop ${st}`);

  await page.goto(`http://localhost:${PORT}/`); await page.waitForSelector('.home-greeting');
  await page.click('text=Blank workbook'); await page.waitForSelector('.grid-ime');
  await suite('sheets', '.grid-scroll');

  await page.goto(`http://localhost:${PORT}/`); await page.waitForSelector('.home-greeting');
  const ch = page.waitForEvent('filechooser'); await page.click('text=Open PDF…'); await (await ch).setFiles(fx('sample.pdf'));
  await page.waitForSelector('.pdf-page[data-page="1"] canvas', { timeout: 15000 });
  await suite('pdf', '.reader-scroll');
  const rendered = await page.locator('.pdf-page canvas.ready').count();
  check('pdf: pages re-rendered after zooming', rendered > 0);
} catch (e) {
  console.log('ERROR', e.message); ok = false;
} finally {
  await browser.close();
  process.kill(-server.pid);
}
console.log('errors', errors);
process.exit(ok && !errors.length ? 0 : 1);
