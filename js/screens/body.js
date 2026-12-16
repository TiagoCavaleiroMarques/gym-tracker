// screens/body.js — Body weight and progress photos (#/body, and the Body part of the Progress
// tab): log a weigh-in, see the readings with a smoothed trend line, set up the weekly reminder
// in Google Calendar, and jump to progress photos. Also exports logWeighIn() for the Workout tab.

import { getAll, put, remove, newId, getSettings, updateSettings } from '../db.js';
import { el, toast, chips, subHeader, formDialog, field, formatDate, localDateStamp, plural } from '../ui.js';
import { back, go } from '../nav.js';
import { withTrend, trendChange, daysSince, parseBodyweight, sortByDate, dateToMs, WEIGH_IN_EVERY_DAYS, PHOTO_EVERY_DAYS } from '../logic/bodyweight.js';
import { listPhotos } from '../logic/photos.js';
import { timeChart, inRange, CHART_COLORS } from '../components/chart.js';
import { RANGES } from './exercise-progress.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
let range = 91;

const fmtKg = (v) => `${(Math.round(v * 10) / 10).toFixed(1)} kg`;

// Dialog to add (or edit) a weigh-in. Resolves with the saved entry, 'deleted', or null.
export async function logWeighIn(existing = null) {
  const all = sortByDate(await getAll('bodyweight'));
  const last = all[all.length - 1];
  const weight = el('input', {
    class: 'input big-text', type: 'text', inputmode: 'decimal', autocomplete: 'off',
    value: existing ? String(existing.weightKg) : '', placeholder: last ? String(last.weightKg) : 'e.g. 78.4',
  });
  const date = el('input', { class: 'input', type: 'date', value: existing?.date || localDateStamp(), max: localDateStamp() });
  const notes = el('input', { class: 'input', type: 'text', maxlength: '200', placeholder: 'Optional', value: existing?.notes || '' });
  const value = await formDialog({
    title: existing ? 'Edit weigh-in' : 'Log weigh-in',
    fields: [
      field('Weight (kg)', weight, 'Morning, before eating or drinking, same scale each time.'),
      field('Date', date),
      field('Notes', notes),
    ],
    extra: existing ? [{ label: 'Delete', value: 'delete', style: 'danger' }] : [],
    read: () => {
      const w = parseBodyweight(weight.value);
      if (w == null) return { ok: false, error: 'Enter your weight in kg (e.g. 78.4).' };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return { ok: false, error: 'Pick a date.' };
      return { ok: true, value: { weightKg: w, date: date.value, notes: notes.value.trim() } };
    },
  });
  if (!value) return null;
  if (value === 'delete') {
    await remove('bodyweight', existing.id);
    toast('Weigh-in deleted', { actionLabel: 'Undo', onAction: async () => { await put('bodyweight', existing); window.dispatchEvent(new Event('gym-data-changed')); } });
    return 'deleted';
  }
  const entry = existing ? { ...existing, ...value } : { id: newId(), ...value, createdAt: new Date().toISOString() };
  await put('bodyweight', entry);
  toast(existing ? 'Weigh-in saved' : `Logged ${fmtKg(entry.weightKg)}`);
  return entry;
}

// Google Calendar "new event" page: weekly weigh-in on the chosen day at 08:00, linking to the app.
function calendarLink(dayIndex) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 0, 0);
  const jsDay = (dayIndex + 1) % 7; // Mon=0 → JS 1
  let add = (jsDay - start.getDay() + 7) % 7;
  if (add === 0 && now > start) add = 7;
  start.setDate(start.getDate() + add);
  const end = new Date(start.getTime() + 10 * 60000);
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const appUrl = location.origin + location.pathname + '#/body';
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: 'Weigh-in',
    details: `Weigh yourself before eating or drinking, then log it: ${appUrl}\nEvery 4th week: take a progress photo too.`,
    dates: `${fmt(start)}/${fmt(end)}`,
    ctz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    recur: 'RRULE:FREQ=WEEKLY',
  });
  return 'https://calendar.google.com/calendar/render?' + params.toString();
}

// Draws the Body section into `container`. Returns a cleanup function.
export async function section(container) {
  let charts = [];
  const cleanup = () => charts.forEach((c) => c.destroy());

  async function draw() {
    cleanup();
    charts = [];
    const [entries, settings, photos] = await Promise.all([getAll('bodyweight'), getSettings(), listPhotos()]);
    const points = withTrend(entries);
    const last = points[points.length - 1];
    const nodes = [];

    // --- headline + log button ---
    const since = last ? daysSince(last.date) : null;
    const change = trendChange(points, 28);
    nodes.push(el('section', { class: 'card' },
      last
        ? el('div', { class: 'stat-grid stat-grid-tight' },
          el('div', { class: 'stat' }, el('div', { class: 'stat-value' }, fmtKg(last.weightKg)), el('div', { class: 'muted small' }, `Last weigh-in · ${since === 0 ? 'today' : since === 1 ? 'yesterday' : `${since} days ago`}`)),
          el('div', { class: 'stat' }, el('div', { class: 'stat-value' }, fmtKg(last.trendKg)),
            el('div', { class: 'muted small' }, change == null ? 'Trend' : `Trend · ${change > 0 ? '+' : ''}${change.toFixed(1)} kg in 4 weeks`)))
        : el('p', { class: 'muted' }, 'No weigh-ins yet. Weigh yourself once a week, same day, first thing in the morning.'),
      since != null && since >= WEIGH_IN_EVERY_DAYS ? el('p', { class: 'nudge small' }, 'Weigh-in due.') : null,
      el('button', { class: 'btn btn-primary btn-block', onclick: async () => { if (await logWeighIn()) draw(); } }, '+ Log weigh-in')));

    // --- chart ---
    if (points.length) {
      const rangeChips = chips({ label: 'Time range', options: RANGES, value: range, onChange: (v) => { range = v; draw(); } });
      const pts = (key) => inRange(points.map((p) => ({ x: dateToMs(p.date), y: p[key] })), range);
      const shown = pts('weightKg');
      nodes.push(el('div', { class: 'filters' }, rangeChips.node));
      if (shown.length) {
        const c = timeChart({
          title: 'Body weight',
          series: [
            { label: 'Trend', points: pts('trendKg'), color: CHART_COLORS.accent, dots: false },
            { label: 'Weigh-in', points: shown, color: CHART_COLORS.muted, line: false },
          ],
          yFormat: fmtKg,
        });
        charts.push(c);
        nodes.push(c.node);
      } else nodes.push(el('p', { class: 'muted center' }, 'No weigh-ins in this period.'));
    }

    // --- photos ---
    const lastPhoto = photos[photos.length - 1];
    const photoDays = lastPhoto ? daysSince(lastPhoto.date) : null;
    nodes.push(el('section', { class: 'card' },
      el('h2', {}, 'Progress photos'),
      el('p', { class: photoDays != null && photoDays >= PHOTO_EVERY_DAYS ? 'nudge small' : 'muted small' },
        lastPhoto ? `${plural(photos.length, 'photo')} · last ${formatDate(lastPhoto.date)}${photoDays >= PHOTO_EVERY_DAYS ? ' · new photo due' : ''}` : 'One photo every 4 weeks, same spot, light and poses.'),
      el('button', { class: 'btn btn-plain btn-block', onclick: () => go('#/photos') }, photos.length ? 'Open photos' : 'Add your first photo')));

    // --- reminder ---
    const day = chips({
      label: 'Weigh-in day', options: DAYS.map((d, i) => ({ value: i, label: d })), value: settings.weighInDay ?? 6,
      onChange: (v) => updateSettings({ weighInDay: v }),
    });
    nodes.push(el('section', { class: 'card' },
      el('h2', {}, 'Weekly reminder'),
      el('p', { class: 'muted small' }, 'Pick your weigh-in day, then add a repeating 8:00 reminder to Google Calendar (you can change the time there). It links back to this screen.'),
      day.node,
      el('button', { class: 'btn btn-plain btn-block reminder-btn', onclick: () => window.open(calendarLink(day.value), '_blank', 'noopener') }, 'Add to Google Calendar')));

    // --- list ---
    if (points.length) {
      nodes.push(el('h2', { class: 'section-title' }, 'All weigh-ins'),
        el('div', { class: 'list' }, [...points].reverse().map((p) => el('button', {
          class: 'list-item list-item-compact',
          onclick: async () => { if (await logWeighIn(entries.find((e) => e.id === p.id))) draw(); },
        },
        el('div', { class: 'list-item-main' },
          el('div', { class: 'list-item-title' }, fmtKg(p.weightKg)),
          el('div', { class: 'muted small' }, formatDate(p.date + 'T12:00:00') + (p.notes ? ` · ${p.notes}` : ''))),
        el('span', { class: 'chevron', 'aria-hidden': 'true' }, '›')))));
    }

    container.replaceChildren(...nodes);
  }

  const onChanged = () => draw();
  window.addEventListener('gym-data-changed', onChanged);
  await draw();
  return () => { cleanup(); window.removeEventListener('gym-data-changed', onChanged); };
}

export async function render(container) {
  const inner = el('div', {});
  container.append(subHeader('Body', () => back('#/progress')), inner);
  return section(inner);
}
