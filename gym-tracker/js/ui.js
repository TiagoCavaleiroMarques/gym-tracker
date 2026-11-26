// ui.js — Small shared UI helpers: building elements, toasts (with Undo), dialogs,
// file download and date formatting. Used by every screen.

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
