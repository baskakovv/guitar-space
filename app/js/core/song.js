// Модель песен: загрузка и проверка, временная шкала, виртуальный оркестр.
import { sfToMidi } from './notes.js';
import { checkHarmony } from './harmony.js';

export const LEVELS = ['green', 'yellow', 'red'];
/** Приёмы левой руки у ноты: h — молоточек, p — сдёргивание, b — подтяжка (semis — на сколько полутонов). */
export const TECHS = ['h', 'p', 'b'];
/** Ноты, за которые судим: приёмы микрофон слышит не всегда, поэтому они не ошибка и не в знаменателе. */
export const scoredEvents = (events) => events.filter((e) => !e.tech);
const EPS = 1e-9;

const noteMidis = n => (Array.isArray(n.sf) ? n.sf : [n.sf]).map(sfToMidi);
function checkTech(bar, i, where) {
  const n = bar[i], prev = bar[i - 1];
  if (n.tech === undefined) return;
  if (!TECHS.includes(n.tech) || Array.isArray(n.sf)) throw new Error(`${where}: неизвестный приём «${n.tech}»`);
  if (n.tech === 'b') { if (n.semis !== 1 && n.semis !== 2) throw new Error(`${where}: подтяжка бывает на 1 или 2 полутона`); return; }
  if (!prev || prev.rest || Array.isArray(prev.sf)) return; // прошлая нота — в прошлом такте
  const [s, f] = n.sf.split('-').map(Number), [ps, pf] = prev.sf.split('-').map(Number);
  if (s !== ps) throw new Error(`${where}: приём ${n.tech} — на той же струне, что и прошлая нота`);
  if (n.tech === 'h' && f <= pf) throw new Error(`${where}: молоточек идёт на лад выше прошлого`);
  if (n.tech === 'p' && f >= pf) throw new Error(`${where}: сдёргивание идёт на лад ниже прошлого`);
}
const barBeats = bar => bar.reduce((s, n) => s + n.d, 0);

export function loadSong(json) {
  const song = json;
  const need = song.meter[0];
  const etude = song.kind === 'etude';
  if (song.kind !== undefined && !etude) throw new Error(`Песня ${song.id}: неизвестный kind «${song.kind}»`);
  checkHarmony(song);
  let levels = LEVELS;
  if (etude) { // этюд: один или три уровня, оркестра нет — звучат только щелчки
    levels = LEVELS.filter(l => song.bars?.[l] !== undefined);
    if (levels.length !== 1 && levels.length !== 3) throw new Error(`Этюд ${song.id}: нужен один или три уровня, а не ${levels.length}`);
    const acc = song.accompaniment ?? {};
    if (acc.melody || acc.bass || (acc.pad && acc.pad.length) || acc.melodyShift) throw new Error(`Этюд ${song.id}: аккомпанемент должен быть пустым (только щелчки)`);
  }
  for (const level of levels) {
    const bars = song.bars?.[level];
    if (!Array.isArray(bars)) throw new Error(`Песня ${song.id}, уровень ${level}: нет тактов`);
    bars.forEach((bar, i) => {
      const where = `Песня ${song.id}, уровень ${level}, такт ${i}`;
      for (const n of bar) {
        if (!(n.d > 0)) throw new Error(`${where}: неверная длительность`);
        if (n.rest) continue;
        try { noteMidis(n); } catch (e) { throw new Error(`${where}: ${e.message}`); }
      }
      bar.forEach((_, k) => checkTech(bar, k, where));
      const sum = barBeats(bar);
      const isPickup = song.pickup && i === 0;
      if (!isPickup && Math.abs(sum - need) > EPS) throw new Error(`${where}: сумма долей ${sum}, нужно ${need}`);
      if (isPickup && !(sum < need)) throw new Error(`${where}: затакт должен быть короче такта`);
    });
    for (const idx of formOf(song, level))
      if (!Number.isInteger(idx) || idx < 0 || idx >= bars.length)
        throw new Error(`Песня ${song.id}, уровень ${level}: форма ссылается на несуществующий такт ${idx}`);
  }
  return song;
}

export const formLengthOf = (song, level) => formOf(song, level).length;
function formOf(song, level) {
  const f = song.form;
  if (Array.isArray(f)) return f;
  if (f && Array.isArray(f[level])) return f[level];
  return song.bars[level].map((_, i) => i);
}

const SYLLABLES = { 0.5: 'ти', 1: 'та', 1.5: 'та·', 2: 'та-а', 3: 'та-а-а', 4: 'та-а-а-а' };
export function syllable(d) { return SYLLABLES[d] ?? 'та'; }

/** Раскладка тактов формы по долям: {placed: [{bar, formIdx, start, len, pickup}], countInBeats, beatsPerBar, totalBeats}. */
export function layout(song, level, opts = {}) {
  const beatsPerBar = song.meter[0];
  const countInBars = opts.countInBars ?? 1; // раскладка «по умолчанию» (оценки длительности, разбор); играют с countIn() — см. steps/song.js
  const countInBeats = countInBars * beatsPerBar;
  const form = formOf(song, level);
  const [from, to] = opts.bars ?? [0, form.length - 1];
  const placed = [];
  let cursor = countInBeats, total = countInBeats; // total = конец последнего такта; затакт лежит внутри счёта
  for (let fi = from; fi <= to && fi < form.length; fi++) {
    const bar = form[fi];
    const len = barBeats(song.bars[level][bar]);
    const pickup = !!song.pickup && bar === 0;
    if (pickup) { placed.push({ bar, formIdx: fi, start: countInBeats - len, len, pickup }); }
    else { placed.push({ bar, formIdx: fi, start: cursor, len, pickup }); cursor += len; }
    total = Math.max(total, pickup ? countInBeats : cursor);
  }
  return { placed, countInBeats, beatsPerBar, totalBeats: total };
}

export function timeline(song, level, opts = {}) {
  const { placed, countInBeats, beatsPerBar, totalBeats } = layout(song, level, opts);
  const events = [], rests = [];
  for (const p of placed) {
    let beat = p.start;
    for (const n of song.bars[level][p.bar]) {
      if (!n.rest) {
        const ev = { beat, durBeats: n.d, midis: noteMidis(n), sf: Array.isArray(n.sf) ? n.sf : [n.sf], bar: p.bar, formIdx: p.formIdx };
        if (n.syl) ev.syl = n.syl; // слог из песенника
        if (n.tech) { ev.tech = n.tech; if (n.semis) ev.semis = n.semis; }
        events.push(ev);
      } else rests.push({ beat, durBeats: n.d });
      beat += n.d;
    }
  }
  return { events, rests, totalBeats, beatsPerBar, countInBeats };
}

export function kidRange(song, level) {
  const all = song.bars[level].flat().filter(n => !n.rest).flatMap(noteMidis);
  return [Math.min(...all), Math.max(...all)];
}

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function chordRootMidi(name) {
  const m = /^([A-G])([#b])?/.exec(name);
  if (!m) throw new Error(`Неверный аккорд: ${name}`);
  const pc = (PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  return 36 + pc; // октава MIDI 36–47
}

export function orchestra(song, level, opts = {}) {
  const lay = layout(song, level, opts);
  const acc = song.accompaniment ?? {};
  const out = [];
  for (let b = 0; b < lay.totalBeats; b++) {
    out.push({ beat: b, durBeats: 0.1, midi: 0, voice: 'click', accent: (b % lay.beatsPerBar) === 0 });
  }
  if (acc.melody && level === 'green') {
    const shift = acc.melodyShift ?? 0;
    for (const e of timeline(song, acc.melody, opts).events)
      for (const midi of e.midis) out.push({ beat: e.beat, durBeats: e.durBeats, midi: midi + shift, voice: 'melody', accent: false });
  }
  for (const p of lay.placed) {
    if (p.pickup) continue;
    const chord = song.chords?.[p.bar];
    if (acc.bass && chord) out.push({ beat: p.start, durBeats: 1, midi: chordRootMidi(chord), voice: 'bass', accent: true });
    for (const midi of acc.pad ?? []) out.push({ beat: p.start, durBeats: p.len, midi, voice: 'pad', accent: false });
  }
  for (const p of lay.placed) // подыгрывание из файла песенника: остальные дорожки, тихо
    for (const x of song.extra ?? []) for (const o of x.bars?.[p.bar] ?? []) out.push({ beat: p.start + o.at, durBeats: o.d, midi: o.midi, voice: 'extra', accent: false });
  return out.sort((a, b) => a.beat - b.beat);
}
