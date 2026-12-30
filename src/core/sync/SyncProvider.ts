export interface RemoteEntry {
  path: string;
  deleted: boolean;
  modifiedAt?: string;
  etag?: string;
}

export interface DeltaResult {
  entries: RemoteEntry[];
  nextCursor: string | null;
}

export interface SyncProvider {
  readonly name: 'onedrive' | 'dropbox' | 'host' | 'mock';
  list(prefix?: string): Promise<RemoteEntry[]>;
  get(path: string): Promise<Uint8Array | null>;
  put(path: string, data: Uint8Array): Promise<void>;
  delete(path: string): Promise<void>;
  deltaChanges(cursor: string | null): Promise<DeltaResult>;
}

export interface OAuthTokenResponse {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
}

/**
 * Microsoft Graph OneDrive AppFolder Provider
 * Scopes: Files.ReadWrite.AppFolder offline_access
 */
export class OneDriveProvider implements SyncProvider {
  readonly name = 'onedrive' as const;
  private accessToken: string;

  constructor(accessToken: string) {
    this.accessToken = accessToken;
  }

  setAccessToken(token: string): void {
    this.accessToken = token;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.accessToken}`,
      ...extra,
    };
  }

  async list(prefix = ''): Promise<RemoteEntry[]> {
    const clean = prefix.replace(/^\/+|\/+$/g, '');
    const url = clean
      ? `https://graph.microsoft.com/v1.0/me/drive/special/approot:/${encodeURI(clean)}:/children`
      : 'https://graph.microsoft.com/v1.0/me/drive/special/approot/children';
    const res = await fetch(url, { headers: this.headers() });
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`OneDrive list failed: ${res.status}`);
    const data = (await res.json()) as {
      value?: Array<{ name: string; deleted?: unknown; lastModifiedDateTime?: string }>;
    };
    return (data.value ?? []).map((item) => ({
      path: clean ? `${clean}/${item.name}` : item.name,
      deleted: Boolean(item.deleted),
      modifiedAt: item.lastModifiedDateTime,
    }));
  }

  async get(path: string): Promise<Uint8Array | null> {
    const clean = path.replace(/^\/+/, '');
    const url = `https://graph.microsoft.com/v1.0/me/drive/special/approot:/${encodeURI(clean)}:/content`;
    const res = await fetch(url, { headers: this.headers() });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`OneDrive get failed: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async put(path: string, data: Uint8Array): Promise<void> {
    const clean = path.replace(/^\/+/, '');
    const url = `https://graph.microsoft.com/v1.0/me/drive/special/approot:/${encodeURI(clean)}:/content`;
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const res = await fetch(url, {
      method: 'PUT',
      headers: this.headers({ 'Content-Type': 'application/octet-stream' }),
      body: copy.buffer,
    });
    if (!res.ok) throw new Error(`OneDrive put failed: ${res.status}`);
  }

  async delete(path: string): Promise<void> {
    const clean = path.replace(/^\/+/, '');
    const url = `https://graph.microsoft.com/v1.0/me/drive/special/approot:/${encodeURI(clean)}`;
    const res = await fetch(url, { method: 'DELETE', headers: this.headers() });
    if (res.status === 404) return;
    if (!res.ok) throw new Error(`OneDrive delete failed: ${res.status}`);
  }

  async deltaChanges(cursor: string | null): Promise<DeltaResult> {
    let nextUrl: string | null =
      cursor || 'https://graph.microsoft.com/v1.0/me/drive/special/approot/delta';
    const entries: RemoteEntry[] = [];
    let deltaLink: string | null = cursor;

    while (nextUrl) {
      const res = await fetch(nextUrl, { headers: this.headers() });
      if (!res.ok) throw new Error(`OneDrive delta failed: ${res.status}`);
      const data = (await res.json()) as {
        value?: Array<{
          name: string;
          deleted?: unknown;
          file?: unknown;
          parentReference?: { path?: string };
          lastModifiedDateTime?: string;
        }>;
        '@odata.nextLink'?: string;
        '@odata.deltaLink'?: string;
      };

      for (const item of data.value ?? []) {
        if (!item.file && !item.deleted) continue;
        const parentPath = item.parentReference?.path ?? '';
        const marker = '/approot:';
        const idx = parentPath.indexOf(marker);
        const relParent =
          idx >= 0 ? parentPath.slice(idx + marker.length).replace(/^\/+|\/+$/g, '') : '';
        const fullPath = relParent ? `${relParent}/${item.name}` : item.name;
        entries.push({
          path: fullPath,
          deleted: Boolean(item.deleted),
          modifiedAt: item.lastModifiedDateTime,
        });
      }

      nextUrl = data['@odata.nextLink'] ?? null;
      if (data['@odata.deltaLink']) {
        deltaLink = data['@odata.deltaLink'];
      }
    }

    return { entries, nextCursor: deltaLink };
  }
}

/**
 * Dropbox API v2 App Folder Provider
 */
export class DropboxProvider implements SyncProvider {
  readonly name = 'dropbox' as const;
  private accessToken: string;

  constructor(accessToken: string) {
    this.accessToken = accessToken;
  }

  setAccessToken(token: string): void {
    this.accessToken = token;
  }

  private normalizePath(path: string): string {
    const clean = path.replace(/^\/+/, '');
    return clean ? `/${clean}` : '';
  }

  async list(prefix = ''): Promise<RemoteEntry[]> {
    const res = await fetch('https://api.dropboxapi.com/2/files/list_folder', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ path: this.normalizePath(prefix), recursive: true }),
    });
    if (res.status === 409) return [];
    if (!res.ok) throw new Error(`Dropbox list failed: ${res.status}`);
    const data = (await res.json()) as {
      entries: Array<{ '.tag': string; path_display?: string; server_modified?: string }>;
    };
    return data.entries
      .filter((e) => e['.tag'] === 'file' || e['.tag'] === 'deleted')
      .map((e) => ({
        path: (e.path_display ?? '').replace(/^\/+/, ''),
        deleted: e['.tag'] === 'deleted',
        modifiedAt: e.server_modified,
      }));
  }

  async get(path: string): Promise<Uint8Array | null> {
    const res = await fetch('https://content.dropboxapi.com/2/files/download', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Dropbox-API-Arg': JSON.stringify({ path: this.normalizePath(path) }),
      },
    });
    if (res.status === 409) return null;
    if (!res.ok) throw new Error(`Dropbox get failed: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async put(path: string, data: Uint8Array): Promise<void> {
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const res = await fetch('https://content.dropboxapi.com/2/files/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': JSON.stringify({
          path: this.normalizePath(path),
          mode: 'overwrite',
          mute: true,
        }),
      },
      body: copy.buffer,
    });
    if (!res.ok) throw new Error(`Dropbox put failed: ${res.status}`);
  }

  async delete(path: string): Promise<void> {
    const res = await fetch('https://api.dropboxapi.com/2/files/delete_v2', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ path: this.normalizePath(path) }),
    });
    if (res.status === 409) return;
    if (!res.ok) throw new Error(`Dropbox delete failed: ${res.status}`);
  }

  async deltaChanges(cursor: string | null): Promise<DeltaResult> {
    const endpoint = cursor
      ? 'https://api.dropboxapi.com/2/files/list_folder/continue'
      : 'https://api.dropboxapi.com/2/files/list_folder';
    const body = cursor ? { cursor } : { path: '', recursive: true };

    const entries: RemoteEntry[] = [];
    let currentCursor = cursor;
    let hasMore = true;
    let firstCall = true;

    while (hasMore) {
      const res = await fetch(
        firstCall ? endpoint : 'https://api.dropboxapi.com/2/files/list_folder/continue',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(firstCall ? body : { cursor: currentCursor }),
        },
      );
      firstCall = false;
      if (!res.ok) throw new Error(`Dropbox delta failed: ${res.status}`);
      const data = (await res.json()) as {
        entries: Array<{ '.tag': string; path_display?: string; server_modified?: string }>;
        cursor: string;
        has_more: boolean;
      };
      for (const e of data.entries) {
        if (e['.tag'] === 'file' || e['.tag'] === 'deleted') {
          entries.push({
            path: (e.path_display ?? '').replace(/^\/+/, ''),
            deleted: e['.tag'] === 'deleted',
            modifiedAt: e.server_modified,
          });
        }
      }
      currentCursor = data.cursor;
      hasMore = data.has_more;
    }

    return { entries, nextCursor: currentCursor };
  }
}

/**
 * In-memory MockSyncProvider for unit tests and offline conflict verification.
 */
export class MockSyncProvider implements SyncProvider {
  readonly name = 'mock' as const;
  private files = new Map<string, Uint8Array>();
  private changelog: RemoteEntry[] = [];

  async list(prefix = ''): Promise<RemoteEntry[]> {
    const clean = prefix.replace(/^\/+/, '');
    const out: RemoteEntry[] = [];
    for (const key of this.files.keys()) {
      if (!clean || key.startsWith(clean)) {
        out.push({ path: key, deleted: false });
      }
    }
    return out;
  }

  async get(path: string): Promise<Uint8Array | null> {
    const clean = path.replace(/^\/+/, '');
    const data = this.files.get(clean);
    return data ? new Uint8Array(data) : null;
  }

  async put(path: string, data: Uint8Array): Promise<void> {
    const clean = path.replace(/^\/+/, '');
    this.files.set(clean, new Uint8Array(data));
    this.changelog.push({ path: clean, deleted: false, modifiedAt: new Date().toISOString() });
  }

  async delete(path: string): Promise<void> {
    const clean = path.replace(/^\/+/, '');
    this.files.delete(clean);
    this.changelog.push({ path: clean, deleted: true, modifiedAt: new Date().toISOString() });
  }

  async deltaChanges(cursor: string | null): Promise<DeltaResult> {
    const startIdx = cursor ? Number(cursor) : 0;
    const entries = this.changelog.slice(startIdx);
    return {
      entries,
      nextCursor: String(this.changelog.length),
    };
  }
}
