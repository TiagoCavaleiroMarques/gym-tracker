// ui.js — Small shared UI helpers: building elements, toasts (with Undo), dialogs,
// number steppers, selectable chips, file download and date formatting. Used by every screen.

// Build a DOM element. Text is always inserted safely (never as HTML).
// el('button', { class: 'btn', onclick: fn }, 'Save')
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// Show a short message at the bottom. Optional action button (e.g. Undo).
export function toast(message, { actionLabel, onAction, duration = 4000 } = {}) {
  const root = document.getElementById('toast-root');
  const box = el('div', { class: 'toast', role: 'status' }, el('span', {}, message));
  let timer;
  const close = () => { clearTimeout(timer); box.classList.add('toast-out'); setTimeout(() => box.remove(), 200); };
  if (actionLabel) {
    box.append(el('button', { class: 'toast-action', onclick: () => { close(); onAction?.(); } }, actionLabel));
  }
  root.replaceChildren(box);
  timer = setTimeout(close, duration);
  return close;
}

// A dialog with any number of choices. Resolves with the chosen value (or null if dismissed).
// choices: [{ label, value, style: 'primary' | 'danger' | 'plain' }]
export function choiceDialog({ title, body, choices }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const finish = (value) => { overlay.remove(); resolve(value); };
    const bodyNodes = (Array.isArray(body) ? body : [body]).filter(Boolean)
      .map((b) => (b instanceof Node ? b : el('p', {}, b)));
    const dialog = el('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true' },
      el('h2', {}, title),
      ...bodyNodes,
      el('div', { class: 'dialog-actions' },
        choices.map((c) => el('button', { class: `btn btn-${c.style || 'plain'}`, onclick: () => finish(c.value) }, c.label))
      )
    );
    const overlay = el('div', { class: 'overlay', onclick: (e) => { if (e.target === overlay) finish(null); } }, dialog);
    root.append(overlay);
  });
}

export function messageDialog(title, message) {
  return choiceDialog({ title, body: message, choices: [{ label: 'OK', value: true, style: 'primary' }] });
}

// A big − value + control for numbers. Returns { node, value, set(v) }.
// format: how to show the number (e.g. v => v + ' kg'). onChange fires on taps only.
export function stepper({ value, step = 1, min = -Infinity, max = Infinity, format = (v) => String(v), onChange, label = 'value', small = false }) {
  let current = value;
  const display = el('span', { class: 'stepper-value' });
  const minus = el('button', { type: 'button', class: 'btn btn-step', 'aria-label': `Less ${label}`, onclick: () => set(current - step, true) }, '−');
  const plus = el('button', { type: 'button', class: 'btn btn-step', 'aria-label': `More ${label}`, onclick: () => set(current + step, true) }, '+');

  function set(next, fromTap) {
    next = Math.round(next / step) * step;
    next = Number(Math.min(max, Math.max(min, next)).toFixed(2));
    const changed = next !== current;
    current = next;
    display.textContent = format(current);
    minus.disabled = current <= min;
    plus.disabled = current >= max;
    if (fromTap && changed) onChange?.(current);
  }
  set(current, false);

  const node = el('div', { class: small ? 'stepper stepper-small' : 'stepper' }, minus, display, plus);
  return { node, get value() { return current; }, set: (v) => set(v, false) };
}

// A row of tappable chips where one option is selected (or none, if allowNone).
// options: [{ value, label }]. Returns { node, value, set(v) }.
export function chips({ options, value = null, onChange, allowNone = false, scroll = false, label }) {
  let current = value;
  const buttons = options.map((o) => el('button', {
    type: 'button',
    class: 'chip',
    'data-value': o.value ?? '',
    onclick: () => {
      const next = allowNone && current === o.value ? null : o.value;
      if (next === current) return;
      update(next);
      onChange?.(current);
    },
  }, o.label));

  function update(v) {
    current = v;
    buttons.forEach((b, i) => {
      const on = options[i].value === current;
      b.classList.toggle('chip-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  update(current);

  const node = el('div', { class: scroll ? 'chips chips-scroll' : 'chips', role: 'group', 'aria-label': label }, buttons);
  return { node, get value() { return current; }, set: update };
}

// A labelled form field.
export function field(labelText, control, hint) {
  return el('div', { class: 'field' },
    el('div', { class: 'field-label' }, labelText),
    control,
    hint ? el('div', { class: 'muted small' }, hint) : null);
}

// Header for sub-screens: a back arrow and a title.
export function subHeader(title, onBack) {
  return el('header', { class: 'screen-header sub-header' },
    el('button', { type: 'button', class: 'btn-back', 'aria-label': 'Back', onclick: onBack }, '←'),
    el('h1', {}, title));
}

// A set as text: "102.5 kg × 8", or "BW × 12" for bodyweight with no extra weight.
export function setText(s) {
  return s.weightKg ? `${kg(s.weightKg)} kg × ${s.reps}` : `BW × ${s.reps}`;
}

// Format kg values: 2.5 → "2.5", 5 → "5".
export function kg(v) {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

// Save a JS object as a .json file in the phone's Downloads.
export function downloadJSON(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Save any Blob (e.g. a ZIP) as a file in the phone's Downloads.
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// A dialog with form fields. `fields` are nodes; `read()` returns { ok, value } or { ok: false, error }.
// Resolves with the value, or null if cancelled. Extra buttons can return their own values.
export function formDialog({ title, fields, read, saveLabel = 'Save', extra = [] }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const error = el('p', { class: 'error', role: 'alert' });
    const finish = (value) => { overlay.remove(); resolve(value); };
    const save = () => {
      const r = read();
      if (!r.ok) { error.textContent = r.error; return; }
      finish(r.value);
    };
    const dialog = el('form', { class: 'dialog form', role: 'dialog', 'aria-modal': 'true', onsubmit: (e) => { e.preventDefault(); save(); } },
      el('h2', {}, title),
      ...fields,
      error,
      el('div', { class: 'dialog-actions' },
        el('button', { type: 'submit', class: 'btn btn-primary' }, saveLabel),
        extra.map((x) => el('button', { type: 'button', class: `btn btn-${x.style || 'plain'}`, onclick: () => finish(x.value) }, x.label)),
        el('button', { type: 'button', class: 'btn btn-plain', onclick: () => finish(null) }, 'Cancel')));
    const overlay = el('div', { class: 'overlay', onclick: (e) => { if (e.target === overlay) finish(null); } }, dialog);
    root.append(overlay);
    setTimeout(() => dialog.querySelector('input')?.focus(), 50);
  });
}

// ---------- dates ----------

export function localDateStamp(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// Whole calendar days between a date and today (0 = today).
export function daysAgo(iso) {
  const then = new Date(iso);
  const now = new Date();
  const a = Date.UTC(then.getFullYear(), then.getMonth(), then.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((b - a) / 86400000);
}

// plural(3, 'workout') → '3 workouts'; plural(1, 'exercise') → '1 exercise'
export function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export function formatSeconds(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
