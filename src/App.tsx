import React, { Suspense, useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { FilePlus } from 'lucide-react';
import { getPlatform, isTauriRuntime } from '@platform/index';
import { base64ToBytes, bytesToBase64 } from '@core/crypto/e2ee';
import { formatJalaliDate, formatLocalYmd } from '@core/jalali/jalali';
import { createId, type AttachmentRef, type CanvasImage } from '@core/models/types';
import { playNotificationChime } from '@core/notifications/notificationSound';
import {
  checkForAppUpdate,
  downloadAndInstallAppUpdate,
  getAutoCheckUpdates,
  isAndroidClient,
  type UpdateCheckResult,
} from '@core/update/autoUpdater';
import {
  exportBackupJson,
  exportPageToMarkdown,
  parseBackupJson,
  type BackupAssetBlob,
} from '@core/export/exportImport';
import { breakHistoryCoalesce, useNotebookStore } from '@store/useNotebookStore';
import { useSettingsStore, type NotificationPosition } from '@store/useSettingsStore';
import { useSyncStore } from '@store/useSyncStore';
import { useCalendarStore } from '@store/useCalendarStore';
import { useHandwritingStore } from '@store/useHandwritingStore';
import { useTaskStore } from '@store/useTaskStore';
import { computeStrokeBBox, mergeBBoxes } from '@core/ink/handwritingRecognizer';
import { OneNoteShell, type RibbonTab } from '@ui/layout/OneNoteShell';
import { SectionsColumn } from '@ui/sidebar/SectionsColumn';
import { PagesSidebar } from '@ui/sidebar/PagesSidebar';
import { FreeformCanvas, buildInitialTableDoc, getVisibleCanvasPoint } from '@ui/editor/FreeformCanvas';
import { RibbonToolbar } from '@ui/editor/RibbonToolbar';
import { SelectionMiniToolbar } from '@ui/editor/SelectionMiniToolbar';
import { InkCanvas, type InkCanvasHandle } from '@ui/editor/InkCanvas';
import { INK_COLORS, type InkTool } from '@ui/editor/inkTypes';
import { PageMetaBar } from '@ui/editor/PageMetaBar';
import { ConfirmDialog } from '@ui/common/ConfirmDialog';
import { JalaliDatePicker } from '@ui/calendar/JalaliDatePicker';
import { t } from '@core/i18n';

const TemplatePickerModal = React.lazy(() =>
  import('@ui/modals/TemplatePickerModal').then((m) => ({ default: m.TemplatePickerModal })),
);
const CloudSyncModal = React.lazy(() =>
  import('@ui/modals/CloudSyncModal').then((m) => ({ default: m.CloudSyncModal })),
);
const SettingsModal = React.lazy(() =>
  import('@ui/modals/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const CalendarOverviewModal = React.lazy(() =>
  import('@ui/modals/CalendarOverviewModal').then((m) => ({ default: m.CalendarOverviewModal })),
);
const TasksModal = React.lazy(() =>
  import('@ui/modals/TasksModal').then((m) => ({ default: m.TasksModal })),
);
const FloatingCalculator = React.lazy(() =>
  import('@ui/modals/FloatingCalculator').then((m) => ({ default: m.FloatingCalculator })),
);
const SearchModal = React.lazy(() =>
  import('@ui/search/SearchModal').then((m) => ({ default: m.SearchModal })),
);
const HandwritingToTextModal = React.lazy(() =>
  import('@ui/modals/HandwritingToTextModal').then((m) => ({
    default: m.HandwritingToTextModal,
  })),
);
const MediaRecorderModal = React.lazy(() =>
  import('@ui/modals/MediaRecorderModal').then((m) => ({
    default: m.MediaRecorderModal,
  })),
);

const TOAST_POSITION_CLASSES: Record<NotificationPosition, string> = {
  'bottom-right': 'bottom-5 right-5',
  'bottom-left': 'bottom-5 left-5',
  'top-right': 'top-5 right-5',
  'top-left': 'top-5 left-5',
  'top-center': 'top-5 left-1/2 -translate-x-1/2',
};

export const App: React.FC = () => {
  const {
    applyThemeToDom,
    theme,
    locale,
    digitMode,
    showGregorianAlongside,
    quickNoteShortcut,
    notificationPosition,
    autoSync,
  } = useSettingsStore();
  const {
    deviceId,
    loadAll,
    loaded,
    notebooks,
    sectionGroups,
    sections,
    pages,
    selectedSectionId,
    selectedPageId,
    flushPendingSaves,
    createPage,
    selectPage,
    updatePage,
    importLocalEntities,
  } = useNotebookStore();
  const { initSync, providerKind, syncNow } = useSyncStore();
  const { loadMeetings } = useCalendarStore();

  const [activeTab, setActiveTab] = useState<RibbonTab>('home');
  const [readOnly, setReadOnly] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [activeEditor, setActiveEditor] = useState<Editor | null>(null);
  const [activeContainerId, setActiveContainerId] = useState<string | null>(null);
  const resolveEditorRef = useRef<(() => Editor | null) | null>(null);

  // Draw tab state (lives inside the Draw Ribbon!)
  const [inkTool, setInkTool] = useState<InkTool>('pen');
  const [inkColor, setInkColor] = useState<string>(INK_COLORS[0]);
  const [inkSize, setInkSize] = useState<number>(4);
  const [palmRejection, setPalmRejection] = useState(true);
  const [showRuler, setShowRuler] = useState(false);
  const [inkToShape, setInkToShape] = useState(false);
  const [showHandwritingModal, setShowHandwritingModal] = useState(false);
  const inkRef = useRef<InkCanvasHandle | null>(null);

  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [showTasksModal, setShowTasksModal] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [showClearInkConfirm, setShowClearInkConfirm] = useState(false);
  const [mediaCaptureMode, setMediaCaptureMode] = useState<'audio' | 'video' | null>(null);
  const [zoom, setZoom] = useState(100);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const insertDateCallback = useRef<((formatted: string) => void) | null>(null);
  const [showInsertDatePicker, setShowInsertDatePicker] = useState(false);
  const [toastNotification, setToastNotification] = useState<{
    title: string;
    body: string;
    pageId?: string;
  } | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runAutomaticUpdateInstall = async (res: UpdateCheckResult) => {
    setAvailableUpdate(res);
    setInstallingUpdate(true);
    try {
      await useNotebookStore.getState().flushPendingSaves();
      await downloadAndInstallAppUpdate(res);
    } catch (err) {
      setInstallingUpdate(false);
      setToastNotification({
        title: 'خطا در نصب خودکار به‌روزرسانی',
        body: err instanceof Error ? err.message : 'لطفاً مجدداً روی نصب کلیک کنید.',
      });
    }
  };

  // Automatic update check & direct background download/install when auto-update is enabled (Windows & Android)
  useEffect(() => {
    if (!getAutoCheckUpdates()) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const t = setTimeout(() => {
      void checkForAppUpdate().then((res) => {
        if (res.status === 'available') {
          if (res.isDirectBinary && isTauriRuntime()) {
            void runAutomaticUpdateInstall(res);
          } else {
            setAvailableUpdate(res);
          }
        }
      });
    }, 4500);
    return () => clearTimeout(t);
  }, []);

  const showAppNotification = (opts: {
    title: string;
    body: string;
    pageId?: string;
    playSound?: boolean;
    sendNative?: boolean;
  }) => {
    const settings = useSettingsStore.getState();
    setToastNotification({ title: opts.title, body: opts.body, pageId: opts.pageId });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastNotification(null);
    }, 9000);

    const shouldPlaySound = opts.playSound ?? settings.notificationSound;
    if (shouldPlaySound) {
      playNotificationChime();
    }
    if (opts.sendNative) {
      void getPlatform().notifications.send(opts.title, opts.body, {
        sound: settings.notificationSound,
      });
    }
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);
  const [systemPrefersDark, setSystemPrefersDark] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      setSystemPrefersDark(e.matches);
      applyThemeToDom();
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [applyThemeToDom]);

  const inkMode = activeTab === 'draw' && inkTool !== 'select';
  const isDark = theme === 'dark' || (theme === 'system' && systemPrefersDark);

  useEffect(() => {
    setActiveContainerId(null);
  }, [selectedPageId]);

  useEffect(() => {
    applyThemeToDom();
    if (isDark && inkColor.toLowerCase() === '#171c26') {
      setInkColor('#f8fafc');
    } else if (!isDark && inkColor.toLowerCase() === '#f8fafc') {
      setInkColor('#171c26');
    }
  }, [applyThemeToDom, isDark, locale, inkColor]);

  useEffect(() => {
    void loadAll().then(() =>
      Promise.all([initSync(), loadMeetings(), useHandwritingStore.getState().loadSamples()]),
    );
  }, [initSync, loadAll, loadMeetings]);

  useEffect(() => {
    const platform = getPlatform();
    if (platform.kind !== 'tauri-windows') return;
    let active = true;
    const unlisteners: Array<() => void> = [];

    const register = async () => {
      try {
        await platform.desktop.unregisterAllShortcuts();
        await platform.desktop.registerGlobalShortcut(quickNoteShortcut, () => {
          if (!active) return;
          const st = useNotebookStore.getState();
          if (st.selectedSectionId) {
            void st.createPage(st.selectedSectionId, 'یادداشت سریع');
          }
        });
      } catch {
        // ignore invalid shortcut format while typing
      }
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const unQuick = await listen('yadnameh://quick-note', () => {
          const st = useNotebookStore.getState();
          if (st.selectedSectionId) {
            void st.createPage(st.selectedSectionId, 'یادداشت سریع');
          }
        });
        const unHide = await listen('yadnameh://hidden-to-tray', () => {
          void useNotebookStore.getState().flushPendingSaves();
        });
        if (active) {
          unlisteners.push(unQuick, unHide);
        } else {
          unQuick();
          unHide();
        }
      } catch {
        // ignore outside Tauri webview
      }
    };
    void register();
    return () => {
      active = false;
      for (const fn of unlisteners) fn();
    };
  }, [quickNoteShortcut]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault();
        setFocusMode((v) => !v);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
        e.preventDefault();
        setShowSearch((v) => !v);
        return;
      }
      if (readOnly) return;
      if (!e.defaultPrevented && (e.ctrlKey || e.metaKey)) {
        const target = e.target as HTMLElement | null;
        const isNativeInput =
          target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
        if (!isNativeInput) {
          const k = e.key.toLowerCase();
          if (!e.shiftKey && (e.code === 'KeyZ' || k === 'z')) {
            e.preventDefault();
            e.stopPropagation();
            void useNotebookStore.getState().undoGlobal();
          } else if (
            e.code === 'KeyY' ||
            k === 'y' ||
            (e.shiftKey && (e.code === 'KeyZ' || k === 'z'))
          ) {
            e.preventDefault();
            e.stopPropagation();
            void useNotebookStore.getState().redoGlobal();
          }
        }
      }
    };
        window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeTab, activeEditor, readOnly]);

  useEffect(() => {
    const flushNow = () => {
      void flushPendingSaves();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingSaves();
      }
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flushPendingSaves]);

  useEffect(() => {
    const timer = setInterval(() => {
      const enabled = useSettingsStore.getState().notificationsEnabled;
      if (!enabled) return;
      const now = Date.now();
      const state = useNotebookStore.getState();
      const activeNbIds = new Set(state.notebooks.filter((n) => !n.deleted).map((n) => n.id));
      const activeSecIds = new Set(
        state.sections
          .filter((s) => !s.deleted && activeNbIds.has(s.notebookId))
          .map((s) => s.id),
      );

      for (const page of state.pages) {
        if (
          page.deleted ||
          page.completed ||
          !activeSecIds.has(page.sectionId) ||
          !page.reminderAt ||
          page.reminderFired
        ) {
          continue;
        }
        const ts = new Date(page.reminderAt).getTime();
        if (!Number.isNaN(ts) && ts <= now) {
          const title = 'یادآور نوتا';
          const body = page.title || 'یادداشت بدون عنوان';
          showAppNotification({ title, body, pageId: page.id, sendNative: true });
          state.updatePage(page.id, { reminderFired: true }, true);
        }
      }

      const taskState = useTaskStore.getState();
      for (const task of taskState.tasks) {
        if (task.completed || task.reminderFired || !task.dueDate || task.dueDate.length <= 10) {
          continue;
        }
        const ts = new Date(task.dueDate).getTime();
        if (!Number.isNaN(ts) && ts <= now) {
          showAppNotification({
            title: 'یادآور تسک نوتا',
            body: task.title,
            pageId: task.linkedPageId ?? undefined,
            sendNative: true,
          });
          taskState.updateTask(task.id, { reminderFired: true }, false);
        }
      }

      const calState = useCalendarStore.getState();
      for (const m of calState.meetings) {
        if (m.reminderFired) continue;
        const meetingDate = new Date(m.startIso);
        const meetingTs = meetingDate.getTime();
        const triggerTs = meetingTs - m.reminderMinutesBefore * 60_000;
        if (!Number.isNaN(triggerTs) && triggerTs <= now) {
          const hh = String(meetingDate.getHours()).padStart(2, '0');
          const mm = String(meetingDate.getMinutes()).padStart(2, '0');
          const title = `یادآور جلسه: ${m.title}`;
          const body = `ساعت ${hh}:${mm}${m.location ? ` — ${m.location}` : ''}`;
          showAppNotification({ title, body, sendNative: true });
          void calState.updateMeeting(m.id, { reminderFired: true });
        }
      }
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!autoSync || providerKind === 'none') return;
    const runAutoSync = () => {
      const st = useSyncStore.getState();
      if (st.providerKind === 'none' || st.status === 'syncing') return;
      if (st.e2eeEnabled && !st.e2eePassphrase) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      void syncNow();
    };
    // Near real-time on local Windows Host (every 8s), gentler on Cloud APIs (every 60s),
    // plus debounced immediate push (1.5s) after any local edit!
    let changeTimer: ReturnType<typeof setTimeout> | null = null;
    const onLocalChange = () => {
      if (changeTimer) clearTimeout(changeTimer);
      changeTimer = setTimeout(() => {
        changeTimer = null;
        runAutoSync();
      }, 1500);
    };
    const intervalMs = providerKind === 'host' ? 8_000 : 60_000;
    const interval = setInterval(runAutoSync, intervalMs);
    const onVisible = () => {
      if (!document.hidden) runAutoSync();
    };
    window.addEventListener('nota:local-change', onLocalChange);
    window.addEventListener('online', runAutoSync);
    window.addEventListener('focus', runAutoSync);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (changeTimer) clearTimeout(changeTimer);
      clearInterval(interval);
      window.removeEventListener('nota:local-change', onLocalChange);
      window.removeEventListener('online', runAutoSync);
      window.removeEventListener('focus', runAutoSync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [autoSync, providerKind, syncNow]);

  const activePage = pages.find((p) => p.id === selectedPageId && !p.deleted) ?? null;

  const getLiveEditor = (): Editor | null => {
    const resolved = resolveEditorRef.current?.() ?? null;
    if (resolved) return resolved;
    if (activeEditor && !activeEditor.isDestroyed && activeEditor.view?.dom?.isConnected) {
      return activeEditor;
    }
    return null;
  };

  const isEditorInViewport = (ed: Editor | null): boolean => {
    if (!ed || ed.isDestroyed || !ed.view?.dom?.isConnected) return false;
    const scroller = document.querySelector<HTMLElement>('[data-canvas-scroller="true"]');
    if (!scroller) return true;
    const sRect = scroller.getBoundingClientRect();
    const eRect = ed.view.dom.getBoundingClientRect();
    return eRect.bottom >= sRect.top + 8 && eRect.top <= sRect.bottom - 8;
  };

  const findFreeVisibleCanvasPoint = (
    offsetX = 20,
    offsetY = 48,
    stepY = 38,
  ): { x: number; y: number } => {
    const base = getVisibleCanvasPoint(zoom, offsetX, offsetY);
    if (!activePage) return base;
    const scroller =
      typeof document !== 'undefined'
        ? document.querySelector<HTMLElement>('[data-canvas-scroller="true"]')
        : null;
    const scale = Math.max(0.25, zoom / 100);
    const maxVisY = scroller
      ? scroller.scrollTop / scale + Math.max(160, scroller.clientHeight / scale - 72)
      : base.y + 500;

    let x = base.x;
    let y = base.y;
    for (let i = 0; i < 20; i++) {
      const collides = activePage.containers.some(
        (c) => Math.abs(c.x - x) < 28 && Math.abs(c.y - y) < 24,
      );
      if (!collides) break;
      y += stepY;
      if (y > maxVisY) {
        y = base.y + ((i + 1) % 3) * 14;
        x += 36;
      }
    }
    return { x, y };
  };

  const insertTextIntoActivePage = (text: string) => {
    if (!activePage || readOnly || !text) return;
    const ed = getLiveEditor();
    // Only insert into an existing block if that block is actually visible inside the user's viewport!
    // Otherwise (e.g., user scrolled down away from the top block), create a new block right in view.
    if (ed && isEditorInViewport(ed)) {
      breakHistoryCoalesce();
      if (ed.isFocused) {
        ed.chain().focus().insertContent(text).run();
      } else {
        ed.chain().focus('end').insertContent(text).run();
      }
      return;
    }
    const maxZ = activePage.containers.reduce((m, c) => Math.max(m, c.zIndex), 0);
    const pt = findFreeVisibleCanvasPoint(20, 48, 38);
    updatePage(
      activePage.id,
      {
        containers: [
          ...activePage.containers,
          {
            id: createId(),
            x: pt.x,
            y: pt.y,
            width: 360,
            height: 28,
            zIndex: maxZ + 1,
            dir: 'rtl',
            content: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
            },
          },
        ],
      },
      true,
    );
  };

  const handleToggleActiveBlockDir = () => {
    if (!activePage || readOnly) return;
    const targetId = activeContainerId ?? activePage.containers[0]?.id;
    if (!targetId) return;
    const order = ['auto', 'rtl', 'ltr'] as const;
    const containers = activePage.containers.map((c) => {
      if (c.id !== targetId) return c;
      const next = order[(order.indexOf(c.dir) + 1) % order.length] ?? 'auto';
      return { ...c, dir: next };
    });
    updatePage(activePage.id, { containers }, true);
  };

  const handleAutoActivatePen = (nativeEvent: PointerEvent) => {
    if (readOnly) return;
    setActiveTab('draw');
    if (activeTab !== 'draw' || inkTool === 'select') {
      setInkTool('pen');
    }
    inkRef.current?.beginExternalPenStroke(nativeEvent);
  };

  const handleInsertTable = (rows: number, cols: number) => {
    if (!activePage || readOnly) return;
    breakHistoryCoalesce();
    const ed = getLiveEditor();
    if (ed && isEditorInViewport(ed)) {
      const prevSize = ed.state.doc.content.size;
      const ok = ed
        .chain()
        .focus()
        .insertTable({ rows, cols, withHeaderRow: true })
        .run();
      if (ok && (ed.isActive('table') || ed.state.doc.content.size > prevSize)) {
        return;
      }
    }
    const tableDoc = buildInitialTableDoc(rows, cols, true);
    const isContainerEmptyLocal = (c: (typeof activePage.containers)[number] | undefined) => {
      if (!c) return false;
      const nodes = Array.isArray(c.content?.content)
        ? (c.content.content as Array<{ type?: string; content?: unknown[] }>)
        : [];
      return (
        nodes.length === 0 ||
        (nodes.length === 1 &&
          nodes[0]?.type === 'paragraph' &&
          (!nodes[0].content || nodes[0].content.length === 0))
      );
    };
    const isContainerInView = (c: (typeof activePage.containers)[number] | undefined) => {
      if (!c) return false;
      const scroller = document.querySelector<HTMLElement>('[data-canvas-scroller="true"]');
      if (!scroller) return true;
      const scale = Math.max(0.25, zoom / 100);
      const visTop = scroller.scrollTop / scale;
      const visBottom = visTop + scroller.clientHeight / scale;
      return c.y + 40 >= visTop && c.y <= visBottom - 16;
    };
    const explicitActive = activeContainerId
      ? activePage.containers.find((c) => c.id === activeContainerId && isContainerInView(c))
      : undefined;
    const latestEmpty = [...activePage.containers]
      .reverse()
      .find((c) => isContainerEmptyLocal(c) && isContainerInView(c));
    const targetContainer =
      (explicitActive && isContainerEmptyLocal(explicitActive) ? explicitActive : undefined) ??
      latestEmpty ??
      explicitActive;
    const targetIsEmpty = isContainerEmptyLocal(targetContainer);

    if (targetContainer && targetIsEmpty) {
      const containers = activePage.containers.map((c) =>
        c.id === targetContainer.id
          ? { ...c, width: Math.max(c.width, 420), content: tableDoc }
          : c,
      );
      updatePage(activePage.id, { containers }, true);
      return;
    }

    const maxZ = activePage.containers.reduce((m, c) => Math.max(m, c.zIndex), 0);
    const pt = findFreeVisibleCanvasPoint(20, 64, 52);
    updatePage(
      activePage.id,
      {
        containers: [
          ...activePage.containers,
          {
            id: createId(),
            x: pt.x,
            y: pt.y,
            width: 420,
            height: 28,
            zIndex: maxZ + 1,
            dir: 'rtl',
            content: tableDoc,
          },
        ],
      },
      true,
    );
  };

  const handleInsertEmojiOrSymbol = (sym: string) => {
    insertTextIntoActivePage(sym);
  };

  const handleAddContainer = () => {
    if (!activePage || readOnly) return;
    const maxZ = activePage.containers.reduce((m, c) => Math.max(m, c.zIndex), 0);
    const maxBottom = activePage.containers.reduce((m, c) => {
      const nodeCount = Array.isArray(c.content?.content) ? c.content.content.length : 1;
      const estimatedH = Math.max(c.height, 28, nodeCount * 36);
      return Math.max(m, c.y + estimatedH);
    }, 0);
    updatePage(
      activePage.id,
      {
        containers: [
          ...activePage.containers,
          {
            id: createId(),
            x: 24,
            y: Math.max(20, maxBottom + 16),
            width: 360,
            height: 28,
            zIndex: maxZ + 1,
            dir: 'rtl',
            content: { type: 'doc', content: [{ type: 'paragraph' }] },
          },
        ],
      },
      true,
    );
  };

  const handleSaveRecordedMedia = async (file: {
    name: string;
    mimeType: string;
    bytes: Uint8Array;
  }) => {
    if (!activePage || readOnly) return;
    const saved = await getPlatform().fileSystem.saveAsset(file.bytes, file.mimeType, false);
    const isVideo = saved.mimeType.startsWith('video/');
    const maxZ = Math.max(
      activePage.containers.reduce((m, c) => Math.max(m, c.zIndex), 0),
      (activePage.canvasImages ?? []).reduce((m, im) => Math.max(m, im.zIndex), 0),
      activePage.attachments.reduce((m, a) => Math.max(m, a.zIndex ?? 0), 0),
    );
    const nonImageCount = activePage.attachments.filter((a) => !a.mimeType.startsWith('image/')).length;
    const pt = getVisibleCanvasPoint(zoom, 28 + (nonImageCount % 3) * 20, 72 + (nonImageCount % 3) * 20);
    const ref: AttachmentRef = {
      id: createId(),
      hash: saved.hash,
      name: file.name,
      mimeType: saved.mimeType,
      size: saved.size,
      x: pt.x,
      y: pt.y,
      width: isVideo ? 360 : 320,
      height: isVideo ? 250 : 112,
      zIndex: maxZ + 1,
    };
    updatePage(
      activePage.id,
      { attachments: [...activePage.attachments, ref] },
      true,
    );
  };

  const handlePickFiles = async (accept?: string[]) => {
    if (!activePage || readOnly) return;
    const files = await getPlatform().dialogs.pickFiles({ accept, multiple: true });
    const fs = getPlatform().fileSystem;
    const newRefs: AttachmentRef[] = [];
    const newImgs: CanvasImage[] = [];
    const existingImages = activePage.canvasImages ?? [];
    let maxZ = Math.max(
      activePage.containers.reduce((m, c) => Math.max(m, c.zIndex), 0),
      existingImages.reduce((m, c) => Math.max(m, c.zIndex), 0),
    );

    const basePt = getVisibleCanvasPoint(zoom, 28, 72);
    for (const f of files) {
      const isImage = f.mimeType.startsWith('image/');
      const isVideo = f.mimeType.startsWith('video/');
      const isAudio = f.mimeType.startsWith('audio/');
      const saved = await fs.saveAsset(f.bytes, f.mimeType, isImage);
      maxZ += 1;
      newRefs.push({
        id: createId(),
        hash: saved.hash,
        name: f.name,
        mimeType: saved.mimeType,
        size: saved.size,
        x: isImage ? undefined : basePt.x + newRefs.length * 20,
        y: isImage ? undefined : basePt.y + newRefs.length * 24,
        width: isImage ? saved.width : isVideo ? 360 : isAudio ? 320 : 280,
        height: isImage ? saved.height : isVideo ? 250 : isAudio ? 112 : 84,
        zIndex: isImage ? undefined : maxZ,
      });
      if (isImage) {
        maxZ += 1;
        const w = Math.min(420, Math.max(180, saved.width ?? 320));
        const ratio = saved.width && saved.height ? saved.height / saved.width : 0.75;
        const h = Math.round(w * ratio) + 24;
        newImgs.push({
          id: createId(),
          hash: saved.hash,
          name: f.name,
          mimeType: saved.mimeType,
          x: basePt.x + newImgs.length * 20,
          y: basePt.y + newImgs.length * 24,
          width: w,
          height: Math.max(140, Math.min(420, h)),
          zIndex: maxZ,
        });
      }
    }

    if (newRefs.length > 0) {
      updatePage(
        activePage.id,
        {
          attachments: [...activePage.attachments, ...newRefs],
          canvasImages: [...existingImages, ...newImgs],
        },
        true,
      );
    }
  };

  const handleExportJson = async () => {
    try {
      await flushPendingSaves();
      const assetMap = new Map<string, string>();
      for (const p of pages) {
        for (const a of p.attachments ?? []) assetMap.set(a.hash, a.mimeType);
        for (const im of p.canvasImages ?? []) assetMap.set(im.hash, im.mimeType);
      }
      const assets: BackupAssetBlob[] = [];
      for (const [hash, mimeType] of assetMap.entries()) {
        const bytes = await getPlatform().fileSystem.readAsset(hash);
        if (bytes) {
          assets.push({ hash, mimeType, base64: bytesToBase64(bytes) });
        }
      }
      const meetings = useCalendarStore.getState().meetings;
      const tasks = useTaskStore.getState().tasks;
      const json = exportBackupJson({
        notebooks,
        sectionGroups,
        sections,
        pages,
        meetings,
        tasks,
        assets,
      });
      await getPlatform().dialogs.saveFile(
        `nota-backup-${formatLocalYmd()}.json`,
        json,
        [{ name: 'JSON Backup', extensions: ['json'] }],
      );
      setToastNotification({
        title: 'پشتیبان‌گیری انجام شد',
        body: `${pages.length} صفحه، ${notebooks.length} دفترچه و ${assets.length} فایل ذخیره شد.`,
      });
    } catch (err) {
      setToastNotification({
        title: 'خطا در پشتیبان‌گیری',
        body: err instanceof Error ? err.message : 'ذخیره فایل پشتیبان ناموفق بود.',
      });
    }
  };

  const handleImportJson = async () => {
    const files = await getPlatform().dialogs.pickFiles({ accept: ['.json'], multiple: false });
    const file = files[0];
    if (!file) return;
    try {
      const bundle = parseBackupJson(new TextDecoder().decode(file.bytes));
      const hashRemap = new Map<string, string>();
      let restoredAssets = 0;
      for (const asset of bundle.assets ?? []) {
        const saved = await getPlatform().fileSystem.saveAsset(
          base64ToBytes(asset.base64),
          asset.mimeType,
          false,
        );
        restoredAssets += 1;
        if (asset.hash && saved.hash !== asset.hash) {
          hashRemap.set(asset.hash, saved.hash);
        }
      }
      const remappedPages =
        hashRemap.size > 0
          ? bundle.pages.map((p) => ({
              ...p,
              attachments: p.attachments.map((a) => ({
                ...a,
                hash: hashRemap.get(a.hash) ?? a.hash,
              })),
              canvasImages: (p.canvasImages ?? []).map((im) => ({
                ...im,
                hash: hashRemap.get(im.hash) ?? im.hash,
              })),
            }))
          : bundle.pages;
      await importLocalEntities({
        notebooks: bundle.notebooks,
        sectionGroups: bundle.sectionGroups,
        sections: bundle.sections,
        pages: remappedPages,
      });
      if (bundle.meetings && bundle.meetings.length > 0) {
        await useCalendarStore.getState().mergeMeetings(bundle.meetings);
      }
      if (bundle.tasks && bundle.tasks.length > 0) {
        useTaskStore.getState().mergeTasks(bundle.tasks);
      }
      setToastNotification({
        title: 'بازیابی پشتیبان انجام شد',
        body: `${bundle.notebooks.length} دفترچه، ${bundle.pages.length} صفحه، ${restoredAssets} فایل، ${bundle.meetings?.length ?? 0} جلسه و ${bundle.tasks?.length ?? 0} تسک بازیابی شد.`,
      });
    } catch (err) {
      setToastNotification({
        title: 'خطا در بازیابی پشتیبان',
        body: err instanceof Error ? err.message : 'فایل پشتیبان معتبر نیست.',
      });
    }
  };

  const handleImportOneNote = async () => {
    const activeNbIds = new Set(notebooks.filter((n) => !n.deleted).map((n) => n.id));
    const targetSecId =
      selectedSectionId ??
      sections.find((s) => !s.deleted && activeNbIds.has(s.notebookId))?.id;
    if (!targetSecId) return;
    const files = await getPlatform().dialogs.pickFiles({
      accept: ['.html', '.htm', '.mht', '.mhtml', '.one', '.onepkg'],
      multiple: false,
    });
    const file = files[0];
    if (!file) return;
    try {
      const { importOneNoteFile } = await import('@core/export/oneNoteImport');
      const maxOrder = pages
        .filter((p) => p.sectionId === targetSecId)
        .reduce((m, p) => Math.max(m, p.order), -1);
      const result = await importOneNoteFile(
        file.name,
        file.bytes,
        targetSecId,
        deviceId || 'desktop-import',
        (data, mimeType, optimize) =>
          getPlatform().fileSystem.saveAsset(data, mimeType, optimize),
      );
      const orderedPages = result.pages.map((p, idx) => ({ ...p, order: maxOrder + 1 + idx }));
      await importLocalEntities({ pages: orderedPages });
      if (orderedPages[0]) {
        selectPage(orderedPages[0].id);
      }
      setToastNotification({
        title: 'وارد کردن از OneNote',
        body:
          result.warnings[0] ||
          `صفحه «${orderedPages[0]?.title || file.name}» با موفقیت اضافه شد.`,
      });
    } catch (err) {
      setToastNotification({
        title: 'خطا در وارد کردن فایل OneNote',
        body: err instanceof Error ? err.message : 'امکان خواندن فایل وجود نداشت.',
      });
    }
  };

  const handleInsertRecognizedText = (recognizedText: string, replaceInk: boolean) => {
    if (!activePage || readOnly) return;
    const targetStrokes = inkRef.current?.getTargetStrokes() ?? activePage.inkStrokes;
    const paragraphs = recognizedText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => ({
        type: 'paragraph',
        content: [{ type: 'text', text: line }],
      }));
    if (paragraphs.length === 0) return;

    const firstContainer = activePage.containers[0];
    const firstNodes = (firstContainer?.content.content as Array<{ content?: unknown[] }> | undefined) ?? [];
    const isSoleEmptyBlock =
      activePage.containers.length === 1 &&
      firstContainer &&
      (firstNodes.length === 0 ||
        (firstNodes.length === 1 && (!firstNodes[0]?.content || firstNodes[0].content.length === 0)));

    let nextContainers = activePage.containers;
    if (isSoleEmptyBlock && firstContainer) {
      nextContainers = [
        {
          ...firstContainer,
          dir: 'rtl',
          content: { type: 'doc', content: paragraphs },
        },
      ];
    } else {
      const inkBox =
        targetStrokes.length > 0
          ? mergeBBoxes(targetStrokes.map(computeStrokeBBox))
          : null;
      const maxZ = activePage.containers.reduce((m, c) => Math.max(m, c.zIndex), 0);
      const maxBottom = activePage.containers.reduce(
        (m, c) => Math.max(m, c.y + Math.max(c.height, 28)),
        0,
      );
      const htrStartX = inkBox
        ? locale === 'fa'
          ? Math.max(20, Math.min(340, Math.round(1200 - inkBox.maxX)))
          : Math.max(20, Math.min(260, Math.round(inkBox.minX)))
        : 24;
      nextContainers = [
        ...activePage.containers,
        {
          id: createId(),
          x: htrStartX,
          y: replaceInk && inkBox ? Math.max(20, Math.round(inkBox.minY)) : Math.max(20, maxBottom + 18),
          width: 420,
          height: 28,
          zIndex: maxZ + 1,
          dir: 'rtl',
          content: { type: 'doc', content: paragraphs },
        },
      ];
    }

    updatePage(activePage.id, { containers: nextContainers }, true);
    if (replaceInk && targetStrokes.length > 0) {
      inkRef.current?.removeStrokesByIds(new Set(targetStrokes.map((s) => s.id)));
      setActiveTab('home');
    }
  };

  const handleExportMarkdown = async () => {
    if (!activePage) return;
    await flushPendingSaves();
    const md = exportPageToMarkdown(activePage);
    await getPlatform().dialogs.saveFile(`${activePage.title || 'note'}.md`, md, [
      { name: 'Markdown', extensions: ['md'] },
    ]);
  };

  if (!loaded) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-surface text-ink">
        <div className="text-sm text-ink-muted">در حال بارگذاری دفترچه‌ها...</div>
      </div>
    );
  }

  return (
    <>
      <OneNoteShell
        activeTab={activeTab}
        readOnly={readOnly}
        focusMode={focusMode}
        onToggleFocusMode={() => setFocusMode((v) => !v)}
        onToggleReadOnly={() => setReadOnly((v) => !v)}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab === 'draw' && inkTool === 'select') {
            setInkTool('pen');
          }
        }}
        onOpenSearch={() => setShowSearch(true)}
        onOpenCalendar={() => setShowCalendarModal(true)}
        onOpenTasks={() => setShowTasksModal(true)}
        onOpenCalculator={() => setShowCalculator((v) => !v)}
        onOpenSync={() => setShowSyncModal(true)}
        onOpenSettings={() => setShowSettingsModal(true)}
        ribbonContent={
          <RibbonToolbar
            activeTab={activeTab}
            editor={activeEditor}
            resolveEditor={getLiveEditor}
            hasActivePage={Boolean(activePage)}
            readOnly={readOnly}
            inkTool={inkTool}
            inkColor={inkColor}
            inkSize={inkSize}
            palmRejection={palmRejection}
            showRuler={showRuler}
            inkToShape={inkToShape}
            hasInkStrokes={Boolean(activePage && activePage.inkStrokes.length > 0)}
            onSelectInkTool={setInkTool}
            onSelectInkColor={setInkColor}
            onSelectInkSize={setInkSize}
            onTogglePalmRejection={() => setPalmRejection((v) => !v)}
            onToggleRuler={() => setShowRuler((v) => !v)}
            onToggleInkToShape={() => setInkToShape((v) => !v)}
            onOpenHandwritingToText={() => setShowHandwritingModal(true)}
            onClearInk={() => !readOnly && setShowClearInkConfirm(true)}
            pageColor={activePage?.pageColor ?? null}
            ruleLines={activePage?.ruleLines ?? 'none'}
            zoom={zoom}
            focusMode={focusMode}
            onToggleFocusMode={() => setFocusMode((v) => !v)}
            onChangePageColor={(pageColor) =>
              activePage && !readOnly && updatePage(activePage.id, { pageColor }, true)
            }
            onChangeRuleLines={(ruleLines) =>
              activePage && !readOnly && updatePage(activePage.id, { ruleLines }, true)
            }
            onChangeZoom={setZoom}
            onAddContainer={handleAddContainer}
            onInsertTable={handleInsertTable}
            onInsertSymbol={handleInsertEmojiOrSymbol}
            onToggleActiveBlockDir={handleToggleActiveBlockDir}
            onInsertImage={() => void handlePickFiles(['.png', '.jpg', '.jpeg', '.webp', '.gif'])}
            onAttachFile={() => void handlePickFiles()}
            onRecordAudio={() => !readOnly && setMediaCaptureMode('audio')}
            onRecordVideo={() => !readOnly && setMediaCaptureMode('video')}
            onInsertJalaliDate={() => {
              if (readOnly) return;
              insertDateCallback.current = (formatted) => {
                insertTextIntoActivePage(formatted + ' ');
              };
              setShowInsertDatePicker(true);
            }}
            onOpenTemplates={() => setShowTemplatePicker(true)}
            onOpenSync={() => setShowSyncModal(true)}
            onExportJson={() => void handleExportJson()}
            onImportJson={() => void handleImportJson()}
            onImportOneNote={() => void handleImportOneNote()}
            onExportMarkdown={() => void handleExportMarkdown()}
          />
        }
        sectionsPane={<SectionsColumn />}
        pagesPane={<PagesSidebar onOpenTemplatePicker={() => setShowTemplatePicker(true)} />}
        editorPane={
          activePage ? (
            <FreeformCanvas
              key={activePage.id}
              page={activePage}
              activeEditor={activeEditor}
              inkMode={inkMode}
              readOnly={readOnly}
              isDark={isDark}
              zoom={zoom}
              onChangeZoom={setZoom}
              onAutoActivatePen={handleAutoActivatePen}
              onActiveEditorChange={setActiveEditor}
              onActiveContainerChange={setActiveContainerId}
              resolveEditorRef={resolveEditorRef}
              renderInkOverlay={(onAutoExpand) => (
                <InkCanvas
                  ref={inkRef}
                  pageId={activePage.id}
                  strokes={activePage.inkStrokes}
                  active={activeTab === 'draw' && !readOnly}
                  tool={inkTool}
                  color={inkColor}
                  size={inkSize}
                  palmRejection={palmRejection}
                  showRuler={activeTab === 'draw' && showRuler}
                  inkToShape={inkToShape}
                  isDark={isDark}
                  isRtl={locale === 'fa'}
                  zoom={zoom}
                  onChange={(inkStrokes, immediate) =>
                    updatePage(activePage.id, { inkStrokes }, immediate)
                  }
                  onAutoExpand={onAutoExpand}
                />
              )}
              headerExtras={<PageMetaBar page={activePage} readOnly={readOnly} />}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                <FilePlus className="h-6 w-6" />
              </div>
              <div className="text-sm font-medium text-ink">{t('editor.emptyState', locale)}</div>
              {selectedSectionId && (
                <button
                  type="button"
                  onClick={() => void createPage(selectedSectionId)}
                  className="mt-1 flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white shadow-sm transition-opacity hover:opacity-90"
                >
                  <FilePlus className="h-4 w-4" />
                  <span>ایجاد صفحه جدید</span>
                </button>
              )}
            </div>
          )
        }
      />

      <SelectionMiniToolbar editor={activeEditor} disabled={readOnly || inkMode} />

      <Suspense fallback={null}>
        {mediaCaptureMode && activePage && (
          <MediaRecorderModal
            mode={mediaCaptureMode}
            onSave={handleSaveRecordedMedia}
            onClose={() => setMediaCaptureMode(null)}
          />
        )}

        {showHandwritingModal && activePage && (
          <HandwritingToTextModal
            strokes={inkRef.current?.getTargetStrokes() ?? activePage.inkStrokes}
            onInsertText={handleInsertRecognizedText}
            onClose={() => setShowHandwritingModal(false)}
          />
        )}

        {showTemplatePicker && selectedSectionId && (
          <TemplatePickerModal
            onSelect={(tpl) => {
              void createPage(selectedSectionId, tpl.defaultTitle, {
                containers: tpl.createContainers(),
                tags: tpl.tags,
              });
            }}
            onClose={() => setShowTemplatePicker(false)}
          />
        )}

        {showInsertDatePicker && (
          <JalaliDatePicker
            title="درج تاریخ شمسی در یادداشت"
            includeTime
            onSelect={(iso) => {
              const formatted = formatJalaliDate(iso, {
                digitMode,
                showTime: true,
                showGregorian: showGregorianAlongside,
              });
              insertDateCallback.current?.(formatted);
            }}
            onClose={() => setShowInsertDatePicker(false)}
          />
        )}

        {showSearch && <SearchModal onClose={() => setShowSearch(false)} />}
        {showCalendarModal && <CalendarOverviewModal onClose={() => setShowCalendarModal(false)} />}
        {showTasksModal && <TasksModal onClose={() => setShowTasksModal(false)} />}
        {showCalculator && (
          <FloatingCalculator
            onInsertResult={(val) => insertTextIntoActivePage(val)}
            onClose={() => setShowCalculator(false)}
          />
        )}
        {showSyncModal && (
          <CloudSyncModal
            onExportCloudFile={() => void handleExportJson()}
            onImportCloudFile={() => void handleImportJson()}
            onClose={() => setShowSyncModal(false)}
          />
        )}
        {availableUpdate && availableUpdate.status === 'available' && (
          <div className="no-print animate-modal-pop fixed bottom-16 start-1/2 z-[150] flex w-[min(94vw,420px)] -translate-x-1/2 items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-elevated/95 px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-md md:bottom-5">
            <div className="min-w-0 flex-1">
              <div className="font-bold text-emerald-700 dark:text-emerald-400">
                {installingUpdate
                  ? `در حال دریافت و نصب خودکار نسخه ${availableUpdate.latestVersion}...`
                  : `نسخه جدید نوتا (${availableUpdate.latestVersion}) آماده است`}
              </div>
              <div className="truncate text-[11px] text-ink-muted">
                {installingUpdate
                  ? 'لطفاً چند لحظه صبر کنید تا نصب آغاز شود'
                  : `نسخه فعلی: ${availableUpdate.currentVersion}`}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {!installingUpdate && (
                <button
                  type="button"
                  onClick={() => void runAutomaticUpdateInstall(availableUpdate)}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                >
                  {isAndroidClient() ? 'نصب خودکار APK' : 'دانلود و نصب خودکار'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setInstallingUpdate(false);
                  setAvailableUpdate(null);
                }}
                className="rounded-lg border border-border px-2 py-1.5 text-[11px] text-ink-muted hover:bg-muted"
              >
                {installingUpdate ? 'پنهان' : 'بعداً'}
              </button>
            </div>
          </div>
        )}

        {showSettingsModal && (
          <SettingsModal
            onTestNotification={() =>
              showAppNotification({
                title: 'تست اعلان نوتا',
                body: 'صدای اعلان و محل نمایش انتخابی شما با موفقیت فعال است.',
                sendNative: true,
              })
            }
            onClose={() => setShowSettingsModal(false)}
          />
        )}
      </Suspense>

      {showClearInkConfirm && activePage && (
        <ConfirmDialog
          title="پاک‌کردن همه دست‌خط‌ها"
          message="آیا از پاک‌کردن تمام دست‌خط‌های این صفحه مطمئن هستید؟ (قابل بازگشت با واگرد است)"
          confirmLabel="پاک‌کردن همه"
          onConfirm={() => inkRef.current?.clearAll()}
          onCancel={() => setShowClearInkConfirm(false)}
        />
      )}
      {toastNotification && (
        <div
          className={`animate-modal-pop fixed z-[140] flex max-w-sm items-start gap-3 rounded-2xl border border-indigo-300 bg-indigo-50 px-4 py-3 text-indigo-950 shadow-2xl dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-100 ${TOAST_POSITION_CLASSES[notificationPosition]}`}
        >
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold">{toastNotification.title}</div>
            <div className="mt-0.5 text-[11px] opacity-90">{toastNotification.body}</div>
          </div>
          <div className="flex items-center gap-1">
            {toastNotification.pageId && (
              <button
                type="button"
                onClick={() => {
                  selectPage(toastNotification.pageId!);
                  setToastNotification(null);
                }}
                className="rounded-md bg-indigo-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-indigo-700"
              >
                مشاهده
              </button>
            )}
            <button
              type="button"
              onClick={() => setToastNotification(null)}
              className="rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-indigo-200/50 dark:hover:bg-indigo-800/60"
            >
              بستن
            </button>
          </div>
        </div>
      )}
    </>
  );
};
