// Репетиционная без DOM: какие уровни открыты, шаг урока для уровня, ходы и счёт дуэли.
import { tokenBeats, startsWithSound } from './rhythm.js';

export const OPEN_STARS = 2;    // столько звёзд на уровне открывают следующий
export const DRAW_SHARE = 0.03; // разница меньше трёх процентов — ничья

/** Открыт ли уровень i: первый — всегда, дальше — после двух звёзд на предыдущем или папиного «открыть всё». */
export function isOpen(state, who, levels, i) {
  return i === 0 || state.settings?.unlockAll === true || (state.rhythm?.[who]?.[levels[i - 1].id]?.stars ?? 0) >= OPEN_STARS;
}
export const openLevels = (state, who, levels) => levels.filter((_, i) => isOpen(state, who, levels, i));

/** Уровень → шаг rhythm. Капитану — ладоши и кнопка, папе — кнопка и струна со строгим допуском; в дуэли — одна попытка как удобно (струна, хлопки, экран). */
export function levelStep(who, level, lines, { duel: inDuel = false } = {}) {
  const dad = who === 'dad';
  const step = { type: 'rhythm', prompt: inDuel ? lines[dad ? 'turnDad' : 'turnKid'] : lines[dad ? 'dad' : 'kid'], pattern: level.pattern, meter: level.meter, tempo: level.tempo,
    ways: inDuel ? ['listen', 'any'] : dad ? ['listen', 'tap', 'string'] : ['listen', 'clap', 'tap'] };
  if (step.ways.includes('string')) step.string = 1;
  if (dad) step.strict = true;
  if (inDuel) step.quick = true;
  return step;
}

/** Простой повторяемый генератор случайных чисел 0…1: одно зерно — один и тот же расклад. */
function random(seed) { let x = (seed % 2147483646) + 1; return () => { x = (x * 48271) % 2147483647; return x / 2147483647; }; }


/** «Слова» ритма, которые игрок уже знает: все слоги его открытых уровней. */
export function vocabOf(levels) { return [...new Set(levels.flatMap((l) => String(l.pattern ?? '').trim().split(/\s+/).filter(Boolean)))]; }

/**
 * Рисунок дуэли из знакомых слов: bars тактов по meter долей, слоги не переходят черту, первая доля звучит,
 * две паузы подряд не ставим. Не помещается ни одно слово — «ta».
 */
export function duelPattern(words, rnd, { bars = 2, meter = 4 } = {}) {
  const ok = words.filter((w) => tokenBeats(w) > 0 && tokenBeats(w) <= meter);
  const out = [];
  for (let b = 0; b < bars; b++) {
    let left = meter;
    while (left > 0) {
      const prev = out[out.length - 1], first = out.length === 0;
      const fit = ok.filter((w) => tokenBeats(w) <= left && (!first || startsWithSound(w)) && !(prev === 'sh' && w === 'sh'));
      const w = fit.length ? fit[Math.floor(rnd() * fit.length)] : 'ta';
      out.push(w); left -= tokenBeats(w);
    }
  }
  return out.join(' ');
}

/**
 * Дуэль: rounds кругов, в круге ходит капитан, потом папа. В каждом круге у игрока новый рисунок из слов его открытых уровней
 * (levels: {kid, dad}); темп — как у последнего открытого уровня.
 * → {turn(): {who, round, level} | null, add(accuracy), score(): {kid, dad}, winner(): null | 'kid' | 'dad' | 'draw'}
 */
export function duel({ rounds = 4, levels, seed = 1 }) {
  const rnd = random(seed), got = { kid: [], dad: [] };
  const made = { kid: [], dad: [] };
  const levelFor = (w, n) => {
    if (made[w][n]) return made[w][n];
    // слов мало (новичок знает одно «та») — добавляем паузу и долгую ноту, иначе все круги одинаковые
    const known = vocabOf(levels[w]), words = known.length < 3 ? [...new Set([...known, 'ta', 'sh', 'ta-a'])] : known, seen = new Set(made[w].map((l) => l.pattern));
    let pattern = duelPattern(words, rnd);
    for (let k = 0; k < 30 && seen.has(pattern); k++) pattern = duelPattern(words, rnd);
    const tempo = levels[w][levels[w].length - 1]?.tempo ?? 70;
    return (made[w][n] = { id: `duel-${w}-${n + 1}`, title: 'Ритм дуэли', pattern, meter: 4, tempo });
  };
  const done = () => got.dad.length >= rounds;
  const who = () => (got.kid.length === got.dad.length ? 'kid' : 'dad');
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const score = () => ({ kid: mean(got.kid), dad: mean(got.dad) });
  return {
    turn() { if (done()) return null; const w = who(), n = got[w].length; return { who: w, round: n + 1, level: levelFor(w, n) }; },
    add(accuracy) { if (!done()) got[who()].push(Number.isFinite(accuracy) ? Math.min(1, Math.max(0, accuracy)) : 0); },
    score,
    winner() {
      if (!done()) return null;
      const { kid, dad } = score();
      return Math.abs(kid - dad) < DRAW_SHARE - 1e-9 ? 'draw' : kid > dad ? 'kid' : 'dad';
    },
  };
}
