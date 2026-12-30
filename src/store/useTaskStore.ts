import { create } from 'zustand';
import { createId, nowIso } from '@core/models/types';
import { getPlatform } from '@platform/index';

export type TaskPriority = 'low' | 'medium' | 'high';

export interface TaskSubtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface TaskHistoryEntry {
  at: string;
  action: 'created' | 'completed' | 'reopened' | 'edited';
  note?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  category?: string;
  starred?: boolean;
  dueDate: string | null; // YYYY-MM-DD (local) or full ISO timestamp with reminder time
  reminderFired?: boolean;
  subtasks?: TaskSubtask[];
  linkedPageId?: string | null;
  completed: boolean;
  completedAt: string | null;
  deleted?: boolean;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  history: TaskHistoryEntry[];
}

export const TASK_CATEGORIES = ['شخصی', 'کار', 'مطالعه', 'پروژه', 'خرید'] as const;

const LEGACY_STORAGE_KEY = 'nota_tasks_v1';
const COLLECTION = 'tasks';
const MAX_HISTORY_PER_TASK = 40;

function normalizeTask(raw: TaskItem): TaskItem {
  return {
    ...raw,
    description: raw.description ?? '',
    priority: raw.priority ?? 'medium',
    category: raw.category ?? '',
    starred: Boolean(raw.starred),
    dueDate: raw.dueDate ?? null,
    reminderFired: Boolean(raw.reminderFired),
    subtasks: Array.isArray(raw.subtasks) ? raw.subtasks : [],
    linkedPageId: raw.linkedPageId ?? null,
    completed: Boolean(raw.completed),
    completedAt: raw.completedAt ?? null,
    deleted: Boolean(raw.deleted),
    deletedAt: raw.deletedAt ?? null,
    history: Array.isArray(raw.history) ? raw.history.slice(-MAX_HISTORY_PER_TASK) : [],
  };
}

function loadLegacyTasksFromLocalStorage(): TaskItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as TaskItem[]).map(normalizeTask) : [];
  } catch {
    return [];
  }
}

function mirrorTasksToLocalStorage(tasks: TaskItem[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    // ignore quota errors; SQLite/IndexedDB is the primary source of truth
  }
}

function persistTaskAsync(task: TaskItem): void {
  if (typeof window === 'undefined') return;
  void getPlatform()
    .storage.upsertItem(COLLECTION, task)
    .catch(() => {});
}

function notifyLocalChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nota:local-change'));
  }
}

interface TaskStoreState {
  /** Active (non-deleted) tasks for UI consumption */
  tasks: TaskItem[];
  /** All tasks including tombstones (`deleted: true`) for Sync & Backup */
  allTasks: TaskItem[];
  loaded: boolean;
  loadTasks: () => Promise<void>;
  addTask: (input: {
    title: string;
    description?: string;
    priority?: TaskPriority;
    category?: string;
    starred?: boolean;
    dueDate?: string | null;
    subtasks?: TaskSubtask[];
    linkedPageId?: string | null;
  }) => TaskItem;
  updateTask: (
    id: string,
    patch: Partial<
      Pick<
        TaskItem,
        | 'title'
        | 'description'
        | 'priority'
        | 'category'
        | 'starred'
        | 'dueDate'
        | 'reminderFired'
        | 'linkedPageId'
      >
    >,
    recordHistory?: boolean,
  ) => void;
  toggleTaskComplete: (id: string) => void;
  toggleTaskStar: (id: string) => void;
  addSubtask: (taskId: string, title: string) => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  deleteSubtask: (taskId: string, subtaskId: string) => void;
  deleteTask: (id: string) => void;
  clearCompleted: () => void;
  mergeTasks: (incoming: TaskItem[]) => void;
  replaceAllTasks: (incoming: TaskItem[]) => Promise<void>;
}

const initialLegacy = loadLegacyTasksFromLocalStorage();

function visibleOnly(all: TaskItem[]): TaskItem[] {
  return all.filter((t) => !t.deleted);
}

export const useTaskStore = create<TaskStoreState>((set, get) => ({
  tasks: visibleOnly(initialLegacy),
  allTasks: initialLegacy,
  loaded: false,

  loadTasks: async () => {
    try {
      const storage = getPlatform().storage;
      await storage.init();
      const storedRaw = await storage.getAllItems<TaskItem>(COLLECTION);
      const stored = storedRaw.map(normalizeTask);
      const legacy = loadLegacyTasksFromLocalStorage();

      // One-time merge/migration from legacy localStorage into SQLite/IndexedDB
      const map = new Map<string, TaskItem>();
      for (const t of stored) map.set(t.id, t);
      let migrated = false;
      for (const lt of legacy) {
        const ex = map.get(lt.id);
        if (!ex || lt.updatedAt > ex.updatedAt) {
          map.set(lt.id, lt);
          await storage.upsertItem(COLLECTION, lt);
          migrated = true;
        }
      }

      const all = Array.from(map.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
      if (migrated || stored.length > 0) {
        mirrorTasksToLocalStorage(all);
      }
      set({ allTasks: all, tasks: visibleOnly(all), loaded: true });
    } catch {
      const fallback = loadLegacyTasksFromLocalStorage();
      set({ allTasks: fallback, tasks: visibleOnly(fallback), loaded: true });
    }
  },

  addTask: ({
    title,
    description = '',
    priority = 'medium',
    category = '',
    starred = false,
    dueDate = null,
    subtasks = [],
    linkedPageId = null,
  }) => {
    const ts = nowIso();
    const task: TaskItem = {
      id: createId(),
      title: title.trim(),
      description: description.trim(),
      priority,
      category: category.trim(),
      starred,
      dueDate: dueDate || null,
      reminderFired: false,
      subtasks,
      linkedPageId,
      completed: false,
      completedAt: null,
      deleted: false,
      deletedAt: null,
      createdAt: ts,
      updatedAt: ts,
      history: [{ at: ts, action: 'created', note: title.trim() }],
    };
    const nextAll = [task, ...get().allTasks];
    mirrorTasksToLocalStorage(nextAll);
    persistTaskAsync(task);
    set({ allTasks: nextAll, tasks: visibleOnly(nextAll) });
    notifyLocalChange();
    return task;
  },

  updateTask: (id, patch, recordHistory = true) => {
    const ts = nowIso();
    let updatedItem: TaskItem | null = null;
    const nextAll = get().allTasks.map((t) => {
      if (t.id !== id) return t;
      const dueChanged = 'dueDate' in patch && patch.dueDate !== t.dueDate;
      updatedItem = {
        ...t,
        ...patch,
        reminderFired:
          'reminderFired' in patch
            ? Boolean(patch.reminderFired)
            : dueChanged
              ? false
              : t.reminderFired,
        updatedAt: ts,
        history: recordHistory
          ? [...t.history, { at: ts, action: 'edited' as const }].slice(-MAX_HISTORY_PER_TASK)
          : t.history,
      };
      return updatedItem;
    });
    if (!updatedItem) return;
    mirrorTasksToLocalStorage(nextAll);
    persistTaskAsync(updatedItem);
    set({ allTasks: nextAll, tasks: visibleOnly(nextAll) });
    notifyLocalChange();
  },

  toggleTaskComplete: (id) => {
    const ts = nowIso();
    let updatedItem: TaskItem | null = null;
    const nextAll = get().allTasks.map((t) => {
      if (t.id !== id) return t;
      const nowDone = !t.completed;
      updatedItem = {
        ...t,
        completed: nowDone,
        completedAt: nowDone ? ts : null,
        updatedAt: ts,
        history: [
          ...t.history,
          { at: ts, action: nowDone ? ('completed' as const) : ('reopened' as const) },
        ].slice(-MAX_HISTORY_PER_TASK),
      };
      return updatedItem;
    });
    if (!updatedItem) return;
    mirrorTasksToLocalStorage(nextAll);
    persistTaskAsync(updatedItem);
    set({ allTasks: nextAll, tasks: visibleOnly(nextAll) });
    notifyLocalChange();
  },

  toggleTaskStar: (id) => {
    const ts = nowIso();
    let updatedItem: TaskItem | null = null;
    const nextAll = get().allTasks.map((t) => {
      if (t.id !== id) return t;
      updatedItem = { ...t, starred: !t.starred, updatedAt: ts };
      return updatedItem;
    });
    if (!updatedItem) return;
    mirrorTasksToLocalStorage(nextAll);
    persistTaskAsync(updatedItem);
    set({ allTasks: nextAll, tasks: visibleOnly(nextAll) });
    notifyLocalChange();
  },

  addSubtask: (taskId, title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const ts = nowIso();
    let updatedItem: TaskItem | null = null;
    const nextAll = get().allTasks.map((t) => {
      if (t.id !== taskId) return t;
      updatedItem = {
        ...t,
        subtasks: [...(t.subtasks ?? []), { id: createId(), title: trimmed, completed: false }],
        updatedAt: ts,
      };
      return updatedItem;
    });
    if (!updatedItem) return;
    mirrorTasksToLocalStorage(nextAll);
    persistTaskAsync(updatedItem);
    set({ allTasks: nextAll, tasks: visibleOnly(nextAll) });
    notifyLocalChange();
  },

  toggleSubtask: (taskId, subtaskId) => {
    const ts = nowIso();
    let updatedItem: TaskItem | null = null;
    const nextAll = get().allTasks.map((t) => {
      if (t.id !== taskId) return t;
      updatedItem = {
        ...t,
        subtasks: (t.subtasks ?? []).map((s) =>
          s.id === subtaskId ? { ...s, completed: !s.completed } : s,
        ),
        updatedAt: ts,
      };
      return updatedItem;
    });
    if (!updatedItem) return;
    mirrorTasksToLocalStorage(nextAll);
    persistTaskAsync(updatedItem);
    set({ allTasks: nextAll, tasks: visibleOnly(nextAll) });
    notifyLocalChange();
  },

  deleteSubtask: (taskId, subtaskId) => {
    const ts = nowIso();
    let updatedItem: TaskItem | null = null;
    const nextAll = get().allTasks.map((t) => {
      if (t.id !== taskId) return t;
      updatedItem = {
        ...t,
        subtasks: (t.subtasks ?? []).filter((s) => s.id !== subtaskId),
        updatedAt: ts,
      };
      return updatedItem;
    });
    if (!updatedItem) return;
    mirrorTasksToLocalStorage(nextAll);
    persistTaskAsync(updatedItem);
    set({ allTasks: nextAll, tasks: visibleOnly(nextAll) });
    notifyLocalChange();
  },

  deleteTask: (id) => {
    // Soft-delete with tombstone so deletions propagate cleanly across synced devices
    const ts = nowIso();
    let tombstone: TaskItem | null = null;
    const nextAll = get().allTasks.map((t) => {
      if (t.id !== id) return t;
      tombstone = { ...t, deleted: true, deletedAt: ts, updatedAt: ts };
      return tombstone;
    });
    if (!tombstone) return;
    mirrorTasksToLocalStorage(nextAll);
    persistTaskAsync(tombstone);
    set({ allTasks: nextAll, tasks: visibleOnly(nextAll) });
    notifyLocalChange();
  },

  clearCompleted: () => {
    const ts = nowIso();
    const tombstones: TaskItem[] = [];
    const nextAll = get().allTasks.map((t) => {
      if (!t.completed || t.deleted) return t;
      const dead: TaskItem = { ...t, deleted: true, deletedAt: ts, updatedAt: ts };
      tombstones.push(dead);
      return dead;
    });
    if (tombstones.length === 0) return;
    mirrorTasksToLocalStorage(nextAll);
    for (const dead of tombstones) persistTaskAsync(dead);
    set({ allTasks: nextAll, tasks: visibleOnly(nextAll) });
    notifyLocalChange();
  },

  mergeTasks: (incoming) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    const map = new Map<string, TaskItem>(get().allTasks.map((t) => [t.id, t]));
    const changedItems: TaskItem[] = [];
    for (const raw of incoming) {
      if (!raw || typeof raw.id !== 'string') continue;
      const item = normalizeTask(raw);
      const existing = map.get(item.id);
      if (!existing || item.updatedAt > existing.updatedAt) {
        map.set(item.id, item);
        changedItems.push(item);
      }
    }
    if (changedItems.length > 0) {
      const merged = Array.from(map.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
      mirrorTasksToLocalStorage(merged);
      for (const item of changedItems) persistTaskAsync(item);
      set({ allTasks: merged, tasks: visibleOnly(merged) });
    }
  },

  replaceAllTasks: async (incoming) => {
    const normalized = incoming
      .filter((t) => t && typeof t.id === 'string')
      .map(normalizeTask)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    try {
      await getPlatform().storage.replaceCollection(COLLECTION, normalized);
    } catch {
      // fallback if storage not initialized in unit tests
    }
    mirrorTasksToLocalStorage(normalized);
    set({ allTasks: normalized, tasks: visibleOnly(normalized), loaded: true });
    notifyLocalChange();
  },
}));
