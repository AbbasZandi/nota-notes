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
}));
