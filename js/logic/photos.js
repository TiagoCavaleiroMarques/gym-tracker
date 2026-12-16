// logic/photos.js — Progress photos: shrinking a camera photo before saving it, and the
// separate photo backup (a ZIP of JPEG files plus a photos.json list), kept out of the
// normal JSON backup because photos are big.

import { getAll, put, newId } from '../db.js';
import { listZip, readZipEntry, makeZip } from './zip.js';

const MAX_SIDE = 1600;
const QUALITY = 0.85;
export const PHOTO_BACKUP_APP = 'gym-tracker-photos';

// Phone photo (File) → smaller JPEG Blob, upright, longest side at most 1600 px.
export async function shrinkPhoto(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not process the photo'))), 'image/jpeg', QUALITY));
}

export async function addPhoto(file, date, notes = '') {
  const blob = await shrinkPhoto(file);
  const photo = { id: newId(), date, blob, mimeType: 'image/jpeg', notes, createdAt: new Date().toISOString() };
  await put('photos', photo);
  return photo;
}

export async function listPhotos() {
  const all = await getAll('photos');
  return all.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}

// All photos → ZIP Blob.
export async function exportPhotos() {
  const photos = await listPhotos();
  const files = [];
  const list = [];
  for (const p of photos) {
    const ext = p.mimeType === 'image/png' ? 'png' : 'jpg';
    const name = `photos/${p.date}_${p.id}.${ext}`;
    files.push({ name, data: new Uint8Array(await p.blob.arrayBuffer()) });
    const { blob, ...meta } = p;
    list.push({ ...meta, file: name });
  }
  const manifest = { app: PHOTO_BACKUP_APP, version: 1, exportedAt: new Date().toISOString(), photos: list };
  files.unshift({ name: 'photos.json', data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) });
  return { blob: makeZip(files), count: photos.length };
}

// Reads a photo backup ZIP. Returns { photos: [meta…], entries, newCount } without saving.
export async function readPhotoBackup(file) {
  const entries = await listZip(file);
  const m = entries.find((e) => e.name === 'photos.json');
  if (!m) throw new Error('This isn’t a Gym Tracker photo backup (no photos.json inside).');
  let manifest;
  try { manifest = JSON.parse(new TextDecoder().decode(await readZipEntry(file, m))); } catch { throw new Error('The photo list in this backup is damaged.'); }
  if (manifest?.app !== PHOTO_BACKUP_APP || !Array.isArray(manifest.photos)) throw new Error('This isn’t a Gym Tracker photo backup.');
  const existing = new Set((await getAll('photos')).map((p) => p.id));
  const byName = new Map(entries.map((e) => [e.name, e]));
  const usable = manifest.photos.filter((p) => p && typeof p.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date) && byName.has(p.file));
  return { file, byName, photos: usable, newCount: usable.filter((p) => !existing.has(p.id)).length };
}

// Adds the photos from a backup that aren't on this phone yet (never overwrites). Returns how many.
export async function importPhotoBackup(backup) {
  const existing = new Set((await getAll('photos')).map((p) => p.id));
  let added = 0;
  for (const meta of backup.photos) {
    if (existing.has(meta.id)) continue;
    const data = await readZipEntry(backup.file, backup.byName.get(meta.file));
    const { file, ...rest } = meta;
    await put('photos', { ...rest, blob: new Blob([data], { type: meta.mimeType || 'image/jpeg' }) });
    added++;
  }
  return added;
}
