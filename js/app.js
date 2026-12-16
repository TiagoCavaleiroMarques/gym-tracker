// app.js — Startup and routing. Opens the database (running any migrations), asks Chrome
// to keep the data permanently, registers the service worker, and draws the screen that
// matches the address hash, e.g. #/workout, #/exercises/<id>, #/templates/new, #/session.

import { initDB } from './db.js';
import { el } from './ui.js';
import { setNavHandler, replace } from './nav.js';
import { initRestTimer } from './components/rest-timer.js';
import * as workout from './screens/workout.js';
import * as historyScreen from './screens/history.js';
import * as progress from './screens/progress.js';
import * as settings from './screens/settings.js';
import * as exercises from './screens/exercises.js';
import * as exerciseEdit from './screens/exercise-edit.js';
import * as templates from './screens/templates.js';
import * as templateEdit from './screens/template-edit.js';
import * as sessionScreen from './screens/session.js';
import * as summary from './screens/summary.js';
import * as sessionView from './screens/session-view.js';
import * as exerciseHistory from './screens/exercise-history.js';
import * as exerciseProgress from './screens/exercise-progress.js';
import * as bodyScreen from './screens/body.js';
import * as runsScreen from './screens/runs.js';
import * as photosScreen from './screens/photos.js';

const DEFAULT_ROUTE = 'workout';

// route name → { list screen, detail screen (when an id follows), which tab to highlight }
const routes = {
  workout: { screen: workout, tab: 'workout' },
  history: { screen: historyScreen, detail: sessionView, tab: 'history' },
  'exercise-history': { screen: exerciseHistory, tab: 'history' },
  'exercise-progress': { screen: exerciseProgress, tab: 'progress' },
  body: { screen: bodyScreen, tab: 'progress' },
  runs: { screen: runsScreen, tab: 'progress' },
  photos: { screen: photosScreen, tab: 'progress' },
  progress: { screen: progress, tab: 'progress' },
  settings: { screen: settings, tab: 'settings' },
  exercises: { screen: exercises, detail: exerciseEdit, tab: 'workout' },
  templates: { screen: templates, detail: templateEdit, tab: 'workout' },
  session: { screen: sessionScreen, tab: 'workout' },
  summary: { screen: summary, detail: summary, tab: 'workout' },
};

const screenEl = document.getElementById('screen');
let cleanup = null;
let renderToken = 0;

function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const name = routes[parts[0]] ? parts[0] : DEFAULT_ROUTE;
  return { name, params: routes[parts[0]] ? parts.slice(1) : [] };
}

async function showScreen() {
  const { name, params } = parseHash();
  const route = routes[name];
  const screen = params.length && route.detail ? route.detail : route.screen;
  const token = ++renderToken;

  document.querySelectorAll('.tabbar a').forEach((a) => {
    const active = a.dataset.tab === route.tab;
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  // Close any open dialog/sheet left over from the previous screen (e.g. after Back).
  document.getElementById('modal-root').replaceChildren();

  const container = el('div', { class: 'screen-inner' });
  screenEl.replaceChildren(container);
  window.scrollTo(0, 0);

  try {
    const result = await screen.render(container, params);
    if (token !== renderToken) { if (typeof result === 'function') result(); return; }
    cleanup = result;
  } catch (err) {
    console.error(err);
    container.replaceChildren(el('div', { class: 'card card-error' },
      el('h2', {}, 'Something went wrong'),
      el('p', {}, err.message || String(err))));
  }
}

// Tabs switch screens without adding Back steps.
document.querySelectorAll('.tabbar a').forEach((a) => {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    replace('#/' + a.dataset.tab);
  });
});

async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch { /* not supported: ignore */ }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker failed', err));
  }
}

async function start() {
  registerServiceWorker();
  try {
    await initDB();
  } catch (err) {
    console.error(err);
    document.querySelector('.tabbar').hidden = true;
    screenEl.replaceChildren(el('div', { class: 'screen-inner' },
      el('div', { class: 'card card-error' },
        el('h2', {}, 'Could not open your data'),
        el('p', {}, err.message || String(err)))));
    return;
  }
  requestPersistentStorage();
  initRestTimer();
  if (!window.history.state) window.history.replaceState({ depth: 0 }, '', location.hash || '#/workout');
  setNavHandler(showScreen);
  showScreen();
}

start();
