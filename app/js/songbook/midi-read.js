// Песенник: свой маленький разбор MIDI (SMF форматы 0 и 1) → нейтральная модель ParsedScore (см. план песенника).
import { fixMojibake } from './gp-read.js';

const round = (x) => Math.round(x * 1e6) / 1e6;
const MAX_BARS = 4096; // как у playOrder: больше — файл битый или не песня
const latin1 = (bytes) => String.fromCharCode(...bytes);
/** Текст мета-события: UTF-8, если он корректен, иначе latin1 с починкой cp1251. */
function metaText(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes)); } catch { return fixMojibake(latin1(bytes)); }
}

function readTrack(view, start, end) {
  const evs = [];
  let p = start, tick = 0, status = 0;
  const vlq = () => { let v = 0, b; do { b = view[p++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80 && p < end); return v; };
  while (p < end) {
    tick += vlq();
    let b = view[p];
    if (b & 0x80) { status = b; p++; } else if (!status) throw new Error('bad running status');
    const type = status & 0xf0, ch = status & 0x0f;
    if (status === 0xff) {
      const mt = view[p++]; const len = vlq();
      evs.push({ tick, meta: mt, data: [...view.subarray(p, p + len)] }); p += len;
      status = 0; // после мета-события running status не действует
    } else if (status === 0xf0 || status === 0xf7) {
      p += vlq(); status = 0;
    } else if (type === 0xc0 || type === 0xd0) {
      evs.push({ tick, type, ch, a: view[p++] });
    } else {
      evs.push({ tick, type, ch, a: view[p++], b: view[p++] });
    }
  }
  return evs;
}

/** Байты .mid / .midi → ParsedScore. fileName — запасное название песни. */
export function readMidi(bytes, fileName = '') {
  const v = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const u32 = (i) => ((v[i] << 24) | (v[i + 1] << 16) | (v[i + 2] << 8) | v[i + 3]) >>> 0;
  const u16 = (i) => (v[i] << 8) | v[i + 1];
  if (v.length < 14 || latin1(v.subarray(0, 4)) !== 'MThd') throw new Error('Это не MIDI-файл');
  const format = u16(8), division = u16(12);
  const tpq = division & 0x8000 ? 480 : division || 480; // SMPTE-деление — редкость: считаем по 480
  let p = 8 + u32(4);
  const raw = [];
  try {
    while (p + 8 <= v.length) {
      const id = latin1(v.subarray(p, p + 4)), len = u32(p + 4);
      if (id === 'MTrk') raw.push(readTrack(v, p + 8, Math.min(v.length, p + 8 + len)));
      p += 8 + len;
    }
  } catch (e) { throw new Error('Это не MIDI-файл или он повреждён', { cause: e }); }

  let usPerQ = null;
  const sigs = new Map(); // тик → {num, den}: все смены размера (берётся последняя в тике)
  const groups = new Map(); // ключ «дорожка:канал» → {name, ch, notes}
  const trackNames = [];
  raw.forEach((evs, ti) => {
    const open = new Map(); // «канал:нота» → [начала]
    const lyrics = new Map(); // тик → слог
    let tname = '';
    for (const e of evs) {
      if (e.meta === 0x51 && usPerQ == null && e.data.length >= 3) usPerQ = (e.data[0] << 16) | (e.data[1] << 8) | e.data[2];
      else if (e.meta === 0x58 && e.data.length >= 2) sigs.set(e.tick, { num: e.data[0] || 4, den: 2 ** e.data[1] || 4 });
      else if (e.meta === 0x03 && !tname) tname = metaText(e.data).trim();
      else if ((e.meta === 0x05 || e.meta === 0x01) && e.data.length) {
        const t = metaText(e.data).replace(/[\r\n/\\]/g, '').trim();
        if (t && !t.startsWith('@') && !lyrics.has(e.tick)) lyrics.set(e.tick, t);
      } else if (e.type === 0x90 && e.b > 0) {
        const k = `${e.ch}:${e.a}`; if (!open.has(k)) open.set(k, []); open.get(k).push(e.tick);
      } else if (e.type === 0x80 || (e.type === 0x90 && e.b === 0)) {
        const starts = open.get(`${e.ch}:${e.a}`);
        if (!starts?.length) continue;
        const t0 = starts.shift();
        const gk = format === 0 ? `0:${e.ch}` : `${ti}:${e.ch}`;
        if (!groups.has(gk)) groups.set(gk, { ti, ch: e.ch, notes: [] });
        groups.get(gk).notes.push({ t0, t1: e.tick, midi: e.a, lyric: lyrics.get(t0) ?? null });
      }
    }
    trackNames[ti] = tname;
  });

  // такты по сменам размера; смена посреди такта закрывает такт на своём тике
  let endTick = 1;
  for (const g of groups.values()) for (const n of g.notes) endTick = Math.max(endTick, n.t1);
  const sigList = [...sigs.entries()].map(([tick, v]) => ({ tick, ...v })).sort((a, b) => a.tick - b.tick);
  if (!sigList.length || sigList[0].tick > 0) sigList.unshift({ tick: 0, num: 4, den: 4 });
  const bars = []; // {start, len, num, den}
  for (let start = 0, si = 0; start < endTick;) {
    while (si + 1 < sigList.length && sigList[si + 1].tick <= start) si++;
    const { num, den } = sigList[si];
    let len = Math.max(1, Math.round((num * 4 * tpq) / den));
    const nextSig = sigList[si + 1]?.tick;
    if (nextSig != null && nextSig < start + len) len = nextSig - start;
    bars.push({ start, len, num, den });
    if (bars.length > MAX_BARS) throw new Error('Файл слишком длинный: больше 4096 тактов');
    start += len;
  }
  const barOf = (tick) => { let lo = 0, hi = bars.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid].start <= tick) lo = mid; else hi = mid - 1; } return lo; };
  const tracks = [];
  for (const g of groups.values()) {
    g.notes.sort((a, b) => a.t0 - b.t0 || b.midi - a.midi);
    const multi = [...groups.values()].filter((x) => x.ti === g.ti).length > 1;
    const base = format === 0 ? '' : trackNames[g.ti];
    const name = base ? (multi ? `${base} (${g.ch + 1})` : base) : `Канал ${g.ch + 1}`;
    tracks.push({
      name, drums: g.ch === 9, program: 0,
      notes: g.notes.map((n) => {
        const bar = barOf(n.t0);
        return { bar, atQ: round((n.t0 - bars[bar].start) / tpq), durQ: round(Math.max(1, n.t1 - n.t0) / tpq), midi: n.midi, voice: 0, tieDest: false, grace: false, lyric: n.lyric };
      }),
    });
  }
  const masterBars = bars.map((b) => ({ num: b.num, den: b.den, lengthQ: round(b.len / tpq), repeatStart: false, repeatCount: 0, voltas: 0, section: null, anacrusis: false }));
  const conductor = format === 1 && trackNames[0] && ![...groups.values()].some((g) => g.ti === 0) ? trackNames[0] : '';
  const title = conductor || String(fileName).replace(/\.[^.]+$/, '') || 'Песня';
  return { title, artist: '', tempo: usPerQ ? round(60e6 / usPerQ) : null, masterBars, tracks };
}
