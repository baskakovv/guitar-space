// Сцена песни без DOM: какая нота сейчас и следующая, где на грифе услышанная нота, когда нота пропущена, тепло и полоса тактов.
import { parseSF, midiToName, OPEN_STRINGS } from '../../core/notes.js';

const sfKey = (e) => e.sf.join('+');

/** «Жду»: ожидаемая нота idx и первая следующая с другими sf. −1 — нет. */
export function targetsAt(events, idx) {
  if (!(idx >= 0) || idx >= events.length) return { now: -1, next: -1 };
  const k = sfKey(events[idx]);
  return { now: idx, next: events.findIndex((e, i) => i > idx && sfKey(e) !== k) };
}

/** Во время игры: нота «прошла», когда от её начала прошло min(длительность, 0.5) доли. Открытые струны — тоже цели. */
export const sceneTargets = (events, beatNow) => targetsAt(events, events.findIndex((e) => e.beat + Math.min(e.durBeats, 0.5) > beatNow));

/** Где на видимых ладах лежит услышанная нота: та же струна, иначе ближайшая (при равенстве — ближе по ладу); нет нигде — null. */
export function heardSpot(midi, targetSf, frets) {
  const t = parseSF(targetSf);
  const spots = OPEN_STRINGS.map((o, i) => ({ string: i + 1, fret: midi - o.midi })).filter((p) => p.fret >= 0 && p.fret <= frets);
  spots.sort((a, b) => Math.abs(a.string - t.string) - Math.abs(b.string - t.string) || Math.abs(a.fret - t.fret) - Math.abs(b.fret - t.fret));
  return spots[0] ?? null;
}

/** Плашка разучивания про неверную ноту: midi услышанной (null — высоты нет), midis — чего ждали. */
export function heardText(midi, midis) {
  if (midi == null) return 'Не та';
  if (midis.some((m) => m !== midi && (m - midi) % 12 === 0)) return 'Не та октава';
  const n = midiToName(midi);
  return `Не та: слышу ${n.solfege}${n.sharp ? '-диез' : ''}`;
}

/** Запас сверх окна и задержки: высоту ноты микрофон сообщает до 210 мс после атаки (AEC_ONSET_TIMEOUT_MS в audio/mic.js) плюс шаг опроса. */
export const MISS_SLACK_MS = 250;
/** Ноты, которые уже не могут прийти: окно засчитывания, задержка микрофона и запас прошли. marked — уже отмеченные. */
export function missedNow({ events, marked, beatNow, msPerBeat, windowMs, latencyMs, fromBeat = 0 }) {
  const out = [];
  events.forEach((e, i) => {
    if (e.beat < fromBeat || marked.has(i) || e.tech) return;
    if ((beatNow - e.beat) * msPerBeat > windowMs + latencyMs + MISS_SLACK_MS) out.push(i);
  });
  return out;
}

/** Тепло сцены: доля верных нот прогона. */
export function heatOf(states, total) {
  if (!total) return 0;
  let hits = 0;
  for (const s of states.values()) if (s === 'hit') hits++;
  return Math.min(1, hits / total);
}

/** Полоса тактов после счёта: сколько такта пройдено и были ли в нём ошибки. Затакт относится к первому такту. */
export function barStates(events, states, beatNow, { beatsPerBar, countInBeats, totalBeats }) {
  const n = Math.max(1, Math.ceil((totalBeats - countInBeats) / beatsPerBar));
  const out = Array.from({ length: n }, (_, k) => ({ fill: Math.min(1, Math.max(0, (beatNow - countInBeats - k * beatsPerBar) / beatsPerBar)), bad: false }));
  events.forEach((e, i) => {
    const s = states.get(i);
    if (s !== 'wrong' && s !== 'miss') return;
    out[Math.min(n - 1, Math.max(0, Math.floor((e.beat - countInBeats) / beatsPerBar)))].bad = true;
  });
  return out;
}
