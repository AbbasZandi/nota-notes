import { describe, expect, it } from 'vitest';
import {
  exportBackupBundleAsync,
  parseAndVerifyBackupJsonAsync,
  parseBackupJson,
} from '@core/export/exportImport';
import type { Notebook, Page, Section } from '@core/models/types';

function makeFixture() {
  const now = '2026-06-01T10:00:00.000Z';
  const notebooks: Notebook[] = [
    {
      id: 'nb-1',
      title: 'دفترچه اصلی',
      color: '#7719AA',
      order: 0,
      createdAt: now,
      updatedAt: now,
      revision: 1,
      deviceId: 'test-device',
      deleted: false,
      deletedAt: null,
    },
  ];
  const sections: Section[] = [
    {
      id: 'sec-1',
      notebookId: 'nb-1',
      sectionGroupId: null,
      title: 'بخش اول',
      color: '#0078D4',
      order: 0,
      createdAt: now,
      updatedAt: now,
      revision: 1,
      deviceId: 'test-device',
      deleted: false,
      deletedAt: null,
    },
  ];
  const pages: Page[] = [
    {
      id: 'page-1',
      sectionId: 'sec-1',
      parentPageId: null,
      title: 'یادداشت مهم',
      order: 0,
      tags: ['کار'],
      completed: false,
      dueDate: null,
      reminderAt: null,
      pageColor: null,
      ruleLines: 'none',
      containers: [],
      canvasImages: [],
      inkStrokes: [],
      attachments: [],
      createdAt: now,
      updatedAt: now,
      revision: 1,
      deviceId: 'test-device',
      deleted: false,
      deletedAt: null,
    },
  ];
  return { notebooks, sections, pages };
}

describe('Backup v2 Integrity & Backward Compatibility', () => {
  it('exports v2 bundle with SHA-256 checksum and verifies cleanly', async () => {
    const { notebooks, sections, pages } = makeFixture();
    const json = await exportBackupBundleAsync({
      notebooks,
      sectionGroups: [],
      sections,
      pages,
      meetings: [],
      tasks: [
        {
          id: 't-1',
          title: 'انجام تست بکاپ',
          description: '',
          completed: false,
          priority: 'high',
          dueDate: null,
          completedAt: null,
          history: [],
          createdAt: '2026-06-01T10:00:00.000Z',
          updatedAt: '2026-06-01T10:00:00.000Z',
        },
      ],
      inkSamples: [],
      settings: { theme: 'dark', defaultFontSize: '16px' },
      assets: [],
    });

    const verified = await parseAndVerifyBackupJsonAsync(json);
    expect(verified.schemaVersion).toBe(2);
    expect(verified.checksum).toBeTruthy();
    expect(verified.counts?.pages).toBe(1);
    expect(verified.tasks).toHaveLength(1);
    expect(verified.settings?.theme).toBe('dark');
  });

  it('rejects a v2 backup whose contents were tampered with', async () => {
    const { notebooks, sections, pages } = makeFixture();
    const json = await exportBackupBundleAsync({
      notebooks,
      sectionGroups: [],
      sections,
      pages,
      meetings: [],
      tasks: [],
      inkSamples: [],
      assets: [],
    });
    const tampered = json.replace('یادداشت مهم', 'یادداشت دستکاری‌شده');
    await expect(parseAndVerifyBackupJsonAsync(tampered)).rejects.toThrow(/SHA-256|یکپارچگی/);
  });

  it('rejects a backup whose record counts do not match', async () => {
    const { notebooks, sections, pages } = makeFixture();
    const json = await exportBackupBundleAsync({
      notebooks,
      sectionGroups: [],
      sections,
      pages,
      meetings: [],
      tasks: [],
      inkSamples: [],
      assets: [],
    });
    const parsed = JSON.parse(json) as { pages: Page[] };
    parsed.pages = [];
    await expect(parseAndVerifyBackupJsonAsync(JSON.stringify(parsed))).rejects.toThrow(/تعداد رکورد/);
  });

  it('remains backward compatible with schemaVersion 1 backups', async () => {
    const { notebooks, sections, pages } = makeFixture();
    const v1 = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      notebooks,
      sectionGroups: [],
      sections,
      pages,
    });
    const parsed = parseBackupJson(v1);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.pages).toHaveLength(1);
    const verified = await parseAndVerifyBackupJsonAsync(v1);
    expect(verified.pages[0]?.title).toBe('یادداشت مهم');
  });
});
