import {
  FilePlus2, FolderOpen, Save, SaveAll, X, Printer, PenLine, Home, FileText, Sheet, FileType2, Settings as Cog,
  Search, PanelTopClose, SunMoon, Keyboard, Info, ArrowRightLeft,
 CopyPlus, Presentation } from 'lucide-react';
import { registerCommands, runCommand, type Command } from '../services/commands';
import { closeDoc, newDocument, openWithDialog, renameDoc, saveDoc } from '../services/documents';
import { activeDoc, useWorkspace, type ModuleId } from '../state/workspace';
import { useSettings } from '../state/settings';
import { useUi, toast } from '../state/ui';
import { showShortcuts, showAbout } from './helpDialogs';

const ws = () => useWorkspace.getState();

function cycleTab(dir: 1 | -1) {
  const s = ws();
  const order = s.docs;
  if (!order.length) return;
  const cur = activeDoc();
  const i = cur ? order.indexOf(cur) : -1;
  const next = order[(i + dir + order.length) % order.length];
  s.activate(next.id);
}

const go = (m: ModuleId) => () => {
  useUi.getState().setBackstage(false);
  ws().setModule(m);
};

export function registerGlobalCommands(): () => void {
  const cmds: Command[] = [
    {
      id: 'file.new', label: 'New', category: 'File', icon: FilePlus2, shortcut: 'Ctrl+N',
      description: 'Create a new document in the current module.',
      run: () => {
        const m = ws().module;
        useUi.getState().setBackstage(false);
        newDocument(m === 'grid' ? 'grid' : m === 'slides' ? 'slides' : 'docs');
      },
    },
    { id: 'file.newDocument', label: 'New blank document', category: 'File', icon: FileText, keywords: 'writer word', run: () => newDocument('docs') },
    { id: 'file.newPresentation', label: 'New blank presentation', category: 'File', icon: Presentation, keywords: 'slides powerpoint deck', run: () => void newDocument('slides') },
    { id: 'file.newWorkbook', label: 'New blank workbook', category: 'File', icon: Sheet, keywords: 'spreadsheet excel', run: () => void newDocument('grid') },
    {
      id: 'file.open', label: 'Open…', category: 'File', icon: FolderOpen, shortcut: 'Ctrl+O',
      description: 'Open a file from your computer.',
      run: () => {
        useUi.getState().setBackstage(false);
        return openWithDialog();
      },
    },
    {
      id: 'file.save', label: 'Save', category: 'File', icon: Save, shortcut: 'Ctrl+S',
      enabled: () => !!activeDoc(),
      run: () => {
        useUi.getState().setBackstage(false);
        const d = activeDoc();
        return d && saveDoc(d.id);
      },
    },
    {
      id: 'file.saveAs', label: 'Save As…', category: 'File', icon: SaveAll, shortcut: 'Ctrl+Shift+S',
      enabled: () => !!activeDoc(),
      run: () => {
        useUi.getState().setBackstage(false);
        const d = activeDoc();
        return d && saveDoc(d.id, { saveAs: true });
      },
    },
    {
      id: 'file.saveCopy', label: 'Save a Copy…', category: 'File', icon: CopyPlus,
      description: 'Save the document with your changes to a new file. The original file stays as it is.',
      enabled: () => !!activeDoc(),
      run: () => {
        useUi.getState().setBackstage(false);
        const d = activeDoc();
        return d && saveDoc(d.id, { copy: true });
      },
    },
    {
      id: 'file.rename', label: 'Rename…', category: 'File', icon: PenLine,
      enabled: () => !!activeDoc(),
      run: () => {
        useUi.getState().setBackstage(false);
        const d = activeDoc();
        return d && renameDoc(d.id);
      },
    },
    {
      id: 'file.close', label: 'Close', category: 'File', icon: X, shortcut: 'Ctrl+W', altShortcuts: ['Ctrl+F4'],
      enabled: () => !!activeDoc(),
      run: () => {
        useUi.getState().setBackstage(false);
        const d = activeDoc();
        return d && closeDoc(d.id);
      },
    },
    {
      id: 'file.print', label: 'Print…', category: 'File', icon: Printer, shortcut: 'Ctrl+P',
      description: 'Print the current document using the system print dialog.',
      enabled: () => !!activeDoc(),
      run: () => {
        useUi.getState().setBackstage(false);
        // PDFs are rasterised for printing first, which takes a moment.
        if (activeDoc()?.kind === 'reader') return runCommand('reader.print');
        // Let the backstage close before the print snapshot is taken.
        setTimeout(() => window.print(), 50);
      },
    },
    { id: 'view.home', label: 'Go to Home', category: 'View', icon: Home, shortcut: 'Ctrl+Shift+H', run: go('home') },
    { id: 'view.docs', label: 'Switch to Docs', category: 'View', icon: FileText, shortcut: 'Ctrl+Alt+1', keywords: 'writer word', run: go('docs') },
    { id: 'view.grid', label: 'Switch to Grid', category: 'View', icon: Sheet, shortcut: 'Ctrl+Alt+2', keywords: 'spreadsheet excel', run: go('grid') },
    { id: 'view.reader', label: 'Switch to PDF', category: 'View', icon: FileType2, shortcut: 'Ctrl+Alt+3', keywords: 'pdf reader viewer', run: go('reader') },
    { id: 'view.slides', label: 'Switch to Slides', category: 'View', icon: Presentation, shortcut: 'Ctrl+Alt+4', keywords: 'presentation powerpoint deck', run: go('slides') },
    { id: 'view.settings', label: 'Settings', category: 'View', icon: Cog, shortcut: 'Ctrl+,', keywords: 'options preferences', run: go('settings') },
    {
      id: 'view.commandSearch', label: 'Search commands', category: 'View', icon: Search, shortcut: 'Alt+Q', altShortcuts: ['Ctrl+Shift+P'],
      description: 'Find any command by name.',
      run: () => useUi.getState().setPalette(true),
    },
    { id: 'view.nextTab', label: 'Next document tab', category: 'View', icon: ArrowRightLeft, shortcut: 'Ctrl+Tab', run: () => cycleTab(1) },
    { id: 'view.prevTab', label: 'Previous document tab', category: 'View', icon: ArrowRightLeft, shortcut: 'Ctrl+Shift+Tab', run: () => cycleTab(-1) },
    {
      id: 'view.toggleRibbon', label: 'Collapse or pin the ribbon', category: 'View', icon: PanelTopClose, shortcut: 'Ctrl+F1',
      run: () => {
        const s = useSettings.getState();
        return s.set('ribbonCollapsed', !s.ribbonCollapsed);
      },
    },
    {
      id: 'view.toggleTheme', label: 'Toggle light/dark theme', category: 'View', icon: SunMoon,
      run: () => {
        const s = useSettings.getState();
        const dark = document.documentElement.dataset.theme === 'dark';
        toast('info', `${dark ? 'Light' : 'Dark'} theme`, 'Change this any time in Settings.');
        return s.set('theme', dark ? 'light' : 'dark');
      },
    },
    { id: 'help.shortcuts', label: 'Keyboard shortcuts', category: 'Help', icon: Keyboard, shortcut: 'Ctrl+/', run: showShortcuts },
    { id: 'help.about', label: 'About Qalam Office', category: 'Help', icon: Info, run: showAbout },
  ];
  return registerCommands(cmds);
}
