// Exploratory QA for Grid: edge cases. Logs observed vs expected; does not stop on mismatch.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const shots = process.argv[2];
const PORT = 4182;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((res) => server.stdout.on('data', (d) => d.toString().includes('Local') && res()));
const browser = await playwright.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const k = page.keyboard;
let fails = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'BUG '} ${name}: got ${JSON.stringify(got)}${ok ? '' : ` want ${JSON.stringify(want)}`}`);
};
const fx = () => page.inputValue('.fx-input');
const goto = async (ref) => {
  await page.fill('.name-box', ref); await page.press('.name-box', 'Enter');
  try { await page.waitForFunction(() => document.activeElement?.classList.contains('grid-ime'), null, { timeout: 3000 }); }
  catch (e) {
    const info = await page.evaluate(() => ({ active: document.activeElement?.outerHTML.slice(0, 160), box: document.querySelector('.name-box')?.value, editing: !!document.querySelector('.grid-editor'), modal: !!document.querySelector('.modal'), toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent) }));
    console.log('FOCUS LOST at goto', ref, JSON.stringify(info));
    await page.screenshot({ path: `${shots}/focus-lost.png` });
    throw e;
  }
};
const put = async (ref, text) => { await goto(ref); await k.type(text); await k.press('Enter'); };
const shown = async (ref) => {
  await goto(ref);
  await page.evaluate(() => navigator.clipboard.writeText('__none__'));
  await k.press('Control+c');
  await page.waitForTimeout(80);
  await k.press('Escape');
  return (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r?\n$/, '');
};
try {
  await page.goto(`http://localhost:${PORT}/`);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForSelector('.home-greeting');
  await page.click('text=Blank workbook');
  await page.waitForFunction(() => document.activeElement?.classList.contains('grid-ime'));

  await put('A1', '=1/0'); check('divide by zero', await shown('A1'), '#DIV/0!');
  await put('A2', '=FOO(1)'); check('unknown function', await shown('A2'), '#NAME?');
  await put('A3', '=A3+1'); check('circular reference shows an error', (await shown('A3')).startsWith('#'), true);
  await put('A4', "'=not a formula"); check('apostrophe keeps text', await shown('A4'), '=not a formula');
  await put('A5', '0123'); check('0123 typed becomes number', await shown('A5'), '123');
  await put('A6', "'0123"); check("'0123 keeps leading zero", await shown('A6'), '0123');
  await put('A7', '=0.1+0.2'); check('0.1+0.2', await shown('A7'), '0.3');
  await put('A8', '12/25/2026'); await put('B8', '=A8+1'); check('date + 1 keeps date format', await shown('B8'), '12/26/2026');
  await put('A9', '25%'); check('percent input', await shown('A9'), '25%');
  await put('A10', '$1,234.50'); await put('B10', '=A10*2'); check('currency math', (await shown('B10')).replace(/\s/g, ''), '$2,469.00');
  await put('A11', '=SUM(A9:A10)'); check('SUM', await shown('A11'), '1234.75');
  await put('A12', '=TEXT(A8,"yyyy-mm-dd")'); check('TEXT date', await shown('A12'), '2026-12-25');
  await put('A13', '=IF(A9>0.2,"big","small")'); check('IF', await shown('A13'), 'big');
  await put('A14', '=VLOOKUP(2,{1,"a";2,"b"},2,FALSE)'); check('VLOOKUP array', await shown('A14'), 'b');
  await put('A15', '=XLOOKUP(2,{1;2},{"x";"y"})'); check('XLOOKUP', await shown('A15'), 'y');
  await put('A16', '=sum(1,2)'); await goto('A16'); check('lowercase function name is upper-cased', await fx(), '=SUM(1,2)');
  await put('A17', '=ROUND(2.675,2)'); check('ROUND', await shown('A17'), '2.68');
  await put('A18', '=CONCAT("a","b")'); check('CONCAT', await shown('A18'), 'ab');
  await put('A19', '1e20'); check('big number', await shown('A19'), '1E+20');
  await put('A20', '=TODAY()-TODAY()'); check('TODAY', await shown('A20'), '0');

  // insert a row above row 1: formulas shift
  await put('C1', '5'); await put('C2', '=C1*2');
  await goto('C1');
  await page.click('[data-command="grid.insertRows"]').catch(async () => { await page.click('.ribbon-tab:has-text("Insert")'); await page.click('[data-command="grid.insertRows"]'); });
  await page.click('.ribbon-tab:has-text("Home")').catch(() => {});
  await goto('C3'); check('insert row shifts references', await fx(), '=C2*2');
  check('value after insert row', await shown('C3'), '10');
  await k.press('Control+z');
  await goto('C2'); check('undo insert row', await fx(), '=C1*2');

  // sort + undo
  await put('E1', 'Name'); await put('E2', 'b'); await put('E3', 'c'); await put('E4', 'a');
  await goto('E2'); await page.click('.ribbon-tab:has-text("Data")'); await page.click('[data-command="grid.sortAsc"]');
  check('sort A-Z', [await shown('E2'), await shown('E3'), await shown('E4')], ['a', 'b', 'c']);
  await k.press('Control+z');
  check('undo sort', [await shown('E2'), await shown('E3'), await shown('E4')], ['b', 'c', 'a']);
  check('sort keeps header', await shown('E1'), 'Name');

  // external paste: multi-line TSV with quotes
  await page.evaluate(() => navigator.clipboard.writeText('x\ty\n1\t"two\nlines"\n3\t4'));
  await goto('G1'); await k.press('Control+v'); await page.waitForTimeout(200);
  check('paste TSV top-left', await shown('G1'), 'x');
  check('paste TSV quoted newline cell', await shown('H2'), '"two\nlines"');
  check('paste TSV last row', await shown('H3'), '4');

  // delete a referenced sheet -> #REF!
  await page.click('.sheet-add'); await page.waitForFunction(() => document.activeElement?.classList.contains('grid-ime'));
  await put('A1', '42');
  await page.click('.sheet-tab:has-text("Sheet1")'); await page.waitForFunction(() => document.activeElement?.classList.contains('grid-ime'));
  await put('J1', '=Sheet2!A1'); check('cross-sheet', await shown('J1'), '42');
  await page.click('.sheet-tab:has-text("Sheet2")', { button: 'right' });
  await page.click('.menu-item:has-text("Delete")');
  const dlg = await page.locator('.modal').count();
  if (dlg) await page.click('.modal .btn-primary, .modal .btn-danger');
  await page.waitForTimeout(300);
  check('deleting referenced sheet gives #REF!', await shown('J1'), '#REF!');

  // big paste performance
  const big = Array.from({ length: 5000 }, (_, i) => `${i}\t=A${i + 1}*2\tlabel ${i}`).join('\n');
  await page.evaluate((t) => navigator.clipboard.writeText(t), big);
  await goto('L1');
  const t0 = Date.now(); await k.press('Control+v'); await page.waitForTimeout(50);
  await goto('L5000'); const ms = Date.now() - t0;
  console.log(`info paste 5000x3 + navigate took ${ms} ms`);
  check('big paste last row', await shown('N5000'), 'label 4999');
  const t1 = Date.now();
  for (let i = 0; i < 10; i++) await k.press('PageUp');
  console.log(`info 10x PageUp took ${Date.now() - t1} ms`);

  // filter then copy: copies only visible rows?
  await put('P1', 'h'); await put('P2', '1'); await put('P3', '2'); await put('P4', '1');
  await goto('P1'); await page.click('.ribbon-tab:has-text("Data")'); await page.click('[data-command="grid.filter"]');
  await page.screenshot({ path: `${shots}/grid-filter.png` });

  // CSV round trip with quotes/commas
  await page.evaluate(() => navigator.clipboard.writeText('a,b\tsay "hi"\n'));
  await goto('R1'); await k.press('Control+v'); await page.waitForTimeout(100);

  // save as CSV and inspect bytes
  page.once('dialog', (d) => d.accept('qa.csv'));
  await page.click('.ribbon-tab:has-text("File"), [data-command="file.backstage"]').catch(() => {});
  await k.press('Escape');
  await k.press('Control+Shift+s');
  await page.waitForTimeout(1500);
  const csv = await page.evaluate(() => { const f = window.__tesseraMemory.files.get('/memory/qa.csv'); return f ? new TextDecoder().decode(f.data) : null; });
  console.log('info saved csv first line:', JSON.stringify(csv?.split('\n')[0]));
  console.log('info toasts:', JSON.stringify(await page.locator('.toast').allInnerTexts()));
  await page.screenshot({ path: `${shots}/grid-qa.png` });
} catch (e) {
  fails++;
  console.log('FAILED', e.message.split('\n')[0]);
  await page.screenshot({ path: `${shots}/grid-fail.png` });
} finally {
  console.log('errors', JSON.stringify(errors), 'mismatches', fails);
  await browser.close();
  process.kill(-server.pid);
}
