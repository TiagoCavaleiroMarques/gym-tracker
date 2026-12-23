// sw.js — Service worker: caches every app file so Ascent works fully offline.
// Cache-first. IMPORTANT: bump CACHE_VERSION on every release so phones get the update.

const CACHE_VERSION = 'gym-v0.11.1';

const APP_FILES = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './js/app.js',
  './js/version.js',
  './js/db.js',
  './js/ui.js',
  './js/nav.js',
  './js/constants.js',
  './js/components/exercise-picker.js',
  './js/components/rest-timer.js',
  './js/logic/progression.js',
  './js/logic/stats.js',
  './js/logic/sessions.js',
  './js/logic/templates.js',
  './js/logic/history.js',
  './js/logic/bodyweight.js',
  './js/logic/runs.js',
  './js/logic/strava.js',
  './js/logic/fit.js',
  './js/logic/zip.js',
  './js/logic/photos.js',
  './js/components/chart.js',
  './js/vendor/chart.umd.min.js',
  './js/screens/workout.js',
  './js/screens/history.js',
  './js/screens/progress.js',
  './js/screens/settings.js',
  './js/screens/exercises.js',
  './js/screens/exercise-edit.js',
  './js/screens/templates.js',
  './js/screens/template-edit.js',
  './js/screens/session.js',
  './js/screens/summary.js',
  './js/screens/session-view.js',
  './js/screens/exercise-history.js',
  './js/screens/exercise-progress.js',
  './js/screens/body.js',
  './js/screens/runs.js',
  './js/screens/photos.js',
  './icons/ascent-192.png',
  './icons/ascent-512.png',
  './icons/ascent-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_FILES.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_VERSION);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      return await fetch(req);
    } catch (err) {
      // Offline and not cached: for page loads, fall back to the app shell.
      if (req.mode === 'navigate') {
        const shell = await cache.match('./index.html');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
