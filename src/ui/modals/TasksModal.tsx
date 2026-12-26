import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  History,
  ListTodo,
  Pencil,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { formatJalaliDate, formatLocalYmd, parseIsoLocal } from '@core/jalali/jalali';
import { formatDigits } from '@core/i18n';
import { useSettingsStore } from '@store/useSettingsStore';
import { useTaskStore, type TaskItem } from '@store/useTaskStore';
import { JalaliDatePicker } from '@ui/calendar/JalaliDatePicker';

interface TasksModalProps {
  onClose: () => void;
}

type SimpleTaskTab = 'active' | 'starred' | 'done' | 'history';

const ACTION_LABELS: Record<string, string> = {
  created: 'ایجاد شد',
  completed: 'انجام شد',
  reopened: 'بازگردانی شد',
  edited: 'ویرایش شد',
};

function isTaskOverdue(task: TaskItem, todayYmd: string): boolean {
  if (task.completed || !task.dueDate) return false;
  if (task.dueDate.length > 10) {
    const ts = new Date(task.dueDate).getTime();
    if (!Number.isNaN(ts)) return ts < Date.now();
  }
  const d = parseIsoLocal(task.dueDate);
  if (Number.isNaN(d.getTime())) return false;
  return formatLocalYmd(d) < todayYmd;
}

export const TasksModal: React.FC<TasksModalProps> = ({ onClose }) => {
  const {
    tasks,
    addTask,
    updateTask,
    toggleTaskComplete,
    toggleTaskStar,
    addSubtask,
    toggleSubtask,
    deleteSubtask,
    deleteTask,
    clearCompleted,
  } = useTaskStore();
  const { digitMode } = useSettingsStore();

  const [tab, setTab] = useState<SimpleTaskTab>('active');
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [starred, setStarred] = useState(false);
  const [showNewDatePicker, setShowNewDatePicker] = useState(false);

  // Expanded task (only when user taps a task title to view/add steps or edit)
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDateTaskId, setEditDateTaskId] = useState<string | null>(null);
  const [stepDraft, setStepDraft] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showNewDatePicker || editDateTaskId) return;
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, showNewDatePicker, editDateTaskId]);

  const todayYmd = formatLocalYmd();
  const tomorrowYmd = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return formatLocalYmd(d);
  })();
  const selectedDueYmd = dueDate
    ? dueDate.length === 10
      ? dueDate
      : (() => {
          const d = parseIsoLocal(dueDate);
          return Number.isNaN(d.getTime()) ? null : formatLocalYmd(d);
        })()
    : null;

  const counts = useMemo(() => {
    const active = tasks.filter((t) => !t.completed).length;
    const starredCount = tasks.filter((t) => !t.completed && t.starred).length;
    const done = tasks.filter((t) => t.completed).length;
    return { active, starredCount, done };
  }, [tasks]);

  const visibleTasks = useMemo(() => {
    const list = tasks.filter((t) => {
      if (tab === 'done') return t.completed;
      if (tab === 'starred') return !t.completed && Boolean(t.starred);
      return !t.completed;
    });

    if (tab === 'done') {
      return list.sort((a, b) =>
        (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt),
      );
    }

    return list.sort((a, b) => {
      if (Boolean(a.starred) !== Boolean(b.starred)) return a.starred ? -1 : 1;
      return (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
    });
  }, [tasks, tab]);

  const allHistory = useMemo(() => {
    const rows: { id: string; taskTitle: string; at: string; action: string }[] = [];
    for (const t of tasks) {
      for (const h of t.history ?? []) {
        rows.push({
          id: `${t.id}-${h.at}-${h.action}`,
          taskTitle: t.title,
          at: h.at,
          action: h.action,
        });
      }
    }
    return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 120);
  }, [tasks]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    addTask({
      title: clean,
      starred,
      priority: starred ? 'high' : 'medium',
      dueDate,
    });
    setTitle('');
    setDueDate(null);
    setStarred(false);
    if (tab === 'done' || tab === 'history') setTab('active');
  };

  const editDateTarget = editDateTaskId ? tasks.find((t) => t.id === editDateTaskId) ?? null : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="animate-modal-pop flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-border bg-elevated shadow-2xl sm:max-h-[84vh] sm:rounded-2xl">
        {/* Clean Minimal Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <ListTodo className="h-5 w-5 text-accent" />
            <h2 className="text-sm font-bold text-ink sm:text-base">تسک‌های من</h2>
            {counts.active > 0 && (
              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                {formatDigits(counts.active, digitMode)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-muted"
            aria-label="بستن"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Single-Row Thumb-Friendly Quick Add Bar */}
        <form onSubmit={handleAdd} className="border-b border-border bg-surface px-3.5 py-3">
          <div className="flex items-center gap-1.5">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="افزودن کار جدید..."
              className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-elevated px-3 text-xs text-ink outline-none focus:border-accent sm:h-10"
            />
            <button
              type="button"
              onClick={() => setShowNewDatePicker(true)}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors sm:h-10 sm:w-10 ${
                dueDate
                  ? 'border-indigo-400 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                  : 'border-border bg-elevated text-ink-muted hover:text-ink'
              }`}
              title="تنظیم زمان یادآور"
              aria-label="تنظیم زمان یادآور"
            >
              <Bell className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setStarred((s) => !s)}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors sm:h-10 sm:w-10 ${
                starred
                  ? 'border-amber-400 bg-amber-500/15 text-amber-500'
                  : 'border-border bg-elevated text-ink-muted hover:text-amber-500'
              }`}
              title="علامت‌زدن به‌عنوان مهم"
              aria-label="مهم"
            >
              <Star className={`h-4 w-4 ${starred ? 'fill-amber-400' : ''}`} />
            </button>
            <button
              type="submit"
              disabled={!title.trim()}
              className="flex h-11 shrink-0 items-center justify-center gap-1 rounded-xl bg-accent px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40 sm:h-10"
              aria-label="افزودن تسک"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">افزودن</span>
            </button>
          </div>

          {/* One-tap quick date chips so user never forgets to schedule a task */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setDueDate(selectedDueYmd === todayYmd ? null : todayYmd)}
              className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 font-medium transition-colors ${
                selectedDueYmd === todayYmd
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'border border-border bg-elevated text-ink-muted hover:text-ink'
              }`}
            >
              <Calendar className="h-3 w-3" />
              <span>امروز</span>
            </button>
            <button
              type="button"
              onClick={() => setDueDate(selectedDueYmd === tomorrowYmd ? null : tomorrowYmd)}
              className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 font-medium transition-colors ${
                selectedDueYmd === tomorrowYmd
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'border border-border bg-elevated text-ink-muted hover:text-ink'
              }`}
            >
              <span>فردا</span>
            </button>
            <button
              type="button"
              onClick={() => setShowNewDatePicker(true)}
              className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 font-medium transition-colors ${
                dueDate && selectedDueYmd !== todayYmd && selectedDueYmd !== tomorrowYmd
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'border border-border bg-elevated text-ink-muted hover:text-ink'
              }`}
            >
              <Clock className="h-3 w-3" />
              <span>
                {dueDate && selectedDueYmd !== todayYmd && selectedDueYmd !== tomorrowYmd
                  ? formatJalaliDate(dueDate, { digitMode, showTime: dueDate.length > 10 })
                  : dueDate && dueDate.length > 10
                    ? formatJalaliDate(dueDate, { digitMode, showTime: true })
                    : 'انتخاب تاریخ و ساعت...'}
              </span>
            </button>
            {dueDate && (
              <button
                type="button"
                onClick={() => setDueDate(null)}
                className="inline-flex h-7 items-center gap-0.5 rounded-full px-2 text-ink-muted hover:bg-muted hover:text-rose-500"
                title="حذف تاریخ"
                aria-label="حذف یادآور"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </form>

        {/* Simple 4-Pill Filter Bar */}
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-border bg-elevated px-3.5 py-2 text-xs">
          {(
            [
              { id: 'active', label: `کارها (${formatDigits(counts.active, digitMode)})` },
              { id: 'starred', label: `مهم (${formatDigits(counts.starredCount, digitMode)})` },
              { id: 'done', label: `انجام‌شده (${formatDigits(counts.done, digitMode)})` },
              { id: 'history', label: 'تاریخچه' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex min-h-[34px] shrink-0 items-center gap-1 rounded-full px-3 text-xs font-medium transition-colors ${
                tab === item.id
                  ? 'bg-accent text-white'
                  : 'bg-surface text-ink-muted hover:bg-muted hover:text-ink'
              }`}
            >
              {item.id === 'history' && <History className="h-3.5 w-3.5" />}
              <span>{item.label}</span>
            </button>
          ))}

          {tab === 'done' && counts.done > 0 && (
            <button
              type="button"
              onClick={clearCompleted}
              className="ms-auto shrink-0 rounded-lg px-2.5 py-1 text-[11px] text-danger hover:bg-danger/10"
            >
              پاک‌کردن همه
            </button>
          )}
        </div>

        {/* Clean, Spacious Task List */}
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3.5 text-xs">
          {tab === 'history' ? (
            allHistory.length === 0 ? (
              <div className="py-12 text-center text-ink-muted">هنوز فعالیتی ثبت نشده است.</div>
            ) : (
              <div className="space-y-1.5">
                {allHistory.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface px-3 py-2.5 text-[11px]"
                  >
                    <div className="min-w-0 flex-1 truncate">
                      <span className="font-semibold text-ink">{row.taskTitle}</span>
                      <span className="mx-1.5 text-ink-muted">•</span>
                      <span className="text-accent">{ACTION_LABELS[row.action] ?? row.action}</span>
                    </div>
                    <span className="shrink-0 text-[10px] text-ink-muted">
                      {formatJalaliDate(row.at, { digitMode, showTime: true })}
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : visibleTasks.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-ink-muted">
              <CheckCircle2 className="h-8 w-8 text-accent/35" />
              <div>موردی برای نمایش وجود ندارد.</div>
            </div>
          ) : (
            visibleTasks.map((task) => {
              const overdue = isTaskOverdue(task, todayYmd);
              const isExpanded = expandedId === task.id;
              const isEditing = editingId === task.id;
              const subtasks = task.subtasks ?? [];
              const doneSubs = subtasks.filter((s) => s.completed).length;
              const hasTime = Boolean(task.dueDate && task.dueDate.length > 10);

              return (
                <div
                  key={task.id}
                  className={`rounded-2xl border transition-colors ${
                    task.completed
                      ? 'border-border/60 bg-surface/55 opacity-80'
                      : 'border-border bg-surface'
                  }`}
                >
                  <div className="flex min-h-[52px] items-center gap-2 px-3 py-2">
                    {/* Large touch checkbox */}
                    <button
                      type="button"
                      onClick={() => toggleTaskComplete(task.id)}
                      className={`flex h-9 w-9 -ms-1 shrink-0 items-center justify-center rounded-xl transition-colors ${
                        task.completed
                          ? 'text-emerald-600'
                          : 'text-ink-muted hover:text-emerald-600'
                      }`}
                      aria-label={task.completed ? 'بازگردانی تسک' : 'انجام شد'}
                    >
                      {task.completed ? (
                        <CheckCircle2 className="h-5 w-5" />
                      ) : (
                        <Circle className="h-5 w-5" />
                      )}
                    </button>

                    {/* Title & subtle single-line meta */}
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            autoFocus
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && editTitle.trim()) {
                                updateTask(task.id, { title: editTitle.trim() });
                                setEditingId(null);
                              }
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            className="h-8 min-w-0 flex-1 rounded-lg border border-accent bg-elevated px-2.5 text-xs text-ink outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (editTitle.trim()) {
                                updateTask(task.id, { title: editTitle.trim() });
                              }
                              setEditingId(null);
                            }}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white"
                            aria-label="ذخیره"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedId(isExpanded ? null : task.id);
                            setStepDraft('');
                          }}
                          className="block w-full text-start"
                        >
                          <div
                            className={`text-[13px] font-medium leading-snug ${
                              task.completed ? 'text-ink-muted line-through' : 'text-ink'
                            }`}
                          >
                            {task.title}
                          </div>
                          {(task.dueDate || subtasks.length > 0) && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                              {task.dueDate && (
                                <span className={overdue ? 'font-medium text-rose-600' : ''}>
                                  {formatJalaliDate(task.dueDate, { digitMode, showTime: hasTime })}
                                </span>
                              )}
                              {subtasks.length > 0 && (
                                <span>
                                  {formatDigits(doneSubs, digitMode)}/
                                  {formatDigits(subtasks.length, digitMode)} مرحله
                                </span>
                              )}
                            </div>
                          )}
                        </button>
                      )}
                    </div>

                    {/* Quick icons: Date + Star + Delete */}
                    {!task.completed && (
                      <button
                        type="button"
                        onClick={() => setEditDateTaskId(task.id)}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                          task.dueDate
                            ? overdue
                              ? 'text-rose-500 hover:bg-muted'
                              : 'text-indigo-600 hover:bg-muted dark:text-indigo-400'
                            : 'text-ink-muted/60 hover:bg-muted hover:text-indigo-600'
                        }`}
                        title={task.dueDate ? 'تغییر تاریخ و یادآور' : 'تنظیم تاریخ و یادآور'}
                        aria-label="تاریخ تسک"
                      >
                        <Calendar className="h-4 w-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleTaskStar(task.id)}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                        task.starred ? 'text-amber-500' : 'text-ink-muted/60 hover:text-amber-500'
                      }`}
                      aria-label="مهم"
                    >
                      <Star className={`h-4 w-4 ${task.starred ? 'fill-amber-400' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => deleteTask(task.id)}
                      className="flex h-9 w-9 -me-1 shrink-0 items-center justify-center rounded-xl text-ink-muted/60 transition-colors hover:bg-muted hover:text-rose-500"
                      aria-label="حذف تسک"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Optional clean details tray ONLY when tapped */}
                  {isExpanded && !isEditing && (
                    <div className="space-y-2 border-t border-border/60 bg-elevated/60 px-3.5 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditTitle(task.title);
                            setEditingId(task.id);
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-[11px] text-ink hover:bg-muted"
                        >
                          <Pencil className="h-3 w-3 text-sky-600" />
                          <span>ویرایش عنوان</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditDateTaskId(task.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-[11px] text-ink hover:bg-muted"
                        >
                          <Bell className="h-3 w-3 text-indigo-600" />
                          <span>{task.dueDate ? 'تغییر یادآور' : 'افزودن یادآور'}</span>
                        </button>
                      </div>

                      {subtasks.length > 0 && (
                        <div className="space-y-1">
                          {subtasks.map((sub) => (
                            <div
                              key={sub.id}
                              className="flex min-h-[36px] items-center justify-between gap-2 rounded-xl bg-surface px-2.5 py-1 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() => toggleSubtask(task.id, sub.id)}
                                className="flex min-w-0 flex-1 items-center gap-2 text-start"
                              >
                                {sub.completed ? (
                                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                                ) : (
                                  <Circle className="h-4 w-4 shrink-0 text-ink-muted" />
                                )}
                                <span className={sub.completed ? 'text-ink-muted line-through' : 'text-ink'}>
                                  {sub.title}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteSubtask(task.id, sub.id)}
                                className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-muted hover:text-rose-500"
                                aria-label="حذف مرحله"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center gap-1.5">
                        <input
                          value={stepDraft}
                          onChange={(e) => setStepDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && stepDraft.trim()) {
                              e.preventDefault();
                              addSubtask(task.id, stepDraft.trim());
                              setStepDraft('');
                            }
                          }}
                          placeholder="افزودن مرحله فرعی..."
                          className="h-9 min-w-0 flex-1 rounded-xl border border-border bg-surface px-2.5 text-xs text-ink outline-none focus:border-accent"
                        />
                        <button
                          type="button"
                          disabled={!stepDraft.trim()}
                          onClick={() => {
                            if (!stepDraft.trim()) return;
                            addSubtask(task.id, stepDraft.trim());
                            setStepDraft('');
                          }}
                          className="h-9 rounded-xl bg-accent/15 px-3 text-xs font-medium text-accent disabled:opacity-40"
                        >
                          افزودن
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {showNewDatePicker && (
        <JalaliDatePicker
          title="زمان یادآور تسک"
          includeTime
          initialIso={dueDate}
          onSelect={(iso) => setDueDate(iso)}
          onClear={() => setDueDate(null)}
          onClose={() => setShowNewDatePicker(false)}
        />
      )}

      {editDateTarget && (
        <JalaliDatePicker
          title="زمان یادآور تسک"
          includeTime
          initialIso={editDateTarget.dueDate}
          onSelect={(iso) => updateTask(editDateTarget.id, { dueDate: iso, reminderFired: false })}
          onClear={() => updateTask(editDateTarget.id, { dueDate: null, reminderFired: false })}
          onClose={() => setEditDateTaskId(null)}
        />
      )}
    </div>
  );
};
