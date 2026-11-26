// nav.js — Moving between screens. Keeps the phone's Back button working naturally:
// opening a sub-screen (e.g. editing an exercise) adds a history step, so Back returns
// to the list; switching tabs doesn't add steps.

let onChange = () => {};

// Called once by app.js with the function that draws the current screen.
export function setNavHandler(fn) {
  onChange = fn;
  window.addEventListener('popstate', () => onChange());
}

function depth() {
  return history.state?.depth || 0;
}

// Open a sub-screen (adds a Back step). Example: go('#/exercises/new')
export function go(hash) {
  history.pushState({ depth: depth() + 1 }, '', hash);
  onChange();
}

// Switch to a screen without adding a Back step (used by the tabs).
export function replace(hash) {
  history.replaceState({ depth: 0 }, '', hash);
  onChange();
}

// Leave a sub-screen. Goes back if we came from inside the app, otherwise to `fallback`.
export function back(fallback) {
  if (depth() > 0) history.back();
  else replace(fallback);
}

// Redraw the current screen (e.g. after Undo changed data behind it).
export function refresh() {
  onChange();
}
