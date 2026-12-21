import DOMPurify from 'dompurify';
import { createId, nowIso, type AttachmentRef, type CanvasImage, type NoteContainer, type Page } from '@core/models/types';

export interface ImportedOneNoteResult {
  pages: Page[];
  embeddedImages: Array<{ hashPlaceholder: string; mimeType: string; bytes: Uint8Array }>;
  warnings: string[];
}

function decodeQuotedPrintable(input: string, charset = 'utf-8'): string {
  const softJoined = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < softJoined.length; i++) {
    const ch = softJoined[i]!;
    if (ch === '=' && i + 2 < softJoined.length) {
      const hex = softJoined.slice(i + 1, i + 3);
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    bytes.push(softJoined.charCodeAt(i) & 0xff);
  }
  try {
    return new TextDecoder(charset, { fatal: false }).decode(new Uint8Array(bytes));
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
  }
}

function extractMhtHtml(raw: string): { html: string; base64Parts: Map<string, { mime: string; data: string }> } {
  const base64Parts = new Map<string, { mime: string; data: string }>();
  const boundaryMatch = raw.match(/boundary="?([^"\r\n;]+)"?/i);
  if (!boundaryMatch) {
    return { html: raw, base64Parts };
  }

  const boundary = `--${boundaryMatch[1]}`;
  const parts = raw.split(boundary);
  let mainHtml = '';

  for (const part of parts) {
    const sepIdx = part.search(/\r?\n\r?\n/);
    if (sepIdx === -1) continue;
    const headers = part.slice(0, sepIdx);
    const body = part.slice(sepIdx).replace(/^\r?\n\r?\n/, '');
    const ctMatch = headers.match(/Content-Type:\s*([^\r\n;]+)/i);
    const charsetMatch = headers.match(/charset="?([^"\r\n;]+)"?/i);
    const encMatch = headers.match(/Content-Transfer-Encoding:\s*([^\r\n]+)/i);
    const locMatch = headers.match(/Content-Location:\s*([^\r\n]+)/i);
    const ct = (ctMatch?.[1] ?? '').trim().toLowerCase();
    const charset = (charsetMatch?.[1] ?? 'utf-8').trim().toLowerCase();
    const enc = (encMatch?.[1] ?? '').trim().toLowerCase();

    if (ct === 'text/html' && !mainHtml) {
      mainHtml = enc === 'quoted-printable' ? decodeQuotedPrintable(body, charset) : body;
    } else if (ct.startsWith('image/') && enc === 'base64' && locMatch?.[1]) {
      base64Parts.set(locMatch[1].trim(), { mime: ct, data: body.replace(/\s+/g, '') });
    }
  }

  return { html: mainHtml || raw, base64Parts };
}

function htmlStringToTipTapNodes(
  html: string,
  inlineDataImages?: Array<{ mime: string; data: string }>,
): Record<string, unknown>[] {
  if (typeof DOMParser === 'undefined') {
    const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
    const bodyHtml = bodyMatch ? bodyMatch[1]! : html.replace(/<head[\s\S]*?<\/head>/gi, '');
    const fallbackNodes: Record<string, unknown>[] = [];
    const blockRegex = /<(table|h[1-6]|p|div|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi;
    let match: RegExpExecArray | null;
    while ((match = blockRegex.exec(bodyHtml)) !== null) {
      const tag = match[1]!.toLowerCase();
      const inner = match[2]!;
      if (tag === 'table') {
        const rows: Record<string, unknown>[] = [];
        const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
        let trMatch: RegExpExecArray | null;
        let rIdx = 0;
        while ((trMatch = trRegex.exec(inner)) !== null) {
          const cells: Record<string, unknown>[] = [];
          const cellRegex = /<(td|th)[^>]*>([\s\S]*?)<\/\1>/gi;
          let cellMatch: RegExpExecArray | null;
          while ((cellMatch = cellRegex.exec(trMatch[1]!)) !== null) {
            const cellText = cellMatch[2]!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            cells.push({
              type: cellMatch[1]!.toLowerCase() === 'th' || rIdx === 0 ? 'tableHeader' : 'tableCell',
              content: [
                cellText
                  ? { type: 'paragraph', content: [{ type: 'text', text: cellText }] }
                  : { type: 'paragraph' },
              ],
            });
          }
          if (cells.length > 0) rows.push({ type: 'tableRow', content: cells });
          rIdx++;
        }
        if (rows.length > 0) fallbackNodes.push({ type: 'table', content: rows });
      } else if (tag.startsWith('h')) {
        const txt = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (txt) {
          fallbackNodes.push({
            type: 'heading',
            attrs: { level: Math.min(3, Number(tag[1])) },
            content: [{ type: 'text', text: txt }],
          });
        }
      } else {
        const txt = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (txt) {
          fallbackNodes.push({
            type: tag === 'blockquote' ? 'blockquote' : 'paragraph',
            content:
              tag === 'blockquote'
                ? [{ type: 'paragraph', content: [{ type: 'text', text: txt }] }]
                : [{ type: 'text', text: txt }],
          });
        }
      }
    }
    if (fallbackNodes.length > 0) return fallbackNodes;
    const stripped = bodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return stripped
      ? [{ type: 'paragraph', content: [{ type: 'text', text: stripped }] }]
      : [{ type: 'paragraph' }];
  }

  const clean = DOMPurify.sanitize(html, { ADD_DATA_URI_TAGS: ['img'] });
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  if (inlineDataImages) {
    doc.body.querySelectorAll('img[src^="data:image/"]').forEach((img) => {
      const src = img.getAttribute('src') ?? '';
      const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/i.exec(src);
      if (m?.[1] && m[2]) {
        inlineDataImages.push({ mime: m[1].toLowerCase(), data: m[2].replace(/\s+/g, '') });
      }
    });
  }
  const nodes: Record<string, unknown>[] = [];

  const convertInline = (el: Node): Record<string, unknown>[] => {
    const out: Record<string, unknown>[] = [];
    el.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const txt = child.textContent ?? '';
        if (txt.length > 0) out.push({ type: 'text', text: txt });
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = (child as Element).tagName.toLowerCase();
        if (tag === 'br') {
          out.push({ type: 'hardBreak' });
          return;
        }
        const inner = convertInline(child);
        if (tag === 'strong' || tag === 'b') {
          out.push(...inner.map((n) => (n.type === 'text' ? { ...n, marks: [...((n.marks as unknown[]) ?? []), { type: 'bold' }] } : n)));
        } else if (tag === 'em' || tag === 'i') {
          out.push(...inner.map((n) => (n.type === 'text' ? { ...n, marks: [...((n.marks as unknown[]) ?? []), { type: 'italic' }] } : n)));
        } else if (tag === 'u') {
          out.push(...inner.map((n) => (n.type === 'text' ? { ...n, marks: [...((n.marks as unknown[]) ?? []), { type: 'underline' }] } : n)));
        } else if (tag === 'code') {
          out.push(...inner.map((n) => (n.type === 'text' ? { ...n, marks: [...((n.marks as unknown[]) ?? []), { type: 'code' }] } : n)));
        } else {
          out.push(...inner);
        }
      }
    });
    return out;
  };

  const BLOCK_TAGS = new Set([
    'div',
    'section',
    'article',
    'main',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'p',
    'ul',
    'ol',
    'blockquote',
    'pre',
    'table',
    'hr',
  ]);

  const walkBlock = (parent: Element) => {
    let inlineBuf: Record<string, unknown>[] = [];
    const flushInline = () => {
      const hasText = inlineBuf.some(
        (n) => (n.type === 'text' && String(n.text ?? '').trim().length > 0),
      );
      if (hasText) {
        nodes.push({ type: 'paragraph', content: inlineBuf });
      }
      inlineBuf = [];
    };

    parent.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const txt = child.textContent ?? '';
        if (txt.trim().length > 0) inlineBuf.push({ type: 'text', text: txt });
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();

      if (!BLOCK_TAGS.has(tag)) {
        inlineBuf.push(...convertInline(el));
        return;
      }

      flushInline();

      if (/^h[1-6]$/.test(tag)) {
        const lvl = Math.min(3, Number(tag[1]));
        const content = convertInline(el);
        if (content.length > 0) nodes.push({ type: 'heading', attrs: { level: lvl }, content });
      } else if (tag === 'p') {
        const content = convertInline(el);
        if (content.length > 0) nodes.push({ type: 'paragraph', content });
      } else if (tag === 'pre') {
        const txt = el.textContent ?? '';
        if (txt.trim()) {
          nodes.push({ type: 'codeBlock', content: [{ type: 'text', text: txt }] });
        }
      } else if (tag === 'hr') {
        nodes.push({ type: 'horizontalRule' });
      } else if (tag === 'ul' || tag === 'ol') {
        const items = Array.from(el.children)
          .filter((c) => c.tagName.toLowerCase() === 'li')
          .map((li) => {
            const content = convertInline(li);
            return {
              type: 'listItem',
              content: [content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' }],
            };
          });
        if (items.length > 0) {
          nodes.push({ type: tag === 'ul' ? 'bulletList' : 'orderedList', content: items });
        }
      } else if (tag === 'blockquote') {
        const content = convertInline(el);
        if (content.length > 0) {
          nodes.push({ type: 'blockquote', content: [{ type: 'paragraph', content }] });
        }
      } else if (tag === 'table') {
        const trEls = Array.from(el.querySelectorAll('tr'));
        const rows = trEls
          .map((tr, rIdx) => {
            const cells = Array.from(tr.children)
              .filter((c) => ['td', 'th'].includes(c.tagName.toLowerCase()))
              .map((cell) => {
                const isHeader = cell.tagName.toLowerCase() === 'th' || rIdx === 0;
                const cellContent = convertInline(cell);
                return {
                  type: isHeader ? 'tableHeader' : 'tableCell',
                  content: [
                    cellContent.length > 0
                      ? { type: 'paragraph', content: cellContent }
                      : { type: 'paragraph' },
                  ],
                };
              });
            return cells.length > 0 ? { type: 'tableRow', content: cells } : null;
          })
          .filter((r): r is NonNullable<typeof r> => r !== null);
        if (rows.length > 0) {
          nodes.push({ type: 'table', content: rows });
        }
      } else {
        // div / section / article / main: recurse so nested blocks & text are preserved
        walkBlock(el);
      }
    });

    flushInline();
  };

  walkBlock(doc.body);

  if (nodes.length === 0) {
    const text = (doc.body.textContent ?? '').trim();
    if (text) {
      for (const line of text.split(/\r?\n/).filter((l) => l.trim())) {
        nodes.push({ type: 'paragraph', content: [{ type: 'text', text: line.trim() }] });
      }
    }
  }

  return nodes.length > 0 ? nodes : [{ type: 'paragraph' }];
}

function extractReadableStringsFromOneBinary(bytes: Uint8Array): string[] {
  const results: string[] = [];
  // Scan UTF-16LE runs (OneNote .one stores page titles & text runs in UTF-16LE)
  const decoder16 = new TextDecoder('utf-16le', { fatal: false });
  const text16 = decoder16.decode(bytes);
  const matches16 = text16.match(/[\u0600-\u06FFa-zA-Z0-9][\u0600-\u06FFa-zA-Z0-9\s.,،؛:!?؟()\-\u200C]{4,}/g) ?? [];
  for (const m of matches16) {
    const clean = m.replace(/\s+/g, ' ').trim();
    if (clean.length >= 5 && !results.includes(clean)) {
      results.push(clean);
    }
  }
  return results.slice(0, 80);
}

export async function importOneNoteFile(
  fileName: string,
  bytes: Uint8Array,
  sectionId: string,
  deviceId: string,
  saveAsset: (
    data: Uint8Array,
    mimeType: string,
    optimizeImage: boolean,
  ) => Promise<{ hash: string; size: number; mimeType: string; width?: number; height?: number }>,
): Promise<ImportedOneNoteResult> {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const ts = nowIso();
  const warnings: string[] = [];
  const baseTitle = fileName.replace(/\.[^.]+$/, '') || 'یادداشت واردشده از OneNote';

  if (ext === 'one' || ext === 'onepkg') {
    const strings = extractReadableStringsFromOneBinary(bytes);
    if (strings.length === 0) {
      warnings.push('فایل باینری .one/.onepkg متن قابل استخراج ساده‌ای نداشت؛ پیشنهاد می‌شود از خروجی HTML/MHT وان‌نوت استفاده کنید.');
    }
    const contentNodes =
      strings.length > 0
        ? strings.map((s) => ({ type: 'paragraph', content: [{ type: 'text', text: s }] }))
        : [{ type: 'paragraph', content: [{ type: 'text', text: 'فایل OneNote وارد شد.' }] }];

    const page: Page = {
      id: createId(),
      sectionId,
      parentPageId: null,
      title: strings[0]?.slice(0, 60) || baseTitle,
      order: 0,
      tags: ['OneNote'],
      dueDate: null,
      reminderAt: null,
      completed: false,
      containers: [
        {
          id: createId(),
          x: 24,
          y: 16,
          width: 480,
          height: 44,
          zIndex: 1,
          dir: 'rtl',
          content: { type: 'doc', content: contentNodes },
        },
      ],
      canvasImages: [],
      inkStrokes: [],
      attachments: [],
      createdAt: ts,
      updatedAt: ts,
      revision: 1,
      deviceId,
      deleted: false,
      deletedAt: null,
    };
    return { pages: [page], embeddedImages: [], warnings };
  }

  // HTML / MHT / HTM / MHTML / TXT / MD
  const rawText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const { html, base64Parts } =
    ext === 'mht' || ext === 'mhtml'
      ? extractMhtHtml(rawText)
      : { html: rawText, base64Parts: new Map() };

  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const pageTitle = titleMatch?.[1]?.trim() || baseTitle;
  const inlineDataImages: Array<{ mime: string; data: string }> = [];
  const tipTapNodes = htmlStringToTipTapNodes(html, inlineDataImages);

  const attachments: AttachmentRef[] = [];
  const canvasImages: CanvasImage[] = [];

  // Extract inline base64 images or MHT image parts
  const allImageParts = [...Array.from(base64Parts.values()), ...inlineDataImages];
  let imgY = 180;
  for (const part of allImageParts) {
    try {
      const bin = atob(part.data);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const saved = await saveAsset(arr, part.mime, true);
      const imgExt = saved.mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
      attachments.push({
        hash: saved.hash,
        name: `onenote-image-${attachments.length + 1}.${imgExt}`,
        mimeType: saved.mimeType,
        size: saved.size,
        width: saved.width,
        height: saved.height,
      });
      canvasImages.push({
        id: createId(),
        hash: saved.hash,
        name: `تصویر ${canvasImages.length + 1}`,
        mimeType: saved.mimeType,
        x: 24,
        y: imgY,
        width: Math.min(380, saved.width ?? 280),
        height: 200,
        zIndex: canvasImages.length + 2,
      });
      imgY += 220;
    } catch {
      // skip invalid image part
    }
  }

  const container: NoteContainer = {
    id: createId(),
    x: 24,
    y: 16,
    width: 520,
    height: 44,
    zIndex: 1,
    dir: 'rtl',
    content: { type: 'doc', content: tipTapNodes },
  };

  const page: Page = {
    id: createId(),
    sectionId,
    parentPageId: null,
    title: pageTitle,
    order: 0,
    tags: ['OneNote'],
    dueDate: null,
    reminderAt: null,
    completed: false,
    containers: [container],
    canvasImages,
    inkStrokes: [],
    attachments,
    createdAt: ts,
    updatedAt: ts,
    revision: 1,
    deviceId,
    deleted: false,
    deletedAt: null,
  };

  return { pages: [page], embeddedImages: [], warnings };
}
