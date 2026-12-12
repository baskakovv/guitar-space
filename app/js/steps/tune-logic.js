// Логика тюнера: центы от частоты текущей струны; зелёная зона удерживается holdMs → следующая струна.
// Замеры микрофона «дрожат» (атака струны выше, затухание, случайные скачки на октаву), поэтому:
//  • стрелка и решение — по медиане последних `window` замеров: один выброс не сбивает ни стрелку, ни удержание;
//  • вход в зелёную зону ±okCents, а выход — только за ±keepCents (гистерезис): на границе не мигает;
//  • скачок определителя высоты ровно на октаву (обертон; часто у шестой струны) сворачиваем обратно к струне;
//  • «другая струна» — только дальше ±otherCents (3 полутона): сильно расстроенная струна получает «подтяни/ослабь».
import { OPEN_STRINGS, midiToFreq } from '../core/notes.js';

const median = (a) => { const b = [...a].sort((x, y) => x - y); const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };

export function createTuneLogic({ strings, holdMs = 1000, okCents = 12, keepCents = 18, otherCents = 300, octaveFold = 150, window = 5, gapMs = 400 }) {
  let i = 0, okSince = null, lastT = -Infinity, hist = [], inOk = false;
  const freqOf = (s) => midiToFreq(OPEN_STRINGS[s - 1].midi);
  const fresh = () => { okSince = null; hist = []; inOk = false; };
  return {
    current: () => (i < strings.length ? strings[i] : null),
    feed({ freq, tMs }) {
      const s = strings[Math.min(i, strings.length - 1)];
      if (i >= strings.length) return { string: s, cents: 0, state: 'ok' };
      if (tMs - lastT > gapMs) fresh(); // пауза между звуками: новый щипок оцениваем заново, удержание — непрерывное
      lastT = tMs;
      let raw = 1200 * Math.log2(freq / freqOf(s));
      if (Math.abs(raw) > otherCents) { // обертон: определитель высоты ошибся ровно на октаву (или две) — это та же струна
        // только ±1 октава: ×2 у открытых струн не совпадает с другой открытой струной, а ×4 у шестой — это первая струна
        for (const o of [1200, -1200]) if (Math.abs(raw - o) <= octaveFold) { raw -= o; break; }
      }
      hist.push(raw);
      if (hist.length > window) hist.shift();
      const cents = median(hist);
      const a = Math.abs(cents);
      const state = a <= (inOk ? keepCents : okCents) ? 'ok' : a > otherCents ? 'other' : cents < 0 ? 'low' : 'high';
      inOk = state === 'ok';
      if (state === 'ok') {
        okSince ??= tMs;
        if (tMs - okSince >= holdMs) { i++; fresh(); }
      } else okSince = null;
      return { string: s, cents, state };
    },
    /** Выбрать струну вручную (нажали на значок струны). */
    select(string) { const k = strings.indexOf(string); if (k >= 0) { i = k; fresh(); } },
    /** Начать отсчёт удержания заново (например, когда заговорил Аккордий). */
    resetHold() { okSince = null; },
    skip() { i = strings.length; fresh(); },
    isDone: () => i >= strings.length,
  };
}
