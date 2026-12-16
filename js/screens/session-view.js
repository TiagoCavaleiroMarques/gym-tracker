// screens/session-view.js — One past workout (#/history/<id>): what you did, and an Edit mode
// to fix mistakes afterwards (change weights/reps, add or delete sets and exercises, change
// the date, duration and notes, or delete the whole workout). Edits are saved as you make them.

import { get, getAll, put, remove, getSettings } from '../db.js';
import { el, toast, choiceDialog, subHeader, kg, plural, formatDateTime } from '../ui.js';
import { back, go, refresh } from '../nav.js';
import { workingSets, entryVolume, sessionVolume, sessionSetCount, sessionPRs } from '../logic/stats.js';
import { lastPerformance, prefillSets } from '../logic/progression.js';
import { defaultTarget } from '../logic/sessions.js';
import { tidyEditedSession, incompleteSets } from '../logic/history.js';
import { pickExercises } from '../components/exercise-picker.js';
import { formatDuration } from './session.js';
import { formatVolume, prCard } from './summary.js';

const MAX_WEIGHT = 1000;
const MAX_REPS = 100;
const MAX_MINUTES = 600;

function parseWeight(text) {
  const n = parseFloat(String(text).replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return Math.min(MAX_WEIGHT, Math.max(0, Math.round(n * 2) / 2)); // 0.5 kg steps
}

function parseReps(text) {
  const n = parseInt(String(text), 10);
  if (!Number.isFinite(n)) return null;
  return Math.min(MAX_REPS, Math.max(0, n));
}

// ISO time ↔ the value of an <input type="datetime-local"> (local time, no seconds).
function toLocalInput(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export async function render(container, [id]) {
  const [loaded, exerciseList, settings, allSessions] = await Promise.all([get('sessions', id), getAll('exercises'), getSettings(), getAll('sessions')]);
  const exercises = new Map(exerciseList.map((e) => [e.id, e]));
  const leave = () => back('#/history');

  if (!loaded || !loaded.endedAt) {
    container.append(subHeader('Workout', leave),
      el('div', { class: 'card' }, el('p', {}, loaded ? 'This workout is still in progress.' : 'This workout doesn’t exist anymore.')));
    return;
  }

  let session = loaded;
  let editing = false;
  const body = el('div', {});

  // ---------- saving ----------
  let saveChain = Promise.resolve();
  function save() {
    const copy = structuredClone(session);
    saveChain = saveChain
      .then(() => put('sessions', copy))
      .catch((err) => { console.error(err); toast('Couldn’t save — ' + (err.message || err)); });
    return saveChain;
  }

  const exName = (exerciseId) => exercises.get(exerciseId)?.name || 'Unknown exercise';
  const durationMs = () => new Date(session.endedAt) - new Date(session.startedAt);

  // ---------- view mode ----------
  function viewMode() {
    const stat = (label, value) => el('div', { class: 'stat' }, el('div', { class: 'stat-value' }, value), el('div', { class: 'muted small' }, label));
    return el('div', {},
      el('p', { class: 'muted' }, formatDateTime(session.startedAt)),
      el('div', { class: 'stat-grid' },
        stat('Duration', formatDuration(durationMs())),
        stat('Exercises', String(session.entries.length)),
        stat('Sets', String(sessionSetCount(session))),
        stat('Volume', formatVolume(sessionVolume(session)))),
      prCard(sessionPRs(session, allSessions), exercises),
      session.notes ? el('div', { class: 'card' }, el('div', { class: 'muted small' }, 'Notes'), el('p', { class: 'pre-wrap' }, session.notes)) : null,
      el('div', { class: 'list' }, session.entries.map((entry) => {
        const sets = workingSets(entry);
        return el('button', {
          class: 'card summary-entry card-link',
          onclick: () => go('#/exercise-history/' + encodeURIComponent(entry.exerciseId)),
        },
        el('div', { class: 'list-item-title' }, exName(entry.exerciseId), el('span', { class: 'chevron chevron-end', 'aria-hidden': 'true' }, '›')),
        el('div', { class: 'muted small' }, `${plural(sets.length, 'set')} · ${formatVolume(entryVolume(entry))}`),
        el('div', { class: 'summary-sets' }, sets.map((s) => `${kg(s.weightKg)} × ${s.reps}`).join(' · ')));
      })),
      el('div', { class: 'action-bar' },
        el('button', { class: 'btn btn-primary btn-block', onclick: () => { editing = true; draw(); } }, 'Edit workout')));
  }

  // ---------- edit mode ----------
  function editMode() {
    const nameInput = el('input', {
      class: 'input', type: 'text', value: session.templateName || '', maxlength: '60', placeholder: 'Workout',
      onchange: () => { session.templateName = nameInput.value.trim() || 'Workout'; save(); },
    });
    const startInput = el('input', {
      class: 'input', type: 'datetime-local', value: toLocalInput(session.startedAt),
      onchange: () => {
        const d = new Date(startInput.value);
        if (Number.isNaN(d.getTime())) { startInput.value = toLocalInput(session.startedAt); return; }
        const dur = durationMs();
        session.startedAt = d.toISOString();
        session.endedAt = new Date(d.getTime() + dur).toISOString();
        save();
      },
    });
    const minutesInput = el('input', {
      class: 'input input-short', type: 'text', inputmode: 'numeric', value: String(Math.round(durationMs() / 60000)),
      onfocus: (e) => e.target.select(),
      onchange: () => {
        const n = parseInt(minutesInput.value, 10);
        const mins = Number.isFinite(n) ? Math.min(MAX_MINUTES, Math.max(1, n)) : Math.round(durationMs() / 60000);
        minutesInput.value = String(mins);
        session.endedAt = new Date(new Date(session.startedAt).getTime() + mins * 60000).toISOString();
        save();
      },
    });
    const notesInput = el('textarea', {
      class: 'input', rows: '2', maxlength: '1000', placeholder: 'Optional',
      onchange: () => { session.notes = notesInput.value.trim(); save(); },
    });
    notesInput.value = session.notes || '';

    const details = el('section', { class: 'card form' },
      el('div', { class: 'field' }, el('div', { class: 'field-label' }, 'Name'), nameInput),
      el('div', { class: 'field' }, el('div', { class: 'field-label' }, 'Started'), startInput),
      el('div', { class: 'field field-inline' }, el('div', { class: 'field-label' }, 'Duration (minutes)'), minutesInput),
      el('div', { class: 'field' }, el('div', { class: 'field-label' }, 'Notes'), notesInput));

    return el('div', {},
      details,
      el('div', { class: 'session-list' }, session.entries.map((entry, i) => editEntryCard(entry, i))),
      el('button', { class: 'btn btn-plain btn-block add-exercise', onclick: addExercise }, '+ Add exercise'),
      el('button', { class: 'link-btn link-danger discard-link', onclick: deleteWorkout }, 'Delete workout'),
      el('div', { class: 'action-bar' },
        el('button', { class: 'btn btn-primary btn-block', onclick: doneEditing }, 'Done')));
  }

  function editEntryCard(entry, index) {
    const name = exName(entry.exerciseId);
    return el('section', { class: 'entry-card' },
      el('div', { class: 'entry-head' },
        el('div', { class: 'entry-title' }, el('div', { class: 'list-item-title' }, name)),
        el('div', { class: 'row-tools' },
          el('button', { class: 'icon-btn', 'aria-label': `Move ${name} up`, disabled: index === 0, onclick: () => moveEntry(index, -1) }, '↑'),
          el('button', { class: 'icon-btn', 'aria-label': `Move ${name} down`, disabled: index === session.entries.length - 1, onclick: () => moveEntry(index, 1) }, '↓'),
          el('button', { class: 'icon-btn icon-btn-danger', 'aria-label': `Remove ${name}`, onclick: () => removeEntry(entry, name) }, '✕'))),
      el('div', { class: 'sets' }, entry.sets.map((set, si) => editSetRow(entry, set, si))),
      el('button', { class: 'btn btn-plain btn-block add-set', onclick: () => addSet(entry) }, '+ Add set'));
  }

  function editSetRow(entry, set, si) {
    const weight = el('input', {
      class: 'input set-input', type: 'text', inputmode: 'decimal', 'aria-label': `Set ${si + 1} weight in kg`,
      value: set.weightKg == null ? '' : kg(set.weightKg), placeholder: '—',
      onfocus: (e) => e.target.select(),
      onchange: () => { set.weightKg = parseWeight(weight.value); weight.value = set.weightKg == null ? '' : kg(set.weightKg); save(); },
    });
    const reps = el('input', {
      class: 'input set-input', type: 'text', inputmode: 'numeric', 'aria-label': `Set ${si + 1} reps`,
      value: set.reps == null ? '' : String(set.reps), placeholder: '—',
      onfocus: (e) => e.target.select(),
      onchange: () => { set.reps = parseReps(reps.value); reps.value = set.reps == null ? '' : String(set.reps); save(); },
    });
    return el('div', { class: 'set-row set-edit-row' },
      el('span', { class: 'set-num' }, String(si + 1)),
      el('label', { class: 'set-edit-field' }, weight, el('span', { class: 'muted small' }, 'kg')),
      el('span', { class: 'muted' }, '×'),
      el('label', { class: 'set-edit-field' }, reps, el('span', { class: 'muted small' }, 'reps')),
      el('button', { class: 'icon-btn icon-btn-danger', 'aria-label': `Delete set ${si + 1}`, onclick: () => deleteSet(entry, set) }, '✕'));
  }

  // ---------- edit actions ----------
  function addSet(entry) {
    const src = entry.sets[entry.sets.length - 1];
    const ex = exercises.get(entry.exerciseId);
    entry.sets.push({
      weightKg: src ? src.weightKg : (ex?.equipment === 'bodyweight' ? 0 : null),
      reps: src ? src.reps : null,
      type: 'working',
      completedAt: session.endedAt,
    });
    save();
    draw();
  }

  function deleteSet(entry, set) {
    const i = entry.sets.indexOf(set);
    if (i < 0) return;
    entry.sets.splice(i, 1);
    save();
    draw();
    toast('Set deleted', {
      actionLabel: 'Undo',
      onAction: () => {
        if (!session.entries.includes(entry)) return;
        entry.sets.splice(Math.min(i, entry.sets.length), 0, set);
        save();
        draw();
      },
    });
  }

  function moveEntry(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= session.entries.length) return;
    [session.entries[i], session.entries[j]] = [session.entries[j], session.entries[i]];
    session.entries.forEach((e, k) => { e.position = k; });
    save();
    draw();
  }

  function removeEntry(entry, name) {
    const i = session.entries.indexOf(entry);
    if (i < 0) return;
    session.entries.splice(i, 1);
    save();
    draw();
    toast(`Removed ${name}`, {
      actionLabel: 'Undo',
      onAction: () => { session.entries.splice(Math.min(i, session.entries.length), 0, entry); save(); draw(); },
    });
  }

  async function addExercise() {
    const ids = await pickExercises({ alreadyAdded: session.entries.map((e) => e.exerciseId), title: 'Add to this workout' });
    if (!ids.length) return;
    for (const e of await getAll('exercises')) exercises.set(e.id, e);
    // Prefill from the last time before this workout.
    const earlier = (await getAll('sessions')).filter((s) => s.endedAt && s.startedAt < session.startedAt);
    for (const exId of ids) {
      const ex = exercises.get(exId);
      if (!ex) continue;
      const last = lastPerformance(earlier, exId, session.id);
      const sets = prefillSets(last, 1, ex).map((s) => ({ ...s, completedAt: session.endedAt }));
      session.entries.push({ exerciseId: exId, position: session.entries.length, target: defaultTarget(ex, settings), sets });
    }
    save();
    draw();
  }

  async function doneEditing() {
    document.activeElement?.blur?.();
    await saveChain;
    const missing = incompleteSets(session);
    if (missing) {
      const c = await choiceDialog({
        title: `${plural(missing, 'set')} without weight or reps`,
        body: 'Sets need a weight and at least 1 rep to count. Remove the empty ones?',
        choices: [
          { label: 'Remove empty sets', value: 'remove', style: 'danger' },
          { label: 'Keep editing', value: null, style: 'plain' },
        ],
      });
      if (c !== 'remove') return;
      for (const e of session.entries) e.sets = e.sets.filter((s) => s.weightKg != null && s.reps);
    }
    if (!session.entries.some((e) => e.sets.length)) {
      const c = await choiceDialog({
        title: 'No sets left',
        body: 'This workout has no sets anymore. Delete it?',
        choices: [
          { label: 'Delete workout', value: 'delete', style: 'danger' },
          { label: 'Keep editing', value: null, style: 'plain' },
        ],
      });
      if (c === 'delete') await reallyDelete();
      return;
    }
    session = tidyEditedSession(session);
    await save();
    editing = false;
    toast('Workout saved');
    draw();
  }

  async function deleteWorkout() {
    const c = await choiceDialog({
      title: 'Delete this workout?',
      body: 'Everything logged in it will be removed from your history.',
      choices: [
        { label: 'Delete workout', value: 'delete', style: 'danger' },
        { label: 'Cancel', value: null, style: 'plain' },
      ],
    });
    if (c === 'delete') await reallyDelete();
  }

  async function reallyDelete() {
    await saveChain;
    const copy = tidyEditedSession(structuredClone(session));
    await remove('sessions', session.id);
    editing = false;
    toast('Workout deleted', {
      actionLabel: 'Undo',
      duration: 6000,
      onAction: async () => {
        if (!copy.entries.length) copy.entries = structuredClone(loaded.entries);
        await put('sessions', copy);
        refresh();
      },
    });
    back('#/history');
  }

  // ---------- drawing ----------
  const title = el('h1', {});
  const header = subHeader('', () => (editing ? doneEditing() : leave()));
  header.querySelector('h1').replaceWith(title);

  function draw() {
    title.textContent = editing ? 'Edit workout' : (session.templateName || 'Workout');
    body.replaceChildren(editing ? editMode() : viewMode());
  }

  container.append(header, body);
  draw();

  return () => { if (editing) save(); };
}
