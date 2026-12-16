// logic/history.js — Pure helpers for looking back at past workouts.

import { workingSets } from './stats.js';

// Every finished session that has completed working sets of this exercise, newest first.
// Returns [{ session, entry, sets }]. If the exercise appears twice in one session, both count.
export function exerciseSessions(sessions, exerciseId) {
  const out = [];
  const finished = sessions
    .filter((s) => s.endedAt)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  for (const session of finished) {
    for (const entry of session.entries || []) {
      if (entry.exerciseId !== exerciseId) continue;
      const sets = workingSets(entry);
      if (sets.length) out.push({ session, entry, sets });
    }
  }
  return out;
}

// Cleans up a past session after editing: drops exercises with no sets left and
// renumbers positions. Sets themselves are kept exactly as edited.
export function tidyEditedSession(session) {
  const entries = session.entries
    .filter((e) => e.sets.length)
    .map((e, i) => ({ ...e, position: i }));
  return { ...session, entries };
}

// Sets that can't be saved as logged: missing weight, or no reps.
export function incompleteSets(session) {
  let n = 0;
  for (const e of session.entries) {
    for (const s of e.sets) if (s.weightKg == null || !s.reps) n++;
  }
  return n;
}
