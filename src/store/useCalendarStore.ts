import { create } from 'zustand';
import { createId, nowIso, type CalendarMeeting } from '@core/models/types';
import { getPlatform } from '@platform/index';

interface CalendarState {
  meetings: CalendarMeeting[];
  loaded: boolean;
  loadMeetings: () => Promise<void>;
  createMeeting: (input: {
    title: string;
    startIso: string;
    durationMinutes?: number;
    location?: string;
    attendees?: string;
    notes?: string;
    reminderMinutesBefore?: number;
  }) => Promise<CalendarMeeting>;
  updateMeeting: (id: string, patch: Partial<CalendarMeeting>) => Promise<void>;
  deleteMeeting: (id: string) => Promise<void>;
  mergeMeetings: (incoming: CalendarMeeting[]) => Promise<void>;
  replaceAllMeetings: (incoming: CalendarMeeting[]) => Promise<void>;
}

export const useCalendarStore = create<CalendarState>((set, get) => ({
  meetings: [],
  loaded: false,

  loadMeetings: async () => {
    const storage = getPlatform().storage;
    await storage.init();
    const items = await storage.getAllItems<CalendarMeeting>('meetings');
    items.sort((a, b) => a.startIso.localeCompare(b.startIso));
    set({ meetings: items, loaded: true });
  },

  createMeeting: async (input) => {
    const ts = nowIso();
    const meeting: CalendarMeeting = {
      id: createId(),
      title: input.title.trim() || 'جلسه بدون عنوان',
      startIso: input.startIso,
      durationMinutes: input.durationMinutes ?? 45,
      location: input.location?.trim() ?? '',
      attendees: input.attendees?.trim() ?? '',
      notes: input.notes?.trim() ?? '',
      reminderMinutesBefore: input.reminderMinutesBefore ?? 15,
      reminderFired: false,
      createdAt: ts,
      updatedAt: ts,
    };
    await getPlatform().storage.upsertItem('meetings', meeting);
    const next = [...get().meetings, meeting].sort((a, b) =>
      a.startIso.localeCompare(b.startIso),
    );
    set({ meetings: next });
    return meeting;
  },

  updateMeeting: async (id, patch) => {
    const current = get().meetings.find((m) => m.id === id);
    if (!current) return;
    const updated: CalendarMeeting = {
      ...current,
      ...patch,
      updatedAt: nowIso(),
    };
    await getPlatform().storage.upsertItem('meetings', updated);
    set({
      meetings: get()
        .meetings.map((m) => (m.id === id ? updated : m))
        .sort((a, b) => a.startIso.localeCompare(b.startIso)),
    });
  },

  deleteMeeting: async (id) => {
    await getPlatform().storage.deleteItem('meetings', id);
    set({ meetings: get().meetings.filter((m) => m.id !== id) });
  },

  mergeMeetings: async (incoming) => {
    if (!incoming.length) return;
    const storage = getPlatform().storage;
    const map = new Map(get().meetings.map((m) => [m.id, m]));
    for (const m of incoming) {
      const existing = map.get(m.id);
      if (!existing || m.updatedAt >= existing.updatedAt) {
        map.set(m.id, m);
        await storage.upsertItem('meetings', m);
      }
    }
    const merged = Array.from(map.values()).sort((a, b) =>
      a.startIso.localeCompare(b.startIso),
    );
    set({ meetings: merged });
  },

  replaceAllMeetings: async (incoming) => {
    const clean = incoming
      .filter((m) => m && typeof m.id === 'string')
      .sort((a, b) => a.startIso.localeCompare(b.startIso));
    await getPlatform().storage.replaceCollection('meetings', clean);
    set({ meetings: clean, loaded: true });
  },
}));
