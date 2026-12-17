// Репетиционная без DOM: какие уровни открыты, шаг урока для уровня, ходы и счёт дуэли.

export const OPEN_STARS = 2;    // столько звёзд на уровне открывают следующий
export const DRAW_SHARE = 0.03; // разница меньше трёх процентов — ничья

/** Открыт ли уровень i: первый — всегда, дальше — после двух звёзд на предыдущем или папиного «открыть всё». */
export function isOpen(state, who, levels, i) {
  return i === 0 || state.settings?.unlockAll === true || (state.rhythm?.[who]?.[levels[i - 1].id]?.stars ?? 0) >= OPEN_STARS;
}
export const openLevels = (state, who, levels) => levels.filter((_, i) => isOpen(state, who, levels, i));

/** Уровень → шаг rhythm. Капитану — ладоши и кнопка, папе — кнопка и струна со строгим допуском; в дуэли — одна попытка на кнопке. */
export function levelStep(who, level, lines, { duel: inDuel = false } = {}) {
  const dad = who === 'dad';
  const step = { type: 'rhythm', prompt: inDuel ? lines[dad ? 'turnDad' : 'turnKid'] : lines[dad ? 'dad' : 'kid'], pattern: level.pattern, meter: level.meter, tempo: level.tempo,
    ways: inDuel ? ['listen', 'tap'] : dad ? ['listen', 'tap', 'string'] : ['listen', 'clap', 'tap'] };
  if (step.ways.includes('string')) step.string = 1;
  if (dad) step.strict = true;
  if (inDuel) step.quick = true;
  return step;
}

/** Простой повторяемый генератор случайных чисел 0…1: одно зерно — один и тот же расклад. */
function random(seed) { let x = (seed % 2147483646) + 1; return () => { x = (x * 48271) % 2147483647; return x / 2147483647; }; }

function shuffled(list, rnd) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * Дуэль: rounds кругов, в круге ходит капитан, потом папа, каждый — из своих уровней (levels: {kid, dad}).
 * → {turn(): {who, round, level} | null, add(accuracy), score(): {kid, dad}, winner(): null | 'kid' | 'dad' | 'draw'}
 */
export function duel({ rounds = 4, levels, seed = 1 }) {
  const rnd = random(seed), order = { kid: shuffled(levels.kid, rnd), dad: shuffled(levels.dad, rnd) }, got = { kid: [], dad: [] };
  const done = () => got.dad.length >= rounds;
  const who = () => (got.kid.length === got.dad.length ? 'kid' : 'dad');
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const score = () => ({ kid: mean(got.kid), dad: mean(got.dad) });
  return {
    turn() { if (done()) return null; const w = who(), n = got[w].length; return { who: w, round: n + 1, level: order[w][n % order[w].length] }; },
    add(accuracy) { if (!done()) got[who()].push(Number.isFinite(accuracy) ? Math.min(1, Math.max(0, accuracy)) : 0); },
    score,
    winner() {
      if (!done()) return null;
      const { kid, dad } = score();
      return Math.abs(kid - dad) < DRAW_SHARE - 1e-9 ? 'draw' : kid > dad ? 'kid' : 'dad';
    },
  };
}
