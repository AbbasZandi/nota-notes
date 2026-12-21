export function normalizePersian(input: string): string {
  if (!input) return '';
  return input
    .replace(/[\u064A\u0649\u06D2]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/\u0629/g, 'ه')
    .replace(/[\u0623\u0625\u0622]/g, 'ا')
    .replace(/\u0624/g, 'و')
    .replace(/\u0626/g, 'ی')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // diacritics & kashida
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\u200C/g, ' ') // ignore ZWNJ boundaries in search index
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function extractTextFromTipTap(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as { text?: string; content?: unknown[] };
  const parts: string[] = [];
  if (typeof obj.text === 'string') {
    parts.push(obj.text);
  }
  if (Array.isArray(obj.content)) {
    for (const child of obj.content) {
      const childText = extractTextFromTipTap(child);
      if (childText) parts.push(childText);
    }
  }
  return parts.join(' ');
}
