import {
  PaintBucket, Baseline, SquareDashed, TableCellsMerge, Hash, Palette, BetweenHorizontalStart, Trash2, Settings2, Eraser, ArrowDownUp, Search, Sigma, ArrowDown,
  ClipboardPaste, Snowflake, RectangleVertical, FileText, SquareDashedBottom, Grid3x3, Calculator, BookOpen, Type, CalendarDays, Lightbulb, Landmark, Info, Link2,
} from 'lucide-react';
import type { RibbonTab } from '../../components/Ribbon';
import type { MenuItem } from '../../components/Menu';
import { runCommand } from '../../services/commands';
import { activeSession, useGridView } from './session';
import { applyStyle, styleOf, autoSum } from './actions';
import { NUMBER_FORMATS } from './format';
import { CELL_STYLES, applyCellStyle, setBorders, insertFunction } from './commands';
import { FUNCTIONS, FN_CATEGORIES } from './functions';
import { FONTS } from '../docs/ribbon';
import type { PageSetup } from './model';

const S = () => activeSession();
const noS = () => !S();
const run = (id: string) => () => void runCommand(id);

const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];

const COLORS = [
  ['#000000', 'Black'], ['#FFFFFF', 'White'], ['#7F7F7F', 'Grey'], ['#C00000', 'Dark red'], ['#FF0000', 'Red'], ['#FFC000', 'Orange'],
  ['#FFFF00', 'Yellow'], ['#92D050', 'Light green'], ['#00B050', 'Green'], ['#00B0F0', 'Light blue'], ['#0070C0', 'Blue'], ['#002060', 'Navy'], ['#7030A0', 'Purple'],
];
const FILLS = [
  ['#FFF2CC', 'Light yellow'], ['#E2EFDA', 'Light green'], ['#DDEBF7', 'Light blue'], ['#FCE4D6', 'Light orange'], ['#EDEDED', 'Light grey'],
  ['#FFFF00', 'Yellow'], ['#C6EFCE', 'Green'], ['#FFC7CE', 'Red'], ['#BDD7EE', 'Blue'], ['#D9D9D9', 'Grey'], ['#18804F', 'Dark green'], ['#1F3864', 'Dark blue'],
];

function swatches(list: string[][], apply: (c: string) => void, clear: { label: string; run: () => void }): MenuItem[] {
  return [
    ...list.map(([c, name]) => ({
      label: name,
      icon: ((p: { size?: number }) => <span className="menu-swatch" style={{ background: c, width: p.size, height: p.size, outline: c === '#FFFFFF' ? '1px solid #ccc' : undefined }} />) as never,
      onSelect: () => apply(c),
    })),
    { separator: true },
    { label: clear.label, onSelect: clear.run },
  ];
}

const BORDERS: [string, string][] = [
  ['bottom', 'Bottom border'], ['top', 'Top border'], ['left', 'Left border'], ['right', 'Right border'], ['none', 'No border'], ['all', 'All borders'],
  ['outside', 'Outside borders'], ['thickOutside', 'Thick outside borders'], ['inside', 'Inside borders'], ['doubleBottom', 'Bottom double border'], ['thickBottom', 'Thick bottom border'],
];

function page(): PageSetup | null {
  const s = S();
  return s ? s.book.sheets[s.book.active].page : null;
}
function setPage(p: Partial<PageSetup>) {
  const s = S();
  if (s) s.book.setPage(s.book.active, p);
}

function fnMenu(cat: string): MenuItem[] {
  return FUNCTIONS.filter((f) => f.cat === cat).map((f) => ({
    label: f.name,
    hint: f.desc,
    onSelect: () => {
      const s = S();
      if (s) insertFunction(s, f.name);
    },
  }));
}

export function gridRibbon(): RibbonTab[] {
  const view = useGridView.getState;
  return [
    {
      id: 'home',
      label: 'Home',
      groups: [
        {
          label: 'Clipboard',
          items: [
            {
              type: 'split',
              id: 'grid.paste',
              icon: ClipboardPaste,
              size: 'large',
              menu: () => [
                { label: 'Paste', onSelect: run('grid.paste') },
                { label: 'Paste values', onSelect: run('grid.pasteValues') },
                { label: 'Paste formatting', onSelect: run('grid.pasteFormats') },
                { label: 'Paste transposed', onSelect: run('grid.pasteTranspose') },
              ],
            },
            { type: 'stack', items: [{ type: 'command', id: 'grid.cut', label: true }, { type: 'command', id: 'grid.copy', label: true }, { type: 'command', id: 'grid.formatPainter', label: true }] },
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
                      type: 'select', id: 'gridFont', title: 'Font', width: 140, editable: true, disabled: noS,
                      options: () => FONTS.map((f) => ({ label: f, value: f })),
                      value: () => (S() ? (styleOf(S()!).font ?? 'Calibri') : 'Calibri'),
                      onChange: (v) => { const s = S(); if (s && v.trim()) applyStyle(s, { font: v.trim() === 'Calibri' ? undefined : v.trim() }, 'Font'); },
                    },
                    {
                      type: 'select', id: 'gridSize', title: 'Font size', width: 56, editable: true, disabled: noS,
                      options: () => FONT_SIZES.map((n) => ({ label: String(n), value: String(n) })),
                      value: () => String(S() ? (styleOf(S()!).size ?? 11) : 11),
                      onChange: (v) => {
                        const n = parseFloat(v);
                        const s = S();
                        if (s && n >= 1 && n <= 409) applyStyle(s, { size: n === 11 ? undefined : n }, 'Font size');
                      },
                    },
                    { type: 'command', id: 'grid.growFont' },
                    { type: 'command', id: 'grid.shrinkFont' },
                  ],
                },
                {
                  type: 'row',
                  items: [
                    { type: 'command', id: 'grid.bold' },
                    { type: 'command', id: 'grid.italic' },
                    { type: 'command', id: 'grid.underline' },
                    { type: 'command', id: 'grid.strike' },
                    {
                      type: 'split', id: 'grid.borders', icon: SquareDashed,
                      menu: () => BORDERS.map(([id, label]) => ({ label, checked: view().border === id, onSelect: () => setBorders(id as never) })),
                    },
                    {
                      type: 'split', id: 'grid.fillColor', icon: PaintBucket, swatch: () => view().fill,
                      menu: () => swatches(FILLS, (c) => { view().set({ fill: c }); const s = S(); if (s) applyStyle(s, { fill: c }, 'Fill color'); }, { label: 'No fill', run: () => { const s = S(); if (s) applyStyle(s, { fill: undefined }, 'Fill color'); } }),
                    },
                    {
                      type: 'split', id: 'grid.fontColor', icon: Baseline, swatch: () => view().color,
                      menu: () => swatches(COLORS, (c) => { view().set({ color: c }); const s = S(); if (s) applyStyle(s, { color: c }, 'Font color'); }, { label: 'Automatic', run: () => { const s = S(); if (s) applyStyle(s, { color: undefined }, 'Font color'); } }),
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: 'Alignment',
          items: [
            {
              type: 'stack',
              items: [
                { type: 'row', items: [{ type: 'command', id: 'grid.alignTop' }, { type: 'command', id: 'grid.alignMiddle' }, { type: 'command', id: 'grid.alignBottom' }, { type: 'command', id: 'grid.wrap', label: true }] },
                {
                  type: 'row',
                  items: [
                    { type: 'command', id: 'grid.alignLeft' },
                    { type: 'command', id: 'grid.alignCenter' },
                    { type: 'command', id: 'grid.alignRight' },
                    {
                      type: 'split', id: 'grid.merge', icon: TableCellsMerge,
                      menu: () => [
                        { label: 'Merge & center', onSelect: run('grid.merge') },
                        { label: 'Merge across', onSelect: run('grid.mergeAcross') },
                        { label: 'Merge cells', onSelect: run('grid.mergeCells') },
                        { label: 'Unmerge cells', onSelect: run('grid.unmerge') },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: 'Number',
          items: [
            {
              type: 'stack',
              items: [
                {
                  type: 'select', id: 'gridNumFmt', title: 'Number format', width: 128, disabled: noS,
                  options: () => NUMBER_FORMATS.map((f) => ({ label: f.label, value: f.code })),
                  value: () => {
                    const s = S();
                    const code = (s && styleOf(s).numFmt) || 'General';
                    return NUMBER_FORMATS.find((f) => f.code === code) ? code : 'General';
                  },
                  onChange: (v) => { const s = S(); if (s) applyStyle(s, { numFmt: v === 'General' ? undefined : v }, 'Number format'); },
                },
                { type: 'row', items: [{ type: 'command', id: 'grid.currency' }, { type: 'command', id: 'grid.percent' }, { type: 'command', id: 'grid.comma' }, { type: 'command', id: 'grid.incDecimal' }, { type: 'command', id: 'grid.decDecimal' }, { type: 'command', id: 'grid.formatCells' }] },
              ],
            },
          ],
        },
        {
          label: 'Styles',
          items: [
            {
              type: 'menu', label: 'Cell Styles', icon: Palette, size: 'large', disabled: noS,
              items: () => CELL_STYLES.map((c) => ({ label: c.label, onSelect: () => { const s = S(); if (s) applyCellStyle(s, c.style); } })),
            },
          ],
        },
        {
          label: 'Cells',
          items: [
            {
              type: 'stack',
              items: [
            {
              type: 'menu', label: 'Insert', icon: BetweenHorizontalStart, showLabel: true, disabled: noS,
              items: () => [
                { label: 'Insert sheet rows', onSelect: run('grid.insertRows') },
                { label: 'Insert sheet columns', onSelect: run('grid.insertCols') },
                { label: 'Insert sheet', onSelect: run('grid.insertSheet') },
              ],
            },
            {
              type: 'menu', label: 'Delete', icon: Trash2, showLabel: true, disabled: noS,
              items: () => [
                { label: 'Delete sheet rows', onSelect: run('grid.deleteRows') },
                { label: 'Delete sheet columns', onSelect: run('grid.deleteCols') },
                { label: 'Delete sheet', onSelect: run('grid.deleteSheet') },
              ],
            },
            {
              type: 'menu', label: 'Format', icon: Settings2, showLabel: true, disabled: noS,
              items: () => [
                { label: 'Row height…', onSelect: run('grid.rowHeight') },
                { label: 'AutoFit row height', onSelect: run('grid.autofitRows') },
                { label: 'Column width…', onSelect: run('grid.colWidth') },
                { label: 'AutoFit column width', onSelect: run('grid.autofitCols') },
                { separator: true },
                { label: 'Hide rows', onSelect: run('grid.hideRows') },
                { label: 'Hide columns', onSelect: run('grid.hideCols') },
                { label: 'Unhide rows', onSelect: run('grid.unhideRows') },
                { label: 'Unhide columns', onSelect: run('grid.unhideCols') },
                { separator: true },
                { label: 'Rename sheet…', onSelect: run('grid.renameSheet') },
                { label: 'Number format…', onSelect: run('grid.formatCells') },
              ],
            },
              ],
            },
          ],
        },
        {
          label: 'Editing',
          items: [
            {
              type: 'stack',
              items: [
                {
                  type: 'split', id: 'grid.autoSum', icon: Sigma,
                  menu: () => ['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN'].map((fn) => ({ label: { SUM: 'Sum', AVERAGE: 'Average', COUNT: 'Count numbers', MAX: 'Max', MIN: 'Min' }[fn], onSelect: () => { const s = S(); if (s) autoSum(s, fn); } })),
                },
                {
                  type: 'menu', label: 'Fill', icon: ArrowDown, showLabel: true, disabled: noS,
                  items: () => [
                    { label: 'Down', shortcut: 'Ctrl+D', onSelect: run('grid.fillDown') },
                    { label: 'Right', shortcut: 'Ctrl+R', onSelect: run('grid.fillRight') },
                  ],
                },
                {
                  type: 'menu', label: 'Clear', icon: Eraser, showLabel: true, disabled: noS,
                  items: () => [
                    { label: 'Clear all', onSelect: run('grid.clearAll') },
                    { label: 'Clear formats', onSelect: run('grid.clearFormats') },
                    { label: 'Clear contents', shortcut: 'Delete', onSelect: run('grid.clearContents') },
                  ],
                },
              ],
            },
            {
              type: 'menu', label: 'Sort & Filter', icon: ArrowDownUp, size: 'large', disabled: noS,
              items: () => [
                { label: 'Sort A to Z', onSelect: run('grid.sortAsc') },
                { label: 'Sort Z to A', onSelect: run('grid.sortDesc') },
                { label: 'Custom sort…', onSelect: run('grid.customSort') },
                { separator: true },
                { label: 'Filter', shortcut: 'Ctrl+Shift+L', checked: !!page() && !!S()?.book.sheets[S()!.book.active].filter, onSelect: run('grid.filter') },
                { label: 'Clear filter', onSelect: run('grid.clearFilter') },
              ],
            },
            {
              type: 'menu', label: 'Find & Select', icon: Search, size: 'large', disabled: noS,
              items: () => [
                { label: 'Find…', shortcut: 'Ctrl+F', onSelect: run('grid.find') },
                { label: 'Replace…', shortcut: 'Ctrl+H', onSelect: run('grid.replace') },
                { label: 'Go to…', shortcut: 'Ctrl+G', onSelect: run('grid.goTo') },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'insert',
      label: 'Insert',
      groups: [
        { label: 'Sheets', items: [{ type: 'command', id: 'grid.insertSheet', size: 'large' }, { type: 'command', id: 'grid.insertRows', size: 'large' }, { type: 'command', id: 'grid.insertCols', size: 'large' }] },
        { label: 'Functions', items: [{ type: 'command', id: 'grid.insertFunction', size: 'large' }, { type: 'command', id: 'grid.autoSum', size: 'large' }] },
        { label: 'Date & time', items: [{ type: 'stack', items: [{ type: 'command', id: 'grid.insertDate', label: true }, { type: 'command', id: 'grid.insertTime', label: true }] }] },
      ],
    },
    {
      id: 'layout',
      label: 'Page Layout',
      groups: [
        {
          label: 'Page Setup',
          items: [
            {
              type: 'menu', label: 'Margins', icon: SquareDashedBottom, size: 'large', disabled: noS,
              items: () => (['normal', 'narrow', 'wide'] as const).map((m) => ({ label: { normal: 'Normal', narrow: 'Narrow', wide: 'Wide' }[m], checked: page()?.margins === m, onSelect: () => setPage({ margins: m }) })),
            },
            {
              type: 'menu', label: 'Orientation', icon: RectangleVertical, size: 'large', disabled: noS,
              items: () => (['portrait', 'landscape'] as const).map((o) => ({ label: o === 'portrait' ? 'Portrait' : 'Landscape', checked: page()?.orientation === o, onSelect: () => setPage({ orientation: o }) })),
            },
            {
              type: 'menu', label: 'Size', icon: FileText, size: 'large', disabled: noS,
              items: () => (['letter', 'a4', 'legal'] as const).map((p) => ({ label: { letter: 'Letter (8.5" × 11")', a4: 'A4 (210 × 297 mm)', legal: 'Legal (8.5" × 14")' }[p], checked: page()?.paper === p, onSelect: () => setPage({ paper: p }) })),
            },
          ],
        },
        {
          label: 'Sheet Options',
          items: [
            {
              type: 'menu', label: 'Print', icon: Grid3x3, size: 'large', disabled: noS,
              items: () => [
                { label: 'Print gridlines', checked: !!page()?.printGrid, onSelect: () => setPage({ printGrid: !page()?.printGrid }) },
                { label: 'Print headings', checked: !!page()?.printHeadings, onSelect: () => setPage({ printHeadings: !page()?.printHeadings }) },
              ],
            },
            { type: 'command', id: 'grid.print', size: 'large' },
          ],
        },
      ],
    },
    {
      id: 'formulas',
      label: 'Formulas',
      groups: [
        {
          label: 'Function Library',
          items: [
            { type: 'command', id: 'grid.insertFunction', size: 'large' },
            {
              type: 'split', id: 'grid.autoSum', icon: Sigma, size: 'large',
              menu: () => ['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN'].map((fn) => ({ label: fn, onSelect: () => { const s = S(); if (s) autoSum(s, fn); } })),
            },
            ...FN_CATEGORIES.map((cat) => ({
              type: 'menu' as const,
              label: cat,
              size: 'large' as const,
              disabled: noS,
              icon: { Math: Calculator, Statistical: Hash, Logical: Lightbulb, Text: Type, 'Date & Time': CalendarDays, Lookup: Link2, Financial: Landmark, Information: Info }[cat] ?? BookOpen,
              items: () => fnMenu(cat),
            })),
          ],
        },
        { label: 'Formula Auditing', items: [{ type: 'command', id: 'grid.showFormulas', size: 'large' }] },
      ],
    },
    {
      id: 'data',
      label: 'Data',
      groups: [
        { label: 'Sort & Filter', items: [{ type: 'stack', items: [{ type: 'command', id: 'grid.sortAsc', label: true }, { type: 'command', id: 'grid.sortDesc', label: true }] }, { type: 'command', id: 'grid.customSort', size: 'large' }, { type: 'command', id: 'grid.filter', size: 'large' }, { type: 'command', id: 'grid.clearFilter', size: 'large' }] },
        { label: 'Data Tools', items: [{ type: 'command', id: 'grid.removeDuplicates', size: 'large' }] },
      ],
    },
    {
      id: 'view',
      label: 'View',
      groups: [
        {
          label: 'Show',
          items: [{ type: 'stack', items: [{ type: 'command', id: 'grid.gridlines', label: true }, { type: 'command', id: 'grid.headings', label: true }, { type: 'command', id: 'grid.showFormulas', label: true }] }],
        },
        {
          label: 'Zoom',
          items: [{ type: 'command', id: 'grid.zoomIn', size: 'large' }, { type: 'command', id: 'grid.zoomOut', size: 'large' }, { type: 'command', id: 'grid.zoom100', size: 'large' }, { type: 'command', id: 'grid.zoomSelection', size: 'large' }],
        },
        {
          label: 'Window',
          items: [
            {
              type: 'menu', label: 'Freeze Panes', icon: Snowflake, size: 'large', disabled: noS,
              items: () => [
                { label: 'Freeze panes', hint: 'At the active cell', onSelect: run('grid.freezePanes') },
                { label: 'Freeze top row', onSelect: run('grid.freezeTopRow') },
                { label: 'Freeze first column', onSelect: run('grid.freezeFirstCol') },
                { separator: true },
                { label: 'Unfreeze panes', onSelect: run('grid.unfreeze') },
              ],
            },
          ],
        },
      ],
    },
  ];
}
