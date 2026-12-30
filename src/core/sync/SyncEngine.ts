import { decryptPayload, encryptPayload, isEncryptedEnvelope } from '@core/crypto/e2ee';
import {
  createId,
  nowIso,
  type CalendarMeeting,
  type LearnedInkSample,
  type Notebook,
  type NoteContainer,
  type Page,
  type Section,
  type SectionGroup,
  type SyncOutboxItem,
} from '@core/models/types';
import type { TaskItem } from '@store/useTaskStore';
import type { SyncProvider } from './SyncProvider';

export interface SyncManifest {
  schemaVersion: 1;
  updatedAt: string;
  notebooks: Notebook[];
  sectionGroups: SectionGroup[];
  sections: Section[];
  meetings?: CalendarMeeting[];
  tasks?: TaskItem[];
  inkSamples?: LearnedInkSample[];
}

export interface SyncContext {
  deviceId: string;
  e2eePassphrase: string | null;
  getLocalState: () => {
    notebooks: Notebook[];
    sectionGroups: SectionGroup[];
    sections: Section[];
    pages: Page[];
    meetings?: CalendarMeeting[];
    tasks?: TaskItem[];
    inkSamples?: LearnedInkSample[];
  };
  applyRemote: (data: {
    notebooks?: Notebook[];
    sectionGroups?: SectionGroup[];
    sections?: Section[];
    pages?: Page[];
    meetings?: CalendarMeeting[];
    tasks?: TaskItem[];
    inkSamples?: LearnedInkSample[];
  }) => Promise<void>;
  markPagesSynced?: (
    synced: Array<{ id: string; revision: number; deviceId: string }>,
  ) => Promise<void>;
  readAsset: (hash: string) => Promise<Uint8Array | null>;
  saveAsset: (bytes: Uint8Array, mimeType: string) => Promise<void>;
  getOutbox: () => Promise<SyncOutboxItem[]>;
  upsertOutbox: (item: SyncOutboxItem) => Promise<void>;
  deleteOutbox: (id: string) => Promise<void>;
  getCursor: () => Promise<string | null>;
  setCursor: (cursor: string | null) => Promise<void>;
  getRemoteEtags?: () => Promise<Record<string, string>>;
  setRemoteEtags?: (etags: Record<string, string>) => Promise<void>;
}

export interface SyncReport {
  uploadedPages: number;
  downloadedPages: number;
  conflictsCreated: number;
  errors: string[];
}

function mergeByUpdatedAt<T extends { id: string; updatedAt: string; revision: number }>(
  local: T[],
  remote: T[],
): T[] {
  const map = new Map<string, T>();
  for (const item of local) map.set(item.id, item);
  for (const r of remote) {
    const l = map.get(r.id);
    if (
      !l ||
      r.revision > l.revision ||
      (r.revision === l.revision && r.updatedAt > l.updatedAt)
    ) {
      map.set(r.id, r);
    }
  }
  return Array.from(map.values());
}

export function isSyncContainerEmpty(content: Record<string, unknown> | undefined): boolean {
  if (!content) return true;
  const nodes = content.content;
  if (!Array.isArray(nodes) || nodes.length === 0) return true;
  if (nodes.length > 1) return false;
  const first = nodes[0] as { type?: string; content?: unknown[] } | undefined;
  if (!first || first.type !== 'paragraph') return false;
  return !Array.isArray(first.content) || first.content.length === 0;
}

function meaningfulContainers(containers: NoteContainer[] | undefined): NoteContainer[] {
  return (containers ?? []).filter((c) => !isSyncContainerEmpty(c.content));
}

export function isPageMeaningfullyEmpty(p: Page): boolean {
  if ((p.title ?? '').trim().length > 0 && p.title !== 'صفحه بدون عنوان') return false;
  if (meaningfulContainers(p.containers).length > 0) return false;
  if ((p.inkStrokes?.length ?? 0) > 0) return false;
  if ((p.attachments?.length ?? 0) > 0) return false;
  if ((p.canvasImages?.length ?? 0) > 0) return false;
  return true;
}

/**
 * Compare meaningful content fields of two page snapshots (ignoring metadata timestamps/deviceId/revision
 * and ignoring transient empty caret containers created when clicking blank canvas space).
 */
export function pagesContentEqual(a: Page, b: Page): boolean {
  if (a.title !== b.title) return false;
  if (a.createdAt !== b.createdAt) return false;
  if (a.sectionId !== b.sectionId) return false;
  if ((a.parentPageId ?? null) !== (b.parentPageId ?? null)) return false;
  if (Boolean(a.deleted) !== Boolean(b.deleted)) return false;
  if (Boolean(a.completed) !== Boolean(b.completed)) return false;
  if ((a.dueDate ?? null) !== (b.dueDate ?? null)) return false;
  if ((a.reminderAt ?? null) !== (b.reminderAt ?? null)) return false;
  if ((a.pageColor ?? null) !== (b.pageColor ?? null)) return false;
  if ((a.ruleLines ?? 'none') !== (b.ruleLines ?? 'none')) return false;
  if (JSON.stringify(a.tags ?? []) !== JSON.stringify(b.tags ?? [])) return false;
  if (
    JSON.stringify(meaningfulContainers(a.containers)) !==
    JSON.stringify(meaningfulContainers(b.containers))
  ) {
    return false;
  }
  if (JSON.stringify(a.canvasImages ?? []) !== JSON.stringify(b.canvasImages ?? [])) return false;
  if (JSON.stringify(a.inkStrokes ?? []) !== JSON.stringify(b.inkStrokes ?? [])) return false;
  if (JSON.stringify(a.attachments ?? []) !== JSON.stringify(b.attachments ?? [])) return false;
  return true;
}

function isRemoteStrictlyNewer(remote: Page, local: Page): boolean {
  if (remote.revision > local.revision) return true;
  if (remote.revision === local.revision && remote.updatedAt > local.updatedAt) return true;
  return false;
}

function isDefaultUntouchedWelcomePage(p: Page): boolean {
  if (p.deleted) return false;
  if (p.title !== 'خوش آمدید به نوتا' && p.title !== 'خوش آمدید به یادنامه') return false;
  if (p.revision > 1) return false;
  if ((p.inkStrokes?.length ?? 0) > 0) return false;
  if ((p.attachments?.length ?? 0) > 0) return false;
  if ((p.canvasImages?.length ?? 0) > 0) return false;
  return true;
}

function withSyncedBase(p: Page): Page {
  return {
    ...p,
    baseRevision: p.revision,
    baseDeviceId: p.deviceId,
  };
}

function stripLocalBaseMeta(p: Page): Page {
  const { baseRevision: _br, baseDeviceId: _bd, ...clean } = p;
  return clean;
}

export function computeBackoffMs(attempts: number): number {
  return Math.min(300_000, 2000 * 2 ** Math.min(attempts, 8));
}

export function extractBalancedJsonPrefix(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

export class SyncEngine {
  private provider: SyncProvider;
  private ctx: SyncContext;

  constructor(provider: SyncProvider, ctx: SyncContext) {
    this.provider = provider;
    this.ctx = ctx;
  }

  private async encodeJson(obj: unknown): Promise<Uint8Array> {
    const raw = JSON.stringify(obj);
    const payload = this.ctx.e2eePassphrase
      ? await encryptPayload(raw, this.ctx.e2eePassphrase)
      : raw;
    return new TextEncoder().encode(payload);
  }

  private async decodeJson<T>(bytes: Uint8Array): Promise<{ value: T; recovered: boolean }> {
    const text = new TextDecoder().decode(bytes);
    const cleaned = text.replace(/\0+$/g, '').trim();
    if (isEncryptedEnvelope(cleaned)) {
      if (!this.ctx.e2eePassphrase) {
        throw new Error('داده‌ها رمزنگاری شده‌اند؛ لطفاً رمز عبور رمزنگاری را وارد کنید.');
      }
      const plain = await decryptPayload(cleaned, this.ctx.e2eePassphrase);
      return { value: JSON.parse(plain) as T, recovered: false };
    }
    try {
      return { value: JSON.parse(cleaned) as T, recovered: false };
    } catch (err) {
      // Self-heal files with trailing garbage bytes left by an older non-atomic write
      const prefix = extractBalancedJsonPrefix(cleaned);
      if (prefix) {
        return { value: JSON.parse(prefix) as T, recovered: true };
      }
      throw err;
    }
  }

  async syncOnce(): Promise<SyncReport> {
    const report: SyncReport = {
      uploadedPages: 0,
      downloadedPages: 0,
      conflictsCreated: 0,
      errors: [],
    };

    const now = nowIso();
    const outbox = await this.ctx.getOutbox();
    const pendingPageIds = new Set(
      outbox.filter((o) => o.entityType === 'page').map((o) => o.entityId),
    );

    // 1. Pull remote delta changes (deduplicate repeated paths keeping latest entry)
    const cursor = await this.ctx.getCursor();
    const delta = await this.provider.deltaChanges(cursor);
    const dedupMap = new Map<string, (typeof delta.entries)[number]>();
    for (const entry of delta.entries) {
      dedupMap.set(entry.path, entry);
    }
    const entries = Array.from(dedupMap.values());

    const local = this.ctx.getLocalState();
    const localPageMap = new Map(local.pages.map((p) => [p.id, p]));
    const prevEtags: Record<string, string> = (await this.ctx.getRemoteEtags?.()) ?? {};
    const nextEtags: Record<string, string> = { ...prevEtags };
    const updatedRemotePages: Page[] = [];
    const remotePageEntries = entries.filter(
      (e) => !e.deleted && e.path.startsWith('pages/'),
    );
    const remoteAssetSet = new Set(
      entries
        .filter((e) => !e.deleted && e.path.startsWith('assets/'))
        .map((e) => e.path.slice('assets/'.length)),
    );
    const remotePageIds = new Set<string>();
    let manifestNeedsHeal = false;

    for (const entry of entries) {
      if (entry.deleted) continue;

      if (entry.path === 'manifest.json' || entry.path === 'manifest.enc') {
        if (entry.etag && prevEtags[entry.path] === entry.etag) {
          continue;
        }
        const bytes = await this.provider.get(entry.path);
        if (bytes) {
          try {
            const { value: manifest, recovered } = await this.decodeJson<SyncManifest>(bytes);
            if (recovered) manifestNeedsHeal = true;
            const currentLocal = this.ctx.getLocalState();
            await this.ctx.applyRemote({
              notebooks: mergeByUpdatedAt(currentLocal.notebooks, manifest.notebooks),
              sectionGroups: mergeByUpdatedAt(currentLocal.sectionGroups, manifest.sectionGroups),
              sections: mergeByUpdatedAt(currentLocal.sections, manifest.sections),
              meetings: Array.isArray(manifest.meetings) ? manifest.meetings : undefined,
              tasks: Array.isArray(manifest.tasks) ? manifest.tasks : undefined,
              inkSamples: Array.isArray(manifest.inkSamples) ? manifest.inkSamples : undefined,
            });
            if (entry.etag) nextEtags[entry.path] = entry.etag;
          } catch (err) {
            manifestNeedsHeal = true;
            report.errors.push(
              `فایل فهرست همگام‌سازی آسیب‌دیده بود و در حال بازسازی خودکار است: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
        continue;
      }

      if (entry.path.startsWith('pages/')) {
        const inferredId = entry.path
          .slice('pages/'.length)
          .replace(/\.(json|enc)$/i, '');
        if (
          entry.etag &&
          prevEtags[entry.path] === entry.etag &&
          localPageMap.has(inferredId)
        ) {
          remotePageIds.add(inferredId);
          continue;
        }
        const bytes = await this.provider.get(entry.path);
        if (!bytes) continue;
        let remotePage: Page;
        try {
          const decoded = await this.decodeJson<Page>(bytes);
          remotePage = decoded.value;
          if (decoded.recovered) {
            await this.provider.put(entry.path, await this.encodeJson(stripLocalBaseMeta(remotePage)));
          }
        } catch (err) {
          report.errors.push(
            `خطا در خواندن فایل صفحه (${entry.path}): ${err instanceof Error ? err.message : String(err)}`,
          );
          continue;
        }
        if (entry.etag) nextEtags[entry.path] = entry.etag;
        remotePageIds.add(remotePage.id);
        const localPage = localPageMap.get(remotePage.id);

        // Download missing attachments and canvasImages
        const assetEntries = new Map<string, string>();
        for (const att of remotePage.attachments ?? []) assetEntries.set(att.hash, att.mimeType);
        for (const im of remotePage.canvasImages ?? []) assetEntries.set(im.hash, im.mimeType);
        for (const [hash, mimeType] of assetEntries.entries()) {
          const exists = await this.ctx.readAsset(hash);
          if (!exists) {
            const assetBytes = await this.provider.get(`assets/${hash}`);
            if (assetBytes) {
              await this.ctx.saveAsset(assetBytes, mimeType);
            }
          }
        }

        if (!localPage) {
          updatedRemotePages.push(withSyncedBase(remotePage));
          report.downloadedPages++;
          continue;
        }

        // Identical meaningful content: never create conflict copies! Just sync base & drop redundant outbox.
        if (pagesContentEqual(localPage, remotePage)) {
          if (pendingPageIds.has(remotePage.id)) {
            await this.ctx.deleteOutbox(`page:${remotePage.id}`);
            pendingPageIds.delete(remotePage.id);
          }
          if (isRemoteStrictlyNewer(remotePage, localPage) || localPage.baseRevision !== remotePage.revision) {
            const chosen = isRemoteStrictlyNewer(remotePage, localPage) ? remotePage : localPage;
            updatedRemotePages.push({
              ...chosen,
              baseRevision: remotePage.revision,
              baseDeviceId: remotePage.deviceId,
            });
          }
          continue;
        }

        const isPendingLocal = pendingPageIds.has(remotePage.id);
        const isAlreadyConflictCopy =
          Boolean(localPage.conflictOfPageId) || Boolean(remotePage.conflictOfPageId);

        // 1) Exact base-revision check (100% immune to clock skew!):
        //    If the remote server STILL holds the exact revision we last pulled/uploaded,
        //    then our local edit is purely sequential on top of remote — NEVER a conflict!
        const remoteUnchangedSinceBase =
          localPage.baseRevision !== undefined &&
          localPage.baseRevision === remotePage.revision &&
          (!localPage.baseDeviceId || localPage.baseDeviceId === remotePage.deviceId);

        if (isPendingLocal && remoteUnchangedSinceBase) {
          continue;
        }

        // 2) Fallback sequential dominance check (for legacy pages without baseRevision yet):
        const localStrictlyDominates =
          localPage.revision > remotePage.revision && localPage.updatedAt >= remotePage.updatedAt;

        if (isPendingLocal && localStrictlyDominates) {
          continue;
        }

        // 3) True concurrent conflict: both devices diverged independently
        if (
          isPendingLocal &&
          !isAlreadyConflictCopy &&
          remotePage.deviceId !== localPage.deviceId &&
          (remotePage.revision >= localPage.revision || remotePage.updatedAt > localPage.updatedAt)
        ) {
          const remoteIsNewer = remotePage.updatedAt >= localPage.updatedAt;
          const primary = remoteIsNewer ? remotePage : localPage;
          const loser = remoteIsNewer ? localPage : remotePage;

          // If the losing version is completely blank/empty, don't clutter notebook with an empty conflict copy!
          const alreadyHasSameConflict = local.pages.some(
            (p) => !p.deleted && p.conflictOfPageId === primary.id && pagesContentEqual(p, loser),
          );

          if (isPageMeaningfullyEmpty(loser) || alreadyHasSameConflict) {
            if (remoteIsNewer) {
              await this.ctx.deleteOutbox(`page:${remotePage.id}`);
              pendingPageIds.delete(remotePage.id);
              updatedRemotePages.push(withSyncedBase(primary));
              report.downloadedPages++;
            }
            continue;
          }

          const conflictCopy: Page = {
            ...stripLocalBaseMeta(loser),
            id: createId(),
            title: `${loser.title || 'بدون عنوان'} (کپی تعارض)`,
            conflictOfPageId: primary.id,
            conflictSourceDeviceId: loser.deviceId,
            updatedAt: nowIso(),
            revision: 1,
          };

          const conflictOutbox: SyncOutboxItem = {
            id: `page:${conflictCopy.id}`,
            entityType: 'page',
            entityId: conflictCopy.id,
            operation: 'upsert',
            updatedAt: now,
            attempts: 0,
            nextRetryAt: now,
            lastError: null,
          };
          await this.ctx.upsertOutbox(conflictOutbox);
          outbox.push(conflictOutbox);
          if (remoteIsNewer) {
            await this.ctx.deleteOutbox(`page:${remotePage.id}`);
            pendingPageIds.delete(remotePage.id);
          }

          updatedRemotePages.push(withSyncedBase(primary), withSyncedBase(conflictCopy));
          report.conflictsCreated++;
          report.downloadedPages++;
        } else if (isRemoteStrictlyNewer(remotePage, localPage)) {
          if (isPendingLocal) {
            await this.ctx.deleteOutbox(`page:${remotePage.id}`);
            pendingPageIds.delete(remotePage.id);
          }
          updatedRemotePages.push(withSyncedBase(remotePage));
          report.downloadedPages++;
        }
      }
    }

    if (updatedRemotePages.length > 0) {
      await this.ctx.applyRemote({ pages: updatedRemotePages });
    }

    // 2. Seed existing local pages to a completely empty remote vault on first sync
    const freshLocal = this.ctx.getLocalState();
    const freshPageMap = new Map(freshLocal.pages.map((p) => [p.id, p]));
    let manifestDirty = false;

    const remoteIsEmpty = remotePageEntries.length === 0 && !cursor;
    if (remoteIsEmpty) {
      for (const lp of freshLocal.pages) {
        if (!pendingPageIds.has(lp.id)) {
          const seedItem: SyncOutboxItem = {
            id: `page:${lp.id}`,
            entityType: 'page',
            entityId: lp.id,
            operation: lp.deleted ? 'delete' : 'upsert',
            updatedAt: now,
            attempts: 0,
            nextRetryAt: now,
            lastError: null,
          };
          outbox.push(seedItem);
          pendingPageIds.add(lp.id);
        }
      }
      manifestDirty = true;
    }

    // Guard against fresh device pushing its untouched default welcome page when remote already has real notes
    const skipWelcomeDuplicate =
      !cursor &&
      remotePageIds.size > 0 &&
      freshLocal.pages.filter((p) => !p.deleted && !remotePageIds.has(p.id)).length === 1 &&
      freshLocal.pages.some(
        (p) => !p.deleted && !remotePageIds.has(p.id) && isDefaultUntouchedWelcomePage(p),
      );

    const newlySyncedBases: Array<{ id: string; revision: number; deviceId: string }> = [];

    // 3. Push outbox changes (skip re-uploading assets that already exist remotely)
    for (const item of outbox) {
      if (item.nextRetryAt > now) continue;
      try {
        if (item.entityType === 'manifest') {
          manifestDirty = true;
          await this.ctx.deleteOutbox(item.id);
        } else if (item.entityType === 'page') {
          const page = freshPageMap.get(item.entityId);
          if (page) {
            if (skipWelcomeDuplicate && isDefaultUntouchedWelcomePage(page) && !remotePageIds.has(page.id)) {
              await this.ctx.deleteOutbox(item.id);
              continue;
            }
            const assetHashes = new Set<string>();
            for (const att of page.attachments ?? []) assetHashes.add(att.hash);
            for (const im of page.canvasImages ?? []) assetHashes.add(im.hash);
            for (const hash of assetHashes) {
              if (remoteAssetSet.has(hash)) continue;
              const bytes = await this.ctx.readAsset(hash);
              if (bytes) {
                await this.provider.put(`assets/${hash}`, bytes);
                remoteAssetSet.add(hash);
              }
            }
            const ext = this.ctx.e2eePassphrase ? 'enc' : 'json';
            await this.provider.put(
              `pages/${page.id}.${ext}`,
              await this.encodeJson(stripLocalBaseMeta(page)),
            );
            report.uploadedPages++;
            newlySyncedBases.push({
              id: page.id,
              revision: page.revision,
              deviceId: page.deviceId,
            });
          }
          await this.ctx.deleteOutbox(item.id);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        report.errors.push(msg);
        const attempts = item.attempts + 1;
        await this.ctx.upsertOutbox({
          ...item,
          attempts,
          nextRetryAt: new Date(Date.now() + computeBackoffMs(attempts)).toISOString(),
          lastError: msg,
        });
      }
    }

    if (newlySyncedBases.length > 0 && this.ctx.markPagesSynced) {
      await this.ctx.markPagesSynced(newlySyncedBases);
    }

    const manifestSignature = JSON.stringify({
      nb: freshLocal.notebooks.map((n) => `${n.id}:${n.updatedAt}:${n.deleted ? 1 : 0}`),
      sg: freshLocal.sectionGroups.map((g) => `${g.id}:${g.updatedAt}:${g.deleted ? 1 : 0}`),
      sc: freshLocal.sections.map((s) => `${s.id}:${s.updatedAt}:${s.deleted ? 1 : 0}`),
      mt: (freshLocal.meetings ?? []).map((m) => `${m.id}:${m.updatedAt}`),
      tk: (freshLocal.tasks ?? []).map((t) => `${t.id}:${t.updatedAt}:${t.deleted ? 1 : 0}`),
      ik: (freshLocal.inkSamples ?? []).map((s) => s.id),
    });
    const manifestChangedLocally = prevEtags['__local_manifest_sig'] !== manifestSignature;

    if (
      manifestDirty ||
      manifestNeedsHeal ||
      manifestChangedLocally ||
      report.uploadedPages > 0 ||
      (!cursor && remoteIsEmpty)
    ) {
      const manifest: SyncManifest = {
        schemaVersion: 1,
        updatedAt: nowIso(),
        notebooks: freshLocal.notebooks,
        sectionGroups: freshLocal.sectionGroups,
        sections: freshLocal.sections,
        meetings: freshLocal.meetings,
        tasks: freshLocal.tasks,
        inkSamples: freshLocal.inkSamples,
      };
      const mName = this.ctx.e2eePassphrase ? 'manifest.enc' : 'manifest.json';
      await this.provider.put(mName, await this.encodeJson(manifest));
      nextEtags['__local_manifest_sig'] = manifestSignature;
      delete nextEtags[mName];
    }

    if (report.errors.length === 0) {
      await this.ctx.setRemoteEtags?.(nextEtags);
      await this.ctx.setCursor(delta.nextCursor);
    }
    return report;
  }
}
