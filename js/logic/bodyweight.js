// logic/bodyweight.js — Pure helpers for the body weight log: sorting, a smoothed trend
// (so one heavy or light morning doesn't mislead) and when the next weigh-in is due.

export const WEIGH_IN_EVERY_DAYS = 7;
export const PHOTO_EVERY_DAYS = 28;
// How quickly the trend follows new readings: about two thirds of the way after this many days.
const TREND_DAYS = 10;

const dayMs = 86400000;
export const dateToMs = (yyyyMmDd) => Date.parse(yyyyMmDd + 'T12:00:00');

export function sortByDate(entries) {
  return [...entries].sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || '').localeCompare(b.createdAt || ''));
}

// Exponentially smoothed trend, aware of the gaps between readings.
// Returns [{ date, weightKg, trendKg }] oldest first.
export function withTrend(entries) {
  let trend = null;
  let lastMs = null;
  return sortByDate(entries).map((e) => {
    const ms = dateToMs(e.date);
    if (trend == null) trend = e.weightKg;
    else {
      const days = Math.max(0, (ms - lastMs) / dayMs);
      const alpha = 1 - Math.exp(-Math.max(days, 1) / TREND_DAYS);
      trend += alpha * (e.weightKg - trend);
    }
    lastMs = ms;
    return { ...e, trendKg: Math.round(trend * 100) / 100 };
  });
}

// Trend change over the last `days` days (null if there isn't a reading that old).
export function trendChange(points, days = 28) {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  const cutoff = dateToMs(last.date) - days * dayMs;
  const older = [...points].reverse().find((p) => dateToMs(p.date) <= cutoff);
  if (!older) return null;
  return Math.round((last.trendKg - older.trendKg) * 10) / 10;
}

// Whole days since a 'YYYY-MM-DD' date (or null).
export function daysSince(yyyyMmDd, now = new Date()) {
  if (!yyyyMmDd) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  return Math.round((today - Date.UTC(y, m - 1, d)) / dayMs);
}

export function parseBodyweight(text) {
  const n = parseFloat(String(text).replace(',', '.'));
  if (!Number.isFinite(n) || n < 20 || n > 400) return null;
  return Math.round(n * 10) / 10;
}
