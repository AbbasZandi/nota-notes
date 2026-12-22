import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  History,
  ListTodo,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { formatJalaliDate, formatLocalYmd } from '@core/jalali/jalali';
import { useSettingsStore } from '@store/useSettingsStore';
import { useTaskStore, type TaskPriority } from '@store/useTaskStore';
import { JalaliDatePicker } from '@ui/calendar/JalaliDatePicker';

interface TasksModalProps {
  onClose: () => void;
}

const PRIORITY_META: Record<TaskPriority, { label: string; badge: string }> = {
  high: { label: 'بالا', badge: 'bg-rose-500/15 text-rose-600' },
  medium: { label: 'متوسط', badge: 'bg-amber-500/15 text-amber-600' },
  low: { label: 'کم', badge: 'bg-emerald-500/15 text-emerald-600' },
};

const ACTION_LABELS: Record<string, string> = {
  created: 'ایجاد شد',
  completed: 'انجام شد',
  reopened: 'دوباره باز شد',
  edited: 'ویرایش شد',
};

export const TasksModal: React.FC<TasksModalProps> = ({ onClose }) => {
  const { tasks, addTask, toggleTaskComplete, deleteTask, clearCompleted } = useTaskStore();
  const { digitMode } = useSettingsStore();

  const [tab, setTab] = useState<'active' | 'done' | 'history'>('active');
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState<string>('');
  const [showDatePicker, setShowDatePicker] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showDatePicker) return;
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, showDatePicker]);

  const todayYmd = formatLocalYmd();

  const activeTasks = useMemo(
    () =>
      tasks
        .filter((t) => !t.completed)
        .sort((a, b) => {
          const pRank = { high: 0, medium: 1, low: 2 };
          if (pRank[a.priority] !== pRank[b.priority]) return pRank[a.priority] - pRank[b.priority];
          return (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
        }),
    [tasks],
  );

  const completedTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.completed)
        .sort((a, b) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt)),
    [tasks],
  );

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
    return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 150);
  }, [tasks]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    addTask({
      title,
      description: desc,
      priority,
      dueDate: dueDate || null,
    });
    setTitle('');
    setDesc('');
    setDueDate('');
    setPriority('medium');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 backdrop-blur-xs sm:p-4"
    >
      <div className="animate-modal-pop flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-elevated shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <ListTodo className="h-5 w-5 text-violet-600" />
            <h2 className="text-base font-bold text-ink">تسک‌ها و تاریخچه انجام کارها</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
            aria-label="بستن"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Add Task Form */}
        <form onSubmit={handleAdd} className="space-y-2 border-b border-border bg-surface p-3.5 text-xs">
          <div className="flex gap-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="عنوان تسک جدید..."
              className="min-w-0 flex-1 rounded-xl border border-border bg-elevated px-3 py-2 text-xs text-ink outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={!title.trim()}
              className="flex shrink-0 items-center gap-1 rounded-xl bg-accent px-3.5 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
              <span>افزودن</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="توضیحات اختیاری..."
              className="min-w-[140px] flex-1 rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-[11px] text-ink outline-none focus:border-accent"
            />
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="rounded-lg border border-border bg-elevated px-2 py-1.5 text-[11px] text-ink outline-none"
            >
              <option value="high">اولویت بالا</option>
              <option value="medium">اولویت متوسط</option>
              <option value="low">اولویت کم</option>
            </select>
            <button
              type="button"
              onClick={() => setShowDatePicker(true)}
              className="flex items-center gap-1 rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-[11px] text-ink hover:bg-muted"
            >
              <Calendar className="h-3.5 w-3.5 text-amber-600" />
              <span>
                {dueDate ? formatJalaliDate(dueDate, { digitMode }) : 'تاریخ انجام'}
              </span>
            </button>
          </div>
        </form>

        {/* Tabs */}
        <div className="flex items-center gap-1 border-b border-border bg-elevated px-3 pt-2 text-xs">
          <button
            type="button"
            onClick={() => setTab('active')}
            className={`rounded-t-lg px-3 py-1.5 font-medium transition-colors ${
              tab === 'active'
                ? 'border-b-2 border-accent text-accent'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            فعال ({activeTasks.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('done')}
            className={`rounded-t-lg px-3 py-1.5 font-medium transition-colors ${
              tab === 'done'
                ? 'border-b-2 border-accent text-accent'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            انجام‌شده ({completedTasks.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`flex items-center gap-1 rounded-t-lg px-3 py-1.5 font-medium transition-colors ${
              tab === 'history'
                ? 'border-b-2 border-accent text-accent'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>تاریخچه</span>
          </button>

          {tab === 'done' && completedTasks.length > 0 && (
            <button
              type="button"
              onClick={clearCompleted}
              className="ms-auto mb-1 rounded-lg px-2 py-1 text-[11px] text-danger hover:bg-danger/10"
            >
              پاک‌کردن همه
            </button>
          )}
        </div>

        {/* List Content */}
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3.5 text-xs">
          {tab === 'active' &&
            (activeTasks.length === 0 ? (
              <div className="py-10 text-center text-ink-muted">تسک فعالی وجود ندارد.</div>
            ) : (
              activeTasks.map((task) => {
                const isOverdue = Boolean(task.dueDate && task.dueDate.slice(0, 10) < todayYmd);
                return (
                  <div
                    key={task.id}
                    className="flex items-start gap-2.5 rounded-xl border border-border bg-surface p-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => toggleTaskComplete(task.id)}
                      className="mt-0.5 shrink-0 text-ink-muted hover:text-emerald-600"
                      aria-label="علامت‌زدن به‌عنوان انجام‌شده"
                    >
                      <Circle className="h-4.5 w-4.5" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-ink">{task.title}</div>
                      {task.description && (
                        <div className="mt-0.5 text-[11px] text-ink-muted">{task.description}</div>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className={`rounded-full px-2 py-0.5 font-medium ${PRIORITY_META[task.priority].badge}`}>
                          {PRIORITY_META[task.priority].label}
                        </span>
                        {task.dueDate && (
                          <span
                            className={`flex items-center gap-1 rounded-full px-2 py-0.5 ${
                              isOverdue
                                ? 'bg-rose-500/15 font-medium text-rose-600'
                                : 'bg-muted text-ink-muted'
                            }`}
                          >
                            <Clock className="h-3 w-3" />
                            <span>
                              {formatJalaliDate(task.dueDate, { digitMode })}
                              {isOverdue ? ' (عقب‌افتاده)' : ''}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteTask(task.id)}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-muted hover:text-rose-500"
                      title="حذف تسک"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            ))}

          {tab === 'done' &&
            (completedTasks.length === 0 ? (
              <div className="py-10 text-center text-ink-muted">هنوز تسکی انجام نشده است.</div>
            ) : (
              completedTasks.map((task) => (
                <div
                  key={task.id}
                  className="flex items-start gap-2.5 rounded-xl border border-border bg-surface/60 p-2.5 opacity-85"
                >
                  <button
                    type="button"
                    onClick={() => toggleTaskComplete(task.id)}
                    className="mt-0.5 shrink-0 text-emerald-600 hover:text-ink-muted"
                    aria-label="بازگردانی به فعال"
                  >
                    <CheckCircle2 className="h-4.5 w-4.5" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-ink line-through">{task.title}</div>
                    {task.completedAt && (
                      <div className="mt-0.5 text-[10px] text-ink-muted">
                        انجام‌شده در: {formatJalaliDate(task.completedAt, { digitMode, showTime: true })}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteTask(task.id)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-muted hover:text-rose-500"
                    title="حذف"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            ))}

          {tab === 'history' &&
            (allHistory.length === 0 ? (
              <div className="py-10 text-center text-ink-muted">تاریخچه‌ای ثبت نشده است.</div>
            ) : (
              <div className="space-y-1.5">
                {allHistory.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface px-3 py-2 text-[11px]"
                  >
                    <div className="min-w-0 flex-1 truncate">
                      <span className="font-semibold text-ink">{row.taskTitle}</span>
                      <span className="mx-1.5 text-ink-muted">—</span>
                      <span className="text-accent">{ACTION_LABELS[row.action] ?? row.action}</span>
                    </div>
                    <span className="shrink-0 text-[10px] text-ink-muted">
                      {formatJalaliDate(row.at, { digitMode, showTime: true })}
                    </span>
                  </div>
                ))}
              </div>
            ))}
        </div>
      </div>

      {showDatePicker && (
        <JalaliDatePicker
          title="انتخاب تاریخ انجام تسک"
          onSelect={(iso) => {
            setDueDate(iso.slice(0, 10));
          }}
          onClose={() => setShowDatePicker(false)}
        />
      )}
    </div>
  );
};
