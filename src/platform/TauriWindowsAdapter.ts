import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  createChannel,
  Importance,
  isPermissionGranted,
  requestPermission,
  sendNotification,
  Visibility,
} from '@tauri-apps/plugin-notification';
import { open, save } from '@tauri-apps/plugin-dialog';
import { enable as enableAutostart, disable as disableAutostart, isEnabled as isAutostartEnabled } from '@tauri-apps/plugin-autostart';
import { register as registerShortcut, unregisterAll as unregisterAllShortcuts } from '@tauri-apps/plugin-global-shortcut';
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

class TauriStoragePort implements StoragePort {
  async init(): Promise<void> {
    await invoke('db_init');
  }

  async getMeta(key: string): Promise<string | null> {
    return invoke<string | null>('db_get_meta', { key });
  }

  async setMeta(key: string, value: string): Promise<void> {
    await invoke('db_set_meta', { key, value });
  }

  async getAllItems<T>(collection: string): Promise<T[]> {
    const raw = await invoke<string[]>('db_get_all_items', { collection });
    return raw.map((r) => JSON.parse(r) as T);
  }

  async getItem<T>(collection: string, id: string): Promise<T | null> {
    const raw = await invoke<string | null>('db_get_item', { collection, id });
    return raw ? (JSON.parse(raw) as T) : null;
  }

  async upsertItem<T extends { id: string }>(collection: string, item: T): Promise<void> {
    await invoke('db_upsert_item', {
      collection,
      id: item.id,
      jsonData: JSON.stringify(item),
    });
  }

  async deleteItem(collection: string, id: string): Promise<void> {
    await invoke('db_delete_item', { collection, id });
  }

  async replaceCollection<T extends { id: string }>(collection: string, items: T[]): Promise<void> {
    await invoke('db_replace_collection', {
      collection,
      items: items.map((item) => [item.id, JSON.stringify(item)]),
    });
  }

  async checkpoint(): Promise<void> {
    await invoke('db_checkpoint');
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
    await invoke('db_index_fts', {
      pageId,
      sectionId,
      notebookId,
      titleNorm: titleNormalized,
      bodyNorm: bodyNormalized,
      tagsJson: JSON.stringify(tags),
      updatedAt,
      deleted,
    });
  }

  async deletePageFts(pageId: string): Promise<void> {
    await invoke('db_delete_fts', { pageId });
  }

  async searchFts(
    queryNormalized: string,
    options?: { tag?: string; fromIso?: string; toIso?: string; limit?: number },
  ): Promise<SearchHit[]> {
    return invoke<SearchHit[]>('db_search_fts', {
      queryNormalized,
      tag: options?.tag ?? null,
      fromIso: options?.fromIso ?? null,
      toIso: options?.toIso ?? null,
      limit: options?.limit ?? 50,
    });
  }
}

class TauriFileSystemPort implements FileSystemPort {
  private urlCache = new Map<string, string>();

  async saveAsset(bytes: Uint8Array, mimeType: string, optimizeImage = true): Promise<{
    hash: string;
    size: number;
    mimeType: string;
    width?: number;
    height?: number;
  }> {
    return invoke('fs_save_asset', {
      bytes: Array.from(bytes),
      mimeType,
      optimizeImage,
    });
  }

  async readAsset(hash: string): Promise<Uint8Array | null> {
    const arr = await invoke<number[] | null>('fs_read_asset', { hash });
    return arr ? new Uint8Array(arr) : null;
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
    await invoke('fs_delete_asset', { hash });
  }
}

class TauriSecureStorePort implements SecureStorePort {
  async getSecret(account: string): Promise<string | null> {
    return invoke<string | null>('cred_get_secret', { account });
  }

  async setSecret(account: string, secret: string): Promise<void> {
    await invoke('cred_set_secret', { account, secret });
  }

  async deleteSecret(account: string): Promise<void> {
    await invoke('cred_delete_secret', { account });
  }
}

function isAndroidHost(): boolean {
  return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
}

const ANDROID_CHANNEL_SOUND = 'yadnameh_reminders_sound';
const ANDROID_CHANNEL_SILENT = 'yadnameh_reminders_silent';
let androidChannelsInitialized = false;

async function ensureAndroidNotificationChannels(): Promise<void> {
  if (androidChannelsInitialized || !isAndroidHost()) return;
  try {
    await createChannel({
      id: ANDROID_CHANNEL_SOUND,
      name: 'یادآورهای نوتا (با صدا)',
      description: 'اعلان یادآورهای یادداشت و جلسات تقویم همراه با صدا و لرزش',
      importance: Importance.High,
      visibility: Visibility.Public,
      vibration: true,
      lights: true,
      lightColor: '#6d28d9',
    });
    await createChannel({
      id: ANDROID_CHANNEL_SILENT,
      name: 'یادآورهای بی‌صدای نوتا',
      description: 'اعلان یادآورها بدون صدا',
      importance: Importance.Low,
      visibility: Visibility.Public,
      vibration: false,
    });
    androidChannelsInitialized = true;
  } catch {
    // Desktop platforms ignore Android channel creation
  }
}

export class TauriWindowsAdapter implements PlatformAdapter {
  readonly kind = 'tauri-windows' as const;
  storage: StoragePort = new TauriStoragePort();
  fileSystem: FileSystemPort = new TauriFileSystemPort();
  secureStore: SecureStorePort = new TauriSecureStorePort();

  async openExternalUrl(url: string): Promise<void> {
    await openUrl(url);
  }

  oauthLoopback: OAuthLoopbackPort = {
    async startAndWait(authUrlBuilder: (redirectUri: string) => string) {
      const port = await invoke<number>('oauth_prepare_listener');
      const redirectUri = `http://127.0.0.1:${port}/callback`;
      const authUrl = authUrlBuilder(redirectUri);
      await openUrl(authUrl);
      const res = await invoke<{ code: string; state?: string }>('oauth_wait_callback');
      return { ...res, redirectUri };
    },
  };

  notifications: NotificationsPort = {
    async requestPermission(): Promise<boolean> {
      try {
        let granted = await isPermissionGranted();
        if (!granted) {
          const perm = await requestPermission();
          granted = perm === 'granted';
        }
        if (granted) {
          await ensureAndroidNotificationChannels();
        }
        return granted;
      } catch {
        return false;
      }
    },
    async send(title: string, body: string, options?: NotificationSendOptions): Promise<void> {
      const granted = await this.requestPermission();
      if (!granted) return;
      const withSound = options?.sound !== false;
      if (isAndroidHost()) {
        await ensureAndroidNotificationChannels();
        sendNotification({
          title,
          body,
          channelId: withSound ? ANDROID_CHANNEL_SOUND : ANDROID_CHANNEL_SILENT,
          autoCancel: true,
          visibility: Visibility.Public,
        });
      } else {
        // Native Windows 10/11 Toast Notification (Windows Action Center)
        sendNotification({
          title,
          body,
          autoCancel: true,
        });
      }
    },
  };

  windowControls: WindowControlsPort = {
    async getVersion(): Promise<string> {
      return invoke<string>('get_app_version');
    },
    async minimize(): Promise<void> {
      await getCurrentWindow().minimize();
    },
    async toggleMaximize(): Promise<void> {
      await getCurrentWindow().toggleMaximize();
    },
    async close(): Promise<void> {
      await getCurrentWindow().close();
    },
    async hideToTray(): Promise<void> {
      await getCurrentWindow().hide();
    },
  };

  dialogs: DialogsPort = {
    async pickFiles(options?: { accept?: string[]; multiple?: boolean }) {
      // On Android, plugin-dialog returns content:// URIs that std::fs::read cannot open.
      // Use the native WebView file input with a focus-based cancel guard so canceling never hangs.
      if (isAndroidHost()) {
        return new Promise((resolve) => {
          let settled = false;
          const finish = (res: Array<{ name: string; mimeType: string; bytes: Uint8Array }>) => {
            if (settled) return;
            settled = true;
            window.removeEventListener('focus', onWindowFocus);
            resolve(res);
          };
          const input = document.createElement('input');
          input.type = 'file';
          input.multiple = Boolean(options?.multiple);
          if (options?.accept?.length) {
            input.accept = options.accept.join(',');
          }
          const onWindowFocus = () => {
            setTimeout(() => {
              if (!settled && (!input.files || input.files.length === 0)) {
                finish([]);
              }
            }, 600);
          };
          input.onchange = async () => {
            const files = Array.from(input.files ?? []);
            const results = await Promise.all(
              files.map(async (f) => ({
                name: f.name,
                mimeType: f.type || 'application/octet-stream',
                bytes: new Uint8Array(await f.arrayBuffer()),
              })),
            );
            finish(results);
          };
          input.oncancel = () => finish([]);
          window.addEventListener('focus', onWindowFocus);
          input.click();
        });
      }
      const selected = await open({
        multiple: Boolean(options?.multiple),
        filters: options?.accept?.length
          ? [{ name: 'فایل‌های مجاز', extensions: options.accept.map((e) => e.replace(/^\./, '')) }]
          : undefined,
      });
      if (!selected) return [];
      const paths = Array.isArray(selected) ? selected : [selected];
      return invoke<Array<{ name: string; mimeType: string; bytes: number[] }>>('fs_read_external_files', {
        paths,
      }).then((items) =>
        items.map((item) => ({
          name: item.name,
          mimeType: item.mimeType,
          bytes: new Uint8Array(item.bytes),
        })),
      );
    },
    async saveFile(defaultName: string, content: Uint8Array | string, filters?: { name: string; extensions: string[] }[]): Promise<boolean> {
      const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
      if (isAndroidHost()) {
        // Use native Android SAF (ACTION_CREATE_DOCUMENT) bridge in MainActivity.kt!
        const win = window as unknown as {
          NotaAndroidFiles?: {
            saveFileBase64: (fileName: string, mimeType: string, base64Data: string, requestId: string) => void;
          };
        };
        if (win.NotaAndroidFiles?.saveFileBase64) {
          const mime = defaultName.toLowerCase().endsWith('.json')
            ? 'application/json'
            : defaultName.toLowerCase().endsWith('.md')
              ? 'text/markdown'
              : 'application/octet-stream';
          // Convert Uint8Array to base64 in chunks to avoid call-stack overflow on large backups
          const chunkSize = 0x8000;
          const parts: string[] = [];
          for (let i = 0; i < bytes.length; i += chunkSize) {
            parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
          }
          const b64 = btoa(parts.join(''));
          const reqId = `save_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          return new Promise<boolean>((resolve) => {
            const onResult = (ev: Event) => {
              const detail = (ev as CustomEvent<{ requestId?: string; ok?: boolean }>).detail;
              if (detail?.requestId !== reqId) return;
              window.removeEventListener('nota:android-save-result', onResult);
              clearTimeout(timer);
              resolve(Boolean(detail?.ok));
            };
            const timer = setTimeout(() => {
              window.removeEventListener('nota:android-save-result', onResult);
              resolve(false);
            }, 120_000);
            window.addEventListener('nota:android-save-result', onResult);
            win.NotaAndroidFiles!.saveFileBase64(defaultName, mime, b64, reqId);
          });
        }
        return false;
      }
      const path = await save({ defaultPath: defaultName, filters });
      if (!path) return false;
      await invoke('fs_write_external_file', { path, bytes: Array.from(bytes) });
      return true;
    },
  };

  desktop: DesktopIntegrationPort = {
    async setAutostart(enabled: boolean): Promise<void> {
      if (isAndroidHost()) return;
      if (enabled) {
        await enableAutostart();
      } else {
        await disableAutostart();
      }
    },
    async isAutostartEnabled(): Promise<boolean> {
      if (isAndroidHost()) return false;
      return isAutostartEnabled();
    },
    async setMinimizeToTray(enabled: boolean): Promise<void> {
      if (isAndroidHost()) return;
      await invoke('set_minimize_to_tray', { enabled });
    },
    async registerGlobalShortcut(shortcut: string, onTrigger: () => void): Promise<void> {
      if (isAndroidHost()) return;
      await registerShortcut(shortcut, (event) => {
        if (event.state === 'Pressed') onTrigger();
      });
    },
    async unregisterAllShortcuts(): Promise<void> {
      if (isAndroidHost()) return;
      await unregisterAllShortcuts();
    },
  };
}
