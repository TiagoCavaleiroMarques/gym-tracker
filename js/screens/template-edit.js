// screens/template-edit.js — Create or edit a workout template (#/templates/new or
// #/templates/<id>): name, exercises in order, and per exercise the target sets,
// rep range, weight increment and rest time. Editing a template never changes past workouts.

import { getAll, get, put, remove, newId, getSettings } from '../db.js';
import { el, toast, choiceDialog, stepper, field, subHeader, kg, formatSeconds } from '../ui.js';
import { back } from '../nav.js';
import { TEMPLATE_ROW_DEFAULTS, LIMITS } from '../constants.js';
import { pickExercises } from '../components/exercise-picker.js';

export function rowSummary(row) {
  const reps = row.repMin === row.repMax ? `${row.repMin}` : `${row.repMin}–${row.repMax}`;
  return `${row.targetSets} × ${reps} · +${kg(row.incrementKg)} kg · rest ${formatSeconds(row.restSec)}`;
}

export async function render(container, [id]) {
  const isNew = id === 'new';
  const [exerciseList, settings, templateList] = await Promise.all([getAll('exercises'), getSettings(), getAll('templates')]);
  const original = isNew ? null : await get('templates', id);

  if (!isNew && !original) {
    container.append(
      subHeader('Template', () => back('#/templates')),
      el('div', { class: 'card' }, el('p', {}, 'This template doesn’t exist anymore.')));
    return;
  }

  const exercises = new Map(exerciseList.map((e) => [e.id, e]));
  // Work on copies so nothing is saved until you tap Save. Unknown fields are kept.
  const rows = (original?.exercises || []).map((r) => ({ ...r }));
  const expanded = new Set(isNew ? rows : []);

  const nameInput = el('input', {
    class: 'input', type: 'text', value: original?.name || '', placeholder: 'e.g. Upper A',
    autocomplete: 'off', autocapitalize: 'sentences', maxlength: '40',
  });

  const snapshot = () => JSON.stringify([nameInput.value.trim(), rows]);
  const startSnapshot = snapshot();

  const rowsBox = el('div', { class: 'rows' });
  const countLabel = el('span', { class: 'muted' });
  const errorBox = el('p', { class: 'error', role: 'alert' });

  function exerciseName(row) {
    const ex = exercises.get(row.exerciseId);
    return ex ? ex.name : 'Unknown exercise';
  }

  function drawRows() {
    countLabel.textContent = rows.length ? ` (${rows.length})` : '';
    if (!rows.length) {
      rowsBox.replaceChildren(el('p', { class: 'muted center' }, 'No exercises yet.'));
      return;
    }
    rowsBox.replaceChildren(...rows.map((row, i) => rowCard(row, i)));
  }

  function rowCard(row, i) {
    const ex = exercises.get(row.exerciseId);
    const isOpen = expanded.has(row);
    const summary = el('div', { class: 'muted small' }, rowSummary(row));
    const refreshSummary = () => { summary.textContent = rowSummary(row); };

    const header = el('div', { class: 'row-head' },
      el('button', {
        class: 'row-title', 'aria-expanded': isOpen ? 'true' : 'false',
        onclick: () => { if (isOpen) expanded.delete(row); else expanded.add(row); drawRows(); },
      },
      el('div', { class: 'list-item-title' },
        `${i + 1}. ${exerciseName(row)}`,
        ex?.archived ? el('span', { class: 'badge' }, 'Archived') : null),
      summary),
      el('div', { class: 'row-tools' },
        el('button', { class: 'icon-btn', 'aria-label': 'Move up', disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
        el('button', { class: 'icon-btn', 'aria-label': 'Move down', disabled: i === rows.length - 1, onclick: () => move(i, 1) }, '↓'),
        el('button', { class: 'icon-btn icon-btn-danger', 'aria-label': 'Remove', onclick: () => removeRow(i) }, '✕')));

    if (!isOpen) return el('div', { class: 'row-card' }, header);

    let repMinStepper;
    let repMaxStepper;
    const sets = stepper({
      label: 'sets', value: row.targetSets, ...LIMITS.sets, small: true,
      onChange: (v) => { row.targetSets = v; refreshSummary(); },
    });
    repMinStepper = stepper({
      label: 'minimum reps', value: row.repMin, ...LIMITS.reps, small: true,
      onChange: (v) => {
        row.repMin = v;
        if (row.repMax < v) { row.repMax = v; repMaxStepper.set(v); }
        refreshSummary();
      },
    });
    repMaxStepper = stepper({
      label: 'maximum reps', value: row.repMax, ...LIMITS.reps, small: true,
      onChange: (v) => {
        row.repMax = v;
        if (row.repMin > v) { row.repMin = v; repMinStepper.set(v); }
        refreshSummary();
      },
    });
    const increment = stepper({
      label: 'increment', value: row.incrementKg, ...LIMITS.incrementKg, small: true,
      format: (v) => `${kg(v)} kg`,
      onChange: (v) => { row.incrementKg = v; refreshSummary(); },
    });
    const rest = stepper({
      label: 'rest', value: row.restSec, ...LIMITS.restSec, small: true,
      format: formatSeconds,
      onChange: (v) => { row.restSec = v; refreshSummary(); },
    });

    return el('div', { class: 'row-card row-card-open' }, header,
      el('div', { class: 'row-body' },
        field('Sets', sets.node),
        field('Min reps', repMinStepper.node),
        field('Max reps', repMaxStepper.node),
        field('Weight increment', increment.node),
        field('Rest', rest.node)));
  }

  function move(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    drawRows();
  }

  function removeRow(i) {
    const [row] = rows.splice(i, 1);
    drawRows();
    toast(`Removed ${exerciseName(row)}`, {
      actionLabel: 'Undo',
      onAction: () => { rows.splice(Math.min(i, rows.length), 0, row); drawRows(); },
    });
  }

  async function addExercises() {
    const ids = await pickExercises({ alreadyAdded: rows.map((r) => r.exerciseId) });
    if (!ids.length) return;
    // Refresh in case new exercises were created in the picker.
    for (const e of await getAll('exercises')) exercises.set(e.id, e);
    for (const exerciseId of ids) {
      const ex = exercises.get(exerciseId);
      const row = {
        exerciseId,
        ...TEMPLATE_ROW_DEFAULTS,
        incrementKg: ex?.defaultIncrementKg ?? 2.5,
        restSec: settings.defaultRestSec,
      };
      rows.push(row);
      expanded.add(row);
    }
    drawRows();
  }

  async function leave() {
    if (snapshot() !== startSnapshot) {
      const choice = await choiceDialog({
        title: 'Discard changes?',
        body: 'Your changes to this template haven’t been saved.',
        choices: [
          { label: 'Discard', value: 'discard', style: 'danger' },
          { label: 'Keep editing', value: null, style: 'plain' },
        ],
      });
      if (choice !== 'discard') return;
    }
    back('#/templates');
  }

  async function save() {
    const name = nameInput.value.trim().replace(/\s+/g, ' ');
    if (!name) { errorBox.textContent = 'Give the template a name.'; nameInput.focus(); return; }
    if (isNew) {
      const position = templateList.reduce((m, t) => Math.max(m, t.position ?? -1), -1) + 1;
      await put('templates', { id: newId(), name, position, exercises: rows, createdAt: new Date().toISOString() });
    } else {
      const latest = (await get('templates', original.id)) || original;
      await put('templates', { ...latest, name, exercises: rows });
    }
    toast(isNew ? 'Template created' : 'Template saved');
    back('#/templates');
  }

  async function deleteTemplate() {
    const choice = await choiceDialog({
      title: `Delete “${original.name}”?`,
      body: 'Past workouts that used this template are kept.',
      choices: [
        { label: 'Delete template', value: 'delete', style: 'danger' },
        { label: 'Cancel', value: null, style: 'plain' },
      ],
    });
    if (choice !== 'delete') return;
    await remove('templates', original.id);
    toast('Template deleted');
    back('#/templates');
  }

  container.append(
    subHeader(isNew ? 'New template' : 'Edit template', leave),
    el('section', { class: 'card' }, field('Name', nameInput)),
    el('h2', { class: 'section-title' }, 'Exercises', countLabel),
    el('p', { class: 'muted small' }, 'Tap an exercise to change its sets, reps, weight increment and rest time.'),
    rowsBox,
    el('button', { class: 'btn btn-plain btn-block add-row', onclick: addExercises }, '+ Add exercises'),
    errorBox,
    isNew ? '' : el('button', { class: 'btn btn-danger btn-block delete-btn', onclick: deleteTemplate }, 'Delete template'),
    el('div', { class: 'action-bar' },
      el('button', { class: 'btn btn-primary btn-block', onclick: save }, isNew ? 'Create template' : 'Save')));

  drawRows();
  if (isNew) setTimeout(() => nameInput.focus(), 50);
}
