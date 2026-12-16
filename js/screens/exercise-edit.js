// screens/exercise-edit.js — Add or edit one exercise (#/exercises/new or #/exercises/<id>).
// Also exports exerciseForm(), reused by the exercise picker to create exercises on the fly.

import { getAll, get, put, newId } from '../db.js';
import { el, toast, choiceDialog, chips, stepper, field, subHeader, kg } from '../ui.js';
import { back, refresh, go } from '../nav.js';
import { MUSCLE_GROUPS, EQUIPMENT, DEFAULT_INCREMENT_BY_EQUIPMENT, LIMITS } from '../constants.js';

// Builds the form. `initial` is an exercise (or {} for new). `others` = all other exercises,
// used to stop duplicate names. Returns { node, read() } where read() gives
// { ok: true, values } or { ok: false, error }.
export function exerciseForm(initial, others) {
  const isNew = !initial.id;
  let incrementTouched = !isNew;

  const nameInput = el('input', {
    class: 'input', type: 'text', value: initial.name || '', placeholder: 'e.g. Leg press',
    autocomplete: 'off', autocapitalize: 'sentences', maxlength: '60',
  });

  const muscle = chips({
    label: 'Muscle group',
    options: MUSCLE_GROUPS.map((g) => ({ value: g, label: g })),
    value: initial.muscleGroup || null,
  });

  const startEquipment = initial.equipment || 'machine';
  const increment = stepper({
    label: 'increment',
    value: initial.defaultIncrementKg ?? DEFAULT_INCREMENT_BY_EQUIPMENT[startEquipment],
    ...LIMITS.incrementKg,
    format: (v) => `${kg(v)} kg`,
    onChange: () => { incrementTouched = true; },
  });

  const equipment = chips({
    label: 'Equipment',
    options: EQUIPMENT,
    value: startEquipment,
    onChange: (v) => { if (!incrementTouched) increment.set(DEFAULT_INCREMENT_BY_EQUIPMENT[v]); },
  });

  const notes = el('textarea', { class: 'input', rows: '3', placeholder: 'Optional — setup tips, cues…', maxlength: '500' });
  notes.value = initial.notes || '';

  const node = el('div', { class: 'form' },
    field('Name', nameInput),
    field('Muscle group', muscle.node),
    field('Equipment', equipment.node),
    field('Weight increment', increment.node, 'How much weight to add when it’s time to progress.'),
    field('Notes', notes));

  function read() {
    const name = nameInput.value.trim().replace(/\s+/g, ' ');
    if (!name) return { ok: false, error: 'Give the exercise a name.' };
    const clash = others.find((o) => !o.archived && o.id !== initial.id && o.name.toLowerCase() === name.toLowerCase());
    if (clash) return { ok: false, error: `You already have an exercise called “${clash.name}”.` };
    if (!muscle.value) return { ok: false, error: 'Pick a muscle group.' };
    return {
      ok: true,
      values: {
        name,
        muscleGroup: muscle.value,
        equipment: equipment.value,
        defaultIncrementKg: increment.value,
        notes: notes.value.trim(),
      },
    };
  }

  // A plain snapshot of what's on screen, used to spot unsaved changes.
  function snapshot() {
    return JSON.stringify([nameInput.value.trim(), muscle.value, equipment.value, increment.value, notes.value.trim()]);
  }

  if (isNew) setTimeout(() => nameInput.focus(), 50);
  return { node, read, snapshot };
}

// Saves a new exercise from form values and returns it.
export async function createExercise(values) {
  const exercise = { id: newId(), ...values, archived: false, createdAt: new Date().toISOString() };
  await put('exercises', exercise);
  return exercise;
}

export async function render(container, [id]) {
  const all = await getAll('exercises');
  const isNew = id === 'new';
  const existing = isNew ? {} : await get('exercises', id);

  if (!existing) {
    container.append(
      subHeader('Exercise', () => back('#/exercises')),
      el('div', { class: 'card' }, el('p', {}, 'This exercise doesn’t exist anymore.')));
    return;
  }

  const form = exerciseForm(existing, all);
  const startSnapshot = form.snapshot();
  const errorBox = el('p', { class: 'error', role: 'alert' });

  const leave = async () => {
    if (form.snapshot() !== startSnapshot) {
      const choice = await choiceDialog({
        title: 'Discard changes?',
        body: 'Your changes to this exercise haven’t been saved.',
        choices: [
          { label: 'Discard', value: 'discard', style: 'danger' },
          { label: 'Keep editing', value: null, style: 'plain' },
        ],
      });
      if (choice !== 'discard') return;
    }
    back('#/exercises');
  };

  const save = async () => {
    const result = form.read();
    if (!result.ok) { errorBox.textContent = result.error; return; }
    if (isNew) await createExercise(result.values);
    else await put('exercises', { ...existing, ...result.values });
    toast(isNew ? 'Exercise added' : 'Exercise saved');
    back('#/exercises');
  };

  const setArchived = async (archived) => {
    const current = await get('exercises', existing.id);
    await put('exercises', { ...current, archived });
  };

  const archiveCard = isNew ? null : el('section', { class: 'card' },
    existing.archived
      ? el('div', {},
        el('p', { class: 'muted small' }, 'This exercise is archived: it’s hidden from lists but its history is kept.'),
        el('button', {
          class: 'btn btn-plain btn-block',
          onclick: async () => { await setArchived(false); toast('Exercise restored'); back('#/exercises'); },
        }, 'Restore exercise'))
      : el('div', {},
        el('p', { class: 'muted small' }, 'Archiving hides the exercise from lists and new templates. Your logged history is kept.'),
        el('button', {
          class: 'btn btn-danger btn-block',
          onclick: async () => {
            await setArchived(true);
            toast(`“${existing.name}” archived`, { actionLabel: 'Undo', onAction: async () => { await setArchived(false); refresh(); } });
            back('#/exercises');
          },
        }, 'Archive exercise')));

  container.append(
    subHeader(isNew ? 'New exercise' : 'Edit exercise', leave),
    isNew ? '' : el('button', {
      class: 'btn btn-plain btn-block history-link',
      onclick: () => go('#/exercise-history/' + encodeURIComponent(existing.id)),
    }, 'View history'),
    el('section', { class: 'card' }, form.node, errorBox),
    archiveCard || '',
    el('div', { class: 'action-bar' },
      el('button', { class: 'btn btn-primary btn-block', onclick: save }, isNew ? 'Add exercise' : 'Save')));
}
