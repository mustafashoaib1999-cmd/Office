import type { Platform } from './types';
import { createMemoryPlatform } from './memory';
import { createTauriPlatform } from './tauri';

export * from './types';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let current: Platform = isTauri ? createTauriPlatform() : createMemoryPlatform();

export function platform(): Platform {
  return current;
}

/** Tests swap in a fresh memory platform. */
export function setPlatform(p: Platform): void {
  current = p;
}
