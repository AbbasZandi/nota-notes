import DOMPurify from 'dompurify';
import type { CalendarMeeting, Notebook, Page, Section, SectionGroup } from '@core/models/types';
import type { TaskItem } from '@store/useTaskStore';

export interface BackupAssetBlob {
  hash: string;
  mimeType: string;
  base64: string;
}

export interface FullBackupBundle {
  schemaVersion: 1;
  exportedAt: string;
  app?: 'nota';
  counts?: {
    notebooks: number;
    sections: number;
    pages: number;
    meetings: number;
    tasks: number;
    assets: number;
  };
  notebooks: Notebook[];
  sectionGroups: SectionGroup[];
  sections: Section[];
  pages: Page[];
  meetings?: CalendarMeeting[];
  tasks?: TaskItem[];
  assets?: BackupAssetBlob[];
}

export function exportBackupJson(data: Omit<FullBackupBundle, 'schemaVersion' | 'exportedAt'>): string {
  const bundle: FullBackupBundle = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'nota',
    counts: {
      notebooks: data.notebooks.length,
      sections: data.sections.length,
      pages: data.pages.length,
      meetings: data.meetings?.length ?? 0,
      tasks: data.tasks?.length ?? 0,
      assets: data.assets?.length ?? 0,
    },
    ...data,
  };
  return JSON.stringify(bundle, null, 2);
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
    parsed.schemaVersion !== 1 ||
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
  return {
    schemaVersion: 1,
    exportedAt: parsed.exportedAt ?? new Date().toISOString(),
    app: 'nota',
    notebooks: safeNotebooks,
    sectionGroups: Array.isArray(parsed.sectionGroups)
      ? parsed.sectionGroups.filter((g) => g && typeof g.id === 'string')
      : [],
    sections: safeSections,
    pages: safePages,
    meetings: Array.isArray(parsed.meetings)
      ? parsed.meetings.filter((m) => m && typeof m.id === 'string')
      : [],
    tasks: Array.isArray(parsed.tasks)
      ? parsed.tasks.filter((t) => t && typeof t.id === 'string')
      : [],
    assets: safeAssets,
  };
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
