// The blank presentation copied by the right-click "New > Presentation" entries (Windows installer,
// Linux templates folder). Regenerate it with: GEN_TEMPLATE=1 npx vitest run shippedTemplate
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { enableMapSet } from 'immer';
import { readPptx } from './read';
import { writePptx } from './write';
import { blankPptx } from './template';
import { slideFromLayout } from '../ops';

enableMapSet();
const file = join(__dirname, '../../../../src-tauri/templates/New Presentation.pptx');

describe('shipped New Presentation template', () => {
  it('is a one-slide presentation with a title slide', async () => {
    if (process.env.GEN_TEMPLATE || !existsSync(file)) {
      const r = await readPptx(await blankPptx());
      r.pres.slides.push(slideFromLayout(r.pres, r.pres.layouts.find((l) => l.type === 'title')));
      writeFileSync(file, await writePptx(r.pres, r.media, r.pkg));
    }
    const r = await readPptx(new Uint8Array(readFileSync(file)));
    expect(r.pres.slides).toHaveLength(1);
    expect(r.pres.layouts.find((l) => l.id === r.pres.slides[0].layout)?.type).toBe('title');
    expect(r.pres.w).toBe(960);
    expect(r.pres.unsupported).toEqual([]);
  });
});
