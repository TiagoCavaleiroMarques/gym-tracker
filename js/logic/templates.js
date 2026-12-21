// logic/templates.js — Pure helpers for changing exercise settings (rest time, weight step)
// across workout templates. They return only the templates that changed, as new copies.

// Returns changed copies of `templates` after applying patch(row, template) to every exercise row.
// patch returns the fields to change, or null to leave the row alone.
export function patchRows(templates, patch) {
  const changed = [];
  for (const t of templates) {
    let touched = false;
    const exercises = (t.exercises || []).map((row) => {
      const p = patch(row, t);
      if (!p || Object.entries(p).every(([k, v]) => row[k] === v)) return row;
      touched = true;
      return { ...row, ...p };
    });
    if (touched) changed.push({ ...t, exercises });
  }
  return changed;
}

const rowKey = (template, row) => `${template.id}|${row.exerciseId}`;

// The template exercises that rest for exactly `restSec`, as a Set of keys for isIn().
export function rowsWithRest(templates, restSec) {
  const keys = new Set();
  for (const t of templates) for (const row of t.exercises || []) if (row.restSec === restSec) keys.add(rowKey(t, row));
  return keys;
}

export const isIn = (keys, template, row) => keys.has(rowKey(template, row));
