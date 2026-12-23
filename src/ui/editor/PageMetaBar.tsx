import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Check, CheckCircle2, Circle, Pencil, Tag, Trash2, X } from 'lucide-react';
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
  const [showReminderPicker, setShowReminderPicker] = useState(false);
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

  const effectiveReminder = page.reminderAt ?? page.dueDate;
  const hasTimeInReminder = Boolean(page.reminderAt);
  const isOverdueReminder = Boolean(
    effectiveReminder && !page.completed && new Date(effectiveReminder).getTime() < Date.now(),
  );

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

      {/* Unified Smart Reminder (merges legacy dueDate + reminderAt into one clean control) */}
      <div className="inline-flex items-center gap-1">
        {effectiveReminder && (
          <button
            type="button"
            disabled={readOnly}
            onClick={() =>
              !readOnly &&
              updatePage(
                page.id,
                { completed: !page.completed },
                true,
              )
            }
            className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors disabled:opacity-60 ${
              page.completed
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'text-ink-muted hover:bg-muted hover:text-emerald-600'
            }`}
            title={page.completed ? 'علامت‌زدن به‌عنوان انجام‌نشده' : 'علامت‌زدن یادآور به‌عنوان انجام‌شده'}
            aria-label="وضعیت انجام یادآور"
          >
            {page.completed ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
          </button>
        )}

        <button
          type="button"
          disabled={readOnly}
          onClick={() => !readOnly && setShowReminderPicker(true)}
          className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 transition-all duration-150 disabled:opacity-60 ${
            effectiveReminder
              ? page.completed
                ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 line-through opacity-80 dark:text-emerald-300'
                : isOverdueReminder
                  ? 'border border-rose-400/50 bg-rose-500/12 font-medium text-rose-700 dark:text-rose-300'
                  : 'border border-indigo-300 bg-indigo-100 font-medium text-indigo-900 dark:border-indigo-700/70 dark:bg-indigo-950/60 dark:text-indigo-200'
              : 'hover:bg-muted'
          }`}
        >
          <Bell className="h-3.5 w-3.5" />
          <span>
            {effectiveReminder
              ? `یادآور: ${formatJalaliDate(effectiveReminder, {
                  digitMode,
                  showTime: hasTimeInReminder,
                })}`
              : 'یادآور'}
          </span>
        </button>

        {effectiveReminder && !readOnly && (
          <button
            type="button"
            onClick={() =>
              updatePage(
                page.id,
                { reminderAt: null, dueDate: null, reminderFired: false, completed: false },
                true,
              )
            }
            className="flex h-5 w-5 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-rose-500/15 hover:text-rose-600"
            title="حذف یادآور"
            aria-label="حذف یادآور"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>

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

      {showReminderPicker &&
        createPortal(
          <JalaliDatePicker
            title="تنظیم زمان یادآور صفحه"
            includeTime
            initialIso={effectiveReminder}
            onSelect={(iso) => {
              updatePage(
                page.id,
                { reminderAt: iso, dueDate: null, reminderFired: false },
                true,
              );
            }}
            onClear={() => {
              updatePage(
                page.id,
                { reminderAt: null, dueDate: null, reminderFired: false, completed: false },
                true,
              );
            }}
            onClose={() => setShowReminderPicker(false)}
          />,
          document.body,
        )}
    </div>
  );
};
