// Responsive layout check: at several window sizes, every visible control on each screen must be
// on screen, not clipped by a parent and not covered by another element.
// Usage: node e2e/qa-layout.mjs <shots dir>
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const shots = process.argv[2];
const PORT = 4187;
const fx = (n) => new URL(`./fixtures/${n}`, import.meta.url).pathname;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));
const browser = await playwright.chromium.launch();
const sizes = [[640, 460], [800, 600], [1024, 640], [1366, 728], [1920, 1040]];
let bad = 0;
const errors = [];

// Finds controls that can't be reached: outside the window, cut off by an ancestor that doesn't
// scroll, or covered by something else at their centre.
const audit = (page) => page.evaluate(() => {
  const out = [];
  const W = innerWidth, H = innerHeight;
  const sel = 'button, [role=tab], [role=button], input, select, .ribbon-tab, .status-bar *, .statusbar *, a[href]';
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    if (el.closest('[aria-hidden=true], .sr-only, .visually-hidden')) continue;
    if (el.closest('.modal, .popover, .menu, .tooltip, .rb-fold-panel')) continue;
    if (document.querySelector('.backstage') && !el.closest('.backstage')) continue;
    const name = (el.getAttribute('aria-label') || el.title || el.textContent || el.className || el.tagName).toString().trim().slice(0, 40);
    // Clip per axis by ancestors; an ancestor that scrolls in an axis makes that axis reachable.
    let clip = { left: 0, top: 0, right: W, bottom: H }, sx = false, sy = false;
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const ps = getComputedStyle(p);
      const pr = p.getBoundingClientRect();
      const scrollsX = /(auto|scroll)/.test(ps.overflowX) && p.scrollWidth > p.clientWidth + 1;
      const scrollsY = /(auto|scroll)/.test(ps.overflowY) && p.scrollHeight > p.clientHeight + 1;
      if (scrollsX) sx = true; if (scrollsY) sy = true;
      if (!sx && ps.overflowX !== 'visible') { clip.left = Math.max(clip.left, pr.left); clip.right = Math.min(clip.right, pr.right); }
      if (!sy && ps.overflowY !== 'visible') { clip.top = Math.max(clip.top, pr.top); clip.bottom = Math.min(clip.bottom, pr.bottom); }
    }
    if (sx) { clip.left = -1e9; clip.right = 1e9; }
    if (sy) { clip.top = -1e9; clip.bottom = 1e9; }
    const visW = Math.min(r.right, clip.right) - Math.max(r.left, clip.left);
    const visH = Math.min(r.bottom, clip.bottom) - Math.max(r.top, clip.top);
    if (visW < r.width - 2 || visH < r.height - 2) {
      // text that ellipsizes inside its own box is fine
      out.push(`clipped: ${name} (${Math.round(visW)}/${Math.round(r.width)} x ${Math.round(visH)}/${Math.round(r.height)})`);
      continue;
    }
    if (r.bottom > H || r.right > W || r.top < 0 || r.left < 0) continue; // off-screen but scrollable
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
      const hn = (hit.className || hit.tagName).toString().slice(0, 40);
      out.push(`covered: ${name} by ${hn}`);
    }
  }
  // Only document surfaces may scroll sideways (a zoomed page, the grid, a wide table).
  const sideways = '.sl-canvas, .sl-theme-gallery, .grid-scroll, .reader-scroll, .docs-canvas, .canvas, .doc-scroll, .tessera-doc, .ProseMirror, table, .table-wrap, .doc-tabs, .sheet-tabs';
  for (const el of document.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (!/(auto|scroll)/.test(cs.overflowX) || el.scrollWidth <= el.clientWidth + 2 || el.clientWidth === 0) continue;
    if (el.matches(sideways) || el.closest('.modal, .popover, .menu')) continue;
    out.push(`scrolls sideways: ${el.tagName}.${el.className} (${el.scrollWidth} > ${el.clientWidth})`);
  }
  if (document.documentElement.scrollWidth > W + 1) out.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${W})`);
  return [...new Set(out)];
});

const screens = [
  ['home', async (p) => {}],
  ['docs-start', async (p) => { await p.click('.rail-btn:has-text("Docs")'); }],
  ['pdf-start', async (p) => { await p.click('.rail-btn:has-text("PDF")'); }],
  ['settings', async (p) => { await p.click('.rail-btn:has-text("Settings")'); }],
  ['backstage', async (p) => { await p.click('text=Blank document'); await p.waitForSelector('.tessera-doc'); await p.click('.ribbon-tab:has-text("File")'); await p.waitForSelector('.backstage'); }],
  ['docs', async (p) => { await p.click('text=Blank document'); await p.waitForSelector('.tessera-doc'); }],
  ['sheets', async (p) => { await p.click('text=Blank workbook'); await p.waitForSelector('.grid-ime'); }],
  ['slides-start', async (p) => { await p.click('.rail-btn:has-text("Slides")'); }],
  ['slides', async (p) => { await p.click('text=Blank presentation'); await p.waitForSelector('.sl-canvas'); }],
  ['pdf', async (p) => {
    const ch = p.waitForEvent('filechooser'); await p.click('text=Open PDF…'); await (await ch).setFiles(fx('sample.pdf'));
    await p.waitForSelector('.pdf-page[data-page="1"] canvas', { timeout: 15000 }); }],
];
try {
  for (const [w, h] of sizes) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    page.on('pageerror', (e) => errors.push(`${w}x${h} ${e.message}`));
    for (const [name, open] of screens) {
      await page.goto(`http://localhost:${PORT}/`);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.waitForSelector('.home-greeting');
      await open(page);
      await page.waitForTimeout(500);
      const probs = await audit(page);
      if (probs.length) { bad += probs.length; console.log(`FAIL ${name} ${w}x${h}:\n   ` + probs.join('\n   ')); }
      else console.log(`PASS ${name} ${w}x${h}`);
      if (shots) await page.screenshot({ path: `${shots}/layout-${name}-${w}.png` });
    }
    await page.close();
  }
  // Stress: drag-resize back and forth on every screen; nothing may throw, and the layout must
  // still pass the audit at the end.
  const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
  page.on('pageerror', (e) => errors.push(`resize ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`resize console ${m.text()}`));
  for (const [name, open] of screens) {
    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForSelector('.home-greeting');
    await open(page);
    for (let i = 0; i < 40; i++) {
      const w = 640 + Math.round(Math.abs(Math.sin(i * 0.7)) * 1280);
      const h = 460 + Math.round(Math.abs(Math.cos(i * 0.5)) * 580);
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(25);
    }
    await page.setViewportSize({ width: 900, height: 620 });
    await page.waitForTimeout(500);
    const probs = await audit(page);
    if (probs.length) { bad += probs.length; console.log(`FAIL ${name} after resize stress:\n   ` + probs.join('\n   ')); }
    else console.log(`PASS ${name} after resize stress`);
  }
  await page.close();
} finally {
  await browser.close();
  process.kill(-server.pid);
}
console.log('errors', errors);
process.exit(bad || errors.length ? 1 : 0);
