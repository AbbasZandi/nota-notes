import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Book,
  Calculator,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Eye,
  ListTodo,
  Maximize2,
  Menu,
  Minimize2,
  Monitor,
  Moon,
  MoreVertical,
  NotebookTabs,
  Palette,
  Pencil,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { formatDigits } from '@core/i18n';
import { SECTION_COLORS } from '@core/models/types';
import { useNotebookStore } from '@store/useNotebookStore';
import { useSettingsStore, type ThemeMode } from '@store/useSettingsStore';
import { useSyncStore } from '@store/useSyncStore';
import { useTaskStore } from '@store/useTaskStore';
import { ConfirmDialog } from '@ui/common/ConfirmDialog';
import { ContextMenu, type ContextMenuItem } from '@ui/common/ContextMenu';

export type RibbonTab = 'file' | 'home' | 'insert' | 'draw' | 'view' | 'help';

interface OneNoteShellProps {
  activeTab: RibbonTab;
  readOnly: boolean;
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  onToggleReadOnly: () => void;
  onSelectTab: (tab: RibbonTab) => void;
  ribbonContent: React.ReactNode;
  sectionsPane: React.ReactNode;
  pagesPane: React.ReactNode;
  editorPane: React.ReactNode;
  onOpenSearch: () => void;
  onOpenCalendar: () => void;
  onOpenTasks: () => void;
  onOpenCalculator: () => void;
  onOpenSettings: () => void;
  onOpenSync: () => void;
}

const RIBBON_TABS: { id: RibbonTab; label: string }[] = [
  { id: 'file', label: 'فایل' },
  { id: 'home', label: 'خانه' },
  { id: 'insert', label: 'درج' },
  { id: 'draw', label: 'رسم' },
  { id: 'view', label: 'نمایش' },
  { id: 'help', label: 'راهنما' },
];

export const OneNoteShell: React.FC<OneNoteShellProps> = ({
  activeTab,
  readOnly,
  focusMode = false,
  onToggleFocusMode,
  onToggleReadOnly,
  onSelectTab,
  ribbonContent,
  sectionsPane,
  pagesPane,
  editorPane,
  onOpenSearch,
  onOpenCalendar,
  onOpenTasks,
  onOpenCalculator,
  onOpenSettings,
  onOpenSync,
}) => {
  const { theme, digitMode, setTheme } = useSettingsStore();
  const { status: syncStatus, providerKind } = useSyncStore();
  const pendingTasksCount = useTaskStore((s) => s.tasks.filter((t) => !t.completed).length);
  const {
    notebooks,
    selectedNotebookId,
    showRecycleBin,
    saveStatus,
    selectNotebook,
    createNotebook,
    renameNotebook,
    setNotebookColor,
    deleteNotebook,
    setShowRecycleBin,
  } = useNotebookStore();

  const [navWidth, setNavWidth] = useState(370);
  const [isResizing, setIsResizing] = useState(false);
  const [showNavPane, setShowNavPane] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [nbDropdownOpen, setNbDropdownOpen] = useState(false);
  const [nbDropdownPos, setNbDropdownPos] = useState<{ top: number; left: number }>({
    top: 40,
    left: 20,
  });
  const [newNbName, setNewNbName] = useState('');
  const [editingNbId, setEditingNbId] = useState<string | null>(null);
  const [editingNbText, setEditingNbText] = useState('');
  const [editingSidebarNb, setEditingSidebarNb] = useState(false);
  const [editingSidebarNbText, setEditingSidebarNbText] = useState('');
  const [confirmDeleteNbId, setConfirmDeleteNbId] = useState<string | null>(null);
  const [nbCtxMenu, setNbCtxMenu] = useState<{
    nbId: string;
    x: number;
    y: number;
    anchorRect: { top: number; bottom: number; left: number };
  } | null>(null);
  const [nbColorPopover, setNbColorPopover] = useState<{
    nbId: string;
    top: number;
    left: number;
  } | null>(null);

  const dragging = useRef(false);
  const startX = useRef(0);
  const startW = useRef(370);
  const nbDropdownRef = useRef<HTMLDivElement | null>(null);
  const nbTopBtnRef = useRef<HTMLButtonElement | null>(null);
  const nbSidebarBtnRef = useRef<HTMLButtonElement | null>(null);
  const nbColorPopoverRef = useRef<HTMLDivElement | null>(null);
  const newNbInputRef = useRef<HTMLInputElement | null>(null);
  const ribbonScrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollStart, setCanScrollStart] = useState(false);
  const [canScrollEnd, setCanScrollEnd] = useState(false);

  const updateRibbonScrollButtons = () => {
    const el = ribbonScrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) {
      setCanScrollStart(false);
      setCanScrollEnd(false);
      return;
    }
    const absScroll = Math.abs(el.scrollLeft);
    setCanScrollStart(absScroll > 4);
    setCanScrollEnd(absScroll < maxScroll - 4);
  };

  useEffect(() => {
    updateRibbonScrollButtons();
    window.addEventListener('resize', updateRibbonScrollButtons);
    return () => window.removeEventListener('resize', updateRibbonScrollButtons);
  }, [activeTab, ribbonContent, focusMode]);

  useEffect(() => {
    const onExplicitPageSelect = () => setMobileDrawerOpen(false);
    window.addEventListener('nota:page-selected', onExplicitPageSelect);
    return () => window.removeEventListener('nota:page-selected', onExplicitPageSelect);
  }, []);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileDrawerOpen]);

  const toggleNbDropdownAt = (triggerEl: HTMLElement, focusNewInput = false) => {
    const rect = triggerEl.getBoundingClientRect();
    setNbDropdownPos({
      top: rect.bottom + 6,
      left: Math.max(12, Math.min(rect.left, window.innerWidth - 284)),
    });
    setNbDropdownOpen((prev) => {
      const next = focusNewInput ? true : !prev;
      if (next && focusNewInput) {
        setTimeout(() => newNbInputRef.current?.focus(), 40);
      }
      return next;
    });
  };

  useLayoutEffect(() => {
    if (!nbDropdownOpen || !nbDropdownRef.current) return;
    const rect = nbDropdownRef.current.getBoundingClientRect();
    const clampedLeft = Math.max(
      12,
      Math.min(nbDropdownPos.left, window.innerWidth - rect.width - 12),
    );
    const clampedTop = Math.max(
      12,
      Math.min(nbDropdownPos.top, window.innerHeight - rect.height - 12),
    );
    if (
      Math.abs(clampedLeft - nbDropdownPos.left) > 1 ||
      Math.abs(clampedTop - nbDropdownPos.top) > 1
    ) {
      setNbDropdownPos({ top: clampedTop, left: clampedLeft });
    }
  }, [nbDropdownOpen, nbDropdownPos.left, nbDropdownPos.top]);

  useEffect(() => {
    if (!nbDropdownOpen) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (nbTopBtnRef.current?.contains(target)) return;
      if (nbSidebarBtnRef.current?.contains(target)) return;
      if (nbDropdownRef.current && !nbDropdownRef.current.contains(target)) {
        setNbDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNbDropdownOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('touchstart', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('touchstart', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [nbDropdownOpen]);

  useEffect(() => {
    if (!nbColorPopover) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (nbColorPopoverRef.current && !nbColorPopoverRef.current.contains(e.target as Node)) {
        setNbColorPopover(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNbColorPopover(null);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('touchstart', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('touchstart', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [nbColorPopover]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragging.current) return;
      const isRtl = document.documentElement.dir === 'rtl';
      const delta = isRtl ? startX.current - e.clientX : e.clientX - startX.current;
      setNavWidth(Math.max(280, Math.min(540, startW.current + delta)));
    };
    const onUp = () => {
      if (dragging.current) {
        dragging.current = false;
        setIsResizing(false);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const activeNotebooks = notebooks.filter((n) => !n.deleted);
  const currentNotebook =
    activeNotebooks.find((n) => n.id === selectedNotebookId) ?? activeNotebooks[0];

  const cycleTheme = () => {
    const order: ThemeMode[] = ['light', 'dark', 'system'];
    const next = order[(order.indexOf(theme) + 1) % order.length] ?? 'system';
    setTheme(next);
  };
  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;

  const handleCreateNb = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newNbName.trim();
    if (!title) return;
    setNewNbName('');
    setNbDropdownOpen(false);
    await createNotebook(title);
  };

  const buildNbMenuItems = (
    nbId: string,
    anchorRect: { top: number; bottom: number; left: number },
  ): ContextMenuItem[] => {
    const targetNb = activeNotebooks.find((n) => n.id === nbId);
    if (!targetNb) return [];
    return [
      {
        id: 'nb-rename',
        label: 'تغییر نام دفترچه',
        icon: <Pencil className="h-3.5 w-3.5 text-sky-600" />,
        onClick: () => {
          if (targetNb.id === currentNotebook?.id && showNavPane && !focusMode) {
            setEditingSidebarNbText(targetNb.title);
            setEditingSidebarNb(true);
          } else {
            const btn = nbSidebarBtnRef.current ?? nbTopBtnRef.current;
            if (btn) toggleNbDropdownAt(btn);
            setEditingNbId(targetNb.id);
            setEditingNbText(targetNb.title);
          }
        },
      },
      {
        id: 'nb-color',
        label: 'تغییر رنگ دفترچه',
        icon: <Palette className="h-3.5 w-3.5 text-violet-600" />,
        onClick: () =>
          setNbColorPopover({
            nbId: targetNb.id,
            top: Math.min(anchorRect.bottom + 6, window.innerHeight - 250),
            left: Math.max(12, Math.min(anchorRect.left, window.innerWidth - 255)),
          }),
      },
      {
        id: 'nb-new',
        label: 'ایجاد دفترچه جدید...',
        icon: <Plus className="h-3.5 w-3.5 text-emerald-600" />,
        onClick: () => {
          const btn = nbSidebarBtnRef.current ?? nbTopBtnRef.current;
          if (btn) toggleNbDropdownAt(btn, true);
        },
      },
      {
        id: 'nb-delete',
        label: 'حذف دفترچه',
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        dividerBefore: true,
        onClick: () => setConfirmDeleteNbId(targetNb.id),
      },
    ];
  };

  const nbColorTarget = nbColorPopover
    ? activeNotebooks.find((n) => n.id === nbColorPopover.nbId) ?? null
    : null;

  const isSidebarVisible = showNavPane && !focusMode;

  return (
    <div
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
      className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-surface text-ink"
    >
      {/* 1. OneNote Top Title Bar (smoothly collapses in Fluent Focus Mode) */}
      {!focusMode && (
        <header className="no-print flex h-10 shrink-0 items-center justify-between border-b border-border/60 bg-elevated px-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen((v) => !v)}
              className="flex h-9 w-9 items-center justify-center rounded-md text-ink-muted hover:bg-muted md:hidden"
              aria-label="منوی دفترچه‌ها"
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* OneNote-inspired Persian Notebook SVG icon */}
            <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" aria-hidden="true">
              <rect x="3" y="2" width="18" height="20" rx="4" fill="#6d28d9" />
              <rect x="6" y="5" width="3" height="14" rx="1.5" fill="#ddd6fe" />
              <rect x="11" y="7" width="7" height="2" rx="1" fill="#ffffff" />
              <rect x="11" y="11" width="6" height="2" rx="1" fill="#ede9fe" />
              <rect x="11" y="15" width="5" height="2" rx="1" fill="#ddd6fe" />
            </svg>

            {/* Notebook Switcher Trigger */}
            <button
              ref={nbTopBtnRef}
              type="button"
              onClick={(e) => toggleNbDropdownAt(e.currentTarget)}
              onContextMenu={(e) => {
                if (!currentNotebook) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                setNbCtxMenu({
                  nbId: currentNotebook.id,
                  x: e.clientX,
                  y: e.clientY,
                  anchorRect: { top: r.top, bottom: r.bottom, left: r.left },
                });
              }}
              className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold text-ink transition-colors hover:bg-muted"
              title="مدیریت و تغییر دفترچه (کلیک یا کلیک‌راست)"
            >
              <span className="max-w-[180px] truncate">{currentNotebook?.title ?? 'نوتا'}</span>
              <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
            </button>

            {/* Live Auto-Save Trust Indicator */}
            <span
              className={`hidden items-center gap-1 rounded-full px-2 py-0.5 text-[11px] sm:inline-flex ${
                saveStatus === 'error'
                  ? 'bg-rose-500/10 text-rose-600'
                  : saveStatus === 'saving'
                    ? 'text-ink-muted'
                    : 'text-emerald-600 dark:text-emerald-400'
              }`}
              title="وضعیت ذخیره‌سازی خودکار"
            >
              {saveStatus === 'error' ? (
                <>
                  <AlertCircle className="h-3 w-3" />
                  <span>خطا در ذخیره</span>
                </>
              ) : saveStatus === 'saving' ? (
                <>
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
                  <span>در حال ذخیره...</span>
                </>
              ) : (
                <>
                  <Check className="h-3 w-3" />
                  <span>ذخیره شد</span>
                </>
              )}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={onToggleReadOnly}
              className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[11px] font-medium transition-all duration-150 sm:px-2.5 ${
                readOnly
                  ? 'bg-violet-600 text-white shadow-xs hover:bg-violet-700 dark:bg-violet-600 dark:hover:bg-violet-500'
                  : 'bg-muted/70 text-ink hover:bg-muted'
              }`}
              title={readOnly ? 'تغییر به حالت ویرایش' : 'تغییر به حالت نمایش (فقط خواندنی)'}
              aria-label={readOnly ? 'حالت نمایش' : 'در حال ویرایش'}
            >
              {readOnly ? (
                <Eye className="h-3.5 w-3.5 text-white" />
              ) : (
                <Pencil className="h-3.5 w-3.5 text-violet-600" />
              )}
              <span className="hidden sm:inline">{readOnly ? 'حالت نمایش' : 'در حال ویرایش'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenSync}
              className="flex h-8 items-center gap-1.5 rounded-md px-2 text-[11px] text-ink-muted hover:bg-muted"
              title="وضعیت همگام‌سازی ابری"
            >
              <Cloud
                className={`h-4 w-4 ${
                  providerKind === 'none'
                    ? 'text-ink-muted'
                    : syncStatus === 'synced'
                      ? 'text-emerald-600'
                      : syncStatus === 'error'
                        ? 'text-danger'
                        : 'text-accent'
                }`}
              />
              <span className="hidden sm:inline">
                {providerKind === 'none'
                  ? 'آفلاین'
                  : syncStatus === 'synced'
                    ? 'همگام‌شده'
                    : 'همگام‌سازی'}
              </span>
            </button>

            {onToggleFocusMode && (
              <button
                type="button"
                onClick={onToggleFocusMode}
                className="hidden h-8 w-8 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-muted hover:text-ink sm:flex"
                title="نمای تمرکز تمام‌صفحه (F11)"
                aria-label="نمای تمرکز تمام‌صفحه"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={cycleTheme}
              className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-muted"
              title="تغییر پوسته"
              aria-label="پوسته"
            >
              <ThemeIcon className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-muted"
              title="تنظیمات"
              aria-label="تنظیمات"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenSearch}
              className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-muted sm:hidden"
              title="جستجو"
              aria-label="جستجو"
            >
              <Search className="h-4 w-4" />
            </button>
          </div>
        </header>
      )}

      {/* 2. OneNote Fluent Ribbon Tabs + Inline Search */}
      {!focusMode && (
        <div className="no-print flex flex-wrap items-center gap-1 bg-surface px-3 pt-1.5">
          {RIBBON_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onSelectTab(tab.id)}
                className={`relative rounded-t-lg px-3 py-1.5 text-xs transition-all duration-150 ${
                  isActive
                    ? 'font-bold text-ink after:absolute after:inset-x-2.5 after:bottom-0 after:h-[2.5px] after:rounded-full after:bg-accent'
                    : 'text-ink-muted hover:bg-muted/60 hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            );
          })}

          <button
            type="button"
            onClick={onOpenSearch}
            className="ms-3 mb-1 hidden min-w-[210px] items-center gap-2 rounded-lg border border-border bg-elevated px-3 py-1 text-xs text-ink-muted shadow-2xs transition-colors hover:border-accent sm:flex"
            aria-label="جستجو"
          >
            <Search className="h-3.5 w-3.5 text-accent" />
            <span>جستجو در یادداشت‌ها...</span>
            <kbd className="ms-auto rounded bg-muted px-1.5 py-0.5 text-[10px]">Ctrl+K</kbd>
          </button>
        </div>
      )}

      {/* 3. OneNote Win11 Fluent Floating Simplified Ribbon Card (Fixed height 50px) */}
      {!focusMode && (
        <div className="no-print shrink-0 border-b border-border bg-surface px-2.5 pb-1.5 pt-1">
          <div className="relative flex h-[48px] items-center rounded-xl border border-border/85 bg-elevated px-2 shadow-2xs">
            {canScrollStart && (
              <button
                type="button"
                onClick={() => ribbonScrollRef.current?.scrollBy({ left: 180, behavior: 'smooth' })}
                className="z-10 flex h-8 w-7 shrink-0 items-center justify-center rounded-md bg-elevated/95 text-ink shadow-xs hover:bg-muted"
                aria-label="اسکرول راست ریبون"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
            <div
              ref={ribbonScrollRef}
              onScroll={updateRibbonScrollButtons}
              onWheel={(e) => {
                const el = ribbonScrollRef.current;
                if (el && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  const isRtl = getComputedStyle(el).direction === 'rtl';
                  el.scrollLeft += isRtl ? -e.deltaY : e.deltaY;
                }
              }}
              className="no-scrollbar flex h-full min-w-0 flex-1 items-center overflow-x-auto px-1 py-1"
            >
              <div key={activeTab} className="flex w-full items-center animate-ribbon-enter">
                {ribbonContent}
              </div>
            </div>
            {canScrollEnd && (
              <button
                type="button"
                onClick={() =>
                  ribbonScrollRef.current?.scrollBy({ left: -180, behavior: 'smooth' })
                }
                className="z-10 flex h-8 w-7 shrink-0 items-center justify-center rounded-md bg-elevated/95 text-ink shadow-xs hover:bg-muted"
                aria-label="اسکرول چپ ریبون"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4. Main Workspace: Icon Rail + Dual Column (Sections | Pages) + Canvas */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Far-start OneNote Vertical Navigation Rail */}
        {!focusMode && (
          <nav className="no-print hidden w-12 shrink-0 flex-col items-center justify-between border-e border-border bg-surface py-2 md:flex">
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setShowRecycleBin(false);
                  setShowNavPane((v) => (showRecycleBin ? true : !v));
                }}
                className={`flex h-10 w-10 items-center justify-center rounded-lg transition-all duration-150 active:scale-95 ${
                  showNavPane && !showRecycleBin
                    ? 'bg-accent-soft text-accent'
                    : 'text-ink-muted hover:bg-muted'
                }`}
                title="دفترچه‌ها و صفحه‌ها"
                aria-label="دفترچه‌ها"
              >
                <NotebookTabs className="h-5 w-5 text-violet-600" />
              </button>

              <button
                type="button"
                onClick={onOpenSearch}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-ink-muted transition-all duration-150 hover:bg-muted active:scale-95"
                title="جستجو (Ctrl+K)"
                aria-label="جستجو"
              >
                <Search className="h-5 w-5 text-sky-600" />
              </button>

              <button
                type="button"
                onClick={onOpenCalendar}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-ink-muted transition-all duration-150 hover:bg-muted active:scale-95"
                title="تقویم شمسی و یادآورها"
                aria-label="تقویم شمسی"
              >
                <Calendar className="h-5 w-5 text-amber-600" />
              </button>

              <button
                type="button"
                onClick={onOpenTasks}
                className="relative flex h-10 w-10 items-center justify-center rounded-lg text-ink-muted transition-all duration-150 hover:bg-muted active:scale-95"
                title="تسک‌ها و تاریخچه"
                aria-label="تسک‌ها"
              >
                <ListTodo className="h-5 w-5 text-indigo-600" />
                {pendingTasksCount > 0 && (
                  <span className="pointer-events-none absolute -top-0.5 -end-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-bold leading-none tabular-nums text-white shadow-xs">
                    <span className="translate-y-[0.5px]">
                      {formatDigits(pendingTasksCount > 99 ? '99+' : pendingTasksCount, digitMode)}
                    </span>
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={onOpenCalculator}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-ink-muted transition-all duration-150 hover:bg-muted active:scale-95"
                title="ماشین‌حساب شناور"
                aria-label="ماشین‌حساب"
              >
                <Calculator className="h-5 w-5 text-emerald-600" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowRecycleBin(!showRecycleBin);
                setShowNavPane(true);
              }}
              className={`flex h-10 w-10 items-center justify-center rounded-lg transition-all duration-150 active:scale-95 ${
                showRecycleBin ? 'bg-danger/15 text-danger' : 'text-ink-muted hover:bg-muted'
              }`}
              title="سطل بازیافت"
              aria-label="سطل بازیافت"
            >
              <Trash2 className="h-5 w-5 text-rose-500" />
            </button>
          </nav>
        )}

        {/* Smoothly Animated Dual-column OneNote Sidebar */}
        <aside
          style={{ width: isSidebarVisible ? navWidth : 0, opacity: isSidebarVisible ? 1 : 0 }}
          className={`no-print hidden h-full shrink-0 flex-col overflow-hidden bg-surface md:flex ${
            isResizing ? 'select-none transition-none' : 'transition-all duration-200 ease-out'
          } ${isSidebarVisible ? 'border-e border-border' : 'pointer-events-none border-e-0'}`}
        >
          <div style={{ width: navWidth, minWidth: navWidth }} className="flex h-full flex-col">
            <div
              onContextMenu={(e) => {
                if (!currentNotebook) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                setNbCtxMenu({
                  nbId: currentNotebook.id,
                  x: e.clientX,
                  y: e.clientY,
                  anchorRect: { top: r.top, bottom: r.bottom, left: r.left },
                });
              }}
              className="flex h-11 shrink-0 items-center justify-between gap-1 border-b border-border bg-elevated px-2.5"
            >
              {editingSidebarNb && currentNotebook ? (
                <input
                  autoFocus
                  value={editingSidebarNbText}
                  onChange={(e) => setEditingSidebarNbText(e.target.value)}
                  onBlur={() => {
                    void renameNotebook(currentNotebook.id, editingSidebarNbText);
                    setEditingSidebarNb(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      void renameNotebook(currentNotebook.id, editingSidebarNbText);
                      setEditingSidebarNb(false);
                    } else if (e.key === 'Escape') {
                      e.stopPropagation();
                      setEditingSidebarNb(false);
                    }
                  }}
                  className="min-w-0 flex-1 rounded-md border border-accent bg-surface px-2 py-1 text-xs font-semibold text-ink outline-none"
                />
              ) : (
                <button
                  ref={nbSidebarBtnRef}
                  type="button"
                  onClick={(e) => toggleNbDropdownAt(e.currentTarget)}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-xs font-bold text-ink transition-colors hover:bg-muted/70 hover:text-accent"
                  title="انتخاب یا ساخت دفترچه"
                >
                  <Book
                    className="h-4 w-4 shrink-0"
                    style={{ color: currentNotebook?.color ?? 'var(--accent)' }}
                  />
                  <span className="truncate">{currentNotebook?.title ?? 'دفترچه'}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                </button>
              )}

              {currentNotebook && !editingSidebarNb && (
                <button
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setNbCtxMenu({
                      nbId: currentNotebook.id,
                      x: rect.left,
                      y: rect.bottom + 4,
                      anchorRect: { top: rect.top, bottom: rect.bottom, left: rect.left },
                    });
                  }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-muted hover:text-ink"
                  title="ویرایش یا حذف دفترچه"
                  aria-label={`گزینه‌های دفترچه ${currentNotebook.title}`}
                >
                  <MoreVertical className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-x-reverse divide-border">
              <div className="min-h-0 overflow-hidden bg-surface">{sectionsPane}</div>
              <div className="min-h-0 overflow-hidden bg-elevated/60">{pagesPane}</div>
            </div>
          </div>
        </aside>

        {/* Resizer handle */}
        {isSidebarVisible && (
          <div
            role="separator"
            aria-orientation="vertical"
            onPointerDown={(e) => {
              dragging.current = true;
              setIsResizing(true);
              startX.current = e.clientX;
              startW.current = navWidth;
            }}
            className="no-print hidden w-1.5 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-accent/40 active:bg-accent md:block"
          />
        )}

        {/* Page Content Canvas */}
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-elevated">
          {focusMode && onToggleFocusMode && (
            <button
              type="button"
              onClick={onToggleFocusMode}
              className="no-print animate-modal-pop absolute top-3 end-4 z-30 flex items-center gap-1.5 rounded-full border border-border bg-elevated/90 px-3 py-1.5 text-xs font-medium text-ink shadow-md backdrop-blur-md transition-colors hover:bg-muted"
              title="خروج از نمای تمام‌صفحه (F11)"
            >
              <Minimize2 className="h-3.5 w-3.5 text-accent" />
              <span>خروج از حالت تمرکز</span>
            </button>
          )}
          {editorPane}
        </main>

        {/* Mobile/Tablet Drawer */}
        {mobileDrawerOpen && (
          <div className="no-print fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-black/45 backdrop-blur-xs"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <div className="animate-list-enter relative z-10 flex h-full w-80 max-w-[92vw] flex-col bg-elevated shadow-2xl">
              <div className="flex h-12 items-center justify-between border-b border-border px-3">
                <span className="text-xs font-bold text-ink">
                  {currentNotebook?.title ?? 'دفترچه'}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-x-reverse divide-border">
                <div className="min-h-0 overflow-y-auto">{sectionsPane}</div>
                <div className="min-h-0 overflow-y-auto">{pagesPane}</div>
              </div>
              <div className="flex items-center justify-center border-t border-border bg-surface px-3 py-2">
                <button
                  type="button"
                  onClick={() => setShowRecycleBin(!showRecycleBin)}
                  className={`flex h-9 w-full items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors ${
                    showRecycleBin
                      ? 'bg-danger/15 text-danger'
                      : 'text-ink-muted hover:bg-muted hover:text-ink'
                  }`}
                >
                  <Trash2 className="h-4 w-4 text-rose-500" />
                  <span>{showRecycleBin ? 'بازگشت به صفحه‌ها' : 'سطل بازیافت'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile/Tablet Bottom Navigation Bar (Thumb-friendly Android & narrow Windows UX) */}
      {!focusMode && (
        <nav
          aria-label="ناوبری سریع موبایل"
          className="no-print flex h-14 w-full shrink-0 items-center justify-around border-t border-border bg-elevated/95 px-2 backdrop-blur-md md:hidden"
        >
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl px-3 py-1 text-[10px] font-medium transition-colors ${
              mobileDrawerOpen ? 'text-accent' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <NotebookTabs className="h-5 w-5 text-violet-600" />
            <span>دفترچه‌ها</span>
          </button>
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex flex-col items-center justify-center gap-0.5 rounded-xl px-3 py-1 text-[10px] font-medium text-ink-muted hover:text-ink"
          >
            <Search className="h-5 w-5 text-sky-600" />
            <span>جستجو</span>
          </button>
          <button
            type="button"
            onClick={onOpenCalendar}
            className="flex flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[10px] font-medium text-ink-muted hover:text-ink"
          >
            <Calendar className="h-5 w-5 text-amber-600" />
            <span>تقویم</span>
          </button>
          <button
            type="button"
            onClick={onOpenTasks}
            className="relative flex flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[10px] font-medium text-ink-muted hover:text-ink"
          >
            <div className="relative">
              <ListTodo className="h-5 w-5 text-indigo-600" />
              {pendingTasksCount > 0 && (
                <span className="pointer-events-none absolute -top-1 -end-2 inline-flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-indigo-600 px-1 text-[9px] font-bold leading-none tabular-nums text-white">
                  <span className="translate-y-[0.5px]">
                    {formatDigits(pendingTasksCount > 99 ? '99+' : pendingTasksCount, digitMode)}
                  </span>
                </span>
              )}
            </div>
            <span>تسک‌ها</span>
          </button>
          <button
            type="button"
            onClick={onOpenCalculator}
            className="flex flex-col items-center justify-center gap-0.5 rounded-xl px-3 py-1 text-[10px] font-medium text-ink-muted hover:text-ink"
          >
            <Calculator className="h-5 w-5 text-emerald-600" />
            <span>حساب</span>
          </button>
          <button
            type="button"
            onClick={onOpenSync}
            className="flex flex-col items-center justify-center gap-0.5 rounded-xl px-3 py-1 text-[10px] font-medium text-ink-muted hover:text-ink"
          >
            <Cloud
              className={`h-5 w-5 ${
                providerKind === 'none'
                  ? 'text-ink-muted'
                  : syncStatus === 'synced'
                    ? 'text-emerald-600'
                    : syncStatus === 'error'
                      ? 'text-danger'
                      : 'text-accent'
              }`}
            />
            <span>سینک</span>
          </button>
        </nav>
      )}

      {/* Portaled Notebook Switcher & Management Popover */}
      {nbDropdownOpen &&
        createPortal(
          <div
            ref={nbDropdownRef}
            style={{ top: nbDropdownPos.top, left: nbDropdownPos.left }}
            className="animate-modal-pop fixed z-[125] w-72 rounded-xl border border-border bg-elevated p-2.5 shadow-2xl"
          >
            <div className="mb-1.5 flex items-center justify-between px-2 text-[11px] font-semibold text-ink-muted">
              <span>مدیریت دفترچه‌های یادداشت</span>
              <span>{activeNotebooks.length} دفترچه</span>
            </div>
            <div className="max-h-60 space-y-1 overflow-y-auto">
              {activeNotebooks.map((nb) => (
                <div
                  key={nb.id}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    setNbCtxMenu({
                      nbId: nb.id,
                      x: e.clientX,
                      y: e.clientY,
                      anchorRect: { top: r.top, bottom: r.bottom, left: r.left },
                    });
                  }}
                  className={`flex min-h-[40px] items-center justify-between gap-1 rounded-lg px-2 text-xs transition-colors ${
                    nb.id === selectedNotebookId
                      ? 'bg-accent-soft font-semibold text-accent'
                      : 'hover:bg-muted'
                  }`}
                >
                  {editingNbId === nb.id ? (
                    <input
                      autoFocus
                      value={editingNbText}
                      onChange={(e) => setEditingNbText(e.target.value)}
                      onBlur={() => {
                        void renameNotebook(nb.id, editingNbText);
                        setEditingNbId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          void renameNotebook(nb.id, editingNbText);
                          setEditingNbId(null);
                        } else if (e.key === 'Escape') {
                          e.stopPropagation();
                          setEditingNbId(null);
                        }
                      }}
                      className="min-w-0 flex-1 rounded border border-accent bg-surface px-1.5 py-1 text-xs text-ink outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        selectNotebook(nb.id);
                        setNbDropdownOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-start"
                    >
                      <Book className="h-3.5 w-3.5 shrink-0" style={{ color: nb.color }} />
                      <span className="truncate">{nb.title}</span>
                    </button>
                  )}

                  {editingNbId !== nb.id && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNbId(nb.id);
                          setEditingNbText(nb.title);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-sky-600"
                        title="ویرایش نام دفترچه"
                        aria-label={`ویرایش نام ${nb.title}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          const r = e.currentTarget.getBoundingClientRect();
                          setNbColorPopover({
                            nbId: nb.id,
                            top: Math.min(r.bottom + 6, window.innerHeight - 250),
                            left: Math.max(12, Math.min(r.left, window.innerWidth - 255)),
                          });
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-violet-600"
                        title="تغییر رنگ دفترچه"
                        aria-label={`تغییر رنگ ${nb.title}`}
                      >
                        <Palette className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteNbId(nb.id)}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-danger"
                        title="حذف دفترچه"
                        aria-label={`حذف ${nb.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <form onSubmit={handleCreateNb} className="mt-2 flex gap-1 border-t border-border pt-2">
              <input
                ref={newNbInputRef}
                value={newNbName}
                onChange={(e) => setNewNbName(e.target.value)}
                placeholder="نام دفترچه جدید..."
                className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-ink outline-none focus:border-accent"
              />
              <button
                type="submit"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-white hover:opacity-90"
                title="ساخت دفترچه"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>,
          document.body,
        )}

      {/* Notebook Context Menu */}
      {nbCtxMenu && (
        <ContextMenu
          x={nbCtxMenu.x}
          y={nbCtxMenu.y}
          items={buildNbMenuItems(nbCtxMenu.nbId, nbCtxMenu.anchorRect)}
          onClose={() => setNbCtxMenu(null)}
        />
      )}

      {/* Notebook Color Picker Popover */}
      {nbColorPopover &&
        nbColorTarget &&
        createPortal(
          <div
            ref={nbColorPopoverRef}
            style={{ top: nbColorPopover.top, left: nbColorPopover.left }}
            className="animate-modal-pop fixed z-[130] w-60 rounded-xl border border-border bg-elevated p-3 shadow-2xl"
          >
            <div className="mb-2.5 flex items-center justify-between text-[11px] font-semibold text-ink-muted">
              <span className="truncate">رنگ دفترچه «{nbColorTarget.title}»</span>
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-full"
                style={{ backgroundColor: nbColorTarget.color }}
              />
            </div>
            <div className="mb-2.5 grid grid-cols-5 gap-2">
              {SECTION_COLORS.map((c) => {
                const active = nbColorTarget.color.toLowerCase() === c.toLowerCase();
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      void setNotebookColor(nbColorTarget.id, c);
                      setNbColorPopover(null);
                    }}
                    className={`flex h-7 w-7 items-center justify-center rounded-full border transition-transform hover:scale-110 ${
                      active
                        ? 'scale-105 border-white ring-2 ring-accent/45'
                        : 'border-black/10 dark:border-white/15'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={c}
                  >
                    {active && <Check className="h-3.5 w-3.5 text-white drop-shadow-xs" />}
                  </button>
                );
              })}
            </div>
            <div className="border-t border-border pt-2">
              <label className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-xs text-ink hover:bg-muted">
                <span className="flex items-center gap-2">
                  <span
                    className="h-4 w-4 rounded-full border border-border"
                    style={{
                      background:
                        'conic-gradient(#ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)',
                    }}
                  />
                  <span>رنگ دلخواه...</span>
                </span>
                <input
                  type="color"
                  value={nbColorTarget.color}
                  onChange={(e) => void setNotebookColor(nbColorTarget.id, e.target.value)}
                  className="sr-only"
                />
              </label>
            </div>
          </div>,
          document.body,
        )}

      {confirmDeleteNbId && (
        <ConfirmDialog
          title="انتقال دفترچه به سطل بازیافت"
          message="آیا از حذف این دفترچه مطمئن هستید؟ تمام بخش‌ها و صفحه‌های آن به سطل بازیافت منتقل می‌شوند و قابل بازگردانی هستند."
          confirmLabel="حذف دفترچه"
          onConfirm={() => {
            void deleteNotebook(confirmDeleteNbId);
            setConfirmDeleteNbId(null);
          }}
          onCancel={() => setConfirmDeleteNbId(null)}
        />
      )}
    </div>
  );
};
