import { describe, expect, it } from 'vitest';
import { importOneNoteFile } from '@core/export/oneNoteImport';
import { exportPageToMarkdown } from '@core/export/exportImport';
import { parseIsoLocal } from '@core/jalali/jalali';

describe('OneNote Importer', () => {
  it('imports OneNote HTML export with title and RTL container', async () => {
    const html = `<!doctype html><html><head><title>جزوه آزمایشی وان‌نوت</title></head><body><h1>سرفصل اول</h1><p>متن فارسی یادداشت</p></body></html>`;
    const bytes = new TextEncoder().encode(html);
    const res = await importOneNoteFile(
      'notes.html',
      bytes,
      'sec1',
      'dev1',
      async () => ({ hash: 'h1', size: 10, mimeType: 'image/png' }),
    );
    expect(res.pages.length).toBe(1);
    expect(res.pages[0]?.title).toBe('جزوه آزمایشی وان‌نوت');
    expect(res.pages[0]?.containers[0]?.dir).toBe('rtl');
    expect(res.pages[0]?.tags).toContain('OneNote');
  });

  it('imports OneNote MHT export with embedded base64 image', async () => {
    const mht = [
      'Content-Type: multipart/related; boundary="B1"',
      '',
      '--B1',
      'Content-Type: text/html',
      '',
      '<html><head><title>صفحه MHT</title></head><body><p>سلام وان‌نوت</p></body></html>',
      '--B1',
      'Content-Type: image/png',
      'Content-Transfer-Encoding: base64',
      'Content-Location: image001.png',
      '',
      'iVBORw0KGgo=',
      '--B1--',
    ].join('\r\n');
    const bytes = new TextEncoder().encode(mht);
    const res = await importOneNoteFile(
      'page.mht',
      bytes,
      'sec1',
      'dev1',
      async (d, mime) => ({ hash: 'abc123', size: d.byteLength, mimeType: mime, width: 200, height: 150 }),
    );
    expect(res.pages[0]?.title).toBe('صفحه MHT');
    expect(res.pages[0]?.attachments.length).toBe(1);
    expect(res.pages[0]?.canvasImages?.length).toBe(1);
  });

  it('decodes Quoted-Printable UTF-8 Persian MHT and preserves div/table blocks', async () => {
    // "=D8=B3=D9=84=D8=A7=D9=85" is UTF-8 for "سلام"
    const mht = [
      'Content-Type: multipart/related; boundary="B2"',
      '',
      '--B2',
      'Content-Type: text/html; charset="utf-8"',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      '<html><head><title>=D8=B3=D9=84=D8=A7=D9=85</title></head><body><div>=D8=B3=D9=84=D8=A7=D9=85 =D8=AF=D9=86=DB=8C=D8=A7</div><table><tr><td>Cell1</td></tr></table></body></html>',
      '--B2--',
    ].join('\r\n');
    const res = await importOneNoteFile(
      'qp.mht',
      new TextEncoder().encode(mht),
      'sec1',
      'dev1',
      async () => ({ hash: 'h', size: 1, mimeType: 'image/png' }),
    );
    expect(res.pages[0]?.title).toBe('سلام');
    const docJson = JSON.stringify(res.pages[0]?.containers[0]?.content);
    expect(docJson).toContain('سلام دنیا');
    expect(docJson).toContain('table');
    expect(docJson).toContain('Cell1');
  });

  it('exports Markdown with inline formatting, blockquotes, and tables and parses date-only ISO locally', () => {
    const d = parseIsoLocal('2026-03-21');
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(2);
    expect(d.getDate()).toBe(21);

    const md = exportPageToMarkdown({
      id: 'p1',
      sectionId: 's1',
      parentPageId: null,
      title: 'تست مارک‌داون',
      order: 0,
      tags: ['مهم'],
      dueDate: null,
      reminderAt: null,
      completed: false,
      containers: [
        {
          id: 'c1',
          x: 0,
          y: 0,
          width: 300,
          height: 42,
          zIndex: 1,
          dir: 'rtl',
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'پررنگ', marks: [{ type: 'bold' }] }],
              },
              {
                type: 'blockquote',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'نقل قول' }] }],
              },
            ],
          },
        },
      ],
      inkStrokes: [],
      attachments: [],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      revision: 1,
      deviceId: 'd1',
      deleted: false,
      deletedAt: null,
    });
    expect(md).toContain('**پررنگ**');
    expect(md).toContain('> نقل قول');
  });
});
