import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  FilePlus,
  MapPin,
  Pencil,
  Plus,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  dateToJalali,
  formatJalaliDate,
  JALALI_MONTHS,
  jalaliMonthDays,
  jalaliToDate,
  jalaliWeekdayIndex,
  parseIsoLocal,
  PERSIAN_WEEKDAYS_SHORT,
} from '@core/jalali/jalali';
import { createId } from '@core/models/types';
import { formatDigits } from '@core/i18n';
import { useCalendarStore } from '@store/useCalendarStore';
import { useNotebookStore } from '@store/useNotebookStore';
import { useSettingsStore } from '@store/useSettingsStore';
import { useTaskStore } from '@store/useTaskStore';

interface CalendarOverviewModalProps {
  onClose: () => void;
}

export const CalendarOverviewModal: React.FC<CalendarOverviewModalProps> = ({ onClose }) => {
  const { notebooks, sections, pages, selectPage, createPage, selectedSectionId } =
    useNotebookStore();
  const { meetings, loadMeetings, createMeeting, updateMeeting, deleteMeeting } =
    useCalendarStore();
  const { tasks, toggleTaskComplete } = useTaskStore();
  const { digitMode } = useSettingsStore();

  const todayJ = dateToJalali(new Date());
  const [jy, setJy] = useState(todayJ.jy);
  const [jm, setJm] = useState(todayJ.jm);
  const [selectedDay, setSelectedDay] = useState<{ jy: number; jm: number; jd: number } | null>(
    todayJ,
  );
  const [viewMode, setViewMode] = useState<'days' | 'months' | 'years'>('days');
  const [showAllDays, setShowAllDays] = useState(false);

  // New / Edit meeting form
  const [addingMeeting, setAddingMeeting] = useState(false);
  const [editingMeetingId, setEditingMeetingId] = useState<string | null>(null);
  const [mTitle, setMTitle] = useState('');
  const [mTime, setMTime] = useState('10:00');
  const [mDuration, setMDuration] = useState(45);
  const [mLocation, setMLocation] = useState('');
  const [mAttendees, setMAttendees] = useState('');
  const [mReminderMins, setMReminderMins] = useState(15);

  useEffect(() => {
    void loadMeetings();
  }, [loadMeetings]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const daysInMonth = jalaliMonthDays(jy, jm);
  const firstWeekday = jalaliWeekdayIndex(jy, jm, 1);

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const sameJalaliDay = (iso: string | null | undefined, target: { jy: number; jm: number; jd: number }) => {
    if (!iso) return false;
    const j = dateToJalali(parseIsoLocal(iso));
    return j.jy === target.jy && j.jm === target.jm && j.jd === target.jd;
  };

  const activeSectionIds = useMemo(() => {
    const activeNbIds = new Set(notebooks.filter((n) => !n.deleted).map((n) => n.id));
    return new Set(
      sections.filter((s) => !s.deleted && activeNbIds.has(s.notebookId)).map((s) => s.id),
    );
  }, [notebooks, sections]);

  const allScheduledPages = useMemo(
    () =>
      pages
        .filter(
          (p) =>
            !p.deleted && activeSectionIds.has(p.sectionId) && (p.dueDate || p.reminderAt),
        )
        .sort((a, b) =>
          (a.reminderAt || a.dueDate || '').localeCompare(b.reminderAt || b.dueDate || ''),
        ),
    [pages, activeSectionIds],
  );

  const pageEventDays = useMemo(() => {
    const set = new Set<string>();
    for (const p of allScheduledPages) {
      if (p.reminderAt) {
        const j = dateToJalali(parseIsoLocal(p.reminderAt));
        set.add(`${j.jy}-${j.jm}-${j.jd}`);
      }
      if (p.dueDate) {
        const j = dateToJalali(parseIsoLocal(p.dueDate));
        set.add(`${j.jy}-${j.jm}-${j.jd}`);
      }
    }
    return set;
  }, [allScheduledPages]);

  const meetingEventDays = useMemo(() => {
    const set = new Set<string>();
    for (const m of meetings) {
      const j = dateToJalali(parseIsoLocal(m.startIso));
      set.add(`${j.jy}-${j.jm}-${j.jd}`);
    }
    return set;
  }, [meetings]);

  const taskEventDays = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) {
      if (t.dueDate && !t.completed) {
        const j = dateToJalali(parseIsoLocal(t.dueDate));
        set.add(`${j.jy}-${j.jm}-${j.jd}`);
      }
    }
    return set;
  }, [tasks]);

  const filteredTasks =
    showAllDays || !selectedDay
      ? tasks.filter((t) => Boolean(t.dueDate))
      : tasks.filter((t) => sameJalaliDay(t.dueDate, selectedDay));

  const filteredPages =
    showAllDays || !selectedDay
      ? allScheduledPages
      : allScheduledPages.filter(
          (p) => sameJalaliDay(p.reminderAt, selectedDay) || sameJalaliDay(p.dueDate, selectedDay),
        );

  const filteredMeetings =
    showAllDays || !selectedDay
      ? meetings
      : meetings.filter((m) => sameJalaliDay(m.startIso, selectedDay));

  const switchToMonth = (nextJy: number, nextJm: number) => {
    setJy(nextJy);
    setJm(nextJm);
    setSelectedDay((prev) => {
      const clampedJd = Math.min(prev?.jd ?? 1, jalaliMonthDays(nextJy, nextJm));
      return { jy: nextJy, jm: nextJm, jd: clampedJd };
    });
  };

  const prevMonth = () => {
    if (jm === 1) switchToMonth(jy - 1, 12);
    else switchToMonth(jy, jm - 1);
  };

  const nextMonth = () => {
    if (jm === 12) switchToMonth(jy + 1, 1);
    else switchToMonth(jy, jm + 1);
  };

  const resetMeetingForm = () => {
    setMTitle('');
    setMTime('10:00');
    setMDuration(45);
    setMLocation('');
    setMAttendees('');
    setMReminderMins(15);
    setEditingMeetingId(null);
    setAddingMeeting(false);
  };

  const startEditMeeting = (m: (typeof meetings)[number]) => {
    const dt = parseIsoLocal(m.startIso);
    const j = dateToJalali(dt);
    setJy(j.jy);
    setJm(j.jm);
    setSelectedDay(j);
    setEditingMeetingId(m.id);
    setMTitle(m.title);
    setMTime(
      `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`,
    );
    setMDuration(m.durationMinutes);
    setMLocation(m.location ?? '');
    setMAttendees(m.attendees ?? '');
    setMReminderMins(m.reminderMinutesBefore);
    setAddingMeeting(true);
  };

  const handleSaveMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mTitle.trim()) return;
    const target = selectedDay ?? todayJ;
    const [hhStr, mmStr] = mTime.split(':');
    const parsedH = Number(hhStr);
    const parsedM = Number(mmStr);
    const dt = jalaliToDate(
      target.jy,
      target.jm,
      target.jd,
      Number.isNaN(parsedH) ? 10 : parsedH,
      Number.isNaN(parsedM) ? 0 : parsedM,
    );
    if (editingMeetingId) {
      await updateMeeting(editingMeetingId, {
        title: mTitle.trim(),
        startIso: dt.toISOString(),
        durationMinutes: mDuration,
        location: mLocation.trim(),
        attendees: mAttendees.trim(),
        reminderMinutesBefore: mReminderMins,
        reminderFired: false,
      });
    } else {
      await createMeeting({
        title: mTitle,
        startIso: dt.toISOString(),
        durationMinutes: mDuration,
        location: mLocation,
        attendees: mAttendees,
        reminderMinutesBefore: mReminderMins,
      });
    }
    resetMeetingForm();
    setShowAllDays(false);
  };

  const createMeetingNotePage = async (m: (typeof meetings)[number]) => {
    if (!selectedSectionId) return;
    const jStr = formatJalaliDate(m.startIso, { digitMode, showTime: true });
    await createPage(selectedSectionId, `صورت‌جلسه: ${m.title}`, {
      tags: ['جلسه', 'کار'],
      containers: [
        {
          id: createId(),
          x: 24,
          y: 16,
          width: 480,
          height: 44,
          zIndex: 1,
          dir: 'rtl',
          content: {
            type: 'doc',
            content: [
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: m.title }] },
              { type: 'paragraph', content: [{ type: 'text', text: `زمان: ${jStr}` }] },
              ...(m.location
                ? [{ type: 'paragraph', content: [{ type: 'text', text: `مکان/لینک: ${m.location}` }] }]
                : []),
              ...(m.attendees
                ? [{ type: 'paragraph', content: [{ type: 'text', text: `حاضران: ${m.attendees}` }] }]
                : []),
              { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'دستور جلسه و مصوبات' }] },
              {
                type: 'taskList',
                content: [
                  {
                    type: 'taskItem',
                    attrs: { checked: false },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'اقدام اول' }] }],
                  },
                ],
              },
            ],
          },
        },
      ],
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
    >
      <div className="animate-modal-pop flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-elevated shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Calendar className="h-5 w-5 text-accent" />
            <h2 className="text-base font-bold text-ink">تقویم شمسی، جلسات و یادآورها</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 md:grid-cols-2">
          {/* Interactive Jalali Month Grid with Modern Month/Year Picker */}
          <div className="rounded-xl border border-border bg-surface p-3.5">
            <div className="mb-3 flex items-center justify-between rounded-xl bg-elevated px-2 py-1.5">
              <button
                type="button"
                onClick={() => {
                  if (viewMode === 'years') setJy((y) => y - 12);
                  else prevMonth();
                }}
                aria-label="ماه قبل"
                className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-muted"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setViewMode(viewMode === 'months' ? 'days' : 'months')}
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors ${
                    viewMode === 'months' ? 'bg-accent text-white' : 'text-ink hover:bg-muted'
                  }`}
                >
                  <span>{JALALI_MONTHS[jm - 1]}</span>
                  <ChevronDown className="h-3 w-3 opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode(viewMode === 'years' ? 'days' : 'years')}
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors ${
                    viewMode === 'years' ? 'bg-accent text-white' : 'text-ink hover:bg-muted'
                  }`}
                >
                  <span>{formatDigits(jy, digitMode)}</span>
                  <ChevronDown className="h-3 w-3 opacity-70" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (viewMode === 'years') setJy((y) => y + 12);
                  else nextMonth();
                }}
                aria-label="ماه بعد"
                className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-muted"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>

            {viewMode === 'months' && (
              <div className="animate-fade-slide grid grid-cols-3 gap-1.5 py-2">
                {JALALI_MONTHS.map((name, idx) => {
                  const mNum = idx + 1;
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => {
                        switchToMonth(jy, mNum);
                        setViewMode('days');
                      }}
                      className={`min-h-[40px] rounded-xl text-xs font-medium transition-colors ${
                        jm === mNum ? 'bg-accent text-white' : 'bg-elevated hover:bg-muted'
                      }`}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            )}

            {viewMode === 'years' && (
              <div className="animate-fade-slide grid grid-cols-4 gap-1.5 py-2">
                {Array.from({ length: 16 }, (_, idx) => Math.floor(jy / 12) * 12 - 2 + idx).map(
                  (y) => (
                    <button
                      key={y}
                      type="button"
                      onClick={() => {
                        switchToMonth(y, jm);
                        setViewMode('months');
                      }}
                      className={`min-h-[38px] rounded-xl text-xs font-medium transition-colors ${
                        jy === y ? 'bg-accent text-white' : 'bg-elevated hover:bg-muted'
                      }`}
                    >
                      {formatDigits(y, digitMode)}
                    </button>
                  ),
                )}
              </div>
            )}

            {viewMode === 'days' && (
              <>
                <div className="mb-1.5 grid grid-cols-7 gap-1 text-center text-xs font-semibold text-ink-muted">
                  {PERSIAN_WEEKDAYS_SHORT.map((w) => (
                    <div key={w} className="py-1">
                      {w}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {cells.map((day, idx) => {
                    if (day === null) return <div key={`e-${idx}`} />;
                    const cellDate = { jy, jm, jd: day };
                    const isToday = jy === todayJ.jy && jm === todayJ.jm && day === todayJ.jd;
                    const isSelected =
                      !showAllDays &&
                      selectedDay?.jy === jy &&
                      selectedDay?.jm === jm &&
                      selectedDay?.jd === day;
                    const dayKey = `${jy}-${jm}-${day}`;
                    const hasPageEvent = pageEventDays.has(dayKey);
                    const hasMeeting = meetingEventDays.has(dayKey);
                    const hasTask = taskEventDays.has(dayKey);

                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => {
                          setSelectedDay(cellDate);
                          setShowAllDays(false);
                        }}
                        className={`relative flex h-11 items-center justify-center rounded-xl text-sm font-medium transition-colors ${
                          isSelected
                            ? 'bg-accent font-bold text-white'
                            : isToday
                              ? 'border border-accent font-bold text-accent'
                              : 'text-ink hover:bg-muted'
                        }`}
                      >
                        <span>{formatDigits(day, digitMode)}</span>
                        {(hasPageEvent || hasMeeting || hasTask) && (
                          <span className="absolute bottom-1 flex gap-0.5">
                            {hasMeeting && (
                              <span
                                className={`h-1 w-1 rounded-full ${isSelected ? 'bg-white' : 'bg-emerald-500'}`}
                              />
                            )}
                            {hasPageEvent && (
                              <span
                                className={`h-1 w-1 rounded-full ${isSelected ? 'bg-white' : 'bg-indigo-500'}`}
                              />
                            )}
                            {hasTask && (
                              <span
                                className={`h-1 w-1 rounded-full ${isSelected ? 'bg-white' : 'bg-amber-500'}`}
                              />
                            )}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setJy(todayJ.jy);
                  setJm(todayJ.jm);
                  setSelectedDay(todayJ);
                  setViewMode('days');
                  setShowAllDays(false);
                }}
                className="rounded-lg bg-muted px-2.5 py-1 text-ink hover:bg-border"
              >
                امروز
              </button>
              <button
                type="button"
                onClick={() => setShowAllDays((v) => !v)}
                className={`rounded-lg px-2.5 py-1 ${
                  showAllDays ? 'bg-accent text-white' : 'bg-muted text-ink hover:bg-border'
                }`}
              >
                {showAllDays ? 'نمایش همه روزها' : 'مشاهده همه رویدادها'}
              </button>
            </div>
          </div>

          {/* Selected Day Meetings & Reminders Panel */}
          <div className="flex flex-col rounded-xl border border-border bg-surface p-3.5">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <Bell className="h-4 w-4 text-indigo-600" />
                <span>
                  {showAllDays || !selectedDay
                    ? 'همه یادآورها و جلسات'
                    : `برنامه‌های ${formatDigits(selectedDay.jd, digitMode)} ${JALALI_MONTHS[selectedDay.jm - 1]} ${formatDigits(selectedDay.jy, digitMode)}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (addingMeeting) resetMeetingForm();
                  else setAddingMeeting(true);
                }}
                className="flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{addingMeeting ? 'بستن فرم' : 'ثبت جلسه'}</span>
              </button>
            </div>

            {addingMeeting && (
              <form
                onSubmit={handleSaveMeeting}
                className="animate-fade-slide mb-3 space-y-2 rounded-xl border border-accent/40 bg-elevated p-3 text-xs"
              >
                <input
                  autoFocus
                  required
                  value={mTitle}
                  onChange={(e) => setMTitle(e.target.value)}
                  placeholder="عنوان جلسه..."
                  className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 outline-none focus:border-accent"
                />
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between rounded-lg border border-border bg-surface px-2 py-1">
                    <span className="text-[11px] text-ink-muted">ساعت:</span>
                    <input
                      type="time"
                      value={mTime}
                      onChange={(e) => setMTime(e.target.value)}
                      className="bg-transparent text-xs outline-none"
                    />
                  </label>
                  <label className="flex items-center justify-between rounded-lg border border-border bg-surface px-2 py-1">
                    <span className="text-[11px] text-ink-muted">مدت (دقیقه):</span>
                    <input
                      type="number"
                      min={5}
                      max={480}
                      value={mDuration}
                      onChange={(e) => setMDuration(Number(e.target.value) || 30)}
                      className="w-12 bg-transparent text-center text-xs outline-none"
                    />
                  </label>
                </div>
                <input
                  value={mLocation}
                  onChange={(e) => setMLocation(e.target.value)}
                  placeholder="مکان یا لینک جلسه (اختیاری)"
                  className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 outline-none focus:border-accent"
                />
                <input
                  value={mAttendees}
                  onChange={(e) => setMAttendees(e.target.value)}
                  placeholder="حاضران (اختیاری)"
                  className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 outline-none focus:border-accent"
                />
                <div className="flex items-center justify-between">
                  <select
                    value={mReminderMins}
                    onChange={(e) => setMReminderMins(Number(e.target.value))}
                    className="rounded-lg border border-border bg-surface px-2 py-1 text-[11px] outline-none"
                  >
                    <option value={0}>یادآوری در لحظه شروع</option>
                    <option value={10}>۱۰ دقیقه قبل</option>
                    <option value={15}>۱۵ دقیقه قبل</option>
                    <option value={30}>۳۰ دقیقه قبل</option>
                    <option value={60}>۱ ساعت قبل</option>
                  </select>
                  <div className="flex items-center gap-1.5">
                    {editingMeetingId && (
                      <button
                        type="button"
                        onClick={resetMeetingForm}
                        className="rounded-lg border border-border px-2.5 py-1 text-xs text-ink-muted hover:bg-muted"
                      >
                        انصراف
                      </button>
                    )}
                    <button
                      type="submit"
                      className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                    >
                      {editingMeetingId ? 'به‌روزرسانی جلسه' : 'ذخیره جلسه'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
              {filteredMeetings.length === 0 && filteredPages.length === 0 && filteredTasks.length === 0 ? (
                <div className="flex h-36 items-center justify-center text-center text-xs text-ink-muted">
                  برای این بازه جلسه، تسک یا یادآوری ثبت نشده است.
                </div>
              ) : (
                <>
                  {filteredTasks.map((t) => {
                    const subCount = t.subtasks?.length ?? 0;
                    const subDone = t.subtasks?.filter((s) => s.completed).length ?? 0;
                    const hasTaskTime = Boolean(t.dueDate && t.dueDate.length > 10);
                    return (
                      <div
                        key={t.id}
                        className="animate-list-enter flex items-center gap-2 rounded-xl border border-amber-500/30 bg-elevated p-2.5 text-xs transition-colors hover:border-amber-500/60"
                      >
                        <button
                          type="button"
                          onClick={() => toggleTaskComplete(t.id)}
                          className="shrink-0 text-amber-600 hover:opacity-80"
                          aria-label="تغییر وضعیت تسک"
                        >
                          {t.completed ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <Circle className="h-4 w-4" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            {t.starred && <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-500" />}
                            <span
                              className={`truncate font-semibold ${
                                t.completed ? 'text-ink-muted line-through' : 'text-ink'
                              }`}
                            >
                              {t.title}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-ink-muted">
                            <span className="font-medium text-amber-600">
                              {t.category ? `تسک • ${t.category}` : 'تسک'}
                            </span>
                            {hasTaskTime && t.dueDate && (
                              <span>
                                ساعت{' '}
                                {formatJalaliDate(t.dueDate, { digitMode, showTime: true })
                                  .split(' ')
                                  .pop()}
                              </span>
                            )}
                            {subCount > 0 && (
                              <span>
                                ({formatDigits(subDone, digitMode)}/{formatDigits(subCount, digitMode)} مرحله)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {filteredMeetings.map((m) => (
                    <div
                      key={m.id}
                      className="animate-list-enter rounded-xl border border-emerald-500/30 bg-elevated p-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-ink">{m.title}</div>
                        <div className="flex shrink-0 items-center gap-1">
                          {selectedSectionId && (
                            <button
                              type="button"
                              onClick={() => void createMeetingNotePage(m)}
                              className="flex h-6 w-6 items-center justify-center rounded text-accent hover:bg-muted"
                              title="ساخت صفحه صورت‌جلسه"
                            >
                              <FilePlus className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => startEditMeeting(m)}
                            className="flex h-6 w-6 items-center justify-center rounded text-sky-600 hover:bg-muted"
                            title="ویرایش جلسه"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteMeeting(m.id)}
                            className="flex h-6 w-6 items-center justify-center rounded text-rose-500 hover:bg-muted"
                            title="حذف جلسه"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3 text-emerald-600" />
                          {formatJalaliDate(m.startIso, { digitMode, showTime: true })} (
                          {formatDigits(m.durationMinutes, digitMode)} دقیقه)
                        </span>
                        {m.location && (
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3 w-3 text-sky-600" />
                            {m.location}
                          </span>
                        )}
                        {m.attendees && (
                          <span className="flex items-center gap-1">
                            <Users className="h-3 w-3 text-violet-600" />
                            {m.attendees}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}

                  {filteredPages.map((p) => {
                    const effectiveRem = p.reminderAt ?? p.dueDate;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          selectPage(p.id);
                          onClose();
                        }}
                        className="animate-list-enter flex w-full flex-col rounded-xl border border-border bg-elevated px-3 py-2 text-start transition-colors hover:border-accent"
                      >
                        <span
                          className={`truncate text-xs font-semibold ${
                            p.completed ? 'text-ink-muted line-through' : 'text-ink'
                          }`}
                        >
                          {p.title || 'صفحه بدون عنوان'}
                        </span>
                        {effectiveRem && (
                          <div className="mt-1 flex flex-wrap gap-2 text-[11px]">
                            <span className="font-medium text-indigo-700 dark:text-indigo-300">
                              یادآور:{' '}
                              {formatJalaliDate(effectiveRem, {
                                digitMode,
                                showTime: Boolean(p.reminderAt),
                              })}
                            </span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
