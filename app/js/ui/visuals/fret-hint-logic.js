// Подсказка грифа над дорожкой песни: какие ноты левой руки показать сейчас (ярко) и следующими (бледно).
import { parseSF } from '../../core/notes.js';
import { leftFingerFor } from './geometry.js';

/** Метки прижатых струн события (открытые струны аккорда не показываются); палец — по тому же правилу, что на дорожке. */
function marksOf(e) {
  const out = [];
  for (const sf of e.sf) {
    const { fret } = parseSF(sf);
    if (fret > 0) out.push({ sf, finger: leftFingerFor(fret, e.leftFinger ?? null) });
  }
  return out;
}

const key = (marks) => marks.map((m) => m.sf).join('+');

/** now — первое ладовое событие с индексом ≥ from, которое удовлетворяет ok; next — следующее ладовое с другими нотами. */
function pick(events, from, ok) {
  let now = null;
  for (let i = from; i < events.length; i++) {
    const marks = marksOf(events[i]);
    if (!marks.length) continue;
    if (!now) { if (ok(events[i])) now = { idx: i, marks }; continue; }
    if (key(marks) !== key(now.marks)) return { now, next: { idx: i, marks } };
  }
  return { now, next: null };
}

/** Во время игры: нота «прошла», когда от её начала прошло min(длительность, 0.5) доли. */
export const hintTargets = (events, beatNow) => pick(events, 0, (e) => e.beat + Math.min(e.durBeats, 0.5) > beatNow);

/** Режим «Жду»: от ожидаемого события idx (если оно открытое — ближайшее ладовое после него). */
export const hintAt = (events, idx) => pick(events, Math.max(0, idx), () => true);

/** Ключ показа: одинаковые метки (повтор той же ноты) — одинаковый ключ, перерисовка не нужна. */
export const hintKey = (t) => `${t.now ? key(t.now.marks) : ''}|${t.next ? key(t.next.marks) : ''}`;

/** Сколько ладов в подсказке для песни на уровне: 0 — ладов нет (подсказки нет), иначе max(5, самый большой лад). */
export function hintFrets(song, level) {
  let max = 0;
  for (const bar of song?.bars?.[level] ?? []) {
    for (const n of bar) {
      if (n.rest || n.sf == null) continue;
      for (const sf of [].concat(n.sf)) max = Math.max(max, parseSF(sf).fret);
    }
  }
  return max > 0 ? Math.max(5, max) : 0;
}
