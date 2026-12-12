import { create } from 'zustand';
import type { LucideIcon } from 'lucide-react';
import { matches } from '../core/shortcuts';
import type { ModuleId } from '../state/workspace';
import { useWorkspace } from '../state/workspace';
import { toast, errorMessage } from '../state/ui';

export interface Command {
  id: string;
  label: string;
  category: string;
  icon?: LucideIcon;
  shortcut?: string;
  /** Additional shortcuts that trigger the same command (not shown in menus). */
  altShortcuts?: string[];
  description?: string;
  keywords?: string;
  /** Modules where the command applies. Omit for global commands. */
  modules?: ModuleId[];
  /** Planned for a later phase: shown disabled with an explanation, never runs. */
  plannedPhase?: number;
  /** When false the global key handler ignores the shortcut (the editor handles it itself). */
  globalShortcut?: boolean;
  enabled?: () => boolean;
  active?: () => boolean;
  run: () => unknown;
}

interface Registry {
  commands: Map<string, Command>;
  version: number;
}

export const useCommands = create<Registry>(() => ({ commands: new Map(), version: 0 }));

export function registerCommands(cmds: Command[]): () => void {
  useCommands.setState((s) => {
    const m = new Map(s.commands);
    for (const c of cmds) m.set(c.id, c);
    return { commands: m, version: s.version + 1 };
  });
  return () =>
    useCommands.setState((s) => {
      const m = new Map(s.commands);
      for (const c of cmds) if (m.get(c.id) === c) m.delete(c.id);
      return { commands: m, version: s.version + 1 };
    });
}

export function getCommand(id: string): Command | undefined {
  return useCommands.getState().commands.get(id);
}

export function commandApplies(c: Command, module: ModuleId = useWorkspace.getState().module): boolean {
  return !c.modules || c.modules.includes(module);
}

export function isEnabled(c: Command): boolean {
  if (c.plannedPhase) return false;
  if (!commandApplies(c)) return false;
  try {
    return c.enabled ? c.enabled() : true;
  } catch {
    return false;
  }
}

export function disabledReason(c: Command): string | null {
  if (c.plannedPhase) return `Not implemented yet — planned for roadmap Phase ${c.plannedPhase}.`;
  return null;
}

export async function runCommand(id: string): Promise<boolean> {
  const c = getCommand(id);
  if (!c || !isEnabled(c)) return false;
  try {
    await c.run();
  } catch (e) {
    console.error(`command ${id} failed`, e);
    toast('error', `${c.label} failed`, errorMessage(e));
  }
  return true;
}

/** Global keydown dispatcher. Returns true when a command consumed the event. */
export function handleGlobalKey(e: KeyboardEvent): boolean {
  if (e.defaultPrevented) return false;
  for (const c of useCommands.getState().commands.values()) {
    if (!c.shortcut || c.globalShortcut === false) continue;
    if (![c.shortcut, ...(c.altShortcuts ?? [])].some((k) => matches(e, k))) continue;
    if (!commandApplies(c)) continue;
    e.preventDefault();
    if (isEnabled(c)) void runCommand(c.id);
    return true;
  }
  return false;
}
