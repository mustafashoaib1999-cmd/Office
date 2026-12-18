import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const PORT = 4183;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));
const browser = await playwright.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await ctx.newPage();
const k = page.keyboard;
try {
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector('.home-greeting');
  await page.click('text=Blank workbook');
  await page.waitForFunction(() => document.activeElement?.classList.contains('grid-ime'));
  await page.evaluate(() => {
    window.__log = [];
    const L = (m) => window.__log.push(`${performance.now().toFixed(0)} ${m}`);
    document.addEventListener('focusin', (e) => L('focusin ' + e.target.className), true);
    document.addEventListener('keydown', (e) => L('keydown ' + e.key + ' on ' + e.target.className + ' prevented=' + e.defaultPrevented), true);
  });
  for (let i = 0; i < 40; i++) {
    const ref = `A${i + 2}`;
    await page.evaluate(() => (window.__log = []));
    await k.press('Control+c'); await k.press('Escape');
    await page.fill('.name-box', ref); await page.press('.name-box', 'Enter');
    const ok = await page.waitForFunction(() => document.activeElement?.classList.contains('grid-ime'), null, { timeout: 1500 }).then(() => true, () => false);
    if (!ok) { console.log('LOST at', ref, await page.evaluate(() => window.__log.join('\n'))); break; }
  }
  console.log('done');
} finally {
  await browser.close();
  process.kill(-server.pid);
}
