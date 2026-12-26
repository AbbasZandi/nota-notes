import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpDown,
  Check,
  FilePlus,
  FolderPlus,
  MoreVertical,
  Palette,
  Pencil,
  Trash2,
} from 'lucide-react';
import { SECTION_COLORS, type Section } from '@core/models/types';
import { useNotebookStore } from '@store/useNotebookStore';
import { ContextMenu, type ContextMenuItem } from '@ui/common/ContextMenu';

type SortMode = 'manual' | 'alpha' | 'newest' | 'oldest';

export const SectionsColumn: React.FC = () => {
  const {
    sections,
    selectedNotebookId,
    selectedSectionId,
    showRecycleBin,
    selectSection,
    createSection,
    createPage,
    renameSection,
    setSectionColor,
    reorderSections,
    movePageToSection,
    deleteSection,
  } = useNotebookStore();

  const [addingSec, setAddingSec] = useState(false);
  const [newSecTitle, setNewSecTitle] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('manual');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [colorPopover, setColorPopover] = useState<{
    secId: string;
    top: number;
    left: number;
  } | null>(null);
  const [dragSecId, setDragSecId] = useState<string | null>(null);
  const [dragOverSecId, setDragOverSecId] = useState<string | null>(null);
  const [dragOverIsPage, setDragOverIsPage] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{
    secId: string;
    x: number;
    y: number;
    anchorRect: { top: number; bottom: number; left: number; right: number };
  } | null>(null);

  const colorMenuRef = useRef<HTMLDivElement | null>(null);
  const colorTriggerRef = useRef<HTMLElement | null>(null);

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

  useLayoutEffect(() => {
    if (!colorPopover || !colorMenuRef.current) return;
    const rect = colorMenuRef.current.getBoundingClientRect();
    const clampedLeft = Math.max(
      12,
      Math.min(colorPopover.left, window.innerWidth - rect.width - 12),
    );
    const clampedTop = Math.max(
      12,
      Math.min(colorPopover.top, window.innerHeight - rect.height - 12),
    );
    if (
      Math.abs(clampedLeft - colorPopover.left) > 1 ||
      Math.abs(clampedTop - colorPopover.top) > 1
    ) {
      setColorPopover((prev) =>
        prev ? { ...prev, top: clampedTop, left: clampedLeft } : null,
      );
    }
  }, [colorPopover]);

  useEffect(() => {
    if (!colorPopover) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (colorTriggerRef.current?.contains(target)) return;
      if (colorMenuRef.current && !colorMenuRef.current.contains(target)) {
        setColorPopover(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setColorPopover(null);
    };
    const onResize = () => setColorPopover(null);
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
  }, [colorPopover]);

  const sortSectionList = (list: Section[]) =>
    [...list].sort((a, b) => {
      if (sortMode === 'alpha') return (a.title || '').localeCompare(b.title || '', 'fa');
      if (sortMode === 'newest') return b.updatedAt.localeCompare(a.updatedAt);
      if (sortMode === 'oldest') return a.updatedAt.localeCompare(b.updatedAt);
      return a.order - b.order;
    });

  const activeSections = sortSectionList(
    sections.filter((s) => !s.deleted && s.notebookId === selectedNotebookId),
  );

  const handleCreateSec = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNotebookId || !newSecTitle.trim()) return;
    await createSection(selectedNotebookId, newSecTitle);
    setNewSecTitle('');
    setAddingSec(false);
  };

  const handleDropSection = async (targetId: string) => {
    if (!dragSecId || dragSecId === targetId || !selectedNotebookId) return;
    setSortMode('manual');
    const ids = activeSections.map((s) => s.id);
    const fromIdx = ids.indexOf(dragSecId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, dragSecId);
    setDragSecId(null);
    await reorderSections(selectedNotebookId, ids);
  };

  const openColorPopoverAt = (
    secId: string,
    anchor: { top: number; bottom: number; left: number },
    triggerEl: HTMLElement | null = null,
  ) => {
    colorTriggerRef.current = triggerEl;
    setColorPopover((prev) =>
      prev?.secId === secId
        ? null
        : {
            secId,
            top: anchor.bottom + 6,
            left: anchor.left,
          },
    );
  };

  const buildMenuItems = (
    sec: Section,
    anchorRect: { top: number; bottom: number; left: number; right: number },
  ): ContextMenuItem[] => [
    {
      id: 'add-page',
      label: 'افزودن صفحه جدید',
      icon: <FilePlus className="h-3.5 w-3.5 text-emerald-600" />,
      onClick: () => void createPage(sec.id),
    },
    {
      id: 'rename',
      label: 'تغییر نام بخش',
      icon: <Pencil className="h-3.5 w-3.5 text-sky-600" />,
      onClick: () => {
        setEditingId(sec.id);
        setEditingText(sec.title);
      },
    },
    {
      id: 'color',
      label: 'تغییر رنگ بخش',
      icon: <Palette className="h-3.5 w-3.5 text-violet-600" />,
      onClick: () => openColorPopoverAt(sec.id, anchorRect, null),
    },
    {
      id: 'delete',
      label: 'حذف بخش',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      danger: true,
      dividerBefore: true,
      onClick: () => void deleteSection(sec.id),
    },
  ];

  const colorPopoverSec = colorPopover
    ? activeSections.find((s) => s.id === colorPopover.secId) ?? null
    : null;

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-[44px] items-center justify-between border-b border-border px-2">
        <button
          type="button"
          onClick={() => {
            setNewSecTitle('');
            setAddingSec((v) => !v);
          }}
          disabled={!selectedNotebookId}
          className="flex h-9 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-accent transition-colors hover:bg-muted/60 disabled:opacity-40"
        >
          <FolderPlus className="h-3.5 w-3.5" />
          <span>افزودن بخش</span>
        </button>

        <div ref={sortMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setShowSortMenu((v) => !v)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-muted hover:text-ink"
            title="مرتب‌سازی بخش‌ها"
            aria-label="مرتب‌سازی بخش‌ها"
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
                    sortMode === opt.id
                      ? 'bg-accent-soft font-semibold text-accent'
                      : 'hover:bg-muted'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {addingSec && (
        <form onSubmit={handleCreateSec} className="animate-fade-slide border-b border-border p-2">
          <input
            autoFocus
            value={newSecTitle}
            onChange={(e) => setNewSecTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setAddingSec(false);
            }}
            placeholder="نام بخش جدید..."
            className="w-full rounded-lg border border-accent bg-surface px-2.5 py-1.5 text-xs text-ink outline-none"
          />
        </form>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {activeSections.map((sec) => {
          const isSelected = sec.id === selectedSectionId && !showRecycleBin;
          const isDragTarget = dragOverSecId === sec.id && dragSecId !== sec.id;
          return (
            <div key={sec.id} className="relative">
              <div
                draggable
                onDragStart={(e) => {
                  setDragSecId(sec.id);
                  e.dataTransfer.setData('application/x-nota-section', sec.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnd={() => {
                  setDragSecId(null);
                  setDragOverSecId(null);
                  setDragOverIsPage(false);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  const isPageDrag = e.dataTransfer.types.includes('application/x-nota-page');
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverSecId !== sec.id || dragOverIsPage !== isPageDrag) {
                    setDragOverSecId(sec.id);
                    setDragOverIsPage(isPageDrag);
                  }
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    if (dragOverSecId === sec.id) {
                      setDragOverSecId(null);
                      setDragOverIsPage(false);
                    }
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const droppedPageId = e.dataTransfer.getData('application/x-nota-page');
                  setDragOverSecId(null);
                  setDragOverIsPage(false);
                  if (droppedPageId) {
                    if (sec.id !== selectedSectionId) {
                      void movePageToSection(droppedPageId, sec.id);
                    }
                    return;
                  }
                  void handleDropSection(sec.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const rowRect = e.currentTarget.getBoundingClientRect();
                  setCtxMenu({
                    secId: sec.id,
                    x: e.clientX,
                    y: e.clientY,
                    anchorRect: {
                      top: rowRect.top,
                      bottom: rowRect.bottom,
                      left: rowRect.left,
                      right: rowRect.right,
                    },
                  });
                }}
                className={`animate-list-enter group flex min-h-[44px] cursor-grab items-center justify-between gap-1.5 px-2 text-xs transition-all duration-150 active:cursor-grabbing ${
                  isSelected
                    ? 'bg-muted font-semibold text-ink'
                    : 'text-ink/85 hover:bg-muted/50'
                } ${
                  isDragTarget
                    ? dragOverIsPage
                      ? 'rounded-lg bg-accent-soft/75 ring-2 ring-accent'
                      : 'border-t-2 border-accent'
                    : ''
                }`}
              >
                <span
                  className="h-6 w-1.5 shrink-0 rounded-full transition-transform duration-150"
                  style={{ backgroundColor: sec.color }}
                />

                {editingId === sec.id ? (
                  <input
                    autoFocus
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    onBlur={() => {
                      void renameSection(sec.id, editingText);
                      setEditingId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        void renameSection(sec.id, editingText);
                        setEditingId(null);
                      } else if (e.key === 'Escape') {
                        e.stopPropagation();
                        setEditingId(null);
                      }
                    }}
                    className="min-w-0 flex-1 rounded border border-accent bg-surface px-1.5 py-1 text-xs text-ink outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => selectSection(sec.id)}
                    className="flex min-h-[44px] min-w-0 flex-1 items-center text-start"
                  >
                    <span className="truncate">{sec.title}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setCtxMenu({
                      secId: sec.id,
                      x: rect.left,
                      y: rect.bottom + 4,
                      anchorRect: {
                        top: rect.top,
                        bottom: rect.bottom,
                        left: rect.left,
                        right: rect.right,
                      },
                    });
                  }}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-muted opacity-75 transition-opacity hover:bg-surface hover:text-ink hover:opacity-100"
                  title="گزینه‌های بخش"
                  aria-label={`گزینه‌های بخش ${sec.title}`}
                >
                  <MoreVertical className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {colorPopover &&
        colorPopoverSec &&
        createPortal(
          <div
            ref={colorMenuRef}
            style={{ top: colorPopover.top, left: colorPopover.left }}
            className="animate-modal-pop fixed z-[125] w-60 rounded-xl border border-border bg-elevated p-3 shadow-2xl"
          >
            <div className="mb-2.5 flex items-center justify-between text-[11px] font-semibold text-ink-muted">
              <span className="truncate">رنگ بخش «{colorPopoverSec.title}»</span>
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                style={{ backgroundColor: colorPopoverSec.color }}
              />
            </div>

            <div className="mb-2.5 grid grid-cols-5 gap-2">
              {SECTION_COLORS.map((c) => {
                const active = colorPopoverSec.color.toLowerCase() === c.toLowerCase();
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      void setSectionColor(colorPopoverSec.id, c);
                      setColorPopover(null);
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
              <label
                className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-xs text-ink transition-colors hover:bg-muted"
                title="انتخاب رنگ دلخواه بخش"
              >
                <span className="flex items-center gap-2">
                  <span
                    className="h-4 w-4 rounded-full border border-border shadow-2xs"
                    style={{
                      background:
                        'conic-gradient(#ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)',
                    }}
                  />
                  <span>رنگ دلخواه...</span>
                </span>
                <input
                  type="color"
                  value={colorPopoverSec.color}
                  onChange={(e) => void setSectionColor(colorPopoverSec.id, e.target.value)}
                  className="sr-only"
                  aria-label="رنگ دلخواه بخش"
                />
              </label>
            </div>
          </div>,
          document.body,
        )}

      {ctxMenu &&
        (() => {
          const sec = activeSections.find((s) => s.id === ctxMenu.secId);
          if (!sec) return null;
          return (
            <ContextMenu
              x={ctxMenu.x}
              y={ctxMenu.y}
              items={buildMenuItems(sec, ctxMenu.anchorRect)}
              onClose={() => setCtxMenu(null)}
            />
          );
        })()}
    </div>
  );
};
