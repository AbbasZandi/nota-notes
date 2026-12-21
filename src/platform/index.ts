import type { PlatformAdapter } from './PlatformAdapter';
import { BrowserAdapter } from './BrowserAdapter';
import { TauriWindowsAdapter } from './TauriWindowsAdapter';

let cachedAdapter: PlatformAdapter | null = null;

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function getPlatform(): PlatformAdapter {
  if (!cachedAdapter) {
    cachedAdapter = isTauriRuntime() ? new TauriWindowsAdapter() : new BrowserAdapter();
  }
  return cachedAdapter;
}

export type { PlatformAdapter };
