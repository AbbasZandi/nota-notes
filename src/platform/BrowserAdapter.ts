import { openDB, type IDBPDatabase } from 'idb';
import type {
  DesktopIntegrationPort,
  DialogsPort,
  FileSystemPort,
  NotificationSendOptions,
  NotificationsPort,
  OAuthLoopbackPort,
  PlatformAdapter,
  SearchHit,
  SecureStorePort,
  StoragePort,
  WindowControlsPort,
} from './PlatformAdapter';

const DB_NAME = 'yadnameh_browser_db';
const DB_VERSION = 1;

interface FtsDoc {
  pageId: string;
  sectionId: string;
  notebookId: string;
  titleNormalized: string;
  bodyNormalized: string;
  tags: string[];
  updatedAt: string;
  deleted: boolean;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

let sharedDbPromise: Promise<IDBPDatabase> | null = null;

function getBrowserDb(): Promise<IDBPDatabase> {
  if (!sharedDbPromise) {
    sharedDbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (!db.objectStoreNames.contains('items')) db.createObjectStore('items');
        if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets');
        if (!db.objectStoreNames.contains('fts')) db.createObjectStore('fts');
      },
    });
  }
  return sharedDbPromise;
}

class BrowserStoragePort implements StoragePort {
  private getDb(): Promise<IDBPDatabase> {
    return getBrowserDb();
  }

  async init(): Promise<void> {
    await this.getDb();
  }

  async getMeta(key: string): Promise<string | null> {
    const db = await this.getDb();
    const val = await db.get('meta', key);
    return typeof val === 'string' ? val : null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    const db = await this.getDb();
    await db.put('meta', value, key);
  }

  async getAllItems<T>(collection: string): Promise<T[]> {
    const db = await this.getDb();
    const tx = db.transaction('items', 'readonly');
    const store = tx.objectStore('items');
    const keys = await store.getAllKeys();
    const prefix = `${collection}:`;
    const results: T[] = [];
    for (const k of keys) {
      if (typeof k === 'string' && k.startsWith(prefix)) {
        const item = await store.get(k);
        if (item !== undefined) results.push(item as T);
      }
    }
    await tx.done;
    return results;
  }

  async getItem<T>(collection: string, id: string): Promise<T | null> {
    const db = await this.getDb();
    const val = await db.get('items', `${collection}:${id}`);
    return (val as T | undefined) ?? null;
  }

  async upsertItem<T extends { id: string }>(collection: string, item: T): Promise<void> {
    const db = await this.getDb();
    await db.put('items', item, `${collection}:${item.id}`);
  }

  async deleteItem(collection: string, id: string): Promise<void> {
    const db = await this.getDb();
    await db.delete('items', `${collection}:${id}`);
  }

  async replaceCollection<T extends { id: string }>(collection: string, items: T[]): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction('items', 'readwrite');
    const store = tx.objectStore('items');
    const keys = await store.getAllKeys();
    const prefix = `${collection}:`;
    for (const k of keys) {
      if (typeof k === 'string' && k.startsWith(prefix)) {
        await store.delete(k);
      }
    }
    for (const item of items) {
      await store.put(item, `${prefix}${item.id}`);
    }
    await tx.done;
  }

  async checkpoint(): Promise<void> {
    // IndexedDB commits per transaction automatically
  }

  async indexPageFts(
    pageId: string,
    sectionId: string,
    notebookId: string,
    titleNormalized: string,
    bodyNormalized: string,
    tags: string[],
    updatedAt: string,
    deleted: boolean,
  ): Promise<void> {
    const db = await this.getDb();
    const doc: FtsDoc = {
      pageId,
      sectionId,
      notebookId,
      titleNormalized,
      bodyNormalized,
      tags,
      updatedAt,
      deleted,
    };
    await db.put('fts', doc, pageId);
  }

  async deletePageFts(pageId: string): Promise<void> {
    const db = await this.getDb();
    await db.delete('fts', pageId);
  }

  async searchFts(
    queryNormalized: string,
    options?: { tag?: string; fromIso?: string; toIso?: string; limit?: number },
  ): Promise<SearchHit[]> {
    const db = await this.getDb();
    const docs = (await db.getAll('fts')) as FtsDoc[];
    const terms = queryNormalized
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const hits: SearchHit[] = [];

    for (const doc of docs) {
      if (doc.deleted) continue;
      if (options?.tag && !doc.tags.includes(options.tag)) continue;
      if (options?.fromIso && doc.updatedAt < options.fromIso) continue;
      if (options?.toIso && doc.updatedAt > options.toIso) continue;

      const haystack = `${doc.titleNormalized} ${doc.bodyNormalized}`;
      const matched = terms.length === 0 || terms.every((term) => haystack.includes(term));
      if (!matched) continue;

      const idx = terms.length > 0 ? doc.bodyNormalized.indexOf(terms[0] ?? '') : 0;
      const start = Math.max(0, idx - 30);
      const snippet = doc.bodyNormalized.slice(start, start + 110);

      hits.push({
        pageId: doc.pageId,
        sectionId: doc.sectionId,
        notebookId: doc.notebookId,
        title: doc.titleNormalized || 'بدون عنوان',
        snippet,
        updatedAt: doc.updatedAt,
        tags: doc.tags,
      });
    }

    hits.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return hits.slice(0, options?.limit ?? 50);
  }
}

class BrowserFileSystemPort implements FileSystemPort {
  private urlCache = new Map<string, string>();

  private getDb(): Promise<IDBPDatabase> {
    return getBrowserDb();
  }

  async saveAsset(bytes: Uint8Array, mimeType: string): Promise<{
    hash: string;
    size: number;
    mimeType: string;
  }> {
    const hash = await sha256Hex(bytes);
    const db = await this.getDb();
    await db.put('assets', { bytes, mimeType }, hash);
    return { hash, size: bytes.byteLength, mimeType };
  }

  async readAsset(hash: string): Promise<Uint8Array | null> {
    const db = await this.getDb();
    const record = (await db.get('assets', hash)) as { bytes: Uint8Array; mimeType: string } | undefined;
    return record?.bytes ?? null;
  }

  async getAssetUrl(hash: string, mimeType: string): Promise<string | null> {
    const cached = this.urlCache.get(hash);
    if (cached) return cached;
    const bytes = await this.readAsset(hash);
    if (!bytes) return null;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const url = URL.createObjectURL(new Blob([copy.buffer], { type: mimeType }));
    this.urlCache.set(hash, url);
    return url;
  }

  async deleteAsset(hash: string): Promise<void> {
    const cached = this.urlCache.get(hash);
    if (cached) {
      URL.revokeObjectURL(cached);
      this.urlCache.delete(hash);
    }
    const db = await this.getDb();
    await db.delete('assets', hash);
  }
}

class BrowserSecureStorePort implements SecureStorePort {
  private prefix = 'yadnameh_browser_secret_';

  async getSecret(account: string): Promise<string | null> {
    return localStorage.getItem(this.prefix + account);
  }

  async setSecret(account: string, secret: string): Promise<void> {
    localStorage.setItem(this.prefix + account, secret);
  }

  async deleteSecret(account: string): Promise<void> {
    localStorage.removeItem(this.prefix + account);
  }
}

export class BrowserAdapter implements PlatformAdapter {
  readonly kind = 'browser' as const;
  storage: StoragePort = new BrowserStoragePort();
  fileSystem: FileSystemPort = new BrowserFileSystemPort();
  secureStore: SecureStorePort = new BrowserSecureStorePort();

  async openExternalUrl(url: string): Promise<void> {
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  oauthLoopback: OAuthLoopbackPort = {
    async startAndWait(): Promise<{ code: string; state?: string; redirectUri: string }> {
      throw new Error('OAuth loopback فقط در نسخه دسکتاپ Tauri پشتیبانی می‌شود.');
    },
  };

  notifications: NotificationsPort = {
    async requestPermission(): Promise<boolean> {
      if (typeof Notification === 'undefined') return false;
      if (Notification.permission === 'granted') return true;
      if (Notification.permission === 'denied') return false;
      try {
        const res = await Notification.requestPermission();
        return res === 'granted';
      } catch {
        return false;
      }
    },
    async send(title: string, body: string, options?: NotificationSendOptions): Promise<void> {
      if (typeof Notification === 'undefined') return;
      const granted =
        Notification.permission === 'granted'
          ? true
          : Notification.permission === 'default'
            ? await this.requestPermission()
            : false;
      if (!granted) return;

      const notifOpts: NotificationOptions = {
        body,
        silent: options?.sound === false,
        tag: options?.tag ?? `yadnameh-${Date.now()}`,
      };

      // Android mobile browsers/PWAs require ServiceWorkerRegistration.showNotification
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && typeof reg.showNotification === 'function') {
            await reg.showNotification(title, notifOpts);
            return;
          }
        } catch {
          // Fall back to standard Notification constructor on desktop browsers
        }
      }

      try {
        new Notification(title, notifOpts);
      } catch {
        // Ignore on mobile browsers without an active service worker (in-app toast handles display)
      }
    },
  };

  windowControls: WindowControlsPort = {
    async getVersion(): Promise<string> {
      return '0.1.0-browser';
    },
    async minimize(): Promise<void> {},
    async toggleMaximize(): Promise<void> {},
    async close(): Promise<void> {},
  };

  dialogs: DialogsPort = {
    async pickFiles(options?: { accept?: string[]; multiple?: boolean }) {
      return new Promise<Array<{ name: string; mimeType: string; bytes: Uint8Array }>>((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        if (options?.accept?.length) input.accept = options.accept.join(',');
        input.multiple = Boolean(options?.multiple);
        input.onchange = async () => {
          const files = Array.from(input.files ?? []);
          const out = await Promise.all(
            files.map(async (f) => ({
              name: f.name,
              mimeType: f.type || 'application/octet-stream',
              bytes: new Uint8Array(await f.arrayBuffer()),
            })),
          );
          resolve(out);
        };
        input.addEventListener('cancel', () => resolve([]));
        input.click();
      });
    },
    async saveFile(defaultName: string, content: Uint8Array | string): Promise<boolean> {
      const blob =
        typeof content === 'string'
          ? new Blob([content], { type: 'text/plain;charset=utf-8' })
          : new Blob([new Uint8Array(content).buffer]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = defaultName;
      a.click();
      URL.revokeObjectURL(url);
      return true;
    },
  };

  desktop: DesktopIntegrationPort = {
    async setAutostart(): Promise<void> {},
    async isAutostartEnabled(): Promise<boolean> {
      return false;
    },
    async registerGlobalShortcut(): Promise<void> {},
    async unregisterAllShortcuts(): Promise<void> {},
  };
}
