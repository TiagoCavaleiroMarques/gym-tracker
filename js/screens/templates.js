// screens/templates.js — Manage workout templates (#/templates): list in order,
// move up/down, open one to edit, or create a new one.

import { getAll, putMany } from '../db.js';
import { el, subHeader, plural } from '../ui.js';
import { go, back } from '../nav.js';

export function sortTemplates(list) {
  return [...list].sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.name.localeCompare(b.name));
}

// "Leg press, Chest press, Lat pulldown +2"
export function exerciseNamesPreview(template, exercisesById, max = 3) {
  const names = template.exercises.map((r) => exercisesById.get(r.exerciseId)?.name || 'Unknown');
  if (!names.length) return 'No exercises yet';
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? `${shown} +${names.length - max}` : shown;
}

export async function render(container) {
  const [templateList, exerciseList] = await Promise.all([getAll('templates'), getAll('exercises')]);
  const exercisesById = new Map(exerciseList.map((e) => [e.id, e]));
  let templates = sortTemplates(templateList);
  const list = el('div', { class: 'list' });

  async function move(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= templates.length) return;
    [templates[i], templates[j]] = [templates[j], templates[i]];
    templates = templates.map((t, k) => ({ ...t, position: k }));
    draw();
    await putMany('templates', templates);
  }

  function draw() {
    if (!templates.length) {
      list.replaceChildren(el('div', { class: 'empty' },
        el('p', {}, 'No templates yet.'),
        el('p', { class: 'muted small' }, 'A template is a workout plan, like “Upper A”: a list of exercises with target sets and reps.')));
      return;
    }
    list.replaceChildren(...templates.map((t, i) => el('div', { class: 'row-card' },
      el('div', { class: 'row-head' },
        el('button', { class: 'row-title', onclick: () => go('#/templates/' + encodeURIComponent(t.id)) },
          el('div', { class: 'list-item-title' }, t.name),
          el('div', { class: 'muted small' }, `${plural(t.exercises.length, 'exercise')} · ${exerciseNamesPreview(t, exercisesById)}`)),
        el('div', { class: 'row-tools' },
          el('button', { class: 'icon-btn', 'aria-label': `Move ${t.name} up`, disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
          el('button', { class: 'icon-btn', 'aria-label': `Move ${t.name} down`, disabled: i === templates.length - 1, onclick: () => move(i, 1) }, '↓'))))));
  }

  container.append(
    subHeader('Templates', () => back('#/workout')),
    list,
    el('div', { class: 'action-bar' },
      el('button', { class: 'btn btn-primary btn-block', onclick: () => go('#/templates/new') }, '+ New template')));
  draw();
}
