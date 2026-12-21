import { describe, expect, it } from 'vitest';
import { decryptPayload, encryptPayload } from '@core/crypto/e2ee';
import { MockSyncProvider } from '@core/sync/SyncProvider';
import { SyncEngine } from '@core/sync/SyncEngine';
import type { Notebook, Page, Section, SyncOutboxItem } from '@core/models/types';

describe('E2EE Encryption & SyncEngine Conflict Handling', () => {
  it('encrypts and decrypts payload with AES-GCM + PBKDF2', async () => {
    const secret = 'رمز-قوی-۱۳۴۵';
    const plain = JSON.stringify({ title: 'یادداشت محرمانه', text: 'سلام دنیا' });
    const encrypted = await encryptPayload(plain, secret);
    expect(encrypted).not.toContain('یادداشت محرمانه');
    const decrypted = await decryptPayload(encrypted, secret);
    expect(decrypted).toBe(plain);
    await expect(decryptPayload(encrypted, 'wrong-pass')).rejects.toThrow();
  });

  it('syncs two devices via MockSyncProvider and preserves conflict copies without data loss', async () => {
    const cloud = new MockSyncProvider();

    const createDeviceEnv = (deviceId: string, initialPages: Page[]) => {
      const notebooks: Notebook[] = [
        {
          id: 'nb1',
          title: 'دفترچه',
          color: '#7c3aed',
          order: 0,
          createdAt: '2026-12-01T10:00:00Z',
          updatedAt: '2026-12-01T10:00:00Z',
          revision: 1,
          deviceId,
          deleted: false,
          deletedAt: null,
        },
      ];
      const sections: Section[] = [
        {
          id: 'sec1',
          notebookId: 'nb1',
          sectionGroupId: null,
          title: 'بخش',
          color: '#7c3aed',
          order: 0,
          createdAt: '2026-12-01T10:00:00Z',
          updatedAt: '2026-12-01T10:00:00Z',
          revision: 1,
          deviceId,
          deleted: false,
          deletedAt: null,
        },
      ];
      let pages = [...initialPages];
      const outbox = new Map<string, SyncOutboxItem>();
      let cursor: string | null = null;

      const engine = new SyncEngine(cloud, {
        deviceId,
        e2eePassphrase: null,
        getLocalState: () => ({ notebooks, sectionGroups: [], sections, pages }),
        applyRemote: async (data) => {
          if (data.pages) {
            const map = new Map(pages.map((p) => [p.id, p]));
            for (const p of data.pages) map.set(p.id, p);
            pages = Array.from(map.values());
          }
        },
        readAsset: async () => null,
        saveAsset: async () => {},
        getOutbox: async () => Array.from(outbox.values()),
        upsertOutbox: async (item) => {
          outbox.set(item.id, item);
        },
        deleteOutbox: async (id) => {
          outbox.delete(id);
        },
        getCursor: async () => cursor,
        setCursor: async (c) => {
          cursor = c;
        },
      });

      return {
        engine,
        outbox,
        getPages: () => pages,
      };
    };

    const pageDevA: Page = {
      id: 'p1',
      sectionId: 'sec1',
      parentPageId: null,
      title: 'نسخه دستگاه اول (قدیمی‌تر)',
      order: 0,
      tags: [],
      dueDate: null,
      reminderAt: null,
      completed: false,
      containers: [],
      inkStrokes: [],
      attachments: [],
      createdAt: '2026-12-07T08:00:00Z',
      updatedAt: '2026-12-07T09:00:00Z',
      revision: 2,
      deviceId: 'device-A',
      deleted: false,
      deletedAt: null,
    };

    const pageDevB: Page = {
      ...pageDevA,
      title: 'نسخه دستگاه دوم (جدیدتر)',
      updatedAt: '2026-12-07T10:00:00Z',
      revision: 3,
      deviceId: 'device-B',
    };

    const devA = createDeviceEnv('device-A', [pageDevA]);
    const devB = createDeviceEnv('device-B', [pageDevB]);

    // Device B pushes first
    await devB.outbox.set('page:p1', {
      id: 'page:p1',
      entityType: 'page',
      entityId: 'p1',
      operation: 'upsert',
      updatedAt: '2026-12-07T10:00:00Z',
      attempts: 0,
      nextRetryAt: new Date(Date.now() - 1000).toISOString(),
      lastError: null,
    });
    const repB = await devB.engine.syncOnce();
    expect(repB.uploadedPages).toBe(1);

    // Device A also has local pending edit -> conflict!
    await devA.outbox.set('page:p1', {
      id: 'page:p1',
      entityType: 'page',
      entityId: 'p1',
      operation: 'upsert',
      updatedAt: '2026-12-07T09:00:00Z',
      attempts: 0,
      nextRetryAt: new Date(Date.now() - 1000).toISOString(),
      lastError: null,
    });
    const repA = await devA.engine.syncOnce();
    expect(repA.conflictsCreated).toBe(1);

    const pagesOnA = devA.getPages();
    expect(pagesOnA.length).toBe(2);
    expect(pagesOnA.find((p) => p.id === 'p1')?.title).toBe('نسخه دستگاه دوم (جدیدتر)');
    expect(pagesOnA.some((p) => p.title.includes('کپی تعارض'))).toBe(true);
  });

  it('does NOT create conflict copies for normal sequential edits across devices', async () => {
    const cloud = new MockSyncProvider();

    const makeEnv = (deviceId: string, initialPages: Page[]) => {
      const notebooks: Notebook[] = [
        {
          id: 'nb1',
          title: 'دفترچه',
          color: '#7c3aed',
          order: 0,
          createdAt: '2026-12-01T10:00:00Z',
          updatedAt: '2026-12-01T10:00:00Z',
          revision: 1,
          deviceId,
          deleted: false,
          deletedAt: null,
        },
      ];
      const sections: Section[] = [
        {
          id: 'sec1',
          notebookId: 'nb1',
          sectionGroupId: null,
          title: 'بخش',
          color: '#7c3aed',
          order: 0,
          createdAt: '2026-12-01T10:00:00Z',
          updatedAt: '2026-12-01T10:00:00Z',
          revision: 1,
          deviceId,
          deleted: false,
          deletedAt: null,
        },
      ];
      let pages = [...initialPages];
      const outbox = new Map<string, SyncOutboxItem>();
      let cursor: string | null = null;

      const engine = new SyncEngine(cloud, {
        deviceId,
        e2eePassphrase: null,
        getLocalState: () => ({ notebooks, sectionGroups: [], sections, pages }),
        applyRemote: async (data) => {
          if (data.pages) {
            const map = new Map(pages.map((p) => [p.id, p]));
            for (const p of data.pages) map.set(p.id, p);
            pages = Array.from(map.values());
          }
        },
        readAsset: async () => null,
        saveAsset: async () => {},
        getOutbox: async () => Array.from(outbox.values()),
        upsertOutbox: async (item) => {
          outbox.set(item.id, item);
        },
        deleteOutbox: async (id) => {
          outbox.delete(id);
        },
        getCursor: async () => cursor,
        setCursor: async (c) => {
          cursor = c;
        },
      });

      return {
        engine,
        outbox,
        getPages: () => pages,
        setPage: (p: Page) => {
          const idx = pages.findIndex((x) => x.id === p.id);
          if (idx >= 0) pages[idx] = p;
          else pages.push(p);
          outbox.set(`page:${p.id}`, {
            id: `page:${p.id}`,
            entityType: 'page',
            entityId: p.id,
            operation: 'upsert',
            updatedAt: p.updatedAt,
            attempts: 0,
            nextRetryAt: new Date(Date.now() - 1000).toISOString(),
            lastError: null,
          });
        },
      };
    };

    const initialWinPage: Page = {
      id: 'p-seq',
      sectionId: 'sec1',
      parentPageId: null,
      title: 'یادداشت اول',
      order: 0,
      tags: [],
      dueDate: null,
      reminderAt: null,
      completed: false,
      containers: [],
      inkStrokes: [],
      attachments: [],
      createdAt: '2026-12-21T10:00:00Z',
      updatedAt: '2026-12-21T10:00:00Z',
      revision: 2,
      deviceId: 'win',
      deleted: false,
      deletedAt: null,
    };

    // Windows has pre-existing note (not even in outbox!) -> first sync MUST seed it!
    const win = makeEnv('win', [initialWinPage]);
    const phone = makeEnv('phone', []);

    const winSeed = await win.engine.syncOnce();
    expect(winSeed.uploadedPages).toBe(1);
    expect(winSeed.conflictsCreated).toBe(0);

    // Phone pulls it cleanly
    const phonePull = await phone.engine.syncOnce();
    expect(phonePull.downloadedPages).toBe(1);
    expect(phonePull.conflictsCreated).toBe(0);
    expect(phone.getPages()[0]?.title).toBe('یادداشت اول');

    // Phone edits sequentially ON TOP of rev=2 -> rev=3
    phone.setPage({
      ...phone.getPages()[0]!,
      title: 'ویرایش‌شده در گوشی',
      updatedAt: '2026-12-21T10:01:00Z',
      revision: 3,
      deviceId: 'phone',
    });
    const phonePush = await phone.engine.syncOnce();
    expect(phonePush.conflictsCreated).toBe(0);
    expect(phonePush.uploadedPages).toBe(1);

    // Windows pulls rev=3 with ZERO conflict copies
    const winPull = await win.engine.syncOnce();
    expect(winPull.conflictsCreated).toBe(0);
    expect(winPull.downloadedPages).toBe(1);
    expect(win.getPages().length).toBe(1);
    expect(win.getPages()[0]?.title).toBe('ویرایش‌شده در گوشی');

    // Windows edits rev=3 -> rev=4 (even if phone clock was 10s ahead!)
    win.setPage({
      ...win.getPages()[0]!,
      title: 'ویرایش بعدی در ویندوز',
      updatedAt: '2026-12-21T10:00:55Z',
      revision: 4,
      deviceId: 'win',
    });
    const winPush2 = await win.engine.syncOnce();
    expect(winPush2.conflictsCreated).toBe(0);
    expect(winPush2.uploadedPages).toBe(1);

    // Phone pulls rev=4 cleanly despite minor clock skew!
    const phonePull2 = await phone.engine.syncOnce();
    expect(phonePull2.conflictsCreated).toBe(0);
    expect(phone.getPages().length).toBe(1);
    expect(phone.getPages()[0]?.title).toBe('ویرایش بعدی در ویندوز');
  });

  it('skips uploading untouched duplicate default welcome page from a fresh second device', async () => {
    const cloud = new MockSyncProvider();
    const makeEnv = (deviceId: string, initialPages: Page[]) => {
      const notebooks: Notebook[] = [];
      const sections: Section[] = [];
      let pages = [...initialPages];
      const outbox = new Map<string, SyncOutboxItem>();
      let cursor: string | null = null;
      return {
        engine: new SyncEngine(cloud, {
          deviceId,
          e2eePassphrase: null,
          getLocalState: () => ({ notebooks, sectionGroups: [], sections, pages }),
          applyRemote: async (data) => {
            if (data.pages) {
              const map = new Map(pages.map((p) => [p.id, p]));
              for (const p of data.pages) map.set(p.id, p);
              pages = Array.from(map.values());
            }
          },
          readAsset: async () => null,
          saveAsset: async () => {},
          getOutbox: async () => Array.from(outbox.values()),
          upsertOutbox: async (item) => {
            outbox.set(item.id, item);
          },
          deleteOutbox: async (id) => {
            outbox.delete(id);
          },
          getCursor: async () => cursor,
          setCursor: async (c) => {
            cursor = c;
          },
        }),
        outbox,
        getPages: () => pages,
      };
    };

    const win = makeEnv('win', [
      {
        id: 'win-real-1',
        sectionId: 'sec1',
        parentPageId: null,
        title: 'یادداشت واقعی ویندوز',
        order: 0,
        tags: [],
        dueDate: null,
        reminderAt: null,
        completed: false,
        containers: [],
        inkStrokes: [],
        attachments: [],
        createdAt: '2026-12-21T08:00:00Z',
        updatedAt: '2026-12-21T08:00:00Z',
        revision: 2,
        deviceId: 'win',
        deleted: false,
        deletedAt: null,
      },
    ]);
    await win.engine.syncOnce();

    const phone = makeEnv('phone', [
      {
        id: 'phone-welcome',
        sectionId: 'sec-phone',
        parentPageId: null,
        title: 'خوش آمدید به نوتا',
        order: 0,
        tags: ['مهم'],
        dueDate: null,
        reminderAt: null,
        completed: false,
        containers: [],
        inkStrokes: [],
        attachments: [],
        createdAt: '2026-12-21T09:00:00Z',
        updatedAt: '2026-12-21T09:00:00Z',
        revision: 1,
        deviceId: 'phone',
        deleted: false,
        deletedAt: null,
      },
    ]);
    phone.outbox.set('page:phone-welcome', {
      id: 'page:phone-welcome',
      entityType: 'page',
      entityId: 'phone-welcome',
      operation: 'upsert',
      updatedAt: '2026-12-21T09:00:00Z',
      attempts: 0,
      nextRetryAt: new Date(Date.now() - 1000).toISOString(),
      lastError: null,
    });

    const phoneRep = await phone.engine.syncOnce();
    expect(phoneRep.downloadedPages).toBe(1);
    expect(phoneRep.uploadedPages).toBe(0);
    expect(phoneRep.conflictsCreated).toBe(0);
  });

  it('prevents false conflict copies under 60s clock skew and transient empty canvas blocks', async () => {
    const cloud = new MockSyncProvider();
    const makeEnv = (deviceId: string, initialPages: Page[]) => {
      let pages = [...initialPages];
      const outbox = new Map<string, SyncOutboxItem>();
      let cursor: string | null = null;
      return {
        engine: new SyncEngine(cloud, {
          deviceId,
          e2eePassphrase: null,
          getLocalState: () => ({ notebooks: [], sectionGroups: [], sections: [], pages }),
          applyRemote: async (data) => {
            if (data.pages) {
              const map = new Map(pages.map((p) => [p.id, p]));
              for (const p of data.pages) map.set(p.id, p);
              pages = Array.from(map.values());
            }
          },
          markPagesSynced: async (synced) => {
            const byId = new Map(synced.map((s) => [s.id, s]));
            pages = pages.map((p) => {
              const info = byId.get(p.id);
              return info ? { ...p, baseRevision: info.revision, baseDeviceId: info.deviceId } : p;
            });
          },
          readAsset: async () => null,
          saveAsset: async () => {},
          getOutbox: async () => Array.from(outbox.values()),
          upsertOutbox: async (item) => {
            outbox.set(item.id, item);
          },
          deleteOutbox: async (id) => {
            outbox.delete(id);
          },
          getCursor: async () => cursor,
          setCursor: async (c) => {
            cursor = c;
          },
        }),
        outbox,
        getPages: () => pages,
        setPage: (p: Page) => {
          pages = pages.map((x) => (x.id === p.id ? p : x));
          outbox.set(`page:${p.id}`, {
            id: `page:${p.id}`,
            entityType: 'page',
            entityId: p.id,
            operation: 'upsert',
            updatedAt: p.updatedAt,
            attempts: 0,
            nextRetryAt: new Date(Date.now() - 1000).toISOString(),
            lastError: null,
          });
        },
      };
    };

    const win = makeEnv('win', [
      {
        id: 'p-skew',
        sectionId: 'sec1',
        parentPageId: null,
        title: 'یادداشت ساعت نامیزان',
        order: 0,
        tags: [],
        dueDate: null,
        reminderAt: null,
        completed: false,
        containers: [
          {
            id: 'c1',
            x: 24,
            y: 20,
            width: 360,
            height: 40,
            zIndex: 1,
            dir: 'rtl',
            content: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'متن اول' }] }],
            },
          },
        ],
        inkStrokes: [],
        attachments: [],
        createdAt: '2026-12-21T12:00:00Z',
        updatedAt: '2026-12-21T12:05:00Z',
        revision: 5,
        deviceId: 'win',
        deleted: false,
        deletedAt: null,
      },
    ]);
    const phone = makeEnv('phone', []);

    await win.engine.syncOnce();
    await phone.engine.syncOnce();

    // 1) Phone clicks empty canvas adding a blank container without real text -> identical meaningful content!
    const pulled = phone.getPages()[0]!;
    phone.setPage({
      ...pulled,
      containers: [
        ...pulled.containers,
        {
          id: 'empty-caret-1',
          x: 100,
          y: 200,
          width: 360,
          height: 28,
          zIndex: 2,
          dir: 'rtl',
          content: { type: 'doc', content: [{ type: 'paragraph' }] },
        },
      ],
      updatedAt: '2026-12-21T12:04:00Z',
      revision: 6,
      deviceId: 'phone',
    });
    const rEmptyClick = await phone.engine.syncOnce();
    expect(rEmptyClick.conflictsCreated).toBe(0);

    // 2) Phone edits real text sequentially, even though phone's clock (12:04:10Z) is 50s BEHIND win (12:05:00Z)!
    const afterClick = phone.getPages()[0]!;
    phone.setPage({
      ...afterClick,
      title: 'ویرایش واقعی با ساعت عقب‌تر',
      updatedAt: '2026-12-21T12:04:10Z',
      revision: 6,
      deviceId: 'phone',
    });
    const rSkewPush = await phone.engine.syncOnce();
    expect(rSkewPush.conflictsCreated).toBe(0);
    expect(rSkewPush.uploadedPages).toBe(1);

    const rWinPull = await win.engine.syncOnce();
    expect(rWinPull.conflictsCreated).toBe(0);
    expect(win.getPages().length).toBe(1);
    expect(win.getPages()[0]?.title).toBe('ویرایش واقعی با ساعت عقب‌تر');
  });
});
