// app.js — Startup and routing. Opens the database (running any migrations), asks Chrome
// to keep the data permanently, registers the service worker, and switches between the
// four main screens using the address hash (#/workout, #/history, #/progress, #/settings).

import { initDB } from './db.js';
import { el } from './ui.js';
import * as workout from './screens/workout.js';
import * as history from './screens/history.js';
import * as progress from './screens/progress.js';
import * as settings from './screens/settings.js';

const routes = { workout, history, progress, settings };
const DEFAULT_ROUTE = 'workout';

const screenEl = document.getElementById('screen');
let cleanup = null;
let renderToken = 0;

function currentRoute() {
  const name = location.hash.replace(/^#\/?/, '').split('/')[0];
  return routes[name] ? name : DEFAULT_ROUTE;
}

async function showScreen() {
  const name = currentRoute();
  const token = ++renderToken;

  document.querySelectorAll('.tabbar a').forEach((a) => {
    a.classList.toggle('active', a.dataset.tab === name);
    if (a.dataset.tab === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  if (typeof cleanup === 'function') cleanup();
  cleanup = null;

  const container = el('div', { class: 'screen-inner' });
  screenEl.replaceChildren(container);
  window.scrollTo(0, 0);

  try {
    const result = await routes[name].render(container);
    if (token !== renderToken) { if (typeof result === 'function') result(); return; }
    cleanup = result;
  } catch (err) {
    console.error(err);
    container.replaceChildren(el('div', { class: 'card card-error' },
      el('h2', {}, 'Something went wrong'),
      el('p', {}, err.message || String(err))));
  }
}

// Tab taps replace the current history entry, so the phone's Back button doesn't
// step through every tab you visited.
document.querySelectorAll('.tabbar a').forEach((a) => {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    const target = '#/' + a.dataset.tab;
    if (location.hash === target) showScreen();
    else location.replace(target);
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
  window.addEventListener('hashchange', showScreen);
  showScreen();
}

start();
