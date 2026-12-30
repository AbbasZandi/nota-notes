import { base64ToBytes, bytesToBase64 } from '@core/crypto/e2ee';
import { formatLocalYmd } from '@core/jalali/jalali';
import type { Page } from '@core/models/types';
import { getPlatform } from '@platform/index';
import { useCalendarStore } from '@store/useCalendarStore';
import { useHandwritingStore } from '@store/useHandwritingStore';
import { useNotebookStore } from '@store/useNotebookStore';
import { useSettingsStore } from '@store/useSettingsStore';
import { useTaskStore } from '@store/useTaskStore';
import {
  exportBackupBundleAsync,
  exportPageToMarkdown,
  parseAndVerifyBackupJsonAsync,
  type BackupAssetBlob,
} from './exportImport';

export type RestoreMode = 'merge' | 'replace';

export interface BackupActionResult {
  completed: boolean;
  title: string;
  message: string;
}

const PRE_RESTORE_SNAPSHOT_KEY = 'last_pre_restore_snapshot_v2';

export async function exportFullBackup(): Promise<BackupActionResult> {
  const nb = useNotebookStore.getState();
  await nb.flushPendingSaves();
  await getPlatform().storage.checkpoint?.();

  const assetMap = new Map<string, string>();
  for (const p of nb.pages) {
    for (const a of p.attachments ?? []) assetMap.set(a.hash, a.mimeType);
    for (const im of p.canvasImages ?? []) assetMap.set(im.hash, im.mimeType);
  }
  const assets: BackupAssetBlob[] = [];
  for (const [hash, mimeType] of assetMap.entries()) {
    const bytes = await getPlatform().fileSystem.readAsset(hash);
    if (bytes && bytes.length > 0) {
      assets.push({ hash, mimeType, base64: bytesToBase64(bytes) });
    }
  }

  const meetings = useCalendarStore.getState().meetings;
  const tasks = useTaskStore.getState().allTasks;
  const inkSamples = useHandwritingStore.getState().samples;
  const settings = useSettingsStore.getState().exportSettingsSnapshot();

  const json = await exportBackupBundleAsync({
    notebooks: nb.notebooks,
    sectionGroups: nb.sectionGroups,
    sections: nb.sections,
    pages: nb.pages,
    meetings,
    tasks,
    inkSamples,
    settings,
    assets,
  });

  const saved = await getPlatform().dialogs.saveFile(
    `nota-backup-${formatLocalYmd()}.json`,
    json,
    [{ name: 'Nota Backup (JSON)', extensions: ['json'] }],
  );

  if (!saved) {
    return {
      completed: false,
      title: 'لغو پشتیبان‌گیری',
      message: 'ذخیره فایل پشتیبان توسط کاربر لغو شد.',
    };
  }

  return {
    completed: true,
    title: 'پشتیبان‌گیری کامل انجام شد',
    message: `${nb.notebooks.length} دفترچه، ${nb.pages.length} صفحه، ${assets.length} فایل، ${meetings.length} جلسه و ${tasks.filter((t) => !t.deleted).length} تسک با امضای یکپارچگی ذخیره شد.`,
  };
}

async function savePreRestoreSafetySnapshot(): Promise<void> {
  try {
    const nb = useNotebookStore.getState();
    const snapshot = {
      savedAt: new Date().toISOString(),
      notebooks: nb.notebooks,
      sectionGroups: nb.sectionGroups,
      sections: nb.sections,
      pages: nb.pages,
      meetings: useCalendarStore.getState().meetings,
      tasks: useTaskStore.getState().allTasks,
      inkSamples: useHandwritingStore.getState().samples,
      settings: useSettingsStore.getState().exportSettingsSnapshot(),
    };
    await getPlatform().storage.setMeta(PRE_RESTORE_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // non-fatal safety snapshot
  }
}

export async function restoreFullBackup(mode: RestoreMode = 'merge'): Promise<BackupActionResult> {
  const files = await getPlatform().dialogs.pickFiles({ accept: ['.json'], multiple: false });
  const file = files[0];
  if (!file) {
    return {
      completed: false,
      title: 'لغو بازیابی',
      message: 'هیچ فایلی انتخاب نشد.',
    };
  }

  const raw = new TextDecoder().decode(file.bytes);
  const bundle = await parseAndVerifyBackupJsonAsync(raw);

  // Restore binary assets first and track any hash remapping
  const hashRemap = new Map<string, string>();
  let restoredAssets = 0;
  for (const asset of bundle.assets ?? []) {
    const saved = await getPlatform().fileSystem.saveAsset(
      base64ToBytes(asset.base64),
      asset.mimeType,
      false,
    );
    restoredAssets += 1;
    if (asset.hash && saved.hash !== asset.hash) {
      hashRemap.set(asset.hash, saved.hash);
    }
  }

  const remappedPages =
    hashRemap.size > 0
      ? bundle.pages.map((p) => ({
          ...p,
          attachments: p.attachments.map((a) => ({
            ...a,
            hash: hashRemap.get(a.hash) ?? a.hash,
          })),
          canvasImages: (p.canvasImages ?? []).map((im) => ({
            ...im,
            hash: hashRemap.get(im.hash) ?? im.hash,
          })),
        }))
      : bundle.pages;

  if (mode === 'replace') {
    await savePreRestoreSafetySnapshot();
    await useNotebookStore.getState().replaceLocalEntities({
      notebooks: bundle.notebooks,
      sectionGroups: bundle.sectionGroups,
      sections: bundle.sections,
      pages: remappedPages,
    });
    await useCalendarStore.getState().replaceAllMeetings(bundle.meetings ?? []);
    useTaskStore.getState().replaceAllTasks(bundle.tasks ?? []);
    await useHandwritingStore.getState().replaceAllSamples(bundle.inkSamples ?? []);
    if (bundle.settings) {
      useSettingsStore.getState().applySettingsSnapshot(bundle.settings);
    }
  } else {
    await useNotebookStore.getState().importLocalEntities({
      notebooks: bundle.notebooks,
      sectionGroups: bundle.sectionGroups,
      sections: bundle.sections,
      pages: remappedPages,
    });
    if (bundle.meetings && bundle.meetings.length > 0) {
      await useCalendarStore.getState().mergeMeetings(bundle.meetings);
    }
    if (bundle.tasks && bundle.tasks.length > 0) {
      useTaskStore.getState().mergeTasks(bundle.tasks);
    }
    if (bundle.inkSamples && bundle.inkSamples.length > 0) {
      await useHandwritingStore.getState().mergeSamples(bundle.inkSamples);
    }
    if (bundle.settings) {
      useSettingsStore.getState().applySettingsSnapshot(bundle.settings);
    }
  }

  await getPlatform().storage.checkpoint?.();

  const activeTasksCount = (bundle.tasks ?? []).filter((t) => !t.deleted).length;
  return {
    completed: true,
    title: mode === 'replace' ? 'بازیابی کامل (جایگزینی) انجام شد' : 'بازیابی و ادغام انجام شد',
    message: `${bundle.notebooks.length} دفترچه، ${bundle.pages.length} صفحه، ${restoredAssets} فایل، ${bundle.meetings?.length ?? 0} جلسه و ${activeTasksCount} تسک بازیابی شد.`,
  };
}

export async function exportActivePageMarkdown(page: Page): Promise<BackupActionResult> {
  await useNotebookStore.getState().flushPendingSaves();
  const md = exportPageToMarkdown(page);
  const saved = await getPlatform().dialogs.saveFile(`${page.title || 'note'}.md`, md, [
    { name: 'Markdown', extensions: ['md'] },
  ]);
  if (!saved) {
    return {
      completed: false,
      title: 'لغو خروجی',
      message: 'ذخیره فایل Markdown لغو شد.',
    };
  }
  return {
    completed: true,
    title: 'خروجی Markdown ذخیره شد',
    message: `صفحه «${page.title || 'بدون عنوان'}» ذخیره شد.`,
  };
}

export async function importOneNoteIntoSection(): Promise<BackupActionResult> {
  const nb = useNotebookStore.getState();
  const activeNbIds = new Set(nb.notebooks.filter((n) => !n.deleted).map((n) => n.id));
  const targetSecId =
    nb.selectedSectionId ??
    nb.sections.find((s) => !s.deleted && activeNbIds.has(s.notebookId))?.id;
  if (!targetSecId) {
    throw new Error('ابتدا یک بخش فعال ایجاد یا انتخاب کنید.');
  }
  const files = await getPlatform().dialogs.pickFiles({
    accept: ['.html', '.htm', '.mht', '.mhtml', '.one', '.onepkg'],
    multiple: false,
  });
  const file = files[0];
  if (!file) {
    return {
      completed: false,
      title: 'لغو وارد کردن',
      message: 'هیچ فایلی انتخاب نشد.',
    };
  }
  const { importOneNoteFile } = await import('@core/export/oneNoteImport');
  const maxOrder = nb.pages
    .filter((p) => p.sectionId === targetSecId)
    .reduce((m, p) => Math.max(m, p.order), -1);
  const result = await importOneNoteFile(
    file.name,
    file.bytes,
    targetSecId,
    nb.deviceId || 'desktop-import',
    (data, mimeType, optimize) => getPlatform().fileSystem.saveAsset(data, mimeType, optimize),
  );
  const orderedPages = result.pages.map((p, idx) => ({ ...p, order: maxOrder + 1 + idx }));
  await nb.importLocalEntities({ pages: orderedPages });
  if (orderedPages[0]) {
    nb.selectPage(orderedPages[0].id);
  }
  return {
    completed: true,
    title: 'وارد کردن از OneNote',
    message:
      result.warnings[0] ||
      `صفحه «${orderedPages[0]?.title || file.name}» با موفقیت اضافه شد.`,
  };
}
