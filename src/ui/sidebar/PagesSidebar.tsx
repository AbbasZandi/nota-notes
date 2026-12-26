import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpDown,
  Copy,
  FilePlus,
  FolderInput,
  IndentDecrease,
  IndentIncrease,
  MoreVertical,
  Pencil,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { t } from '@core/i18n';
import { useNotebookStore } from '@store/useNotebookStore';
import { useSettingsStore } from '@store/useSettingsStore';
import { ConfirmDialog } from '@ui/common/ConfirmDialog';
import { ContextMenu, type ContextMenuItem } from '@ui/common/ContextMenu';

interface PagesSidebarProps {
  onOpenTemplatePicker?: () => void;
}

type SortMode = 'manual' | 'alpha' | 'newest' | 'oldest';

export const PagesSidebar: React.FC<PagesSidebarProps> = ({ onOpenTemplatePicker }) => {
  const { locale } = useSettingsStore();
  const {
    notebooks,
    sections,
    pages,
    selectedSectionId,
    selectedPageId,
    showRecycleBin,
    selectPage,
    createPage,
    updatePage,
    reorderPages,
    togglePageIndent,
    movePageToSection,
    deletePage,
    restoreItem,
    permanentDeleteItem,
  } = useNotebookStore();

  const [dragPageId, setDragPageId] = useState<string | null>(null);
  const [dragOverPageId, setDragOverPageId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('manual');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [movingPageId, setMovingPageId] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ pageId: string; x: number; y: number } | null>(null);
  const [confirmPermDelete, setConfirmPermDelete] = useState<
    | { kind: 'single'; type: 'notebook' | 'section' | 'page'; id: string; title: string }
    | { kind: 'all' }
    | null
  >(null);

  useEffect(() => {
    if (!showSortMenu) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setShowSortMenu(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowSortMenu(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('touchstart', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('touchstart', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [showSortMenu]);

  useEffect(() => {
    if (!movingPageId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMovingPageId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [movingPageId]);

  if (showRecycleBin) {
    const deletedNotebooks = notebooks.filter((n) => n.deleted);
    const deletedSections = sections.filter((s) => s.deleted);
    const deletedPages = pages.filter((p) => p.deleted);
    const isEmpty =
      deletedNotebooks.length === 0 && deletedSections.length === 0 && deletedPages.length === 0;

    return (
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5 text-xs">
          <span className="font-semibold text-rose-600">{t('nav.recycleBin', locale)}</span>
          {!isEmpty && (
            <button
              type="button"
              onClick={() => setConfirmPermDelete({ kind: 'all' })}
              className="rounded-md px-2 py-0.5 text-[11px] text-rose-600 hover:bg-rose-500/10"
            >
              خالی‌کردن همه
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {isEmpty ? (
            <div className="p-4 text-center text-xs text-ink-muted">سطل بازیافت خالی است.</div>
          ) : (
            <div className="space-y-1.5">
              {deletedNotebooks.map((n) => (
                <div
                  key={n.id}
                  className="flex min-h-[44px] items-center justify-between rounded-lg border border-border bg-elevated px-2.5 text-xs"
                >
                  <span className="truncate">دفترچه: {n.title}</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => void restoreItem('notebook', n.id)}
                      className="flex h-8 w-8 items-center justify-center rounded hover:bg-muted"
                      title={t('actions.restore', locale)}
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-emerald-600" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmPermDelete({
                          kind: 'single',
                          type: 'notebook',
                          id: n.id,
                          title: n.title,
                        })
                      }
                      className="flex h-8 w-8 items-center justify-center rounded text-rose-600 hover:bg-muted"
                      title={t('actions.permanentDelete', locale)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {deletedSections.map((s) => (
                <div
                  key={s.id}
                  className="flex min-h-[44px] items-center justify-between rounded-lg border border-border bg-elevated px-2.5 text-xs"
                >
                  <span className="truncate">بخش: {s.title}</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => void restoreItem('section', s.id)}
                      className="flex h-8 w-8 items-center justify-center rounded hover:bg-muted"
                      title={t('actions.restore', locale)}
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-emerald-600" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmPermDelete({
                          kind: 'single',
                          type: 'section',
                          id: s.id,
                          title: s.title,
                        })
                      }
                      className="flex h-8 w-8 items-center justify-center rounded text-rose-600 hover:bg-muted"
                      title={t('actions.permanentDelete', locale)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {deletedPages.map((p) => (
                <div
                  key={p.id}
                  className="flex min-h-[44px] items-center justify-between rounded-lg border border-border bg-elevated px-2.5 text-xs"
                >
                  <span className="truncate">{p.title || t('editor.untitledPage', locale)}</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => void restoreItem('page', p.id)}
                      className="flex h-8 w-8 items-center justify-center rounded hover:bg-muted"
                      title={t('actions.restore', locale)}
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-emerald-600" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmPermDelete({
                          kind: 'single',
                          type: 'page',
                          id: p.id,
                          title: p.title || 'صفحه بدون عنوان',
                        })
                      }
                      className="flex h-8 w-8 items-center justify-center rounded text-rose-600 hover:bg-muted"
                      title={t('actions.permanentDelete', locale)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {confirmPermDelete && (
          <ConfirmDialog
            title="حذف دائمی و غیرقابل بازگشت"
            message={
              confirmPermDelete.kind === 'all'
                ? 'آیا از خالی‌کردن کامل سطل بازیافت مطمئن هستید؟ این عملیات قابل بازگشت نیست.'
                : `آیا از حذف دائمی «${confirmPermDelete.title}» مطمئن هستید؟ این عملیات قابل بازگشت نیست.`
            }
            confirmLabel="حذف دائمی"
            onConfirm={() => {
              if (confirmPermDelete.kind === 'all') {
                void (async () => {
                  for (const p of deletedPages) await permanentDeleteItem('page', p.id);
                  for (const s of deletedSections) await permanentDeleteItem('section', s.id);
                  for (const n of deletedNotebooks) await permanentDeleteItem('notebook', n.id);
                })();
              } else {
                void permanentDeleteItem(confirmPermDelete.type, confirmPermDelete.id);
              }
            }}
            onCancel={() => setConfirmPermDelete(null)}
          />
        )}
      </div>
    );
  }

  const activePages = pages
    .filter((p) => !p.deleted && p.sectionId === selectedSectionId)
    .sort((a, b) => {
      if (sortMode === 'alpha') return (a.title || '').localeCompare(b.title || '', 'fa');
      if (sortMode === 'newest') return b.updatedAt.localeCompare(a.updatedAt);
      if (sortMode === 'oldest') return a.updatedAt.localeCompare(b.updatedAt);
      return a.order - b.order;
    });

  const handleDropPage = async (targetId: string) => {
    if (!dragPageId || dragPageId === targetId || !selectedSectionId) return;
    setSortMode('manual');
    const ids = activePages.map((p) => p.id);
    const fromIdx = ids.indexOf(dragPageId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, dragPageId);
    setDragPageId(null);
    await reorderPages(selectedSectionId, ids);
  };

  const buildPageMenu = (pageId: string, title: string, isSubpage: boolean): ContextMenuItem[] => [
    {
      id: 'rename',
      label: 'تغییر نام صفحه',
      icon: <Pencil className="h-3.5 w-3.5 text-sky-600" />,
      onClick: () => {
        setEditingPageId(pageId);
        setEditingTitle(title);
      },
    },
    {
      id: 'copy-title',
      label: 'کپی عنوان صفحه',
      icon: <Copy className="h-3.5 w-3.5 text-emerald-600" />,
      onClick: () => {
        void navigator.clipboard.writeText(title || 'یادداشت بدون عنوان');
      },
    },
    {
      id: 'indent',
      label: isSubpage ? 'لغو زیرصفحه' : 'تبدیل به زیرصفحه',
      icon: isSubpage ? (
        <IndentDecrease className="h-3.5 w-3.5 text-violet-600" />
      ) : (
        <IndentIncrease className="h-3.5 w-3.5 text-violet-600" />
      ),
      onClick: () => void togglePageIndent(pageId),
    },
    {
      id: 'move-section',
      label: 'انتقال به بخش دیگر...',
      icon: <FolderInput className="h-3.5 w-3.5 text-indigo-600" />,
      onClick: () => setMovingPageId(pageId),
    },
    {
      id: 'delete',
      label: 'حذف صفحه',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      danger: true,
      dividerBefore: true,
      onClick: () => void deletePage(pageId),
    },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-[44px] items-center justify-between gap-1 border-b border-border px-1.5">
        <button
          type="button"
          onClick={() => {
            if (selectedSectionId) void createPage(selectedSectionId);
          }}
          disabled={!selectedSectionId}
          className="flex h-9 min-w-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-accent transition-colors hover:bg-muted/60 disabled:opacity-40"
          aria-label={t('actions.newPage', locale)}
        >
          <FilePlus className="h-3.5 w-3.5 shrink-0" />
          <span className="whitespace-nowrap">صفحه جدید</span>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          <div ref={sortMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setShowSortMenu((v) => !v)}
              className="flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-muted hover:text-ink"
              title="مرتب‌سازی صفحه‌ها"
              aria-label="مرتب‌سازی صفحه‌ها"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
            </button>
            {showSortMenu && (
              <div className="animate-modal-pop absolute top-8 end-0 z-40 w-36 rounded-xl border border-border bg-elevated p-1 shadow-xl">
                {(
                  [
                    { id: 'manual', label: 'ترتیب دستی' },
                    { id: 'alpha', label: 'الفبایی (الف-ی)' },
                    { id: 'newest', label: 'جدیدترین' },
                    { id: 'oldest', label: 'قدیمی‌ترین' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSortMode(opt.id);
                      setShowSortMenu(false);
                    }}
                    className={`flex w-full rounded-lg px-2.5 py-1.5 text-start text-xs ${
                      sortMode === opt.id ? 'bg-accent-soft font-semibold text-accent' : 'hover:bg-muted'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {onOpenTemplatePicker && (
            <button
              type="button"
              onClick={onOpenTemplatePicker}
              disabled={!selectedSectionId}
              className="rounded-md px-1.5 py-1 text-[11px] text-ink-muted hover:bg-muted disabled:opacity-40"
            >
              الگو
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {activePages.length === 0 ? (
          <div className="p-4 text-center text-xs text-ink-muted">صفحه‌ای در این بخش نیست.</div>
        ) : (
          activePages.map((page) => {
            const isSelected = page.id === selectedPageId;
            const isSubpage = Boolean(page.parentPageId);
            const isDragTarget = dragOverPageId === page.id && dragPageId !== page.id;
            return (
              <div
                key={page.id}
                draggable
                onDragStart={(e) => {
                  setDragPageId(page.id);
                  e.dataTransfer.setData('application/x-nota-page', page.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnd={() => {
                  setDragPageId(null);
                  setDragOverPageId(null);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverPageId !== page.id) setDragOverPageId(page.id);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverPageId(null);
                  void handleDropPage(page.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setCtxMenu({ pageId: page.id, x: e.clientX, y: e.clientY });
                }}
                className={`animate-list-enter group flex min-h-[44px] cursor-grab rounded-none items-center justify-between gap-1 px-2.5 text-xs transition-all duration-150 active:cursor-grabbing ${
                  isSubpage ? 'ms-4' : ''
                } ${
                  isSelected
                    ? 'border-s-2 border-accent bg-muted font-semibold text-ink'
                    : 'text-ink/85 hover:bg-muted/50'
                } ${isDragTarget ? 'border-t-2 border-t-accent' : ''}`}
              >
                {editingPageId === page.id ? (
                  <input
                    autoFocus
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onBlur={() => {
                      updatePage(page.id, { title: editingTitle.trim() || page.title }, true);
                      setEditingPageId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        updatePage(page.id, { title: editingTitle.trim() || page.title }, true);
                        setEditingPageId(null);
                      } else if (e.key === 'Escape') {
                        e.stopPropagation();
                        setEditingPageId(null);
                      }
                    }}
                    className="min-w-0 flex-1 rounded border border-accent bg-surface px-1.5 py-1 text-xs text-ink outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      selectPage(page.id);
                      window.dispatchEvent(new Event('nota:page-selected'));
                    }}
                    className="flex min-h-[44px] min-w-0 flex-1 flex-col justify-center text-start"
                  >
                    <span className="truncate">{page.title || t('editor.untitledPage', locale)}</span>
                    {page.tags.length > 0 && (
                      <span className="mt-0.5 truncate text-[10px] text-ink-muted">
                        {page.tags.map((tag) => `#${tag}`).join(' ')}
                      </span>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setCtxMenu({ pageId: page.id, x: rect.left, y: rect.bottom + 4 });
                  }}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-muted opacity-75 transition-opacity hover:bg-surface hover:text-ink hover:opacity-100"
                  title="گزینه‌های صفحه"
                  aria-label={`گزینه‌های صفحه ${page.title || 'بدون عنوان'}`}
                >
                  <MoreVertical className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {ctxMenu && (() => {
        const page = activePages.find((p) => p.id === ctxMenu.pageId);
        if (!page) return null;
        return (
          <ContextMenu
            x={ctxMenu.x}
            y={ctxMenu.y}
            items={buildPageMenu(page.id, page.title, Boolean(page.parentPageId))}
            onClose={() => setCtxMenu(null)}
          />
        );
      })()}

      {movingPageId &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[125] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setMovingPageId(null);
            }}
          >
            <div className="animate-modal-pop w-full max-w-sm rounded-2xl border border-border bg-elevated p-4 shadow-2xl">
              <h3 className="mb-3 text-sm font-bold text-ink">انتقال صفحه به بخش دیگر</h3>
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {notebooks
                  .filter((n) => !n.deleted)
                  .map((nb) => {
                    const nbSecs = sections.filter(
                      (s) => !s.deleted && s.notebookId === nb.id && s.id !== selectedSectionId,
                    );
                    if (nbSecs.length === 0) return null;
                    return (
                      <div key={nb.id}>
                        <div className="mb-1 text-[11px] font-semibold text-ink-muted">{nb.title}</div>
                        <div className="space-y-1">
                          {nbSecs.map((sec) => (
                            <button
                              key={sec.id}
                              type="button"
                              onClick={() => {
                                void movePageToSection(movingPageId, sec.id);
                                setMovingPageId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-start text-xs hover:border-accent hover:bg-muted"
                            >
                              <span
                                className="h-3 w-1.5 rounded-full"
                                style={{ backgroundColor: sec.color }}
                              />
                              <span>{sec.title}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
              </div>
              <button
                type="button"
                onClick={() => setMovingPageId(null)}
                className="mt-3 w-full rounded-lg border border-border py-1.5 text-xs hover:bg-muted"
              >
                انصراف
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
