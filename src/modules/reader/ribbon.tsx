import { Percent } from 'lucide-react';
import type { RibbonTab } from '../../components/Ribbon';
import { activeReaderDoc, useReader, ZOOM_STEPS } from './session';

const setZoom = (z: number) => {
  const d = activeReaderDoc();
  if (d) useReader.getState().patch(d.id, { zoom: z, fit: null });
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
