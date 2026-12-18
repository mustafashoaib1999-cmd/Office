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
let D = await page.evaluate(() => window.DURATION);
// Optional time warp (--warp timeline.json): [[realStart, designStart], ...] stretches scenes to fit a voice-over.
const warpArg = args.indexOf('--warp');
const warp = warpArg >= 0 ? JSON.parse(fs.readFileSync(args[warpArg + 1], 'utf8')) : null;
if (warp) D = warp.at(-1)[0];
const design = (t) => {
  if (!warp) return t;
  for (let i = 1; i < warp.length; i++) {
    const [r0, d0] = warp[i - 1], [r1, d1] = warp[i];
    if (t <= r1) return d0 + ((t - r0) / (r1 - r0)) * (d1 - d0);
  }
  return warp.at(-1)[1];
};
if (stillsArg >= 0) {
  for (const t of args[stillsArg + 1].split(',').map(Number)) {
    await page.evaluate((t) => window.render(t), t);
    await page.screenshot({ path: path.join(here, `still-${t}.png`) });
  }
} else {
  const out = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : path.join(here, 'qalam-office-ad.mp4'));
  const dir = path.join(here, 'frames');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  const n = Math.round(D * FPS);
  for (let i = 0; i < n; i++) {
    await page.evaluate((t) => window.render(t), design(i / FPS));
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
