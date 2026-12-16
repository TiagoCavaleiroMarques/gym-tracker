// screens/runs.js — Running (#/runs, and the Runs part of the Progress tab): 1K / 5K / 10K
// records, a pace chart, the list of runs, adding a run by hand, and importing Strava's
// "Download your account" ZIP. Also exports logRun() for the Workout tab.

import { getAll, put, remove, newId } from '../db.js';
import { el, toast, chips, subHeader, formDialog, field, messageDialog, formatDate, plural } from '../ui.js';
import { back } from '../nav.js';
import { DISTANCES, runPRs, newRunPRs, effortsFromTotals, formatTime, formatPace, formatKm, paceOf, parseDuration } from '../logic/runs.js';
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
  const gps = existing?.effortsFrom === 'gps';
  const value = await formDialog({
    title: existing ? 'Edit run' : 'Add run',
    fields: [
      field('Distance (km)', dist),
      field('Time', time, 'Minutes:seconds, or hours:minutes:seconds.'),
      field('When', when),
      field('Name', name),
      gps ? el('p', { class: 'muted small' }, 'Changing distance or time replaces the GPS-based splits with the run’s average pace.') : null,
    ],
    extra: existing ? [{ label: 'Delete run', value: 'delete', style: 'danger' }] : [],
    read: () => {
      const km = parseFloat(dist.value.replace(',', '.'));
      if (!Number.isFinite(km) || km <= 0 || km > 500) return { ok: false, error: 'Enter the distance in km.' };
      const sec = parseDuration(time.value);
      if (!sec) return { ok: false, error: 'Enter the time, e.g. 24:30.' };
      const d = new Date(when.value);
      if (Number.isNaN(d.getTime())) return { ok: false, error: 'Pick when you ran.' };
      return { ok: true, value: { distanceM: Math.round(km * 1000), durationSec: sec, startedAt: d.toISOString(), name: name.value.trim() || 'Run' } };
    },
  });
  if (!value) return null;
  if (value === 'delete') {
    await remove('runs', existing.id);
    toast('Run deleted', { actionLabel: 'Undo', onAction: async () => { await put('runs', existing); changed(); } });
    return 'deleted';
  }
  let run;
  if (existing) {
    run = { ...existing, ...value };
    const sameTotals = existing.distanceM === value.distanceM && existing.durationSec === value.durationSec;
    if (!sameTotals || existing.effortsFrom !== 'gps') {
      run.bestEfforts = effortsFromTotals(run.distanceM, run.durationSec);
      run.effortsFrom = 'average';
    }
  } else {
    run = { id: newId(), source: 'manual', externalId: null, ...value, bestEfforts: effortsFromTotals(value.distanceM, value.durationSec), effortsFrom: 'average', createdAt: new Date().toISOString() };
  }
  await put('runs', run);
  const prs = newRunPRs(run, await getAll('runs'));
  toast(prs.length ? `🏆 New PR: ${prs.join(', ')}` : existing ? 'Run saved' : 'Run added');
  return run;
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
    const prs = runPRs(runs);
    const nodes = [];

    // --- records ---
    nodes.push(el('section', { class: 'card' },
      el('h2', {}, '🏆 Running records'),
      el('div', { class: 'run-prs' }, DISTANCES.map(({ key, label, m }) => {
        const pr = prs[key];
        return el('div', { class: 'run-pr' },
          el('div', { class: 'run-pr-label' }, label),
          el('div', { class: 'pr-value' }, pr ? formatTime(pr.sec) : '—'),
          pr ? el('div', { class: 'muted small' }, formatPace(pr.sec / (m / 1000))) : null,
          pr ? el('div', { class: 'muted small' }, formatDate(pr.run.startedAt)) : null,
          pr && pr.run.effortsFrom !== 'gps' ? el('div', { class: 'muted small' }, '≈ avg pace') : null);
      })),
      el('p', { class: 'muted small' }, 'Fastest stretch of each distance, also inside longer runs (from the GPS track). “≈ avg pace” means the run had no GPS file, so its average pace is used.')));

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
