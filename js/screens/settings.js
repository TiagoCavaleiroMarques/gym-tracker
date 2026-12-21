// screens/settings.js — The Settings tab: links to Exercises/Templates, backup (export/import),
// default rest time, storage protection status, automatic safety copies, and app version.

import {
  getAll, putMany, getSettings, updateSettings, exportData, parseBackup, applyImport, dataSummary,
  listSnapshots, snapshotAsBackup, SCHEMA_VERSION,
} from '../db.js';
import {
  el, toast, choiceDialog, messageDialog, downloadJSON, localDateStamp,
  formatDate, formatDateTime, daysAgo, formatSeconds, plural,
} from '../ui.js';
import { APP_VERSION } from '../version.js';
import { go, refresh } from '../nav.js';
import { patchRows, rowsWithRest, isIn } from '../logic/templates.js';

const BACKUP_NUDGE_DAYS = 14;
const REST_STEP = 15;
const REST_MIN = 15;
const REST_MAX = 600;

let rerender = null;

export async function render(container) {
  rerender = () => { container.replaceChildren(); render(container); };

  const [settings, summary, snapshots, templates] = await Promise.all([getSettings(), dataSummary(), listSnapshots(), getAll('templates')]);
  const hasData = summary.exercises + summary.templates + summary.sessions > 0;

  container.append(
    el('header', { class: 'screen-header' }, el('h1', {}, 'Settings')),
    librarySection(),
    backupSection(settings, hasData),
    restSection(settings, templates),
    await storageSection(summary),
    snapshotSection(snapshots),
    el('p', { class: 'muted small center' }, `Ascent ${APP_VERSION} · data format v${SCHEMA_VERSION}`)
  );
}

// ---------- Library ----------

function librarySection() {
  return el('section', { class: 'card' },
    el('h2', {}, 'Library'),
    el('div', { class: 'shortcut-row' },
      el('button', { class: 'btn btn-plain', onclick: () => go('#/exercises') }, 'Exercises'),
      el('button', { class: 'btn btn-plain', onclick: () => go('#/templates') }, 'Templates')));
}

// ---------- Backup ----------

function backupSection(settings, hasData) {
  let status;
  let nudge = false;
  if (!settings.lastBackupAt) {
    status = 'Last backup: never';
    nudge = hasData;
  } else {
    const d = daysAgo(settings.lastBackupAt);
    status = 'Last backup: ' + (d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`);
    nudge = d > BACKUP_NUDGE_DAYS;
  }

  const fileInput = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: onFileChosen });

  return el('section', { class: 'card' },
    el('h2', {}, 'Backup'),
    el('p', { class: nudge ? 'nudge' : 'muted' }, status),
    nudge ? el('p', { class: 'muted small' }, 'Your data lives only on this phone. A backup file keeps it safe if the phone is lost or reset.') : null,
    el('div', { class: 'stack' },
      el('button', { class: 'btn btn-primary btn-block', onclick: onExport }, 'Export backup'),
      el('button', { class: 'btn btn-plain btn-block', onclick: () => fileInput.click() }, 'Import backup'),
      fileInput),
    el('p', { class: 'muted small' }, 'Export saves a file to your phone’s Downloads folder. Copy it to Google Drive or email it to yourself to keep it safe.'),
    el('p', { class: 'muted small' }, 'Progress photos are too big for this file: back them up from Progress → Body → Open photos.')
  );
}

async function onExport() {
  try {
    const backup = await exportData();
    downloadJSON(backup, `gym-backup-${localDateStamp()}.json`);
    await updateSettings({ lastBackupAt: new Date().toISOString() });
    toast('Backup saved to Downloads');
    rerender?.();
  } catch (err) {
    console.error(err);
    messageDialog('Export failed', err.message || String(err));
  }
}

async function onFileChosen(e) {
  const input = e.target;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  const text = await file.text();
  const parsed = await parseBackup(text);
  if (!parsed.ok) {
    await messageDialog('Can’t import this file', parsed.error);
    return;
  }

  const s = parsed.summary;
  const current = await dataSummary();
  const range = s.firstSession
    ? `Workouts from ${formatDate(s.firstSession)} to ${formatDate(s.lastSession)}.`
    : 'No finished workouts.';

  const body = [
    el('p', {}, `Backup from ${formatDateTime(parsed.backup.exportedAt) || 'unknown date'}:`),
    el('ul', { class: 'summary-list' },
      el('li', {}, plural(s.exercises, 'exercise')),
      el('li', {}, plural(s.templates, 'template')),
      el('li', {}, plural(s.sessions, 'workout')),
      el('li', {}, plural(s.bodyweight || 0, 'weigh-in')),
      el('li', {}, plural(s.runs || 0, 'run'))),
    el('p', { class: 'muted small' }, range),
    el('p', { class: 'muted small' }, `On this phone now: ${plural(current.exercises, 'exercise')}, ${plural(current.templates, 'template')}, ${plural(current.sessions, 'workout')}.`),
    parsed.unknownSections.length
      ? el('p', { class: 'nudge small' }, `This file also contains sections this version doesn’t understand (${parsed.unknownSections.join(', ')}). They will not be imported.`)
      : null,
    el('p', { class: 'small' }, 'Replace: this phone ends up exactly like the backup. Merge: adds anything from the backup that’s missing here and keeps everything already on this phone.'),
    el('p', { class: 'muted small' }, 'A safety copy of your current data is saved first either way. Progress photos aren’t affected (they have their own backup).'),
  ];

  const mode = await choiceDialog({
    title: 'Import backup?',
    body,
    choices: [
      { label: 'Replace all my data', value: 'replace', style: 'danger' },
      { label: 'Merge', value: 'merge', style: 'primary' },
      { label: 'Cancel', value: null, style: 'plain' },
    ],
  });
  if (!mode) return;

  try {
    const { added } = await applyImport(parsed.backup, mode);
    toast(mode === 'replace' ? 'Backup restored' : `Merged — ${plural(added, 'item')} added`);
    rerender?.();
  } catch (err) {
    console.error(err);
    messageDialog('Import failed', `Nothing was changed. (${err.message || err})`);
  }
}

// ---------- Default rest time ----------

function restSection(settings, templates) {
  let value = settings.defaultRestSec;
  // Exercises on the default when this screen opened. They follow every change made here;
  // exercises you gave a rest time of their own are left alone, even if the default passes it.
  const followers = rowsWithRest(templates, value);
  const display = el('span', { class: 'stepper-value' }, formatSeconds(value));
  const others = el('div', {});

  let saving = Promise.resolve();
  const queue = (work) => {
    saving = saving.then(work).catch((err) => { console.error(err); toast('Couldn’t save — ' + (err.message || err)); });
    return saving;
  };

  const change = (delta) => {
    value = Math.min(REST_MAX, Math.max(REST_MIN, value + delta));
    display.textContent = formatSeconds(value);
    const restSec = value;
    queue(async () => {
      await putMany('templates', patchRows(await getAll('templates'), (row, t) => (isIn(followers, t, row) ? { restSec } : null)));
      await updateSettings({ defaultRestSec: restSec });
      await drawOthers();
    });
  };

  // How many exercises have a different rest time, with a button to bring them all in line.
  async function drawOthers() {
    const now = await getAll('templates');
    const total = now.reduce((n, t) => n + (t.exercises || []).length, 0);
    const different = total - rowsWithRest(now, value).size;
    others.replaceChildren(...(different ? [
      el('p', { class: 'small' }, `${different} of ${plural(total, 'exercise')} in your templates ${different === 1 ? 'has' : 'have'} a different rest time.`),
      el('button', { class: 'btn btn-plain btn-block', onclick: setAll }, `Use ${formatSeconds(value)} for all exercises`),
    ] : []));
  }

  function setAll() {
    const restSec = value;
    queue(async () => {
      const before = await getAll('templates');
      const changed = patchRows(before, () => ({ restSec }));
      await putMany('templates', changed);
      rerender?.();
      toast(`All exercises now rest ${formatSeconds(restSec)}`, {
        actionLabel: 'Undo',
        onAction: async () => {
          const old = new Map(before.flatMap((t) => (t.exercises || []).map((r) => [`${t.id}|${r.exerciseId}`, r.restSec])));
          await putMany('templates', patchRows(await getAll('templates'), (row, t) => {
            const key = `${t.id}|${row.exerciseId}`;
            return old.has(key) ? { restSec: old.get(key) } : null;
          }));
          refresh();
        },
      });
    });
  }

  drawOthers();

  return el('section', { class: 'card' },
    el('h2', {}, 'Default rest time'),
    el('p', { class: 'muted small' }, 'Used for new exercises and for every template exercise still on the default. Applies from your next workout.'),
    el('div', { class: 'stepper' },
      el('button', { class: 'btn btn-step', 'aria-label': 'Less rest', onclick: () => change(-REST_STEP) }, '−15s'),
      display,
      el('button', { class: 'btn btn-step', 'aria-label': 'More rest', onclick: () => change(REST_STEP) }, '+15s')),
    others,
    el('p', { class: 'muted small' }, 'To give one exercise its own rest time: during a workout tap ⋯ on the exercise, or open its template and tap the exercise.')
  );
}

// ---------- Storage ----------

async function storageSection(summary) {
  let persisted = null;
  try { persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null; } catch { /* ignore */ }

  let statusNode;
  if (persisted === true) {
    statusNode = el('p', { class: 'ok' }, '✓ Protected — Chrome won’t clear your data to free up space.');
  } else if (persisted === false) {
    statusNode = el('div', {},
      el('p', { class: 'nudge' }, 'Not protected yet — Chrome could clear the data if the phone runs very low on space.'),
      el('p', { class: 'muted small' }, 'This usually becomes protected automatically once the app is installed to your home screen and used for a while.'),
      el('button', {
        class: 'btn btn-plain btn-block',
        onclick: async () => {
          const ok = await navigator.storage.persist().catch(() => false);
          toast(ok ? 'Storage protected' : 'Chrome didn’t allow it yet — keep using the app and export backups');
          rerender?.();
        },
      }, 'Ask Chrome to protect it'));
  } else {
    statusNode = el('p', { class: 'muted' }, 'Storage protection isn’t available in this browser.');
  }

  return el('section', { class: 'card' },
    el('h2', {}, 'Storage'),
    statusNode,
    el('p', { class: 'muted small' }, `Stored on this phone: ${plural(summary.exercises, 'exercise')}, ${plural(summary.templates, 'template')}, ${plural(summary.sessions, 'workout')}, ${plural(summary.bodyweight, 'weigh-in')}, ${plural(summary.runs, 'run')}.`)
  );
}

// ---------- Safety copies ----------

function snapshotSection(snapshots) {
  const intro = el('p', { class: 'muted small' },
    'The app automatically keeps a copy of your data before every data update and every import. You can download one as a backup file and import it to undo a mistake.');

  if (!snapshots.length) {
    return el('section', { class: 'card' }, el('h2', {}, 'Safety copies'), intro, el('p', { class: 'muted' }, 'None yet.'));
  }

  return el('section', { class: 'card' },
    el('h2', {}, 'Safety copies'),
    intro,
    el('ul', { class: 'snapshot-list' },
      snapshots.map((snap) => el('li', {},
        el('div', {},
          el('div', {}, formatDateTime(snap.createdAt)),
          el('div', { class: 'muted small' }, snap.reason)),
        el('button', {
          class: 'btn btn-plain btn-small',
          onclick: () => {
            downloadJSON(snapshotAsBackup(snap), `gym-safety-copy-${localDateStamp(new Date(snap.createdAt))}.json`);
            toast('Safety copy saved to Downloads');
          },
        }, 'Download'))))
  );
}
