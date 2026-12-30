import { create } from 'zustand';
import type { SyncOutboxItem } from '@core/models/types';
import { loadOAuthClientConfig, saveOAuthClientConfig, type OAuthClientConfig } from '@core/sync/oauthConfig';
import { generateCodeChallenge, generateCodeVerifier } from '@core/sync/pkce';
import { SyncEngine, type SyncReport } from '@core/sync/SyncEngine';
import { HostSyncProvider } from '@core/sync/HostSyncProvider';
import { DropboxProvider, OneDriveProvider, type SyncProvider } from '@core/sync/SyncProvider';
import { getPlatform } from '@platform/index';
import { useCalendarStore } from './useCalendarStore';
import { useHandwritingStore } from './useHandwritingStore';
import { useNotebookStore } from './useNotebookStore';
import { useTaskStore } from './useTaskStore';

export type CloudProviderKind = 'none' | 'onedrive' | 'dropbox' | 'host';
export type SyncStateKind = 'disconnected' | 'synced' | 'syncing' | 'offline' | 'error';

interface SyncStoreState {
  providerKind: CloudProviderKind;
  status: SyncStateKind;
  lastError: string | null;
  lastSyncAt: string | null;
  lastReport: SyncReport | null;
  e2eeEnabled: boolean;
  e2eePassphrase: string | null; // memory only!
  clientConfig: OAuthClientConfig;
  hostUrl: string;
  hostToken: string;

  initSync: () => Promise<void>;
  setClientConfig: (cfg: OAuthClientConfig) => void;
  setE2eePassphrase: (passphrase: string | null) => void;
  connectOneDrive: () => Promise<void>;
  connectDropbox: () => Promise<void>;
  connectHost: (url: string, token: string) => Promise<void>;
  disconnectAndClearTokens: () => Promise<void>;
  syncNow: () => Promise<void>;
}

// Access token kept strictly in RAM, never persisted to disk/localStorage
let memoryAccessToken: string | null = null;
let memoryTokenExpiresAt = 0;
let activeSyncPromise: Promise<void> | null = null;
let queuedSyncAfterCurrent = false;

function computeExpiryTimestamp(expiresInSec?: number): number {
  const sec = typeof expiresInSec === 'number' && expiresInSec > 60 ? expiresInSec : 3600;
  return Date.now() + (sec - 60) * 1000;
}

async function exchangeOneDriveCode(
  clientId: string,
  code: string,
  redirectUri: string,
  codeVerifier: string,
): Promise<{ accessToken: string; refreshToken?: string; expiresAt: number }> {
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });
  const res = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) throw new Error(`خطای دریافت توکن OneDrive (${res.status})`);
  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: computeExpiryTimestamp(data.expires_in),
  };
}

async function refreshOneDriveToken(
  clientId: string,
  refreshToken: string,
): Promise<{ accessToken: string; refreshToken?: string; expiresAt: number }> {
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    scope: 'Files.ReadWrite.AppFolder offline_access',
  });
  const res = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) throw new Error(`خطای تمدید توکن OneDrive (${res.status})`);
  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: computeExpiryTimestamp(data.expires_in),
  };
}

async function exchangeDropboxCode(
  clientId: string,
  code: string,
  redirectUri: string,
  codeVerifier: string,
): Promise<{ accessToken: string; refreshToken?: string; expiresAt: number }> {
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) throw new Error(`خطای دریافت توکن Dropbox (${res.status})`);
  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: computeExpiryTimestamp(data.expires_in),
  };
}

async function refreshDropboxToken(
  clientId: string,
  refreshToken: string,
): Promise<{ accessToken: string; expiresAt: number }> {
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) throw new Error(`خطای تمدید توکن Dropbox (${res.status})`);
  const data = (await res.json()) as { access_token: string; expires_in?: number };
  return {
    accessToken: data.access_token,
    expiresAt: computeExpiryTimestamp(data.expires_in),
  };
}

export const useSyncStore = create<SyncStoreState>((set, get) => ({
  providerKind: 'none',
  status: 'disconnected',
  lastError: null,
  lastSyncAt: null,
  lastReport: null,
  e2eeEnabled: false,
  e2eePassphrase: null,
  clientConfig: loadOAuthClientConfig(),
  hostUrl: '',
  hostToken: '',

  initSync: async () => {
    const storage = getPlatform().storage;
    const savedProvider = (await storage.getMeta('syncProvider')) as CloudProviderKind | null;
    const savedE2ee = (await storage.getMeta('e2eeEnabled')) === 'true';
    const lastSyncAt = await storage.getMeta('lastSyncAt');
    const savedHostUrl = (await storage.getMeta('syncHostUrl')) ?? '';
    const savedHostToken = (await getPlatform().secureStore.getSecret('sync_host_token')) ?? '';
    if (savedProvider && savedProvider !== 'none') {
      set({
        providerKind: savedProvider,
        status: navigator.onLine ? 'synced' : 'offline',
        e2eeEnabled: savedE2ee,
        lastSyncAt,
        hostUrl: savedHostUrl,
        hostToken: savedHostToken,
      });
      // Immediately pull latest updates on app startup so user never has to restart twice
      if (savedProvider === 'host' && savedHostUrl && savedHostToken && navigator.onLine) {
        setTimeout(() => {
          void get().syncNow();
        }, 400);
      }
    } else {
      set({ e2eeEnabled: savedE2ee, lastSyncAt, hostUrl: savedHostUrl, hostToken: savedHostToken });
    }
  },

  setClientConfig: (clientConfig) => {
    saveOAuthClientConfig(clientConfig);
    set({ clientConfig });
  },

  setE2eePassphrase: (passphrase) => {
    const enabled = Boolean(passphrase);
    set({ e2eePassphrase: passphrase, e2eeEnabled: enabled });
    void getPlatform().storage.setMeta('e2eeEnabled', String(enabled));
  },

  connectOneDrive: async () => {
    const { clientConfig } = get();
    if (!clientConfig.oneDriveClientId) {
      set({ status: 'error', lastError: 'لطفاً ابتدا Client ID سرویس OneDrive را وارد کنید.' });
      return;
    }
    set({ status: 'syncing', lastError: null });
    try {
      const verifier = generateCodeVerifier();
      const challenge = await generateCodeChallenge(verifier);
      const oauthState = generateCodeVerifier().slice(0, 24);
      const { code, state, redirectUri } = await getPlatform().oauthLoopback.startAndWait((uri) => {
        const params = new URLSearchParams({
          client_id: clientConfig.oneDriveClientId,
          response_type: 'code',
          redirect_uri: uri,
          scope: 'Files.ReadWrite.AppFolder offline_access',
          state: oauthState,
          code_challenge: challenge,
          code_challenge_method: 'S256',
        });
        return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`;
      });
      if (state && state !== oauthState) {
        throw new Error('خطای امنیتی OAuth (عدم تطابق state).');
      }
      const tokens = await exchangeOneDriveCode(
        clientConfig.oneDriveClientId,
        code,
        redirectUri,
        verifier,
      );
      memoryAccessToken = tokens.accessToken;
      memoryTokenExpiresAt = tokens.expiresAt;
      if (tokens.refreshToken) {
        await getPlatform().secureStore.setSecret('onedrive_refresh_token', tokens.refreshToken);
      }
      await getPlatform().storage.setMeta('syncProvider', 'onedrive');
      set({ providerKind: 'onedrive', status: 'synced' });
      await get().syncNow();
    } catch (err) {
      set({
        status: 'error',
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  connectDropbox: async () => {
    const { clientConfig } = get();
    if (!clientConfig.dropboxClientId) {
      set({ status: 'error', lastError: 'لطفاً ابتدا App Key (Client ID) سرویس Dropbox را وارد کنید.' });
      return;
    }
    set({ status: 'syncing', lastError: null });
    try {
      const verifier = generateCodeVerifier();
      const challenge = await generateCodeChallenge(verifier);
      const oauthState = generateCodeVerifier().slice(0, 24);
      const { code, state, redirectUri } = await getPlatform().oauthLoopback.startAndWait((uri) => {
        const params = new URLSearchParams({
          client_id: clientConfig.dropboxClientId,
          response_type: 'code',
          redirect_uri: uri,
          token_access_type: 'offline',
          state: oauthState,
          code_challenge: challenge,
          code_challenge_method: 'S256',
        });
        return `https://www.dropbox.com/oauth2/authorize?${params.toString()}`;
      });
      if (state && state !== oauthState) {
        throw new Error('خطای امنیتی OAuth (عدم تطابق state).');
      }
      const tokens = await exchangeDropboxCode(
        clientConfig.dropboxClientId,
        code,
        redirectUri,
        verifier,
      );
      memoryAccessToken = tokens.accessToken;
      memoryTokenExpiresAt = tokens.expiresAt;
      if (tokens.refreshToken) {
        await getPlatform().secureStore.setSecret('dropbox_refresh_token', tokens.refreshToken);
      }
      await getPlatform().storage.setMeta('syncProvider', 'dropbox');
      set({ providerKind: 'dropbox', status: 'synced' });
      await get().syncNow();
    } catch (err) {
      set({
        status: 'error',
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  connectHost: async (url: string, token: string) => {
    const cleanUrl = url.trim().replace(/\/+$/, '');
    const cleanToken = token.trim();
    if (!/^https?:\/\//i.test(cleanUrl) || cleanToken.length < 4) {
      set({
        status: 'error',
        lastError: 'لطفاً آدرس معتبر هاست (با http:// یا https://) و رمز اتصال را وارد کنید.',
      });
      return;
    }
    set({ status: 'syncing', lastError: null });
    try {
      const provider = new HostSyncProvider(cleanUrl, cleanToken);
      await provider.ensureAppFolder();
      await getPlatform().storage.setMeta('syncHostUrl', cleanUrl);
      await getPlatform().secureStore.setSecret('sync_host_token', cleanToken);
      await getPlatform().storage.setMeta('syncProvider', 'host');
      set({ providerKind: 'host', hostUrl: cleanUrl, hostToken: cleanToken, status: 'synced' });
      await get().syncNow();
    } catch (err) {
      set({
        status: 'error',
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  disconnectAndClearTokens: async () => {
    memoryAccessToken = null;
    memoryTokenExpiresAt = 0;
    await getPlatform().secureStore.deleteSecret('onedrive_refresh_token');
    await getPlatform().secureStore.deleteSecret('dropbox_refresh_token');
    await getPlatform().secureStore.deleteSecret('sync_host_token');
    await getPlatform().storage.setMeta('syncProvider', 'none');
    await getPlatform().storage.setMeta('syncHostUrl', '');
    await getPlatform().storage.setMeta('syncCursor', '');
    await getPlatform().storage.setMeta('syncRemoteEtags', '');
    set({
      providerKind: 'none',
      hostUrl: '',
      hostToken: '',
      status: 'disconnected',
      lastError: null,
      lastReport: null,
    });
  },

  syncNow: async () => {
    if (activeSyncPromise) {
      queuedSyncAfterCurrent = true;
      return activeSyncPromise;
    }
    const { providerKind, clientConfig, e2eeEnabled, e2eePassphrase } = get();
    if (providerKind === 'none') return;
    if (e2eeEnabled && !e2eePassphrase) {
      set({
        status: 'error',
        lastError:
          'رمزنگاری سرتاسری (E2EE) فعال است؛ لطفاً ابتدا رمز عبور رمزنگاری را در پنجره همگام‌سازی وارد کنید.',
      });
      return;
    }
    if (!navigator.onLine) {
      set({ status: 'offline' });
      return;
    }

    const doRun = async () => {

    const ensureFreshToken = async (forceRefresh = false): Promise<string> => {
      if (!forceRefresh && memoryAccessToken && Date.now() < memoryTokenExpiresAt) {
        return memoryAccessToken;
      }
      if (providerKind === 'onedrive') {
        const rt = await getPlatform().secureStore.getSecret('onedrive_refresh_token');
        if (!rt) throw new Error('توکن OneDrive یافت نشد؛ لطفاً دوباره متصل شوید.');
        const refreshed = await refreshOneDriveToken(clientConfig.oneDriveClientId, rt);
        memoryAccessToken = refreshed.accessToken;
        memoryTokenExpiresAt = refreshed.expiresAt;
        if (refreshed.refreshToken) {
          await getPlatform().secureStore.setSecret('onedrive_refresh_token', refreshed.refreshToken);
        }
        return refreshed.accessToken;
      }
      const rt = await getPlatform().secureStore.getSecret('dropbox_refresh_token');
      if (!rt) throw new Error('توکن Dropbox یافت نشد؛ لطفاً دوباره متصل شوید.');
      const refreshed = await refreshDropboxToken(clientConfig.dropboxClientId, rt);
      memoryAccessToken = refreshed.accessToken;
      memoryTokenExpiresAt = refreshed.expiresAt;
      return refreshed.accessToken;
    };

    const runSyncWithToken = async (token: string): Promise<SyncReport> => {
      const provider: SyncProvider =
        providerKind === 'host'
          ? new HostSyncProvider(get().hostUrl, get().hostToken)
          : providerKind === 'onedrive'
            ? new OneDriveProvider(token)
            : new DropboxProvider(token);

      const nbStore = useNotebookStore.getState();
      await nbStore.flushPendingSaves();

      const engine = new SyncEngine(provider, {
        deviceId: nbStore.deviceId,
        e2eePassphrase,
        getLocalState: () => {
          const s = useNotebookStore.getState();
          const cal = useCalendarStore.getState();
          const tsk = useTaskStore.getState();
          const hw = useHandwritingStore.getState();
          return {
            notebooks: s.notebooks,
            sectionGroups: s.sectionGroups,
            sections: s.sections,
            pages: s.pages,
            meetings: cal.meetings,
            tasks: tsk.allTasks,
            inkSamples: hw.samples,
          };
        },
        applyRemote: async (data) => {
          await useNotebookStore.getState().applyRemoteEntities(data);
          if (data.meetings && data.meetings.length > 0) {
            await useCalendarStore.getState().mergeMeetings(data.meetings);
          }
          if (data.tasks && data.tasks.length > 0) {
            useTaskStore.getState().mergeTasks(data.tasks);
          }
          if (data.inkSamples && data.inkSamples.length > 0) {
            await useHandwritingStore.getState().mergeSamples(data.inkSamples);
          }
        },
        markPagesSynced: async (synced) => {
          await useNotebookStore.getState().markPagesSynced(synced);
        },
        readAsset: (hash) => getPlatform().fileSystem.readAsset(hash),
        saveAsset: async (bytes, mimeType) => {
          await getPlatform().fileSystem.saveAsset(bytes, mimeType, false);
        },
        getOutbox: () => getPlatform().storage.getAllItems<SyncOutboxItem>('outbox'),
        upsertOutbox: (item) => getPlatform().storage.upsertItem('outbox', item),
        deleteOutbox: (id) => getPlatform().storage.deleteItem('outbox', id),
        getCursor: () => getPlatform().storage.getMeta('syncCursor'),
        setCursor: (c) => getPlatform().storage.setMeta('syncCursor', c ?? ''),
        getRemoteEtags: async () => {
          const raw = await getPlatform().storage.getMeta('syncRemoteEtags');
          if (!raw) return {};
          try {
            return JSON.parse(raw) as Record<string, string>;
          } catch {
            return {};
          }
        },
        setRemoteEtags: (etags) =>
          getPlatform().storage.setMeta('syncRemoteEtags', JSON.stringify(etags)),
      });

      return engine.syncOnce();
    };

    set({ status: 'syncing', lastError: null });
    try {
      const token = providerKind === 'host' ? get().hostToken : await ensureFreshToken(false);
      let report: SyncReport;
      try {
        report = await runSyncWithToken(token);
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        if (msg.includes('401')) {
          const retryToken = await ensureFreshToken(true);
          report = await runSyncWithToken(retryToken);
        } else {
          throw firstErr;
        }
      }

      const now = new Date().toISOString();
      await getPlatform().storage.setMeta('lastSyncAt', now);
      set({
        status: report.errors.length > 0 ? 'error' : 'synced',
        lastError: report.errors[0] ?? null,
        lastSyncAt: now,
        lastReport: report,
      });
    } catch (err) {
      set({
        status: 'error',
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
    };

    activeSyncPromise = doRun().finally(() => {
      activeSyncPromise = null;
      if (queuedSyncAfterCurrent) {
        queuedSyncAfterCurrent = false;
        setTimeout(() => {
          void get().syncNow();
        }, 250);
      }
    });
    return activeSyncPromise;
  },
}));
