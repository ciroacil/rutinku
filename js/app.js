// RutinKu Main UI Controller
import {
  APP_CONFIG,
  CATEGORIES,
  getHabitColorStyle,
  HABIT_COLORS,
  THEMES,
} from './config.js';
import { HABIT_ICON_KEYS, renderIcon } from './icons.js';
import {
  addDays,
  DAY_SHORT_ID,
  formatLongDateID,
  formatMonthYearID,
  formatRelativeSyncTime,
  formatScheduleLabel,
  formatShortDateID,
  formatWeekRangeID,
  getMonthCalendarGrid,
  getRolling7Dates,
  getTodayKey,
  getWeekDatesMonSun,
  isHabitScheduledOn,
  parseDateKey,
  WEEKDAYS_MON_FIRST,
} from './date-utils.js';
import { store } from './store.js';
import {
  buildWeeklyAnalytics,
  computeHabitCompletionRate,
  computeHabitStreak,
  isMissedPreviousScheduledDay,
} from './analytics.js';
import { supabaseSync } from './supabase-sync.js';

// ============================================================================
// UI State
// ============================================================================
const nowDateObj = new Date();
const uiState = {
  activeTab: 'today',         // 'today' | 'habits' | 'analytics' | 'settings'
  selectedDate: getTodayKey(),
  lastKnownToday: getTodayKey(),
  todayFilter: 'all',         // 'all' | 'habits' | 'tasks'
  showUnscheduledToday: false,
  activitySubTab: 'habits',   // 'habits' | 'tasks'
  habitFilter: 'Semua',
  taskFilter: 'all',          // 'all' | 'task' | 'event' | 'upcoming' | 'done'
  taskCalYear: nowDateObj.getFullYear(),
  taskCalMonth: nowDateObj.getMonth(),
  taskCalSelectedDate: null,  // null = semua tanggal, or 'YYYY-MM-DD'
  analyticsWeekOffset: 0,
  activeChartIndex: null,
  breakdownExpanded: false,   // Rincian terlipat secara default
  sheetMode: 'habit',         // 'habit' | 'task' | 'habit-detail'
  sheetHabitId: null,         // null = create mode, string = quick-edit mode
  sheetTaskId: null,          // null = create mode, string = edit task/event
  sheetDateKey: null,
  sheetForm: null,
  sheetTaskForm: null,
  detailHabitId: null,
  detailTab: 'calendar',      // 'calendar' | 'stats' | 'edit'
  detailCalYear: nowDateObj.getFullYear(),
  detailCalMonth: nowDateObj.getMonth(),
  detailSelectedDate: getTodayKey(),
  deferredInstallPrompt: null,
  sbEmailDraft: '',
  sbFeedback: { text: '', tone: 'info' },
  sbBusy: false,
};

let undoTimer = null;
let undoSnapshot = null;

// ============================================================================
// Helpers
// ============================================================================
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getEffectiveDarkMode() {
  const pref = store.state.settings.darkMode || 'system';
  if (pref === 'dark') return true;
  if (pref === 'light') return false;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyThemeAndMode() {
  const themeId = store.state.settings.theme || 'zamrud';
  const isDark = getEffectiveDarkMode();
  const root = document.documentElement;
  root.setAttribute('data-theme', themeId);
  root.setAttribute('data-mode', isDark ? 'dark' : 'light');

  const themeObj = THEMES.find((t) => t.id === themeId) || THEMES[0];
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) {
    metaTheme.setAttribute('content', isDark ? '#0E1116' : themeObj.swatch);
  }

  const toggleBtn = document.getElementById('header-theme-toggle');
  if (toggleBtn) {
    toggleBtn.innerHTML = renderIcon(isDark ? 'sun' : 'moon', 18, 2.1);
    toggleBtn.setAttribute('aria-label', isDark ? 'Ganti ke Mode Terang' : 'Ganti ke Mode Gelap');
    toggleBtn.setAttribute('title', isDark ? 'Mode Terang' : 'Mode Gelap');
  }
}

// ============================================================================
// 5-Second Undo Toast (Tombol Urungkan 5 Detik)
// ============================================================================
function showUndoToast(message, snapshot, allowUndo = true) {
  const toastEl = document.getElementById('undo-toast');
  const msgEl = document.getElementById('undo-toast-msg');
  const btnEl = document.getElementById('undo-toast-btn');
  const barEl = document.getElementById('undo-progress-fill');
  if (!toastEl || !msgEl || !btnEl || !barEl) return;

  if (undoTimer) {
    clearTimeout(undoTimer);
    undoTimer = null;
  }

  undoSnapshot = allowUndo ? snapshot : null;
  msgEl.textContent = message;
  btnEl.classList.toggle('hidden', !allowUndo);

  // Restart CSS 5s countdown bar cleanly
  barEl.classList.remove('running');
  void barEl.offsetWidth;
  barEl.classList.add('running');

  toastEl.classList.add('show');

  undoTimer = setTimeout(() => {
    hideUndoToast();
  }, APP_CONFIG.undoDurationMs);
}

function hideUndoToast() {
  const toastEl = document.getElementById('undo-toast');
  const barEl = document.getElementById('undo-progress-fill');
  if (undoTimer) {
    clearTimeout(undoTimer);
    undoTimer = null;
  }
  undoSnapshot = null;
  if (toastEl) toastEl.classList.remove('show');
  if (barEl) barEl.classList.remove('running');
}

function triggerHaptic(ms = 12) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {}
}

function updateAppBadge() {
  try {
    if (typeof navigator === 'undefined') return;
    const todayKey = getTodayKey();
    const habits = store.getActiveHabits();
    let remaining = 0;
    for (const h of habits) {
      if (isHabitScheduledOn(h, todayKey)) {
        const log = store.getLog(h.id, todayKey);
        if (!log || (log.status !== 'done' && log.status !== 'skipped')) remaining++;
      }
    }
    const todayTasks = store.getTasksForDate(todayKey);
    const overdueTasks = store.getOverdueTasks(todayKey);
    remaining += todayTasks.filter((t) => t.status !== 'done').length;
    remaining += overdueTasks.length;

    if (remaining > 0 && typeof navigator.setAppBadge === 'function') {
      navigator.setAppBadge(remaining).catch(() => {});
    } else if (remaining === 0 && typeof navigator.clearAppBadge === 'function') {
      navigator.clearAppBadge().catch(() => {});
    }
  } catch {}
}

function handleUndoClick() {
  if (!undoSnapshot) return;
  const snap = undoSnapshot;
  triggerHaptic(15);
  hideUndoToast();
  store.restoreSnapshot(snap);
  supabaseSync.scheduleSync();
}

// ============================================================================
// Header & Sync Status UI
// ============================================================================
function updateHeader() {
  const titleEl = document.getElementById('header-title');
  const subEl = document.getElementById('header-subtitle');

  const habitCount = store.getActiveHabits().length;
  const pendingTasks = store.getActiveTasks().filter((t) => t.status !== 'done').length;

  const tabMeta = {
    today: { title: 'RutinKu', sub: formatLongDateID(uiState.selectedDate) },
    habits: uiState.activitySubTab === 'tasks'
      ? { title: 'Tugas & Event', sub: `${pendingTasks} belum selesai • ${habitCount} habit` }
      : { title: 'Habit & Tugas', sub: `${habitCount} kebiasaan aktif • ${pendingTasks} tugas` },
    analytics: { title: 'Analisa Mingguan', sub: 'Ringkasan progres & wawasan' },
    settings: { title: 'Setelan', sub: 'Tema, mode gelap & sinkronisasi' },
  };
  const info = tabMeta[uiState.activeTab] || tabMeta.today;
  if (titleEl) titleEl.textContent = info.title;
  if (subEl) subEl.textContent = info.sub;
}

function updateSyncChip() {
  const chip = document.getElementById('header-sync-chip');
  const label = document.getElementById('header-sync-label');
  if (!chip || !label) return;
  const st = supabaseSync.getStatus();
  chip.setAttribute('data-state', st.code);
  label.textContent = st.shortLabel;
  chip.setAttribute('title', st.detail);
}

// ============================================================================
// Shared Task / Event Card Renderer
// ============================================================================
function renderTaskCard(task, { showDate = false, isOverdue = false, focusDateKey = null } = {}) {
  const isDone = task.status === 'done';
  const isEvent = task.kind === 'event';
  const colorStyle = getHabitColorStyle(task.color);
  const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
  const subDone = subtasks.filter((s) => s.done).length;
  const focusKey = `task:${task.id}`;
  const isFocused = focusDateKey ? store.isDailyFocus(focusDateKey, focusKey) : false;

  const timeLabel = task.startTime
    ? (isEvent && task.endTime ? `${task.startTime}–${task.endTime}` : task.startTime)
    : '';

  const priorityLabel = task.priority === 'mendesak'
    ? 'Mendesak'
    : task.priority === 'penting'
      ? 'Penting'
      : '';

  const besokBtn = !isDone
    ? `<button type="button" class="besok-btn" data-action="reschedule-tomorrow" data-id="${task.id}" aria-label="Geser ${escapeHtml(task.title)} ke besok" title="Geser ke besok (+1 hari)">Besok ${renderIcon('arrow-right', 11, 2.4)}</button>`
    : '';

  const focusBtn = focusDateKey
    ? `<button type="button" class="focus-star-btn ${isFocused ? 'active' : ''}" data-action="toggle-focus" data-focus-key="${focusKey}" aria-label="${isFocused ? 'Hapus dari' : 'Jadikan'} Fokus Utama" aria-pressed="${isFocused}" title="Fokus Utama (maks. 3)">${renderIcon(isFocused ? 'star-fill' : 'star', 15, 2.1)}</button>`
    : '';

  return `
    <article class="today-card task-card ${isDone ? 'is-done' : ''} ${isFocused ? 'is-focused' : ''}" style="${colorStyle}">
      <button type="button" class="habit-card-main" data-action="quick-edit-task" data-id="${task.id}" aria-label="Ubah ${escapeHtml(task.title)}">
        <div class="habit-icon-badge" aria-hidden="true">
          ${renderIcon(task.icon || (isEvent ? 'calendar' : 'check-square'), 20, 2.1)}
        </div>
        <div class="habit-info">
          <div class="habit-name-row">
            <h3 class="habit-name">${escapeHtml(task.title)}</h3>
          </div>
          <div class="habit-meta">
            <span class="meta-pill kind-pill ${isEvent ? 'is-event' : 'is-task'}">${isEvent ? 'Event' : 'Tugas'}</span>
            ${isOverdue && !isDone ? `<span class="meta-pill overdue-pill">Terlambat • ${formatShortDateID(task.dueDate)}</span>` : ''}
            ${showDate && !isOverdue ? `<span class="meta-pill">${renderIcon('calendar', 11, 2.2)} ${formatShortDateID(task.dueDate)}</span>` : ''}
            ${timeLabel ? `<span class="meta-pill">${renderIcon('clock', 11, 2.2)} ${escapeHtml(timeLabel)}</span>` : ''}
            ${isEvent && task.location ? `<span class="meta-pill">${renderIcon('map-pin', 11, 2.2)} ${escapeHtml(task.location)}</span>` : ''}
            ${priorityLabel && !isDone ? `<span class="meta-pill priority-pill priority-${task.priority}">${renderIcon('flag', 10, 2.3)} ${priorityLabel}</span>` : ''}
            ${subtasks.length > 0 ? `<span class="meta-pill count-pill">${renderIcon('list-checks', 11, 2.2)} ${subDone}/${subtasks.length}</span>` : ''}
          </div>
        </div>
      </button>

      <div class="today-card-actions">
        ${besokBtn}
        ${focusBtn}
        <button
          type="button"
          class="check-circle-btn ${isDone ? 'is-done' : ''}"
          data-action="toggle-task"
          data-id="${task.id}"
          aria-label="${isDone ? 'Batalkan selesai' : 'Tandai selesai'} ${escapeHtml(task.title)}"
          aria-pressed="${isDone}"
        >
          ${renderIcon('check', 18, 2.7)}
        </button>
      </div>
    </article>
  `;
}

// ============================================================================
// Tab 1: Hari Ini (7 Date Capsules + HabitNow Cards + Tugas & Event)
// ============================================================================
function getDayProgressState(dateKey, habits) {
  let scheduled = 0;
  let done = 0;
  for (const h of habits) {
    const isSched = isHabitScheduledOn(h, dateKey);
    const log = store.getLog(h.id, dateKey);
    if (isSched) scheduled++;
    if (log && log.status === 'done') {
      done++;
      if (!isSched) scheduled++;
    }
  }
  const dayTasks = store.getTasksForDate(dateKey);
  for (const t of dayTasks) {
    scheduled++;
    if (t.status === 'done') done++;
  }
  if (scheduled === 0 || done === 0) return 'none';
  if (done >= scheduled) return 'complete';
  return 'partial';
}

function renderTodayView() {
  const container = document.getElementById('view-today');
  if (!container) return;

  const todayKey = getTodayKey();
  const habits = store.getActiveHabits();
  const weekDates = getWeekDatesMonSun(uiState.selectedDate);
  const isViewingToday = uiState.selectedDate === todayKey;

  const scheduledHabits = habits.filter((h) => {
    const isSched = isHabitScheduledOn(h, uiState.selectedDate);
    const log = store.getLog(h.id, uiState.selectedDate);
    return isSched || Boolean(log);
  });

  const habitDoneCount = scheduledHabits.filter((h) => {
    const log = store.getLog(h.id, uiState.selectedDate);
    return log && log.status === 'done';
  }).length;

  const dateTasks = store.getTasksForDate(uiState.selectedDate);
  const overdueTasks = isViewingToday ? store.getOverdueTasks(todayKey) : [];
  const combinedTasks = [
    ...overdueTasks.map((t) => ({ task: t, isOverdue: true })),
    ...dateTasks.map((t) => ({ task: t, isOverdue: false })),
  ].sort((a, b) => {
    const aDone = a.task.status === 'done' ? 1 : 0;
    const bDone = b.task.status === 'done' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    return (a.task.startTime || '99:99').localeCompare(b.task.startTime || '99:99');
  });

  const taskDoneCount = dateTasks.filter((t) => t.status === 'done').length;
  const totalCount = scheduledHabits.length + dateTasks.length;
  const doneCount = habitDoneCount + taskDoneCount;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  // Never Miss Twice detection + Fokus Utama 3 priority sorting
  const neverMissSet = new Set();
  for (const h of scheduledHabits) {
    const log = store.getLog(h.id, uiState.selectedDate);
    const doneOrSkip = log && (log.status === 'done' || log.status === 'skipped');
    if (!doneOrSkip && uiState.selectedDate <= todayKey && isMissedPreviousScheduledDay(h, (hid, dk) => store.getLog(hid, dk), uiState.selectedDate)) {
      neverMissSet.add(h.id);
    }
  }

  // Sort habits: pending/partial first (Fokus Utama -> Bangkit Hari Ini -> sortOrder), done/skipped below
  const sortedHabits = [...scheduledHabits].sort((a, b) => {
    const logA = store.getLog(a.id, uiState.selectedDate);
    const logB = store.getLog(b.id, uiState.selectedDate);
    const rank = (log) => {
      if (!log || log.status === 'partial') return 0;
      if (log.status === 'done') return 1;
      return 2;
    };
    const rDiff = rank(logA) - rank(logB);
    if (rDiff !== 0) return rDiff;
    const fA = store.isDailyFocus(uiState.selectedDate, `habit:${a.id}`) ? 0 : 1;
    const fB = store.isDailyFocus(uiState.selectedDate, `habit:${b.id}`) ? 0 : 1;
    if (fA !== fB) return fA - fB;
    const nmA = neverMissSet.has(a.id) ? 0 : 1;
    const nmB = neverMissSet.has(b.id) ? 0 : 1;
    if (nmA !== nmB) return nmA - nmB;
    return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  });

  // Build Fokus Utama 3 (MIT) spotlight items for selectedDate
  const focusKeys = store.getDailyFocus(uiState.selectedDate);
  const focusItems = [];
  for (const key of focusKeys) {
    if (key.startsWith('habit:')) {
      const id = key.slice(6);
      const h = scheduledHabits.find((x) => x.id === id);
      if (h) {
        const log = store.getLog(h.id, uiState.selectedDate);
        focusItems.push({
          key,
          kind: 'habit',
          id: h.id,
          title: h.name,
          done: Boolean(log && log.status === 'done'),
          color: h.color,
        });
      }
    } else if (key.startsWith('task:')) {
      const id = key.slice(5);
      const entry = combinedTasks.find((x) => x.task.id === id);
      if (entry) {
        focusItems.push({
          key,
          kind: 'task',
          id: entry.task.id,
          title: entry.task.title,
          done: entry.task.status === 'done',
          color: entry.task.color,
        });
      }
    }
  }
  const focusDoneCount = focusItems.filter((i) => i.done).length;
  const focusSpotlightHtml = focusItems.length > 0
    ? `
      <section class="focus-spotlight-card" aria-label="Fokus utama hari ini">
        <div class="focus-spotlight-head">
          <span class="focus-spotlight-title">${renderIcon('star-fill', 14, 2)} Fokus Utama (${focusDoneCount}/${focusItems.length})</span>
          <span class="focus-spotlight-sub">Maks. 3 prioritas</span>
        </div>
        <div class="focus-spotlight-list">
          ${focusItems.map((item) => `
            <div class="focus-chip-row ${item.done ? 'is-done' : ''}">
              <button type="button" class="focus-chip-check ${item.done ? 'is-done' : ''}" data-action="${item.kind === 'habit' ? 'toggle-check' : 'toggle-task'}" data-id="${item.id}" aria-label="Tandai ${escapeHtml(item.title)}">
                ${item.done ? renderIcon('check', 12, 2.8) : ''}
              </button>
              <span class="focus-chip-label">${escapeHtml(item.title)}</span>
              <button type="button" class="focus-chip-unpin" data-action="toggle-focus" data-focus-key="${item.key}" aria-label="Lepas dari Fokus Utama" title="Lepas">${renderIcon('x', 13, 2.3)}</button>
            </div>
          `).join('')}
        </div>
      </section>
    `
    : (totalCount >= 3
      ? `<p class="focus-hint-line">${renderIcon('star', 13, 2.2)}<span>Ketuk bintang pada habit atau tugas untuk memilih maks. <strong>3 Fokus Utama</strong> hari ini.</span></p>`
      : '');

  const neverMissBannerHtml = neverMissSet.size > 0
    ? `
      <div class="nudge-banner" role="status">
        <span class="nudge-icon" aria-hidden="true">${renderIcon('flame', 15, 2.3)}</span>
        <span><strong>Jangan putus 2 hari!</strong> ${neverMissSet.size} habit kemarin terlewat — selesaikan hari ini untuk menjaga konsistensimu.</span>
      </div>
    `
    : '';

  const capsulesHtml = weekDates.map((dKey) => {
    const dObj = parseDateKey(dKey);
    const dayLabel = DAY_SHORT_ID[dObj.getDay()];
    const dayNum = dObj.getDate();
    const isSelected = dKey === uiState.selectedDate;
    const isToday = dKey === todayKey;
    const prog = getDayProgressState(dKey, habits);
    return `
      <button
        type="button"
        class="date-capsule ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}"
        data-date="${dKey}"
        data-progress="${prog}"
        aria-label="${formatLongDateID(dKey)}"
        aria-pressed="${isSelected}"
      >
        <span class="capsule-day">${dayLabel}</span>
        <span class="capsule-num">${dayNum}</span>
        <span class="capsule-dot" aria-hidden="true"></span>
      </button>
    `;
  }).join('');

  const habitCardsHtml = sortedHabits.length === 0
    ? `
      <div class="empty-state">
        <div class="empty-state-icon">${renderIcon('sparkles', 24)}</div>
        <h3>${habits.length === 0 ? 'Belum ada habit' : 'Tidak ada jadwal habit di hari ini'}</h3>
        <p>${habits.length === 0
          ? 'Mulai bangun kebiasaan baik pertamamu dengan menekan tombol tambah di bawah.'
          : 'Nikmati waktu istirahatmu, atau tambahkan habit baru kapan saja.'}</p>
        <button type="button" class="btn btn-primary" data-action="open-create">
          ${renderIcon('plus', 16)}
          <span>Tambah Habit</span>
        </button>
      </div>
    `
    : sortedHabits.map((habit) => {
      const log = store.getLog(habit.id, uiState.selectedDate);
      const status = log ? log.status : 'none';
      const val = log ? (log.value || 0) : 0;
      const target = habit.targetCount || 1;
      const streak = computeHabitStreak(habit, (hid, dk) => store.getLog(hid, dk));
      const colorStyle = getHabitColorStyle(habit.color);
      const isNeverMiss = neverMissSet.has(habit.id);
      const focusKey = `habit:${habit.id}`;
      const isFocused = store.isDailyFocus(uiState.selectedDate, focusKey);

      let checkInner = renderIcon('check', 18, 2.7);
      let checkClass = '';
      if (status === 'done') {
        checkClass = 'is-done';
      } else if (status === 'partial') {
        checkClass = 'is-partial';
        const frac = Math.min(1, val / target);
        const r = 17;
        const c = 2 * Math.PI * r;
        const offset = c * (1 - frac);
        checkInner = `
          <svg class="check-ring-svg" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="${r}" fill="none" stroke="currentColor" stroke-opacity="0.22" stroke-width="3"></circle>
            <circle cx="20" cy="20" r="${r}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"></circle>
          </svg>
          <span class="check-partial-label">${val}</span>
        `;
      } else if (status === 'skipped') {
        checkClass = 'is-skipped';
        checkInner = renderIcon('minus', 16, 2.5);
      }

      const quickPlusBtn = target > 1 && status !== 'done'
        ? `<button type="button" class="quick-step-btn" data-action="quick-inc" data-id="${habit.id}" aria-label="Tambah 1 ${escapeHtml(habit.unit)}" title="+1 ${escapeHtml(habit.unit)}">+1</button>`
        : '';

      return `
        <article class="today-card ${status === 'done' ? 'is-done' : ''} ${status === 'skipped' ? 'is-skipped' : ''} ${isFocused ? 'is-focused' : ''}" style="${colorStyle}">
          <button type="button" class="habit-card-main" data-action="quick-edit" data-id="${habit.id}" aria-label="Ubah cepat ${escapeHtml(habit.name)}">
            <div class="habit-icon-badge" aria-hidden="true">
              ${renderIcon(habit.icon, 21, 2.1)}
            </div>
            <div class="habit-info">
              <div class="habit-name-row">
                <h3 class="habit-name">${escapeHtml(habit.name)}</h3>
              </div>
              <div class="habit-meta">
                ${isNeverMiss ? `<span class="meta-pill never-miss-pill">${renderIcon('flame', 10, 2.3)} Bangkit Hari Ini</span>` : ''}
                ${habit.reminderTime ? `<span class="meta-pill">${renderIcon('clock', 11, 2.2)} ${escapeHtml(habit.reminderTime)}</span>` : ''}
                ${target > 1 ? `<span class="meta-pill count-pill">${val}/${target} ${escapeHtml(habit.unit)}</span>` : `<span class="meta-pill">${escapeHtml(habit.category)}</span>`}
                ${streak > 0 ? `<span class="meta-pill streak-pill">${renderIcon('flame', 11, 2.2)} ${streak}</span>` : ''}
                ${status === 'skipped' ? `<span class="meta-pill skipped-pill">Dilewati</span>` : ''}
              </div>
            </div>
          </button>

          <div class="today-card-actions">
            ${quickPlusBtn}
            <button type="button" class="focus-star-btn ${isFocused ? 'active' : ''}" data-action="toggle-focus" data-focus-key="${focusKey}" aria-label="${isFocused ? 'Hapus dari' : 'Jadikan'} Fokus Utama" aria-pressed="${isFocused}" title="Fokus Utama (maks. 3)">
              ${renderIcon(isFocused ? 'star-fill' : 'star', 15, 2.1)}
            </button>
            <button
              type="button"
              class="check-circle-btn ${checkClass}"
              data-action="toggle-check"
              data-id="${habit.id}"
              aria-label="${status === 'done' ? 'Batalkan selesai' : 'Tandai selesai'} ${escapeHtml(habit.name)}"
              aria-pressed="${status === 'done'}"
            >
              ${checkInner}
            </button>
          </div>
        </article>
      `;
    }).join('');

  const taskCardsHtml = combinedTasks.length === 0
    ? `
      <div class="empty-state empty-state-compact">
        <p style="margin:0 0 10px">Tidak ada tugas atau event di tanggal ini.</p>
        <button type="button" class="btn btn-secondary" data-action="open-create-task">
          ${renderIcon('plus', 15)}
          <span>Tambah Tugas / Event</span>
        </button>
      </div>
    `
    : combinedTasks.map(({ task, isOverdue }) => renderTaskCard(task, { showDate: false, isOverdue, focusDateKey: uiState.selectedDate })).join('');

  const showHabits = uiState.todayFilter === 'all' || uiState.todayFilter === 'habits';
  const showTasks = uiState.todayFilter === 'all' || uiState.todayFilter === 'tasks';

  const unscheduledHabits = habits.filter((h) => {
    const isSched = isHabitScheduledOn(h, uiState.selectedDate);
    const log = store.getLog(h.id, uiState.selectedDate);
    return !isSched && !log;
  });

  const unscheduledHtml = unscheduledHabits.length === 0
    ? ''
    : `
      <div class="unscheduled-box">
        <button type="button" class="unscheduled-toggle" data-action="toggle-unscheduled" aria-expanded="${uiState.showUnscheduledToday}">
          <span>Di luar jadwal hari ini (${unscheduledHabits.length})</span>
          <span class="unscheduled-chevron ${uiState.showUnscheduledToday ? 'open' : ''}" aria-hidden="true">${renderIcon('chevron-down', 15, 2.3)}</span>
        </button>
        ${uiState.showUnscheduledToday ? `
          <div class="habit-list" style="margin-top:8px">
            ${unscheduledHabits.map((habit) => {
              const colorStyle = getHabitColorStyle(habit.color);
              return `
                <article class="today-card is-skipped" style="${colorStyle}">
                  <button type="button" class="habit-card-main" data-action="quick-edit" data-id="${habit.id}" aria-label="Ubah jadwal ${escapeHtml(habit.name)}">
                    <div class="habit-icon-badge" aria-hidden="true">${renderIcon(habit.icon, 20, 2.1)}</div>
                    <div class="habit-info">
                      <div class="habit-name-row"><h3 class="habit-name">${escapeHtml(habit.name)}</h3></div>
                      <div class="habit-meta">
                        <span class="meta-pill">${renderIcon('calendar', 11, 2.2)} ${escapeHtml(formatScheduleLabel(habit.frequencyDays))}</span>
                      </div>
                    </div>
                  </button>
                  <div class="today-card-actions">
                    <button type="button" class="quick-edit-btn" data-action="quick-edit" data-id="${habit.id}" title="Ubah jadwal">${renderIcon('edit', 15, 2.1)}</button>
                    <button type="button" class="check-circle-btn" data-action="toggle-check" data-id="${habit.id}" aria-label="Tandai selesai ${escapeHtml(habit.name)}">${renderIcon('check', 18, 2.7)}</button>
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        ` : ''}
      </div>
    `;

  container.innerHTML = `
    <div class="date-strip-card">
      <div class="date-strip-top">
        <span class="date-strip-label">${isViewingToday ? 'Hari Ini' : formatLongDateID(uiState.selectedDate)}</span>
        <div class="date-strip-nav">
          ${!isViewingToday ? `<button type="button" class="today-jump-btn" data-action="jump-today">Ke Hari Ini</button>` : ''}
          <button type="button" class="strip-arrow-btn" data-action="strip-prev" aria-label="Minggu sebelumnya">
            ${renderIcon('chevron-left', 16, 2.3)}
          </button>
          <button type="button" class="strip-arrow-btn" data-action="strip-next" aria-label="Minggu berikutnya">
            ${renderIcon('chevron-right', 16, 2.3)}
          </button>
        </div>
      </div>
      <div class="date-capsules" role="group" aria-label="Strip 7 kapsul tanggal">
        ${capsulesHtml}
      </div>
    </div>

    <div class="daily-summary">
      <div class="daily-summary-meta">
        <div class="daily-summary-top">
          <span class="daily-summary-text">${doneCount} dari ${totalCount} aktivitas selesai${pct === 100 && totalCount > 0 ? ' — Sempurna!' : ''}</span>
          <span class="daily-summary-pct">${pct}%</span>
        </div>
        <div class="progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-fill" style="width:${pct}%"></div>
        </div>
      </div>
    </div>

    ${neverMissBannerHtml}
    ${focusSpotlightHtml}

    <div class="filter-bar" role="tablist" aria-label="Filter aktivitas hari ini">
      <button type="button" class="filter-pill ${uiState.todayFilter === 'all' ? 'active' : ''}" data-action="filter-today" data-filter="all">Semua (${totalCount})</button>
      <button type="button" class="filter-pill ${uiState.todayFilter === 'habits' ? 'active' : ''}" data-action="filter-today" data-filter="habits">Habit (${scheduledHabits.length})</button>
      <button type="button" class="filter-pill ${uiState.todayFilter === 'tasks' ? 'active' : ''}" data-action="filter-today" data-filter="tasks">Tugas & Event (${combinedTasks.length})</button>
    </div>

    ${showHabits ? `
      <div class="section-header">
        <h2 class="section-title">Jadwal Harian (Habit)</h2>
        <span class="section-count">${habitDoneCount}/${scheduledHabits.length}</span>
      </div>
      <div class="habit-list" style="margin-bottom:${unscheduledHtml ? '10px' : '16px'}">
        ${habitCardsHtml}
      </div>
      ${unscheduledHtml}
    ` : ''}

    ${showTasks ? `
      <div class="section-header">
        <h2 class="section-title">Tugas & Event</h2>
        <button type="button" class="section-add-link" data-action="open-create-task">
          ${renderIcon('plus', 13, 2.5)} Tambah
        </button>
      </div>
      <div class="habit-list">
        ${taskCardsHtml}
      </div>
    ` : ''}
  `;
}

// ============================================================================
// Tab 2: Habit & Tugas (Sub-tab Habit w/ 7 Squircle Pills + Sub-tab Tugas & Event w/ Monthly Calendar)
// ============================================================================
function renderHabitsView() {
  const container = document.getElementById('view-habits');
  if (!container) return;

  const habits = store.getActiveHabits();
  const tasks = store.getActiveTasks();
  const pendingTasksCount = tasks.filter((t) => t.status !== 'done').length;

  const switcherHtml = `
    <div class="subtab-switcher" role="tablist" aria-label="Pilih tampilan Habit atau Tugas dan Event">
      <button type="button" class="subtab-btn ${uiState.activitySubTab === 'habits' ? 'active' : ''}" data-action="switch-activity-subtab" data-subtab="habits" role="tab" aria-selected="${uiState.activitySubTab === 'habits'}">
        ${renderIcon('sparkles', 15, 2.2)}
        <span>Habit (${habits.length})</span>
      </button>
      <button type="button" class="subtab-btn ${uiState.activitySubTab === 'tasks' ? 'active' : ''}" data-action="switch-activity-subtab" data-subtab="tasks" role="tab" aria-selected="${uiState.activitySubTab === 'tasks'}">
        ${renderIcon('calendar', 15, 2.2)}
        <span>Tugas & Event (${pendingTasksCount})</span>
      </button>
    </div>
  `;

  if (uiState.activitySubTab === 'tasks') {
    container.innerHTML = `${switcherHtml}${renderTasksSubTabHtml(tasks)}`;
    return;
  }

  const todayKey = getTodayKey();
  const last7 = getRolling7Dates(todayKey);

  const usedCategories = ['Semua', ...new Set(habits.map((h) => h.category || 'Lainnya'))];
  if (!usedCategories.includes(uiState.habitFilter)) {
    uiState.habitFilter = 'Semua';
  }

  const filtered = uiState.habitFilter === 'Semua'
    ? habits
    : habits.filter((h) => (h.category || 'Lainnya') === uiState.habitFilter);

  const filterHtml = usedCategories.map((cat) => `
    <button type="button" class="filter-pill ${uiState.habitFilter === cat ? 'active' : ''}" data-action="filter-cat" data-cat="${escapeHtml(cat)}">
      ${escapeHtml(cat)}
    </button>
  `).join('');

  const cardsHtml = filtered.length === 0
    ? `
      <div class="empty-state">
        <div class="empty-state-icon">${renderIcon('layout-grid', 24)}</div>
        <h3>Belum ada habit di kategori ini</h3>
        <p>Buat habit baru untuk mulai memantau streak dan konsistensi 7 harimu.</p>
        <button type="button" class="btn btn-primary" data-action="open-create">
          ${renderIcon('plus', 16)}
          <span>Buat Habit Baru</span>
        </button>
      </div>
    `
    : filtered.map((habit) => {
      const streak = computeHabitStreak(habit, (hid, dk) => store.getLog(hid, dk));
      const rate = computeHabitCompletionRate(habit, (hid, dk) => store.getLog(hid, dk), 14, todayKey);
      const colorStyle = getHabitColorStyle(habit.color);

      const pillsHtml = last7.map((dKey) => {
        const dObj = parseDateKey(dKey);
        const dayShort = DAY_SHORT_ID[dObj.getDay()];
        const dayNum = dObj.getDate();
        const log = store.getLog(habit.id, dKey);
        const status = log ? log.status : 'none';
        const isToday = dKey === todayKey;
        const scheduled = isHabitScheduledOn(habit, dKey);

        const cls = [
          'squircle-pill',
          status === 'done' ? 'is-done' : '',
          status === 'partial' ? 'is-partial' : '',
          status === 'skipped' ? 'is-skipped' : '',
          isToday ? 'is-today' : '',
          !scheduled ? 'is-unscheduled' : '',
        ].filter(Boolean).join(' ');

        return `
          <button
            type="button"
            class="${cls}"
            data-action="toggle-squircle"
            data-id="${habit.id}"
            data-date="${dKey}"
            aria-label="${escapeHtml(habit.name)} pada ${formatLongDateID(dKey)}: ${status === 'done' ? 'selesai' : 'belum'}"
            aria-pressed="${status === 'done'}"
          >
            <span class="squircle-day">${dayShort}</span>
            <span class="squircle-date">${dayNum}</span>
          </button>
        `;
      }).join('');

      const doneLast7 = last7.filter((dk) => {
        const l = store.getLog(habit.id, dk);
        return l && l.status === 'done';
      }).length;

      return `
        <article class="habit-overview-card" style="${colorStyle}">
          <div class="habit-overview-top">
            <div class="habit-overview-icon" aria-hidden="true">
              ${renderIcon(habit.icon, 20, 2.1)}
            </div>
            <div class="habit-overview-info">
              <h3 class="habit-overview-title">${escapeHtml(habit.name)}</h3>
              <p class="habit-overview-sub">${escapeHtml(formatScheduleLabel(habit.frequencyDays))}${habit.targetCount > 1 ? ` • ${habit.targetCount} ${escapeHtml(habit.unit)}/hari` : ''}</p>
            </div>
            <div class="habit-stats-badges">
              <span class="stat-chip streak" title="Streak aktif">
                ${renderIcon('flame', 13, 2.3)} ${streak}
              </span>
              <span class="stat-chip rate" title="Konsistensi 14 hari">
                ${rate}%
              </span>
            </div>
          </div>

          <div class="squircle-week-grid" role="group" aria-label="7 pil tanggal interaktif untuk ${escapeHtml(habit.name)}">
            ${pillsHtml}
          </div>

          <div class="squircle-footer">
            <span>${doneLast7}/7 hari terakhir</span>
            <div class="squircle-footer-actions">
              <button type="button" class="squircle-footer-action" data-action="open-habit-detail" data-id="${habit.id}">
                ${renderIcon('calendar', 13, 2.2)}
                <span>Kalender</span>
              </button>
              <button type="button" class="squircle-footer-action" data-action="quick-edit" data-id="${habit.id}">
                ${renderIcon('edit', 13, 2.2)}
                <span>Ubah</span>
              </button>
            </div>
          </div>
        </article>
      `;
    }).join('');

  container.innerHTML = `
    ${switcherHtml}
    <div class="filter-bar" role="tablist" aria-label="Filter kategori habit">
      ${filterHtml}
    </div>
    ${cardsHtml}
  `;
}

function renderTasksSubTabHtml(tasks) {
  const todayKey = getTodayKey();
  const monthInfo = formatMonthYearID(uiState.taskCalYear, uiState.taskCalMonth);
  const gridCells = getMonthCalendarGrid(uiState.taskCalYear, uiState.taskCalMonth);

  // Build map of dateKey -> { total, done, hasEvent, hasOverdue }
  const dateMap = new Map();
  for (const t of tasks) {
    if (!dateMap.has(t.dueDate)) {
      dateMap.set(t.dueDate, { total: 0, done: 0, hasEvent: false, hasPending: false });
    }
    const info = dateMap.get(t.dueDate);
    info.total++;
    if (t.status === 'done') info.done++;
    else info.hasPending = true;
    if (t.kind === 'event') info.hasEvent = true;
  }

  const calHeadDays = DAY_SHORT_ID.map((d) => `<span class="mcal-weekday">${d}</span>`).join('');
  const calCellsHtml = gridCells.map((cell) => {
    const info = dateMap.get(cell.dateKey);
    const isSelected = uiState.taskCalSelectedDate === cell.dateKey;
    let stateClass = '';
    if (info) {
      if (info.done === info.total) stateClass = 'cal-done';
      else if (cell.dateKey < todayKey && info.hasPending) stateClass = 'cal-missed';
      else stateClass = 'cal-scheduled';
    }
    const cls = [
      'mcal-cell',
      !cell.inCurrentMonth ? 'is-outside' : '',
      cell.isToday ? 'is-today' : '',
      isSelected ? 'is-selected' : '',
      stateClass,
    ].filter(Boolean).join(' ');

    return `
      <button type="button" class="${cls}" data-action="task-cal-select" data-date="${cell.dateKey}" aria-label="${formatLongDateID(cell.dateKey)}${info ? `, ${info.total} agenda` : ''}" aria-pressed="${isSelected}">
        <span>${cell.dayNum}</span>
        ${info ? `<span class="mcal-dot ${info.hasEvent ? 'is-event' : ''}" aria-hidden="true"></span>` : ''}
      </button>
    `;
  }).join('');

  // Filter tasks list
  let filtered = tasks;
  if (uiState.taskCalSelectedDate) {
    filtered = filtered.filter((t) => t.dueDate === uiState.taskCalSelectedDate);
  } else if (uiState.taskFilter === 'task') {
    filtered = filtered.filter((t) => t.kind === 'task' && t.status !== 'done');
  } else if (uiState.taskFilter === 'event') {
    filtered = filtered.filter((t) => t.kind === 'event' && t.status !== 'done');
  } else if (uiState.taskFilter === 'upcoming') {
    filtered = filtered.filter((t) => t.status !== 'done' && t.dueDate >= todayKey);
  } else if (uiState.taskFilter === 'done') {
    filtered = filtered.filter((t) => t.status === 'done');
  }

  // Sort: pending first, then dueDate ascending
  filtered = [...filtered].sort((a, b) => {
    const aDone = a.status === 'done' ? 1 : 0;
    const bDone = b.status === 'done' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    return a.dueDate.localeCompare(b.dueDate) || (a.startTime || '99:99').localeCompare(b.startTime || '99:99');
  });

  const filterPills = [
    { id: 'all', label: 'Semua' },
    { id: 'task', label: 'Tugas' },
    { id: 'event', label: 'Event' },
    { id: 'upcoming', label: 'Mendatang' },
    { id: 'done', label: 'Selesai' },
  ].map((fp) => `
    <button type="button" class="filter-pill ${!uiState.taskCalSelectedDate && uiState.taskFilter === fp.id ? 'active' : ''}" data-action="filter-task" data-filter="${fp.id}">
      ${fp.label}
    </button>
  `).join('');

  const listHtml = filtered.length === 0
    ? `
      <div class="empty-state">
        <div class="empty-state-icon">${renderIcon('calendar', 24)}</div>
        <h3>${uiState.taskCalSelectedDate ? `Tidak ada agenda pada ${formatShortDateID(uiState.taskCalSelectedDate)}` : 'Belum ada tugas atau event'}</h3>
        <p>Tambahkan tugas sekali jalan atau jadwalkan event pentingmu di sini.</p>
        <button type="button" class="btn btn-primary" data-action="open-create-task" data-date="${uiState.taskCalSelectedDate || todayKey}">
          ${renderIcon('plus', 16)}
          <span>Tambah Tugas / Event</span>
        </button>
      </div>
    `
    : `<div class="habit-list">${filtered.map((t) => renderTaskCard(t, { showDate: !uiState.taskCalSelectedDate, isOverdue: t.status !== 'done' && t.dueDate < todayKey })).join('')}</div>`;

  return `
    <section class="mcal-card" aria-label="Kalender bulanan tugas dan event">
      <div class="mcal-header">
        <button type="button" class="strip-arrow-btn" data-action="task-cal-prev" aria-label="Bulan sebelumnya">
          ${renderIcon('chevron-left', 16, 2.3)}
        </button>
        <div class="mcal-title-wrap">
          <span class="mcal-month">${monthInfo.monthName}</span>
          <span class="mcal-year">${monthInfo.year}</span>
        </div>
        <button type="button" class="strip-arrow-btn" data-action="task-cal-next" aria-label="Bulan berikutnya">
          ${renderIcon('chevron-right', 16, 2.3)}
        </button>
      </div>
      <div class="mcal-weekdays">${calHeadDays}</div>
      <div class="mcal-grid">${calCellsHtml}</div>
      ${uiState.taskCalSelectedDate ? `
        <div class="mcal-selected-bar">
          <span>Menampilkan: <strong>${formatLongDateID(uiState.taskCalSelectedDate)}</strong></span>
          <div style="display:flex;gap:8px;align-items:center">
            <button type="button" class="squircle-footer-action" data-action="open-create-task" data-date="${uiState.taskCalSelectedDate}">${renderIcon('plus', 13, 2.5)} Tambah</button>
            <button type="button" class="squircle-footer-action" data-action="task-cal-clear">Semua</button>
          </div>
        </div>
      ` : ''}
    </section>

    <div class="filter-bar" role="tablist" aria-label="Filter tugas dan event">
      ${filterPills}
    </div>

    ${listHtml}
  `;
}

// ============================================================================
// Tab 3: Analisa Mingguan (3 KPIs + 7-Day Chart w/ Floating Tooltip + Auto Insights + Collapsible Breakdown)
// ============================================================================
function renderAnalyticsView() {
  const container = document.getElementById('view-analytics');
  if (!container) return;

  const habits = store.getActiveHabits();
  const report = buildWeeklyAnalytics(
    habits,
    (hid, dk) => store.getLog(hid, dk),
    uiState.analyticsWeekOffset
  );

  const weekLabel = uiState.analyticsWeekOffset === 0
    ? 'Minggu Ini'
    : uiState.analyticsWeekOffset === -1
      ? 'Minggu Lalu'
      : `${Math.abs(uiState.analyticsWeekOffset)} Minggu Lalu`;

  // Pick a sensible default active bar index for floating tooltip
  if (uiState.activeChartIndex === null || uiState.activeChartIndex < 0 || uiState.activeChartIndex > 6) {
    const todayIdx = report.days.findIndex((d) => d.isToday);
    if (todayIdx !== -1) {
      uiState.activeChartIndex = todayIdx;
    } else {
      let bestIdx = 0;
      report.days.forEach((d, idx) => {
        if (d.pct >= report.days[bestIdx].pct) bestIdx = idx;
      });
      uiState.activeChartIndex = bestIdx;
    }
  }

  const rateDeltaClass = report.kpis.rateDelta > 0 ? 'up' : report.kpis.rateDelta < 0 ? 'down' : '';
  const rateDeltaText = report.kpis.rateDelta === 0
    ? 'Sama dg lalu'
    : `${report.kpis.rateDelta > 0 ? '+' : ''}${report.kpis.rateDelta}% vs lalu`;

  const doneDeltaClass = report.kpis.doneDelta > 0 ? 'up' : report.kpis.doneDelta < 0 ? 'down' : '';
  const doneDeltaText = report.kpis.doneDelta === 0
    ? 'Stabil'
    : `${report.kpis.doneDelta > 0 ? '+' : ''}${report.kpis.doneDelta} sesi`;

  const barsHtml = report.days.map((day, idx) => {
    const isActive = idx === uiState.activeChartIndex;
    const fillH = day.pct > 0 ? Math.max(8, day.pct) : 4;
    return `
      <button
        type="button"
        class="chart-col ${isActive ? 'is-active' : ''} ${day.done === 0 ? 'is-empty' : ''}"
        data-action="chart-select"
        data-index="${idx}"
        aria-label="${day.dateLabel}: ${day.pct}% (${day.done} dari ${day.scheduled} habit)"
      >
        <div class="chart-bar-track">
          <div class="chart-bar-fill" style="height:${fillH}%"></div>
        </div>
        <span class="chart-day-label">${day.dayShort}</span>
      </button>
    `;
  }).join('');

  const insightsHtml = report.insights.map((ins) => `
    <div class="insight-item" data-tone="${ins.tone}">
      <div class="insight-icon" aria-hidden="true">${renderIcon(ins.icon, 16, 2.2)}</div>
      <p class="insight-text">${ins.html}</p>
    </div>
  `).join('');

  const breakdownHtml = report.breakdown.length === 0
    ? '<p class="inline-note">Belum ada data habit untuk ditampilkan.</p>'
    : report.breakdown.map((item) => {
      const colorStyle = getHabitColorStyle(item.habit.color);
      return `
        <div class="breakdown-row" style="${colorStyle}">
          <div class="breakdown-icon" aria-hidden="true">${renderIcon(item.habit.icon, 17, 2.1)}</div>
          <div class="breakdown-info">
            <div class="breakdown-head">
              <span class="breakdown-name">${escapeHtml(item.habit.name)}</span>
              <span class="breakdown-nums">${item.done}/${item.scheduled} • ${item.rate}%</span>
            </div>
            <div class="breakdown-bar">
              <div class="breakdown-bar-fill" style="width:${item.rate}%"></div>
            </div>
          </div>
        </div>
      `;
    }).join('');

  container.innerHTML = `
    <div class="week-switcher">
      <button type="button" class="strip-arrow-btn" data-action="analytics-prev" aria-label="Minggu sebelumnya">
        ${renderIcon('chevron-left', 17, 2.3)}
      </button>
      <div class="week-range-text">
        ${formatWeekRangeID(report.weekDates)}
        <span class="week-range-sub">${weekLabel}</span>
      </div>
      <button type="button" class="strip-arrow-btn" data-action="analytics-next" aria-label="Minggu berikutnya" ${uiState.analyticsWeekOffset >= 0 ? 'disabled' : ''}>
        ${renderIcon('chevron-right', 17, 2.3)}
      </button>
    </div>

    <!-- 3 KPI Cards -->
    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">Penyelesaian</span>
        <span class="kpi-value accent">${report.kpis.rate}%</span>
        <span class="kpi-delta ${rateDeltaClass}">${rateDeltaText}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Total Selesai</span>
        <span class="kpi-value">${report.kpis.totalDone}<small style="font-size:0.78rem;color:var(--text-muted);font-weight:700">/${report.kpis.totalScheduled}</small></span>
        <span class="kpi-delta ${doneDeltaClass}">${doneDeltaText}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Streak Terbaik</span>
        <span class="kpi-value">${report.kpis.bestStreak}<small style="font-size:0.75rem;color:var(--text-muted);font-weight:700"> hr</small></span>
        <span class="kpi-delta" title="${escapeHtml(report.kpis.bestStreakHabitName)}">${escapeHtml(report.kpis.bestStreakHabitName)}</span>
      </div>
    </div>

    <!-- 7-Day Interactive Bar Chart with Floating Tooltip -->
    <section class="chart-card" aria-label="Grafik 7 hari">
      <div class="chart-card-head">
        <h2 class="card-heading">Konsistensi 7 Hari</h2>
        <span class="chart-hint">Ketuk batang untuk detail</span>
      </div>
      <div class="chart-stage" id="chart-stage">
        <div class="chart-floating-tooltip visible" id="chart-tooltip" role="status">
          <div class="tooltip-title" id="tooltip-title"></div>
          <div class="tooltip-body" id="tooltip-body"></div>
        </div>
        <div class="chart-gridlines" aria-hidden="true">
          <div class="chart-gridline"></div>
          <div class="chart-gridline"></div>
          <div class="chart-gridline"></div>
        </div>
        <div class="chart-plot" id="chart-plot">
          ${barsHtml}
        </div>
      </div>
    </section>

    <!-- Wawasan Otomatis -->
    <section class="insights-card" aria-label="Wawasan otomatis">
      <h2 class="card-heading">Wawasan Otomatis</h2>
      <div class="insights-list">
        ${insightsHtml}
      </div>
    </section>

    <!-- Rincian Terlipat (Collapsible Accordion) -->
    <section class="accordion-card" aria-label="Rincian per habit">
      <button
        type="button"
        class="accordion-trigger"
        id="breakdown-toggle-btn"
        data-action="toggle-breakdown"
        aria-expanded="${uiState.breakdownExpanded}"
        aria-controls="breakdown-accordion-body"
      >
        <div class="accordion-trigger-left">
          <h2 class="card-heading">Rincian Per Habit</h2>
          <span class="accordion-sub">${report.breakdown.length} habit • ${uiState.breakdownExpanded ? 'Ketuk untuk melipat' : 'Terlipat — ketuk untuk melihat'}</span>
        </div>
        <span class="accordion-chevron" aria-hidden="true">${renderIcon('chevron-down', 18, 2.2)}</span>
      </button>
      <div class="accordion-body ${uiState.breakdownExpanded ? 'open' : ''}" id="breakdown-accordion-body">
        ${breakdownHtml}
      </div>
    </section>

    ${(() => {
      const weekStart = report.weekDates[0];
      const weekEnd = report.weekDates[report.weekDates.length - 1];
      const todayKey = getTodayKey();
      const allTasks = store.getActiveTasks();
      const weekTasks = allTasks.filter((t) => t.dueDate >= weekStart && t.dueDate <= weekEnd);
      const weekDone = weekTasks.filter((t) => t.status === 'done').length;
      const weekPending = weekTasks.filter((t) => t.status !== 'done').length;
      const overdue = allTasks.filter((t) => t.status !== 'done' && t.dueDate < todayKey).length;
      return `
        <section class="insights-card" style="margin-top:14px" aria-label="Ringkasan tugas dan event minggu ini">
          <div class="chart-card-head" style="margin-bottom:10px">
            <h2 class="card-heading">Tugas & Event Minggu Ini</h2>
            <button type="button" class="squircle-footer-action" data-action="go-tasks-tab">Lihat semua</button>
          </div>
          <div class="task-analytics-row">
            <div class="task-stat-pill">
              <span class="task-stat-num accent">${weekDone}</span>
              <span class="task-stat-lbl">Selesai</span>
            </div>
            <div class="task-stat-pill">
              <span class="task-stat-num">${weekPending}</span>
              <span class="task-stat-lbl">Terjadwal</span>
            </div>
            <div class="task-stat-pill">
              <span class="task-stat-num ${overdue > 0 ? 'danger' : ''}">${overdue}</span>
              <span class="task-stat-lbl">Terlambat</span>
            </div>
          </div>
        </section>
      `;
    })()}
  `;

  // Position floating tooltip over active bar
  updateChartTooltip(report.days, uiState.activeChartIndex);

  // Bind hover listeners for desktop pointer fluidity
  const cols = container.querySelectorAll('.chart-col');
  cols.forEach((col) => {
    col.addEventListener('mouseenter', () => {
      const idx = Number(col.dataset.index);
      uiState.activeChartIndex = idx;
      cols.forEach((c) => c.classList.toggle('is-active', Number(c.dataset.index) === idx));
      updateChartTooltip(report.days, idx);
    });
  });
}

function updateChartTooltip(days, idx) {
  const tooltip = document.getElementById('chart-tooltip');
  const titleEl = document.getElementById('tooltip-title');
  const bodyEl = document.getElementById('tooltip-body');
  const stage = document.getElementById('chart-stage');
  const plot = document.getElementById('chart-plot');
  if (!tooltip || !titleEl || !bodyEl || !stage || !plot || !days[idx]) return;

  const day = days[idx];
  titleEl.textContent = `${day.dateLabel}${day.isToday ? ' (Hari Ini)' : ''}`;
  bodyEl.textContent = `${day.pct}% • ${day.done}/${day.scheduled} habit`;

  // Center tooltip above selected column while clamping within chart card bounds
  const pctLeft = ((idx + 0.5) / 7) * 100;
  const clampedPct = Math.max(18, Math.min(82, pctLeft));
  tooltip.style.left = `${clampedPct}%`;
  tooltip.classList.add('visible');
}

// ============================================================================
// Tab 4: Pengaturan (4 Tema Warna + Mode Gelap + Supabase Offline-First + Backup)
// ============================================================================
function renderSettingsView() {
  const container = document.getElementById('view-settings');
  if (!container) return;

  const currentTheme = store.state.settings.theme || 'zamrud';
  const currentMode = store.state.settings.darkMode || 'system';
  const cfg = supabaseSync.getConfig();
  const status = supabaseSync.getStatus();
  const session = supabaseSync.getSession();
  const pendingCount = store.state.outbox.length;

  const themeCardsHtml = THEMES.map((t) => {
    const active = currentTheme === t.id;
    return `
      <button type="button" class="theme-option ${active ? 'active' : ''}" data-action="set-theme" data-theme-id="${t.id}">
        <span class="theme-swatch" style="background:${t.swatch}">
          ${active ? renderIcon('check', 15, 2.8) : ''}
        </span>
        <span>
          <span class="theme-option-name">${t.name}</span>
          <span class="theme-option-sub">${t.subtitle}</span>
        </span>
      </button>
    `;
  }).join('');

  const authBlockHtml = session
    ? `
      <div class="sync-status-box">
        <div class="sync-status-meta">
          <span class="sync-status-title">Masuk sebagai ${escapeHtml(session.email || 'Pengguna')}</span>
          <span class="sync-status-sub">Antrean lokal: ${pendingCount} perubahan • Terakhir: ${formatRelativeSyncTime(store.state.lastSyncedAt)}</span>
        </div>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="sync-now">
          ${renderIcon('refresh', 15, 2.2)}
          <span>Sinkronkan</span>
        </button>
        <button type="button" class="btn btn-secondary" data-action="supabase-signout">
          <span>Keluar</span>
        </button>
      </div>
    `
    : `
      <div class="form-group">
        <label class="form-label" for="sb-email">Email Akun Supabase</label>
        <input type="email" id="sb-email" class="form-input" value="${escapeHtml(uiState.sbEmailDraft)}" placeholder="nama@email.com" autocomplete="email" />
      </div>
      <div class="form-group">
        <label class="form-label" for="sb-password">Kata Sandi</label>
        <input type="password" id="sb-password" class="form-input" placeholder="Minimal 6 karakter" autocomplete="current-password" />
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="supabase-signin" ${uiState.sbBusy ? 'disabled' : ''}>${uiState.sbBusy ? 'Memproses...' : 'Masuk'}</button>
        <button type="button" class="btn btn-secondary" data-action="supabase-signup" ${uiState.sbBusy ? 'disabled' : ''}>Daftar Baru</button>
      </div>
    `;

  const fbBoxHtml = uiState.sbFeedback.text
    ? `<p class="sb-feedback sb-feedback-${uiState.sbFeedback.tone}" id="sb-feedback" role="status">${escapeHtml(uiState.sbFeedback.text)}</p>`
    : `<p class="inline-note" id="sb-feedback"></p>`;

  container.innerHTML = `
    <!-- 4 Tema Warna & Mode Gelap -->
    <section class="settings-card">
      <h2 class="card-heading">Tampilan & Tema Warna</h2>
      <p class="settings-desc">Pilih salah satu dari 4 tema warna pilihan dan mode tampilan favoritmu.</p>
      <div class="theme-grid">
        ${themeCardsHtml}
      </div>

      <label class="form-label">Mode Tampilan</label>
      <div class="segmented-control" role="group" aria-label="Mode Gelap">
        <button type="button" class="segmented-btn ${currentMode === 'light' ? 'active' : ''}" data-action="set-mode" data-mode="light">Terang</button>
        <button type="button" class="segmented-btn ${currentMode === 'dark' ? 'active' : ''}" data-action="set-mode" data-mode="dark">Gelap</button>
        <button type="button" class="segmented-btn ${currentMode === 'system' ? 'active' : ''}" data-action="set-mode" data-mode="system">Sistem</button>
      </div>
    </section>

    <!-- Integrasi Supabase Offline-First -->
    <section class="settings-card">
      <h2 class="card-heading">Sinkronisasi Supabase (Offline-First)</h2>
      <p class="settings-desc">Semua data selalu tersimpan di perangkat lebih dulu. Hubungkan proyek Supabase untuk sinkronisasi otomatis lintas perangkat saat online.</p>

      <div class="sync-status-box">
        <div class="sync-status-meta">
          <span class="sync-status-title">${escapeHtml(status.shortLabel)} — ${navigator.onLine ? 'Online' : 'Offline'}</span>
          <span class="sync-status-sub">${escapeHtml(status.detail)}</span>
        </div>
        ${renderIcon('cloud', 20, 2)}
      </div>

      <div class="form-group">
        <label class="form-label" for="sb-url">Supabase Project URL</label>
        <input type="url" id="sb-url" class="form-input" value="${escapeHtml(cfg.url)}" placeholder="https://xyzcompany.supabase.co" />
      </div>
      <div class="form-group">
        <label class="form-label" for="sb-anon-key">Supabase Anon / Publishable Key</label>
        <input type="password" id="sb-anon-key" class="form-input" value="${escapeHtml(cfg.anonKey)}" placeholder="sb_publishable_... atau eyJhbGciOi..." />
      </div>
      <button type="button" class="btn btn-secondary btn-block" data-action="save-sb-config">Simpan Konfigurasi Supabase</button>

      <div class="divider"></div>
      ${authBlockHtml}
      ${fbBoxHtml}
      <p class="inline-note">
        Jalankan berkas <span class="code-hint">supabase/schema.sql</span> di SQL Editor proyek Supabase milikmu untuk membuat tabel <span class="code-hint">habits</span>, <span class="code-hint">habit_logs</span>, dan kebijakan RLS.
      </p>
    </section>

    ${(() => {
      const hiddenHabits = store.getHiddenHabits();
      if (hiddenHabits.length === 0) return '';
      const rows = hiddenHabits.map((h) => `
        <div class="sync-status-box" style="margin-bottom:8px">
          <div class="sync-status-meta">
            <span class="sync-status-title">${escapeHtml(h.name)}</span>
            <span class="sync-status-sub">${h.deletedAt ? 'Terhapus' : 'Diarsipkan'} • ${escapeHtml(formatScheduleLabel(h.frequencyDays))}</span>
          </div>
          <button type="button" class="btn btn-secondary" style="padding:7px 11px;font-size:0.78rem" data-action="restore-habit" data-id="${h.id}">
            ${renderIcon('undo', 14, 2.2)} Pulihkan
          </button>
        </div>
      `).join('');
      return `
        <section class="settings-card">
          <h2 class="card-heading">Pulihkan Habit (${hiddenHabits.length})</h2>
          <p class="settings-desc">Habit yang sempat terhapus atau diarsipkan tetap menyimpan riwayatnya dan dapat diaktifkan kembali kapan saja.</p>
          ${rows}
        </section>
      `;
    })()}

    <!-- Cadangan Data & PWA -->
    <section class="settings-card">
      <h2 class="card-heading">Data & Aplikasi PWA</h2>
      <p class="settings-desc">Cadangkan data habit ke file JSON atau pasang RutinKu ke layar utama ponselmu.</p>

      ${uiState.deferredInstallPrompt ? `
        <button type="button" class="btn btn-primary btn-block" data-action="install-pwa" style="margin-bottom:10px">
          ${renderIcon('download', 16, 2.2)}
          <span>Pasang Aplikasi RutinKu</span>
        </button>
      ` : ''}

      <div class="btn-row" style="margin-bottom:10px">
        <button type="button" class="btn btn-secondary" data-action="export-json">
          ${renderIcon('download', 15, 2.1)}
          <span>Ekspor JSON</span>
        </button>
        <button type="button" class="btn btn-secondary" data-action="import-json">
          ${renderIcon('upload', 15, 2.1)}
          <span>Impor JSON</span>
        </button>
      </div>
      <input type="file" id="import-file-input" accept="application/json" class="hidden" />

      <div class="btn-row">
        <button type="button" class="btn btn-secondary" data-action="load-sample">Muat Data Contoh</button>
        <button type="button" class="btn btn-danger" data-action="clear-all">Hapus Semua</button>
      </div>
    </section>
  `;
}

// ============================================================================
// Bottom Sheet Modal: Habit, Tugas/Event, & Detail Kalender Habit
// ============================================================================
function showSheetModal(focusSelector = null) {
  const backdrop = document.getElementById('habit-sheet-backdrop');
  if (backdrop) {
    backdrop.classList.add('open');
    backdrop.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    if (focusSelector) {
      setTimeout(() => {
        const el = document.querySelector(focusSelector);
        if (el) el.focus();
      }, 150);
    }
  }
}

function openHabitSheet(habitId = null, dateKey = uiState.selectedDate) {
  const existing = habitId ? store.getHabitById(habitId) : null;
  uiState.sheetMode = 'habit';
  uiState.sheetHabitId = existing ? existing.id : null;
  uiState.sheetTaskId = null;
  uiState.detailHabitId = null;
  uiState.sheetDateKey = dateKey;
  uiState.sheetForm = existing
    ? {
        name: existing.name,
        category: existing.category || 'Kesehatan',
        icon: existing.icon || 'sparkles',
        color: existing.color || HABIT_COLORS[0].hex,
        frequencyDays: [...(existing.frequencyDays || [0, 1, 2, 3, 4, 5, 6])],
        targetCount: existing.targetCount || 1,
        unit: existing.unit || 'kali',
        reminderTime: existing.reminderTime || '',
      }
    : {
        name: '',
        category: 'Kesehatan',
        icon: 'sparkles',
        color: HABIT_COLORS[0].hex,
        frequencyDays: [0, 1, 2, 3, 4, 5, 6],
        targetCount: 1,
        unit: 'kali',
        reminderTime: '07:00',
      };

  renderHabitSheet();
  showSheetModal(existing ? null : '#habit-name-input');
}

function openTaskSheet(taskId = null, defaultKind = 'task', dateKey = uiState.selectedDate) {
  const existing = taskId ? store.getTaskById(taskId) : null;
  const kind = existing ? existing.kind : (defaultKind === 'event' ? 'event' : 'task');
  uiState.sheetMode = 'task';
  uiState.sheetTaskId = existing ? existing.id : null;
  uiState.sheetHabitId = null;
  uiState.detailHabitId = null;
  uiState.sheetDateKey = dateKey || getTodayKey();
  uiState.sheetTaskForm = existing
    ? {
        kind: existing.kind,
        title: existing.title,
        category: existing.category || 'Produktivitas',
        icon: existing.icon || (kind === 'event' ? 'calendar' : 'check-square'),
        color: existing.color || (kind === 'event' ? '#F97316' : '#1D6FE2'),
        dueDate: existing.dueDate || getTodayKey(),
        startTime: existing.startTime || '',
        endTime: existing.endTime || '',
        location: existing.location || '',
        priority: existing.priority || 'normal',
        subtasks: (existing.subtasks || []).map((s) => ({ ...s })),
        note: existing.note || '',
      }
    : {
        kind,
        title: '',
        category: 'Produktivitas',
        icon: kind === 'event' ? 'calendar' : 'check-square',
        color: kind === 'event' ? '#F97316' : '#1D6FE2',
        dueDate: dateKey || getTodayKey(),
        startTime: kind === 'event' ? '09:00' : '',
        endTime: kind === 'event' ? '10:00' : '',
        location: '',
        priority: 'normal',
        subtasks: [],
        note: '',
      };

  renderTaskSheet();
  showSheetModal(existing ? null : '#task-title-input');
}

function openHabitDetailSheet(habitId, initialTab = 'calendar') {
  const habit = store.getHabitById(habitId);
  if (!habit) return;
  const anchor = parseDateKey(uiState.selectedDate || getTodayKey());
  uiState.sheetMode = 'habit-detail';
  uiState.detailHabitId = habit.id;
  uiState.detailTab = initialTab;
  uiState.detailCalYear = anchor.getFullYear();
  uiState.detailCalMonth = anchor.getMonth();
  uiState.detailSelectedDate = uiState.selectedDate || getTodayKey();
  uiState.sheetHabitId = habit.id;
  uiState.sheetDateKey = uiState.detailSelectedDate;
  uiState.sheetForm = {
    name: habit.name,
    category: habit.category || 'Kesehatan',
    icon: habit.icon || 'sparkles',
    color: habit.color || HABIT_COLORS[0].hex,
    frequencyDays: [...(habit.frequencyDays || [0, 1, 2, 3, 4, 5, 6])],
    targetCount: habit.targetCount || 1,
    unit: habit.unit || 'kali',
    reminderTime: habit.reminderTime || '',
  };

  renderHabitDetailSheet();
  showSheetModal(null);
}

function closeHabitSheet() {
  const backdrop = document.getElementById('habit-sheet-backdrop');
  if (backdrop) {
    backdrop.classList.remove('open');
    backdrop.setAttribute('aria-hidden', 'true');
  }
  document.body.style.overflow = '';
  uiState.sheetHabitId = null;
  uiState.sheetTaskId = null;
  uiState.detailHabitId = null;
}

function renderActiveSheet() {
  if (uiState.sheetMode === 'habit-detail') return renderHabitDetailSheet();
  if (uiState.sheetMode === 'task') return renderTaskSheet();
  return renderHabitSheet();
}

function renderCreateTypeSwitcher(activeType) {
  return `
    <div class="create-type-switcher" role="tablist" aria-label="Pilih jenis aktivitas">
      <button type="button" class="create-type-btn ${activeType === 'habit' ? 'active' : ''}" data-sheet-action="switch-create-kind" data-kind="habit">
        ${renderIcon('sparkles', 14, 2.2)} Habit
      </button>
      <button type="button" class="create-type-btn ${activeType === 'task' ? 'active' : ''}" data-sheet-action="switch-create-kind" data-kind="task">
        ${renderIcon('check-square', 14, 2.2)} Tugas
      </button>
      <button type="button" class="create-type-btn ${activeType === 'event' ? 'active' : ''}" data-sheet-action="switch-create-kind" data-kind="event">
        ${renderIcon('calendar', 14, 2.2)} Event
      </button>
    </div>
  `;
}

function buildHabitFormInnerHtml({ isEdit, showCreateSwitcher = false }) {
  const f = uiState.sheetForm;
  let quickStatusHtml = '';
  if (isEdit) {
    const habit = store.getHabitById(uiState.sheetHabitId);
    const log = store.getLog(uiState.sheetHabitId, uiState.sheetDateKey);
    const st = log ? log.status : 'none';
    const val = log ? (log.value || 0) : 0;
    const target = habit ? habit.targetCount : 1;

    quickStatusHtml = `
      <label class="form-label">Status Cepat (${formatLongDateID(uiState.sheetDateKey)})</label>
      <div class="quick-status-row">
        <button type="button" class="quick-status-btn ${st === 'done' ? 'active' : ''}" data-sheet-action="set-status" data-status="done">
          ${renderIcon('check', 14, 2.5)} Selesai
        </button>
        <button type="button" class="quick-status-btn ${st === 'skipped' ? 'active' : ''}" data-sheet-action="set-status" data-status="skipped">
          ${renderIcon('skip', 13, 2.3)} Lewati
        </button>
        <button type="button" class="quick-status-btn ${st === 'none' ? 'active' : ''}" data-sheet-action="set-status" data-status="none">
          ${renderIcon('x', 14, 2.3)} Belum
        </button>
      </div>
      ${target > 1 ? `
        <div class="quick-counter-bar">
          <span class="form-label" style="margin:0">Progres Hitungan</span>
          <div class="counter-controls">
            <button type="button" class="counter-btn" data-sheet-action="step-count" data-delta="-1" aria-label="Kurangi 1">−</button>
            <span class="counter-val">${val} / ${target} ${escapeHtml(habit.unit)}</span>
            <button type="button" class="counter-btn" data-sheet-action="step-count" data-delta="1" aria-label="Tambah 1">+</button>
          </div>
        </div>
      ` : ''}
      ${(() => {
        const activeList = store.getActiveHabits();
        const rankIdx = activeList.findIndex((h) => h.id === uiState.sheetHabitId);
        if (rankIdx === -1 || activeList.length <= 1) return '';
        return `
          <div class="quick-order-bar">
            <span class="form-label" style="margin:0">Urutan Prioritas <strong>#${rankIdx + 1}</strong> dari ${activeList.length}</span>
            <div class="order-controls">
              <button type="button" class="order-btn" data-sheet-action="move-order" data-dir="up" ${rankIdx === 0 ? 'disabled' : ''} aria-label="Pindah ke atas">
                ${renderIcon('arrow-up', 14, 2.4)} Naik
              </button>
              <button type="button" class="order-btn" data-sheet-action="move-order" data-dir="down" ${rankIdx === activeList.length - 1 ? 'disabled' : ''} aria-label="Pindah ke bawah">
                ${renderIcon('arrow-down', 14, 2.4)} Turun
              </button>
            </div>
          </div>
        `;
      })()}
    `;
  }

  const timePresets = [
    { label: 'Pagi 07:00', value: '07:00' },
    { label: 'Siang 12:30', value: '12:30' },
    { label: 'Sore 17:00', value: '17:00' },
    { label: 'Malam 20:30', value: '20:30' },
    { label: 'Tanpa Jam', value: '' },
  ];
  const timePresetHtml = timePresets.map((tp) => `
    <button type="button" class="time-chip ${(f.reminderTime || '') === tp.value ? 'active' : ''}" data-sheet-action="pick-time" data-time="${tp.value}">
      ${tp.label}
    </button>
  `).join('');

  const colorButtons = HABIT_COLORS.map((c) => `
    <button type="button" class="color-swatch-btn ${f.color.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}" style="background:${c.hex}" data-sheet-action="pick-color" data-color="${c.hex}" aria-label="Warna ${c.id}">
      ${f.color.toLowerCase() === c.hex.toLowerCase() ? renderIcon('check', 14, 2.8) : ''}
    </button>
  `).join('');

  const iconButtons = HABIT_ICON_KEYS.map((key) => `
    <button type="button" class="icon-pick-btn ${f.icon === key ? 'active' : ''}" data-sheet-action="pick-icon" data-icon="${key}" aria-label="Ikon ${key}">
      ${renderIcon(key, 17, 2.1)}
    </button>
  `).join('');

  const dayButtons = WEEKDAYS_MON_FIRST.map((w) => {
    const active = f.frequencyDays.includes(w.jsDay);
    return `
      <button type="button" class="day-pick-btn ${active ? 'active' : ''}" data-sheet-action="toggle-day" data-day="${w.jsDay}" aria-pressed="${active}">
        ${w.label}
      </button>
    `;
  }).join('');

  const catOptions = CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${f.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');

  return `
    ${showCreateSwitcher ? renderCreateTypeSwitcher('habit') : ''}
    ${quickStatusHtml}
    <form id="habit-sheet-form">
      <div class="form-group">
        <label class="form-label" for="habit-name-input">Nama Habit</label>
        <input type="text" id="habit-name-input" class="form-input" value="${escapeHtml(f.name)}" placeholder="Contoh: Minum Air Putih" required maxlength="60" />
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="habit-category-input">Kategori</label>
          <select id="habit-category-input" class="form-input">${catOptions}</select>
        </div>
        <div class="form-group">
          <label class="form-label" for="habit-time-input">Waktu Pengingat</label>
          <input type="time" id="habit-time-input" class="form-input" value="${escapeHtml(f.reminderTime)}" />
        </div>
      </div>

      <div class="form-group">
        <div class="time-preset-chips" role="group" aria-label="Chip waktu pengingat cepat">
          ${timePresetHtml}
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="habit-target-input">Target Harian</label>
          <input type="number" id="habit-target-input" class="form-input" min="1" max="99" value="${f.targetCount}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="habit-unit-input">Satuan</label>
          <input type="text" id="habit-unit-input" class="form-input" value="${escapeHtml(f.unit)}" placeholder="kali / gelas / menit" maxlength="16" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Jadwal Hari</label>
        <div class="day-picker">${dayButtons}</div>
      </div>

      <div class="form-group">
        <label class="form-label">Warna Kartu</label>
        <div class="color-picker">${colorButtons}</div>
      </div>

      <div class="form-group">
        <label class="form-label">Ikon Habit</label>
        <div class="icon-picker">${iconButtons}</div>
      </div>

      <div class="btn-row" style="margin-top:16px">
        ${isEdit ? `
          <button type="button" class="btn btn-danger" data-sheet-action="delete-habit">
            ${renderIcon('trash', 15, 2.2)}
            <span>Hapus</span>
          </button>
        ` : ''}
        <button type="submit" class="btn btn-primary" style="flex:2">
          ${renderIcon('check', 16, 2.5)}
          <span>${isEdit ? 'Simpan Perubahan' : 'Simpan Habit'}</span>
        </button>
      </div>
    </form>
  `;
}

function renderHabitSheet() {
  const titleEl = document.getElementById('sheet-title');
  const bodyEl = document.getElementById('habit-sheet-body');
  if (!titleEl || !bodyEl || !uiState.sheetForm) return;

  const isEdit = Boolean(uiState.sheetHabitId);
  titleEl.textContent = isEdit ? 'Pengubahan Cepat Habit' : 'Tambah Aktivitas Baru';
  bodyEl.innerHTML = buildHabitFormInnerHtml({ isEdit, showCreateSwitcher: !isEdit });
}

function renderTaskSheet() {
  const titleEl = document.getElementById('sheet-title');
  const bodyEl = document.getElementById('habit-sheet-body');
  if (!titleEl || !bodyEl || !uiState.sheetTaskForm) return;

  const isEdit = Boolean(uiState.sheetTaskId);
  const f = uiState.sheetTaskForm;
  const isEvent = f.kind === 'event';
  const existingTask = isEdit ? store.getTaskById(uiState.sheetTaskId) : null;
  const isDone = existingTask ? existingTask.status === 'done' : false;

  titleEl.textContent = isEdit
    ? (isEvent ? 'Ubah Event' : 'Ubah Tugas')
    : 'Tambah Aktivitas Baru';

  const quickStatusHtml = isEdit
    ? `
      <div class="quick-status-row" style="grid-template-columns:repeat(2,minmax(0,1fr))">
        <button type="button" class="quick-status-btn ${isDone ? 'active' : ''}" data-sheet-action="set-task-status" data-status="done">
          ${renderIcon('check', 14, 2.5)} Selesai
        </button>
        <button type="button" class="quick-status-btn ${!isDone ? 'active' : ''}" data-sheet-action="set-task-status" data-status="pending">
          ${renderIcon('clock', 14, 2.3)} Belum Selesai
        </button>
      </div>
    `
    : '';

  const timePresets = [
    { label: '09:00', value: '09:00' },
    { label: '13:00', value: '13:00' },
    { label: '16:00', value: '16:00' },
    { label: '20:00', value: '20:00' },
    { label: 'Tanpa Jam', value: '' },
  ];
  const timePresetHtml = timePresets.map((tp) => `
    <button type="button" class="time-chip ${(f.startTime || '') === tp.value ? 'active' : ''}" data-sheet-action="pick-task-time" data-time="${tp.value}">
      ${tp.label}
    </button>
  `).join('');

  const priorityHtml = [
    { id: 'normal', label: 'Normal' },
    { id: 'penting', label: 'Penting' },
    { id: 'mendesak', label: 'Mendesak' },
  ].map((p) => `
    <button type="button" class="priority-pick-btn priority-${p.id} ${f.priority === p.id ? 'active' : ''}" data-sheet-action="pick-priority" data-priority="${p.id}">
      ${renderIcon('flag', 12, 2.3)} ${p.label}
    </button>
  `).join('');

  const taskIconKeys = ['check-square', 'calendar', 'flag', 'wallet', 'book', 'code', 'pen', 'target', 'heart', 'dumbbell', 'coffee', 'sparkles'];
  const iconButtons = taskIconKeys.map((key) => `
    <button type="button" class="icon-pick-btn ${f.icon === key ? 'active' : ''}" data-sheet-action="pick-task-icon" data-icon="${key}" aria-label="Ikon ${key}">
      ${renderIcon(key, 17, 2.1)}
    </button>
  `).join('');

  const colorButtons = HABIT_COLORS.map((c) => `
    <button type="button" class="color-swatch-btn ${f.color.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}" style="background:${c.hex}" data-sheet-action="pick-task-color" data-color="${c.hex}" aria-label="Warna ${c.id}">
      ${f.color.toLowerCase() === c.hex.toLowerCase() ? renderIcon('check', 14, 2.8) : ''}
    </button>
  `).join('');

  const catOptions = CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${f.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');

  const subtasksHtml = (f.subtasks || []).map((st, idx) => `
    <div class="subtask-draft-row">
      <button type="button" class="subtask-check-btn ${st.done ? 'is-done' : ''}" data-sheet-action="toggle-subtask-draft" data-idx="${idx}" aria-label="Tandai sub-tugas">
        ${st.done ? renderIcon('check', 12, 2.8) : ''}
      </button>
      <span class="subtask-draft-text ${st.done ? 'is-done' : ''}">${escapeHtml(st.title)}</span>
      <button type="button" class="quick-edit-btn" data-sheet-action="remove-subtask-draft" data-idx="${idx}" aria-label="Hapus sub-tugas">
        ${renderIcon('x', 14, 2.2)}
      </button>
    </div>
  `).join('');

  bodyEl.innerHTML = `
    ${!isEdit ? renderCreateTypeSwitcher(f.kind) : ''}
    ${quickStatusHtml}
    <form id="task-sheet-form">
      <div class="form-group">
        <label class="form-label" for="task-title-input">${isEvent ? 'Nama Event / Acara' : 'Judul Tugas'}</label>
        <input type="text" id="task-title-input" class="form-input" value="${escapeHtml(f.title)}" placeholder="${isEvent ? 'Contoh: Rapat Tim Mingguan' : 'Contoh: Kirim laporan bulanan'}" required maxlength="80" />
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="task-date-input">${isEvent ? 'Tanggal Acara' : 'Tanggal Jatuh Tempo'}</label>
          <input type="date" id="task-date-input" class="form-input" value="${escapeHtml(f.dueDate)}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="task-category-input">Kategori</label>
          <select id="task-category-input" class="form-input">${catOptions}</select>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="task-start-input">${isEvent ? 'Jam Mulai' : 'Waktu (Opsional)'}</label>
          <input type="time" id="task-start-input" class="form-input" value="${escapeHtml(f.startTime)}" />
        </div>
        ${isEvent ? `
          <div class="form-group">
            <label class="form-label" for="task-end-input">Jam Selesai</label>
            <input type="time" id="task-end-input" class="form-input" value="${escapeHtml(f.endTime)}" />
          </div>
        ` : `
          <div class="form-group">
            <label class="form-label">Jenis</label>
            <button type="button" class="btn btn-secondary btn-block" style="height:42px" data-sheet-action="toggle-task-kind">
              ${renderIcon('calendar', 14, 2.2)} Ubah ke Event
            </button>
          </div>
        `}
      </div>

      <div class="form-group">
        <div class="time-preset-chips" role="group" aria-label="Chip waktu cepat">
          ${timePresetHtml}
        </div>
      </div>

      ${isEvent ? `
        <div class="form-group">
          <label class="form-label" for="task-location-input">Lokasi / Tautan (Opsional)</label>
          <input type="text" id="task-location-input" class="form-input" value="${escapeHtml(f.location)}" placeholder="Contoh: Google Meet / Ruang Rapat 2" maxlength="80" />
        </div>
      ` : ''}

      <div class="form-group">
        <label class="form-label">Prioritas</label>
        <div class="priority-picker">${priorityHtml}</div>
      </div>

      ${!isEvent ? `
        <div class="form-group">
          <label class="form-label">Sub-tugas (${(f.subtasks || []).length})</label>
          <div class="subtask-draft-list">${subtasksHtml}</div>
          <div class="subtask-add-row">
            <input type="text" id="subtask-new-input" class="form-input" placeholder="Tambah langkah kecil..." maxlength="60" />
            <button type="button" class="btn btn-secondary" data-sheet-action="add-subtask-draft">${renderIcon('plus', 15, 2.4)}</button>
          </div>
        </div>
      ` : ''}

      <div class="form-group">
        <label class="form-label" for="task-note-input">Catatan (Opsional)</label>
        <textarea id="task-note-input" class="form-input form-textarea" rows="2" placeholder="Tambahkan detail singkat...">${escapeHtml(f.note)}</textarea>
      </div>

      <div class="form-group">
        <label class="form-label">Warna Kartu</label>
        <div class="color-picker">${colorButtons}</div>
      </div>

      <div class="form-group">
        <label class="form-label">Ikon</label>
        <div class="icon-picker" style="grid-template-columns:repeat(6,minmax(0,1fr))">${iconButtons}</div>
      </div>

      <div class="btn-row" style="margin-top:16px">
        ${isEdit ? `
          <button type="button" class="btn btn-danger" data-sheet-action="delete-task">
            ${renderIcon('trash', 15, 2.2)}
            <span>Hapus</span>
          </button>
        ` : ''}
        <button type="submit" class="btn btn-primary" style="flex:2">
          ${renderIcon('check', 16, 2.5)}
          <span>${isEdit ? 'Simpan Perubahan' : (isEvent ? 'Simpan Event' : 'Simpan Tugas')}</span>
        </button>
      </div>
    </form>
  `;
}

// HabitNow-Style Detail Sheet: Kalender | Statistik | Ubah + Streak + Notes
function renderHabitDetailSheet() {
  const titleEl = document.getElementById('sheet-title');
  const bodyEl = document.getElementById('habit-sheet-body');
  const habit = store.getHabitById(uiState.detailHabitId);
  if (!titleEl || !bodyEl || !habit) return;

  titleEl.textContent = habit.name;
  const colorStyle = getHabitColorStyle(habit.color);

  const tabsHtml = `
    <div class="detail-tabs" role="tablist" aria-label="Tab detail habit">
      <button type="button" class="detail-tab-btn ${uiState.detailTab === 'calendar' ? 'active' : ''}" data-sheet-action="detail-tab" data-tab="calendar" role="tab" aria-selected="${uiState.detailTab === 'calendar'}">Kalender</button>
      <button type="button" class="detail-tab-btn ${uiState.detailTab === 'stats' ? 'active' : ''}" data-sheet-action="detail-tab" data-tab="stats" role="tab" aria-selected="${uiState.detailTab === 'stats'}">Statistik</button>
      <button type="button" class="detail-tab-btn ${uiState.detailTab === 'edit' ? 'active' : ''}" data-sheet-action="detail-tab" data-tab="edit" role="tab" aria-selected="${uiState.detailTab === 'edit'}">Ubah</button>
    </div>
  `;

  if (uiState.detailTab === 'edit') {
    bodyEl.innerHTML = `${tabsHtml}${buildHabitFormInnerHtml({ isEdit: true, showCreateSwitcher: false })}`;
    return;
  }

  const streak = computeHabitStreak(habit, (hid, dk) => store.getLog(hid, dk));
  const rate14 = computeHabitCompletionRate(habit, (hid, dk) => store.getLog(hid, dk), 14);
  const rate30 = computeHabitCompletionRate(habit, (hid, dk) => store.getLog(hid, dk), 30);

  if (uiState.detailTab === 'stats') {
    const totalDoneAll = Object.values(store.state.logs).filter(
      (l) => l && !l.deletedAt && l.habitId === habit.id && l.status === 'done'
    ).length;

    bodyEl.innerHTML = `
      ${tabsHtml}
      <div class="detail-stats-grid" style="${colorStyle}">
        <div class="detail-stat-box">
          <span class="detail-stat-lbl">Streak Aktif</span>
          <strong class="detail-stat-val accent">${streak} hari</strong>
        </div>
        <div class="detail-stat-box">
          <span class="detail-stat-lbl">Total Selesai</span>
          <strong class="detail-stat-val">${totalDoneAll} kali</strong>
        </div>
        <div class="detail-stat-box">
          <span class="detail-stat-lbl">Konsistensi 14 Hr</span>
          <strong class="detail-stat-val">${rate14}%</strong>
        </div>
        <div class="detail-stat-box">
          <span class="detail-stat-lbl">Konsistensi 30 Hr</span>
          <strong class="detail-stat-val">${rate30}%</strong>
        </div>
      </div>
      <div class="detail-info-card">
        <div><strong>Kategori:</strong> ${escapeHtml(habit.category || 'Kesehatan')}</div>
        <div><strong>Jadwal:</strong> ${escapeHtml(formatScheduleLabel(habit.frequencyDays))}</div>
        <div><strong>Target:</strong> ${habit.targetCount} ${escapeHtml(habit.unit)}/hari${habit.reminderTime ? ` • Pengingat ${escapeHtml(habit.reminderTime)}` : ''}</div>
      </div>
    `;
    return;
  }

  // Tab: Kalender (matching reference screenshot: Monthly Calendar + Streak Card + Notes Card)
  const monthInfo = formatMonthYearID(uiState.detailCalYear, uiState.detailCalMonth);
  const gridCells = getMonthCalendarGrid(uiState.detailCalYear, uiState.detailCalMonth);
  const todayKey = getTodayKey();
  const createdKey = (habit.createdAt || '').slice(0, 10) || addDays(todayKey, -30);

  const calHeadDays = DAY_SHORT_ID.map((d) => `<span class="mcal-weekday">${d}</span>`).join('');
  const calCellsHtml = gridCells.map((cell) => {
    const log = store.getLog(habit.id, cell.dateKey);
    const status = log ? log.status : 'none';
    const scheduled = isHabitScheduledOn(habit, cell.dateKey);
    const isSelected = uiState.detailSelectedDate === cell.dateKey;

    let stateClass = '';
    if (status === 'done') {
      stateClass = 'cal-done';
    } else if (status === 'partial') {
      stateClass = 'cal-partial';
    } else if (status === 'skipped' || (cell.inCurrentMonth && !cell.isFuture && cell.dateKey < todayKey && cell.dateKey >= createdKey && scheduled)) {
      stateClass = 'cal-missed';
    }

    const cls = [
      'mcal-cell',
      !cell.inCurrentMonth ? 'is-outside' : '',
      cell.isToday ? 'is-today' : '',
      isSelected ? 'is-selected' : '',
      stateClass,
    ].filter(Boolean).join(' ');

    return `
      <button type="button" class="${cls}" data-sheet-action="detail-cal-day" data-date="${cell.dateKey}" aria-label="${formatLongDateID(cell.dateKey)}: ${status}" aria-pressed="${status === 'done'}">
        <span>${cell.dayNum}</span>
        ${log && log.note ? '<span class="mcal-note-dot" aria-hidden="true"></span>' : ''}
      </button>
    `;
  }).join('');

  const selectedLog = store.getLog(habit.id, uiState.detailSelectedDate);
  const selectedNote = selectedLog?.note || '';

  bodyEl.innerHTML = `
    ${tabsHtml}
    <div class="mcal-card mcal-in-sheet" style="${colorStyle}">
      <div class="mcal-header">
        <button type="button" class="strip-arrow-btn" data-sheet-action="detail-cal-prev" aria-label="Bulan sebelumnya">
          ${renderIcon('chevron-left', 16, 2.3)}
        </button>
        <div class="mcal-title-wrap">
          <span class="mcal-month">${monthInfo.monthName}</span>
          <span class="mcal-year">${monthInfo.year}</span>
        </div>
        <button type="button" class="strip-arrow-btn" data-sheet-action="detail-cal-next" aria-label="Bulan berikutnya">
          ${renderIcon('chevron-right', 16, 2.3)}
        </button>
      </div>
      <div class="mcal-weekdays">${calHeadDays}</div>
      <div class="mcal-grid">${calCellsHtml}</div>
      <p class="mcal-legend">
        <span><i class="legend-dot done"></i>Selesai</span>
        <span><i class="legend-dot missed"></i>Terlewat</span>
        <span style="margin-left:auto;color:var(--text-muted)">Ketuk tgl untuk ubah</span>
      </p>
    </div>

    <!-- Streak Card (matching screenshot) -->
    <div class="detail-streak-card">
      <span class="detail-card-icon" aria-hidden="true">${renderIcon('link', 17, 2.2)}</span>
      <div class="detail-streak-center">
        <span class="detail-pill-tag">Streak</span>
        <strong class="detail-streak-value">${streak} HARI</strong>
      </div>
      <span class="detail-card-icon" style="opacity:0" aria-hidden="true">${renderIcon('link', 17, 2.2)}</span>
    </div>

    <!-- Notes Card (matching screenshot) -->
    <div class="detail-notes-card">
      <div class="detail-notes-head">
        <span class="detail-card-icon" aria-hidden="true">${renderIcon('sticky-note', 16, 2.2)}</span>
        <span class="detail-pill-tag">Catatan • ${formatShortDateID(uiState.detailSelectedDate)}</span>
      </div>
      <div class="detail-notes-form">
        <input type="text" id="detail-note-input" class="form-input" value="${escapeHtml(selectedNote)}" placeholder="Tulis catatan singkat untuk tanggal ini..." maxlength="140" />
        <button type="button" class="btn btn-primary" data-sheet-action="save-habit-note">Simpan</button>
      </div>
    </div>
  `;
}

function captureFormFieldsIntoState() {
  if (!uiState.sheetForm) return;
  const name = document.getElementById('habit-name-input');
  const cat = document.getElementById('habit-category-input');
  const time = document.getElementById('habit-time-input');
  const target = document.getElementById('habit-target-input');
  const unit = document.getElementById('habit-unit-input');
  if (name) uiState.sheetForm.name = name.value;
  if (cat) uiState.sheetForm.category = cat.value;
  if (time) uiState.sheetForm.reminderTime = time.value;
  if (target) uiState.sheetForm.targetCount = Math.max(1, Number(target.value) || 1);
  if (unit) uiState.sheetForm.unit = unit.value;
}

function captureTaskFormFieldsIntoState() {
  if (!uiState.sheetTaskForm) return;
  const title = document.getElementById('task-title-input');
  const date = document.getElementById('task-date-input');
  const cat = document.getElementById('task-category-input');
  const start = document.getElementById('task-start-input');
  const end = document.getElementById('task-end-input');
  const loc = document.getElementById('task-location-input');
  const note = document.getElementById('task-note-input');
  if (title) uiState.sheetTaskForm.title = title.value;
  if (date) uiState.sheetTaskForm.dueDate = date.value;
  if (cat) uiState.sheetTaskForm.category = cat.value;
  if (start) uiState.sheetTaskForm.startTime = start.value;
  if (end) uiState.sheetTaskForm.endTime = end.value;
  if (loc) uiState.sheetTaskForm.location = loc.value;
  if (note) uiState.sheetTaskForm.note = note.value;
}

// ============================================================================
// Navigation & Master Render
// ============================================================================
function switchTab(tab) {
  if (!['today', 'habits', 'analytics', 'settings'].includes(tab)) return;
  uiState.activeTab = tab;

  document.querySelectorAll('.view-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `view-${tab}`);
  });
  document.querySelectorAll('.nav-item').forEach((btn) => {
    const isActive = btn.dataset.tab === tab;
    btn.classList.toggle('active', isActive);
    if (isActive) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  if (window.location.hash !== `#${tab}`) {
    history.replaceState(null, '', `#${tab}`);
  }

  window.scrollTo({ top: 0, behavior: 'instant' });
  renderAll();
}

function renderAll() {
  applyThemeAndMode();
  updateHeader();
  updateSyncChip();
  updateAppBadge();

  if (uiState.activeTab === 'today') renderTodayView();
  if (uiState.activeTab === 'habits') renderHabitsView();
  if (uiState.activeTab === 'analytics') renderAnalyticsView();
  if (uiState.activeTab === 'settings') renderSettingsView();
}

// ============================================================================
// Global Event Delegation
// ============================================================================
function setupEvents() {
  // Bottom Nav
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Header Actions
  document.getElementById('header-sync-chip')?.addEventListener('click', () => {
    switchTab('settings');
  });

  document.getElementById('header-theme-toggle')?.addEventListener('click', () => {
    const isDark = getEffectiveDarkMode();
    store.updateSettings({ darkMode: isDark ? 'light' : 'dark' });
    supabaseSync.scheduleSync();
  });

  // FAB (+)
  document.getElementById('fab-add-habit')?.addEventListener('click', () => {
    if (uiState.activeTab === 'habits' && uiState.activitySubTab === 'tasks') {
      openTaskSheet(null, 'task', uiState.taskCalSelectedDate || uiState.selectedDate);
    } else {
      openHabitSheet(null, uiState.selectedDate);
    }
  });

  // Undo Toast Button
  document.getElementById('undo-toast-btn')?.addEventListener('click', handleUndoClick);

  // Sheet Close
  document.getElementById('sheet-close-btn')?.addEventListener('click', closeHabitSheet);
  document.getElementById('habit-sheet-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'habit-sheet-backdrop') closeHabitSheet();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeHabitSheet();
  });

  // Sheet Interactions
  document.getElementById('habit-sheet-body')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sheet-action]');
    if (!btn) return;
    const action = btn.dataset.sheetAction;

    // 3-type creation switcher (Habit | Tugas | Event)
    if (action === 'switch-create-kind') {
      const kind = btn.dataset.kind;
      const dateKey = uiState.sheetDateKey || uiState.selectedDate || getTodayKey();
      if (kind === 'habit') {
        openHabitSheet(null, dateKey);
      } else {
        openTaskSheet(null, kind === 'event' ? 'event' : 'task', dateKey);
      }
      return;
    }

    // Habit Detail Sheet (Kalender | Statistik | Ubah)
    if (action === 'detail-tab' && uiState.detailHabitId) {
      uiState.detailTab = btn.dataset.tab;
      renderHabitDetailSheet();
      return;
    }

    if ((action === 'detail-cal-prev' || action === 'detail-cal-next') && uiState.detailHabitId) {
      const delta = action === 'detail-cal-prev' ? -1 : 1;
      const next = new Date(uiState.detailCalYear, uiState.detailCalMonth + delta, 1, 12);
      uiState.detailCalYear = next.getFullYear();
      uiState.detailCalMonth = next.getMonth();
      renderHabitDetailSheet();
      return;
    }

    if (action === 'detail-cal-day' && uiState.detailHabitId) {
      const dateKey = btn.dataset.date;
      const snap = store.cloneSnapshot();
      uiState.detailSelectedDate = dateKey;
      uiState.sheetDateKey = dateKey;
      const res = store.toggleHabitCheck(uiState.detailHabitId, dateKey);
      renderHabitDetailSheet();
      if (res.habit) {
        const msg = res.action === 'checked'
          ? `${res.habit.name} (${formatShortDateID(dateKey)}) selesai`
          : `${res.habit.name} (${formatShortDateID(dateKey)}) dibatalkan`;
        showUndoToast(msg, snap, true);
        supabaseSync.scheduleSync();
      }
      return;
    }

    if (action === 'save-habit-note' && uiState.detailHabitId) {
      const input = document.getElementById('detail-note-input');
      const noteText = input ? input.value : '';
      const snap = store.cloneSnapshot();
      store.setLogNote(uiState.detailHabitId, uiState.detailSelectedDate, noteText);
      renderHabitDetailSheet();
      showUndoToast(`Catatan ${formatShortDateID(uiState.detailSelectedDate)} disimpan`, snap, true);
      supabaseSync.scheduleSync();
      return;
    }

    // Task / Event Sheet Actions
    if (action === 'set-task-status' && uiState.sheetTaskId) {
      const snap = store.cloneSnapshot();
      const targetStatus = btn.dataset.status === 'done' ? 'done' : 'pending';
      const task = store.getTaskById(uiState.sheetTaskId);
      store.updateTask(uiState.sheetTaskId, {
        status: targetStatus,
        completedAt: targetStatus === 'done' ? new Date().toISOString() : null,
      });
      renderTaskSheet();
      showUndoToast(`"${task?.title || 'Tugas'}" ditandai ${targetStatus === 'done' ? 'selesai' : 'belum selesai'}`, snap, true);
      supabaseSync.scheduleSync();
      return;
    }

    if (action === 'pick-task-time' && uiState.sheetTaskForm) {
      captureTaskFormFieldsIntoState();
      uiState.sheetTaskForm.startTime = btn.dataset.time || '';
      renderTaskSheet();
      return;
    }

    if (action === 'pick-priority' && uiState.sheetTaskForm) {
      captureTaskFormFieldsIntoState();
      uiState.sheetTaskForm.priority = btn.dataset.priority || 'normal';
      renderTaskSheet();
      return;
    }

    if (action === 'pick-task-icon' && uiState.sheetTaskForm) {
      captureTaskFormFieldsIntoState();
      uiState.sheetTaskForm.icon = btn.dataset.icon;
      renderTaskSheet();
      return;
    }

    if (action === 'pick-task-color' && uiState.sheetTaskForm) {
      captureTaskFormFieldsIntoState();
      uiState.sheetTaskForm.color = btn.dataset.color;
      renderTaskSheet();
      return;
    }

    if (action === 'toggle-task-kind' && uiState.sheetTaskForm) {
      captureTaskFormFieldsIntoState();
      const nextKind = uiState.sheetTaskForm.kind === 'event' ? 'task' : 'event';
      uiState.sheetTaskForm.kind = nextKind;
      if (nextKind === 'event' && uiState.sheetTaskForm.icon === 'check-square') {
        uiState.sheetTaskForm.icon = 'calendar';
      }
      renderTaskSheet();
      return;
    }

    if (action === 'add-subtask-draft' && uiState.sheetTaskForm) {
      captureTaskFormFieldsIntoState();
      const inp = document.getElementById('subtask-new-input');
      const text = inp ? inp.value.trim() : '';
      if (!text) return;
      uiState.sheetTaskForm.subtasks.push({ id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, title: text, done: false });
      renderTaskSheet();
      setTimeout(() => document.getElementById('subtask-new-input')?.focus(), 50);
      return;
    }

    if (action === 'toggle-subtask-draft' && uiState.sheetTaskForm) {
      captureTaskFormFieldsIntoState();
      const idx = Number(btn.dataset.idx);
      if (uiState.sheetTaskForm.subtasks[idx]) {
        uiState.sheetTaskForm.subtasks[idx].done = !uiState.sheetTaskForm.subtasks[idx].done;
      }
      renderTaskSheet();
      return;
    }

    if (action === 'remove-subtask-draft' && uiState.sheetTaskForm) {
      captureTaskFormFieldsIntoState();
      const idx = Number(btn.dataset.idx);
      uiState.sheetTaskForm.subtasks.splice(idx, 1);
      renderTaskSheet();
      return;
    }

    if (action === 'delete-task' && uiState.sheetTaskId) {
      const snap = store.cloneSnapshot();
      const task = store.getTaskById(uiState.sheetTaskId);
      store.deleteTask(uiState.sheetTaskId);
      closeHabitSheet();
      showUndoToast(`"${task?.title || 'Tugas'}" dihapus`, snap, true);
      supabaseSync.scheduleSync();
      return;
    }

    // Habit Sheet Actions (also work inside Detail -> Ubah tab)
    if (action === 'set-status' && uiState.sheetHabitId) {
      const snap = store.cloneSnapshot();
      const st = btn.dataset.status;
      const habit = store.getHabitById(uiState.sheetHabitId);
      store.setLog(uiState.sheetHabitId, uiState.sheetDateKey, st);
      renderActiveSheet();
      const labelMap = { done: 'selesai', skipped: 'dilewati', none: 'belum selesai' };
      showUndoToast(`${habit?.name || 'Habit'} ditandai ${labelMap[st] || st}`, snap, true);
      supabaseSync.scheduleSync();
      return;
    }

    if (action === 'step-count' && uiState.sheetHabitId) {
      const snap = store.cloneSnapshot();
      const delta = Number(btn.dataset.delta) || 0;
      const res = store.incrementHabitCount(uiState.sheetHabitId, uiState.sheetDateKey, delta);
      renderActiveSheet();
      if (res?.habit) {
        showUndoToast(`${res.habit.name}: ${res.value}/${res.habit.targetCount} ${res.habit.unit}`, snap, true);
      }
      supabaseSync.scheduleSync();
      return;
    }

    if (action === 'move-order' && uiState.sheetHabitId) {
      captureFormFieldsIntoState();
      const snap = store.cloneSnapshot();
      const dir = btn.dataset.dir;
      const res = store.moveHabitOrder(uiState.sheetHabitId, dir);
      if (res.moved) {
        renderActiveSheet();
        showUndoToast(`"${res.habit.name}" dipindah ke urutan #${res.newIndex + 1}`, snap, true);
        supabaseSync.scheduleSync();
      }
      return;
    }

    if (action === 'pick-time') {
      captureFormFieldsIntoState();
      uiState.sheetForm.reminderTime = btn.dataset.time || '';
      renderActiveSheet();
      return;
    }

    if (action === 'pick-color') {
      captureFormFieldsIntoState();
      uiState.sheetForm.color = btn.dataset.color;
      renderActiveSheet();
      return;
    }

    if (action === 'pick-icon') {
      captureFormFieldsIntoState();
      uiState.sheetForm.icon = btn.dataset.icon;
      renderActiveSheet();
      return;
    }

    if (action === 'toggle-day') {
      captureFormFieldsIntoState();
      const d = Number(btn.dataset.day);
      const list = uiState.sheetForm.frequencyDays;
      if (list.includes(d)) {
        if (list.length > 1) {
          uiState.sheetForm.frequencyDays = list.filter((x) => x !== d);
        }
      } else {
        uiState.sheetForm.frequencyDays = [...list, d].sort();
      }
      renderActiveSheet();
      return;
    }

    if (action === 'delete-habit' && uiState.sheetHabitId) {
      const snap = store.cloneSnapshot();
      const habit = store.getHabitById(uiState.sheetHabitId);
      store.deleteHabit(uiState.sheetHabitId);
      closeHabitSheet();
      showUndoToast(`"${habit?.name || 'Habit'}" dihapus`, snap, true);
      supabaseSync.scheduleSync();
    }
  });

  document.getElementById('habit-sheet-body')?.addEventListener('submit', (e) => {
    if (e.target.id === 'habit-sheet-form') {
      e.preventDefault();
      captureFormFieldsIntoState();
      const f = uiState.sheetForm;
      if (!f || !f.name.trim()) return;

      const snap = store.cloneSnapshot();
      if (uiState.sheetHabitId) {
        store.updateHabit(uiState.sheetHabitId, f);
        closeHabitSheet();
        showUndoToast(`"${f.name.trim()}" diperbarui`, snap, true);
      } else {
        store.createHabit(f);
        closeHabitSheet();
        showUndoToast(`"${f.name.trim()}" ditambahkan`, snap, true);
      }
      supabaseSync.scheduleSync();
      return;
    }

    if (e.target.id === 'task-sheet-form') {
      e.preventDefault();
      captureTaskFormFieldsIntoState();
      const f = uiState.sheetTaskForm;
      if (!f || !f.title.trim()) return;

      // Also capture any typed subtask left in the input before submit
      const pendingSub = document.getElementById('subtask-new-input')?.value.trim();
      if (pendingSub) {
        f.subtasks.push({ id: `sub_${Date.now()}`, title: pendingSub, done: false });
      }

      const snap = store.cloneSnapshot();
      const label = f.kind === 'event' ? 'Event' : 'Tugas';
      if (uiState.sheetTaskId) {
        store.updateTask(uiState.sheetTaskId, f);
        closeHabitSheet();
        showUndoToast(`${label} "${f.title.trim()}" diperbarui`, snap, true);
      } else {
        store.createTask(f);
        closeHabitSheet();
        showUndoToast(`${label} "${f.title.trim()}" ditambahkan`, snap, true);
      }
      supabaseSync.scheduleSync();
    }
  });

  // Main View Delegated Clicks
  document.getElementById('app-main')?.addEventListener('click', async (e) => {
    // 1. Date capsule click
    const capsule = e.target.closest('.date-capsule');
    if (capsule) {
      uiState.selectedDate = capsule.dataset.date;
      updateHeader();
      renderTodayView();
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    // Tab 1 actions
    if (action === 'strip-prev') {
      uiState.selectedDate = addDays(uiState.selectedDate, -7);
      updateHeader();
      renderTodayView();
    } else if (action === 'strip-next') {
      uiState.selectedDate = addDays(uiState.selectedDate, 7);
      updateHeader();
      renderTodayView();
    } else if (action === 'jump-today') {
      uiState.selectedDate = getTodayKey();
      updateHeader();
      renderTodayView();
    } else if (action === 'filter-today') {
      uiState.todayFilter = actionEl.dataset.filter || 'all';
      renderTodayView();
    } else if (action === 'toggle-unscheduled') {
      uiState.showUnscheduledToday = !uiState.showUnscheduledToday;
      renderTodayView();
    } else if (action === 'open-create') {
      openHabitSheet(null, uiState.selectedDate);
    } else if (action === 'open-create-task') {
      const targetDate = actionEl.dataset.date || uiState.selectedDate;
      openTaskSheet(null, 'task', targetDate);
    } else if (action === 'quick-edit') {
      openHabitSheet(actionEl.dataset.id, uiState.selectedDate);
    } else if (action === 'quick-edit-task') {
      openTaskSheet(actionEl.dataset.id);
    } else if (action === 'toggle-focus') {
      const focusKey = actionEl.dataset.focusKey;
      const res = store.toggleDailyFocus(uiState.selectedDate, focusKey);
      triggerHaptic(10);
      if (res.action === 'limit') {
        showUndoToast('Maksimal 3 Fokus Utama per hari. Lepas 1 dulu untuk mengganti.', null, false);
      }
    } else if (action === 'reschedule-tomorrow') {
      const snap = store.cloneSnapshot();
      const moved = store.rescheduleTaskTomorrow(actionEl.dataset.id);
      if (moved) {
        triggerHaptic(12);
        showUndoToast(`"${moved.title}" digeser ke ${formatShortDateID(moved.dueDate)}`, snap, true);
        supabaseSync.scheduleSync();
      }
    } else if (action === 'toggle-task') {
      const snap = store.cloneSnapshot();
      const res = store.toggleTaskDone(actionEl.dataset.id);
      if (res.task) {
        triggerHaptic(res.action === 'checked' ? 14 : 8);
        const msg = res.action === 'checked'
          ? `"${res.task.title}" ditandai selesai`
          : `"${res.task.title}" dibuka kembali`;
        showUndoToast(msg, snap, true);
        supabaseSync.scheduleSync();
      }
    } else if (action === 'toggle-check') {
      const snap = store.cloneSnapshot();
      const res = store.toggleHabitCheck(actionEl.dataset.id, uiState.selectedDate);
      if (res.habit) {
        triggerHaptic(res.action === 'checked' ? 14 : 8);
        const msg = res.action === 'checked'
          ? `"${res.habit.name}" ditandai selesai`
          : `"${res.habit.name}" dibatalkan`;
        showUndoToast(msg, snap, true);
        supabaseSync.scheduleSync();
      }
    } else if (action === 'quick-inc') {
      const snap = store.cloneSnapshot();
      const res = store.incrementHabitCount(actionEl.dataset.id, uiState.selectedDate, 1);
      if (res?.habit) {
        triggerHaptic(10);
        showUndoToast(`${res.habit.name}: ${res.value}/${res.habit.targetCount} ${res.habit.unit}`, snap, true);
        supabaseSync.scheduleSync();
      }
    }

    // Tab 2 actions (Habit & Tugas/Event)
    else if (action === 'switch-activity-subtab') {
      uiState.activitySubTab = actionEl.dataset.subtab === 'tasks' ? 'tasks' : 'habits';
      updateHeader();
      renderHabitsView();
    } else if (action === 'open-habit-detail') {
      openHabitDetailSheet(actionEl.dataset.id, 'calendar');
    } else if (action === 'filter-cat') {
      uiState.habitFilter = actionEl.dataset.cat;
      renderHabitsView();
    } else if (action === 'filter-task') {
      uiState.taskCalSelectedDate = null;
      uiState.taskFilter = actionEl.dataset.filter || 'all';
      renderHabitsView();
    } else if (action === 'task-cal-prev' || action === 'task-cal-next') {
      const delta = action === 'task-cal-prev' ? -1 : 1;
      const next = new Date(uiState.taskCalYear, uiState.taskCalMonth + delta, 1, 12);
      uiState.taskCalYear = next.getFullYear();
      uiState.taskCalMonth = next.getMonth();
      renderHabitsView();
    } else if (action === 'task-cal-select') {
      const d = actionEl.dataset.date;
      uiState.taskCalSelectedDate = uiState.taskCalSelectedDate === d ? null : d;
      renderHabitsView();
    } else if (action === 'task-cal-clear') {
      uiState.taskCalSelectedDate = null;
      renderHabitsView();
    } else if (action === 'toggle-squircle') {
      const snap = store.cloneSnapshot();
      const dateKey = actionEl.dataset.date;
      const res = store.toggleHabitCheck(actionEl.dataset.id, dateKey);
      if (res.habit) {
        const msg = res.action === 'checked'
          ? `${res.habit.name} (${dateKey}) selesai`
          : `${res.habit.name} (${dateKey}) dibatalkan`;
        showUndoToast(msg, snap, true);
        supabaseSync.scheduleSync();
      }
    }

    // Tab 3 actions
    else if (action === 'go-tasks-tab') {
      uiState.activitySubTab = 'tasks';
      switchTab('habits');
    } else if (action === 'analytics-prev') {
      uiState.analyticsWeekOffset -= 1;
      uiState.activeChartIndex = null;
      renderAnalyticsView();
    } else if (action === 'analytics-next') {
      if (uiState.analyticsWeekOffset < 0) {
        uiState.analyticsWeekOffset += 1;
        uiState.activeChartIndex = null;
        renderAnalyticsView();
      }
    } else if (action === 'chart-select') {
      const idx = Number(actionEl.dataset.index);
      uiState.activeChartIndex = idx;
      const report = buildWeeklyAnalytics(
        store.getActiveHabits(),
        (hid, dk) => store.getLog(hid, dk),
        uiState.analyticsWeekOffset
      );
      document.querySelectorAll('.chart-col').forEach((c) => {
        c.classList.toggle('is-active', Number(c.dataset.index) === idx);
      });
      updateChartTooltip(report.days, idx);
    } else if (action === 'toggle-breakdown') {
      uiState.breakdownExpanded = !uiState.breakdownExpanded;
      renderAnalyticsView();
    }

    // Tab 4 actions
    else if (action === 'set-theme') {
      store.updateSettings({ theme: actionEl.dataset.themeId });
      supabaseSync.scheduleSync();
    } else if (action === 'set-mode') {
      store.updateSettings({ darkMode: actionEl.dataset.mode });
      supabaseSync.scheduleSync();
    } else if (action === 'save-sb-config') {
      const url = document.getElementById('sb-url')?.value.trim() || '';
      const key = document.getElementById('sb-anon-key')?.value.trim() || '';
      uiState.sbEmailDraft = document.getElementById('sb-email')?.value.trim() || uiState.sbEmailDraft;
      supabaseSync.saveConfig(url, key, { silent: true });
      if (!url && !key) {
        uiState.sbFeedback = { text: 'Konfigurasi Supabase dikosongkan (mode lokal).', tone: 'info' };
      } else {
        try {
          supabaseSync.validateConfig();
          uiState.sbFeedback = { text: 'Konfigurasi Supabase tersimpan. Silakan Masuk atau Daftar Baru.', tone: 'success' };
        } catch (err) {
          uiState.sbFeedback = { text: err.message, tone: 'error' };
        }
      }
      updateSyncChip();
      renderSettingsView();
    } else if (action === 'supabase-signin' || action === 'supabase-signup') {
      if (uiState.sbBusy) return;
      const url = document.getElementById('sb-url')?.value.trim() || '';
      const key = document.getElementById('sb-anon-key')?.value.trim() || '';
      const email = document.getElementById('sb-email')?.value.trim() || '';
      const password = document.getElementById('sb-password')?.value || '';
      uiState.sbEmailDraft = email;

      if (url || key) {
        supabaseSync.saveConfig(url, key, { silent: true });
      }
      if (!email || !password) {
        uiState.sbFeedback = { text: 'Isi email dan kata sandi terlebih dahulu.', tone: 'error' };
        renderSettingsView();
        return;
      }

      uiState.sbBusy = true;
      uiState.sbFeedback = {
        text: action === 'supabase-signin' ? 'Sedang masuk ke Supabase...' : 'Mendaftarkan akun baru...',
        tone: 'info',
      };
      renderSettingsView();

      try {
        const res = action === 'supabase-signin'
          ? await supabaseSync.signIn(email, password)
          : await supabaseSync.signUp(email, password);

        uiState.sbBusy = false;
        if (res.status === 'confirm_email') {
          uiState.sbFeedback = { text: res.message, tone: 'success' };
          renderSettingsView();
          return;
        }

        uiState.sbFeedback = { text: 'Berhasil masuk! Menyinkronkan data...', tone: 'success' };
        renderSettingsView();
        const syncRes = await supabaseSync.syncNow();
        uiState.sbFeedback = {
          text: syncRes.ok ? 'Berhasil masuk & data tersinkron dengan Supabase.' : syncRes.message,
          tone: syncRes.ok ? 'success' : 'error',
        };
        renderSettingsView();
      } catch (err) {
        uiState.sbBusy = false;
        uiState.sbFeedback = { text: err.message || 'Gagal masuk ke Supabase.', tone: 'error' };
        renderSettingsView();
      }
    } else if (action === 'supabase-signout') {
      supabaseSync.signOut();
      uiState.sbFeedback = { text: 'Berhasil keluar dari akun Supabase.', tone: 'info' };
      renderSettingsView();
      updateSyncChip();
    } else if (action === 'sync-now') {
      uiState.sbFeedback = { text: 'Menyinkronkan penuh dengan Supabase...', tone: 'info' };
      renderSettingsView();
      const result = await supabaseSync.syncNow({ forceFull: true });
      uiState.sbFeedback = { text: result.message, tone: result.ok ? 'success' : 'error' };
      renderSettingsView();
    } else if (action === 'install-pwa' && uiState.deferredInstallPrompt) {
      uiState.deferredInstallPrompt.prompt();
      await uiState.deferredInstallPrompt.userChoice;
      uiState.deferredInstallPrompt = null;
      renderSettingsView();
    } else if (action === 'export-json') {
      const blob = new Blob([store.exportJSON()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rutinku-cadangan-${getTodayKey()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showUndoToast('Cadangan JSON berhasil diunduh', null, false);
    } else if (action === 'import-json') {
      const fileInput = document.getElementById('import-file-input');
      if (fileInput) {
        fileInput.onchange = async () => {
          const file = fileInput.files?.[0];
          if (!file) return;
          try {
            const snap = store.cloneSnapshot();
            const text = await file.text();
            store.importJSON(text);
            showUndoToast('Cadangan JSON berhasil dipulihkan', snap, true);
            supabaseSync.scheduleSync();
          } catch (err) {
            showUndoToast(`Gagal impor: ${err.message}`, null, false);
          }
        };
        fileInput.click();
      }
    } else if (action === 'restore-habit') {
      const snap = store.cloneSnapshot();
      const restored = store.restoreHabit(actionEl.dataset.id);
      if (restored) {
        showUndoToast(`"${restored.name}" berhasil dipulihkan`, snap, true);
        supabaseSync.scheduleSync();
      }
    } else if (action === 'load-sample') {
      const snap = store.cloneSnapshot();
      store.loadSampleData();
      showUndoToast('Data contoh berhasil dimuat ulang', snap, true);
    } else if (action === 'clear-all') {
      const snap = store.cloneSnapshot();
      store.clearAllData();
      showUndoToast('Semua data habit dikosongkan', snap, true);
    }
  });

  // System dark mode change listener
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if ((store.state.settings.darkMode || 'system') === 'system') {
        applyThemeAndMode();
      }
    });
  }

  // Auto-advance selectedDate when PWA resumes on a new calendar day
  const checkMidnightRollover = () => {
    const freshToday = getTodayKey();
    if (freshToday !== uiState.lastKnownToday) {
      if (uiState.selectedDate === uiState.lastKnownToday) {
        uiState.selectedDate = freshToday;
      }
      uiState.lastKnownToday = freshToday;
      renderAll();
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkMidnightRollover();
  });
  window.addEventListener('focus', checkMidnightRollover);

  // PWA Install Prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    uiState.deferredInstallPrompt = e;
    if (uiState.activeTab === 'settings') renderSettingsView();
  });
}

// ============================================================================
// Service Worker Registration + 1-Click Update Banner
// ============================================================================
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  let reloading = false;
  const showUpdateBanner = (waitingWorker) => {
    const banner = document.getElementById('pwa-update-banner');
    const btn = document.getElementById('pwa-update-btn');
    if (!banner || !btn || !waitingWorker) return;
    banner.classList.add('show');
    btn.onclick = () => {
      btn.disabled = true;
      btn.textContent = 'Memuat...';
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    };
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      if (reg.waiting) {
        showUpdateBanner(reg.waiting);
      }

      reg.addEventListener('updatefound', () => {
        const nextWorker = reg.installing;
        if (!nextWorker) return;
        nextWorker.addEventListener('statechange', () => {
          if (nextWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateBanner(nextWorker);
          }
        });
      });

      // Check for PWA updates when returning to the app
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          reg.update().catch(() => {});
        }
      });
    }).catch((err) => {
      console.warn('Registrasi Service Worker gagal:', err);
    });
  });
}

// ============================================================================
// Bootstrap
// ============================================================================
function init() {
  const initialHash = window.location.hash.replace('#', '');
  if (['today', 'habits', 'analytics', 'settings'].includes(initialHash)) {
    uiState.activeTab = initialHash;
  }

  store.subscribe(() => renderAll());
  supabaseSync.onStatusChange(() => {
    updateSyncChip();
    const activeEl = document.activeElement;
    const isEditingSettings = activeEl && activeEl.closest && activeEl.closest('#view-settings') && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
    if (uiState.activeTab === 'settings' && !isEditingSettings && !uiState.sbBusy) {
      renderSettingsView();
    }
  });

  setupEvents();
  switchTab(uiState.activeTab);
  supabaseSync.init();
  registerServiceWorker();
}

init();
