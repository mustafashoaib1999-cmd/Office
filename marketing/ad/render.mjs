// Renders video.html to frames and encodes an MP4 with ffmpeg.
// Usage: node render.mjs [out.mp4] [--stills t1,t2,...]
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(new URL(import.meta.url).pathname);
const args = process.argv.slice(2);
const stillsArg = args.indexOf('--stills');
const FPS = 30;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
await page.goto('file://' + path.join(here, 'video.html'));
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);
const D = await page.evaluate(() => window.DURATION);
if (stillsArg >= 0) {
  for (const t of args[stillsArg + 1].split(',').map(Number)) {
    await page.evaluate((t) => window.render(t), t);
    await page.screenshot({ path: path.join(here, `still-${t}.png`) });
  }
} else {
  const out = path.resolve(args[0] || path.join(here, 'qalam-office-ad.mp4'));
  const dir = path.join(here, 'frames');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  const n = Math.round(D * FPS);
  for (let i = 0; i < n; i++) {
    await page.evaluate((t) => window.render(t), i / FPS);
    await page.screenshot({ path: path.join(dir, String(i).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 93 });
  }
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%05d.jpg'),
    '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100', '-shortest',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    '-c:a', 'aac', '-b:a', '128k', out]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('wrote', out);
}
await browser.close();
