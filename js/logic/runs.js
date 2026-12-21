// logic/runs.js — Pure running maths: best efforts (fastest 1K / 5K / 10K, also inside a
// longer run), formatting times and paces, and PRs across all runs.

import { localDateStamp } from '../ui.js';

export const DISTANCES = [
  { key: '1000', m: 1000, label: '1K' },
  { key: '5000', m: 5000, label: '5K' },
  { key: '10000', m: 10000, label: '10K' },
];

// Fastest time over each distance from a GPS track.
// track: [{ t: seconds, d: metres from start }] in time order (distance never decreasing).
// Uses the start point found by interpolating between samples. Returns { '1000': sec, ... }.
export function effortsFromTrack(track) {
  const out = {};
  if (track.length < 2) return out;
  for (const { key, m } of DISTANCES) {
    if (track[track.length - 1].d - track[0].d < m) continue;
    let best = Infinity;
    let i = 0;
    for (let j = 1; j < track.length; j++) {
      const startD = track[j].d - m;
      if (startD < track[0].d) continue;
      while (i + 1 < j && track[i + 1].d <= startD) i++;
      const a = track[i];
      const b = track[i + 1];
      const span = b.d - a.d;
      const startT = span > 0 ? a.t + ((startD - a.d) / span) * (b.t - a.t) : a.t;
      const time = track[j].t - startT;
      if (time > 0 && time < best) best = time;
    }
    if (Number.isFinite(best)) out[key] = Math.round(best);
  }
  return out;
}

// Without a track: the whole run at its average pace. There is always a stretch at least
// that fast, so this never overstates your speed (it can understate it).
export function effortsFromTotals(distanceM, durationSec) {
  const out = {};
  if (!distanceM || !durationSec) return out;
  for (const { key, m } of DISTANCES) if (distanceM >= m) out[key] = Math.round((durationSec * m) / distanceM);
  return out;
}

// Current record for each distance: { '5000': { sec, date, run } }  (run = null when typed in by hand).
// manual = records you typed in: { '5000': { sec, date: 'YYYY-MM-DD' } }. A typed-in record means
// "this was my best up to that day", so it replaces runs up to and including that date (which also
// fixes a wrong GPS time), and any faster run after it takes over automatically.
export function runPRs(runs, manual = {}) {
  const out = {};
  for (const { key } of DISTANCES) {
    const typed = manual[key];
    if (typed) out[key] = { sec: typed.sec, date: typed.date + 'T12:00:00', run: null };
    for (const run of runs) {
      const sec = run.bestEfforts?.[key];
      if (!sec || (typed && localDateStamp(new Date(run.startedAt)) <= typed.date)) continue;
      if (!out[key] || sec < out[key].sec) out[key] = { sec, date: run.startedAt, run };
    }
  }
  return out;
}

// Which distances does `run` set a new record for, compared with the records before it?
export function newRunPRs(run, runs, manual = {}) {
  const day = localDateStamp(new Date(run.startedAt));
  const prs = runPRs(runs.filter((r) => r.id !== run.id && r.startedAt < run.startedAt), manual);
  return DISTANCES.filter(({ key }) => {
    const sec = run.bestEfforts?.[key];
    if (!sec || (manual[key] && day <= manual[key].date)) return false;
    return !prs[key] || sec < prs[key].sec;
  }).map((d) => d.label);
}

// Is this run's time for a distance just its average pace (not GPS, not typed in)?
export function isAverageEffort(run, key) {
  if (run.effortsFrom === 'gps') return false;
  return run.effortsFrom !== 'manual' || run.bestEfforts[key] === effortsFromTotals(run.distanceM, run.durationSec)[key];
}

// 1:23:45 or 23:45
export function formatTime(sec) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

// seconds per km → "5:12 /km"
export function formatPace(secPerKm, unit = true) {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) return '—';
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}${unit ? ' /km' : ''}`;
}

export const paceOf = (run) => (run.distanceM ? run.durationSec / (run.distanceM / 1000) : null);

export function formatKm(m) {
  return `${(m / 1000).toFixed(m >= 100000 ? 0 : 2)} km`;
}

// "25:30", "1:02:03" or "25" (minutes) → seconds, or null.
export function parseDuration(text) {
  const parts = String(text).trim().split(':').map((p) => p.trim());
  if (!parts.length || parts.some((p) => p === '' || !/^\d+(\.\d+)?$/.test(p))) return null;
  const nums = parts.map(Number);
  let sec;
  if (nums.length === 1) sec = nums[0] * 60;
  else if (nums.length === 2) sec = nums[0] * 60 + nums[1];
  else if (nums.length === 3) sec = nums[0] * 3600 + nums[1] * 60 + nums[2];
  else return null;
  return sec > 0 ? Math.round(sec) : null;
}

// Distance between two GPS points in metres (haversine).
export function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371008.8;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Track from GPS points [{ t, lat, lon }] (t in seconds): cumulative distance over time.
export function trackFromPoints(points) {
  const track = [];
  let d = 0;
  let prev = null;
  for (const p of points) {
    if (!Number.isFinite(p.t) || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    if (prev) {
      if (p.t < prev.t) continue;
      d += haversine(prev.lat, prev.lon, p.lat, p.lon);
    }
    track.push({ t: p.t, d });
    prev = p;
  }
  return track;
}
