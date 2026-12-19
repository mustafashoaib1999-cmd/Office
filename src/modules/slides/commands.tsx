import {
  Undo2, Redo2, Plus, CopyPlus, Trash2, EyeOff, Scissors, Copy, ClipboardPaste, Bold, Italic, Underline, Strikethrough, AArrowUp, AArrowDown,
  RemoveFormatting, List, ListOrdered, IndentIncrease, IndentDecrease, AlignLeft, AlignCenter, AlignRight, AlignJustify, Type, Image as ImageIcon,
  Minus, MoveRight, BringToFront, SendToBack, ArrowUpToLine, ArrowDownToLine, Group, Ungroup, Crop, Play, PlayCircle, ZoomIn, ZoomOut, Maximize,
  PanelLeft, PanelRight, FileDown, Ban, Sparkles, MousePointerClick, Eye, ListVideo, ArrowUpFromLine, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart,
  AlignHorizontalJustifyStart, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  BoxSelect, PaintBucket, Columns3, Rows3, ChevronsLeftRight, ChevronsUpDown, Copy as CopyAll,
} from 'lucide-react';
import { registerCommands, type Command } from '../../services/commands';
import { platform } from '../../platform';
import { basename, extname } from '../../core/path';
import { toast, errorMessage, useUi } from '../../state/ui';
import { zoomStep } from '../../services/zoom';
import { active, curSlide, redo, undo, useSlides, addMedia, selected, select } from './store';
import { uid } from './model';
import * as act from './actions';

const D = () => active();
const has = () => !!D();
const hasSlide = () => !!D() && !!curSlide(D()!);
const hasSel = () => !!D()?.sel.length;
const textTarget = () => hasSel() || !!D()?.editing;

const IMAGE_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };
const MAX_IMAGE = 25 * 1024 * 1024;

async function choosePicture(): Promise<{ bytes: Uint8Array; mime: string; name: string } | null> {
  const paths = await platform().openDialog({ title: 'Insert picture', multiple: false, filters: [{ name: 'Pictures', extensions: Object.keys(IMAGE_MIME) }] });
  const path = paths?.[0];
  if (!path) return null;
  const bytes = await platform().readFile(path);
  if (bytes.length > MAX_IMAGE) throw new Error('Pictures larger than 25 MB are not supported.');
  const mime = IMAGE_MIME[extname(path)];
  if (!mime) throw new Error('Choose a PNG, JPEG, GIF, BMP, WebP or SVG picture.');
  return { bytes, mime, name: basename(path) };
}

export async function insertPicture() {
  try {
    const p = await choosePicture();
    if (p) await act.insertImage(p.bytes, p.mime, p.name);
  } catch (e) {
    toast('error', 'Could not insert the picture', errorMessage(e));
  }
}

/** Pick a picture for a fill or background; returns its media key. */
export async function pickImage(): Promise<string | null> {
  const d = D();
  if (!d) return null;
  try {
    const p = await choosePicture();
    if (!p) return null;
    const key = `new:${uid('m')}`;
    addMedia(d.id, key, { bytes: p.bytes, mime: p.mime, url: URL.createObjectURL(new Blob([p.bytes as BlobPart], { type: p.mime })) });
    return key;
  } catch (e) {
    toast('error', 'Could not use the picture', errorMessage(e));
    return null;
  }
}

export function previewAnimations() {
  const d = D();
  if (!d || !curSlide(d)) return;
  useSlides.getState().set({ preview: { id: d.id, slide: d.cur, kind: 'animations', t: Date.now() } });
}

export function previewTransition() {
  const d = D();
  if (!d || !curSlide(d)) return;
  useSlides.getState().set({ preview: { id: d.id, slide: d.cur, kind: 'transition', t: Date.now() } });
}

export function startShow(fromCurrent: boolean) {
  const d = D();
  if (!d) return;
  if (!d.pres.slides.length) return toast('info', 'Add a slide first');
  useUi.getState().setBackstage(false);
  let from = fromCurrent ? d.cur : 0;
  if (!fromCurrent) while (from < d.pres.slides.length - 1 && d.pres.slides[from].hidden) from++;
  useSlides.getState().set({ show: { id: d.id, from }, preview: null });
}

function cmd(id: string, label: string, icon: Command['icon'], run: () => unknown, extra: Partial<Command> = {}): Command {
  return {
    id,
    label,
    icon,
    category: 'Slides',
    modules: ['slides'],
    enabled: has,
    globalShortcut: false,
    run: () => {
      try {
        return run();
      } catch (e) {
        toast('warning', label.replace(/…$/, ''), errorMessage(e));
      }
    },
    ...extra,
  };
}

export function registerSlidesCommands(): () => void {
  return registerCommands([
    cmd('slides.undo', 'Undo', Undo2, () => undo(D()!.id), { shortcut: 'Ctrl+Z', enabled: () => !!D()?.past.length }),
    cmd('slides.redo', 'Redo', Redo2, () => redo(D()!.id), { shortcut: 'Ctrl+Y', altShortcuts: ['Ctrl+Shift+Z'], enabled: () => !!D()?.future.length }),

    // Slides
    cmd('slides.newSlide', 'New slide', Plus, () => act.addSlide(), { shortcut: 'Ctrl+M', description: 'Add a slide after the current one.' }),
    cmd('slides.duplicateSlide', 'Duplicate slide', CopyPlus, () => act.duplicateSlides(), { enabled: hasSlide }),
    cmd('slides.deleteSlide', 'Delete slide', Trash2, () => act.deleteSlides(), { enabled: hasSlide }),
    cmd('slides.hideSlide', 'Hide slide', EyeOff, () => act.toggleHidden(), { enabled: hasSlide, active: () => !!(D() && curSlide(D()!)?.hidden), description: 'Skip this slide in the slide show.' }),

    // Clipboard
    cmd('slides.cut', 'Cut', Scissors, () => act.copySelection(true), { shortcut: 'Ctrl+X', enabled: hasSel }),
    cmd('slides.copy', 'Copy', Copy, () => act.copySelection(), { shortcut: 'Ctrl+C', enabled: hasSel }),
    cmd('slides.paste', 'Paste', ClipboardPaste, () => act.pasteClip(), { shortcut: 'Ctrl+V', enabled: () => has() && !!useSlides.getState().clip }),
    cmd('slides.duplicate', 'Duplicate', CopyAll, () => act.duplicateSelection(), { shortcut: 'Ctrl+D', enabled: hasSel }),
    cmd('slides.delete', 'Delete', Trash2, () => act.deleteSelection(), { shortcut: 'Delete', enabled: hasSel }),
    cmd('slides.selectAll', 'Select all', BoxSelect, () => act.selectAll(), { shortcut: 'Ctrl+A', enabled: hasSlide }),

    // Font
    cmd('slides.bold', 'Bold', Bold, () => act.toggleRun('b'), { shortcut: 'Ctrl+B', enabled: textTarget, active: () => act.runActive('b') }),
    cmd('slides.italic', 'Italic', Italic, () => act.toggleRun('i'), { shortcut: 'Ctrl+I', enabled: textTarget, active: () => act.runActive('i') }),
    cmd('slides.underline', 'Underline', Underline, () => act.toggleRun('u'), { shortcut: 'Ctrl+U', enabled: textTarget, active: () => act.runActive('u') }),
    cmd('slides.strike', 'Strikethrough', Strikethrough, () => act.toggleRun('s'), { enabled: textTarget, active: () => act.runActive('s') }),
    cmd('slides.grow', 'Increase font size', AArrowUp, () => act.growFont(1), { shortcut: 'Ctrl+]', enabled: textTarget }),
    cmd('slides.shrink', 'Decrease font size', AArrowDown, () => act.growFont(-1), { shortcut: 'Ctrl+[', enabled: textTarget }),
    cmd('slides.clearFormat', 'Clear formatting', RemoveFormatting, () => act.clearFormatting(), { enabled: textTarget }),

    // Paragraph
    cmd('slides.bullets', 'Bullets', List, () => act.toggleList('char'), { enabled: textTarget }),
    cmd('slides.numbering', 'Numbering', ListOrdered, () => act.toggleList('num'), { enabled: textTarget }),
    cmd('slides.indent', 'Increase list level', IndentIncrease, () => act.changeLevel(1), { enabled: textTarget }),
    cmd('slides.outdent', 'Decrease list level', IndentDecrease, () => act.changeLevel(-1), { enabled: textTarget }),
    cmd('slides.alignLeft', 'Align left', AlignLeft, () => act.setAlign('l'), { shortcut: 'Ctrl+L', enabled: textTarget }),
    cmd('slides.alignCenter', 'Center', AlignCenter, () => act.setAlign('ctr'), { shortcut: 'Ctrl+E', enabled: textTarget }),
    cmd('slides.alignRight', 'Align right', AlignRight, () => act.setAlign('r'), { shortcut: 'Ctrl+R', enabled: textTarget }),
    cmd('slides.justify', 'Justify', AlignJustify, () => act.setAlign('just'), { shortcut: 'Ctrl+J', enabled: textTarget }),
    cmd('slides.anchorTop', 'Top', AlignVerticalJustifyStart, () => act.setAnchor('t'), { enabled: hasSel }),
    cmd('slides.anchorMiddle', 'Middle', AlignVerticalJustifyCenter, () => act.setAnchor('ctr'), { enabled: hasSel }),
    cmd('slides.anchorBottom', 'Bottom', AlignVerticalJustifyEnd, () => act.setAnchor('b'), { enabled: hasSel }),

    // Insert
    cmd('slides.textBox', 'Text box', Type, () => useSlides.getState().set({ tool: 'text' }), { enabled: hasSlide, description: 'Click or drag on the slide to add a text box.', active: () => useSlides.getState().tool === 'text' }),
    cmd('slides.picture', 'Pictures', ImageIcon, () => insertPicture(), { enabled: hasSlide, description: 'Insert a picture from this computer.' }),
    cmd('slides.line', 'Line', Minus, () => useSlides.getState().set({ tool: 'line' }), { enabled: hasSlide, description: 'Drag on the slide to draw a line.', active: () => useSlides.getState().tool === 'line' }),
    cmd('slides.arrow', 'Arrow', MoveRight, () => useSlides.getState().set({ tool: 'arrow' }), { enabled: hasSlide, description: 'Drag on the slide to draw an arrow.', active: () => useSlides.getState().tool === 'arrow' }),

    // Arrange
    cmd('slides.front', 'Bring to front', BringToFront, () => act.zOrder('front'), { enabled: hasSel }),
    cmd('slides.back', 'Send to back', SendToBack, () => act.zOrder('back'), { enabled: hasSel }),
    cmd('slides.forward', 'Bring forward', ArrowUpToLine, () => act.zOrder('forward'), { enabled: hasSel }),
    cmd('slides.backward', 'Send backward', ArrowDownToLine, () => act.zOrder('backward'), { enabled: hasSel }),
    cmd('slides.group', 'Group', Group, () => act.group(), { shortcut: 'Ctrl+G', enabled: () => (D()?.sel.length ?? 0) > 1 }),
    cmd('slides.ungroup', 'Ungroup', Ungroup, () => act.ungroup(), { shortcut: 'Ctrl+Shift+G', enabled: () => !!D() && curSlide(D()!)?.elements.some((e) => e.kind === 'group' && D()!.sel.includes(e.id)) === true }),
    cmd('slides.alignObjLeft', 'Align left', AlignStartVertical, () => act.align('left'), { enabled: hasSel }),
    cmd('slides.alignObjCenter', 'Align center', AlignCenterVertical, () => act.align('center'), { enabled: hasSel }),
    cmd('slides.alignObjRight', 'Align right', AlignEndVertical, () => act.align('right'), { enabled: hasSel }),
    cmd('slides.alignObjTop', 'Align top', AlignStartHorizontal, () => act.align('top'), { enabled: hasSel }),
    cmd('slides.alignObjMiddle', 'Align middle', AlignCenterHorizontal, () => act.align('middle'), { enabled: hasSel }),
    cmd('slides.alignObjBottom', 'Align bottom', AlignEndHorizontal, () => act.align('bottom'), { enabled: hasSel }),
    cmd('slides.distH', 'Distribute horizontally', ChevronsLeftRight, () => act.distribute('h'), { enabled: () => (D()?.sel.length ?? 0) > 2 }),
    cmd('slides.distV', 'Distribute vertically', ChevronsUpDown, () => act.distribute('v'), { enabled: () => (D()?.sel.length ?? 0) > 2 }),
    cmd('slides.crop', 'Crop', Crop, () => act.toggleCrop(), { enabled: () => !!D() && selected(D()!).some((e) => e.kind === 'image'), active: () => !!D()?.cropping, description: 'Drag the black handles to crop the picture. Press Esc when done.' }),

    // Table
    cmd('slides.rowAbove', 'Insert above', ArrowUpFromLine, () => act.tableOp('rowAbove'), { enabled: act.tableSelected }),
    cmd('slides.rowBelow', 'Insert below', ArrowDownToLine, () => act.tableOp('rowBelow'), { enabled: act.tableSelected }),
    cmd('slides.colLeft', 'Insert left', AlignHorizontalJustifyStart, () => act.tableOp('colLeft'), { enabled: act.tableSelected }),
    cmd('slides.colRight', 'Insert right', AlignHorizontalJustifyEnd, () => act.tableOp('colRight'), { enabled: act.tableSelected }),
    cmd('slides.delRow', 'Delete row', Rows3, () => act.tableOp('delRow'), { enabled: act.tableSelected }),
    cmd('slides.delCol', 'Delete column', Columns3, () => act.tableOp('delCol'), { enabled: act.tableSelected }),
    cmd('slides.tableCenter', 'Center table', AlignHorizontalJustifyCenter, () => act.align('center'), { enabled: act.tableSelected }),

    // Transitions
    ...(['none', 'fade', 'push', 'wipe', 'cover', 'split', 'zoom'] as const).map((t) =>
      cmd(`slides.t.${t}`, t === 'none' ? 'None' : t[0].toUpperCase() + t.slice(1), t === 'none' ? Ban : Sparkles, () => act.setTransition(t), {
        enabled: hasSlide,
        active: () => {
          const s = D() && curSlide(D()!);
          return (s?.transition?.type ?? 'none') === t || (t === 'fade' && s?.transition?.type === 'other');
        },
      }),
    ),
    cmd('slides.tToAll', 'Apply to all', CopyAll, () => act.transitionToAll(), { enabled: hasSlide, description: 'Use this slide’s transition on every slide.' }),
    cmd('slides.tPreview', 'Preview', Eye, () => previewTransition(), { enabled: hasSlide }),

    // Animations
    ...(['none', 'appear', 'fade', 'fly', 'wipe', 'zoom'] as const).map((a) =>
      cmd(`slides.a.${a}`, a === 'none' ? 'None' : a === 'fly' ? 'Fly In' : a[0].toUpperCase() + a.slice(1), a === 'none' ? Ban : MousePointerClick, () => act.addAnimation(a), {
        enabled: hasSel,
        active: () => {
          const d = D();
          if (!d || !d.sel.length) return false;
          const list = act.animsOfSelection(d);
          return a === 'none' ? false : list.length > 0 && list.every((x) => x.effect === a);
        },
      }),
    ),
    cmd('slides.aPane', 'Animation pane', ListVideo, () => useSlides.getState().set({ panel: true, panelTab: 'animations' }), { active: () => useSlides.getState().panel && useSlides.getState().panelTab === 'animations' }),
    cmd('slides.aPreview', 'Preview', Eye, () => previewAnimations(), { enabled: () => !!D() && !!curSlide(D()!)?.anims.length }),

    // Slide show
    cmd('slides.showStart', 'From beginning', Play, () => startShow(false), { shortcut: 'F5', globalShortcut: true, enabled: hasSlide }),
    cmd('slides.showCurrent', 'From current slide', PlayCircle, () => startShow(true), { shortcut: 'Shift+F5', globalShortcut: true, enabled: hasSlide }),

    // View
    cmd('slides.zoomIn', 'Zoom in', ZoomIn, () => zoomStep(1)),
    cmd('slides.zoomOut', 'Zoom out', ZoomOut, () => zoomStep(-1)),
    cmd('slides.fit', 'Fit to window', Maximize, () => useSlides.getState().set({ zoom: 'fit' }), { active: () => useSlides.getState().zoom === 'fit' }),
    cmd('slides.thumbs', 'Slide thumbnails', PanelLeft, () => useSlides.getState().set({ thumbs: !useSlides.getState().thumbs }), { active: () => useSlides.getState().thumbs }),
    cmd('slides.panel', 'Format pane', PanelRight, () => useSlides.getState().set({ panel: !useSlides.getState().panel }), { active: () => useSlides.getState().panel }),

    cmd('slides.formatBg', 'Format background', PaintBucket, () => { const d = D()!; select(d.id, { sel: [], editing: null }); useSlides.getState().set({ panel: true, panelTab: 'format' }); }, { enabled: hasSlide, description: 'Solid, gradient or picture background for this slide or all slides.' }),
    cmd('slides.formatPane', 'Format pane', PanelRight, () => useSlides.getState().set({ panel: true, panelTab: 'format' }), { description: 'Exact size, position, rotation, fill and outline.' }),

    // Export
    cmd(
      'slides.exportPdf',
      'Export to PDF',
      FileDown,
      () => {
        toast('info', 'Save as PDF', 'In the print dialog choose “Save as PDF” (Windows) or “Print to File” → PDF (Linux). Each slide becomes one page.');
        useUi.getState().setBackstage(false);
        setTimeout(() => window.print(), 50);
      },
      { enabled: hasSlide, description: 'Create a PDF with one page per slide, at the slide’s size.' },
    ),
  ]);
}
