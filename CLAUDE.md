# Ascent (formerly Gym Tracker) — Instructions for Claude

## Who I am and how we work

I'm Tiago. This is a personal gym tracking app for me alone. I want it to just work: you write and maintain all the code, I describe what I want and test it on my phone. Don't assume I can read or debug code.

- You edit the files in this repo directly and commit the changes. I never copy or upload files by hand.
- Write clear, plain-English commit messages (e.g. "Add rest timer +15s/−15s buttons").
- When you finish a change, tell me in a few short lines: what changed, what to test on my phone, and anything I need to do (e.g. merge a pull request).
- When something needs doing on my side, give me short, numbered, click-by-click steps.
- If a request is ambiguous or could break existing data, ask before building.
- Never make a change that loses or corrupts my logged data. Any change to the data structure needs a migration (see Data safety).
- Before committing, check your work yourself where you can (e.g. load the app in a headless browser and look for console errors).

## The app in one paragraph

A phone-first Progressive Web App (PWA) for Android, installed to my home screen, that works fully offline. It stores everything locally on the phone. I use it in the gym to start a workout from a template, log weight × reps per set with last session's numbers prefilled, get an automatic rest timer, and see progression hints telling me when to add weight or reps. Outside the gym I can look at my history, progress charts and PRs.

## Fixed decisions

| Area | Decision |
|---|---|
| Platform | PWA, phone-first, Android (Chrome). No desktop layout needed beyond "doesn't break". |
| Users | Just me. No accounts, no login, no sync, no backend. |
| Storage | IndexedDB, local only. Call `navigator.storage.persist()` on first run. |
| Backup | One-tap Export to JSON (download file) and Import from JSON (with confirmation, replaces or merges). Progress photos are too big for this file: they get a separate photo export/import. |
| Units | kg only. Weights in 0.5 kg steps are allowed. |
| Stack | Plain HTML + CSS + vanilla JavaScript (ES modules). No framework, no build step, no npm in the shipped app. |
| Charts | Chart.js, vendored locally in the project (no CDN), so charts work offline. |
| Offline | Service worker caches all app files (cache-first). Bump the cache version on every release so updates arrive. |
| Hosting | GitHub Pages, served from this repo. Data never leaves the phone. Hosting only serves the app files. |
| Runs | No live Strava connection (Strava's API reportedly became subscriber-only in Oct 2026). Runs come in by importing Strava's "Download your account" ZIP, parsed on the phone, plus manual entry. |
| Reminders | A PWA can't reliably schedule its own notifications without a server, so reminders are in-app nudges only (weigh-in, photo, backup). The earlier Google Calendar link was removed at Tiago's request (v0.11.0). |
| Language | English UI. |

## File structure

```
index.html
manifest.json        (name, icons, theme colour, display: standalone, start_url)
sw.js                (service worker, versioned cache)
css/styles.css
js/app.js            (startup, routing between screens)
js/db.js             (all IndexedDB access, schema version + migrations)
js/screens/*.js      (one file per screen)
js/components/*.js   (shared UI pieces: exercise picker, rest timer, charts)
js/logic/progression.js
js/logic/stats.js    (PRs, e1RM, volume)
js/logic/templates.js   (change rest/increment across templates)
js/logic/history.js, bodyweight.js, runs.js, photos.js
js/logic/strava.js   (Strava export ZIP → runs), fit.js (FIT reader), zip.js (ZIP read/write, no library)
js/vendor/chart.umd.min.js   (Chart.js 4.6.3, loaded only when a chart is shown)
icons/               (192px and 512px PNG icons, including a maskable icon)
CLAUDE.md            (this file)
```

Keep each file focused and readable. Put a short comment at the top of each file saying what it does.

## Data model (IndexedDB object stores)

- `meta`: `{ schemaVersion }`
- `settings`: `{ key: 'app', defaultRestSec: 90, lastBackupAt, weighInDay (no longer used, kept in old data), lastPhotoBackupAt, runRecords }`
- `exercises`: `{ id, name, muscleGroup, equipment ('machine' | 'cable' | 'barbell' | 'dumbbell' | 'bodyweight' | 'other'), notes, defaultIncrementKg, archived }`
- `templates`: `{ id, name, position, exercises: [ { exerciseId, targetSets, repMin, repMax, incrementKg, restSec } ] }`
- `sessions`: `{ id, templateId (nullable), templateName (snapshot), startedAt, endedAt, notes, entries: [ { exerciseId, position, sets: [ { weightKg, reps, type: 'working', completedAt } ] } ] }`

Notes:
- IDs are generated strings (e.g. `crypto.randomUUID()`).
- Every set has `type: 'working'` for now. A warm-up toggle may come later, so stats and progression must already filter on `type === 'working'`.
- Exercises are archived, never hard-deleted, so history stays intact.
- Editing a template never changes past sessions.
- Each session entry also stores `target: { sets, repMin, repMax, incrementKg, restSec }`, a snapshot of the plan it was started with (used by progression hints). While a session is in progress an entry may carry `skipped: true`; that flag is dropped when the session is finished, along with sets that were never completed.

Added in schemaVersion 2 (IndexedDB version 2):
- `bodyweight`: `{ id, date ('YYYY-MM-DD'), weightKg (0.1 kg steps), notes, createdAt }`
- `runs`: `{ id, source ('strava' | 'manual'), externalId (Strava activity id, nullable), startedAt, name, distanceM, durationSec, bestEfforts: { '1000': sec, '5000': sec, '10000': sec }, effortsFrom ('gps' | 'average' | 'manual'), createdAt }`. `average` = no GPS file, so the run's average pace is used (never overstates speed).
- `photos`: `{ id, date, blob (JPEG, longest side 1600 px), mimeType, notes, createdAt }`. Not in the JSON backup and not touched by JSON import; own backup = ZIP with `photos.json` + `photos/*.jpg` (merge only, never overwrites).

Added in schemaVersion 3:
- `settings.runRecords`: `{ '1000' | '5000' | '10000': { sec, date ('YYYY-MM-DD') } }`, running records typed in by hand. Each means "my best up to that day": it replaces runs up to and including that date, and a faster later run takes over.
- `runs.effortsFrom` can be `manual` (at least one fastest stretch typed in).

Rest time: each template row has its own `restSec`. Changing the default in Settings also updates rows that were still on the old default; a button there sets all rows.

## v1 features

- **Exercise library:** add, edit and archive exercises. Search by name, filter by muscle group.
- **Workout templates:** create, edit, reorder and delete templates. Add exercises with target sets, rep range, weight increment and rest time.
- **Live session logging** (the most important screen; optimise it for one-handed, sweaty, fast use):
  - Start from a template (or an empty session and add exercises as I go).
  - Each set row is prefilled with last session's weight and reps for that exercise, with large +/− buttons for weight (by the increment) and reps.
  - Tapping ✓ completes the set and starts the rest timer.
  - I can add or remove sets, skip an exercise, add an exercise mid-session, and reorder.
  - Shows the progression hint for each exercise at the top of its card.
  - The session is saved continuously, so closing the app or a crash loses nothing. On reopening, offer to resume the unfinished session.
  - Finish session → summary (duration, exercises, total volume, any new PRs).
  - Keep the screen awake during a session (Screen Wake Lock API, fail silently if unsupported).
- **Rest timer:** starts automatically on set completion, uses the per-exercise rest time (falling back to the default). Visible countdown with +15 s / −15 s / skip. Vibrate (`navigator.vibrate`) and show a notification-style banner when it ends. Must stay accurate if the phone is locked or the app is backgrounded (base it on timestamps, not counting ticks).
- **History:** list of past sessions (newest first) with date, template name, duration and volume. Tap to view or edit a session. Plus per-exercise history showing every past session's sets for that exercise.
- **Progress charts** per exercise: top set weight, estimated 1RM and session volume over time. Time range: 1 month / 3 months / all.
- **PRs:** detect and badge new records for heaviest weight, best e1RM, and most reps at a given weight. Show a PR list per exercise. Celebrate a new PR briefly in the session (subtle, no confetti overload).
- **Export / Import:** in Settings. Export is a full JSON dump including `schemaVersion`, with a filename like `gym-backup-YYYY-MM-DD.json`. Import validates the file, shows what it contains, and asks before replacing data. Show "Last backup: X days ago" in Settings and gently nudge if it's more than 14 days.
- **Progression hints** (see below).

## v1 expansion (agreed 2026-12-16)

- **Body weight log:** log weight (0.1 kg steps) with date. Weekly weigh-in is the routine (same day, morning, before eating). Chart with a smoothed trend line so single readings don't mislead. In-app nudge on the Workout screen when the last weigh-in is over 7 days old.
- **Runs:** import the Strava bulk-export ZIP (activities.csv + original GPX/FIT/TCX files), skip runs already imported, and add runs manually. PRs for 1K, 5K and 10K, including the fastest stretch inside a longer run (computed from the GPS track). List of runs, PR list with dates, pace chart.
- **Progress photos:** every 4 weeks, ideally on a weigh-in morning. Stored on the phone, shown side by side with an earlier photo. Separate photo export/import.
- Where they live: Progress tab gets sections (Gym / Runs / Body). Logging a weigh-in or a run is reachable from the Workout tab.

## Progression logic (double progression)

Calculated per exercise from the most recent completed session that contains it, using that template's `repMin`, `repMax` and `incrementKg` (or the exercise's defaults if logged outside a template).

- All working sets reached `repMax` → "↑ Add {incrementKg} kg — aim for {repMin} reps", and prefill the new weight.
- Inside the range → "Same weight — try for +1 rep", and prefill the same weight.
- Below `repMin` on any set in each of the last 2 sessions → "Consider dropping {incrementKg} kg".
- Bodyweight exercises (weight 0) → progression by reps only.
- No history → no hint, empty prefill.

Hints are suggestions only; I can always log what I actually did. Keep this logic in `progression.js` as pure functions so it's easy to adjust.

## Calculations

- **e1RM:** Epley formula, `weight × (1 + reps / 30)`; for reps = 1 it equals the weight. Ignore sets over 12 reps for e1RM PRs.
- **Volume:** Σ weight × reps over working sets.
- **Top set:** heaviest working set in a session (ties broken by reps).

## UI and design principles

- Mobile-first, thumb-friendly: tap targets of at least 48 px, primary actions at the bottom of the screen.
- Bottom navigation with 4 tabs: Workout, History, Progress, Settings (Exercises and Templates reachable from Workout or Settings).
- Dark theme by default, high contrast, large numbers for weight and reps.
- Number keypad (`inputmode="decimal"`) for weight and reps fields.
- No confirmation dialogs for small things. Use an undo toast instead (e.g. "Set deleted — Undo"). Confirmations only for destructive bulk actions (delete template, import).
- Fast: the app opens straight to Workout, showing "Resume session" or a list of templates to start.

## Data safety

- `db.js` owns a `schemaVersion` and a list of ordered migrations. Any change to the data structure adds a migration that upgrades existing data in place. Never assume a fresh database.
- Before running a migration, automatically keep a JSON snapshot in IndexedDB of the previous data.
- Imports and migrations must never silently drop fields they don't understand.

## Testing checklist for every release

Before saying a release is done, check (and tell me what you checked and what I still need to check on my phone):

1. Works offline after first load (airplane mode).
2. An in-progress session survives closing and reopening the app.
3. The rest timer stays correct after locking the phone for a minute.
4. Export, then import of that file, restores identical data.
5. Data from the previous version still loads (migration ran).
6. The service worker cache version was bumped.

## How updates reach my phone

After changes are on the branch GitHub Pages serves from, Pages redeploys in about a minute. I then open the app once or twice so the new service worker takes over. If your work ends up on a separate branch or pull request, tell me exactly how to merge it.

## Roadmap (v2+ — don't build until I ask)

- Machine settings per exercise (seat height, pad position, pin).
- Weekly sets per muscle group.
- Plateau detection (no improvement in 3–4 sessions).
- Warm-up set toggle (data model already supports `type`).
- RPE / reps in reserve per set.
- Session tags and notes ("slept badly", "machine taken").
- Exercise substitutions.
- Plan versioning / training blocks, deload reminders.
- Gym visit heatmap and streaks.

## Build order

1. Skeleton: PWA shell, manifest, service worker, navigation, IndexedDB with schema/migrations, Export/Import.
2. Exercise library + templates.
3. Live session logging + rest timer + prefill.
4. History + per-exercise history (view and edit past sessions).
5. Progression hints.
6. Body weight log + weekly reminder.
7. Gym stats: PRs, charts.
8. Runs: Strava ZIP import, manual runs, 1K/5K/10K PRs.
9. Progress photos + photo backup.

Deliver one step at a time. At the end of each step, tell me what to test on my phone before moving on.

## Progress log

Keep this short and up to date so any new session knows where we are.

- Step 1 Skeleton: done (v0.1.0–0.1.1). PWA shell, manifest, service worker,
  bottom nav, IndexedDB with migrations + pre-migration snapshots, Export/Import.
- Step 2 Exercise library + templates: done (v0.2.0).
- Step 3 Live session logging, rest timer, prefill: done (v0.3.0).
  Extra: swap an exercise mid-workout (v0.3.1).
- 2026-12-16: plan reordered and expanded (body weight, runs, photos). See Build order.
- Step 4 History: done (v0.4.0). History tab (workouts by month / by exercise), view + edit
  past workouts (#/history/<id>), per-exercise history (#/exercise-history/<id>, also from Edit exercise).
- Steps 5–9: built together at Tiago's request (v0.9.0, schemaVersion 2):
  - 5 Hints: progressionHint() + prefill follows it; hint shown on each exercise card.
  - 6 Body weight: #/body and Progress → Body. Trend = time-aware exponential smoothing (~10 days).
    Weekly reminder = "Add to Google Calendar" link (weekly 8:00 on chosen day). Nudges on Workout tab.
  - 7 Gym stats: Progress → Gym, #/exercise-progress/<id> (charts + records), PR toast while logging,
    "New records" on summary and past-workout screens. PRs only count once there's earlier history.
  - 8 Runs: #/runs and Progress → Runs. Strava ZIP import (activities.csv + FIT/GPX/TCX, .gz ok),
    re-import skips known activity ids. Manual runs. Pace chart.
  - 9 Photos: #/photos, compare two dates, ZIP photo backup.
- v0.9.1: ZIP pickers have no file-type filter (some Android pickers greyed out Strava ZIPs).
- v0.10.0: renamed to **Ascent** (training, goals and body progress) with a new icon (rising bars with a
  heartbeat line cut through) and the "Ember" colours: ground #14100e, accent #ff8a3d. Internal ids
  (IndexedDB name, backup app ids, gym-* file names, cache prefix) deliberately stay "gym" so old data and backups still work.
- v0.11.0 (backlog batch): calendar reminder removed; ⋯ on an exercise during a workout edits its notes, increment
  and rest; notes shown on the exercise card; default rest reaches existing template exercises; last workout shown on
  the Workout tab; running records and fastest stretches editable by hand (schemaVersion 3).
- v0.11.1: icon files renamed to icons/ascent-*.png. That didn't update the logo on the installed app (Chrome on
  Android seems to skip big icon changes without asking). Reinstalling from Chrome did, with data intact (2026-12-25).
  For a future logo change: back up (JSON + photos), uninstall, reinstall from Chrome, never clear Chrome's site data.
- Current: app v0.11.1, SW cache gym-v0.11.1, schemaVersion 3.
