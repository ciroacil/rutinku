// Offline-First Local State Store with Outbox Queue & 5-Second Undo Snapshots
import { APP_CONFIG } from './config.js';
import { addDays, getTodayKey } from './date-utils.js';

function createUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function nowIso() {
  return new Date().toISOString();
}

function makeSeedState() {
  const today = getTodayKey();
  const created = addDays(today, -14) + 'T07:00:00.000Z';

  const habits = [
    {
      id: createUuid(),
      name: 'Minum Air Putih',
      category: 'Kesehatan',
      icon: 'droplet',
      color: '#0EA5E9',
      frequencyDays: [0, 1, 2, 3, 4, 5, 6],
      targetCount: 8,
      unit: 'gelas',
      reminderTime: '07:00',
      sortOrder: 0,
      archived: false,
      createdAt: created,
      updatedAt: created,
      deletedAt: null,
    },
    {
      id: createUuid(),
      name: 'Olahraga 20 Menit',
      category: 'Kesehatan',
      icon: 'dumbbell',
      color: '#10B981',
      frequencyDays: [1, 2, 3, 4, 5, 6],
      targetCount: 1,
      unit: 'sesi',
      reminderTime: '06:30',
      sortOrder: 1,
      archived: false,
      createdAt: created,
      updatedAt: created,
      deletedAt: null,
    },
    {
      id: createUuid(),
      name: 'Baca Buku 15 Halaman',
      category: 'Belajar',
      icon: 'book',
      color: '#F59E0B',
      frequencyDays: [0, 1, 2, 3, 4, 5, 6],
      targetCount: 1,
      unit: 'sesi',
      reminderTime: '20:30',
      sortOrder: 2,
      archived: false,
      createdAt: created,
      updatedAt: created,
      deletedAt: null,
    },
    {
      id: createUuid(),
      name: 'Meditasi & Napas Tenang',
      category: 'Ketenangan',
      icon: 'leaf',
      color: '#14B8A6',
      frequencyDays: [0, 1, 2, 3, 4, 5, 6],
      targetCount: 1,
      unit: 'sesi',
      reminderTime: '07:30',
      sortOrder: 3,
      archived: false,
      createdAt: created,
      updatedAt: created,
      deletedAt: null,
    },
    {
      id: createUuid(),
      name: 'Catat Pengeluaran Harian',
      category: 'Keuangan',
      icon: 'wallet',
      color: '#F97316',
      frequencyDays: [0, 1, 2, 3, 4, 5, 6],
      targetCount: 1,
      unit: 'kali',
      reminderTime: '21:00',
      sortOrder: 4,
      archived: false,
      createdAt: created,
      updatedAt: created,
      deletedAt: null,
    },
    {
      id: createUuid(),
      name: 'Tidur Sebelum 23:00',
      category: 'Kesehatan',
      icon: 'moon',
      color: '#3B82F6',
      frequencyDays: [0, 1, 2, 3, 4, 5, 6],
      targetCount: 1,
      unit: 'malam',
      reminderTime: '22:30',
      sortOrder: 5,
      archived: false,
      createdAt: created,
      updatedAt: created,
      deletedAt: null,
    },
  ];

  // Realistic 10-day check-in patterns so 7-day capsules, squircle pills, streaks, and weekly analytics look immediately alive
  const patterns = [
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 0.5], // Minum Air (today partial 4/8)
    [1, 0, 1, 1, 1, 1, 0, 1, 1, 1],   // Olahraga (done today!)
    [1, 1, 0, 1, 1, 1, 1, 1, 1, 1],   // Baca Buku (strong streak!)
    [0, 1, 1, 0, 1, 1, 1, 1, 1, 0],   // Meditasi
    [1, 1, 1, 1, 0, 1, 1, 0, 1, 1],   // Catat Pengeluaran (done today!)
    [0, 1, 0, 1, 1, 0, 1, 0, 1, 0],   // Tidur Sebelum 23:00 (needs focus)
  ];

  const logs = {};
  habits.forEach((habit, hIdx) => {
    const pattern = patterns[hIdx];
    pattern.forEach((val, pIdx) => {
      const daysAgo = pattern.length - 1 - pIdx;
      const dateKey = addDays(today, -daysAgo);
      if (val > 0) {
        const logKey = `${habit.id}__${dateKey}`;
        const isPartial = val < 1 && habit.targetCount > 1;
        const countValue = isPartial ? Math.max(1, Math.round(habit.targetCount * val)) : habit.targetCount;
        logs[logKey] = {
          id: createUuid(),
          habitId: habit.id,
          logDate: dateKey,
          status: isPartial ? 'partial' : 'done',
          value: countValue,
          note: '',
          updatedAt: `${dateKey}T12:00:00.000Z`,
          deletedAt: null,
        };
      }
    });
  });

  const tasks = [
    {
      id: createUuid(),
      kind: 'task',
      title: 'Selesaikan Laporan Mingguan',
      category: 'Produktivitas',
      icon: 'check-square',
      color: '#1D6FE2',
      dueDate: today,
      startTime: '15:00',
      endTime: '',
      location: '',
      priority: 'penting',
      status: 'pending',
      subtasks: [
        { id: createUuid(), title: 'Kumpulkan data progres', done: true },
        { id: createUuid(), title: 'Rapikan ringkasan angka', done: false },
      ],
      note: 'Kirim sebelum jam 17:00',
      sortOrder: 0,
      completedAt: null,
      createdAt: created,
      updatedAt: created,
      deletedAt: null,
    },
    {
      id: createUuid(),
      kind: 'event',
      title: 'Rapat Evaluasi Tim',
      category: 'Produktivitas',
      icon: 'calendar',
      color: '#F97316',
      dueDate: today,
      startTime: '10:00',
      endTime: '11:00',
      location: 'Google Meet',
      priority: 'normal',
      status: 'pending',
      subtasks: [],
      note: 'Siapkan catatan target pekan depan',
      sortOrder: 1,
      completedAt: null,
      createdAt: created,
      updatedAt: created,
      deletedAt: null,
    },
    {
      id: createUuid(),
      kind: 'task',
      title: 'Bayar Tagihan Listrik & Internet',
      category: 'Keuangan',
      icon: 'wallet',
      color: '#F43F5E',
      dueDate: addDays(today, 1),
      startTime: '09:00',
      endTime: '',
      location: '',
      priority: 'mendesak',
      status: 'pending',
      subtasks: [],
      note: '',
      sortOrder: 2,
      completedAt: null,
      createdAt: created,
      updatedAt: created,
      deletedAt: null,
    },
  ];

  return {
    version: 1,
    isSampleData: true,
    habits,
    logs,
    tasks,
    dailyFocus: {},
    settings: {
      theme: 'zamrud',
      darkMode: 'system', // 'light' | 'dark' | 'system'
      updatedAt: '1970-01-01T00:00:00.000Z',
    },
    outbox: [], // Pending changes for Supabase offline-first sync
    lastSyncedAt: null,
  };
}

class HabitStore {
  constructor() {
    this.listeners = new Set();
    this.state = this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(APP_CONFIG.storageKey);
      if (!raw) {
        const seeded = makeSeedState();
        localStorage.setItem(APP_CONFIG.storageKey, JSON.stringify(seeded));
        return seeded;
      }
      const parsed = JSON.parse(raw);
      const outbox = Array.isArray(parsed.outbox) ? parsed.outbox : [];
      const isSampleData = typeof parsed.isSampleData === 'boolean'
        ? parsed.isSampleData
        : (!parsed.lastSyncedAt && outbox.length === 0);
      return {
        version: 1,
        isSampleData,
        habits: Array.isArray(parsed.habits) ? parsed.habits : [],
        logs: parsed.logs && typeof parsed.logs === 'object' ? parsed.logs : {},
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
        dailyFocus: parsed.dailyFocus && typeof parsed.dailyFocus === 'object' ? parsed.dailyFocus : {},
        settings: {
          theme: parsed.settings?.theme || 'zamrud',
          darkMode: parsed.settings?.darkMode || 'system',
          updatedAt: parsed.settings?.updatedAt || '1970-01-01T00:00:00.000Z',
        },
        outbox,
        lastSyncedAt: parsed.lastSyncedAt || null,
      };
    } catch {
      return makeSeedState();
    }
  }

  save() {
    try {
      localStorage.setItem(APP_CONFIG.storageKey, JSON.stringify(this.state));
    } catch (err) {
      console.warn('Gagal menyimpan ke localStorage:', err);
    }
    this.listeners.forEach((fn) => fn(this.state));
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  cloneSnapshot() {
    return JSON.parse(JSON.stringify({
      habits: this.state.habits,
      logs: this.state.logs,
      tasks: this.state.tasks,
      dailyFocus: this.state.dailyFocus,
      outbox: this.state.outbox,
      isSampleData: this.state.isSampleData,
    }));
  }

  restoreSnapshot(snapshot) {
    if (!snapshot) return;
    this.state.habits = snapshot.habits;
    this.state.logs = snapshot.logs;
    if (Array.isArray(snapshot.tasks)) this.state.tasks = snapshot.tasks;
    if (snapshot.dailyFocus && typeof snapshot.dailyFocus === 'object') this.state.dailyFocus = snapshot.dailyFocus;
    this.state.outbox = snapshot.outbox;
    if (typeof snapshot.isSampleData === 'boolean') this.state.isSampleData = snapshot.isSampleData;
    this.save();
  }

  enqueue(entity, id, payload) {
    if (entity !== 'user_settings') {
      this.state.isSampleData = false;
    }
    // Deduplicate same entity+id in outbox so only latest mutation is pushed
    this.state.outbox = this.state.outbox.filter(
      (item) => !(item.entity === entity && item.id === id)
    );
    this.state.outbox.push({
      entity,
      id,
      payload,
      queuedAt: nowIso(),
    });
  }

  getActiveHabits() {
    return this.state.habits
      .filter((h) => !h.deletedAt && !h.archived)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }

  getHabitById(id) {
    return this.state.habits.find((h) => h.id === id && !h.deletedAt) || null;
  }

  getLog(habitId, dateKey) {
    const entry = this.state.logs[`${habitId}__${dateKey}`];
    if (!entry || entry.deletedAt) return null;
    return entry;
  }

  createHabit(data) {
    const ts = nowIso();
    const habit = {
      id: createUuid(),
      name: (data.name || '').trim() || 'Habit Baru',
      category: data.category || 'Kesehatan',
      icon: data.icon || 'sparkles',
      color: data.color || '#10B981',
      frequencyDays: Array.isArray(data.frequencyDays) && data.frequencyDays.length > 0
        ? [...new Set(data.frequencyDays)].sort()
        : [0, 1, 2, 3, 4, 5, 6],
      targetCount: Math.max(1, Math.min(99, Number(data.targetCount) || 1)),
      unit: (data.unit || 'kali').trim() || 'kali',
      reminderTime: data.reminderTime || '',
      sortOrder: this.state.habits.length,
      archived: false,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    };
    this.state.habits.push(habit);
    this.enqueue('habit', habit.id, habit);
    this.save();
    return habit;
  }

  updateHabit(id, patch) {
    const idx = this.state.habits.findIndex((h) => h.id === id);
    if (idx === -1) return null;
    const prev = this.state.habits[idx];
    const updated = {
      ...prev,
      ...patch,
      name: patch.name !== undefined ? ((patch.name || '').trim() || prev.name) : prev.name,
      targetCount: patch.targetCount !== undefined
        ? Math.max(1, Math.min(99, Number(patch.targetCount) || 1))
        : prev.targetCount,
      updatedAt: nowIso(),
    };
    this.state.habits[idx] = updated;
    this.enqueue('habit', updated.id, updated);
    this.save();
    return updated;
  }

  deleteHabit(id) {
    const idx = this.state.habits.findIndex((h) => h.id === id);
    if (idx === -1) return null;
    const ts = nowIso();
    const deleted = {
      ...this.state.habits[idx],
      deletedAt: ts,
      updatedAt: ts,
    };
    this.state.habits[idx] = deleted;
    this.enqueue('habit', deleted.id, deleted);
    this.save();
    return deleted;
  }

  getHiddenHabits() {
    return this.state.habits
      .filter((h) => Boolean(h.deletedAt) || Boolean(h.archived))
      .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
  }

  restoreHabit(id) {
    const idx = this.state.habits.findIndex((h) => h.id === id);
    if (idx === -1) return null;
    const restored = {
      ...this.state.habits[idx],
      deletedAt: null,
      archived: false,
      updatedAt: nowIso(),
    };
    this.state.habits[idx] = restored;
    this.enqueue('habit', restored.id, restored);
    this.save();
    return restored;
  }

  moveHabitOrder(id, direction) {
    const active = this.getActiveHabits();
    const curIdx = active.findIndex((h) => h.id === id);
    if (curIdx === -1) return { moved: false };
    const nextIdx = direction === 'up' ? curIdx - 1 : curIdx + 1;
    if (nextIdx < 0 || nextIdx >= active.length) return { moved: false };

    const reordered = [...active];
    const [item] = reordered.splice(curIdx, 1);
    reordered.splice(nextIdx, 0, item);

    const ts = nowIso();
    reordered.forEach((h, orderIdx) => {
      if ((h.sortOrder ?? -1) !== orderIdx) {
        h.sortOrder = orderIdx;
        h.updatedAt = ts;
        this.enqueue('habit', h.id, h);
      }
    });

    this.save();
    return { moved: true, newIndex: nextIdx, total: reordered.length, habit: item };
  }

  setLog(habitId, dateKey, status, value = null) {
    const habit = this.getHabitById(habitId);
    if (!habit) return null;

    const logKey = `${habitId}__${dateKey}`;
    const existing = this.state.logs[logKey];
    const ts = nowIso();

    if (!status || status === 'none') {
      if (existing) {
        const tomb = {
          ...existing,
          status: 'none',
          value: 0,
          deletedAt: ts,
          updatedAt: ts,
        };
        this.state.logs[logKey] = tomb;
        this.enqueue('habit_log', tomb.id, tomb);
        this.save();
      }
      return null;
    }

    const target = habit.targetCount || 1;
    let finalValue = value !== null ? Math.max(0, Number(value)) : (status === 'done' ? target : 0);
    let finalStatus = status;

    if (status !== 'skipped') {
      if (finalValue >= target) {
        finalStatus = 'done';
        finalValue = Math.max(target, finalValue);
      } else if (finalValue > 0) {
        finalStatus = 'partial';
      } else {
        finalStatus = 'none';
      }
    }

    if (finalStatus === 'none') {
      return this.setLog(habitId, dateKey, 'none', 0);
    }

    const logEntry = {
      id: existing?.id || createUuid(),
      habitId,
      logDate: dateKey,
      status: finalStatus,
      value: finalValue,
      note: existing?.note || '',
      updatedAt: ts,
      deletedAt: null,
    };
    this.state.logs[logKey] = logEntry;
    this.enqueue('habit_log', logEntry.id, logEntry);
    this.save();
    return logEntry;
  }

  toggleHabitCheck(habitId, dateKey) {
    const habit = this.getHabitById(habitId);
    if (!habit) return { action: 'noop' };

    const existing = this.getLog(habitId, dateKey);
    const target = habit.targetCount || 1;

    if (existing && existing.status === 'done') {
      this.setLog(habitId, dateKey, 'none', 0);
      return { action: 'unchecked', habit };
    }
    this.setLog(habitId, dateKey, 'done', target);
    return { action: 'checked', habit };
  }

  incrementHabitCount(habitId, dateKey, delta = 1) {
    const habit = this.getHabitById(habitId);
    if (!habit) return null;
    const existing = this.getLog(habitId, dateKey);
    const curVal = existing && existing.status !== 'skipped' ? (existing.value || 0) : 0;
    const nextVal = Math.max(0, Math.min(999, curVal + delta));
    if (nextVal === 0) {
      this.setLog(habitId, dateKey, 'none', 0);
      return { status: 'none', value: 0, habit };
    }
    const status = nextVal >= habit.targetCount ? 'done' : 'partial';
    this.setLog(habitId, dateKey, status, nextVal);
    return { status, value: nextVal, habit };
  }

  setLogNote(habitId, dateKey, noteText) {
    const habit = this.getHabitById(habitId);
    if (!habit) return null;
    const logKey = `${habitId}__${dateKey}`;
    const existing = this.state.logs[logKey];
    const cleanNote = String(noteText || '').trim();
    const ts = nowIso();

    if (existing && !existing.deletedAt) {
      const updated = { ...existing, note: cleanNote, updatedAt: ts };
      this.state.logs[logKey] = updated;
      this.enqueue('habit_log', updated.id, updated);
      this.save();
      return updated;
    }

    if (!cleanNote) return null;
    const entry = {
      id: existing?.id || createUuid(),
      habitId,
      logDate: dateKey,
      status: 'none',
      value: 0,
      note: cleanNote,
      updatedAt: ts,
      deletedAt: null,
    };
    this.state.logs[logKey] = entry;
    this.enqueue('habit_log', entry.id, entry);
    this.save();
    return entry;
  }

  // ==========================================================================
  // Tasks & Events CRUD
  // ==========================================================================
  getActiveTasks() {
    return (this.state.tasks || [])
      .filter((t) => !t.deletedAt)
      .sort((a, b) => {
        if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        const ta = a.startTime || '99:99';
        const tb = b.startTime || '99:99';
        if (ta !== tb) return ta.localeCompare(tb);
        return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
      });
  }

  getTaskById(id) {
    return (this.state.tasks || []).find((t) => t.id === id && !t.deletedAt) || null;
  }

  getTasksForDate(dateKey) {
    return this.getActiveTasks().filter((t) => t.dueDate === dateKey);
  }

  getOverdueTasks(todayKey = getTodayKey()) {
    return this.getActiveTasks().filter((t) => t.status !== 'done' && t.dueDate < todayKey);
  }

  createTask(data) {
    const ts = nowIso();
    const kind = data.kind === 'event' ? 'event' : 'task';
    const subtasks = Array.isArray(data.subtasks)
      ? data.subtasks
          .filter((s) => s && String(s.title || '').trim())
          .map((s) => ({ id: s.id || createUuid(), title: String(s.title).trim(), done: Boolean(s.done) }))
      : [];
    const task = {
      id: createUuid(),
      kind,
      title: (data.title || '').trim() || (kind === 'event' ? 'Event Baru' : 'Tugas Baru'),
      category: data.category || 'Produktivitas',
      icon: data.icon || (kind === 'event' ? 'calendar' : 'check-square'),
      color: data.color || (kind === 'event' ? '#F97316' : '#1D6FE2'),
      dueDate: data.dueDate || getTodayKey(),
      startTime: data.startTime || '',
      endTime: kind === 'event' ? (data.endTime || '') : '',
      location: kind === 'event' ? String(data.location || '').trim() : '',
      priority: ['normal', 'penting', 'mendesak'].includes(data.priority) ? data.priority : 'normal',
      status: 'pending',
      subtasks,
      note: String(data.note || '').trim(),
      sortOrder: (this.state.tasks || []).length,
      completedAt: null,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    };
    if (!Array.isArray(this.state.tasks)) this.state.tasks = [];
    this.state.tasks.push(task);
    this.enqueue('task', task.id, task);
    this.save();
    return task;
  }

  updateTask(id, patch) {
    const idx = (this.state.tasks || []).findIndex((t) => t.id === id);
    if (idx === -1) return null;
    const prev = this.state.tasks[idx];
    const kind = patch.kind !== undefined ? (patch.kind === 'event' ? 'event' : 'task') : prev.kind;
    const subtasks = patch.subtasks !== undefined
      ? (Array.isArray(patch.subtasks)
          ? patch.subtasks
              .filter((s) => s && String(s.title || '').trim())
              .map((s) => ({ id: s.id || createUuid(), title: String(s.title).trim(), done: Boolean(s.done) }))
          : [])
      : prev.subtasks;
    const updated = {
      ...prev,
      ...patch,
      kind,
      title: patch.title !== undefined ? ((patch.title || '').trim() || prev.title) : prev.title,
      endTime: kind === 'event' ? (patch.endTime !== undefined ? patch.endTime : prev.endTime) : '',
      location: kind === 'event' ? String(patch.location !== undefined ? patch.location : prev.location).trim() : '',
      note: patch.note !== undefined ? String(patch.note || '').trim() : prev.note,
      subtasks,
      updatedAt: nowIso(),
    };
    this.state.tasks[idx] = updated;
    this.enqueue('task', updated.id, updated);
    this.save();
    return updated;
  }

  deleteTask(id) {
    const idx = (this.state.tasks || []).findIndex((t) => t.id === id);
    if (idx === -1) return null;
    const ts = nowIso();
    const deleted = {
      ...this.state.tasks[idx],
      deletedAt: ts,
      updatedAt: ts,
    };
    this.state.tasks[idx] = deleted;
    this.enqueue('task', deleted.id, deleted);
    this.save();
    return deleted;
  }

  toggleTaskDone(id) {
    const task = this.getTaskById(id);
    if (!task) return { action: 'noop' };
    const nextDone = task.status !== 'done';
    const ts = nowIso();
    const updated = this.updateTask(id, {
      status: nextDone ? 'done' : 'pending',
      completedAt: nextDone ? ts : null,
    });
    return { action: nextDone ? 'checked' : 'unchecked', task: updated };
  }

  toggleSubtask(taskId, subtaskId) {
    const task = this.getTaskById(taskId);
    if (!task || !Array.isArray(task.subtasks)) return null;
    const nextSubs = task.subtasks.map((s) =>
      s.id === subtaskId ? { ...s, done: !s.done } : s
    );
    return this.updateTask(taskId, { subtasks: nextSubs });
  }

  rescheduleTaskTomorrow(taskId) {
    const task = this.getTaskById(taskId);
    if (!task) return null;
    const baseDate = task.dueDate && task.dueDate >= getTodayKey() ? task.dueDate : getTodayKey();
    const nextDate = addDays(baseDate, 1);
    return this.updateTask(taskId, { dueDate: nextDate });
  }

  // ==========================================================================
  // Most Important 3 (Fokus Utama Harian — maks. 3 item per hari)
  // ==========================================================================
  getDailyFocus(dateKey) {
    if (!this.state.dailyFocus || typeof this.state.dailyFocus !== 'object') {
      this.state.dailyFocus = {};
    }
    const list = this.state.dailyFocus[dateKey];
    return Array.isArray(list) ? list : [];
  }

  isDailyFocus(dateKey, itemKey) {
    return this.getDailyFocus(dateKey).includes(itemKey);
  }

  toggleDailyFocus(dateKey, itemKey) {
    if (!this.state.dailyFocus || typeof this.state.dailyFocus !== 'object') {
      this.state.dailyFocus = {};
    }
    const cur = this.getDailyFocus(dateKey);
    if (cur.includes(itemKey)) {
      this.state.dailyFocus[dateKey] = cur.filter((k) => k !== itemKey);
      this.save();
      return { action: 'removed', count: this.state.dailyFocus[dateKey].length };
    }
    if (cur.length >= 3) {
      return { action: 'limit', count: cur.length };
    }
    this.state.dailyFocus[dateKey] = [...cur, itemKey];
    this.save();
    return { action: 'added', count: this.state.dailyFocus[dateKey].length };
  }

  updateSettings(patch) {
    this.state.settings = {
      ...this.state.settings,
      ...patch,
      updatedAt: nowIso(),
    };
    this.enqueue('user_settings', 'settings', this.state.settings);
    this.save();
  }

  // Last-Write-Wins (LWW) merge for remote Supabase records
  mergeRemoteData({ habits = [], logs = [], tasks = [], settings = null }) {
    let changed = false;

    for (const remote of habits) {
      const localIdx = this.state.habits.findIndex((h) => h.id === remote.id);
      const normalized = {
        id: remote.id,
        name: remote.name,
        category: remote.category || 'Kesehatan',
        icon: remote.icon || 'sparkles',
        color: remote.color || '#10B981',
        frequencyDays: Array.isArray(remote.frequency_days) ? remote.frequency_days : [0, 1, 2, 3, 4, 5, 6],
        targetCount: Number(remote.target_count) || 1,
        unit: remote.unit || 'kali',
        reminderTime: remote.reminder_time || '',
        sortOrder: Number(remote.sort_order) || 0,
        archived: Boolean(remote.archived),
        createdAt: remote.created_at || nowIso(),
        updatedAt: remote.updated_at || nowIso(),
        deletedAt: remote.deleted_at || null,
      };

      if (localIdx === -1) {
        this.state.habits.push(normalized);
        changed = true;
      } else {
        const local = this.state.habits[localIdx];
        if (new Date(normalized.updatedAt).getTime() > new Date(local.updatedAt || 0).getTime()) {
          this.state.habits[localIdx] = normalized;
          changed = true;
        }
      }
    }

    for (const remote of logs) {
      const logKey = `${remote.habit_id}__${remote.log_date}`;
      const normalized = {
        id: remote.id,
        habitId: remote.habit_id,
        logDate: remote.log_date,
        status: remote.status,
        value: Number(remote.value) || 0,
        note: remote.note || '',
        updatedAt: remote.updated_at || nowIso(),
        deletedAt: remote.deleted_at || null,
      };
      const local = this.state.logs[logKey];
      if (!local || new Date(normalized.updatedAt).getTime() > new Date(local.updatedAt || 0).getTime()) {
        this.state.logs[logKey] = normalized;
        changed = true;
      }
    }

    if (!Array.isArray(this.state.tasks)) this.state.tasks = [];
    for (const remote of tasks) {
      const localIdx = this.state.tasks.findIndex((t) => t.id === remote.id);
      const normalized = {
        id: remote.id,
        kind: remote.kind === 'event' ? 'event' : 'task',
        title: remote.title,
        category: remote.category || 'Produktivitas',
        icon: remote.icon || (remote.kind === 'event' ? 'calendar' : 'check-square'),
        color: remote.color || '#1D6FE2',
        dueDate: remote.due_date,
        startTime: remote.start_time || '',
        endTime: remote.end_time || '',
        location: remote.location || '',
        priority: remote.priority || 'normal',
        status: remote.status === 'done' ? 'done' : 'pending',
        subtasks: Array.isArray(remote.subtasks) ? remote.subtasks : [],
        note: remote.note || '',
        sortOrder: Number(remote.sort_order) || 0,
        completedAt: remote.completed_at || null,
        createdAt: remote.created_at || nowIso(),
        updatedAt: remote.updated_at || nowIso(),
        deletedAt: remote.deleted_at || null,
      };
      if (localIdx === -1) {
        this.state.tasks.push(normalized);
        changed = true;
      } else {
        const local = this.state.tasks[localIdx];
        if (new Date(normalized.updatedAt).getTime() > new Date(local.updatedAt || 0).getTime()) {
          this.state.tasks[localIdx] = normalized;
          changed = true;
        }
      }
    }

    if (settings && settings.updated_at) {
      if (new Date(settings.updated_at).getTime() > new Date(this.state.settings.updatedAt || 0).getTime()) {
        this.state.settings = {
          theme: settings.theme || this.state.settings.theme,
          darkMode: settings.dark_mode || this.state.settings.darkMode,
          updatedAt: settings.updated_at,
        };
        changed = true;
      }
    }

    this.state.lastSyncedAt = nowIso();
    if (changed) {
      this.save();
    } else {
      try {
        localStorage.setItem(APP_CONFIG.storageKey, JSON.stringify(this.state));
      } catch {}
    }
  }

  replaceWithRemoteData({ habits = [], logs = [], tasks = [], settings = null }) {
    this.state.habits = habits.map((remote) => ({
      id: remote.id,
      name: remote.name,
      category: remote.category || 'Kesehatan',
      icon: remote.icon || 'sparkles',
      color: remote.color || '#10B981',
      frequencyDays: Array.isArray(remote.frequency_days) ? remote.frequency_days : [0, 1, 2, 3, 4, 5, 6],
      targetCount: Number(remote.target_count) || 1,
      unit: remote.unit || 'kali',
      reminderTime: remote.reminder_time || '',
      sortOrder: Number(remote.sort_order) || 0,
      archived: Boolean(remote.archived),
      createdAt: remote.created_at || nowIso(),
      updatedAt: remote.updated_at || nowIso(),
      deletedAt: remote.deleted_at || null,
    }));

    const logsMap = {};
    for (const remote of logs) {
      const logKey = `${remote.habit_id}__${remote.log_date}`;
      logsMap[logKey] = {
        id: remote.id,
        habitId: remote.habit_id,
        logDate: remote.log_date,
        status: remote.status,
        value: Number(remote.value) || 0,
        note: remote.note || '',
        updatedAt: remote.updated_at || nowIso(),
        deletedAt: remote.deleted_at || null,
      };
    }
    this.state.logs = logsMap;

    this.state.tasks = tasks.map((remote) => ({
      id: remote.id,
      kind: remote.kind === 'event' ? 'event' : 'task',
      title: remote.title,
      category: remote.category || 'Produktivitas',
      icon: remote.icon || (remote.kind === 'event' ? 'calendar' : 'check-square'),
      color: remote.color || '#1D6FE2',
      dueDate: remote.due_date,
      startTime: remote.start_time || '',
      endTime: remote.end_time || '',
      location: remote.location || '',
      priority: remote.priority || 'normal',
      status: remote.status === 'done' ? 'done' : 'pending',
      subtasks: Array.isArray(remote.subtasks) ? remote.subtasks : [],
      note: remote.note || '',
      sortOrder: Number(remote.sort_order) || 0,
      completedAt: remote.completed_at || null,
      createdAt: remote.created_at || nowIso(),
      updatedAt: remote.updated_at || nowIso(),
      deletedAt: remote.deleted_at || null,
    }));

    if (settings && settings.updated_at) {
      if (new Date(settings.updated_at).getTime() >= new Date(this.state.settings.updatedAt || 0).getTime()) {
        this.state.settings = {
          theme: settings.theme || this.state.settings.theme,
          darkMode: settings.dark_mode || this.state.settings.darkMode,
          updatedAt: settings.updated_at,
        };
      }
    }

    this.state.isSampleData = false;
    this.state.outbox = this.state.outbox.filter((item) => item.entity === 'user_settings');
    this.state.lastSyncedAt = nowIso();
    this.save();
  }

  clearOutboxItems(syncedIds) {
    const idSet = new Set(syncedIds);
    this.state.outbox = this.state.outbox.filter((item) => !idSet.has(`${item.entity}:${item.id}`));
    this.state.lastSyncedAt = nowIso();
    this.save();
  }

  exportJSON() {
    return JSON.stringify({
      app: APP_CONFIG.appName,
      exportedAt: nowIso(),
      version: 1,
      habits: this.state.habits.filter((h) => !h.deletedAt),
      logs: Object.values(this.state.logs).filter((l) => !l.deletedAt),
      tasks: (this.state.tasks || []).filter((t) => !t.deletedAt),
      settings: this.state.settings,
    }, null, 2);
  }

  importJSON(rawText) {
    const data = JSON.parse(rawText);
    if (!Array.isArray(data.habits)) {
      throw new Error('Format cadangan tidak valid (daftar habit tidak ditemukan).');
    }
    const logsMap = {};
    const logsArr = Array.isArray(data.logs) ? data.logs : Object.values(data.logs || {});
    for (const log of logsArr) {
      if (log && log.habitId && log.logDate) {
        logsMap[`${log.habitId}__${log.logDate}`] = log;
      }
    }
    this.state.isSampleData = false;
    this.state.habits = data.habits;
    this.state.logs = logsMap;
    this.state.tasks = Array.isArray(data.tasks) ? data.tasks : [];
    if (data.settings) {
      this.state.settings = {
        theme: data.settings.theme || this.state.settings.theme,
        darkMode: data.settings.darkMode || this.state.settings.darkMode,
        updatedAt: nowIso(),
      };
    }
    // Queue all imported records for next Supabase sync
    this.state.outbox = [];
    this.state.habits.forEach((h) => this.enqueue('habit', h.id, h));
    Object.values(this.state.logs).forEach((l) => this.enqueue('habit_log', l.id, l));
    this.state.tasks.forEach((t) => this.enqueue('task', t.id, t));
    this.save();
  }

  loadSampleData() {
    const currentSettings = this.state.settings;
    const seeded = makeSeedState();
    seeded.settings = currentSettings;
    seeded.isSampleData = true;
    this.state = seeded;
    this.save();
  }

  clearAllData() {
    const currentSettings = this.state.settings;
    this.state = {
      version: 1,
      isSampleData: false,
      habits: [],
      logs: {},
      tasks: [],
      settings: currentSettings,
      outbox: [],
      lastSyncedAt: null,
    };
    this.save();
  }
}

export const store = new HabitStore();
