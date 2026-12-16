// screens/history.js — The History tab (#/history). Two views:
//   Workouts: every finished workout, newest first, grouped by month. Tap one to view or edit it.
//   Exercises: every exercise you've logged, with how often and when last. Tap one for its history.

import { getAll } from '../db.js';
import { el, chips, plural, formatDate } from '../ui.js';
import { go } from '../nav.js';
import { sessionVolume, sessionSetCount } from '../logic/stats.js';
import { exerciseSessions } from '../logic/history.js';
import { formatDuration } from './session.js';
import { formatVolume } from './summary.js';

// Remembered while the app is open, so Back from a workout returns to the same view.
let view = 'workouts';

function monthLabel(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

function shortDate(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export async function render(container) {
  const [sessionList, exerciseList] = await Promise.all([getAll('sessions'), getAll('exercises')]);
  const finished = sessionList.filter((s) => s.endedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  const body = el('div', {});
  const toggle = chips({
    label: 'Show',
    options: [{ value: 'workouts', label: 'Workouts' }, { value: 'exercises', label: 'Exercises' }],
    value: view,
    onChange: (v) => { view = v; draw(); },
  });

  function drawWorkouts() {
    const nodes = [];
    let month = null;
    for (const s of finished) {
      const m = monthLabel(s.startedAt);
      if (m !== month) {
        month = m;
        nodes.push(el('h2', { class: 'section-title month-title' }, m));
      }
      const duration = new Date(s.endedAt) - new Date(s.startedAt);
      nodes.push(el('button', { class: 'list-item', onclick: () => go('#/history/' + encodeURIComponent(s.id)) },
        el('div', { class: 'list-item-main' },
          el('div', { class: 'list-item-title' }, s.templateName || 'Workout'),
          el('div', { class: 'muted small' },
            `${shortDate(s.startedAt)} · ${formatDuration(duration)} · ${plural(sessionSetCount(s), 'set')} · ${formatVolume(sessionVolume(s))}`)),
        el('span', { class: 'chevron', 'aria-hidden': 'true' }, '›')));
    }
    return el('div', { class: 'list' }, nodes);
  }

  function drawExercises() {
    const rows = exerciseList
      .map((ex) => ({ ex, sessions: exerciseSessions(finished, ex.id) }))
      .filter((r) => r.sessions.length)
      .sort((a, b) => a.ex.name.localeCompare(b.ex.name));
    if (!rows.length) return el('p', { class: 'muted center' }, 'No exercises logged yet.');
    return el('div', { class: 'list' }, rows.map(({ ex, sessions }) =>
      el('button', { class: 'list-item', onclick: () => go('#/exercise-history/' + encodeURIComponent(ex.id)) },
        el('div', { class: 'list-item-main' },
          el('div', { class: 'list-item-title' }, ex.name, ex.archived ? el('span', { class: 'badge' }, 'Archived') : null),
          el('div', { class: 'muted small' }, `${plural(sessions.length, 'workout')} · last ${formatDate(sessions[0].session.startedAt)}`)),
        el('span', { class: 'chevron', 'aria-hidden': 'true' }, '›'))));
  }

  function draw() {
    body.replaceChildren(view === 'exercises' ? drawExercises() : drawWorkouts());
  }

  container.append(el('header', { class: 'screen-header' },
    el('h1', {}, 'History'),
    finished.length ? el('p', { class: 'muted' }, plural(finished.length, 'workout')) : null));

  if (!finished.length) {
    container.append(el('div', { class: 'card empty' },
      el('p', {}, 'No finished workouts yet.'),
      el('p', { class: 'muted small' }, 'When you finish a workout it shows up here, and you can open it to check or fix what you logged.')));
    return;
  }

  container.append(el('div', { class: 'filters' }, toggle.node), body);
  draw();
}
