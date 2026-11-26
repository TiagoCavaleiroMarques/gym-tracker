// screens/workout.js — The Workout tab (the app's home screen).
// Step 1: placeholder. Templates, starting a session and "Resume session" come in steps 2–3.

import { el } from '../ui.js';

export function render(container) {
  container.append(
    el('header', { class: 'screen-header' }, el('h1', {}, 'Workout')),
    el('div', { class: 'card' },
      el('h2', {}, 'Ready when you are'),
      el('p', { class: 'muted' }, 'Your workout templates will appear here. Exercises and templates are coming in the next update.'))
  );
}
