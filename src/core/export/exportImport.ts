import DOMPurify from 'dompurify';
import type {
  CalendarMeeting,
  LearnedInkSample,
  Notebook,
  Page,
  Section,
  SectionGroup,
} from '@core/models/types';
import type { TaskItem } from '@store/useTaskStore';
import type { SettingsSnapshot } from '@store/useSettingsStore';

export interface BackupAssetBlob {
  hash: string;
  mimeType: string;
  base64: string;
}

export interface BackupCounts {
  notebooks: number;
  sections: number;
  pages: number;
  meetings: number;
  tasks: number;
  assets: number;
  inkSamples?: number;
}

export interface FullBackupBundle {
  schemaVersion: 1 | 2;
  exportedAt: string;
  app?: 'nota';
  checksum?: string;
  counts?: BackupCounts;
  notebooks: Notebook[];
  sectionGroups: SectionGroup[];
  sections: Section[];
  pages: Page[];
  meetings?: CalendarMeeting[];
  tasks?: TaskItem[];
  inkSamples?: LearnedInkSample[];
  settings?: Partial<SettingsSnapshot>;
  assets?: BackupAssetBlob[];
}

export type BackupPayloadInput = Omit<
  FullBackupBundle,
  'schemaVersion' | 'exportedAt' | 'checksum' | 'counts'
>;

function fallbackHashHex(text: string): string {
  // Deterministic 64-bit FNV-1a pair fallback when WebCrypto subtle is unavailable (e.g. non-HTTPS webview)
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `fnv-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function computeChecksumHex(text: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const bytes = new TextEncoder().encode(text);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // fallback below
  }
  return fallbackHashHex(text);
}

function buildCanonicalPayloadForChecksum(bundle: FullBackupBundle): string {
  return JSON.stringify({
    schemaVersion: bundle.schemaVersion,
    exportedAt: bundle.exportedAt,
    app: bundle.app ?? 'nota',
    counts: bundle.counts,
    notebooks: bundle.notebooks,
    sectionGroups: bundle.sectionGroups,
    sections: bundle.sections,
    pages: bundle.pages,
    meetings: bundle.meetings ?? [],
    tasks: bundle.tasks ?? [],
    inkSamples: bundle.inkSamples ?? [],
    settings: bundle.settings ?? null,
    assets: bundle.assets ?? [],
  });
}

function buildCounts(data: {
  notebooks: Notebook[];
  sections: Section[];
  pages: Page[];
  meetings?: CalendarMeeting[];
  tasks?: TaskItem[];
  assets?: BackupAssetBlob[];
  inkSamples?: LearnedInkSample[];
}): BackupCounts {
  return {
    notebooks: data.notebooks.length,
    sections: data.sections.length,
    pages: data.pages.length,
    meetings: data.meetings?.length ?? 0,
    tasks: data.tasks?.length ?? 0,
    assets: data.assets?.length ?? 0,
    inkSamples: data.inkSamples?.length ?? 0,
  };
}

export function exportBackupJson(data: BackupPayloadInput): string {
  const bundle: FullBackupBundle = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    app: 'nota',
    counts: buildCounts(data),
    ...data,
  };
  return JSON.stringify(bundle, null, 2);
}

export async function exportBackupBundleAsync(data: BackupPayloadInput): Promise<string> {
  const baseBundle: FullBackupBundle = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    app: 'nota',
    counts: buildCounts(data),
    notebooks: data.notebooks,
    sectionGroups: data.sectionGroups,
    sections: data.sections,
    pages: data.pages,
    meetings: data.meetings ?? [],
    tasks: data.tasks ?? [],
    inkSamples: data.inkSamples ?? [],
    settings: data.settings,
    assets: data.assets ?? [],
  };
  const checksum = await computeChecksumHex(buildCanonicalPayloadForChecksum(baseBundle));
  const verifiedBundle: FullBackupBundle = {
    ...baseBundle,
    checksum,
  };
  return JSON.stringify(verifiedBundle, null, 2);
}

function sanitizeBackupPage(p: Page): Page {
  return {
    ...p,
    tags: Array.isArray(p.tags) ? p.tags : [],
    containers: Array.isArray(p.containers) ? p.containers : [],
    canvasImages: Array.isArray(p.canvasImages) ? p.canvasImages : [],
    inkStrokes: Array.isArray(p.inkStrokes) ? p.inkStrokes : [],
    attachments: Array.isArray(p.attachments) ? p.attachments : [],
    parentPageId: p.parentPageId ?? null,
    dueDate: p.dueDate ?? null,
    reminderAt: p.reminderAt ?? null,
    pageColor: p.pageColor ?? null,
    ruleLines: p.ruleLines ?? 'none',
    deleted: Boolean(p.deleted),
    deletedAt: p.deletedAt ?? null,
  };
}

export function parseBackupJson(raw: string): FullBackupBundle {
  const cleaned = raw.replace(/^\uFEFF/, '').replace(/\0+$/g, '').trim();
  let parsed: Partial<FullBackupBundle>;
  try {
    parsed = JSON.parse(cleaned) as Partial<FullBackupBundle>;
  } catch {
    throw new Error('ساختار فایل پشتیبان JSON آسیب‌دیده یا نامعتبر است.');
  }
  if (
    (parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2) ||
    !Array.isArray(parsed.notebooks) ||
    !Array.isArray(parsed.sections) ||
    !Array.isArray(parsed.pages)
  ) {
    throw new Error('این فایل متعلق به پشتیبان نوتا نیست یا نسخه آن پشتیبانی نمی‌شود.');
  }
  const safeNotebooks = parsed.notebooks.filter((n) => n && typeof n.id === 'string');
  const safeSections = parsed.sections.filter((s) => s && typeof s.id === 'string');
  const safePages = parsed.pages.filter((p) => p && typeof p.id === 'string').map(sanitizeBackupPage);
  const safeAssets = Array.isArray(parsed.assets)
    ? parsed.assets.filter(
        (a) => a && typeof a.hash === 'string' && typeof a.base64 === 'string' && a.base64.length > 0,
      )
    : [];
  const safeMeetings = Array.isArray(parsed.meetings)
    ? parsed.meetings.filter((m) => m && typeof m.id === 'string')
    : [];
  const safeTasks = Array.isArray(parsed.tasks)
    ? parsed.tasks.filter((t) => t && typeof t.id === 'string')
    : [];
  const safeInkSamples = Array.isArray(parsed.inkSamples)
    ? parsed.inkSamples.filter((s) => s && typeof s.id === 'string' && typeof s.label === 'string')
    : [];

  return {
    schemaVersion: parsed.schemaVersion,
    exportedAt: parsed.exportedAt ?? new Date().toISOString(),
    app: 'nota',
    checksum: typeof parsed.checksum === 'string' ? parsed.checksum : undefined,
    counts: parsed.counts,
    notebooks: safeNotebooks,
    sectionGroups: Array.isArray(parsed.sectionGroups)
      ? parsed.sectionGroups.filter((g) => g && typeof g.id === 'string')
      : [],
    sections: safeSections,
    pages: safePages,
    meetings: safeMeetings,
    tasks: safeTasks,
    inkSamples: safeInkSamples,
    settings:
      parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : undefined,
    assets: safeAssets,
  };
}

export async function parseAndVerifyBackupJsonAsync(raw: string): Promise<FullBackupBundle> {
  const cleaned = raw.replace(/^\uFEFF/, '').replace(/\0+$/g, '').trim();
  const bundle = parseBackupJson(cleaned);

  if (bundle.counts) {
    if (
      bundle.notebooks.length !== bundle.counts.notebooks ||
      bundle.sections.length !== bundle.counts.sections ||
      bundle.pages.length !== bundle.counts.pages ||
      (bundle.meetings?.length ?? 0) !== bundle.counts.meetings ||
      (bundle.tasks?.length ?? 0) !== bundle.counts.tasks ||
      (bundle.assets?.length ?? 0) !== bundle.counts.assets
    ) {
      throw new Error(
        'تعداد رکوردهای فایل پشتیبان با خلاصه ثبت‌شده همخوانی ندارد (احتمال ناقص بودن فایل).',
      );
    }
  }

  if (bundle.schemaVersion === 2 && bundle.checksum) {
    // Re-parse original raw fields for exact checksum comparison before sanitization defaults
    const rawObj = JSON.parse(cleaned) as FullBackupBundle;
    const expected = await computeChecksumHex(buildCanonicalPayloadForChecksum(rawObj));
    if (expected !== bundle.checksum) {
      throw new Error(
        'امضای یکپارچگی (SHA-256) فایل پشتیبان نامعتبر است؛ فایل ممکن است آسیب دیده یا دستکاری شده باشد.',
      );
    }
  }

  return bundle;
}

function applyTextMarks(text: string, marks?: Array<{ type?: string; attrs?: { href?: string } }>): string {
  if (!text || !Array.isArray(marks) || marks.length === 0) return text;
  let out = text;
  for (const m of marks) {
    switch (m.type) {
      case 'code':
        out = `\`${out}\``;
        break;
      case 'bold':
        out = `**${out}**`;
        break;
      case 'italic':
        out = `*${out}*`;
        break;
      case 'strike':
        out = `~~${out}~~`;
        break;
      case 'link':
        if (m.attrs?.href) out = `[${out}](${m.attrs.href})`;
        break;
    }
  }
  return out;
}

function tipTapNodeToMarkdown(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const n = node as {
    type?: string;
    attrs?: { level?: number; checked?: boolean };
    text?: string;
    marks?: Array<{ type?: string; attrs?: { href?: string } }>;
    content?: unknown[];
  };
  const children = Array.isArray(n.content) ? n.content.map(tipTapNodeToMarkdown).join('') : '';

  switch (n.type) {
    case 'doc':
      return Array.isArray(n.content)
        ? n.content.map(tipTapNodeToMarkdown).filter(Boolean).join('\n\n')
        : '';
    case 'heading': {
      const lvl = Math.min(6, Math.max(1, n.attrs?.level ?? 1));
      return `${'#'.repeat(lvl)} ${children}`;
    }
    case 'paragraph':
      return children;
    case 'hardBreak':
      return '  \n';
    case 'text':
      return applyTextMarks(n.text ?? '', n.marks);
    case 'blockquote':
      return Array.isArray(n.content)
        ? n.content
            .map(tipTapNodeToMarkdown)
            .join('\n')
            .split('\n')
            .map((line) => `> ${line}`)
            .join('\n')
        : '';
    case 'bulletList':
      return Array.isArray(n.content)
        ? n.content.map((c) => `- ${tipTapNodeToMarkdown(c)}`).join('\n')
        : '';
    case 'orderedList':
      return Array.isArray(n.content)
        ? n.content.map((c, idx) => `${idx + 1}. ${tipTapNodeToMarkdown(c)}`).join('\n')
        : '';
    case 'taskList':
      return Array.isArray(n.content)
        ? n.content
            .map((c) => {
              const checked = (c as { attrs?: { checked?: boolean } })?.attrs?.checked;
              return `- [${checked ? 'x' : ' '}] ${tipTapNodeToMarkdown(c)}`;
            })
            .join('\n')
        : '';
    case 'listItem':
    case 'taskItem':
      return Array.isArray(n.content)
        ? n.content.map(tipTapNodeToMarkdown).join(' ')
        : children;
    case 'table': {
      if (!Array.isArray(n.content) || n.content.length === 0) return '';
      const rows = n.content.map((row) => {
        const r = row as { content?: unknown[] };
        const cells = Array.isArray(r.content)
          ? r.content.map((cell) => tipTapNodeToMarkdown(cell).replace(/\n+/g, ' ').trim())
          : [];
        return cells;
      });
      const colCount = Math.max(1, ...rows.map((r) => r.length));
      const fmtRow = (cells: string[]) =>
        `| ${Array.from({ length: colCount }, (_, i) => cells[i] ?? '').join(' | ')} |`;
      const sep = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
      return [fmtRow(rows[0] ?? []), sep, ...rows.slice(1).map(fmtRow)].join('\n');
    }
    case 'tableCell':
    case 'tableHeader':
      return Array.isArray(n.content)
        ? n.content.map(tipTapNodeToMarkdown).join(' ')
        : children;
    case 'codeBlock':
      return `\`\`\`\n${children}\n\`\`\``;
    case 'horizontalRule':
      return '---';
    default:
      return children;
  }
}

export function exportPageToMarkdown(page: Page): string {
  const lines: string[] = [`# ${page.title || 'صفحه بدون عنوان'}`];
  if (page.tags.length > 0) {
    lines.push(`برچسب‌ها: ${page.tags.map((t) => `#${t}`).join(' ')}`);
  }
  for (const container of page.containers) {
    const md = tipTapNodeToMarkdown(container.content).trim();
    if (md) lines.push(md);
  }
  return lines.join('\n\n');
}

export function sanitizeHtmlForExport(html: string): string {
  return DOMPurify.sanitize(html);
}
