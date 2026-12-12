// Чистая геометрия грифа и дорожки (без DOM).
import { OPEN_STRINGS } from '../../core/notes.js';
import { fingerStyle, RIGHT_KEYS, LEFT_KEYS } from './finger-style.js';
const TT = n => 1 - Math.pow(2, -n / 12);

/** x n-го лада по правилу 12-TET; порожек = 0, лад `frets` = width. */
export function fretX(n, frets, width) {
  return width * TT(n) / TT(frets);
}

/** Середина клетки лада; для открытой струны (0) — зона слева от порожка (отрицательный x). */
export function noteCenterX(fret, frets, width) {
  if (fret <= 0) return -0.42 * fretX(1, frets, width);
  return (fretX(fret - 1, frets, width) + fretX(fret, frets, width)) / 2;
}

/** y струны: 1-я сверху, 6-я снизу. Струны занимают [pad, height-pad]. */
export function stringY(string, height, pad) {
  return pad + (string - 1) * (height - 2 * pad) / 5;
}

/** События для дорожки упражнения: targets по кругу, `count` кругов. */
export function sequenceToEvents(targets, count, beatsPerNote = 1) {
  const out = [];
  let beat = 0;
  for (let r = 0; r < count; r++) {
    for (const s of targets) {
      out.push({ beat, durBeats: beatsPerNote, strings: [s], sf: [`${s}-0`], midis: [OPEN_STRINGS[s - 1].midi] });
      beat += beatsPerNote;
    }
  }
  return out;
}

const SYL = { 0.5: 'ти', 1: 'та', 1.5: 'та·ти', 2: 'та-а', 3: 'та-а-а', 4: 'та-а-а-а' };
export function rhythmSyllable(d) { return SYL[d] ?? 'та'; }

/** Толщина струны в px (1 тонкая … 6 толстая). */
export const stringWidth = s => 3 + (s - 1) * 1.5;

/** Единая таблица зверей-струн (совпадает с репликами common.json stringNames). */
export const ANIMALS = {
  1: { emoji: '🦟', name: 'комарик' }, 2: { emoji: '🐦', name: 'птичка' }, 3: { emoji: '🐰', name: 'зайка' },
  4: { emoji: '🦊', name: 'лисичка' }, 5: { emoji: '🐺', name: 'волк' }, 6: { emoji: '🐻', name: 'медведь' },
};
export const STRING_NAMES = { 1: 'ми', 2: 'си', 3: 'соль', 4: 'ре', 5: 'ля', 6: 'ми' };

// Совместимость: цвета пальцев живут в finger-style.js (единый источник).
export const RIGHT_FINGERS = Object.fromEntries(RIGHT_KEYS.map(k => { const st = fingerStyle(k); return [k, { letter: st.label, name: st.name, color: st.color, emoji: st.emoji }]; }));
export const LEFT_FINGERS = Object.fromEntries(LEFT_KEYS.map(k => [k, fingerStyle(k).name]));

/** Какой палец правой руки берёт струну (закрепление R3). */
export function fingerForString(s) { return s >= 4 ? 'p' : s === 3 ? 'i' : s === 2 ? 'm' : 'a'; }

const strOf = t => (typeof t === 'string' ? parseInt(t, 10) : t);
/**
 * Какой палец играет каждую ноту упражнения (targets × count, круг за кругом). spec: 'p'|'i'|'m'|'a' (все одним),
 * 'im'/'ima' (по струне, R3), либо карта {струна: 'p'|'i'|'m'|'a'|'im'}: 'im' чередует i, m непрерывно по всем нотам
 * этой струны через все круги (i,m,i,m…), даже если за круг струна встречается один раз. targets — номера струн или sf-строки.
 * count по умолчанию 1: тогда результат — один круг.
 */
export function fingerFor(spec, targets, count = 1) {
  const ss = targets.map(strOf);
  if (spec && typeof spec === 'object') {
    const seen = {};
    const out = [];
    for (let r = 0; r < count; r++) for (const st of ss) {
      const f = spec[st];
      if (f !== 'im') { out.push(f); continue; }
      const k = seen[st] = (seen[st] ?? -1) + 1;
      out.push(k % 2 === 0 ? 'i' : 'm');
    }
    return out;
  }
  const round = spec.length === 1 ? ss.map(() => spec) : ss.map(st => (spec.includes(fingerForString(st)) ? fingerForString(st) : spec[0]));
  return Array.from({ length: count }, () => round).flat();
}
/** Различные пальцы упражнения в порядке появления. */
export function fingersUsed(spec, targets, count = 1) { return [...new Set(fingerFor(spec, targets, count))]; }

/**
 * Струна-опора («стоп»): на неё останавливается палец после апояндо.
 * p (апояндо) толкает струну к полу и садится на более тонкую (string-1); i/m/a — тирандо, опоры нет.
 */
export function restString(finger, string) {
  if (finger !== 'p') return null;
  return string - 1 >= 1 ? string - 1 : null;
}

/**
 * Последовательность для demo(): целые круги targets, минимум 4 ноты (rounds — явное число кругов).
 * Возвращает [[string, indexInRound], …].
 */
export function demoSequence(targets, rounds) {
  const R = rounds ?? Math.max(1, Math.ceil(4 / targets.length));
  const seq = [];
  for (let r = 0; r < R; r++) targets.forEach((st, i) => seq.push([st, i]));
  return seq;
}

/** Масштаб, с которым содержимое contentW×contentH помещается в хост hostW×hostH (не больше 1; нулевой хост — без изменений). */
export function fitScale(contentW, contentH, hostW, hostH) {
  if (!(hostW > 0) || !(hostH > 0) || !(contentW > 0) || !(contentH > 0)) return 1;
  return Math.min(1, hostH / contentH, hostW / contentW);
}

/** Центр метки шириной w, зажатый в видимую часть дорожки [clipX + w/2, vbW − w/2]. */
export function clampTagX(x, w, clipX, vbW) { return Math.min(vbW - w / 2, Math.max(clipX + w / 2, x)); }

// ---------- пальцы на нотах дорожки ----------
const evString = (e) => parseInt(String(e.sf[0]).split('-')[0], 10);
const evFret = (sf) => parseInt(String(sf).split('-')[1], 10) || 0;
/** Карта пальцев правой руки по струнам. Только открытые 1 и 3 → {3:'p', 1:'im'}; иначе по струне, как в R3. */
export function defaultFingerMap(events) {
  const strs = [...new Set(events.map(evString))];
  if (strs.every(x => x === 1 || x === 3) && events.every(e => e.sf.every(sf => evFret(sf) === 0))) return { 3: 'p', 1: 'im' };
  return Object.fromEntries(strs.map(x => [x, fingerForString(x)]));
}
/** Палец правой руки на каждой ноте (im чередуется непрерывно по всем нотам струны). */
export function eventFingers(events, spec = defaultFingerMap(events)) { return fingerFor(spec, events.map(evString), 1); }
/** Палец левой руки для лада в первой позиции: лад 1 → 1, 2 → 2, 3 → 3, 4 → 4; открытая струна — без пальца (null). */
export function leftFingerFor(fret, override = null) { return override ?? (fret > 0 ? Math.min(4, fret) : null); }
/** Что рисуется на ноте дорожки в режиме 'fingers': номер лада внутри кружка, правый палец сверху, левый слева (только с ладом). */
export function noteChips(e, k, rightKey) {
  const fret = evFret(e.sf[k]);
  const top = e.sf.reduce((bi, sf, j) => (parseInt(sf, 10) < parseInt(e.sf[bi], 10) ? j : bi), 0); // у аккорда палец пишем над верхней нотой: там свободно
  return { text: String(fret), right: k === top ? rightKey : null, left: leftFingerFor(fret, e.leftFinger ?? null) };
}
