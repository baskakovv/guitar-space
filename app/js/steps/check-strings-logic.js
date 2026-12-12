// Проверка строя: ребёнок щипает открытые струны 6→1, каждая получает вердикт по нижней медиане первых замеров атаки.
// Октава ±1200 сворачивается, как в tune-logic.js (обёртон у шестой струны); UI не импортируем.
import { OPEN_STRINGS, midiToFreq } from '../core/notes.js';

const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[(b.length - 1) >> 1]; }; // нижняя: всегда настоящий замер
const freqOf = (s) => midiToFreq(OPEN_STRINGS[s - 1].midi);

export function createStringCheck({ order = [6, 5, 4, 3, 2, 1], okCents = 20, warnCents = 60, silentMs = 8000, now = () => 0, samples = 5, otherCents = 300, octaveFold = 150, gapMs = 400 } = {}) {
  let i = 0, hist = [], lastT = -Infinity, since = now(), silentSent = false;
  const verdicts = {}; // струна → 'ok'|'warn'|'off'|'silent'
  const next = (v, t) => { verdicts[order[i]] = v; i++; hist = []; lastT = -Infinity; since = t; silentSent = false; };
  return {
    current: () => (i < order.length ? order[i] : null),
    feed({ freq, tMs }) {
      if (i >= order.length) return { string: null, cents: 0, verdict: null };
      const s = order[i];
      if (!(freq > 0)) return { string: s, cents: 0, verdict: null };
      let raw = 1200 * Math.log2(freq / freqOf(s));
      if (Math.abs(raw) > otherCents) for (const o of [1200, -1200]) if (Math.abs(raw - o) <= octaveFold) { raw -= o; break; }
      if (Math.abs(raw) > otherCents) return { string: s, cents: raw, verdict: null }; // чужая струна или шум: не считаем
      if (tMs - lastT > gapMs) hist = []; // новая атака — замеры копим заново
      lastT = tMs; since = tMs;
      hist.push(raw);
      if (hist.length < samples) return { string: s, cents: raw, verdict: null };
      const cents = median(hist.slice(0, samples));
      const a = Math.abs(cents);
      const verdict = a <= okCents ? 'ok' : a <= warnCents ? 'warn' : 'off';
      next(verdict, tMs);
      return { string: s, cents, verdict };
    },
    tick(tMs) {
      if (i >= order.length || silentSent || tMs - since <= silentMs) return null;
      silentSent = true;
      return 'silent';
    },
    skip() { if (i < order.length) next('silent', now()); },
    isDone: () => i >= order.length,
    summary() {
      const out = { ok: [], warn: [], off: [], silent: [] };
      for (const s of order) if (verdicts[s]) out[verdicts[s]].push(s);
      return out;
    },
  };
}

/** Нужна ли помощь папы: хоть одна струна не «ок». */
export const needsDad = (sum) => sum.warn.length + sum.off.length + sum.silent.length > 0;
