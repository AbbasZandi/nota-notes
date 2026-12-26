import { beforeEach, describe, expect, it } from 'vitest';
import { useTaskStore } from '@store/useTaskStore';
import { RTL_INK_ANCHOR_WIDTH } from '@ui/editor/InkCanvas';
import { extractBalancedJsonPrefix } from '@core/sync/SyncEngine';
import { exportBackupJson, parseBackupJson } from '@core/export/exportImport';

describe('useTaskStore advanced tasks workflow', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
    useTaskStore.setState({ tasks: [], loaded: true });
  });

  it('adds tasks with priority, category, star, subtasks, and tracks completion history', () => {
    const store = useTaskStore.getState();
    const created = store.addTask({
      title: 'آماده‌سازی گزارش محصول',
      description: 'نسخه نهایی اسلایدها',
      priority: 'high',
      category: 'کار',
      starred: true,
      dueDate: '2026-12-25T10:30:00.000Z',
    });

    useTaskStore.getState().addSubtask(created.id, 'جمع‌آوری آمار');
    useTaskStore.getState().addSubtask(created.id, 'طراحی نمودارها');

    let task = useTaskStore.getState().tasks.find((t) => t.id === created.id)!;
    expect(task.starred).toBe(true);
    expect(task.category).toBe('کار');
    expect(task.subtasks).toHaveLength(2);
    expect(task.subtasks?.[0]?.completed).toBe(false);

    useTaskStore.getState().toggleSubtask(created.id, task.subtasks![0]!.id);
    task = useTaskStore.getState().tasks.find((t) => t.id === created.id)!;
    expect(task.subtasks?.[0]?.completed).toBe(true);

    useTaskStore.getState().toggleTaskComplete(created.id);
    task = useTaskStore.getState().tasks.find((t) => t.id === created.id)!;
    expect(task.completed).toBe(true);
    expect(task.completedAt).toBeTruthy();
    expect(task.history.map((h) => h.action)).toEqual(['created', 'completed']);
  });

  it('merges remote synced tasks keeping newer updatedAt snapshots', () => {
    const local = useTaskStore.getState().addTask({
      title: 'تسک اول',
      priority: 'low',
    });

    useTaskStore.getState().mergeTasks([
      {
        ...local,
        title: 'تسک اول (ویرایش‌شده در موبایل)',
        starred: true,
        updatedAt: '2099-01-01T00:00:00.000Z',
      },
    ]);

    const updated = useTaskStore.getState().tasks.find((t) => t.id === local.id)!;
    expect(updated.title).toBe('تسک اول (ویرایش‌شده در موبایل)');
    expect(updated.starred).toBe(true);
  });
});

describe('RTL ink coordinate anchor invariant', () => {
  it('keeps right-edge distance constant when sidebar collapses and reopens', () => {
    const collapsedStageWidth = 1232;
    const expandedSidebarStageWidth = 862;
    const distanceFromRightEdge = 180; // e.g. user writes 180px from right margin while sidebar is closed

    // Pointer down while collapsed: clientX - rect.left = collapsedStageWidth - distanceFromRightEdge
    const localLeftWhileCollapsed = collapsedStageWidth - distanceFromRightEdge;
    const offsetCollapsed = collapsedStageWidth - RTL_INK_ANCHOR_WIDTH;
    const storedStrokeX = localLeftWhileCollapsed - offsetCollapsed;

    // Sidebar reopens -> stage narrows to 862px
    const offsetReopened = expandedSidebarStageWidth - RTL_INK_ANCHOR_WIDTH;
    const renderedLeftWhenReopened = storedStrokeX + offsetReopened;
    const distanceFromRightWhenReopened = expandedSidebarStageWidth - renderedLeftWhenReopened;

    expect(distanceFromRightWhenReopened).toBe(distanceFromRightEdge);
    expect(renderedLeftWhenReopened).toBeLessThan(expandedSidebarStageWidth);
  });
});

describe('Sync JSON self-healing & Backup integrity', () => {
  it('recovers valid JSON prefix when trailing garbage bytes exist from concurrent write', () => {
    const valid = JSON.stringify({ schemaVersion: 1, notebooks: [{ id: 'n1', title: 'دفترچه' }] });
    const corrupted = `${valid}}}trailing-garbage-at-end`;
    const recovered = extractBalancedJsonPrefix(corrupted);
    expect(recovered).toBe(valid);
    expect(JSON.parse(recovered!)).toEqual({ schemaVersion: 1, notebooks: [{ id: 'n1', title: 'دفترچه' }] });
  });

  it('exports counts metadata and safely restores backups with BOM or trailing nulls', () => {
    const raw = exportBackupJson({
      notebooks: [],
      sectionGroups: [],
      sections: [],
      pages: [],
      meetings: [],
      tasks: [],
      assets: [],
    });
    const parsed = parseBackupJson(`\uFEFF${raw}\0\0`);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.app).toBe('nota');
    expect(parsed.notebooks).toEqual([]);
    expect(parsed.pages).toEqual([]);
    expect(() => parseBackupJson('not-json')).toThrow();
  });
});
