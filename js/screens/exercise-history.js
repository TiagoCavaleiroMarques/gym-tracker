// screens/exercise-history.js — Every past workout's sets for one exercise
// (#/exercise-history/<exerciseId>), newest first. Tap a workout to open it.

import { get, getAll } from '../db.js';
import { el, subHeader, kg, plural, formatDate } from '../ui.js';
import { back, go } from '../nav.js';
import { topSet, entryVolume } from '../logic/stats.js';
import { exerciseSessions } from '../logic/history.js';
import { formatVolume } from './summary.js';

export async function render(container, [exerciseId]) {
  const [exercise, sessions] = await Promise.all([get('exercises', exerciseId), getAll('sessions')]);
  const rows = exerciseSessions(sessions, exerciseId);
  const name = exercise?.name || 'Exercise';

  container.append(subHeader(name, () => back('#/history')));

  if (!rows.length) {
    container.append(el('div', { class: 'card empty' },
      el('p', {}, 'No history for this exercise yet.'),
      el('p', { class: 'muted small' }, 'Sets you log in a finished workout show up here.')));
    return;
  }

  container.append(
    el('p', { class: 'muted' }, `${plural(rows.length, 'workout')} · first ${formatDate(rows[rows.length - 1].session.startedAt)}`),
    el('button', { class: 'btn btn-plain btn-block history-link', onclick: () => go('#/exercise-progress/' + encodeURIComponent(exerciseId)) }, 'Charts and records'),
    el('div', { class: 'list' }, rows.map(({ session, entry, sets }) => {
      const top = topSet(sets);
      return el('button', {
        class: 'card summary-entry card-link',
        onclick: () => go('#/history/' + encodeURIComponent(session.id)),
      },
      el('div', { class: 'list-item-title' },
        formatDate(session.startedAt),
        el('span', { class: 'muted small' }, session.templateName || 'Workout'),
        el('span', { class: 'chevron chevron-end', 'aria-hidden': 'true' }, '›')),
      el('div', { class: 'summary-sets' }, sets.map((s) => `${kg(s.weightKg)} × ${s.reps}`).join(' · ')),
      el('div', { class: 'muted small' }, `Top set ${kg(top.weightKg)} kg × ${top.reps} · ${formatVolume(entryVolume(entry))}`));
    })));
}
