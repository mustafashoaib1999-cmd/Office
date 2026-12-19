import { LayoutTemplate, Shapes, Baseline, PaintBucket, PenLine, Layers, AlignCenterHorizontal, Type, Palette, RectangleHorizontal, MoveHorizontal } from 'lucide-react';
import type { RibbonTab } from '../../components/Ribbon';
import type { MenuItem } from '../../components/Menu';
import { runCommand } from '../../services/commands';
import { TablePicker } from '../docs/TablePicker';
import { FONTS } from '../docs/ribbon';
import { BUILTIN_THEMES, FONT_PAIRS, cssColor, type Anim, type Dir, type Theme } from './model';
import { GEOMS } from './geometry';
import { active, curSlide, selected, useSlides } from './store';
import { textEditor, editorRunAttrs } from './textEdit';
import * as act from './actions';
import { SIZES } from './Panel';

const D = () => active();
const noText = () => !D() || (!D()!.sel.length && !D()!.editing);

const TEXT_COLORS: [string, string][] = [
  ['tx1', 'Text'], ['bg1', 'Background'], ['accent1', 'Accent 1'], ['accent2', 'Accent 2'], ['accent3', 'Accent 3'], ['accent4', 'Accent 4'], ['accent5', 'Accent 5'], ['accent6', 'Accent 6'],
  ['#000000', 'Black'], ['#7F7F7F', 'Grey'], ['#FFFFFF', 'White'], ['#C00000', 'Dark red'], ['#FF0000', 'Red'], ['#FFC000', 'Orange'], ['#FFFF00', 'Yellow'], ['#00B050', 'Green'], ['#00B0F0', 'Light blue'], ['#0070C0', 'Blue'], ['#7030A0', 'Purple'],
];
const SIZES_PT = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96];

function swatch(color: string): MenuItem['icon'] {
  return ((p: { size?: number }) => {
    const d = D();
    const c = d ? cssColor(color, d.pres.theme, d.pres.clrMap) : color;
    return <span className="menu-swatch" style={{ background: c, width: p.size, height: p.size }} />;
  }) as never;
}

function colorMenu(apply: (c: string | null) => void, none?: string): MenuItem[] {
  return [
    ...TEXT_COLORS.map(([c, name]) => ({ label: name, icon: swatch(c), onSelect: () => apply(c) })),
    ...(none ? [{ separator: true } as MenuItem, { label: none, onSelect: () => apply(null) }] : []),
  ];
}

function curFont(): { font: string; sz: number } {
  const d = D();
  if (!d) return { font: '', sz: 18 };
  if (textEditor()) {
    const a = editorRunAttrs();
    const base = d.sel[0] ? selected(d)[0] : undefined;
    const eff = base ? act.effectiveRun(d, base) : { font: d.pres.theme.fonts.minor, sz: 18 };
    let f = (a?.font as string | undefined) ?? eff.font;
    if (f === '+mj-lt') f = d.pres.theme.fonts.major;
    if (f === '+mn-lt') f = d.pres.theme.fonts.minor;
    return { font: f, sz: Number(a?.sz) || eff.sz };
  }
  const e = selected(d)[0];
  if (!e) return { font: '', sz: 18 };
  const r = act.effectiveRun(d, e);
  return { font: r.font, sz: r.sz };
}

function layoutMenu(run: (id: string) => void): MenuItem[] {
  const d = D();
  if (!d) return [];
  return d.pres.layouts.map((l) => ({ label: l.name, onSelect: () => run(l.id) }));
}

function shapeMenu(): MenuItem[] {
  const groups: [string, string][] = [['lines', 'Lines'], ['basic', 'Basic shapes'], ['arrows', 'Block arrows'], ['flow', 'Flowchart'], ['stars', 'Stars']];
  return groups.map(([g, label]) => ({
    label,
    submenu: [
      ...(g === 'lines' ? [{ label: 'Line', onSelect: () => void runCommand('slides.line') }, { label: 'Arrow', onSelect: () => void runCommand('slides.arrow') }] : []),
      ...Object.entries(GEOMS)
        .filter(([k, v]) => v.menu === g && k !== 'line')
        .map(([k, v]) => ({ label: v.label, onSelect: () => useSlides.getState().set({ tool: k }) })),
    ],
  }));
}

function arrangeMenu(): MenuItem[] {
  const c = (id: string, label: string, disabled = !D()?.sel.length): MenuItem => ({ label, onSelect: () => void runCommand(id), disabled });
  const n = D()?.sel.length ?? 0;
  return [
    c('slides.front', 'Bring to front'), c('slides.forward', 'Bring forward'), c('slides.backward', 'Send backward'), c('slides.back', 'Send to back'),
    { separator: true },
    c('slides.group', 'Group', n < 2), c('slides.ungroup', 'Ungroup'),
    { separator: true },
    {
      label: 'Align',
      disabled: !n,
      submenu: [
        c('slides.alignObjLeft', 'Align left'), c('slides.alignObjCenter', 'Align center'), c('slides.alignObjRight', 'Align right'),
        { separator: true },
        c('slides.alignObjTop', 'Align top'), c('slides.alignObjMiddle', 'Align middle'), c('slides.alignObjBottom', 'Align bottom'),
        { separator: true },
        c('slides.distH', 'Distribute horizontally', n < 3), c('slides.distV', 'Distribute vertically', n < 3),
      ],
    },
  ];
}

function ThemeGallery() {
  const d = D();
  const cur = d?.pres.theme;
  const same = (t: Theme) => !!cur && t.name === cur.name && t.colors.accent1.toLowerCase() === cur.colors.accent1?.toLowerCase();
  const themes = [...BUILTIN_THEMES];
  const custom = cur && !themes.some(same) ? cur : null;
  return (
    <div className="sl-theme-gallery" role="listbox" aria-label="Themes">
      {custom && <ThemeChip t={custom} on label={`${custom.name || 'Current'} (this file)`} />}
      {themes.map((t) => (
        <ThemeChip key={t.name} t={t} on={same(t)} label={t.name} disabled={!d} />
      ))}
    </div>
  );
}

function ThemeChip({ t, on, label, disabled }: { t: Theme; on: boolean; label: string; disabled?: boolean }) {
  return (
    <button
      className={`sl-theme-chip${on ? ' on' : ''}`}
      role="option"
      aria-selected={on}
      title={`${label} — ${t.fonts.major} / ${t.fonts.minor}`}
      disabled={disabled}
      data-theme={t.name}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => act.applyTheme(t)}
      style={{ background: t.colors.lt1, color: t.colors.dk1, fontFamily: t.fonts.major }}
    >
      <span className="sl-theme-aa">Aa</span>
      <span className="sl-theme-bars">
        {(['accent1', 'accent2', 'accent3', 'accent4'] as const).map((k) => (
          <i key={k} style={{ background: t.colors[k] }} />
        ))}
      </span>
      <span className="sl-theme-name">{label}</span>
    </button>
  );
}

const DIRS: [Dir, string][] = [['l', 'From right'], ['r', 'From left'], ['t', 'From bottom'], ['b', 'From top']];
const ANIM_DIRS: [Dir, string][] = [['b', 'From bottom'], ['l', 'From left'], ['r', 'From right'], ['t', 'From top']];

const durOpts = (list: number[]) => list.map((v) => ({ label: `${(v / 1000).toFixed(2)} s`, value: String(v) }));
const tr = () => {
  const d = D();
  return d ? curSlide(d)?.transition : undefined;
};
const selAnims = (): Anim[] => {
  const d = D();
  return d ? act.animsOfSelection(d) : [];
};

export function slidesRibbon(): RibbonTab[] {
  return [
    {
      id: 'home',
      label: 'Home',
      groups: [
        {
          label: 'Clipboard',
          items: [
            { type: 'command', id: 'slides.paste', size: 'large' },
            { type: 'stack', items: [{ type: 'command', id: 'slides.cut', label: true }, { type: 'command', id: 'slides.copy', label: true }, { type: 'command', id: 'slides.duplicate', label: true }] },
          ],
        },
        {
          label: 'Slides',
          items: [
            { type: 'split', id: 'slides.newSlide', icon: LayoutTemplate, size: 'large', menu: () => layoutMenu((id) => act.addSlide(id)) },
            {
              type: 'stack',
              items: [
                { type: 'menu', label: 'Layout', icon: LayoutTemplate, showLabel: true, title: 'Change the layout of the selected slides', disabled: () => !D() || !curSlide(D()!), items: () => layoutMenu((id) => act.setLayout(id)) },
                { type: 'command', id: 'slides.duplicateSlide', label: true },
                { type: 'command', id: 'slides.deleteSlide', label: true },
              ],
            },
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
                      type: 'select', id: 'slides.font', title: 'Font', width: 140, editable: true, disabled: noText,
                      options: () => {
                        const d = D();
                        const th = d ? [d.pres.theme.fonts.major, d.pres.theme.fonts.minor] : [];
                        return [...new Set([...th, ...FONTS])].map((f) => ({ label: f, value: f, style: { fontFamily: f } }));
                      },
                      value: () => curFont().font,
                      onChange: (v) => v.trim() && act.setRunProp({ font: v.trim() }),
                    },
                    {
                      type: 'select', id: 'slides.size', title: 'Font size', width: 58, editable: true, disabled: noText,
                      options: () => SIZES_PT.map((s) => ({ label: String(s), value: String(s) })),
                      value: () => String(Math.round(curFont().sz * 10) / 10),
                      onChange: (v) => {
                        const n = parseFloat(v);
                        if (n >= 1 && n <= 4000) act.setRunProp({ sz: n });
                      },
                    },
                    { type: 'command', id: 'slides.grow' },
                    { type: 'command', id: 'slides.shrink' },
                    { type: 'command', id: 'slides.clearFormat' },
                  ],
                },
                {
                  type: 'row',
                  items: [
                    { type: 'command', id: 'slides.bold' },
                    { type: 'command', id: 'slides.italic' },
                    { type: 'command', id: 'slides.underline' },
                    { type: 'command', id: 'slides.strike' },
                    { type: 'menu', label: 'Font colour', icon: Baseline, title: 'Font colour', disabled: noText, items: () => colorMenu((c) => c && act.setRunProp({ color: c })) },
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
                { type: 'row', items: [{ type: 'command', id: 'slides.bullets' }, { type: 'command', id: 'slides.numbering' }, { type: 'command', id: 'slides.outdent' }, { type: 'command', id: 'slides.indent' }] },
                { type: 'row', items: [{ type: 'command', id: 'slides.alignLeft' }, { type: 'command', id: 'slides.alignCenter' }, { type: 'command', id: 'slides.alignRight' }, { type: 'command', id: 'slides.justify' }] },
                { type: 'row', items: [{ type: 'command', id: 'slides.anchorTop' }, { type: 'command', id: 'slides.anchorMiddle' }, { type: 'command', id: 'slides.anchorBottom' }] },
              ],
            },
          ],
        },
        {
          label: 'Drawing',
          items: [
            { type: 'menu', label: 'Shapes', icon: Shapes, size: 'large', showLabel: true, title: 'Insert a shape', disabled: () => !D() || !curSlide(D()!), items: shapeMenu },
            { type: 'menu', label: 'Arrange', icon: Layers, size: 'large', showLabel: true, title: 'Order, group and align objects', disabled: () => !D()?.sel.length, items: arrangeMenu },
            {
              type: 'stack',
              items: [
                { type: 'menu', label: 'Shape fill', icon: PaintBucket, showLabel: true, title: 'Shape fill', disabled: () => !D()?.sel.length, items: () => colorMenu((c) => act.setFill(c ? { type: 'solid', color: c } : { type: 'none' }), 'No fill') },
                { type: 'menu', label: 'Shape outline', icon: PenLine, showLabel: true, title: 'Shape outline', disabled: () => !D()?.sel.length, items: () => colorMenu((c) => act.setLine({ color: c }), 'No outline') },
              ],
            },
          ],
        },
        { label: 'Editing', items: [{ type: 'command', id: 'slides.selectAll', label: true }] },
      ],
    },
    {
      id: 'insert',
      label: 'Insert',
      groups: [
        { label: 'Slides', items: [{ type: 'split', id: 'slides.newSlide', icon: LayoutTemplate, size: 'large', menu: () => layoutMenu((id) => act.addSlide(id)) }] },
        { label: 'Tables', items: [{ type: 'custom', render: () => <TablePicker command="slides.table" disabled={!D() || !curSlide(D()!)} onPick={(r, c) => act.insertTable(r, c)} /> }] },
        { label: 'Images', items: [{ type: 'command', id: 'slides.picture', size: 'large', label: true }] },
        {
          label: 'Illustrations',
          items: [
            { type: 'menu', label: 'Shapes', icon: Shapes, size: 'large', showLabel: true, title: 'Insert a shape', disabled: () => !D() || !curSlide(D()!), items: shapeMenu },
            { type: 'stack', items: [{ type: 'command', id: 'slides.line', label: true }, { type: 'command', id: 'slides.arrow', label: true }] },
          ],
        },
        { label: 'Text', items: [{ type: 'command', id: 'slides.textBox', size: 'large', label: true }] },
      ],
    },
    {
      id: 'design',
      label: 'Design',
      groups: [
        { label: 'Themes', items: [{ type: 'custom', render: () => <ThemeGallery /> }] },
        {
          label: 'Variants',
          items: [
            {
              type: 'stack',
              items: [
                { type: 'menu', label: 'Fonts', icon: Type, showLabel: true, title: 'Theme fonts for headings and body', disabled: () => !D(), items: () => FONT_PAIRS.map((f) => ({ label: f.name, onSelect: () => act.applyFonts(f.major, f.minor) })) },
                {
                  type: 'menu', label: 'Colours', icon: Palette, showLabel: true, title: 'Use the colours of another theme, keep the fonts', disabled: () => !D(),
                  items: () => BUILTIN_THEMES.map((t) => ({ label: t.name, icon: (() => <span className="menu-swatch" style={{ background: t.colors.accent1 }} />) as never, onSelect: () => act.applyTheme({ ...t, fonts: { ...D()!.pres.theme.fonts } }) })),
                },
              ],
            },
          ],
        },
        {
          label: 'Customize',
          items: [
            { type: 'menu', label: 'Slide size', icon: RectangleHorizontal, size: 'large', showLabel: true, title: 'Change the slide size (content is scaled)', disabled: () => !D(), items: () => SIZES.map((s) => ({ label: s.label, onSelect: () => act.setSlideSize(s.w, s.h) })) },
            { type: 'command', id: 'slides.formatBg', size: 'large', label: true },
          ],
        },
      ],
    },
    {
      id: 'transitions',
      label: 'Transitions',
      groups: [
        { label: 'Preview', items: [{ type: 'command', id: 'slides.tPreview', size: 'large', label: true }] },
        {
          label: 'Transition to This Slide',
          items: [
            { type: 'row', items: ['none', 'fade', 'push', 'wipe', 'cover', 'split', 'zoom'].map((t) => ({ type: 'command', id: `slides.t.${t}`, size: 'large', label: true }) as const) },
            {
              type: 'menu', label: 'Effect options', icon: MoveHorizontal, size: 'large', showLabel: true, title: 'Direction of the transition',
              disabled: () => !['push', 'wipe', 'cover', 'split'].includes(tr()?.type ?? ''),
              items: () => (tr()?.type === 'split' ? [['l', 'Horizontal'], ['t', 'Vertical']] as [Dir, string][] : DIRS).map(([dir, label]) => ({ label, onSelect: () => act.setTransitionProp({ dir }) })),
            },
          ],
        },
        {
          label: 'Timing',
          items: [
            {
              type: 'stack',
              items: [
                {
                  type: 'select', id: 'slides.tDur', title: 'Duration', width: 82, editable: true, disabled: () => !tr() || tr()!.type === 'none',
                  options: () => durOpts([300, 500, 700, 1000, 1500, 2000]),
                  value: () => String(tr()?.dur ?? 700),
                  onChange: (v) => {
                    const n = parseFloat(v);
                    if (n > 0) act.setTransitionProp({ dur: n < 20 ? n * 1000 : n });
                  },
                },
                {
                  type: 'select', id: 'slides.tAfter', title: 'Advance after (seconds); empty = on click', width: 82, editable: true, disabled: () => !D() || !curSlide(D()!),
                  options: () => [{ label: 'On click', value: '' }, ...[2, 3, 5, 10, 15, 30].map((s) => ({ label: `After ${s} s`, value: String(s * 1000) }))],
                  value: () => (tr()?.advAfter !== undefined ? String(tr()!.advAfter) : ''),
                  onChange: (v) => {
                    const n = parseFloat(v);
                    act.setTransitionProp({ advAfter: !v.trim() || isNaN(n) ? null : n < 1000 ? n * 1000 : n });
                  },
                },
              ],
            },
            { type: 'command', id: 'slides.tToAll', size: 'large', label: true },
          ],
        },
      ],
    },
    {
      id: 'animations',
      label: 'Animations',
      groups: [
        { label: 'Preview', items: [{ type: 'command', id: 'slides.aPreview', size: 'large', label: true }] },
        {
          label: 'Animation',
          items: [
            { type: 'row', items: ['none', 'appear', 'fade', 'fly', 'wipe', 'zoom'].map((a) => ({ type: 'command', id: `slides.a.${a}`, size: 'large', label: true }) as const) },
            {
              type: 'menu', label: 'Effect options', icon: MoveHorizontal, size: 'large', showLabel: true, title: 'Direction of the animation',
              disabled: () => !selAnims().some((a) => a.effect === 'fly' || a.effect === 'wipe'),
              items: () => ANIM_DIRS.map(([dir, label]) => ({ label, onSelect: () => act.setAnimProp(selAnims().map((a) => a.id), { dir }) })),
            },
          ],
        },
        {
          label: 'Timing',
          items: [
            {
              type: 'stack',
              items: [
                {
                  type: 'select', id: 'slides.aStart', title: 'Start', width: 128, disabled: () => !selAnims().length,
                  options: () => [{ label: 'On click', value: 'click' }, { label: 'With previous', value: 'with' }, { label: 'After previous', value: 'after' }],
                  value: () => selAnims()[0]?.trigger ?? 'click',
                  onChange: (v) => act.setAnimProp(selAnims().map((a) => a.id), { trigger: v as Anim['trigger'] }),
                },
                {
                  type: 'select', id: 'slides.aDur', title: 'Duration', width: 128, editable: true, disabled: () => !selAnims().length,
                  options: () => durOpts([250, 500, 750, 1000, 1500, 2000]),
                  value: () => String(selAnims()[0]?.dur ?? 500),
                  onChange: (v) => {
                    const n = parseFloat(v);
                    if (n > 0) act.setAnimProp(selAnims().map((a) => a.id), { dur: n < 20 ? n * 1000 : n });
                  },
                },
                {
                  type: 'select', id: 'slides.aDelay', title: 'Delay', width: 128, editable: true, disabled: () => !selAnims().length,
                  options: () => durOpts([0, 250, 500, 1000, 2000]),
                  value: () => String(selAnims()[0]?.delay ?? 0),
                  onChange: (v) => {
                    const n = parseFloat(v);
                    if (n >= 0) act.setAnimProp(selAnims().map((a) => a.id), { delay: n < 20 ? n * 1000 : n });
                  },
                },
              ],
            },
          ],
        },
        { label: 'Advanced', items: [{ type: 'command', id: 'slides.aPane', size: 'large', label: true }] },
      ],
    },
    {
      id: 'show',
      label: 'Slide Show',
      groups: [
        { label: 'Start Slide Show', items: [{ type: 'command', id: 'slides.showStart', size: 'large', label: true }, { type: 'command', id: 'slides.showCurrent', size: 'large', label: true }] },
        { label: 'Set Up', items: [{ type: 'command', id: 'slides.hideSlide', size: 'large', label: true }] },
      ],
    },
    {
      id: 'view',
      label: 'View',
      groups: [
        { label: 'Zoom', items: [{ type: 'command', id: 'slides.fit', size: 'large', label: true }, { type: 'stack', items: [{ type: 'command', id: 'slides.zoomIn', label: true }, { type: 'command', id: 'slides.zoomOut', label: true }] }] },
        { label: 'Show', items: [{ type: 'stack', items: [{ type: 'command', id: 'slides.thumbs', label: true }, { type: 'command', id: 'slides.panel', label: true }] }] },
        { label: 'Export', items: [{ type: 'command', id: 'slides.exportPdf', size: 'large', label: true }] },
      ],
    },
    {
      id: 'shapeFormat',
      label: 'Shape Format',
      contextual: () => !!D()?.sel.length && !act.tableSelected(),
      groups: [
        { label: 'Insert Shapes', items: [{ type: 'menu', label: 'Shapes', icon: Shapes, size: 'large', showLabel: true, items: shapeMenu }] },
        {
          label: 'Shape Styles',
          items: [
            {
              type: 'stack',
              items: [
                { type: 'menu', label: 'Shape fill', icon: PaintBucket, showLabel: true, items: () => colorMenu((c) => act.setFill(c ? { type: 'solid', color: c } : { type: 'none' }), 'No fill') },
                { type: 'menu', label: 'Shape outline', icon: PenLine, showLabel: true, items: () => colorMenu((c) => act.setLine({ color: c }), 'No outline') },
                {
                  type: 'menu', label: 'Change shape', icon: Shapes, showLabel: true, title: 'Keep the text and formatting, change the outline',
                  items: () => Object.entries(GEOMS).filter(([, v]) => v.menu && v.menu !== 'lines').map(([k, v]) => ({ label: v.label, onSelect: () => act.setGeom(k) })),
                },
              ],
            },
          ],
        },
        { label: 'Arrange', items: [{ type: 'menu', label: 'Arrange', icon: Layers, size: 'large', showLabel: true, items: arrangeMenu }, { type: 'menu', label: 'Align', icon: AlignCenterHorizontal, size: 'large', showLabel: true, items: () => (arrangeMenu().at(-1)?.submenu ?? []) }] },
        { label: 'Picture', items: [{ type: 'command', id: 'slides.crop', size: 'large', label: true }] },
        { label: 'Size', items: [{ type: 'command', id: 'slides.formatPane', size: 'large', label: true }] },
      ],
    },
    {
      id: 'table',
      label: 'Table',
      contextual: () => act.tableSelected(),
      groups: [
        {
          label: 'Rows & Columns',
          items: [
            { type: 'command', id: 'slides.delRow', size: 'large', label: true },
            { type: 'command', id: 'slides.delCol', size: 'large', label: true },
            { type: 'stack', items: [{ type: 'command', id: 'slides.rowAbove', label: true }, { type: 'command', id: 'slides.rowBelow', label: true }] },
            { type: 'stack', items: [{ type: 'command', id: 'slides.colLeft', label: true }, { type: 'command', id: 'slides.colRight', label: true }] },
          ],
        },
        { label: 'Cell', items: [{ type: 'menu', label: 'Cell fill', icon: PaintBucket, size: 'large', showLabel: true, items: () => colorMenu((c) => act.setFill(c ? { type: 'solid', color: c } : { type: 'none' }), 'No fill') }] },
        { label: 'Options', items: [{ type: 'command', id: 'slides.formatPane', size: 'large', label: true }] },
      ],
    },
  ];
}

