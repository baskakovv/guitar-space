// «Растопи лёд»: цели идут в случайном порядке без повтора подряд, верная нота растапливает льдину.
import { sfToMidi, parseSF } from '../core/notes.js';

/**
 * createMelt({targets:string[] (sf: '1-0', '2-1'), rounds, rng=Math.random}) →
 *  {current(), feed(midi) → 'melt'|'wrong'|null, isDone(), score(), done()}
 * feed получает округлённый MIDI и сравнивает на точное равенство с нотой цели (лад не важен, важна высота).
 * score = rounds / (rounds + wrong).
 */
export function createMelt({ targets, rounds, rng = Math.random }) {
  if (!targets?.length) throw new Error('melt: нет целей');
  const midis = targets.map(sfToMidi);
  let done = 0, wrong = 0, cur = null;
  const pick = () => {
    const pool = targets.length > 1 ? targets.filter(t => t !== cur) : targets;
    const i = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
    cur = pool[i];
  };
  pick();
  return {
    current: () => (done >= rounds ? null : cur),
    feed(midi) {
      if (done >= rounds || typeof midi !== 'number' || !Number.isFinite(midi)) return null;
      if (midi === midis[targets.indexOf(cur)]) { done++; if (done < rounds) pick(); return 'melt'; }
      wrong++;
      return 'wrong';
    },
    isDone: () => done >= rounds,
    done: () => done,
    score: () => rounds / (rounds + wrong),
  };
}

/** Каким пальцем левой руки прижать цель: лад 1–4 → палец 1–4, пятый берёт мизинец (как в песнях); открытая струна и далёкие лады — никаким. */
export function meltLeftFinger(sf) {
  const { fret } = parseSF(sf);
  return fret >= 1 && fret <= 5 ? Math.min(4, fret) : null;
}

/** Метка на грифе по уровню подсказки (core/skills.js): 0 — палец и лад, 1 — только лад, 2–3 — вспоминай сам; после двух ошибок подсказка возвращается. */
export function meltMarks(sf, hint = 0, wrongs = 0) {
  if (wrongs >= 2 || hint <= 0) return [{ sf, finger: meltLeftFinger(sf) }];
  return hint === 1 ? [{ sf }] : [];
}

/** Показывать ли гриф в шаге льдины: если хоть одна цель — нота с ладом (тогда во всех раундах) и всегда в заправке (hints: 'fade'), где подсказка возвращается после ошибок. */
export const meltBoard = (targets, hints) => hints === 'fade' || targets.some((sf) => parseSF(sf).fret > 0);
/** Сколько ладов рисовать: обычно четыре, но не меньше самого дальнего лада целей. */
export const meltFrets = (targets) => Math.max(4, ...targets.map((sf) => parseSF(sf).fret));
