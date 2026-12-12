// Проверка строя: ребёнок щипает открытые струны 6→1, каждая получает вердикт по нижней медиане первых замеров атаки.
// Октава ±1200 сворачивается, как в tune-logic.js (обёртон у шестой струны); UI не импортируем.
import { OPEN_STRINGS, midiToFreq } from '../core/notes.js';

const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[(b.length - 1) >> 1]; }; // нижняя: всегда настоящий замер
const freqOf = (s) => midiToFreq(OPEN_STRINGS[s - 1].midi);

export function createStringCheck({ order = [6, 5, 4, 3, 2, 1], okCents = 20, warnCents = 60, silentMs = 8000, now, samples = 5, otherCents = 300, octaveFold = 150, gapMs = 400, ringMs = 2500, wrongCents = 50 } = {}) {
  let i = 0, hist = [], far = [], lastT = -Infinity, lastFar = -Infinity, lastAny = -Infinity, ringing = false, ringUntil = 0, since = now ? now() : null, silentSent = false; // since=null: часы запустит первый tick/feed, а не 0
  const verdicts = {}; // струна → 'ok'|'warn'|'off'|'silent'
  const next = (v, t) => { verdicts[order[i]] = v; i++; hist = []; far = []; lastT = lastFar = -Infinity; ringing = true; ringUntil = t + ringMs; since = Number.isFinite(t) ? t : null; silentSent = false; };
  return {
    current: () => (i < order.length ? order[i] : null),
    feed({ freq, tMs }) {
      if (i >= order.length) return { string: null, cents: 0, verdict: null };
      const s = order[i];
      if (!(freq > 0)) return { string: s, cents: 0, verdict: null };
      if (tMs - lastAny > gapMs && tMs >= ringUntil) ringing = false; // пауза в звуке (звоночек глушит микрофон на 0,7 с, поэтому и ≥ ringMs): прежняя струна отзвучала
      lastAny = tMs;
      let raw = 1200 * Math.log2(freq / freqOf(s));
      if (Math.abs(raw) > otherCents) for (const o of [1200, -1200]) if (Math.abs(raw - o) <= octaveFold) { raw -= o; break; }
      if (Math.abs(raw) > otherCents && ringing) return { string: s, cents: raw, verdict: null }; // тянется прежняя струна: это не ответ новой
      if (Math.abs(raw) > otherCents) {
        // сыграна другая открытая струна (с точностью ±wrongCents, с учётом октав)? это не «расстроена»: подсказка, цвет не меняем
        const hits = order.filter((o) => o !== s && [0, 1200, -1200].some((k) => Math.abs(1200 * Math.log2(freq / freqOf(o)) - k) <= wrongCents));
        if (hits.length === 1) { far = []; return { string: s, cents: raw, verdict: null, wrong: hits[0] }; }
        if (hits.length > 1) { far = []; return { string: s, cents: raw, verdict: null }; } // неясно: не гадаем, дальше решит тишина (silent → папе)
      }
      if (Math.abs(raw) > otherCents) { // далеко от струны: одиночный замер — чужая струна или шум, а пять подряд — струна совсем не в строю
        if (tMs - lastFar > gapMs) far = [];
        lastFar = tMs;
        far.push(raw);
        if (far.length < samples) return { string: s, cents: raw, verdict: null };
        const cents = median(far.slice(0, samples));
        next('off', tMs);
        return { string: s, cents, verdict: 'off' };
      }
      ringing = false;
      far = []; // подряд идущие «далёкие» замеры прервал нормальный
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
    /** tMs — то же время, что у feed (мс). Первый вызов без начала отсчёта только запускает часы. */
    tick(tMs) {
      if (i >= order.length || silentSent || !Number.isFinite(tMs)) return null;
      if (since === null) { since = tMs; return null; }
      if (tMs - since <= silentMs) return null;
      silentSent = true;
      return 'silent';
    },
    skip(tMs) { if (i < order.length) next('silent', tMs); }, // tMs — время feed; без него часы новой струны запустит первый tick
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
