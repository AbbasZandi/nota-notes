import type { PlatformAdapter } from './PlatformAdapter';
import { BrowserAdapter } from './BrowserAdapter';
import { TauriWindowsAdapter } from './TauriWindowsAdapter';

let cachedAdapter: PlatformAdapter | null = null;

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isAndroidUserAgent(): boolean {
  return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
}

export function isAndroidTauri(): boolean {
  return isTauriRuntime() && isAndroidUserAgent();
}

export function isDesktopTauri(): boolean {
  return isTauriRuntime() && !isAndroidUserAgent();
}

export function isWebRuntime(): boolean {
  return !isTauriRuntime();
}

export function getPlatform(): PlatformAdapter {
  if (!cachedAdapter) {
    cachedAdapter = isTauriRuntime() ? new TauriWindowsAdapter() : new BrowserAdapter();
  }
  return cachedAdapter;
}

export type { PlatformAdapter };
