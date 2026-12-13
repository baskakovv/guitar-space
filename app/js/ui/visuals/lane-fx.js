// Эффекты дорожки без DOM: серия попаданий подряд и ноты, которые проплыли мимо без отметки (пропуск обнуляет серию).

/** Серия попаданий: hit() → новое значение счёта, если оно кратно every (плашка «N подряд!»), иначе null. */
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

/**
 * Ноты, ушедшие за линию «сейчас» дальше чем на graceBeats без отметки (states: Map idx → состояние).
 * Каждый индекс выдаётся один раз за жизнь трекера.
 */
export function createMissTracker() {
  const gone = new Set();
  return {
    since(evs, states, beatNow, graceBeats = 1) {
      const out = [];
      evs.forEach((e, i) => {
        if (gone.has(i) || states.has(i) || !(e.beat + graceBeats < beatNow)) return;
        gone.add(i);
        out.push(i);
      });
      return out;
    },
  };
}
