import {
  ZoomIn, ZoomOut, Scan, MoveHorizontal, RectangleVertical, RotateCw, RotateCcw, ChevronsUp, ChevronUp, ChevronDown, ChevronsDown, Hash, Search,
  PanelLeft, Printer, Info, Copy,
} from 'lucide-react';
import { registerCommands, type Command } from '../../services/commands';
import { promptDialog, showDialog, toast, errorMessage } from '../../state/ui';
import { formatBytes } from '../../core/path';
import { CSS_PER_PT, activeReaderDoc, goToPage, stepZoom, useReader, viewOf, type ReaderDoc, type ReaderView } from './session';

const D = () => activeReaderDoc();
const V = (): ReaderView | undefined => {
  const d = D();
  return d ? viewOf(d.id) : undefined;
};
const patch = (p: Partial<ReaderView> | ((v: ReaderView) => Partial<ReaderView>)) => {
  const d = D();
  if (d) useReader.getState().patch(d.id, p);
};

function cmd(id: string, label: string, icon: Command['icon'], run: (d: ReaderDoc, v: ReaderView) => unknown, extra: Partial<Command> = {}): Command {
  return {
    id,
    label,
    icon,
    category: 'PDF',
    modules: ['reader'],
    enabled: () => !!D(),
    run: () => {
      const d = D();
      const v = V();
      if (!d || !v) return;
      try {
        return run(d, v);
      } catch (e) {
        toast('warning', label.replace(/…$/, ''), errorMessage(e));
      }
    },
    ...extra,
  };
}

const rotate = (by: number) => patch((v) => ({ rotation: (v.rotation + by + 360) % 360 }));

let printing = false;

/**
 * Print by rendering each page to an image at 150 dpi: the WebView cannot print a PDF directly,
 * and images keep the exact page appearance.
 */
async function printPdf(d: ReaderDoc): Promise<void> {
  if (printing) return;
  const n = d.sizes.length;
  if (n > 300) {
    const r = await showDialog({
      title: 'Print a long PDF?',
      message: `This PDF has ${n} pages. Preparing them for printing can take a while and use a lot of memory.`,
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Print', value: 'ok', primary: true },
      ],
    });
    if (r.button !== 'ok') return;
  }
  printing = true;
  const urls: string[] = [];
  const host = document.createElement('div');
  host.id = 'reader-print';
  host.className = 'reader-print';
  const style = document.createElement('style');
  try {
    toast('info', 'Preparing to print…', n > 20 ? `${n} pages` : undefined);
    const DPI = 150;
    for (let i = 1; i <= n; i++) {
      const page = await d.pdf.getPage(i);
      const vp = page.getViewport({ scale: DPI / 72 });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.92));
      c.width = c.height = 0;
      if (!blob) throw new Error(`Page ${i} could not be prepared`);
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      // Physical size: CSS px at 100% are 1/96 inch.
      img.style.width = `${d.sizes[i - 1].w / 96}in`;
      img.style.height = `${d.sizes[i - 1].h / 96}in`;
      host.appendChild(img);
    }
    const first = d.sizes[0];
    style.textContent = `@media print { @page { size: ${first.w / 96}in ${first.h / 96}in; margin: 0; } }`;
    document.head.appendChild(style);
    document.body.appendChild(host);
    document.body.classList.add('printing-reader');
    await Promise.all([...host.querySelectorAll('img')].map((im) => im.decode().catch(() => {})));
    window.print();
  } catch (e) {
    toast('error', 'Could not print', errorMessage(e));
  } finally {
    // window.print() blocks until the dialog closes in desktop WebViews; clean up afterwards.
    setTimeout(() => {
      document.body.classList.remove('printing-reader');
      host.remove();
      style.remove();
      urls.forEach((u) => URL.revokeObjectURL(u));
      printing = false;
    }, 1000);
  }
}

async function showProperties(d: ReaderDoc) {
  let info: Record<string, unknown> = {};
  try {
    info = ((await d.pdf.getMetadata()).info ?? {}) as Record<string, unknown>;
  } catch {
    /* no metadata */
  }
  const str = (k: string) => (typeof info[k] === 'string' && (info[k] as string).trim() ? (info[k] as string).trim() : '—');
  const date = (k: string) => {
    const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(String(info[k] ?? ''));
    if (!m) return '—';
    const dt = new Date(+m[1], +(m[2] ?? 1) - 1, +(m[3] ?? 1), +(m[4] ?? 0), +(m[5] ?? 0));
    return dt.toLocaleString();
  };
  const s = d.sizes[0];
  const inch = (px: number) => (px / 96).toFixed(2);
  const rows: [string, string][] = [
    ['Title', str('Title')],
    ['Author', str('Author')],
    ['Subject', str('Subject')],
    ['Created by', str('Creator')],
    ['PDF producer', str('Producer')],
    ['Created', date('CreationDate')],
    ['Modified', date('ModDate')],
    ['Pages', String(d.sizes.length)],
    ['Page size', s ? `${inch(s.w)} × ${inch(s.h)} in (${Math.round((s.w / 96) * 25.4)} × ${Math.round((s.h / 96) * 25.4)} mm)` : '—'],
    ['PDF version', typeof info.PDFFormatVersion === 'string' ? info.PDFFormatVersion : '—'],
    ['File size', formatBytes(d.bytes.length)],
  ];
  await showDialog({
    title: 'Document properties',
    message: (
      <table className="props-table">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <th>{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ),
    buttons: [{ label: 'Close', value: 'ok', primary: true }],
  });
}

export function registerReaderCommands(): () => void {
  const cmds: Command[] = [
    cmd('reader.zoomIn', 'Zoom in', ZoomIn, (_d, v) => patch({ zoom: stepZoom(v.zoom, 1), fit: null }), { shortcut: 'Ctrl+=', altShortcuts: ['Ctrl+Shift+=', 'Ctrl++'] }),
    cmd('reader.zoomOut', 'Zoom out', ZoomOut, (_d, v) => patch({ zoom: stepZoom(v.zoom, -1), fit: null }), { shortcut: 'Ctrl+-' }),
    cmd('reader.actualSize', 'Actual size', Scan, () => patch({ zoom: 1, fit: null }), { shortcut: 'Ctrl+0', description: 'Show the page at 100%' }),
    cmd('reader.fitWidth', 'Fit width', MoveHorizontal, () => patch({ fit: 'width' }), { active: () => V()?.fit === 'width', shortcut: 'Ctrl+2' }),
    cmd('reader.fitPage', 'Fit page', RectangleVertical, () => patch({ fit: 'page' }), { active: () => V()?.fit === 'page', shortcut: 'Ctrl+1' }),
    cmd('reader.rotateCw', 'Rotate right', RotateCw, () => rotate(90), { shortcut: 'Ctrl+Shift+=', globalShortcut: false, description: 'Rotate the view clockwise (the file is not changed)' }),
    cmd('reader.rotateCcw', 'Rotate left', RotateCcw, () => rotate(-90), { description: 'Rotate the view anticlockwise (the file is not changed)' }),
    cmd('reader.firstPage', 'First page', ChevronsUp, (d) => goToPage(d.id, 0), { enabled: () => !!V() && V()!.page > 0 }),
    cmd('reader.prevPage', 'Previous page', ChevronUp, (d, v) => goToPage(d.id, v.page - 1), { enabled: () => !!V() && V()!.page > 0 }),
    cmd('reader.nextPage', 'Next page', ChevronDown, (d, v) => goToPage(d.id, v.page + 1), { enabled: () => !!D() && V()!.page < D()!.sizes.length - 1 }),
    cmd('reader.lastPage', 'Last page', ChevronsDown, (d) => goToPage(d.id, d.sizes.length - 1), { enabled: () => !!D() && V()!.page < D()!.sizes.length - 1 }),
    cmd(
      'reader.goToPage',
      'Go to page…',
      Hash,
      async (d, v) => {
        const r = await promptDialog('Go to page', `Page number (1–${d.sizes.length})`, String(v.page + 1));
        if (r === null) return;
        const p = parseInt(r, 10);
        if (!(p >= 1 && p <= d.sizes.length)) return toast('info', 'No such page', `This PDF has pages 1 to ${d.sizes.length}.`);
        goToPage(d.id, p - 1);
      },
      { shortcut: 'Ctrl+G' },
    ),
    cmd('reader.find', 'Find', Search, () => patch((v) => ({ find: { ...v.find, open: true } })), { shortcut: 'Ctrl+F', description: 'Search the text of the PDF' }),
    cmd('reader.thumbnails', 'Page thumbnails', PanelLeft, () => patch((v) => ({ thumbs: !v.thumbs })), { active: () => !!V()?.thumbs }),
    cmd(
      'reader.copy',
      'Copy',
      Copy,
      async () => {
        const t = window.getSelection()?.toString() ?? '';
        if (!t) return toast('info', 'Nothing selected', 'Drag across text on a page to select it.');
        await navigator.clipboard.writeText(t);
      },
      { globalShortcut: false, shortcut: 'Ctrl+C' },
    ),
    cmd('reader.print', 'Print…', Printer, (d) => printPdf(d), { description: 'Print the PDF using the system print dialog' }),
    cmd('reader.properties', 'Document properties', Info, (d) => showProperties(d)),
  ];
  return registerCommands(cmds);
}

export { CSS_PER_PT };
