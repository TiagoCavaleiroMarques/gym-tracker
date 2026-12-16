// logic/progression.js — Pure functions for double progression: what to suggest and prefill
// for an exercise, based on the most recent finished sessions that contain it.
//   All sets reached the top of the rep range → add weight, aim for the bottom of the range.
//   Inside the range                           → same weight, try for +1 rep.
//   Below the range in each of the last 2      → consider dropping weight.
//   Bodyweight (0 kg)                          → progress by reps only.
//   No history                                 → no hint, empty prefill.
// Hints are suggestions only: every prefilled number can be changed before ticking a set.

import { workingSets } from './stats.js';
import { kg } from '../ui.js';

// Finished sessions containing completed working sets of this exercise, newest first.
// Returns [{ session, entry, sets }] (at most `limit`).
export function recentPerformances(sessions, exerciseId, { excludeSessionId = null, limit = Infinity } = {}) {
  const out = [];
  const finished = sessions
    .filter((s) => s.endedAt && s.id !== excludeSessionId)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  for (const session of finished) {
    for (const entry of session.entries || []) {
      if (entry.exerciseId !== exerciseId) continue;
      const sets = workingSets(entry);
      if (sets.length) { out.push({ session, entry, sets }); break; }
    }
    if (out.length >= limit) break;
  }
  return out;
}

// Most recent finished session containing this exercise: { session, entry, sets } or null.
export function lastPerformance(sessions, exerciseId, excludeSessionId = null) {
  return recentPerformances(sessions, exerciseId, { excludeSessionId, limit: 1 })[0] || null;
}

// The rep range and increment to judge against: today's plan, else the plan stored with
// last time's entry, else the exercise's defaults.
function rangeFor(target, last, exercise) {
  const t = target || last?.entry?.target || {};
  return {
    repMin: t.repMin ?? 8,
    repMax: t.repMax ?? 12,
    incrementKg: t.incrementKg || exercise?.defaultIncrementKg || 2.5,
  };
}

const isBodyweight = (sets, exercise) => exercise?.equipment === 'bodyweight' || sets.every((s) => !s.weightKg);

// The suggestion for today. Returns null (no history) or
// { kind: 'add' | 'same' | 'drop' | 'reps', text, incrementKg, repMin, repMax }.
export function progressionHint(history, exerciseId, target, exercise, excludeSessionId = null) {
  const recent = recentPerformances(history, exerciseId, { excludeSessionId, limit: 2 });
  if (!recent.length) return null;
  const [last, before] = recent;
  const { repMin, repMax, incrementKg } = rangeFor(target, last, exercise);
  const base = { incrementKg, repMin, repMax };
  const below = (p) => p.sets.some((s) => s.reps < repMin);
  const allTop = last.sets.every((s) => s.reps >= repMax);

  if (isBodyweight(last.sets, exercise)) {
    return { ...base, kind: 'reps', text: allTop ? `Top of the range — try +1 rep (or add weight)` : 'Try for +1 rep' };
  }
  if (before && below(last) && below(before)) {
    return { ...base, kind: 'drop', text: `Consider dropping ${kg(incrementKg)} kg` };
  }
  if (allTop) {
    return { ...base, kind: 'add', text: `↑ Add ${kg(incrementKg)} kg — aim for ${repMin} reps` };
  }
  return { ...base, kind: 'same', text: 'Same weight — try for +1 rep' };
}

// Planned (not yet done) sets for today, following the hint:
//   add  → last weights + increment, reps = repMin
//   same / reps → same weights, last reps + 1 (up to repMax; bodyweight can go past it)
//   drop → same weights and reps as last time (dropping is your call)
// More sets today than last time repeat the last one. No history: empty (bodyweight 0 kg).
export function prefillSets(last, count, exercise, hint = null) {
  const sets = [];
  for (let i = 0; i < count; i++) {
    const src = last ? last.sets[Math.min(i, last.sets.length - 1)] : null;
    let weightKg = src ? src.weightKg : (exercise?.equipment === 'bodyweight' ? 0 : null);
    let reps = src ? src.reps : null;
    if (src && hint) {
      if (hint.kind === 'add') {
        weightKg = Math.round((src.weightKg + hint.incrementKg) * 2) / 2;
        reps = hint.repMin;
      } else if (hint.kind === 'same') {
        reps = Math.min(hint.repMax, src.reps + 1);
      } else if (hint.kind === 'reps') {
        reps = src.reps + 1;
      }
    }
    sets.push({ weightKg, reps, type: 'working', completedAt: null });
  }
  return sets;
}
