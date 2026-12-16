// screens/progress.js — The Progress tab, in three parts:
//   Gym:  every exercise you've logged with its best estimated 1RM; tap for charts and PRs.
//   Runs: running records, pace chart, runs list, Strava import (see runs.js).
//   Body: body weight, trend, reminder and progress photos (see body.js).

import { getAll } from '../db.js';
import { el, chips, kg, formatDate, plural, setText } from '../ui.js';
import { go } from '../nav.js';
import { exerciseSeries, sessionPRs, prLabel } from '../logic/stats.js';
import * as runs from './runs.js';
import * as body from './body.js';

let view = 'gym'; // remembered while the app is open

async function gymSection(container) {
  const [sessions, exercises] = await Promise.all([getAll('sessions'), getAll('exercises')]);
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const rows = exercises
    .map((ex) => ({ ex, series: exerciseSeries(sessions, ex.id) }))
    .filter((r) => r.series.length)
    .sort((a, b) => b.series[b.series.length - 1].date.localeCompare(a.series[a.series.length - 1].date));

  if (!rows.length) {
    container.replaceChildren(el('div', { class: 'card empty' },
      el('p', {}, 'No workouts logged yet.'),
      el('p', { class: 'muted small' }, 'Charts and personal records show up here once you’ve finished a workout.')));
    return null;
  }

  // Records set in the last 30 days.
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const recent = [];
  for (const s of sessions.filter((x) => x.endedAt && x.startedAt >= since).sort((a, b) => b.startedAt.localeCompare(a.startedAt))) {
    for (const pr of sessionPRs(s, sessions)) recent.push({ ...pr, date: s.startedAt });
  }

  container.replaceChildren(
    recent.length ? el('section', { class: 'card' },
      el('h2', {}, '🏆 Recent records'),
      el('div', { class: 'pr-list' }, recent.slice(0, 8).map((r) => {
        const set = r.sets[r.kinds[0]];
        return el('div', { class: 'pr-row' },
          el('div', {},
            el('div', {}, byId.get(r.exerciseId)?.name || 'Exercise'),
            el('div', { class: 'muted small' }, r.kinds.map(prLabel).join(' · '))),
          el('div', { class: 'right' }, el('div', { class: 'pr-value-small' }, setText(set)), el('div', { class: 'muted small' }, formatDate(r.date))));
      }))) : null,
    el('div', { class: 'list' }, rows.map(({ ex, series }) => {
      const best = Math.max(0, ...series.map((p) => p.e1rm || 0));
      const last = series[series.length - 1];
      return el('button', { class: 'list-item', onclick: () => go('#/exercise-progress/' + encodeURIComponent(ex.id)) },
        el('div', { class: 'list-item-main' },
          el('div', { class: 'list-item-title' }, ex.name),
          el('div', { class: 'muted small' },
            `${plural(series.length, 'workout')} · last ${formatDate(last.date)}` + (best ? ` · best e1RM ${kg(Math.round(best * 2) / 2)} kg` : ''))),
        el('span', { class: 'chevron', 'aria-hidden': 'true' }, '›'));
    })));
  return null;
}

export async function render(container) {
  const inner = el('div', {});
  let cleanup = null;
  const sections = { gym: gymSection, runs: runs.section, body: body.section };

  async function draw() {
    if (typeof cleanup === 'function') cleanup();
    cleanup = null;
    inner.replaceChildren();
    cleanup = await sections[view](inner);
  }

  const toggle = chips({
    label: 'Show',
    options: [{ value: 'gym', label: 'Gym' }, { value: 'runs', label: 'Runs' }, { value: 'body', label: 'Body' }],
    value: view,
    onChange: (v) => { view = v; draw(); },
  });

  container.append(el('header', { class: 'screen-header' }, el('h1', {}, 'Progress')), el('div', { class: 'filters' }, toggle.node), inner);
  await draw();
  return () => { if (typeof cleanup === 'function') cleanup(); };
}
