import { create } from 'zustand';
import type { DigitMode, Locale } from '@core/i18n';
import { getPlatform } from '@platform/index';

export type ThemeMode = 'light' | 'dark' | 'system';
export type LineHeightMode = 'compact' | 'normal' | 'relaxed';
export type CanvasPageSize = 'a4' | 'freeform';
export type NotificationPosition =
  | 'bottom-right'
  | 'bottom-left'
  | 'top-right'
  | 'top-left'
  | 'top-center';

export interface SettingsSnapshot {
  theme: ThemeMode;
  locale: Locale;
  digitMode: DigitMode;
  showGregorianAlongside: boolean;
  defaultFontFamily: string;
  defaultFontSize: string;
  lineHeight: LineHeightMode;
  quickNoteShortcut: string;
  autostart: boolean;
  minimizeToTray: boolean;
  notificationsEnabled: boolean;
  notificationSound: boolean;
  notificationPosition: NotificationPosition;
  autoSync: boolean;
  canvasPageSize: CanvasPageSize;
}

interface SettingsState extends SettingsSnapshot {
  loadSettingsFromDb: () => Promise<void>;
  exportSettingsSnapshot: () => SettingsSnapshot;
  applySettingsSnapshot: (snap: Partial<SettingsSnapshot>) => void;
  setTheme: (theme: ThemeMode) => void;
  setLocale: (locale: Locale) => void;
  setDigitMode: (mode: DigitMode) => void;
  setShowGregorianAlongside: (val: boolean) => void;
  setDefaultFontFamily: (font: string) => void;
  setDefaultFontSize: (size: string) => void;
  setLineHeight: (lh: LineHeightMode) => void;
  setQuickNoteShortcut: (shortcut: string) => void;
  setAutostart: (val: boolean) => void;
  setMinimizeToTray: (val: boolean) => void;
  setNotificationsEnabled: (val: boolean) => void;
  setNotificationSound: (val: boolean) => void;
  setNotificationPosition: (pos: NotificationPosition) => void;
  setAutoSync: (val: boolean) => void;
  setCanvasPageSize: (size: CanvasPageSize) => void;
  applyThemeToDom: () => void;
}

const STORAGE_KEY = 'yadnameh_settings_v1';

function loadInitialSettings(): Partial<SettingsState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Partial<SettingsState>) : {};
  } catch {
    return {};
  }
}

const SETTINGS_META_KEY = 'app_settings_v2';

function extractSnapshot(state: SettingsState): SettingsSnapshot {
  return {
    theme: state.theme,
    locale: state.locale,
    digitMode: state.digitMode,
    showGregorianAlongside: state.showGregorianAlongside,
    defaultFontFamily: state.defaultFontFamily,
    defaultFontSize: state.defaultFontSize,
    lineHeight: state.lineHeight,
    quickNoteShortcut: state.quickNoteShortcut,
    autostart: state.autostart,
    minimizeToTray: state.minimizeToTray,
    notificationsEnabled: state.notificationsEnabled,
    notificationSound: state.notificationSound,
    notificationPosition: state.notificationPosition,
    autoSync: state.autoSync,
    canvasPageSize: state.canvasPageSize,
  };
}

function persistSettings(state: SettingsState): void {
  const json = JSON.stringify(extractSnapshot(state));
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, json);
    }
  } catch {
    // ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    void getPlatform()
      .storage.setMeta(SETTINGS_META_KEY, json)
      .catch(() => {});
  }
}

const initial = loadInitialSettings();

export const useSettingsStore = create<SettingsState>((set, get) => ({
  theme: initial.theme ?? 'system',
  locale: initial.locale ?? 'fa',
  digitMode: initial.digitMode ?? 'fa',
  showGregorianAlongside: initial.showGregorianAlongside ?? false,
  defaultFontFamily: initial.defaultFontFamily ?? 'Vazirmatn, sans-serif',
  defaultFontSize: initial.defaultFontSize ?? '15px',
  lineHeight: initial.lineHeight ?? 'normal',
  quickNoteShortcut: initial.quickNoteShortcut ?? 'Ctrl+Shift+N',
  autostart: initial.autostart ?? false,
  minimizeToTray: initial.minimizeToTray ?? true,
  notificationsEnabled: initial.notificationsEnabled ?? true,
  notificationSound: initial.notificationSound ?? true,
  notificationPosition: initial.notificationPosition ?? 'bottom-right',
  autoSync: initial.autoSync ?? true,
  canvasPageSize: initial.canvasPageSize ?? 'a4',

  loadSettingsFromDb: async () => {
    try {
      const storage = getPlatform().storage;
      await storage.init();
      const raw = await storage.getMeta(SETTINGS_META_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SettingsSnapshot>;
        set((s) => ({ ...s, ...parsed }));
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(extractSnapshot(get())));
          }
        } catch {
          // ignore
        }
        get().applyThemeToDom();
      } else {
        // Seed SQLite meta from initial localStorage settings
        await storage.setMeta(SETTINGS_META_KEY, JSON.stringify(extractSnapshot(get())));
      }
    } catch {
      // ignore if storage unavailable
    }
  },
  exportSettingsSnapshot: () => extractSnapshot(get()),
  applySettingsSnapshot: (snap) => {
    set((s) => ({ ...s, ...snap }));
    persistSettings(get());
    get().applyThemeToDom();
  },

  setTheme: (theme) => {
    set({ theme });
    persistSettings(get());
    get().applyThemeToDom();
  },
  setLocale: (locale) => {
    set({ locale });
    persistSettings(get());
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
  },
  setDigitMode: (digitMode) => {
    set({ digitMode });
    persistSettings(get());
  },
  setShowGregorianAlongside: (showGregorianAlongside) => {
    set({ showGregorianAlongside });
    persistSettings(get());
  },
  setDefaultFontFamily: (defaultFontFamily) => {
    set({ defaultFontFamily });
    persistSettings(get());
  },
  setDefaultFontSize: (defaultFontSize) => {
    set({ defaultFontSize });
    persistSettings(get());
  },
  setLineHeight: (lineHeight) => {
    set({ lineHeight });
    persistSettings(get());
  },
  setQuickNoteShortcut: (quickNoteShortcut) => {
    set({ quickNoteShortcut });
    persistSettings(get());
  },
  setAutostart: (autostart) => {
    set({ autostart });
    persistSettings(get());
  },
  setMinimizeToTray: (minimizeToTray) => {
    set({ minimizeToTray });
    persistSettings(get());
    void getPlatform().desktop.setMinimizeToTray?.(minimizeToTray);
  },
  setNotificationsEnabled: (notificationsEnabled) => {
    set({ notificationsEnabled });
    persistSettings(get());
    if (notificationsEnabled) {
      void getPlatform().notifications.requestPermission();
    }
  },
  setNotificationSound: (notificationSound) => {
    set({ notificationSound });
    persistSettings(get());
  },
  setNotificationPosition: (notificationPosition) => {
    set({ notificationPosition });
    persistSettings(get());
  },
  setAutoSync: (autoSync) => {
    set({ autoSync });
    persistSettings(get());
  },
  setCanvasPageSize: (canvasPageSize) => {
    set({ canvasPageSize });
    persistSettings(get());
  },
  applyThemeToDom: () => {
    const { theme, locale, minimizeToTray } = get();
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', isDark);
    }
    void getPlatform().desktop.setMinimizeToTray?.(minimizeToTray);
  },
}));
