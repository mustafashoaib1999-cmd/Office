// Opening files from the OS (double-click / "Open with"): the requested document must appear
// without Home, recent files or other documents showing first. Usage: node e2e/qa-launch.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const { Document, Packer, Paragraph } = require('docx');
const ExcelJS = require('exceljs');
const PORT = 4193;
const fx = (n) => new URL(`./fixtures/${n}`, import.meta.url).pathname;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));

const docx = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Launched from the file manager')] }] }));
const wb = new ExcelJS.Workbook(); wb.addWorksheet('Sheet1').getCell('A1').value = 'Launched sheet';
const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
const pdf = readFileSync(fx('sample.pdf'));
const files = {
  '/home/u/My Documents/Report (final) #2.docx': [...docx],
  '/home/u/Budget 2026.xlsx': [...xlsx],
  '/home/u/sample.pdf': [...pdf],
};

const browser = await playwright.chromium.launch();
let ok = true;
const check = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, extra); if (!cond) ok = false; };

async function launch(paths, expect) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(([files, launch]) => {
    window.__tesseraSeed = { files, launch };
    // Record every screen that is ever shown while starting.
    window.__seen = new Set();
    new MutationObserver(() => {
      for (const [name, sel] of [['home', '.home-greeting'], ['recents', '.recents'], ['launch', '.launch-screen'], ['docs', '.tessera-doc'], ['grid', '.grid-canvas'], ['pdf', '.reader-scroll'], ['start', '.app-start']]) {
        if (document.querySelector(sel)) window.__seen.add(name);
      }
    }).observe(document, { childList: true, subtree: true });
  }, [files, paths]);
  await page.goto(`http://localhost:${PORT}/`);
  if (expect.answer) {
    await page.waitForSelector('.modal', { timeout: 15000 });
    await page.click(`.modal button:has-text("${expect.answer}")`);
  }
  await page.waitForSelector(expect.sel, { timeout: 15000 });
  await page.waitForTimeout(500);
  const seen = await page.evaluate(() => [...window.__seen]);
  const tabs = await page.locator('.doc-tab').allInnerTexts();
  await page.close();
  return { seen, tabs, errors };
}

try {
  const a = await launch(['/home/u/My Documents/Report (final) #2.docx'], { sel: '.tessera-doc' });
  check('docx opens directly', a.seen.includes('docs') && !a.seen.includes('home') && !a.seen.includes('recents'), JSON.stringify(a.seen));
  check('docx: path with spaces and symbols', a.tabs.some((t) => t.includes('Report (final) #2')), JSON.stringify(a.tabs));
  const b = await launch(['/home/u/Budget 2026.xlsx'], { sel: '.grid-canvas' });
  check('xlsx opens directly', b.seen.includes('grid') && !b.seen.includes('home') && !b.seen.includes('recents'), JSON.stringify(b.seen));
  const c = await launch(['/home/u/sample.pdf'], { sel: '.pdf-page canvas' });
  check('pdf opens directly', c.seen.includes('pdf') && !c.seen.includes('home') && !c.seen.includes('start'), JSON.stringify(c.seen));
  const d = await launch(Object.keys(files), { sel: '.pdf-page canvas' });
  check('several files open together', !d.seen.includes('home'), JSON.stringify(d.seen));
  const e = await launch(['/home/u/missing.docx'], { sel: '.home-greeting', answer: 'Cancel' });
  check('missing file: message over the launch screen, then Home', e.seen.includes('home') && e.seen.includes('launch'));
  const f = await launch([], { sel: '.home-greeting' });
  check('plain start shows Home without the launch screen', f.seen.includes('home') && !f.seen.includes('launch'), JSON.stringify(f.seen));
  for (const r of [a, b, c, d, e, f]) if (r.errors.length) { ok = false; console.log('errors', r.errors); }
} catch (err) {
  console.log('ERROR', err.message); ok = false;
} finally {
  await browser.close();
  process.kill(-server.pid);
}
process.exit(ok ? 0 : 1);
