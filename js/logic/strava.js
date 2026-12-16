// logic/strava.js — Turns Strava's "Download your account" ZIP into runs.
// Reads activities.csv for the list of activities, keeps the runs, and for each run reads its
// original GPS file (FIT, GPX or TCX, possibly .gz) to find the fastest 1K / 5K / 10K inside it.
// Everything happens on the phone; nothing is uploaded anywhere.

import { listZip, readZipEntry, gunzip } from './zip.js';
import { parseFit } from './fit.js';
import { effortsFromTrack, effortsFromTotals, trackFromPoints } from './runs.js';

// ---------- CSV ----------

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

// Strava writes dates like "Dec 14, 2026, 6:00:00 PM" in UTC.
export function parseStravaDate(text) {
  const m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4}),? (\d{1,2}):(\d{2}):(\d{2})\s*([AaPp][Mm])?$/.exec(String(text).trim());
  if (m && MONTHS[m[1].toLowerCase()] != null) {
    let h = Number(m[4]);
    if (m[7]) { const pm = m[7].toLowerCase() === 'pm'; if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
    return new Date(Date.UTC(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2]), h, Number(m[5]), Number(m[6]))).toISOString();
  }
  const t = Date.parse(text);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

const num = (s) => {
  const n = parseFloat(String(s ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

const RUN_TYPES = /run|corrida|carrera|course|lauf|corsa|hardloop/i;

// activities.csv → [{ externalId, startedAt, name, type, distanceM, durationSec, filename }] (runs only)
export function runsFromCsv(text) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name) => header.indexOf(name);
  const cols = (name) => header.reduce((a, h, i) => (h === name ? [...a, i] : a), []);
  const idCol = col('activity id');
  const dateCol = col('activity date');
  const nameCol = col('activity name');
  const typeCol = col('activity type');
  const elapsedCol = col('elapsed time');
  const fileCol = col('filename');
  const distCols = cols('distance');
  if (idCol < 0 || typeCol < 0) throw new Error('activities.csv doesn’t have the columns this app expects (Activity ID, Activity Type).');

  const out = [];
  for (const r of rows.slice(1)) {
    const type = r[typeCol] || '';
    if (!RUN_TYPES.test(type)) continue;
    // Strava has two Distance columns: the first in km, a later one in metres.
    let distanceM = null;
    if (distCols.length > 1) distanceM = num(r[distCols[distCols.length - 1]]);
    if (distanceM == null && distCols.length) {
      const first = num(r[distCols[0]]);
      if (first != null) distanceM = first < 200 ? first * 1000 : first;
    }
    out.push({
      externalId: String(r[idCol]).trim(),
      startedAt: dateCol >= 0 ? parseStravaDate(r[dateCol]) : null,
      name: nameCol >= 0 ? r[nameCol] : '',
      type,
      distanceM,
      durationSec: elapsedCol >= 0 ? num(r[elapsedCol]) : null,
      filename: fileCol >= 0 ? (r[fileCol] || '').trim() : '',
    });
  }
  return out;
}

// ---------- GPS files ----------

const childText = (node, tag) => node.getElementsByTagName(tag)[0]?.textContent ?? null;

function parseGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const pts = [...doc.getElementsByTagName('trkpt')].map((p) => ({
    lat: parseFloat(p.getAttribute('lat')),
    lon: parseFloat(p.getAttribute('lon')),
    t: Date.parse(childText(p, 'time')) / 1000,
  }));
  return { track: trackFromPoints(pts), startSec: pts.find((p) => Number.isFinite(p.t))?.t ?? null };
}

function parseTcx(text) {
  const doc = new DOMParser().parseFromString(text.trim(), 'application/xml');
  const tps = [...doc.getElementsByTagName('Trackpoint')];
  const withDist = tps.map((p) => ({ t: Date.parse(childText(p, 'Time')) / 1000, d: parseFloat(childText(p, 'DistanceMeters')) }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.d));
  const startSec = tps.length ? Date.parse(childText(tps[0], 'Time')) / 1000 : null;
  if (withDist.length > 1) return { track: monotonic(withDist), startSec };
  const pts = tps.map((p) => ({
    t: Date.parse(childText(p, 'Time')) / 1000,
    lat: parseFloat(childText(p, 'LatitudeDegrees')),
    lon: parseFloat(childText(p, 'LongitudeDegrees')),
  }));
  return { track: trackFromPoints(pts), startSec };
}

function fromFit(bytes) {
  const { records, session } = parseFit(bytes);
  const withDist = records.filter((r) => r.d != null);
  const track = withDist.length > 1
    ? monotonic(withDist.map((r) => ({ t: r.t, d: r.d })))
    : trackFromPoints(records.filter((r) => r.lat != null));
  return { track, startSec: session?.startTime ?? records[0]?.t ?? null };
}

// Keep only samples where time and distance move forward.
function monotonic(points) {
  const out = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (prev && (p.t <= prev.t || p.d < prev.d)) continue;
    out.push(p);
  }
  return out;
}

// Bytes of an activity file (by its name) → { track, startSec }.
export async function parseActivityFile(name, bytes) {
  let lower = name.toLowerCase();
  if (lower.endsWith('.gz')) { bytes = await gunzip(bytes); lower = lower.slice(0, -3); }
  if (lower.endsWith('.fit')) return fromFit(bytes);
  const text = new TextDecoder().decode(bytes);
  if (lower.endsWith('.gpx')) return parseGpx(text);
  if (lower.endsWith('.tcx')) return parseTcx(text);
  return { track: [], startSec: null };
}

// ---------- the whole import ----------

// Reads the ZIP and returns new runs (skipping Strava activity ids in `knownIds`).
// onProgress(done, total) is called as files are read.
export async function importStravaZip(file, knownIds, onProgress = () => {}) {
  const entries = await listZip(file);
  const csvEntry = entries.find((e) => /(^|\/)activities\.csv$/i.test(e.name));
  if (!csvEntry) throw new Error('No activities.csv in this ZIP. Is it the Strava “Download your account” file?');
  const csvText = new TextDecoder().decode(await readZipEntry(file, csvEntry));
  const all = runsFromCsv(csvText);
  const fresh = all.filter((r) => !knownIds.has(r.externalId));
  const byName = new Map(entries.map((e) => [e.name.replace(/^.*?(activities\/)/i, '$1').toLowerCase(), e]));

  const runs = [];
  let gps = 0;
  for (let i = 0; i < fresh.length; i++) {
    const r = fresh[i];
    onProgress(i, fresh.length);
    let efforts = {};
    let source = 'average';
    let startedAt = r.startedAt;
    if (r.filename) {
      const entry = byName.get(r.filename.toLowerCase());
      if (entry) {
        try {
          const { track, startSec } = await parseActivityFile(entry.name, await readZipEntry(file, entry));
          if (track.length > 1) { efforts = effortsFromTrack(track); source = 'gps'; gps++; }
          if (!startedAt && startSec) startedAt = new Date(startSec * 1000).toISOString();
        } catch (err) {
          console.warn('Could not read', entry.name, err);
        }
      }
    }
    if (source === 'average') efforts = effortsFromTotals(r.distanceM, r.durationSec);
    if (!startedAt || !r.distanceM || !r.durationSec) continue;
    runs.push({
      source: 'strava',
      externalId: r.externalId,
      startedAt,
      name: r.name || 'Run',
      distanceM: Math.round(r.distanceM),
      durationSec: Math.round(r.durationSec),
      bestEfforts: efforts,
      effortsFrom: source,
    });
  }
  onProgress(fresh.length, fresh.length);
  return { runs, totalRuns: all.length, skipped: all.length - fresh.length, withGps: gps };
}
