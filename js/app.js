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
  formatRelativeSyncTime,
  formatScheduleLabel,
  formatWeekRangeID,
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
} from './analytics.js';
import { supabaseSync } from './supabase-sync.js';

// ============================================================================
// UI State
// ============================================================================
const uiState = {
  activeTab: 'today',         // 'today' | 'habits' | 'analytics' | 'settings'
  selectedDate: getTodayKey(),
  habitFilter: 'Semua',
  analyticsWeekOffset: 0,
  activeChartIndex: null,
  breakdownExpanded: false,   // Rincian terlipat secara default
  sheetHabitId: null,         // null = create mode, string = quick-edit mode
  sheetDateKey: null,
  sheetForm: null,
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

function handleUndoClick() {
  if (!undoSnapshot) return;
  const snap = undoSnapshot;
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
  const fabEl = document.getElementById('fab-add-habit');

  const tabMeta = {
    today: { title: 'RutinKu', sub: formatLongDateID(uiState.selectedDate) },
    habits: { title: 'Habit Saya', sub: `${store.getActiveHabits().length} kebiasaan aktif` },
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
// Tab 1: Hari Ini (7 Date Capsules + HabitNow Cards + 1-Click Edit + Check Circle)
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

  const doneCount = scheduledHabits.filter((h) => {
    const log = store.getLog(h.id, uiState.selectedDate);
    return log && log.status === 'done';
  }).length;
  const totalCount = scheduledHabits.length;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  // Sort: pending/partial first, done/skipped below for crisp focus
  const sortedHabits = [...scheduledHabits].sort((a, b) => {
    const logA = store.getLog(a.id, uiState.selectedDate);
    const logB = store.getLog(b.id, uiState.selectedDate);
    const rank = (log) => {
      if (!log || log.status === 'partial') return 0;
      if (log.status === 'done') return 1;
      return 2;
    };
    return rank(logA) - rank(logB) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  });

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

  const cardsHtml = sortedHabits.length === 0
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

      // Circular check button rendering (full check, SVG progress ring for partial, dash for skipped)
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
        <article class="today-card ${status === 'done' ? 'is-done' : ''} ${status === 'skipped' ? 'is-skipped' : ''}" style="${colorStyle}">
          <button type="button" class="habit-card-main" data-action="quick-edit" data-id="${habit.id}" aria-label="Ubah cepat ${escapeHtml(habit.name)}">
            <div class="habit-icon-badge" aria-hidden="true">
              ${renderIcon(habit.icon, 21, 2.1)}
            </div>
            <div class="habit-info">
              <div class="habit-name-row">
                <h3 class="habit-name">${escapeHtml(habit.name)}</h3>
              </div>
              <div class="habit-meta">
                ${habit.reminderTime ? `<span class="meta-pill">${renderIcon('clock', 11, 2.2)} ${escapeHtml(habit.reminderTime)}</span>` : ''}
                ${target > 1 ? `<span class="meta-pill count-pill">${val}/${target} ${escapeHtml(habit.unit)}</span>` : `<span class="meta-pill">${escapeHtml(habit.category)}</span>`}
                ${streak > 0 ? `<span class="meta-pill streak-pill">${renderIcon('flame', 11, 2.2)} ${streak}</span>` : ''}
                ${status === 'skipped' ? `<span class="meta-pill skipped-pill">Dilewati</span>` : ''}
              </div>
            </div>
          </button>

          <div class="today-card-actions">
            ${quickPlusBtn}
            <button type="button" class="quick-edit-btn" data-action="quick-edit" data-id="${habit.id}" aria-label="Ubah cepat ${escapeHtml(habit.name)}" title="Pengubahan cepat 1-klik">
              ${renderIcon('edit', 15, 2.1)}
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
          <span class="daily-summary-text">${doneCount} dari ${totalCount} habit selesai${pct === 100 && totalCount > 0 ? ' — Sempurna!' : ''}</span>
          <span class="daily-summary-pct">${pct}%</span>
        </div>
        <div class="progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-fill" style="width:${pct}%"></div>
        </div>
      </div>
    </div>

    <div class="section-header">
      <h2 class="section-title">Jadwal Harian</h2>
      <span class="section-count">${totalCount} habit</span>
    </div>

    <div class="habit-list">
      ${cardsHtml}
    </div>
  `;
}

// ============================================================================
// Tab 2: Habit (7 Interactive Squircle Date Pills + Streak & %)
// ============================================================================
function renderHabitsView() {
  const container = document.getElementById('view-habits');
  if (!container) return;

  const habits = store.getActiveHabits();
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
            <span>${doneLast7}/7 hari terakhir tercapai</span>
            <button type="button" class="squircle-footer-action" data-action="quick-edit" data-id="${habit.id}">
              ${renderIcon('edit', 13, 2.2)}
              <span>Ubah cepat</span>
            </button>
          </div>
        </article>
      `;
    }).join('');

  container.innerHTML = `
    <div class="filter-bar" role="tablist" aria-label="Filter kategori habit">
      ${filterHtml}
    </div>
    ${cardsHtml}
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
// Bottom Sheet Modal: Pengubahan Cepat 1-Klik & Tambah Habit
// ============================================================================
function openHabitSheet(habitId = null, dateKey = uiState.selectedDate) {
  const existing = habitId ? store.getHabitById(habitId) : null;
  uiState.sheetHabitId = existing ? existing.id : null;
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

  const backdrop = document.getElementById('habit-sheet-backdrop');
  if (backdrop) {
    backdrop.classList.add('open');
    backdrop.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    setTimeout(() => {
      const nameInput = document.getElementById('habit-name-input');
      if (nameInput && !existing) nameInput.focus();
    }, 150);
  }
}

function closeHabitSheet() {
  const backdrop = document.getElementById('habit-sheet-backdrop');
  if (backdrop) {
    backdrop.classList.remove('open');
    backdrop.setAttribute('aria-hidden', 'true');
  }
  document.body.style.overflow = '';
  uiState.sheetHabitId = null;
}

function renderHabitSheet() {
  const titleEl = document.getElementById('sheet-title');
  const bodyEl = document.getElementById('habit-sheet-body');
  if (!titleEl || !bodyEl || !uiState.sheetForm) return;

  const isEdit = Boolean(uiState.sheetHabitId);
  const f = uiState.sheetForm;
  titleEl.textContent = isEdit ? 'Pengubahan Cepat Habit' : 'Tambah Habit Baru';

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

  bodyEl.innerHTML = `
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
    openHabitSheet(null, uiState.selectedDate);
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

    if (action === 'set-status' && uiState.sheetHabitId) {
      const snap = store.cloneSnapshot();
      const st = btn.dataset.status;
      const habit = store.getHabitById(uiState.sheetHabitId);
      store.setLog(uiState.sheetHabitId, uiState.sheetDateKey, st);
      renderHabitSheet();
      const labelMap = { done: 'selesai', skipped: 'dilewati', none: 'belum selesai' };
      showUndoToast(`${habit?.name || 'Habit'} ditandai ${labelMap[st] || st}`, snap, true);
      supabaseSync.scheduleSync();
      return;
    }

    if (action === 'step-count' && uiState.sheetHabitId) {
      const snap = store.cloneSnapshot();
      const delta = Number(btn.dataset.delta) || 0;
      const res = store.incrementHabitCount(uiState.sheetHabitId, uiState.sheetDateKey, delta);
      renderHabitSheet();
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
        renderHabitSheet();
        showUndoToast(`"${res.habit.name}" dipindah ke urutan #${res.newIndex + 1}`, snap, true);
        supabaseSync.scheduleSync();
      }
      return;
    }

    if (action === 'pick-time') {
      captureFormFieldsIntoState();
      uiState.sheetForm.reminderTime = btn.dataset.time || '';
      renderHabitSheet();
      return;
    }

    if (action === 'pick-color') {
      captureFormFieldsIntoState();
      uiState.sheetForm.color = btn.dataset.color;
      renderHabitSheet();
      return;
    }

    if (action === 'pick-icon') {
      captureFormFieldsIntoState();
      uiState.sheetForm.icon = btn.dataset.icon;
      renderHabitSheet();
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
      renderHabitSheet();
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
    if (e.target.id !== 'habit-sheet-form') return;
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
    } else if (action === 'open-create') {
      openHabitSheet(null, uiState.selectedDate);
    } else if (action === 'quick-edit') {
      openHabitSheet(actionEl.dataset.id, uiState.selectedDate);
    } else if (action === 'toggle-check') {
      const snap = store.cloneSnapshot();
      const res = store.toggleHabitCheck(actionEl.dataset.id, uiState.selectedDate);
      if (res.habit) {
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
        showUndoToast(`${res.habit.name}: ${res.value}/${res.habit.targetCount} ${res.habit.unit}`, snap, true);
        supabaseSync.scheduleSync();
      }
    }

    // Tab 2 actions
    else if (action === 'filter-cat') {
      uiState.habitFilter = actionEl.dataset.cat;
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
    else if (action === 'analytics-prev') {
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
      uiState.sbFeedback = { text: 'Menyinkronkan data...', tone: 'info' };
      renderSettingsView();
      const result = await supabaseSync.syncNow();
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

  // PWA Install Prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    uiState.deferredInstallPrompt = e;
    if (uiState.activeTab === 'settings') renderSettingsView();
  });
}

// ============================================================================
// Service Worker Registration
// ============================================================================
function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Registrasi Service Worker gagal:', err);
      });
    });
  }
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
