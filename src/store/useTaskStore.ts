import { create } from 'zustand';
import { createId, nowIso } from '@core/models/types';

export type TaskPriority = 'low' | 'medium' | 'high';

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
  dueDate: string | null; // YYYY-MM-DD (local) or ISO
  completed: boolean;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  history: TaskHistoryEntry[];
}

const STORAGE_KEY = 'nota_tasks_v1';

function loadTasksFromStorage(): TaskItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as TaskItem[]) : [];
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

interface TaskStoreState {
  tasks: TaskItem[];
  loaded: boolean;
  loadTasks: () => void;
  addTask: (input: {
    title: string;
    description?: string;
    priority?: TaskPriority;
    dueDate?: string | null;
  }) => TaskItem;
  updateTask: (
    id: string,
    patch: Partial<Pick<TaskItem, 'title' | 'description' | 'priority' | 'dueDate'>>,
  ) => void;
  toggleTaskComplete: (id: string) => void;
  deleteTask: (id: string) => void;
  clearCompleted: () => void;
}

export const useTaskStore = create<TaskStoreState>((set, get) => ({
  tasks: loadTasksFromStorage(),
  loaded: true,

  loadTasks: () => {
    set({ tasks: loadTasksFromStorage(), loaded: true });
  },

  addTask: ({ title, description = '', priority = 'medium', dueDate = null }) => {
    const ts = nowIso();
    const task: TaskItem = {
      id: createId(),
      title: title.trim(),
      description: description.trim(),
      priority,
      dueDate: dueDate || null,
      completed: false,
      completedAt: null,
      createdAt: ts,
      updatedAt: ts,
      history: [{ at: ts, action: 'created', note: title.trim() }],
    };
    const next = [task, ...get().tasks];
    saveTasksToStorage(next);
    set({ tasks: next });
    return task;
  },

  updateTask: (id, patch) => {
    const ts = nowIso();
    const next = get().tasks.map((t) =>
      t.id === id
        ? {
            ...t,
            ...patch,
            updatedAt: ts,
            history: [...t.history, { at: ts, action: 'edited' as const }],
          }
        : t,
    );
    saveTasksToStorage(next);
    set({ tasks: next });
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
  },

  deleteTask: (id) => {
    const next = get().tasks.filter((t) => t.id !== id);
    saveTasksToStorage(next);
    set({ tasks: next });
  },

  clearCompleted: () => {
    const next = get().tasks.filter((t) => !t.completed);
    saveTasksToStorage(next);
    set({ tasks: next });
  },
}));
