import { CaseSensitive, Baseline, Highlighter, Heading, MoveVertical, SquareDashed, RectangleVertical, RectangleHorizontal, FileText, Droplets } from 'lucide-react';
import { TablePicker } from './TablePicker';
import { SymbolPicker } from './SymbolPicker';
import { setColumns } from './moreCommands';
import { Columns2 } from 'lucide-react';
import { inTable } from './commands';
import { useWorkspace } from '../../state/workspace';
import { getPage, setPage, PAPER, MARGINS, paperName, marginName, withPaper, withMargins, withOrientation, type PaperName, type MarginName } from './pageSetup';
import type { RibbonTab } from '../../components/Ribbon';
import type { MenuItem } from '../../components/Menu';
import { activeEditor } from './registry';
import { useDocsView } from './viewState';
import { FONT_SIZES } from './extensions';
import { runCommand } from '../../services/commands';

/** Common fonts; any font installed on the system can also be typed into the box.
 * Enumerating system fonts natively (fontdb) is scheduled with Phase 2. */
export const FONTS = [
  'Calibri', 'Carlito', 'Arial', 'Liberation Sans', 'Helvetica', 'Segoe UI', 'Ubuntu', 'Noto Sans', 'DejaVu Sans',
  'Inter', 'Roboto', 'Open Sans', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Times New Roman', 'Liberation Serif',
  'Georgia', 'Cambria', 'Caladea', 'Garamond', 'Noto Serif', 'DejaVu Serif', 'Courier New', 'Liberation Mono',
  'Consolas', 'DejaVu Sans Mono', 'Comic Sans MS',
];

const COLORS = [
  ['#000000', 'Black'], ['#404040', 'Dark grey'], ['#7F7F7F', 'Grey'], ['#C00000', 'Dark red'], ['#FF0000', 'Red'],
  ['#FFC000', 'Orange'], ['#FFD700', 'Gold'], ['#00B050', 'Green'], ['#00B0F0', 'Light blue'], ['#0070C0', 'Blue'],
  ['#002060', 'Navy'], ['#7030A0', 'Purple'],
];
const HIGHLIGHTS = [
  ['#FFF176', 'Yellow'], ['#A5D6A7', 'Green'], ['#80DEEA', 'Turquoise'], ['#F48FB1', 'Pink'], ['#90CAF9', 'Blue'],
  ['#FFCC80', 'Orange'], ['#E0E0E0', 'Grey'],
];

const ed = () => activeEditor();
const docId = () => useWorkspace.getState().activeByKind.docs;

/** Change page setup for the active document; marks it edited so the change is saved. */
function updatePage(fn: (p: ReturnType<typeof getPage>) => ReturnType<typeof getPage>) {
  const id = docId();
  if (!id) return;
  setPage(id, fn(getPage(id)));
  useWorkspace.getState().markEdited(id);
}
const SHADES = [
  ['#DDEBF7', 'Light blue'], ['#E2EFDA', 'Light green'], ['#FFF2CC', 'Light yellow'], ['#FCE4D6', 'Light orange'],
  ['#EDEDED', 'Light grey'], ['#D9D9D9', 'Grey'], ['#BDD7EE', 'Blue'], ['#C6E0B4', 'Green'],
];
const noEd = () => !ed() || !ed()!.isEditable;

function swatchItems(list: string[][], apply: (c: string) => void, clear: { label: string; run: () => void }): MenuItem[] {
  return [
    ...list.map(([c, name]) => ({
      label: name,
      icon: ((p: { size?: number }) => <span className="menu-swatch" style={{ background: c, width: p.size, height: p.size }} />) as never,
      onSelect: () => apply(c),
    })),
    { separator: true },
    { label: clear.label, onSelect: clear.run },
  ];
}

const STYLES: { label: string; value: string; apply: () => void; style?: React.CSSProperties }[] = [
  { label: 'Normal', value: 'p', apply: () => ed()?.chain().focus().setParagraph().run() },
  { label: 'Title', value: 'h1', apply: () => ed()?.chain().focus().setHeading({ level: 1 }).run(), style: { fontSize: 18 } },
  { label: 'Heading 1', value: 'h2', apply: () => ed()?.chain().focus().setHeading({ level: 2 }).run(), style: { fontSize: 16 } },
  { label: 'Heading 2', value: 'h3', apply: () => ed()?.chain().focus().setHeading({ level: 3 }).run(), style: { fontSize: 14 } },
  { label: 'Heading 3', value: 'h4', apply: () => ed()?.chain().focus().setHeading({ level: 4 }).run() },
];

function currentStyle(): string {
  const e = ed();
  if (!e) return 'p';
  for (let l = 1; l <= 4; l++) if (e.isActive('heading', { level: l })) return `h${l}`;
  return 'p';
}

export function docsRibbon(): RibbonTab[] {
  const view = useDocsView.getState;
  return [
    {
      id: 'home',
      label: 'Home',
      groups: [
        {
          label: 'Clipboard',
          items: [
            { type: 'command', id: 'edit.paste', size: 'large' },
            { type: 'stack', items: [{ type: 'command', id: 'edit.cut', label: true }, { type: 'command', id: 'edit.copy', label: true }, { type: 'command', id: 'docs.formatPainter', label: true }] },
          ],
        },
        {
          label: 'Font',
          items: [
            {
              type: 'stack',
              items: [
                {
                  type: 'row',
                  items: [
                    {
                      type: 'select', id: 'fontFamily', title: 'Font', width: 150, editable: true, disabled: noEd,
                      options: () => FONTS.map((f) => ({ label: f, value: f })),
                      value: () => ((ed()?.getAttributes('textStyle').fontFamily as string) ?? 'Calibri').replace(/["']/g, '').split(',')[0],
                      onChange: (v) => v.trim() && ed()?.chain().focus().setFontFamily(v.includes(' ') ? `"${v.trim()}"` : v.trim()).run(),
                    },
                    {
                      type: 'select', id: 'fontSize', title: 'Font size', width: 58, editable: true, disabled: noEd,
                      options: () => FONT_SIZES.map((s) => ({ label: String(s), value: String(s) })),
                      value: () => String(parseFloat((ed()?.getAttributes('textStyle').fontSize as string) ?? '11') || 11),
                      onChange: (v) => {
                        const n = parseFloat(v);
                        if (n >= 1 && n <= 1638) ed()?.chain().focus().setFontSize(`${n}pt`).run();
                      },
                    },
                    { type: 'command', id: 'docs.growFont' },
                    {
                      type: 'menu', label: 'Change case', icon: CaseSensitive, title: 'Change case', disabled: noEd,
                      items: () => ['docs.caseSentence', 'docs.caseLower', 'docs.caseUpper', 'docs.caseTitle'].map((id) => ({
                        label: { 'docs.caseSentence': 'Sentence case.', 'docs.caseLower': 'lowercase', 'docs.caseUpper': 'UPPERCASE', 'docs.caseTitle': 'Capitalize Each Word' }[id],
                        onSelect: () => void runCommand(id),
                      })),
                    },
                    { type: 'command', id: 'docs.clearFormatting' },
                  ],
                },
                {
                  type: 'row',
                  items: [
                    { type: 'command', id: 'docs.bold' },
                    { type: 'command', id: 'docs.italic' },
                    { type: 'command', id: 'docs.underline' },
                    { type: 'command', id: 'docs.strike' },
                    { type: 'command', id: 'docs.subscript' },
                    { type: 'command', id: 'docs.superscript' },
                    {
                      type: 'split', id: 'docs.highlight', icon: Highlighter, swatch: () => view().highlight,
                      menu: () => swatchItems(HIGHLIGHTS, (c) => { view().set({ highlight: c }); ed()?.chain().focus().setHighlight({ color: c }).run(); }, { label: 'No colour', run: () => ed()?.chain().focus().unsetHighlight().run() }),
                    },
                    {
                      type: 'split', id: 'docs.fontColor', icon: Baseline, swatch: () => view().fontColor,
                      menu: () => swatchItems(COLORS, (c) => { view().set({ fontColor: c }); ed()?.chain().focus().setColor(c).run(); }, { label: 'Automatic', run: () => ed()?.chain().focus().unsetColor().run() }),
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: 'Paragraph',
          items: [
            {
              type: 'stack',
              items: [
                { type: 'row', items: [{ type: 'command', id: 'docs.bullets' }, { type: 'command', id: 'docs.numbering' }, { type: 'command', id: 'docs.outdent' }, { type: 'command', id: 'docs.indent' }, { type: 'command', id: 'docs.quote' }] },
                {
                  type: 'row',
                  items: [
                    { type: 'command', id: 'docs.alignLeft' },
                    { type: 'command', id: 'docs.alignCenter' },
                    { type: 'command', id: 'docs.alignRight' },
                    { type: 'command', id: 'docs.alignJustify' },
                    {
                      type: 'menu', label: 'Line spacing', icon: MoveVertical, title: 'Line spacing', disabled: noEd,
                      items: () => ['1.0', '1.15', '1.5', '2.0', '2.5', '3.0'].map((v) => ({
                        label: v,
                        checked: (ed()?.getAttributes('paragraph').lineHeight ?? '') === v,
                        onSelect: () => ed()?.chain().focus().setLineHeight(v).run(),
                      })),
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: 'Styles',
          items: [
            {
              type: 'select', id: 'style', title: 'Paragraph style', width: 130, disabled: noEd,
              options: () => STYLES.map((s) => ({ label: s.label, value: s.value, style: s.style })),
              value: currentStyle,
              onChange: (v) => STYLES.find((s) => s.value === v)?.apply(),
            },
            {
              type: 'menu', label: 'Styles', icon: Heading, size: 'large', disabled: noEd,
              items: () => STYLES.map((s) => ({ label: s.label, checked: currentStyle() === s.value, onSelect: s.apply })),
            },
          ],
        },
        {
          label: 'Editing',
          items: [{ type: 'stack', items: [{ type: 'command', id: 'docs.find', label: true }, { type: 'command', id: 'docs.replace', label: true }, { type: 'command', id: 'edit.selectAll', label: true }] }],
        },
      ],
    },
    {
      id: 'insert',
      label: 'Insert',
      groups: [
        { label: 'Tables', items: [{ type: 'custom', render: () => <TablePicker /> }] },
        { label: 'Illustrations', items: [{ type: 'command', id: 'docs.picture', size: 'large' }] },
        { label: 'Links', items: [{ type: 'command', id: 'docs.link', size: 'large' }] },
        { label: 'Header & Footer', items: [{ type: 'stack', items: [{ type: 'command', id: 'docs.header', label: true }, { type: 'command', id: 'docs.footer', label: true }, { type: 'command', id: 'docs.pageNumber', label: true }] }] },
        { label: 'Text', items: [{ type: 'stack', items: [{ type: 'command', id: 'docs.dateTime', label: true }, { type: 'command', id: 'docs.hr', label: true }] }, { type: 'command', id: 'docs.codeBlock', size: 'large' }] },
        { label: 'Pages', items: [{ type: 'command', id: 'docs.pageBreak', size: 'large' }] },
        { label: 'Symbols', items: [{ type: 'custom', render: () => <SymbolPicker /> }] },
      ],
    },
    {
      id: 'layout',
      label: 'Layout',
      groups: [
        {
          label: 'Page Setup',
          items: [
            {
              type: 'menu', label: 'Margins', icon: SquareDashed, size: 'large', disabled: noEd,
              items: () => (Object.keys(MARGINS) as MarginName[]).map((m) => ({
                label: MARGINS[m].label,
                checked: docId() ? marginName(getPage(docId()!)) === m : false,
                onSelect: () => updatePage((p) => withMargins(p, m)),
              })),
            },
            {
              type: 'menu', label: 'Orientation', icon: RectangleHorizontal, size: 'large', disabled: noEd,
              items: () => (['portrait', 'landscape'] as const).map((o) => ({
                label: o === 'portrait' ? 'Portrait' : 'Landscape',
                icon: o === 'portrait' ? RectangleVertical : RectangleHorizontal,
                checked: docId() ? getPage(docId()!).orientation === o : false,
                onSelect: () => updatePage((p) => withOrientation(p, o)),
              })),
            },
            {
              type: 'menu', label: 'Size', icon: FileText, size: 'large', disabled: noEd,
              items: () => (Object.keys(PAPER) as PaperName[]).map((n) => ({
                label: PAPER[n].label,
                checked: docId() ? paperName(getPage(docId()!)) === n : false,
                onSelect: () => updatePage((p) => withPaper(p, n)),
              })),
            },
            {
              type: 'menu', label: 'Columns', icon: Columns2, size: 'large', disabled: noEd,
              items: () => [1, 2, 3].map((n) => ({
                label: n === 1 ? 'One' : n === 2 ? 'Two' : 'Three',
                checked: docId() ? (getPage(docId()!).columns ?? 1) === n : false,
                onSelect: () => setColumns(n),
              })),
            },
          ],
        },
        { label: 'Breaks', items: [{ type: 'command', id: 'docs.pageBreak', size: 'large' }] },
        { label: 'Paragraph', items: [{ type: 'command', id: 'docs.lineSpacing', size: 'large' }, { type: 'stack', items: [{ type: 'command', id: 'docs.indent', label: true }, { type: 'command', id: 'docs.outdent', label: true }] }] },
        { label: 'Page Background', items: [{ type: 'command', id: 'docs.borders', size: 'large' }, { type: 'command', id: 'docs.shading', size: 'large' }] },
      ],
    },
    {
      id: 'references',
      label: 'References',
      groups: [
        { label: 'Table of Contents', items: [{ type: 'command', id: 'docs.toc', size: 'large' }] },
        { label: 'Export', items: [{ type: 'command', id: 'docs.exportPdf', size: 'large' }] },
      ],
    },
    {
      id: 'review',
      label: 'Review',
      groups: [
        { label: 'Proofing', items: [{ type: 'command', id: 'docs.spellcheck', size: 'large' }, { type: 'command', id: 'docs.wordCount', size: 'large' }] },
        { label: 'Find', items: [{ type: 'command', id: 'docs.find', size: 'large' }, { type: 'command', id: 'docs.replace', size: 'large' }] },
      ],
    },
    {
      id: 'view',
      label: 'View',
      groups: [
        { label: 'Views', items: [{ type: 'command', id: 'docs.readMode', size: 'large' }] },
        { label: 'Show', items: [{ type: 'command', id: 'docs.ruler', label: true }] },
        { label: 'Zoom', items: [{ type: 'command', id: 'docs.zoomIn', size: 'large' }, { type: 'command', id: 'docs.zoomOut', size: 'large' }, { type: 'command', id: 'docs.zoom100', size: 'large' }] },
      ],
    },
    {
      id: 'table',
      label: 'Table',
      contextual: inTable,
      groups: [
        { label: 'Rows & Columns', items: [{ type: 'command', id: 'docs.rowAbove', size: 'large' }, { type: 'command', id: 'docs.rowBelow', size: 'large' }, { type: 'stack', items: [{ type: 'command', id: 'docs.colLeft', label: true }, { type: 'command', id: 'docs.colRight', label: true }] }] },
        { label: 'Delete', items: [{ type: 'stack', items: [{ type: 'command', id: 'docs.deleteRow', label: true }, { type: 'command', id: 'docs.deleteCol', label: true }, { type: 'command', id: 'docs.deleteTable', label: true }] }] },
        { label: 'Merge', items: [{ type: 'command', id: 'docs.mergeCells', size: 'large' }, { type: 'command', id: 'docs.splitCell', size: 'large' }] },
        {
          label: 'Style',
          items: [
            { type: 'command', id: 'docs.headerRow', size: 'large' },
            {
              type: 'split', id: 'docs.cellShading', icon: Droplets, size: 'large', swatch: () => view().cellShading,
              menu: () => swatchItems(SHADES, (c) => { view().set({ cellShading: c }); ed()?.chain().focus().setCellAttribute('backgroundColor', c).run(); }, { label: 'No colour', run: () => ed()?.chain().focus().setCellAttribute('backgroundColor', null).run() }),
            },
          ],
        },
      ],
    },
    {
      id: 'help',
      label: 'Help',
      groups: [
        { label: 'Help', items: [{ type: 'command', id: 'help.shortcuts', size: 'large' }, { type: 'command', id: 'view.commandSearch', size: 'large' }, { type: 'command', id: 'help.about', size: 'large' }] },
      ],
    },
  ];
}
