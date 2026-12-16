// logic/fit.js — Reads the parts of a Garmin .FIT activity file that the run PRs need:
// the GPS/distance samples ("record" messages) and the summary ("session" message).
// FIT is a binary format: definition messages describe the layout of the data messages that follow.

const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z in Unix seconds
const MSG_RECORD = 20;
const MSG_SESSION = 18;

// base type (low 5 bits) → [size, reader, invalid value]
function readValue(view, offset, baseType, size, little) {
  switch (baseType & 0x1f) {
    case 0: case 2: case 10: case 13: { const v = view.getUint8(offset); return v === 0xff || ((baseType & 0x1f) === 10 && v === 0) ? null : v; }
    case 1: { const v = view.getInt8(offset); return v === 0x7f ? null : v; }
    case 3: { if (size < 2) return null; const v = view.getInt16(offset, little); return v === 0x7fff ? null : v; }
    case 4: case 11: { if (size < 2) return null; const v = view.getUint16(offset, little); return v === 0xffff || ((baseType & 0x1f) === 11 && v === 0) ? null : v; }
    case 5: { if (size < 4) return null; const v = view.getInt32(offset, little); return v === 0x7fffffff ? null : v; }
    case 6: case 12: { if (size < 4) return null; const v = view.getUint32(offset, little); return v === 0xffffffff || ((baseType & 0x1f) === 12 && v === 0) ? null : v; }
    case 8: { if (size < 4) return null; const v = view.getFloat32(offset, little); return Number.isFinite(v) ? v : null; }
    case 9: { if (size < 8) return null; const v = view.getFloat64(offset, little); return Number.isFinite(v) ? v : null; }
    default: return null; // strings, 64-bit ints: not needed
  }
}

// Returns { records: [{ t, lat, lon, d }], session: { startTime, sport, elapsedSec, distanceM } | null }
// t = Unix seconds, lat/lon in degrees, d = metres (any may be null).
export function parseFit(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = view.getUint8(0);
  if (bytes.length < 12 || String.fromCharCode(...bytes.subarray(8, 12)) !== '.FIT') throw new Error('Not a FIT file');
  const end = Math.min(bytes.length, headerSize + view.getUint32(4, true));
  const defs = new Map();
  const records = [];
  let session = null;
  let lastTs = null;
  let p = headerSize;
  const semi = 180 / 2 ** 31;

  while (p < end) {
    const h = view.getUint8(p++);
    let local;
    let compressedTs = null;
    if (h & 0x80) {
      local = (h >> 5) & 0x3;
      compressedTs = h & 0x1f;
    } else if (h & 0x40) {
      // Definition message
      local = h & 0x0f;
      const little = view.getUint8(p + 1) === 0;
      const global = view.getUint16(p + 2, little);
      const n = view.getUint8(p + 4);
      p += 5;
      const fields = [];
      for (let i = 0; i < n; i++) {
        fields.push({ num: view.getUint8(p), size: view.getUint8(p + 1), type: view.getUint8(p + 2) });
        p += 3;
      }
      let devSize = 0;
      if (h & 0x20) {
        const nd = view.getUint8(p++);
        for (let i = 0; i < nd; i++) { devSize += view.getUint8(p + 1); p += 3; }
      }
      defs.set(local, { little, global, fields, devSize });
      continue;
    } else {
      local = h & 0x0f;
    }

    const def = defs.get(local);
    if (!def) throw new Error('Damaged FIT file');
    const values = {};
    for (const f of def.fields) {
      if (p + f.size > bytes.length) { p = end; break; }
      values[f.num] = readValue(view, p, f.type, f.size, def.little);
      p += f.size;
    }
    p += def.devSize;

    if (values[253] != null) lastTs = values[253];
    else if (compressedTs != null && lastTs != null) {
      let ts = (lastTs & ~0x1f) + compressedTs;
      if (compressedTs < (lastTs & 0x1f)) ts += 0x20;
      lastTs = ts;
      values[253] = ts;
    }

    if (def.global === MSG_RECORD && values[253] != null) {
      records.push({
        t: values[253] + FIT_EPOCH,
        lat: values[0] != null ? values[0] * semi : null,
        lon: values[1] != null ? values[1] * semi : null,
        d: values[5] != null ? values[5] / 100 : null,
      });
    } else if (def.global === MSG_SESSION && !session) {
      session = {
        startTime: values[2] != null ? values[2] + FIT_EPOCH : null,
        sport: values[5],
        elapsedSec: values[7] != null ? values[7] / 1000 : null,
        distanceM: values[9] != null ? values[9] / 100 : null,
      };
    }
  }
  return { records, session };
}
