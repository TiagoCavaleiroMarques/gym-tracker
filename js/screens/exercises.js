// screens/exercises.js — The exercise library (#/exercises): search by name,
// filter by muscle group, show archived, and open an exercise to edit it.

import { getAll } from '../db.js';
import { el, chips, subHeader, kg } from '../ui.js';
import { go, back } from '../nav.js';
import { MUSCLE_GROUPS, equipmentLabel } from '../constants.js';

// Filters + sorts exercises. Shared with the exercise picker.
export function filterExercises(list, { search = '', group = null, includeArchived = false } = {}) {
  const q = search.trim().toLowerCase();
  return list
    .filter((e) => includeArchived || !e.archived)
    .filter((e) => !group || e.muscleGroup === group)
    .filter((e) => !q || e.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Muscle-group filter chips: "All" plus only the groups you actually have, in standard order.
export function groupFilterOptions(list) {
  const used = new Set(list.filter((e) => !e.archived).map((e) => e.muscleGroup));
  return [{ value: null, label: 'All' }, ...MUSCLE_GROUPS.filter((g) => used.has(g)).map((g) => ({ value: g, label: g }))];
}

export function exerciseMeta(e) {
  return `${e.muscleGroup} · ${equipmentLabel(e.equipment)} · +${kg(e.defaultIncrementKg)} kg`;
}

export async function render(container) {
  const all = await getAll('exercises');
  const archivedCount = all.filter((e) => e.archived).length;
  const state = { search: '', group: null, showArchived: false };

  const list = el('div', { class: 'list' });

  const searchInput = el('input', {
    class: 'input', type: 'search', placeholder: 'Search exercises', autocomplete: 'off',
    oninput: () => { state.search = searchInput.value; draw(); },
  });

  const filter = chips({
    label: 'Filter by muscle group', scroll: true,
    options: groupFilterOptions(all), value: null,
    onChange: (v) => { state.group = v; draw(); },
  });

  const archivedToggle = archivedCount
    ? el('button', {
      class: 'btn btn-plain btn-block',
      onclick: () => {
        state.showArchived = !state.showArchived;
        archivedToggle.textContent = state.showArchived ? 'Hide archived' : `Show archived (${archivedCount})`;
        draw();
      },
    }, `Show archived (${archivedCount})`)
    : null;

  function draw() {
    const items = filterExercises(all, { search: state.search, group: state.group, includeArchived: state.showArchived });
    if (!all.some((e) => !e.archived) && !state.showArchived) {
      list.replaceChildren(el('div', { class: 'empty' },
        el('p', {}, 'No exercises yet.'),
        el('p', { class: 'muted small' }, 'Add the exercises you do at the gym, then build templates from them.')));
      return;
    }
    if (!items.length) {
      list.replaceChildren(el('p', { class: 'muted center' }, 'No exercises match.'));
      return;
    }
    list.replaceChildren(...items.map((e) => el('button', {
      class: 'list-item', onclick: () => go('#/exercises/' + encodeURIComponent(e.id)),
    },
    el('div', { class: 'list-item-main' },
      el('div', { class: 'list-item-title' }, e.name, e.archived ? el('span', { class: 'badge' }, 'Archived') : null),
      el('div', { class: 'muted small' }, exerciseMeta(e))),
    el('span', { class: 'chevron', 'aria-hidden': 'true' }, '›'))));
  }

  container.append(
    subHeader('Exercises', () => back('#/workout')),
    all.length ? el('div', { class: 'filters' }, searchInput, filter.node) : '',
    list,
    archivedToggle || '',
    el('div', { class: 'action-bar' },
      el('button', { class: 'btn btn-primary btn-block', onclick: () => go('#/exercises/new') }, '+ Add exercise')));
  draw();
}
