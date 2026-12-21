import fa from './fa.json';
import en from './en.json';

export type Locale = 'fa' | 'en';
export type DigitMode = 'fa' | 'latn';

const dictionaries = { fa, en } as const;

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'] as const;

export function formatDigits(input: string | number, mode: DigitMode = 'fa'): string {
  const str = String(input);
  if (mode === 'latn') {
    return str.replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d as (typeof PERSIAN_DIGITS)[number])));
  }
  return str.replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

export function t(key: string, locale: Locale = 'fa'): string {
  const parts = key.split('.');
  let current: unknown = dictionaries[locale];
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return key;
    }
  }
  return typeof current === 'string' ? current : key;
}
