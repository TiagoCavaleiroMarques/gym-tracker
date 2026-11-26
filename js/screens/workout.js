// screens/workout.js — The Workout tab (the app's home screen).
// Shows your templates and shortcuts to Templates and Exercises.
// Starting a workout and "Resume session" arrive in step 3; for now tapping a template opens it.

import { getAll } from '../db.js';
import { el } from '../ui.js';
import { go } from '../nav.js';
import { sortTemplates, exerciseNamesPreview } from './templates.js';

export async function render(container) {
  const [templateList, exerciseList] = await Promise.all([getAll('templates'), getAll('exercises')]);
  const exercisesById = new Map(exerciseList.map((e) => [e.id, e]));
  const templates = sortTemplates(templateList);
  const hasExercises = exerciseList.some((e) => !e.archived);

  const shortcuts = el('div', { class: 'shortcut-row' },
    el('button', { class: 'btn btn-plain', onclick: () => go('#/templates') }, 'Templates'),
    el('button', { class: 'btn btn-plain', onclick: () => go('#/exercises') }, 'Exercises'));

  container.append(el('header', { class: 'screen-header' }, el('h1', {}, 'Workout')));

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
    shortcuts);
    return;
  }

  container.append(
    el('div', { class: 'list' }, templates.map((t) => el('button', {
      class: 'list-item template-item', onclick: () => go('#/templates/' + encodeURIComponent(t.id)),
    },
    el('div', { class: 'list-item-main' },
      el('div', { class: 'list-item-title' }, t.name),
      el('div', { class: 'muted small' }, exerciseNamesPreview(t, exercisesById, 4))),
    el('span', { class: 'chevron', 'aria-hidden': 'true' }, '›')))),
    el('p', { class: 'muted small center' }, 'Starting a workout arrives in the next update.'),
    shortcuts);
}
