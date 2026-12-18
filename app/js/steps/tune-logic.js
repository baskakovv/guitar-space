// Логика тюнера: центы от частоты текущей струны; зелёная зона удерживается holdMs → следующая струна.
// Замеры микрофона «дрожат» (атака струны выше, затухание, случайные скачки на октаву), поэтому:
//  • стрелка и решение — по медиане последних `window` замеров: один выброс не сбивает ни стрелку, ни удержание;
//  • вход в зелёную зону ±okCents, а выход — только за ±keepCents (гистерезис): на границе не мигает;
//  • скачок определителя высоты ровно на октаву (обертон; часто у шестой струны) сворачиваем обратно к струне;
//  • «другая струна» — только дальше ±otherCents (3 полутона): сильно расстроенная струна получает «подтяни/ослабь»;
//  • уже настроенная струна (ещё звенит после перехода или её проверили снова) — живые центы к ней (state по порогам) + prev, а не «другая струна»;
//  • все струны готовы — стрелка живая: ближайшая открытая струна и центы к ней (free: true), чтобы подстроить точно.
import { OPEN_STRINGS, midiToFreq } from '../core/notes.js';

// центы к струне с поправкой на обертон: ошибка ровно на ±1 октаву (дальше otherCents) сворачивается обратно
function foldedCents(freq, s, otherCents, octaveFold) {
  let raw = 1200 * Math.log2(freq / midiToFreq(OPEN_STRINGS[s - 1].midi));
  if (Math.abs(raw) > otherCents) for (const o of [1200, -1200]) if (Math.abs(raw - o) <= octaveFold) { raw -= o; break; }
  return raw;
}

/** Ближайшая открытая струна → {string, cents}: с той же поправкой на октаву, что и в feed (при равенстве — нижняя струна). */
export function nearestString(freq, { otherCents = 300, octaveFold = 150 } = {}) {
  let best = null;
  for (let s = 6; s >= 1; s--) {
    const cents = foldedCents(freq, s, otherCents, octaveFold);
    if (!best || Math.abs(cents) < Math.abs(best.cents)) best = { string: s, cents };
  }
  return best;
}

// нижняя медиана — всегда настоящий замер: среднее двух разных нот (смена струны) дало бы ложный «зелёный»
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[(b.length - 1) >> 1]; };

export function createTuneLogic({ strings, holdMs = 1000, okCents = 12, keepCents = 18, otherCents = 300, octaveFold = 150, window = 5, gapMs = 400 }) {
  let i = 0, okSince = null, lastT = -Infinity, hist = [], inOk = false;
  let live = [], liveOk = false, liveT = -Infinity; // «живая» стрелка: замеры {s, c} к ближайшей/настроенной струне, отдельно от удержания
  const done = new Set(); // струны, которые уже приняли (держали зелёную зону)
  const freqOf = (s) => midiToFreq(OPEN_STRINGS[s - 1].midi);
  const fresh = () => { okSince = null; hist = []; inOk = false; };
  // живые центы к струне s (или к ближайшей, если s не задана): медиана по замерам той же струны, гистерезис зелёной зоны
  const liveFeed = (freq, tMs, forced) => {
    if (tMs - liveT > gapMs) { live = []; liveOk = false; }
    liveT = tMs;
    const n = forced ? { string: forced, cents: foldedCents(freq, forced, otherCents, octaveFold) } : nearestString(freq, { otherCents, octaveFold });
    if (live.length && live[live.length - 1].s !== n.string) { live = []; liveOk = false; } // другая струна — медиану копим заново
    live.push({ s: n.string, c: n.cents });
    if (live.length > window) live.shift();
    const cents = median(live.map((x) => x.c)), a = Math.abs(cents);
    const state = a <= (liveOk ? keepCents : okCents) ? 'ok' : cents < 0 ? 'low' : 'high';
    liveOk = state === 'ok';
    return { string: n.string, cents, state };
  };
  return {
    current: () => (i < strings.length ? strings[i] : null),
    feed({ freq, tMs }) {
      const s = strings[Math.min(i, strings.length - 1)];
      if (i >= strings.length) return { ...liveFeed(freq, tMs), free: true };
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
      if (state === 'other') {
        const near = (d) => [0, 1200, -1200].some((o) => Math.abs(1200 * Math.log2(freq / freqOf(d)) - o) <= 80);
        for (const d of done) if (d !== s && near(d)) { hist.pop(); return { ...liveFeed(freq, tMs, d), string: s, prev: d }; }
      }
      inOk = state === 'ok';
      if (state === 'ok') {
        okSince ??= tMs;
        if (tMs - okSince >= holdMs) { done.add(s); i++; fresh(); }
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
