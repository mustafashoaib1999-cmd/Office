// PDF highlights and notes: create, edit, save, reopen. Usage: node e2e/qa-annot.mjs <shots dir>
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const { PDFDocument, PDFName, PDFArray, PDFDict } = require('pdf-lib');
const shots = process.argv[2];
const PORT = 4186;
const fx = (n) => new URL(`./fixtures/${n}`, import.meta.url).pathname;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));
const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
page.on('console', (m) => m.type() === 'error' && errors.push('console ' + m.text()));
const log = (...a) => console.log(...a);
let ok = true;
const check = (name, cond) => { log(cond ? 'PASS' : 'FAIL', name); if (!cond) ok = false; };
try {
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector('.home-greeting');
  const chooser = page.waitForEvent('filechooser');
  await page.click('text=Open PDF…');
  await (await chooser).setFiles(fx('sample.pdf'));
  await page.waitForSelector('.pdf-page[data-page="1"] .textLayer span', { timeout: 15000 });
  await page.waitForTimeout(1200);

  // 1. Select text by dragging, then highlight from the floating bar.
  const spans = page.locator('.pdf-page[data-page="1"] .textLayer span');
  const a = await spans.nth(2).boundingBox();
  const b = await spans.nth(4).boundingBox();
  await page.mouse.move(a.x + 1, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  check('selection bar appears', await page.locator('.annot-selbar').isVisible());
  await page.screenshot({ path: `${shots}/annot-1-selbar.png` });
  await page.click('.annot-selbar .annot-swatch >> nth=1'); // green
  await page.waitForTimeout(300);
  const hl = await page.locator('.annot-hl').count();
  check('highlight drawn', hl > 0);
  check('status shows count', (await page.locator('.statusbar').innerText()).includes('1 annotation'));
  check('tab marked edited', (await page.locator('.titlebar').innerText()).includes('Edited'));

  // 2. Highlighter pen tool: drag across other text.
  await page.click('.ribbon-tab:has-text("Comment")');
  await page.click('[data-command="reader.highlight"]');
  const c = await spans.nth(0).boundingBox();
  const e = c;
  await page.mouse.move(c.x + 1, c.y + c.height / 2);
  await page.mouse.down();
  await page.mouse.move(e.x + e.width - 1, e.y + e.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  check('pen tool highlights on release', (await page.locator('.statusbar').innerText()).includes('2 annotations'));
  await page.keyboard.press('Escape');

  // 3. Sticky note: note tool, click on the page, type.
  await page.click('[data-command="reader.note"]');
  const pg = await page.locator('.pdf-page[data-page="1"]').boundingBox();
  await page.mouse.click(pg.x + pg.width * 0.7, Math.max(pg.y + 60, 420));
  await page.waitForTimeout(300);
  check('note editor opens', await page.locator('.annot-pop.note textarea').isVisible());
  await page.keyboard.type('Check this part — یہ اہم ہے');
  await page.screenshot({ path: `${shots}/annot-2-note.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check('note icon shown', (await page.locator('.annot-note').count()) === 1);

  // 4. Click a highlight: change colour, add comment.
  const first = await page.locator('.annot-hl').first().boundingBox();
  await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
  await page.waitForTimeout(300);
  check('clicking a highlight opens its menu', await page.locator('.annot-pop.highlight').isVisible());
  await page.click('.annot-pop.highlight .annot-swatch >> nth=3'); // pink
  await page.screenshot({ path: `${shots}/annot-3-menu.png` });
  await page.keyboard.press('Escape');

  // 5. Save and inspect the file.
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(1500);
  const saved = await page.evaluate(() => {
    const m = window.__tesseraMemory;
    const [path, f] = [...m.files.entries()].find(([p]) => p.endsWith('.pdf'));
    return { path, data: Array.from(f.data) };
  });
  const doc = await PDFDocument.load(new Uint8Array(saved.data));
  const kinds = [];
  for (const p of doc.getPages()) {
    const arr = p.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!arr) continue;
    for (let i = 0; i < arr.size(); i++) kinds.push(String(doc.context.lookup(arr.get(i), PDFDict).get(PDFName.of('Subtype'))));
  }
  log('annotations in saved file:', kinds.join(', '));
  check('saved file has 2 highlights and 1 note', kinds.filter((k) => k === '/Highlight').length === 2 && kinds.filter((k) => k === '/Text').length === 1);
  check('not marked edited after save', !(await page.locator('.titlebar').innerText()).includes('Edited'));

  // 6. Close and reopen: annotations come back, editable, drawn once.
  await page.keyboard.press('Control+w');
  await page.waitForTimeout(500);
  await page.evaluate((p) => window.__tesseraMemory.handOver([p]), saved.path);
  await page.waitForSelector('.pdf-page[data-page="1"] canvas.ready', { timeout: 15000 });
  await page.waitForTimeout(2500);
  check('reopened: highlights shown', (await page.locator('.annot-hl').count()) >= 2);
  check('reopened: note shown', (await page.locator('.annot-note').count()) === 1);
  check('reopened: count', (await page.locator('.statusbar').innerText()).includes('3 annotations'));
  await page.screenshot({ path: `${shots}/annot-4-reopened.png` });
  await page.click('.annot-note');
  await page.waitForTimeout(300);
  check('reopened: note text kept', (await page.locator('.annot-pop.note textarea').inputValue()) === 'Check this part — یہ اہم ہے');
  await page.click('.annot-pop.note [aria-label="Delete"]');
  await page.waitForTimeout(200);
  check('note deleted', (await page.locator('.annot-note').count()) === 0);
} catch (err) {
  ok = false;
  log('ERROR', err.message);
  await page.screenshot({ path: `${shots}/annot-error.png` });
}
log('errors', errors);
await browser.close();
process.kill(-server.pid);
process.exit(ok && !errors.length ? 0 : 1);
