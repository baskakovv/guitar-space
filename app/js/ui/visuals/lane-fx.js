// Серия попаданий подряд, без DOM (сцена песни: счётчик «N подряд», радость Аккордия).

/** Серия попаданий: hit() → новое значение счёта, если оно кратно every (счётчик подпрыгивает), иначе null. */
export function createStreak({ every = 5 } = {}) {
  let n = 0;
  return {
    hit() { n++; return n % every === 0 ? n : null; },
    wrong() { n = 0; },
    miss() { n = 0; },
    reset() { n = 0; },
    get count() { return n; },
  };
}
