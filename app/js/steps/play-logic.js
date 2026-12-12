// Логика шага play: ожидаемая струна идёт по кругу, wrong счётчик не двигает.
export function createPlayLogic({ targets, count, idleMs = 20000, startMs = 0 }) {
  const total = targets.length * count;
  let done = 0, hits = 0, wrongs = 0, finished = false, manual = false;
  let armedAt = startMs, idleSent = false, paused = false;
  return {
    feed({ string, tMs }) {
      const expected = targets[done % targets.length];
      if (paused || finished || string == null) return { kind: 'ignored', expected, done, total };
      if (string === expected) {
        done++; hits++; armedAt = tMs; idleSent = false;
        if (done >= total) finished = true;
        return { kind: 'hit', expected, got: string, done, total };
      }
      wrongs++;
      return { kind: 'wrong', expected, got: string, done, total };
    },
    /** Начать отсчёт бездействия заново (например, когда начался этап «Сам»). */
    reset(tMs) { armedAt = tMs; idleSent = false; },
    expected() { return finished ? null : targets[done % targets.length]; },
    /** Открыто объяснение: подсказка о бездействии молчит, нажатия не засчитываются. */
    pause() { paused = true; },
    resume(tMs) { paused = false; armedAt = tMs; idleSent = false; },
    tick(tMs) {
      if (paused || finished || idleSent || tMs - armedAt <= idleMs) return null;
      idleSent = true;
      return 'idle';
    },
    confirm() { if (!finished) { manual = true; finished = true; } },
    isDone() { return finished; },
    done: () => done,
    total: () => total,
    score() {
      if (manual && done < total / 2) return null;
      if (hits + wrongs === 0) return null;
      return Math.max(0.5, hits / (hits + wrongs));
    },
  };
}
