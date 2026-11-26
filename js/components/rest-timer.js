// components/rest-timer.js — The rest timer bar shown above the tab bar on every screen.
// It stores only the moment the rest ends (a timestamp), so the countdown stays correct
// when the phone is locked or the app is in the background or closed.
// When rest ends: vibrate + "Rest over" banner (shown as soon as you look at the app again).

import { el, formatSeconds } from '../ui.js';

const KEY = 'gym.restTimer';
const LATE_BANNER_MS = 2 * 60 * 1000; // after this long, don't bother announcing an old rest

let state = null; // { endsAt (ms), totalSec }
let bar;
let timeEl;
let progressEl;
let interval = null;
let bannerTimeout = null;
let pendingBanner = false;

function persist() {
  try {
    if (state) localStorage.setItem(KEY, JSON.stringify(state));
    else localStorage.removeItem(KEY);
  } catch { /* storage unavailable: timer still works while the app is open */ }
}

function build() {
  timeEl = el('span', { class: 'rest-time' });
  progressEl = el('div', { class: 'rest-progress-fill' });
  bar = el('div', { class: 'rest-bar', hidden: true, role: 'timer', 'aria-live': 'off' },
    el('div', { class: 'rest-progress' }, progressEl),
    el('div', { class: 'rest-row' },
      el('div', { class: 'rest-label' }, el('span', { class: 'muted small' }, 'Rest'), timeEl),
      el('div', { class: 'rest-buttons' },
        el('button', { class: 'btn btn-plain', 'aria-label': 'Rest 15 seconds less', onclick: () => adjustRest(-15) }, '−15s'),
        el('button', { class: 'btn btn-plain', 'aria-label': 'Rest 15 seconds more', onclick: () => adjustRest(15) }, '+15s'),
        el('button', { class: 'btn btn-plain', onclick: () => stopRest() }, 'Skip'))),
    el('button', { class: 'rest-done', onclick: hideBanner }, 'Rest over — next set! 💪'));
  document.body.append(bar);
}

function remainingMs() {
  return state ? state.endsAt - Date.now() : 0;
}

function render() {
  if (!state) return;
  const ms = remainingMs();
  if (ms <= 0) { finish(); return; }
  timeEl.textContent = formatSeconds(Math.ceil(ms / 1000));
  const pct = Math.max(0, Math.min(100, (ms / (state.totalSec * 1000)) * 100));
  progressEl.style.width = pct + '%';
}

function startTicking() {
  stopTicking();
  interval = setInterval(render, 250);
  render();
}

function stopTicking() {
  if (interval) clearInterval(interval);
  interval = null;
}

function finish() {
  stopTicking();
  state = null;
  persist();
  if (document.visibilityState === 'visible') showBanner();
  else pendingBanner = true;
}

function showBanner() {
  pendingBanner = false;
  bar.hidden = false;
  bar.classList.add('rest-bar-done');
  try { navigator.vibrate?.([300, 150, 300, 150, 300]); } catch { /* not supported */ }
  clearTimeout(bannerTimeout);
  bannerTimeout = setTimeout(hideBanner, 6000);
}

function hideBanner() {
  clearTimeout(bannerTimeout);
  bar.classList.remove('rest-bar-done');
  if (!state) bar.hidden = true;
}

// Call once at startup. Restores a running timer after the app was closed.
export function initRestTimer() {
  build();
  try { state = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { state = null; }
  if (state) {
    const ms = remainingMs();
    if (ms > 0) { bar.hidden = false; startTicking(); }
    else {
      const wasRecent = -ms < LATE_BANNER_MS;
      state = null;
      persist();
      if (wasRecent) showBanner();
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (state) render();
    if (pendingBanner) showBanner();
  });
}

export function startRest(seconds) {
  hideBanner();
  state = { endsAt: Date.now() + seconds * 1000, totalSec: seconds };
  persist();
  bar.hidden = false;
  startTicking();
}

export function adjustRest(deltaSec) {
  if (!state) return;
  state.endsAt += deltaSec * 1000;
  state.totalSec = Math.max(state.totalSec + deltaSec, Math.ceil(remainingMs() / 1000), 1);
  persist();
  render();
}

// Stops the timer silently (Skip, or when a workout ends).
export function stopRest() {
  stopTicking();
  state = null;
  pendingBanner = false;
  persist();
  hideBanner();
  bar.hidden = true;
}

export function isResting() {
  return !!state;
}
