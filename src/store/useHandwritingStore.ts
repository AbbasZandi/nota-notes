import { create } from 'zustand';
import type { InkStroke, LearnedInkSample } from '@core/models/types';
import { createLearnedSample } from '@core/ink/handwritingRecognizer';
import { getPlatform } from '@platform/index';

interface HandwritingStoreState {
  samples: LearnedInkSample[];
  loaded: boolean;
  loadSamples: () => Promise<void>;
  learnSample: (label: string, strokes: InkStroke[]) => Promise<LearnedInkSample | null>;
  learnBatch: (items: Array<{ label: string; strokes: InkStroke[] }>) => Promise<number>;
  deleteSample: (id: string) => Promise<void>;
  clearAllSamples: () => Promise<void>;
  mergeSamples: (incoming: LearnedInkSample[]) => Promise<void>;
  replaceAllSamples: (incoming: LearnedInkSample[]) => Promise<void>;
}

const COLLECTION = 'inkSamples';

export const useHandwritingStore = create<HandwritingStoreState>((set, get) => ({
  samples: [],
  loaded: false,

  loadSamples: async () => {
    if (get().loaded) return;
    try {
      const stored = await getPlatform().storage.getAllItems<LearnedInkSample>(COLLECTION);
      stored.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      set({ samples: stored, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },

  learnSample: async (label, strokes) => {
    const clean = label.trim();
    if (!clean || strokes.length === 0) return null;
    const sample = createLearnedSample(clean, strokes);
    await getPlatform().storage.upsertItem(COLLECTION, sample);
    set({ samples: [sample, ...get().samples] });
    return sample;
  },

  learnBatch: async (items) => {
    const storage = getPlatform().storage;
    const created: LearnedInkSample[] = [];
    for (const item of items) {
      const clean = item.label.trim();
      if (!clean || item.strokes.length === 0) continue;
      const sample = createLearnedSample(clean, item.strokes);
      await storage.upsertItem(COLLECTION, sample);
      created.push(sample);
    }
    if (created.length > 0) {
      set({ samples: [...created, ...get().samples] });
    }
    return created.length;
  },

  deleteSample: async (id) => {
    await getPlatform().storage.deleteItem(COLLECTION, id);
    set({ samples: get().samples.filter((s) => s.id !== id) });
  },

  clearAllSamples: async () => {
    const storage = getPlatform().storage;
    for (const s of get().samples) {
      await storage.deleteItem(COLLECTION, s.id);
    }
    set({ samples: [] });
  },

  mergeSamples: async (incoming) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    const storage = getPlatform().storage;
    const map = new Map(get().samples.map((s) => [s.id, s]));
    for (const item of incoming) {
      if (!item || typeof item.id !== 'string') continue;
      if (!map.has(item.id)) {
        map.set(item.id, item);
        await storage.upsertItem(COLLECTION, item);
      }
    }
    const merged = Array.from(map.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    set({ samples: merged, loaded: true });
  },

  replaceAllSamples: async (incoming) => {
    const clean = incoming
      .filter((s) => s && typeof s.id === 'string')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    await getPlatform().storage.replaceCollection(COLLECTION, clean);
    set({ samples: clean, loaded: true });
  },
}));
