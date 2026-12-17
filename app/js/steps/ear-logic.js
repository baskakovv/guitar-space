// Раунды игры «Угадай на слух». Чистая функция (rng подменяется в тестах).
import { isMinor } from '../core/chords.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function makeEarRounds(game, strings, rounds, rng = Math.random) {
  const pickOf = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  const all = [...strings];
  const pairs = () => all.flatMap((a) => all.filter((b) => b !== a).map((b) => [a, b]));
  const build = {
    'high-low': () => all.map((s) => ({ play: [s], answer: s <= 3 ? 'high' : 'low', options: ['high', 'low'] })),
    'up-down': () => pairs().map(([a, b]) => ({ play: [a, b], answer: b < a ? 'up' : 'down', options: ['up', 'down'] })),
    'which-string': () => all.map((s) => ({ play: [s], answer: String(s), options: all.map(String) })),
    'major-minor': () => all.map((c) => ({ play: [c], answer: isMinor(c) ? 'minor' : 'major', options: ['major', 'minor'] })), // strings здесь — названия аккордов
    'same-different': () => {
      const wantSame = rng() < 0.5 || all.length < 2;
      return wantSame
        ? all.map((s) => ({ play: [s, s], answer: 'same', options: ['same', 'different'] }))
        : pairs().map(([a, b]) => ({ play: [a, b], answer: 'different', options: ['same', 'different'] }));
    },
  }[game];
  if (!build) throw new Error(`Неизвестная игра: ${game}`);
  const out = [];
  for (let r = 0; r < rounds; r++) {
    let cand = build();
    const prev = out[out.length - 1];
    const fresh = prev ? cand.filter((c) => !same(c, prev)) : cand;
    if (fresh.length) cand = fresh;
    out.push(pickOf(cand));
  }
  return out;
}

/** Режим ответа: при работающем микрофоне и вариантах-номерах струн ('1'..'6') ребёнок играет ответ ('play'), иначе нажимает ('tap'). */
export function earMode({ micOk, options }) {
  return micOk && Array.isArray(options) && options.length > 0 && options.every((v) => /^[1-6]$/.test(String(v))) ? 'play' : 'tap';
}

/** Ограничитель частоты: allow() → true не чаще раза в `ms` (для подсказки «не расслышал»). */
export function createThrottle(ms, now = () => Date.now()) {
  let last = -Infinity;
  return { allow() { const t = now(); if (t - last < ms) return false; last = t; return true; } };
}
export const EAR_IDLE_MS = 12000;
