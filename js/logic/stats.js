// logic/stats.js — Pure calculations over logged sets: which sets count, volume, top set.
// Only completed working sets count (warm-ups may be added later via set.type).
// Step 6 will add PRs and estimated 1RM here.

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
