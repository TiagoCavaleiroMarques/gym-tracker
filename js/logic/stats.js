// logic/stats.js — Pure calculations over logged sets: which sets count, volume, top set.
// Only completed working sets count (warm-ups may be added later via set.type).
// Also: estimated 1RM (Epley), personal records and chart series per exercise.

export function workingSets(entry) {
  return (entry?.sets || []).filter((s) => s.type === 'working' && s.completedAt);
}

// Volume = Σ weight × reps over completed working sets.
export function entryVolume(entry) {
  return workingSets(entry).reduce((sum, s) => sum + (s.weightKg || 0) * (s.reps || 0), 0);
}

export function sessionVolume(session) {
  return (session?.entries || []).reduce((sum, e) => sum + entryVolume(e), 0);
}

export function sessionSetCount(session) {
  return (session?.entries || []).reduce((n, e) => n + workingSets(e).length, 0);
}

// Heaviest set; ties broken by more reps.
export function topSet(sets) {
  let best = null;
  for (const s of sets) {
    if (!best || s.weightKg > best.weightKg || (s.weightKg === best.weightKg && s.reps > best.reps)) best = s;
  }
  return best;
}

// ---------- estimated 1RM and personal records ----------

// Sets with more reps than this don't count for e1RM records (the estimate gets unreliable).
export const E1RM_MAX_REPS = 12;

// Epley: weight × (1 + reps / 30); a single equals its weight.
export function e1rm(set) {
  if (!set.weightKg || !set.reps) return 0;
  return set.reps === 1 ? set.weightKg : set.weightKg * (1 + set.reps / 30);
}

const PR_LABELS = { weight: 'Heaviest weight', e1rm: 'Best e1RM', reps: 'Most reps at this weight' };
export function prLabel(kind) { return PR_LABELS[kind] || kind; }

// Which records does `set` beat, compared to `prior` (all earlier sets of the same exercise)?
// Returns a list of 'weight' | 'e1rm' | 'reps'. The very first time you do an exercise
// nothing counts as a record (there's nothing to beat yet).
export function setPRs(set, prior) {
  if (!prior.length || !set.reps) return [];
  const kinds = [];
  const w = set.weightKg || 0;
  if (w > 0 && w > Math.max(...prior.map((p) => p.weightKg || 0))) kinds.push('weight');
  if (w > 0 && set.reps <= E1RM_MAX_REPS) {
    const best = Math.max(0, ...prior.filter((p) => p.reps <= E1RM_MAX_REPS).map(e1rm));
    if (e1rm(set) > best + 1e-9) kinds.push('e1rm');
  }
  const same = prior.filter((p) => (p.weightKg || 0) === w);
  if (same.length && set.reps > Math.max(...same.map((p) => p.reps))) kinds.push('reps');
  return kinds;
}

// All completed working sets of one exercise in finished sessions that started before `beforeIso`
// (or all of them), oldest first.
export function priorSets(sessions, exerciseId, beforeIso = null, excludeSessionId = null) {
  const out = [];
  for (const s of sessions) {
    if (!s.endedAt || s.id === excludeSessionId) continue;
    if (beforeIso && s.startedAt >= beforeIso) continue;
    for (const e of s.entries || []) if (e.exerciseId === exerciseId) out.push(...workingSets(e));
  }
  return out;
}

// New records set in one session, compared to everything before it.
// Returns [{ exerciseId, kinds: ['weight', ...], sets: { weight: set, e1rm: set, reps: set } }].
export function sessionPRs(session, allSessions) {
  const result = [];
  const byExercise = new Map();
  for (const e of session.entries || []) {
    if (!byExercise.has(e.exerciseId)) byExercise.set(e.exerciseId, []);
    byExercise.get(e.exerciseId).push(...workingSets(e));
  }
  for (const [exerciseId, sets] of byExercise) {
    const prior = priorSets(allSessions, exerciseId, session.startedAt, session.id);
    const found = {};
    const ordered = [...sets].sort((a, b) => (a.completedAt || '').localeCompare(b.completedAt || ''));
    const seen = [...prior];
    for (const s of ordered) {
      for (const k of setPRs(s, seen)) found[k] = s;
      seen.push(s);
    }
    // Only keep the records still standing at the end of the session.
    const kinds = Object.keys(found).filter((k) => setPRs(found[k], prior).includes(k));
    if (kinds.length) result.push({ exerciseId, kinds, sets: found });
  }
  return result;
}

// Current records for one exercise across all finished sessions.
// { heaviest: { set, date }, bestE1rm: { set, value, date }, repsByWeight: [{ weightKg, reps, date }] (heaviest first) }
export function exerciseRecords(sessions, exerciseId) {
  let heaviest = null;
  let bestE1rm = null;
  const byWeight = new Map();
  const finished = sessions.filter((s) => s.endedAt).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  for (const s of finished) {
    for (const e of s.entries || []) {
      if (e.exerciseId !== exerciseId) continue;
      for (const set of workingSets(e)) {
        const date = s.startedAt;
        if (!heaviest || set.weightKg > heaviest.set.weightKg || (set.weightKg === heaviest.set.weightKg && set.reps > heaviest.set.reps)) heaviest = { set, date };
        if (set.weightKg > 0 && set.reps <= E1RM_MAX_REPS) {
          const v = e1rm(set);
          if (!bestE1rm || v > bestE1rm.value) bestE1rm = { set, value: v, date };
        }
        const w = set.weightKg || 0;
        const cur = byWeight.get(w);
        if (!cur || set.reps > cur.reps) byWeight.set(w, { weightKg: w, reps: set.reps, date });
      }
    }
  }
  const repsByWeight = [...byWeight.values()].sort((a, b) => b.weightKg - a.weightKg);
  return { heaviest, bestE1rm, repsByWeight };
}

// One point per finished session for charts, oldest first:
// { date, sessionId, topWeight, topReps, e1rm, volume }
export function exerciseSeries(sessions, exerciseId) {
  const out = [];
  const finished = sessions.filter((s) => s.endedAt).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  for (const s of finished) {
    const sets = [];
    for (const e of s.entries || []) if (e.exerciseId === exerciseId) sets.push(...workingSets(e));
    if (!sets.length) continue;
    const top = topSet(sets);
    const eligible = sets.filter((x) => x.reps <= E1RM_MAX_REPS);
    out.push({
      date: s.startedAt,
      sessionId: s.id,
      topWeight: top.weightKg,
      topReps: top.reps,
      e1rm: eligible.length ? Math.max(...eligible.map(e1rm)) : null,
      volume: sets.reduce((n, x) => n + (x.weightKg || 0) * (x.reps || 0), 0),
    });
  }
  return out;
}
