import type { DeltaResult, RemoteEntry, SyncProvider } from './SyncProvider';

/**
 * SyncProvider that talks to a Yadnameh Windows Sync Host
 * either over local Wi-Fi (http://192.168.x.x:17845) or over the Internet
 * via any HTTPS tunnel/domain (e.g. Cloudflare Tunnel, Tailscale, reverse proxy).
 */
export class HostSyncProvider implements SyncProvider {
  readonly name = 'host' as const;
  private baseUrl: string;
  private token: string;

  constructor(baseUrl: string, token: string) {
    this.baseUrl = baseUrl.trim().replace(/\/+$/, '');
    this.token = token.trim();
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      'X-Yadnameh-Token': this.token,
      ...extra,
    };
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs = 15000,
  ): Promise<Response> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async checkHealth(): Promise<boolean> {
    try {
      const res = await this.fetchWithTimeout(
        `${this.baseUrl}/health`,
        {
          method: 'GET',
          headers: this.headers(),
        },
        6000,
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  async ensureAppFolder(): Promise<void> {
    const ok = await this.checkHealth();
    if (!ok) {
      throw new Error(
        `اتصال به هاست (${this.baseUrl}) برقرار نشد. مطمئن شوید: ۱) هر دو دستگاه روی یک Wi-Fi هستند، ۲) هاست روی ویندوز روشن است، ۳) دکمه «باز کردن فایروال ویندوز» را روی کامپیوتر زده‌اید.`,
      );
    }
  }

  async list(prefix = ''): Promise<RemoteEntry[]> {
    const clean = prefix.replace(/^\/+/, '');
    const res = await this.fetchWithTimeout(
      `${this.baseUrl}/sync/list?meta=1&prefix=${encodeURIComponent(clean)}`,
      {
        method: 'GET',
        headers: this.headers(),
      },
      15000,
    );
    if (res.status === 401) throw new Error('رمز اتصال هاست نامعتبر است (401).');
    if (!res.ok) throw new Error(`خطای دریافت فهرست فایل‌ها از هاست (${res.status})`);
    const raw = (await res.json()) as Array<string | { path: string; size?: number; mtime?: number }>;
    return raw.map((item) => {
      if (typeof item === 'string') {
        return { path: item, deleted: false };
      }
      return {
        path: item.path,
        deleted: false,
        etag:
          item.size !== undefined && item.mtime !== undefined
            ? `${item.size}:${item.mtime}`
            : undefined,
      };
    });
  }

  async get(path: string): Promise<Uint8Array | null> {
    const clean = path.replace(/^\/+/, '');
    const res = await this.fetchWithTimeout(
      `${this.baseUrl}/sync/file/${encodeURI(clean)}`,
      {
        method: 'GET',
        headers: this.headers(),
      },
      45000,
    );
    if (res.status === 404) return null;
    if (res.status === 401) throw new Error('رمز اتصال هاست نامعتبر است (401).');
    if (!res.ok) throw new Error(`خطای دریافت فایل از هاست (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async put(path: string, data: Uint8Array): Promise<void> {
    const clean = path.replace(/^\/+/, '');
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const res = await this.fetchWithTimeout(
      `${this.baseUrl}/sync/file/${encodeURI(clean)}`,
      {
        method: 'PUT',
        headers: this.headers({ 'Content-Type': 'application/octet-stream' }),
        body: copy.buffer,
      },
      45000,
    );
    if (res.status === 401) throw new Error('رمز اتصال هاست نامعتبر است (401).');
    if (!res.ok) throw new Error(`خطای ارسال فایل به هاست (${res.status})`);
  }

  async delete(path: string): Promise<void> {
    const clean = path.replace(/^\/+/, '');
    const res = await this.fetchWithTimeout(
      `${this.baseUrl}/sync/file/${encodeURI(clean)}`,
      {
        method: 'DELETE',
        headers: this.headers(),
      },
      15000,
    );
    if (res.status === 401) throw new Error('رمز اتصال هاست نامعتبر است (401).');
    if (!res.ok && res.status !== 404) throw new Error(`خطای حذف فایل در هاست (${res.status})`);
  }

  async deltaChanges(_cursor: string | null): Promise<DeltaResult> {
    const entries = await this.list('');
    return { entries, nextCursor: new Date().toISOString() };
  }
}

export function parseHostSyncCode(input: string): { url: string; token: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const sepIdx = trimmed.indexOf('|');
  if (sepIdx === -1) return null;
  let url = trimmed.slice(0, sepIdx).trim().replace(/\/+$/, '');
  const token = trimmed.slice(sepIdx + 1).trim();
  if (!/^https?:\/\//i.test(url)) {
    url = `http://${url}`;
  }
  if (!/^https?:\/\/[^/\s]+/i.test(url) || token.length < 4) return null;
  return { url, token };
}
