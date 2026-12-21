import { describe, expect, it } from 'vitest';
import {
  formatJalaliDate,
  formatRelativePersian,
  gregorianToJalali,
  isJalaliLeapYear,
  jalaliMonthDays,
  jalaliToGregorian,
  jalaliWeekdayIndex,
} from '@core/jalali/jalali';

describe('Jalali Calendar Core', () => {
  it('identifies Jalali leap years accurately', () => {
    expect(isJalaliLeapYear(1399)).toBe(true);
    expect(isJalaliLeapYear(1400)).toBe(false);
    expect(isJalaliLeapYear(1401)).toBe(false);
    expect(isJalaliLeapYear(1402)).toBe(false);
    expect(isJalaliLeapYear(1403)).toBe(true);
    expect(isJalaliLeapYear(1404)).toBe(false);
    expect(isJalaliLeapYear(1408)).toBe(true);
  });

  it('returns correct month lengths (31, 30, 29/30)', () => {
    for (let m = 1; m <= 6; m++) {
      expect(jalaliMonthDays(1403, m)).toBe(31);
    }
    for (let m = 7; m <= 11; m++) {
      expect(jalaliMonthDays(1403, m)).toBe(30);
    }
    expect(jalaliMonthDays(1403, 12)).toBe(30); // leap year
    expect(jalaliMonthDays(1404, 12)).toBe(29); // non-leap year
  });

  it('converts year boundaries accurately (Esfand -> Farvardin)', () => {
    // 1403-12-30 (leap) -> 2025-03-20
    expect(jalaliToGregorian(1403, 12, 30)).toEqual({ gy: 2025, gm: 3, gd: 20 });
    expect(gregorianToJalali(2025, 3, 20)).toEqual({ jy: 1403, jm: 12, jd: 30 });

    // 1404-01-01 -> 2025-03-21
    expect(jalaliToGregorian(1404, 1, 1)).toEqual({ gy: 2025, gm: 3, gd: 21 });
    expect(gregorianToJalali(2025, 3, 21)).toEqual({ jy: 1404, jm: 1, jd: 1 });

    // 1404-12-29 (non-leap) -> 2026-03-20
    expect(jalaliToGregorian(1404, 12, 29)).toEqual({ gy: 2026, gm: 3, gd: 20 });
    expect(gregorianToJalali(2026, 3, 20)).toEqual({ jy: 1404, jm: 12, jd: 29 });
  });

  it('performs lossless round-trip conversions across 2000 days', () => {
    const start = new Date(Date.UTC(2020, 0, 1));
    for (let i = 0; i < 2000; i++) {
      const d = new Date(start.getTime() + i * 86400000);
      const j = gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
      const g = jalaliToGregorian(j.jy, j.jm, j.jd);
      expect(g).toEqual({
        gy: d.getUTCFullYear(),
        gm: d.getUTCMonth() + 1,
        gd: d.getUTCDate(),
      });
    }
  });

  it('starts weeks on Saturday (0 = Shanbeh, 6 = Jomeh)', () => {
    // 2026-12-05 is Saturday -> 1405-09-14
    const j = gregorianToJalali(2026, 12, 5);
    expect(jalaliWeekdayIndex(j.jy, j.jm, j.jd)).toBe(0);
    // 2026-12-04 is Friday
    const f = gregorianToJalali(2026, 12, 4);
    expect(jalaliWeekdayIndex(f.jy, f.jm, f.jd)).toBe(6);
  });

  it('formats Persian dates and relative strings', () => {
    const now = new Date(2026, 11, 7, 12, 0, 0);
    const yesterday = new Date(2026, 11, 6, 10, 0, 0);
    const threeDaysAgo = new Date(2026, 11, 4, 10, 0, 0);
    expect(formatRelativePersian(now, now)).toBe('امروز');
    expect(formatRelativePersian(yesterday, now)).toBe('دیروز');
    expect(formatRelativePersian(threeDaysAgo, now)).toBe('۳ روز پیش');
    expect(formatJalaliDate(now, { digitMode: 'fa' })).toContain('آذر');
  });
});
