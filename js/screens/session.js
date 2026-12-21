// screens/session.js — The live workout screen (#/session). Built for fast, one-handed use:
// one "current" set is open with big −/+ controls and a ✓ Done button; other sets are
// compact rows (tap to open, tap the circle to tick). Every change is saved immediately,
// so closing the app or a crash loses nothing. Keeps the screen awake while open.

import { getAll, get, put, putMany, getSettings } from '../db.js';
import { el, toast, choiceDialog, formDialog, stepper, field, kg, formatSeconds, formatDate, setText } from '../ui.js';
import { replace } from '../nav.js';
import { LIMITS } from '../constants.js';
import { patchRows } from '../logic/templates.js';
import { getActiveSession, finishSession, discardSession, buildEntry, defaultTarget, countSets } from '../logic/sessions.js';
import { lastPerformance, progressionHint } from '../logic/progression.js';
import { setPRs, priorSets, prLabel, workingSets } from '../logic/stats.js';
import { pickExercises } from '../components/exercise-picker.js';
import { startRest, stopRest } from '../components/rest-timer.js';

const MAX_WEIGHT = 1000;
const MAX_REPS = 100;

function formatSet(s) {
  const w = s.weightKg == null ? '—' : kg(s.weightKg);
  const r = s.reps == null ? '—' : s.reps;
  return `${w} kg × ${r}`;
}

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

export function formatDuration(ms) {
  const totalMin = Math.max(0, Math.floor(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export async function render(container) {
  const session = await getActiveSession();
  if (!session) {
    container.append(
      el('header', { class: 'screen-header' }, el('h1', {}, 'Workout')),
      el('div', { class: 'card' },
        el('p', {}, 'There’s no workout in progress.'),
        el('button', { class: 'btn btn-primary btn-block', onclick: () => replace('#/workout') }, 'Go to Workout')));
    return;
  }

  const [exerciseList, settings, allSessions] = await Promise.all([getAll('exercises'), getSettings(), getAll('sessions')]);
  const exercises = new Map(exerciseList.map((e) => [e.id, e]));
  const history = allSessions.filter((s) => s.endedAt && s.id !== session.id);
  const lastCache = new Map();
  const hintCache = new WeakMap();
  const priorCache = new Map();
  const priorFor = (exerciseId) => {
    if (!priorCache.has(exerciseId)) priorCache.set(exerciseId, priorSets(history, exerciseId, session.startedAt));
    return priorCache.get(exerciseId);
  };
  const lastFor = (exerciseId) => {
    if (!lastCache.has(exerciseId)) lastCache.set(exerciseId, lastPerformance(history, exerciseId));
    return lastCache.get(exerciseId);
  };

  // What each set was prefilled with, and which sets you changed by hand. Used to carry a
  // new weight forward: if you change set 1's weight, the following untouched sets follow.
  const prefill = new WeakMap();
  const edited = new WeakSet();
  const rememberPrefill = (set) => prefill.set(set, { weightKg: set.weightKg, reps: set.reps });
  session.entries.forEach((e) => e.sets.forEach(rememberPrefill));

  let current = null; // { entry, set } — the open set
  let finished = false;

  // ---------- saving ----------
  let saveChain = Promise.resolve();
  function save() {
    session.entries.forEach((e, i) => { e.position = i; });
    const copy = structuredClone(session);
    saveChain = saveChain
      .then(() => put('sessions', copy))
      .catch((err) => { console.error(err); toast('Couldn’t save — ' + (err.message || err)); });
    return saveChain;
  }

  // ---------- current set ----------
  function firstOpenSet(fromEntryIndex = 0, fromSetIndex = 0) {
    const n = session.entries.length;
    for (let k = 0; k < n; k++) {
      const ei = (fromEntryIndex + k) % n;
      const entry = session.entries[ei];
      if (entry.skipped) continue;
      const startSet = k === 0 ? fromSetIndex : 0;
      for (let si = startSet; si < entry.sets.length; si++) {
        if (!entry.sets[si].completedAt) return { entry, set: entry.sets[si] };
      }
    }
    // Wrap around to earlier sets in the starting exercise.
    const entry = session.entries[fromEntryIndex];
    if (entry && !entry.skipped) {
      for (const set of entry.sets) if (!set.completedAt) return { entry, set };
    }
    return null;
  }

  function currentIsValid() {
    return current && !current.entry.skipped
      && session.entries.includes(current.entry) && current.entry.sets.includes(current.set);
  }

  function ensureCurrent() {
    if (!currentIsValid()) current = firstOpenSet();
  }

  // ---------- header ----------
  const elapsedEl = el('span', {});
  const progressEl = el('span', {});
  function updateHeader() {
    elapsedEl.textContent = clock(Date.now() - new Date(session.startedAt).getTime());
    const { done, pending } = countSets(session);
    progressEl.textContent = `${done}/${done + pending} sets`;
  }

  const header = el('header', { class: 'session-header' },
    el('div', { class: 'session-title' },
      el('h1', {}, session.templateName || 'Workout'),
      el('div', { class: 'muted small' }, elapsedEl, ' · ', progressEl)),
    el('button', { class: 'btn btn-primary btn-small', onclick: onFinish }, 'Finish'));

  const list = el('div', { class: 'session-list' });

  // ---------- drawing ----------
  function draw({ scroll = false } = {}) {
    ensureCurrent();
    if (!session.entries.length) {
      list.replaceChildren(el('div', { class: 'empty' },
        el('p', {}, 'No exercises yet.'),
        el('p', { class: 'muted small' }, 'Add the first exercise to start logging.')));
    } else {
      list.replaceChildren(...session.entries.map((entry, i) => entryCard(entry, i)));
    }
    updateHeader();
    if (scroll) {
      const open = list.querySelector('.set-open');
      open?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function entryCard(entry, index) {
    const ex = exercises.get(entry.exerciseId);
    const name = ex?.name || 'Unknown exercise';
    const t = entry.target || {};
    const reps = t.repMin === t.repMax ? `${t.repMin}` : `${t.repMin}–${t.repMax}`;
    const targetText = t.sets ? `Target ${t.sets} × ${reps} · rest ${formatSeconds(t.restSec ?? settings.defaultRestSec)}` : '';

    const head = el('div', { class: 'entry-head' },
      el('div', { class: 'entry-title' },
        el('div', { class: 'list-item-title' }, name, entry.skipped ? el('span', { class: 'badge' }, 'Skipped') : null),
        targetText ? el('div', { class: 'muted small' }, targetText) : null),
      el('div', { class: 'row-tools' },
        el('button', { class: 'icon-btn', 'aria-label': `Move ${name} up`, disabled: index === 0, onclick: () => moveEntry(index, -1) }, '↑'),
        el('button', { class: 'icon-btn', 'aria-label': `Move ${name} down`, disabled: index === session.entries.length - 1, onclick: () => moveEntry(index, 1) }, '↓'),
        el('button', { class: 'icon-btn', 'aria-label': `More options for ${name}`, onclick: () => entryMenu(entry, index, name) }, '⋯')));

    if (entry.skipped) {
      return el('section', { class: 'entry-card entry-skipped' }, head,
        el('button', { class: 'btn btn-plain btn-block', onclick: () => { delete entry.skipped; current = null; save(); draw(); } }, 'Unskip'));
    }

    const last = lastFor(entry.exerciseId);
    if (!hintCache.has(entry)) hintCache.set(entry, progressionHint(history, entry.exerciseId, entry.target, ex));
    const hint = hintCache.get(entry);
    const hintLine = hint ? el('div', { class: `hint hint-${hint.kind}` }, hint.text) : null;
    const lastLine = last
      ? el('div', { class: 'last-time' }, `Last time (${formatDate(last.session.startedAt)}): `, last.sets.map(formatSet).join(', '))
      : el('div', { class: 'last-time' }, 'First time — enter the weight you use.');

    return el('section', { class: 'entry-card' }, head,
      hintLine,
      ex?.notes ? el('div', { class: 'entry-notes pre-wrap' }, ex.notes) : null,
      lastLine,
      el('div', { class: 'sets' }, entry.sets.map((set, si) =>
        current && current.set === set ? openSetRow(entry, set, si) : compactSetRow(entry, set, si))),
      el('button', { class: 'btn btn-plain btn-block add-set', onclick: () => addSet(entry) }, '+ Add set'));
  }

  function compactSetRow(entry, set, si) {
    const done = !!set.completedAt;
    return el('div', { class: 'set-row' + (done ? ' set-done' : '') },
      el('button', { class: 'set-main', onclick: () => { current = { entry, set }; draw(); } },
        el('span', { class: 'set-num' }, String(si + 1)),
        el('span', { class: 'set-values' }, formatSet(set))),
      el('button', {
        class: 'set-check' + (done ? ' set-check-on' : ''),
        'aria-label': done ? `Set ${si + 1} done — tap to undo` : `Complete set ${si + 1}`,
        onclick: () => (done ? uncompleteSet(entry, set) : completeSet(entry, set)),
      }, '✓'));
  }

  function openSetRow(entry, set, si) {
    const ex = exercises.get(entry.exerciseId);
    const inc = entry.target?.incrementKg || ex?.defaultIncrementKg || 2.5;
    const done = !!set.completedAt;

    const weightInput = el('input', {
      class: 'big-input', type: 'text', inputmode: 'decimal', 'aria-label': 'Weight in kg',
      value: set.weightKg == null ? '' : kg(set.weightKg), placeholder: '—',
      onfocus: (e) => e.target.select(),
      onchange: (e) => { set.weightKg = parseWeight(e.target.value); e.target.value = set.weightKg == null ? '' : kg(set.weightKg); edited.add(set); save(); updateHeader(); },
    });
    const repsInput = el('input', {
      class: 'big-input', type: 'text', inputmode: 'numeric', 'aria-label': 'Reps',
      value: set.reps == null ? '' : String(set.reps), placeholder: '—',
      onfocus: (e) => e.target.select(),
      onchange: (e) => { set.reps = parseReps(e.target.value); e.target.value = set.reps == null ? '' : String(set.reps); edited.add(set); save(); },
    });

    const bumpWeight = (dir) => {
      const base = parseWeight(weightInput.value) ?? 0;
      set.weightKg = Math.min(MAX_WEIGHT, Math.max(0, Math.round((base + dir * inc) * 2) / 2));
      weightInput.value = kg(set.weightKg);
      edited.add(set);
      save();
    };
    const bumpReps = (dir) => {
      const base = parseReps(repsInput.value) ?? 0;
      set.reps = Math.min(MAX_REPS, Math.max(0, base + dir));
      repsInput.value = String(set.reps);
      edited.add(set);
      save();
    };

    return el('div', { class: 'set-open' + (done ? ' set-done' : '') },
      el('div', { class: 'set-open-head' },
        el('span', { class: 'set-open-title' }, `Set ${si + 1}`, done ? ' · done' : ''),
        el('button', { class: 'link-btn', onclick: () => deleteSet(entry, set) }, 'Delete set')),
      el('div', { class: 'big-control' },
        el('button', { class: 'btn big-step', 'aria-label': `Less weight (−${kg(inc)} kg)`, onclick: () => bumpWeight(-1) }, '−'),
        el('label', { class: 'big-field' }, weightInput, el('span', { class: 'big-unit' }, 'kg')),
        el('button', { class: 'btn big-step', 'aria-label': `More weight (+${kg(inc)} kg)`, onclick: () => bumpWeight(1) }, '+')),
      el('div', { class: 'big-control' },
        el('button', { class: 'btn big-step', 'aria-label': 'One rep less', onclick: () => bumpReps(-1) }, '−'),
        el('label', { class: 'big-field' }, repsInput, el('span', { class: 'big-unit' }, 'reps')),
        el('button', { class: 'btn big-step', 'aria-label': 'One rep more', onclick: () => bumpReps(1) }, '+')),
      done
        ? el('button', { class: 'btn btn-plain btn-block big-done', onclick: () => uncompleteSet(entry, set) }, 'Mark as not done')
        : el('button', { class: 'btn btn-primary btn-block big-done', onclick: () => completeSet(entry, set) }, '✓ Done'));
  }

  // ---------- set actions ----------
  function completeSet(entry, set) {
    // Commit anything still being typed.
    document.activeElement?.blur?.();
    if (set.weightKg == null) { toast('Enter the weight first'); return; }
    if (!set.reps) { toast('Enter the reps first'); return; }

    set.completedAt = new Date().toISOString();

    // Carry this set's values forward to later untouched sets.
    const before = prefill.get(set);
    const weightChanged = !before || before.weightKg !== set.weightKg;
    const idx = entry.sets.indexOf(set);
    for (const later of entry.sets.slice(idx + 1)) {
      if (later.completedAt || edited.has(later)) continue;
      if (later.weightKg == null || weightChanged) later.weightKg = set.weightKg;
      if (later.reps == null) later.reps = set.reps;
    }

    const ei = session.entries.indexOf(entry);
    current = firstOpenSet(ei, idx + 1);
    save();
    startRest(entry.target?.restSec ?? settings.defaultRestSec);
    draw({ scroll: true });
    celebratePR(entry, set);
  }

  // A quick, subtle toast when a set beats your records (compared to past workouts and
  // earlier sets today).
  function celebratePR(entry, set) {
    const earlierToday = session.entries
      .filter((e) => e.exerciseId === entry.exerciseId)
      .flatMap((e) => workingSets(e))
      .filter((s) => s !== set);
    const kinds = setPRs(set, [...priorFor(entry.exerciseId), ...earlierToday]);
    if (!kinds.length) return;
    try { navigator.vibrate?.([40, 60, 40]); } catch { /* ignore */ }
    toast(`🏆 New PR — ${kinds.map(prLabel).join(', ')}: ${setText(set)}`, { duration: 3500 });
  }

  function uncompleteSet(entry, set) {
    set.completedAt = null;
    current = { entry, set };
    save();
    draw();
  }

  function addSet(entry) {
    const src = entry.sets[entry.sets.length - 1];
    const ex = exercises.get(entry.exerciseId);
    const set = {
      weightKg: src ? src.weightKg : (ex?.equipment === 'bodyweight' ? 0 : null),
      reps: src ? src.reps : null,
      type: 'working',
      completedAt: null,
    };
    entry.sets.push(set);
    rememberPrefill(set);
    current = { entry, set };
    save();
    draw({ scroll: true });
  }

  function deleteSet(entry, set) {
    const i = entry.sets.indexOf(set);
    if (i < 0) return;
    entry.sets.splice(i, 1);
    current = null;
    save();
    draw();
    toast('Set deleted', {
      actionLabel: 'Undo',
      onAction: () => {
        if (!session.entries.includes(entry)) return;
        entry.sets.splice(Math.min(i, entry.sets.length), 0, set);
        current = set.completedAt ? null : { entry, set };
        save();
        draw();
      },
    });
  }

  // ---------- exercise actions ----------
  function moveEntry(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= session.entries.length) return;
    [session.entries[i], session.entries[j]] = [session.entries[j], session.entries[i]];
    save();
    draw();
  }

  async function entryMenu(entry, index, name) {
    const choice = await choiceDialog({
      title: name,
      choices: [
        exercises.has(entry.exerciseId) ? { label: 'Notes, weight increment & rest', value: 'edit', style: 'plain' } : null,
        { label: 'Swap for another exercise', value: 'swap', style: 'plain' },
        entry.skipped
          ? { label: 'Unskip exercise', value: 'unskip', style: 'plain' }
          : { label: 'Skip exercise', value: 'skip', style: 'plain' },
        { label: 'Remove from this workout', value: 'remove', style: 'danger' },
        { label: 'Cancel', value: null, style: 'plain' },
      ].filter(Boolean),
    });
    if (choice === 'edit') {
      await editExercise(entry, name);
    } else if (choice === 'swap') {
      await swapExercise(entry, name);
    } else if (choice === 'skip') {
      entry.skipped = true;
      current = null;
      save();
      draw();
      toast(`Skipped ${name}`, { actionLabel: 'Undo', onAction: () => { delete entry.skipped; save(); draw(); } });
    } else if (choice === 'unskip') {
      delete entry.skipped;
      current = null;
      save();
      draw();
    } else if (choice === 'remove') {
      const i = session.entries.indexOf(entry);
      session.entries.splice(i, 1);
      current = null;
      save();
      draw();
      toast(`Removed ${name}`, {
        actionLabel: 'Undo',
        onAction: () => { session.entries.splice(Math.min(i, session.entries.length), 0, entry); save(); draw(); },
      });
    }
  }

  // Edit the exercise's notes, weight increment and rest without leaving the workout. Saved to
  // this workout, the exercise itself, and the templates that use it:
  //   increment → every template where this exercise still had the old increment
  //   rest      → only the template this workout was started from
  async function editExercise(entry, name) {
    const target = entry.target || defaultTarget(exercises.get(entry.exerciseId), settings);
    const oldIncrement = target.incrementKg || exercises.get(entry.exerciseId).defaultIncrementKg || 2.5;
    const oldRest = target.restSec ?? settings.defaultRestSec;
    const template = session.templateId ? await get('templates', session.templateId) : null;
    const inTemplate = !!template?.exercises?.some((r) => r.exerciseId === entry.exerciseId);

    const notes = el('textarea', { class: 'input', rows: '3', maxlength: '500', 'aria-label': 'Notes', placeholder: 'Setup tips, cues, seat height…' });
    notes.value = exercises.get(entry.exerciseId).notes || '';
    const increment = stepper({ label: 'increment', value: oldIncrement, ...LIMITS.incrementKg, format: (v) => `${kg(v)} kg` });
    const rest = stepper({ label: 'rest', value: oldRest, ...LIMITS.restSec, format: formatSeconds });

    const value = await formDialog({
      title: name,
      fields: [
        field('Notes', notes, 'Shown on this exercise in every workout.'),
        field('Weight increment', increment.node, 'How much weight to add when it’s time to progress.'),
        field('Rest', rest.node, inTemplate ? `Also saved in “${template.name}” for next time.` : 'For this workout only.'),
      ],
      read: () => ({ ok: true, value: { notes: notes.value.trim(), incrementKg: increment.value, restSec: rest.value } }),
    });
    if (!value) return;

    const newIncrement = value.incrementKg !== oldIncrement;
    const newRest = value.restSec !== oldRest;
    const latest = await get('exercises', entry.exerciseId);
    const updated = { ...latest, notes: value.notes, ...(newIncrement ? { defaultIncrementKg: value.incrementKg } : {}) };
    await put('exercises', updated);
    exercises.set(updated.id, updated);

    if (newIncrement || newRest) {
      const changed = patchRows(await getAll('templates'), (row, t) => {
        if (row.exerciseId !== entry.exerciseId) return null;
        return {
          ...(newIncrement && row.incrementKg === oldIncrement ? { incrementKg: value.incrementKg } : {}),
          ...(newRest && t.id === session.templateId ? { restSec: value.restSec } : {}),
        };
      });
      await putMany('templates', changed);

      const newTarget = { ...target, incrementKg: value.incrementKg, restSec: value.restSec };
      // Not started yet: suggested weights you haven't touched follow the new increment.
      if (newIncrement && !entry.sets.some((s) => s.completedAt)) {
        const count = entry.sets.length;
        const was = buildEntry(updated, { ...target, incrementKg: oldIncrement }, history, count).sets;
        const now = buildEntry(updated, newTarget, history, count).sets;
        entry.sets.forEach((s, i) => {
          if (edited.has(s) || s.weightKg !== was[i].weightKg || s.reps !== was[i].reps) return;
          s.weightKg = now[i].weightKg;
          s.reps = now[i].reps;
          rememberPrefill(s);
        });
      }
      entry.target = newTarget;
      hintCache.delete(entry);
    }
    save();
    draw();
    toast('Exercise saved');
  }

  // Swap an exercise for another one, for this workout only (the template isn't changed).
  // No sets done yet: replaced in place. Some sets done: those stay logged under the
  // original exercise and the new one is added below it with the remaining sets.
  async function swapExercise(entry, name) {
    const oldEx = exercises.get(entry.exerciseId);
    const [newId] = await pickExercises({
      alreadyAdded: session.entries.map((e) => e.exerciseId),
      title: `Swap ${name} for…`,
      single: true,
      priorityGroup: oldEx?.muscleGroup || null,
    });
    if (!newId) return;
    for (const e of await getAll('exercises')) exercises.set(e.id, e);
    const newEx = exercises.get(newId);
    if (!newEx) return;

    const before = { entries: [...session.entries], sets: entry.sets.slice(), skipped: entry.skipped };
    const index = session.entries.indexOf(entry);
    const doneSets = entry.sets.filter((s) => s.completedAt);
    const remaining = entry.skipped ? entry.sets.length - doneSets.length : entry.sets.filter((s) => !s.completedAt).length;
    const target = { ...(entry.target || defaultTarget(newEx, settings)), incrementKg: newEx.defaultIncrementKg ?? 2.5 };
    const replacement = buildEntry(newEx, target, history, Math.max(1, remaining));
    replacement.swappedFrom = entry.exerciseId;
    replacement.sets.forEach(rememberPrefill);

    if (doneSets.length) {
      entry.sets = doneSets;
      delete entry.skipped;
      session.entries.splice(index + 1, 0, replacement);
    } else {
      session.entries.splice(index, 1, replacement);
    }
    current = { entry: replacement, set: replacement.sets[0] };
    save();
    draw({ scroll: true });
    toast(`Swapped to ${newEx.name}`, {
      actionLabel: 'Undo',
      onAction: () => {
        session.entries.splice(0, session.entries.length, ...before.entries);
        entry.sets = before.sets;
        if (before.skipped) entry.skipped = true;
        current = null;
        save();
        draw();
      },
    });
  }

  async function addExercises() {
    const ids = await pickExercises({ alreadyAdded: session.entries.map((e) => e.exerciseId), title: 'Add to workout' });
    if (!ids.length) return;
    for (const e of await getAll('exercises')) exercises.set(e.id, e);
    let firstNew = null;
    for (const id of ids) {
      const ex = exercises.get(id);
      if (!ex) continue;
      const entry = buildEntry(ex, defaultTarget(ex, settings), history);
      entry.sets.forEach(rememberPrefill);
      session.entries.push(entry);
      firstNew ||= entry;
    }
    if (firstNew?.sets[0]) current = { entry: firstNew, set: firstNew.sets[0] };
    save();
    draw({ scroll: true });
  }

  // ---------- finish / discard ----------
  async function onFinish() {
    document.activeElement?.blur?.();
    await saveChain;
    const { done, pending } = countSets(session);
    if (done === 0) {
      const c = await choiceDialog({
        title: 'Nothing logged yet',
        body: 'You haven’t completed any sets. Discard this workout?',
        choices: [
          { label: 'Discard workout', value: 'discard', style: 'danger' },
          { label: 'Keep going', value: null, style: 'plain' },
        ],
      });
      if (c === 'discard') await doDiscard();
      return;
    }
    if (pending > 0) {
      const c = await choiceDialog({
        title: 'Finish workout?',
        body: `${pending} planned set${pending === 1 ? '' : 's'} not done won’t be saved.`,
        choices: [
          { label: 'Finish workout', value: 'finish', style: 'primary' },
          { label: 'Keep going', value: null, style: 'plain' },
        ],
      });
      if (c !== 'finish') return;
    }
    finished = true;
    const result = await finishSession(session);
    stopRest();
    replace('#/summary/' + encodeURIComponent(result.id));
  }

  async function onDiscard() {
    const c = await choiceDialog({
      title: 'Discard this workout?',
      body: 'Everything logged in this workout will be deleted.',
      choices: [
        { label: 'Discard workout', value: 'discard', style: 'danger' },
        { label: 'Cancel', value: null, style: 'plain' },
      ],
    });
    if (c === 'discard') await doDiscard();
  }

  async function doDiscard() {
    finished = true;
    await saveChain;
    await discardSession(session.id);
    stopRest();
    toast('Workout discarded');
    replace('#/workout');
  }

  // ---------- screen wake lock ----------
  let wakeLock = null;
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch { /* not supported or refused: ignore */ }
  }
  const onVisibility = () => {
    if (document.visibilityState === 'visible') { requestWakeLock(); updateHeader(); }
    else save();
  };
  document.addEventListener('visibilitychange', onVisibility);
  requestWakeLock();

  const tick = setInterval(updateHeader, 1000);

  container.append(
    header,
    list,
    el('button', { class: 'btn btn-plain btn-block add-exercise', onclick: addExercises }, '+ Add exercise'),
    el('button', { class: 'link-btn link-danger discard-link', onclick: onDiscard }, 'Discard workout'));
  draw();

  return () => {
    clearInterval(tick);
    document.removeEventListener('visibilitychange', onVisibility);
    try { wakeLock?.release(); } catch { /* ignore */ }
    if (!finished) save();
  };
}
