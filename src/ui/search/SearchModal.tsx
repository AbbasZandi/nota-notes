import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Search, Tag, X } from 'lucide-react';
import { formatDigits } from '@core/i18n';
import { formatJalaliDate, formatRelativePersian } from '@core/jalali/jalali';
import { normalizePersian } from '@core/search/persianNormalizer';
import { DEFAULT_TAGS } from '@core/models/types';
import { getPlatform } from '@platform/index';
import type { SearchHit } from '@platform/PlatformAdapter';
import { useNotebookStore } from '@store/useNotebookStore';
import { useSettingsStore } from '@store/useSettingsStore';
import { JalaliDatePicker } from '@ui/calendar/JalaliDatePicker';

interface SearchModalProps {
  onClose: () => void;
}

function renderSnippet(snippet: string): React.ReactNode {
  if (!snippet) return null;
  // Tauri FTS5 marks matched ranges with [term]
  const parts = snippet.split(/(\[[^\]]+\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.endsWith(']')) {
      return (
        <mark
          key={idx}
          className="rounded bg-accent-soft px-1 font-semibold text-accent"
        >
          {part.slice(1, -1)}
        </mark>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const SearchModal: React.FC<SearchModalProps> = ({ onClose }) => {
  const { notebooks, sections, pages, selectPage, flushPendingSaves } = useNotebookStore();
  const { digitMode } = useSettingsStore();

  const [query, setQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [fromIso, setFromIso] = useState<string>('');
  const [toIso, setToIso] = useState<string>('');
  const [datePickerTarget, setDatePickerTarget] = useState<'none' | 'from' | 'to'>('none');
  const [results, setResults] = useState<SearchHit[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(false);

  const allTags = useMemo(() => {
    const set = new Set<string>(DEFAULT_TAGS);
    for (const p of pages) {
      if (!p.deleted) {
        for (const tg of p.tags) set.add(tg);
      }
    }
    return Array.from(set);
  }, [pages]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        await flushPendingSaves();
        let effectiveFrom = fromIso || undefined;
        let effectiveTo = toIso || undefined;
        if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
          [effectiveFrom, effectiveTo] = [effectiveTo, effectiveFrom];
        }
        const hits = await getPlatform().storage.searchFts(normalizePersian(query), {
          tag: selectedTag || undefined,
          fromIso: effectiveFrom,
          toIso: effectiveTo,
          limit: 50,
        });
        if (active) {
          setResults(hits);
          setSelectedIndex(0);
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, selectedTag, fromIso, toIso, flushPendingSaves]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (datePickerTarget !== 'none') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        if (results.length > 0) {
          e.preventDefault();
          setSelectedIndex((i) => (i + 1) % results.length);
        }
      } else if (e.key === 'ArrowUp') {
        if (results.length > 0) {
          e.preventDefault();
          setSelectedIndex((i) => (i - 1 + results.length) % results.length);
        }
      } else if (e.key === 'Enter' && results[selectedIndex]) {
        const targetEl = e.target as HTMLElement | null;
        if (targetEl?.tagName === 'SELECT' || targetEl?.tagName === 'BUTTON') return;
        e.preventDefault();
        selectPage(results[selectedIndex]!.pageId);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [datePickerTarget, onClose, results, selectedIndex, selectPage]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-4 pt-14 backdrop-blur-xs"
    >
      <div className="animate-modal-pop flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-elevated shadow-2xl">
        {/* Search Input */}
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Search className="h-5 w-5 text-ink-muted" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجو در عنوان و متن یادداشت‌ها..."
            dir="rtl"
            className="min-w-0 flex-1 bg-transparent text-right text-sm text-ink outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
            aria-label="بستن"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-4 py-2 text-xs">
          <div className="flex items-center gap-1">
            <Tag className="h-3.5 w-3.5 text-ink-muted" />
            <select
              value={selectedTag}
              onChange={(e) => setSelectedTag(e.target.value)}
              className="rounded-lg border border-border bg-elevated px-2 py-1 text-xs text-ink outline-none"
            >
              <option value="">همه برچسب‌ها</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setDatePickerTarget('from')}
            className="flex items-center gap-1 rounded-lg border border-border bg-elevated px-2.5 py-1 hover:bg-muted"
          >
            <Calendar className="h-3.5 w-3.5 text-ink-muted" />
            <span>{fromIso ? `از: ${formatJalaliDate(fromIso, { digitMode })}` : 'از تاریخ'}</span>
          </button>

          <button
            type="button"
            onClick={() => setDatePickerTarget('to')}
            className="flex items-center gap-1 rounded-lg border border-border bg-elevated px-2.5 py-1 hover:bg-muted"
          >
            <Calendar className="h-3.5 w-3.5 text-ink-muted" />
            <span>{toIso ? `تا: ${formatJalaliDate(toIso, { digitMode })}` : 'تا تاریخ'}</span>
          </button>

          {(selectedTag || fromIso || toIso) && (
            <button
              type="button"
              onClick={() => {
                setSelectedTag('');
                setFromIso('');
                setToIso('');
              }}
              className="text-danger hover:underline"
            >
              پاک کردن فیلترها
            </button>
          )}
        </div>

        {/* Results */}
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {loading ? (
            <div className="p-6 text-center text-xs text-ink-muted">در حال جستجو...</div>
          ) : results.length === 0 ? (
            <div className="p-6 text-center text-xs text-ink-muted">نتیجه‌ای یافت نشد.</div>
          ) : (
            <div className="space-y-1">
              {results.map((hit, idx) => {
                const livePage = pages.find((p) => p.id === hit.pageId);
                const displayTitle = livePage?.title || hit.title || 'بدون عنوان';
                const sec = sections.find((s) => s.id === (livePage?.sectionId ?? hit.sectionId));
                const nb = notebooks.find((n) => n.id === (sec?.notebookId ?? hit.notebookId));
                const isActive = idx === selectedIndex;
                return (
                  <button
                    key={hit.pageId}
                    type="button"
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => {
                      selectPage(hit.pageId);
                      onClose();
                    }}
                    className={`flex w-full flex-col rounded-xl px-3 py-2.5 text-start transition-colors ${
                      isActive ? 'bg-accent-soft/60 ring-1 ring-accent/30' : 'hover:bg-muted'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm font-semibold text-ink">
                          {displayTitle}
                        </span>
                        {(nb || sec) && (
                          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-ink-muted">
                            {[nb?.title, sec?.title].filter(Boolean).join(' › ')}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] text-ink-muted">
                        {formatRelativePersian(hit.updatedAt, new Date(), digitMode)}
                      </span>
                    </div>
                    {hit.snippet && (
                      <p className="mt-1 line-clamp-2 text-xs text-ink-muted">
                        {renderSnippet(hit.snippet)}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer keyboard hints */}
        <div className="flex items-center justify-between border-t border-border bg-surface px-4 py-2 text-[11px] text-ink-muted">
          <span>{formatDigits(results.length, digitMode)} نتیجه</span>
          <span>↑↓ جابه‌جایی • Enter باز کردن • Esc بستن</span>
        </div>
      </div>

      {datePickerTarget !== 'none' && (
        <JalaliDatePicker
          title={datePickerTarget === 'from' ? 'از تاریخ شمسی' : 'تا تاریخ شمسی'}
          dayBoundary={datePickerTarget === 'from' ? 'start' : 'end'}
          initialIso={datePickerTarget === 'from' ? fromIso : toIso}
          onSelect={(iso) => {
            if (datePickerTarget === 'from') setFromIso(iso);
            else setToIso(iso);
          }}
          onClear={() => {
            if (datePickerTarget === 'from') setFromIso('');
            else setToIso('');
          }}
          onClose={() => setDatePickerTarget('none')}
        />
      )}
    </div>
  );
};
