// Local-timezone date helpers for Indonesian locale

export const DAY_SHORT_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
export const DAY_FULL_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
export const MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const MONTH_FULL_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

// Order Monday -> Sunday (1, 2, 3, 4, 5, 6, 0) for UI day pickers
export const WEEKDAYS_MON_FIRST = [
  { jsDay: 1, label: 'Sen' },
  { jsDay: 2, label: 'Sel' },
  { jsDay: 3, label: 'Rab' },
  { jsDay: 4, label: 'Kam' },
  { jsDay: 5, label: 'Jum' },
  { jsDay: 6, label: 'Sab' },
  { jsDay: 0, label: 'Min' },
];

export function toDateKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function getTodayKey() {
  return toDateKey(new Date());
}

export function addDays(dateKey, deltaDays) {
  const d = parseDateKey(dateKey);
  d.setDate(d.getDate() + deltaDays);
  return toDateKey(d);
}

export function getDayOfWeek(dateKey) {
  return parseDateKey(dateKey).getDay(); // 0=Sun..6=Sat
}

/**
 * Returns 7 date keys (Mon..Sun) containing the given anchor dateKey.
 */
export function getWeekDatesMonSun(anchorDateKey) {
  const d = parseDateKey(anchorDateKey);
  const day = d.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMon);
  const result = [];
  for (let i = 0; i < 7; i++) {
    const copy = new Date(d);
    copy.setDate(d.getDate() + i);
    result.push(toDateKey(copy));
  }
  return result;
}

/**
 * Returns rolling 7 date keys ending at endDateKey (oldest -> newest).
 */
export function getRolling7Dates(endDateKey = getTodayKey()) {
  const arr = [];
  for (let i = 6; i >= 0; i--) {
    arr.push(addDays(endDateKey, -i));
  }
  return arr;
}

export function formatLongDateID(dateKey) {
  const d = parseDateKey(dateKey);
  return `${DAY_FULL_ID[d.getDay()]}, ${d.getDate()} ${MONTH_SHORT_ID[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatShortDateID(dateKey) {
  const d = parseDateKey(dateKey);
  return `${DAY_SHORT_ID[d.getDay()]}, ${d.getDate()} ${MONTH_SHORT_ID[d.getMonth()]}`;
}

export function formatWeekRangeID(weekDates) {
  if (!weekDates || weekDates.length === 0) return '';
  const start = parseDateKey(weekDates[0]);
  const end = parseDateKey(weekDates[weekDates.length - 1]);
  if (start.getMonth() === end.getMonth()) {
    return `${start.getDate()}–${end.getDate()} ${MONTH_SHORT_ID[end.getMonth()]} ${end.getFullYear()}`;
  }
  return `${start.getDate()} ${MONTH_SHORT_ID[start.getMonth()]} – ${end.getDate()} ${MONTH_SHORT_ID[end.getMonth()]} ${end.getFullYear()}`;
}

export function formatScheduleLabel(days) {
  if (!Array.isArray(days) || days.length === 0) return 'Setiap hari';
  const nums = [...new Set(days.map(Number).filter((n) => !Number.isNaN(n)))];
  if (nums.length === 0 || nums.length === 7) return 'Setiap hari';
  const sorted = WEEKDAYS_MON_FIRST.filter((w) => nums.includes(w.jsDay));
  if (nums.length === 5 && [1, 2, 3, 4, 5].every((d) => nums.includes(d))) return 'Hari kerja (Sen–Jum)';
  if (nums.length === 2 && nums.includes(0) && nums.includes(6)) return 'Akhir pekan';
  return sorted.map((w) => w.label).join(', ');
}

export function isHabitScheduledOn(habit, dateKey) {
  if (!habit || !Array.isArray(habit.frequencyDays) || habit.frequencyDays.length === 0) return true;
  const nums = habit.frequencyDays.map(Number).filter((n) => !Number.isNaN(n));
  if (nums.length === 0) return true;
  return nums.includes(getDayOfWeek(dateKey));
}

export function formatRelativeSyncTime(isoString) {
  if (!isoString) return 'Belum pernah';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 15) return 'Baru saja';
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const d = new Date(isoString);
  return `${d.getDate()} ${MONTH_SHORT_ID[d.getMonth()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatMonthYearID(year, monthIndex) {
  return {
    monthName: MONTH_FULL_ID[monthIndex] || '',
    year: String(year),
    full: `${MONTH_FULL_ID[monthIndex] || ''} ${year}`,
  };
}

/**
 * Generates a Sun..Sat monthly calendar grid (35 or 42 cells) like HabitNow's Calendar view.
 */
export function getMonthCalendarGrid(year, monthIndex) {
  const firstOfMonth = new Date(year, monthIndex, 1, 12, 0, 0, 0);
  const startOffset = firstOfMonth.getDay(); // 0=Sun..6=Sat
  const daysInMonth = new Date(year, monthIndex + 1, 0, 12, 0, 0, 0).getDate();
  const totalCells = startOffset + daysInMonth <= 35 ? 35 : 42;
  const todayKey = getTodayKey();

  const cells = [];
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(year, monthIndex, 1 - startOffset + i, 12, 0, 0, 0);
    const dateKey = toDateKey(d);
    cells.push({
      dateKey,
      dayNum: d.getDate(),
      inCurrentMonth: d.getMonth() === monthIndex && d.getFullYear() === year,
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
    });
  }
  return cells;
}
