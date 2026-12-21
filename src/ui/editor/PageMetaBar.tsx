import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Calendar, Check, Pencil, Tag, Trash2 } from 'lucide-react';
import { formatJalaliDate, formatRelativePersian } from '@core/jalali/jalali';
import { DEFAULT_TAGS, type Page } from '@core/models/types';
import { useNotebookStore } from '@store/useNotebookStore';
import { useSettingsStore } from '@store/useSettingsStore';
import { JalaliDatePicker } from '@ui/calendar/JalaliDatePicker';

interface PageMetaBarProps {
  page: Page;
  readOnly?: boolean;
}

export const PageMetaBar: React.FC<PageMetaBarProps> = ({ page, readOnly = false }) => {
  const { updatePage } = useNotebookStore();
  const { digitMode, showGregorianAlongside } = useSettingsStore();

  const [showTagMenu, setShowTagMenu] = useState(false);
  const [tagMenuPos, setTagMenuPos] = useState<{ top: number; left: number }>({ top: 160, left: 160 });
  const [customTag, setCustomTag] = useState('');
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [editingTagValue, setEditingTagValue] = useState('');
  const [pickerMode, setPickerMode] = useState<'none' | 'due' | 'reminder'>('none');
  const tagMenuRef = useRef<HTMLDivElement | null>(null);
  const tagBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!showTagMenu) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (tagBtnRef.current?.contains(target)) return;
      if (tagMenuRef.current && !tagMenuRef.current.contains(target)) {
        setShowTagMenu(false);
        setEditingTag(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowTagMenu(false);
        setEditingTag(null);
      }
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('touchstart', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('touchstart', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [showTagMenu]);

  const toggleTag = (tag: string) => {
    if (readOnly) return;
    const exists = page.tags.includes(tag);
    const next = exists ? page.tags.filter((t) => t !== tag) : [...page.tags, tag];
    updatePage(page.id, { tags: next }, true);
  };

  const commitRenameTag = (oldTag: string) => {
    const trimmed = editingTagValue.trim().replace(/^#+/, '');
    setEditingTag(null);
    if (!trimmed || trimmed === oldTag) return;
    const next = Array.from(new Set(page.tags.map((t) => (t === oldTag ? trimmed : t))));
    updatePage(page.id, { tags: next }, true);
  };

  const addCustomTag = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customTag.trim().replace(/^#+/, '');
    if (!trimmed) return;
    if (!page.tags.includes(trimmed)) {
      updatePage(page.id, { tags: [...page.tags, trimmed] }, true);
    }
    setCustomTag('');
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
      <span title={formatJalaliDate(page.updatedAt, { digitMode, showTime: true, showGregorian: true })}>
        به‌روزرسانی: {formatRelativePersian(page.updatedAt, new Date(), digitMode)} (
        {formatJalaliDate(page.updatedAt, {
          digitMode,
          showTime: true,
          showGregorian: showGregorianAlongside,
        })}
        )
      </span>

      <span className="text-border">|</span>

      {/* Due Date */}
      <button
        type="button"
        disabled={readOnly}
        onClick={() => !readOnly && setPickerMode('due')}
        className={`flex items-center gap-1 rounded-full px-2 py-0.5 transition-colors disabled:opacity-60 ${
          page.dueDate ? 'bg-accent-soft text-accent' : 'hover:bg-muted'
        }`}
      >
        <Calendar className="h-3.5 w-3.5" />
        <span>
          {page.dueDate
            ? `سررسید: ${formatJalaliDate(page.dueDate, { digitMode })}`
            : 'سررسید'}
        </span>
      </button>

      {/* Reminder */}
      <button
        type="button"
        disabled={readOnly}
        onClick={() => !readOnly && setPickerMode('reminder')}
        className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 transition-colors disabled:opacity-60 ${
          page.reminderAt
            ? 'border border-indigo-300 bg-indigo-100 font-medium text-indigo-900 dark:border-indigo-700/70 dark:bg-indigo-950/60 dark:text-indigo-200'
            : 'hover:bg-muted'
        }`}
      >
        <Bell className="h-3.5 w-3.5" />
        <span>
          {page.reminderAt
            ? `یادآور: ${formatJalaliDate(page.reminderAt, { digitMode, showTime: true })}`
            : 'یادآور'}
        </span>
      </button>

      <span className="text-border">|</span>

      {/* Clean Tags Pills + Portaled Tag Submenu */}
      <div className="relative flex flex-wrap items-center gap-1">
        {page.tags.map((tag) => (
          <span
            key={tag}
            className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-ink"
          >
            #{tag}
          </span>
        ))}

        {!readOnly && (
          <button
            ref={tagBtnRef}
            type="button"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setTagMenuPos({
                top: Math.min(rect.bottom + 6, window.innerHeight - 280),
                left: Math.max(12, Math.min(rect.left, window.innerWidth - 270)),
              });
              setShowTagMenu((v) => !v);
            }}
            className="flex items-center gap-1 rounded-full px-2 py-0.5 hover:bg-muted"
          >
            <Tag className="h-3.5 w-3.5" />
            <span>برچسب</span>
          </button>
        )}

        {showTagMenu &&
          createPortal(
            <div
              ref={tagMenuRef}
              style={{ top: tagMenuPos.top, left: tagMenuPos.left }}
              className="animate-modal-pop fixed z-[120] w-64 rounded-xl border border-border bg-elevated p-3 shadow-2xl"
            >
            {page.tags.length > 0 && (
              <div className="mb-2.5 space-y-1 border-b border-border pb-2">
                <div className="text-[11px] font-semibold text-ink-muted">برچسب‌های این صفحه</div>
                {page.tags.map((tag) => (
                  <div key={tag} className="flex items-center justify-between gap-1 rounded-lg bg-surface px-2 py-1">
                    {editingTag === tag ? (
                      <div className="flex flex-1 items-center gap-1">
                        <input
                          autoFocus
                          value={editingTagValue}
                          onChange={(e) => setEditingTagValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRenameTag(tag);
                            if (e.key === 'Escape') setEditingTag(null);
                          }}
                          className="min-w-0 flex-1 rounded border border-accent bg-elevated px-1.5 py-0.5 text-xs text-ink outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => commitRenameTag(tag)}
                          className="text-emerald-600"
                          title="ذخیره"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="truncate text-xs text-ink">#{tag}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTag(tag);
                              setEditingTagValue(tag);
                            }}
                            className="flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-muted hover:text-sky-600"
                            title={`ویرایش برچسب ${tag}`}
                            aria-label={`ویرایش برچسب ${tag}`}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleTag(tag)}
                            className="flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-muted hover:text-rose-600"
                            title={`حذف برچسب ${tag}`}
                            aria-label={`حذف برچسب ${tag}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="mb-2 flex flex-wrap gap-1">
              {DEFAULT_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  className={`rounded-full px-2 py-0.5 text-[11px] transition-colors ${
                    page.tags.includes(tag)
                      ? 'bg-accent text-white'
                      : 'bg-muted text-ink hover:bg-border'
                  }`}
                >
                  #{tag}
                </button>
              ))}
            </div>
            <form onSubmit={addCustomTag} className="flex gap-1">
              <input
                value={customTag}
                onChange={(e) => setCustomTag(e.target.value)}
                placeholder="برچسب جدید..."
                className="min-w-0 flex-1 rounded border border-border bg-surface px-2 py-1 text-xs text-ink outline-none focus:border-accent"
              />
              <button
                type="submit"
                className="rounded bg-accent px-2.5 py-1 text-[11px] text-white"
              >
                افزودن
              </button>
            </form>
          </div>,
          document.body,
        )}
      </div>

      {pickerMode !== 'none' &&
        createPortal(
          <JalaliDatePicker
            title={pickerMode === 'reminder' ? 'تنظیم یادآور شمسی' : 'تنظیم سررسید شمسی'}
            includeTime={pickerMode === 'reminder'}
            initialIso={pickerMode === 'reminder' ? page.reminderAt : page.dueDate}
            onSelect={(iso) => {
              if (pickerMode === 'reminder') {
                updatePage(page.id, { reminderAt: iso, reminderFired: false }, true);
              } else {
                updatePage(page.id, { dueDate: iso }, true);
              }
            }}
            onClear={() => {
              if (pickerMode === 'reminder') {
                updatePage(page.id, { reminderAt: null, reminderFired: false }, true);
              } else {
                updatePage(page.id, { dueDate: null }, true);
              }
            }}
            onClose={() => setPickerMode('none')}
          />,
          document.body,
        )}
    </div>
  );
};
