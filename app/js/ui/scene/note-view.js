// Как выглядит нота дорожки после исхода (таблица из описания сцены): нота остаётся собой, отметка спокойная.
const SOFT_MS = 260; // за сколько проявляется отметка
const ALPHA = { wrong: 0.6, miss: 0.32 };
const MARK = { hit: 'ok', wrong: 'no' };

/** noteView({state: null|'hit'|'wrong'|'miss', ageMs, calm}) → {alpha, grey, ring, badge, scale} */
export function noteView({ state = null, ageMs = 0, calm = false }) {
  const k = calm ? 1 : Math.min(1, Math.max(0, ageMs / SOFT_MS));
  const mark = MARK[state] ?? null;
  return {
    alpha: (1 - k) + (ALPHA[state] ?? 1) * k,
    grey: state === 'miss',
    ring: mark, badge: mark,
    scale: state === 'hit' && k < 1 ? 1 + 0.1 * Math.sin(Math.PI * k) : 1,
  };
}
