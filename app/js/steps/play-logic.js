// Логика шага play: ожидаемая струна идёт по кругу, wrong счётчик не двигает.
export function createPlayLogic({ targets, count, idleMs = 20000, startMs = 0 }) {
  const total = targets.length * count;
  let done = 0, hits = 0, wrongs = 0, finished = false, manual = false;
  let armedAt = startMs, idleSent = false;
  return {
    feed({ string, tMs }) {
      const expected = targets[done % targets.length];
      if (finished || string == null) return { kind: 'ignored', expected, done, total };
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
    tick(tMs) {
      if (finished || idleSent || tMs - armedAt <= idleMs) return null;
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

/** Палец правой руки по струне (R3): p — 6–4, i — 3, m — 2, a — 1. Для 'im'/'ima' — по струне, в любом порядке targets; один палец — он сам. */
export function fingerForTarget(finger, string) {
  if (finger.length === 1) return finger;
  return string >= 4 ? 'p' : string === 3 ? 'i' : string === 2 ? 'm' : 'a';
}
