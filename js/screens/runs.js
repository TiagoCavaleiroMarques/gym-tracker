// screens/runs.js — Running (#/runs, and the Runs part of the Progress tab): 1K / 5K / 10K
// records (tap one to enter or correct it by hand), a pace chart, the list of runs, adding a
// run by hand, and importing Strava's "Download your account" ZIP. Also exports logRun() for the Workout tab.

import { getAll, put, remove, newId, getSettings, updateSettings } from '../db.js';
import { el, toast, chips, subHeader, formDialog, field, messageDialog, formatDate, localDateStamp, plural } from '../ui.js';
import { back } from '../nav.js';
import { DISTANCES, runPRs, newRunPRs, isAverageEffort, effortsFromTotals, formatTime, formatPace, formatKm, paceOf, parseDuration } from '../logic/runs.js';
import { importStravaZip } from '../logic/strava.js';
import { timeChart, inRange, CHART_COLORS } from '../components/chart.js';
import { RANGES } from './exercise-progress.js';

let range = null;
let showAll = false;

const changed = () => window.dispatchEvent(new Event('gym-data-changed'));

function toLocalInput(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Dialog to add or edit a run. Resolves with the saved run, 'deleted', or null.
export async function logRun(existing = null) {
  const name = el('input', { class: 'input', type: 'text', maxlength: '80', placeholder: 'Run', value: existing?.name || '' });
  const when = el('input', { class: 'input', type: 'datetime-local', value: toLocalInput(existing?.startedAt || new Date().toISOString()) });
  const dist = el('input', { class: 'input', type: 'text', inputmode: 'decimal', placeholder: 'e.g. 5.0', value: existing ? String(Math.round(existing.distanceM) / 1000) : '' });
  const time = el('input', { class: 'input', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 24:30 or 1:02:15', value: existing ? formatTime(existing.durationSec) : '' });
  // Fastest stretches: filled in when they came from GPS or were typed in; empty = average pace.
  const splits = DISTANCES.map((d) => {
    const old = existing?.bestEfforts?.[d.key];
    const known = old && !isAverageEffort(existing, d.key) ? old : null;
    return { ...d, known, input: el('input', {
      class: 'input', type: 'text', inputmode: 'numeric', 'aria-label': `Fastest ${d.label}`, placeholder: 'auto', value: known ? formatTime(known) : '',
    }) };
  });
  const value = await formDialog({
    title: existing ? 'Edit run' : 'Add run',
    fields: [
      field('Distance (km)', dist),
      field('Time', time, 'Minutes:seconds, or hours:minutes:seconds.'),
      field('Fastest stretches (optional)',
        el('div', { class: 'split-row' }, splits.map((s) => el('label', { class: 'split' }, el('span', { class: 'muted small' }, s.label), s.input))),
        'Your quickest 1K, 5K or 10K inside this run. Empty = average pace.'),
      field('When', when),
      field('Name', name),
    ],
    extra: existing ? [{ label: 'Delete run', value: 'delete', style: 'danger' }] : [],
    read: () => {
      const km = parseFloat(dist.value.replace(',', '.'));
      if (!Number.isFinite(km) || km <= 0 || km > 500) return { ok: false, error: 'Enter the distance in km.' };
      const sec = parseDuration(time.value);
      if (!sec) return { ok: false, error: 'Enter the time, e.g. 24:30.' };
      const d = new Date(when.value);
      if (Number.isNaN(d.getTime())) return { ok: false, error: 'Pick when you ran.' };
      const distanceM = Math.round(km * 1000);
      const sameTotals = existing && existing.distanceM === distanceM && existing.durationSec === sec;
      const typed = {};
      let splitsChanged = false;
      for (const s of splits) {
        const text = s.input.value.trim();
        const t = text ? parseDuration(text) : null;
        if (text && !t) return { ok: false, error: `Check the ${s.label} time, e.g. 24:30.` };
        if (t !== s.known) splitsChanged = true;
        if (!t) continue;
        if (!sameTotals || t !== s.known) {
          if (distanceM < s.m) return { ok: false, error: `This run is shorter than ${s.label}. Clear its ${s.label} time.` };
          if (t > sec) return { ok: false, error: `The ${s.label} time is longer than the whole run.` };
        }
        typed[s.key] = t;
      }
      const value = { distanceM, durationSec: sec, startedAt: d.toISOString(), name: name.value.trim() || 'Run' };
      if (!sameTotals || splitsChanged) {
        value.bestEfforts = { ...effortsFromTotals(distanceM, sec), ...typed };
        value.effortsFrom = !Object.keys(typed).length ? 'average' : (!splitsChanged && existing?.effortsFrom === 'gps' ? 'gps' : 'manual');
      }
      return { ok: true, value };
    },
  });
  if (!value) return null;
  if (value === 'delete') {
    await remove('runs', existing.id);
    toast('Run deleted', { actionLabel: 'Undo', onAction: async () => { await put('runs', existing); changed(); } });
    return 'deleted';
  }
  const run = existing
    ? { ...existing, ...value }
    : { id: newId(), source: 'manual', externalId: null, ...value, createdAt: new Date().toISOString() };
  await put('runs', run);
  const prs = newRunPRs(run, await getAll('runs'), (await getSettings()).runRecords);
  toast(prs.length ? `🏆 New PR: ${prs.join(', ')}` : existing ? 'Run saved' : 'Run added');
  return run;
}

// Dialog to enter or correct one record by hand. Resolves true if something changed.
async function editRecord({ key, label }, pr) {
  const typed = (await getSettings()).runRecords?.[key];
  const time = el('input', { class: 'input big-text', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 24:30', value: pr ? formatTime(pr.sec) : '' });
  const date = el('input', { class: 'input', type: 'date', max: localDateStamp(), value: localDateStamp(pr ? new Date(pr.date) : new Date()) });
  const value = await formDialog({
    title: `${label} record`,
    fields: [
      field('Time', time, 'Minutes:seconds, or hours:minutes:seconds.'),
      field('Date', date),
      el('p', { class: 'muted small' }, 'Counts as your best up to that day. A faster run after it takes over by itself.'),
    ],
    extra: [
      pr?.run ? { label: 'Open the run it came from', value: 'run' } : null,
      typed ? { label: 'Remove, use my runs instead', value: 'clear', style: 'danger' } : null,
    ].filter(Boolean),
    read: () => {
      const sec = parseDuration(time.value);
      if (!sec) return { ok: false, error: 'Enter the time, e.g. 24:30.' };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value) || date.value > localDateStamp()) return { ok: false, error: 'Pick the date (today or earlier).' };
      return { ok: true, value: { sec, date: date.value } };
    },
  });
  if (!value) return false;
  if (value === 'run') return !!(await logRun(pr.run));

  const write = async (record) => {
    const runRecords = { ...(await getSettings()).runRecords };
    if (record) runRecords[key] = record;
    else delete runRecords[key];
    await updateSettings({ runRecords });
    return runRecords;
  };
  if (value === 'clear') {
    await write(null);
    toast(`${label} record removed`, { actionLabel: 'Undo', onAction: async () => { await write(typed); changed(); } });
    return true;
  }
  const current = runPRs(await getAll('runs'), await write(value))[key];
  toast(current.run
    ? `Saved, but your run on ${formatDate(current.date)} is faster (${formatTime(current.sec)})`
    : `${label} record saved`);
  return true;
}

async function onImportFile(file, onDone) {
  const status = el('p', { class: 'muted' }, 'Opening the ZIP…');
  const root = document.getElementById('modal-root');
  const overlay = el('div', { class: 'overlay' }, el('div', { class: 'dialog' }, el('h2', {}, 'Importing from Strava'), status));
  root.append(overlay);
  try {
    const existing = await getAll('runs');
    const known = new Set(existing.filter((r) => r.externalId).map((r) => String(r.externalId)));
    const result = await importStravaZip(file, known, (done, total) => { status.textContent = `Reading runs… ${done} of ${total}`; });
    const now = new Date().toISOString();
    for (const r of result.runs) await put('runs', { id: newId(), ...r, createdAt: now });
    overlay.remove();
    await messageDialog('Strava import done', [
      `${plural(result.runs.length, 'new run')} added.`,
      result.skipped ? `${plural(result.skipped, 'run')} were already here and were skipped.` : null,
      result.runs.length ? `${result.withGps} had a GPS file, so their fastest 1K / 5K / 10K stretches were found. The others use their average pace.` : null,
    ].filter(Boolean).join(' '));
  } catch (err) {
    console.error(err);
    overlay.remove();
    await messageDialog('Couldn’t import this file', err.message || String(err));
  }
  onDone();
}

// Draws the Runs section into `container`. Returns a cleanup function.
export async function section(container) {
  let charts = [];
  const cleanup = () => charts.forEach((c) => c.destroy());

  const fileInput = el('input', {
    type: 'file', hidden: true, // no type filter: some Android pickers grey out ZIPs
    onchange: (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onImportFile(f, draw); },
  });

  async function draw() {
    cleanup();
    charts = [];
    const runs = (await getAll('runs')).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const prs = runPRs(runs, (await getSettings()).runRecords);
    const nodes = [];

    // --- records ---
    nodes.push(el('section', { class: 'card' },
      el('h2', {}, '🏆 Running records'),
      el('div', { class: 'run-prs' }, DISTANCES.map((distance) => {
        const { key, label, m } = distance;
        const pr = prs[key];
        return el('button', {
          class: 'run-pr', 'aria-label': `${label} record: ${pr ? formatTime(pr.sec) : 'none'}. Tap to edit`,
          onclick: async () => { if (await editRecord(distance, pr)) draw(); },
        },
        el('div', { class: 'run-pr-label' }, label),
        el('div', { class: 'pr-value' }, pr ? formatTime(pr.sec) : '—'),
        pr ? el('div', { class: 'muted small' }, formatPace(pr.sec / (m / 1000))) : el('div', { class: 'muted small' }, 'Tap to add'),
        pr ? el('div', { class: 'muted small' }, formatDate(pr.date)) : null,
        pr?.run && isAverageEffort(pr.run, key) ? el('div', { class: 'muted small' }, '≈ avg pace') : null,
        pr && !pr.run ? el('div', { class: 'muted small' }, 'by hand') : null);
      })),
      el('p', { class: 'muted small' }, 'Tap a record to enter or correct it. Otherwise it’s the fastest stretch in your runs; “≈ avg pace” means the run had no GPS file, so its average pace is used.')));

    nodes.push(el('div', { class: 'shortcut-row' },
      el('button', { class: 'btn btn-primary', onclick: async () => { if (await logRun()) draw(); } }, '+ Add run'),
      el('button', { class: 'btn btn-plain', onclick: () => fileInput.click() }, 'Import Strava'),
      fileInput));

    if (!runs.length) {
      nodes.push(el('section', { class: 'card' },
        el('h2', {}, 'Get your runs from Strava'),
        el('ol', { class: 'steps' },
          el('li', {}, 'In a web browser (not the Strava app), open strava.com and log in.'),
          el('li', {}, 'Settings → My Account → under “Download your account”, tap Get Started.'),
          el('li', {}, 'Tap Request download (or Request your archive).'),
          el('li', {}, 'Strava emails you a link (can take a few hours). Download the ZIP to this phone.'),
          el('li', {}, 'Come back here, tap Import Strava and pick the ZIP.')),
        el('p', { class: 'muted small' }, 'The ZIP is read on this phone only. Re-import a newer export any time: runs already here are skipped.')));
    } else {
      // --- pace chart ---
      const rangeChips = chips({ label: 'Time range', options: RANGES, value: range, onChange: (v) => { range = v; draw(); } });
      const pacePts = inRange(runs.filter((r) => paceOf(r)).map((r) => ({ x: Date.parse(r.startedAt), y: paceOf(r) })).reverse(), range);
      const fivePts = inRange(runs.filter((r) => r.bestEfforts?.['5000']).map((r) => ({ x: Date.parse(r.startedAt), y: r.bestEfforts['5000'] / 5 })).reverse(), range);
      nodes.push(el('div', { class: 'filters' }, rangeChips.node));
      if (pacePts.length) {
        const c = timeChart({
          title: 'Pace (faster is higher)',
          series: [
            { label: 'Average pace', points: pacePts, color: CHART_COLORS.muted, line: false },
            { label: 'Best 5K pace', points: fivePts, color: CHART_COLORS.accent },
          ],
          yFormat: (v) => formatPace(v, false),
          reverse: true,
        });
        charts.push(c);
        nodes.push(c.node);
      } else nodes.push(el('p', { class: 'muted center' }, 'No runs in this period.'));

      // --- list ---
      const shown = showAll ? runs : runs.slice(0, 15);
      nodes.push(el('h2', { class: 'section-title' }, `Runs (${runs.length})`),
        el('div', { class: 'list' }, shown.map((r) => el('button', {
          class: 'list-item list-item-compact',
          onclick: async () => { if (await logRun(r)) draw(); },
        },
        el('div', { class: 'list-item-main' },
          el('div', { class: 'list-item-title' }, r.name || 'Run', r.source === 'strava' ? el('span', { class: 'badge' }, 'Strava') : null),
          el('div', { class: 'muted small' }, `${formatDate(r.startedAt)} · ${formatKm(r.distanceM)} · ${formatTime(r.durationSec)} · ${formatPace(paceOf(r))}`)),
        el('span', { class: 'chevron', 'aria-hidden': 'true' }, '›')))),
        runs.length > shown.length ? el('button', { class: 'btn btn-plain btn-block', onclick: () => { showAll = true; draw(); } }, `Show all ${runs.length} runs`) : null);
    }

    container.replaceChildren(...nodes.filter(Boolean));
  }

  const onChanged = () => draw();
  window.addEventListener('gym-data-changed', onChanged);
  await draw();
  return () => { cleanup(); window.removeEventListener('gym-data-changed', onChanged); };
}

export async function render(container) {
  const inner = el('div', {});
  container.append(subHeader('Runs', () => back('#/progress')), inner);
  return section(inner);
}
