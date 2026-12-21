import { describe, expect, it } from 'vitest';
import { extractTextFromTipTap, normalizePersian } from '@core/search/persianNormalizer';

describe('Persian Search Normalizer', () => {
  it('unifies Arabic yeh/kaf to Persian', () => {
    expect(normalizePersian('كتاب يادداشت')).toBe('کتاب یادداشت');
  });

  it('removes diacritics and kashida', () => {
    expect(normalizePersian('کِتـَابُ')).toBe('کتاب');
  });

  it('normalizes Persian, Arabic, and Latin digits', () => {
    expect(normalizePersian('گزارش ۱۴۰۵ و ١٤٠٥ و 1405')).toBe('گزارش 1405 و 1405 و 1405');
  });

  it('normalizes ZWNJ boundaries for search matching', () => {
    expect(normalizePersian('می\u200Cخواهم')).toBe(normalizePersian('می خواهم'));
  });

  it('extracts text recursively from TipTap JSON', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', content: [{ type: 'text', text: 'عنوان' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'متن نمونه' }] },
      ],
    };
    expect(extractTextFromTipTap(doc)).toBe('عنوان متن نمونه');
  });
});
