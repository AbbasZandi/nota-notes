import { create } from 'zustand';
import {
  createId,
  nowIso,
  SECTION_COLORS,
  type Notebook,
  type Page,
  type Section,
  type SectionGroup,
  type SyncOutboxItem,
} from '@core/models/types';
import { extractTextFromTipTap, normalizePersian } from '@core/search/persianNormalizer';
import { pagesContentEqual } from '@core/sync/SyncEngine';
import { getPlatform } from '@platform/index';

export type SaveStatus = 'saved' | 'saving' | 'error';

interface NotebookState {
  deviceId: string;
  notebooks: Notebook[];
  sectionGroups: SectionGroup[];
  sections: Section[];
  pages: Page[];
  selectedNotebookId: string | null;
  selectedSectionId: string | null;
  selectedPageId: string | null;
  showRecycleBin: boolean;
  saveStatus: SaveStatus;
  loaded: boolean;
  canUndo: boolean;
  canRedo: boolean;

  undoGlobal: () => Promise<void>;
  redoGlobal: () => Promise<void>;
  loadAll: () => Promise<void>;
  selectNotebook: (id: string) => void;
  selectSection: (id: string) => void;
  selectPage: (id: string) => void;
  setShowRecycleBin: (show: boolean) => void;

  createNotebook: (title: string) => Promise<Notebook>;
  renameNotebook: (id: string, title: string) => Promise<void>;
  setNotebookColor: (id: string, color: string) => Promise<void>;
  deleteNotebook: (id: string) => Promise<void>;

  createSectionGroup: (notebookId: string, title: string) => Promise<SectionGroup>;
  renameSectionGroup: (id: string, title: string) => Promise<void>;
  deleteSectionGroup: (id: string) => Promise<void>;

  createSection: (notebookId: string, title: string, sectionGroupId?: string | null) => Promise<Section>;
  renameSection: (id: string, title: string) => Promise<void>;
  setSectionColor: (id: string, color: string) => Promise<void>;
  moveSectionToGroup: (sectionId: string, sectionGroupId: string | null) => Promise<void>;
  reorderSections: (notebookId: string, orderedIds: string[]) => Promise<void>;
  deleteSection: (id: string) => Promise<void>;

  createPage: (
    sectionId: string,
    title?: string,
    options?: {
      parentPageId?: string | null;
      containers?: Page['containers'];
      tags?: string[];
      reminderAt?: string | null;
    },
  ) => Promise<Page>;
  updatePage: (id: string, patch: Partial<Page>, immediate?: boolean) => void;
  flushPendingSaves: () => Promise<void>;
  reorderPages: (sectionId: string, orderedIds: string[]) => Promise<void>;
  movePageToSection: (pageId: string, targetSectionId: string) => Promise<void>;
  togglePageIndent: (pageId: string) => Promise<void>;
  deletePage: (id: string) => Promise<void>;

  restoreItem: (type: 'notebook' | 'section' | 'page', id: string) => Promise<void>;
  permanentDeleteItem: (type: 'notebook' | 'section' | 'page', id: string) => Promise<void>;
  applyRemoteEntities: (data: {
    notebooks?: Notebook[];
    sectionGroups?: SectionGroup[];
    sections?: Section[];
    pages?: Page[];
  }) => Promise<void>;
  markPagesSynced: (
    synced: Array<{ id: string; revision: number; deviceId: string }>,
  ) => Promise<void>;
  importLocalEntities: (data: {
    notebooks?: Notebook[];
    sectionGroups?: SectionGroup[];
    sections?: Section[];
    pages?: Page[];
  }) => Promise<void>;
  replaceLocalEntities: (data: {
    notebooks: Notebook[];
    sectionGroups: SectionGroup[];
    sections: Section[];
    pages: Page[];
  }) => Promise<void>;
}

const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingPages = new Map<string, Page>();
let loadAllPromise: Promise<void> | null = null;

interface HistorySnapshot {
  notebooks: Notebook[];
  sectionGroups: SectionGroup[];
  sections: Section[];
  pages: Page[];
  selectedNotebookId: string | null;
  selectedSectionId: string | null;
  selectedPageId: string | null;
}

const MAX_HISTORY = 60;
let historyPast: HistorySnapshot[] = [];
let historyFuture: HistorySnapshot[] = [];
let lastCoalesceKey: string | null = null;
let lastCoalesceAt = 0;
let suppressHistoryDepth = 0;

export function breakHistoryCoalesce(): void {
  lastCoalesceKey = null;
}

function captureSnapshot(state: NotebookState): HistorySnapshot {
  return {
    notebooks: state.notebooks,
    sectionGroups: state.sectionGroups,
    sections: state.sections,
    pages: state.pages,
    selectedNotebookId: state.selectedNotebookId,
    selectedSectionId: state.selectedSectionId,
    selectedPageId: state.selectedPageId,
  };
}

function recordHistory(state: NotebookState, coalesceKey?: string): { canUndo: boolean; canRedo: boolean } {
  if (suppressHistoryDepth > 0) {
    return { canUndo: historyPast.length > 0, canRedo: historyFuture.length > 0 };
  }
  const now = Date.now();
  if (coalesceKey && lastCoalesceKey === coalesceKey && now - lastCoalesceAt < 900) {
    lastCoalesceAt = now;
    historyFuture = [];
    return { canUndo: historyPast.length > 0, canRedo: false };
  }
  historyPast = [...historyPast.slice(-(MAX_HISTORY - 1)), captureSnapshot(state)];
  historyFuture = [];
  lastCoalesceKey = coalesceKey ?? null;
  lastCoalesceAt = now;
  return { canUndo: true, canRedo: false };
}

async function syncDiffToStorage(prev: HistorySnapshot, next: HistorySnapshot): Promise<void> {
  const storage = getPlatform().storage;
  const prevNbMap = new Map(prev.notebooks.map((n) => [n.id, n]));
  const prevSecMap = new Map(prev.sections.map((s) => [s.id, s]));
  const prevPageMap = new Map(prev.pages.map((p) => [p.id, p]));

  for (const nb of next.notebooks) {
    if (prevNbMap.get(nb.id) !== nb) {
      await storage.upsertItem('notebooks', nb);
      await enqueueOutbox('manifest', nb.id, nb.deleted ? 'delete' : 'upsert');
    }
  }
  for (const sec of next.sections) {
    if (prevSecMap.get(sec.id) !== sec) {
      await storage.upsertItem('sections', sec);
      await enqueueOutbox('manifest', sec.id, sec.deleted ? 'delete' : 'upsert');
    }
  }
  for (const page of next.pages) {
    if (prevPageMap.get(page.id) !== page) {
      await persistPageNow(page, next.sections, next.notebooks);
    }
  }
}

function cancelPendingPageTimer(id: string): Page | undefined {
  const timer = pendingTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    pendingTimers.delete(id);
  }
  const pending = pendingPages.get(id);
  pendingPages.delete(id);
  return pending;
}

async function ensureDeviceId(): Promise<string> {
  const storage = getPlatform().storage;
  let id = await storage.getMeta('deviceId');
  if (!id) {
    id = createId();
    await storage.setMeta('deviceId', id);
  }
  return id;
}

async function enqueueOutbox(
  entityType: SyncOutboxItem['entityType'],
  entityId: string,
  operation: SyncOutboxItem['operation'],
): Promise<void> {
  const storage = getPlatform().storage;
  const item: SyncOutboxItem = {
    id: `${entityType}:${entityId}`,
    entityType,
    entityId,
    operation,
    updatedAt: nowIso(),
    attempts: 0,
    nextRetryAt: nowIso(),
    lastError: null,
  };
  await storage.upsertItem('outbox', item);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('nota:local-change'));
  }
}

async function indexPageInStorage(
  page: Page,
  sections: Section[],
  notebooks?: Notebook[],
): Promise<void> {
  const section = sections.find((s) => s.id === page.sectionId);
  const notebookId = section?.notebookId ?? '';
  const notebook = notebooks?.find((n) => n.id === notebookId);
  const effectivelyDeleted = Boolean(
    page.deleted ||
      (section && section.deleted) ||
      (notebook && notebook.deleted),
  );
  const bodyText = (page.containers ?? []).map((c) => extractTextFromTipTap(c.content)).join('\n');
  await getPlatform().storage.indexPageFts(
    page.id,
    page.sectionId,
    notebookId,
    normalizePersian(page.title),
    normalizePersian(bodyText),
    page.tags ?? [],
    page.updatedAt,
    effectivelyDeleted,
  );
}

async function persistPageNow(
  page: Page,
  sections: Section[],
  notebooks?: Notebook[],
): Promise<void> {
  const storage = getPlatform().storage;
  await storage.upsertItem('pages', page);
  await indexPageInStorage(page, sections, notebooks);
  await enqueueOutbox('page', page.id, page.deleted ? 'delete' : 'upsert');
}

function reconcileSelection(state: {
  notebooks: Notebook[];
  sections: Section[];
  pages: Page[];
  selectedNotebookId: string | null;
  selectedSectionId: string | null;
  selectedPageId: string | null;
}): {
  selectedNotebookId: string | null;
  selectedSectionId: string | null;
  selectedPageId: string | null;
} {
  const activeNbs = state.notebooks.filter((n) => !n.deleted);
  const nb =
    activeNbs.find((n) => n.id === state.selectedNotebookId) ?? activeNbs[0] ?? null;
  const activeSecs = nb
    ? state.sections.filter((s) => !s.deleted && s.notebookId === nb.id)
    : [];
  const sec =
    activeSecs.find((s) => s.id === state.selectedSectionId) ?? activeSecs[0] ?? null;
  const activePgs = sec
    ? state.pages.filter((p) => !p.deleted && p.sectionId === sec.id)
    : [];
  const pg =
    activePgs.find((p) => p.id === state.selectedPageId) ?? activePgs[0] ?? null;
  return {
    selectedNotebookId: nb?.id ?? null,
    selectedSectionId: sec?.id ?? null,
    selectedPageId: pg?.id ?? null,
  };
}

export const useNotebookStore = create<NotebookState>((set, get) => ({
  deviceId: '',
  notebooks: [],
  sectionGroups: [],
  sections: [],
  pages: [],
  selectedNotebookId: null,
  selectedSectionId: null,
  selectedPageId: null,
  showRecycleBin: false,
  saveStatus: 'saved',
  loaded: false,
  canUndo: false,
  canRedo: false,

  undoGlobal: async () => {
    if (historyPast.length === 0) return;
    const prev = historyPast[historyPast.length - 1]!;
    historyPast = historyPast.slice(0, -1);
    const currentSnap = captureSnapshot(get());
    historyFuture = [...historyFuture.slice(-(MAX_HISTORY - 1)), currentSnap];
    lastCoalesceKey = null;

    for (const id of Array.from(pendingTimers.keys())) {
      cancelPendingPageTimer(id);
    }

    set({
      notebooks: prev.notebooks,
      sectionGroups: prev.sectionGroups,
      sections: prev.sections,
      pages: prev.pages,
      selectedNotebookId: prev.selectedNotebookId,
      selectedSectionId: prev.selectedSectionId,
      selectedPageId: prev.selectedPageId,
      showRecycleBin: false,
      canUndo: historyPast.length > 0,
      canRedo: historyFuture.length > 0,
      saveStatus: 'saving',
    });

    try {
      await syncDiffToStorage(currentSnap, prev);
      set({ saveStatus: 'saved' });
    } catch {
      set({ saveStatus: 'error' });
    }
  },

  redoGlobal: async () => {
    if (historyFuture.length === 0) return;
    const next = historyFuture[historyFuture.length - 1]!;
    historyFuture = historyFuture.slice(0, -1);
    const currentSnap = captureSnapshot(get());
    historyPast = [...historyPast.slice(-(MAX_HISTORY - 1)), currentSnap];
    lastCoalesceKey = null;

    for (const id of Array.from(pendingTimers.keys())) {
      cancelPendingPageTimer(id);
    }

    set({
      notebooks: next.notebooks,
      sectionGroups: next.sectionGroups,
      sections: next.sections,
      pages: next.pages,
      selectedNotebookId: next.selectedNotebookId,
      selectedSectionId: next.selectedSectionId,
      selectedPageId: next.selectedPageId,
      showRecycleBin: false,
      canUndo: historyPast.length > 0,
      canRedo: historyFuture.length > 0,
      saveStatus: 'saving',
    });

    try {
      await syncDiffToStorage(currentSnap, next);
      set({ saveStatus: 'saved' });
    } catch {
      set({ saveStatus: 'error' });
    }
  },

  loadAll: async () => {
    if (loadAllPromise) return loadAllPromise;
    loadAllPromise = (async () => {
      const storage = getPlatform().storage;
    await storage.init();
    const deviceId = await ensureDeviceId();

    let notebooks = await storage.getAllItems<Notebook>('notebooks');
    let sectionGroups = await storage.getAllItems<SectionGroup>('sectionGroups');
    let sections = await storage.getAllItems<Section>('sections');
    let pages = await storage.getAllItems<Page>('pages');

    if (notebooks.length === 0) {
      const ts = nowIso();
      const nbId = createId();
      const secId = createId();
      const pageId = createId();

      const defaultNb: Notebook = {
        id: nbId,
        title: 'دفترچه شخصی',
        color: SECTION_COLORS[0],
        order: 0,
        createdAt: ts,
        updatedAt: ts,
        revision: 1,
        deviceId,
        deleted: false,
        deletedAt: null,
      };
      const defaultSec: Section = {
        id: secId,
        notebookId: nbId,
        sectionGroupId: null,
        title: 'یادداشت‌های روزانه',
        color: SECTION_COLORS[0],
        order: 0,
        createdAt: ts,
        updatedAt: ts,
        revision: 1,
        deviceId,
        deleted: false,
        deletedAt: null,
      };
      const welcomePage: Page = {
        id: pageId,
        sectionId: secId,
        parentPageId: null,
        title: 'خوش آمدید به نوتا',
        order: 0,
        tags: ['مهم'],
        dueDate: null,
        reminderAt: null,
        completed: false,
        containers: [
          {
            id: createId(),
            x: 12,
            y: 16,
            width: 520,
            height: 44,
            zIndex: 1,
            dir: 'rtl',
            content: {
              type: 'doc',
              content: [
                {
                  type: 'heading',
                  attrs: { level: 2 },
                  content: [{ type: 'text', text: 'دفترچه یادداشت هوشمند فارسی و آفلاین' }],
                },
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: 'اینجا می‌توانید یادداشت‌های خود را با پشتیبانی کامل از راست‌به‌چپ (RTL)، تقویم شمسی، دست‌خط و همگام‌سازی مستقیم با OneDrive یا Dropbox بنویسید.',
                    },
                  ],
                },
              ],
            },
          },
        ],
        inkStrokes: [],
        attachments: [],
        createdAt: ts,
        updatedAt: ts,
        revision: 1,
        deviceId,
        deleted: false,
        deletedAt: null,
      };

      await storage.upsertItem('notebooks', defaultNb);
      await storage.upsertItem('sections', defaultSec);
      await storage.upsertItem('pages', welcomePage);
      await indexPageInStorage(welcomePage, [defaultSec]);

      notebooks = [defaultNb];
      sections = [defaultSec];
      pages = [welcomePage];
      sectionGroups = [];
    }

    notebooks.sort((a, b) => a.order - b.order);
    sectionGroups.sort((a, b) => a.order - b.order);
    sections.sort((a, b) => a.order - b.order);
    pages.sort((a, b) => a.order - b.order);

    const activeNb = notebooks.find((n) => !n.deleted) ?? null;
    const activeSec =
      sections.find((s) => !s.deleted && s.notebookId === activeNb?.id) ?? null;
    const activePage =
      pages.find((p) => !p.deleted && p.sectionId === activeSec?.id) ?? null;

    set({
      deviceId,
      notebooks,
      sectionGroups,
      sections,
      pages,
      selectedNotebookId: activeNb?.id ?? null,
      selectedSectionId: activeSec?.id ?? null,
      selectedPageId: activePage?.id ?? null,
      loaded: true,
    });
    })();
    return loadAllPromise;
  },

  selectNotebook: (id) => {
    const { sections, pages } = get();
    const firstSec = sections.find((s) => !s.deleted && s.notebookId === id) ?? null;
    const firstPage = firstSec
      ? pages.find((p) => !p.deleted && p.sectionId === firstSec.id) ?? null
      : null;
    set({
      selectedNotebookId: id,
      selectedSectionId: firstSec?.id ?? null,
      selectedPageId: firstPage?.id ?? null,
      showRecycleBin: false,
    });
  },

  selectSection: (id) => {
    const { pages } = get();
    const firstPage = pages.find((p) => !p.deleted && p.sectionId === id) ?? null;
    set({
      selectedSectionId: id,
      selectedPageId: firstPage?.id ?? null,
      showRecycleBin: false,
    });
  },

  selectPage: (id) => {
    const page = get().pages.find((p) => p.id === id);
    if (!page) return;
    const sec = get().sections.find((s) => s.id === page.sectionId);
    set({
      selectedNotebookId: sec?.notebookId ?? get().selectedNotebookId,
      selectedSectionId: page.sectionId,
      selectedPageId: id,
      showRecycleBin: false,
    });
  },

  setShowRecycleBin: (showRecycleBin) => set({ showRecycleBin }),

  createNotebook: async (title) => {
    const hist = recordHistory(get());
    const { notebooks, deviceId } = get();
    const ts = nowIso();
    const nb: Notebook = {
      id: createId(),
      title: title.trim() || 'دفترچه جدید',
      color: SECTION_COLORS[notebooks.length % SECTION_COLORS.length] ?? '#7c3aed',
      order: notebooks.length,
      createdAt: ts,
      updatedAt: ts,
      revision: 1,
      deviceId,
      deleted: false,
      deletedAt: null,
    };
    await getPlatform().storage.upsertItem('notebooks', nb);
    await enqueueOutbox('manifest', nb.id, 'upsert');
    set({ notebooks: [...notebooks, nb], selectedNotebookId: nb.id, showRecycleBin: false, ...hist });
    suppressHistoryDepth++;
    try {
      await get().createSection(nb.id, 'بخش جدید');
    } finally {
      suppressHistoryDepth--;
    }
    return nb;
  },

  renameNotebook: async (id, title) => {
    const nb = get().notebooks.find((n) => n.id === id);
    if (!nb) return;
    const hist = recordHistory(get());
    const updated: Notebook = {
      ...nb,
      title: title.trim() || nb.title,
      updatedAt: nowIso(),
      revision: nb.revision + 1,
    };
    await getPlatform().storage.upsertItem('notebooks', updated);
    await enqueueOutbox('manifest', id, 'upsert');
    set({ notebooks: get().notebooks.map((n) => (n.id === id ? updated : n)), ...hist });
  },

  setNotebookColor: async (id, color) => {
    const nb = get().notebooks.find((n) => n.id === id);
    if (!nb) return;
    const hist = recordHistory(get());
    const updated: Notebook = {
      ...nb,
      color,
      updatedAt: nowIso(),
      revision: nb.revision + 1,
    };
    await getPlatform().storage.upsertItem('notebooks', updated);
    await enqueueOutbox('manifest', id, 'upsert');
    set({ notebooks: get().notebooks.map((n) => (n.id === id ? updated : n)), ...hist });
  },

  deleteNotebook: async (id) => {
    const nb = get().notebooks.find((n) => n.id === id);
    if (!nb) return;
    const hist = recordHistory(get());
    const ts = nowIso();
    const updated: Notebook = {
      ...nb,
      deleted: true,
      deletedAt: ts,
      updatedAt: ts,
      revision: nb.revision + 1,
    };
    await getPlatform().storage.upsertItem('notebooks', updated);
    await enqueueOutbox('manifest', id, 'delete');
    const nextNotebooks = get().notebooks.map((n) => (n.id === id ? updated : n));
    const nbSecIds = new Set(
      get()
        .sections.filter((s) => s.notebookId === id)
        .map((s) => s.id),
    );
    for (const p of get().pages) {
      if (nbSecIds.has(p.sectionId)) {
        await indexPageInStorage(p, get().sections, nextNotebooks);
      }
    }
    const fallback = nextNotebooks.find((n) => !n.deleted) ?? null;
    set({ notebooks: nextNotebooks, ...hist });
    if (fallback) {
      if (get().selectedNotebookId === id) {
        get().selectNotebook(fallback.id);
      }
    } else {
      // Ensure user always has a clean workspace if they deleted their last notebook
      suppressHistoryDepth++;
      try {
        await get().createNotebook('دفترچه شخصی');
      } finally {
        suppressHistoryDepth--;
      }
    }
  },

  createSectionGroup: async (notebookId, title) => {
    const { sectionGroups, deviceId } = get();
    const ts = nowIso();
    const group: SectionGroup = {
      id: createId(),
      notebookId,
      title: title.trim() || 'گروه بخش جدید',
      order: sectionGroups.filter((g) => g.notebookId === notebookId).length,
      createdAt: ts,
      updatedAt: ts,
      revision: 1,
      deviceId,
      deleted: false,
      deletedAt: null,
    };
    await getPlatform().storage.upsertItem('sectionGroups', group);
    await enqueueOutbox('manifest', group.id, 'upsert');
    set({ sectionGroups: [...sectionGroups, group] });
    return group;
  },

  renameSectionGroup: async (id, title) => {
    const group = get().sectionGroups.find((g) => g.id === id);
    if (!group) return;
    const updated: SectionGroup = {
      ...group,
      title: title.trim() || group.title,
      updatedAt: nowIso(),
      revision: group.revision + 1,
    };
    await getPlatform().storage.upsertItem('sectionGroups', updated);
    await enqueueOutbox('manifest', id, 'upsert');
    set({ sectionGroups: get().sectionGroups.map((g) => (g.id === id ? updated : g)) });
  },

  deleteSectionGroup: async (id) => {
    const group = get().sectionGroups.find((g) => g.id === id);
    if (!group) return;
    const ts = nowIso();
    const updated: SectionGroup = {
      ...group,
      deleted: true,
      deletedAt: ts,
      updatedAt: ts,
      revision: group.revision + 1,
    };
    await getPlatform().storage.upsertItem('sectionGroups', updated);
    await enqueueOutbox('manifest', id, 'delete');

    // Ungroup any sections belonging to this group so none are orphaned
    const affectedSections = get().sections.filter((s) => s.sectionGroupId === id);
    for (const sec of affectedSections) {
      const nextSec: Section = { ...sec, sectionGroupId: null, updatedAt: ts, revision: sec.revision + 1 };
      await getPlatform().storage.upsertItem('sections', nextSec);
      await enqueueOutbox('manifest', nextSec.id, 'upsert');
    }

    set({
      sectionGroups: get().sectionGroups.map((g) => (g.id === id ? updated : g)),
      sections: get().sections.map((s) =>
        s.sectionGroupId === id ? { ...s, sectionGroupId: null, updatedAt: ts, revision: s.revision + 1 } : s,
      ),
    });
  },

  createSection: async (notebookId, title, sectionGroupId = null) => {
    const hist = recordHistory(get());
    const { sections, deviceId } = get();
    const nbSections = sections.filter((s) => s.notebookId === notebookId);
    const ts = nowIso();
    const sec: Section = {
      id: createId(),
      notebookId,
      sectionGroupId,
      title: title.trim() || 'بخش جدید',
      color: SECTION_COLORS[nbSections.length % SECTION_COLORS.length] ?? '#7c3aed',
      order: nbSections.length,
      createdAt: ts,
      updatedAt: ts,
      revision: 1,
      deviceId,
      deleted: false,
      deletedAt: null,
    };
    await getPlatform().storage.upsertItem('sections', sec);
    await enqueueOutbox('manifest', sec.id, 'upsert');
    set({ sections: [...sections, sec], selectedSectionId: sec.id, showRecycleBin: false, ...hist });
    suppressHistoryDepth++;
    try {
      await get().createPage(sec.id, 'صفحه بدون عنوان');
    } finally {
      suppressHistoryDepth--;
    }
    return sec;
  },

  renameSection: async (id, title) => {
    const sec = get().sections.find((s) => s.id === id);
    if (!sec) return;
    const hist = recordHistory(get());
    const updated: Section = {
      ...sec,
      title: title.trim() || sec.title,
      updatedAt: nowIso(),
      revision: sec.revision + 1,
    };
    await getPlatform().storage.upsertItem('sections', updated);
    await enqueueOutbox('manifest', id, 'upsert');
    set({ sections: get().sections.map((s) => (s.id === id ? updated : s)), ...hist });
  },

  setSectionColor: async (id, color) => {
    const sec = get().sections.find((s) => s.id === id);
    if (!sec) return;
    const hist = recordHistory(get());
    const updated: Section = {
      ...sec,
      color,
      updatedAt: nowIso(),
      revision: sec.revision + 1,
    };
    await getPlatform().storage.upsertItem('sections', updated);
    await enqueueOutbox('manifest', id, 'upsert');
    set({ sections: get().sections.map((s) => (s.id === id ? updated : s)), ...hist });
  },

  moveSectionToGroup: async (sectionId, sectionGroupId) => {
    const sec = get().sections.find((s) => s.id === sectionId);
    if (!sec) return;
    const updated: Section = {
      ...sec,
      sectionGroupId,
      updatedAt: nowIso(),
      revision: sec.revision + 1,
    };
    await getPlatform().storage.upsertItem('sections', updated);
    await enqueueOutbox('manifest', sectionId, 'upsert');
    set({ sections: get().sections.map((s) => (s.id === sectionId ? updated : s)) });
  },

  reorderSections: async (notebookId, orderedIds) => {
    const hist = recordHistory(get());
    const ts = nowIso();
    const updatedMap = new Map<string, Section>();
    const nextSections = get().sections.map((sec) => {
      if (sec.notebookId !== notebookId) return sec;
      const idx = orderedIds.indexOf(sec.id);
      if (idx === -1 || sec.order === idx) return sec;
      const u = { ...sec, order: idx, updatedAt: ts, revision: sec.revision + 1 };
      updatedMap.set(u.id, u);
      return u;
    });
    nextSections.sort((a, b) => a.order - b.order);
    set({ sections: nextSections, ...hist });
    for (const u of updatedMap.values()) {
      await getPlatform().storage.upsertItem('sections', u);
      await enqueueOutbox('manifest', u.id, 'upsert');
    }
  },

  deleteSection: async (id) => {
    const sec = get().sections.find((s) => s.id === id);
    if (!sec) return;
    const hist = recordHistory(get());
    const ts = nowIso();
    const updated: Section = {
      ...sec,
      deleted: true,
      deletedAt: ts,
      updatedAt: ts,
      revision: sec.revision + 1,
    };
    await getPlatform().storage.upsertItem('sections', updated);
    await enqueueOutbox('manifest', id, 'delete');
    const nextSections = get().sections.map((s) => (s.id === id ? updated : s));
    for (const p of get().pages) {
      if (p.sectionId === id) {
        await indexPageInStorage(p, nextSections, get().notebooks);
      }
    }
    set({ sections: nextSections, ...hist });
    if (get().selectedSectionId === id) {
      const fallback = nextSections.find((s) => !s.deleted && s.notebookId === sec.notebookId);
      if (fallback) get().selectSection(fallback.id);
      else set({ selectedSectionId: null, selectedPageId: null });
    }
  },

  createPage: async (sectionId, title = 'صفحه بدون عنوان', options) => {
    const hist = recordHistory(get());
    const { pages, sections, notebooks, deviceId } = get();
    const secPages = pages.filter((p) => p.sectionId === sectionId);
    const maxOrder = secPages.reduce((m, p) => Math.max(m, p.order), -1);
    const ts = nowIso();
    const page: Page = {
      id: createId(),
      sectionId,
      parentPageId: options?.parentPageId ?? null,
      title,
      order: maxOrder + 1,
      tags: options?.tags ?? [],
      dueDate: null,
      reminderAt: options?.reminderAt ?? null,
      completed: false,
      containers: options?.containers ?? [
        {
          id: createId(),
          x: 12,
          y: 16,
          width: 360,
          height: 28,
          zIndex: 1,
          dir: 'rtl',
          content: {
            type: 'doc',
            content: [{ type: 'paragraph' }],
          },
        },
      ],
      inkStrokes: [],
      attachments: [],
      createdAt: ts,
      updatedAt: ts,
      revision: 1,
      deviceId,
      deleted: false,
      deletedAt: null,
    };
    await persistPageNow(page, sections, notebooks);
    set({ pages: [...pages, page], selectedPageId: page.id, showRecycleBin: false, ...hist });
    return page;
  },

  updatePage: (id, patch, immediate = false) => {
    const current = get().pages.find((p) => p.id === id);
    if (!current) return;
    const candidate: Page = {
      ...current,
      ...patch,
    };
    const onlyContainersTouched =
      Object.keys(patch).length === 1 && Object.prototype.hasOwnProperty.call(patch, 'containers');
    const exactContainersSame =
      !patch.containers || JSON.stringify(current.containers) === JSON.stringify(patch.containers);

    // If nothing at all changed (e.g. TipTap mount normalization), ignore completely.
    if (
      pagesContentEqual(current, candidate) &&
      exactContainersSame &&
      candidate.createdAt === current.createdAt &&
      candidate.order === current.order &&
      Boolean(candidate.reminderFired) === Boolean(current.reminderFired)
    ) {
      return;
    }

    // If ONLY transient empty caret containers were added/removed on canvas click without typing any real content,
    // update UI state in memory so caret focuses smoothly, WITHOUT bumping revision or queuing sync outbox!
    if (onlyContainersTouched && pagesContentEqual(current, candidate)) {
      set({
        pages: get().pages.map((p) => (p.id === id ? candidate : p)),
      });
      return;
    }

    const hist = recordHistory(get(), immediate ? undefined : `edit:${id}`);
    const prevMs = Date.parse(current.updatedAt) || 0;
    const monotonicIso = new Date(Math.max(Date.now(), prevMs + 1)).toISOString();
    const updated: Page = {
      ...candidate,
      updatedAt: monotonicIso,
      revision: current.revision + 1,
      deviceId: get().deviceId || current.deviceId,
    };

    set({
      pages: get().pages.map((p) => (p.id === id ? updated : p)),
      saveStatus: 'saving',
      ...hist,
    });

    pendingPages.set(id, updated);
    const prevTimer = pendingTimers.get(id);
    if (prevTimer) clearTimeout(prevTimer);

    const commit = async () => {
      pendingTimers.delete(id);
      const toSave = pendingPages.get(id);
      if (!toSave) return;
      try {
        await persistPageNow(toSave, get().sections, get().notebooks);
        if (pendingPages.get(id) === toSave) {
          pendingPages.delete(id);
        }
        if (pendingPages.size === 0) {
          set({ saveStatus: 'saved' });
        }
      } catch {
        set({ saveStatus: 'error' });
      }
    };

    if (immediate) {
      void commit();
    } else {
      pendingTimers.set(id, setTimeout(() => void commit(), 450));
    }
  },

  flushPendingSaves: async () => {
    try {
      for (const [id, timer] of Array.from(pendingTimers.entries())) {
        clearTimeout(timer);
        pendingTimers.delete(id);
        const page = pendingPages.get(id);
        if (page) {
          await persistPageNow(page, get().sections, get().notebooks);
          if (pendingPages.get(id) === page) {
            pendingPages.delete(id);
          }
        }
      }
      for (const [id, page] of Array.from(pendingPages.entries())) {
        await persistPageNow(page, get().sections, get().notebooks);
        if (pendingPages.get(id) === page) {
          pendingPages.delete(id);
        }
      }
      set({ saveStatus: 'saved' });
    } catch {
      set({ saveStatus: 'error' });
    }
  },

  reorderPages: async (sectionId, orderedIds) => {
    const hist = recordHistory(get());
    const ts = nowIso();
    const updatedPages: Page[] = [];
    const nextPages = get().pages.map((page) => {
      if (page.sectionId !== sectionId) return page;
      const idx = orderedIds.indexOf(page.id);
      if (idx === -1 || page.order === idx) return page;
      const latest = cancelPendingPageTimer(page.id) ?? page;
      const u = { ...latest, order: idx, updatedAt: ts, revision: latest.revision + 1 };
      updatedPages.push(u);
      return u;
    });
    nextPages.sort((a, b) => a.order - b.order);
    set({ pages: nextPages, ...hist });
    for (const u of updatedPages) {
      await persistPageNow(u, get().sections, get().notebooks);
    }
  },

  movePageToSection: async (pageId, targetSectionId) => {
    const { pages, sections, notebooks } = get();
    const targetSec = sections.find((s) => s.id === targetSectionId);
    const current = pages.find((p) => p.id === pageId);
    if (!current || !targetSec || current.sectionId === targetSectionId) return;
    const hist = recordHistory(get());

    const basePage = cancelPendingPageTimer(pageId) ?? current;
    const subpages = pages
      .filter((p) => !p.deleted && p.parentPageId === pageId)
      .sort((a, b) => a.order - b.order);
    const maxTargetOrder = pages
      .filter((p) => p.sectionId === targetSectionId)
      .reduce((m, p) => Math.max(m, p.order), -1);

    const ts = nowIso();
    const updatedParent: Page = {
      ...basePage,
      sectionId: targetSectionId,
      parentPageId: null,
      order: maxTargetOrder + 1,
      updatedAt: ts,
      revision: basePage.revision + 1,
    };

    const updatedSubMap = new Map<string, Page>();
    subpages.forEach((sp, idx) => {
      const latestSp = cancelPendingPageTimer(sp.id) ?? sp;
      updatedSubMap.set(sp.id, {
        ...latestSp,
        sectionId: targetSectionId,
        order: maxTargetOrder + 2 + idx,
        updatedAt: ts,
        revision: latestSp.revision + 1,
      });
    });

    const nextPages = pages
      .map((p) => {
        if (p.id === pageId) return updatedParent;
        return updatedSubMap.get(p.id) ?? p;
      })
      .sort((a, b) => a.order - b.order);

    set({
      pages: nextPages,
      selectedNotebookId: targetSec.notebookId,
      selectedSectionId: targetSectionId,
      selectedPageId: pageId,
      ...hist,
    });

    await persistPageNow(updatedParent, sections, notebooks);
    for (const sp of updatedSubMap.values()) {
      await persistPageNow(sp, sections, notebooks);
    }
  },

  togglePageIndent: async (pageId) => {
    const { pages, sections, notebooks } = get();
    const current = pages.find((p) => p.id === pageId);
    if (!current) return;
    const hist = recordHistory(get());
    const page = cancelPendingPageTimer(pageId) ?? current;
    let nextParent: string | null = null;
    if (!page.parentPageId) {
      const siblings = pages
        .filter((p) => !p.deleted && p.sectionId === page.sectionId && !p.parentPageId)
        .sort((a, b) => a.order - b.order);
      const idx = siblings.findIndex((p) => p.id === pageId);
      if (idx > 0) {
        nextParent = siblings[idx - 1]?.id ?? null;
      }
    }
    const updated: Page = {
      ...page,
      parentPageId: nextParent,
      updatedAt: nowIso(),
      revision: page.revision + 1,
    };
    set({ pages: pages.map((p) => (p.id === pageId ? updated : p)), ...hist });
    await persistPageNow(updated, sections, notebooks);
  },

  deletePage: async (id) => {
    const current = get().pages.find((p) => p.id === id);
    if (!current) return;
    const hist = recordHistory(get());
    const page = cancelPendingPageTimer(id) ?? current;
    const ts = nowIso();
    const updated: Page = {
      ...page,
      deleted: true,
      deletedAt: ts,
      updatedAt: ts,
      revision: page.revision + 1,
    };

    const promotedSubs: Page[] = [];
    const nextPages = get().pages.map((p) => {
      if (p.id === id) return updated;
      if (p.parentPageId === id && !p.deleted) {
        const latestSub = cancelPendingPageTimer(p.id) ?? p;
        const promoted: Page = {
          ...latestSub,
          parentPageId: null,
          updatedAt: ts,
          revision: latestSub.revision + 1,
        };
        promotedSubs.push(promoted);
        return promoted;
      }
      return p;
    });

    await persistPageNow(updated, get().sections, get().notebooks);
    for (const sp of promotedSubs) {
      await persistPageNow(sp, get().sections, get().notebooks);
    }

    set({ pages: nextPages, ...hist });
    if (get().selectedPageId === id) {
      const fallback = nextPages.find((p) => !p.deleted && p.sectionId === page.sectionId);
      set({ selectedPageId: fallback?.id ?? null });
    }
  },

  restoreItem: async (type, id) => {
    const hist = recordHistory(get());
    const storage = getPlatform().storage;
    const ts = nowIso();

    if (type === 'notebook') {
      const nb = get().notebooks.find((n) => n.id === id);
      if (!nb) return;
      const u: Notebook = { ...nb, deleted: false, deletedAt: null, updatedAt: ts, revision: nb.revision + 1 };
      await storage.upsertItem('notebooks', u);
      await enqueueOutbox('manifest', id, 'upsert');
      const nextNotebooks = get().notebooks.map((n) => (n.id === id ? u : n));
      set({ notebooks: nextNotebooks, ...hist });
      const nbSecIds = new Set(
        get()
          .sections.filter((s) => s.notebookId === id)
          .map((s) => s.id),
      );
      for (const p of get().pages) {
        if (nbSecIds.has(p.sectionId)) {
          await indexPageInStorage(p, get().sections, nextNotebooks);
        }
      }
    } else if (type === 'section') {
      const sec = get().sections.find((s) => s.id === id);
      if (!sec) return;
      let nextNotebooks = get().notebooks;
      const parentNb = nextNotebooks.find((n) => n.id === sec.notebookId);
      if (parentNb?.deleted) {
        const restoredNb: Notebook = {
          ...parentNb,
          deleted: false,
          deletedAt: null,
          updatedAt: ts,
          revision: parentNb.revision + 1,
        };
        await storage.upsertItem('notebooks', restoredNb);
        await enqueueOutbox('manifest', restoredNb.id, 'upsert');
        nextNotebooks = nextNotebooks.map((n) => (n.id === restoredNb.id ? restoredNb : n));
      }
      const u: Section = { ...sec, deleted: false, deletedAt: null, updatedAt: ts, revision: sec.revision + 1 };
      await storage.upsertItem('sections', u);
      await enqueueOutbox('manifest', id, 'upsert');
      const nextSections = get().sections.map((s) => (s.id === id ? u : s));
      set({ notebooks: nextNotebooks, sections: nextSections, ...hist });
      for (const p of get().pages) {
        if (p.sectionId === id) {
          await indexPageInStorage(p, nextSections, nextNotebooks);
        }
      }
    } else {
      const current = get().pages.find((p) => p.id === id);
      if (!current) return;
      const page = cancelPendingPageTimer(id) ?? current;
      let nextSections = get().sections;
      let nextNotebooks = get().notebooks;
      const parentSec = nextSections.find((s) => s.id === page.sectionId);
      if (parentSec?.deleted) {
        const restoredSec: Section = {
          ...parentSec,
          deleted: false,
          deletedAt: null,
          updatedAt: ts,
          revision: parentSec.revision + 1,
        };
        await storage.upsertItem('sections', restoredSec);
        await enqueueOutbox('manifest', restoredSec.id, 'upsert');
        nextSections = nextSections.map((s) => (s.id === restoredSec.id ? restoredSec : s));
      }
      const parentNb = parentSec
        ? nextNotebooks.find((n) => n.id === parentSec.notebookId)
        : undefined;
      if (parentNb?.deleted) {
        const restoredNb: Notebook = {
          ...parentNb,
          deleted: false,
          deletedAt: null,
          updatedAt: ts,
          revision: parentNb.revision + 1,
        };
        await storage.upsertItem('notebooks', restoredNb);
        await enqueueOutbox('manifest', restoredNb.id, 'upsert');
        nextNotebooks = nextNotebooks.map((n) => (n.id === restoredNb.id ? restoredNb : n));
      }

      const validParentPage =
        page.parentPageId &&
        get().pages.some(
          (p) => p.id === page.parentPageId && !p.deleted && p.sectionId === page.sectionId,
        );
      const u: Page = {
        ...page,
        parentPageId: validParentPage ? page.parentPageId : null,
        deleted: false,
        deletedAt: null,
        updatedAt: ts,
        revision: page.revision + 1,
      };
      await persistPageNow(u, nextSections, nextNotebooks);
      set({
        notebooks: nextNotebooks,
        sections: nextSections,
        pages: get().pages.map((p) => (p.id === id ? u : p)),
        ...hist,
      });
    }
  },

  permanentDeleteItem: async (type, id) => {
    const storage = getPlatform().storage;
    const fs = getPlatform().fileSystem;
    let removedPages: Page[] = [];

    if (type === 'notebook') {
      const secIds = new Set(
        get()
          .sections.filter((s) => s.notebookId === id)
          .map((s) => s.id),
      );
      const grpIds = get()
        .sectionGroups.filter((g) => g.notebookId === id)
        .map((g) => g.id);
      removedPages = get().pages.filter((p) => secIds.has(p.sectionId));

      for (const p of removedPages) {
        cancelPendingPageTimer(p.id);
        await storage.deleteItem('pages', p.id);
        await storage.deletePageFts(p.id);
      }
      for (const sid of secIds) {
        await storage.deleteItem('sections', sid);
      }
      for (const gid of grpIds) {
        await storage.deleteItem('sectionGroups', gid);
      }
      await storage.deleteItem('notebooks', id);
      await enqueueOutbox('manifest', id, 'delete');

      const nextNotebooks = get().notebooks.filter((n) => n.id !== id);
      const nextGroups = get().sectionGroups.filter((g) => g.notebookId !== id);
      const nextSections = get().sections.filter((s) => s.notebookId !== id);
      const nextPages = get().pages.filter((p) => !secIds.has(p.sectionId));
      set({
        notebooks: nextNotebooks,
        sectionGroups: nextGroups,
        sections: nextSections,
        pages: nextPages,
        ...reconcileSelection({
          notebooks: nextNotebooks,
          sections: nextSections,
          pages: nextPages,
          selectedNotebookId: get().selectedNotebookId,
          selectedSectionId: get().selectedSectionId,
          selectedPageId: get().selectedPageId,
        }),
      });
    } else if (type === 'section') {
      removedPages = get().pages.filter((p) => p.sectionId === id);
      for (const p of removedPages) {
        cancelPendingPageTimer(p.id);
        await storage.deleteItem('pages', p.id);
        await storage.deletePageFts(p.id);
      }
      await storage.deleteItem('sections', id);
      await enqueueOutbox('manifest', id, 'delete');

      const nextSections = get().sections.filter((s) => s.id !== id);
      const nextPages = get().pages.filter((p) => p.sectionId !== id);
      set({
        sections: nextSections,
        pages: nextPages,
        ...reconcileSelection({
          notebooks: get().notebooks,
          sections: nextSections,
          pages: nextPages,
          selectedNotebookId: get().selectedNotebookId,
          selectedSectionId: get().selectedSectionId,
          selectedPageId: get().selectedPageId,
        }),
      });
    } else {
      cancelPendingPageTimer(id);
      const target = get().pages.find((p) => p.id === id);
      if (target) removedPages = [target];
      await storage.deleteItem('pages', id);
      await storage.deletePageFts(id);

      const ts = nowIso();
      const promoted: Page[] = [];
      const nextPages = get()
        .pages.filter((p) => p.id !== id)
        .map((p) => {
          if (p.parentPageId === id) {
            const u = { ...p, parentPageId: null, updatedAt: ts, revision: p.revision + 1 };
            promoted.push(u);
            return u;
          }
          return p;
        });
      for (const sp of promoted) {
        await persistPageNow(sp, get().sections, get().notebooks);
      }
      set({
        pages: nextPages,
        ...reconcileSelection({
          notebooks: get().notebooks,
          sections: get().sections,
          pages: nextPages,
          selectedNotebookId: get().selectedNotebookId,
          selectedSectionId: get().selectedSectionId,
          selectedPageId: get().selectedPageId,
        }),
      });
    }

    // Garbage-collect unreferenced binary assets
    if (removedPages.length > 0) {
      const candidateHashes = new Set<string>();
      for (const rp of removedPages) {
        for (const a of rp.attachments ?? []) candidateHashes.add(a.hash);
        for (const im of rp.canvasImages ?? []) candidateHashes.add(im.hash);
      }
      if (candidateHashes.size > 0) {
        const stillUsed = new Set<string>();
        for (const p of get().pages) {
          for (const a of p.attachments ?? []) stillUsed.add(a.hash);
          for (const im of p.canvasImages ?? []) stillUsed.add(im.hash);
        }
        for (const h of candidateHashes) {
          if (!stillUsed.has(h)) {
            await fs.deleteAsset(h).catch(() => {});
          }
        }
      }
    }
  },

  applyRemoteEntities: async ({ notebooks, sectionGroups, sections, pages }) => {
    const storage = getPlatform().storage;
    let nextNotebooks = get().notebooks;
    let nextGroups = get().sectionGroups;
    let nextSections = get().sections;
    let nextPages = get().pages;

    if (notebooks) {
      const map = new Map(nextNotebooks.map((n) => [n.id, n]));
      for (const n of notebooks) {
        const cur = map.get(n.id);
        if (
          !cur ||
          n.revision > cur.revision ||
          (n.revision === cur.revision && n.updatedAt >= cur.updatedAt)
        ) {
          await storage.upsertItem('notebooks', n);
          map.set(n.id, n);
        }
      }
      nextNotebooks = Array.from(map.values()).sort((a, b) => a.order - b.order);
    }
    if (sectionGroups) {
      const map = new Map(nextGroups.map((g) => [g.id, g]));
      for (const g of sectionGroups) {
        const cur = map.get(g.id);
        if (
          !cur ||
          g.revision > cur.revision ||
          (g.revision === cur.revision && g.updatedAt >= cur.updatedAt)
        ) {
          await storage.upsertItem('sectionGroups', g);
          map.set(g.id, g);
        }
      }
      nextGroups = Array.from(map.values()).sort((a, b) => a.order - b.order);
    }
    if (sections) {
      const map = new Map(nextSections.map((s) => [s.id, s]));
      for (const s of sections) {
        const cur = map.get(s.id);
        if (
          !cur ||
          s.revision > cur.revision ||
          (s.revision === cur.revision && s.updatedAt >= cur.updatedAt)
        ) {
          await storage.upsertItem('sections', s);
          map.set(s.id, s);
        }
      }
      nextSections = Array.from(map.values()).sort((a, b) => a.order - b.order);
    }
    if (pages) {
      const map = new Map(nextPages.map((p) => [p.id, p]));
      for (const p of pages) {
        const cur = map.get(p.id);
        const hasPendingLocal = pendingPages.has(p.id);
        // Never let a stale remote snapshot clobber an active newer local page
        if (hasPendingLocal && cur && cur.revision >= p.revision && cur.updatedAt >= p.updatedAt) {
          continue;
        }
        const onlyBaseUpdated =
          cur &&
          cur.revision === p.revision &&
          cur.updatedAt === p.updatedAt &&
          (cur.baseRevision !== p.baseRevision || cur.baseDeviceId !== p.baseDeviceId);
        if (
          !cur ||
          onlyBaseUpdated ||
          Boolean(p.conflictOfPageId) ||
          p.revision > cur.revision ||
          (p.revision === cur.revision && p.updatedAt >= cur.updatedAt)
        ) {
          cancelPendingPageTimer(p.id);
          await storage.upsertItem('pages', p);
          await indexPageInStorage(p, nextSections, nextNotebooks);
          map.set(p.id, p);
        }
      }
      nextPages = Array.from(map.values()).sort((a, b) => a.order - b.order);
    }

    set({
      notebooks: nextNotebooks,
      sectionGroups: nextGroups,
      sections: nextSections,
      pages: nextPages,
      ...reconcileSelection({
        notebooks: nextNotebooks,
        sections: nextSections,
        pages: nextPages,
        selectedNotebookId: get().selectedNotebookId,
        selectedSectionId: get().selectedSectionId,
        selectedPageId: get().selectedPageId,
      }),
    });
  },

  markPagesSynced: async (synced) => {
    if (synced.length === 0) return;
    const storage = getPlatform().storage;
    const byId = new Map(synced.map((s) => [s.id, s]));
    const updatedList: Page[] = [];
    const nextPages = get().pages.map((p) => {
      const info = byId.get(p.id);
      if (!info) return p;
      if (p.baseRevision === info.revision && p.baseDeviceId === info.deviceId) return p;
      const next: Page = {
        ...p,
        baseRevision: info.revision,
        baseDeviceId: info.deviceId,
      };
      updatedList.push(next);
      return next;
    });
    if (updatedList.length === 0) return;
    for (const up of updatedList) {
      if (!pendingPages.has(up.id)) {
        await storage.upsertItem('pages', up);
      }
    }
    set({ pages: nextPages });
  },

  importLocalEntities: async ({ notebooks, sectionGroups, sections, pages }) => {
    await get().applyRemoteEntities({ notebooks, sectionGroups, sections, pages });
    if (notebooks?.length || sectionGroups?.length || sections?.length) {
      await enqueueOutbox('manifest', 'import', 'upsert');
    }
    if (pages) {
      for (const p of pages) {
        await enqueueOutbox('page', p.id, p.deleted ? 'delete' : 'upsert');
      }
    }
  },

  replaceLocalEntities: async ({ notebooks, sectionGroups, sections, pages }) => {
    await get().flushPendingSaves();
    const storage = getPlatform().storage;
    const sortedNb = [...notebooks].sort((a, b) => a.order - b.order);
    const sortedSg = [...sectionGroups].sort((a, b) => a.order - b.order);
    const sortedSec = [...sections].sort((a, b) => a.order - b.order);
    const sortedPages = [...pages].sort((a, b) => a.order - b.order);

    await storage.replaceCollection('notebooks', sortedNb);
    await storage.replaceCollection('sectionGroups', sortedSg);
    await storage.replaceCollection('sections', sortedSec);
    await storage.replaceCollection('pages', sortedPages);

    for (const p of sortedPages) {
      await indexPageInStorage(p, sortedSec, sortedNb);
    }

    const activeNb = sortedNb.find((n) => !n.deleted) ?? null;
    const activeSec =
      sortedSec.find((s) => !s.deleted && s.notebookId === activeNb?.id) ?? null;
    const activePage =
      sortedPages.find((p) => !p.deleted && p.sectionId === activeSec?.id) ?? null;

    set({
      notebooks: sortedNb,
      sectionGroups: sortedSg,
      sections: sortedSec,
      pages: sortedPages,
      selectedNotebookId: activeNb?.id ?? null,
      selectedSectionId: activeSec?.id ?? null,
      selectedPageId: activePage?.id ?? null,
      showRecycleBin: false,
      saveStatus: 'saved',
    });

    await enqueueOutbox('manifest', 'restore-replace', 'upsert');
    for (const p of sortedPages) {
      await enqueueOutbox('page', p.id, p.deleted ? 'delete' : 'upsert');
    }
    await storage.checkpoint?.();
  },
}));
