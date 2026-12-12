import { useState } from 'react';
import {
  Search, Replace, Paintbrush, MoveVertical, SquareDashed, Droplets, Omega, PanelTop, PanelBottom, Hash, FileDown, Columns2, ListTree,
} from 'lucide-react';
import type { Editor } from '@tiptap/core';
import type { Command } from '../../services/commands';
import { activeEditor } from './registry';
import { useDocsView } from './viewState';
import { showDialog, toast } from '../../state/ui';
import { copyFormat } from './formatPainter';
import { bumpTick } from '../../state/tick';
import { editHeaderFooter, updateHeaderFooter } from './HeaderFooter';
import { getPage, setPage } from './pageSetup';
import { useWorkspace } from '../../state/workspace';
import { runCommand } from '../../services/commands';

const ed = () => activeEditor();
const editable = () => !!ed()?.isEditable;
const docId = () => useWorkspace.getState().activeByKind.docs;

function cmd(id: string, label: string, icon: Command['icon'], run: (e: Editor) => unknown, extra: Partial<Command> = {}): Command {
  return { id, label, icon, category: 'Docs', modules: ['docs'], enabled: editable, run: () => { const e = ed(); if (e) run(e); }, ...extra };
}

/** Attributes of the paragraph/heading blocks in the selection. */
function blocksInSelection(e: Editor): { pos: number; attrs: Record<string, unknown> }[] {
  const out: { pos: number; attrs: Record<string, unknown> }[] = [];
  const { from, to } = e.state.selection;
  e.state.doc.nodesBetween(from, to, (n, pos) => {
    if (n.type.name === 'paragraph' || n.type.name === 'heading') {
      out.push({ pos, attrs: n.attrs });
      return false;
    }
    return true;
  });
  return out;
}

export function setParaAttrs(e: Editor, patch: (a: Record<string, unknown>) => Record<string, unknown>) {
  const tr = e.state.tr;
  for (const b of blocksInSelection(e)) tr.setNodeMarkup(b.pos, undefined, { ...b.attrs, ...patch(b.attrs) });
  e.view.dispatch(tr);
  e.commands.focus();
}

const INDENT_STEP = 48; // 0.5 inch

/** Increase/decrease indent: list items nest; other paragraphs move by half an inch. */
export function indentBy(e: Editor, dir: 1 | -1) {
  if (e.isActive('listItem')) {
    if (dir === 1) e.chain().focus().sinkListItem('listItem').run();
    else e.chain().focus().liftListItem('listItem').run();
    return;
  }
  setParaAttrs(e, (a) => {
    const v = Math.max(0, ((a.indentLeft as number) || 0) + dir * INDENT_STEP);
    return { indentLeft: v || null };
  });
}

// ---------------------------------------------------------------- paragraph dialog

interface ParaForm {
  indentLeft: string;
  indentRight: string;
  special: 'none' | 'first' | 'hanging';
  by: string;
  before: string;
  after: string;
  line: string;
}

const inch = (px: unknown) => (typeof px === 'number' && px ? (px / 96).toFixed(2).replace(/\.?0+$/, '') : '0');

function ParagraphForm({ init, onChange }: { init: ParaForm; onChange: (f: ParaForm) => void }) {
  const [f, setF] = useState(init);
  const up = (p: Partial<ParaForm>) => {
    const n = { ...f, ...p };
    setF(n);
    onChange(n);
  };
  const field = (label: string, key: keyof ParaForm, unit: string) => (
    <label className="pf-field">
      <span>{label}</span>
      <span className="pf-input">
        <input className="input" type="number" step="0.1" min="0" value={f[key]} onChange={(e) => up({ [key]: e.target.value } as Partial<ParaForm>)} aria-label={label} />
        <em>{unit}</em>
      </span>
    </label>
  );
  return (
    <div className="para-form">
      <h3>Indentation</h3>
      <div className="pf-grid">
        {field('Left', 'indentLeft', 'in')}
        {field('Right', 'indentRight', 'in')}
        <label className="pf-field">
          <span>Special</span>
          <select className="input" value={f.special} onChange={(e) => up({ special: e.target.value as ParaForm['special'] })} aria-label="Special indent">
            <option value="none">(none)</option>
            <option value="first">First line</option>
            <option value="hanging">Hanging</option>
          </select>
        </label>
        {f.special !== 'none' && field('By', 'by', 'in')}
      </div>
      <h3>Spacing</h3>
      <div className="pf-grid">
        {field('Before', 'before', 'pt')}
        {field('After', 'after', 'pt')}
        <label className="pf-field">
          <span>Line spacing</span>
          <select className="input" value={f.line} onChange={(e) => up({ line: e.target.value })} aria-label="Line spacing">
            {['', '1', '1.15', '1.5', '2', '2.5', '3'].map((v) => (
              <option key={v} value={v}>
                {v === '' ? 'Default' : v === '1' ? 'Single' : v === '2' ? 'Double' : `${v} lines`}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

async function paragraphDialog(e: Editor) {
  const first = blocksInSelection(e)[0]?.attrs ?? {};
  const fl = (first.firstLine as number) || 0;
  let form: ParaForm = {
    indentLeft: inch(first.indentLeft),
    indentRight: inch(first.indentRight),
    special: fl > 0 ? 'first' : fl < 0 ? 'hanging' : 'none',
    by: inch(Math.abs(fl)) === '0' ? '0.5' : inch(Math.abs(fl)),
    before: first.spaceBefore != null ? String(first.spaceBefore) : '0',
    after: first.spaceAfter != null ? String(first.spaceAfter) : '8',
    line: (first.lineHeight as string) ?? '',
  };
  const r = await showDialog({
    title: 'Paragraph',
    message: <ParagraphForm init={form} onChange={(f) => (form = f)} />,
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'OK', value: 'ok', primary: true },
    ],
  });
  if (r.button !== 'ok') return;
  const px = (v: string) => {
    const n = parseFloat(v);
    return isFinite(n) && n > 0 ? Math.round(n * 96) : null;
  };
  const pt = (v: string) => {
    const n = parseFloat(v);
    return isFinite(n) && n >= 0 ? n : null;
  };
  const by = px(form.by);
  setParaAttrs(e, () => ({
    indentLeft: px(form.indentLeft),
    indentRight: px(form.indentRight),
    firstLine: form.special === 'none' || !by ? null : form.special === 'first' ? by : -by,
    spaceBefore: pt(form.before),
    spaceAfter: pt(form.after),
    lineHeight: form.line || null,
  }));
}

// ---------------------------------------------------------------- symbols

export const SYMBOLS = '© ® ™ § ¶ † ‡ • … – — ‘ ’ “ ” « » ¿ ¡ € £ ¥ ¢ $ ° ± × ÷ ≈ ≠ ≤ ≥ ∞ √ ∑ ∏ ∫ ∂ ∆ π µ Ω α β γ δ θ λ σ φ ω ½ ¼ ¾ ⅓ ² ³ ← → ↑ ↓ ↔ ⇒ ✓ ✗ ★ ☆ ♥ ☺ ☎ ✉ ✂'.split(' ');

// ---------------------------------------------------------------- table of contents

/** Insert (or refresh) a table of contents built from the document's headings. */
export function insertToc(e: Editor) {
  const items: { level: number; text: string }[] = [];
  let existing: { from: number; to: number } | null = null;
  e.state.doc.forEach((n) => {
    if (n.type.name === 'heading' && n.textContent.trim()) items.push({ level: n.attrs.level as number, text: n.textContent.trim() });
  });
  // An earlier TOC is the run of paragraphs tagged data-toc; find it to replace in place.
  e.state.doc.forEach((n, pos) => {
    if (n.type.name === 'paragraph' && n.attrs.toc) {
      if (!existing) existing = { from: pos, to: pos + n.nodeSize };
      else existing.to = pos + n.nodeSize;
    }
  });
  if (!items.length) {
    toast('info', 'No headings yet', 'Apply Heading styles (Home ▸ Styles) to build a table of contents.');
    return;
  }
  const nodes = [
    { type: 'paragraph', attrs: { toc: 'title', spaceAfter: 6 }, content: [{ type: 'text', marks: [{ type: 'bold' }, { type: 'textStyle', attrs: { fontSize: '14pt' } }], text: 'Contents' }] },
    ...items.map((it) => ({
      type: 'paragraph',
      attrs: { toc: `l${it.level}`, indentLeft: (it.level - 1) * 24 || null, spaceAfter: 2 },
      content: [{ type: 'text', text: it.text }],
    })),
  ];
  const ex = existing as { from: number; to: number } | null;
  if (ex) e.chain().focus().insertContentAt({ from: ex.from, to: ex.to }, nodes).run();
  else e.chain().focus().insertContent(nodes).run();
  toast('success', ex ? 'Table of contents updated' : 'Table of contents inserted', 'Run it again after editing headings to refresh it.');
}

// ---------------------------------------------------------------- columns

export function setColumns(n: number) {
  const id = docId();
  if (!id) return;
  const p = { ...getPage(id) };
  if (n > 1) p.columns = n;
  else delete p.columns;
  setPage(id, p);
  useWorkspace.getState().markEdited(id);
  bumpTick();
}

export function moreDocsCommands(): Command[] {
  const view = useDocsView.getState;
  const openFind = (mode: 'find' | 'replace') => {
    view().set({ find: mode });
    bumpTick();
  };
  return [
    cmd('docs.find', 'Find', Search, () => openFind('find'), { shortcut: 'Ctrl+F', globalShortcut: true, enabled: () => !!ed() }),
    cmd('docs.replace', 'Replace', Replace, () => openFind('replace'), { shortcut: 'Ctrl+H', globalShortcut: true, enabled: () => !!ed() }),
    cmd(
      'docs.formatPainter',
      'Format painter',
      Paintbrush,
      (e) => {
        if (view().painter) {
          view().set({ painter: null });
          bumpTick();
          return;
        }
        copyFormat(e);
        toast('info', 'Format painter', 'Select the text to apply this formatting to. Esc cancels.');
      },
      { shortcut: 'Ctrl+Shift+C', active: () => !!view().painter, description: 'Copy formatting from one place and apply it to another.' },
    ),
    cmd('docs.lineSpacing', 'Paragraph settings…', MoveVertical, (e) => void paragraphDialog(e), { description: 'Indentation, spacing before and after, and line spacing.' }),
    cmd('docs.indent', 'Increase indent', undefined, (e) => indentBy(e, 1), { shortcut: 'Ctrl+M' }),
    cmd('docs.outdent', 'Decrease indent', undefined, (e) => indentBy(e, -1), { shortcut: 'Ctrl+Shift+M' }),
    cmd('docs.borders', 'Borders', SquareDashed, (e) => setParaAttrs(e, (a) => ({ border: a.border ? null : true })), {
      active: () => !!ed() && blocksInSelection(ed()!).some((b) => b.attrs.border),
      description: 'Put a box border around the selected paragraphs.',
    }),
    cmd('docs.shading', 'Shading', Droplets, (e) => setParaAttrs(e, (a) => ({ shading: a.shading ? null : view().paraShading })), {
      active: () => !!ed() && blocksInSelection(ed()!).some((b) => b.attrs.shading),
      description: 'Colour the background behind the selected paragraphs.',
    }),
    cmd('docs.symbol', 'Symbol', Omega, () => {}, { description: 'Insert a symbol that is not on your keyboard.' }),
    cmd('docs.header', 'Header', PanelTop, () => docId() && editHeaderFooter(docId()!, 'header'), { description: 'Text at the top of every page. Use {page} for the page number.' }),
    cmd('docs.footer', 'Footer', PanelBottom, () => docId() && editHeaderFooter(docId()!, 'footer'), { description: 'Text at the bottom of every page. Use {page} for the page number.' }),
    cmd(
      'docs.pageNumber',
      'Page number',
      Hash,
      () => {
        const id = docId();
        if (!id) return;
        const f = getPage(id).footer;
        if (f?.text.includes('{page}')) return toast('info', 'Page numbers are already in the footer');
        updateHeaderFooter(id, 'footer', { text: f?.text ? `${f.text}  Page {page} of {pages}` : 'Page {page} of {pages}', align: f?.align ?? 'center' });
        toast('success', 'Page numbers added to the footer', 'Double-click the footer to change the wording.');
      },
      { description: 'Add "Page X of Y" to the footer.' },
    ),
    cmd('docs.columns', 'Columns', Columns2, () => setColumns((getPage(docId()!).columns ?? 1) >= 2 ? 1 : 2), { description: 'Split the text into columns.' }),
    cmd('docs.toc', 'Table of contents', ListTree, (e) => insertToc(e), { description: 'Insert or refresh a table of contents from the document headings.' }),
    cmd(
      'docs.exportPdf',
      'Export to PDF',
      FileDown,
      () => {
        toast('info', 'Save as PDF', 'In the print dialog choose "Save as PDF" (Windows) or "Print to File" → PDF (Linux).');
        void runCommand('file.print');
      },
      { enabled: () => !!ed(), description: 'Create a PDF with the page size, margins, header and footer of this document.' },
    ),
  ];
}
