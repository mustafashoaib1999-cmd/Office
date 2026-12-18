// App screenshots for the ad: a household budget in Sheets and a letter in Docs.
// Usage (from the repo root, after npm run build): node marketing/ad/shots.mjs marketing/ad/img
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const out = process.argv[2];
const PORT = 4184;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const k = page.keyboard;
await page.goto(`http://localhost:${PORT}/`);
await page.waitForSelector('.rail');
await page.screenshot({ path: `${out}/home.png` });

// Sheets: monthly household budget
await page.click('.rail-btn:has-text("Sheets")');
await page.waitForTimeout(1300);
await page.click('.template-card >> nth=0');
await page.waitForFunction(() => document.activeElement?.classList.contains('grid-ime'));
const rows = [['Monthly budget', ''], ['Item', 'Amount (Rs)'], ['Rent', '45000'], ['Electricity', '8500'], ['Groceries', '22000'], ['School fees', '15000'], ['Internet', '3000'], ['Total', '=SUM(B3:B7)']];
for (const [a, b] of rows) {
  await k.type(a); await k.press('Tab');
  if (b) await k.type(b);
  await k.press('Enter');
}
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/sheets.png` });

// Docs: a short letter
await page.click('.launcher-btn');
await page.click('.launcher-app:has-text("Docs")');
await page.waitForTimeout(1300);
await page.click('.template-card >> nth=0');
await page.waitForSelector('.tessera-doc');
await page.waitForFunction(() => document.activeElement?.classList.contains('tessera-doc'));
await k.type('Quarterly Sales Report');
await k.press('Enter');
await k.type('Prepared by the Lahore office. Sales grew 18% this quarter, led by strong demand in Karachi and Islamabad. Our team will expand to Faisalabad next month.');
await k.press('Enter');
await k.type('Next steps: hire two sales officers, open the new branch, and review prices in March.');
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/docs.png` });
await browser.close();
process.kill(-server.pid);
