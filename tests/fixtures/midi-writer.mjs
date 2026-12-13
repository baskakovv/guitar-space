// Сборщик байтов SMF (Standard MIDI File) для тестов песенника: ноты строим сами, чужих файлов нет.
const vlq = (n) => { const out = [n & 0x7f]; while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80); return out; };
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n) => [(n >>> 8) & 255, n & 255];
const text = (s) => [...new TextEncoder().encode(s)];

/** События: [delta, ...байты] — байты пишутся как есть (можно без статуса — running status). */
export const on = (dt, ch, note, vel = 100) => [dt, 0x90 | ch, note, vel];
export const off = (dt, ch, note) => [dt, 0x80 | ch, note, 0];
export const raw = (dt, ...bytes) => [dt, ...bytes];
export const meta = (dt, type, data) => [dt, 0xff, type, ...vlq(data.length), ...data];
export const tempo = (dt, usPerQuarter) => meta(dt, 0x51, [(usPerQuarter >> 16) & 255, (usPerQuarter >> 8) & 255, usPerQuarter & 255]);
export const timeSig = (dt, num, den) => meta(dt, 0x58, [num, Math.log2(den), 24, 8]);
export const name = (dt, s) => meta(dt, 0x03, text(s));
export const lyric = (dt, s) => meta(dt, 0x05, text(s));

/** smf({format, division, tracks: [[событие…]]}) → Uint8Array. Конец дорожки дописывается сам. */
export function smf({ format = 1, division = 480, tracks }) {
  const bytes = [...text('MThd'), ...u32(6), ...u16(format), ...u16(tracks.length), ...u16(division)];
  for (const evs of tracks) {
    const body = [];
    for (const [dt, ...b] of [...evs, meta(0, 0x2f, [])]) body.push(...vlq(dt), ...b);
    bytes.push(...text('MTrk'), ...u32(body.length), ...body);
  }
  return Uint8Array.from(bytes);
}
