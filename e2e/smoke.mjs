// UI smoke test: drives the built app in Chromium using the in-memory platform.
// Usage: npm run build && node e2e/smoke.mjs [screenshotDir]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(`${execSync('npm root -g').toString().trim()}/playwright`); }

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const PORT = 4179;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => d.toString().includes('Local') && res());
  server.on('exit', () => rej(new Error('preview server exited')));
  setTimeout(() => rej(new Error('preview server timeout')), 20000);
});

const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: shots ? 2 : 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = async (name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
const step = (s) => console.log(`  • ${s}`);

try {
  await page.goto(`http://localhost:${PORT}/`);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.waitForSelector('.home-greeting');
  step('home screen renders');
  await shot('01-home-light');

  await page.click('text=Blank document');
  await page.waitForSelector('.tessera-doc');
  await page.waitForFunction(() => document.activeElement?.classList.contains('tessera-doc'));
  step('new document opens in Docs with ribbon and focused caret');
  assert.equal(await page.locator('.doc-tab').count(), 1);
  await page.keyboard.type('Quarterly report');
  await page.keyboard.press('Control+a');
  await page.click('[data-command="docs.bold"]');
  assert.equal(await page.locator('.tessera-doc strong').innerText(), 'Quarterly report');
  assert.equal(await page.locator('[data-command="docs.bold"]').getAttribute('aria-pressed'), 'true');
  step('bold via ribbon applies and button shows active state');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('Revenue grew in every region. ');
  await page.keyboard.press('Control+i');
  await page.keyboard.type('Details follow.');
  assert.equal(await page.locator('.tessera-doc em').innerText(), 'Details follow.');
  step('Ctrl+B / Ctrl+I shortcuts work in the editor');
  await page.keyboard.press('Control+e');
  assert.equal(await page.locator('.tessera-doc p').nth(1).getAttribute('style'), 'text-align: center;');
  step('Ctrl+E centers the paragraph');
  await page.click('[data-command="docs.bullets"]');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('North +12%');
  assert.equal(await page.locator('.tessera-doc ul li').count(), 2);
  step('bulleted list');
  assert.match(await page.locator('.statusbar').innerText(), /\d+ words/);
  assert.match(await page.locator('.topbar').innerText(), /Not saved/);
  step('status bar word count and unsaved indicator');
  await shot('02-docs-editing');

  // Find & Replace
  await page.keyboard.press('Control+h');
  await page.waitForSelector('.find-panel');
  await page.fill('.find-panel input[aria-label="Find"]', 'region');
  await page.waitForSelector('.search-hit');
  await page.waitForFunction(() => /of 1/.test(document.querySelector('.find-count')?.textContent ?? ''));
  assert.match(await page.locator('.find-count').innerText(), /of 1/);
  await page.fill('[aria-label="Replace with"]', 'market');
  await page.click('.find-panel button:has-text("Replace all")');
  await page.waitForFunction(() => document.querySelector('.tessera-doc').innerText.includes('every market'));
  await shot('03-find-replace');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.find-panel', { state: 'detached' });
  step('Ctrl+H Find & Replace highlights matches and replaces all');

  // Header & page numbers
  await page.click('.ribbon-tab:has-text("Insert")');
  await page.click('[data-command="docs.pageNumber"]');
  await page.waitForSelector('.hf-zone.footer.has-text');
  assert.match(await page.locator('.hf-zone.footer').innerText(), /Page 1 of 1/);
  await page.click('[data-command="docs.header"]');
  await page.waitForSelector('.hf-zone.header.editing input');
  await page.keyboard.type('Confidential');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.hf-zone.header').innerText(), 'Confidential');
  step('Insert ▸ Page number and Header put text in the page margins');

  // Paragraph indent (Ctrl+M on a non-list paragraph)
  await page.click('.tessera-doc p >> nth=0');
  await page.keyboard.press('Control+m');
  assert.match(await page.locator('.tessera-doc p').first().getAttribute('style'), /margin-left: 48px/);
  step('Ctrl+M indents a paragraph');

  // Print / PDF uses the document page setup with header and footer
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  const css = await page.locator('#tessera-print-page').textContent();
  assert.match(css, /size: 8\.500in 11\.000in/);
  assert.match(css, /counter\(page\)/);
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ preferCSSPageSize: true });
  await page.emulateMedia({ media: 'screen' });
  assert.ok(pdf.length > 1000 && pdf.subarray(0, 4).toString() === '%PDF');
  if (shots) (await import('node:fs')).writeFileSync(`${shots}/print.pdf`, pdf);
  step('print/PDF output uses the page size, margins, header and footer');
  await page.click('.ribbon-tab:has-text("Home")');

  await page.keyboard.press('Alt+q');
  await page.waitForSelector('.palette');
  await page.keyboard.type('dark');
  await shot('04-command-palette');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  step('command palette runs "Toggle light/dark theme"');
  await page.waitForTimeout(300);
  await shot('05-docs-dark');

  await page.click('.file-tab');
  await page.waitForSelector('.backstage');
  step('File backstage opens');
  await shot('06-backstage');
  await page.keyboard.press('Escape');

  page.once('dialog', (d) => d.accept('report.html'));
  await page.keyboard.press('Control+s');
  await page.waitForSelector('.toast-success');
  assert.match(await page.locator('.topbar').innerText(), /Saved/);
  assert.equal(await page.locator('.doc-tab').innerText(), 'report.html');
  step('Ctrl+S saves (browser fallback stores in memory) and tab title updates');

  await page.waitForTimeout(100);
  const focusInfo = await page.evaluate(() => document.activeElement?.className ?? 'none');
  await page.keyboard.type(' More.');
  const topbar = await page.locator('.topbar').innerText();
  if (!/Edited/.test(topbar)) throw new Error(`typing after save did not edit; focus=${focusInfo}; topbar=${topbar}`);
  await page.keyboard.press('Control+w');
  await page.waitForSelector('.modal');
  assert.match(await page.locator('.modal').innerText(), /save your changes/);
  step('closing an edited document asks to save');
  await shot('07-unsaved-dialog');
  await page.click('.modal >> text=Cancel');
  assert.equal(await page.locator('.doc-tab').count(), 1);

  // ---- Phase 2: tables, layout, DOCX ----
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.click('.ribbon-tab:has-text("Insert")');
  await page.click('[data-command="docs.tablePicker"]');
  await page.hover('[aria-label="2 by 3 table"]');
  assert.match(await page.locator('.table-picker-label').innerText(), /3 × 2 table/);
  await page.click('[aria-label="2 by 3 table"]');
  assert.equal(await page.locator('.tessera-doc table tr').count(), 2);
  assert.equal(await page.locator('.tessera-doc table tr').first().locator('th').count(), 3);
  step('Insert ▸ Table grid picker inserts a 3×2 table');
  await page.keyboard.type('Region');
  await page.waitForSelector('.ribbon-tab.contextual:has-text("Table")');
  await page.click('.ribbon-tab:has-text("Table")');
  await page.click('[data-command="docs.rowBelow"]');
  assert.equal(await page.locator('.tessera-doc table tr').count(), 3);
  step('contextual Table tab appears and adds a row');
  await shot('11-table');
  await page.click('.ribbon-tab:has-text("Layout")');
  const before = await page.locator('.page').evaluate((e) => e.getBoundingClientRect().width);
  await page.click('.rb-menu-btn:has-text("Orientation")');
  await page.click('.menu-item:has-text("Landscape")');
  await page.waitForTimeout(200);
  const after = await page.locator('.page').evaluate((e) => e.getBoundingClientRect().width);
  assert.ok(after > before * 1.2, `page should widen in landscape (${before} → ${after})`);
  step('Layout ▸ Orientation ▸ Landscape widens the page');
  page.once('dialog', (d) => d.accept('report.docx'));
  await page.keyboard.press('Control+Shift+s');
  await page.waitForSelector('.doc-tab:has-text("report.docx")');
  step('Save As .docx');

  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+o');
  await (await chooser).setFiles(new URL('../src/modules/docs/__fixtures__/word-template.docx', import.meta.url).pathname);
  await page.waitForSelector('.doc-tab:has-text("word-template.docx")');
  await page.waitForSelector('.tessera-doc h1:has-text("Fixture Title")');
  assert.equal(await page.locator('.tessera-doc').count(), 1, 'only the active document should be in the page');
  assert.equal(await page.locator('.tessera-doc table').count(), 1);
  // ProseMirror inserts invisible <img class="ProseMirror-separator"> cursor helpers; ignore them.
  assert.equal(await page.locator('.tessera-doc img:not(.ProseMirror-separator)').count(), 1);
  step('opens a Word-template DOCX with heading, table and image');
  await page.waitForTimeout(400);
  await shot('12-docx-open');

  assert.equal(await page.locator('.rail').count(), 0, 'start pane hides while editing');
  await page.click('[aria-label="Switch app"]');
  await page.click('.launcher-app:has-text("Home")');
  await page.waitForSelector('.recents-row:has-text("report.html")');
  assert.equal(await page.locator('.rail').count(), 1, 'start pane shows on Home');
  step('app switcher returns Home; saved file appears in recent files');
  await shot('08-home-dark-recents');

  await page.click('.rail-btn:has-text("Settings")');
  await page.click('.segmented >> text=Light');
  await page.click('.swatch[title="Teal"]');
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--accent').toLowerCase() === '#0d9488');
  step('settings change theme and accent');
  await shot('09-settings');

  await page.click('.rail-btn:has-text("Grid")');
  assert.match(await page.locator('.module-start').innerText(), /Phase 3/);
  step('unbuilt modules state their roadmap phase');
  await shot('10-grid-start');

  assert.deepEqual(errors, [], `console errors: ${errors.join('\n')}`);
  console.log('UI smoke test passed');
} catch (e) {
  await page.screenshot({ path: '/tmp/tessera-smoke-failure.png' }).catch(() => {});
  console.error('UI smoke test FAILED:', e.message, '\nconsole errors:', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGTERM'); } catch {}
}
