# Gym Tracker — Instructions for Claude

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
| Backup | One-tap Export to JSON (download file) and Import from JSON (with confirmation, replaces or merges). |
| Units | kg only. Weights in 0.5 kg steps are allowed. |
| Stack | Plain HTML + CSS + vanilla JavaScript (ES modules). No framework, no build step, no npm in the shipped app. |
| Charts | Chart.js, vendored locally in the project (no CDN), so charts work offline. |
| Offline | Service worker caches all app files (cache-first). Bump the cache version on every release so updates arrive. |
| Hosting | GitHub Pages, served from this repo. Data never leaves the phone. Hosting only serves the app files. |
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
js/logic/progression.js
js/logic/stats.js    (PRs, e1RM, volume)
js/vendor/chart.umd.min.js
icons/               (192px and 512px PNG icons, including a maskable icon)
CLAUDE.md            (this file)
```

Keep each file focused and readable. Put a short comment at the top of each file saying what it does.

## Data model (IndexedDB object stores)

- `meta`: `{ schemaVersion }`
- `settings`: `{ defaultRestSec: 90, ... }`
- `exercises`: `{ id, name, muscleGroup, equipment ('machine' | 'cable' | 'barbell' | 'dumbbell' | 'bodyweight' | 'other'), notes, defaultIncrementKg, archived }`
- `templates`: `{ id, name, position, exercises: [ { exerciseId, targetSets, repMin, repMax, incrementKg, restSec } ] }`
- `sessions`: `{ id, templateId (nullable), templateName (snapshot), startedAt, endedAt, notes, entries: [ { exerciseId, position, sets: [ { weightKg, reps, type: 'working', completedAt } ] } ] }`

Notes:
- IDs are generated strings (e.g. `crypto.randomUUID()`).
- Every set has `type: 'working'` for now. A warm-up toggle may come later, so stats and progression must already filter on `type === 'working'`.
- Exercises are archived, never hard-deleted, so history stays intact.
- Editing a template never changes past sessions.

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
- Gym visit heatmap and streaks, bodyweight log.
- Link with my running log.

## Build order

1. Skeleton: PWA shell, manifest, service worker, navigation, IndexedDB with schema/migrations, Export/Import.
2. Exercise library + templates.
3. Live session logging + rest timer + prefill.
4. Progression hints.
5. History + per-exercise history.
6. Stats: PRs, charts.

Deliver one step at a time. At the end of each step, tell me what to test on my phone before moving on.

## Progress log

Keep this short and up to date so any new session knows where we are.

- Step 1 Skeleton: done (v0.1.0–0.1.1). PWA shell, manifest, service worker,
  bottom nav, IndexedDB with migrations + pre-migration snapshots, Export/Import.
- Step 2 Exercise library + templates: done (v0.2.0).
- Step 3 Live session logging, rest timer, prefill: done (v0.3.0).
  Extra: swap an exercise mid-workout (v0.3.1).
- Step 4 Progression hints: next. progression.js only does last-session prefill so far.
- Step 5 History: not started (placeholder screen).
- Step 6 PRs + charts: not started (placeholder screen; stats.js has volume/top set only).
- Current: app v0.3.1, SW cache gym-v0.3.1, schemaVersion 1.
