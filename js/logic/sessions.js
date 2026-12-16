// logic/sessions.js — Creating and closing workout sessions.
// A session in progress has endedAt = null and is saved after every tap.
// Entries also keep a snapshot of the plan they were started with:
//   entry.target = { sets, repMin, repMax, incrementKg, restSec }
// Planned sets that were never completed are dropped when the workout is finished.

import { getAll, get, put, remove, newId, getSettings } from '../db.js';
import { lastPerformance, prefillSets, progressionHint } from './progression.js';
import { workingSets } from './stats.js';
import { TEMPLATE_ROW_DEFAULTS } from '../constants.js';

export async function getActiveSession() {
  const all = await getAll('sessions');
  return all.filter((s) => !s.endedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] || null;
}

// Default plan for an exercise added outside a template.
export function defaultTarget(exercise, settings) {
  return {
    sets: TEMPLATE_ROW_DEFAULTS.targetSets,
    repMin: TEMPLATE_ROW_DEFAULTS.repMin,
    repMax: TEMPLATE_ROW_DEFAULTS.repMax,
    incrementKg: exercise?.defaultIncrementKg ?? 2.5,
    restSec: settings.defaultRestSec,
  };
}

// Builds a session entry with sets prefilled from the last time, following the
// progression hint (e.g. +2.5 kg when every set reached the top of the rep range).
// If setCount isn't given: last time's number of sets, or the target.
export function buildEntry(exercise, target, history, setCount) {
  const last = lastPerformance(history, exercise.id);
  const hint = progressionHint(history, exercise.id, target, exercise);
  const count = setCount ?? (last ? last.sets.length : target.sets);
  return { exerciseId: exercise.id, position: 0, target, sets: prefillSets(last, count, exercise, hint) };
}

// template = a template record, or null for an empty workout.
// If a workout is already in progress, that one is returned instead (never two at once).
export async function startSession(template) {
  const active = await getActiveSession();
  if (active) return active;
  const [exerciseList, history, settings] = await Promise.all([getAll('exercises'), getAll('sessions'), getSettings()]);
  const exercises = new Map(exerciseList.map((e) => [e.id, e]));
  const entries = [];
  for (const row of template?.exercises || []) {
    const ex = exercises.get(row.exerciseId);
    if (!ex) continue;
    const target = {
      sets: row.targetSets, repMin: row.repMin, repMax: row.repMax,
      incrementKg: row.incrementKg, restSec: row.restSec,
    };
    entries.push(buildEntry(ex, target, history, row.targetSets));
  }
  entries.forEach((e, i) => { e.position = i; });
  const session = {
    id: newId(),
    templateId: template?.id ?? null,
    templateName: template?.name ?? 'Workout',
    startedAt: new Date().toISOString(),
    endedAt: null,
    notes: '',
    entries,
  };
  await put('sessions', session);
  return session;
}

// Closes a session: keeps only completed sets and exercises that have some.
export async function finishSession(session) {
  const latest = (await get('sessions', session.id)) || session;
  const finished = {
    ...latest,
    endedAt: new Date().toISOString(),
    entries: latest.entries
      .map((e) => ({ ...e, sets: e.sets.filter((s) => s.completedAt) }))
      .filter((e) => e.sets.length)
      .map((e, i) => { const { skipped, ...rest } = e; return { ...rest, position: i }; }),
  };
  await put('sessions', finished);
  return finished;
}

export async function discardSession(id) {
  await remove('sessions', id);
}

export function countSets(session) {
  let done = 0;
  let pending = 0;
  for (const e of session.entries) {
    done += workingSets(e).length;
    if (!e.skipped) pending += e.sets.filter((s) => !s.completedAt).length;
  }
  return { done, pending };
}
