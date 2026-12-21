import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  dateToJalali,
  JALALI_MONTHS,
  jalaliMonthDays,
  jalaliToDate,
  jalaliToGregorian,
  jalaliWeekdayIndex,
  parseIsoLocal,
  PERSIAN_WEEKDAYS_SHORT,
} from '@core/jalali/jalali';
import { formatDigits } from '@core/i18n';
import { useSettingsStore } from '@store/useSettingsStore';

interface JalaliDatePickerProps {
  initialIso?: string | null;
  includeTime?: boolean;
  dayBoundary?: 'start' | 'end' | 'noon';
  title?: string;
  onSelect: (iso: string) => void;
  onClear?: () => void;
  onClose: () => void;
}

export const JalaliDatePicker: React.FC<JalaliDatePickerProps> = ({
  initialIso,
  includeTime = false,
  dayBoundary = 'noon',
  title = 'انتخاب تاریخ شمسی',
  onSelect,
  onClear,
  onClose,
}) => {
  const { digitMode, showGregorianAlongside } = useSettingsStore();
  const baseDate = initialIso ? parseIsoLocal(initialIso) : new Date();
  const validDate = Number.isNaN(baseDate.getTime()) ? new Date() : baseDate;
  const initialJ = dateToJalali(validDate);

  const [jy, setJy] = useState(initialJ.jy);
  const [jm, setJm] = useState(initialJ.jm);
  const [selectedDay, setSelectedDay] = useState(initialJ.jd);
  const [hour, setHour] = useState(validDate.getHours());
  const [minute, setMinute] = useState(validDate.getMinutes());
  const [viewMode, setViewMode] = useState<'days' | 'months' | 'years'>('days');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const todayJ = dateToJalali(new Date());
  const daysInMonth = jalaliMonthDays(jy, jm);
  const firstWeekday = jalaliWeekdayIndex(jy, jm, 1);

  const changeMonth = (nextJy: number, nextJm: number) => {
    const maxD = jalaliMonthDays(nextJy, nextJm);
    setJy(nextJy);
    setJm(nextJm);
    setSelectedDay((d) => Math.min(d, maxD));
  };

  const prevMonth = () => {
    if (jm === 1) changeMonth(jy - 1, 12);
    else changeMonth(jy, jm - 1);
  };

  const nextMonth = () => {
    if (jm === 12) changeMonth(jy + 1, 1);
    else changeMonth(jy, jm + 1);
  };

  const confirm = (day = selectedDay, targetJy = jy, targetJm = jm) => {
    const clampedDay = Math.min(day, jalaliMonthDays(targetJy, targetJm));
    let d: Date;
    if (includeTime) {
      d = jalaliToDate(targetJy, targetJm, clampedDay, hour, minute);
    } else if (dayBoundary === 'start') {
      d = jalaliToDate(targetJy, targetJm, clampedDay, 0, 0);
      d.setSeconds(0, 0);
    } else if (dayBoundary === 'end') {
      d = jalaliToDate(targetJy, targetJm, clampedDay, 23, 59);
      d.setSeconds(59, 999);
    } else {
      d = jalaliToDate(targetJy, targetJm, clampedDay, 12, 0);
    }
    onSelect(d.toISOString());
    onClose();
  };

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const yearStart = Math.floor(jy / 12) * 12;
  const yearList = Array.from({ length: 16 }, (_, idx) => yearStart - 2 + idx);

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[125] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
    >
      <div className="animate-modal-pop w-full max-w-xs rounded-2xl border border-border bg-elevated p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold text-ink">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modern Interactive Month / Year Header */}
        <div className="mb-3 flex items-center justify-between rounded-xl bg-surface px-2 py-1.5">
          <button
            type="button"
            onClick={() => {
              if (viewMode === 'years') setJy((y) => y - 12);
              else prevMonth();
            }}
            className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-muted"
            aria-label="ماه قبل"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'months' ? 'days' : 'months')}
              className={`flex items-center gap-0.5 rounded-lg px-2 py-1 text-xs font-semibold transition-colors ${
                viewMode === 'months' ? 'bg-accent text-white' : 'text-ink hover:bg-muted'
              }`}
            >
              <span>{JALALI_MONTHS[jm - 1]}</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'years' ? 'days' : 'years')}
              className={`flex items-center gap-0.5 rounded-lg px-2 py-1 text-xs font-semibold transition-colors ${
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
            className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-muted"
            aria-label="ماه بعد"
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
                    changeMonth(jy, mNum);
                    setViewMode('days');
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-medium transition-colors ${
                    jm === mNum ? 'bg-accent text-white' : 'bg-surface hover:bg-muted'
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
            {yearList.map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => {
                  setJy(y);
                  setViewMode('months');
                }}
                className={`min-h-[36px] rounded-xl text-xs font-medium transition-colors ${
                  jy === y ? 'bg-accent text-white' : 'bg-surface hover:bg-muted'
                }`}
              >
                {formatDigits(y, digitMode)}
              </button>
            ))}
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
                if (day === null) return <div key={`empty-${idx}`} />;
                const isToday = jy === todayJ.jy && jm === todayJ.jm && day === todayJ.jd;
                const isSelected = day === selectedDay;
                const g = showGregorianAlongside ? jalaliToGregorian(jy, jm, day) : null;
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => {
                      setSelectedDay(day);
                      if (!includeTime) confirm(day);
                    }}
                    className={`flex h-10 flex-col items-center justify-center rounded-xl text-sm font-medium transition-colors ${
                      isSelected
                        ? 'bg-accent font-bold text-white'
                        : isToday
                          ? 'border border-accent font-bold text-accent'
                          : 'hover:bg-muted'
                    }`}
                  >
                    <span>{formatDigits(day, digitMode)}</span>
                    {g && <span className="text-[8px] opacity-70">{g.gd}</span>}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {includeTime && (
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
            <span className="text-ink-muted">ساعت یادآور:</span>
            <div className="flex items-center gap-1" dir="ltr">
              <input
                type="number"
                min={0}
                max={23}
                value={hour}
                onChange={(e) => setHour(Math.max(0, Math.min(23, Number(e.target.value))))}
                className="w-12 rounded border border-border bg-surface px-1.5 py-1 text-center"
              />
              <span>:</span>
              <input
                type="number"
                min={0}
                max={59}
                value={minute}
                onChange={(e) => setMinute(Math.max(0, Math.min(59, Number(e.target.value))))}
                className="w-12 rounded border border-border bg-surface px-1.5 py-1 text-center"
              />
            </div>
          </div>
        )}

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const tj = dateToJalali(now);
                changeMonth(tj.jy, tj.jm);
                setSelectedDay(tj.jd);
                setHour(now.getHours());
                setMinute(now.getMinutes());
                setViewMode('days');
                if (!includeTime) {
                  confirm(tj.jd, tj.jy, tj.jm);
                }
              }}
              className="rounded-lg bg-muted px-2.5 py-1.5 text-xs hover:bg-border"
            >
              امروز
            </button>
            {onClear && (
              <button
                type="button"
                onClick={() => {
                  onClear();
                  onClose();
                }}
                className="rounded-lg px-2.5 py-1.5 text-xs text-danger hover:bg-danger/10"
              >
                حذف
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => confirm(selectedDay)}
            className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
          >
            تأیید
          </button>
        </div>
      </div>
    </div>
  );
};
