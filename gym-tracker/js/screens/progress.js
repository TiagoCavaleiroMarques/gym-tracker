// screens/progress.js — The Progress tab: charts and PRs per exercise.
// Step 1: placeholder. Built in step 6.

import { el } from '../ui.js';

export function render(container) {
  container.append(
    el('header', { class: 'screen-header' }, el('h1', {}, 'Progress')),
    el('div', { class: 'card' },
      el('p', { class: 'muted' }, 'Charts and personal records will appear here once you’ve logged some workouts.'))
  );
}
