// Weekly Analytics Engine: 3 KPIs, 7-Day Chart Dataset, Auto-Insights, Collapsible Breakdown
import {
  addDays,
  DAY_FULL_ID,
  DAY_SHORT_ID,
  formatShortDateID,
  getTodayKey,
  getWeekDatesMonSun,
  isHabitScheduledOn,
} from './date-utils.js';

export function computeHabitStreak(habit, getLogFn, upToDateKey = getTodayKey()) {
  let streak = 0;
  let cursor = upToDateKey;

  // If today is not yet completed, start checking from yesterday so active streaks stay motivating
  const todayLog = getLogFn(habit.id, cursor);
  if (!todayLog || todayLog.status !== 'done') {
    cursor = addDays(cursor, -1);
  }

  for (let i = 0; i < 365; i++) {
    const scheduled = isHabitScheduledOn(habit, cursor);
    const log = getLogFn(habit.id, cursor);
    if (log && log.status === 'done') {
      streak++;
    } else if (log && log.status === 'skipped') {
      // Skipped preserves streak without incrementing
    } else if (scheduled) {
      break;
    }
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/**
 * Never Miss Twice detector: returns true if the habit's most recent scheduled day
 * before `dateKey` was neither completed nor skipped (and habit existed then).
 */
export function isMissedPreviousScheduledDay(habit, getLogFn, dateKey = getTodayKey()) {
  if (!habit) return false;
  const createdKey = (habit.createdAt || '').slice(0, 10);
  let cursor = addDays(dateKey, -1);
  for (let i = 0; i < 14; i++) {
    if (createdKey && cursor < createdKey) return false;
    if (isHabitScheduledOn(habit, cursor)) {
      const log = getLogFn(habit.id, cursor);
      return !(log && (log.status === 'done' || log.status === 'skipped'));
    }
    cursor = addDays(cursor, -1);
  }
  return false;
}

export function computeHabitCompletionRate(habit, getLogFn, days = 14, endDateKey = getTodayKey()) {
  let scheduledCount = 0;
  let doneCount = 0;
  for (let i = 0; i < days; i++) {
    const key = addDays(endDateKey, -i);
    const scheduled = isHabitScheduledOn(habit, key);
    const log = getLogFn(habit.id, key);
    if (scheduled) scheduledCount++;
    if (log && log.status === 'done') {
      doneCount++;
      if (!scheduled) scheduledCount++;
    }
  }
  if (scheduledCount === 0) return 0;
  return Math.min(100, Math.round((doneCount / scheduledCount) * 100));
}

function summarizeWeek(habits, getLogFn, weekDates) {
  const todayKey = getTodayKey();
  const activeHabits = habits.filter((h) => !h.archived);

  let totalScheduled = 0;
  let totalDone = 0;
  const days = [];

  for (const dateKey of weekDates) {
    let dayScheduled = 0;
    let dayDone = 0;
    const isFuture = dateKey > todayKey;

    for (const habit of activeHabits) {
      const scheduled = isHabitScheduledOn(habit, dateKey);
      const log = getLogFn(habit.id, dateKey);
      const done = Boolean(log && log.status === 'done');

      if (scheduled) dayScheduled++;
      if (done) {
        dayDone++;
        if (!scheduled) dayScheduled++;
      }
    }

    if (!isFuture) {
      totalScheduled += dayScheduled;
      totalDone += dayDone;
    } else if (dayDone > 0) {
      totalScheduled += dayScheduled;
      totalDone += dayDone;
    }

    const pct = dayScheduled > 0 ? Math.min(100, Math.round((dayDone / dayScheduled) * 100)) : 0;
    const dObj = new Date(`${dateKey}T12:00:00`);
    days.push({
      dateKey,
      dayShort: DAY_SHORT_ID[dObj.getDay()],
      dayFull: DAY_FULL_ID[dObj.getDay()],
      dateLabel: formatShortDateID(dateKey),
      done: dayDone,
      scheduled: dayScheduled,
      pct,
      isToday: dateKey === todayKey,
      isFuture,
    });
  }

  const rate = totalScheduled > 0 ? Math.round((totalDone / totalScheduled) * 100) : 0;

  const breakdown = activeHabits.map((habit) => {
    let scheduled = 0;
    let done = 0;
    for (const dateKey of weekDates) {
      const isFuture = dateKey > todayKey;
      const log = getLogFn(habit.id, dateKey);
      const isDone = Boolean(log && log.status === 'done');
      const isSched = isHabitScheduledOn(habit, dateKey);
      if (!isFuture && isSched) scheduled++;
      if (isDone) {
        done++;
        if (isFuture || !isSched) scheduled++;
      }
    }
    const habitRate = scheduled > 0 ? Math.min(100, Math.round((done / scheduled) * 100)) : 0;
    const streak = computeHabitStreak(habit, getLogFn);
    return {
      habit,
      done,
      scheduled,
      rate: habitRate,
      streak,
    };
  }).sort((a, b) => b.rate - a.rate || b.done - a.done);

  return {
    weekDates,
    days,
    totalDone,
    totalScheduled,
    rate,
    breakdown,
  };
}

export function buildWeeklyAnalytics(habits, getLogFn, weekOffset = 0) {
  const todayKey = getTodayKey();
  const anchor = addDays(todayKey, weekOffset * 7);
  const weekDates = getWeekDatesMonSun(anchor);
  const prevWeekDates = weekDates.map((d) => addDays(d, -7));

  const current = summarizeWeek(habits, getLogFn, weekDates);
  const previous = summarizeWeek(habits, getLogFn, prevWeekDates);

  const rateDelta = current.rate - previous.rate;
  const doneDelta = current.totalDone - previous.totalDone;

  // Best active streak across all habits
  let bestStreak = 0;
  let bestStreakHabitName = 'Belum ada';
  for (const item of current.breakdown) {
    if (item.streak > bestStreak) {
      bestStreak = item.streak;
      bestStreakHabitName = item.habit.name;
    }
  }

  // Generate smart Indonesian auto-insights
  const insights = [];

  if (current.breakdown.length === 0) {
    insights.push({
      icon: 'lightbulb',
      tone: 'accent',
      html: 'Tambahkan habit pertamamu agar <strong>RutinKu</strong> bisa membaca pola konsistensi mingguanmu.',
    });
  } else {
    // 1. Trend comparison vs previous week
    if (previous.totalDone === 0 && current.totalDone > 0) {
      insights.push({
        icon: 'trending-up',
        tone: 'accent',
        html: `Awal yang solid! Kamu sudah menyelesaikan <strong>${current.totalDone} sesi habit</strong> (${current.rate}%) pada minggu ini.`,
      });
    } else if (rateDelta >= 8) {
      insights.push({
        icon: 'trending-up',
        tone: 'accent',
        html: `Performa <strong>naik +${rateDelta}%</strong> dibanding minggu lalu (${previous.rate}% → ${current.rate}%). Pertahankan ritme ini!`,
      });
    } else if (rateDelta <= -8) {
      insights.push({
        icon: 'lightbulb',
        tone: 'warm',
        html: `Tingkat penyelesaian turun <strong>${Math.abs(rateDelta)}%</strong> dari minggu lalu. Coba fokus pada 1–2 habit inti terlebih dahulu besok.`,
      });
    } else {
      insights.push({
        icon: 'trending-up',
        tone: 'accent',
        html: `Konsistensimu stabil di <strong>${current.rate}%</strong> (${rateDelta >= 0 ? `+${rateDelta}` : rateDelta}% dibanding minggu lalu).`,
      });
    }

    // 2. Strongest day of the week
    const nonFutureDays = current.days.filter((d) => !d.isFuture && d.scheduled > 0);
    const bestDay = nonFutureDays.reduce((best, cur) => (!best || cur.pct > best.pct || (cur.pct === best.pct && cur.done > best.done) ? cur : best), null);
    if (bestDay && bestDay.done > 0) {
      insights.push({
        icon: 'award',
        tone: 'accent',
        html: `Hari terkuatmu adalah <strong>${bestDay.dayFull}</strong> dengan <strong>${bestDay.pct}%</strong> habit selesai (${bestDay.done}/${bestDay.scheduled}).`,
      });
    }

    // 3. Strongest vs needs-attention habit
    const topHabit = current.breakdown[0];
    const bottomHabit = current.breakdown[current.breakdown.length - 1];
    if (topHabit && bottomHabit && topHabit.habit.id !== bottomHabit.habit.id && topHabit.done > 0) {
      if (bottomHabit.rate < 60) {
        insights.push({
          icon: 'flame',
          tone: 'warm',
          html: `<strong>${topHabit.habit.name}</strong> paling konsisten (${topHabit.rate}%), sementara <strong>${bottomHabit.habit.name}</strong> (${bottomHabit.rate}%) bisa jadi fokus berikutnya.`,
        });
      } else {
        insights.push({
          icon: 'flame',
          tone: 'accent',
          html: `Semua habitmu terjaga dengan baik! <strong>${topHabit.habit.name}</strong> memimpin di angka <strong>${topHabit.rate}%</strong>.`,
        });
      }
    }
  }

  return {
    weekOffset,
    weekDates,
    kpis: {
      rate: current.rate,
      rateDelta,
      totalDone: current.totalDone,
      totalScheduled: current.totalScheduled,
      doneDelta,
      bestStreak,
      bestStreakHabitName,
    },
    days: current.days,
    insights,
    breakdown: current.breakdown,
  };
}
