import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const shots = process.argv[2];
const PORT = 4185;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));
const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, colorScheme: 'dark', reducedMotion: 'reduce' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector('.home-greeting');
  await page.screenshot({ path: `${shots}/dark-home.png` });
  await page.click('text=Blank workbook');
  await page.waitForSelector('.grid-ime');
  await page.keyboard.type('Item'); await page.keyboard.press('Tab'); await page.keyboard.type('12'); await page.keyboard.press('Enter');
  await page.screenshot({ path: `${shots}/dark-grid.png` });
  const ch = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+o');
  await (await ch).setFiles(new URL('./fixtures/sample.pdf', import.meta.url).pathname);
  await page.waitForSelector('.pdf-page canvas.ready');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/dark-pdf.png` });
  await page.keyboard.press('Control+,');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/dark-settings.png` });
} finally {
  console.log('errors', JSON.stringify(errors));
  await browser.close();
  process.kill(-server.pid);
}
