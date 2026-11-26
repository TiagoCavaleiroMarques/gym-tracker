// screens/history.js — The History tab: past sessions, newest first.
// Step 1: placeholder. Built in step 5.

import { el } from '../ui.js';

export function render(container) {
  container.append(
    el('header', { class: 'screen-header' }, el('h1', {}, 'History')),
    el('div', { class: 'card' },
      el('p', { class: 'muted' }, 'Your finished workouts will be listed here.'))
  );
}
