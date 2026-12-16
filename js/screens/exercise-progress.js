// screens/exercise-progress.js — Progress for one exercise (#/exercise-progress/<id>):
// charts of top set weight, estimated 1RM and session volume (1 month / 3 months / all),
// and the current personal records.

import { get, getAll } from '../db.js';
import { el, chips, subHeader, kg, formatDate } from '../ui.js';
import { back, go } from '../nav.js';
import { exerciseSeries, exerciseRecords, E1RM_MAX_REPS } from '../logic/stats.js';
import { timeChart, inRange, CHART_COLORS } from '../components/chart.js';
import { formatVolume } from './summary.js';

export const RANGES = [{ value: 30, label: '1 month' }, { value: 91, label: '3 months' }, { value: null, label: 'All' }];
let range = 91; // remembered while the app is open

export async function render(container, [exerciseId]) {
  const [exercise, sessions] = await Promise.all([get('exercises', exerciseId), getAll('sessions')]);
  const name = exercise?.name || 'Exercise';
  container.append(subHeader(name, () => back('#/progress')));

  const series = exerciseSeries(sessions, exerciseId);
  if (!series.length) {
    container.append(el('div', { class: 'card empty' }, el('p', {}, 'No finished workouts with this exercise yet.')));
    return;
  }

  const rec = exerciseRecords(sessions, exerciseId);
  const bodyweightOnly = !rec.heaviest || rec.heaviest.set.weightKg === 0;

  const prRow = (label, value, date) => el('div', { class: 'pr-row' },
    el('div', {}, el('div', { class: 'muted small' }, label), el('div', { class: 'pr-value' }, value)),
    el('div', { class: 'muted small' }, formatDate(date)));

  const records = el('section', { class: 'card' },
    el('h2', {}, '🏆 Personal records'),
    bodyweightOnly ? null : prRow('Heaviest weight', `${kg(rec.heaviest.set.weightKg)} kg × ${rec.heaviest.set.reps}`, rec.heaviest.date),
    rec.bestE1rm ? prRow('Best estimated 1RM', `${kg(Math.round(rec.bestE1rm.value * 2) / 2)} kg`, rec.bestE1rm.date) : null,
    rec.bestE1rm ? el('div', { class: 'muted small pr-note' }, `From ${kg(rec.bestE1rm.set.weightKg)} kg × ${rec.bestE1rm.set.reps} (sets over ${E1RM_MAX_REPS} reps don’t count).`) : null,
    el('div', { class: 'muted small pr-sub' }, 'Most reps at each weight'),
    el('div', { class: 'rep-table' }, rec.repsByWeight.slice(0, 10).map((r) => el('div', { class: 'rep-cell' },
      el('span', { class: 'rep-w' }, r.weightKg ? `${kg(r.weightKg)} kg` : 'Bodyweight'),
      el('span', { class: 'rep-r' }, `× ${r.reps}`),
      el('span', { class: 'muted small' }, formatDate(r.date))))));

  const charts = el('div', {});
  let live = [];
  function drawCharts() {
    live.forEach((c) => c.destroy());
    const pts = (key) => inRange(series.filter((p) => p[key] != null).map((p) => ({ x: Date.parse(p.date), y: p[key] })), range);
    const kgFmt = (v) => `${kg(Math.round(v * 2) / 2)} kg`;
    live = [];
    if (!bodyweightOnly) {
      live.push(timeChart({ title: 'Top set weight', series: [{ label: 'Top set', points: pts('topWeight') }], yFormat: kgFmt }));
      live.push(timeChart({ title: 'Estimated 1RM', series: [{ label: 'e1RM', points: pts('e1rm'), color: CHART_COLORS.blue }], yFormat: kgFmt }));
      live.push(timeChart({ title: 'Volume per workout', series: [{ label: 'Volume', points: pts('volume'), color: CHART_COLORS.amber }], yFormat: formatVolume }));
    } else {
      live.push(timeChart({ title: 'Best set (reps)', series: [{ label: 'Reps', points: pts('topReps') }], yFormat: (v) => String(Math.round(v)) }));
    }
    const any = pts(bodyweightOnly ? 'topReps' : 'topWeight').length;
    charts.replaceChildren(...(any ? live.map((c) => c.node) : [el('p', { class: 'muted center' }, 'No workouts in this period.')]));
  }

  const rangeChips = chips({ label: 'Time range', options: RANGES, value: range, onChange: (v) => { range = v; drawCharts(); } });

  container.append(
    el('div', { class: 'filters' }, rangeChips.node),
    charts,
    records,
    el('button', { class: 'btn btn-plain btn-block', onclick: () => go('#/exercise-history/' + encodeURIComponent(exerciseId)) }, 'See every workout'));
  drawCharts();
  return () => live.forEach((c) => c.destroy());
}
