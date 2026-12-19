import type { ModuleAdapter } from '../../services/adapters';
import { toast } from '../../state/ui';
import { readPptx, type ReadResult } from './pptx/read';
import { writePptx } from './pptx/write';
import { blankPptx } from './pptx/template';
import { slideFromLayout } from './ops';
import type { Theme } from './model';
import { createDoc, disposeDoc, getDoc, useSlides } from './store';
import { focusArea } from './Canvas';

/** Documents still being prepared (new presentations are built from the template asynchronously). */
const pending = new Map<string, Promise<void>>();
let template: Promise<Uint8Array> | null = null;
const templateBytes = () => (template ??= blankPptx());

/** Start building the template early so “New presentation” is instant. */
export function warmSlides() {
  void templateBytes();
}

let nextTheme: Theme | undefined;
/** Theme for the next new presentation (from the Slides start screen). */
export function setNextTheme(t: Theme | undefined) {
  nextTheme = t;
}

export async function newPresentation(theme?: Theme): Promise<ReadResult> {
  const r = await readPptx(theme ? await blankPptx({ theme }) : await templateBytes());
  const title = r.pres.layouts.find((l) => l.type === 'title') ?? r.pres.layouts[0];
  r.pres.slides.push(slideFromLayout(r.pres, title));
  return r;
}

async function ready(id: string) {
  await pending.get(id);
  const d = getDoc(id);
  if (!d) throw new Error('Presentation is not loaded');
  return d;
}

function track(id: string, p: Promise<void>) {
  const q = p.finally(() => pending.delete(id));
  pending.set(id, q);
  return q;
}

export const slidesAdapter: ModuleAdapter = {
  kind: 'slides',
  defaultFormat: 'pptx',
  createBlank(id) {
    const theme = nextTheme;
    nextTheme = undefined;
    void track(
      id,
      newPresentation(theme)
        .then((r) => createDoc(id, r.pres, r.media, r.pkg))
        .catch((e) => {
          console.error(e);
          toast('error', 'Could not create the presentation', String(e));
        }),
    );
  },
  async load(id, data, format) {
    if (format !== 'pptx') throw new Error(`Slides cannot read .${format} files. Save it as .pptx first.`);
    await track(
      id,
      (async () => {
        const r = await readPptx(data);
        createDoc(id, r.pres, r.media, r.pkg);
        if (r.pres.unsupported.length) {
          const list = r.pres.unsupported;
          toast(
            'warning',
            'Some content is kept but not editable here',
            `${list.slice(0, 4).join(', ')}${list.length > 4 ? ` and ${list.length - 4} more` : ''}. They stay in the file when you save. See the note above the slide.`,
          );
        }
      })(),
    );
  },
  async serialize(id, format) {
    if (format !== 'pptx') throw new Error(`Slides cannot write .${format} files. Use .pptx or Export to PDF.`);
    const d = await ready(id);
    return writePptx(d.pres, d.media, d.pkg);
  },
  async snapshot(id) {
    const d = await ready(id);
    return { format: 'pptx', data: await writePptx(d.pres, d.media, d.pkg) };
  },
  dispose(id) {
    pending.delete(id);
    disposeDoc(id);
    const st = useSlides.getState();
    if (st.preview?.id === id) st.set({ preview: null });
  },
  focus() {
    focusArea.current = 'canvas';
    setTimeout(() => (document.querySelector('.sl-canvas') as HTMLElement | null)?.focus({ preventScroll: true }), 0);
  },
};
