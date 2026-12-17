// Ритм: рисунок из слогов → такты и «вагоны» (один вагон — одна доля), счёт вслух и оценка ударов. Чистые функции.
// Слоги: ta — четверть, ti-ti — две восьмые, ta-a — половинная, ta-a-a — половинная с точкой, ta-a-a-a — целая,
// ta.ti — четверть с точкой и восьмая, ti-ta-ti — синкопа, sh — пауза в одну долю, sh-ti — пауза в полдоли и восьмая.
const TOKENS = {
  ta: [1], 'ti-ti': [0.5, 0.5], 'ta-a': [2], 'ta-a-a': [3], 'ta-a-a-a': [4], 'ta.ti': [1.5, 0.5], 'ti-ta-ti': [0.5, 1, 0.5], 'sh-ti': [-0.5, 0.5], sh: [-1], // минус — пауза
};
export const RHYTHM_TOKENS = Object.keys(TOKENS);
const COUNT = ['раз', 'два', 'три', 'четыре'];
const SAME_TAP_MS = 60; // второй палец или дребезг

/** "ta ti-ti ta-a" → {notes: [{beat, dur, rest, token}], onsets, bars, meter, totalBeats}. Неполный такт — исключение. */
export function parseRhythm(pattern, { meter = 4 } = {}) {
  const words = String(pattern ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) throw new Error('Ритм: пустой рисунок');
  const notes = [];
  let beat = 0;
  for (const token of words) {
    const parts = TOKENS[token];
    if (!parts) throw new Error(`Ритм: неизвестный слог «${token}»`);
    for (const p of parts) {
      const dur = Math.abs(p);
      if (Math.floor(beat / meter) !== Math.floor((beat + dur - 0.001) / meter)) throw new Error(`Ритм: «${token}» переходит через черту такта`);
      notes.push({ beat, dur, rest: p < 0, token });
      beat += dur;
    }
  }
  if (beat % meter) throw new Error(`Ритм: неполный такт — ${beat} из ${Math.ceil(beat / meter) * meter} долей`);
  return { notes, onsets: notes.filter((n) => !n.rest).map((n) => n.beat), bars: beat / meter, meter, totalBeats: beat };
}

/** Вагоны: [{bar, beat, parts: [{note, dur, rest, from?}]}]; from — вагон, где долгая нота началась. note — номер среди звучащих. */
export function wagons({ notes, meter, totalBeats }) {
  const out = Array.from({ length: totalBeats }, (_, i) => ({ bar: Math.floor(i / meter), beat: i % meter, parts: [] }));
  let sounding = 0;
  for (const n of notes) {
    const note = n.rest ? null : sounding++, first = Math.floor(n.beat), end = n.beat + n.dur;
    for (let w = first; w < end; w++) {
      const part = { note, dur: Math.min(end, w + 1) - Math.max(n.beat, w), rest: n.rest };
      if (w > first) part.from = first;
      out[w].parts.push(part);
    }
  }
  return out;
}

/** Слово счёта для каждой звучащей ноты: «раз», «два», «и»… */
export const countWords = ({ notes, meter }) => notes.filter((n) => !n.rest).map((n) => (Number.isInteger(n.beat) ? COUNT[n.beat % meter] : 'и'));

/**
 * Оценка ударов: onsets — доли, tapsMs — времена касаний, startMs — время нулевой доли.
 * Каждой ноте — ближайшее свободное касание в пределах tol доли: до трети окна — hit (1), дальше early/late (½), нет — miss (0).
 * Лишние касания считаются отдельно и точность не снижают: ребёнок стучит до счёта и двумя пальцами.
 */
export function judgeRhythm(onsets, tapsMs, msPerBeat, { startMs = 0, tol = 0.3 } = {}) {
  const win = tol * msPerBeat, want = onsets.map((b) => startMs + b * msPerBeat);
  const taps = [...tapsMs].sort((a, b) => a - b).filter((t, i, a) => i === 0 || t - a[i - 1] >= SAME_TAP_MS);
  const pairs = [];
  want.forEach((w, n) => taps.forEach((t, k) => { if (Math.abs(t - w) <= win) pairs.push([Math.abs(t - w), n, k]); }));
  pairs.sort((a, b) => a[0] - b[0]);
  const got = new Map(), used = new Set();
  for (const [, n, k] of pairs) if (!got.has(n) && !used.has(k)) { got.set(n, taps[k]); used.add(k); }
  const notes = want.map((w, n) => {
    if (!got.has(n)) return { state: 'miss', errMs: null };
    const errMs = got.get(n) - w;
    return { state: Math.abs(errMs) <= win / 3 ? 'hit' : errMs < 0 ? 'early' : 'late', errMs };
  });
  const sum = notes.reduce((a, n) => a + (n.state === 'hit' ? 1 : n.state === 'miss' ? 0 : 0.5), 0);
  return { notes, extra: tapsMs.length - used.size, accuracy: notes.length ? sum / notes.length : 0 };
}
