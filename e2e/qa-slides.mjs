// End-to-end test for Qalam Slides: the ten checks of the presentation module.
//   node e2e/qa-slides.mjs [screenshot-dir]
// E2E_BROWSER=chromium (default, like WebView2 on Windows) | webkit (like WebKitGTK on Linux) | msedge
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const playwright = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const shots = process.argv[2] || null;
if (shots) mkdirSync(shots, { recursive: true });
const which = process.env.E2E_BROWSER || 'chromium';
const PORT = 4193;

const server = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  stdio: 'pipe',
  detached: process.platform !== 'win32',
  shell: process.platform === 'win32',
  cwd: path.join(here, '..'),
});
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => d.toString().includes('Local') && res());
  server.on('exit', (c) => rej(new Error(`vite preview exited (${c})`)));
});

const browserType = which === 'webkit' ? playwright.webkit : playwright.chromium;
const browser = await browserType.launch(which === 'msedge' ? { channel: 'msedge' } : {});
let fails = 0;
const errors = [];
const check = (name, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const shot = async (page, name) => shots && (await page.screenshot({ path: path.join(shots, `${name}.png`) }));

async function newPage(seed) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 880 } });
  if (seed) await ctx.addInitScript((s) => (window.__tesseraSeed = s), seed);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
  await page.goto(`http://localhost:${PORT}/`);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return page;
}

const status = (page) => page.textContent('[data-testid="slide-status"]');
const thumbCount = (page) => page.locator('.sl-thumb').count();
const slideText = (page) => page.evaluate(() => document.querySelector('.sl-page .sl-slide')?.textContent ?? '');
const cmd = (page, id) => page.click(`.ribbon [data-command="${id}"]`);
const tab = (page, name) => page.click(`.ribbon-tab:has-text("${name}")`);
async function menu(page, label, ...path) {
  await page.click(`.ribbon button[data-menu="${label}"]`);
  for (const p of path) await page.click(`.menu .menu-item:has-text("${p}")`);
}
/** Drag on the slide between two points given as fractions of the slide. */
async function dragOnSlide(page, a, b) {
  const r = await page.locator('.sl-page').boundingBox();
  await page.mouse.move(r.x + r.width * a[0], r.y + r.height * a[1]);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * ((a[0] + b[0]) / 2), r.y + r.height * ((a[1] + b[1]) / 2), { steps: 4 });
  await page.mouse.move(r.x + r.width * b[0], r.y + r.height * b[1], { steps: 4 });
  await page.mouse.up();
}
async function clickSlide(page, x, y) {
  const r = await page.locator('.sl-page').boundingBox();
  await page.mouse.click(r.x + r.width * x, r.y + r.height * y);
}
const leaveEditing = async (page) => {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
};

try {
  // ------------------------------------------------------------------ 1. create
  let page = await newPage({ files: {} });
  await page.waitForSelector('.home-greeting');
  await page.click('text=Blank presentation');
  await page.waitForSelector('.sl-canvas');
  await page.waitForFunction(() => !document.querySelector('.app-splash'), null, { timeout: 10000 }).catch(() => {});
  check('1. create a presentation', (await status(page)) === 'Slide 1 of 1' && /Click to add title/.test(await slideText(page)));

  // ------------------------------------------------------------------ 2. add and edit slides
  await page.locator('.sl-page [data-eid]').first().click();
  await page.keyboard.type('Quarterly Review');
  await leaveEditing(page);
  await page.keyboard.press('Control+m');
  await page.waitForFunction(() => document.querySelectorAll('.sl-thumb').length === 2);
  // body placeholder of "Title and Content": click it and type a list with a sub-level
  await page.locator('.sl-page [data-eid]').nth(1).click();
  await page.keyboard.type('Revenue grew');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Mostly online');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.type('Costs fell');
  await leaveEditing(page);
  await page.locator('.sl-page [data-eid]').first().click();
  await page.keyboard.type('Highlights');
  await leaveEditing(page);
  const t2 = await slideText(page);
  const lvl1 = await page.locator('.sl-page .sl-p[data-lvl="1"]').count();
  check('2. add and edit slides (title, bullets, levels)', (await thumbCount(page)) === 2 && /Highlights/.test(t2) && /Revenue grew/.test(t2) && /Costs fell/.test(t2) && lvl1 === 1, `thumbs=${await thumbCount(page)} level1=${lvl1}`);
  await shot(page, '02-bullets');

  // ------------------------------------------------------------------ 3. insert text, images, shapes, tables
  await page.keyboard.press('Control+m');
  await page.waitForFunction(() => document.querySelectorAll('.sl-thumb').length === 3);
  await menu(page, 'Layout', 'Blank');
  await tab(page, 'Insert');
  await cmd(page, 'slides.textBox');
  await clickSlide(page, 0.1, 0.1);
  await page.keyboard.type('A text box');
  await leaveEditing(page);
  await menu(page, 'Shapes', 'Basic shapes', 'Oval');
  await dragOnSlide(page, [0.55, 0.1], [0.8, 0.45]);
  await leaveEditing(page);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), cmd(page, 'slides.picture')]);
  await chooser.setFiles(path.join(here, 'fixtures', 'picture.png'));
  await page.waitForSelector('.sl-page .sl-image img');
  await leaveEditing(page);
  await page.click('.ribbon [data-command="slides.table"]');
  await page.locator('.table-picker-cell').nth(10 * 2 + 2).hover();
  await page.locator('.table-picker-cell').nth(10 * 2 + 2).click();
  await page.waitForSelector('.sl-page .sl-table');
  const cells = await page.locator('.sl-page .sl-table td').count();
  const kinds = await page.evaluate(() => ({
    text: /A text box/.test(document.querySelector('.sl-page .sl-slide')?.textContent ?? ''),
    shape: !!document.querySelector('.sl-page .sl-shape path, .sl-page .sl-shape ellipse'),
    image: !!document.querySelector('.sl-page .sl-image img'),
  }));
  check('3. insert text box, shape, picture and table', kinds.text && kinds.shape && kinds.image && cells >= 9, JSON.stringify({ ...kinds, cells }));
  // type into the first table cell
  await page.locator('.sl-page .sl-table td').first().dblclick();
  await page.keyboard.type('Q1');
  await leaveEditing(page);
  check('3b. type in a table cell', (await page.locator('.sl-page .sl-table td').first().textContent()).includes('Q1'));
  await shot(page, '03-insert');

  // ------------------------------------------------------------------ 4. rearrange and duplicate
  await page.locator('.sl-thumb').nth(1).click();
  await tab(page, 'Home');
  await cmd(page, 'slides.duplicateSlide');
  await page.waitForFunction(() => document.querySelectorAll('.sl-thumb').length === 4);
  const dupOk = await page
    .waitForFunction(() => /Highlights/.test(document.querySelectorAll('.sl-thumb')[2]?.textContent ?? ''), null, { timeout: 3000 })
    .then(() => true, () => false);
  // drag the last slide (the inserts slide) to the top
  const from = await page.locator('.sl-thumb').nth(3).boundingBox();
  const to = await page.locator('.sl-thumb').nth(0).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + ((to.y + 5 - (from.y + from.height / 2)) * i) / 10);
  await page.mouse.up();
  await page.waitForTimeout(200);
  const firstThumb = await page.locator('.sl-thumb').nth(0).textContent();
  check('4. duplicate a slide and reorder by dragging', dupOk && /A text box/.test(firstThumb), `first thumb: ${firstThumb.slice(0, 40)}`);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(100);
  const undone = await page.locator('.sl-thumb').nth(0).textContent();
  await page.keyboard.press('Control+y');
  check('4b. undo and redo the move', /Quarterly/.test(undone) && /A text box/.test(await page.locator('.sl-thumb').nth(0).textContent()));

  // ------------------------------------------------------------------ 5. themes and formatting
  await page.locator('.sl-thumb').nth(1).click(); // title slide
  await tab(page, 'Design');
  await page.click('.sl-theme-chip[data-theme="Midnight"]');
  await page.waitForTimeout(100);
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.sl-page .sl-slide')).backgroundColor);
  await tab(page, 'Home');
  await page.locator('.sl-page [data-eid]').first().click({ position: { x: 5, y: 5 } });
  await leaveEditing(page);
  await page.locator('.sl-page [data-eid]').first().click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Escape');
  await page.locator('.sl-page [data-eid]').first().click({ position: { x: 5, y: 5 } });
  await cmd(page, 'slides.bold');
  await cmd(page, 'slides.italic');
  const weight = await page.evaluate(() => {
    const s = [...document.querySelectorAll('.sl-page .sl-slide span')].find((x) => x.textContent?.includes('Quarterly'));
    return s ? { w: getComputedStyle(s).fontWeight, i: getComputedStyle(s).fontStyle } : null;
  });
  check('5. apply a theme and text formatting', bg === 'rgb(18, 24, 38)' && weight?.w === '700' && weight?.i === 'italic', `bg=${bg} run=${JSON.stringify(weight)}`);
  await shot(page, '05-theme');

  // ------------------------------------------------------------------ 6. animations and transitions
  await tab(page, 'Transitions');
  await cmd(page, 'slides.t.push');
  await cmd(page, 'slides.tToAll');
  await page.locator('.sl-thumb').nth(0).click();
  await page.locator('.sl-page .sl-shape').filter({ has: page.locator('ellipse, path') }).last().click();
  await tab(page, 'Animations');
  await cmd(page, 'slides.a.fly');
  await cmd(page, 'slides.aPane');
  const paneCount = await page.locator('.sp-anims > *').count();
  const trCount = await page.locator('.sl-thumb-n svg').count();
  check('6. add a transition (all slides) and an animation', paneCount === 1 && trCount === 4, `anims in pane=${paneCount} slides with transition=${trCount}`);
  await cmd(page, 'slides.aPreview');
  await page.waitForSelector('.sl-preview', { timeout: 3000 });
  await page.waitForSelector('.sl-preview', { state: 'detached', timeout: 6000 });
  check('6b. animation preview plays and ends', true);

  // ------------------------------------------------------------------ 7. slide show
  await page.locator('.sl-thumb').nth(0).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('F5');
  await page.waitForSelector('[data-testid="slideshow"]');
  const counter = (at = '') => page.textContent('.sl-show-controls span', { timeout: 5000 }).catch(async (e) => {
    await shot(page, 'show-missing');
    console.log('show state', at, ':', await page.evaluate(() => ({ show: !!document.querySelector('[data-testid="slideshow"]'), fs: !!document.fullscreenElement, html: document.querySelector('[data-testid="slideshow"]')?.innerHTML.slice(0, 300) })));
    throw e;
  });
  const c1 = await counter('c1');
  await page.keyboard.press('ArrowRight'); // plays the fly-in (a click step)
  await page.waitForTimeout(900);
  await page.keyboard.press('Space'); // next slide
  await page.waitForTimeout(900);
  const c2 = await counter('c2');
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(900);
  await page.keyboard.press('PageUp');
  await page.waitForTimeout(300);
  const c3 = await counter('c3');
  await shot(page, '07-show');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="slideshow"]', { state: 'detached' });
  await page.keyboard.press('Shift+F5');
  await page.waitForSelector('[data-testid="slideshow"]');
  const c4 = await counter('c4');
  await page.keyboard.press('Escape');
  check('7. slide show: start, navigate, exit, from current', c1 === '1 / 4' && c2 === '2 / 4' && c3 === '2 / 4' && c4 === '2 / 4', `${c1} → ${c2} → ${c3}; from current ${c4}`);

  // ------------------------------------------------------------------ 9. save and reopen
  page.once('dialog', (d) => d.accept('deck.pptx'));
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => window.__tesseraFiles?.has('/memory/deck.pptx'), null, { timeout: 8000 }).catch(async (e) => {
    await shot(page, 'save-failed');
    console.log('toasts:', await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')), 'files:', await page.evaluate(() => [...(window.__tesseraFiles?.keys() ?? [])].join(',')));
    throw e;
  });
  const saved = await page.evaluate(() => Array.from(window.__tesseraFiles.get('/memory/deck.pptx').data));
  if (shots) writeFileSync(path.join(shots, 'deck.pptx'), Buffer.from(saved));
  // ------------------------------------------------------------------ 10. export to PDF (print path)
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await page.waitForSelector('[data-testid="slides-print"]', { state: 'attached' });
  await page.emulateMedia({ media: 'print' });
  const printPages = await page.locator('.sl-print-page').count();
  const visible = await page.evaluate(() => getComputedStyle(document.querySelector('.sl-print')).display);
  let pdfOk = printPages === 4 && visible === 'block';
  let pdfInfo = `pages=${printPages} display=${visible}`;
  if (which !== 'webkit') {
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const n = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    if (shots) writeFileSync(path.join(shots, 'export.pdf'), pdf);
    pdfOk &&= n === 4;
    pdfInfo += ` pdfPages=${n}`;
  }
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  check('10. export to PDF: one page per slide', pdfOk, pdfInfo);
  await page.context().close();

  page = await newPage({ files: { '/memory/deck.pptx': saved }, launch: ['/memory/deck.pptx'] });
  await page.waitForSelector('.sl-thumb');
  await page.waitForTimeout(300);
  const reopened = await page.evaluate(() => [...document.querySelectorAll('.sl-thumb')].map((t) => t.textContent));
  await page.locator('.sl-thumb').nth(0).click();
  const s1 = await page.evaluate(() => ({
    img: !!document.querySelector('.sl-page .sl-image img'),
    table: document.querySelectorAll('.sl-page .sl-table td').length,
    q1: /Q1/.test(document.querySelector('.sl-page .sl-table')?.textContent ?? ''),
    shape: !!document.querySelector('.sl-page .sl-shape ellipse, .sl-page .sl-shape path'),
  }));
  await page.locator('.sl-thumb').nth(2).click();
  const lv = await page.locator('.sl-page .sl-p[data-lvl="1"]').count();
  check(
    '9. save and reopen without losing content',
    reopened.length === 4 && /A text box/.test(reopened[0]) && /Quarterly/.test(reopened[1]) && /Highlights/.test(reopened[2]) && s1.img && s1.table >= 9 && s1.q1 && s1.shape && lv === 1,
    JSON.stringify({ slides: reopened.length, ...s1, level1: lv }),
  );
  await tab(page, 'Transitions');
  const keptTr = await page.locator('.ribbon [data-command="slides.t.push"].active, .ribbon [data-command="slides.t.push"][aria-pressed="true"]').count();
  check('9b. transitions survive the round trip', keptTr === 1 && (await page.locator('.sl-thumb-n svg').count()) === 4);
  await page.context().close();

  // ------------------------------------------------------------------ 8. open and edit an existing PPTX
  const sample = Array.from(readFileSync(path.join(here, 'fixtures', 'sample.pptx')));
  page = await newPage({ files: { '/memory/sample.pptx': sample }, launch: ['/memory/sample.pptx'] });
  await page.waitForSelector('.sl-thumb');
  await page.waitForTimeout(300);
  const n0 = await thumbCount(page);
  const firstText = await slideText(page);
  await page.locator('.sl-page [data-eid]').first().dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Edited in Qalam');
  await leaveEditing(page);
  await page.locator('.sl-thumb').nth(3).click();
  const raw = await page.locator('.sl-page .sl-raw').count();
  await shot(page, '08-sample');
  const editedTitle = await page.evaluate(() => document.querySelector('.sl-thumb')?.textContent ?? '');
  const before = await page.evaluate(() => window.__tesseraFiles.get('/memory/sample.pptx').modified);
  await page.keyboard.press('Control+s');
  await page
    .waitForFunction((m) => window.__tesseraFiles.get('/memory/sample.pptx').modified !== m, before, { timeout: 10000 })
    .catch(() => console.log('     (the file was not written within 10 s)'));
  const edited = await page.evaluate(() => Array.from(window.__tesseraFiles.get('/memory/sample.pptx').data));
  if (shots) writeFileSync(path.join(shots, 'sample-edited.pptx'), Buffer.from(edited));
  await page.context().close();
  page = await newPage({ files: { '/memory/sample.pptx': edited }, launch: ['/memory/sample.pptx'] });
  await page.waitForSelector('.sl-thumb');
  await page.waitForTimeout(300);
  const reText = await slideText(page);
  check(
    '8. open, edit and save an existing PPTX',
    n0 === 4 && firstText.length > 0 && raw >= 1 && (await thumbCount(page)) === 4 && /Edited in Qalam/.test(reText),
    `slides=${n0} kept chart/raw=${raw} edited thumb="${editedTitle.slice(0, 40)}" reopened="${reText.slice(0, 40)}"`,
  );
  await page.context().close();
} catch (e) {
  fails++;
  console.log('FAIL exception:', e.message);
} finally {
  for (const e of errors) console.log('ERROR', e);
  if (errors.length) fails++;
  await browser.close();
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']);
    else process.kill(-server.pid);
  } catch {}
  console.log(fails ? `${fails} problem(s)` : 'All Slides checks passed');
  process.exit(fails ? 1 : 0);
}
