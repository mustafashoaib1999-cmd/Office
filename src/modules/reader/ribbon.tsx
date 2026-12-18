import { Highlighter, Palette, Percent } from 'lucide-react';
import { annotsOf, HIGHLIGHT_COLORS } from './annotations';
import { recolor, useAnnotUi } from './annotActions';
import type { RibbonTab } from '../../components/Ribbon';
import { activeReaderDoc, useReader, ZOOM_STEPS } from './session';

const setZoom = (z: number) => {
  const d = activeReaderDoc();
  if (d) useReader.getState().patch(d.id, { zoom: z, fit: null });
};

const highlightSplit = {
  type: 'split' as const,
  id: 'reader.highlight',
  icon: Highlighter,
  size: 'large' as const,
  swatch: () => useAnnotUi.getState().color,
  menu: () =>
    HIGHLIGHT_COLORS.map((c) => ({
      label: c.name,
      checked: useAnnotUi.getState().color === c.value,
      onSelect: () => useAnnotUi.getState().set({ color: c.value, tool: 'highlight' }),
    })),
};

/** Change the colour of the selected highlight, or of every highlight when none is selected. */
const recolorMenu = {
  type: 'menu' as const,
  label: 'Highlight colour',
  icon: Palette,
  size: 'large' as const,
  disabled: () => {
    const d = activeReaderDoc();
    return !d || !annotsOf(d.id).some((a) => a.kind === 'highlight');
  },
  items: () => {
    const d = activeReaderDoc();
    if (!d) return [];
    const open = useAnnotUi.getState().open;
    const sel = open?.doc === d.id ? annotsOf(d.id).find((a) => a.id === open.id && a.kind === 'highlight') : undefined;
    const targets = sel ? [sel] : annotsOf(d.id).filter((a) => a.kind === 'highlight');
    return [
      { label: sel ? 'Selected highlight:' : `All ${targets.length} highlights:`, disabled: true },
      ...HIGHLIGHT_COLORS.map((c) => ({
        label: c.name,
        checked: targets.every((a) => a.color.toLowerCase() === c.value),
        onSelect: () => recolor(d.id, targets.map((a) => a.id), c.value),
      })),
    ];
  },
};

const saveGroup = {
  label: 'Save',
  items: [
    { type: 'command' as const, id: 'file.save', size: 'large' as const },
    { type: 'stack' as const, items: [{ type: 'command' as const, id: 'file.saveCopy', label: true }, { type: 'command' as const, id: 'file.saveAs', label: true }] },
  ],
};

export function readerRibbon(): RibbonTab[] {
  const zoomMenu = {
    type: 'menu' as const,
    label: 'Zoom',
    icon: Percent,
    size: 'large' as const,
    disabled: () => !activeReaderDoc(),
    items: () => ZOOM_STEPS.filter((z) => z >= 0.5).map((z) => ({ label: `${Math.round(z * 100)}%`, onSelect: () => setZoom(z) })),
  };
  return [
    {
      id: 'home',
      label: 'Home',
      groups: [
        { label: 'Clipboard', items: [{ type: 'command', id: 'reader.copy', size: 'large' }] },
        { label: 'Annotate', items: [highlightSplit, { type: 'command', id: 'reader.note', size: 'large' }] },
        {
          label: 'Navigate',
          items: [
            { type: 'command', id: 'reader.prevPage', size: 'large' },
            { type: 'command', id: 'reader.nextPage', size: 'large' },
            { type: 'stack', items: [{ type: 'command', id: 'reader.firstPage', label: true }, { type: 'command', id: 'reader.lastPage', label: true }, { type: 'command', id: 'reader.goToPage', label: true }] },
          ],
        },
        {
          label: 'Zoom',
          items: [
            { type: 'command', id: 'reader.zoomIn', size: 'large' },
            { type: 'command', id: 'reader.zoomOut', size: 'large' },
            { type: 'stack', items: [{ type: 'command', id: 'reader.fitWidth', label: true }, { type: 'command', id: 'reader.fitPage', label: true }, { type: 'command', id: 'reader.actualSize', label: true }] },
          ],
        },
        { label: 'Rotate', items: [{ type: 'command', id: 'reader.rotateCcw', size: 'large' }, { type: 'command', id: 'reader.rotateCw', size: 'large' }] },
        { label: 'Find', items: [{ type: 'command', id: 'reader.find', size: 'large' }] },
        { label: 'Print', items: [{ type: 'command', id: 'reader.print', size: 'large' }] },
      ],
    },
    {
      id: 'comment',
      label: 'Comment',
      groups: [
        { label: 'Tools', items: [{ type: 'command', id: 'reader.selectTool', size: 'large' }, highlightSplit, { type: 'command', id: 'reader.note', size: 'large' }] },
        {
          label: 'Edit',
          items: [
            { type: 'command', id: 'reader.comments', size: 'large' },
            recolorMenu,
            { type: 'stack', items: [{ type: 'command', id: 'reader.removeHighlights', label: true }, { type: 'command', id: 'reader.clearAnnots', label: true }] },
          ],
        },
        saveGroup,
      ],
    },
    {
      id: 'organize',
      label: 'Organize',
      groups: [
        { label: 'Pages', items: [{ type: 'command', id: 'reader.deletePages', size: 'large' }, { type: 'command', id: 'reader.undoPages', size: 'large' }, { type: 'command', id: 'reader.thumbnails', size: 'large' }] },
        { label: 'Protect', items: [{ type: 'command', id: 'reader.unlock', size: 'large' }] },
        saveGroup,
      ],
    },
    {
      id: 'view',
      label: 'View',
      groups: [
        { label: 'Show', items: [{ type: 'command', id: 'reader.thumbnails', size: 'large' }] },
        { label: 'Zoom', items: [zoomMenu, { type: 'command', id: 'reader.fitWidth', size: 'large' }, { type: 'command', id: 'reader.fitPage', size: 'large' }, { type: 'command', id: 'reader.actualSize', size: 'large' }] },
        { label: 'Document', items: [{ type: 'command', id: 'reader.properties', size: 'large' }] },
      ],
    },
  ];
}
