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

  await page.click('.ribbon-tab:has-text("Insert")');
  assert.ok(await page.locator('[data-command="docs.table"]').isDisabled());
  step('planned features render disabled');
  await page.hover('[data-command="docs.table"]', { force: true });
  await page.waitForTimeout(800);
  await shot('03-ribbon-insert-tooltip');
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

  await page.click('.rail-btn:has-text("Home")');
  await page.waitForSelector('.recents-row:has-text("report.html")');
  step('saved file appears in recent files');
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
