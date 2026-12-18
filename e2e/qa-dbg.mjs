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
const active = () => page.evaluate(() => document.activeElement?.className + ' | ' + document.activeElement?.tagName);
try {
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector('.home-greeting');
  await page.click('text=Blank workbook');
  await page.waitForFunction(() => document.activeElement?.classList.contains('grid-ime'));
  const big = Array.from({ length: 5000 }, (_, i) => `${i}\t=A${i + 1}*2\tlabel ${i}`).join('\n');
  await page.evaluate((t) => navigator.clipboard.writeText(t), big);
  await page.fill('.name-box', 'L1'); await page.press('.name-box', 'Enter');
  console.log('after goto L1', await active());
  await k.press('Control+v'); await page.waitForTimeout(300);
  console.log('after paste', await active());
  await page.fill('.name-box', 'L5000'); await page.press('.name-box', 'Enter');
  console.log('after goto L5000', await active(), await page.inputValue('.name-box'));
  for (let i = 0; i < 3; i++) await k.press('PageUp');
  console.log('after pgup', await active(), await page.inputValue('.name-box'));
  await page.fill('.name-box', 'P1'); await page.press('.name-box', 'Enter');
  await page.waitForTimeout(300);
  console.log('after goto P1', await active(), await page.inputValue('.name-box'), await page.locator('.toast').allInnerTexts());
} finally {
  await browser.close();
  process.kill(-server.pid);
}
