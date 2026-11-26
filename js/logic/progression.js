// logic/progression.js — Pure functions deciding what to prefill for an exercise,
// based on the most recent finished session that contains it.
// Step 3: prefill = last session's weight and reps, set by set.
// Step 4 will add the double-progression hints (add weight / add a rep / drop weight).

import { workingSets } from './stats.js';

// Most recent finished session containing completed working sets of this exercise.
// Returns { session, sets } or null. `sessions` = any list of sessions.
export function lastPerformance(sessions, exerciseId, excludeSessionId = null) {
  const finished = sessions
    .filter((s) => s.endedAt && s.id !== excludeSessionId)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  for (const session of finished) {
    for (const entry of session.entries || []) {
      if (entry.exerciseId !== exerciseId) continue;
      const sets = workingSets(entry);
      if (sets.length) return { session, sets };
    }
  }
  return null;
}

// Planned (not yet done) sets for today. With history: copy last time's sets in order,
// repeating the last one if today has more sets. Without history: empty weight and reps
// (bodyweight exercises start at 0 kg extra weight).
export function prefillSets(last, count, exercise) {
  const sets = [];
  for (let i = 0; i < count; i++) {
    const src = last ? last.sets[Math.min(i, last.sets.length - 1)] : null;
    sets.push({
      weightKg: src ? src.weightKg : (exercise?.equipment === 'bodyweight' ? 0 : null),
      reps: src ? src.reps : null,
      type: 'working',
      completedAt: null,
    });
  }
  return sets;
}
