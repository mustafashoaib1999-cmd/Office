// PDF editing: annotations made by other apps, page deletion with undo, unlock, Save / Save a Copy.
// Usage: npm run build && node e2e/qa-pdfedit.mjs [shots dir]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const { PDFDocument, PDFName, PDFDict } = require('pdf-lib');
const shots = process.argv[2];
const PORT = 4197;
const fx = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url).pathname);
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));
const browser = await playwright.chromium.launch();
let ok = true;
const check = (name, cond, extra = '') => {
  console.log(cond ? 'PASS' : 'FAIL', name, extra);
  if (!cond) ok = false;
};
const shot = async (page, n) => shots && (await page.screenshot({ path: `${shots}/pdfedit-${n}.png` }));

async function open(path, bytes, size = { width: 1280, height: 820 }) {
  const page = await browser.newPage({ viewport: size });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  await page.addInitScript(([path, bytes]) => {
    window.__tesseraSeed = { files: { [path]: bytes }, launch: [path] };
  }, [path, [...bytes]]);
  // Save dialogs in the browser preview are window.prompt(); answer with the queued name.
  page.saveNames = [];
  page.on('dialog', (d) => void d.accept(page.saveNames.shift() ?? ''));
  await page.goto(`http://localhost:${PORT}/`);
  return page;
}
const fileBytes = (page, path) => page.evaluate((p) => (window.__tesseraFiles.get(p) ? [...window.__tesseraFiles.get(p).data] : null), path);
const modal = async (page, button) => {
  await page.waitForSelector('.modal', { timeout: 10000 });
  await page.click(`.modal button:has-text("${button}")`);
  await page.waitForSelector('.modal', { state: 'detached', timeout: 10000 }).catch(() => {});
};
const tab = (page, name) => page.click(`.ribbon-tab:has-text("${name}")`);
async function annotKinds(bytes) {
  const doc = await PDFDocument.load(new Uint8Array(bytes));
  return doc.getPages().map((p) => {
    const arr = p.node.Annots();
    const out = [];
    for (let i = 0; arr && i < arr.size(); i++) {
      const d = doc.context.lookup(arr.get(i), PDFDict);
      out.push(String(d.get(PDFName.of('Subtype'))).slice(1));
    }
    return out.sort();
  });
}
/** Count clearly blue pixels on the first page's canvas (the rectangle made in another app is blue). */
const bluePixels = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('.pdf-page[data-page="1"] canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 150 && d[i] < 90 && d[i + 1] < 90) n++;
    return n;
  });

try {
  // ------------------------------------------------------------ A. annotations, pages, saving
  const src = fx('annotated5.pdf');
  const P = '/home/u/Annotated report.pdf';
  const page = await open(P, src);
  await page.waitForSelector('.pdf-page[data-page="1"] canvas.ready', { timeout: 20000 });
  await page.waitForSelector('.annot-hl.underline', { timeout: 10000 });
  check('underline from another app is drawn by the viewer', (await page.locator('.annot-hl.underline').count()) === 1);
  await tab(page, 'Comment');
  await page.click('[data-command="reader.comments"]');
  await page.waitForSelector('.reader-comments');
  check('comments panel lists all 5 annotations', (await page.locator('.reader-comment').count()) === 5, String(await page.locator('.reader-comment').count()));
  check('panel shows authors', (await page.locator('.reader-comments').innerText()).includes('Ayesha (other app)'));
  await shot(page, '1-panel');

  // Edit the other app's underline: colour, reply.
  await page.click('.reader-comment:has-text("Underline")');
  await page.waitForSelector('.annot-pop.highlight');
  check('underline opens with its author and comment', (await page.locator('.annot-pop').innerText()).includes('Ayesha (other app)') && (await page.locator('.annot-pop textarea').first().inputValue()) === 'Underlined elsewhere');
  await page.click('.annot-pop .annot-swatch[title="Blue"]');
  await page.fill('.annot-reply-input', 'Fixed now');
  await page.keyboard.press('Enter');
  check('reply added to the thread', (await page.locator('.annot-replies li').count()) === 1);
  const ulColor = await page.locator('.annot-hl.underline').evaluate((e) => getComputedStyle(e).getPropertyValue('--c').trim());
  check('underline re-coloured', ulColor === '#7cc4ff', ulColor);
  await shot(page, '2-underline');
  await page.keyboard.press('Escape');

  // Remove a rectangle drawn in another app (pdf.js draws it, so the page is redrawn without it).
  const blueBefore = await bluePixels(page);
  await page.click('.reader-comment:has-text("Rectangle")');
  await page.waitForSelector('.annot-other-box');
  check('rectangle is outlined when selected', await page.locator('.annot-other-box').isVisible());
  await page.click('.annot-pop button[aria-label="Delete"]');
  await page.waitForTimeout(900);
  const blueAfter = await bluePixels(page);
  check('deleted rectangle disappears from the page', blueBefore > 300 && blueAfter < blueBefore / 10, `${blueBefore} -> ${blueAfter}`);
  check('panel has 4 annotations', (await page.locator('.reader-comment').count()) === 4);

  // Delete pages 2 and 3 with thumbnail multi-select.
  await page.click('.thumb[data-i="1"]');
  await page.click('.thumb[data-i="2"]', { modifiers: ['Control'] });
  check('two pages selected', (await page.locator('.thumbs-selbar').innerText()).includes('2 selected'));
  await shot(page, '3-selected');
  await page.keyboard.press('Delete');
  await page.waitForSelector('.modal');
  check('confirmation names the pages', (await page.locator('.modal').innerText()).includes('pages 2, 3'));
  await modal(page, 'Delete');
  await page.waitForFunction(() => document.querySelectorAll('.thumb').length === 3, null, { timeout: 15000 });
  check('3 pages left', (await page.locator('.thumb').count()) === 3);
  const panel = await page.locator('.reader-comments-list').innerText();
  check('note from page 4 is now on page 2; drawing on page 2 is gone', panel.includes('PAGE 2') && panel.includes('Note on page 4') && !panel.includes('Drawing'), JSON.stringify(panel));
  const renumbered = await page
    .waitForFunction(() => document.querySelector('.pdf-page[data-page="2"] .textLayer')?.textContent.includes('Page 4 heading'), null, { timeout: 10000 })
    .then(() => true, () => false);
  check('page numbering updated (old page 4 is now page 2)', renumbered);

  // Undo, then delete again from the ribbon.
  await page.click('.reader-scroll');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => document.querySelectorAll('.thumb').length === 5, null, { timeout: 15000 });
  check('Ctrl+Z brings the pages back', (await page.locator('.thumb').count()) === 5);
  check('undo restores the drawing', (await page.locator('.reader-comment').count()) === 4 && (await page.locator('.reader-comments-list').innerText()).includes('Drawing'));
  await tab(page, 'Organize');
  await page.click('[data-command="reader.deletePages"]');
  await page.waitForSelector('.modal input');
  await page.fill('.modal input', '2-3');
  await modal(page, 'OK');
  await modal(page, 'Delete');
  await page.waitForFunction(() => document.querySelectorAll('.thumb').length === 3, null, { timeout: 15000 });
  check('ribbon Delete pages with a range', (await page.locator('.thumb').count()) === 3);
  await shot(page, '4-deleted');

  // Save a Copy: original untouched.
  page.saveNames.push('Report copy.pdf');
  await page.click('[data-command="file.saveCopy"]');
  await page.waitForFunction(() => window.__tesseraFiles.has('/memory/Report copy.pdf'), null, { timeout: 15000 });
  const copy = await fileBytes(page, '/memory/Report copy.pdf');
  const orig = await fileBytes(page, P);
  check('original unchanged after Save a Copy', Buffer.from(orig).equals(src));
  const kinds = await annotKinds(copy);
  check('copy: 3 pages, rectangle gone, underline + reply kept, note moved to page 2', kinds.length === 3 && JSON.stringify(kinds) === JSON.stringify([['Highlight', 'Text', 'Underline'], ['Text'], []]), JSON.stringify(kinds));
  const cdoc = await PDFDocument.load(new Uint8Array(copy));
  const annots = cdoc.getPages()[0].node.Annots();
  let ul, reply;
  for (let i = 0; i < annots.size(); i++) {
    const d = cdoc.context.lookup(annots.get(i), PDFDict);
    const st = String(d.get(PDFName.of('Subtype')));
    if (st === '/Underline') ul = d;
    if (st === '/Text') reply = d;
  }
  check('copy: underline keeps author, gets new colour', ul.lookup(PDFName.of('T')).decodeText() === 'Ayesha (other app)' && ul.lookup(PDFName.of('C')).asArray().map((n) => n.asNumber().toFixed(2)).join() === '0.49,0.77,1.00');
  check('copy: reply points at the underline', reply.lookup(PDFName.of('IRT')) === ul);
  check('copy: no size bloat (fixture pages are tiny; page removal shrinking is unit-tested)', copy.length < src.length * 1.2, `${copy.length} vs ${src.length}`);
  check('tab still has unsaved changes after a copy', (await page.locator('.titlebar').innerText()).includes('Edited'));

  // Save over the original: warns about the deleted pages first.
  await page.keyboard.press('Control+s');
  await page.waitForSelector('.modal');
  check('Save warns before removing pages from the original', (await page.locator('.modal').innerText()).includes('removed from the file'));
  await shot(page, '5-overwrite');
  await modal(page, 'Replace');
  await page.waitForFunction((p) => window.__tesseraFiles.get(p).data.length !== 3706, P, { timeout: 15000 });
  const saved = await fileBytes(page, P);
  check('original now has 3 pages', (await PDFDocument.load(new Uint8Array(saved))).getPageCount() === 3);
  check('no unsaved changes after Save', !(await page.locator('.titlebar').innerText()).includes('Edited'));
  // Saving again without changes must not grow the file.
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(1200);
  const again = await fileBytes(page, P);
  check('saving twice does not grow the file', Math.abs(again.length - saved.length) < 64, `${saved.length} -> ${again.length}`);
  check('undo is cleared after saving', await page.locator('[data-command="reader.undoPages"]').isDisabled());

  // Remove highlights, then the unsaved-changes warning on close.
  await tab(page, 'Comment');
  await page.click('[data-command="reader.removeHighlights"]');
  await modal(page, 'Remove');
  check('Remove highlights leaves notes', (await page.locator('.annot-hl').count()) === 0 && (await page.locator('.reader-comment').count()) === 1);
  await page.click('.doc-tab.active .doc-tab-close, .doc-tab[aria-selected="true"] button[aria-label^="Close"]');
  await page.waitForSelector('.modal');
  check('closing asks to save changes', (await page.locator('.modal').innerText()).includes('save your changes'));
  await modal(page, 'Cancel');
  check('no errors (A)', !page.errors.length, page.errors.join(' | '));
  await page.close();

  // ------------------------------------------------------------ B. open password
  const L = '/home/u/Locked open.pdf';
  const pb = await open(L, fx('locked-open.pdf'));
  await pb.waitForSelector('.modal input[type="password"]', { timeout: 15000 });
  await pb.fill('.modal input', 'open123');
  await modal(pb, 'Open');
  await pb.waitForSelector('.reader-protected', { timeout: 15000 });
  check('protected notice shows the open password', (await pb.locator('.reader-protected').innerText()).includes('opened with a password'));
  await shot(pb, '6-protected');
  await pb.click('.reader-protected button:has-text("Unlock")');
  await pb.waitForSelector('.modal');
  check('unlock asks to confirm removing the password', (await pb.locator('.modal').innerText()).includes('Remove the password'));
  await modal(pb, 'Unlock');
  await pb.waitForSelector('.reader-protected', { state: 'detached', timeout: 20000 });
  await pb.waitForSelector('.annot-hl.underline', { timeout: 10000 });
  check('unlocked PDF can be annotated (annotations editable)', (await pb.locator('.annot-hl').count()) === 2);
  pb.saveNames.push('Unlocked.pdf');
  await pb.click('.ribbon-tab:has-text("Organize")');
  await pb.click('[data-command="file.saveCopy"]');
  await pb.waitForFunction(() => window.__tesseraFiles.has('/memory/Unlocked.pdf'), null, { timeout: 15000 });
  const un = await fileBytes(pb, '/memory/Unlocked.pdf');
  let opened = false;
  try {
    opened = (await PDFDocument.load(new Uint8Array(un))).getPageCount() === 5;
  } catch {}
  check('unlocked copy opens without a password', opened && !Buffer.from(un).toString('latin1').includes('/Encrypt'));
  check('locked original unchanged', Buffer.from(await fileBytes(pb, L)).equals(fx('locked-open.pdf')));
  check('no errors (B)', !pb.errors.length, pb.errors.join(' | '));
  await pb.close();

  // ------------------------------------------------------------ C. restrictions (permissions password)
  const R = '/home/u/Restricted.pdf';
  const pc = await open(R, fx('locked-restricted.pdf'));
  await pc.waitForSelector('.reader-protected', { timeout: 15000 });
  check('restricted PDF opens without a password', (await pc.locator('.reader-protected').innerText()).includes('restricted by its author'));
  await pc.click('.reader-protected button:has-text("Unlock")');
  await pc.waitForSelector('.modal input[type="password"]', { timeout: 15000 });
  check('asks for the permissions password and names the restrictions', /permissions password/.test(await pc.locator('.modal').innerText()) && /printing/.test(await pc.locator('.modal').innerText()));
  await pc.fill('.modal input', 'wrong');
  await pc.click('.modal button:has-text("Unlock")');
  await pc.waitForFunction(() => document.querySelector('.modal')?.innerText.includes('not the permissions password'), null, { timeout: 15000 });
  check('wrong permissions password is refused', true);
  await shot(pc, '7-owner');
  await pc.fill('.modal input', 'owner456');
  await modal(pc, 'Unlock');
  await pc.waitForSelector('.reader-protected', { state: 'detached', timeout: 20000 });
  await pc.waitForSelector('.annot-hl.underline', { timeout: 10000 });
  check('restrictions removed with the permissions password', true);
  // Cancelling on the restricted file stays read-only (checked through a fresh open).
  check('no errors (C)', !pc.errors.length, pc.errors.join(' | '));
  await pc.close();

  const pd = await open(R, fx('locked-restricted.pdf'));
  await pd.waitForSelector('.reader-protected', { timeout: 15000 });
  await pd.click('.reader-protected button:has-text("Unlock")');
  await pd.waitForSelector('.modal input[type="password"]');
  await modal(pd, 'Cancel');
  await pd.click('.thumb[data-i="1"]');
  await pd.keyboard.press('Delete');
  await pd.waitForTimeout(600);
  check('without the password, pages cannot be deleted', (await pd.locator('.thumb').count()) === 5 && (await pd.locator('.toast').allInnerTexts()).join(' ').includes('protected'));
  await pd.close();
} catch (e) {
  console.log('FAIL exception', e);
  ok = false;
} finally {
  await browser.close();
  process.kill(-server.pid);
}
console.log(ok ? 'ALL PASS' : 'SOME FAILED');
process.exit(ok ? 0 : 1);
