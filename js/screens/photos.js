// screens/photos.js — Progress photos (#/photos): add a photo (shrunk and kept on this phone),
// compare two dates side by side, view or delete a photo, and the separate photo backup
// (export all photos as a ZIP, import a photo ZIP back).

import { put, remove, getSettings, updateSettings } from '../db.js';
import { el, toast, subHeader, formDialog, field, choiceDialog, messageDialog, downloadBlob, formatDate, localDateStamp, plural, daysAgo } from '../ui.js';
import { back } from '../nav.js';
import { addPhoto, listPhotos, exportPhotos, readPhotoBackup, importPhotoBackup } from '../logic/photos.js';

const fmt = (d) => formatDate(d + 'T12:00:00');

export async function render(container) {
  let urls = [];
  const revoke = () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; };
  const urlFor = (photo) => { const u = URL.createObjectURL(photo.blob); urls.push(u); return u; };
  const body = el('div', {});
  let compare = { before: null, after: null };

  const addInput = el('input', {
    type: 'file', accept: 'image/*', hidden: true,
    onchange: async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const date = el('input', { class: 'input', type: 'date', value: localDateStamp(), max: localDateStamp() });
      const notes = el('input', { class: 'input', type: 'text', maxlength: '200', placeholder: 'Optional (e.g. front, relaxed)' });
      const v = await formDialog({
        title: 'Save photo',
        fields: [field('Date', date), field('Notes', notes)],
        read: () => (/^\d{4}-\d{2}-\d{2}$/.test(date.value) ? { ok: true, value: { date: date.value, notes: notes.value.trim() } } : { ok: false, error: 'Pick a date.' }),
      });
      if (!v) return;
      try {
        await addPhoto(file, v.date, v.notes);
        toast('Photo saved');
        compare = { before: null, after: null };
        draw();
      } catch (err) {
        console.error(err);
        messageDialog('Couldn’t save the photo', err.message || String(err));
      }
    },
  });

  const importInput = el('input', {
    type: 'file', hidden: true, // no type filter: some Android pickers grey out ZIPs
    onchange: async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const backup = await readPhotoBackup(file);
        if (!backup.newCount) { await messageDialog('Nothing new', `All ${plural(backup.photos.length, 'photo')} in this backup are already on this phone.`); return; }
        const c = await choiceDialog({
          title: 'Import photos?',
          body: `${plural(backup.newCount, 'photo')} from this backup aren’t on this phone yet and will be added. Photos already here are left as they are.`,
          choices: [{ label: `Add ${plural(backup.newCount, 'photo')}`, value: true, style: 'primary' }, { label: 'Cancel', value: null, style: 'plain' }],
        });
        if (!c) return;
        const added = await importPhotoBackup(backup);
        toast(`${plural(added, 'photo')} added`);
        draw();
      } catch (err) {
        console.error(err);
        messageDialog('Couldn’t import photos', err.message || String(err));
      }
    },
  });

  async function onExport() {
    try {
      const { blob, count } = await exportPhotos();
      if (!count) { toast('No photos to back up yet'); return; }
      downloadBlob(blob, `gym-photos-${localDateStamp()}.zip`);
      await updateSettings({ lastPhotoBackupAt: new Date().toISOString() });
      toast(`${plural(count, 'photo')} saved to Downloads`);
      draw();
    } catch (err) {
      console.error(err);
      messageDialog('Export failed', err.message || String(err));
    }
  }

  function viewPhoto(photo, src) {
    const root = document.getElementById('modal-root');
    const close = () => overlay.remove();
    const overlay = el('div', { class: 'overlay photo-overlay', onclick: (e) => { if (e.target === overlay) close(); } },
      el('div', { class: 'dialog photo-dialog' },
        el('img', { class: 'photo-full', src, alt: `Progress photo, ${fmt(photo.date)}` }),
        el('p', {}, fmt(photo.date), photo.notes ? el('span', { class: 'muted' }, ` · ${photo.notes}`) : null),
        el('div', { class: 'dialog-actions' },
          el('button', { class: 'btn btn-plain', onclick: close }, 'Close'),
          el('button', {
            class: 'btn btn-danger',
            onclick: async () => {
              close();
              await remove('photos', photo.id);
              compare = { before: null, after: null };
              draw();
              toast('Photo deleted', { actionLabel: 'Undo', duration: 6000, onAction: async () => { await put('photos', photo); draw(); } });
            },
          }, 'Delete photo'))));
    root.append(overlay);
  }

  async function draw() {
    revoke();
    const [photos, settings] = await Promise.all([listPhotos(), getSettings()]);
    const nodes = [];
    nodes.push(el('button', { class: 'btn btn-primary btn-block', onclick: () => addInput.click() }, '+ Add photo'), addInput);

    if (!photos.length) {
      nodes.push(el('div', { class: 'card empty' },
        el('p', {}, 'No photos yet.'),
        el('p', { class: 'muted small' }, 'Every 4 weeks, on a weigh-in morning: same spot, same light, same poses (front, side, back). Photos stay on this phone.')));
    } else {
      // --- compare ---
      const byId = new Map(photos.map((p) => [p.id, p]));
      if (!compare.after || !byId.has(compare.after)) compare.after = photos[photos.length - 1].id;
      if (!compare.before || !byId.has(compare.before)) compare.before = photos[0].id;
      const options = (selected) => photos.map((p) => el('option', { value: p.id, selected: p.id === selected }, fmt(p.date) + (p.notes ? ` · ${p.notes}` : '')));
      const pick = (side) => el('select', { class: 'input', 'aria-label': side === 'before' ? 'Earlier photo' : 'Later photo', onchange: (e) => { compare[side] = e.target.value; draw(); } }, options(compare[side]));
      const pane = (id) => { const p = byId.get(id); const src = urlFor(p); return el('button', { class: 'compare-pane', onclick: () => viewPhoto(p, src) }, el('img', { src, alt: fmt(p.date) })); };
      if (photos.length > 1) {
        nodes.push(el('section', { class: 'card' },
          el('h2', {}, 'Compare'),
          el('div', { class: 'compare-grid' }, pick('before'), pick('after'), pane(compare.before), pane(compare.after))));
      }

      // --- all photos ---
      nodes.push(el('h2', { class: 'section-title' }, `All photos (${photos.length})`),
        el('div', { class: 'photo-grid' }, [...photos].reverse().map((p) => {
          const src = urlFor(p);
          return el('button', { class: 'photo-thumb', onclick: () => viewPhoto(p, src) },
            el('img', { src, alt: fmt(p.date), loading: 'lazy' }),
            el('span', { class: 'photo-date' }, fmt(p.date)));
        })));
    }

    // --- backup ---
    const d = settings.lastPhotoBackupAt ? daysAgo(settings.lastPhotoBackupAt) : null;
    nodes.push(el('section', { class: 'card' },
      el('h2', {}, 'Photo backup'),
      el('p', { class: d == null && photos.length ? 'nudge small' : 'muted small' },
        'Photos aren’t in the normal backup file (they’re too big). ' + (d == null ? 'Never backed up.' : `Last photo backup: ${d === 0 ? 'today' : `${d} days ago`}.`)),
      el('div', { class: 'stack' },
        el('button', { class: 'btn btn-plain btn-block', onclick: onExport }, 'Export photos (ZIP)'),
        el('button', { class: 'btn btn-plain btn-block', onclick: () => importInput.click() }, 'Import photos'),
        importInput)));

    body.replaceChildren(...nodes);
  }

  container.append(subHeader('Progress photos', () => back('#/progress')), body);
  await draw();
  return revoke;
}
