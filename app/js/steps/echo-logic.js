// Ритм-логика: разбор образца, оценка «Эха» и «Пульса».
const TOK = { ta: [1, [0]], 'ti-ti': [1, [0, 0.5]], 'ta-a': [2, [0]], sh: [1, []] };

/** "ta ti-ti ta-a sh ta" → {onsets:[0,1,1.5,2,5], totalBeats:6}; sh — пауза в одну долю. */
export function patternToBeats(pattern) {
  const onsets = [];
  let beat = 0;
  for (const t of pattern.trim().split(/\s+/)) {
    const [len, offs] = TOK[t] ?? [1, [0]];
    for (const o of offs) onsets.push(beat + o);
    beat += len;
  }
  return { onsets, totalBeats: beat };
}

/** Выравнивание по первой атаке; каждая следующая в пределах tolerance*msPerBeat. */
export function judgeEcho(expected, onsetMs, msPerBeat, tolerance = 0.35) {
  const countOk = expected.length === onsetMs.length;
  let timingOk = onsetMs.length > 0;
  const n = Math.min(expected.length, onsetMs.length);
  for (let i = 1; i < n; i++) {
    const want = (expected[i] - expected[0]) * msPerBeat;
    if (Math.abs(onsetMs[i] - onsetMs[0] - want) > tolerance * msPerBeat) timingOk = false;
  }
  return { ok: countOk && timingOk, countOk, timingOk };
}

/** Ошибка относительно сетки от первого касания; steady — средняя ошибка < 0.2 доли. */
export function judgePulse(tapMs, msPerBeat) {
  if (tapMs.length < 2) return { steady: false, meanErrMs: Infinity };
  const t0 = tapMs[0];
  const errs = tapMs.slice(1).map((t) => { const d = t - t0; return Math.abs(d - Math.round(d / msPerBeat) * msPerBeat); });
  const meanErrMs = errs.reduce((a, b) => a + b, 0) / errs.length;
  return { steady: meanErrMs < 0.2 * msPerBeat, meanErrMs };
}
