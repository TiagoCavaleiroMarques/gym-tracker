// screens/summary.js — Workout summary (#/summary/<id>), shown after finishing a workout:
// duration, exercises, sets, total volume, and what you did per exercise.
// New personal records from this workout are listed at the top.

import { get, getAll } from '../db.js';
import { el, kg, formatDateTime, plural, setText } from '../ui.js';
import { replace } from '../nav.js';
import { workingSets, entryVolume, sessionVolume, sessionSetCount, sessionPRs, prLabel } from '../logic/stats.js';
import { formatDuration } from './session.js';

export function formatVolume(v) {
  return `${Math.round(v).toLocaleString('en-GB')} kg`;
}

export async function render(container, [id]) {
  const [session, exerciseList, allSessions] = await Promise.all([get('sessions', id), getAll('exercises'), getAll('sessions')]);
  const exercises = new Map(exerciseList.map((e) => [e.id, e]));

  if (!session) {
    container.append(el('div', { class: 'card' }, el('p', {}, 'This workout doesn’t exist.')));
    return;
  }

  const duration = session.endedAt ? new Date(session.endedAt) - new Date(session.startedAt) : 0;
  const stat = (label, value) => el('div', { class: 'stat' }, el('div', { class: 'stat-value' }, value), el('div', { class: 'muted small' }, label));

  container.append(
    el('header', { class: 'screen-header' },
      el('h1', {}, 'Workout done 💪'),
      el('p', { class: 'muted' }, `${session.templateName || 'Workout'} · ${formatDateTime(session.startedAt)}`)),
    el('div', { class: 'stat-grid' },
      stat('Duration', formatDuration(duration)),
      stat('Exercises', String(session.entries.length)),
      stat('Sets', String(sessionSetCount(session))),
      stat('Volume', formatVolume(sessionVolume(session)))),
    prCard(sessionPRs(session, allSessions), exercises),
    el('div', { class: 'list' }, session.entries.map((entry) => {
      const sets = workingSets(entry);
      return el('div', { class: 'card summary-entry' },
        el('div', { class: 'list-item-title' }, exercises.get(entry.exerciseId)?.name || 'Unknown exercise'),
        el('div', { class: 'muted small' }, `${plural(sets.length, 'set')} · ${formatVolume(entryVolume(entry))}`),
        el('div', { class: 'summary-sets' }, sets.map((s) => `${kg(s.weightKg)} × ${s.reps}`).join(' · ')));
    })),
    el('div', { class: 'action-bar' },
      el('button', { class: 'btn btn-primary btn-block', onclick: () => replace('#/workout') }, 'Done')));
}

// "New records" card for a finished workout (or nothing if there are none).
export function prCard(prs, exercises) {
  if (!prs.length) return null;
  return el('section', { class: 'card pr-card' },
    el('h2', {}, `🏆 ${prs.length === 1 ? 'New record' : 'New records'}`),
    prs.map((r) => el('div', { class: 'pr-row' },
      el('div', {},
        el('div', {}, exercises.get(r.exerciseId)?.name || 'Exercise'),
        el('div', { class: 'muted small' }, r.kinds.map(prLabel).join(' · '))),
      el('div', { class: 'pr-value-small' }, setText(r.sets[r.kinds[0]])))));
}
