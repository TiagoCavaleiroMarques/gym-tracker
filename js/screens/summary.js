// screens/summary.js — Workout summary (#/summary/<id>), shown after finishing a workout:
// duration, exercises, sets, total volume, and what you did per exercise.
// (New-PR badges are added in step 6.)

import { get, getAll } from '../db.js';
import { el, kg, formatDateTime, plural } from '../ui.js';
import { replace } from '../nav.js';
import { workingSets, entryVolume, sessionVolume, sessionSetCount } from '../logic/stats.js';
import { formatDuration } from './session.js';

export function formatVolume(v) {
  return `${Math.round(v).toLocaleString('en-GB')} kg`;
}

export async function render(container, [id]) {
  const [session, exerciseList] = await Promise.all([get('sessions', id), getAll('exercises')]);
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
    el('div', { class: 'list' }, session.entries.map((entry) => {
      const sets = workingSets(entry);
      return el('div', { class: 'card summary-entry' },
        el('div', { class: 'list-item-title' }, exercises.get(entry.exerciseId)?.name || 'Unknown exercise'),
        el('div', { class: 'muted small' }, `${plural(sets.length, 'set')} · ${formatVolume(entryVolume(entry))}`),
        el('div', { class: 'summary-sets' }, sets.map((s) => `${kg(s.weightKg)} × ${s.reps}`).join('   ')));
    })),
    el('div', { class: 'action-bar' },
      el('button', { class: 'btn btn-primary btn-block', onclick: () => replace('#/workout') }, 'Done')));
}
