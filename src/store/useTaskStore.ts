import { create } from 'zustand';
import { createId, nowIso } from '@core/models/types';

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
  createdAt: string;
  updatedAt: string;
  history: TaskHistoryEntry[];
}

export const TASK_CATEGORIES = ['شخصی', 'کار', 'مطالعه', 'پروژه', 'خرید'] as const;

const STORAGE_KEY = 'nota_tasks_v1';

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
    history: Array.isArray(raw.history) ? raw.history : [],
  };
}

function loadTasksFromStorage(): TaskItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as TaskItem[]).map(normalizeTask) : [];
  } catch {
    return [];
  }
}

function saveTasksToStorage(tasks: TaskItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    // ignore quota errors
  }
}

function notifyLocalChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nota:local-change'));
  }
}

interface TaskStoreState {
  tasks: TaskItem[];
  loaded: boolean;
  loadTasks: () => void;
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
}

export const useTaskStore = create<TaskStoreState>((set, get) => ({
  tasks: loadTasksFromStorage(),
  loaded: true,

  loadTasks: () => {
    set({ tasks: loadTasksFromStorage(), loaded: true });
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
      createdAt: ts,
      updatedAt: ts,
      history: [{ at: ts, action: 'created', note: title.trim() }],
    };
    const next = [task, ...get().tasks];
    saveTasksToStorage(next);
    set({ tasks: next });
    notifyLocalChange();
    return task;
  },

  updateTask: (id, patch, recordHistory = true) => {
    const ts = nowIso();
    const next = get().tasks.map((t) => {
      if (t.id !== id) return t;
      const dueChanged = 'dueDate' in patch && patch.dueDate !== t.dueDate;
      return {
        ...t,
        ...patch,
        reminderFired:
          'reminderFired' in patch
            ? Boolean(patch.reminderFired)
            : dueChanged
              ? false
              : t.reminderFired,
        updatedAt: ts,
        history: recordHistory ? [...t.history, { at: ts, action: 'edited' as const }] : t.history,
      };
    });
    saveTasksToStorage(next);
    set({ tasks: next });
    notifyLocalChange();
  },

  toggleTaskComplete: (id) => {
    const ts = nowIso();
    const next = get().tasks.map((t) => {
      if (t.id !== id) return t;
      const nowDone = !t.completed;
      return {
        ...t,
        completed: nowDone,
        completedAt: nowDone ? ts : null,
        updatedAt: ts,
        history: [
          ...t.history,
          { at: ts, action: nowDone ? ('completed' as const) : ('reopened' as const) },
        ],
      };
    });
    saveTasksToStorage(next);
    set({ tasks: next });
    notifyLocalChange();
  },

  toggleTaskStar: (id) => {
    const ts = nowIso();
    const next = get().tasks.map((t) =>
      t.id === id ? { ...t, starred: !t.starred, updatedAt: ts } : t,
    );
    saveTasksToStorage(next);
    set({ tasks: next });
    notifyLocalChange();
  },

  addSubtask: (taskId, title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const ts = nowIso();
    const next = get().tasks.map((t) =>
      t.id === taskId
        ? {
            ...t,
            subtasks: [...(t.subtasks ?? []), { id: createId(), title: trimmed, completed: false }],
            updatedAt: ts,
          }
        : t,
    );
    saveTasksToStorage(next);
    set({ tasks: next });
    notifyLocalChange();
  },

  toggleSubtask: (taskId, subtaskId) => {
    const ts = nowIso();
    const next = get().tasks.map((t) =>
      t.id === taskId
        ? {
            ...t,
            subtasks: (t.subtasks ?? []).map((s) =>
              s.id === subtaskId ? { ...s, completed: !s.completed } : s,
            ),
            updatedAt: ts,
          }
        : t,
    );
    saveTasksToStorage(next);
    set({ tasks: next });
    notifyLocalChange();
  },

  deleteSubtask: (taskId, subtaskId) => {
    const ts = nowIso();
    const next = get().tasks.map((t) =>
      t.id === taskId
        ? {
            ...t,
            subtasks: (t.subtasks ?? []).filter((s) => s.id !== subtaskId),
            updatedAt: ts,
          }
        : t,
    );
    saveTasksToStorage(next);
    set({ tasks: next });
    notifyLocalChange();
  },

  deleteTask: (id) => {
    const next = get().tasks.filter((t) => t.id !== id);
    saveTasksToStorage(next);
    set({ tasks: next });
    notifyLocalChange();
  },

  clearCompleted: () => {
    const next = get().tasks.filter((t) => !t.completed);
    saveTasksToStorage(next);
    set({ tasks: next });
    notifyLocalChange();
  },

  mergeTasks: (incoming) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    const map = new Map<string, TaskItem>(get().tasks.map((t) => [t.id, t]));
    let changed = false;
    for (const raw of incoming) {
      if (!raw || typeof raw.id !== 'string') continue;
      const item = normalizeTask(raw);
      const existing = map.get(item.id);
      if (!existing || item.updatedAt > existing.updatedAt) {
        map.set(item.id, item);
        changed = true;
      }
    }
    if (changed) {
      const merged = Array.from(map.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
      saveTasksToStorage(merged);
      set({ tasks: merged });
    }
  },
}));
