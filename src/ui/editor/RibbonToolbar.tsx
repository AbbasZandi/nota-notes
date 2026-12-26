import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeftRight,
  Bold,
  CalendarPlus,
  ChevronDown,
  Cloud,
  Code,
  Code2,
  Download,
  Eraser,
  FileText,
  Grid,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  ImagePlus,
  Italic,
  Keyboard,
  Lasso,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Maximize2,
  Mic,
  Minus,
  MousePointer,
  Paperclip,
  Pen,
  Printer,
  Quote,
  Redo2,
  RemoveFormatting,
  Ruler,
  Shapes,
  ShieldCheck,
  Smile,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Underline,
  Undo2,
  Upload,
  Video,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { RibbonTab } from '@ui/layout/OneNoteShell';
import type { Page } from '@core/models/types';
import { useSettingsStore } from '@store/useSettingsStore';
import { breakHistoryCoalesce, useNotebookStore } from '@store/useNotebookStore';
import { INK_COLORS, INK_SIZES, type InkTool } from './inkTypes';
import { triggerAppPrint } from '@core/print/printPage';

interface RibbonToolbarProps {
  activeTab: RibbonTab;
  editor: Editor | null;
  resolveEditor?: () => Editor | null;
  hasActivePage?: boolean;
  editorTick?: number;
  readOnly?: boolean;
  inkTool: InkTool;
  inkColor: string;
  inkSize: number;
  palmRejection: boolean;
  showRuler: boolean;
  inkToShape?: boolean;
  hasInkStrokes: boolean;
  onSelectInkTool: (tool: InkTool) => void;
  onSelectInkColor: (color: string) => void;
  onSelectInkSize: (size: number) => void;
  onTogglePalmRejection: () => void;
  onToggleRuler: () => void;
  onToggleInkToShape?: () => void;
  onOpenHandwritingToText?: () => void;
  onClearInk: () => void;
  pageColor: string | null;
  ruleLines: NonNullable<Page['ruleLines']>;
  zoom: number;
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  onChangePageColor: (color: string | null) => void;
  onChangeRuleLines: (mode: NonNullable<Page['ruleLines']>) => void;
  onChangeZoom: (zoom: number) => void;
  onAddContainer: () => void;
  onInsertTable?: (rows: number, cols: number) => void;
  onInsertSymbol?: (symbol: string) => void;
  onToggleActiveBlockDir?: () => void;
  onInsertImage: () => void;
  onAttachFile: () => void;
  onRecordAudio?: () => void;
  onRecordVideo?: () => void;
  onInsertJalaliDate: () => void;
  onOpenTemplates: () => void;
  onOpenSync: () => void;
  onExportJson: () => void;
  onImportJson: () => void;
  onImportOneNote: () => void;
  onExportMarkdown: () => void;
}

const TEXT_COLORS = [
  '#171c26',
  '#475569',
  '#6d28d9',
  '#2563eb',
  '#0891b2',
  '#059669',
  '#ca8a04',
  '#ea580c',
  '#dc2626',
  '#db2777',
] as const;

const HIGHLIGHT_COLORS = [
  { label: 'زرد', value: '#fef08a' },
  { label: 'سبز', value: '#bbf7d0' },
  { label: 'آبی', value: '#bae6fd' },
  { label: 'صورتی', value: '#fbcfe8' },
  { label: 'بنفش', value: '#ddd6fe' },
] as const;

const EMOJI_GROUPS: { title: string; items: readonly string[] }[] = [
  {
    title: 'وضعیت و کار',
    items: [
      '✅', '☑️', '❌', '⚠️', '❗', '❓', '⭐', '🌟',
      '🔥', '💡', '📌', '📍', '🎯', '🏆', '🚩', '🔔',
      '⏳', '⏰', '📅', '🗓️', '📝', '📋', '📊', '📈',
      '📉', '📎', '📁', '📂', '🗂️', '🔒', '🔓', '🔑',
    ],
  },
  {
    title: 'ایموجی‌ها',
    items: [
      '😀', '😊', '🙂', '😎', '🤔', '😅', '😢', '😡',
      '👍', '👎', '👏', '🙏', '🤝', '💪', '🎉', '🎊',
      '❤️', '💜', '💙', '💚', '🧡', '✨', '💯', '🚀',
    ],
  },
  {
    title: 'مطالعه و ابزار',
    items: [
      '📚', '📖', '✏️', '🖊️', '📏', '📐', '🔍', '💬',
      '💭', '📢', '🎙️', '🎥', '📷', '🎧', '💻', '📱',
      '🌐', '🔗', '⚡', '☕', '🏠', '🏢', '✈️', '💰',
    ],
  },
  {
    title: 'نماد و ریاضی',
    items: [
      '✓', '✗', '✔', '✘', '•', '◦', '▪', '▸',
      '→', '←', '↑', '↓', '↔', '⇒', '⇐', '⇄',
      '★', '☆', '◆', '◇', '●', '○', '§', '¶',
      '±', '×', '÷', '≈', '≠', '≤', '≥', '∞',
      '√', '∑', '∏', 'Δ', 'π', '°', '٪', '€',
      '$', '£', '©', '®', '™', '«', '»', '—',
    ],
  },
];

// Authentic OneNote 4x4 pastel page colors (matching OneNote Page Color picker)
const ONENOTE_PAGE_COLORS = [
  '#eff6ff', '#ecfeff', '#f0fdf4', '#fef2f2',
  '#e0e7ff', '#e0f2fe', '#ecfccb', '#fff1f2',
  '#f3e8ff', '#f1f5f9', '#f7fee7', '#ffedd5',
  '#fae8ff', '#fce7f3', '#fef9c3', '#fef3c7',
] as const;

const RULED_PRESETS: { id: NonNullable<Page['ruleLines']>; gap: number; label: string }[] = [
  { id: 'ruled-1', gap: 4, label: 'خط‌دار باریک' },
  { id: 'ruled-2', gap: 6, label: 'خط‌دار استاندارد' },
  { id: 'ruled-3', gap: 8, label: 'خط‌دار متوسط' },
  { id: 'ruled-4', gap: 11, label: 'خط‌دار عریض' },
];

const GRID_PRESETS: { id: NonNullable<Page['ruleLines']>; step: number; label: string }[] = [
  { id: 'grid-1', step: 5, label: 'شطرنجی ریز' },
  { id: 'grid-2', step: 7, label: 'شطرنجی کوچک' },
  { id: 'grid-3', step: 10, label: 'شطرنجی متوسط' },
  { id: 'grid-4', step: 13, label: 'شطرنجی بزرگ' },
];

export const RibbonToolbar: React.FC<RibbonToolbarProps> = ({
  activeTab,
  editor,
  resolveEditor,
  hasActivePage = true,
  readOnly = false,
  inkTool,
  inkColor,
  inkSize,
  palmRejection,
  showRuler,
  inkToShape = false,
  hasInkStrokes,
  onSelectInkTool,
  onSelectInkColor,
  onSelectInkSize,
  onTogglePalmRejection,
  onToggleRuler,
  onToggleInkToShape,
  onOpenHandwritingToText,
  onClearInk,
  pageColor,
  ruleLines,
  zoom,
  focusMode = false,
  onToggleFocusMode,
  onChangePageColor,
  onChangeRuleLines,
  onChangeZoom,
  onAddContainer: _onAddContainer,
  onInsertTable,
  onInsertSymbol,
  onToggleActiveBlockDir,
  onInsertImage,
  onAttachFile,
  onRecordAudio,
  onRecordVideo,
  onInsertJalaliDate,
  onOpenTemplates,
  onOpenSync,
  onExportJson,
  onImportJson,
  onImportOneNote,
  onExportMarkdown,
}) => {
  const {
    showGregorianAlongside,
    setShowGregorianAlongside,
    canvasPageSize,
    setCanvasPageSize,
    defaultFontFamily,
    defaultFontSize,
  } = useSettingsStore();
  const { showRecycleBin, setShowRecycleBin, canUndo, canRedo, undoGlobal, redoGlobal } =
    useNotebookStore();

  const renderUnifiedHistory = () => {
    if (readOnly || (!canUndo && !canRedo)) return null;
    return (
      <>
        <div className="flex shrink-0 items-center gap-0.5">
          {canUndo &&
            iconBtn(
              false,
              () => void undoGlobal(),
              'واگرد (Ctrl+Z)',
              <Undo2 className="h-4 w-4 text-sky-600 rtl:scale-x-[-1]" />,
            )}
          {canRedo &&
            iconBtn(
              false,
              () => void redoGlobal(),
              'ازنو (Ctrl+Y)',
              <Redo2 className="h-4 w-4 text-sky-600 rtl:scale-x-[-1]" />,
            )}
        </div>
        <div className="mx-1 h-5 w-px shrink-0 bg-border" />
      </>
    );
  };

  const [, setLocalEditorTick] = useState(0);
  useEffect(() => {
    if (!editor) return;
    const bump = () => setLocalEditorTick((n) => n + 1);
    bump();
    editor.on('transaction', bump);
    editor.on('selectionUpdate', bump);
    editor.on('focus', bump);
    editor.on('blur', bump);
    editor.on('update', bump);
    return () => {
      editor.off('transaction', bump);
      editor.off('selectionUpdate', bump);
      editor.off('focus', bump);
      editor.off('blur', bump);
      editor.off('update', bump);
    };
  }, [editor]);

  type PopoverKind =
    | 'none'
    | 'textColor'
    | 'highlight'
    | 'table'
    | 'pageColor'
    | 'ruleLines'
    | 'inkSize'
    | 'emoji'
    | 'link';

  const [openPopover, setOpenPopover] = useState<PopoverKind>('none');
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 128, left: 200 });
  const [tableHover, setTableHover] = useState<{ r: number; c: number }>({ r: 3, c: 3 });
  const [linkDraft, setLinkDraft] = useState('');
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerElRef = useRef<HTMLElement | null>(null);

  const togglePopover = (kind: Exclude<PopoverKind, 'none'>, triggerEl: HTMLElement) => {
    if (openPopover === kind) {
      setOpenPopover('none');
      triggerElRef.current = null;
      return;
    }
    triggerElRef.current = triggerEl;
    const rect = triggerEl.getBoundingClientRect();
    setPopoverPos({
      top: rect.bottom + 6,
      left: Math.max(12, Math.min(rect.left, window.innerWidth - 270)),
    });
    setOpenPopover(kind);
  };

  useLayoutEffect(() => {
    if (openPopover === 'none' || !popoverRef.current || !triggerElRef.current) return;
    const trigRect = triggerElRef.current.getBoundingClientRect();
    const popRect = popoverRef.current.getBoundingClientRect();
    const clampedLeft = Math.max(
      12,
      Math.min(trigRect.left, window.innerWidth - popRect.width - 12),
    );
    const clampedTop = Math.min(trigRect.bottom + 6, window.innerHeight - popRect.height - 12);
    if (Math.abs(clampedLeft - popoverPos.left) > 1 || Math.abs(clampedTop - popoverPos.top) > 1) {
      setPopoverPos({ top: Math.max(12, clampedTop), left: clampedLeft });
    }
  }, [openPopover, popoverPos.left, popoverPos.top]);

  useEffect(() => {
    if (openPopover === 'none') return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (triggerElRef.current?.contains(target)) return;
      if (popoverRef.current && !popoverRef.current.contains(target)) {
        setOpenPopover('none');
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPopover('none');
    };
    const onResize = () => setOpenPopover('none');
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('touchstart', onOutside);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('touchstart', onOutside);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [openPopover]);

  const iconBtn = (
    active: boolean,
    onClick: () => void,
    title: string,
    icon: React.ReactNode,
    disabled = false,
  ) => (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled || readOnly}
      title={title}
      aria-label={title}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-all duration-150 active:scale-95 disabled:opacity-35 ${
        active
          ? 'bg-accent-soft text-accent ring-1 ring-accent/30'
          : 'text-ink-muted hover:bg-muted hover:text-ink'
      }`}
    >
      {icon}
    </button>
  );

  const actionPill = (
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void,
    label: string,
    icon: React.ReactNode,
    active = false,
    disabled = false,
  ) => (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-all duration-150 active:scale-95 disabled:opacity-35 ${
        active
          ? 'bg-accent text-white shadow-xs'
          : 'text-ink-muted hover:bg-muted hover:text-ink'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  const getLiveEditor = (): Editor | null => {
    const resolved = resolveEditor?.() ?? null;
    if (resolved) return resolved;
    if (editor && !editor.isDestroyed && editor.view?.dom?.isConnected) {
      return editor;
    }
    return null;
  };

  const toggleBlockquoteSmart = (ed: Editor | null) => {
    if (!ed) return;
    if (ed.isActive('blockquote')) {
      const lifted = ed.chain().focus().lift('blockquote').run();
      if (!lifted) {
        ed.chain().focus().toggleBlockquote().run();
      }
      if (ed.isActive('blockquote')) {
        ed.chain().focus().clearNodes().run();
      }
    } else {
      const wrapped = ed.chain().focus().setBlockquote().run();
      if (!wrapped) {
        ed.chain().focus().toggleBlockquote().run();
      }
    }
  };

  const applyLinkDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const liveEd = getLiveEditor();
    if (!liveEd) return;
    breakHistoryCoalesce();
    const trimmed = linkDraft.trim();
    if (!trimmed) {
      liveEd.chain().focus().unsetLink().run();
      setOpenPopover('none');
      return;
    }
    if (/^(javascript|data|vbscript):/i.test(trimmed)) {
      return;
    }
    const href = /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
    liveEd.chain().focus().setLink({ href }).run();
    setOpenPopover('none');
  };

  if (activeTab === 'file') {
    return (
      <div className="animate-fade-slide flex items-center gap-1 whitespace-nowrap">
        {actionPill(onExportJson, 'پشتیبان JSON', <Download className="h-3.5 w-3.5 text-emerald-600" />)}
        {actionPill(onImportJson, 'بازیابی JSON', <Upload className="h-3.5 w-3.5 text-sky-600" />)}
        {actionPill(onImportOneNote, 'وارد کردن از OneNote', <Upload className="h-3.5 w-3.5 text-indigo-600" />)}
        {actionPill(onExportMarkdown, 'خروجی Markdown', <FileText className="h-3.5 w-3.5 text-violet-600" />)}
        {actionPill(() => triggerAppPrint('Nota-Document'), 'چاپ / PDF', <Printer className="h-3.5 w-3.5 text-amber-600" />)}
        <div className="mx-1 h-5 w-px shrink-0 bg-border" />
        {actionPill(onOpenSync, 'همگام‌سازی ابری', <Cloud className="h-3.5 w-3.5 text-blue-600" />)}
        {actionPill(
          () => setShowRecycleBin(!showRecycleBin),
          'سطل بازیافت',
          <Trash2 className={`h-3.5 w-3.5 ${showRecycleBin ? 'text-white' : 'text-rose-500'}`} />,
          showRecycleBin,
        )}
      </div>
    );
  }

  if (activeTab === 'insert') {
    const liveInsertEd = getLiveEditor();
    const inTable = Boolean(liveInsertEd?.isActive('table'));
    const insertDisabled = readOnly || !hasActivePage;
    return (
      <div className="animate-fade-slide flex items-center gap-1 whitespace-nowrap">
        {renderUnifiedHistory()}

        {/* Interactive Table Grid Picker (rendered in Portal so never clipped) */}
        <div className="relative">
          {actionPill(
            (e) => togglePopover('table', e.currentTarget),
            'جدول',
            <TableIcon className={`h-3.5 w-3.5 ${openPopover === 'table' ? 'text-white' : 'text-teal-600'}`} />,
            openPopover === 'table',
            insertDisabled,
          )}
          {openPopover === 'table' &&
            createPortal(
              <div
                ref={popoverRef}
                data-ribbon-popover="true"
                style={{ top: popoverPos.top, left: popoverPos.left }}
                className="animate-modal-pop fixed z-[120] rounded-xl border border-border bg-elevated p-3 shadow-xl"
              >
                <div className="mb-2 text-center text-[11px] font-medium text-ink-muted">
                  {tableHover.r} × {tableHover.c}
                </div>
                <div className="grid grid-cols-6 gap-1" dir="ltr">
                  {Array.from({ length: 36 }, (_, idx) => {
                    const r = Math.floor(idx / 6) + 1;
                    const c = (idx % 6) + 1;
                    const activeCell = r <= tableHover.r && c <= tableHover.c;
                    return (
                      <button
                        key={`${r}-${c}`}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setTableHover({ r, c })}
                        onClick={() => {
                          if (onInsertTable) {
                            onInsertTable(r, c);
                          } else {
                            breakHistoryCoalesce();
                            getLiveEditor()
                              ?.chain()
                              .focus()
                              .insertTable({ rows: r, cols: c, withHeaderRow: true })
                              .run();
                          }
                          setOpenPopover('none');
                        }}
                        className={`h-4 w-4 rounded-xs border transition-colors ${
                          activeCell
                            ? 'border-accent bg-accent/30'
                            : 'border-border bg-surface hover:border-accent/50'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>,
              document.body,
            )}
        </div>

        {inTable && (
          <>
            {actionPill(() => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().addRowBefore().run(); }, '+ سطر بالا', <TableIcon className="h-3 w-3" />)}
            {actionPill(() => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().addRowAfter().run(); }, '+ سطر پایین', <TableIcon className="h-3 w-3" />)}
            {actionPill(() => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().deleteRow().run(); }, '- سطر', <TableIcon className="h-3 w-3 text-rose-500" />)}
            {actionPill(() => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().addColumnBefore().run(); }, '+ ستون قبل', <TableIcon className="h-3 w-3" />)}
            {actionPill(() => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().addColumnAfter().run(); }, '+ ستون بعد', <TableIcon className="h-3 w-3" />)}
            {actionPill(() => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().deleteColumn().run(); }, '- ستون', <TableIcon className="h-3 w-3 text-rose-500" />)}
            {actionPill(() => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().deleteTable().run(); }, 'حذف جدول', <Trash2 className="h-3 w-3 text-rose-500" />)}
          </>
        )}

        {actionPill(() => onInsertImage(), 'تصویر', <ImagePlus className="h-3.5 w-3.5 text-sky-600" />, false, insertDisabled)}
        {actionPill(() => onAttachFile(), 'پیوست فایل', <Paperclip className="h-3.5 w-3.5 text-indigo-500" />, false, insertDisabled)}
        {onRecordAudio &&
          actionPill(() => onRecordAudio(), 'ضبط صدا', <Mic className="h-3.5 w-3.5 text-rose-600" />, false, insertDisabled)}
        {onRecordVideo &&
          actionPill(() => onRecordVideo(), 'ضبط ویدیو', <Video className="h-3.5 w-3.5 text-sky-600" />, false, insertDisabled)}
        <div className="relative">
          {actionPill(
            (e) => {
              const prev = (getLiveEditor()?.getAttributes('link').href as string | undefined) ?? '';
              setLinkDraft(prev);
              togglePopover('link', e.currentTarget);
            },
            'پیوند',
            <Link2 className={`h-3.5 w-3.5 ${openPopover === 'link' ? 'text-white' : 'text-blue-600'}`} />,
            openPopover === 'link',
            insertDisabled,
          )}
          {openPopover === 'link' &&
            createPortal(
              <div
                ref={popoverRef}
                data-ribbon-popover="true"
                style={{ top: popoverPos.top, left: popoverPos.left }}
                className="animate-modal-pop fixed z-[120] w-64 rounded-xl border border-border bg-elevated p-3 shadow-xl"
              >
                <form onSubmit={applyLinkDraft} className="space-y-2">
                  <div className="text-[11px] font-semibold text-ink-muted">نشانی پیوند (URL)</div>
                  <input
                    autoFocus
                    dir="ltr"
                    value={linkDraft}
                    onChange={(e) => setLinkDraft(e.target.value)}
                    placeholder="https://example.com"
                    className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                  />
                  <div className="flex justify-end gap-1.5">
                    {getLiveEditor()?.isActive('link') && (
                      <button
                        type="button"
                        onClick={() => {
                          breakHistoryCoalesce();
                          getLiveEditor()?.chain().focus().unsetLink().run();
                          setOpenPopover('none');
                        }}
                        className="rounded-lg px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-500/10"
                      >
                        حذف پیوند
                      </button>
                    )}
                    <button
                      type="submit"
                      className="rounded-lg bg-accent px-3 py-1 text-[11px] font-medium text-white hover:opacity-90"
                    >
                      ثبت
                    </button>
                  </div>
                </form>
              </div>,
              document.body,
            )}
        </div>
        {actionPill(() => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().setHorizontalRule().run(); }, 'جداکننده', <Minus className="h-3.5 w-3.5" />, false, insertDisabled)}
        {actionPill(() => onInsertJalaliDate(), 'تاریخ شمسی', <CalendarPlus className="h-3.5 w-3.5 text-amber-600" />, false, insertDisabled)}
        <div className="relative">
          {actionPill(
            (e) => togglePopover('emoji', e.currentTarget),
            'نماد و ایموجی',
            <Smile className={`h-3.5 w-3.5 ${openPopover === 'emoji' ? 'text-white' : 'text-amber-500'}`} />,
            openPopover === 'emoji',
            insertDisabled,
          )}
          {openPopover === 'emoji' &&
            createPortal(
              <div
                ref={popoverRef}
                data-ribbon-popover="true"
                style={{ top: popoverPos.top, left: popoverPos.left }}
                className="animate-modal-pop fixed z-[120] max-h-80 w-72 overflow-y-auto rounded-xl border border-border bg-elevated p-2.5 shadow-xl"
              >
                <div className="space-y-2.5">
                  {EMOJI_GROUPS.map((group) => (
                    <div key={group.title}>
                      <div className="mb-1 text-[10px] font-semibold text-ink-muted">
                        {group.title}
                      </div>
                      <div className="grid grid-cols-8 gap-1">
                        {group.items.map((sym) => (
                          <button
                            key={sym}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              if (onInsertSymbol) {
                                onInsertSymbol(sym);
                              } else {
                                breakHistoryCoalesce();
                                getLiveEditor()?.chain().focus().insertContent(sym).run();
                              }
                              setOpenPopover('none');
                            }}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-sm transition-colors hover:bg-muted"
                          >
                            {sym}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>,
              document.body,
            )}
        </div>
        {actionPill(onOpenTemplates, 'الگو', <FileText className="h-3.5 w-3.5 text-emerald-600" />)}
      </div>
    );
  }

  if (activeTab === 'draw') {
    return (
      <div className="animate-fade-slide flex items-center gap-1 whitespace-nowrap">
        {renderUnifiedHistory()}

        {actionPill(() => onSelectInkTool('select'), 'انتخاب', <MousePointer className="h-3.5 w-3.5" />, inkTool === 'select')}
        {actionPill(() => onSelectInkTool('pen'), 'قلم', <Pen className={`h-3.5 w-3.5 ${inkTool === 'pen' ? 'text-white' : 'text-violet-600'}`} />, inkTool === 'pen')}
        {actionPill(() => onSelectInkTool('highlighter'), 'ماژیک', <Highlighter className={`h-3.5 w-3.5 ${inkTool === 'highlighter' ? 'text-white' : 'text-amber-500'}`} />, inkTool === 'highlighter')}
        {actionPill(() => onSelectInkTool('eraser-stroke'), 'پاک‌کن خط', <Eraser className={`h-3.5 w-3.5 ${inkTool === 'eraser-stroke' ? 'text-white' : 'text-rose-500'}`} />, inkTool === 'eraser-stroke')}
        {actionPill(() => onSelectInkTool('eraser-point'), 'پاک‌کن نقطه', <Eraser className={`h-3.5 w-3.5 ${inkTool === 'eraser-point' ? 'text-white' : 'text-pink-500'}`} />, inkTool === 'eraser-point')}
        {actionPill(() => onSelectInkTool('lasso'), 'کمند', <Lasso className={`h-3.5 w-3.5 ${inkTool === 'lasso' ? 'text-white' : 'text-indigo-500'}`} />, inkTool === 'lasso')}

        <div className="mx-0.5 h-5 w-px shrink-0 bg-border" />

        {/* Preset + Rainbow Custom Ink Color Circle */}
        <div className="flex shrink-0 items-center gap-1 px-0.5">
          {INK_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => onSelectInkColor(c)}
              className={`h-5 w-5 rounded-full border-2 transition-transform duration-150 ${
                inkColor === c ? 'scale-110 border-accent ring-2 ring-accent/30' : 'border-transparent hover:scale-105'
              }`}
              style={{ backgroundColor: c }}
              aria-label={c}
            />
          ))}
          <label
            className="relative flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-border shadow-xs transition-transform hover:scale-110"
            style={{
              background:
                'conic-gradient(#ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)',
            }}
            title="رنگ دلخواه قلم"
          >
            <input
              type="color"
              value={inkColor}
              onChange={(e) => onSelectInkColor(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
              aria-label="رنگ دلخواه قلم"
            />
          </label>
        </div>

        <div className="mx-0.5 h-5 w-px shrink-0 bg-border" />

        {/* Visual Stroke-Thickness Dropdown Selector */}
        <div className="relative">
          <button
            type="button"
            onClick={(e) => togglePopover('inkSize', e.currentTarget)}
            className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-ink hover:bg-muted"
            title="ضخامت قلم"
          >
            <span
              className="inline-block rounded-full bg-ink"
              style={{ width: Math.min(18, Math.max(4, inkSize + 2)), height: Math.min(18, Math.max(4, inkSize + 2)) }}
            />
            <span>ضخامت</span>
            <ChevronDown className="h-3 w-3 text-ink-muted" />
          </button>
          {openPopover === 'inkSize' &&
            createPortal(
              <div
                ref={popoverRef}
                style={{ top: popoverPos.top, left: popoverPos.left }}
                className="animate-modal-pop fixed z-[120] w-44 rounded-xl border border-border bg-elevated p-2.5 shadow-xl"
              >
                <div className="mb-2 flex items-center justify-around">
                  {INK_SIZES.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => {
                        onSelectInkSize(sz);
                        setOpenPopover('none');
                      }}
                      className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                        inkSize === sz ? 'bg-accent-soft ring-2 ring-accent' : 'hover:bg-muted'
                      }`}
                      title={`ضخامت ${sz}`}
                    >
                      <span
                        className="rounded-full bg-ink"
                        style={{ width: Math.min(20, sz + 3), height: Math.min(20, sz + 3) }}
                      />
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  min={1}
                  max={24}
                  value={inkSize}
                  onChange={(e) => onSelectInkSize(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>,
              document.body,
            )}
        </div>

        <div className="mx-0.5 h-5 w-px shrink-0 bg-border" />

        {actionPill(onToggleRuler, 'خط‌کش', <Ruler className="h-3.5 w-3.5" />, showRuler)}

        {onToggleInkToShape &&
          actionPill(
            onToggleInkToShape,
            'تبدیل به شکل',
            <Shapes className={`h-3.5 w-3.5 ${inkToShape ? 'text-white' : 'text-teal-600'}`} />,
            inkToShape,
            readOnly,
          )}

        {onOpenHandwritingToText &&
          actionPill(
            onOpenHandwritingToText,
            'تبدیل به متن',
            <Wand2 className="h-3.5 w-3.5 text-violet-600" />,
            false,
            readOnly,
          )}

        <button
          type="button"
          onClick={onTogglePalmRejection}
          className={`flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] transition-colors ${
            palmRejection
              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
              : 'text-ink-muted hover:bg-muted'
          }`}
          title="قلم"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>قلم</span>
        </button>

        {hasInkStrokes &&
          actionPill(onClearInk, 'پاک‌کردن همه', <Trash2 className="h-3.5 w-3.5 text-rose-500" />)}
      </div>
    );
  }

  if (activeTab === 'view') {
    const viewPageDisabled = readOnly || !hasActivePage;
    return (
      <div className="animate-fade-slide flex items-center gap-2 whitespace-nowrap text-xs">
        {renderUnifiedHistory()}
        {/* OneNote Page Color 4x4 Dropdown */}
        <div className="relative">
          <button
            type="button"
            disabled={viewPageDisabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => togglePopover('pageColor', e.currentTarget)}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors disabled:opacity-40 ${
              openPopover === 'pageColor' ? 'bg-accent text-white' : 'text-ink hover:bg-muted'
            }`}
          >
            <span
              className="h-3.5 w-3.5 rounded-full border border-border"
              style={{ backgroundColor: pageColor || '#ffffff' }}
            />
            <span>رنگ صفحه</span>
            <ChevronDown className="h-3 w-3" />
          </button>
          {openPopover === 'pageColor' &&
            createPortal(
              <div
                ref={popoverRef}
                style={{ top: popoverPos.top, left: popoverPos.left }}
                className="animate-modal-pop fixed z-[120] w-48 rounded-xl border border-border bg-elevated p-3 shadow-xl"
              >
                <div className="mb-2.5 grid grid-cols-4 gap-2">
                  {ONENOTE_PAGE_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => {
                        onChangePageColor(hex);
                        setOpenPopover('none');
                      }}
                      className={`h-7 w-7 rounded-full border transition-transform hover:scale-110 ${
                        pageColor === hex ? 'border-2 border-accent ring-2 ring-accent/30' : 'border-border'
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`رنگ صفحه ${hex}`}
                    />
                  ))}
                </div>
                <div className="border-t border-border pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onChangePageColor(null);
                      setOpenPopover('none');
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-ink hover:bg-muted"
                  >
                    <span className="h-4 w-4 rounded-full border border-amber-400 bg-yellow-300" />
                    <span>بدون رنگ</span>
                  </button>
                </div>
              </div>,
              document.body,
            )}
        </div>

        {/* OneNote Rule Lines & Grid Lines Dropdown */}
        <div className="relative">
          <button
            type="button"
            disabled={viewPageDisabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => togglePopover('ruleLines', e.currentTarget)}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors disabled:opacity-40 ${
              openPopover === 'ruleLines' ? 'bg-accent text-white' : 'text-ink hover:bg-muted'
            }`}
          >
            <Grid className={`h-3.5 w-3.5 ${openPopover === 'ruleLines' ? 'text-white' : 'text-sky-600'}`} />
            <span>خط‌کشی صفحه</span>
            <ChevronDown className="h-3 w-3" />
          </button>
          {openPopover === 'ruleLines' &&
            createPortal(
              <div
                ref={popoverRef}
                data-ribbon-popover="true"
                style={{ top: popoverPos.top, left: popoverPos.left }}
                className="animate-modal-pop fixed z-[120] w-64 rounded-xl border border-border bg-elevated p-3 shadow-xl"
              >
                <div className="mb-1.5 text-[11px] font-semibold text-ink">خط‌دار (Rule Lines)</div>
                <div className="mb-3 grid grid-cols-4 gap-2">
                  {RULED_PRESETS.map((rp) => (
                    <button
                      key={rp.id}
                      type="button"
                      onClick={() => {
                        onChangeRuleLines(rp.id);
                        setOpenPopover('none');
                      }}
                      title={rp.label}
                      aria-label={rp.label}
                      className={`relative h-10 w-11 overflow-hidden rounded border bg-white transition-transform hover:scale-105 ${
                        ruleLines === rp.id ? 'border-2 border-accent ring-2 ring-accent/25' : 'border-border'
                      }`}
                      style={{
                        backgroundImage: `repeating-linear-gradient(to bottom, transparent 0px, transparent ${rp.gap - 1}px, #3b82f6 ${rp.gap - 1}px, #3b82f6 ${rp.gap}px)`,
                      }}
                    >
                      <span className="absolute inset-y-0 start-2 w-px bg-rose-500" />
                    </button>
                  ))}
                </div>

                <div className="mb-1.5 border-t border-border pt-2 text-[11px] font-semibold text-ink">
                  شطرنجی (Grid Lines)
                </div>
                <div className="mb-3 grid grid-cols-4 gap-2">
                  {GRID_PRESETS.map((gp) => (
                    <button
                      key={gp.id}
                      type="button"
                      onClick={() => {
                        onChangeRuleLines(gp.id);
                        setOpenPopover('none');
                      }}
                      title={gp.label}
                      aria-label={gp.label}
                      className={`h-10 w-11 rounded border bg-white transition-transform hover:scale-105 ${
                        ruleLines === gp.id ? 'border-2 border-accent ring-2 ring-accent/25' : 'border-border'
                      }`}
                      style={{
                        backgroundImage:
                          'linear-gradient(to right, #3b82f6 1px, transparent 1px), linear-gradient(to bottom, #3b82f6 1px, transparent 1px)',
                        backgroundSize: `${gp.step}px ${gp.step}px`,
                      }}
                    />
                  ))}
                </div>

                <div className="border-t border-border pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onChangeRuleLines('none');
                      setOpenPopover('none');
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-ink hover:bg-muted"
                  >
                    <span className="h-4 w-4 rounded border border-border bg-white" />
                    <span>بدون خط (None)</span>
                  </button>
                </div>
              </div>,
              document.body,
            )}
        </div>

        <div className="h-5 w-px shrink-0 bg-border" />

        {/* Canvas Zoom Controls */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onChangeZoom(Math.max(50, zoom - 10))}
            className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-muted"
            title="کوچک‌نمایی"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeZoom(100)}
            className="rounded-md px-1.5 py-0.5 text-[11px] font-medium hover:bg-muted"
            title="اندازه واقعی (۱۰۰٪)"
          >
            {zoom}%
          </button>
          <button
            type="button"
            onClick={() => onChangeZoom(Math.min(200, zoom + 10))}
            className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-muted"
            title="بزرگ‌نمایی"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="h-5 w-px shrink-0 bg-border" />

        {/* Standard A4 vs Freeform Canvas Size Toggle */}
        <div className="flex shrink-0 items-center rounded-lg border border-border bg-surface p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setCanvasPageSize('a4')}
            className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
              canvasPageSize === 'a4'
                ? 'bg-accent text-white shadow-2xs'
                : 'text-ink-muted hover:text-ink'
            }`}
            title="اندازه استاندارد A4 (مناسب چاپ و PDF بدون بریدگی)"
          >
            A4
          </button>
          <button
            type="button"
            onClick={() => setCanvasPageSize('freeform')}
            className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
              canvasPageSize === 'freeform'
                ? 'bg-accent text-white shadow-2xs'
                : 'text-ink-muted hover:text-ink'
            }`}
            title="بوم آزاد و نامحدود"
          >
            آزاد
          </button>
        </div>

        <div className="h-5 w-px shrink-0 bg-border" />

        <label className="flex shrink-0 cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            checked={showGregorianAlongside}
            onChange={(e) => setShowGregorianAlongside(e.target.checked)}
            className="h-3.5 w-3.5 accent-accent"
          />
          <span>میلادی کنار شمسی</span>
        </label>

        {onToggleFocusMode && (
          <>
            <div className="h-5 w-px shrink-0 bg-border" />
            {actionPill(
              onToggleFocusMode,
              'نمای تمرکز (F11)',
              <Maximize2 className="h-3.5 w-3.5 text-violet-600" />,
              focusMode,
            )}
          </>
        )}
      </div>
    );
  }

  if (activeTab === 'help') {
    const appVer = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.3';
    return (
      <div className="animate-fade-slide flex items-center gap-3 whitespace-nowrap text-xs text-ink-muted">
        <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent">
          نوتا v{appVer}
        </span>
        <span className="flex items-center gap-1 font-medium text-ink">
          <Keyboard className="h-3.5 w-3.5" />
          میان‌برها:
        </span>
        <span>جستجو: Ctrl+K</span>
        <span>• جهت بلوک: Ctrl+Shift+D</span>
        <span>• یادداشت سریع: Ctrl+Shift+N</span>
        <span>• پررنگ: Ctrl+B</span>
        <span>• واگرد: Ctrl+Z</span>
        <span>• نمای تمرکز: F11</span>
      </div>
    );
  }

  // Default: "خانه" (Home) Ribbon — Unified Global History, Font/Size, Text Color & Highlight dropdowns
  const textStyleAttrs = (editor?.getAttributes('textStyle') ?? {}) as {
    color?: string;
    fontFamily?: string;
    fontSize?: string;
  };
  const currentColor = textStyleAttrs.color ?? '#171c26';
  const activeFontFamily = textStyleAttrs.fontFamily || defaultFontFamily;
  const activeFontSize = textStyleAttrs.fontSize || defaultFontSize;
  const currentAlign =
    ((editor?.getAttributes('heading').textAlign as string | undefined) ||
      (editor?.getAttributes('paragraph').textAlign as string | undefined)) ??
    null;

  const homeDisabled = !hasActivePage || readOnly;
  return (
    <div className="animate-fade-slide flex items-center gap-0.5 whitespace-nowrap">
      {renderUnifiedHistory()}

      {/* Controlled Font Family & Size */}
      <select
        aria-label="فونت"
        value={activeFontFamily}
        onMouseDown={(e) => e.stopPropagation()}
        onChange={(e) => {
          const val = e.target.value;
          if (val) {
            breakHistoryCoalesce();
            getLiveEditor()?.chain().focus().setFontFamily(val).run();
          }
        }}
        disabled={homeDisabled}
        className="h-7 shrink-0 rounded-md border border-border bg-elevated px-1.5 text-[11px] text-ink outline-none disabled:opacity-40"
      >
        <option value="Vazirmatn, sans-serif">وزیرمتن</option>
        <option value="Tahoma, sans-serif">تاهوما</option>
        <option value="Segoe UI, Tahoma, sans-serif">Segoe UI</option>
        <option value="Arial, sans-serif">Arial</option>
        <option value="Times New Roman, serif">Times New Roman</option>
        <option value="ui-monospace, Consolas, monospace">تک‌عرض (کد)</option>
      </select>

      <select
        aria-label="اندازه فونت"
        value={activeFontSize}
        onMouseDown={(e) => e.stopPropagation()}
        onChange={(e) => {
          const val = e.target.value;
          if (val) {
            breakHistoryCoalesce();
            getLiveEditor()?.chain().focus().setFontSize(val).run();
          }
        }}
        disabled={homeDisabled}
        className="ms-1 h-7 shrink-0 rounded-md border border-border bg-elevated px-1 text-[11px] text-ink outline-none disabled:opacity-40"
      >
        {['12px', '13px', '14px', '15px', '16px', '18px', '20px', '24px', '28px', '32px'].map((sz) => (
          <option key={sz} value={sz}>
            {sz.replace('px', '')}
          </option>
        ))}
      </select>

      <div className="mx-1 h-5 w-px shrink-0 bg-border" />

      {iconBtn(Boolean(editor?.isActive('heading', { level: 1 })), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleHeading({ level: 1 }).run(); }, 'تیتر ۱', <Heading1 className="h-4 w-4 text-violet-600" />, homeDisabled)}
      {iconBtn(Boolean(editor?.isActive('heading', { level: 2 })), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleHeading({ level: 2 }).run(); }, 'تیتر ۲', <Heading2 className="h-4 w-4 text-violet-600" />, homeDisabled)}
      {iconBtn(Boolean(editor?.isActive('heading', { level: 3 })), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleHeading({ level: 3 }).run(); }, 'تیتر ۳', <Heading3 className="h-4 w-4 text-violet-600" />, homeDisabled)}

      <div className="mx-1 h-5 w-px shrink-0 bg-border" />

      {iconBtn(Boolean(editor?.isActive('bold')), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleBold().run(); }, 'پررنگ (Ctrl+B)', <Bold className="h-4 w-4" />, homeDisabled)}
      {iconBtn(Boolean(editor?.isActive('italic')), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleItalic().run(); }, 'کج (Ctrl+I)', <Italic className="h-4 w-4" />, homeDisabled)}
      {iconBtn(Boolean(editor?.isActive('underline')), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleUnderline().run(); }, 'زیرخط (Ctrl+U)', <Underline className="h-4 w-4" />, homeDisabled)}
      {iconBtn(Boolean(editor?.isActive('strike')), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleStrike().run(); }, 'خط‌خورده', <Strikethrough className="h-4 w-4" />, homeDisabled)}
      {iconBtn(Boolean(editor?.isActive('code')), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleCode().run(); }, 'کد خطی', <Code className="h-4 w-4" />, homeDisabled)}

      {/* Highlight Color Dropdown (Portal) */}
      <div className="relative shrink-0">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => togglePopover('highlight', e.currentTarget)}
          disabled={homeDisabled}
          title="هایلایت"
          aria-label="هایلایت"
          className={`flex h-8 items-center gap-0.5 rounded-lg px-1.5 transition-colors disabled:opacity-35 ${
            editor?.isActive('highlight') ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:bg-muted'
          }`}
        >
          <Highlighter className="h-4 w-4 text-amber-500" />
          <ChevronDown className="h-3 w-3" />
        </button>
        {openPopover === 'highlight' &&
          createPortal(
            <div
              ref={popoverRef}
              data-ribbon-popover="true"
              style={{ top: popoverPos.top, left: popoverPos.left }}
              className="animate-modal-pop fixed z-[120] flex items-center gap-1.5 rounded-xl border border-border bg-elevated p-2 shadow-xl"
            >
              {HIGHLIGHT_COLORS.map((hc) => (
                <button
                  key={hc.value}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    breakHistoryCoalesce();
                    getLiveEditor()?.chain().focus().toggleHighlight({ color: hc.value }).run();
                    setOpenPopover('none');
                  }}
                  className="h-6 w-6 rounded-full border border-border transition-transform hover:scale-110"
                  style={{ backgroundColor: hc.value }}
                  title={hc.label}
                />
              ))}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  breakHistoryCoalesce();
                  getLiveEditor()?.chain().focus().unsetHighlight().run();
                  setOpenPopover('none');
                }}
                className="rounded-md px-2 py-1 text-[11px] text-ink-muted hover:bg-muted"
              >
                بدون رنگ
              </button>
            </div>,
            document.body,
          )}
      </div>

      {/* Text Color Dropdown (Portal) */}
      <div className="relative shrink-0">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => togglePopover('textColor', e.currentTarget)}
          disabled={homeDisabled}
          title="رنگ متن"
          aria-label="رنگ متن"
          className="flex h-8 items-center gap-0.5 rounded-lg px-1.5 text-ink-muted transition-colors hover:bg-muted disabled:opacity-35"
        >
          <span className="flex flex-col items-center leading-none">
            <span className="text-xs font-bold text-ink">A</span>
            <span className="mt-0.5 h-1 w-3.5 rounded-full" style={{ backgroundColor: currentColor }} />
          </span>
          <ChevronDown className="h-3 w-3" />
        </button>
        {openPopover === 'textColor' &&
          createPortal(
            <div
              ref={popoverRef}
              data-ribbon-popover="true"
              style={{ top: popoverPos.top, left: popoverPos.left }}
              className="animate-modal-pop fixed z-[120] w-44 rounded-xl border border-border bg-elevated p-2.5 shadow-xl"
            >
              <div className="mb-2 grid grid-cols-5 gap-1.5">
                {TEXT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      breakHistoryCoalesce();
                      getLiveEditor()?.chain().focus().setColor(c).run();
                      setOpenPopover('none');
                    }}
                    className="h-6 w-6 rounded-full border border-border transition-transform hover:scale-110"
                    style={{ backgroundColor: c }}
                    aria-label={c}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2">
                <label
                  className="flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-muted hover:text-ink"
                  title="رنگ دلخواه متن"
                >
                  <span
                    className="h-4 w-4 rounded-full border border-border"
                    style={{
                      background:
                        'conic-gradient(#ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)',
                    }}
                  />
                  <span>رنگ دلخواه</span>
                  <input
                    type="color"
                    value={currentColor}
                    onChange={(e) => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().setColor(e.target.value).run(); }}
                    className="sr-only"
                    aria-label="رنگ دلخواه متن"
                  />
                </label>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    breakHistoryCoalesce();
                    getLiveEditor()?.chain().focus().unsetColor().run();
                    setOpenPopover('none');
                  }}
                  className="text-[11px] text-ink-muted hover:text-ink"
                >
                  پیش‌فرض
                </button>
              </div>
            </div>,
            document.body,
          )}
      </div>

      <div className="mx-1 h-5 w-px shrink-0 bg-border" />

      {iconBtn(Boolean(editor?.isActive('bulletList')), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleBulletList().run(); }, 'فهرست نقطه‌ای', <List className="h-4 w-4 text-teal-600" />, homeDisabled)}
      {iconBtn(Boolean(editor?.isActive('orderedList')), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleOrderedList().run(); }, 'فهرست شماره‌دار', <ListOrdered className="h-4 w-4 text-teal-600" />, homeDisabled)}
      {iconBtn(Boolean(editor?.isActive('taskList')), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleTaskList().run(); }, 'چک‌لیست', <ListChecks className="h-4 w-4 text-emerald-600" />, homeDisabled)}
      {iconBtn(
        Boolean(getLiveEditor()?.isActive('blockquote')),
        () => {
          breakHistoryCoalesce();
          toggleBlockquoteSmart(getLiveEditor());
        },
        'نقل‌قول',
        <Quote className="h-4 w-4 text-indigo-500" />,
        homeDisabled,
      )}
      {iconBtn(Boolean(editor?.isActive('codeBlock')), () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().toggleCodeBlock().run(); }, 'بلوک کد', <Code2 className="h-4 w-4" />, homeDisabled)}

      <div className="mx-1 h-5 w-px shrink-0 bg-border" />

      {iconBtn(currentAlign === 'right', () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().setTextAlign('right').run(); }, 'تراز راست', <AlignRight className="h-4 w-4" />, homeDisabled)}
      {iconBtn(currentAlign === 'center', () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().setTextAlign('center').run(); }, 'تراز وسط', <AlignCenter className="h-4 w-4" />, homeDisabled)}
      {iconBtn(currentAlign === 'left', () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().setTextAlign('left').run(); }, 'تراز چپ', <AlignLeft className="h-4 w-4" />, homeDisabled)}
      {iconBtn(false, () => { breakHistoryCoalesce(); getLiveEditor()?.chain().focus().unsetAllMarks().clearNodes().run(); }, 'پاک‌کردن قالب‌بندی', <RemoveFormatting className="h-4 w-4" />, homeDisabled)}

      <div className="mx-1 h-5 w-px shrink-0 bg-border" />

      {onToggleActiveBlockDir &&
        iconBtn(false, onToggleActiveBlockDir, 'تغییر جهت بلوک', <ArrowLeftRight className="h-4 w-4" />, homeDisabled)}
      {iconBtn(false, onInsertImage, 'تصویر', <ImagePlus className="h-4 w-4 text-sky-600" />, homeDisabled)}
      {iconBtn(false, onInsertJalaliDate, 'تاریخ شمسی', <CalendarPlus className="h-4 w-4 text-amber-600" />, homeDisabled)}
    </div>
  );
};
