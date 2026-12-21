// screens/workout.js — The Workout tab (the app's home screen).
// If a workout is in progress: offers Resume (or Discard). Otherwise: tap a template to
// start it, start an empty workout, or edit templates and exercises. Also: quick buttons to
// log a weigh-in or a run, the last workout you did (tap to open it), with a nudge when a weigh-in or progress photo is due.

import { getAll } from '../db.js';
import { el, toast, choiceDialog, formatDate, formatDateTime, daysAgo } from '../ui.js';
import { go } from '../nav.js';
import { sortTemplates, exerciseNamesPreview } from './templates.js';
import { getActiveSession, startSession, discardSession, countSets } from '../logic/sessions.js';
import { stopRest } from '../components/rest-timer.js';
import { logWeighIn } from './body.js';
import { logRun } from './runs.js';
import { daysSince, sortByDate, WEIGH_IN_EVERY_DAYS, PHOTO_EVERY_DAYS } from '../logic/bodyweight.js';
import { listPhotos } from '../logic/photos.js';

// Weigh-in / photo nudges and quick buttons for logging a weigh-in or a run.
async function bodyAndRuns(rerender) {
  const [weights, photos] = await Promise.all([getAll('bodyweight'), listPhotos()]);
  const last = sortByDate(weights).pop();
  const wDays = last ? daysSince(last.date) : null;
  const lastPhoto = photos[photos.length - 1];
  const pDays = lastPhoto ? daysSince(lastPhoto.date) : null;
  const nudges = [];
  if (wDays != null && wDays >= WEIGH_IN_EVERY_DAYS) nudges.push(`Weigh-in due (last one ${wDays} days ago).`);
  if (pDays != null && pDays >= PHOTO_EVERY_DAYS) nudges.push('Progress photo due.');
  return el('section', { class: 'card body-card' },
    el('h2', {}, 'Body & runs'),
    nudges.map((n) => el('p', { class: 'nudge small' }, n)),
    el('div', { class: 'shortcut-row' },
      el('button', { class: 'btn btn-plain', onclick: async () => { if (await logWeighIn()) rerender(); } }, 'Log weigh-in'),
      el('button', { class: 'btn btn-plain', onclick: async () => { if (await logRun()) rerender(); } }, 'Log run')),
    pDays != null && pDays >= PHOTO_EVERY_DAYS ? el('button', { class: 'btn btn-plain btn-block photo-btn', onclick: () => go('#/photos') }, 'Add progress photo') : null);
}

// "Last workout: Upper A · 18 Dec 2026 (3 days ago)", under the heading. Nothing before the first one.
function lastWorkoutLine(sessions) {
  const last = sessions.filter((s) => s.endedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  if (!last) return null;
  const d = daysAgo(last.startedAt);
  const ago = d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
  return el('button', { class: 'last-workout', onclick: () => go('#/history/' + encodeURIComponent(last.id)) },
    'Last workout: ', el('strong', {}, last.templateName || 'Workout'), ` · ${formatDate(last.startedAt)} (${ago})`);
}

export async function render(container) {
  const [templateList, exerciseList, sessionList, active] = await Promise.all([getAll('templates'), getAll('exercises'), getAll('sessions'), getActiveSession()]);
  const exercisesById = new Map(exerciseList.map((e) => [e.id, e]));
  const templates = sortTemplates(templateList);
  const hasExercises = exerciseList.some((e) => !e.archived);

  const shortcuts = el('div', { class: 'shortcut-row' },
    el('button', { class: 'btn btn-plain', onclick: () => go('#/templates') }, 'Templates'),
    el('button', { class: 'btn btn-plain', onclick: () => go('#/exercises') }, 'Exercises'));

  container.append(el('header', { class: 'screen-header' }, el('h1', {}, 'Workout'), lastWorkoutLine(sessionList)));

  // ----- workout in progress -----
  if (active) {
    const { done, pending } = countSets(active);
    container.append(
      el('section', { class: 'card resume-card' },
        el('div', { class: 'muted small' }, 'Workout in progress'),
        el('h2', {}, active.templateName || 'Workout'),
        el('p', { class: 'muted small' }, `Started ${formatDateTime(active.startedAt)} · ${done}/${done + pending} sets done`),
        el('button', { class: 'btn btn-primary btn-block', onclick: () => go('#/session') }, 'Resume workout'),
        el('button', {
          class: 'link-btn link-danger',
          onclick: async () => {
            const c = await choiceDialog({
              title: 'Discard this workout?',
              body: 'Everything logged in this workout will be deleted.',
              choices: [
                { label: 'Discard workout', value: 'discard', style: 'danger' },
                { label: 'Cancel', value: null, style: 'plain' },
              ],
            });
            if (c !== 'discard') return;
            await discardSession(active.id);
            stopRest();
            toast('Workout discarded');
            container.replaceChildren();
            render(container);
          },
        }, 'Discard workout')),
      shortcuts);
    return;
  }

  const rerender = () => { container.replaceChildren(); render(container); };
  const bodyCard = await bodyAndRuns(rerender);

  let starting = false; // guards against a double tap starting two workouts
  const start = async (template) => {
    if (starting) return;
    starting = true;
    await startSession(template);
    go('#/session');
  };

  // ----- nothing set up yet -----
  if (!templates.length) {
    container.append(el('section', { class: 'card' },
      el('h2', {}, 'Get started'),
      el('ol', { class: 'steps' },
        el('li', { class: hasExercises ? 'done' : '' }, 'Add the exercises you do at the gym.'),
        el('li', {}, 'Create a template (e.g. “Upper A”) from those exercises.'),
        el('li', {}, 'Start a workout from the template.')),
      el('button', {
        class: 'btn btn-primary btn-block',
        onclick: () => go(hasExercises ? '#/templates/new' : '#/exercises/new'),
      }, hasExercises ? 'Create your first template' : 'Add your first exercise')),
    hasExercises ? el('button', { class: 'btn btn-plain btn-block', onclick: () => start(null) }, 'Start empty workout') : '',
    shortcuts,
    bodyCard);
    return;
  }

  // ----- pick a template -----
  container.append(
    el('p', { class: 'muted small' }, 'Tap a template to start.'),
    el('div', { class: 'list' }, templates.map((t) => el('div', { class: 'template-row' },
      el('button', { class: 'list-item template-item', onclick: () => start(t) },
        el('div', { class: 'list-item-main' },
          el('div', { class: 'list-item-title' }, t.name),
          el('div', { class: 'muted small' }, exerciseNamesPreview(t, exercisesById, 4))),
        el('span', { class: 'start-mark', 'aria-hidden': 'true' }, '▶')),
      el('button', {
        class: 'btn btn-plain edit-template', 'aria-label': `Edit ${t.name}`,
        onclick: () => go('#/templates/' + encodeURIComponent(t.id)),
      }, 'Edit')))),
    el('button', { class: 'btn btn-plain btn-block', onclick: () => start(null) }, 'Start empty workout'),
    shortcuts,
    bodyCard);
}
