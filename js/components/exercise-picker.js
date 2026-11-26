// components/exercise-picker.js — Full-screen sheet to pick exercises: several at once
// (template editor, adding to a workout) or a single one (swapping an exercise mid-workout).
// Optionally lists one muscle group first. You can also create a new exercise right here.

import { getAll } from '../db.js';
import { el, chips } from '../ui.js';
import { filterExercises, groupFilterOptions, exerciseMeta } from '../screens/exercises.js';
import { exerciseForm, createExercise } from '../screens/exercise-edit.js';

// Opens the picker. alreadyAdded: ids shown as "Added" and not selectable.
// single: one tap picks and closes. priorityGroup: this muscle group is listed first.
// Resolves with an array of chosen exercise ids ([] if closed).
export function pickExercises({ alreadyAdded = [], title = 'Add exercises', single = false, priorityGroup = null } = {}) {
  return new Promise(async (resolve) => {
    const root = document.getElementById('modal-root');
    const added = new Set(alreadyAdded);
    const selected = [];
    let all = await getAll('exercises');
    const state = { search: '', group: null };

    const finish = (ids) => { sheet.remove(); resolve(ids); };

    const list = el('div', { class: 'list' });
    const addButton = el('button', { class: 'btn btn-primary', onclick: () => finish([...selected]) });

    const searchInput = el('input', {
      class: 'input', type: 'search', placeholder: 'Search exercises', autocomplete: 'off',
      oninput: () => { state.search = searchInput.value; draw(); },
    });

    let filter = makeFilter();
    const filterSlot = el('div', {}, filter.node);

    function makeFilter() {
      return chips({
        label: 'Filter by muscle group', scroll: true,
        options: groupFilterOptions(all), value: state.group,
        onChange: (v) => { state.group = v; draw(); },
      });
    }

    function updateAddButton() {
      addButton.disabled = selected.length === 0;
      addButton.textContent = selected.length ? `Add ${selected.length}` : 'Add';
    }

    function itemButton(e) {
      const isAdded = added.has(e.id);
      const isSelected = selected.includes(e.id);
      return el('button', {
        class: 'list-item' + (isSelected ? ' list-item-selected' : ''),
        disabled: isAdded,
        'aria-pressed': isSelected ? 'true' : 'false',
        onclick: () => {
          if (single) { finish([e.id]); return; }
          const i = selected.indexOf(e.id);
          if (i >= 0) selected.splice(i, 1); else selected.push(e.id);
          draw();
        },
      },
      el('div', { class: 'list-item-main' },
        el('div', { class: 'list-item-title' }, e.name),
        el('div', { class: 'muted small' }, exerciseMeta(e))),
      el('span', { class: 'pick-mark', 'aria-hidden': 'true' },
        isAdded ? 'Added' : isSelected ? String(selected.indexOf(e.id) + 1) : ''));
    }

    function draw() {
      const items = filterExercises(all, state);
      if (!items.length) {
        list.replaceChildren(el('p', { class: 'muted center' },
          all.some((e) => !e.archived) ? 'No exercises match.' : 'No exercises yet — create one below.'));
      } else if (priorityGroup && !state.group) {
        const same = items.filter((e) => e.muscleGroup === priorityGroup);
        const other = items.filter((e) => e.muscleGroup !== priorityGroup);
        list.replaceChildren(
          ...(same.length ? [el('div', { class: 'list-heading' }, `Same muscle group · ${priorityGroup}`), ...same.map(itemButton)] : []),
          ...(other.length ? [el('div', { class: 'list-heading' }, 'Other exercises'), ...other.map(itemButton)] : []));
      } else {
        list.replaceChildren(...items.map(itemButton));
      }
      updateAddButton();
    }

    async function createNew() {
      const form = exerciseForm({ name: searchInput.value.trim(), muscleGroup: priorityGroup || undefined }, all);
      const errorBox = el('p', { class: 'error', role: 'alert' });
      const overlay = el('div', { class: 'overlay' },
        el('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true' },
          el('h2', {}, 'New exercise'),
          form.node,
          errorBox,
          el('div', { class: 'dialog-actions' },
            el('button', {
              class: 'btn btn-primary',
              onclick: async () => {
                const r = form.read();
                if (!r.ok) { errorBox.textContent = r.error; return; }
                const ex = await createExercise(r.values);
                if (single) { overlay.remove(); finish([ex.id]); return; }
                all = await getAll('exercises');
                selected.push(ex.id);
                state.search = '';
                searchInput.value = '';
                state.group = null;
                filter = makeFilter();
                filterSlot.replaceChildren(filter.node);
                overlay.remove();
                draw();
              },
            }, single ? 'Create and use' : 'Create and select'),
            el('button', { class: 'btn btn-plain', onclick: () => overlay.remove() }, 'Cancel'))));
      root.append(overlay);
    }

    const sheet = el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      el('header', { class: 'screen-header sub-header' },
        el('button', { type: 'button', class: 'btn-back', 'aria-label': 'Close', onclick: () => finish([]) }, '✕'),
        el('h1', {}, title)),
      el('div', { class: 'filters' }, searchInput, filterSlot),
      list,
      single
        ? el('div', { class: 'sheet-bar sheet-bar-single' },
          el('button', { class: 'btn btn-plain', onclick: createNew }, '+ New exercise'))
        : el('div', { class: 'sheet-bar' },
          el('button', { class: 'btn btn-plain', onclick: createNew }, '+ New'),
          addButton));

    root.append(sheet);
    draw();
  });
}
