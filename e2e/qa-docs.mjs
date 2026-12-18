// Exploratory QA for Docs and shell behaviour.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const shots = process.argv[2];
const PORT = 4184;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));
const browser = await playwright.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('dialog', (d) => { errors.push('native dialog: ' + d.message()); d.dismiss(); });
const k = page.keyboard;
let fails = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'BUG '} ${name}: got ${JSON.stringify(got)}${ok ? '' : ` want ${JSON.stringify(want)}`}`);
};
const doc = () => page.locator('.tessera-doc');
try {
  await page.goto(`http://localhost:${PORT}/`);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForSelector('.home-greeting');
  await page.click('text=Blank document');
  await page.waitForFunction(() => document.activeElement?.classList.contains('tessera-doc'));

  // paste rich HTML with unsafe bits
  await page.evaluate(async () => {
    window.__pwned = 0;
    const html = '<p><b>Bold</b> and <a href="javascript:window.__pwned=1">bad link</a></p><img src="x" onerror="window.__pwned=2"><script>window.__pwned=3</script><table><tr><td>c1</td><td>c2</td></tr></table>';
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob(['Bold and bad link'], { type: 'text/plain' }) })]);
  });
  await k.press('Control+v');
  await page.waitForTimeout(500);
  check('paste keeps bold', await doc().locator('strong, b').first().innerText().catch(() => ''), 'Bold');
  check('paste keeps table', await doc().locator('table td').count(), 2);
  check('no script ran from paste', await page.evaluate(() => window.__pwned), 0);
  check('javascript: link removed', await doc().locator('a[href^="javascript"]').count(), 0);
  await page.locator('.tessera-doc a').first().click({ modifiers: ['Control'] }).catch(() => {});
  check('clicking link runs no script', await page.evaluate(() => window.__pwned), 0);

  // type more, replace all, undo
  await doc().click();
  await k.press('Control+End');
  await k.press('Enter');
  await k.type('cat cat dog cat');
  await k.press('Control+h');
  await page.fill('.find-input >> nth=0', 'cat');
  await page.fill('.find-input >> nth=1', 'bird');
  await page.click('button:has-text("Replace all")');
  check('replace all', (await doc().innerText()).includes('bird bird dog bird'), true);
  await k.press('Escape');
  await doc().click();
  await k.press('Control+z');
  check('undo replace all in one step', (await doc().innerText()).includes('cat cat dog cat'), true);

  // unsaved close prompt
  await page.click('.doc-tab .doc-tab-close');
  await page.waitForSelector('.modal');
  check('unsaved close asks', (await page.locator('.modal').innerText()).includes("Don't save"), true);
  await page.click('.modal button:has-text("Cancel")');
  check('cancel keeps doc open', await page.locator('.doc-tab').count(), 1);

  // save as docx, reopen and compare
  page.removeAllListeners('dialog');
  page.once('dialog', (d) => d.accept('qa.docx'));
  await k.press('Control+s');
  await page.waitForSelector('.doc-tab:has-text("qa.docx")');
  const before = (await doc().innerText()).trim();
  await page.click('.doc-tab .doc-tab-close');
  await page.click('.recents-row:has-text("qa.docx")');
  await page.waitForSelector('.tessera-doc');
  await page.waitForTimeout(300);
  check('docx round trip text', (await doc().innerText()).trim(), before);
  check('docx round trip table', await doc().locator('table td').count(), 2);
  page.on('dialog', (d) => { errors.push('native dialog: ' + d.message()); d.dismiss(); });

  // performance: 300 paragraphs then type
  await doc().click(); await k.press('Control+End');
  await page.evaluate(async () => {
    const t = Array.from({ length: 300 }, (_, i) => `Paragraph ${i} lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor.`).join('\n');
    await navigator.clipboard.writeText(t);
  });
  await k.press('Control+v'); await page.waitForTimeout(500);
  const t0 = Date.now();
  await k.type('quick typing test after a long paste');
  console.log(`info typing 36 chars in 300-paragraph doc: ${Date.now() - t0} ms`);
  console.log('info status:', (await page.locator('.statusbar').innerText()).replace(/\n/g, ' | '));
  await page.screenshot({ path: `${shots}/docs-qa.png` });

  // dark mode screenshots of each app
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
} catch (e) {
  fails++;
  console.log('FAILED', e.message.split('\n')[0]);
  await page.screenshot({ path: `${shots}/docs-fail.png` });
} finally {
  console.log('errors', JSON.stringify(errors), 'mismatches', fails);
  await browser.close();
  process.kill(-server.pid);
}
