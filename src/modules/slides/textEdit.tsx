/**
 * In-place text editing of a shape or table cell with TipTap. The editor document maps 1:1 to
 * the model's paragraphs and runs (all run properties live in one "run" mark, so explicit
 * "not bold" survives), and every change goes straight into the presentation (one undo step
 * per editing burst).
 */
import { useEffect, useRef, type CSSProperties } from 'react';
import { Editor, Extension, Mark, Node, type CommandProps, type JSONContent } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import Document from '@tiptap/extension-document';
import Text from '@tiptap/extension-text';
import HardBreak from '@tiptap/extension-hard-break';
import type { Inherited, Para, Run, TextBody } from './model';
import { levelOf, paraData, paraStyle, runStyle, type RenderCtx } from './render';

let current: Editor | null = null;
export const textEditor = (): Editor | null => (current && !current.isDestroyed ? current : null);

interface Ctx {
  body: TextBody;
  inh: Inherited;
  ctx: RenderCtx;
  defColor?: string;
}

const RUN_KEYS = ['b', 'i', 'u', 's', 'sz', 'font', 'color', 'x', 'fld'] as const;
const PARA_KEYS = ['algn', 'lvl', 'bu', 'buChar', 'numType', 'x', 'st', 'endSz'] as const;

function cssText(st: CSSProperties): string {
  return Object.entries(st)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k.startsWith('--') ? k : k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}:${v}`)
    .join(';');
}

export function toDoc(body: TextBody): JSONContent {
  return {
    type: 'doc',
    content: (body.paras.length ? body.paras : [{ runs: [] } as Para]).map((p) => {
      const attrs: Record<string, unknown> = {};
      for (const k of PARA_KEYS) if (p[k] !== undefined) attrs[k] = p[k];
      const content: JSONContent[] = [];
      for (const r of p.runs) {
        if (r.br) content.push({ type: 'hardBreak' });
        else if (r.t) {
          const ma: Record<string, unknown> = {};
          for (const k of RUN_KEYS) if (r[k] !== undefined) ma[k] = r[k];
          content.push({ type: 'text', text: r.t, marks: Object.keys(ma).length ? [{ type: 'run', attrs: ma }] : [] });
        }
      }
      return { type: 'paragraph', attrs, content };
    }),
  };
}

const clean = (o: Record<string, unknown> | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== null && v !== undefined));

export function fromDoc(doc: JSONContent, prev?: TextBody): TextBody {
  const paras: Para[] = (doc.content ?? []).map((n) => {
    const p = { ...clean(n.attrs), runs: [] as Run[] } as Para;
    for (const c of n.content ?? []) {
      if (c.type === 'hardBreak') {
        p.runs.push({ t: '', br: true });
        continue;
      }
      const m = c.marks?.find((x) => x.type === 'run');
      const r = { ...clean(m?.attrs), t: c.text ?? '' } as Run;
      const last = p.runs[p.runs.length - 1];
      if (last && !last.br && JSON.stringify({ ...last, t: '' }) === JSON.stringify({ ...r, t: '' })) last.t += r.t;
      else p.runs.push(r);
    }
    return p;
  });
  return { ...prev, paras: paras.length ? paras : [{ runs: [] }] };
}

function makeExtensions(ref: { current: Ctx }) {
  const Para = Node.create({
    name: 'paragraph',
    group: 'block',
    content: 'inline*',
    priority: 1000,
    addAttributes() {
      return Object.fromEntries(PARA_KEYS.map((k) => [k, { default: null, keepOnSplit: k !== 'endSz', rendered: false }]));
    },
    parseHTML: () => [{ tag: 'p' }, { tag: 'div' }],
    renderHTML({ node }) {
      const { body, inh, ctx, defColor } = ref.current;
      const p = { ...clean(node.attrs), runs: [] } as Para;
      // Style of the first run decides the bullet's size and colour.
      const first = node.firstChild?.marks.find((m) => m.type.name === 'run');
      if (first) p.runs = [{ ...clean(first.attrs), t: 'x' } as unknown as Run];
      const lv = levelOf(body, inh, p);
      const data = paraData(node.childCount ? p : { ...p, bu: 'none' }, lv);
      return ['p', { class: 'sl-p', style: cssText(paraStyle(p, lv, body, ctx, defColor, false)), ...clean(data) }, 0];
    },
  });

  const RunMark = Mark.create({
    name: 'run',
    addAttributes() {
      return Object.fromEntries(RUN_KEYS.map((k) => [k, { default: null, rendered: false }]));
    },
    parseHTML: () => [{ tag: 'span[data-run]' }],
    renderHTML({ mark }) {
      const { body, inh, ctx, defColor } = ref.current;
      return ['span', { 'data-run': '', style: cssText(runStyle(clean(mark.attrs) as unknown as Run, inh.levels[0] ?? {}, body, ctx, defColor)) }, 0];
    },
  });

  const Keys = Extension.create({
    name: 'slideKeys',
    addCommands() {
      return {
        patchRun:
          (patch: Partial<Run>) =>
          ({ tr, state, dispatch }: CommandProps) => {
            const type = state.schema.marks.run;
            const { from, to, empty } = state.selection;
            if (empty) {
              const old = state.storedMarks?.find((m) => m.type === type) ?? state.selection.$from.marks().find((m) => m.type === type);
              if (dispatch) tr.addStoredMark(type.create({ ...old?.attrs, ...patch }));
              return true;
            }
            state.doc.nodesBetween(from, to, (node, pos) => {
              if (!node.isText) return;
              const old = node.marks.find((m) => m.type === type);
              const a = Math.max(from, pos), b = Math.min(to, pos + node.nodeSize);
              tr.addMark(a, b, type.create({ ...old?.attrs, ...patch }));
            });
            if (dispatch) dispatch(tr);
            return true;
          },
        updateParas:
          (fn: (p: Para, marL: number | undefined) => void) =>
          ({ tr, state, dispatch }: CommandProps) => {
            const { from, to } = state.selection;
            const { inh, body } = ref.current;
            state.doc.nodesBetween(from, to, (node, pos) => {
              if (node.type.name !== 'paragraph') return;
              const p = { ...clean(node.attrs), runs: [] } as Para;
              fn(p, { ...inh.levels[p.lvl ?? 0], ...body.lst?.[p.lvl ?? 0] }.marL);
              const attrs: Record<string, unknown> = {};
              for (const k of PARA_KEYS) attrs[k] = (p as unknown as Record<string, unknown>)[k] ?? null;
              tr.setNodeMarkup(pos, undefined, attrs);
              return false;
            });
            if (dispatch) dispatch(tr);
            return true;
          },
      } as never;
    },
    addKeyboardShortcuts() {
      const toggle = (k: 'b' | 'i' | 'u' | 's') => () => {
        const on = runFlag(this.editor, k, ref.current);
        return (this.editor.commands as unknown as { patchRun: (p: Partial<Run>) => boolean }).patchRun({ [k]: !on });
      };
      const level = (dir: number) => () => {
        const { $from } = this.editor.state.selection;
        // Tab inside a line types a tab; at the start (or on a list item) it changes the level.
        if ($from.parentOffset > 0 && !$from.parent.attrs.bu) return false;
        return (this.editor.commands as unknown as { updateParas: (fn: (p: Para) => void) => boolean }).updateParas((p) => {
          p.lvl = Math.max(0, Math.min(8, (p.lvl ?? 0) + dir)) || undefined;
        });
      };
      return {
        'Mod-b': toggle('b'),
        'Mod-i': toggle('i'),
        'Mod-u': toggle('u'),
        Tab: level(1),
        'Shift-Tab': level(-1),
      };
    },
  });

  return [Document, Text, HardBreak, Para, RunMark, Keys];
}

/** Effective on/off of a run flag at the caret (explicit run value, else the level style). */
export function runFlag(ed: Editor, k: 'b' | 'i' | 'u' | 's', c: Ctx): boolean {
  const { $from, empty } = ed.state.selection;
  const type = ed.state.schema.marks.run;
  const marks = (empty ? (ed.state.storedMarks ?? $from.marks()) : ($from.nodeAfter?.marks ?? $from.marks())) as readonly { type: unknown; attrs: Record<string, unknown> }[];
  const m = marks.find((x) => x.type === type);
  const v = m?.attrs[k];
  if (v !== null && v !== undefined) return !!v;
  const lvl = ($from.parent.attrs.lvl as number) ?? 0;
  return !!(c.inh.levels[lvl] as Record<string, unknown> | undefined)?.[k];
}

let ctxRefGlobal: { current: Ctx } | null = null;
export function editorRunFlag(k: 'b' | 'i' | 'u' | 's'): boolean | null {
  const ed = textEditor();
  return ed && ctxRefGlobal ? runFlag(ed, k, ctxRefGlobal.current) : null;
}

export function editorRunAttrs(): Partial<Run> | null {
  const ed = textEditor();
  if (!ed) return null;
  const { $from } = ed.state.selection;
  const m = ($from.nodeAfter?.marks ?? $from.marks()).find((x) => x.type.name === 'run');
  const lvl = ($from.parent.attrs.lvl as number) ?? 0;
  const lv = ctxRefGlobal?.current.inh.levels[lvl] ?? {};
  return { sz: lv.sz, font: lv.font, color: lv.color, ...clean(m?.attrs) } as Partial<Run>;
}

export function TextEditor({ body, inh, ctx, defColor, onChange, onExit, selectAll, initialText, clickAt }: Ctx & {
  onChange: (b: TextBody) => void;
  onExit: () => void;
  selectAll?: boolean;
  initialText?: string;
  clickAt?: { x: number; y: number };
}) {
  const ref = useRef<Ctx>({ body, inh, ctx, defColor });
  ref.current = { body, inh, ctx, defColor };
  const last = useRef<string>('');
  const cb = useRef({ onChange, onExit });
  cb.current = { onChange, onExit };
  const editor = useEditor({
    extensions: makeExtensions(ref),
    content: toDoc(body),
    immediatelyRender: true,
    editorProps: {
      attributes: { class: 'sl-txt sl-editing', spellcheck: 'true' },
      handleKeyDown: (_v, e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          cb.current.onExit();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const b = fromDoc(ed.getJSON(), ref.current.body);
      last.current = JSON.stringify(b.paras);
      cb.current.onChange(b);
    },
  });

  useEffect(() => {
    if (!editor) return;
    current = editor;
    ctxRefGlobal = ref;
    last.current = JSON.stringify(body.paras);
    // Take the keyboard and place the caret at once, so nothing typed while
    // the editor opens is lost or lands somewhere else.
    const place = () => {
      if (initialText !== undefined) {
        editor.chain().focus().selectAll().insertContent(initialText).run();
      } else if (selectAll) editor.chain().focus().selectAll().run();
      else {
        const pos = clickAt ? editor.view.posAtCoords({ left: clickAt.x, top: clickAt.y })?.pos : undefined;
        if (pos !== undefined) editor.chain().focus().setTextSelection(pos).run();
        else editor.commands.focus('end', { scrollIntoView: false });
      }
    };
    place();
    let touched = false;
    const mark = () => (touched = true);
    editor.on('transaction', mark);
    requestAnimationFrame(() => {
      editor.off('transaction', mark);
      // Layout may not have been ready on the first try: only redo it if the
      // user has not typed or moved the caret since.
      if (!editor.isDestroyed && !touched && !editor.isFocused) place();
    });
    return () => {
      if (current === editor) current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  // Undo/redo or a ribbon change replaced the text: show it.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const now = JSON.stringify(body.paras);
    if (now !== last.current) {
      last.current = now;
      const { from, to } = editor.state.selection;
      editor.commands.setContent(toDoc(body), { emitUpdate: false });
      const max = editor.state.doc.content.size;
      editor.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) });
    } else {
      // Level styles may have changed (theme): re-render paragraphs.
      editor.view.dispatch(editor.state.tr.setMeta('restyle', true));
    }
  }, [editor, body]);

  return <EditorContent editor={editor} className="sl-editor-host" onPointerDown={(e) => e.stopPropagation()} />;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    slideKeys: {
      patchRun: (patch: Partial<Run>) => ReturnType;
      updateParas: (fn: (p: Para, marL: number | undefined) => void) => ReturnType;
    };
  }
}
